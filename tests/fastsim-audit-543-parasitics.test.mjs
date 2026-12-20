// Audit #543, item 3: parasitic resistances rser / rpar of every passive element that has them. Part A: validation matrix (omitted, '', zero,
// positive, negative, NaN, ±Infinity, strings, expressions and variables evaluating to invalid values) through the core, the JSON model, the .evlm
// text and the editor. Part B: free responses against closed forms with an energy balance per step (energy never grows, dissipation >= 0,
// E0 = E_final + dissipated), with a step-size convergence study of the quadrature.
import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync, rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {runModel} from '../assets/js/fastsim/runner.js';
import {compileEvlm} from '../assets/js/evlm/compile-fastsim.js';
import {FASTSIM_ENGINE} from '../assets/js/evlm/fastsim-engine.js';
import {fastsimDomain} from '../assets/js/editor/domains/fastsim.js';
import {C, makeLoader} from './helpers/harness.mjs';

const dir = mkdtempSync(join(tmpdir(), 'eevl-audit543-p-'));
const loader = makeLoader(dir);
test.after(() => rmSync(dir, {recursive: true, force: true}));
const run = (components, sim = {}) => runModel({format: 'eevl-fastsim-model', version: 1, name: 't', netlist: {components}, simulation: {dt: 1e-6, tStop: 1e-4, decimation: 1, ...sim}}, {}, {loader});

// ---- A. validation matrix --------------------------------------------------------------------------------------------------------------------------
// every element that carries rser / rpar, with the load that makes the circuit well posed
const SATL = {i: [-10, -5, 5, 10], lambda: [-0.1, -0.05, 0.05, 0.1], i0: 0}, NLC = {v: [-10, -5, 5, 10], q: [-1e-3, -5e-4, 5e-4, 1e-3], v0: 0};
const HOSTS = [
  ['L1', 'inductor', {L: 1e-3, i0: 0}, ['rser', 'rpar'], (p) => ({p: 'a', n: '0'})],
  ['C1', 'capacitor', {C: 1e-6, v0: 0}, ['rser'], () => ({p: 'a', n: '0'})],
  ['L1', 'sat_inductor', SATL, ['rpar'], () => ({p: 'a', n: '0'})],
  ['C1', 'nl_capacitor', NLC, ['rser'], () => ({p: 'a', n: '0'})],
  ['K1', 'cinductor', {L1: 1e-3, L2: 1e-3, k: 0.5, i1: 0, i2: 0}, ['rpar'], () => ({a1: 'a', b1: '0', a2: 'b', b2: '0'})],
];
const build = ([id, type, base, , ports], extra) => [C('V1', 'vdc', {p: 'in', n: '0'}, {V: 1}), C('R1', 'resistor', {p: 'in', n: 'a'}, {R: 1}), C('R2', 'resistor', {p: 'a', n: 'b'}, {R: 1}), C('R3', 'resistor', {p: 'b', n: '0'}, {R: 1}), C(id, type, ports(), {...base, ...extra}), C('G0', 'ground', {p: '0'})];
const INVALID = [-2, -1e-9, NaN, Infinity, -Infinity, [1, 2]];

test('JSON model: invalid rser/rpar of every element is refused naming instance, parameter and value (never corrected); omitted and zero run and are identical', async () => {
  for (const host of HOSTS) for (const key of host[3]) {
    const [id, type] = host;
    for (const v of INVALID) {
      await assert.rejects(run(build(host, {[key]: v})), (e) => e.message.includes(id) && e.message.includes(key) && e.message.includes(String(v)), `${type}.${key}=${String(v)}`);
    }
    // a name that is not defined is an expression error of the script evaluator: it names the undefined identifier and the script line, not the instance (documented limitation)
    await assert.rejects(run(build(host, {[key]: 'abc'})), (e) => e.message.includes('abc'), `${type}.${key}='abc'`);
    const ref = await run(build(host, {})), sig = (r) => Object.keys(r.signals).map((k) => `${k}:${Array.from(r.signals[k]).join(',')}`).join('|');
    for (const none of [0]) assert.equal(sig(await run(build(host, {[key]: none}))), sig(ref), `${type}.${key}=${JSON.stringify(none)} equals omitted`);
    assert.ok((await run(build(host, {[key]: 0.3}))).t.length > 10, `${type}.${key}=0.3 runs`);
  }
});

test('JSON model: rpar of the equivalent transformer and of the three-phase motors is refused when invalid', async () => {
  const tr = (extra) => [C('V1', 'vdc', {p: 'a', n: '0'}, {V: 1}), C('T1', 'transformer', {p1: 'a', p2: '0', s1: 's', s2: '0'}, {level: 'equivalent', n1: 1, n2: 2, lm: 0.1, ll1: 1e-3, ll2: 1e-3, r1: 0.1, r2: 0.1, ...extra}), C('RL', 'resistor', {p: 's', n: '0'}, {R: 10}), C('G0', 'ground', {p: '0'})];
  for (const v of [-2, NaN, -Infinity, Infinity]) await assert.rejects(run(tr({rpar: v})), (e) => e.message.includes('T1') && e.message.includes('rpar') && e.message.includes(String(v)), `transformer rpar=${v}`);
  const mot = (extra) => [C('Vs', 'vsine3', {a: 'na', b: 'nb', c: 'nc', n: '0'}, {Vll: 380, f: 60, phase: 0}), C('M1', 'induction_motor', {a: 'na', b: 'nb', c: 'nc', shaft: 'sh'}, {p: 2, ...extra}), C('SP', 'speed_sensor', {p: 'sh', w: 'w'})];
  for (const v of [-2, NaN, -Infinity]) await assert.rejects(run(mot({rpar: v}), {dt: 2e-4, tStop: 2e-3}), (e) => e.message.includes('rpar'), `induction_motor rpar=${v}`);
  assert.ok((await run(mot({rpar: 1e6}), {dt: 2e-4, tStop: 2e-3})).t.length > 5);
});

test('.evlm: expressions and parameters that evaluate to a negative or non-finite value are refused naming the instance and the parameter; invalid expressions are compile errors', async () => {
  const text = (par, ex, host = 'L1 = inductor(p=b, n=gnd, L=1e-3, i0=0') => `evlm 1\nmodel rl\n  parameters\n    Rx = param(${par})\n  end\n  netlist\n    V1 = vdc(p=a, n=gnd, V=1)\n    R1 = resistor(p=a, n=b, R=1)\n    ${host}, ${ex})\n  end\n  simulation = transient(tStop=1e-4, dt=1e-6, decimation=1)\nend\n`;
  const outcome = async (t) => {
    const c = compileEvlm(t, {engine: FASTSIM_ENGINE}), problems = [...c.problems.validation, ...c.problems.engine].map((p) => p.message ?? String(p)).join(' | ');
    if (!c.canSimulate) return {stage: 'compile', problems};
    return runModel(c.model, {}, {loader}).then(() => ({stage: 'ran'}), (e) => ({stage: 'run', message: e.message}));
  };
  const refused = [['-1', 'rser=Rx*2', 'rser', '-2'], ['-1', 'rpar=Rx', 'rpar', '-1'], ['1', 'rser=1/0', 'rser', 'Infinity'], ['1', 'rpar=0/0', 'rpar', 'NaN'], ['1', 'rser=-Inf', 'rser', '-Infinity'], ['1', 'rser=[1 2]', 'rser', '1,2']];
  for (const [par, ex, key, shown] of refused) {
    const o = await outcome(text(par, ex));
    assert.equal(o.stage, 'run', `${ex}: ${JSON.stringify(o)}`);
    assert.ok(o.message.includes('L1') && o.message.includes(key) && o.message.includes(shown), `${ex}: ${o.message}`);
  }
  const bad = await outcome(text('1', 'rser=foo*2'));
  assert.equal(bad.stage, 'compile'); assert.ok(bad.problems.includes('foo'), bad.problems);
  for (const [par, ex] of [['2', 'rser=Rx*2'], ['2', 'rser=Rx*2, rpar=Rx*1e6'], ['0', 'rser=Rx']]) assert.equal((await outcome(text(par, ex))).stage, 'ran', ex);
  // capacitor rser through the same path
  const cap = await outcome(text('-3', 'rser=Rx', 'C1 = capacitor(p=b, n=gnd, C=1e-6, v0=0'));
  assert.ok(cap.stage === 'run' && cap.message.includes('C1') && cap.message.includes('rser') && cap.message.includes('-3'), JSON.stringify(cap));
});

test('editor: every element with rser/rpar refuses literal invalid values in the inspector (instance parameter named), accepts valid literals, expressions and empty', () => {
  const T = fastsimDomain.types;
  for (const [type, keys] of [['inductor', ['rser', 'rpar']], ['capacitor', ['rser']], ['sat_inductor', ['rpar']], ['nl_capacitor', ['rser']], ['cinductor', ['rpar']]]) for (const key of keys) {
    for (const v of ['-1', '-1e-9', ' -2 ', 'NaN', 'Infinity', '-Infinity', '+NaN']) { const e = T[type].check({[key]: v}); assert.ok(e && e.param === key && e.message.includes(v.trim()), `${type}.${key}=${v}`); }
    for (const v of ['0', '2', '1e6', '.5', 'Rx*2', '', undefined, 3]) assert.equal(T[type].check({[key]: v}), null, `${type}.${key}=${v}`);
  }
  const equivalent = Object.keys(T).filter((t) => T[t].params && ('rser' in T[t].params || 'rpar' in T[t].params));
  const covered = new Set(['inductor', 'capacitor', 'sat_inductor', 'nl_capacitor', 'cinductor']);
  for (const t of ['transformer', 'transformer3', 'transformer6', 'transformer3ph']) {
    for (const v of ['-1', 'NaN', 'Infinity']) { const e = T[t].check({level: 'equivalent', rpar: v}); assert.ok(e && e.param === 'rpar', `${t}.rpar=${v}`); }
    for (const v of ['0', '1e8', 'Rx']) assert.equal(T[t].check({level: 'equivalent', rpar: v}), null, `${t}.rpar=${v}`);
    assert.equal(T[t].check({level: 'ideal', rpar: '-5'}), null, `${t}: the inactive rpar of another level is not judged`);
  }
  const uncovered = equivalent.filter((t) => !covered.has(t) && typeof T[t].check !== 'function');
  assert.deepEqual(uncovered, [], 'elements with rser/rpar and no inspector check (the model refuses them at run time)');
});

// ---- B. free responses with an energy balance ---------------------------------------------------------------------------------------------------------
// circuit: terminal ammeter in series with the element, load R across both; no sources. Energy bookkeeping from terminal quantities only:
//   capacitor: E = C vC²/2, vC = vT - rser iT;  inductor: E = L iL²/2, iL = iT - vL/rpar, vL = vT - rser iT.
// dissipation: R vT²/R, rser iT², and rpar: vL²/rpar. Power is integrated with the trapezoid rule (second order), so the balance error must drop ~4x when the step halves.
function freeRun(kind, p, dt, tStop) {
  const elem = kind === 'C' ? C('X', 'capacitor', {p: 'a2', n: '0'}, {C: p.C, v0: p.V0, rser: p.rser}) : C('X', 'inductor', {p: 'a2', n: '0'}, {L: p.L, i0: p.I0, rser: p.rser, rpar: p.rpar});
  return run([C('R', 'resistor', {p: 'a', n: '0'}, {R: p.R}), C('AM', 'ammeter', {p: 'a', n: 'a2', i: 'iT'}), elem, C('VM', 'voltmeter', {p: 'a', n: '0', v: 'vT'}), C('G0', 'ground', {p: '0'})], {dt, tStop});
}
function ledger(kind, p, r) {
  const n = r.t.length, E = new Float64Array(n), P = new Float64Array(n);
  for (let k = 0; k < n; k++) {
    const iT = r.signals.AM[k], vT = r.signals.VM[k], rs = p.rser ?? 0;
    if (kind === 'C') { const vC = vT - rs * iT; E[k] = 0.5 * p.C * vC * vC; P[k] = vT * vT / p.R + rs * iT * iT; }
    else { const vL = vT - rs * iT, iL = iT - (p.rpar ? vL / p.rpar : 0); E[k] = 0.5 * p.L * iL * iL; P[k] = vT * vT / p.R + rs * iT * iT + (p.rpar ? vL * vL / p.rpar : 0); }
  }
  let diss = 0, worst = 0, monotone = true, nonneg = true;
  for (let k = 1; k < n; k++) {
    const dD = 0.5 * (P[k] + P[k - 1]) * (r.t[k] - r.t[k - 1]); diss += dD;
    if (E[k] > E[k - 1] * (1 + 1e-12)) monotone = false;
    if (dD < 0 || P[k] < 0) nonneg = false;
    worst = Math.max(worst, Math.abs(E[0] - E[k] - diss) / E[0]);
  }
  return {E, diss, worst, monotone, nonneg, balance: Math.abs(E[0] - E[n - 1] - diss) / E[0]};
}
const CASES = [
  // [label, kind, parameters, tau, expected state(t) as function of t, observable]
  ['capacitor, rser > 0', 'C', {C: 1e-4, V0: 10, R: 10, rser: 5}, 1e-4 * 15, (p, t) => p.V0 * Math.exp(-t / ((p.R + p.rser) * p.C)), (r, p, k) => r.signals.VM[k] - p.rser * r.signals.AM[k]],
  ['capacitor, rser = 0', 'C', {C: 1e-4, V0: 10, R: 10, rser: 0}, 1e-4 * 10, (p, t) => p.V0 * Math.exp(-t / (p.R * p.C)), (r, p, k) => r.signals.VM[k]],
  ['inductor, rpar only', 'L', {L: 1e-2, I0: 2, R: 5, rser: 0, rpar: 20}, 1e-2 / 4, (p, t) => p.I0 * Math.exp(-(p.R * p.rpar / (p.R + p.rpar)) * t / p.L), (r, p, k) => r.signals.AM[k] - r.signals.VM[k] / p.rpar],
  ['inductor, rser and rpar together', 'L', {L: 1e-2, I0: -2, R: 5, rser: 1, rpar: 20}, 1e-2 / (6 * 20 / 26), (p, t) => p.I0 * Math.exp(-((p.R + p.rser) * p.rpar / (p.R + p.rser + p.rpar)) * t / p.L),
    (r, p, k) => { const vL = r.signals.VM[k] - p.rser * r.signals.AM[k]; return r.signals.AM[k] - vL / p.rpar; }],
];
for (const [label, kind, p, tau, state, observe] of CASES) {
  test(`free response, ${label}: analytic decay (tolerance 1e-9 relative to the initial value) and energy ledger per step`, async (t) => {
    const dt = tau / 400, r = await freeRun(kind, p, dt, 12 * tau);
    let worst = 0;
    for (let k = 0; k < r.t.length; k++) worst = Math.max(worst, Math.abs(observe(r, p, k) - state(p, r.t[k])) / Math.abs(kind === 'C' ? p.V0 : p.I0));
    assert.ok(worst < 1e-9, `${label}: worst relative deviation from the closed form ${worst}`);   // exact ZOH discretisation: the free response is exact up to round-off
    const g = ledger(kind, p, r);
    assert.ok(g.monotone, 'stored energy never grows in a passive circuit without sources');
    assert.ok(g.nonneg, 'dissipated power is never negative');
    assert.ok(g.worst < 2e-4 && g.balance < 2e-4, `energy ledger E0 = Ef + dissipated: worst ${g.worst}, final ${g.balance}`);
    // convergence study: the ledger error comes from the trapezoid quadrature only (second order in dt)
    const coarse = ledger(kind, p, await freeRun(kind, p, 2 * dt, 12 * tau)), fine = ledger(kind, p, await freeRun(kind, p, dt / 2, 12 * tau));
    assert.ok(coarse.balance > g.balance && g.balance > fine.balance, `monotone convergence ${coarse.balance} > ${g.balance} > ${fine.balance}`);
    t.diagnostic(`audit543 ${label}: dt ${dt.toExponential(2)} s, closed-form deviation ${worst.toExponential(2)} (relative to the initial value), ledger error ${coarse.balance.toExponential(2)} (2dt) / ${g.balance.toExponential(2)} (dt) / ${fine.balance.toExponential(2)} (dt/2), convergence ratios ${(coarse.balance / g.balance).toFixed(2)}, ${(g.balance / fine.balance).toFixed(2)}, E0 ${g.E[0].toExponential(3)} J, dissipated ${g.diss.toExponential(3)} J`);
    assert.ok(coarse.balance / g.balance > 3 && g.balance / fine.balance > 3, `second-order convergence ratios ${coarse.balance / g.balance}, ${g.balance / fine.balance}`);
  });
}

test('coupled inductors with rpar on both windings: energy ½(L1 i1² + 2M i1 i2 + L2 i2²) never grows and E0 = E_final + dissipation', async (t) => {
  const L1 = 1e-2, L2 = 2e-2, k = 0.6, M = k * Math.sqrt(L1 * L2), rp = 30, R1 = 4, R2 = 8, tau = 2e-3, dt = tau / 400;
  const r = await run([C('Ra', 'resistor', {p: 'a', n: '0'}, {R: R1}), C('A1', 'ammeter', {p: 'a', n: 'a2', i: 'i1'}), C('Rb', 'resistor', {p: 'b', n: '0'}, {R: R2}), C('A2', 'ammeter', {p: 'b', n: 'b2', i: 'i2'}),
    C('K', 'cinductor', {a1: 'a2', b1: '0', a2: 'b2', b2: '0'}, {L1, L2, k, i1: 2, i2: -1, rpar: rp}), C('V1', 'voltmeter', {p: 'a', n: '0', v: 'v1'}), C('V2', 'voltmeter', {p: 'b', n: '0', v: 'v2'}), C('G0', 'ground', {p: '0'})], {dt, tStop: 40 * tau});
  const n = r.t.length, E = new Float64Array(n), P = new Float64Array(n);
  for (let j = 0; j < n; j++) {
    const v1 = r.signals.V1[j], v2 = r.signals.V2[j], i1 = r.signals.A1[j] - v1 / rp, i2 = r.signals.A2[j] - v2 / rp;   // internal winding currents (terminal minus the parallel branch)
    E[j] = 0.5 * (L1 * i1 * i1 + 2 * M * i1 * i2 + L2 * i2 * i2); P[j] = v1 * v1 / R1 + v2 * v2 / R2 + (v1 * v1 + v2 * v2) / rp;
  }
  let diss = 0, worst = 0;
  for (let j = 1; j < n; j++) { assert.ok(E[j] <= E[j - 1] * (1 + 1e-12), `energy grows at ${j}`); assert.ok(P[j] >= 0); diss += 0.5 * (P[j] + P[j - 1]) * (r.t[j] - r.t[j - 1]); worst = Math.max(worst, Math.abs(E[0] - E[j] - diss) / E[0]); }
  t.diagnostic(`audit543 coupled inductors k=0.6 with rpar 30 Ω: E0 ${E[0].toExponential(3)} J, worst ledger error ${worst.toExponential(2)} (tolerance 1e-3, trapezoid at dt ${dt.toExponential(2)} s)`);
  assert.ok(E[0] > 0 && worst < 1e-3, `coupled ledger worst ${worst}`);
});
