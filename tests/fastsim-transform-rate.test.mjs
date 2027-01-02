// Clarke/Park carry the rate of a discrete input like any pure algebra block (docs/FAST-SIM.md, diretriz geral da biblioteca de controle).
import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync, rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {runModel} from '../assets/js/fastsim/runner.js';
import {C, makeLoader} from './helpers/harness.mjs';
import {BLOCKS, carriesRate} from '../assets/js/fastsim/blocks.js';

const dir = mkdtempSync(join(tmpdir(), 'eevl-rate-')), loader = makeLoader(dir);
test.after(() => rmSync(dir, {recursive: true, force: true}));
const Ts = 4e-4, w = 2 * Math.PI * 50;
const phases = (sampled) => ['a', 'b', 'c'].flatMap((k, i) => [C('S' + k, 'sine', {y: 's' + k}, {amp: 10, f: 50, phase: -i * 120}), ...(sampled ? [C('D' + k, 'sampler', {u: 's' + k, y: 'd' + k}, {Ts})] : [])]);
const bus = (sampled) => C('M', 'mux', {u1: sampled ? 'da' : 'sa', u2: sampled ? 'db' : 'sb', u3: sampled ? 'dc' : 'sc', y: 'abc'}, {n: 3});
const run = (components, names, extra = {}) => runModel({format: 'eevl-fastsim-model', version: 1, name: 'rate', netlist: {components: [...components, ...names.map((n) => C('P' + n, 'probe', {u: n}, {name: n}))]}, simulation: {tStop: 4e-3, dt: 1e-4, decimation: 1, ...extra}}, {}, {loader});
const series = (r, n) => Array.from(r.signals[n].length === 1 ? r.signals[n][0] : r.signals[n]);

test('the six Clarke/Park blocks carry the rate; blocks with state or sources do not', () => {
  for (const t of ['abc2ab', 'ab2abc', 'abc2dq', 'dq2abc', 'ab2dq', 'dq2ab']) assert.equal(carriesRate(t), true, t);
  for (const t of ['gain', 'lut', 'logic']) assert.equal(carriesRate(t), true, t);
  for (const t of ['integrator', 'sampler', 'zoh', 'pll', 'power_split', 'unwrap', 'relay', 'acgen', 'pwm']) assert.equal(carriesRate(t), false, t);
  assert.equal(BLOCKS.abc2dq.pure, undefined);   // the engine's early-evaluation path is unchanged
});
test('abc2ab and abc2dq on sampled inputs: the output has the rate of the inputs and the same values as on the grid', async () => {
  const theta = C('TH', 'constant', {y: 'th'}, {value: 0.3});
  const grid = await run([...phases(false), bus(false), theta, C('CL', 'abc2ab', {abc: 'abc', ab: 'ab'}, {}), C('PK', 'abc2dq', {abc: 'abc', theta: 'th', dq: 'dq'}, {})], ['ab', 'dq']);
  const disc = await run([...phases(true), bus(true), theta, C('CL', 'abc2ab', {abc: 'abc', ab: 'ab'}, {}), C('PK', 'abc2dq', {abc: 'abc', theta: 'th', dq: 'dq'}, {})], ['ab', 'dq']);
  assert.deepEqual(disc.rates.ab, {Ts, offset: 0}); assert.deepEqual(disc.rates.dq, {Ts, offset: 0});   // rate of the constant-angle Park: constants do not impose one
  const nDisc = disc.signals.ab[0].length, nGrid = grid.signals.ab[0].length;
  assert.ok(nDisc < nGrid, `${nDisc} vs ${nGrid}`);
  // sine phases (a = 10 sin w t): alpha = 10 sin(w t), beta = -10 cos(w t), d = 10 sin(w t - 0.3) on a 0.3 rad angle
  for (let k = 0; k < nDisc; k++) {
    const x = k * Ts, al = disc.signals.ab[0][k], be = disc.signals.ab[1][k];
    assert.ok(Math.abs(al - 10 * Math.sin(w * x)) < 1e-6 && Math.abs(be + 10 * Math.cos(w * x)) < 1e-6, `k=${k}: ${al}, ${be}`);
    assert.ok(Math.abs(disc.signals.dq[0][k] - 10 * Math.sin(w * x - 0.3)) < 1e-6, `dq k=${k}`);
  }
});
test('Park with a continuous angle and discrete phases: no silent rate (mixed inputs stay continuous)', async () => {
  const r = await run([...phases(true), bus(true), C('TH', 'ramp', {y: 'th'}, {slope: w}), C('PK', 'abc2dq', {abc: 'abc', theta: 'th', dq: 'dq'}, {})], ['dq']);
  assert.equal(r.rates.dq ?? null, null);
});
test('a delay that inherits its period through a Park block gets the period of the sampled input', async () => {
  const r = await run([...phases(true), bus(true), C('TH', 'constant', {y: 'th'}, {value: 0}), C('PK', 'abc2dq', {abc: 'abc', theta: 'th', dq: 'dq'}, {}), C('DL', 'delay', {u: 'dq', y: 'dqd'}, {Ts: -1, n: 1})], ['dqd']);
  assert.deepEqual(r.rates.dqd, {Ts, offset: 0});
});

// ---- review of #1078 (P3): offset, different discrete rates, editor estimate ----
test('offset of the inputs is carried; phases and angle with different discrete rates keep the contract (no silent fastest rate); a continuous input makes the output continuous', async () => {
  const off = (o, ts = Ts) => [...phases(false), C('M', 'mux', {u1: 'da', u2: 'db', u3: 'dc', y: 'abc'}, {n: 3}), ...['a', 'b', 'c'].map((k) => C('D' + k, 'sampler', {u: 's' + k, y: 'd' + k}, {Ts: ts, offset: o}))];
  const withOffset = await run([...off(1e-4), C('TH', 'constant', {y: 'th'}, {value: 0}), C('PK', 'abc2dq', {abc: 'abc', theta: 'th', dq: 'dq'}, {})], ['dq']);
  assert.deepEqual(withOffset.rates.dq, {Ts, offset: 1e-4});
  // angle sampled with another period: the block is not given the rate of an arbitrary input (nor the fastest)
  const angle = (tsA) => [C('RA', 'ramp', {y: 'ra'}, {slope: w}), C('SA', 'sampler', {u: 'ra', y: 'th'}, {Ts: tsA})];
  const mixed = await run([...off(0), ...angle(2 * Ts), C('PK', 'abc2dq', {abc: 'abc', theta: 'th', dq: 'dq'}, {})], ['dq']);
  assert.equal(mixed.rates.dq ?? null, null);
  const mixedOffset = await run([...off(0), ...angle(Ts).map((c) => (c.id === 'SA' ? {...c, params: {...c.params, offset: 1e-4}} : c)), C('PK', 'abc2dq', {abc: 'abc', theta: 'th', dq: 'dq'}, {})], ['dq']);
  assert.equal(mixedOffset.rates.dq ?? null, null);                              // same Ts, different offset: not one common rate
  const same = await run([...off(0), ...angle(Ts), C('PK', 'abc2dq', {abc: 'abc', theta: 'th', dq: 'dq'}, {})], ['dq']);
  assert.deepEqual(same.rates.dq, {Ts, offset: 0});
});
test('editor estimate: a Ts = -1 block behind Clarke/Park gets the rate of the sampled phases, and the error of a continuous angle', async () => {
  const {estimateInheritedTs} = await import('../assets/js/fastsim/inherit-ts-estimate.js');
  const est = (components) => estimateInheritedTs({format: 'eevl-fastsim-model', version: 1, name: 'e', netlist: {components}, simulation: {tStop: 1e-3, dt: 1e-5}});
  const base = [...phases(true), C('M', 'mux', {u1: 'da', u2: 'db', u3: 'dc', y: 'abc'}, {n: 3})];
  const ok = est([...base, C('TH', 'constant', {y: 'th'}, {value: 0}), C('PK', 'abc2dq', {abc: 'abc', theta: 'th', dq: 'dq'}, {}), C('DL', 'delay', {u: 'dq', y: 'o'}, {Ts: -1, n: 1})]);
  assert.deepEqual([ok.get('DL').Ts, ok.get('DL').offset], [Ts, 0]);
  const bad = est([...base, C('TH', 'ramp', {y: 'th'}, {slope: w}), C('PK', 'abc2dq', {abc: 'abc', theta: 'th', dq: 'dq'}, {}), C('DL', 'delay', {u: 'dq', y: 'o'}, {Ts: -1, n: 1})]);
  assert.equal(bad.get('DL').error, 'continuous');
  const clarke = est([...base, C('CL', 'abc2ab', {abc: 'abc', ab: 'ab'}, {}), C('DL', 'delay', {u: 'ab', y: 'o'}, {Ts: -1, n: 1})]);
  assert.deepEqual([clarke.get('DL').Ts, clarke.get('DL').offset], [Ts, 0]);
});
