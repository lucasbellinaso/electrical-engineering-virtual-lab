// Latch / flip-flops SR, D e JK do FastSim (docs/FAST-SIM.md, `latch`, plano C3).
import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync, rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {runModel} from '../assets/js/fastsim/runner.js';
import {C, makeLoader} from './helpers/harness.mjs';
import {portSpecs} from '../assets/js/fastsim/model.js';
import {jkNext} from '../assets/js/fastsim/blocks.js';

const dir = mkdtempSync(join(tmpdir(), 'eevl-ff-')), loader = makeLoader(dir);
test.after(() => rmSync(dir, {recursive: true, force: true}));
const dt = 1e-4;
/** Clock: high on [1,2) dt-units of period 4 (rising at 1e-4, 5e-4, 9e-4...; falling at 3e-4, 7e-4...). */
const clock = (y = 'clk', extra = {}) => C('CK' + y, 'pulse', {y}, {timing: 'times', v1: 0, v2: 1, per: 4e-4, pw: 2e-4, td: 1e-4, ...extra});
const probes = (...names) => names.map((n) => C('P' + n, 'probe', {u: n}, {name: n}));
const run = (components, names, simulation = {}, onLog) => runModel({format: 'eevl-fastsim-model', version: 1, name: 'ff', netlist: {components: [...components, ...probes(...names)]}, simulation: {tStop: 1.2e-3, dt, decimation: 1, ...simulation}}, {}, {loader, onLog});
const vals = (r, n) => Array.from(r.signals[n].length === 1 ? r.signals[n][0] : r.signals[n]);
const cst = (y, value) => C('K' + y, 'constant', {y}, {value});

test('JK truth table and pin sets per mode', () => {
  const t = [[0, 0, 0, 0], [0, 0, 1, 1], [0, 1, 0, 0], [0, 1, 1, 0], [1, 0, 0, 1], [1, 0, 1, 1], [1, 1, 0, 1], [1, 1, 1, 0]];
  for (const [j, k, q, n] of t) assert.equal(jkNext(q, j, k), n, `J=${j} K=${k} q=${q}`);
  const ids = (mode) => portSpecs('latch', mode ? {mode} : {}).map((p) => p.id).join(',');
  assert.equal(ids(), 's,r,q,qn'); assert.equal(ids('latch'), 's,r,q,qn');
  assert.equal(ids('srff'), 's,r,clk,q,qn'); assert.equal(ids('dff'), 'd,clk,q,qn'); assert.equal(ids('jkff'), 'j,k,clk,q,qn');
});

test('D flip-flop: q takes d only on the rising edge, in the same step', async () => {
  const logs = [];
  // d = 1 from t = 2e-4 on: the edge at 1e-4 sees the OLD d (0), the edge at 5e-4 sees 1
  const r = await run([clock(), C('D', 'step', {y: 'd'}, {t0: 2e-4, before: 0, after: 1}), C('L', 'latch', {d: 'd', clk: 'clk', q: 'q', qn: 'qn'}, {mode: 'dff'})], ['q', 'qn', 'clk'], {}, (x) => logs.push(x));
  assert.deepEqual(vals(r, 'q'), [0, 0, 0, 0, 0, 1, 1, 1, 1, 1, 1, 1, 1]);
  assert.deepEqual(vals(r, 'qn'), vals(r, 'q').map((x) => 1 - x));
  assert.ok(logs.some((x) => x.includes('flip-flop contínuo')));
});
test('falling edge captures on the falling edge only', async () => {
  const r = await run([clock(), cst('d', 1), C('L', 'latch', {d: 'd', clk: 'clk', q: 'q', qn: 'qn'}, {mode: 'dff', edge: 'falling'})], ['q']);
  assert.deepEqual(vals(r, 'q').slice(0, 6), [0, 0, 0, 1, 1, 1]);   // falling at 3e-4 (step 3): d = 1 was there since t = 0
});
test('clock high from t = 0 does not invent an edge; q0 = 1 is kept', async () => {
  const r = await run([cst('clk', 1), cst('d', 0), C('L', 'latch', {d: 'd', clk: 'clk', q: 'q', qn: 'qn'}, {mode: 'dff', q0: '1'})], ['q']);
  assert.deepEqual(new Set(vals(r, 'q')), new Set([1]));
});
test('D = qn divides the clock by two; two flip-flops on one clock do not race', async () => {
  const r = await run([clock(), C('L', 'latch', {d: 'qn', clk: 'clk', q: 'q', qn: 'qn'}, {mode: 'dff'}),
    C('A', 'latch', {d: 'q', clk: 'clk', q: 'a', qn: 'an'}, {mode: 'dff'})], ['q', 'a']);
  // rising edges at steps 1, 5, 9: q toggles 1, 0, 1; the second flop copies the OLD q, one edge later
  assert.deepEqual(vals(r, 'q'), [0, 1, 1, 1, 1, 0, 0, 0, 0, 1, 1, 1, 1]);
  assert.deepEqual(vals(r, 'a'), [0, 0, 0, 0, 0, 1, 1, 1, 1, 0, 0, 0, 0]);
});
test('JK flip-flop: hold, reset, set and toggle on consecutive edges', async () => {
  // J,K per edge (edges at steps 1, 5, 9): (1,0) set, (1,1) toggle, (0,1) reset
  const r = await run([clock(), C('J', 'points', {y: 'j'}, {t: '[0 3e-4 3.1e-4 1.2e-3]', y: '[1 1 0 0]', interp: 'steps'}),
    C('K', 'points', {y: 'k'}, {t: '[0 3e-4 3.1e-4 1.2e-3]', y: '[0 0 1 1]', interp: 'steps'}), C('L', 'latch', {j: 'j', k: 'k', clk: 'clk', q: 'q', qn: 'qn'}, {mode: 'jkff'})], ['q', 'j', 'k']);
  const q = vals(r, 'q');
  assert.equal(q[0], 0); assert.equal(q[1], 1);   // set by J=1,K=0 at the first edge
  assert.equal(q.at(-1), 0);                       // later edges with J=0,K=1 reset it
});
test('SR flip-flop: S = R = 1 follows the priority; the level is ignored between edges', async () => {
  for (const [priority, expected] of [['reset', 0], ['set', 1]]) {
    const r = await run([clock(), cst('s', 1), cst('r', 1), C('L', 'latch', {s: 's', r: 'r', clk: 'clk', q: 'q', qn: 'qn'}, {mode: 'srff', priority, q0: expected ? '0' : '1'})], ['q']);
    assert.deepEqual(new Set(vals(r, 'q').slice(1)), new Set([expected]));
  }
  const r = await run([clock(), cst('s', 1), cst('r', 0), C('L', 'latch', {s: 's', r: 'r', clk: 'clk', q: 'q', qn: 'qn'}, {mode: 'srff'})], ['q']);
  assert.equal(vals(r, 'q')[0], 0); assert.equal(vals(r, 'q')[1], 1);
});
test('legacy SR latch (no mode) keeps its behaviour, also with an explicit mode=latch', async () => {
  const comps = (extra) => [C('S', 'step', {y: 's'}, {t0: 2e-4, before: 0, after: 1}), cst('r', 0), C('L', 'latch', {s: 's', r: 'r', q: 'q', qn: 'qn'}, extra)];
  const a = await run(comps({}), ['q']), b = await run(comps({mode: 'latch'}), ['q']);
  assert.deepEqual(vals(a, 'q'), vals(b, 'q'));
  assert.deepEqual(vals(a, 'q').slice(0, 4), [0, 0, 1, 1]);
});
test('discrete: clock read only at ticks; q held between them; pulse between ticks is not seen', async () => {
  const Ts = 2e-4;
  const r = await run([clock(), cst('d', 1), C('L', 'latch', {d: 'd', clk: 'clk', q: 'q', qn: 'qn'}, {mode: 'dff', domain: 'discrete', Ts})], ['q']);
  assert.equal(r.rates.q.Ts, Ts);
  // ticks 0, 2e-4, ...: clk = 0,1,0,1,0,1,0 -> first observed edge at 2e-4, but the data (previous step) already is 1
  assert.deepEqual(vals(r, 'q').slice(0, 3), [0, 1, 1]);
  const none = await run([C('K', 'pulse', {y: 'clk'}, {timing: 'times', v1: 0, v2: 1, per: 1, pw: 5e-5, td: 1e-4}), cst('d', 1), C('L', 'latch', {d: 'd', clk: 'clk', q: 'q', qn: 'qn'}, {mode: 'dff', domain: 'discrete', Ts})], ['q']);
  assert.deepEqual(new Set(vals(none, 'q')), new Set([0]));
});
test('discrete SR latch evaluates S and R only at the ticks', async () => {
  const r = await run([C('S', 'step', {y: 's'}, {t0: 1e-4, before: 0, after: 1}), cst('r', 0), C('L', 'latch', {s: 's', r: 'r', q: 'q', qn: 'qn'}, {domain: 'discrete', Ts: 4e-4})], ['q']);
  assert.deepEqual(vals(r, 'q').slice(0, 3), [0, 1, 1]);   // recorded at the ticks 0, 4e-4, 8e-4: S (from 1e-4) is seen at 4e-4
});
test('inherited Ts, vector data and invalid configuration', async () => {
  const sampled = C('A', 'sampler', {u: 'clk0', y: 'clk'}, {Ts: 2e-4});
  const r = await run([clock('clk0'), sampled, cst('d', 1), C('L', 'latch', {d: 'd', clk: 'clk', q: 'q', qn: 'qn'}, {mode: 'dff', domain: 'discrete', Ts: -1})], ['q']);
  assert.equal(r.rates.q.Ts, 2e-4);
  const v = await run([clock(), cst('d', '[1 0]'), C('L', 'latch', {d: 'd', clk: 'clk', q: 'q', qn: 'qn'}, {mode: 'dff'})], ['q']);
  assert.equal(v.signals.q.length, 2);
  assert.equal(v.signals.q[0][1], 1); assert.equal(v.signals.q[1][1], 0);
  await assert.rejects(() => run([clock(), cst('d', 1), C('L', 'latch', {d: 'd', clk: 'clk', q: 'q', qn: 'qn'}, {mode: 'dff', edge: 'both'})], ['q']), /edge/);
  await assert.rejects(() => run([clock(), cst('d', 1), C('L', 'latch', {d: 'd', clk: 'clk', q: 'q', qn: 'qn'}, {mode: 'tff'})], ['q']), /mode/);
});
test('text round trip keeps mode, edge, domain and inherited Ts', async () => {
  const {printModelText, parseModelText, mergeTextIntoModel} = await import('../assets/js/fastsim/text-model.js');
  const {toNetlist} = await import('../assets/js/fastsim/model.js');
  const {createFastSimRegistry} = await import('../assets/js/fastsim/submodel.js');
  const m = {format: 'eevl-fastsim-model', version: 1, name: 'ff', netlist: {components: [clock(), C('A', 'sampler', {u: 'clk', y: 'c2'}, {Ts: 1e-4}), cst('d', 1), C('L', 'latch', {d: 'd', clk: 'c2', q: 'q', qn: 'qn'}, {mode: 'dff', edge: 'falling', domain: 'discrete', Ts: -1}), ...probes('q')]}};
  const parsed = parseModelText(printModelText(m));
  assert.ok(parsed.ok, JSON.stringify(parsed.errors));
  const c = toNetlist(mergeTextIntoModel(null, parsed).model, createFastSimRegistry()).components.find((x) => x.id === 'L');
  assert.equal(c.params.mode, 'dff'); assert.equal(c.params.edge, 'falling'); assert.equal(c.params.domain, 'discrete'); assert.equal(Number(c.params.Ts), -1);
});

test('discrete latch: Ts must be finite and > 0 (0 and negative are errors, not the dt grid)', async () => {
  for (const Ts of [0, -2]) await assert.rejects(() => run([clock(), cst('d', 1), C('L', 'latch', {d: 'd', clk: 'clk', q: 'q', qn: 'qn'}, {mode: 'dff', domain: 'discrete', Ts})], ['q']), /Ts/);
});

// ---- review of #1069: data of the tick for external sources, pre-edge read only for register-dependent data ----
const noProbe = (components, simulation = {}) => runModel({format: 'eevl-fastsim-model', version: 1, name: 'ff', netlist: {components}, simulation: {tStop: 1.2e-3, dt, decimation: 1, ...simulation}}, {}, {loader});
test('external d that steps at the same instant as the edge is captured at the tick (discrete Ts = dt and continuous)', async () => {
  for (const extra of [{}, {domain: 'discrete', Ts: dt}]) {
    const r = await run([clock(), C('D', 'step', {y: 'd'}, {t0: 1e-4, before: 0, after: 1}), C('L', 'latch', {d: 'd', clk: 'clk', q: 'q', qn: 'qn'}, {mode: 'dff', ...extra})], ['q']);
    assert.equal(vals(r, 'q')[1], 1, JSON.stringify(extra));
  }
  // same ticks with a finer dt: the result at the common instants does not change
  const fine = await run([clock(), C('D', 'step', {y: 'd'}, {t0: 1e-4, before: 0, after: 1}), C('L', 'latch', {d: 'd', clk: 'clk', q: 'q', qn: 'qn'}, {mode: 'dff', domain: 'discrete', Ts: dt})], ['q'], {dt: dt / 5});
  assert.equal(vals(fine, 'q')[1], 1);
});
test('shift register: each stage takes the pre-edge value of the previous one, in both declaration orders', async () => {
  const chain = () => [clock(), cst('d', 1), C('F1', 'latch', {d: 'd', clk: 'clk', q: 'q1', qn: 'n1'}, {mode: 'dff'}), C('F2', 'latch', {d: 'q1', clk: 'clk', q: 'q2', qn: 'n2'}, {mode: 'dff'}), C('F3', 'latch', {d: 'q2', clk: 'clk', q: 'q3', qn: 'n3'}, {mode: 'dff'}),
    ...probes('q1', 'q2', 'q3').map((p) => p)];
  const a = await noProbe(chain()), b = await noProbe(chain().reverse());
  // edges at steps 1, 5, 9: 1 enters at the first edge, reaches q2 at the second and q3 at the third
  assert.deepEqual(vals(a, 'q1').filter((_, k) => [0, 1, 5, 9].includes(k)), [0, 1, 1, 1]);
  assert.deepEqual(vals(a, 'q2').filter((_, k) => [0, 1, 5, 9].includes(k)), [0, 0, 1, 1]);
  assert.deepEqual(vals(a, 'q3').filter((_, k) => [0, 1, 5, 9].includes(k)), [0, 0, 0, 1]);
  for (const n of ['q1', 'q2', 'q3']) assert.deepEqual(vals(a, n), vals(b, n));
});
test('JK and SR with external inputs changing at the edge tick take the tick values; JK feedback toggles', async () => {
  const r = await run([clock(), C('J', 'step', {y: 'j'}, {t0: 1e-4, before: 0, after: 1}), cst('k', 0), C('L', 'latch', {j: 'j', k: 'k', clk: 'clk', q: 'q', qn: 'qn'}, {mode: 'jkff'})], ['q']);
  assert.equal(vals(r, 'q')[1], 1);
  const t = await run([clock(), cst('one', 1), C('L', 'latch', {j: 'one', k: 'one', clk: 'clk', q: 'q', qn: 'qn'}, {mode: 'jkff'})], ['q']);
  assert.deepEqual([1, 5, 9].map((k) => vals(t, 'q')[k]), [1, 0, 1]);
});
test('RK4 and Heun integration with a flip-flop in the loop give the same flip-flop result as Euler', async () => {
  const model = () => [clock(), C('D', 'latch', {d: 'qn', clk: 'clk', q: 'q', qn: 'qn'}, {mode: 'dff'}), C('I', 'integrator', {u: 'q', y: 'x'}, {ki: 1}), ...probes('q', 'x')];
  const ref = vals(await noProbe(model(), {integration: 'euler'}), 'q');
  for (const integration of ['heun', 'rk4']) assert.deepEqual(vals(await noProbe(model(), {integration}), 'q'), ref, integration);
});

// ---- review of #1069 (P2): integration stages keep q at the value published in the step, in the loop integrator -> logic -> flip-flop -> integrator ----
test('x in the loop integrator -> nor -> D of the flip-flop -> integrator is the same for every integration method (q held during the stages)', async () => {
  const model = () => [clock(), C('I', 'integrator', {u: 'q', y: 'x'}, {ki: 1}), C('N', 'logic', {u1: 'x', u2: 'x', y: 'd'}, {op: 'nor'}), C('F', 'latch', {d: 'd', clk: 'clk', q: 'q', qn: 'qn'}, {mode: 'dff'})];
  const ref = await run(model(), ['q', 'x'], {integration: 'euler', tStop: 2e-3});
  const xr = vals(ref, 'x'), qr = vals(ref, 'q');
  assert.ok(qr.includes(1) && xr.at(-1) > 0, 'the flip-flop must switch and x must grow');
  for (const integration of ['heun', 'rk4', 'rosenbrock']) {
    const r = await run(model(), ['q', 'x'], {integration, tStop: 2e-3});
    assert.deepEqual(vals(r, 'q'), qr, integration);
    vals(r, 'x').forEach((v, k) => assert.ok(Math.abs(v - xr[k]) < 1e-12, `${integration} x[${k}] ${v} vs ${xr[k]}`));
  }
});
test('a continuous flip-flop with a stored (inactive) Ts stays in the integration loop; a discrete one does not', async () => {
  const model = (extra) => [clock(), C('I', 'integrator', {u: 'q', y: 'x'}, {ki: 1}), C('N', 'logic', {u1: 'x', u2: 'x', y: 'd'}, {op: 'nor'}), C('F', 'latch', {d: 'd', clk: 'clk', q: 'q', qn: 'qn'}, {mode: 'dff', ...extra})];
  const a = await run(model({}), ['q', 'x'], {integration: 'rk4', tStop: 2e-3}), b = await run(model({Ts: 5e-4}), ['q', 'x'], {integration: 'rk4', tStop: 2e-3});
  assert.deepEqual(vals(b, 'x'), vals(a, 'x'));
});
