import test from 'node:test';
import assert from 'node:assert/strict';
import {extractDirectives, stepValues, setElementValue, STEP_LIMITS} from '../assets/js/circuits/netlist-directives.js';
import {parseMeasure, evaluateMeasures, interpolate, crossing} from '../assets/js/circuits/measure.js';
import {splitTokens} from '../assets/js/circuits/netlist-expand.js';
import {runCircuitAnalysis} from '../assets/js/circuits/analysis-core.js';

const near = (a, b, tol = 1e-6) => assert.ok(Math.abs(a - b) <= tol * Math.max(1, Math.abs(b)), `${a} != ${b}`);
const run = (kind, netlist, extra = {}) => runCircuitAnalysis({kind, netlist, ...extra});
const pm = (card) => parseMeasure(splitTokens(card));
const code = (fn) => { try { fn(); } catch (e) { return e.subcode ?? e.code ?? e.message; } return null; };

test('stepValues: lin, dec, oct, list and the limits', () => {
  assert.deepEqual(stepValues({sweep: 'lin', start: 1, stop: 3, inc: 1}), [1, 2, 3]);
  assert.equal(stepValues({sweep: 'lin', start: 0, stop: 1, inc: 0.1}).length, 11);
  const dec = stepValues({sweep: 'dec', start: 10, stop: 1000, inc: 2});
  assert.equal(dec.length, 5); near(dec[1], 10 * Math.sqrt(10)); near(dec[4], 1000);
  assert.deepEqual(stepValues({sweep: 'oct', start: 1, stop: 4, inc: 1}).map((x) => +x.toFixed(9)), [1, 2, 4]);
  assert.deepEqual(stepValues({list: [3, 1]}), [3, 1]);
  assert.equal(code(() => stepValues({sweep: 'lin', start: 3, stop: 1, inc: 1})), 'step-range');
  assert.equal(code(() => stepValues({sweep: 'lin', start: 0, stop: 1, inc: 0})), 'step-range');
  assert.equal(code(() => stepValues({sweep: 'dec', start: 0, stop: 10, inc: 3})), 'step-range');
  assert.equal(code(() => stepValues({sweep: 'lin', start: 0, stop: STEP_LIMITS.maxValues + 5, inc: 1})), 'step-limit');
});

test('extractDirectives: cards are parsed and blanked (line numbers stay), continuation lines folded, errors carry the line', () => {
  const t = 'title\nV1 a 0 1\n.step param rb 1k 3k\n+ 1k\n.meas tran peak MAX v(a)\n.ic v(a)=1 V(b)=2m\n.nodeset v(a)=0.5\nR1 a 0 {rb}\n.end\n';
  const r = extractDirectives(t);
  assert.deepEqual(r.diagnostics, []);
  assert.equal(r.text.split('\n').length, t.split('\n').length);
  assert.deepEqual(r.step, {kind: 'param', name: 'rb', values: [1000, 2000, 3000], sweep: 'lin'});
  assert.equal(r.measures[0].name, 'peak'); assert.equal(r.measures[0].line, 5);
  assert.deepEqual(r.ic, {a: 1, b: 0.002}); assert.deepEqual(r.nodeset, {a: 0.5});
  assert.ok(!/\.(step|meas|ic|nodeset)/i.test(r.text.replace(/^\*$/gm, '')));
  const bad = extractDirectives('t\n.step R1 1 2 1\n.step param x list 1 2\n.meas tran m BOGUS v(a)\n.ic a=1\n.end\n');
  assert.deepEqual(bad.diagnostics.map((d) => [d.line, d.code]), [[3, 'duplicate-step'], [4, 'meas-func'], [5, 'ic-syntax']]);
  assert.deepEqual(extractDirectives('t\n.step R1 1 2\n.end\n').diagnostics.map((d) => d.code), ['step-syntax']);
  assert.equal(extractDirectives('t\n.step lin param x 1 5 2\n.end').step.values.length, 3);
  assert.deepEqual(extractDirectives('t\n.step x list 1 2 4\n.end').step, {kind: 'param', name: 'x', values: [1, 2, 4], sweep: 'list'});
});

test('.print tran expressions return computed voltage and current traces',()=>{
 const netlist='print probes\nV1 in 0 PULSE(0 5 0 1n 1n 10u 20u)\nR1 in out 1k\nC1 out 0 1n\n.print tran {v(out)+6} v(in,0) i(V1)\n.tran 1u 4u\n.end\n';
 const {result,print}=run('tran',netlist);
 assert.ok(result.converged,result.reason);
 assert.equal(print.length,3);
 assert.equal(print[0].expression,'v(out)+6');
 assert.equal(print[0].values.length,result.time.length);
 near(print[0].values[0],6);
 near(print[1].values[0],0);
 assert.ok([...print[2].values].every(Number.isFinite));
});

test('setElementValue: R/C/L value field, V/I DC value; waveform-only sources and missing elements are errors', () => {
  const t = 't\nR1 a b 1k\nC1 b 0 1u IC=0\nV1 a 0 DC 5 AC 1\nV2 c 0 3\nV3 d 0 SIN(0 1 1k)\nI1 0 b DC 1m\n.end\n';
  assert.match(setElementValue(t, 'R1', 2200), /^R1 a b 2200$/m);
  assert.match(setElementValue(t, 'C1', 1e-6), /^C1 b 0 0\.000001 IC=0$/m);
  assert.match(setElementValue(t, 'V1', 12), /^V1 a 0 DC 12 AC 1$/m);
  assert.match(setElementValue(t, 'v2', 4), /^V2 c 0 4$/m);
  assert.match(setElementValue(t, 'I1', 0.002), /^I1 0 b DC 0\.002$/m);
  assert.equal(code(() => setElementValue(t, 'V3', 1)), 'step-element');
  assert.equal(code(() => setElementValue(t, 'R9', 1)), 'step-element');
});

test('.meas parsing: the supported forms and clear errors', () => {
  assert.deepEqual(pm('.meas tran vmax MAX v(out) FROM=1m TO=2m'), {analysis: 'tran', name: 'vmax', op: 'MAX', signal: 'v(out)', from: 0.001, to: 0.002});
  assert.deepEqual(pm('.meas ac gain FIND vdb(out) AT=1k'), {analysis: 'ac', name: 'gain', op: 'FIND', signal: 'vdb(out)', at: 1000});
  assert.deepEqual(pm('.meas tran t50 WHEN v(out)=2.5 FALL=2'), {analysis: 'tran', name: 't50', op: 'WHEN', signal: 'v(out)', value: 2.5, dir: -1, n: 2});
  const d = pm('.meas tran dly TRIG v(in) VAL=2.5 RISE=1 TARG v(out) VAL=2.5 RISE=1');
  assert.equal(d.op, 'TRIG'); assert.equal(d.targ.signal, 'v(out)'); assert.equal(d.trig.dir, 1);
  assert.equal(code(() => pm('.meas op x MAX v(a)')), 'meas-kind');
  assert.equal(code(() => pm('.meas tran 9x MAX v(a)')), 'meas-name');
  assert.equal(code(() => pm('.meas tran x FOO v(a)')), 'meas-func');
  assert.equal(code(() => pm('.meas tran x MAX v(a) BAD=1')), 'meas-syntax');
  assert.equal(code(() => pm('.meas tran x WHEN v(a)=1 RISE=1 FALL=1')), 'meas-syntax');
  assert.equal(code(() => pm('.meas tran x TRIG v(a) VAL=1')), 'meas-syntax');
  assert.equal(code(() => pm('.meas tran x FIND v(a)')), 'meas-syntax');
});

test('measure kernels: interpolation, crossings, exact integrals of piecewise-linear signals', () => {
  assert.equal(interpolate([0, 1, 3], [0, 10, 30], 2), 20);
  assert.equal(crossing({x: [0, 1, 2, 3], y: [0, 2, 0, 2]}, 1, 1, 2), 2.5);
  assert.equal(crossing({x: [0, 1, 2, 3], y: [0, 2, 0, 2]}, 1, -1, 1), 1.5);
  const data = {x: [0, 1, 2], nodeVoltages: {a: [0, 2, 0]}, branchCurrents: {}};
  const val = (card) => evaluateMeasures([pm(card)], 'tran', data)[0];
  near(val('.meas tran m MAX v(a)').value, 2); near(val('.meas tran m PP v(a)').value, 2);
  near(val('.meas tran m INTEG v(a)').value, 2); near(val('.meas tran m AVG v(a)').value, 1);
  near(val('.meas tran m RMS v(a)').value, Math.sqrt(4 / 3));   // triangle 0-2-0: rms = 2/sqrt(3)
  near(val('.meas tran m AVG v(a) FROM=0 TO=1').value, 1);
  near(val('.meas tran m FIND v(a) AT=0.5').value, 1);
  assert.equal(val('.meas tran m WHEN v(a)=5').error, 'meas-no-crossing');
  assert.equal(val('.meas tran m MAX v(zz)').error, 'meas-signal');
  assert.equal(val('.meas tran m AVG v(a) FROM=0 TO=9').error, 'meas-window');
  assert.equal(val('.meas ac m MAX vdb(a)').error, 'meas-kind');
});

const RC = (extra = '') => `rc step\nV1 in 0 PULSE(0 5 0 1n 1n 1 2)\nR1 in out 1k\nC1 out 0 1u\n${extra}.tran 10u 6m\n.end\n`;
test('.meas on a transient: values, 10-90 % rise time and 63 % crossing of an RC charge (tau = 1 ms)', () => {
  const r = run('tran', RC('.meas tran vend FIND v(out) AT=5m\n.meas tran t63 WHEN v(out)=3.16060279 RISE=1\n.meas tran rise TRIG v(out) VAL=0.5 RISE=1 TARG v(out) VAL=4.5 RISE=1\n.meas tran vmax MAX v(out)\n.meas ac skipped MAX vdb(out)\n'));
  assert.equal(r.measures.length, 4); assert.ok(r.measures.every((m) => m.error === undefined), JSON.stringify(r.measures));
  const by = Object.fromEntries(r.measures.map((m) => [m.name, m.value]));
  near(by.vend, 5 * (1 - Math.exp(-5)), 3e-3); near(by.t63, 1e-3, 1e-2); near(by.rise, 1e-3 * Math.log(9), 2e-2); near(by.vmax, 5 * (1 - Math.exp(-6)), 3e-3);
  assert.equal(r.steps, undefined);
});

test('.meas on AC and DC: cut-off frequency of an RC low-pass and a divider read at a sweep point', () => {
  const ac = run('ac', 'lp\nV1 in 0 DC 0 AC 1\nR1 in out 1k\nC1 out 0 159.155n\n.meas ac fc WHEN vdb(out)=-3.0103 FALL=1\n.meas ac g10 FIND vdb(out) AT=10\n.ac dec 50 10 100k\n.end\n');
  assert.ok(ac.measures.every((m) => !m.error), JSON.stringify(ac.measures));
  near(ac.measures[0].value, 1000, 0.01); near(ac.measures[1].value, 0, 0.01, 1e-3);
  const dc = run('dc', 'd\nV1 in 0 1\nR1 in out 1k\nR2 out 0 3k\n.meas dc vo FIND v(out) AT=8\n.end\n', {options: {spec: {source: 'V1', start: 0, stop: 10, step: 1}}});
  near(dc.measures[0].value, 6);
});

test('.step param re-expands the netlist at every value; runs, measures and the first result are returned', () => {
  const t = 'divider\n.param rb=1k\nV1 in 0 12\nR1 in out 1k\nR2 out 0 {rb}\n.step param rb 1k 3k 1k\n.end\n';
  const r = run('op', t);
  assert.deepEqual(r.steps.values, [1000, 2000, 3000]); assert.equal(r.steps.kind, 'param'); assert.equal(r.steps.name, 'rb');
  near(r.steps.runs[0].result.nodeVoltages.out, 6); near(r.steps.runs[1].result.nodeVoltages.out, 8); near(r.steps.runs[2].result.nodeVoltages.out, 9);
  near(r.result.nodeVoltages.out, 6);
  // a dependent .param follows the stepped one
  const d = run('op', 'd\n.param a=1k\n.param b={a*2}\nV1 in 0 9\nR1 in out {a}\nR2 out 0 {b}\n.step param a list 1k 4k\n.end\n');
  near(d.steps.runs[0].result.nodeVoltages.out, 6); near(d.steps.runs[1].result.nodeVoltages.out, 6);   // ratio a : 2a never changes
  const bare = run('op', t.replace('.step param rb', '.step rb'));
  assert.equal(bare.steps.kind, 'param');
});

test('.step on an element (what the editor diagram can do): R, V, with .meas per step on a transient', () => {
  const el = run('op', 'divider\nV1 in 0 12\nR1 in out 1k\nR2 out 0 1k\n.step R2 1k 3k 1k\n.end\n');
  assert.equal(el.steps.kind, 'element'); near(el.steps.runs[2].result.nodeVoltages.out, 9);
  const v = run('op', 'divider\nV1 in 0 12\nR1 in out 1k\nR2 out 0 1k\n.step V1 list 2 4\n.end\n');
  near(v.steps.runs[1].result.nodeVoltages.out, 2);
  const tr = run('tran', RC('.step C1 1u 3u 1u\n.meas tran t63 WHEN v(out)=3.16060279 RISE=1\n'));
  assert.deepEqual(tr.steps.runs.map((x) => Math.round(x.measures[0].value * 1e4) / 1e4), [0.001, 0.002, 0.003]);   // t63 = R*C
});

test('.step errors: unknown parameter or element, wrong analysis data, waveform source', () => {
  assert.equal(code(() => run('op', 'd\nV1 a 0 1\nR1 a 0 1k\n.step param zz 1 2 1\n.end\n')), 'step-param-unknown');
  assert.equal(code(() => run('op', 'd\nV1 a 0 1\nR1 a 0 1k\n.step R9 1 2 1\n.end\n')), 'step-element');
  assert.equal(code(() => run('op', 'd\nV1 a 0 SIN(0 1 1k)\nR1 a 0 1k\n.step V1 1 2 1\n.end\n')), 'step-element');
  assert.throws(() => run('op', 'd\nV1 a 0 1\nR1 a 0 1k\n.meas tran m MAX v(a) FROM\n.end\n'), (e) => e.code === 'PARSE_ERROR' && e.lineNumber === 4);
});

test('.ic holds node voltages at t = 0 (with and without UIC); an unknown node is an error', () => {
  const t = (tran) => `rc discharge\nR1 out 0 1k\nC1 out 0 1u\n.ic v(out)=5\n.meas tran v1 FIND v(out) AT=1m\n${tran}\n.end\n`;
  const r = run('tran', t('.tran 10u 5m'));
  near(r.measures[0].value, 5 * Math.exp(-1), 1e-2);
  near(r.result.nodeVoltages.out[0], 5, 1e-6);
  // .ic and UIC both pin the capacitor's node: said clearly instead of a solver message
  assert.equal(code(() => run('tran', t('.tran 10u 5m UIC'))), 'IC_CONFLICT');
  // with a source in the circuit the node is forced in the initial operating point only
  const s = run('tran', 'rc\nV1 in 0 DC 10\nR1 in out 1k\nC1 out 0 1u\n.ic v(out)=2\n.meas tran v0 FIND v(out) AT=0\n.tran 10u 5m\n.end\n');
  near(s.measures[0].value, 2, 1e-6); near(s.result.nodeVoltages.out.at(-1), 10 - 8 * Math.exp(-5), 2e-2);
  assert.equal(code(() => run('tran', 'rc\nR1 out 0 1k\nC1 out 0 1u\n.ic v(zz)=1\n.tran 10u 1m\n.end\n')), 'IC_NODE');
});

test('.nodeset is only a starting guess: the operating point does not change, even with a wrong or unknown node', () => {
  const t = (n) => `diode\nV1 in 0 5\nR1 in a 1k\nD1 a 0 dm\n.model dm D(IS=1e-14)\n${n}.end\n`;
  const plain = run('op', t('')).result.nodeVoltages.a;
  near(run('op', t('.nodeset v(a)=0.7\n')).result.nodeVoltages.a, plain, 1e-6);
  near(run('op', t('.nodeset v(a)=-30 v(nope)=1\n')).result.nodeVoltages.a, plain, 1e-6);
  const sweep = run('dc', t('.nodeset v(a)=0.6\n'), {options: {spec: {source: 'V1', start: 1, stop: 5, step: 1}}});
  assert.equal(sweep.result.failed.length, 0);
});
