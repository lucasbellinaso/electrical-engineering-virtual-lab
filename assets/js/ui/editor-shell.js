// Shell of the visual editors (EEVL Spice and Fast Sim): inputs in the left dock, the schematic in the centre, results (workspace over figures) in the right dock.
// Panels collapse (the side docks fold to a rail); docks and sections resize by pointer or keyboard; sizes and collapsed state are saved per viewer.
// Generic maths and DOM helpers: assets/js/ui/panel-layout*.js (shared with the EEVL Scripts layout maths).
import {boundsPx, clampPx, parsePanelState, serializePanelState} from './panel-layout-core.js?v=1.1.138';
import {bindSplitter, bindCollapse} from './panel-layout.js?v=1.1.138';

const NARROW = '(max-width: 900px)';

/** EEVL Spice: components / folder / netlist on the left, the schematic, workspace over figures on the right. Panels are the two side docks. */
export const STORAGE_KEY = 'eevl-circuit-editor-layout-v2';
export const SPEC = Object.freeze({
  sizes: {left: {def: 280, min: 150, max: 640}, right: {def: 340, min: 230, max: 720}, ws: {def: 200, min: 70, max: 640}},
  panels: ['left', 'right'],
});

/**
 * Data-driven shell: EEVL Spice has two docks (components / folder / netlist on the left, workspace / figures on the right); Fast Sim has more
 * (folder / components / model on the left, workspace / figures on the right, console at the bottom). Persistence is parsePanelState/serializePanelState.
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
