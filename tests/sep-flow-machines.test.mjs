// Máquinas de indução e síncronas no fluxo de potência e no curto-circuito da Região SEP (docs/SEP-MACHINES.md): contra as equações em regime, entre métodos e representações, e contra o mesmo desenho em EMT.
import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync, rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import * as c from '../assets/js/core/complex.js';
import {resolveComponents, runModel} from '../assets/js/fastsim/runner.js';
import {solveRegionFlow} from '../assets/js/fastsim/sep-flow.js';
import {machineCurrent, phasorMachine} from '../assets/js/fastsim/sep-machine.js';
import {normalizeRegion} from '../assets/js/editor/regions.js';
import {flowTables} from '../assets/js/editor/region-flow-model.js';
import {C, makeLoader, nearAbs as near} from './helpers/harness.mjs';

const dir = mkdtempSync(join(tmpdir(), 'eevl-machines-')), loader = makeLoader(dir);
test.after(() => rmSync(dir, {recursive: true, force: true}));
const W = 2 * Math.PI * 60, DEG = 180 / Math.PI, S3 = Math.sqrt(3), PH = ['a', 'b', 'c'], abc = (net, s = '') => Object.fromEntries(PH.map((k) => [k + s, net + k]));
const model = (parts, extra = {}) => ({format: 'eevl-fastsim-model', version: 1, name: 't', netlist: {components: parts}, ...extra});
const regionOf = (parts, o) => normalizeRegion({id: 'SEP1', rect: {x: 0, y: 0, w: 800, h: 400}, members: parts.map((p) => p.id), Sbase: 1e5, representation: 'abc', mode: 'steady', analysis: 'power-flow', ...o}).region;
const study = async (parts, o = {}) => solveRegionFlow(await resolveComponents(model(parts), {}, {loader}), regionOf(parts, o));
const el = (r, id) => r.elements.find((e) => e.id === id), codes = (r) => r.diagnostics.map((d) => d.code);
const balance = (r) => { const t = r.totals, S = Math.hypot(t.source.P, t.source.Q); for (const k of ['P', 'Q']) near((t.source[k] - t.load[k] - t.loss[k] - t.machine[k] - (t.fault?.[k] ?? 0)) / S, 0, 1e-6, k); };

const GRID = C('EQ', 'equivalent_grid', {...abc('g'), n: '0'}, {Vn: 380, Scc: 500e3, xr: 5, z0z1: 2}), UNEVEN = C('RU', 'resistor', {p: 'ga', n: 'gb'}, {R: 20});
const IM = {Rs: 0.5, Rr: 0.4, Ls: 2e-3, Lr: 2e-3, Lm: 60e-3, p: 2, J: 1, B: 0.005, flowPm: 5000}, PM = {Rs: 0.2, Ls: 4e-3, Ld: 4e-3, Lq: 7e-3, lambda: 0.75, p: 2, J: 1, B: 1e-3, flowPm: -8000};
const WF = {Rs: 0.2, Ls: 8e-3, Lq: 4.25e-3, Maf: 0.05, Rf: 2, Lf: 1, p: 2, J: 1, B: 0, flowPm: -8000, flowIf: 15};
const machine = (type, params, net = 'g', id = 'M') => C(id, type, {...abc(net), shaft: 'sh', ...(type === 'wfsm' ? {f: 'f', fn: '0'} : {})}, params);
const CASES = [['induction_motor', IM], ['induction_motor', {...IM, Rc: 200, flowPm: -4000}], ['pmsm', PM], ['pmsm', {...PM, Rc: 50, flowPm: 5000}], ['wfsm', WF]];

test('regime: a corrente satisfaz as equações e a potência no eixo é a pedida', () => {
  for (const [type, params] of CASES) {
    const V = 215, {i, x, stalled} = machineCurrent(phasorMachine({type, params}, 60), c.make(V)), p = params, {Rs} = p, wm = W / p.p; assert.equal(stalled, false);
    const e = c.sub(c.make(V), c.scale(i, Rs)), im = p.Rc ? c.sub(i, c.scale(e, type === 'induction_motor' ? 0 : 1 / p.Rc)) : i;
    if (type === 'induction_motor') {
      const eg = c.sub(e, c.mul(i, c.make(0, W * p.Ls))), ir = c.div(eg, c.make(p.Rr / x, W * p.Lr)), sum = c.add(c.add(ir, c.div(eg, c.make(0, W * p.Lm))), p.Rc ? c.scale(eg, 1 / p.Rc) : c.make());
      near(c.abs(c.sub(sum, i)), 0, 1e-9); near(3 * c.abs(ir) ** 2 * p.Rr * (1 - x) / x - p.B * ((1 - x) * wm) ** 2, p.flowPm, 1e-4); assert.ok(Math.abs(x) < 0.05);
    } else {
      const turn = c.fromPolar(1, x), I = c.mul(im, turn), v = c.mul(e, turn), E = W * (p.lambda ?? 0) / Math.SQRT2 + W * (p.Maf ?? 0) * (p.flowIf ?? 0) / Math.SQRT2, iq = I.re, id = -I.im;   // eixo q real, d em −j
      near(v.re, E + W * p.Ld * id || 0, p.Ld ? 1e-9 : Infinity); near(v.im, W * (p.Lq || p.Ls) * iq, 1e-9);
      near(3 * (v.re * iq + v.im * I.im) - p.B * wm ** 2, p.flowPm, 1e-5); assert.ok(id === id);
    }
  }
});

test('indução com desequilíbrio: a potência no eixo soma as duas sequências, também perto do máximo', async () => {
  /** Potência útil a partir das tensões de sequência e do escorregamento, pelo circuito de cada uma. */
  const useful = (p, V1, V2, s) => [[V1, s], [V2, 2 - s]].reduce((sum, [V, q]) => { const zr = c.make(p.Rr / q, W * p.Lr), zp = c.div(c.mul(zr, c.make(0, W * p.Lm)), c.add(zr, c.make(0, W * p.Lm))), ir = c.abs(c.div(c.scale(c.div(zp, c.add(c.make(p.Rs, W * p.Ls), zp)), V), zr)); return sum + 3 * ir ** 2 * p.Rr * (1 - q) / q; }, 0) - p.B * ((1 - s) * W / p.p) ** 2;
  const m = phasorMachine({type: 'induction_motor', params: IM}, 60), a = m.admittance(215, 43); near(a.x, 0.018271, 1e-6); near(m.admittance(215).x, 0.016923, 1e-6); near(useful(IM, 215, 43, a.x), 5000, 1e-6);
  const net = (s) => useful(IM, 215, 43, s), top = Math.max(...Array.from({length: 1e5}, (_, k) => net((k + 1) / 1e5))), at = (flowPm) => phasorMachine({type: 'induction_motor', params: {...IM, flowPm}}, 60).admittance(215, 43);
  assert.equal(at(top * (1 - 1e-6)).stalled, false); assert.equal(at(top * (1 + 1e-6)).stalled, true); near(net(at(0.98 * top).x), 0.98 * top, 1e-6);
  const heavy = C('RU', 'resistor', {p: 'ga', n: 'gb'}, {R: 1}), solve = (flowPm, o) => study([GRID, heavy, machine('induction_motor', {...IM, flowPm})], o);
  for (const flowPm of [5000, -4000, 9000]) for (const o of [{}, {representation: '012'}, {solver: {method: 'sweep'}}]) {
    const r = await solve(flowPm, o); assert.ok(r.ok, JSON.stringify(r.diagnostics)); balance(r); const v = r.buses[0].sequence; assert.ok(v[2].V > 5); near(useful(IM, v[1].V, v[2].V, el(r, 'M').machine.slip), flowPm, 0.05);
  }
  let low = 9000, high = 1e5; for (let k = 0; k < 14; k++) { const mid = (low + high) / 2; if ((await solve(mid)).ok) low = mid; else high = mid; }
  const edge = await solve(low), v = edge.buses[0].sequence; near(useful(IM, v[1].V, v[2].V, el(edge, 'M').machine.slip), low, 0.5); const over = await solve(1.02 * high); assert.ok(codes(over).some((k) => ['flow-machine-overload', 'flow-not-converged'].includes(k)), codes(over).join());
});

test('indução com tensão desequilibrada e torque imposto: velocidade e correntes iguais ao EMT', async () => {
  const heavy = C('RU', 'resistor', {p: 'ga', n: 'gb'}, {R: 1}), r = await study([GRID, heavy, machine('induction_motor', IM)]), w = (1 - el(r, 'M').machine.slip) * W / IM.p, dt = 2e-5, T0 = 8;
  const {signals} = await runModel(model([GRID, heavy, machine('induction_motor', IM, 'm'), C('TL', 'constant', {y: 'tl'}, {value: -IM.flowPm / w}), C('TQ', 'shaft_torque', {p: 'sh', u: 'tl'}, {gain: 1}), C('SP', 'speed_sensor', {p: 'sh', w: 'w'}), C('PW', 'probe', {u: 'w'}, {name: 'w'}),
    ...PH.flatMap((k) => [C(`A${k}`, 'ammeter', {p: `g${k}`, n: `m${k}`, i: `i${k}`}), C(`P${k}`, 'probe', {u: `i${k}`}, {name: `i${k}`})])], {simulation: {decimation: 1, tStop: T0 + 0.06, dt}}), {}, {loader});
  const N = Math.round(1 / 60 / dt), mean = signals.w.slice(-N).reduce((s, x) => s + x, 0) / N, sync = W / IM.p; near((sync - mean) / (sync - w), 1, 5e-3, `velocidade: EMT ${mean}, cálculo ${w}`);
  PH.forEach((k, j) => near(c.abs(fundamental(signals[`i${k}`], dt, T0, STEADY)) / el(r, 'M').terminals[0].phases[j].I, 1, 5e-3, k));
});

test('Jacobiano igual à diferença central', () => {
  for (const [type, params] of CASES) {
    const m = phasorMachine({type, params}, 60), v = c.make(150, -140), {J} = machineCurrent(m, v), h = 1e-3;
    [c.make(h), c.make(0, h)].forEach((d, k) => { const di = c.scale(c.sub(machineCurrent(m, c.add(v, d)).i, machineCurrent(m, c.sub(v, d)).i), 1 / (2 * h)); near(J[0][k], di.re, 1e-6 * (1 + Math.abs(di.re))); near(J[1][k], di.im, 1e-6 * (1 + Math.abs(di.im))); });
  }
});

test('Newton, varredura, representações e potência-base dão a mesma solução', async () => {
  for (const [type, params] of CASES) {
    const parts = [GRID, machine(type, params)], ref = await study(parts), a = el(ref, 'M').terminals[0]; assert.ok(ref.ok, JSON.stringify(ref.diagnostics)); balance(ref);
    for (const o of [{representation: 'positive'}, {representation: '012'}, {solver: {method: 'sweep'}}, {representation: 'positive', solver: {method: 'sweep'}}, {Sbase: 7e6}]) {
      const r = await study(parts, o), b = el(r, 'M').terminals[0]; assert.ok(r.ok, JSON.stringify(r.diagnostics)); balance(r);
      near(b.P, a.P, 0.05, `${type} ${JSON.stringify(o)}`); near(b.Q, a.Q, 0.05); near(r.buses[0].V, ref.buses[0].V, 1e-4);
    }
    const u = [await study([...parts, UNEVEN]), await study([...parts, UNEVEN], {solver: {method: 'sweep'}})]; for (const r of u) { assert.ok(r.ok); balance(r); }
    near(el(u[0], 'M').terminals[0].sequence[2].I, el(u[1], 'M').terminals[0].sequence[2].I, 1e-4); near(el(u[0], 'M').terminals[0].sequence[0].I, 0, 1e-6); assert.ok(el(u[0], 'M').terminals[0].sequence[2].I > 0.5);
  }
});

test('eixo, campo, ângulo da carga e comando da chave podem ficar abertos no ponto de operação, não na simulação temporal', async () => {
  const bare = C('M', 'wfsm', abc('g'), WF), cp = C('CP', 'cpl_ac3', abc('g'), {pqmode: 'pq', P: 3000, Q: 1000, Imax: 1e3, Vmin: 10}), parts = [GRID, bare, cp], r = await study(parts); assert.ok(r.ok, JSON.stringify(r.diagnostics));
  const wired = await study([GRID, machine('wfsm', WF), {...cp, ports: {...cp.ports, theta: 'th'}}, C('TH', 'constant', {y: 'th'}, {})]); near(r.buses[0].V, wired.buses[0].V, 1e-9);
  await assert.rejects(runModel(model(parts, {simulation: {tStop: 1e-3, dt: 1e-5}}), {}, {loader}), /M\.shaft: porta não conectada/);
  const poles = {p: 'ga', n: 'ma', p2: 'gb', n2: 'mb', p3: 'gc', n3: 'mc'}, sw = (o) => study([GRID, C('S', 'switch', poles, {poles: '3', ...o}), machine('induction_motor', IM, 'm')]);
  assert.ok((await sw({flowState: 'closed'})).ok); assert.deepEqual(codes(await sw({})), ['flow-switch-command']);
});

test('tabela, totais e diagnósticos', async () => {
  const im = await study([GRID, machine('induction_motor', IM)], {representation: 'positive'}), region = regionOf([GRID], {});
  assert.match(flowTables(region, im).terminals.find((t) => t.element === 'M').machine.join(' '), /^slip 1[.,]\d+ %$/); assert.ok(flowTables(region, im).totals.machine);
  assert.match(flowTables(region, await study([GRID, machine('pmsm', PM)])).terminals.find((t) => t.element === 'M').machine.join(' '), /^angle −10\.\d°$/);
  for (const representation of ['positive', 'abc']) {
    const over = await study([GRID, machine('wfsm', {...WF, flowPm: 1e5})], {representation}); assert.equal(over.ok, false); assert.ok(codes(over).some((k) => ['flow-machine-overload', 'flow-not-converged'].includes(k)), codes(over).join());
    const bad = await study([GRID, machine('wfsm', {...WF, Lf: 0.4})], {representation}); assert.deepEqual([bad.ok, bad.diagnostics[0].code, bad.diagnostics[0].param], [false, 'flow-parameter', 'Lf']);
  }
  const alone = await study([GRID, machine('induction_motor', IM, 'z')]); assert.ok(alone.ok); assert.ok(codes(alone).includes('flow-no-reference')); assert.equal(el(alone, 'M').live, false);
});

test('curto-circuito: tensão atrás da impedância transitória nos níveis e na falta desenhada', async () => {
  for (const [type, params, Xt] of [['induction_motor', IM, W * (2e-3 + 60e-3 * 2e-3 / 62e-3)], ['pmsm', {...PM, Lq: 0}, W * 4e-3], ['wfsm', WF, W * (8e-3 - 1.5 * 0.05 ** 2)]]) {
    const parts = [GRID, machine(type, params)], pre = await study(parts), F = C('F', 'fault', {...abc('g'), n: '0'}, {faultType: 'abc', Rf: 1e-6, Rg: 0}), r = await study([...parts, F], {analysis: 'short-circuit'}); assert.ok(r.ok, JSON.stringify(r.diagnostics)); balance(r);
    const t = el(pre, 'M').terminals[0].sequence[1], V = pre.buses[0].V / S3, I = c.conj(c.div(c.make(t.P / 3, t.Q / 3), c.make(V))), z = c.make(params.Rs, Xt), E = c.sub(c.make(V), c.mul(z, I));
    near(el(r, 'M').terminals[0].phases[0].I, c.abs(E) / c.abs(z), 1e-2); near(r.faults[0].phases[0].I / r.levels[0].three, 1, 1e-4);
    const without = await study([GRID], {analysis: 'short-circuit'}); assert.ok(r.levels[0].three > 1.05 * without.levels[0].three);
    const none = await study(parts, {analysis: 'short-circuit'}); near(none.levels[0].three, r.levels[0].three, 1e-6 * r.levels[0].three); near(none.buses[0].V, pre.buses[0].V, 1e-9);
  }
});

// ---- o mesmo desenho em EMT, com a velocidade imposta por uma inércia enorme e, na síncrona, o ângulo inicial do fluxo ----
/** Fundamental (RMS) em t0, com amplitude polinomial no tempo; a janela começa `off` depois, quando a componente contínua já decaiu. */
function fundamental(x, dt, t0, {n, order, off}) {
  const N = Math.round(n / 60 / dt), k0 = Math.round((t0 + off) / dt), rows = [], y = [];
  for (let j = k0; j < k0 + N; j += 4) { const t = j * dt, u = (t - t0) * 60 / n, r = [1, u, Math.sin(2 * W * t), Math.cos(2 * W * t), Math.sin(3 * W * t), Math.cos(3 * W * t)]; for (let o = 0; o <= order; o++) r.unshift(u ** o * Math.sin(W * t), u ** o * Math.cos(W * t)); rows.push(r); y.push(x[j]); }
  const m = rows[0].length, at = 2 * order, A = Array.from({length: m}, (_, i) => [...Array.from({length: m}, (_x, j) => rows.reduce((s, r) => s + r[i] * r[j], 0)), rows.reduce((s, r, k) => s + r[i] * y[k], 0)]);
  for (let i = 0; i < m; i++) { let p = i; for (let k = i; k < m; k++) if (Math.abs(A[k][i]) > Math.abs(A[p][i])) p = k; [A[i], A[p]] = [A[p], A[i]]; for (let k = 0; k < m; k++) if (k !== i) { const f = A[k][i] / A[i][i]; for (let j = i; j <= m; j++) A[k][j] -= f * A[i][j]; } }
  return c.make(A[at][m] / A[at][at] / Math.SQRT2, A[at + 1][m] / A[at + 1][at + 1] / Math.SQRT2);
}
async function emt(type, params, faultType, fit, {T0, dt, extra = []}) {
  const parts = [GRID, ...extra, machine(type, params)], pre = await study(parts), st = el(pre, 'M').machine, slip = st.slip ?? 0, v = pre.buses[0].phases;
  const F = faultType && C('F', 'fault', {...abc('g'), n: '0'}, {faultType, Rf: 0.05, Rg: 0, t_on: T0}), r = F ? await study([...parts, F], {analysis: 'short-circuit'}) : pre; assert.ok(r.ok, JSON.stringify(r.diagnostics));
  const start = type === 'induction_motor' ? {} : {theta0: v[0].angle - st.angle - 180, w0: W / params.p}, m = machine(type, {...params, ...start}, 'm');
  const all = [GRID, ...extra, m, C('J', 'inertia', {p: 'sh'}, {J: 1e8, w0: (1 - slip) * W / params.p}), ...(type === 'wfsm' ? [C('VF', 'vdc', {p: 'f', n: '0'}, {V: params.Rf * params.flowIf})] : []), ...(F ? [F] : []),
    ...PH.flatMap((k) => [C(`A${k}`, 'ammeter', {p: `g${k}`, n: `m${k}`, i: `i${k}`}), C(`P${k}`, 'probe', {u: `i${k}`}, {name: `i${k}`}), C(`V${k}`, 'voltmeter', {p: `g${k}`, n: '0', v: `v${k}`}), C(`Q${k}`, 'probe', {u: `v${k}`}, {name: `v${k}`})])];
  const {signals} = await runModel(model(all, {simulation: {decimation: 1, tStop: T0 + fit.off + fit.n / 60 + 0.01, dt}}), {}, {loader});
  return {r, I: PH.map((k) => c.abs(fundamental(signals[`i${k}`], dt, T0, fit))), V: PH.map((k) => fundamental(signals[`v${k}`], dt, T0, fit))};
}
const ROUND = {...PM, Lq: 0, B: 0}, SLOW = {...IM, Rr: 0.02, B: 0, flowPm: 3000}, STEADY = {n: 2, order: 0, off: 0};
for (const [name, type, params, T0, dt, fit, tol, extra] of [['indução', 'induction_motor', SLOW, 20, 5e-5, {n: 9, order: 3, off: 0.045}, 0.025], ['ímãs', 'pmsm', ROUND, 1, 2e-5, {n: 6, order: 1, off: 0.15}, 0.003], ['campo externo', 'wfsm', WF, 6, 2e-5, {n: 9, order: 3, off: 0.1}, 0.025],
  // saliência transitória: Xq/X'd de 1,75 nos ímãs e de 2 no campo externo
  ['ímãs salientes', 'pmsm', {...PM, B: 0}, 1, 2e-5, {n: 6, order: 1, off: 0.15}, 0.003], ['campo externo saliente', 'wfsm', {...WF, Lq: 8.5e-3}, 6, 2e-5, {n: 9, order: 3, off: 0.1}, 0.025],
  ['ímãs salientes com cargas RL e capacitor', 'pmsm', {...PM, B: 0}, 1, 2e-5, {n: 6, order: 1, off: 0.15}, 0.004, [C('RR', 'resistor3ph', abc('g'), {R: 12}), C('LL', 'inductor3ph', abc('g'), {L: 0.05, rpar: 1e5}), C('CC', 'capacitor3ph', abc('g'), {C: 60e-6})]]]) {
  test(`${name}: pré-falta e correntes de falta iguais ao EMT`, async () => {
    const pre = await emt(type, params, null, STEADY, {T0, dt, extra}), t = el(pre.r, 'M').terminals[0].phases, b = pre.r.buses[0].phases;
    PH.forEach((_, k) => { near(pre.I[k] / t[k].I, 1, 2e-3, `I ${pre.I[k]} ${t[k].I}`); near(c.abs(pre.V[k]) / b[k].V, 1, 1e-3); near(Math.sin(c.arg(pre.V[k]) - b[k].angle / DEG), 0, 1e-3); });
    for (const faultType of ['abcg', 'ag', 'bc']) { const q = await emt(type, params, faultType, fit, {T0, dt, extra}), i = el(q.r, 'M').terminals[0].phases, top = Math.max(...i.map((x) => x.I)); PH.forEach((_, k) => near((q.I[k] - i[k].I) / top, 0, tol, `${faultType} ${PH[k]}: EMT ${q.I[k]}, cálculo ${i[k].I}`)); }
  });
}
