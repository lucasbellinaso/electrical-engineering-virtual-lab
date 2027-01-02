// R, L and C with the value by external control (docs/FAST-SIM.md, "Valor por controle externo"; validação em docs/validation/fastsim-rlc-controle-externo.md).
// The tolerances are fixed here, before any run:
//   - constant control signal against the fixed value: identical sample by sample (the same network and the same arithmetic);
//   - values that change on the grid (steps of R, L or C): the network is exact ZOH with a DC source, so the closed form holds to 1e-12 (absolute, signals of order 1);
//   - conservation at each change: flux L·i and charge C·v continuous to 1e-12 (relative);
//   - a value that varies all the time (sampled at the start of each step): the discharge of C(t) or L(t) through R against the integral of the exact equation
//     (independent reference, composite Simpson), error ≤ 2e-3 relative at dt = 1e-6, first order: the error halves with dt (ratio between 1.8 and 2.2).
import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync, rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {runModel} from '../assets/js/fastsim/runner.js';
import {createNetwork} from '../assets/js/fastsim/network.js';
import {compileEvlm} from '../assets/js/evlm/compile-fastsim.js';
import {FASTSIM_ENGINE} from '../assets/js/evlm/fastsim-engine.js';
import {createEvlmDocument} from '../assets/js/evlm/edit.js';
import {printEvlmModel} from '../assets/js/evlm/fastsim-print.js';
import {parseModelText, printModelText, sameTopology} from '../assets/js/fastsim/text-model.js';
import {FASTSIM_MODEL_TYPES} from '../assets/js/editor/domains/fastsim.js';
import {portSpecs} from '../assets/js/fastsim/model.js';
import {fastsimSymbolRenderer, valueText} from '../assets/js/editor/domains/fastsim-view.js';
import {createFastSimRegistry} from '../assets/js/fastsim/submodel.js';
import {C, makeLoader} from './helpers/harness.mjs';

const dir = mkdtempSync(join(tmpdir(), 'eevl-rlc-ctl-'));
const loader = makeLoader(dir);
test.after(() => rmSync(dir, {recursive: true, force: true}));
const run = (components, sim = {}, extra = {}) => runModel({format: 'eevl-fastsim-model', version: 1, name: 't', netlist: {components}, simulation: {dt: 1e-6, tStop: 1e-3, decimation: 1, ...sim}}, {}, {loader, ...extra});
const G0 = C('G0', 'ground', {p: '0'});
const maxAbs = (a, b) => { let e = 0; for (let i = 0; i < a.length; i++) e = Math.max(e, Math.abs(a[i] - b[i])); return e; };
const maxErr = (t, y, f) => { let e = 0; for (let i = 0; i < t.length; i++) e = Math.max(e, Math.abs(y[i] - f(t[i]))); return e; };
const SQ = 1e-12;   // half-open window at a change instant: the sample at t0 is the left value (the new value acts from t0 on)

test('descriptor: extR, extL, extC off by default and for files saved before; on, the pin u appears and the value field hides', () => {
  for (const [type, q] of [['resistor', 'R'], ['inductor', 'L'], ['capacitor', 'C']]) {
    const d = FASTSIM_MODEL_TYPES[type], ext = `ext${q}`;
    assert.equal(d.params[ext].default, false);
    assert.equal(d.params[ext].since, true, 'older files take the default (off)');
    assert.deepEqual(d.params[q].when, {[ext]: [false]});
    assert.deepEqual(d.ports({}).map((p) => p.id), ['p', 'n']);
    const on = d.ports({[ext]: true}), u = on.find((p) => p.id === 'u');
    assert.deepEqual(on.map((p) => p.id), ['p', 'n', 'u']);
    assert.equal(u.kind, 'signal-in');
    assert.deepEqual(u.offset, {x: 10, y: 40}, 'at the foot of the diagonal arrow');
    assert.deepEqual(portSpecs(type, {[ext]: 'true'}).map((p) => `${p.id}:${p.dir}`), ['p:e', 'n:e', 'u:in']);
  }
});

test('symbol: the solid diagonal arrow of a variable element crosses R, L and C only with the control on, from the pin u; the hidden value is not written under the id', () => {
  const reg = createFastSimRegistry(), defaults = (type) => Object.fromEntries(Object.entries(reg.getType(type).params).map(([k, s]) => [k, s.default]));
  const dom = {createElementNS: (ns, tag) => { const a = {}; return {tag, a, children: [], setAttribute(k, v) { a[k] = v; }, appendChild(c) { this.children.push(c); return c; }, append(...c) { this.children.push(...c); }, set textContent(v) { this.text = v; }}; }};
  const arrows = (type, params) => fastsimSymbolRenderer({id: 'X1', type, params: {...defaults(type), ...params}, rotation: 0, mirror: false}, {document: dom}).node.children.filter((q) => q.a.class === 'fs-tap-arrow');
  for (const [type, q, styles] of [['resistor', 'R', ['zigzag', 'rectangle']], ['inductor', 'L', ['air-core', 'iron-core', 'series-rl']], ['capacitor', 'C', ['parallel-plates', 'polarized', 'series-rc']]]) {
    for (const symbolStyle of styles) {
      assert.equal(arrows(type, {symbolStyle}).length, 0, `${type} ${symbolStyle} off`);
      const on = arrows(type, {symbolStyle, [`ext${q}`]: true});
      assert.equal(on.length, 1, `${type} ${symbolStyle} on`);
      assert.match(on[0].a.d, /^M10 40L/, 'the arrow starts at the pin u');
    }
    assert.equal(valueText({type, params: {[q]: '2'}}), `2${reg.getType(type).params[q].unit}`);
    assert.equal(valueText({type, params: {[q]: '2', [`ext${q}`]: true}}), '');
  }
});

test('a constant control signal gives exactly the fixed-value result (R, L and C)', async () => {
  const cases = [
    ['R', (ext) => [C('V1', 'vdc', {p: 'in', n: '0'}, {V: 1}), ext ? C('R1', 'resistor', {p: 'in', n: 'a', u: 'k'}, {R: 5, extR: true}) : C('R1', 'resistor', {p: 'in', n: 'a'}, {R: 100}), C('C1', 'capacitor', {p: 'a', n: '0'}, {C: 1e-6, v0: 0})], 100],
    ['L', (ext) => [C('V1', 'vdc', {p: 'in', n: '0'}, {V: 1}), C('R1', 'resistor', {p: 'in', n: 'a'}, {R: 1}), ext ? C('L1', 'inductor', {p: 'a', n: '0', u: 'k'}, {L: 7, i0: 0.2, rser: 0.1, rpar: 50, extL: true}) : C('L1', 'inductor', {p: 'a', n: '0'}, {L: 1e-3, i0: 0.2, rser: 0.1, rpar: 50})], 1e-3],
    ['C', (ext) => [C('V1', 'vdc', {p: 'in', n: '0'}, {V: 1}), C('R1', 'resistor', {p: 'in', n: 'a'}, {R: 100}), ext ? C('C1', 'capacitor', {p: 'a', n: '0', u: 'k'}, {C: 3, v0: 0.3, rser: 0.5, extC: true}) : C('C1', 'capacitor', {p: 'a', n: '0'}, {C: 1e-6, v0: 0.3, rser: 0.5})], 1e-6],
  ];
  for (const [q, build, value] of cases) {
    const meters = [C('VM', 'voltmeter', {p: 'a', n: '0', v: 'va'}), C('AM', 'ammeter', {p: 'in', n: 'in2', i: 'ii'})];
    const wire = (list) => list.map((c) => (c.id === 'R1' ? {...c, ports: {...c.ports, p: 'in2'}} : c));
    const fixed = await run([...wire(build(false)), ...meters, G0]);
    const ctl = await run([...wire(build(true)), C('K1', 'constant', {y: 'k'}, {value}), ...meters, G0]);
    for (const k of Object.keys(fixed.signals)) assert.deepEqual(Array.from(ctl.signals[k]), Array.from(fixed.signals[k]), `${q}: ${k} identical`);
  }
});

test('RC with a step of R: v continuous, time constant RC before and after (closed form, 1e-12)', async () => {
  const t0 = 2e-4, R1 = 100, R2 = 50, Cv = 1e-6;
  const r = await run([C('V1', 'vdc', {p: 'in', n: '0'}, {V: 1}), C('R1', 'resistor', {p: 'in', n: 'a', u: 'rc'}, {extR: true}), C('S1', 'step', {y: 'rc'}, {t0, before: R1, after: R2}),
    C('C1', 'capacitor', {p: 'a', n: '0'}, {C: Cv, v0: 0}), C('VM', 'voltmeter', {p: 'a', n: '0', v: 'vc'}), G0]);
  const v1 = 1 - Math.exp(-t0 / (R1 * Cv));
  const exact = (t) => (t <= t0 + SQ ? 1 - Math.exp(-t / (R1 * Cv)) : 1 + (v1 - 1) * Math.exp(-(t - t0) / (R2 * Cv)));
  assert.ok(maxErr(r.t, r.signals.VM, exact) <= 1e-12, `erro ${maxErr(r.t, r.signals.VM, exact)}`);
});

test('RL with a step of L: flux conserved at the change (i+ = i-·L1/L2), then time constant L2/R (closed form, 1e-12)', async () => {
  const t0 = 1e-3, R = 1, L1 = 1e-3, L2 = 2e-3;
  const r = await run([C('V1', 'vdc', {p: 'in', n: '0'}, {V: 1}), C('R1', 'resistor', {p: 'in', n: 'a'}, {R}), C('AM', 'ammeter', {p: 'a', n: 'b', i: 'il'}),
    C('L1', 'inductor', {p: 'b', n: '0', u: 'lc'}, {extL: true, i0: 0}), C('S1', 'step', {y: 'lc'}, {t0, before: L1, after: L2}), G0], {tStop: 5e-3});
  const im = (1 - Math.exp(-t0 * R / L1)) / R, ip = im * L1 / L2;
  const exact = (t) => (t <= t0 + SQ ? (1 - Math.exp(-t * R / L1)) / R : 1 / R + (ip - 1 / R) * Math.exp(-(t - t0) * R / L2));
  assert.ok(maxErr(r.t, r.signals.AM, exact) <= 1e-12, `erro ${maxErr(r.t, r.signals.AM, exact)}`);
  const k = r.t.findIndex((t) => t > t0 + SQ);
  assert.ok(Math.abs(r.signals.AM[k - 1] * L1 - im * L1) <= 1e-12 && Math.abs(r.signals.AM[k] - exact(r.t[k])) <= 1e-12, 'jump of the current at the change');
});

test('RC with a step of C: charge conserved at the change (v+ = v-·C1/C2), then time constant R·C2 (closed form, 1e-12)', async () => {
  const t0 = 2e-4, R = 100, C1 = 1e-6, C2 = 2e-6;
  const comps = [C('V1', 'vdc', {p: 'in', n: '0'}, {V: 1}), C('R1', 'resistor', {p: 'in', n: 'a'}, {R}), C('C1', 'capacitor', {p: 'a', n: '0', u: 'cc'}, {extC: true, v0: 0}),
    C('S1', 'step', {y: 'cc'}, {t0, before: C1, after: C2}), C('VM', 'voltmeter', {p: 'a', n: '0', v: 'vc'}), G0];
  const r = await run(comps);
  const vm = 1 - Math.exp(-t0 / (R * C1)), vp = vm * C1 / C2;
  const exact = (t) => (t <= t0 + SQ ? 1 - Math.exp(-t / (R * C1)) : 1 + (vp - 1) * Math.exp(-(t - t0) / (R * C2)));
  assert.ok(maxErr(r.t, r.signals.VM, exact) <= 1e-12, `erro ${maxErr(r.t, r.signals.VM, exact)}`);
  for (const sim of [{switchingEvents: true}, {physicalCoupling: 'predictive'}]) {   // the same value per step with events and with the predictive coupling
    const q = await run(comps, sim);
    assert.ok(maxErr(q.t, q.signals.VM, exact) <= 1e-12, JSON.stringify(sim));
  }
});

test('network: A → B → A keeps the flux and the charge at every change, the first value only sets it, and each value builds its topology once', () => {
  const net = createNetwork({elements: [
    {id: 'V1', kind: 'V', a: 'in', b: '0', input: 0}, {id: 'R1', kind: 'R', a: 'in', b: 'a', value: 1, ctl: true},
    {id: 'L1', kind: 'L', a: 'a', b: 'b', value: 1e-3, i0: 0.5, ctl: true}, {id: 'C1', kind: 'C', a: 'b', b: '0', value: 1e-6, v0: 2, ctl: true},
  ]});
  const st = net.stepper(1e-6), x = net.x0(), u = Float64Array.of(1), y = new Float64Array(net.ny), sw = new Uint8Array(0);
  const iL = net.stateNames.indexOf('i(L1)'), vC = net.stateNames.indexOf('v(C1)');
  assert.equal(st.setControlledValue('L1', 4e-3, x), true); assert.equal(st.setControlledValue('C1', 5e-6, x), true); st.setControlledValue('R1', 10, x);
  assert.deepEqual([x[iL], x[vC]], [0.5, 2], 'the first value does not rescale: i0 and v0 belong to it');
  const values = [[4e-3, 5e-6, 10], [1e-3, 1e-6, 2], [4e-3, 5e-6, 10], [1e-3, 1e-6, 2]];
  let prev = values[0];
  for (let k = 0; k < 40; k++) {
    const v = values[Math.floor(k / 10)];
    const flux = x[iL] * prev[0], charge = x[vC] * prev[1];
    st.setControlledValue('L1', v[0], x); st.setControlledValue('C1', v[1], x); st.setControlledValue('R1', v[2], x);
    assert.ok(Math.abs(x[iL] * v[0] - flux) <= 1e-12 * Math.abs(flux) && Math.abs(x[vC] * v[1] - charge) <= 1e-12 * Math.abs(charge), `conservation at step ${k}`);
    assert.equal(st.setControlledValue('L1', v[0], x), false, 'the same value changes nothing');
    st.step(x, u, sw, y);
    prev = v;
  }
  assert.equal(st.stats().topologies, 2, 'A → B → A reuses the cached topology');
});

test('network: a non-positive or non-finite value is refused; L with a mutual coupling and C with a mutual capacitance cannot be controlled', () => {
  const net = createNetwork({elements: [{id: 'V1', kind: 'V', a: 'in', b: '0', input: 0}, {id: 'R1', kind: 'R', a: 'in', b: '0', value: 1, ctl: true}]});
  const st = net.stepper(1e-6), x = net.x0();
  for (const v of [0, -1, NaN, Infinity, '2']) assert.throws(() => st.setControlledValue('R1', v, x), (e) => e.code === 'FASTSIM_CONTROL_VALUE' && /R1/.test(e.message) && /> 0/.test(e.message), String(v));
  assert.throws(() => st.setControlledValue('V1', 1, x), /não é um R, L ou C/);
  assert.throws(() => createNetwork({elements: [{id: 'V1', kind: 'V', a: 'a', b: '0', input: 0}, {id: 'L1', kind: 'L', a: 'a', b: '0', value: 1e-3, ctl: true, rpar: 1}, {id: 'L2', kind: 'L', a: 'a', b: '0', value: 1e-3, rpar: 1}, {kind: 'M', l1: 'L1', l2: 'L2', value: 1e-4}]}), /acoplamento mútuo/);
  assert.throws(() => createNetwork({elements: [{id: 'R0', kind: 'R', a: 'a', b: '0', value: 1}, {id: 'C1', kind: 'C', a: 'a', b: '0', value: 1e-6, ctl: true}, {id: 'C2', kind: 'C', a: 'a', b: 'b', value: 1e-6, rser: 1}, {id: 'R2', kind: 'R', a: 'b', b: '0', value: 1}, {kind: 'MC', c1: 'C1', c2: 'C2', value: -1e-7}]}), /capacitância mútua/);
});

test('simulation: a control signal that reaches 0 stops with an error that names the component and the instant', async () => {
  await assert.rejects(run([C('V1', 'vdc', {p: 'in', n: '0'}, {V: 1}), C('R1', 'resistor', {p: 'in', n: '0', u: 'rc'}, {extR: true}), C('S1', 'step', {y: 'rc'}, {t0: 5e-4, before: 10, after: 0}), G0]),
    (e) => /R1/.test(e.message) && /finito e > 0/.test(e.message) && /t=0\.0005/.test(e.message));
  await assert.rejects(run([C('V1', 'vdc', {p: 'in', n: '0'}, {V: 1}), C('R1', 'resistor', {p: 'in', n: 'a'}, {R: 1}), C('C1', 'capacitor', {p: 'a', n: '0', u: 'cc'}, {extC: true}), C('K1', 'constant', {y: 'cc'}, {value: -1e-6}), G0]),
    (e) => /C1/.test(e.message) && /valor: -0\.000001/.test(e.message) && /t=0 /.test(e.message));
  await assert.rejects(run([C('V1', 'vdc', {p: 'in', n: '0'}, {V: 1}), C('R1', 'resistor', {p: 'in', n: '0'}, {extR: true}), G0]), /R1\.u: porta não conectada/);
});

test('continuous variation: C(t) and L(t) discharging through R against the exact equation, first order in dt', async () => {
  const R = 1e3, f = 1e3, T = 2e-3, a = 0.5;
  // C(t) = C0 (1 + a sin ωt): dq/dt = -q / (R C(t)); L(t) = L0 (1 + a sin ωt): dλ/dt = -R λ / L(t). Both are q(t) = q(0) exp(-∫₀ᵗ ds / (τ0 (1 + a sin ωs))).
  const decay = (tau0) => (t) => {   // composite Simpson, 20000 intervals (reference error far below 1e-10)
    const n = 20000, h = t / n, g = (s) => 1 / (tau0 * (1 + a * Math.sin(2 * Math.PI * f * s)));
    let s = g(0) + g(t);
    for (let k = 1; k < n; k++) s += (k % 2 ? 4 : 2) * g(k * h);
    return Math.exp(-s * h / 3);
  };
  const studies = {
    C: {C0: 1e-6, build: (C0) => [C('C1', 'capacitor', {p: 'a', n: '0', u: 'cv'}, {extC: true, v0: 1}), C('R1', 'resistor', {p: 'a', n: '0'}, {R}), C('S1', 'sine', {y: 'cv'}, {amp: a * C0, f, offset: C0}), C('VM', 'voltmeter', {p: 'a', n: '0', v: 'v'}), G0], out: 'VM', tau0: R * 1e-6},
    L: {C0: 1, build: (L0) => [C('L1', 'inductor', {p: 'a', n: '0', u: 'lv'}, {extL: true, i0: 1}), C('AM', 'ammeter', {p: 'a', n: 'b', i: 'il'}), C('R1', 'resistor', {p: 'b', n: '0'}, {R}), C('S1', 'sine', {y: 'lv'}, {amp: a * L0, f, offset: L0}), G0], out: 'AM', tau0: 1 / R},
  };
  for (const [q, s] of Object.entries(studies)) {
    const exact = decay(s.tau0), val = (t) => s.C0 * (1 + a * Math.sin(2 * Math.PI * f * t));
    const err = async (dt) => {
      const r = await run(s.build(s.C0), {dt, tStop: T});
      // the sample at t_k ends the step [t_{k-1}, t_k], run with the value of t_{k-1}: charge (flux) = value(t_{k-1}) · v (i); its start value is q(0) = value(0)·1
      let e = 0;
      for (let k = 1; k < r.t.length; k++) e = Math.max(e, Math.abs(val(r.t[k] - dt) * Math.abs(r.signals[s.out][k]) / s.C0 - exact(r.t[k])));
      return e;
    };
    const e1 = await err(1e-6), e2 = await err(5e-7);
    assert.ok(e1 <= 2e-3, `${q}: erro ${e1} em dt = 1e-6`);
    assert.ok(e1 / e2 >= 1.8 && e1 / e2 <= 2.2, `${q}: primeira ordem (razão ${e1 / e2})`);
  }
});

test('steady-state start is not applied with external control, and the run goes on from the initial conditions', async () => {
  const log = [];
  const r = await run([C('V1', 'vsine', {p: 'in', n: '0'}, {Vpk: 1, f: 50}), C('R1', 'resistor', {p: 'in', n: 'a', u: 'rc'}, {extR: true}), C('K1', 'constant', {y: 'rc'}, {value: 10}),
    C('C1', 'capacitor', {p: 'a', n: '0'}, {C: 1e-3, v0: 0}), C('VM', 'voltmeter', {p: 'a', n: '0', v: 'v'}), G0], {steadyStart: true, dt: 1e-5, tStop: 0.02}, {onLog: (m) => log.push(m)});
  assert.equal(r.stats.steadyStart.applied, false);
  assert.match(r.stats.steadyStart.reason, /controle externo/);
  assert.equal(r.signals.VM[0], 0);
});

test('.evlm: extR/extL/extC and the pin u are read, run as the JSON model and are written back by the printer', async () => {
  const text = `evlm 1
model rlc
  netlist
    V1 = vdc(p=a, n=gnd, V=1)
    R1 = resistor(p=a, n=b, extR=true, u=rc)
    S1 = step(y=rc, t0=2e-4, before=100, after=50)
    C1 = capacitor(p=b, n=gnd, extC=true, u=cc, v0=0)
    K1 = constant(y=cc, value=1e-6)
    VM = voltmeter(p=b, n=gnd, v=vc)
    G1 = ground(p=gnd)
  end
  simulation = transient(tStop=1e-3, dt=1e-6, decimation=1)
end
`;
  const c = compileEvlm(text, {engine: FASTSIM_ENGINE});
  assert.ok(c.canSimulate, JSON.stringify(c.problems));
  const comps = c.model.netlist.components;
  assert.deepEqual(comps.find((x) => x.id === 'R1').ports, {p: 'a', n: 'b', u: 'rc'});
  const r = await runModel(c.model, {}, {loader});
  const v1 = 1 - Math.exp(-2e-4 / 1e-4), exact = (t) => (t <= 2e-4 + SQ ? 1 - Math.exp(-t / 1e-4) : 1 + (v1 - 1) * Math.exp(-(t - 2e-4) / 5e-5));
  assert.ok(maxErr(r.t, r.signals.VM, exact) <= 1e-12);
  const printed = printEvlmModel(createEvlmDocument(text).view.model).text;
  assert.match(printed, /R1 = resistor\(p=a, n=b, u=rc, extR=true\)/);
  assert.match(printed, /C1 = capacitor\(p=b, n=gnd, u=cc, extC=true\)/);
  const again = compileEvlm(printed, {engine: FASTSIM_ENGINE});
  assert.ok(again.canSimulate);
  assert.deepEqual(Array.from((await runModel(again.model, {}, {loader})).signals.VM), Array.from(r.signals.VM));
  const off = compileEvlm(text.replace('extR=true, u=rc', 'R=100').replace('extC=true, u=cc', 'C=1e-6'), {engine: FASTSIM_ENGINE});
  assert.ok(off.canSimulate);
  assert.ok(!/ext[RC]/.test(printEvlmModel(createEvlmDocument(text.replace('extR=true, u=rc', 'R=100').replace('extC=true, u=cc', 'C=1e-6')).view.model).text), 'off is not written');
});

test('netlist text of the component help: extR/extL/extC decide the pin u, and the printer writes them back', () => {
  const r = parseModelText(`model t\n  netlist\n    V1 = vdc(p=a, n=0, V=12)\n    K1 = constant(y=rc, value=10)\n    R1 = resistor(p=a, n=0, extR=true, u=rc)\n    L1 = inductor(p=a, n=0, extL=false, L=2e-3)\n    C1 = capacitor(p=a, n=0, u=cc, extC=true)\n    K2 = constant(y=cc, value=1e-6)\n  end\nend\n`, {lang: 'pt-BR'});
  assert.ok(r.ok, JSON.stringify(r.errors));
  const by = (id) => r.model.netlist.components.find((c) => c.id === id);
  assert.deepEqual([by('R1').ports, by('L1').ports, by('C1').ports], [{p: 'a', n: '0', u: 'rc'}, {p: 'a', n: '0'}, {p: 'a', n: '0', u: 'cc'}]);
  const text = printModelText(r.model);
  assert.match(text, /R1 = resistor\(p=a, n=0, u=rc, extR=true\)/);
  assert.match(text, /C1 = capacitor\(p=a, n=0, u=cc, extC=true\)/);
  assert.ok(!/u=/.test(text.split('\n').find((l) => l.includes('L1 ='))), 'no pin u with the control off');
  assert.equal(parseModelText(`model t\n  netlist\n    R1 = resistor(p=a, n=0, u=rc)\n  end\nend\n`, {lang: 'pt-BR'}).ok, false, 'u without extR is not a pin');
});

test('topology signature: the control off (false) and absent are the same pins; on is another topology', () => {
  const nl = (params, ports = {p: 'a', n: '0'}) => ({components: [{id: 'R1', type: 'resistor', params: {R: '1', ...params}, ports}]});
  assert.ok(sameTopology(nl({extR: false}), nl({})));
  assert.ok(sameTopology(nl({extR: 'false'}), nl({})));
  assert.ok(!sameTopology(nl({extR: true}, {p: 'a', n: '0', u: 'k'}), nl({})));
  assert.ok(sameTopology(nl({extR: true}, {p: 'a', n: '0', u: 'k'}), nl({extR: 'true'}, {p: 'a', n: '0', u: 'x'})));
});

// Review of PR #1119 (ChatGPT, 2027-01-02): signal type of the pin u, implicit hold, numeric limits of the change, off-grid clocks, the sample at the change.
const HOSTS = [
  ['R1', 'resistor', 'R', (u) => [C('V1', 'vdc', {p: 'in', n: '0'}, {V: 1}), C('R1', 'resistor', {p: 'in', n: '0', u}, {extR: true})]],
  ['L1', 'inductor', 'L', (u) => [C('V1', 'vdc', {p: 'in', n: '0'}, {V: 1}), C('R0', 'resistor', {p: 'in', n: 'a'}, {R: 1}), C('L1', 'inductor', {p: 'a', n: '0', u}, {extL: true, i0: 0})]],
  ['C1', 'capacitor', 'C', (u) => [C('V1', 'vdc', {p: 'in', n: '0'}, {V: 1}), C('R0', 'resistor', {p: 'in', n: 'a'}, {R: 1}), C('C1', 'capacitor', {p: 'a', n: '0', u}, {extC: true, v0: 0})]],
];

test('pin u: a complex signal and a vector are refused for R, L and C; int and bool are real values', async () => {
  for (const [id, , q, host] of HOSTS) {
    const value = q === 'R' ? 10 : q === 'L' ? 1e-3 : 1e-6;
    await assert.rejects(run([...host('z'), C('KR', 'constant', {y: 're'}, {value}), C('KI', 'constant', {y: 'im'}, {value: value / 2}), C('RC', 'real2complex', {re: 're', im: 'im', z: 'z'}), G0], {tStop: 1e-5}),
      (e) => e.message.includes(`${id}.u`) && /complexo/.test(e.message), `${id} complex`);
    await assert.rejects(run([...host('w'), C('KV', 'constant', {y: 'w'}, {value: `[${value} ${value}]`}), G0], {tStop: 1e-5}), (e) => e.message.includes(`${id}.u`) && /largura 1/.test(e.message), `${id} vector`);
    await assert.rejects(run([...host('k'), C('K1', 'constant', {y: 'k'}, {value: -value}), G0], {tStop: 1e-5}), (e) => e.message.includes(id) && /finito e > 0/.test(e.message), `${id} negative`);
  }
  // a logic level is a real value: R = 1 + b (a level of 0 alone would be refused), so the level high gives 2 Ω
  const r = await run([C('V1', 'vdc', {p: 'in', n: '0'}, {V: 1}), C('AM', 'ammeter', {p: 'in', n: 'a', i: 'i'}), C('R1', 'resistor', {p: 'a', n: '0', u: 'rv'}, {extR: true}),
    C('K1', 'constant', {y: 'one'}, {value: 1}), C('B1', 'compare', {a: 'one', b: 'half', y: 'b'}, {op: '>'}), C('KH', 'constant', {y: 'half'}, {value: 0.5}),
    C('S1', 'sum', {u1: 'one', u2: 'b', y: 'rv'}, {signs: '++'}), G0], {tStop: 1e-5});
  assert.ok(Math.abs(r.signals.AM.at(-1) - 0.5) < 1e-12, 'bool high: R = 2 Ω');
});

test('pin u: a discrete signal without a ZOH gets the implicit-hold warning, as the other physical inputs', async () => {
  for (const [id, , q, host] of HOSTS) {
    const value = q === 'R' ? 10 : q === 'L' ? 1e-3 : 1e-6;
    const warned = async (parts) => { const log = []; await run(parts, {tStop: 1e-4}, {onLog: (m) => log.push(m)}); return log.filter((m) => m.startsWith(`aviso: ${id}: recebe o sinal discreto`)); };
    assert.equal((await warned([...host('d'), C('K1', 'constant', {y: 'k'}, {value}), C('D1', 'dtf', {u: 'k', y: 'd'}, {num: '1', den: '1', Ts: '1e-5'}), G0])).length, 1, id);
    assert.equal((await warned([...host('y'), C('K1', 'constant', {y: 'k'}, {value}), C('D1', 'dtf', {u: 'k', y: 'd'}, {num: '1', den: '1', Ts: '1e-5'}), C('Z1', 'zoh', {u: 'd', y: 'y'}, {Ts: '1e-5'}), G0])).length, 0, `${id} with a zoh: no warning`);
  }
});

test('numeric limits: changes of L and C by 1e6 and back keep the flux and the charge, and the state returns to its value (1e-12 relative)', () => {
  const net = createNetwork({elements: [{id: 'R1', kind: 'R', a: 'a', b: '0', value: 1}, {id: 'L1', kind: 'L', a: 'a', b: '0', value: 1e-3, i0: 2, ctl: true},
    {id: 'R2', kind: 'R', a: 'b', b: '0', value: 1}, {id: 'C1', kind: 'C', a: 'b', b: '0', value: 1e-6, v0: 3, ctl: true}]});
  const st = net.stepper(1e-9), x = net.x0(), iL = net.stateNames.indexOf('i(L1)'), vC = net.stateNames.indexOf('v(C1)');
  st.setControlledValue('L1', 1e-3, x); st.setControlledValue('C1', 1e-6, x);
  for (const f of [1e6, 1e-6, 1e12, 1e-12]) {
    const i0 = x[iL], v0 = x[vC];
    st.setControlledValue('L1', 1e-3 * f, x); st.setControlledValue('C1', 1e-6 * f, x);
    assert.ok(Math.abs(x[iL] * 1e-3 * f - i0 * 1e-3) <= 1e-12 * Math.abs(i0 * 1e-3) && Math.abs(x[vC] * 1e-6 * f - v0 * 1e-6) <= 1e-12 * Math.abs(v0 * 1e-6), `factor ${f}`);
    assert.ok(Number.isFinite(x[iL]) && Number.isFinite(x[vC]));
    st.setControlledValue('L1', 1e-3, x); st.setControlledValue('C1', 1e-6, x);
    assert.ok(Math.abs(x[iL] - i0) <= 1e-12 * Math.abs(i0) && Math.abs(x[vC] - v0) <= 1e-12 * Math.abs(v0), `back from ${f}`);
  }
  // no hidden limit: a tiny positive value is a value, but a change whose conserved charge would need an infinite voltage is refused and leaves state and value as they were
  const st2 = net.stepper(1e-9), x2 = net.x0();
  st2.setControlledValue('C1', 1e-6, x2);
  assert.doesNotThrow(() => st2.setControlledValue('C1', 1e-300, Float64Array.from(x2)));
  const x3 = net.x0(), st3 = net.stepper(1e-9);
  st3.setControlledValue('C1', 1, x3);
  assert.throws(() => st3.setControlledValue('C1', Number.MIN_VALUE, x3), (e) => e.code === 'FASTSIM_CONTROL_VALUE' && /C1/.test(e.message) && /não finito/.test(e.message));
  assert.deepEqual(Array.from(x3), Array.from(net.x0()), 'refused change: state untouched');
  assert.equal(st3.setControlledValue('C1', 1, x3), false, 'refused change: value untouched');
  // the order of the rescaling (review of a32258b0): C = 1e-200 with v = 1e100 changed to 1e200 gives v = 1e-300 and back, with no underflow of the ratio in between; the same for L
  for (const [id, j] of [['C1', vC], ['L1', iL]]) {
    const xs = net.x0(), sx = net.stepper(1e-9);
    sx.setControlledValue(id, 1e-200, xs); xs[j] = 1e100;
    sx.setControlledValue(id, 1e200, xs);
    assert.ok(Math.abs(xs[j] / 1e-300 - 1) <= 1e-12, `${id}: ${xs[j]}`);
    sx.setControlledValue(id, 1e-200, xs);
    assert.ok(Math.abs(xs[j] / 1e100 - 1) <= 1e-12, `${id} back: ${xs[j]}`);
    sx.setControlledValue(id, 1e10, xs); xs[j] = 1e300;   // x·old overflows in between, the result 1e290 fits
    sx.setControlledValue(id, 1e20, xs);
    assert.ok(Math.abs(xs[j] / 1e290 - 1) <= 1e-12, `${id} overflow in between: ${xs[j]}`);
    xs[j] = 0; sx.setControlledValue(id, 3e-124, xs); xs[j] = 1e-200;   // x·old = 3e-324 is subnormal (review of 2bb07913): the ratio keeps the digits
    sx.setControlledValue(id, 1e-200, xs);
    assert.ok(Math.abs(xs[j] / 3e-124 - 1) <= 1e-12, `${id} subnormal product: ${xs[j]}`);
    sx.setControlledValue(id, 3e-124, xs);
    assert.ok(Math.abs(xs[j] / 1e-200 - 1) <= 1e-12, `${id} subnormal product, back: ${xs[j]}`);
    xs[j] = 0; sx.setControlledValue(id, 1e-100, xs); xs[j] = 1e-300;   // the result 1e-500 does not exist: refused, not rounded to 0
    assert.throws(() => sx.setControlledValue(id, 1e100, xs), (e) => e.code === 'FASTSIM_CONTROL_VALUE' && /nulo/.test(e.message));
    assert.equal(xs[j], 1e-300);
  }
});

test('clocks: a value from an off-grid clock acts from the clock instant with events on; a source between grid points acts from the next step', async () => {
  const R = 100, C1 = 1e-6, C2 = 2e-6, tc = 2.0004e-4;
  const exact = (t0) => { const vm = 1 - Math.exp(-t0 / (R * C1)), vp = vm * C1 / C2; return (t) => (t <= t0 + SQ ? 1 - Math.exp(-t / (R * C1)) : 1 + (vp - 1) * Math.exp(-(t - t0) / (R * C2))); };
  const circuit = (src) => [C('V1', 'vdc', {p: 'in', n: '0'}, {V: 1}), C('R1', 'resistor', {p: 'in', n: 'a'}, {R}), C('C1', 'capacitor', {p: 'a', n: '0', u: 'cc'}, {extC: true, v0: 0}), ...src, C('VM', 'voltmeter', {p: 'a', n: '0', v: 'vc'}), G0];
  // a zoh whose period is off the grid: with events the step is cut at 200.04 µs and the new value acts from there (the sample at 201 µs is already after the cut)
  const clocked = await run(circuit([C('S1', 'step', {y: 's'}, {t0: 1.5e-4, before: C1, after: C2}), C('Z1', 'zoh', {u: 's', y: 'cc'}, {Ts: tc, offset: 0})]), {switchingEvents: true});
  assert.ok(maxErr(clocked.t, clocked.signals.VM, exact(tc)) <= 1e-12, `off-grid clock ${maxErr(clocked.t, clocked.signals.VM, exact(tc))}`);
  assert.ok(clocked.stats.clockCuts > 0);
  // a step source between grid points is read at the start of the next step (201 µs), with or without events
  for (const switchingEvents of [false, true]) {
    const r = await run(circuit([C('S1', 'step', {y: 'cc'}, {t0: tc, before: C1, after: C2})]), {switchingEvents});
    assert.ok(maxErr(r.t, r.signals.VM, exact(2.01e-4)) <= 1e-12, `source off the grid, events ${switchingEvents}`);
  }
});

test('the sample recorded at the change instant is the left value: the new value acts from that instant on', async () => {
  const t0 = 2e-4, R = 100, C1 = 1e-6, C2 = 2e-6;
  const r = await run([C('V1', 'vdc', {p: 'in', n: '0'}, {V: 1}), C('R1', 'resistor', {p: 'in', n: 'a'}, {R}), C('C1', 'capacitor', {p: 'a', n: '0', u: 'cc'}, {extC: true, v0: 0}),
    C('S1', 'step', {y: 'cc'}, {t0, before: C1, after: C2}), C('P1', 'probe', {u: 'cc'}, {name: 'cval'}), C('VM', 'voltmeter', {p: 'a', n: '0', v: 'vc'}), G0]);
  const k = r.t.findIndex((t) => Math.abs(t - t0) < SQ);
  assert.equal(r.signals.cval[k], C2, 'the control signal already has the new value at t0');
  assert.ok(Math.abs(r.signals.VM[k] - (1 - Math.exp(-t0 / (R * C1)))) <= 1e-12, 'the voltage at t0 is the one before the change (left value)');
  assert.ok(Math.abs(r.signals.VM[k + 1] - (1 + ((1 - Math.exp(-t0 / (R * C1))) * C1 / C2 - 1) * Math.exp(-1e-6 / (R * C2)))) <= 1e-12, 'one step later it follows the new value');
});
