// A probe (V(R1) / I(R1) / V(N1) chosen in the properties) has the same shape as a meter: {id: 'I(R1)', kind, plus, minus} or, for a current,
// {source: '<0 V source in series>'}; `source` names the branch whose current is read (default: the meter's own id).
// Readings of the editor's meters (voltmeter, voltmeter to ground, ammeter) from analysis results. Pure: no DOM.
// A meter is an ordinary SPICE card (ammeter = `VAM.. a b DC 0`, voltmeters = a 1 TOhm resistor), so the solver needs nothing special:
// a voltmeter reads V(plus) - V(minus) (minus = ground for the probe), the ammeter reads the branch current of its 0 V source, positive
// when the current enters the + terminal and leaves through -.
export const METER_KIND = Object.freeze({voltmeter: 'volt', ammeter: 'amp'});
/**
 * Signal name of a named meter (voltmeter styles `name` / `signs`, ammeter styles `arrow` / `hall` with a name): the figures label its series with
 * it instead of the id.
 */
const signalOf = (c) => ((c.type === 'voltmeter' && ['name', 'signs'].includes(c.params?.symbolStyle)) || (c.type === 'ammeter' && ['arrow', 'hall'].includes(c.params?.symbolStyle))) && c.params?.name ? String(c.params.name) : null;
const key = (m) => m.signal ?? m.id;
const RAD_TO_DEG = 180 / Math.PI;
const lc = (s) => String(s).toLowerCase();

/**
 * Meters of a document: [{id, type, kind:'volt'|'amp', plus, minus, signal?}] (`signal`: the name of a named meter) with the node names (lower case) read from the netlist cards.
 * `components` = doc.state.components, `netlistText` = the netlist built from the same document.
 */
export function metersOf(components, netlistText) {
  const cards = new Map();
  for (const line of String(netlistText).split('\n')) { const t = line.trim().split(/\s+/); if (t.length >= 3 && !/^[*.;]/.test(t[0])) cards.set(lc(t[0]), t); }
  const out = [];
  for (const c of components) {
    const kind = METER_KIND[c.type], t = kind && cards.get(lc(c.id));
    const signal = t && signalOf(c);
    if (t) out.push({id: c.id, type: c.type, kind, plus: lc(t[1]), minus: lc(t[2]), ...(signal ? {signal} : {})});
  }
  return out;
}
const nodeV = (map, n) => (n === '0' ? 0 : map[n] ?? 0);

/** Operating point: Map id -> value (V or A). */
export function meterValues(op, meters) {
  const out = new Map();
  for (const m of meters) out.set(m.id, m.kind === 'volt' ? nodeV(op.nodeVoltages, m.plus) - nodeV(op.nodeVoltages, m.minus) : op.branchCurrents?.[m.source ?? m.id] ?? 0);
  return out;
}
/** Reading text with a few significant digits and the unit (noise below 1 pA / 1 pV reads as 0). */
export function readingText(value, kind, format) {
  const v = Math.abs(value) < 1e-12 ? 0 : Number(value.toPrecision(4));
  return format(v) + (kind === 'volt' ? 'V' : 'A');
}

/** Transient: {time, nodes:[ids], nodeVoltages:{id: series}} (a named voltmeter is keyed by its signal name) for the meters of one kind (shape of tranWaveformSpec's input). */
export function tranSignals(tran, meters, kind) {
  const list = meters.filter((m) => m.kind === kind), nodeVoltages = {};
  const zero = new Float64Array(tran.time.length);
  for (const m of list) {
    if (kind === 'amp') nodeVoltages[key(m)] = tran.branchCurrents?.[m.source ?? m.id] ?? zero;
    else { const p = tran.nodeVoltages[m.plus] ?? zero, q = tran.nodeVoltages[m.minus] ?? zero; nodeVoltages[key(m)] = Float64Array.from(p, (v, i) => v - q[i]); }
  }
  return {time: tran.time, nodes: list.map(key), nodeVoltages};
}
const unwrap = (rad) => { const out = []; let off = 0; rad.forEach((p, i) => { if (i) { const d = p + off - out[i - 1]; if (d > Math.PI) off -= 2 * Math.PI * Math.ceil((d - Math.PI) / (2 * Math.PI)); else if (d < -Math.PI) off += 2 * Math.PI * Math.ceil((-d - Math.PI) / (2 * Math.PI)); } out.push(p + off); }); return out; };
/** AC: {frequencies, nodes:[ids], magnitudeDb, phaseDeg} of the meters of one kind (complex difference for the voltmeters). */
export function acSignals(ac, meters, kind) {
  const list = meters.filter((m) => m.kind === kind), magnitudeDb = {}, phaseDeg = {}, n = ac.frequencies.length;
  const zero = new Array(n).fill(0);
  for (const m of list) {
    let re, im;
    if (kind === 'amp') { const b = ac.branchCurrents?.[m.source ?? m.id]; re = b?.re ?? zero; im = b?.im ?? zero; }
    else {
      const p = ac.phasors[m.plus] ?? {re: zero, im: zero}, q = ac.phasors[m.minus] ?? {re: zero, im: zero};
      re = Array.from(p.re, (v, i) => v - q.re[i]); im = Array.from(p.im, (v, i) => v - q.im[i]);
    }
    magnitudeDb[key(m)] = Array.from(re, (v, i) => 20 * Math.log10(Math.max(Math.hypot(v, im[i]), 1e-300)));
    phaseDeg[key(m)] = unwrap(Array.from(re, (v, i) => Math.atan2(im[i], v))).map((p) => p * RAD_TO_DEG);
  }
  return {frequencies: ac.frequencies, nodes: list.map(key), magnitudeDb, phaseDeg};
}

/**
 * Current-meter outputs of a netlist: Map node (lower case) -> ammeter id (the `VAM..` 0 V source, as written). An ammeter with a signal (circle with
 * output, arrow, hall) writes `H<id>_o <node> 0 <id> 1` (editor/domains/analog.js ammeterLines): the node carries the current through <id> as 1 V
 * per A (transresistance 1 ohm, ideal). Only that exact shape counts (an H card named after its control source plus `_o`, output to ground, r = 1);
 * any other CCVS is an ordinary component. Pure text scan: no solver, no document. The current-controlled sources of a later stage use this to
 * recognise a signal that is a measured current.
 */
export function currentMeterOutputs(netlistText) {
  const out = new Map();
  for (const line of String(netlistText).split('\n')) {
    const t = line.trim().split(/\s+/);
    if (t.length !== 5 || !/^h/i.test(t[0]) || t[2] !== '0' || lc(t[0]) !== lc(`h${t[3]}_o`) || !/^vam/i.test(t[3]) || Number(t[4]) !== 1) continue;
    out.set(lc(t[1]), t[3]);
  }
  return out;
}
/** The ammeter (`VAM..` id) whose signal output is `node` in `netlistText`, or null when `node` is not a current-meter output (see currentMeterOutputs). */
export function currentMeterOf(node, netlistText) { return currentMeterOutputs(netlistText).get(lc(node)) ?? null; }
