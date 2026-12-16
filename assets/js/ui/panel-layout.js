// Shared DOM helpers for resizable, collapsible panels (no application knowledge; maths in panel-layout-core.js).
// bindSplitter: pointer (mouse, touch, pen) + keyboard + ARIA separator. bindCollapse: toggle button with icon and aria-expanded.
// No inline styles and no HTML strings: sizes go to CSS custom properties through the CSSOM (allowed by a strict CSP).
import { keyTarget, clampPx } from './panel-layout-core.js?v=1.1.138';
import { strokeIcon } from './icons.js?v=1.1.183';

/**
 * bindSplitter({ el, axis, sign, getSize, getBounds, setSize, commit, reset, container, disabled, label })
 *  el         the separator element (gets role, aria-orientation, tabindex, aria-valuemin/max/now)
 *  axis, sign see panel-layout-core.js keyTarget
 *  getSize()  current size of the controlled panel in px; getBounds() -> {min, max}
 *  setSize(px, final) apply a size (final=true when the gesture ended: persist)
 *  reset()    optional: double click restores the default
 *  container  optional element that receives the class `is-dragging` during a drag
 * Returns { paint() } to refresh the ARIA values after external size changes.
 */
export function bindSplitter({ el, axis, sign, getSize, getBounds, setSize, reset, container, disabled = () => false }) {
  el.setAttribute('role', 'separator');
  el.setAttribute('aria-orientation', axis === 'x' ? 'vertical' : 'horizontal');
  if (!el.hasAttribute('tabindex')) el.tabIndex = 0;
  const spec = { axis, sign };
  function paint() {
    const b = getBounds();
    el.setAttribute('aria-valuemin', String(Math.round(b.min)));
    el.setAttribute('aria-valuemax', String(Math.round(b.max)));
    el.setAttribute('aria-valuenow', String(Math.round(clampPx(getSize(), b))));
  }
  let drag = null;
  el.addEventListener('pointerdown', (e) => {
    if (e.button !== 0 || disabled()) return;
    e.preventDefault();
    el.setPointerCapture(e.pointerId);
    drag = { start: axis === 'x' ? e.clientX : e.clientY, startPx: getSize() };
    el.classList.add('is-drag');
    container?.classList.add('is-dragging');
    el.focus();
  });
  el.addEventListener('pointermove', (e) => {
    if (!drag) return;
    const cur = axis === 'x' ? e.clientX : e.clientY;
    setSize(clampPx(drag.startPx + sign * (cur - drag.start), getBounds()), false);
    paint();
  });
  const end = () => {
    if (!drag) return;
    drag = null;
    el.classList.remove('is-drag');
    container?.classList.remove('is-dragging');
    setSize(clampPx(getSize(), getBounds()), true);
    paint();
  };
  el.addEventListener('pointerup', end);
  el.addEventListener('pointercancel', end);
  el.addEventListener('lostpointercapture', end);
  if (reset) el.addEventListener('dblclick', () => { reset(); paint(); });
  el.addEventListener('keydown', (e) => {
    if (e.ctrlKey || e.metaKey || e.altKey || disabled()) return;
    const target = keyTarget(e.key, getSize(), getBounds(), spec, e.shiftKey);
    if (target === null) return;
    e.preventDefault();
    setSize(target, true);
    paint();
  });
  return { paint };
}

/**
 * bindCollapse({ button, region, collapsed, onChange, icons: [expandedIcon, collapsedIcon], label })
 *  Toggles `collapsed` (the caller marks the layout with a class in onChange). Keeps aria-expanded, aria-label/title
 *  (label(collapsed) -> text) and the icon in sync. Returns { set(collapsed), get() }.
 */
export function bindCollapse({ button, collapsed = false, onChange = () => {}, icons, label }) {
  let state = !!collapsed;
  let iconNode = null;
  function apply() {
    button.setAttribute('aria-expanded', String(!state));
    const text = label ? label(state) : '';
    if (text) { button.setAttribute('aria-label', text); button.title = text; }
    const next = strokeIcon(icons[state ? 1 : 0], { className: 'pl-icon' });
    if (iconNode) iconNode.replaceWith(next); else button.prepend(next);
    iconNode = next;
  }
  button.addEventListener('click', () => { state = !state; apply(); onChange(state, true); });
  apply();
  return {
    get: () => state,
    set(v, user = false) { v = !!v; if (v === state) return; state = v; apply(); onChange(state, user); },
    refreshLabel: apply,
  };
}
