// C2b/C3b: the continuous Sample and Hold and the clocked flip-flops locate an edge of a predictable trigger/clock inside the step (the step is cut at the edge).
import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync, rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {runModel} from '../assets/js/fastsim/runner.js';
import {C, makeLoader} from './helpers/harness.mjs';

const dir = mkdtempSync(join(tmpdir(), 'eevl-edge-loc-')), loader = makeLoader(dir);
test.after(() => rmSync(dir, {recursive: true, force: true}));
const run = (components, simulation = {}, logs) => runModel({format: 'eevl-fastsim-model', version: 1, name: 'edge', netlist: {components: [...components, C('P', 'probe', {u: 'y'}, {name: 'y'})]},
  simulation: {tStop: 4e-4, dt: 1e-4, decimation: 1, switchingEvents: true, ...simulation}}, {}, {loader, ...(logs ? {onLog: (x) => logs.push(x)} : {})});
const vals = (r, n = 'y') => Array.from(r.signals[n].length === 1 ? r.signals[n][0] : r.signals[n]);
const t0 = 21e-6;

test('Sample and Hold contínuo captura u no instante exato da borda do trigger, entre dois passos', async () => {
  const logs = [];
  const r = await run([C('R', 'ramp', {y: 'u'}, {slope: 1000}), C('U', 'step', {y: 'c'}, {t0, before: 0, after: 1}), C('SH', 'sample_hold', {u: 'u', trigger: 'c', y: 'y'}, {domain: 'continuous'})], {}, logs);
  vals(r).slice(1).forEach((v) => assert.ok(Math.abs(v - 1000 * t0) < 1e-12, String(v)));   // u(t0) = 0.021, not u at the next grid point (0.1)
  assert.equal(vals(r)[0], 0);
  assert.ok(!logs.some((x) => x.includes('subpasso não é localizada')), logs.join('|'));
  assert.ok(r.stats.timerCuts >= 1);
});
test('sem eventos (switchingEvents desligado) o comportamento e o aviso anteriores continuam', async () => {
  const logs = [];
  const r = await run([C('R', 'ramp', {y: 'u'}, {slope: 1000}), C('U', 'step', {y: 'c'}, {t0, before: 0, after: 1}), C('SH', 'sample_hold', {u: 'u', trigger: 'c', y: 'y'}, {domain: 'continuous'})], {switchingEvents: false}, logs);
  assert.deepEqual(vals(r).slice(1).map((v) => +v.toFixed(9)), [0.1, 0.1, 0.1, 0.1]);             // seen on the next grid point
  assert.ok(logs.some((x) => x.includes('subpasso não é localizada') && x.includes('eventos desligados')), logs.join('|'));
});
test('trigger não rastreável (sinal de um sensor/script) mantém a grade e o aviso', async () => {
  const logs = [];
  const r = await run([C('R', 'ramp', {y: 'u'}, {slope: 1000}), C('S1', 'sine', {y: 'a'}, {amp: 1, freq: 3000}), C('S2', 'sine', {y: 'b'}, {amp: 1, freq: 5000}), C('CMP', 'compare', {a: 'a', b: 'b', y: 'c'}, {op: '>'}),
    C('SH', 'sample_hold', {u: 'u', trigger: 'c', y: 'y'}, {domain: 'continuous'})], {}, logs);
  assert.ok(r.signals.y);
  assert.ok(logs.some((x) => x.includes('subpasso não é localizada') && x.includes('origem não rastreável')), logs.join('|'));
});
test('flip-flop D contínuo muda q no instante exato da borda de clk e liga uma chave física por t − t0', async () => {
  const period = 1e-4;
  const mk = (extra) => run([
    C('G', 'ground', {p: '0'}), C('V', 'vdc', {p: 'a', n: '0'}, {V: 1}), C('S', 'switch', {p: 'a', n: 'b', g: 'y'}, {Ron: 1e-6, Roff: 1e9, analysisSwitch: true}), C('R', 'resistor', {p: 'b', n: '0'}, {R: 10}),
    C('VM', 'voltmeter', {p: 'b', n: '0', v: 'v'}, {analysisMean: true, analysisPeriod: period}),
    C('CK', 'step', {y: 'clk'}, {t0, before: 0, after: 1}), C('K1', 'constant', {y: 'd'}, {value: 1}), C('FF', 'latch', {d: 'd', clk: 'clk', q: 'y', qn: 'qn'}, {mode: 'dff', domain: 'continuous'})],
  {tStop: period, dt: period, ...extra});
  const r = await mk({});
  assert.ok(Math.abs(r.signals.analysis_VM_mean[0] - (period - t0) / period) < 1e-6, JSON.stringify(r.signals.analysis_VM_mean));
});
test('flip-flop JK/SR contínuo com clock periódico (pulse) localiza todas as bordas', async () => {
  const per = 7e-5, r = await run([C('CK', 'pulse', {y: 'clk'}, {timing: 'times', v1: 0, v2: 1, per, pw: per / 2, td: 0}), C('K1', 'constant', {y: 'j'}, {value: 1}), C('K2', 'constant', {y: 'k'}, {value: 1}),
    C('FF', 'latch', {j: 'j', k: 'k', clk: 'clk', q: 'y', qn: 'qn'}, {mode: 'jkff', domain: 'continuous'})], {tStop: 1e-3, dt: 1e-4});
  const q = vals(r), tt = Array.from(r.t);
  // JK with J = K = 1 toggles at every rising edge k·per (k >= 1; the initial level at t = 0 is only observed): the count of edges up to t decides q
  const edges = tt.map((t) => Math.floor(t / per + 1e-9));
  assert.deepEqual(q, edges.map((n) => n % 2));
  assert.ok(r.stats.timerCuts >= 10, String(r.stats.timerCuts));
});
test('o domínio discreto não usa a localização (mesmo resultado e nenhum corte extra)', async () => {
  const mk = (extra) => run([C('R', 'ramp', {y: 'u'}, {slope: 1000}), C('U', 'step', {y: 'c0'}, {t0, before: 0, after: 1}), C('S1', 'sampler', {u: 'c0', y: 'c'}, {Ts: 1e-4}), C('S2', 'sampler', {u: 'u', y: 'ud'}, {Ts: 1e-4}),
    C('SH', 'sample_hold', {u: 'ud', trigger: 'c', y: 'y'}, {domain: 'discrete', Ts: -1})], extra);
  const a = await mk({}), b = await mk({switchingEvents: false});
  assert.deepEqual(vals(a), vals(b));
  assert.equal(a.stats.timerCuts ?? 0, 0);
});
