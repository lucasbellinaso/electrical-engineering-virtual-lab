// Tabela de consulta 2-D e domínio discreto do FastSim (docs/FAST-SIM.md, `lut`, plano C4).
import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync, rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {runModel} from '../assets/js/fastsim/runner.js';
import {C, makeLoader} from './helpers/harness.mjs';
import {portSpecs} from '../assets/js/fastsim/model.js';

const dir = mkdtempSync(join(tmpdir(), 'eevl-lut2-')), loader = makeLoader(dir);
test.after(() => rmSync(dir, {recursive: true, force: true}));
const dt = 1e-4;
// f(x, y) = 1 + 2x + 3y + 0.5xy sampled on a NON-square grid (nx = 3, ny = 2): bilinear reproduces it exactly, also when extrapolating
const f = (x, y) => 1 + 2 * x + 3 * y + 0.5 * x * y;
const XT = [0, 0.5, 1], YT = [0, 1];
const ZT = YT.map((y) => XT.map((x) => f(x, y)));
const zt = `[${ZT.map((r) => r.join(' ')).join('; ')}]`;
const lut2 = (p = {}, ports = {u: 'x', v: 'w', y: 'z'}) => C('L', 'lut', ports, {dimension: 2, xtab: '[0 0.5 1]', ytab: '[0 1]', ztab: zt, ...p});
const sources = [C('RX', 'ramp', {y: 'x'}, {slope: 1e3}), C('RY', 'ramp', {y: 'w'}, {slope: 1e3})];   // x = w = 1e3 t: 0 .. 1 in 1e-3 s
const probes = (...n) => n.map((k) => C('P' + k, 'probe', {u: k}, {name: k}));
const run = (components, names = ['z'], simulation = {}) => runModel({format: 'eevl-fastsim-model', version: 1, name: 'lut2', netlist: {components: [...components, ...probes(...names)]}, simulation: {tStop: 1e-3, dt, decimation: 1, ...simulation}}, {}, {loader});
const vals = (r, n = 'z') => Array.from(r.signals[n].length === 1 ? r.signals[n][0] : r.signals[n]);
const near = (a, b, tol = 1e-9) => assert.ok(Math.abs(a - b) < tol, `${a} vs ${b}`);

test('pins follow the dimension; a 1-D model without dimension keeps its pins', () => {
  assert.equal(portSpecs('lut', {}).map((p) => p.id).join(','), 'u,y');
  assert.equal(portSpecs('lut', {dimension: '1'}).map((p) => p.id).join(','), 'u,y');
  assert.equal(portSpecs('lut', {dimension: '2'}).map((p) => p.id).join(','), 'u,v,y');
});
test('2-D bilinear reproduces the analytic surface on a non-square grid, including linear extrapolation', async () => {
  const r = await run([...sources, lut2()], ['z', 'x', 'w']);
  const x = vals(r, 'x'), w = vals(r, 'w'), z = vals(r);
  z.forEach((v, k) => near(v, f(x[k], w[k])));
  const e = await run([C('CX', 'constant', {y: 'x'}, {value: 1.6}), C('CY', 'constant', {y: 'w'}, {value: -0.4}), lut2({extrapolation: 'linear'})]);
  near(vals(e)[3], f(1.6, -0.4));
  const c = await run([C('CX', 'constant', {y: 'x'}, {value: 1.6}), C('CY', 'constant', {y: 'w'}, {value: -0.4}), lut2({extrapolation: 'clamp'})]);
  near(vals(c)[3], f(1, 0));
});
test('2-D nearest: node per axis, ties to the higher coordinate; error outside reports id, coordinates and time', async () => {
  const at = async (x, y, p = {}) => vals(await run([C('CX', 'constant', {y: 'x'}, {value: x}), C('CY', 'constant', {y: 'w'}, {value: y}), lut2({method: 'nearest', ...p})]))[0];
  near(await at(0.2, 0.4), ZT[0][0]); near(await at(0.3, 0.6), ZT[1][1]); near(await at(0.25, 0.5), ZT[1][1]);   // tie -> upper node on both axes
  await assert.rejects(() => at(1.2, 0.5, {extrapolation: 'error'}), /L.*\(u, v\) = \(1\.2, 0\.5\).*extrapolation = 'error'/);
  await assert.rejects(() => at(0.5, 0.5, {method: 'previous'}), /previous.*1-D/);
});
test('scalar broadcast and vector width; NaN propagates', async () => {
  const r = await run([C('CX', 'constant', {y: 'x'}, {value: '[0 1]'}), C('CY', 'constant', {y: 'w'}, {value: 1}), lut2()]);
  assert.equal(r.signals.z.length, 2);
  near(r.signals.z[0][0], f(0, 1)); near(r.signals.z[1][0], f(1, 1));
  const n = await run([C('CX', 'constant', {y: 'x'}, {value: 'nan'}), C('CY', 'constant', {y: 'w'}, {value: 1}), lut2()]);
  assert.ok(Number.isNaN(vals(n)[0]));
});
test('invalid tables: shape, duplicate axis, non-finite values, wrong size', async () => {
  const two = [C('CX', 'constant', {y: 'x'}, {value: 0.5}), C('CY', 'constant', {y: 'w'}, {value: 0.5})];
  await assert.rejects(() => run([...two, lut2({ztab: '[1 2; 3 4]'})]), /ztab|tabela/);
  await assert.rejects(() => run([...two, lut2({xtab: '[0 0 1]'})]), /tabela 2-D inválida|estritamente/);
  await assert.rejects(() => run([...two, lut2({ztab: '[1 2 3; 4 inf 6]'})]), /finit|tabela 2-D|ztab/);
  await assert.rejects(() => run([...two, lut2({dimension: 3}, {u: 'x', y: 'z'})]), /dimension/);
});
test('discrete 1-D and 2-D: evaluated at the ticks, held between them, no one-sample delay; legacy 1-D continuous unchanged', async () => {
  const Ts = 2e-4;
  const cont = await run([...sources, lut2()], ['z', 'x', 'w']);
  const disc = await run([...sources, lut2({domain: 'discrete', Ts})], ['z']);
  assert.equal(disc.rates.z.Ts, Ts);
  const zc = vals(cont), zd = vals(disc);
  assert.equal(zd.length, 6);
  zd.forEach((v, k) => near(v, zc[2 * k]));              // the value AT the tick (no delay)
  // 1-D: continuous = legacy; discrete samples the same curve
  const one = (p) => C('L1', 'lut', {u: 'x', y: 'z'}, {xtab: '[0 1]', ytab: '[0 10]', ...p});
  const a = vals(await run([...sources, one({})])), legacy = vals(await run([...sources, C('L1', 'lut', {u: 'x', y: 'z'}, {xtab: '[0 1]', ytab: '[0 10]'})]));
  assert.deepEqual(a, legacy);
  const d1 = vals(await run([...sources, one({domain: 'discrete', Ts})]));
  d1.forEach((v, k) => near(v, a[2 * k]));
  // held value is observable in a faster probe through a zoh-free path: the discrete output has the block rate
  assert.equal((await run([...sources, one({domain: 'discrete', Ts})])).rates.z.Ts, Ts);
});
test('discrete Ts inherited from both inputs (u and v) and the error for continuous inputs', async () => {
  const s = [C('A', 'sampler', {u: 'x0', y: 'x'}, {Ts: 2e-4}), C('B', 'sampler', {u: 'w0', y: 'w'}, {Ts: 2e-4}), C('RX', 'ramp', {y: 'x0'}, {slope: 1e3}), C('RY', 'ramp', {y: 'w0'}, {slope: 1e3})];
  const r = await run([...s, lut2({domain: 'discrete', Ts: -1})]);
  assert.equal(r.rates.z.Ts, 2e-4);
  await assert.rejects(() => run([...sources, lut2({domain: 'discrete', Ts: -1})]), /herdar/);
});
test('discrete: an excursion outside the table between ticks is not a query (extrapolation = error)', async () => {
  const pulse = C('K', 'pulse', {y: 'x'}, {timing: 'times', v1: 0.5, v2: 5, per: 1, pw: 5e-5, td: 1e-4});   // 5e-5 s at 5, between ticks of 2e-4
  const r = await run([pulse, C('CY', 'constant', {y: 'w'}, {value: 0.5}), lut2({domain: 'discrete', Ts: 2e-4, extrapolation: 'error'})]);
  assert.ok(vals(r).every(Number.isFinite));
});
test('text round trip keeps dimension, ztab and domain', async () => {
  const {printModelText, parseModelText, mergeTextIntoModel} = await import('../assets/js/fastsim/text-model.js');
  const {toNetlist} = await import('../assets/js/fastsim/model.js');
  const {createFastSimRegistry} = await import('../assets/js/fastsim/submodel.js');
  const m = {format: 'eevl-fastsim-model', version: 1, name: 'l', netlist: {components: [...sources, lut2({domain: 'discrete', Ts: 1e-4}), ...probes('z')]}};
  const parsed = parseModelText(printModelText(m));
  assert.ok(parsed.ok, JSON.stringify(parsed.errors));
  const c = toNetlist(mergeTextIntoModel(null, parsed).model, createFastSimRegistry()).components.find((x) => x.id === 'L');
  assert.equal(String(c.params.dimension), '2'); assert.equal(c.params.domain, 'discrete');
  assert.equal(String(c.params.ztab).replace(/\s+/g, ' '), zt.replace(/\s+/g, ' '));
});

test('discrete Ts must be finite and > 0 in 1-D and 2-D', async () => {
  for (const Ts of [0, -2]) {
    await assert.rejects(() => run([...sources, lut2({domain: 'discrete', Ts})]), /Ts/);
    await assert.rejects(() => run([...sources, C('L1', 'lut', {u: 'x', y: 'z'}, {xtab: '[0 1]', ytab: '[0 10]', domain: 'discrete', Ts})]), /Ts/);
  }
});

// ---- review of #1070: a discrete LUT is pure but sampled; the event schedule must not re-evaluate it between ticks ----
test('discrete LUT driving a switch: with switchingEvents the gate only changes at the LUT ticks', async () => {
  const lutId = {dimension: 1, xtab: '[-1 1e3]', ytab: '[-1 1e3]', domain: 'discrete', Ts: 4 * dt};   // identity, sampled every 400 us
  const circuit = (events) => runModel({format: 'eevl-fastsim-model', version: 1, name: 'lut-sw', netlist: {components: [
    C('G', 'ground', {p: '0'}), C('V', 'vdc', {p: 'in', n: '0'}, {V: '10'}),
    C('S', 'switch', {p: 'in', n: 'a', g: 'gate'}, {Ron: 1e-3, Roff: 1e9}), C('AM', 'ammeter', {p: 'a', n: 'a2', i: 'il'}), C('RR', 'resistor', {p: 'a2', n: 'b'}, {R: '1'}), C('LL', 'inductor', {p: 'b', n: '0'}, {L: '1e-3'}),
    C('U', 'ramp', {y: 'u'}, {slope: 1}), C('L1', 'lut', {u: 'u', y: 'z'}, lutId), C('H', 'constant', {y: 'h'}, {value: '50e-6'}),
    C('CMP', 'compare', {a: 'z', b: 'h', y: 'gate'}, {op: '>'}), ...probes('gate', 'z', 'il')]},
    simulation: {tStop: 6e-4, dt, decimation: 1, switchingEvents: events}}, {}, {loader});
  const ref = await circuit(false), ev = await circuit(true);
  const at = (r, n, k) => vals(r, n)[k];
  // z is 0 at t = 0, jumps to 400 us at the tick t = 400 us: the switch must stay open before that
  assert.ok(Math.abs(at(ev, 'il', 4)) < 1e-6, `i(400us) = ${at(ev, 'il', 4)}`);
  assert.ok(Math.abs(at(ref, 'il', 4)) < 1e-6);
  near(at(ev, 'z', 0), 0, 1e-12); near(at(ev, 'z', 1), 4e-4, 1e-12);
});
test('prepareGrid2 refuses a table above the size limit before allocating', async () => {
  const {prepareGrid2} = await import('../assets/js/core/numeric.js');
  const n = 5000, ax = Array.from({length: n}, (_, i) => i);
  assert.throws(() => prepareGrid2(ax, ax, new Array(n)), /limited to/);
});

// ---- review of #1070 (P2/P3): a continuous LUT with a stored, inactive Ts stays in the multi-stage loop; the size limit comes before the rows are built ----
test('continuous 1-D and 2-D LUT (identity) in x\' = -x: same result with Ts absent or stored but inactive; Heun/RK4 keep their order', async () => {
  const lut1 = (extra) => C('T', 'lut', {u: 'x', y: 'm'}, {xtab: '[-10 10]', ytab: '[-10 10]', ...extra});
  const lut2 = (extra) => C('T', 'lut', {u: 'x', v: 'x', y: 'm'}, {dimension: 2, xtab: '[-10 10]', ytab: '[-10 10]', ztab: '[-10 -10; 10 10]', ...extra});   // z = x (first axis): identity in u
  const build = (lut) => [C('I', 'integrator', {u: 'n', y: 'x'}, {x0: 1}), lut, C('G', 'gain', {u: 'm', y: 'n'}, {K: -1})];
  const fin = async (lut, integration, dtl = 0.01) => (await run(build(lut), ['x'], {dt: dtl, tStop: 1, integration})).signals.x.at(-1);
  const exact = Math.exp(-1);
  for (const [name, make] of [['1-D', lut1], ['2-D', lut2]]) for (const integration of ['heun', 'rk4']) {
    const a = await fin(make({}), integration), b = await fin(make({Ts: 5e-3}), integration);
    assert.equal(b, a, `${name} ${integration}: stored Ts must not matter`);
    assert.ok(Math.abs(a - exact) < (integration === 'rk4' ? 1e-9 : 1e-4), `${name} ${integration} ${a}`);
  }
  // a discrete LUT is sampled: it stays out of the loop and the result changes
  assert.notEqual(await fin(lut1({domain: 'discrete', Ts: 0.01}), 'rk4'), await fin(lut1({}), 'rk4'));
});
test('2-D table above the size limit is refused before the rows are built', async () => {
  await assert.rejects(() => run([C('CX', 'constant', {y: 'x'}, {value: 0}), C('CY', 'constant', {y: 'w'}, {value: 0}), lut2({xtab: 'linspace(0, 1, 5000)', ytab: 'linspace(0, 1, 5000)', ztab: '[0 0; 0 0]'})]), /grande demais/);
});
