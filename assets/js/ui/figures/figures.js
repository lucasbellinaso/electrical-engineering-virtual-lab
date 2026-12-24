import {exportFigureSize} from './figure-style-adapter.js';
import { svgToPng } from '../../graphics/image-export.js';
// EEVL Scripts · painel Figuras (fase 7). Recebe as mensagens `fig` do Worker e desenha com Plotly (assets/vendor, só traços SVG).
// Isolado de app.js: monta o próprio painel e a aba de navegação, traduz-se por figures-locales.json e segue lang/tema do <html>.
// Contrato da mensagem e limites: docs/SCRIPT-EXECUTION.md ("Figuras"). Sem estilos nem scripts inline (CSP do EEVL Scripts).
//
// CSP: o Plotly cria <style> em tempo de execução, o que `style-src 'self'` bloqueia (o <style> vazio já viola a CSP e a folha fica nula;
// o Plotly então lança em `insertRule`). Em vez de afrouxar a CSP, `installStyleShim` entrega ao Plotly folhas de estilo construídas
// (CSSStyleSheet + adoptedStyleSheets), que não são estilo inline. Detalhes em docs/SCRIPT-EXECUTION.md.
import { DEFAULT_THEME } from './figures-plot.js';
import { createFigureView, createToolbar, el, readTheme, currentLang, makeTr, loadLocales, registerPlotlyLocales } from './figure-view.js?v=1.1.184';
import { ensureFigureSprite, figureIcon } from './figure-icons.js?v=1.1.184';
import { bindContextMenu } from './context-menu.js?v=1.1.57';
import { showUndo } from './undo-toast.js';
import { FIGURE_LIMITS } from '../../script/runtime/figures.js';

const PLOTLY_URL = new URL('../../../vendor/plotly-2.35.2.min.js', import.meta.url).href;
/** Canal (BroadcastChannel) entre o EEVL Scripts e as janelas das figuras; protocolo em docs/SCRIPT-EXECUTION.md. */
export const FIGURE_CHANNEL = 'eevl-script-studio-figures';

// ---- Plotly sob a CSP ----------------------------------------------------------------------------
let shimmed = false;
/** Faz `document.getElementById('plotly.js-style-*')` devolver folhas construídas em vez de elementos <style> (bloqueados pela CSP). */
export function installStyleShim() {
  if (shimmed) return;
  shimmed = true;
  const orig = document.getElementById.bind(document);
  const sheets = new Map();
  document.getElementById = function getElementById(id) {
    if (typeof id === 'string' && id.startsWith('plotly.js-style-')) {
      let e = sheets.get(id);
      if (!e) {
        const sheet = new CSSStyleSheet();
        document.adoptedStyleSheets = [...document.adoptedStyleSheets, sheet];
        e = { sheet, parentNode: { removeChild() { sheet.replaceSync(''); } } };
        sheets.set(id, e);
      }
      return e;
    }
    return orig(id);
  };
}

let plotlyPromise = null;
/** Carrega o Plotly sob demanda (um <script src> do mesmo servidor). */
export function loadPlotly() {
  if (window.Plotly) return Promise.resolve(window.Plotly);
  if (!plotlyPromise) {
    plotlyPromise = new Promise((resolve, reject) => {
      installStyleShim();
      // O Plotly empacota o CSS dos mapas (style-loader), injetado como <style> ao carregar: a CSP o bloqueia e os mapas não são usados.
      // Durante a avaliação do bundle, <style> vira <template> inerte. Restaurado logo depois.
      const create = document.createElement;
      const restore = () => { document.createElement = create; };
      const s = document.createElement('script');
      document.createElement = function createElement(tag, ...rest) { return String(tag).toLowerCase() === 'style' ? create.call(document, 'template') : create.call(document, tag, ...rest); };
      s.src = PLOTLY_URL;
      s.onload = () => { restore(); if (window.Plotly) resolve(window.Plotly); else reject(new Error('Plotly ausente')); };
      s.onerror = () => { restore(); plotlyPromise = null; reject(new Error('falha ao carregar o Plotly')); };
      document.head.appendChild(s);
    });
  }
  return plotlyPromise;
}

/** Cria o painel Figuras e a aba de navegação no EEVL Scripts. Devolve a API (apply, exportPng, ...). */
export function createFigurePanel({ layout = document.getElementById('layout'), nav = document.querySelector('.s-nav'), channelName = FIGURE_CHANNEL } = {}) {
  if (!document.querySelector('link[data-figures-css]')) {
    const l = el('link', '', { rel: 'stylesheet', href: new URL('./figures.css?v=1.1.57', import.meta.url).href, 'data-figures-css': '' });
    document.head.appendChild(l);
  }
  ensureFigureSprite();
  let locales = null;
  const figs = new Map(); // id -> visão da figura (figure-view.js: id, spec, rev, div, pins, rendered, gridOverride, ...)
  let active = 0;
  let plotly = null;
  let cursorMode = false; // ferramenta Cursores: o clique marca A e B; nunca ligada junto com o modo datatip
  let tipMode = true; // modo datatip: ligado por padrão (o clique sempre fixou); o botão desliga só a fixação por clique
  let overlay = null; // painel completo ampliado: {root, placeholder, opener}
  const state = { renders: 0, exports: [], errors: [] };
  const channel = typeof BroadcastChannel === 'function' ? new BroadcastChannel(channelName) : null;
  const watchers = new Map(); // id da figura -> Set de janelas (wid) que a acompanham
  // Ligação com o runtime (app.js: setRuntime): {isRunning(), closeFigures(ids), restoreFigure(spec)}. Sem ela, fechar só mexe na página.
  let runtime = null;
  const busy = () => !!(runtime && runtime.isRunning());
  let shownBusy = false; // estado de execução que as abas mostram (refreshBusy só redesenha quando muda)

  // ---- DOM
  const panel = el('section', 's-panel s-figs-panel', { id: 'panel-figures', role: 'tabpanel', 'aria-labelledby': 'tab-figures' });
  const head = el('div', 's-panel-head');
  const h2 = el('h2'); head.appendChild(h2);
  const tabs = el('div', 's-fig-tabs', { role: 'tablist' });
  const tabbar = el('div', 's-fig-tabbar');
  const expandButton = el('button', 's-fig-btn s-fig-expand', { type: 'button', id: 'fig-expand', 'aria-expanded': 'false', 'aria-controls': 'panel-figures' });
  expandButton.addEventListener('click', () => overlay ? closeOverlay() : openOverlay());
  tabbar.append(tabs, expandButton);
  const body = el('div', 's-fig-body');
  const empty = el('p', 's-empty');
  const note = el('p', 's-fig-note');
  const live = el('div', 'sr-only', { role: 'status', 'aria-live': 'polite' });
  const toasts = el('div', 's-fig-toasts', { role: 'status', 'aria-live': 'polite' });
  body.appendChild(empty);
  panel.append(head, tabbar, body, note, live);
  layout.appendChild(panel);
  document.body.appendChild(toasts);
  layout.classList.add('has-figures');
  let navTab = null; let navLabel = null;
  if (nav) {
    navTab = el('button', 's-tab', { type: 'button', role: 'tab', id: 'tab-figures', 'data-target': 'figures', 'aria-selected': 'false', 'aria-controls': 'panel-figures', tabindex: '-1' });
    navLabel = el('span'); navTab.append(navLabel, el('i', 's-dot', { hidden: '' }));
    nav.appendChild(navTab);
  }

  const lang = currentLang;
  const tr = makeTr(() => locales);
  const theme = () => readTheme(DEFAULT_THEME);
  const num = (v) => new Intl.NumberFormat('en', { maximumSignificantDigits: 6, useGrouping: false }).format(v);
  const announce = (t) => { live.textContent = ''; live.textContent = t; };
  let toastTimer = 0;
  const toast = (t) => { toasts.textContent = t; toasts.classList.remove('is-gone'); clearTimeout(toastTimer); toastTimer = setTimeout(() => toasts.classList.add('is-gone'), 6000); };

  const ready = loadLocales().then((j) => { locales = j; renderText(); }).catch((e) => state.errors.push(String(e)));

  async function getPlotly() {
    if (!plotly) {
      note.textContent = tr('loading');
      plotly = await loadPlotly();
      await ready;
      if (locales) registerPlotlyLocales(plotly, locales);
      renderNote();
    }
    return plotly;
  }
  const ctx = {
    tr, theme, lang, num, announce, getPlotly, tipMode: () => tipMode, cursorMode: () => cursorMode, defaults: DEFAULT_THEME,
    onCursors: (f) => { if (f.id === active) { renderNote(); refreshTools(); } postCursors(f.id); },
    onError: (e, kind) => { state.errors.push(String(e)); if (kind === 'load') note.textContent = tr('loadFailed'); else if (kind === 'render') note.textContent = tr('renderFailed', { message: e.message || e }); },
    onDrawn: () => { state.renders += 1; refreshTools(); },
    onExport: (i) => state.exports.push(i),
  };

  // ---- barra de ferramentas do painel
  const tools = createToolbar(ctx, { names: ['grid', 'tip', 'cursors', 'clear', 'png', 'window'], prefix: 'fig-', actions: {
    grid: () => { const f = figs.get(active); if (f) { f.toggleGrid(); refreshTools(); } },
    tip: () => toggleTipMode(),
    cursors: () => toggleCursorMode(),
    clear: () => clearPins(),
    png: () => { exportPng().catch((e) => state.errors.push(String(e))); },
    window: () => openWindow(),
  } });
  head.appendChild(tools.root);

  function toggleCursorMode() {
    const f = figs.get(active);
    if (!cursorMode && f && !f.cursorsApplicable()) { announce(tr('cursorsNA')); return; }
    cursorMode = !cursorMode; if (cursorMode) tipMode = false;
    announce(tr(cursorMode ? 'cursorsOnMsg' : 'cursorsOffMsg')); refreshTools();
  }
  function toggleTipMode() { tipMode = !tipMode; if (tipMode) cursorMode = false; announce(tr(tipMode ? 'tipOnMsg' : 'tipOffMsg')); refreshTools(); }
  function refreshTools() {
    const f = figs.get(active);
    tools.refresh({ has: !!f, grid: f ? f.grid() : false, tip: tipMode, pins: f ? f.pins.length : 0, cursors: cursorMode, cursorsOk: f ? f.cursorsApplicable() : true });
    expandButton.disabled = !f;
    expandButton.setAttribute('aria-expanded', String(!!overlay));
    const label = tr(overlay ? 'restorePanel' : 'expandPanel');
    expandButton.title = label; expandButton.setAttribute('aria-label', label);
    expandButton.replaceChildren(figureIcon(overlay ? 'f-restore' : 'f-expand'));
  }

  function renderText() {
    if (!locales) return;
    h2.textContent = tr('figsTitle'); navLabel && (navLabel.textContent = tr('figsNav'));
    tabs.setAttribute('aria-label', tr('figsTabs'));
    tools.retext();
    if (overlay) overlay.root.setAttribute('aria-label', tr('expandedTitle'));
    empty.textContent = tr('figsEmpty');
    renderTabs();
    renderNote();
  }

  function renderTabs() {
    tabs.textContent = '';
    const running = busy(); shownBusy = running;
    for (const f of [...figs.values()].sort((a, b) => a.id - b.id)) {
      const on = f.id === active;
      // Contêiner + dois botões irmãos (botão dentro de botão é inválido); o × só existe na aba ativa e fica fora da ordem de Tab.
      const w = el('div', `s-fig-tabw${on ? ' is-active' : ''}`, { role: 'presentation', 'data-figwrap': String(f.id) });
      const b = el('button', 's-fig-tab', { type: 'button', role: 'tab', 'aria-selected': String(on), tabindex: on ? '0' : '-1', 'data-fig': String(f.id) });
      b.textContent = tr('figTab', { n: numberOf(f.id) });
      b.addEventListener('click', () => select(f.id));
      b.addEventListener('keydown', (e) => {
        const ids = [...figs.keys()].sort((x, y) => x - y); const i = ids.indexOf(f.id);
        const j = e.key === 'ArrowRight' ? (i + 1) % ids.length : e.key === 'ArrowLeft' ? (i + ids.length - 1) % ids.length : -1;
        if (j >= 0) { e.preventDefault(); select(ids[j]); tabs.querySelector(`[data-fig="${ids[j]}"]`)?.focus(); }
      });
      w.appendChild(b);
      if (on) {
        const x = el('button', 's-fig-x', { type: 'button', tabindex: '-1', 'aria-label': tr('figCloseTab', { n: f.id }), 'data-figclose': String(f.id) });
        x.textContent = '\u00d7';
        x.disabled = running;
        x.title = running ? tr('figBusyTip') : tr('figCloseTab', { n: f.id });
        x.addEventListener('click', () => closeByUser([f.id]));
        w.appendChild(x);
      }
      tabs.appendChild(w);
    }
    panel.classList.toggle('has-figs', figs.size > 0);
    empty.hidden = figs.size > 0;
    tabs.hidden = figs.size === 0;
    tabbar.hidden = figs.size === 0;
    if (!figs.size && overlay) closeOverlay();
    refreshTools();
  }

  // ---- fechar figuras pela aba (close(n) no runtime) e desfazer (duração padrão de undo-toast.js)
  /** Itens do menu de contexto da figura `id` (título: "Figura n"): o mesmo na aba e dentro do gráfico. */
  function tabMenuItems(id) {
    const running = busy();
    const tip = running ? tr('figBusyTip') : undefined;
    const others = [...figs.keys()].filter((i) => i !== id);
    const f = figs.get(id);
    return [
      { id: 'grid', label: tr('grid'), checked: !!(f && f.grid()), onSelect: () => { if (f) { select(id); f.toggleGrid(); } } },
      { id: 'legend', label: tr('legend'), checked: !!(f && f.legend()), disabled: !(f && f.legendAvailable()), disabledTip: tr('legendNone'), onSelect: () => { if (f) { select(id); f.toggleLegend(); } } },
      { id: 'tipmode', label: tr('tipMode'), checked: tipMode, onSelect: () => toggleTipMode() },
      { id: 'clear-tips', label: tr('clearTips'), disabled: !(f && f.pins.length), onSelect: () => clearPins(f) },
      { id: 'cursors', label: tr('cursors'), checked: cursorMode, disabled: !(f && f.cursorsApplicable()), disabledTip: tr('cursorsNA'), onSelect: () => { select(id); toggleCursorMode(); } },
      { id: 'clear-cursors', label: tr('clearCursors'), disabled: !(f && f.cursors.length), onSelect: () => f.clearCursors() },
      { separator: true },
      { id: 'expand', label: tr('expand'), onSelect: () => { select(id); openOverlay(id); } },
      { id: 'window', label: tr('newWindow'), onSelect: () => { openWindow(id); } },
      { id: 'edit', label: tr('figMenuEdit'), hint: tr('figSoon'), disabled: true, disabledTip: tr('figSoon'), onSelect() {} },
      { separator: true },
      { id: 'png', label: tr('exportPng'), onSelect: () => { select(id); exportPng(id).catch((e) => state.errors.push(String(e))); } },
      { id: 'svg', label: tr('figMenuSvg'), onSelect: () => { select(id); exportSvg(id).catch((e) => state.errors.push(String(e))); } },
      { separator: true },
      { id: 'close', label: tr('figMenuClose'), disabled: running, disabledTip: tip, onSelect: () => closeByUser([id]) },
      { id: 'close-others', label: tr('figMenuCloseOthers'), disabled: running || !others.length, disabledTip: tip, onSelect: () => closeByUser(others) },
      { id: 'close-all', label: tr('figMenuCloseAll'), disabled: running, disabledTip: tip, onSelect: () => closeByUser([...figs.keys()]) },
    ];
  }
  bindContextMenu(tabs, '.s-fig-tabw', (target) => {
    const id = Number(target.dataset.figwrap);
    if (!figs.has(id)) return null;
    return { title: tr('figTab', { n: numberOf(id) }), label: tr('figMenuLabel', { n: numberOf(id) }), items: tabMenuItems(id), returnFocus: target.querySelector('.s-fig-tab') };
  });

  // Dentro do gráfico (só no layout de computador): botão direito e Shift+F10/tecla Menu com o foco no gráfico abrem o menu da figura.
  // Sem toque longo (conflita com pan/zoom do Plotly) e sem menu no layout de celular (≤ 820 px), onde o menu vem pela aba.
  // Botão direito SOBRE UM DATATIP: menu próprio ("Datatip": Excluir datatip, Excluir todos). SOBRE UMA CURVA: o menu da figura ganha no topo
  // "Inserir datatip aqui" (ponto mais próximo, independente do Modo datatip). O teclado não tem ponto: sem essas ações.
  const compact = () => !!window.matchMedia && matchMedia('(max-width: 820px)').matches;
  const plotMenu = (target, ev) => {
    const id = Number(target.dataset.fig);
    const f = figs.get(id);
    if (compact() || !f) return null;
    const mouse = ev && ev.type === 'contextmenu' && ev.button === 2;
    const title = tr('figTab', { n: numberOf(id) }); const label = tr('figMenuLabel', { n: numberOf(id) });
    if (mouse) {
      const pi = f.pinIndexAt(ev.target);
      if (pi >= 0) {
        return { title: tr('pinMenuTitle'), label: tr('pinMenuLabel'), returnFocus: target, items: [
          { id: 'pin-del', label: tr('pinDelete'), onSelect: () => f.removePin(pi) },
          { id: 'pin-del-all', label: tr('pinDeleteAll'), onSelect: () => { f.pins.length && f.clearPins(); refreshTools(); } },
        ] };
      }
      const at = f.rendered ? f.curveAt(ev.clientX, ev.clientY) : null;
      if (at) return { title, label, returnFocus: target, items: [{ id: 'insert-tip', label: tr('pinInsert'), onSelect: () => { select(id); f.addPin(at.axes, at.x, at.y, at.side, at.trace, at.index); } }, { separator: true }, ...tabMenuItems(id)] };
    }
    return { title, label, items: tabMenuItems(id), returnFocus: target };
  };
  const plotKeyAt = (t) => { const r = t.getBoundingClientRect(); return { x: r.left + 24, y: r.top + 24 }; };
  bindContextMenu(body, '.s-fig-plot', plotMenu, { touch: false, keyboardAt: plotKeyAt });

  function closeByUser(list) {
    if (busy()) { announce(tr('figBusyTip')); return false; }
    const ids = list.filter((i) => figs.has(i)).sort((a, b) => a - b);
    if (!ids.length) return false;
    const all = [...figs.keys()].sort((a, b) => a - b);
    const saved = ids.map((i) => { const f = figs.get(i); return { id: i, spec: f.spec, pins: f.pins.map((p) => ({ ...p })), cursors: f.cursors.map((c) => ({ ...c })), gridOverride: f.gridOverride, legendOverride: f.legendOverride }; });
    const wasActive = ids.includes(active); const was = active;
    const rest = all.filter((i) => !ids.includes(i));
    for (const i of ids) drop(i);
    if (runtime) runtime.closeFigures(ids);
    if (wasActive) active = rest.find((i) => i > was) ?? rest[rest.length - 1] ?? 0;
    showActive(); renderTabs(); renderNote();
    if (figs.has(active)) draw(figs.get(active));
    for (const i of ids) if (watchers.has(i)) postState(i);
    tabs.querySelector('.s-fig-tab[aria-selected=true]')?.focus();
    showUndo({
      text: ids.length === 1 ? tr('figClosedUndo', { n: ids[0] }) : tr('figClosedManyUndo', { count: ids.length }),
      undoLabel: tr('figUndo'), announce, onUndo: () => undoClose(saved),
    });
    return true;
  }
  function undoClose(saved) {
    if (busy()) { toast(tr('figUndoBusy')); announce(tr('figUndoBusy')); return; }
    const back = [];
    for (const s of saved) {
      if (figs.has(s.id) || figs.size >= FIGURE_LIMITS.maxFigures) continue;
      if (runtime && !runtime.restoreFigure(s.spec)) continue;
      const f = makeView(s.id, s.spec); f.pins = s.pins; f.cursors = s.cursors || []; f.gridOverride = s.gridOverride; f.legendOverride = s.legendOverride;
      back.push(s.id);
    }
    if (!back.length) { toast(tr('figUndoTaken')); announce(tr('figUndoTaken')); return; }
    active = back[0];
    showActive(); renderTabs(); renderNote();
    figs.get(active).draw();
    for (const i of back) if (watchers.has(i)) postState(i);
    const msg = back.length === 1 ? tr('figRestored', { n: back[0] }) : tr('figRestoredMany', { count: back.length });
    announce(back.length < saved.length ? `${msg} ${tr('figUndoSome')}` : msg);
    if (back.length < saved.length) toast(tr('figUndoSome'));
    tabs.querySelector('.s-fig-tab[aria-selected=true]')?.focus();
  }

  function renderNote() {
    const f = figs.get(active);
    const dec = f ? Math.max(0, ...f.spec.axes.flatMap((a) => a.traces.map((t) => t.decimated || 0))) : 0;
    const readout = f && f.cursors.length && f.readoutBelow() ? f.cursorLines().join('  ·  ') : '';
    note.textContent = readout || (f ? `${tr(f.mode === '3d' ? 'hint3d' : 'hint')}${dec ? ` ${tr('decimated', { n: dec })}` : ''}` : '');
  }

  const showActive = () => { for (const f of figs.values()) f.div.hidden = f.id !== active; };
  function select(id) {
    if (!figs.has(id)) return;
    active = id;
    showActive();
    renderTabs(); renderNote();
    draw(figs.get(id));
  }
  const draw = (f) => f && f.draw().then(() => {
    // Uma aba oculta pode ter sido desenhada antes de ampliar/restaurar o painel.
    if (!f.disposed && f.id === active) f.resize(plotly);
  });

  function clearPins(f = figs.get(active)) { if (f && f.pins.length) { f.clearPins(); refreshTools(); } }
  // Offscreen rendering uses a fixed publication size, the original 2-D/3-D view and light palette.
  const exportSnapshot = request => renderFigureSnapshot(request,ctx);
  /** What the tab says: the number of the figure, or the short name its spec brings (`tab`: 'A1', a figure of who reads the model in FastSim). */
  function numberOf(id) { const t = figs.get(id)?.spec?.tab; return typeof t === 'string' && t ? t.slice(0, 8) : id; }
  function exportPng(id = active) { const f = figs.get(id); return f ? f.exportPng() : Promise.resolve(null); }
  function exportSvg(id = active) { const f = figs.get(id); return f ? f.exportSvg() : Promise.resolve(null); }

  // ---- Ampliar o painel completo preservando as figuras existentes.
  function openOverlay(id = active) {
    const f = figs.get(id);
    if (!f) return;
    if (id !== active) select(id);
    if (overlay) return;
    const opener = document.activeElement;
    const root = el('div', 's-fig-overlay', { role: 'dialog', 'aria-modal': 'true', 'aria-label': tr('expandedTitle') });
    const box = el('div', 's-fig-ov-box');
    const placeholder = el('div', 's-panel s-figs-panel s-fig-placeholder', { 'aria-hidden': 'true' });
    panel.replaceWith(placeholder);
    box.appendChild(panel); root.appendChild(box); document.body.appendChild(root);
    overlay = { root, placeholder, opener };
    root.addEventListener('mousedown', (e) => { if (e.target === root) closeOverlay(); });
    document.addEventListener('keydown', overlayKeys, true);
    refreshTools(); expandButton.focus();
    if (f.rendered) requestAnimationFrame(() => f.resize(plotly)); else f.draw();
    announce(tr('expandedOpen'));
  }
  function overlayKeys(e) {
    if (!overlay || document.querySelector('.s-ctx')) return; // com um menu de contexto aberto, Esc/Tab são dele
    if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); closeOverlay(); return; }
    if (e.key !== 'Tab') return;
    const items = [...overlay.root.querySelectorAll('button:not(:disabled), [tabindex]')].filter((item) => item.tabIndex >= 0 && item.getClientRects().length);
    if (!items.length) return;
    const i = items.indexOf(document.activeElement);
    if (!overlay.root.contains(document.activeElement)) { e.preventDefault(); items[0].focus(); } else if (e.shiftKey && i <= 0) { e.preventDefault(); items[items.length - 1].focus(); } else if (!e.shiftKey && i === items.length - 1) { e.preventDefault(); items[0].focus(); }
  }
  function closeOverlay() {
    if (!overlay) return;
    const { root, placeholder, opener } = overlay;
    overlay = null;
    document.removeEventListener('keydown', overlayKeys, true);
    placeholder.replaceWith(panel);
    root.remove();
    refreshTools();
    const back = opener && opener.isConnected && !opener.disabled ? opener : expandButton;
    if (!back.disabled) back.focus();
    const f = figs.get(active);
    if (f && f.rendered) requestAnimationFrame(() => f.resize(plotly));
    announce(tr('expandedClosed'));
  }

  // ---- janela da figura (figure-window.html): recebe a especificação e as atualizações por BroadcastChannel
  function postState(id) {
    if (!channel) return;
    const f = figs.get(id);
    channel.postMessage({ type: 'state', fig: id, spec: f ? f.spec : null, cursors: f ? f.cursors : [], lang: lang(), theme: document.documentElement.dataset.theme === 'dark' ? 'dark' : 'light' });
  }
  /** Só os cursores mudaram: a janela destacada os atualiza sem refazer a especificação (e sem perder grade/legenda dela). */
  function postCursors(id) {
    if (!channel || !watchers.has(id)) return;
    const f = figs.get(id);
    if (f) channel.postMessage({ type: 'cursors', fig: id, cursors: f.cursors });
  }
  function openWindow(id = active) {
    const f = figs.get(id);
    if (!f) return null;
    const url = new URL('./figure-window.html', import.meta.url); url.searchParams.set('fig', String(id)); url.searchParams.set('channel', channelName);
    let w = null;
    try { w = window.open(url.href, `eevl-figure-${id}`, 'popup=yes,width=1100,height=720'); } catch { w = null; }
    if (!w) { toast(tr('popupBlocked')); announce(tr('popupBlocked')); return null; }
    try { w.focus(); } catch { /* ignora */ }
    announce(tr('windowOpened', { n: id }));
    return w;
  }
  if (channel) {
    channel.onmessage = (ev) => {
      const m = ev.data || {};
      if (m.type === 'hello' && Number.isInteger(m.fig)) {
        if (!watchers.has(m.fig)) watchers.set(m.fig, new Set());
        watchers.get(m.fig).add(m.wid);
        postState(m.fig);
      } else if (m.type === 'bye' && watchers.has(m.fig)) {
        watchers.get(m.fig).delete(m.wid);
        if (!watchers.get(m.fig).size) watchers.delete(m.fig);
      }
    };
    channel.postMessage({ type: 'studio' }); // janelas abertas antes de recarregar o EEVL Scripts voltam a se registrar
  }

  // ---- mensagens do Worker
  function drop(id) {
    const f = figs.get(id);
    if (!f) return;
    f.dispose();
    try { plotly && plotly.purge(f.div); } catch { /* ignora */ }
    f.div.remove(); figs.delete(id);
  }
  function makeView(id, spec) {
    const div = el('div', 's-fig-plot', { tabindex: '0', role: 'img', 'aria-label': tr('figCanvas', { n: id }), 'data-fig': String(id) });
    div.hidden = true; body.appendChild(div);
    const f = createFigureView(ctx, id, spec, div);
    f.wanted = () => f.id === active;
    figs.set(id, f);
    return f;
  }
  function apply(msg) {
    if (!msg || msg.type !== 'fig') return;
    let touched = null;
    const set = new Set(); const gone = new Set();
    for (const op of msg.ops || []) {
      if (op.op === 'reset') { for (const id of [...figs.keys()]) { gone.add(id); drop(id); } active = 0; } else if (op.op === 'close') { gone.add(op.id); drop(op.id); announce(tr('closed', { n: op.id })); if (active === op.id) active = 0; } else if (op.op === 'set') {
        let f = figs.get(op.id);
        if (!f) makeView(op.id, op.spec); else f.setSpec(op.spec);
        set.add(op.id);
        touched = op.id;
        announce(tr('updated', { n: numberOf(op.id) }));
      }
    }
    if (touched !== null && figs.has(msg.current)) active = msg.current;
    else if (!figs.has(active)) active = figs.size ? Math.max(...figs.keys()) : 0;
    showActive();
    renderTabs(); renderNote();
    if (figs.has(active)) draw(figs.get(active));
    for (const id of watchers.keys()) if ((set.has(id) && figs.has(id)) || (gone.has(id) && !figs.has(id))) postState(id);
  }

  /** Figuras da aba (estado por aba do projeto): especificações, datatips e ajustes de grade/legenda; sem DOM nem Plotly. */
  function exportState() {
    return { active, figures: [...figs.values()].map((f) => ({ id: f.id, spec: f.spec, pins: f.pins.map((p) => ({ ...p })), cursors: f.cursors.map((c) => ({ ...c })), gridOverride: f.gridOverride, legendOverride: f.legendOverride })) };
  }
  /** Troca todas as figuras pelas de `state` (null = nenhuma). Não passa pelo runtime nem anuncia; janelas destacadas são atualizadas. */
  function importState(state) {
    const had = new Set(figs.keys());
    for (const id of [...figs.keys()]) drop(id);
    active = 0;
    const list = (state && Array.isArray(state.figures) ? state.figures : []).slice(0, FIGURE_LIMITS.maxFigures);
    for (const s of list) {
      const f = makeView(s.id, s.spec);
      f.pins = (s.pins ?? []).map((p) => ({ ...p })); f.cursors = (s.cursors ?? []).map((c) => ({ ...c })); f.gridOverride = s.gridOverride; f.legendOverride = s.legendOverride;
    }
    active = figs.has(state?.active) ? state.active : (figs.size ? Math.max(...figs.keys()) : 0);
    showActive(); renderTabs(); renderNote();
    if (figs.has(active)) draw(figs.get(active));
    for (const id of watchers.keys()) if (had.has(id) || figs.has(id)) postState(id);
  }

  // ---- eventos
  document.addEventListener('keydown', (e) => {
    if (e.key !== 'Escape' || overlay) return;
    const f = figs.get(active);
    if (f && (f.cursors.length || f.pins.length) && (panel.matches(':hover') || panel.contains(document.activeElement))) { e.preventDefault(); if (f.cursors.length) f.clearCursors(); else clearPins(f); }
  });
  let raf = 0;
  const ro = typeof ResizeObserver === 'function' ? new ResizeObserver(() => {
    if (raf) return;
    raf = requestAnimationFrame(() => { raf = 0; const f = figs.get(active); if (f && f.rendered) f.resize(plotly); });
  }) : null;
  ro && ro.observe(body);
  const redrawAll = () => { for (const f of figs.values()) { f.dirty = true; f.rendered = false; } draw(figs.get(active)); };
  const mo = new MutationObserver(() => {
    renderText(); redrawAll();
    if (channel && watchers.size) channel.postMessage({ type: 'prefs', lang: lang(), theme: document.documentElement.dataset.theme === 'dark' ? 'dark' : 'light' });
  });
  mo.observe(document.documentElement, { attributes: true, attributeFilter: ['lang', 'data-theme'] });
  if (window.matchMedia) matchMedia('(prefers-color-scheme: dark)').addEventListener?.('change', redrawAll);

  renderTabs();

  const api = {
    apply, exportState, importState, exportPng, exportSvg, exportSnapshot, select, closeFigures: closeByUser, tabMenuItems,
    /** Liga o painel ao runtime (app.js): {isRunning(), closeFigures(ids), restoreFigure(spec)}. */
    setRuntime: (r) => { runtime = r; renderTabs(); },
    /** Reavalia o que depende de haver execução (× das abas, menu). */
    refreshBusy: () => { if (busy() !== shownBusy) renderTabs(); },
 clearPins, ready, state, panel, navTab, openOverlay, closeOverlay, openWindow,
    toggleCursorMode, setCursorMode: (on) => { if (cursorMode !== !!on) toggleCursorMode(); },
    setTipMode: (on) => { if (tipMode !== !!on) toggleTipMode(); },
    /** Estado para testes e depuração: figuras, aba ativa, datatips, modo datatip, grade efetiva. */
    snapshot: () => ({ active, tipMode, cursorMode, overlay: overlay ? active : 0, figures: [...figs.values()].map((f) => ({ id: f.id, pins: f.pins.map((p) => ({ ...p })), cursors: f.cursors.map((c) => ({ ...c })), rendered: f.rendered, grid: f.grid(), gridOverride: f.gridOverride, legend: f.legend(), legendOverride: f.legendOverride, spec: f.spec })) }),
    /** Visão da figura (testes): células 3-D, câmera, estatísticas. */
    plotView: (id = active) => figs.get(id) || null,
    plotDiv: (id = active) => (figs.get(id) || {}).div || null,
    pin: (id, axes, x, y) => { const f = figs.get(id); if (f) f.togglePin(axes, x, y); },
    redraw: () => draw(figs.get(active)),
    dispose() { closeOverlay(); mo.disconnect(); ro && ro.disconnect(); channel && channel.close(); panel.remove(); toasts.remove(); navTab && navTab.remove(); layout.classList.remove('has-figures'); },
  };
  window.__figs = api; // gancho de diagnóstico (scripts/lib/studio-figures-checks.mjs)
  return api;
}

// Same renderer used by the EEVL Scripts panel and the AI Connection browser adapter.
export async function renderFigureSnapshot(request,ctx) {
    const {spec,format,resolution,background} = request;
    const size=exportFigureSize(spec,640,480,resolution),w=Math.round(size.width),h=Math.round(size.height);
    const div=el('div','s-fig-plot');
    Object.assign(div.style,{position:'fixed',left:'-10000px',top:'0',width:w+'px',height:h+'px',display:'block'});
    document.body.appendChild(div);
    const theme={...DEFAULT_THEME,paper:background==='none'?'rgba(0,0,0,0)':background};
    const f=createFigureView({...ctx,theme:()=>theme,onDrawn:()=>{},onError:e=>{throw e;}},spec.id,spec,div);
    try {
      await f.draw();
      const svg=await f.svgData(w,h,background);
      if(format==='svg') return new Blob([svg],{type:'image/svg+xml'});
      return await svgToPng(svg,{width:size.width,height:size.height,dpi:resolution});
    } finally {const P=window.Plotly;try{if(P){for(const cell of f.cells||[])if(cell.plotDiv)P.purge(cell.plotDiv);P.purge(div);}}finally{f.dispose();div.remove();}}
  }
export async function renderExportRequest(request,{lang='en'}={}) {
  if(!document.querySelector('link[data-figures-css]')) {
    const l=el('link','',{rel:'stylesheet',href:new URL('./figures.css?v=1.1.79',import.meta.url).href,'data-figures-css':''});
    await new Promise((resolve,reject)=>{l.onload=resolve;l.onerror=()=>reject(Error('Figure stylesheet unavailable'));document.head.append(l);});
  }
  const locales=await loadLocales();
  const P=await loadPlotly();registerPlotlyLocales(P,locales);
  const tr=(key,p={})=>String(locales[lang]?.[key]??locales.en?.[key]??key).replace(/\{(\w+)\}/g,(m,k)=>p[k]??m);
  return renderFigureSnapshot(request,{tr,lang:()=>lang,num:v=>new Intl.NumberFormat('en',{maximumSignificantDigits:6,useGrouping:false}).format(v),announce:()=>{},getPlotly:()=>Promise.resolve(P),tipMode:()=>false,defaults:DEFAULT_THEME});
}
