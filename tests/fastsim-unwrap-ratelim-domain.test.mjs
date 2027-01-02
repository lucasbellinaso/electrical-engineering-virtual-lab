// domain (continuous | discrete | auto) of `unwrap` and `rate_limiter`: discrete runs at the samples of Ts (or the inherited rate) and holds between them.
import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync, rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {runModel} from '../assets/js/fastsim/runner.js';
import {C, makeLoader} from './helpers/harness.mjs';

const dir = mkdtempSync(join(tmpdir(), 'eevl-unwrap-rl-')), loader = makeLoader(dir);
test.after(() => rmSync(dir, {recursive: true, force: true}));
const Ts = 4e-4;
const src = (tsU = Ts, tsC = Ts) => [C('R', 'ramp', {y: 'u'}, {slope: 1000}), C('SU', 'sampler', {u: 'u', y: 'ud'}, {Ts: tsU}),
  C('CK', 'pulse', {y: 'c0'}, {timing: 'times', v1: 0, v2: 1, per: 8e-4, pw: 4e-4, td: 0}), C('SC', 'sampler', {u: 'c0', y: 'cd'}, {Ts: tsC})];
const run = (components, names = ['o'], extra = {}) => runModel({format: 'eevl-fastsim-model', version: 1, name: 'auto', netlist: {components: [...components, ...names.map((n) => C('P' + n, 'probe', {u: n}, {name: n}))]}, simulation: {tStop: 4e-3, dt: 1e-4, decimation: 1, ...extra}}, {}, {loader});
const series = (r, n) => Array.from(r.signals[n].length === 1 ? r.signals[n][0] : r.signals[n]);
const W = 2 * Math.PI * 1000;   // rad/s: 2.51 rad per sample of 4e-4 s (< pi)
const angle = () => [C('R', 'ramp', {y: 'th'}, {slope: W}), C('WR', 'unwrap', {u: 'th', y: 'wr'}, {mode: 'wrap'}), C('SU', 'sampler', {u: 'wr', y: 'ud'}, {Ts})];
const uw = (p, ports = {u: 'ud', y: 'o'}) => C('X', 'unwrap', ports, p);
const rl = (p, ports = {u: 'ud', y: 'o'}) => C('X', 'rate_limiter', ports, {rising: 1000, falling: -1000, y0: 0, ...p});
const stepSrc = () => [C('K', 'constant', {y: 'k'}, {value: 5}), C('SU', 'sampler', {u: 'k', y: 'ud'}, {Ts})];
const near = (a, b, e = 1e-9) => assert.ok(a.length === b.length && a.every((v, i) => Math.abs(v - b[i]) < e), `${a} != ${b}`);

test('unwrap auto = discrete Ts herdado: desenrola amostra a amostra e tem a taxa da entrada', async () => {
  const a = await run([...angle(), uw({domain: 'auto'})]), e = await run([...angle(), uw({domain: 'discrete', Ts: -1})]);
  assert.deepEqual(a.rates.o, {Ts, offset: 0});
  assert.deepEqual(series(a, 'o'), series(e, 'o'));
  near(series(a, 'o'), series(a, 'o').map((_, k) => W * k * Ts));                  // the continuous angle sampled: 2.51, 5.03, 7.54 ... rad (> 2 pi after the third sample)
});
test('unwrap discreto com Ts explícito e offset segura a saída entre as amostras', async () => {
  const r = await run([C('R', 'ramp', {y: 'th'}, {slope: W}), C('WR', 'unwrap', {u: 'th', y: 'wr'}, {mode: 'wrap'}), uw({domain: 'discrete', Ts, offset: 2e-4}, {u: 'wr', y: 'o'})]);
  assert.deepEqual(r.rates.o, {Ts, offset: 2e-4});
  near(series(r, 'o'), series(r, 'o').map((_, k) => W * (2e-4 + k * Ts)));
});
test('unwrap auto é contínuo (sem erro) com entrada contínua e igual ao contínuo explícito; o modo wrap ignora domain', async () => {
  const mk = (p) => [C('R', 'ramp', {y: 'th'}, {slope: W}), C('WR', 'unwrap', {u: 'th', y: 'wr'}, {mode: 'wrap'}), uw(p, {u: 'wr', y: 'o'})];
  const a = await run(mk({domain: 'auto'})), c = await run(mk({domain: 'continuous'}));
  assert.equal(a.rates.o ?? null, null); assert.deepEqual(series(a, 'o'), series(c, 'o'));
  const w1 = await run([...angle(), uw({mode: 'wrap', domain: 'auto'})]), w0 = await run([...angle(), uw({mode: 'wrap'})]);
  assert.deepEqual(series(w1, 'o'), series(w0, 'o')); assert.deepEqual(w1.rates.o ?? null, w0.rates.o ?? null);
  const w2 = await run([...angle(), uw({mode: 'wrap', domain: 'discrete', Ts: -1})]);   // stateless: nothing to inherit, no error
  assert.deepEqual(series(w2, 'o'), series(w0, 'o'));
});
test('rate_limiter discreto limita a variação por amostra em rate·Ts; a primeira amostra é y0', async () => {
  const a = await run([...stepSrc(), rl({domain: 'auto'})]), e = await run([...stepSrc(), rl({domain: 'discrete', Ts: -1})]);
  assert.deepEqual(a.rates.o, {Ts, offset: 0});
  assert.deepEqual(series(a, 'o'), series(e, 'o'));
  near(series(a, 'o'), series(a, 'o').map((_, k) => Math.min(5, 0.4 * k)));
  const f = await run([...stepSrc(), rl({domain: 'discrete', Ts: 8e-4})]);              // own Ts, slower than the input: the limit is rate·8e-4
  near(series(f, 'o'), series(f, 'o').map((_, k) => Math.min(5, 0.8 * k)));
});
test('rate_limiter auto é contínuo com entrada contínua e igual ao contínuo explícito', async () => {
  const mk = (p) => [C('K', 'constant', {y: 'ud'}, {value: 5}), rl(p)];
  const a = await run(mk({domain: 'auto'})), c = await run(mk({})), d = await run([C('R', 'ramp', {y: 'ud'}, {slope: 1e4}), rl({domain: 'auto'})]);
  assert.equal(a.rates.o ?? null, null); assert.deepEqual(series(a, 'o'), series(c, 'o'));
  const dc = await run([C('R', 'ramp', {y: 'ud'}, {slope: 1e4}), rl({domain: 'continuous'})]);
  assert.equal(d.rates.o ?? null, null); assert.deepEqual(series(d, 'o'), series(dc, 'o'));
});
test('sem domain (modelos antigos) o comportamento contínuo não muda', async () => {
  const a = await run([C('R', 'ramp', {y: 'ud'}, {slope: 1e4}), rl({})]), b = await run([C('R', 'ramp', {y: 'ud'}, {slope: 1e4}), rl({domain: 'continuous'})]);
  assert.deepEqual(series(a, 'o'), series(b, 'o'));
  const u = await run([C('R', 'ramp', {y: 'th'}, {slope: W}), uw({}, {u: 'th', y: 'o'})]), v = await run([C('R', 'ramp', {y: 'th'}, {slope: W}), uw({domain: 'continuous'}, {u: 'th', y: 'o'})]);
  assert.deepEqual(series(u, 'o'), series(v, 'o'));
});
test('domínio discreto inválido ou Ts não positivo dá erro claro', async () => {
  await assert.rejects(run([...stepSrc(), rl({domain: 'discrete', Ts: 0})]), /Ts deve ser finito e > 0/);
  await assert.rejects(run([...angle(), uw({domain: 'weekly'})]), /domain deve ser continuous, discrete ou auto/);
});
test('o estimador do editor dá ao unwrap/rate_limiter auto a taxa da entrada', async () => {
  const {estimateInheritedTs} = await import('../assets/js/fastsim/inherit-ts-estimate.js');
  const e = estimateInheritedTs({format: 'eevl-fastsim-model', version: 1, name: 'e', netlist: {components: [...angle(), uw({domain: 'auto'}), C('Y', 'delay', {u: 'o', y: 'd'}, {Ts: -1, n: 1})]}, simulation: {tStop: 1e-3, dt: 1e-5}});
  assert.deepEqual([e.get('Y').Ts, e.get('Y').offset], [Ts, 0]);
});

// ---- relay and backlash: same domain ----
const rampSrc = (slope = 1000) => [C('R', 'ramp', {y: 'ud'}, {slope})];
const rly = (p) => C('X', 'relay', {u: 'ud', y: 'o'}, {on: 0.5, off: -0.5, yon: 1, yoff: 0, y0: 0, ...p});
const bkl = (p) => C('X', 'backlash', {u: 'ud', y: 'o'}, {width: 0.4, y0: 0, ...p});
test('relay discreto testa os limiares só nas amostras e tem a taxa de Ts', async () => {
  const r = await run([...rampSrc(), rly({domain: 'discrete', Ts: 8e-4})]);
  assert.deepEqual(r.rates.o, {Ts: 8e-4, offset: 0});
  assert.deepEqual(series(r, 'o'), series(r, 'o').map((_, k) => (0.8 * k >= 0.5 ? 1 : 0)));
  const a = await run([...stepSrcRamp(), rly({domain: 'auto'})]), e = await run([...stepSrcRamp(), rly({domain: 'discrete', Ts: -1})]);
  assert.deepEqual(a.rates.o, {Ts, offset: 0}); assert.deepEqual(series(a, 'o'), series(e, 'o'));
});
function stepSrcRamp() { return [C('R', 'ramp', {y: 'u'}, {slope: 1000}), C('SU', 'sampler', {u: 'u', y: 'ud'}, {Ts})]; }
test('backlash discreto: a folga é testada só nas amostras; auto herda a taxa da entrada', async () => {
  const r = await run([...rampSrc(), bkl({domain: 'discrete', Ts: 8e-4})]);
  near(series(r, 'o'), series(r, 'o').map((_, k) => (k === 0 ? 0 : 0.8 * k - 0.2)));
  const a = await run([...stepSrcRamp(), bkl({domain: 'auto'})]), e = await run([...stepSrcRamp(), bkl({domain: 'discrete', Ts: -1})]);
  assert.deepEqual(a.rates.o, {Ts, offset: 0}); assert.deepEqual(series(a, 'o'), series(e, 'o'));
});
test('relay e backlash: auto com entrada contínua e sem domain são contínuos e iguais', async () => {
  for (const mk of [rly, bkl]) {
    const base = await run([...rampSrc(), mk({})]), c = await run([...rampSrc(), mk({domain: 'continuous'})]), a = await run([...rampSrc(), mk({domain: 'auto'})]);
    assert.deepEqual(series(base, 'o'), series(c, 'o')); assert.deepEqual(series(a, 'o'), series(c, 'o')); assert.equal(a.rates.o ?? null, null);
  }
});

// ---- review of #1081: wrap ignores domain, Ts and offset whatever is stored ----
test('unwrap wrap com domain/Ts/offset obsoletos (expressão inválida, offset, Ts minúsculo) é igual ao wrap sem eles e não tem taxa própria', async () => {
  const base = await run([...angle(), uw({mode: 'wrap'})]);
  for (const stale of [{domain: 'discrete', Ts: 'obsolete_Ts'}, {domain: 'discrete', Ts: 1e-8}, {domain: 'discrete', Ts: 8e-4, offset: 'obsolete_off'}, {domain: 'auto', Ts: 'obsolete_Ts', offset: 1e-4}, {domain: 'weekly', Ts: -5}]) {
    const r = await run([...angle(), uw({mode: 'wrap', ...stale})]);
    assert.deepEqual(series(r, 'o'), series(base, 'o'), JSON.stringify(stale));
    assert.deepEqual(r.rates.o ?? null, base.rates.o ?? null, JSON.stringify(stale));
  }
  const {periodOf} = await import('../assets/js/fastsim/min-ts.js');
  assert.equal(periodOf('unwrap', {mode: 'wrap', domain: 'discrete', Ts: 1e-8}), null);
  assert.deepEqual(periodOf('unwrap', {mode: 'unwrap', domain: 'discrete', Ts: 1e-8}), {Ts: 1e-8, kind: 'sampled'});
  const {estimateInheritedTs} = await import('../assets/js/fastsim/inherit-ts-estimate.js');
  const e = estimateInheritedTs({format: 'eevl-fastsim-model', version: 1, name: 'e', netlist: {components: [C('R', 'ramp', {y: 'th'}, {slope: W}), uw({mode: 'wrap', domain: 'discrete', Ts: 'obsolete_Ts'}, {u: 'th', y: 'o'}), C('Y', 'delay', {u: 'o', y: 'd'}, {Ts: -1, n: 1})]}, simulation: {tStop: 1e-3, dt: 1e-5}});
  assert.notEqual(e.get('Y')?.unknown, true);
});
test('rate_limiter discreto: offset não nulo e entrada vetorial', async () => {
  const r = await run([C('K', 'constant', {y: 'k'}, {value: '[5 -5]'}), rl({domain: 'discrete', Ts, offset: 2e-4}, {u: 'k', y: 'o'})]);
  assert.deepEqual(r.rates.o, {Ts, offset: 2e-4});
  near(Array.from(r.signals.o[0]), r.signals.o[0].map((_, k) => 0.4 * k)); near(Array.from(r.signals.o[1]), r.signals.o[1].map((_, k) => -0.4 * k));   // each element limited by rate·Ts from y0 = 0
});
