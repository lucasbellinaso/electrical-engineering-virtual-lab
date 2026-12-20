// Parasitic resistances of the passive elements (docs/validation/fastsim-componentes.md, item 3): `rser` (capacitor, inductor DCR) and `rpar`
// (inductor) must be finite and non-negative; a value outside that (negative, NaN, infinite) is refused with the instance, the parameter and
// the value, in the network core, in the JSON model, in the .evlm text and in the editor, never corrected silently.
import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync, rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {createNetwork} from '../assets/js/fastsim/network.js';
import {runModel} from '../assets/js/fastsim/runner.js';
import {compileEvlm} from '../assets/js/evlm/compile-fastsim.js';
import {FASTSIM_ENGINE} from '../assets/js/evlm/fastsim-engine.js';
import {fastsimDomain} from '../assets/js/editor/domains/fastsim.js';
import {C, makeLoader} from './helpers/harness.mjs';

const dir = mkdtempSync(join(tmpdir(), 'eevl-parasitic-'));
const loader = makeLoader(dir);
test.after(() => rmSync(dir, {recursive: true, force: true}));
const BAD = [-2, -1e-9, NaN, Infinity, -Infinity];
const run = (components, sim = {}) => runModel({format: 'eevl-fastsim-model', version: 1, netlist: {components}, simulation: {dt: 1e-6, tStop: 1e-3, decimation: 1, ...sim}}, {}, {loader});

// ---- core: free response of one element with energy and a 1 Ω resistor in parallel
const freePole = (el, dt = 1e-6, steps = 2000) => {
  const net = createNetwork({elements: [el, {id: 'R', kind: 'R', a: '1', b: '0', value: 1}]});
  const st = net.stepper(dt), x = net.x0(), e0 = Math.abs(x[0]);
  for (let k = 0; k < steps; k++) st.step(x, [], []);
  return {x, e0};
};
test('core: a negative rser (capacitor) or rpar (inductor) is refused, not simulated as an unstable circuit', () => {
  for (const v of BAD) {
    assert.throws(() => createNetwork({elements: [{id: 'C1', kind: 'C', a: '1', b: '0', value: 1e-3, v0: 1, rser: v}, {id: 'R', kind: 'R', a: '1', b: '0', value: 1}]}), /C1: rser/, `C rser=${v}`);
    assert.throws(() => createNetwork({elements: [{id: 'L1', kind: 'L', a: '1', b: '0', value: 1e-3, i0: 1, rpar: v}, {id: 'R', kind: 'R', a: '1', b: '0', value: 1}]}), /L1: rpar/, `L rpar=${v}`);
    assert.throws(() => createNetwork({elements: [{id: 'NC1', kind: 'NC', a: '1', b: '0', x: [-1, 1], y: [-1e-3, 1e-3], rser: v}, {id: 'R', kind: 'R', a: '1', b: '0', value: 1}]}), /NC1: rser/, `NC rser=${v}`);
    assert.throws(() => createNetwork({elements: [{id: 'NL1', kind: 'NL', a: '1', b: '0', x: [-1, 1], y: [-1e-3, 1e-3], rpar: v}, {id: 'R', kind: 'R', a: '1', b: '0', value: 1}]}), /NL1: rpar/, `NL rpar=${v}`);
  }
});
test('core: omitted and zero rser/rpar mean "none"; positive values give the analytic passive decay and non-increasing energy', () => {
  // C = 1 mF, v0 = 1 V, R = 1 Ω, rser = 2 Ω: single pole -1/((R + rser) C) = -333.3 s^-1
  const C0 = 1e-3, rser = 2, dt = 1e-6, steps = 2000;
  const net = createNetwork({elements: [{id: 'C1', kind: 'C', a: '1', b: '0', value: C0, v0: 1, rser}, {id: 'R', kind: 'R', a: '1', b: '0', value: 1}]});
  const st = net.stepper(dt), x = net.x0();
  let e = Infinity;
  for (let k = 0; k < steps; k++) { st.step(x, [], []); assert.ok(x[0] <= e + 1e-15); e = x[0]; }
  const expected = Math.exp(-steps * dt / ((1 + rser) * C0));
  assert.ok(Math.abs(x[0] - expected) / expected < 1e-6, `${x[0]} vs ${expected}`);
  for (const extra of [{}, {rser: 0}, {rpar: 0}]) assert.ok(freePole({id: 'L1', kind: 'L', a: '1', b: '0', value: 1e-3, i0: 1, ...extra}).x[0] < 1);
});

// ---- JSON model (model.js): the instance, the parameter and the value are in the message
test('JSON model: inductor rser/rpar, capacitor rser and the nonlinear/coupled equivalents reject invalid values', async () => {
  const cases = [
    ['L1', 'inductor', {L: 1e-3, i0: 0}, 'rser'], ['L1', 'inductor', {L: 1e-3, i0: 0}, 'rpar'], ['C1', 'capacitor', {C: 1e-6, v0: 0}, 'rser'],
    ['L1', 'sat_inductor', {i: [-1, 1], lambda: [-1e-3, 1e-3], i0: 0}, 'rpar'], ['C1', 'nl_capacitor', {v: [-1, 1], q: [-1e-6, 1e-6], v0: 0}, 'rser'],
    ['L1', 'cinductor', {L1: 1e-3, L2: 1e-3, k: 0.5, i1: 0, i2: 0}, 'rpar'],
  ];
  for (const [id, type, base, key] of cases) for (const v of [-2, NaN, Infinity]) {
    const ports = type === 'cinductor' ? {a1: 'a', b1: '0', a2: 'b', b2: '0'} : {p: 'a', n: '0'};
    await assert.rejects(run([C('V1', 'vdc', {p: 'a', n: '0'}, {V: 1}), C('R1', 'resistor', {p: 'a', n: 'b'}, {R: 1}), C(id, type, ports, {...base, [key]: v})]),
      (e) => e.message.includes(id) && e.message.includes(key) && e.message.includes(String(v)), `${type}.${key}=${v}`);
  }
});
test('JSON model: an inductor with rser > 0 and a capacitor with rser > 0 still run; zero and omitted are accepted', async () => {
  for (const extra of [{}, {rser: 0, rpar: 0}, {rser: 0.5, rpar: 1e6}]) {
    const r = await run([C('V1', 'vdc', {p: 'a', n: '0'}, {V: 1}), C('R1', 'resistor', {p: 'a', n: 'b'}, {R: 1}), C('L1', 'inductor', {p: 'b', n: '0'}, {L: 1e-3, i0: 0, ...extra})]);
    assert.ok(r.t.length > 10);
  }
  // the capacitor named in the title: the same three cases, plus a positive rser that changes the response (it is not silently dropped)
  const cap = async (extra) => run([C('V1', 'vdc', {p: 'a', n: '0'}, {V: 1}), C('R1', 'resistor', {p: 'a', n: 'b'}, {R: 1}), C('C1', 'capacitor', {p: 'b', n: '0'}, {C: 1e-4, v0: 0, ...extra}), C('VM', 'voltmeter', {p: 'b', n: '0', v: 'v'})], {tStop: 1e-3});
  const base = await cap({}), zero = await cap({rser: 0}), pos = await cap({rser: 0.5});
  assert.deepEqual(Array.from(zero.signals.VM), Array.from(base.signals.VM));
  assert.ok(pos.t.length > 10 && Math.abs(pos.signals.VM.at(-1) - base.signals.VM.at(-1)) > 1e-6, 'a positive capacitor rser is simulated, not ignored');
});

// ---- .evlm text: the same refusal, through the one compiler
test('.evlm text: a negative rser/rpar is refused when the model runs, naming the instance and the parameter', async () => {
  const text = (extra) => `evlm 1\nmodel rl\n  netlist\n    V1 = vdc(p=a, n=gnd, V=1)\n    R1 = resistor(p=a, n=b, R=1)\n    L1 = inductor(p=b, n=gnd, L=1e-3, i0=0, ${extra})\n  end\n  simulation = transient(tStop=1e-3, dt=1e-6, decimation=1)\nend\n`;
  for (const extra of ['rser=-1', 'rpar=-0.5']) {
    const c = compileEvlm(text(extra), {engine: FASTSIM_ENGINE});
    const problems = [...c.problems.validation, ...c.problems.engine].map((p) => p.message ?? String(p)).join(' | ');
    let refused = problems.includes(extra.slice(0, 4));
    if (c.canSimulate) await run(c.model.netlist.components, {}).then(() => {}, (e) => { refused = e.message.includes('L1') && e.message.includes(extra.slice(0, 4)); });
    assert.ok(refused, `${extra}: ${problems}`);
  }
  const ok = compileEvlm(text('rser=0.1, rpar=1e6'), {engine: FASTSIM_ENGINE});
  assert.ok(ok.canSimulate);
});

// ---- editor: the inspector check (descriptor.check) refuses it before anything is applied
test('editor: descriptor checks refuse invalid literal values; expressions are left to the model', () => {
  const T = fastsimDomain.types;
  for (const [type, key] of [['inductor', 'rser'], ['inductor', 'rpar'], ['capacitor', 'rser'], ['sat_inductor', 'rpar'], ['nl_capacitor', 'rser'], ['cinductor', 'rpar']]) {
    assert.equal(typeof T[type].check, 'function', `${type}.check`);
    for (const v of ['-1', '-1e-9', 'NaN', 'Infinity']) { const e = T[type].check({[key]: v}); assert.ok(e && e.param === key, `${type}.${key}=${v}`); }
    for (const v of ['0', '2', '1e6', 'Rx*2', '']) assert.equal(T[type].check({[key]: v}), null, `${type}.${key}=${v}`);
  }
});
