/**
 * DC sweep (`.dc <source> <start> <stop> <step>`): the nonlinear operating point (solveNonlinearDC) repeated while one independent V or I
 * source takes the values start, start+step, ... up to stop (inclusive within a relative 1e-9 of a step). The sweep never touches the
 * solver: each point is the same netlist with that source card rewritten as `NAME n+ n- DC <value>`, so diodes, MOSFETs and BJTs
 * behave exactly as in the operating point. A point that does not converge is retried with gmin and source stepping; the sweep keeps going
 * and reports the failed points (their values are NaN) instead of hiding them.
 */
import {solveNonlinearDC} from './nonlinear-dc.js';
import {parseNumber as parseSpiceNumber} from '../../vendor/spice-ts/solver/dist/parser/tokenizer.js';

export const DC_SWEEP_MAX_POINTS = 10001;
const err = (code, message) => Object.assign(new RangeError(message), {code});

/** Sweep values start, start+step, ..., stop. Throws RangeError (code DC_SWEEP_*) for a zero or wrong-signed step or too many points. */
export function dcSweepValues({start, stop, step}) {
  for (const [k, v] of Object.entries({start, stop, step})) if (typeof v !== 'number' || !Number.isFinite(v)) throw err('DC_SWEEP_NUMBER', `.dc ${k} must be a finite number`);
  if (step === 0) throw err('DC_SWEEP_STEP', '.dc step must not be zero');
  if (stop !== start && (stop - start) * step < 0) throw err('DC_SWEEP_STEP', '.dc step has the wrong sign for start -> stop');
  const n = stop === start ? 1 : Math.floor((stop - start) / step + 1e-9) + 1;
  if (n > DC_SWEEP_MAX_POINTS) throw err('DC_SWEEP_POINTS', `.dc has ${n} points (maximum ${DC_SWEEP_MAX_POINTS})`);
  return Float64Array.from({length: n}, (_, i) => start + i * step);
}

/** Parses the `.dc` card of a netlist text: {card, spec:{source,start,stop,step}|null, text: netlist without the card}. */
export function extractDcCard(netlist) {
  const lines = String(netlist).split('\n');
  let spec = null, card = null;
  const kept = lines.filter((ln) => {
    const t = ln.trim().split(/\s+/);
    if (!/^\.dc$/i.test(t[0] ?? '')) return true;
    if (spec) throw err('DC_SWEEP_SYNTAX', 'Only one .dc card is supported');
    if (t.length !== 5) throw err('DC_SWEEP_SYNTAX', 'Expected .dc <source> <start> <stop> <step>');
    card = ln.trim(); spec = {source: t[1], start: parseSpiceNumber(t[2]), stop: parseSpiceNumber(t[3]), step: parseSpiceNumber(t[4])};
    return false;
  });
  return {card, spec, text: kept.join('\n')};
}

/** The netlist with the card of `source` rewritten as a DC source of `value`. Throws DC_SWEEP_SOURCE when it is not an independent V or I card. */
export function withSourceValue(lines, sourceIndex, value) {
  const out = lines.slice(), t = out[sourceIndex].trim().split(/\s+/);
  out[sourceIndex] = `${t[0]} ${t[1]} ${t[2]} DC ${value}`;
  return out;
}

/**
 * @param {string} netlist text with one `.dc` card (or pass `spec`)
 * @param {{spec?:{source:string,start:number,stop:number,step:number}, options?:object}} [o]
 * @returns {{kind:'dc',source:string,sweep:Float64Array,converged:boolean,failed:number[],nodes:string[],nodeVoltages:object,branchCurrents:object}}
 */
export function solveDCSweep(netlist, {spec: given, options = {}} = {}) {
  const {spec: parsed, text} = extractDcCard(netlist), spec = given ?? parsed;
  if (!spec) throw err('DC_SWEEP_SYNTAX', 'No .dc card');
  const values = dcSweepValues(spec), lines = text.split('\n');
  const idx = lines.findIndex((ln) => { const t = ln.trim().split(/\s+/); return t[0]?.toLowerCase() === spec.source.toLowerCase() && /^[VI]/i.test(t[0]) && t.length >= 4; });
  if (idx < 0) throw err('DC_SWEEP_SOURCE', `.dc source "${spec.source}" is not an independent V or I source of the circuit`);
  const nodeVoltages = {}, branchCurrents = {}, failed = [];
  let nodes = null;
  values.forEach((v, k) => {
    const text2 = withSourceValue(lines, idx, v).join('\n');
    let r = solveNonlinearDC(text2, options);
    if (!r.converged) r = solveNonlinearDC(text2, {...options, gminStepping: true, sourceStepping: true});
    if (!nodes) {
      nodes = Object.keys(r.nodeVoltages);
      for (const n of nodes) nodeVoltages[n] = new Float64Array(values.length).fill(NaN);
      for (const b of Object.keys(r.branchCurrents)) branchCurrents[b] = new Float64Array(values.length).fill(NaN);
    }
    if (!r.converged) { failed.push(k); return; }
    for (const n of nodes) nodeVoltages[n][k] = r.nodeVoltages[n];
    for (const b of Object.keys(branchCurrents)) branchCurrents[b][k] = r.branchCurrents[b];
  });
  return {kind: 'dc', source: spec.source, sweep: values, converged: failed.length === 0, failed, nodes: nodes ?? [], nodeVoltages, branchCurrents};
}
