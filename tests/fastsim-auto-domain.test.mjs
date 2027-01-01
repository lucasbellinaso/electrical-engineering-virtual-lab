// domain = 'auto' of the Sample and Hold and of the flip-flops: discrete with the rate of the inputs when all of them share one discrete rate, continuous otherwise.
import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync, rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {runModel} from '../assets/js/fastsim/runner.js';
import {C, makeLoader} from './helpers/harness.mjs';

const dir = mkdtempSync(join(tmpdir(), 'eevl-auto-')), loader = makeLoader(dir);
test.after(() => rmSync(dir, {recursive: true, force: true}));
const Ts = 4e-4;
const src = (tsU = Ts, tsC = Ts) => [C('R', 'ramp', {y: 'u'}, {slope: 1000}), C('SU', 'sampler', {u: 'u', y: 'ud'}, {Ts: tsU}),
  C('CK', 'pulse', {y: 'c0'}, {timing: 'times', v1: 0, v2: 1, per: 8e-4, pw: 4e-4, td: 0}), C('SC', 'sampler', {u: 'c0', y: 'cd'}, {Ts: tsC})];
const run = (components, names = ['o'], extra = {}) => runModel({format: 'eevl-fastsim-model', version: 1, name: 'auto', netlist: {components: [...components, ...names.map((n) => C('P' + n, 'probe', {u: n}, {name: n}))]}, simulation: {tStop: 4e-3, dt: 1e-4, decimation: 1, ...extra}}, {}, {loader});
const series = (r, n) => Array.from(r.signals[n].length === 1 ? r.signals[n][0] : r.signals[n]);
const sh = (p, ports = {u: 'ud', trigger: 'cd', y: 'o'}) => C('X', 'sample_hold', ports, p);
const ff = (p, ports = {d: 'cd', clk: 'cd', q: 'o', qn: 'on'}) => C('X', 'latch', ports, {mode: 'dff', ...p});

test('Sample and Hold auto = discrete Ts herdado when u and trigger share one rate (same result as explicit domain=discrete, Ts=-1)', async () => {
  const a = await run([...src(), sh({domain: 'auto'})]), e = await run([...src(), sh({domain: 'discrete', Ts: -1})]);
  assert.deepEqual(a.rates.o, {Ts, offset: 0});
  assert.deepEqual(series(a, 'o'), series(e, 'o'));
  assert.equal(series(a, 'o').length, 11);
});
test('auto is continuous (no error) with a continuous input, mixed rates, only constants or an unconnected pin', async () => {
  const cont = await run([C('R', 'ramp', {y: 'u'}, {slope: 1000}), C('CK', 'pulse', {y: 'cd'}, {timing: 'times', v1: 0, v2: 1, per: 8e-4, pw: 4e-4, td: 0}), sh({domain: 'auto'}, {u: 'u', trigger: 'cd', y: 'o'})]);
  const ref = await run([C('R', 'ramp', {y: 'u'}, {slope: 1000}), C('CK', 'pulse', {y: 'cd'}, {timing: 'times', v1: 0, v2: 1, per: 8e-4, pw: 4e-4, td: 0}), sh({domain: 'continuous'}, {u: 'u', trigger: 'cd', y: 'o'})]);
  assert.equal(cont.rates.o ?? null, null); assert.deepEqual(series(cont, 'o'), series(ref, 'o'));
  const mixed = await run([...src(Ts, 2 * Ts), sh({domain: 'auto'})]);
  assert.equal(mixed.rates.o ?? null, null);                                    // different rates: the fastest is not chosen silently
  const refMixed = await run([...src(Ts, 2 * Ts), sh({domain: 'continuous'})]);
  assert.deepEqual(series(mixed, 'o'), series(refMixed, 'o'));
  const consts = await run([C('K1', 'constant', {y: 'ud'}, {value: 1}), C('K2', 'constant', {y: 'cd'}, {value: 1}), sh({domain: 'auto'})]);
  assert.equal(consts.rates.o ?? null, null);
  const half = await run([C('R', 'ramp', {y: 'u'}, {slope: 1000}), C('SU', 'sampler', {u: 'u', y: 'ud'}, {Ts}), C('K', 'constant', {y: 'kc'}, {value: 0}), sh({domain: 'auto'}, {u: 'ud', trigger: 'kc', y: 'o'})]);
  assert.deepEqual(half.rates.o, {Ts, offset: 0});                              // constants impose no rate: the sampled data input decides
});
test('flip-flops (D, JK, SR with clock) and the SR latch follow the same rule', async () => {
  const d = await run([...src(), ff({domain: 'auto'})], ['o', 'on']);
  assert.deepEqual(d.rates.o, {Ts, offset: 0});
  assert.deepEqual(series(d, 'o'), series(await run([...src(), ff({domain: 'discrete', Ts: -1})], ['o', 'on']), 'o'));
  const sr = await run([...src(), C('X', 'latch', {s: 'cd', r: 'ud', q: 'o', qn: 'on'}, {domain: 'auto'})], ['o', 'on']);
  assert.deepEqual(sr.rates.o, {Ts, offset: 0});
  const jk = await run([...src(), C('X', 'latch', {j: 'cd', k: 'cd', clk: 'cd', q: 'o', qn: 'on'}, {mode: 'jkff', domain: 'auto'})], ['o', 'on']);
  assert.deepEqual(jk.rates.o, {Ts, offset: 0});
  const cont = await run([C('CK', 'pulse', {y: 'cd'}, {timing: 'times', v1: 0, v2: 1, per: 8e-4, pw: 4e-4, td: 0}), ff({domain: 'auto'})], ['o', 'on']);
  assert.equal(cont.rates.o ?? null, null);
});
test('a shift register of auto flip-flops (feedback through registers) is discrete, and downstream blocks inherit its rate', async () => {
  const chain = [...src(), C('F1', 'latch', {d: 'cd', clk: 'cd', q: 'q1', qn: 'n1'}, {mode: 'dff', domain: 'auto'}), C('F2', 'latch', {d: 'q1', clk: 'cd', q: 'q2', qn: 'n2'}, {mode: 'dff', domain: 'auto'}),
    C('DL', 'delay', {u: 'q2', y: 'o'}, {Ts: -1, n: 1})];
  const r = await run(chain, ['o', 'q2']);
  assert.deepEqual(r.rates.q2, {Ts, offset: 0}); assert.deepEqual(r.rates.o, {Ts, offset: 0});
});
test('an auto block whose source is another auto block (S/H -> flip-flop) resolves in either declaration order', async () => {
  const parts = () => [sh({domain: 'auto'}, {u: 'ud', trigger: 'cd', y: 'h'}), C('F', 'latch', {d: 'h', clk: 'cd', q: 'o', qn: 'on'}, {mode: 'dff', domain: 'auto'})];
  const a = await run([...src(), ...parts()], ['o', 'on']), b = await run([...src(), ...parts().reverse()], ['o', 'on']);
  assert.deepEqual(a.rates.o, {Ts, offset: 0}); assert.deepEqual(series(a, 'o'), series(b, 'o'));
});
test('models without domain (legacy) and with an explicit domain are untouched', async () => {
  const legacy = await run([...src(), C('X', 'latch', {s: 'cd', r: 'ud', q: 'o', qn: 'on'}, {})], ['o', 'on']);
  assert.equal(legacy.rates.o ?? null, null);
  const explicit = await run([...src(), sh({domain: 'continuous'})]);
  assert.equal(explicit.rates.o ?? null, null);
});
