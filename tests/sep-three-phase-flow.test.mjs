// Fluxo de potência trifásico desequilibrado com cargas ZIP por fase em Y (neutro aterrado, com impedância, isolado) e Δ (docs/SEP-THREE-PHASE-FLOW.md).
import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import * as c from '../assets/js/core/complex.js';
import { solveThreePhaseFlow, phaseLoadCurrent } from '../assets/js/power-systems/three-phase-flow.js';
import { transformPhasor, transformPhaseMatrix, threePhasePower } from '../assets/js/power-systems/three-phase.js';
import { solveLoadFlow } from '../assets/js/power-systems/load-flow.js';
import { runSepRegion } from '../assets/js/fastsim/sep-region.js';
import { runSepTool } from '../assets/js/fastsim/sep-tool.js';
import { runModel } from '../assets/js/fastsim/runner.js';
import { C, makeLoader } from './helpers/harness.mjs';

const dir = mkdtempSync(join(tmpdir(), 'eevl-3pf-')), loader = makeLoader(dir);
test.after(() => rmSync(dir, { recursive: true, force: true }));
const z = (re = 0, im = 0) => ({ re, im }), PH = ['a', 'b', 'c'];
const near = (a, b, t = 1e-8, what = '') => assert.ok(Math.abs(a - b) <= t, `${what} ${a} != ${b}`);
const cx = (a, b, t, what) => { near(a.re, b.re, t, what); near(a.im, b.im, t, what); };
const vec = (a, b, t, what) => a.forEach((v, i) => cx(v, b[i], t, `${what}[${i}]`));
const abc = transformPhasor([z(), z(1), z()], '012', 'abc');
const diag = (x) => [0, 1, 2].map((i) => [0, 1, 2].map((j) => (i === j ? x : z())));
const LINE = [[z(0.02, 0.06), z(0.004, 0.02), z(0.003, 0.018)], [z(0.004, 0.02), z(0.021, 0.061), z(0.004, 0.021)], [z(0.003, 0.018), z(0.004, 0.021), z(0.02, 0.062)]];
const SHUNT = diag(z(0, 0.02)), ZIP = { p: [0.3, 0.4, 0.3], q: [0.5, 0, 0.5] };
const net = (loads, o = {}) => ({ buses: [{ id: 's', type: 'slack', voltage: abc }, { id: 'm', type: 'pq' }, { id: 'b', type: 'pq', loads }],
  branches: [{ id: 'T', from: 's', to: 'm', z: diag(z(0.005, 0.05)), ...o.T }, { id: 'L', from: 'm', to: 'b', z: LINE, yShunt: SHUNT }] });
const MIX = [{ id: 'Y1', conn: 'Y', p: [0.12, 0.05, 0.02], q: [0.03, 0.02, 0.01], zip: ZIP }, { id: 'D1', conn: 'delta', p: [0.1, 0, 0.04], q: [0.02, 0.01, 0], zip: ZIP },
  { id: 'N1', conn: 'Y', p: [0.03, 0.06, 0.01], q: [0.01, 0.02, 0], zn: z(0.1, 0.05) }, { id: 'I1', conn: 'Y', p: [0.02, 0.03, 0.05], q: [0.01, 0, 0.01], zip: { p: [1, 0, 0], q: [0.5, 0.5, 0] }, zn: null }];
const total = (list) => list.reduce((s, x) => c.add(s, x), z());

test('carga equilibrada: Y, Δ e Y isolado dão a solução de sequência positiva, com e sem ZIP', () => {
  for (const zip of [undefined, ZIP]) {
    const ref = solveLoadFlow({ buses: [{ id: 's', type: 'slack', voltage: z(1) }, { id: 'b', type: 'pq', p: -0.6, q: -0.24, ...(zip ? { zip } : {}) }], branches: [{ id: 'L', from: 's', to: 'b', z: z(0.02, 0.08), yShunt: z(0, 0.04) }] });
    for (const load of [{ conn: 'Y' }, { conn: 'delta' }, ...(zip ? [{ conn: 'Y', zn: null }] : [])]) {
      const r = solveThreePhaseFlow({ buses: [{ id: 's', type: 'slack', voltage: abc }, { id: 'b', type: 'pq', loads: [{ ...load, p: [0.2, 0.2, 0.2], q: [0.08, 0.08, 0.08], ...(zip ? { zip } : {}) }] }],
        branches: [{ id: 'L', from: 's', to: 'b', z: diag(z(0.02, 0.08)), yShunt: diag(z(0, 0.04)) }] });
      assert.ok(r.converged, r.reason);
      vec(r.buses[1].voltage, transformPhasor([z(), ref.buses[1].voltage, z()], '012', 'abc'), 1e-8, JSON.stringify(load));
      cx(r.branches[0].loss, ref.branches[0].loss, 1e-8);
      near(r.buses[1].unbalance, 0, 1e-9);
    }
  }
});

test('uma fase com neutro aterrado: solução analítica de duas barras', () => {
  // P e Q na base trifásica: por fase são 3P e 3Q; |V|⁴ + (2(3P·R + 3Q·X) − 1)|V|² + ((3P)² + (3Q)²)|Z|² = 0
  const [P, Q, R, X] = [0.1, 0.04, 0.03, 0.09], b = 2 * 3 * (P * R + Q * X) - 1, k = 9 * (P * P + Q * Q) * (R * R + X * X), v = Math.sqrt((-b + Math.sqrt(b * b - 4 * k)) / 2);
  const r = solveThreePhaseFlow({ buses: [{ id: 's', type: 'slack', voltage: abc }, { id: 'b', type: 'pq', loads: [{ conn: 'Y', p: [P, 0, 0], q: [Q, 0, 0] }] }], branches: [{ id: 'L', from: 's', to: 'b', z: diag(z(R, X)) }] });
  assert.ok(r.converged);
  near(c.abs(r.buses[1].voltage[0]), v, 1e-9);
  cx(r.buses[1].voltage[1], abc[1], 1e-12); cx(r.buses[1].voltage[2], abc[2], 1e-12);
  assert.ok(r.buses[1].unbalance > 0.005);
});

test('cargas mistas: potência de cada carga segue o seu ZIP, KCL no neutro e balanço de potência', () => {
  const r = solveThreePhaseFlow(net(MIX));
  assert.ok(r.converged && r.residual <= 1e-9, r.reason);
  for (const [k, l] of MIX.entries()) {
    const o = r.loads[k], f = (w, u) => (w ? w[0] * u * u + w[1] * u + w[2] : 1);
    for (let j = 0; j < 3; j++) { const u = c.abs(o.voltage[j]) / (l.conn === 'delta' ? Math.sqrt(3) : 1); cx(o.power[j], z(l.p[j] * f(l.zip?.p, u), l.q[j] * f(l.zip?.q, u)), 1e-9, `${l.id}.${j}`); }
    if (l.conn === 'delta') { assert.equal(o.neutralCurrent, null); cx(total(o.lineCurrent), z(), 1e-12); } else cx(o.neutralCurrent, total(o.lineCurrent), 1e-12);
  }
  const N = r.loads[2]; cx(N.neutralVoltage, c.mul(N.neutralCurrent, z(0.1, 0.05)), 1e-9, 'Vn = Zn·In');
  assert.ok(c.abs(N.neutralVoltage) > 1e-3);
  cx(r.loads[3].neutralCurrent, z(), 1e-9, 'neutro isolado'); assert.ok(c.abs(r.loads[3].neutralVoltage) > 1e-3);
  const loads = total(r.loads.flatMap((l) => l.power)), loss = total(r.branches.map((b) => b.loss));
  const zn = c.scale(c.mul(N.neutralVoltage, c.conj(N.neutralCurrent)), 1 / 3);
  cx(r.buses[0].power, total([loads, loss, zn]), 1e-8, 'fonte = cargas + perdas + neutro');
});

test('ABC e 012 dão a mesma solução, com matriz acoplada e defasagem do transformador', () => {
  const tap012 = [[z(1), z(), z()], [z(), c.fromPolar(1, Math.PI / 6), z()], [z(), z(), c.fromPolar(1, -Math.PI / 6)]];
  const n = net(MIX, { T: { tap: transformPhaseMatrix(tap012, '012', 'abc') } }), m = (x) => transformPhaseMatrix(x, 'abc', '012');
  const a = solveThreePhaseFlow(n), s = solveThreePhaseFlow({ representation: '012', buses: n.buses.map((b) => (b.voltage ? { ...b, voltage: transformPhasor(b.voltage, 'abc', '012') } : b)),
    branches: n.branches.map((b) => ({ ...b, z: m(b.z), ...(b.yShunt ? { yShunt: m(b.yShunt) } : {}), ...(b.tap ? { tap: tap012 } : {}) })) });
  assert.ok(a.converged && s.converged);
  a.buses.forEach((b, i) => { vec(transformPhasor(s.buses[i].voltage, '012', 'abc'), b.voltage, 1e-8, b.id); cx(s.buses[i].power, b.power, 1e-8); near(s.buses[i].unbalance, b.unbalance, 1e-8); });
  // S total = 3·Σ Vk·conj(Ik) em SI; em pu da base trifásica, Σ Vk·conj(Ik) na 012 e Σ/3 em ABC
  const V = a.branches[1], i012 = transformPhasor(V.fromCurrent, 'abc', '012'), v012 = transformPhasor(a.buses[1].voltage, 'abc', '012');
  cx(threePhasePower(v012, i012, '012'), V.fromPower, 1e-10);
  near(c.arg(a.buses[2].voltage[0]) * 180 / Math.PI, -30, 5, 'defasagem de -30° mais a queda');
});

test('Jacobiano da carga igual ao de diferenças centrais, em Y e Δ', () => {
  for (const conn of ['Y', 'delta']) {
    const l = { conn, p: [0.1, 0, 0], q: [-0.04, 0, 0], v0: 0.98, zip: { p: [[0.3, 0.4, 0.3]], q: [[0.5, 0.2, 0.3]] } }, v = z(0.8, -0.35), h = 1e-6, { J } = phaseLoadCurrent(l, 0, v);
    [[h, 0], [0, h]].forEach(([x, y], k) => {
      const p = phaseLoadCurrent(l, 0, z(v.re + x, v.im + y)).i, m = phaseLoadCurrent(l, 0, z(v.re - x, v.im - y)).i;
      near(J[0][k], (p.re - m.re) / (2 * h), 1e-7); near(J[1][k], (p.im - m.im) / (2 * h), 1e-7);
    });
  }
});

test('sem solução, entradas inválidas e neutro isolado com potência constante são recusados ou diagnosticados', () => {
  const r = solveThreePhaseFlow(net([{ conn: 'Y', p: [5, 5, 5], q: [0, 0, 0] }]));
  assert.equal(r.converged, false); assert.ok(r.reason);
  const bad = (loads, re) => assert.throws(() => solveThreePhaseFlow(net(loads)), re);
  bad([{ conn: 'Y', p: [0.1, 0.1, 0.1], q: [0, 0, 0], zn: null }], /isolated-neutral/);
  bad([{ conn: 'delta', p: [0, 0, 0], q: [0, 0, 0], zn: z() }], /Neutral impedance/);
  bad([{ conn: 'star', p: [0, 0, 0], q: [0, 0, 0] }], /connection/);
  bad([{ conn: 'Y', p: [0.1], q: [0, 0, 0] }], /three finite/);
  bad([{ conn: 'Y', p: [0, 0, 0], q: [0, 0, 0], zip: { p: [1, 1, 0], q: [1, 0, 0] } }], /ZIP/);
  bad([{ id: 'x', conn: 'Y', p: [0, 0, 0], q: [0, 0, 0] }, { id: 'x', conn: 'Y', p: [0, 0, 0], q: [0, 0, 0] }], /Duplicate load/);
  assert.throws(() => solveThreePhaseFlow({ ...net([]), branches: [] }), /Island/);
  assert.throws(() => solveThreePhaseFlow({ ...net([]), buses: [{ id: 's', type: 'slack', voltage: abc }, { id: 'm', type: 'pv' }, { id: 'b', type: 'pq' }] }), /slack and pq/);
  assert.throws(() => solveThreePhaseFlow(net([]), { method: 'gauss-seidel' }), /newton/);
});

const Q = (value, unit) => ({ value, unit });
/** Alimentador de 380 V em SI, com uma carga por fase. */
const region = (loads, representation = 'abc') => ({ id: 'R', mode: 'flow', representation, fNom: 60, Sbase: 10e3,
  buses: [{ id: 's', Vbase: 380, type: 'slack', voltage: Q(abc, 'pu') }, { id: 'b', type: 'pq', loads }],
  branches: [{ id: 'L', kind: 'line', from: 's', to: 'b', z: Q(diag(z(0.25, 2 * Math.PI * 60 * 8e-4)), 'ohm') }] });

test('região em SI: W, var, V0 e impedância de neutro convertidos na base da barra; combinações sem sentido recusadas', () => {
  const Vf = 380 / Math.sqrt(3), load = { id: 'C1', conn: 'Y', p: Q([2000, 900, 400], 'W'), q: Q([600, 300, 0], 'var'), zip: ZIP, V0: Q(Vf, 'Vphase'), zn: Q(z(1), 'ohm') };
  const { result, metadata } = runSepRegion(region([load])), b = metadata.buses[1], o = result.loads[0];
  assert.ok(result.converged);
  const v = c.scale(o.voltage[0], b.Vphase), i = c.scale(o.current[0], b.I), s = c.mul(v, c.conj(i)), u = c.abs(v) / Vf;
  near(s.re, 2000 * (0.3 * u * u + 0.4 * u + 0.3), 1e-4); near(s.im, 600 * (0.5 * u * u + 0.5), 1e-4);
  near(c.abs(c.scale(o.neutralVoltage, b.Vphase)), c.abs(c.scale(o.neutralCurrent, b.I)), 1e-6, '1 Ω');
  const line = runSepRegion(region([{ ...load, V0: Q(380, 'Vline') }])).result; cx(line.loads[0].current[0], o.current[0], 1e-12);
  assert.throws(() => runSepRegion({ ...region([load]), representation: 'positive', buses: [{ id: 's', Vbase: 380, type: 'slack', voltage: Q(z(1), 'pu') }, { id: 'b', type: 'pq', loads: [load] }] }), /Per-phase loads/);
  const r = region([]); r.buses[1].p = Q(1, 'W'); assert.throws(() => runSepRegion(r), /per-phase loads/);
  assert.equal(runSepTool({ region: region([load]) }).ok, true);
  assert.throws(() => runSepTool({ region: region(Array(121).fill(load)) }), /loads/);
});

const DT = 1e-5, WT = 2 * Math.PI * 60, N = Math.round(3 / 60 / DT);
const phasor = (x) => { let re = 0, im = 0; for (let j = x.length - N; j < x.length; j++) { re += x[j] * Math.cos(WT * j * DT); im -= x[j] * Math.sin(WT * j * DT); } return z(Math.SQRT2 * re / N, Math.SQRT2 * im / N); };
for (const conn of ['Y', 'delta']) test(`o mesmo caso em EMT (cpl_ac3 por fase com ZIP, ${conn}) dá as tensões e correntes do fluxo`, async () => {
  const w = { Pa: 2000, Pb: 900, Pc: 400, Qa: 600, Qb: 300, Qc: 100 }, V0 = 380 * Math.sqrt(2 / 3);
  const load = { conn, p: Q(PH.map((k) => w['P' + k]), 'W'), q: Q(PH.map((k) => w['Q' + k]), 'var'), zip: ZIP, V0: Q(380, 'Vline') };
  const R = region([load]); R.buses[1].shunt = Q(diag(z(0, WT * 2e-5)), 'S');   // capacitor em derivação: torna a tensão da barra contínua no EMT (a carga é fonte de corrente)
  const { result, metadata } = runSepRegion(R), B = metadata.buses[1];
  const S = (await runModel({ format: 'eevl-fastsim-model', version: 1, name: 't', netlist: { components: [
    C('VS', 'vsine3', { a: 'sa', b: 'sb', c: 'sc', n: '0' }, { Vll: 380, f: 60, phase: 90 }), C('TH', 'ramp', { y: 'th' }, { slope: WT, t0: 0 }),
    ...PH.flatMap((k) => [C('AM' + k, 'ammeter', { p: 's' + k, n: 'x' + k, i: 'i' + k }, {}), C('R' + k, 'resistor', { p: 'x' + k, n: 'm' + k }, { R: 0.25 }), C('L' + k, 'inductor', { p: 'm' + k, n: 't' + k }, { L: 8e-4 }), C('CS' + k, 'capacitor', { p: 't' + k, n: '0' }, { C: 2e-5 }), C('VM' + k, 'voltmeter', { p: 't' + k, v: 'v' + k }, { grounded: 1 })]),
    C('CP', 'cpl_ac3', { a: 'ta', b: 'tb', c: 'tc', ...(conn === 'Y' ? { n: '0' } : {}), theta: 'th' }, { conn, perphase: true, pqmode: 'pq', P: 1, Q: 1, Imax: 100, Vmin: 10, loadModel: 'zip', V0, zp: 0.3, ip: 0.4, zq: 0.5, iq: 0, ...w }),
  ] }, simulation: { tStop: 0.15, dt: DT, decimation: 1 } }, {}, { loader })).signals;
  const Imax = Math.max(...result.branches[0].fromCurrent.map(c.abs)) * B.I;
  PH.forEach((k, j) => {
    const dv = c.abs(c.sub(phasor(S['VM' + k]), c.scale(result.buses[1].voltage[j], B.Vphase))), di = c.abs(c.sub(phasor(S['AM' + k]), c.scale(result.branches[0].fromCurrent[j], B.I)));
    // a referência θ da carga EMT é a da fonte: a pequena defasagem da linha entra como erro de P e Q
    assert.ok(dv < 0.002 * B.Vphase, `v${k}: ${dv}`); assert.ok(di < 0.02 * Imax, `i${k}: ${di} de ${Imax}`);
  });
});

test('tensão nula no ramo: impedância constante dá corrente zero e Jacobiano linear', () => {
  const Zc = { p: [[1, 0, 0], [1, 0, 0], [1, 0, 0]], q: [[1, 0, 0], [1, 0, 0], [1, 0, 0]] };
  const at0 = phaseLoadCurrent({ id: 'Z', conn: 'Y', p: [0.1, 0, 0], q: [0, 0, 0], zip: Zc, v0: 1 }, 0, z());
  cx(at0.i, z(), 0); [[0.3, 0], [0, 0.3]].forEach((row, i) => row.forEach((x, k) => near(at0.J[i][k], x, 1e-15)));
  const rl = phaseLoadCurrent({ id: 'Z', conn: 'Y', p: [0.1, 0, 0], q: [0.05, 0, 0], zip: Zc, v0: 1 }, 0, z());
  [[0.3, 0.15], [-0.15, 0.3]].forEach((row, i) => row.forEach((x, k) => near(rl.J[i][k], x, 1e-15)));
});

test('Δ com Va = Vb: Z constante resolve sem corrente em ab; parcela I ou P para com o motivo, sem NaN', () => {
  const same = [abc[0], abc[0], abc[2]], finite = (x) => { if (typeof x === 'number') assert.ok(Number.isFinite(x)); else if (x && typeof x === 'object') Object.values(x).forEach(finite); };
  const load = (zip) => ({ id: 'D', conn: 'delta', p: [0.1, 0, 0], q: [0.02, 0, 0], ...(zip ? { zip: { p: zip, q: zip } } : {}) });
  const line = (l) => solveThreePhaseFlow({ buses: [{ id: 's', type: 'slack', voltage: same }, { id: 'b', type: 'pq', loads: [l] }], branches: [{ id: 'L', from: 's', to: 'b', z: diag(z(0.02, 0.08)) }] });
  const slack = (l) => solveThreePhaseFlow({ buses: [{ id: 's', type: 'slack', voltage: same, loads: [l] }], branches: [] });
  for (const run of [line, slack]) {
    const ok = run(load([1, 0, 0]));
    assert.ok(ok.converged, ok.reason); finite(ok); cx(ok.loads[0].current[0], z(), 1e-12);
    for (const zip of [[0, 1, 0], [0.5, 0, 0.5], null]) {
      const bad = run(load(zip));
      assert.equal(bad.converged, false); assert.match(bad.reason, /Zero voltage on phase branch 1 of load D/); finite({ ...bad, residual: 0 });
    }
  }
});
