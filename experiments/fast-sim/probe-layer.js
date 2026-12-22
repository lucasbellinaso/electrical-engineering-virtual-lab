// Wire probes of FastSim (docs/FAST-SIM.md section 13): net -> stable reference, and the flag markers drawn over the diagram.
// A probe is {net, name} in `model.probes`; `net` is `Component.port` of any real port of the net (stable across edits that keep the
// connectivity). The markers live in their own SVG group of the editor canvas (not in the diagram document); a click on one removes it.
import {openArrow} from '../../assets/js/editor/arrow-symbols.js?v=1.1.183';
const NS = 'http://www.w3.org/2000/svg';
const COLORS = ['#d7263d', '#1b7f5c', '#2f6fd6', '#b86e00', '#8a3ffc', '#007d8a'];
export const NAME_RE = /^[A-Za-z_][A-Za-z0-9_]*$/;

/** `Component.port` of the first real (non net-label) port of a net, or null. */
export function netRef(net, registry, doc) {
  for (const p of net.ports ?? []) {
    const c = doc.getComponent(p.componentId);
    if (c && !registry.getType(c.type).netLabel) return `${p.componentId}.${p.portId}`;
  }
  return null;
}
/** The diagram net a probe reference points to (by any of its ports), or null. */
export function netOfRef(ref, doc) {
  const i = String(ref).lastIndexOf('.');
  if (i <= 0) return null;
  const id = ref.slice(0, i), port = ref.slice(i + 1);
  return doc.nets().find((n) => n.ports.some((p) => p.componentId === id && p.portId === port)) ?? null;
}
/** Pin a probe is on: `at` when the text names the net, otherwise `net` itself. */
export const probePin = (p) => p.at ?? p.net;
/** Free probe name: the net label when it is an identifier and unused, else P1, P2... */
export function freeName(net, probes) {
  const used = new Set(probes.map((p) => p.name)), lab = net.labels?.[0]?.name;
  if (typeof lab === 'string' && NAME_RE.test(lab) && !used.has(lab)) return lab;
  let k = 1; while (used.has(`P${k}`)) k++;
  return `P${k}`;
}
/** Flag anchor on a net: midpoint of its longest wire segment, or null when it has no wire. */
export function anchorOf(net, doc) {
  let best = null;
  for (const wid of net.wires ?? []) {
    const pts = doc.wirePoints(wid);
    for (let i = 1; pts && i < pts.length; i++) {
      const len = Math.abs(pts[i].x - pts[i - 1].x) + Math.abs(pts[i].y - pts[i - 1].y);
      if (!best || len > best.len) best = {len, x: (pts[i].x + pts[i - 1].x) / 2, y: (pts[i].y + pts[i - 1].y) / 2};
    }
  }
  return best;
}

const mkNS = (tag, attrs, text) => { const e = document.createElementNS(NS, tag); for (const [k, v] of Object.entries(attrs)) e.setAttribute(k, String(v)); if (text !== undefined) e.textContent = text; return e; };
/** The probe symbol, small (about one grid step): a needle whose point (x, y) touches the net, a short stem and a flag with the name. */
function probeShape(mk, x, y, col, name) {
  const w = 6 + 5.2 * Math.max(name.length, 2);
  return [mk('path', {d: `M${x} ${y}l-2.4 -6h4.8z`, fill: col}),
    mk('line', {x1: x, y1: y - 6, x2: x, y2: y - 15, stroke: col, 'stroke-width': 1.4}),
    mk('path', {d: `M${x} ${y - 15}h${w}l-3 5l3 5h-${w}z`, fill: col}),
    mk('text', {x: x + 3, y: y - 7.5, fill: '#fff', 'font-size': 8.5, 'font-weight': 600, 'font-family': 'system-ui, sans-serif'}, name)];
}
/** Palette icon of the Probe: the same symbol, alone in an <svg>. */
export function probeGlyphSvg(col = COLORS[0], name = '') {   // no text: the palette filter reads the button's text
  const svg = document.createElementNS(NS, 'svg');
  svg.setAttribute('viewBox', '-6 -22 30 28'); svg.setAttribute('aria-hidden', 'true'); svg.setAttribute('focusable', 'false');
  svg.append(...probeShape(mkNS, 0, 0, col, name));
  return svg;
}

/**
 * Where a pin probe (`Componente.porta`) is drawn: the point where a wire meets that pin and the unit vector (dx, dy) along that wire into the pin
 * (the direction a positive current takes into the component), or null (pins joined without a wire).
 */
export function pinAnchorOf(ref, doc) {
  const i = String(ref).lastIndexOf('.');
  if (i <= 0) return null;
  const id = ref.slice(0, i), port = ref.slice(i + 1);
  const dirOf = (a, b) => { const l = Math.hypot(a.x - b.x, a.y - b.y); return l > 0 ? {dx: (a.x - b.x) / l, dy: (a.y - b.y) / l, room: l} : {dx: 1, dy: 0, room: 0}; };   // from b (next point) to a (the pin)
  for (const w of doc.state.wires) {
    const pts = doc.wirePoints(w.id);
    if (!pts?.length) continue;
    if (w.from?.componentId === id && w.from?.portId === port) return {x: pts[0].x, y: pts[0].y, ...dirOf(pts[0], pts[1] ?? pts[0])};
    if (w.to?.componentId === id && w.to?.portId === port) return {x: pts.at(-1).x, y: pts.at(-1).y, ...dirOf(pts.at(-1), pts.at(-2) ?? pts.at(-1))};
  }
  return null;
}
/** True when the probe records the current that enters the component by the pin (variable `i`): the figure then shows the reference arrow. */
export const probesCurrent = (p) => Array.isArray(p?.vars) && p.vars.includes('i');
/** Reference arrow of a pin current: tip near the pin, pointing into the component, along the wire (shortened when the wire segment is short). Null without a direction. */
export function currentArrowGeometry(a) {
  if (!a || !Number.isFinite(a.dx) || !(a.room > 8)) return null;
  const back = Math.min(a.room - 2, 22), len = Math.min(back - 2, 14);
  if (!(len > 5)) return null;
  const tip = {x: a.x - a.dx * (back - len), y: a.y - a.dy * (back - len)}, tail = {x: tip.x - a.dx * len, y: tip.y - a.dy * len};
  return {tip, tail, dx: a.dx, dy: a.dy};
}

export function createProbeLayer({svg, doc, getProbes, onRemove, title}) {
  const g = document.createElementNS(NS, 'g');
  g.setAttribute('class', 'fs-probes');
  svg.append(g);
  function redraw() {
    g.replaceChildren();
    getProbes().forEach((p, i) => {
      const at = probePin(p), net = netOfRef(at, doc), a = net && ((Array.isArray(p.vars) && p.vars.length ? pinAnchorOf(at, doc) : null) ?? anchorOf(net, doc));
      if (!a) return;
      const col = COLORS[i % COLORS.length], f = document.createElementNS(NS, 'g');
      f.setAttribute('class', 'fs-probe'); f.dataset.name = p.name; f.setAttribute('role', 'button'); f.setAttribute('tabindex', '0');
      f.setAttribute('aria-label', title(p.name));
      const mk = (tag, attrs, text) => { const e = document.createElementNS(NS, tag); for (const [k, v] of Object.entries(attrs)) e.setAttribute(k, String(v)); if (text !== undefined) e.textContent = text; return e; };
      f.append(mk('title', {}, title(p.name)), ...probeShape(mk, a.x, a.y, col, p.name));
      const ar = probesCurrent(p) ? currentArrowGeometry(a) : null;   // reference direction of the measured current (enters the component)
      if (ar) f.append(mk('path', {d: `M${ar.tail.x} ${ar.tail.y}L${ar.tip.x} ${ar.tip.y}${openArrow(ar.tip.x, ar.tip.y, ar.dx, ar.dy)}`, class: 'fs-probe-arrow', fill: 'none', stroke: col, 'stroke-width': 1.6, 'stroke-linecap': 'round', 'stroke-linejoin': 'round'}));
      f.style.cursor = 'pointer'; f.style.pointerEvents = 'all';
      f.addEventListener('pointerdown', (e) => { e.stopPropagation(); });
      f.addEventListener('click', (e) => { e.stopPropagation(); onRemove(p.name); });
      f.addEventListener('keydown', (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); onRemove(p.name); } });
      g.append(f);
    });
  }
  return {redraw, group: g};
}
