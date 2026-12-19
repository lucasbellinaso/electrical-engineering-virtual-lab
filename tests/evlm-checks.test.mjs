// The checks of an .evlm model (docs/evlm/README.md, `checks`; docs/evlm/PLANO.md, step 7c): one evaluator (assets/js/evlm/checks.js)
// shared by the page, EEVL Scripts and the command line. Each type passes and fails on signals built here, and on runs of an RC and an
// underdamped series RLC whose response is known in closed form (the reference is computed here, not by the simulator).
import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { evaluateChecks, formatCheck, checkSignalNames } from '../assets/js/evlm/checks.js';
import { compileEvlm, classifyChange } from '../assets/js/evlm/compile-fastsim.js';
import { FASTSIM_ENGINE } from '../assets/js/evlm/fastsim-engine.js';
import { runModel } from '../assets/js/fastsim/runner.js';
import { createEvlmDocument } from '../assets/js/evlm/edit.js';
import { makeLoader } from './helpers/harness.mjs';

const dir = mkdtempSync(join(tmpdir(), 'evlm-checks-')), loader = makeLoader(dir);
test.after(() => rmSync(dir, { recursive: true, force: true }));

/** A signal sampled on n+1 instants from 0 to T. */
const sampled = (f, T = 1, n = 1000) => { const t = Float64Array.from({ length: n + 1 }, (_, k) => (k * T) / n); return { t, y: t.map(f) }; };
const one = (check, signals) => evaluateChecks([{ name: 'c', ...check }], { signal: (n) => signals[n] ?? null })[0];

test('steady and peak: the smallest and the largest sample in the window', () => {
  const s = { x: sampled((t) => (t < 0.5 ? 2 * t : 1 + 0.01 * Math.sin(40 * t))) };
  assert.equal(one({ type: 'steady', signal: 'x', min: 0.98, max: 1.02, after: 0.5 }, s).passed, true);
  const early = one({ type: 'steady', signal: 'x', min: 0.98, max: 1.02, after: 0.4 }, s);
  assert.equal(early.passed, false);
  assert.ok(Math.abs(early.measured[0] - 0.8) < 1e-9, 'the window starts at after');
  assert.equal(one({ type: 'steady', signal: 'x', min: 0.98, max: 1.02, after: 0.4, before: 0.45 }, s).passed, false);
  assert.equal(one({ type: 'peak', signal: 'x', max: 1.02 }, s).passed, true);
  assert.equal(one({ type: 'peak', signal: 'x', max: 1.005 }, s).passed, false);
  assert.equal(one({ type: 'peak', signal: 'x', min: 0.1 }, s).passed, false, 'a lower bound reads the smallest sample');
  // a vector signal: every element is read
  const v = { y: { t: Float64Array.from([0, 1]), y: [Float64Array.from([0, 1]), Float64Array.from([0, 3])] } };
  assert.deepEqual(one({ type: 'peak', signal: 'y', max: 2 }, v).measured, [0, 3]);
  assert.equal(one({ type: 'rms', signal: 'y', min: 0 }, v).reason, 'vector');
});

test('settle: the first instant after which the signal stays in the band around its final value', () => {
  const tau = 0.1, s = { x: sampled((t) => 1 - Math.exp(-t / tau), 1, 10000) };
  const r = one({ type: 'settle', signal: 'x', within: 0.02, before: 0.5 }, s);
  const exact = -tau * Math.log(0.02 * (1 - Math.exp(-1 / tau)) + Math.exp(-1 / tau));   // x(1) - x(t) <= 0.02 x(1)
  assert.equal(r.passed, true);
  assert.ok(r.measured >= exact && r.measured - exact <= 1e-4, `${r.measured} vs ${exact}`);   // the first sample in the band
  assert.equal(one({ type: 'settle', signal: 'x', within: 0.02, before: 0.3 }, s).passed, false);
  assert.equal(one({ type: 'settle', signal: 'x', within: 0.001, before: 0.9 }, s).passed, true);
});

test('settle with a target: the band is around it, and a signal that ends outside it never settles', () => {
  const tau = 0.1, s = { x: sampled((t) => 1 - Math.exp(-t / tau), 1, 10000), off: sampled((t) => 0.9 * (1 - Math.exp(-t / tau)), 1, 10000) };
  // toward 1: the band of 2% around the target 1 is entered for good at -tau ln(0.02), earlier than around the last sample
  const exact = -tau * Math.log(0.02);
  const r = one({ type: 'settle', signal: 'x', target: 1, within: 0.02, before: 0.5 }, s);
  assert.equal(r.passed, true);
  assert.ok(r.measured >= exact && r.measured - exact <= 1e-4, `${r.measured} vs ${exact}`);
  // a signal that ends at 0.9 never enters the band of 2% around 1: it fails, whatever before is
  const never = one({ type: 'settle', signal: 'off', target: 1, within: 0.02 }, s);
  assert.equal(never.passed, false);
  assert.ok(Number.isNaN(never.measured));
  assert.equal(formatCheck({ ...never, name: 'c' }, 'pt-BR'), '✗ c: off não assenta na faixa (faixa ±2% de 1)');
  // without a target the same signal settles around its own last sample
  assert.equal(one({ type: 'settle', signal: 'off', within: 0.02, before: 0.5 }, s).passed, true);
  // a signal that leaves the band before the end does not settle at the earlier instant
  const leaves = { y: sampled((t) => (t < 0.9 ? 1 : 1.5)) };
  assert.equal(one({ type: 'settle', signal: 'y', target: 1, within: 0.02 }, leaves).passed, false);
  assert.equal(formatCheck(one({ type: 'settle', signal: 'x', target: 1, within: 0.02, before: 0.5 }, s), 'en'),
    `✓ c: x settles at ${Number(r.measured.toPrecision(4))} s (band ±2% of 1, limit ≤ 0.5 s)`);
  assert.equal(one({ type: 'settle', signal: 'x', target: NaN }, s).reason, 'notNumber');
});

test('settle around a reference of 0 or a negative one: within is absolute at 0 and relative to |reference| otherwise', () => {
  const tau = 0.1, exact = -tau * Math.log(0.02);
  const s = { down: sampled((t) => Math.exp(-t / tau), 1, 10000), neg: sampled((t) => -1 + Math.exp(-t / tau), 1, 10000),
    negBig: sampled((t) => -5 + 5 * Math.exp(-t / tau), 1, 10000) };
  // target 0: the band is ±0.02 in the signal's unit; a percentage of 0 would be no band at all
  const zero = one({ type: 'settle', signal: 'down', target: 0, within: 0.02, before: 0.5 }, s);
  assert.equal(zero.passed, true);
  assert.equal(zero.band, 0.02);
  assert.ok(zero.measured >= exact && zero.measured - exact <= 1e-4, `${zero.measured} vs ${exact}`);
  assert.equal(formatCheck({ ...zero, name: 'c' }, 'pt-BR'), `✓ c: down assenta em ${Number(zero.measured.toPrecision(4))} s (faixa ±0.02 absoluta em torno de 0, limite ≤ 0.5 s)`);
  assert.match(formatCheck({ ...zero, name: 'c' }, 'en'), /\(absolute band ±0\.02 around 0, limit ≤ 0\.5 s\)$/);
  assert.match(formatCheck({ ...zero, name: 'c' }, 'es'), /\(banda absoluta ±0\.02 alrededor de 0, límite ≤ 0\.5 s\)$/);
  assert.equal(one({ type: 'settle', signal: 'down', target: 0, within: 0.001, before: 0.5 }, s).passed, false, 'a narrower absolute band, later');
  // a negative target: the band is within·|target| around it
  const neg = one({ type: 'settle', signal: 'neg', target: -1, within: 0.02 }, s);
  assert.equal(neg.band, 0.02);
  assert.ok(neg.measured >= exact && neg.measured - exact <= 1e-4);
  assert.equal(formatCheck({ ...neg, name: 'c' }, 'en'), `✓ c: neg settles at ${Number(neg.measured.toPrecision(4))} s (band ±2% of -1)`);
  const big = one({ type: 'settle', signal: 'negBig', target: -5, within: 0.02 }, s);
  assert.equal(big.band, 0.1);
  assert.ok(Math.abs(big.measured - neg.measured) < 1e-9, 'the same relative band around -5 is entered at the same instant');
  assert.equal(one({ type: 'settle', signal: 'neg', target: 1, within: 0.02 }, s).passed, false, 'the wrong sign never settles');
  // no target: the reference is the last sample, negative here, and within stays relative to it
  const last = one({ type: 'settle', signal: 'negBig', within: 0.02 }, s);
  assert.equal(last.reference, s.negBig.y.at(-1));
  assert.ok(Math.abs(last.band - 0.02 * Math.abs(s.negBig.y.at(-1))) < 1e-15);
  // no target and a last sample of exactly 0: within is absolute, like target 0
  const toZero = { z: { t: Float64Array.from([0, 1, 2, 3]), y: Float64Array.from([1, 0.5, 0.01, 0]) } };
  const z = one({ type: 'settle', signal: 'z', within: 0.02 }, toZero);
  assert.equal(z.band, 0.02);
  assert.equal(z.measured, 2);
});

test('rms and mean: time integrals over the window, with a target and tolerance or with bounds', () => {
  const s = { x: sampled((t) => 2 * Math.sin(2 * Math.PI * 50 * t), 0.1, 20000) };
  const rms = one({ type: 'rms', signal: 'x', target: Math.SQRT2, tol: 0.001 }, s);
  assert.equal(rms.passed, true, `rms ${rms.measured}`);
  assert.equal(one({ type: 'rms', signal: 'x', target: 1.5, tol: 0.01 }, s).passed, false);
  assert.equal(one({ type: 'mean', signal: 'x', min: -0.01, max: 0.01 }, s).passed, true);
  assert.equal(one({ type: 'mean', signal: 'x', min: 0.5 }, s).passed, false);
  assert.deepEqual(one({ type: 'mean', signal: 'x', target: 1 }, s).limit, { target: 1, tol: 0.01 }, 'tol is 1% when left out');
  // a discrete signal holds each sample until the next instant: its mean weighs the samples by how long they last
  const held = { d: { t: Float64Array.from([0, 0.1, 1]), y: Float64Array.from([0, 1, 1]), held: true } };
  assert.ok(Math.abs(one({ type: 'mean', signal: 'd', target: 0.9 }, held).measured - 0.9) < 1e-12);
  const trap = { d: { t: Float64Array.from([0, 0.1, 1]), y: Float64Array.from([0, 1, 1]) } };
  assert.ok(Math.abs(one({ type: 'mean', signal: 'd', target: 0.95 }, trap).measured - 0.95) < 1e-12, 'a continuous one, by trapezoids');
});

test('overshoot: the excursion beyond the final value, relative to the step, in either direction', () => {
  const s = { up: sampled((t) => 1 - Math.exp(-5 * t) * Math.cos(20 * t), 3, 30000), down: sampled((t) => -(1 - Math.exp(-5 * t) * Math.cos(20 * t)), 3, 30000) };
  const up = one({ type: 'overshoot', signal: 'up', max: 0.5 }, s), down = one({ type: 'overshoot', signal: 'down', max: 0.2 }, s);
  // first peak of 1 - e^{-5t} cos(20t): cos(20t) = -1 near t = π/20 (the extreme of the product is close to it)
  assert.ok(Math.abs(up.measured - down.measured) < 1e-12, 'the same excursion up and down');
  assert.ok(up.measured > 0.4 && up.measured < 0.5, `${up.measured}`);
  assert.equal(up.passed, true);
  assert.equal(down.passed, false);
  const late = { x: sampled((t) => (t < 1 ? (t > 0.5 && t < 0.6 ? 5 : 0) : 1 - Math.exp(-5 * (t - 1)) * Math.cos(20 * (t - 1))), 4, 40000) };
  assert.ok(Math.abs(one({ type: 'overshoot', signal: 'x', max: 0.5, after: 1 }, late).measured - up.measured) < 1e-3, 'after moves the start of the step');
});

test('expect, a missing signal, an empty window and a limit that is not a number fail with the reason', () => {
  assert.equal(one({ type: 'expect', signal: 'max(x) < 1', ok: true }, {}).passed, true);
  assert.equal(one({ type: 'expect', signal: 'max(x) < 1', ok: false }, {}).passed, false);
  const err = one({ type: 'expect', signal: 'nada + 1', error: 'nada?' }, {});
  assert.equal(err.reason, 'error');
  assert.match(formatCheck(err, 'pt-BR'), /✗ c: a expressão não pôde ser avaliada: nada\?/);
  const s = { x: sampled((t) => t) };
  assert.equal(one({ type: 'steady', signal: 'y', min: 0 }, s).reason, 'noSignal');
  assert.equal(one({ type: 'steady', signal: 'x', min: 0, after: 2 }, s).reason, 'empty');
  assert.equal(one({ type: 'steady', signal: 'x', min: 'Vin' }, s).reason, 'notNumber');
  assert.equal(one({ type: 'peak', signal: 'x', max: 0.5 }, { x: { t: [0, 1], y: [0, NaN] } }).passed, false, 'a NaN never passes');
  assert.equal(one({ type: 'nope', signal: 'x' }, s).reason, 'unknown');
});

test('a run of more than 500 000 samples: extremes in one pass, no spread of the samples', () => {
  const n = 600000, s = { x: sampled((t) => 1 - Math.exp(-5 * t) * Math.cos(20 * t), 3, n) };
  assert.equal(s.x.y.length, n + 1);
  const r = evaluateChecks(['steady', 'peak', 'overshoot', 'settle', 'mean', 'rms'].map((type) => ({ name: type, type, signal: 'x', min: -10, max: 10 })),
    { signal: (name) => s[name] });
  assert.ok(r.every((x) => x.passed && !x.reason), JSON.stringify(r.map((x) => [x.name, x.passed, x.reason])));
  const tp = (Math.PI - Math.atan(0.25)) / 20, peak = 1 - Math.exp(-5 * tp) * Math.cos(20 * tp);   // dy/dt = 0: tan(20t) = -1/4
  assert.ok(Math.abs(r[0].measured[1] - peak) < 1e-6, `the largest sample is the first peak: ${r[0].measured[1]} vs ${peak}`);
});

test('a limit or a window that is NaN, not a number or not finite where it must be fails, with its reason', () => {
  const s = { x: sampled((t) => 1 - Math.exp(-t / 0.1)) };
  for (const [check, reason] of [
    [{ type: 'steady', signal: 'x', min: NaN }, 'notNumber'],
    [{ type: 'peak', signal: 'x', max: NaN }, 'notNumber'],
    [{ type: 'steady', signal: 'x', min: 0, after: NaN }, 'notNumber'],   // a window of NaN would read the whole run
    [{ type: 'settle', signal: 'x', within: NaN }, 'notNumber'],          // a band of NaN would settle at the last sample
    [{ type: 'settle', signal: 'x', within: 0.02, before: NaN }, 'notNumber'],
    [{ type: 'rms', signal: 'x', target: 1, tol: NaN }, 'notNumber'],
    [{ type: 'mean', signal: 'x', target: Infinity }, 'notFinite'],
    [{ type: 'settle', signal: 'x', within: Infinity }, 'notFinite'],
    [{ type: 'overshoot', signal: 'x', max: [0.1] }, 'notNumber'],
    [{ type: 'expect', signal: 'x > 0', ok: true, after: NaN }, 'notNumber'],
  ]) {
    const r = one(check, s);
    assert.equal(r.passed, false, JSON.stringify(check));
    assert.equal(r.reason, reason, JSON.stringify(check));
  }
  // an open bound or window is ±inf
  assert.equal(one({ type: 'peak', signal: 'x', min: -Infinity, max: Infinity, before: Infinity }, s).passed, true);
  // the reason an argument could not be evaluated is kept as it came
  const err = one({ type: 'steady', signal: 'x', max: 'Vx*2', error: "max = Vx*2: Função ou variável 'Vx' não definida." }, s);
  assert.equal(err.reason, 'error');
  assert.match(formatCheck(err, 'pt-BR'), /✗ c: a expressão não pôde ser avaliada: max = Vx\*2: Função ou variável 'Vx' não definida\./);
});

test('one line per result: ✓ or ✗, the name, the label, what was measured and the limit', () => {
  const s = { vo: sampled((t) => 12 + 0.1 * Math.sin(50 * t)) };
  const r = evaluateChecks([{ name: 'c1', type: 'steady', signal: 'vo', min: 11.8, max: 12.2, label: 'Saída regulada' },
    { name: 'c2', type: 'rms', signal: 'vo', target: 10, tol: 0.05 }], { signal: (n) => s[n] });
  assert.equal(formatCheck(r[0], 'pt-BR'), '✓ c1 Saída regulada: vo de 11.9 a 12.1 (limite 11.8 a 12.2)');
  assert.equal(formatCheck(r[1], 'en'), '✗ c2: rms(vo) = 12 (target 10 ± 5%)');
  assert.match(formatCheck(r[1], 'es'), /^✗ c2: rms\(vo\) = 12 \(objetivo 10 ± 5%\)$/);
});

test('the names an expect reads: signals, not functions, words or text', () => {
  assert.deepEqual(checkSignalNames({ type: 'expect', signal: "max(abs(vo(t > 5e-3) - Vref)) < 0.3 && any(iL > 1) && strcmp('x', 'y')" }),
    ['vo', 'Vref', 'iL', 'strcmp']);
  assert.deepEqual(checkSignalNames({ type: 'steady', signal: 'R1.n' }), ['R1.n']);
});

const RC = ({ peak = 'max=5' } = {}) => `evlm 1
model rc
  parameters
    Vin = param(10, unit='V')
    R = param(1000, unit='ohm')
    C = param(1e-6, unit='F')
  end
  netlist
    G = ground(p=gnd)
    V1 = vdc(p=a, n=gnd, V=Vin)
    R1 = resistor(p=a, n=vo, R=R)
    C1 = capacitor(p=vo, n=gnd, C=C)
    VM = voltmeter(p=vo, n=gnd, v=vm)
    P1 = probe(u=vm, name='vout')
  end
  simulation = transient(tStop=8e-3, dt=1e-6)
  checks
    c1 = steady(vout, min=0.98*Vin, max=1.02*Vin, after=5e-3, label='Saída')
    c2 = expect(max(vo) < 1.01*Vin)
    c3 = settle(vo, within=0.02, before=4e-3)
    c4 = mean(vm, target=Vin*(1 - R*C/2e-3*(exp(-6e-3/(R*C)) - exp(-8e-3/(R*C)))), tol=1e-3, after=6e-3)
    c5 = peak(R1.n, ${peak})
    c6 = expect(all(vo(t > 6e-3) > 0.99*Vin))
  end
end
`;
async function run(text, params = {}) {
  const c = compileEvlm(text, { engine: FASTSIM_ENGINE });
  assert.ok(c.canSimulate, JSON.stringify([...c.problems.syntax, ...c.problems.validation, ...c.problems.engine].slice(0, 3)));
  return { c, r: await runModel(c.model, params, { loader }) };
}

test('a run answers its checks: probes, nets, pins, limits written with parameters, expect over the signals', async () => {
  const { c, r } = await run(RC());
  const got = Object.fromEntries(r.checks.map((x) => [x.name, x]));
  assert.deepEqual(r.checks.map((x) => [x.name, x.passed]), [['c1', true], ['c2', true], ['c3', true], ['c4', true], ['c5', false], ['c6', true]],
    r.checks.map((x) => formatCheck(x)).join('\n'));
  // the reference: v(t) = Vin (1 - e^{-t/RC}) enters the band of 2% of v(8 ms) for good at -RC ln(0.02 (1 - e^{-8}) + e^{-8}); the check
  // reads the recorded samples (every 10 µs here), so it answers the first one inside
  const exact = -1e-3 * Math.log(0.02 * (1 - Math.exp(-8)) + Math.exp(-8));
  assert.ok(got.c3.measured >= exact - 1e-9 && got.c3.measured - exact <= 1e-5 + 1e-9, `${got.c3.measured} vs ${exact}`);
  assert.deepEqual(got.c1.limit, { min: 9.8, max: 10.2 }, 'limits written with parameters arrive as numbers');
  assert.equal(got.c1.line, 18);
  assert.ok(!Object.keys(r.signals).some((n) => n.startsWith('__ck')), 'the probes the checks add are not among the signals');
  assert.deepEqual(Object.keys(r.signals).sort(), ['VM', 'vout']);
  assert.ok(c.model.checks.every((x) => typeof x.min !== 'number' || x.name !== 'c1'), 'an expression stays an expression in the model');
  // the window's value of a parameter is the one the limits and expect use
  const lower = await run(RC(), { Vin: 5 });
  assert.deepEqual(lower.r.checks.map((x) => [x.name, x.passed]), [['c1', true], ['c2', true], ['c3', true], ['c4', true], ['c5', true], ['c6', true]],
    lower.r.checks.map((x) => formatCheck(x)).join('\n'));
  assert.deepEqual(lower.r.checks[0].limit, { min: 4.9, max: 5.1 });
});

test('expect reads t and the signals only inside its window; arguments that cannot be evaluated fail with the reason', async () => {
  const c = compileEvlm(RC(), { engine: FASTSIM_ENGINE });
  const model = structuredClone(c.model);
  model.checks = [
    { name: 'w1', type: 'expect', signal: 'all(vo > 0.95*Vin)', after: 4e-3 },                 // the charge before 3 ms is outside
    { name: 'w2', type: 'expect', signal: 'all(vo > 0.95*Vin)' },                              // the same, with the charge
    { name: 'w3', type: 'expect', signal: 'min(t) >= 4e-3 && max(t) <= 7e-3 && numel(t) == numel(vo)', after: '4e-3', before: '7*R*C' },
    { name: 'w4', type: 'expect', signal: 'all(vo > 0)', after: 1 },                           // after the end: no instant
    { name: 'e1', type: 'steady', signal: 'vo', max: 'Vx*2' },
    { name: 'e2', type: 'peak', signal: 'vo', max: '[1 2]' },
    { name: 'e3', type: 'expect', signal: 'all(vo > Vx)' },
    { name: 'e4', type: 'settle', signal: 'vo', within: '0/0' },
  ];
  const r = await runModel(model, {}, { loader });
  const got = Object.fromEntries(r.checks.map((x) => [x.name, x]));
  assert.equal(got.w1.passed, true, formatCheck(got.w1));
  assert.equal(got.w2.passed, false, formatCheck(got.w2));
  assert.equal(got.w3.passed, true, formatCheck(got.w3));
  assert.equal(got.w4.reason, 'emptyWindow');
  assert.equal(got.e1.reason, 'error');
  assert.match(got.e1.reasonParams.message, /^max = Vx\*2: .*Vx/);
  assert.equal(got.e2.reason, 'notNumber', 'a vector is not a limit');
  assert.equal(got.e3.reason, 'error');
  assert.match(got.e3.reasonParams.message, /Vx/);
  assert.equal(got.e4.reason, 'notNumber', '0/0 is NaN, never a band');
  assert.ok(r.checks.every((x) => x.name.startsWith('w') || !x.passed), 'no silent pass');
});

test('settle(target=...) is written in .evlm and its target may use the parameters', async () => {
  const text = (target) => RC().replace('c3 = settle(vo, within=0.02, before=4e-3)', `c3 = settle(vo, target=${target}, within=0.02, before=5e-3)`);
  const ok = (await run(text('Vin'))).r.checks.find((x) => x.name === 'c3');
  assert.equal(ok.passed, true, formatCheck(ok));
  assert.ok(Math.abs(ok.measured + 1e-3 * Math.log(0.02)) <= 1e-5 + 1e-9, `${ok.measured}`);   // RC ln(50), to the recorded 10 µs
  const off = (await run(text('1.1*Vin'))).r.checks.find((x) => x.name === 'c3');
  assert.equal(off.passed, false, formatCheck(off));
  assert.equal(off.limit.target, 11);
});

test('the model the page runs (drawn, with no net names) reads the same checks: a net is found by a pin on it', async () => {
  const view = createEvlmDocument(RC(), { lang: 'en' }).view;
  assert.ok(view.model.diagram, 'the page runs a drawn model');
  const r = await runModel(structuredClone(view.model), { Vin: 10 }, { loader });
  assert.deepEqual(r.checks.map((x) => [x.name, x.passed]), [['c1', true], ['c2', true], ['c3', true], ['c4', true], ['c5', false], ['c6', true]],
    r.checks.map((x) => formatCheck(x)).join('\n'));
  assert.deepEqual(view.model.checks.find((x) => x.name === 'c3').at, { vo: 'R1.n' });
  assert.ok(!Object.keys(r.signals).some((n) => n.startsWith('__ck')));
});

test('the overshoot of an underdamped series RLC matches the closed form', async () => {
  // Vin -> R -> L -> C: ζ = (R/2) √(C/L); the step's overshoot is exp(-π ζ / √(1 - ζ²))
  const R = 4, L = 1e-3, C = 10e-6, zeta = (R / 2) * Math.sqrt(C / L), os = Math.exp(-Math.PI * zeta / Math.sqrt(1 - zeta * zeta));
  const text = (max) => `evlm 1
model rlc
  netlist
    G = ground(p=gnd)
    V1 = vdc(p=a, n=gnd, V=1)
    R1 = resistor(p=a, n=b, R=${R})
    L1 = inductor(p=b, n=vo, L=${L})
    C1 = capacitor(p=vo, n=gnd, C=${C})
  end
  simulation = transient(tStop=8e-3, dt=1e-7, decimation=1)
  checks
    c1 = overshoot(vo, max=${max})
  end
end
`;
  const a = await run(text(os * 1.02)), b = await run(text(os * 0.98));
  const m = a.r.checks[0].measured;
  assert.ok(Math.abs(m - os) / os < 0.01, `overshoot ${m} vs ${os} (ζ = ${zeta})`);
  assert.equal(a.r.checks[0].passed, true);
  assert.equal(b.r.checks[0].passed, false);
});

test('checks and the kinds of change: a check moved down a line is graphic, a new limit is structural', () => {
  const ir = (text) => compileEvlm(text, { engine: FASTSIM_ENGINE }).ir;
  const base = RC();
  assert.equal(classifyChange(ir(base), ir(base.replace('  simulation', '\n  simulation'))).kind, 'graphic');
  assert.equal(classifyChange(ir(base), ir(RC({ peak: 'max=6' }))).kind, 'structural');
  // a parameter that a limit uses changes the limit's value only: numbers, and the run evaluates the limit again
  assert.equal(classifyChange(ir(base), ir(base.replace('param(10,', 'param(12,'))).kind, 'numeric');
});
