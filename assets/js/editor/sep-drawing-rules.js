// Drawing rules of the one-line diagram of a SEP region (pure functions over an editor state; no DOM). Used by tests/sep-drawing-rules.test.mjs
// over every example with a region, and available to the automatic layout that draws the region.
//
// The rules (docs/SEP-DESENHO-UNIFILAR.md):
//  R1 symbolThrough:   a wire does not run through (or along the edge of) the body of a symbol (transformer, line, machine, load, bank, fault ...).
//                      Only its own two end leads touch the symbol they are wired to.
//  R2 barThrough:      a wire does not run along or across a busbar it is not wired to. A wire touches its bar only at a tap.
//  R3 labelThrough:    a wire does not run over a text box (`labelsOf` gives the boxes; optional because the width of a text needs the browser).
//  R4 junctions:       the only node of a region is a busbar. A junction dot (a wire joining the middle of another wire) is not allowed, and two wires
//                      (or two wires on one power pin: a branch without a bar) is not allowed; two wires
//                      that cross never connect: they cross at 90 degrees, with no dot and no hop.
//  R5 crossingsNearPin: no crossing within `near` px of a pin, tap or junction (it would read as a connection); no wires of different nets on top
//                      of each other; no pin lying on the wire of another net.
//  R6 uTurns:          orthogonal routing without U shapes (few bends and few crossings are scored, not required).
// What the published tools do about this was not found (docs/SEP-DESENHO-UNIFILAR.md lists the sources and what could not be confirmed).
import {analyzeWires, segmentInRect, crossPoint, wirePaths, pinsOf} from './wire-quality.js?v=1.1.183';
import {computeNets, componentPorts} from './document.js?v=1.1.183';

const isBar = (c) => c.type === 'busbar';
const overlapLength = (a, b, c, d) => {
  if (a.x === b.x && c.x === d.x && a.x === c.x) return Math.max(0, Math.min(Math.max(a.y, b.y), Math.max(c.y, d.y)) - Math.max(Math.min(a.y, b.y), Math.min(c.y, d.y)));
  if (a.y === b.y && c.y === d.y && a.y === c.y) return Math.max(0, Math.min(Math.max(a.x, b.x), Math.max(c.x, d.x)) - Math.max(Math.min(a.x, b.x), Math.min(c.x, d.x)));
  return 0;
};
const rectOf = (b, pad = 0) => ({x0: b.x - pad, y0: b.y - pad, x1: b.x + b.w + pad, y1: b.y + b.h + pad});

/**
 * analyzeSepDrawing(state, registry, {bodyOf, members, labelsOf, clearance = 4, near = 20})
 *   bodyOf(component) -> {x, y, w, h} drawn body; members: ids of the region (default: all components); labelsOf(component) -> [{x, y, w, h}] text boxes.
 * Returns lists of {wire, ...}: symbolThrough, barThrough, labelThrough, junctions, crossingsNearPin, overlaps, pinsOnWire, uTurns, bodyOverlaps;
 * plus the totals `crossings`, `bends`, `length` (crossings are allowed, only counted).
 */
export function analyzeSepDrawing(state, registry, {bodyOf, members = null, labelsOf = null, clearance = 4, near = 20} = {}) {
  const inRegion = (c) => !members || members.has(c.id);
  const comps0 = state.components.filter((c) => !['sep_region', 'note'].includes(c.type));
  // the rules are for the POWER wires (electrical or bundle pins); signal wires (control) are outside them
  const kindOf = new Map();
  for (const c of comps0) for (const p of componentPorts(registry, c)) kindOf.set(`${c.id}.${p.id}`, p.kind);
  const power = (e) => e?.componentId && ['electrical', 'bundle'].includes(kindOf.get(`${e.componentId}.${e.portId}`));
  const nets0 = computeNets({...state, components: comps0}, registry);
  const touchesRegion = (id) => { const w = state.wires.find((x) => x.id === id); return !members || inRegion({id: w.from?.componentId}) || inRegion({id: w.to?.componentId}); };   // boundary rule: a power net belongs to the region when any of its wires ends on a member
  const powerWire = new Set(nets0.filter((n) => n.wires.some((id) => { const w = state.wires.find((x) => x.id === id); return power(w.from) || power(w.to); }) && n.wires.some(touchesRegion)).flatMap((n) => n.wires));
  const powerJ = new Set(nets0.filter((n) => n.wires.some((id) => powerWire.has(id))).flatMap((n) => n.junctions));
  state = {...state, wires: state.wires.filter((w) => powerWire.has(w.id)), junctions: state.junctions.filter((j) => powerJ.has(j.id))};
  const comps = comps0;
  const out = {symbolThrough: [], barThrough: [], labelThrough: [], junctions: [], sharedPins: [], touches: [], crossingsNearPin: [], overlaps: [], pinsOnWire: [], uTurns: [], bodyOverlaps: [], crossings: 0, bends: 0, length: 0};
  const byKind = new Map(comps.map((c) => [c.id, c]));
  const base = analyzeWires({...state, components: comps}, registry, {bodyOf, touch: clearance, near});   // bars are bodies too (a symbol on a bar), but a wire at its own tap is handled by R2 below
  out.uTurns = base.uTurns; out.crossingsNearPin = base.crossingsNearPin; out.overlaps = base.overlaps; out.pinsOnWire = base.pinsOnWire;
  out.bends = base.bends; out.length = base.length;
  out.bodyOverlaps = base.bodyOverlaps.filter((o) => !members || o.components.some((id) => members.has(id)));
  // (bodyOverlaps: at least one symbol of the pair must be a member)
  out.symbolThrough = base.throughBody.filter((x) => !isBar(byKind.get(x.component)));
  const paths = wirePaths({...state, components: comps}, registry);
  // a lead that goes back through the symbol it leaves (a wire that enters a ground from the wrong side) is also "through"
  const bodies = new Map(comps.filter((c) => !isBar(c)).map((c) => [c.id, rectOf(bodyOf(c))]));
  for (const w of paths) for (const [i, id] of [[1, w.from.componentId], [w.pts.length - 1, w.to.componentId]]) {
    const r = bodies.get(id);
    if (r && w.pts.length > 1 && segmentInRect(w.pts[i - 1], w.pts[i], r) && !out.symbolThrough.some((x) => x.wire === w.id && x.component === id)) out.symbolThrough.push({wire: w.id, component: id, lead: true});
  }
  // wires are compared by what they are wired to, not by net: all the taps of a bar are one net, but two wires on different taps are two wires
  // the two pins of a point of a bar (`U<n>t` and `U<n>b`) are one place: wires that end on either have a common end
  const ends = (w) => [w.from, w.to].map((e) => (e.componentId ? `${e.componentId}.${String(e.portId).replace(/^(U\d+)[tb]$/, '$1')}` : e.junctionId ? `j:${e.junctionId}` : null));
  const endPts = (w) => [w.pts[0], w.pts[w.pts.length - 1]];
  const sharedPts = (a, b) => { const ea = ends(a), eb = ends(b), pa = endPts(a), pb = endPts(b); return ea.flatMap((k, i) => (k && eb.includes(k) ? [pa[i], pb[eb.indexOf(k)]] : [])); };   // the common end: the only contact two wires may have
  const at = (q, pts) => pts.some((s) => s.x === q.x && s.y === q.y);
  const pinPts = pinsOf({...state, components: comps}, registry).map((q) => q.pos), jPts = state.junctions.map((j) => j.position);
  out.crossingsNearPin = []; out.overlaps = []; out.touches = []; out.crossings = 0;
  const onSeg = (p, a, b) => (a.x === b.x ? p.x === a.x && p.y >= Math.min(a.y, b.y) && p.y <= Math.max(a.y, b.y) : p.y === a.y && p.x >= Math.min(a.x, b.x) && p.x <= Math.max(a.x, b.x));   // inclusive: corner on corner also reads as a junction
  for (let i = 0; i < paths.length; i++) for (let j = i + 1; j < paths.length; j++) {
    const A = paths[i], B = paths[j];
    const common = sharedPts(A, B);   // wires with a common end are compared too: only the contact AT that end is legitimate
    let ov = 0;
    for (let a = 1; a < A.pts.length; a++) for (let b = 1; b < B.pts.length; b++) {
      const [a0, a1, b0, b1] = [A.pts[a - 1], A.pts[a], B.pts[b - 1], B.pts[b]];
      ov += overlapLength(a0, a1, b0, b1);
      const c = crossPoint(a0, a1, b0, b1);
      if (c && !at(c, common)) { out.crossings++; if ([...pinPts, ...jPts].some((q) => Math.abs(q.x - c.x) + Math.abs(q.y - c.y) <= near)) out.crossingsNearPin.push({wires: [A.id, B.id], at: c}); }
    }
    if (ov > 0) out.overlaps.push({wires: [A.id, B.id], length: ov});
    // a vertex or end of one wire lying on a segment of the other (corners included) reads as a junction
    for (const [X, Y] of [[A, B], [B, A]]) for (const p of X.pts) for (let b = 1; b < Y.pts.length; b++) if (!at(p, common) && onSeg(p, Y.pts[b - 1], Y.pts[b])) out.touches.push({wires: [X.id, Y.id], at: p});
  }
  const bars = comps.filter((c) => isBar(c) && inRegion(c)).map((c) => ({id: c.id, r: rectOf(bodyOf(c))}));
  const labels = labelsOf ? comps.filter(inRegion).flatMap((c) => (labelsOf(c) ?? []).map((b) => ({id: c.id, r: rectOf(b)}))) : [];
  for (const w of paths) {
    const n = w.pts.length;
    for (const {id, r} of bars) for (let i = 1; i < n; i++) {
      const lead = (i === 1 && w.from.componentId === id) || (i === n - 1 && w.to.componentId === id);
      if (lead) continue;
      if (segmentInRect(w.pts[i - 1], w.pts[i], r)) { out.barThrough.push({wire: w.id, component: id}); break; }
    }
    for (const {id, r} of labels) for (let i = 1; i < n; i++) if (segmentInRect(w.pts[i - 1], w.pts[i], r)) { out.labelThrough.push({wire: w.id, component: id}); break; }
  }
  // R4: a phase-group pin (bundle) of a symbol takes ONE wire (the node is the busbar); two wires on one pin are a branch without a bar. The single-wire pins (electrical: neutral, earth, measurement) are not branches of the power network
  const pinWires = new Map();
  for (const w of state.wires) for (const e of [w.from, w.to]) if (e?.componentId) { const k = `${e.componentId}.${e.portId}`; pinWires.set(k, [...(pinWires.get(k) ?? []), w.id]); }
  const byId = new Map(comps.map((c) => [c.id, c]));
  for (const [k, ws] of pinWires) if (ws.length > 1 && kindOf.get(k) === 'bundle' && !isBar(byId.get(k.split('.')[0]))) out.sharedPins.push({pin: k, wires: ws});
  for (const j of state.junctions) out.junctions.push({junction: j.id});
  return out;
}

/** Counts of the REQUIRED rules (all must be zero) of an `analyzeSepDrawing` result. */
export const REQUIRED_SEP = ['symbolThrough', 'barThrough', 'labelThrough', 'junctions', 'sharedPins', 'touches', 'crossingsNearPin', 'overlaps', 'pinsOnWire', 'bodyOverlaps'];
export const sepViolations = (a) => Object.fromEntries(REQUIRED_SEP.map((k) => [k, a[k].length]).filter(([, n]) => n));
