// Layout de computador do Script Studio: divisórias arrastáveis (mouse, toque e teclado), pasta recolhível e tamanhos
// guardados. A matemática dos tamanhos está em layout-core.js (testada em Node). Sem estilo inline: só variáveis CSS no
// elemento do layout (CSSOM), permitidas pela CSP.
import { SPLITS, boundsPx, clampPx, pxToPct, pctToPx, keyTarget, parseLayout, serializeLayout, STORAGE_KEY } from './layout-core.js';

const MIN_CENTER = 360; // largura mínima do centro (editor e Command Window)
const MIN_EDITOR = 200; // altura mínima do editor
const MIN_WS = 110; // altura mínima do Workspace
const SPLIT_PX = 8;

export function initLayout({ layout, store, startCollapsed, onResize = () => {}, onToggle = () => {}, announce = () => {} }) {
  const $ = (id) => document.getElementById(id);
  const state = parseLayout(store.get(STORAGE_KEY));
  if (typeof startCollapsed === 'boolean') state.collapsed = startCollapsed; // a pasta recolhida não é lembrada: o app decide (recolhida sem pasta aberta)
  const noFolder = () => layout.classList.contains('no-folder'); // sem File System Access: coluna e divisória ocultas
  const dom = {
    folder: { sp: $('split-folder'), pane: $('panel-folder'), box: layout },
    right: { sp: $('split-right'), pane: $('col-right'), box: layout },
    console: { sp: $('split-console'), pane: $('panel-console'), box: $('col-center') },
    ws: { sp: $('split-ws'), pane: null, box: $('col-right') }, // `pane` (Figuras) é criado pelo módulo de figuras: busca ao usar
  };
  const figsPane = () => dom.ws.pane || (dom.ws.pane = $('panel-figures'));
  const paneOf = (name) => (name === 'ws' ? figsPane() : dom[name].pane);
  const isX = (name) => SPLITS[name].axis === 'x';
  const collapsedPx = () => (noFolder() ? 0 : state.collapsed ? 44 + SPLIT_PX : 0);
  const disabledSplit = name => name === 'console' && (layout.classList.contains('editor-minimized') || layout.classList.contains('console-minimized'));

  // Tamanho do conteúdo do contêiner (sem o preenchimento) no eixo da divisória.
  function totalPx(name) {
    const box = dom[name].box;
    const cs = getComputedStyle(box);
    return isX(name)
      ? box.clientWidth - parseFloat(cs.paddingLeft) - parseFloat(cs.paddingRight)
      : box.clientHeight - parseFloat(cs.paddingTop) - parseFloat(cs.paddingBottom);
  }
  const sizePx = (name) => {
    const p = paneOf(name);
    if (!p) return pctToPx(state.sizes[name], totalPx(name));
    const r = p.getBoundingClientRect();
    return isX(name) ? r.width : r.height;
  };
  function boundsFor(name) {
    const total = totalPx(name);
    let reserved = SPLIT_PX;
    if (name === 'folder') reserved += pctToPx(state.sizes.right, total) + MIN_CENTER + SPLIT_PX;
    else if (name === 'right') reserved += collapsedPx() + (state.collapsed || noFolder() ? 0 : pctToPx(state.sizes.folder, total) + SPLIT_PX) + MIN_CENTER;
    else if (name === 'console') reserved += MIN_EDITOR;
    else reserved += MIN_WS;
    return boundsPx(SPLITS[name].minPx, total, reserved);
  }
  function paint(name) {
    const total = totalPx(name);
    if (!(total > 0)) return;
    const b = boundsFor(name);
    const sp = dom[name].sp;
    const pct = state.sizes[name];
    sp.setAttribute('aria-valuemin', String(Math.ceil(pxToPct(b.min, total))));
    sp.setAttribute('aria-valuemax', String(Math.floor(pxToPct(b.max, total))));
    sp.setAttribute('aria-valuenow', String(Math.round(Math.min(pxToPct(b.max, total), Math.max(pxToPct(b.min, total), pct)))));
  }
  const paintAll = () => { for (const n of Object.keys(SPLITS)) paint(n); };
  function setSize(name, px, save) {
    const total = totalPx(name);
    if (!(total > 0)) return;
    state.sizes[name] = pxToPct(clampPx(px, boundsFor(name)), total);
    layout.style.setProperty(SPLITS[name].cssVar, `${state.sizes[name]}%`);
    paint(name);
    if (name === 'folder' || name === 'right') { paint('folder'); paint('right'); }
    notify();
    if (save) persist();
  }
  const persist = () => store.set(STORAGE_KEY, serializeLayout(state));
  let raf = 0;
  function notify() {
    if (raf) return;
    raf = requestAnimationFrame(() => { raf = 0; onResize(); });
  }

  for (const name of Object.keys(SPLITS)) {
    const { sp } = dom[name];
    const spec = SPLITS[name];
    layout.style.setProperty(spec.cssVar, `${state.sizes[name]}%`);
    let drag = null;
    sp.addEventListener('pointerdown', (e) => {
      if (e.button !== 0 || disabledSplit(name)) return;
      e.preventDefault();
      sp.setPointerCapture(e.pointerId);
      drag = { start: isX(name) ? e.clientX : e.clientY, startPx: sizePx(name) };
      sp.classList.add('is-drag');
      layout.classList.add('is-dragging');
      sp.focus();
    });
    sp.addEventListener('pointermove', (e) => {
      if (!drag) return;
      const cur = isX(name) ? e.clientX : e.clientY;
      setSize(name, drag.startPx + spec.sign * (cur - drag.start), false);
    });
    const end = () => {
      if (!drag) return;
      drag = null;
      sp.classList.remove('is-drag');
      layout.classList.remove('is-dragging');
      persist();
      notify();
    };
    sp.addEventListener('pointerup', end);
    sp.addEventListener('pointercancel', end);
    sp.addEventListener('lostpointercapture', end);
    sp.addEventListener('dblclick', () => { state.sizes[name] = spec.def; layout.style.setProperty(spec.cssVar, `${spec.def}%`); paintAll(); persist(); notify(); announce(name); });
    sp.addEventListener('keydown', (e) => {
      if (e.ctrlKey || e.metaKey || e.altKey || disabledSplit(name)) return;
      const target = keyTarget(e.key, sizePx(name), boundsFor(name), spec, e.shiftKey);
      if (target === null) return;
      e.preventDefault();
      setSize(name, target, true);
    });
  }

  // Pasta recolhível (guardada com os tamanhos).
  const toggle = $('folder-toggle');
  function applyCollapsed() {
    layout.classList.toggle('folder-collapsed', state.collapsed);
    toggle.setAttribute('aria-expanded', String(!state.collapsed));
    toggle.querySelector('use').setAttribute('href', state.collapsed ? '#i-chev-r' : '#i-chev-l');
    paintAll();
    onToggle();
  }
  toggle.addEventListener('click', () => { state.collapsed = !state.collapsed; applyCollapsed(); persist(); notify(); });
  applyCollapsed();

  const ro = typeof ResizeObserver === 'function' ? new ResizeObserver(() => { paintAll(); }) : null;
  if (ro) { ro.observe(layout); ro.observe($('col-right')); ro.observe($('col-center')); }
  window.addEventListener('resize', paintAll);
  paintAll();

  return {
    isCollapsed: () => state.collapsed,
    setCollapsed(v) { state.collapsed = !!v; applyCollapsed(); persist(); notify(); },
    refresh: paintAll,
    /** Tamanhos atuais em % (para testes e diagnóstico). */
    sizes: () => ({ ...state.sizes }),
  };
}
