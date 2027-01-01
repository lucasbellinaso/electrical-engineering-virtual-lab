// C6: integer event counter with step, limits, wrap and level reset (counter).
import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync, rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {runModel} from '../assets/js/fastsim/runner.js';
import {counterApply} from '../assets/js/fastsim/blocks.js';
import {C, makeLoader} from './helpers/harness.mjs';

const dir = mkdtempSync(join(tmpdir(), 'eevl-counter-')), loader = makeLoader(dir);
test.after(() => rmSync(dir, {recursive: true, force: true}));
const run = (components, simulation = {}, logs) => runModel({format: 'eevl-fastsim-model', version: 1, name: 'cnt', netlist: {components: [...components, C('P', 'probe', {u: 'y'}, {name: 'y'})]},
  simulation: {tStop: 1e-3, dt: 1e-5, decimation: 1, ...simulation}}, {}, {loader, ...(logs ? {onLog: (x) => logs.push(x)} : {})});
const vals = (r, n = 'y') => Array.from(r.signals[n].length === 1 ? r.signals[n][0] : r.signals[n]);
const Ts = 1e-4;
// a signal that reads the given value at each tick of Ts (piecewise constant), sampled at Ts
const seq = (name, values) => [C('PT' + name, 'points', {y: name + 'p'}, {t: `[${values.map((_, i) => i * Ts).join(' ')}]`, y: `[${values.join(' ')}]`, interp: 'steps'}), C('SP' + name, 'sampler', {u: name + 'p', y: name}, {Ts})];
const cnt = (ports, p) => C('X', 'counter', {y: 'y', ...ports}, {domain: 'discrete', Ts: -1, ...p});
const up = async (clk, p = {}, reset = clk.map(() => 0)) => vals(await run([...seq('clk', clk), ...seq('rst', reset), cnt({clk: 'clk', reset: 'rst'}, p)], {tStop: (clk.length - 1) * Ts}));

test('counterApply: saturação e módulo exatos, inclusive passos grandes e negativos', () => {
  assert.equal(counterApply(5, 3, 0, 6, false), 6);
  assert.equal(counterApply(1, -3, 0, 6, false), 0);
  assert.equal(counterApply(3, 1, 0, 3, true), 0);                 // wraps at max + 1
  assert.equal(counterApply(0, -1, 0, 3, true), 3);                // and below min
  assert.equal(counterApply(2, 1e9 + 3, 0, 9, true), (2 + 1e9 + 3) % 10);
  assert.equal(counterApply(2, -(1e9 + 3), 0, 9, true), ((2 - (1e9 + 3)) % 10 + 10) % 10);
  assert.equal(counterApply(7, 5, 7, 7, true), 7);                 // min == max
  assert.equal(counterApply(-2, 3, -3, 3, true), 1);               // (−2 + 3) within [−3, 3]: R = 7
});
test('crescente: uma contagem por borda; nível alto mantido não recontam; a 1ª observação só registra o nível', async () => {
  assert.deepEqual(await up([1, 1, 0, 1, 1, 0, 1]), [0, 0, 0, 1, 1, 1, 2]);
  assert.deepEqual(await up([0, 1, 0, 1, 1, 0, 1], {edge: 'falling'}), [0, 0, 1, 1, 1, 2, 2]);
});
test('decrescente satura em min; crescente satura em max; y0 e passo', async () => {
  assert.deepEqual(await up([0, 1, 0, 1, 0, 1, 0, 1], {mode: 'down', y0: 2, min: 0, max: 5}), [2, 1, 1, 0, 0, 0, 0, 0]);
  assert.deepEqual(await up([0, 1, 0, 1, 0, 1, 0, 1], {y0: 3, step: 2, max: 8}), [3, 5, 5, 7, 7, 8, 8, 8]);
});
test('wrap: dá a volta em max → min e em min → max, com passo maior que a faixa e muitas voltas', async () => {
  assert.deepEqual(await up([0, 1, 0, 1, 0, 1, 0, 1, 0, 1], {min: 0, max: 2, limit: 'wrap'}), [0, 1, 1, 2, 2, 0, 0, 1, 1, 2]);
  assert.deepEqual(await up([0, 1, 0, 1, 0, 1], {mode: 'down', min: 0, max: 2, limit: 'wrap'}), [0, 2, 2, 1, 1, 0]);
  assert.deepEqual(await up([0, 1, 0, 1, 0, 1], {min: 0, max: 3, limit: 'wrap', step: 1000003}), [0, 3, 3, 2, 2, 1]);      // 1000003 mod 4 = 3 per event
});
test('reset por nível prevalece: mantém y0 e ignora eventos; depois volta a contar', async () => {
  const clk = [0, 1, 0, 1, 0, 1, 0, 1, 0, 1], rst = [0, 0, 0, 1, 1, 1, 0, 0, 0, 0];
  assert.deepEqual(await up(clk, {y0: 0}, rst), [0, 1, 1, 0, 0, 0, 0, 1, 1, 2]);
  assert.deepEqual(await up(clk, {y0: 5, max: 9}, rst), [5, 6, 6, 5, 5, 5, 5, 6, 6, 7]);
});
test('updown: eventos independentes e simultâneos se cancelam', async () => {
  const u = [0, 1, 0, 1, 1, 0, 1], d = [0, 0, 0, 1, 1, 0, 1];
  const r = await run([...seq('u', u), ...seq('d', d), ...seq('rst', u.map(() => 0)), cnt({up: 'u', down: 'd', reset: 'rst'}, {mode: 'updown', y0: 3, min: 0, max: 9})], {tStop: 6 * Ts});
  assert.deepEqual(vals(r), [3, 4, 4, 4, 4, 4, 4]);              // +1 at the 2nd sample, the next events (3rd/7th) happen together and cancel
});
test('reset que depende da própria saída lê o passo anterior (sem laço algébrico): contador módulo N com reset no valor final', async () => {
  const clk = Array.from({length: 16}, (_, i) => i % 2);
  const r = await run([...seq('clk', clk), C('K3', 'constant', {y: 'three'}, {value: 3}), C('CMP', 'compare', {a: 'y', b: 'three', y: 'rst'}, {op: '>='}), cnt({clk: 'clk', reset: 'rst'}, {min: 0, max: 9})], {tStop: 15 * Ts});
  assert.deepEqual(vals(r), [0, 1, 1, 2, 2, 3, 0, 1, 1, 2, 2, 3, 0, 1, 1, 2]);   // the comparator sees y = 3 at the tick it is reached; the registered reset acts at the next tick
});
test('erros de configuração e entradas inválidas', async () => {
  const bad = (p, re) => assert.rejects(run([...seq('clk', [0, 1]), ...seq('rst', [0, 0]), cnt({clk: 'clk', reset: 'rst'}, p)], {tStop: Ts}), re);
  await bad({min: 5, max: 2}, /min \(5\) não pode ser maior que max \(2\)/);
  await bad({y0: 300}, /y0 \(300\) deve estar em \[0, 255\]/);
  await bad({step: 0}, /step deve ser >= 1/);
  await bad({step: 1.5}, /step deve ser um inteiro/);
  await bad({limit: 'clip'}, /limit deve ser saturate ou wrap/);
  await bad({mode: 'sideways'}, /mode deve ser up, down ou updown/);
});
test('auto herda a taxa do sampler; contínuo com trigger rastreável conta todas as bordas subpasso', async () => {
  const a = await run([...seq('clk', [0, 1, 0, 1]), ...seq('rst', [0, 0, 0, 0]), C('X', 'counter', {clk: 'clk', reset: 'rst', y: 'y'}, {domain: 'auto'})], {tStop: 3 * Ts});
  assert.deepEqual(a.rates.y, {Ts, offset: 0});
  const per = 7e-5, mk = (ev) => run([C('CK', 'pulse', {y: 'clk'}, {timing: 'times', v1: 0, v2: 1, per, pw: per / 2, td: 0}), C('K0', 'constant', {y: 'rst'}, {value: 0}),
    C('X', 'counter', {clk: 'clk', reset: 'rst', y: 'y'}, {domain: 'continuous', max: 1000})], {tStop: 1e-3, dt: 1e-4, switchingEvents: ev});
  const loc = await mk(true), grid = await mk(false);
  assert.equal(vals(loc).at(-1), Math.floor(1e-3 / per + 1e-9));        // one count per rising edge k·per, k = 1..14
  assert.ok(vals(grid).at(-1) < vals(loc).at(-1));                       // on the grid (35 µs pulses, dt = 100 µs) edges are missed
});

test('counterApply é exato perto de MAX_SAFE_INTEGER (oráculo BigInt), com decrementos e min negativo', () => {
  const big = (v, d, lo, hi) => Number(BigInt(lo) + ((((BigInt(v) - BigInt(lo)) + BigInt(d)) % (BigInt(hi) - BigInt(lo) + 1n) + (BigInt(hi) - BigInt(lo) + 1n)) % (BigInt(hi) - BigInt(lo) + 1n)));
  const M = Number.MAX_SAFE_INTEGER;
  for (const [v, d, lo, hi] of [[M - 3, M - 1, 0, M - 1], [0, -(M - 1), 0, M - 1], [5, -7, -(2 ** 52), 2 ** 52], [-(2 ** 52), -1, -(2 ** 52), 2 ** 52 - 1], [2 ** 52 - 1, 2 ** 52 - 1, -(2 ** 52), 2 ** 52 - 1]]) {
    assert.equal(counterApply(v, d, lo, hi, true), big(v, d, lo, hi), JSON.stringify([v, d, lo, hi]));
  }
  assert.equal(counterApply(M - 2, M - 1, 0, M - 1, true), 9007199254740988);
  assert.equal(counterApply(M - 2, 5, 0, M - 1, false), M - 1);                  // saturation stays exact
});
test('composição detector → contador: duas ou mais bordas dentro de um dt são contadas uma vez cada, sem duplicação', async () => {
  // rising at 10, 35, 60, 85 µs with dt = 100 µs: the counter sees four events, in any located or grid evaluation
  const mk = (ev) => run([C('U', 'pulse', {y: 'u'}, {timing: 'times', v1: 0, v2: 1, per: 2.5e-5, pw: 1e-5, td: 1e-5}), C('E', 'edge_detect', {u: 'u', y: 'ev'}, {kind: 'logic', edge: 'rising', domain: 'continuous'}),
    C('K0', 'constant', {y: 'rst'}, {value: 0}), C('X', 'counter', {clk: 'ev', reset: 'rst', y: 'y'}, {domain: 'continuous', max: 1000})], {tStop: 2e-4, dt: 1e-4, switchingEvents: ev});
  const a = await mk(true);
  assert.equal(vals(a).at(-1), 8);                                                 // 4 edges per 100 µs, two dt
  assert.deepEqual(vals(a), [0, 4, 8]);
});
test('updown com apenas um pino rastreável: o compilador avisa sobre o outro', async () => {
  const logs = [];
  await run([C('U', 'step', {y: 'a'}, {t0: 3e-5, before: 0, after: 1}), C('R', 'ramp', {y: 'b'}, {slope: 1000}), C('K0', 'constant', {y: 'rst'}, {value: 0}),
    C('X', 'counter', {up: 'a', down: 'b', reset: 'rst', y: 'y'}, {mode: 'updown', domain: 'continuous'})], {tStop: 1e-4, dt: 1e-4, switchingEvents: true}, logs);
  assert.ok(logs.some((x) => x.includes('só parte dos pinos de evento')), logs.join('|'));
});
