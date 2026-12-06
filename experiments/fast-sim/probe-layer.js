// Wire probes of Fast Sim (docs/FAST-SIM.md section 13): net -> stable reference, and the flag markers drawn over the diagram.
// A probe is {net, name} in `model.probes`; `net` is `Component.port` of any real port of the net (stable across edits that keep the
// connectivity). The markers live in their own SVG group of the editor canvas (not in the diagram document); a click on one removes it.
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

export function createProbeLayer({svg, doc, getProbes, onRemove, title}) {
  const g = document.createElementNS(NS, 'g');
  g.setAttribute('class', 'fs-probes');
  svg.append(g);
  function redraw() {
    g.replaceChildren();
    getProbes().forEach((p, i) => {
      const net = netOfRef(p.net, doc), a = net && anchorOf(net, doc);
      if (!a) return;
      const col = COLORS[i % COLORS.length], f = document.createElementNS(NS, 'g');
      f.setAttribute('class', 'fs-probe'); f.dataset.name = p.name; f.setAttribute('role', 'button'); f.setAttribute('tabindex', '0');
      f.setAttribute('aria-label', title(p.name));
      const mk = (tag, attrs, text) => { const e = document.createElementNS(NS, tag); for (const [k, v] of Object.entries(attrs)) e.setAttribute(k, String(v)); if (text !== undefined) e.textContent = text; return e; };
      const w = 6 + 5.2 * p.name.length;
      f.append(mk('title', {}, title(p.name)),
        mk('circle', {cx: a.x, cy: a.y, r: 2.6, fill: col}),
        mk('line', {x1: a.x, y1: a.y, x2: a.x, y2: a.y - 16, stroke: col, 'stroke-width': 1.4}),
        mk('path', {d: `M${a.x} ${a.y - 16}h${w}l-3 5l3 5h-${w}z`, fill: col}),
        mk('text', {x: a.x + 3, y: a.y - 8.5, fill: '#fff', 'font-size': 8.5, 'font-weight': 600, 'font-family': 'system-ui, sans-serif'}, p.name));
      f.style.cursor = 'pointer'; f.style.pointerEvents = 'all';
      f.addEventListener('pointerdown', (e) => { e.stopPropagation(); });
      f.addEventListener('click', (e) => { e.stopPropagation(); onRemove(p.name); });
      f.addEventListener('keydown', (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); onRemove(p.name); } });
      g.append(f);
    });
  }
  return {redraw, group: g};
}
