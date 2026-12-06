// Circuit editor shell: left dock (Components), centre (toolbar + canvas), right dock (Netlist, Results).
// Panels collapse; the docks and the netlist resize by pointer or keyboard; sizes and collapsed state are saved per viewer.
// Generic maths and DOM helpers: assets/js/ui/panel-layout*.js (shared with the Script Studio layout maths).
import {boundsPx, clampPx, parsePanelState, serializePanelState} from './panel-layout-core.js?v=1.1.138';
import {bindSplitter, bindCollapse} from './panel-layout.js?v=1.1.138';

export const STORAGE_KEY = 'eevl-circuit-editor-layout';
export const SPEC = Object.freeze({
  sizes: {left: {def: 248, min: 150, max: 640}, right: {def: 320, min: 230, max: 720}, netlist: {def: 300, min: 70, max: 900}},
  panels: ['left', 'netlist', 'op'],
});
const SPLITS = {
  left: {axis: 'x', sign: 1, cssVar: '--ce-w-left', splitId: 'split-left'},
  right: {axis: 'x', sign: -1, cssVar: '--ce-w-right', splitId: 'split-right'},
  netlist: {axis: 'y', sign: 1, cssVar: '--ce-h-netlist', splitId: 'split-netlist'},
};
const PANEL_IDS = {left: 'panel-components', netlist: 'panel-netlist', op: 'panel-op'};
const TITLE_KEYS = {left: 'palette', netlist: 'netlist', op: 'resultsPanel'};
const MIN_CENTER = 320, SPLIT_PX = 8, RAIL_PX = 44, NARROW = '(max-width: 900px)';

export function initShell({layout, store, tr, onResize = () => {}, spec = SPEC, storageKey = STORAGE_KEY}) {
  const $ = (id) => document.getElementById(id);
  const state = parseState();
  function parseState() { let raw = null; try { raw = store.get(storageKey); } catch { /* blocked */ } return parsePanelState(raw, spec); }
  const narrowMq = matchMedia(NARROW);
  const persist = () => { try { store.set(storageKey, serializePanelState(state)); } catch { /* blocked */ } };
  let raf = 0;
  const notify = () => { if (!raf) raf = requestAnimationFrame(() => { raf = 0; onResize(); }); };

  const dock = {left: $('panel-components'), right: $('dock-right'), netlist: $('panel-netlist')};
  const total = (name) => name === 'netlist' ? dock.right.clientHeight : layout.clientWidth;
  function bounds(name) {
    const sizeSpec = spec.sizes[name], t = total(name);
    if (name === 'netlist') return boundsPx(sizeSpec.min, t, 2 * 44 + 2 * SPLIT_PX + 60);
    const other = name === 'left' ? (state.collapsed.left ? RAIL_PX : state.sizes.right) : (state.collapsed.left ? RAIL_PX : state.sizes.left);
    const b = boundsPx(sizeSpec.min, t, other + MIN_CENTER + 2 * SPLIT_PX);
    return {min: sizeSpec.min, max: Math.min(sizeSpec.max, b.max)};
  }
  const sizePx = (name) => name === 'netlist' ? (state.collapsed.netlist ? state.sizes.netlist : dock.netlist.getBoundingClientRect().height) : state.sizes[name];
  const apply = (name) => layout.style.setProperty(SPLITS[name].cssVar, `${Math.round(state.sizes[name])}px`);
  const splitters = {};
  for (const name of Object.keys(SPLITS)) {
    apply(name);
    const {axis, sign, splitId} = SPLITS[name];
    splitters[name] = bindSplitter({
      el: $(splitId), axis, sign, container: layout,
      getSize: () => sizePx(name), getBounds: () => bounds(name),
      disabled: () => narrowMq.matches || (name === 'left' && state.collapsed.left) || (name === 'netlist' && state.collapsed.netlist),
      setSize(px, final) { state.sizes[name] = clampPx(px, bounds(name)); apply(name); paintAll(); notify(); if (final) persist(); },
      reset() { state.sizes[name] = spec.sizes[name].def; apply(name); paintAll(); persist(); notify(); },
    });
  }
  const paintAll = () => { for (const n of Object.keys(splitters)) splitters[n].paint(); };

  const collapsers = {};
  const label = (name) => (collapsed) => tr(collapsed ? 'panelExpand' : 'panelCollapse', {name: tr(TITLE_KEYS[name])});
  for (const name of spec.panels) {
    const button = document.querySelector(`[data-collapse="${name}"]`);
    // Left dock collapses sideways (to a rail), the others fold up to their title bar.
    const icons = name === 'left' ? ['chevron-left', 'chevron-right'] : ['down', 'chevron-right'];
    collapsers[name] = bindCollapse({button, collapsed: state.collapsed[name], icons, label: label(name), onChange(c, user) {
      state.collapsed[name] = c; paintCollapsed(name); paintAll(); if (user) persist(); notify();
    }});
    paintCollapsed(name);
  }
  function paintCollapsed(name) {
    $(PANEL_IDS[name]).classList.toggle('is-collapsed', state.collapsed[name]);
    if (name === 'left') layout.classList.toggle('left-collapsed', state.collapsed.left);
    if (name === 'netlist') layout.classList.toggle('netlist-collapsed', state.collapsed.netlist);
  }
  const ro = typeof ResizeObserver === 'function' ? new ResizeObserver(paintAll) : null;
  ro?.observe(layout); ro?.observe(dock.right);
  window.addEventListener('resize', paintAll);
  narrowMq.addEventListener('change', () => { paintAll(); notify(); });
  paintAll();

  return {
    /** Expand a panel (e.g. the inspector when the context menu asks for parameters). */
    expand(name) { collapsers[name]?.set(false, true); },
    isCollapsed: (name) => !!state.collapsed[name],
    setCollapsed(name, v) { collapsers[name]?.set(v, true); },
    refreshLabels() { for (const c of Object.values(collapsers)) c.refreshLabel(); },
    refresh: paintAll,
    sizes: () => ({...state.sizes}),
  };
}

/**
 * Data-driven variant of the shell for editors with more docks than the circuit editor (Fast Sim: folder / components / model on the left,
 * workspace / figures on the right, console at the bottom). Same persistence (parsePanelState/serializePanelState), splitters and collapse buttons.
 *  spec    {sizes: {name: {def, min, max}}, panels: [names]}   (px)
 *  splits  {name: {axis, sign, cssVar, el, total(): px of the container, reserved(state): px the other panels need, disabled?(state), size?(): measured px}}
 *  panels  {name: {button, el, titleKey, icons: [expanded, collapsed], layoutClass?}}  (el gets `is-collapsed`; the layout gets `${layoutClass}`)
 */
export function initDockShell({layout, store, tr, storageKey, spec, splits, panels, onResize = () => {}}) {
  let raw = null; try { raw = store.get(storageKey); } catch { /* blocked */ }
  const state = parsePanelState(raw, spec);
  const narrowMq = matchMedia(NARROW);
  const persist = () => { try { store.set(storageKey, serializePanelState(state)); } catch { /* blocked */ } };
  let raf = 0;
  const notify = () => { if (!raf) raf = requestAnimationFrame(() => { raf = 0; onResize(); }); };
  const bounds = (name) => { const s = spec.sizes[name], sp = splits[name], b = boundsPx(s.min, sp.total(), sp.reserved(state)); return {min: s.min, max: Math.min(s.max, b.max)}; };
  const apply = (name) => layout.style.setProperty(splits[name].cssVar, `${Math.round(state.sizes[name])}px`);
  const bound = {};
  const paintAll = () => { for (const b of Object.values(bound)) b.paint(); };
  for (const [name, sp] of Object.entries(splits)) {
    apply(name);
    bound[name] = bindSplitter({
      el: sp.el, axis: sp.axis, sign: sp.sign, container: layout,
      getSize: () => (sp.size?.() ?? state.sizes[name]), getBounds: () => bounds(name),
      disabled: () => narrowMq.matches || !!sp.disabled?.(state),
      setSize(px, final) { state.sizes[name] = clampPx(px, bounds(name)); apply(name); paintAll(); notify(); if (final) persist(); },
      reset() { state.sizes[name] = spec.sizes[name].def; apply(name); paintAll(); persist(); notify(); },
    });
  }
  const collapsers = {};
  const paintCollapsed = (name) => {
    const p = panels[name]; p.el.classList.toggle('is-collapsed', state.collapsed[name]);
    if (p.layoutClass) layout.classList.toggle(p.layoutClass, state.collapsed[name]);
  };
  for (const [name, p] of Object.entries(panels)) {
    collapsers[name] = bindCollapse({button: p.button, collapsed: state.collapsed[name], icons: p.icons,
      label: (c) => tr(c ? 'panelExpand' : 'panelCollapse', {name: tr(p.titleKey)}),
      onChange(c, user) { state.collapsed[name] = c; paintCollapsed(name); paintAll(); if (user) persist(); notify(); }});
    paintCollapsed(name);
  }
  const ro = typeof ResizeObserver === 'function' ? new ResizeObserver(paintAll) : null;
  ro?.observe(layout);
  window.addEventListener('resize', paintAll);
  narrowMq.addEventListener('change', () => { paintAll(); notify(); });
  paintAll();
  return {
    expand: (name) => collapsers[name]?.set(false, true),
    isCollapsed: (name) => !!state.collapsed[name],
    setCollapsed: (name, v) => collapsers[name]?.set(v, true),
    refreshLabels() { for (const c of Object.values(collapsers)) c.refreshLabel(); },
    refresh: paintAll, sizes: () => ({...state.sizes}), state,
  };
}
