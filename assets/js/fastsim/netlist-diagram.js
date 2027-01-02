/**
 * FastSim adapter of the shared auto-layout (assets/../editor/auto-layout.js): turns the netlist of a model (docs/FAST-SIM.md section 9; text
 * models, docs/FAST-SIM-TEXT.md) into an editor diagram, from scratch or incrementally on top of an existing one. Pure module.
 * @module fastsim/netlist-diagram
 */
import { autoLayout, completeParams, isLayoutFailure, LayoutError, settleDrawing } from '../editor/auto-layout.js';
import { fastsimDomain, getSpec, LABEL_TYPES, canonicalMeterParams, MEASURE_TYPES } from '../editor/domains/fastsim.js?v=1.1.183';
import { createFastSimRegistry, getSubSpec } from './submodel.js';
import { sizedSubSpec } from '../editor/domains/fastsim-display-areas.js?v=1.1.183';
import { valueText } from '../editor/domains/fastsim-view.js?v=1.1.183';
import { toNetlist } from './model.js';
import { bundleNetlist, groupNetsOf, isVisualBlock, VISUAL_BLOCK_TYPES } from './visual-blocks.js?v=1.1.183';
import { isFastSimWidget, isFastSimCommand } from '../editor/domains/fastsim-widgets.js?v=1.1.183';
import { componentPorts, FORMAT } from '../editor/document.js?v=1.1.183';

const DESC = fastsimDomain.types;
const GROUND_TYPES = Object.freeze({ electrical: 'ground', mechanical: 'mech_ground', thermal: 'thermal_ground' });
const REFERENCE_NAMES = Object.freeze(['0', 'gnd', 'GND']);
const SEED = { sources: 2, electrical: 1 };
export const isGroundType = (t) => Object.values(GROUND_TYPES).includes(t);

/** Control pin of the components whose control signal can be written inside (`name` style): controlled sources and the switch (same table as model.js). */
const CONTROL_PIN = { vcontrolled: 'u', icontrolled: 'u', switch: 'g', switch_nc: 'g', switch_spdt: 'g' };
/**
 * Canonical netlist component (`port` + portKind) -> editor component description.
 * The engine's voltage sensor (canonical voltmeter, grounded=1 or not) is the editor type `voltmeter` (canonicalMeterParams): the circle has its output when `v` is connected
 * or when it says `output=1` (the pin kept with nothing connected);
 * a named style has no signal pin, its `v` net (= its name) is drawn with net labels of that name; a `v` on another net keeps the circle.
 * The current sensor (canonical ammeter) is the editor `ammeter` likewise: circle with output when `i` is connected or `output=1`; the arrow has no pin
 * (labels with its name); the Hall sensor always has its pin. A controlled source with its signal written inside (`symbolStyle=name`) has no pin either.
 */
const toEditorComponent = (c) => {
  if (c.type === 'port') return { id: c.id, type: 'port', params: { name: String(c.params?.name ?? ''), portKind: c.params?.portKind ?? 'e', ...(c.params?.conductors ? { conductors: String(c.params.conductors) } : {}), ...(c.params?.control ? Object.fromEntries(['control', 'outputs', 'states', 'edge', 'runAtStart'].filter((k) => c.params[k] !== undefined).map((k) => [k, c.params[k]])) : {}) }, ports: c.ports };
  const meter = canonicalMeterParams(c.type, c.params ?? {});
  if (meter && c.type === 'ammeter') {
    const ports = { ...(c.ports ?? {}) };
    // the arrow has no pin: its net (= its name) is reached through labels with the name; an `i` on another net keeps a circle with output.
    // The Hall sensor keeps its pin (its net is the one with its name when it has one).
    if (meter.symbolStyle === 'arrow' && ports.i !== undefined && ports.i === meter.name) delete ports.i;
    else if (meter.symbolStyle === 'arrow' && ports.i !== undefined) { meter.symbolStyle = 'circle'; delete meter.name; }
    if (meter.symbolStyle === 'hall' && meter.name && ports.i !== undefined && ports.i !== meter.name) delete meter.name;
    meter.output = meter.symbolStyle === 'circle' && (ports.i !== undefined || meter.output);
    return { id: c.id, type: 'ammeter', params: meter, ports };
  }
  if (meter) {
    const ports = { ...(c.ports ?? {}) }, named = meter.symbolStyle === 'name' || meter.symbolStyle === 'signs';
    // a named meter has no pin: its signal net (named after it) is reached through labels with the name (buildDiagram: namedNets)
    if (named && ports.v !== undefined && ports.v === meter.name) delete ports.v;
    else if (named && ports.v !== undefined) meter.symbolStyle = meter.symbolStyle === 'signs' ? 'differential' : 'circle';
    // output: v connected, or `output=1` (pin kept with nothing on v)
    meter.output = (meter.symbolStyle === 'circle' || meter.symbolStyle === 'differential') && (ports.v !== undefined || meter.output);
    return { id: c.id, type: 'voltmeter', params: meter, ports };
  }
  if (CONTROL_PIN[c.type] && c.params?.symbolStyle === 'name') {
    // the signal written inside: no pin; its net (= the signal) is reached through labels with that name (buildDiagram: namedNets). A `u` on another
    // net keeps the pin.
    const ports = { ...(c.ports ?? {}) }, params = { ...c.params };
    const pin = CONTROL_PIN[c.type];
    if (ports[pin] === undefined || ports[pin] === params.signal) delete ports[pin]; else params.symbolStyle = 'pin';
    return { id: c.id, type: c.type, params, ports };
  }
  if (c.type === 'dtf' || c.type === 'dss' || c.type === 'dintegrator' || c.type === 'dfilter') return { id: c.id, type: { dtf: 'tf', dss: 'ss', dintegrator: 'integrator', dfilter: 'filter' }[c.type], params: { ...c.params, domain: c.params?.dmethod ? 'discretized' : 'discrete' }, ports: c.ports ?? {} };   // the engine's discrete forms are tf / ss with domain=discrete in the editor
  if (c.type === 'pid' && c.params?.domain === undefined) {   // engine form: Ts > 0 with dmethod = discretized, Ts > 0 alone = discrete, otherwise continuous
    const { Ts, offset, dmethod, wc, ...rest } = c.params ?? {};
    const sampled = Ts !== undefined && String(Ts).trim() !== '' && String(Ts).trim() !== '0';
    const domain = !sampled ? 'continuous' : dmethod ? 'discretized' : 'discrete';
    return { id: c.id, type: 'pid', params: { ...rest, domain, ...(sampled ? { Ts, ...(offset !== undefined ? { offset } : {}), ...(dmethod ? { dmethod } : {}), ...(wc !== undefined && dmethod === 'prewarp' ? { wc } : {}) } : {}) }, ports: c.ports ?? {} };
  }
  if (c.type === 'zpk' || c.type === 'rpk') {   // series / parallel layouts of the editor's tf; Ts > 0 with dmethod = discretized, Ts > 0 alone = discrete
    const { Ts, offset, dmethod, wc, ...rest } = c.params ?? {};
    const sampled = Ts !== undefined && String(Ts).trim() !== '' && String(Ts).trim() !== '0';
    const domain = !sampled ? 'continuous' : dmethod ? 'discretized' : 'discrete';
    return { id: c.id, type: 'tf', params: { ...rest, form: c.type === 'zpk' ? 'zpk' : 'parallel', formSeen: c.type === 'zpk' ? 'zpk' : 'parallel', domain, ...(sampled ? { Ts, ...(offset !== undefined ? { offset } : {}), ...(dmethod ? { dmethod } : {}), ...(wc !== undefined && dmethod === 'prewarp' ? { wc } : {}) } : {}) }, ports: c.ports ?? {} };
  }
  if (MEASURE_TYPES.includes(c.type)) {   // engine form -> editor: a measurement block with Ts is the discrete domain (normalizeComponent dropped `domain`), as dtf -> tf above
    const Ts = c.params?.Ts, discrete = Ts !== undefined && String(Ts).trim() !== '' && Number(Ts) !== 0;
    return { id: c.id, type: c.type, params: { ...c.params, domain: discrete ? 'discrete' : 'continuous' }, ports: c.ports ?? {} };
  }
  return { id: c.id, type: c.type, params: c.params ?? {}, ports: c.ports ?? {} };
};

/**
 * Editor document that restores the wiring of a text model (`wiring` section) on top of its netlist and `layout`; null when the layout does
 * not cover every instance. The result is a candidate `previous` for autoLayout, which keeps what is consistent with the netlist.
 */
export function documentFromWiring(netlistComps, layout, wiring, registry, regions = []) {
  if (!wiring) return null;
  const comps = [], blocks = (wiring.blocks ?? []).filter((b) => VISUAL_BLOCK_TYPES.includes(b.type));
  for (const c of netlistComps) {
    const L = layout?.[c.id];
    if (!L) { if (isGroundType(c.type) || blocks.length) continue; return null; }   // with drawing-only blocks, which only the drawing has, what is stored is kept and the rest is placed
    const d = registry.getType(c.type);
    comps.push({ id: c.id, type: c.type, domainId: d.domainId, position: { x: L.x, y: L.y }, rotation: [0, 90, 180, 270].includes(L.rotation) ? L.rotation : 0, mirror: !!L.mirror, ...(c.disabled ? { disabled: true } : {}), ...(c.bypass ? { bypass: true } : {}), ...(c.group ? { group: c.group } : {}), params: completeParams(registry, c.type, c.params) });
  }
  for (const b of blocks) {
    comps.push({ id: b.id, type: b.type, domainId: registry.getType(b.type).domainId, position: { x: b.x, y: b.y }, rotation: [0, 90, 180, 270].includes(b.rotation) ? b.rotation : 0, mirror: !!b.mirror, params: completeParams(registry, b.type, b.params) });
  }
  const portMaps = new Map();   // former label types (goto/from...) -> `label`, with their port renamed
  for (const l0 of wiring.labels ?? []) {
    const al = !registry.hasType(l0.type) && registry.resolveAlias ? registry.resolveAlias(l0.type) : null;
    const l = al && LABEL_TYPES.includes(al.type) ? { ...l0, type: al.type } : l0;
    if (al?.portMap) portMaps.set(l.id, al.portMap);
    if (!registry.hasType(l.type) || !LABEL_TYPES.includes(l.type)) continue;
    const d = registry.getType(l.type);
    comps.push({ id: l.id, type: l.type, domainId: d.domainId, position: { x: l.x, y: l.y }, rotation: [0, 90, 180, 270].includes(l.rotation) ? l.rotation : 0, mirror: !!l.mirror, params: { [d.netLabel.param]: l.name } });
  }
  const fixEnd = (e) => (e && portMaps.get(e.componentId)?.[e.portId] ? { ...e, portId: portMaps.get(e.componentId)[e.portId] } : e);
  let wires = (wiring.wires ?? []).map((w) => ({ id: w.id, from: fixEnd(w.from), to: fixEnd(w.to), vertices: (w.via ?? []).map((p) => ({ x: p.x, y: p.y })) }));
  if (blocks.length) {   // a wire of a component that is not placed, or of a pin it no longer has, is routed again
    const pins = new Map(comps.map((c) => [c.id, new Set(componentPorts(registry, c).map((p) => p.id))]));
    wires = wires.filter((w) => [w.from, w.to].every((e) => e?.componentId === undefined || pins.get(e.componentId)?.has(e.portId)));
  }
  // the SEP regions of the text come along so that the wires can be checked against them (a 45° wire is valid only between members of one region)
  for (const r of regions) if (r?.type === 'sep_region') comps.push(r);
  return {
    format: 'eevl-editor-document', version: 5, domain: 'fastsim', components: comps,
    junctions: (wiring.junctions ?? []).map((j) => ({ id: j.id, position: { x: j.x, y: j.y } })),
    wires,
    meta: {}, counters: { component: {}, wire: 0, junction: 0 },
  };
}

/**
 * Diagram for the netlist of `model` ({netlist, layout?, wiring?}) with the submodel library `subs`.
 * @param {{model:object, previous?:object|null, subs?:object, router?:'grid'|'pair', overrides?:object, branches?:boolean, hierarchy?:boolean}} a
 * @returns {{diagram:object, stats:object, warnings:string[], diagnostics:{code:string, severity:string, params:object}[]}}  throws if the connectivity cannot be reproduced.
 *   A diagnostic of severity 'error' means that the drawing breaks a hard rule: it is for inspection and must not be installed (text-model.js, mergeTextIntoModel).
 */
export function buildDiagram(args) {
  const { model, previous = null, subs = {} } = args, registry = createFastSimRegistry(subs);
  const nl = toNetlist({ netlist: model.netlist }, registry, { keepGroups: true });
  const visual = (model.wiring?.blocks?.length ?? 0) > 0 || (previous?.components ?? []).some(isVisualBlock);
  if (!visual && !groupNetsOf(nl.components, registry).size) return layoutNetlist(args, registry, toNetlist({ netlist: model.netlist }, registry), false);
  // unifilar profile, or a drawing with Agrupar / Separar / busbar: the drawing must give the connections of the text once its bundles are taken apart
  const flat = toNetlist({ netlist: model.netlist }, registry);
  try {
    const r = layoutNetlist(args, registry, nl, true);
    if (!connectionsEqual(flat, toNetlist({ diagram: r.diagram }, registry))) throw new LayoutError('bundles', 'the bundles do not give the connections of the text');
    return r;
  } catch (e) {
    if (!isLayoutFailure(e)) throw e;   // only a drawing that failed is drawn in another way
    const r = layoutNetlist({...args, hierarchy:false}, registry, flat, false);   // the conventional profile draws the same circuit
    return { ...r, warnings: [`unifilar layout failed (${e.message}); conventional pins drawn`, ...r.warnings] };
  }
}
/** Same partition of the pins into nets, seen from the pins both netlists have (ground symbols, drawn one per pin, only mark the reference). */
function connectionsEqual(a, b) {
  const partition = (nl) => {
    const nets = new Map(), ref = new Set(REFERENCE_NAMES);
    for (const c of nl.components) if (isGroundType(c.type)) for (const n of Object.values(c.ports ?? {})) ref.add(String(n));
    for (const c of nl.components) if (!isGroundType(c.type)) for (const [p, n] of Object.entries(c.ports ?? {})) { const k = ref.has(String(n)) ? '0' : String(n); nets.set(k, [...(nets.get(k) ?? []), `${c.id}.${p}`]); }
    return [...nets].filter(([k, pins]) => k === '0' || pins.length > 1).map(([k, pins]) => `${k === '0' ? '0 ' : ''}${pins.sort().join(' ')}`).sort().join('\n');
  };
  return partition(a) === partition(b);
}
/** Size of the body of a component; an instance is the size of the frame its values choose (stretched, one-line: D13). */
export function bodySize(c) { const sub = getSubSpec(c.type), s = getSpec(c.type, c.params) ?? (sub ? sizedSubSpec(sub, c.params) : null) ?? DESC[c.type]; return { W: s?.W ?? 60, H: s?.bodyH ?? s?.H ?? 40, ...(s?.bodyH !== undefined ? { y0: s.bodyY } : {}) }; }
/** `settleDrawing` (editor/auto-layout.js) for a FastSim diagram: a move keeps the domain rules, by routing the wires again, or is refused. */
export function settleDiagram({ before, after, ...args }) {   // `before` and `after`: documents, or states of the editor
  const document = (x) => (x && !x.format ? { format: FORMAT, ...x } : x);
  return settleDrawing({ ...args, before: document(before), after: document(after), options: { sizeOf: bodySize, domain: 'fastsim' } });
}
function layoutNetlist({ model, previous = null, router = 'grid', orient = true, priority = true, branches = true, hierarchy = false, phaseTimes = false }, registry, nl, bundles) {
  let comps = nl.components.map((c) => ({ ...toEditorComponent(c), ...(c.disabled ? { disabled: true } : {}), ...(c.bypass ? { bypass: true } : {}), ...(c.group ? { group: c.group } : {}) }));
  const fromWiring = documentFromWiring(comps, model.layout, model.wiring, registry, model.drawings);
  const sizeOf = bodySize;
  const seedPriority = (c) => SEED[getSpec(c.type, c.params)?.cat] ?? 0;
  // nets published by named meters without a pin (voltmeter name / signs, ammeter arrow): their consumers get a label with the meter's name
  const namedNets = new Set(comps.filter((c) => (c.type === 'voltmeter' && ['name', 'signs'].includes(c.params.symbolStyle) && c.ports.v === undefined)
    || (c.type === 'ammeter' && c.params.symbolStyle === 'arrow' && c.ports.i === undefined)).map((c) => c.params.name));
  // ... and so do the nets of the signals written inside controlled sources (no pin): the producer and the other consumers get a label with that name
  for (const c of comps) if (CONTROL_PIN[c.type] && c.params.symbolStyle === 'name' && c.ports[CONTROL_PIN[c.type]] === undefined) namedNets.add(c.params.signal);
  if (bundles) {
    const shared = new Set([...REFERENCE_NAMES, ...namedNets, ...comps.filter((c) => isGroundType(c.type)).flatMap((c) => Object.values(c.ports))]);
    comps = bundleNetlist(comps, fromWiring ?? previous, registry, { isShared: (n) => shared.has(n) }) ?? comps;
  }
  // the text that the view writes beside a component (name and value), for the late placement of labels of the hierarchical profile
  const textItems = (c) => (LABEL_TYPES.includes(c.type) || isGroundType(c.type) || isFastSimWidget(c.type) ? [] : [c.id, valueText(c)].filter(Boolean));
  const run = (kind) => autoLayout({
    registry, netlist: { components: comps }, previous: fromWiring ?? previous, positions: model.layout ?? {},
    options: { sizeOf, groundTypes: GROUND_TYPES, referenceNames: REFERENCE_NAMES, seedPriority, orient, priority, router: kind, domain: 'fastsim', namedNets, branches, textItems,
      phaseTimes: !!phaseTimes,
      hierarchy: hierarchy && !bundles && !model.wiring && !(model.drawings ?? []).some(c => c.type === 'sep_region'),
      widgetRole: c => isFastSimWidget(c.type) ? (isFastSimCommand(c.type) ? 'widget-control' : 'widget-result') : undefined },
  });
  let r, extra = [];
  try { r = run(router); } catch (e) {
    // the grid router can leave a wire touching a foreign pin (verification fails): retry with the simple pair router before giving up
    if (router === 'pair' || !isLayoutFailure(e)) throw e;
    try { r = run('pair'); extra = [`grid layout failed (${e.message}); simple routing used`]; } catch (e2) { throw isLayoutFailure(e2) ? e : e2; }
  }
  // with a stored drawing, the components keep the order of the text (the layout appends ground symbols after the rest), so saving
  // the model again gives the same text
  if (fromWiring && r.document?.components) {
    const order = new Map(fromWiring.components.map((c, i) => [c.id, i]));
    const at = (c) => order.get(c.id) ?? Infinity;
    r.document.components = r.document.components.map((c, i) => [c, i]).sort((a, b) => (at(a[0]) - at(b[0])) || (a[1] - b[1])).map(([c]) => c);
  }
  return { diagram: r.document, stats: r.stats, warnings: [...r.warnings, ...extra], diagnostics: r.diagnostics };
}
