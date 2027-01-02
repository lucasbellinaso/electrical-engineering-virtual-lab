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

// ---- review of #1079: cycles of automatic blocks do not depend on the declaration order; stored Ts/offset are ignored ----
const ring = (tsA, tsB, offB = 0, domain = 'auto') => [
  C('R', 'ramp', {y: 'u'}, {slope: 1000}), C('SU', 'sampler', {u: 'u', y: 'ud'}, {Ts}),
  C('CA0', 'pulse', {y: 'ca0'}, {timing: 'times', v1: 0, v2: 1, per: 8e-4, pw: 4e-4, td: 0}), C('CA', 'sampler', {u: 'ca0', y: 'ca'}, {Ts: tsA}),
  C('CB0', 'pulse', {y: 'cb0'}, {timing: 'times', v1: 0, v2: 1, per: 8e-4, pw: 4e-4, td: 0}), C('CB', 'sampler', {u: 'cb0', y: 'cb'}, {Ts: tsB, offset: offB}),
  C('A', 'sample_hold', {u: 'b', trigger: 'ca', y: 'a'}, {domain}), C('B', 'sample_hold', {u: 'a', trigger: 'cb', y: 'b'}, {domain})];
const both = async (mk, names = ['a', 'b']) => { const f = await run(mk(), names), r = await run(mk().reverse(), names); return [f, r]; };

test('mutual exchange with the same clock rate: both discrete, in either declaration order', async () => {
  const [f, r] = await both(() => ring(Ts, Ts));
  for (const x of [f, r]) { assert.deepEqual(x.rates.a, {Ts, offset: 0}); assert.deepEqual(x.rates.b, {Ts, offset: 0}); }
  assert.deepEqual(series(f, 'a'), series(r, 'a')); assert.deepEqual(series(f, 'b'), series(r, 'b'));
});
test('mutual exchange with different clock rates or offsets: both continuous in either declaration order (no order-dependent half-discrete result)', async () => {
  for (const [tsA, tsB, off] of [[Ts, 2 * Ts, 0], [Ts, Ts, 1e-4]]) {
    const [f, r] = await both(() => ring(tsA, tsB, off));
    for (const x of [f, r]) { assert.equal(x.rates.a ?? null, null, `${tsA} ${tsB} ${off}`); assert.equal(x.rates.b ?? null, null); }
    assert.deepEqual(series(f, 'a'), series(r, 'a')); assert.deepEqual(series(f, 'b'), series(r, 'b'));
    const ref = await run(ring(tsA, tsB, off, 'continuous'), ['a', 'b']);
    assert.deepEqual(series(f, 'a'), series(ref, 'a'));                       // auto = the explicit continuous block
  }
});
test('a ring of automatic blocks without any source is continuous; a downstream Ts = -1 block then reports the continuous input', async () => {
  const loop = [C('K', 'constant', {y: 'k'}, {value: 0}), C('A', 'sample_hold', {u: 'b', trigger: 'k', y: 'a'}, {domain: 'auto'}), C('B', 'sample_hold', {u: 'a', trigger: 'k', y: 'b'}, {domain: 'auto'})];
  const r = await run(loop, ['a']); assert.equal(r.rates.a ?? null, null);
  await assert.rejects(() => run([...loop, C('DL', 'delay', {u: 'a', y: 'o'}, {Ts: -1, n: 1})], ['o']), /contínu/);
  const [f, g] = await both(() => [...ring(Ts, Ts), C('DL', 'delay', {u: 'a', y: 'o'}, {Ts: -1, n: 1})], ['o']);
  assert.deepEqual(f.rates.o, {Ts, offset: 0}); assert.deepEqual(g.rates.o, {Ts, offset: 0});
});
test('auto ignores a stored Ts / offset, even an expression that no longer evaluates (discrete -> auto)', async () => {
  const stale = {domain: 'auto', Ts: 'Tgone', offset: 'Ogone'};
  const disc = await run([...src(), sh(stale)]);
  assert.deepEqual(disc.rates.o, {Ts, offset: 0});
  const cont = await run([C('R', 'ramp', {y: 'u'}, {slope: 1000}), C('CK', 'pulse', {y: 'cd'}, {timing: 'times', v1: 0, v2: 1, per: 8e-4, pw: 4e-4, td: 0}), sh(stale, {u: 'u', trigger: 'cd', y: 'o'})]);
  assert.equal(cont.rates.o ?? null, null);
  const dff = await run([...src(), ff(stale)], ['o', 'on']); assert.deepEqual(dff.rates.o, {Ts, offset: 0});
  await assert.rejects(() => run([...src(), sh({domain: 'discrete', Ts: 'Tgone'})]), /Tgone/);   // an explicit discrete block still reports it
});
test('editor estimate: automatic blocks resolve with the same rule, in either declaration order', async () => {
  const {estimateInheritedTs} = await import('../assets/js/fastsim/inherit-ts-estimate.js');
  const est = (components) => estimateInheritedTs({format: 'eevl-fastsim-model', version: 1, name: 'e', netlist: {components}, simulation: {tStop: 1e-3, dt: 1e-5}});
  const same = (mk) => [est(mk()), est(mk().reverse())];
  for (const e of same(() => [...ring(Ts, Ts), C('DL', 'delay', {u: 'a', y: 'o'}, {Ts: -1, n: 1})])) assert.deepEqual([e.get('DL').Ts, e.get('DL').offset], [Ts, 0], JSON.stringify([...e]));
  for (const e of same(() => [...ring(Ts, 2 * Ts), C('DL', 'delay', {u: 'a', y: 'o'}, {Ts: -1, n: 1})])) assert.equal(e.get('DL').error, 'continuous');
});

// ---- review of #1079 (second round): pending blocks become definitive continuous and propagate; unknown rates converge ----
test('a self-loop auto block (nothing reaches it) is continuous and the auto block that reads it is continuous too, whatever the order', async () => {
  const parts = () => [...src(), C('K', 'constant', {y: 'k'}, {value: 0}),
    C('A', 'sample_hold', {u: 'a', trigger: 'k', y: 'a'}, {domain: 'auto'}), C('B', 'sample_hold', {u: 'a', trigger: 'cd', y: 'b'}, {domain: 'auto'}),
    C('C', 'sample_hold', {u: 'b', trigger: 'cd', y: 'c'}, {domain: 'auto'})];
  const [f, r] = await both(parts, ['a', 'b', 'c']);
  for (const x of [f, r]) for (const n of ['a', 'b', 'c']) assert.equal(x.rates[n] ?? null, null, n);
  const ref = await run([...parts().slice(0, 5).filter((c) => c.id !== 'A' && c.id !== 'B'), C('A', 'sample_hold', {u: 'a', trigger: 'k', y: 'a'}, {domain: 'continuous'}),
    C('B', 'sample_hold', {u: 'a', trigger: 'cd', y: 'b'}, {domain: 'continuous'}), C('C', 'sample_hold', {u: 'b', trigger: 'cd', y: 'c'}, {domain: 'continuous'})], ['a', 'b', 'c']);
  for (const n of ['b', 'c']) assert.deepEqual(series(f, n), series(ref, n), n);      // the same as the explicit continuous blocks
});
test('editor estimate: an unknown rate converges and does not make independent automatic blocks continuous', async () => {
  const {estimateInheritedTs} = await import('../assets/js/fastsim/inherit-ts-estimate.js');
  const components = [...src(), C('SCR', 'script', {u1: 'u', y1: 'sc'}, {fn: 'f', Ts: 'Tc', nin: 1, nout: 1}),
    C('H1', 'sample_hold', {u: 'sc', trigger: 'sc', y: 'h1'}, {domain: 'auto'}), C('D1', 'delay', {u: 'h1', y: 'd1'}, {Ts: -1, n: 1}),
    C('H2', 'sample_hold', {u: 'ud', trigger: 'cd', y: 'h2'}, {domain: 'auto'}), C('D2', 'delay', {u: 'h2', y: 'd2'}, {Ts: -1, n: 1})];
  for (const list of [components, [...components].reverse()]) {
    const e = estimateInheritedTs({format: 'eevl-fastsim-model', version: 1, name: 'e', netlist: {components: list}, simulation: {tStop: 1e-3, dt: 1e-5}});
    assert.equal(e.get('D1').unknown, true);
    assert.deepEqual([e.get('D2').Ts, e.get('D2').offset], [Ts, 0]);
    assert.equal(e.get('H1').unknown, true); assert.deepEqual([e.get('H2').Ts, e.get('H2').offset], [Ts, 0]);
  }
});
