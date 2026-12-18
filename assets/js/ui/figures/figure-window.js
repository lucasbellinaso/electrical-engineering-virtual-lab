// EEVL Scripts · janela da figura (figure-window.html). Aberta pelo botão "Abrir em nova janela" do painel Figuras (figures.js).
// Recebe a especificação da figura e as atualizações seguintes por BroadcastChannel (o EEVL Scripts é o único que fala com o Worker), desenha com o
// mesmo código do painel (figure-view.js, figures-plot.js) e oferece as mesmas ferramentas: zoom, mover, grade, datatip e PNG.
// Protocolo (docs/SCRIPT-EXECUTION.md, "Figuras"): janela -> {type:'hello', fig, wid} | {type:'bye', fig, wid};
// EEVL Scripts -> {type:'state', fig, spec|null, lang, theme} | {type:'prefs', lang, theme} | {type:'studio'}. Sem estilos nem scripts inline (CSP).
import { loadPlotly, FIGURE_CHANNEL } from './figures.js?v=1.1.183';
import { DEFAULT_THEME } from './figures-plot.js';
import { createFigureView, createToolbar, el, readTheme, currentLang, makeTr, loadLocales, registerPlotlyLocales } from './figure-view.js?v=1.1.184';

const fig = Number(new URLSearchParams(location.search).get('fig'));
const wid = `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
const store = { get(k) { try { return localStorage.getItem(k); } catch { return null; } } };
const root = document.documentElement;

// Idioma e tema iniciais iguais aos do EEVL Scripts (mesmas chaves de armazenamento); depois o EEVL Scripts os envia a cada mensagem.
const savedLang = store.get('eevl-language');
const nav = (navigator.language || 'en').toLowerCase();
root.lang = ['pt-BR', 'en', 'es'].includes(savedLang) ? savedLang : nav.startsWith('pt') ? 'pt-BR' : nav.startsWith('es') ? 'es' : 'en';
const savedTheme = store.get('eevl-theme');
root.dataset.theme = savedTheme === 'dark' || (savedTheme !== 'light' && matchMedia('(prefers-color-scheme: dark)').matches) ? 'dark' : 'light';

let locales = null; let plotly = null; let tipMode = true; let cursorMode = false; let view = null; let gotState = false;
const tr = makeTr(() => locales);
const num = (v) => new Intl.NumberFormat('en', { maximumSignificantDigits: 6, useGrouping: false }).format(v);

const head = el('header', 's-figwin-head');
const h1 = el('h1');
const live = el('div', 'sr-only', { role: 'status', 'aria-live': 'polite' });
const announce = (t) => { live.textContent = ''; live.textContent = t; };
const main = el('main', 's-figwin-main');
const msg = el('p', 's-fig-note s-figwin-msg');
const note = el('p', 's-fig-note');
const state = { renders: 0, exports: [], errors: [] };

const ctx = {
  tr, theme: () => readTheme(DEFAULT_THEME), lang: currentLang, num, announce, tipMode: () => tipMode, cursorMode: () => cursorMode, defaults: DEFAULT_THEME,
  onCursors: () => { refresh(); renderNote(); },
  getPlotly: async () => { if (!plotly) { plotly = await loadPlotly(); registerPlotlyLocales(plotly, locales); } return plotly; },
  onError: (e, kind) => { state.errors.push(String(e)); msg.hidden = false; msg.textContent = kind === 'load' ? tr('loadFailed') : tr('renderFailed', { message: e.message || e }); },
  onDrawn: () => { state.renders += 1; refresh(); },
  onExport: (i) => state.exports.push(i),
};
const tools = createToolbar(ctx, { names: ['grid', 'tip', 'cursors', 'clear', 'png'], prefix: 'figwin-', titles: true, actions: {
  grid: () => { if (view) { view.toggleGrid(); refresh(); } },
  tip: () => { tipMode = !tipMode; if (tipMode) cursorMode = false; announce(tr(tipMode ? 'tipOnMsg' : 'tipOffMsg')); refresh(); },
  cursors: () => {
    if (!cursorMode && view && !view.cursorsApplicable()) { announce(tr('cursorsNA')); return; }
    cursorMode = !cursorMode; if (cursorMode) tipMode = false;
    announce(tr(cursorMode ? 'cursorsOnMsg' : 'cursorsOffMsg')); refresh();
  },
  clear: () => { if (view) { view.clearPins(); refresh(); } },
  png: () => { view && view.exportPng().catch((e) => state.errors.push(String(e))); },
} });
head.append(h1, tools.root);
document.body.append(head, main, msg, note, live);

function refresh() { tools.refresh({ has: !!view && !view.hidden, grid: view ? view.grid() : false, tip: tipMode, pins: view ? view.pins.length : 0, cursors: cursorMode, cursorsOk: view ? view.cursorsApplicable() : true }); }
function renderNote() {
  const below = view && !view.hidden && view.cursors.length && view.readoutBelow() ? view.cursorLines().join('  ·  ') : '';
  note.textContent = below || (view && !view.hidden ? tr('hint') : '');
}
function retext() {
  if (!locales) return;
  document.title = tr('winTitle', { n: fig });
  h1.textContent = tr('winTitle', { n: fig });
  tools.retext(); renderNote();
  if (!gotState) msg.textContent = tr('winWaiting');
  refresh();
}

const channel = typeof BroadcastChannel === 'function' ? new BroadcastChannel(new URLSearchParams(location.search).get('channel') || FIGURE_CHANNEL) : null;
const hello = () => channel && channel.postMessage({ type: 'hello', fig, wid });
function applyPrefs(m) {
  if (m.lang && ['pt-BR', 'en', 'es'].includes(m.lang) && root.lang !== m.lang) root.lang = m.lang;
  if (m.theme && root.dataset.theme !== m.theme) root.dataset.theme = m.theme;
}
function onState(m) {
  gotState = true;
  applyPrefs(m);
  if (!m.spec) { // figura fechada no EEVL Scripts: some o gráfico e avisa; volta quando um script desenhar de novo
    if (view) { view.hidden = true; view.div.hidden = true; }
    msg.hidden = false; msg.textContent = tr('winGone', { n: fig }); refresh(); retext(); return;
  }
  msg.hidden = true;
  if (!view) {
    const div = el('div', 's-fig-plot s-figwin-plot', { role: 'img', 'aria-label': tr('figCanvas', { n: fig }), 'data-fig': String(fig) });
    main.appendChild(div);
    div.tabIndex = 0;
    view = createFigureView(ctx, fig, m.spec, div);
  } else { view.setSpec(m.spec); view.div.hidden = false; }
  if (Array.isArray(m.cursors)) view.cursors = m.cursors.map((c) => ({ ...c })); // o painel é a fonte dos cursores
  view.hidden = false;
  retext(); refresh();
  view.draw();
}
if (channel) {
  channel.onmessage = (ev) => {
    const m = ev.data || {};
    if (m.type === 'state' && m.fig === fig) onState(m);
    else if (m.type === 'cursors' && m.fig === fig && view && Array.isArray(m.cursors)) { view.cursors = m.cursors.map((c) => ({ ...c })); view.draw(); renderNote(); }
    else if (m.type === 'prefs') { applyPrefs(m); }
    else if (m.type === 'studio') hello();
  };
}
new MutationObserver(() => { retext(); if (view && !view.hidden) { view.rendered = false; view.draw(); } }).observe(root, { attributes: true, attributeFilter: ['lang', 'data-theme'] });
document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && view && (view.cursors.length || view.pins.length)) { e.preventDefault(); if (view.cursors.length) view.clearCursors(); else view.clearPins(); refresh(); } });
addEventListener('pagehide', () => { channel && channel.postMessage({ type: 'bye', fig, wid }); });

loadLocales().then((j) => { locales = j; retext(); }).catch((e) => state.errors.push(String(e)));
hello();
const retry = setInterval(() => { if (gotState) clearInterval(retry); else hello(); }, 2500);
refresh();
window.__figwin = { state, snapshot: () => ({ fig, gotState, tipMode, grid: view ? view.grid() : null, gridOverride: view ? view.gridOverride : null, pins: view ? view.pins.length : 0, rendered: !!view && view.rendered, rev: view ? view.rev : 0, theme: root.dataset.theme, lang: root.lang }), exportPng: () => (view ? view.exportPng() : null) };
