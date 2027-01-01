// Triggered Sample and Hold do FastSim (docs/FAST-SIM.md, `sample_hold`).
import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync, rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {runModel} from '../assets/js/fastsim/runner.js';
import {C, makeLoader} from './helpers/harness.mjs';
import {levelOf, isEdge, edgeKind, NO_LEVEL} from '../assets/js/fastsim/edge-detect.js';

const dir = mkdtempSync(join(tmpdir(), 'eevl-sh-')), loader = makeLoader(dir);
test.after(() => rmSync(dir, {recursive: true, force: true}));
const dt = 1e-4;
const ramp = C('R', 'ramp', {y: 'u'}, {slope: 1000, t0: 0});                     // u(t) = 1000 t
const clk = (extra = {}) => C('K', 'pulse', {y: 'clk'}, {timing: 'times', v1: 0, v2: 1, per: 4e-4, pw: 2e-4, td: 1e-4, ...extra});
const sh = (p = {}) => C('SH', 'sample_hold', {u: 'u', trigger: 'clk', y: 'y'}, p);
const probes = [C('P', 'probe', {u: 'y'}, {name: 'y'}), C('Pu', 'probe', {u: 'u'}, {name: 'u'})];
const run = (components, simulation = {}, onLog) => runModel({format: 'eevl-fastsim-model', version: 1, name: 'sh', netlist: {components: [...components, ...probes]}, simulation: {tStop: 1e-3, dt, decimation: 1, ...simulation}}, {}, {loader, onLog});
const vals = (r, n = 'y') => Array.from(r.signals[n].length === 1 ? r.signals[n][0] : r.signals[n]);

test('edge helpers: NaN false, first sample never an edge', () => {
  assert.equal(levelOf(NaN), 0); assert.equal(levelOf(0), 0); assert.equal(levelOf(-3), 1);
  assert.equal(isEdge(NO_LEVEL, 1, 'rising'), false);
  assert.equal(isEdge(0, 1, 'rising'), true); assert.equal(isEdge(1, 0, 'rising'), false);
  assert.equal(isEdge(1, 0, 'falling'), true);
  assert.throws(() => edgeKind('both', 'X'), /rising ou falling/);
});

test('continuous: captures on rising edge, holds, x0 before the first capture', async () => {
  const logs = [];
  const r = await run([ramp, clk(), sh({x0: 7})], {}, (x) => logs.push(x));
  const u = vals(r, 'u'), y = vals(r);
  assert.equal(y[0], 7);                                   // before first capture
  // the trigger rises at t = 1e-4 (k=1), 5e-4 (k=5), 9e-4 (k=9): held value = u at that step
  assert.ok(Math.abs(y[1] - u[1]) < 1e-12 && Math.abs(y[4] - u[1]) < 1e-12);
  assert.ok(Math.abs(y[5] - u[5]) < 1e-12 && Math.abs(y[8] - u[5]) < 1e-12);
  assert.ok(Math.abs(y[9] - u[9]) < 1e-12);
  assert.ok(logs.some((x) => x.includes('Sample and Hold contínuo')));
});
test('falling edge captures on the falling edge only', async () => {
  const r = await run([ramp, clk(), sh({edge: 'falling', x0: -1})]);
  const u = vals(r, 'u'), y = vals(r);
  assert.equal(y[1], -1); assert.equal(y[2], -1);
  assert.ok(Math.abs(y[3] - u[3]) < 1e-12);               // falls at t = 3e-4
  assert.ok(Math.abs(y[6] - u[3]) < 1e-12);
  assert.ok(Math.abs(y[7] - u[7]) < 1e-12);
});
test('trigger high from t=0 does not invent an edge; constant level never recaptures', async () => {
  const r = await run([ramp, C('K', 'constant', {y: 'clk'}, {value: 1}), sh({x0: 3})]);
  assert.deepEqual(new Set(vals(r)), new Set([3]));
});
test('discrete: trigger and data seen only at ticks of Ts; offset and held value between ticks', async () => {
  const Ts = 2e-4;
  const r = await run([ramp, clk(), sh({domain: 'discrete', Ts, x0: 5})]);
  assert.equal(r.rates.y.Ts, Ts);
  // ticks at 0, 2e-4, ...: trigger seen 0,1,0,1,0,1 -> edges at 2e-4 (u=0.2), 6e-4 (0.6), 1e-3 (1.0); x0 before
  const out = vals(r);
  assert.equal(out.length, 6);
  [5, 0.2, 0.2, 0.6, 0.6, 1].forEach((x, i) => assert.ok(Math.abs(out[i] - x) < 1e-12, `${i}: ${out[i]} vs ${x}`));
});
test('discrete: a trigger pulse entirely between ticks is not seen', async () => {
  const r = await run([ramp, C('K', 'pulse', {y: 'clk'}, {timing: 'times', v1: 0, v2: 1, per: 1, pw: 5e-5, td: 1e-4}), sh({domain: 'discrete', Ts: 2e-4, x0: 9})]);
  assert.deepEqual(new Set(vals(r)), new Set([9]));
});
test('invalid configuration: vector trigger, wrong x0, bad edge, inherited from continuous', async () => {
  await assert.rejects(() => run([ramp, C('V', 'constant', {y: 'clk'}, {value: '[1 0]'}), sh()]), /escalar/);
  await assert.rejects(() => run([ramp, clk(), sh({x0: '[1 2]'})]), /x0/);
  await assert.rejects(() => run([ramp, clk(), sh({edge: 'both'})]), /edge/);
  await assert.rejects(() => run([ramp, clk(), sh({domain: 'discrete', Ts: -1})]), /herdar/);
});
test('vector data: held per element', async () => {
  const r = await run([C('V', 'constant', {y: 'u'}, {value: '[1 2]'}), clk(), sh({x0: '[0 0]'})]);
  const y = r.signals.y;
  assert.equal(y.length, 2);
  assert.equal(y[0][1], 1); assert.equal(y[1][1], 2);
  assert.equal(y[0][0], 0);
});
test('bool data and int x0 validation', async () => {
  await assert.rejects(() => run([C('D', 'datatype', {u: 'u', y: 'i'}, {to: 'int'}), ramp, clk(), C('SH', 'sample_hold', {u: 'i', trigger: 'clk', y: 'y'}, {x0: 0.5})]), /inteiro/);
});

test('discrete Ts inherited from a sampled input equals the explicit Ts; continuous ignores Ts', async () => {
  const sampled = C('A', 'sampler', {u: 'clk0', y: 'clk'}, {Ts: 2e-4}), sampledU = C('B', 'sampler', {u: 'u0', y: 'u'}, {Ts: 2e-4});
  const base = [C('R0', 'ramp', {y: 'u0'}, {slope: 1000, t0: 0}), sampledU, C('K0', 'pulse', {y: 'clk0'}, {timing: 'times', v1: 0, v2: 1, per: 4e-4, pw: 2e-4, td: 1e-4})];
  const a = await run([...base, sampled, sh({domain: 'discrete', Ts: 2e-4})]);
  const b = await run([...base, sampled, sh({domain: 'discrete', Ts: -1})]);
  assert.deepEqual(vals(a), vals(b));
  assert.equal(b.rates.y.Ts, 2e-4);
  const c = await run([...base, sampled, sh({domain: 'continuous', Ts: 'semSentido', offset: 'x'})]);
  assert.ok(!c.rates.y);
});
test('text and diagram round trip keep edge, domain, x0 and inherited Ts', async () => {
  const {printModelText, parseModelText, mergeTextIntoModel} = await import('../assets/js/fastsim/text-model.js');
  const {toNetlist} = await import('../assets/js/fastsim/model.js');
  const {createFastSimRegistry} = await import('../assets/js/fastsim/submodel.js');
  const m = {format: 'eevl-fastsim-model', version: 1, name: 'sh', netlist: {components: [ramp, clk(), C('A', 'sampler', {u: 'clk', y: 'c2'}, {Ts: 1e-4}), C('SH', 'sample_hold', {u: 'u', trigger: 'c2', y: 'y'}, {edge: 'falling', domain: 'discrete', x0: 2, Ts: -1}), ...probes]}};
  const parsed = parseModelText(printModelText(m));
  assert.ok(parsed.ok, JSON.stringify(parsed.errors));
  const c = toNetlist(mergeTextIntoModel(null, parsed).model, createFastSimRegistry()).components.find((x) => x.id === 'SH');
  assert.equal(c.params.edge, 'falling'); assert.equal(c.params.domain, 'discrete');
  assert.equal(Number(c.params.x0), 2); assert.equal(Number(c.params.Ts), -1);
});

// ---- review of #1068: feedback, Ts validation, complex ports, offset, clocks not commensurate with dt ----
const vv = (r, n = 'y') => Array.from(r.signals[n].length === 1 ? r.signals[n][0] : r.signals[n]);
test('feedback y -> u compiles (pre-edge read of the register-dependent input) and counts one per edge; reverse declaration order gives the same result', async () => {
  const logs = [];
  const loop = () => [clk(), C('ONE', 'constant', {y: 'one'}, {value: 1}), C('ADD', 'sum', {u1: 'y', u2: 'one', y: 'u'}, {signs: '++'}), sh({x0: 0})];
  const a = await run(loop(), {}, (x) => logs.push(x));
  // edges at steps 1, 5, 9: y = 0, 1, 2, 3 after each
  assert.deepEqual(vals(a).map((x) => Math.round(x)), [0, 1, 1, 1, 1, 2, 2, 2, 2, 3, 3]);
  const b = await run(loop().reverse(), {});
  assert.deepEqual(vals(b), vals(a));
});
test('two S/H in a chain on a common clock: S2 reads the pre-edge y (shift), same result in either declaration order', async () => {
  const parts = () => [clk(), C('K1', 'constant', {y: 'u'}, {value: 5}), C('S1', 'sample_hold', {u: 'u', trigger: 'clk', y: 'y'}, {x0: 0}), C('S2', 'sample_hold', {u: 'y', trigger: 'clk', y: 'y2'}, {x0: 0}), C('P2', 'probe', {u: 'y2'}, {name: 'y2'})];
  const a = await run(parts(), {}), b = await run(parts().reverse(), {});
  assert.deepEqual(vals(a, 'y2'), vals(b, 'y2'));
  assert.deepEqual(vals(a, 'y2').slice(0, 7), [0, 0, 0, 0, 0, 5, 5]);   // S1 = 5 from the first edge (step 1); S2 takes 5 only at the second (step 5)
});
test('discrete Ts must be finite and positive after inheritance; continuous ignores Ts', async () => {
  for (const Ts of [0, -2, 'nan']) await assert.rejects(() => run([ramp, clk(), sh({domain: 'discrete', Ts})]), /Ts/);
  await assert.rejects(() => run([ramp, clk(), sh({domain: 'discrete', Ts: 2e-4, offset: 3e-4})]), /offset/);
  const c = await run([ramp, clk(), sh({domain: 'continuous', Ts: 0, offset: 'x'})]);
  assert.ok(!c.rates.y);
});
test('complex trigger is refused; complex data keeps real and imaginary parts, x0 on the real part', async () => {
  const cplx = [C('RE', 'ramp', {y: 're'}, {slope: 1000, t0: 0}), C('IM', 'constant', {y: 'im'}, {value: 2}), C('Z', 'real2complex', {re: 're', im: 'im', z: 'u'}, {})];
  await assert.rejects(() => run([...cplx, C('Z2', 'real2complex', {re: 're', im: 'im', z: 'clk'}, {}), sh()]), /trigger/);
  const r = await runModel({format: 'eevl-fastsim-model', version: 1, name: 'c', netlist: {components: [...cplx, clk(), sh({x0: 1}), C('P', 'probe', {u: 'y'}, {name: 'y'})]}, simulation: {tStop: 1e-3, dt, decimation: 1}}, {}, {loader});
  const re = Array.from(r.signals['y.re']), im = Array.from(r.signals['y.im']);
  assert.equal(re[0], 1); assert.equal(im[0], 0);                 // x0 = 1 + 0j before the first capture
  assert.ok(Math.abs(re[1] - 0.1) < 1e-12); assert.equal(im[1], 2);   // captured at the first edge (step 1)
  assert.ok(Math.abs(re[5] - 0.5) < 1e-12);
});
test('discrete with non-zero offset and a clock not commensurate with dt runs on its own schedule', async () => {
  const Ts = 1.5e-4, offset = 5e-5;
  const r = await run([ramp, clk(), sh({domain: 'discrete', Ts, offset, x0: 9})], {switchingEvents: true});
  assert.equal(r.rates.y.Ts, Ts); assert.equal(r.rates.y.offset, offset);
  const t = Array.from(r.times?.y ?? r.t);
  assert.ok(Math.abs(t[0] - offset) < 1e-12);
  assert.equal(vals(r)[0], 9);
});

// ---- second review of #1068: mutual feedback must not depend on declaration order ----
const pair = () => [clk(), C('A', 'sample_hold', {u: 'b', trigger: 'clk', y: 'a'}, {x0: 1}), C('B', 'sample_hold', {u: 'a', trigger: 'clk', y: 'b'}, {x0: 2}), C('Pa', 'probe', {u: 'a'}, {name: 'a'}), C('Pb', 'probe', {u: 'b'}, {name: 'b'})];
test('mutual S/H swap is the pre-edge swap and does not depend on declaration order', async () => {
  const runNoProbe = (comps) => runModel({format: 'eevl-fastsim-model', version: 1, name: 'r', netlist: {components: comps}, simulation: {tStop: 1e-3, dt, decimation: 1}}, {}, {loader});
  const a = await runNoProbe(pair()), b = await runNoProbe(pair().reverse());
  assert.deepEqual([vals(a, 'a').slice(0, 2), vals(a, 'b').slice(0, 2)], [[1, 2], [2, 1]]);   // first edge at step 1: a <- old b, b <- old a
  assert.deepEqual(vals(a, 'a'), vals(b, 'a')); assert.deepEqual(vals(a, 'b'), vals(b, 'b'));
  assert.deepEqual(vals(a, 'a').slice(0, 6), [1, 2, 2, 2, 2, 1]);   // second edge at step 5 swaps back
});
test('ring of three S/H rotates the values; external data at the edge tick is read at the tick, not one step late', async () => {
  const ring = [clk(), C('A', 'sample_hold', {u: 'c', trigger: 'clk', y: 'a'}, {x0: 1}), C('B', 'sample_hold', {u: 'a', trigger: 'clk', y: 'b'}, {x0: 2}), C('C3', 'sample_hold', {u: 'b', trigger: 'clk', y: 'c'}, {x0: 3}), C('Pa', 'probe', {u: 'a'}, {name: 'a'}), C('Pb', 'probe', {u: 'b'}, {name: 'b'}), C('Pc', 'probe', {u: 'c'}, {name: 'c'})];
  const runNoProbe = (comps) => runModel({format: 'eevl-fastsim-model', version: 1, name: 'r', netlist: {components: comps}, simulation: {tStop: 1e-3, dt, decimation: 1}}, {}, {loader});
  const r = await runNoProbe(ring), q = await runNoProbe(ring.slice().reverse());
  assert.deepEqual([vals(r, 'a')[1], vals(r, 'b')[1], vals(r, 'c')[1]], [3, 1, 2]);
  assert.deepEqual(vals(r, 'a'), vals(q, 'a'));
  // u steps 0 -> 7 exactly at the edge (t = 1e-4): the captured value is 7
  const ext = await run([clk(), C('U', 'step', {y: 'u'}, {t0: 1e-4, before: 0, after: 7}), sh()], {});
  assert.equal(vals(ext)[1], 7);
});

// ---- review of #1068 (P3): an input that mixes a register output and an external source is read whole from the previous step ----
test('mixed input (register output + external step exactly at the edge): read whole from the previous step; a purely external input is read at the tick', async () => {
  const build = () => [ramp, clk(), C('SH1', 'sample_hold', {u: 'u', trigger: 'clk', y: 'y'}, {}), C('ST', 'step', {y: 'st'}, {t0: 1e-4, before: 0, after: 1}),
    C('SM', 'sum', {u1: 'y', u2: 'st', y: 'm'}, {signs: '++'}), C('SH2', 'sample_hold', {u: 'm', trigger: 'clk', y: 'y2'}, {}),
    C('SH3', 'sample_hold', {u: 'st', trigger: 'clk', y: 'y3'}, {}), ...['m', 'y2', 'y3'].map((n) => C('P' + n, 'probe', {u: n}, {name: n}))];
  const r = await run(build());
  // first edge at step 1 (t = 1e-4): m = y1 + st is the pre-edge value (0 + 0); SH3 reads the external step at the tick (1)
  assert.equal(vals(r, 'y2')[1], 0);
  assert.equal(vals(r, 'y3')[1], 1);
  // second edge (step 5): y1 = 0.1 (captured at step 1) and st = 1 from the previous step
  assert.ok(Math.abs(vals(r, 'y2')[5] - 1.1) < 1e-12, `${vals(r, 'y2')[5]}`);
  // with a finer step the same instants give the same values (convention independent of dt)
  const f = await run(build(), {dt: dt / 2});
  assert.equal(vals(f, 'y2')[2], 0); assert.equal(vals(f, 'y3')[2], 1);
  assert.ok(Math.abs(vals(f, 'y2')[10] - 1.1) < 1e-12, `${vals(f, 'y2')[10]}`);
});
