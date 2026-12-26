/**
 * Blocks of the diagram that are drawing only: Agrupar / Separar carrying a bundle (`mux` / `demux`) and the busbar (`tie`). toNetlist drops them,
 * so the netlist of a text says nothing about them; the text keeps each one as a line of its `wires` section (docs/evlm/README.md, "Desenho").
 *
 * `bundleNetlist` is what lets the shared auto-layout draw the unifilar profile (docs/evlm/PLANO-REPRESENTACAO-UNIFILAR-SEP.md, Etapa U5): it adds
 * these blocks, as ordinary components with their nets, to a netlist whose group ports are kept (`S=bus`, a pin on phase A `p=bus.A`). Pure module.
 * @module fastsim/visual-blocks
 */
import { fromJSON, computeNets, componentPorts } from '../editor/document.js?v=1.1.183';
import { isBundleBlock } from '../editor/domains/fastsim.js?v=1.1.183';
import { groupsOf } from '../editor/port-profile.js?v=1.1.183';

/** Types a line of the `wires` section can draw. */
export const VISUAL_BLOCK_TYPES = Object.freeze(['mux', 'demux', 'busbar', 'phase_order', 'phase_select']);
/** Is this editor component drawing only (no line in the netlist)? A mux / demux of signals (a vector) is a component of the engine, not one of these. */
export const isVisualBlock = (c) => c?.type === 'busbar' || c?.type === 'phase_order' || c?.type === 'phase_select' || ((c?.type === 'mux' || c?.type === 'demux') && isBundleBlock(c.params ?? {}));
/** Bundle pin and member pins (in the order of the lines) of an Agrupar / Separar. */
const bundlePins = (c) => ({ bundle: c.type === 'mux' ? 'y' : 'u', members: Array.from({ length: Number(c.params.n) }, (_, i) => `${c.type === 'mux' ? 'u' : 'y'}${i + 1}`) });

/** Text nets on group ports of the unifilar profile: net -> set of conductors ('ABC'). `components` = {type, params, ports}. */
export function groupNetsOf(components) {
  const out = new Map();
  for (const c of components) for (const s of groupsOf(c.type, c.params)) if (c.ports?.[s.group] !== undefined) out.set(String(c.ports[s.group]), s.set);
  return out;
}

/**
 * Netlist for the auto-layout with the drawing-only blocks as components, or null when there is nothing unifilar to draw.
 *
 * One electrical net can be drawn in several pieces joined only through a bundle (two Separar blocks on one bus: phase A on both), and the
 * auto-layout wires together the pins of one net name. So each piece of the previous drawing `doc` keeps a net name of its own, which leaves
 * its wires as they are; a pin the text put on another net leaves its piece; and a bus whose conductor has pins and no block gets a Separar.
 * @param {Array} comps editor components {id, type, params, ports: {pin: text net}} with the group ports kept
 * @param {object|null} doc previous drawing (`eevl-editor-document`)
 * @param {object} registry
 * @param {{isShared?: (net: string) => boolean}} [o] `isShared`: nets drawn with one symbol per pin (ground, labels of a named meter), never split
 */
export function bundleNetlist(comps, doc, registry, { isShared = () => false } = {}) {
  const buses = groupNetsOf(comps), ids = new Set(comps.map((c) => c.id));
  let state = null;
  if (doc) { try { state = fromJSON(doc, registry).state; } catch { state = null; } }
  const blocks = (state?.components ?? []).filter((c) => isVisualBlock(c) && !ids.has(c.id));
  if (!buses.size && !blocks.length) return null;
  const textNet = new Map();                      // pin of the text -> its net
  for (const c of comps) for (const [p, n] of Object.entries(c.ports ?? {})) textNet.set(`${c.id}.${p}`, String(n));
  const nets = blocks.length ? computeNets(state, registry) : [], drawnNet = new Map();
  for (const n of nets) for (const p of n.ports) drawnNet.set(`${p.componentId}.${p.portId}`, n);
  const refsOf = (n) => n.ports.map((p) => `${p.componentId}.${p.portId}`);
  // the bus of each drawn bundle: the text net of its group ports (none: a bundle between two blocks, or an unwired one)
  const bundleName = new Map();
  for (const n of nets) if (n.kind === 'bundle') bundleName.set(n.id, refsOf(n).map((r) => textNet.get(r)).find((t) => buses.has(t)) ?? null);
  const busName = (n) => (n ? bundleName.get(n.id) ?? `~${n.id}` : undefined);   // an unwired pin has no net

  // classes: pieces (drawn scalar nets) that the bundles make one electrical net
  const parent = new Map(), find = (a) => { while (parent.has(a)) a = parent.get(a); return a; };
  const union = (a, b) => { const x = find(a), y = find(b); if (x !== y) parent.set(y, x); };
  const pieces = new Map();                       // drawn net id -> {net, blockRefs}
  const conductor = new Map();                    // class node of a named conductor -> `bus.A`
  for (const b of blocks) {
    if (b.type === 'busbar') continue;
    const { bundle, members } = bundlePins(b), bn = drawnNet.get(`${b.id}.${bundle}`), name = bn ? bundleName.get(bn.id) : null;
    members.forEach((m, i) => {
      const node = bn ? `b:${bn.id}#${i}` : `b:${b.id}#${i}`, piece = drawnNet.get(`${b.id}.${m}`);
      if (name && buses.get(name)?.[i]) conductor.set(node, `${name}.${buses.get(name)[i]}`);
      if (!piece) return;
      if (!pieces.has(piece.id)) pieces.set(piece.id, { net: piece, blockRefs: [] });
      pieces.get(piece.id).blockRefs.push([`${b.id}.${m}`, node]);
      union(node, `p:${piece.id}`);
    });
  }
  // the text net of each class: the conductor of its bus, else the net most of its pins have
  const target = new Map(), votes = new Map();
  for (const [node, t] of conductor) if (!target.has(find(node))) target.set(find(node), t);
  for (const [id, p] of pieces) {
    const v = votes.get(find(`p:${id}`)) ?? new Map();
    for (const r of refsOf(p.net)) if (textNet.has(r)) v.set(textNet.get(r), (v.get(textNet.get(r)) ?? 0) + 1);
    votes.set(find(`p:${id}`), v);
  }
  for (const [k, v] of votes) if (!target.has(k) && v.size) target.set(k, [...v].sort((a, b) => b[1] - a[1])[0][0]);

  const netName = new Map(textNet), main = new Set(), served = new Set();   // served: `bus.A` with a pin of a block on it
  for (const [id, p] of pieces) {
    const k = find(`p:${id}`), t = target.get(k) ?? `~${k}`;
    // the first piece of a class carries the name itself, so pins without a piece and other classes of the same net join it
    const name = isShared(t) || !main.has(k) ? t : `${t}|${id}`;
    main.add(k);
    for (const [r, node] of p.blockRefs) {
      const own = conductor.get(node);
      if (own !== undefined && own !== t) continue;   // two buses that shared this wire: the text tells them apart, so the second leaves it
      netName.set(r, name);
      if (own === t) served.add(t);
    }
    for (const r of refsOf(p.net)) if (textNet.get(r) === t) netName.set(r, name);
  }
  const extra = blocks.map((b) => {
    const ports = {}, bundle = b.type === 'busbar' ? null : bundlePins(b).bundle;
    for (const { id: pin, manual } of componentPorts(registry, b)) {   // the pins of a busbar are one node: computeNets gives them the same net
      if (manual) continue;   // the pins only for wiring by hand have no name in the text
      const ref = `${b.id}.${pin}`, net = bundle === null || pin === bundle ? busName(drawnNet.get(ref)) : netName.get(ref);
      if (net !== undefined) ports[pin] = net;
    }
    return { id: b.id, type: b.type, params: { ...b.params }, ports };
  });
  // conductors of a bus with pins on them and no block that brings them out: a free pin of a block already on the bus, else a new Separar
  const wanted = new Map();
  for (const t of new Set(textNet.values())) {
    const dot = t.lastIndexOf('.'), bus = t.slice(0, dot), i = dot > 0 && buses.has(bus) ? buses.get(bus).indexOf(t.slice(dot + 1)) : -1;
    if (i >= 0 && !served.has(t)) wanted.set(bus, [...(wanted.get(bus) ?? []), [i, t]]);
  }
  const taken = new Set([...ids, ...(state?.components ?? []).map((c) => c.id)]);
  let k = 1;
  for (const [bus, list] of wanted) {
    let fresh = null;
    for (const [i, t] of list) {
      const free = extra.find((b) => b.type !== 'busbar' && b !== fresh && b.ports[bundlePins(b).bundle] === bus && b.ports[bundlePins(b).members[i]] === undefined);
      if (free) { free.ports[bundlePins(free).members[i]] = t; continue; }
      if (!fresh) {
        while (taken.has(`SP${k}`)) k++;
        taken.add(`SP${k}`);
        fresh = { id: `SP${k}`, type: 'demux', params: { n: buses.get(bus).length, as: 'bundle', conductors: buses.get(bus) }, ports: { u: bus } };
        extra.push(fresh);
      }
      fresh.ports[`y${i + 1}`] = t;
    }
  }
  const out = comps.map((c) => ({ ...c, ports: Object.fromEntries(Object.keys(c.ports ?? {}).map((p) => [p, netName.get(`${c.id}.${p}`)])) }));
  // a busbar nothing else is connected to any more has no net
  const all = [...out, ...extra];
  for (const b of extra) if (b.type === 'busbar' && !all.some((c) => c !== b && Object.values(c.ports).some((n) => Object.values(b.ports).includes(n)))) b.ports = {};
  return all;
}
