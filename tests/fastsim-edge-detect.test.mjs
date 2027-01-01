// C5: edge / zero-crossing detector (edge_detect).
import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync, rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {runModel} from '../assets/js/fastsim/runner.js';
import {BLOCKS} from '../assets/js/fastsim/blocks.js';
import {C, makeLoader} from './helpers/harness.mjs';

const dir = mkdtempSync(join(tmpdir(), 'eevl-edge-detect-')), loader = makeLoader(dir);
test.after(() => rmSync(dir, {recursive: true, force: true}));
const run = (components, simulation = {}) => runModel({format: 'eevl-fastsim-model', version: 1, name: 'ed', netlist: {components: [...components, C('P', 'probe', {u: 'y'}, {name: 'y'})]},
  simulation: {tStop: 1e-3, dt: 1e-5, decimation: 1, ...simulation}}, {}, {loader});
const vals = (r, n = 'y') => Array.from(r.signals[n].length === 1 ? r.signals[n][0] : r.signals[n]);
// a sampled sequence of values read at each tick (Ts = 1e-4), sequence given as a 'points' block with stair-free reading at the ticks
const seq = (values) => [C('PT', 'points', {y: 'p'}, {t: `[${values.map((_, i) => i * 1e-4).join(' ')}]`, y: `[${values.join(' ')}]`, interp: 'steps'}), C('SP', 'sampler', {u: 'p', y: 'u'}, {Ts: 1e-4})];
const det = (p) => C('X', 'edge_detect', {u: 'u', y: 'y'}, p);
const at = async (values, p, extra) => vals(await run([...seq(values), det({domain: 'discrete', Ts: -1, ...p})], {tStop: (values.length - 1) * 1e-4, ...extra}));

test('lógico: subida, descida e ambas; a primeira amostra nunca gera evento, nem a 1', async () => {
  assert.deepEqual(await at([1, 1, 0, 0, 1, 0, 1], {kind: 'logic', edge: 'rising'}), [0, 0, 0, 0, 1, 0, 1]);
  assert.deepEqual(await at([1, 1, 0, 0, 1, 0, 1], {kind: 'logic', edge: 'falling'}), [0, 0, 1, 0, 0, 1, 0]);
  assert.deepEqual(await at([1, 1, 0, 0, 1, 0, 1], {kind: 'logic', edge: 'both', dtype: 'int'}), [0, 0, -1, 0, 1, -1, 1]);
  assert.deepEqual(await at([0, 0, 2, 0, 0.5, 0], {kind: 'logic', edge: 'both', dtype: 'int'}), [0, 0, 1, -1, 1, -1]);   // any nonzero value is true
});
test('passagem por zero: − 0 + conta uma subida; + 0 + e tangência não contam; sinal inicial zero não gera evento', async () => {
  assert.deepEqual(await at([-1, 0, 1, 0, -1], {kind: 'zero', edge: 'both', dtype: 'int'}), [0, 0, 1, 0, -1]);
  assert.deepEqual(await at([1, 0, 1, 0, 1], {kind: 'zero', edge: 'both', dtype: 'int'}), [0, 0, 0, 0, 0]);
  assert.deepEqual(await at([-1, 0, 0, 0, -1], {kind: 'zero', edge: 'both', dtype: 'int'}), [0, 0, 0, 0, 0]);
  assert.deepEqual(await at([0, 0, 1, -1, 1], {kind: 'zero', edge: 'both', dtype: 'int'}), [0, 0, 0, -1, 1]);   // starts at zero: the first sign only registers
});
test('NaN é falso no lógico e não muda a referência na passagem por zero (nível do bloco)', () => {
  const B = BLOCKS.edge_detect, mk = (p) => B.init({dt: 1e-5, ...p}, {id: 'X', dt: 1e-5});
  const feed = (s, seq) => seq.map((v, i) => { const o = [new Float64Array(1)], c = {k: i, t: i * 1e-5}; B.output(s, [[v]], o, c); B.update(s, [[v]], c); return o[0][0]; });
  // continuous: an event also covers the first grid point at or after it, so the event at a grid instant lasts that instant only
  assert.deepEqual(feed(mk({kind: 'zero', edge: 'both', dtype: 'int'}), [-2, NaN, -1, 3, NaN, 3, -3]), [0, 0, 0, 1, 0, 0, -1]);
  assert.deepEqual(feed(mk({kind: 'logic', edge: 'both', dtype: 'int'}), [1, NaN, 1, 0]), [0, -1, 1, -1]);
});
test('senoide: as passagens de subida detectadas coincidem com as calculadas nas mesmas amostras', async () => {
  const f = 1000, Ts = 1e-5, n = 500;
  const r = await run([C('S', 'sine', {y: 's'}, {amp: 1, f, phase: 0}), C('SP', 'sampler', {u: 's', y: 'u'}, {Ts}), det({kind: 'zero', edge: 'rising', domain: 'discrete', Ts: -1})], {tStop: 5e-3, dt: 1e-5});
  const y = vals(r), ref = Array.from({length: y.length}, (_, k) => Math.sin(2 * Math.PI * f * k * Ts));
  let last = 0; const expected = ref.map((v) => { const g = Math.sign(v); const ev = g !== 0 && last !== 0 && g !== last && g > 0 ? 1 : 0; if (g !== 0) last = g; return ev; });
  assert.deepEqual(y, expected);
  assert.ok(y.filter(Boolean).length >= 4 && n > 0);                                        // about one rising crossing per millisecond
});
test('contínuo: o sinal gravado na grade é o mesmo com ou sem localização; com o passo cortado a borda é vista no instante exato', async () => {
  const t0 = 21e-6, mk = (ev) => run([C('U', 'step', {y: 'u'}, {t0, before: 0, after: 1}), det({kind: 'logic', edge: 'rising', domain: 'continuous'})], {tStop: 4e-4, dt: 1e-4, switchingEvents: ev});
  const a = await mk(true), b = await mk(false);
  assert.deepEqual(vals(a), [0, 1, 0, 0, 0]);
  assert.deepEqual(vals(b), [0, 1, 0, 0, 0]);
  assert.ok(a.stats.timerCuts >= 1 && !(b.stats.timerCuts > 0));
});
test('contínuo: um SR por nível ligado à saída conta o evento uma vez (armado no instante da borda, não na grade)', async () => {
  const t0 = 21e-6, period = 1e-4;
  const r = await run([C('U', 'step', {y: 'u'}, {t0, before: 0, after: 1}), det({kind: 'logic', edge: 'rising', domain: 'continuous'}), C('K0', 'constant', {y: 'r'}, {value: 0}),
    C('L', 'latch', {s: 'y', r: 'r', q: 'q', qn: 'qn'}, {}), C('P2', 'probe', {u: 'q'}, {name: 'q'})], {tStop: 4e-4, dt: 1e-4, switchingEvents: true});
  assert.deepEqual(vals(r, 'q'), [0, 1, 1, 1, 1]);
});
test('auto herda a taxa do sampler; com entrada contínua é contínuo; complexo e entrada vetorial são recusados', async () => {
  const a = await run([...seq([0, 1, 0, 1]), det({kind: 'logic', domain: 'auto'})], {tStop: 3e-4});
  assert.deepEqual(a.rates.y, {Ts: 1e-4, offset: 0});
  const c = await run([C('R', 'ramp', {y: 'u'}, {slope: 1000}), det({kind: 'zero', domain: 'auto'})], {tStop: 1e-4});
  assert.equal(c.rates.y ?? null, null);
  await assert.rejects(run([C('K', 'constant', {y: 'u'}, {value: '[1 2]'}), det({})]), /entrada escalar/);
  await assert.rejects(run([C('K', 'constant', {y: 'u'}, {value: 1}), det({kind: 'weird'})]), /kind deve ser logic ou zero/);
  await assert.rejects(run([C('K', 'constant', {y: 'u'}, {value: 1}), det({edge: 'up'})]), /edge deve ser/);
});
test('o domínio discreto mantém a saída entre ticks e não vê pulso entre ticks', async () => {
  const r = await run([C('U', 'pulse', {y: 'u'}, {timing: 'times', v1: 0, v2: 1, per: 1e-3, pw: 2e-5, td: 3e-5}), det({kind: 'logic', edge: 'both', domain: 'discrete', Ts: 1e-4})], {tStop: 5e-4, dt: 1e-5});
  assert.deepEqual(vals(r), [0, 0, 0, 0, 0, 0]);                                         // a 20 µs pulse entirely between two ticks is not seen
});

test('contínuo: duas subidas dentro de um mesmo dt são dois eventos para um JK (T) e não se repetem nos outros cortes', async () => {
  // per 20 µs, pw 10 µs, td 10 µs: rising at 10, 35, 60, 85 µs, dt = 100 µs: four rising edges inside one dt.
  const mk = (ev) => run([C('U', 'pulse', {y: 'u'}, {timing: 'times', v1: 0, v2: 1, per: 2.5e-5, pw: 1e-5, td: 1e-5}), det({kind: 'logic', edge: 'rising', domain: 'continuous'}),
    C('K1', 'constant', {y: 'one'}, {value: 1}), C('FF', 'latch', {j: 'one', k: 'one', clk: 'y', q: 'q', qn: 'qn'}, {mode: 'jkff', domain: 'continuous'}), C('P2', 'probe', {u: 'q'}, {name: 'q'})],
    {tStop: 1e-4, dt: 1e-4, switchingEvents: ev});
  const a = await mk(true);
  assert.equal(vals(a, 'q').at(-1), 0);                        // four toggles: q is back to 0 (a fused pulse would toggle it once)
  assert.ok(a.stats.timerCuts >= 4);
});

test('contínuo: zero de rampa/senoide direta não é localizado e o compilador avisa; com eventos desligados também', async () => {
  const warn = async (comps, sim) => {
    const logs = [];
    await runModel({format: 'eevl-fastsim-model', version: 1, name: 'w', netlist: {components: [...comps, C('P', 'probe', {u: 'y'}, {name: 'y'})]}, simulation: {tStop: 1e-4, dt: 1e-4, decimation: 1, ...sim}}, {}, {loader, onLog: (x) => logs.push(x)});
    return logs.filter((x) => x.includes('detector de bordas contínuo'));
  };
  const step = [C('U', 'step', {y: 'u'}, {t0: 3e-5, before: 0, after: 1}), det({kind: 'logic', domain: 'continuous'})];
  assert.equal((await warn([C('R', 'ramp', {y: 'u'}, {slope: 1000}), det({kind: 'zero', domain: 'continuous'})], {switchingEvents: true})).length, 1);
  assert.equal((await warn(step, {switchingEvents: true})).length, 0);
  assert.match((await warn(step, {switchingEvents: false}))[0], /eventos desligados/);
});

test('edge=both em cortes consecutivos: bool fica em alto (um consumidor por borda vê UM evento); int alterna +1/-1 e o flip-flop vê cada subida (contrato documentado)', async () => {
  const mk = (dtype) => run([C('U', 'pulse', {y: 'u'}, {timing: 'times', v1: 0, v2: 1, per: 2.5e-5, pw: 1e-5, td: 1e-5}), det({kind: 'logic', edge: 'both', dtype, domain: 'continuous'}),
    C('K1', 'constant', {y: 'one'}, {value: 1}), C('FF', 'latch', {j: 'one', k: 'one', clk: 'y', q: 'q', qn: 'qn'}, {mode: 'jkff', domain: 'continuous'}), C('P2', 'probe', {u: 'q'}, {name: 'q'})],
    {tStop: 1e-4, dt: 1e-4, switchingEvents: true});
  // rising at 10, 35, 60, 85 µs and falling at 20, 45, 70, 95 µs: every cut is an event
  assert.equal(vals(await mk('bool'), 'q').at(-1), 1);      // the output never returns to 0: one rising edge for the flip-flop
  assert.equal(vals(await mk('int'), 'q').at(-1), 0);       // +1, -1, +1, -1 ...: four rising edges, an even number of toggles
});
