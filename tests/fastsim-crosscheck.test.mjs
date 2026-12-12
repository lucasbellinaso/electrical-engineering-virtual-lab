import test from 'node:test';
import assert from 'node:assert/strict';
import { writeFileSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { createNetwork } from '../assets/js/fastsim/network.js';
import { createInductionMotor } from '../assets/js/fastsim/devices.js';
import { runModel } from '../assets/js/fastsim/runner.js';
import { ode45 } from '../assets/js/core/ode.js';
import { tfToSS, step, lsim } from '../assets/js/core/timeresp.js';

/* Cruzamento independente: motor de rede (ZOH exato) x ode45 / fórmulas analíticas / timeresp / equivalente.
 * Erros: maxAbs = max|a-b|; maxRel = maxAbs / escala, com escala = pico da referência (evita divisão por zero perto de 0). */

const dir = mkdtempSync(join(tmpdir(), 'eevl-xcheck-'));
let seq = 0;
const loader = (code) => { const f = join(dir, `m${seq++}.mjs`); writeFileSync(f, code); return import(pathToFileURL(f).href); };
test.after(() => rmSync(dir, { recursive: true, force: true }));

const rows = [];
function record(name, maxAbs, scale, tol) {
  const maxRel = maxAbs / scale;
  rows.push({ name, maxAbs, maxRel, tol, ok: maxRel < tol });
  return maxRel;
}
test.after(() => {
  const f = (x) => (x === 0 ? '0' : x.toExponential(2));
  console.log('\n# fastsim crosscheck (erro relativo = maxAbs / escala da referência)');
  console.log('| # | comparação | max abs | max rel | tol | ok |');
  console.log('|---|---|---|---|---|---|');
  rows.forEach((r, i) => console.log(`| ${i + 1} | ${r.name} | ${f(r.maxAbs)} | ${f(r.maxRel)} | ${f(r.tol)} | ${r.ok ? 'sim' : 'NÃO'} |`));
});

const C = (id, type, ports, params = {}) => ({ id, type, ports, params });
const model = (components, simulation, extra = {}) => ({ format: 'eevl-fastsim-model', version: 1, name: 'xc', netlist: { components }, simulation: { tStop: 0.01, dt: 1e-5, decimation: 1, ...simulation }, ...extra });

/* Série RLC compartilhada pelos testes 1 e 2 */
const RLC = { R: 1, L: 1e-3, C: 1e-4, V: 10 };
const rlcNet = () => createNetwork({ elements: [
  { id: 'V1', kind: 'V', a: '1', b: '0', input: 0 },
  { id: 'R1', kind: 'R', a: '1', b: '2', value: RLC.R },
  { id: 'L1', kind: 'L', a: '2', b: '3', value: RLC.L },
  { id: 'C1', kind: 'C', a: '3', b: '0', value: RLC.C }] });
const rlcAlpha = RLC.R / (2 * RLC.L);
const rlcWd = Math.sqrt(1 / (RLC.L * RLC.C) - rlcAlpha * rlcAlpha);

test('1. RLC série: stepper x ode45 (RelTol 1e-10)', () => {
  const dt = 1e-5, N = 1000;
  const net = rlcNet(), st = net.stepper(dt), x = net.x0(), u = [RLC.V];
  const ts = Array.from({ length: N + 1 }, (_, k) => k * dt);
  const sim = ts.map((t, k) => { if (k > 0) st.step(x, u, []); return [x[0], x[1]]; });
  const f = (t, y) => [(RLC.V - RLC.R * y[0] - y[1]) / RLC.L, y[0] / RLC.C];
  const ref = ode45(f, ts, [0, 0], { RelTol: 1e-10, AbsTol: 1e-13 }).y;
  let eI = 0, eV = 0, peakI = 0, peakV = 0;
  for (let k = 0; k <= N; k++) {
    eI = Math.max(eI, Math.abs(sim[k][0] - ref[k][0])); eV = Math.max(eV, Math.abs(sim[k][1] - ref[k][1]));
    peakI = Math.max(peakI, Math.abs(ref[k][0])); peakV = Math.max(peakV, Math.abs(ref[k][1]));
  }
  record('RLC stepper vs ode45 (i_L)', eI, peakI, 1e-6);
  const rel = record('RLC stepper vs ode45 (v_C)', eV, peakV, 1e-6);
  assert.ok(rel < 1e-6, `v_C rel=${rel}`);
  assert.ok(eI / peakI < 1e-6, `i_L rel=${eI / peakI}`);
});

test('2. RLC subamortecido: stepper x solução analítica (ZOH exato)', () => {
  const dt = 2e-6, N = 5000;
  const net = rlcNet(), st = net.stepper(dt), x = net.x0();
  const wd = rlcWd, al = rlcAlpha;
  let eI = 0, eV = 0, peakI = 0, peakV = 0;
  for (let k = 1; k <= N; k++) {
    st.step(x, [RLC.V], []);
    const t = k * dt, e = Math.exp(-al * t);
    const vc = RLC.V * (1 - e * (Math.cos(wd * t) + al / wd * Math.sin(wd * t)));
    const il = RLC.V / (wd * RLC.L) * e * Math.sin(wd * t);
    eI = Math.max(eI, Math.abs(x[0] - il)); eV = Math.max(eV, Math.abs(x[1] - vc));
    peakI = Math.max(peakI, Math.abs(il)); peakV = Math.max(peakV, Math.abs(vc));
  }
  record('RLC stepper vs analítico (i_L)', eI, peakI, 1e-9);
  const rel = record('RLC stepper vs analítico (v_C)', eV, peakV, 1e-9);
  assert.ok(rel < 1e-9, `v_C rel=${rel}`);
  assert.ok(eI / peakI < 1e-9, `i_L rel=${eI / peakI}`);
});

test('3. bloco tf (1a e 2a ordem): runModel x step()/timeresp', async () => {
  const cases = [
    { name: 'tf 1/(1e-3 s+1) vs step()', num: '[1]', den: '[1e-3 1]', tStop: 5e-3, dt: 1e-5, num1: [1], den1: [1e-3, 1] },
    { name: 'tf 1/(s²+0.4s+1) vs step()', num: '[1]', den: '[1 0.4 1]', tStop: 30, dt: 1e-3, num1: [1], den1: [1, 0.4, 1] },
  ];
  for (const c of cases) {
    const r = await runModel(model([
      C('S', 'step', { y: 'u' }, { t0: 0, before: 0, after: 1 }),
      C('F', 'tf', { u: 'u', y: 'y' }, { num: c.num, den: c.den }),
      C('P', 'probe', { u: 'y' }, { name: 'y' })], { tStop: c.tStop, dt: c.dt }), {}, { loader });
    const ref = step(tfToSS(c.num1, c.den1), Array.from(r.t)).y;
    let e = 0, peak = 0;
    for (let k = 0; k < r.t.length; k++) { e = Math.max(e, Math.abs(r.signals.y[k] - ref[k])); peak = Math.max(peak, Math.abs(ref[k])); }
    const rel = record(c.name, e, peak, 1e-6);
    assert.ok(rel < 1e-6, `${c.name}: rel=${rel}`);
  }
});

test('4. bloco dtf: runModel x equação de diferenças manual (exato)', async () => {
  const dt = 1e-5, n = 2, Ts = n * dt, tStop = 5e-3;
  // H(z) = (b1 z + b2) / (z² + a1 z + a2) -> y[m] = -a1 y[m-1] - a2 y[m-2] + b1 u[m-1] + b2 u[m-2]
  const cases = [
    { name: 'dtf estritamente própria', num: '[0.2 0.1]', den: '[1 -0.5 0.1]', b: [0, 0.2, 0.1], a: [1, -0.5, 0.1] },
    { name: 'dtf com feedthrough b0', num: '[0.5 0.2 0.1]', den: '[1 -0.5 0.1]', b: [0.5, 0.2, 0.1], a: [1, -0.5, 0.1] },
  ];
  for (const c of cases) {
    const r = await runModel(model([
      C('S', 'sine', { y: 'u' }, { amp: 1, f: 500, phase: 0, offset: 0 }),
      C('F', 'dtf', { u: 'u', y: 'y' }, { num: c.num, den: c.den, Ts }),
      C('P', 'probe', { u: 'y' }, { name: 'y' }), C('Pu', 'probe', { u: 'u' }, { name: 'u' })], { tStop, dt }), {}, { loader });
    const M = Math.floor((r.t.length - 1) / n) + 1;
    const U = [], Y = [];
    let e = 0, peak = 0;
    for (let m = 0; m < M; m++) {
      const k = m * n;
      U.push(r.signals.u[k]);
      const u1 = m >= 1 ? U[m - 1] : 0, u2 = m >= 2 ? U[m - 2] : 0;
      const y1 = m >= 1 ? Y[m - 1] : 0, y2 = m >= 2 ? Y[m - 2] : 0;
      const b0 = c.b[0] * U[m];
      Y.push(b0 + c.b[1] * u1 + c.b[2] * u2 - c.a[1] * y1 - c.a[2] * y2);
    }
    // sinal discreto: só as amostras, nos instantes m·Ts (r.times.y)
    assert.equal(r.signals.y.length, M);
    for (let m = 0; m < M; m++) {
      assert.ok(Math.abs(r.times.y[m] - m * Ts) < 1e-15, `t[${m}]`);
      e = Math.max(e, Math.abs(r.signals.y[m] - Y[m])); peak = Math.max(peak, Math.abs(Y[m]));
    }
    const rel = record(c.name, e, peak, 1e-12);
    assert.ok(e < 1e-12, `${c.name}: maxAbs=${e}`);
    assert.ok(rel < 1e-12, `${c.name}: rel=${rel}`);
  }
});

test('5. mecânico: J=0.01, B=0.001, torque 1 N·m, network x (1/B)(1-exp(-B t/J))', () => {
  const J = 0.01, B = 0.001, T = 1, dt = 0.01, N = 10000;
  const net = createNetwork({ domain: 'mechanical', elements: [
    { id: 'T1', kind: 'I', a: '0', b: 'w', input: 0 },
    { id: 'J', kind: 'C', a: 'w', b: '0', value: J, v0: 0 },
    { id: 'B', kind: 'R', a: 'w', b: '0', value: 1 / B }] });
  const st = net.stepper(dt), x = net.x0(), wss = T / B;
  let e = 0;
  for (let k = 1; k <= N; k++) {
    st.step(x, [T], []);
    e = Math.max(e, Math.abs(x[0] - (1 / B) * (1 - Math.exp(-B * k * dt / J))));
  }
  const rel = record('mecânico J+B vs analítico (ω)', e, wss, 1e-9);
  assert.ok(rel < 1e-9, `rel=${rel}`);
});

test('6. térmico: Rth=0.5, Cth=100, P=50 W, T(t) vs P Rth (1-exp(-t/RthCth))', () => {
  const Rth = 0.5, Cth = 100, P = 50, dt = 0.5, N = 400;
  const net = createNetwork({ domain: 'thermal', elements: [
    { id: 'P', kind: 'I', a: '0', b: 'T', input: 0 },
    { id: 'Rth', kind: 'R', a: 'T', b: '0', value: Rth },
    { id: 'Cth', kind: 'C', a: 'T', b: '0', value: Cth }] });
  const st = net.stepper(dt), x = net.x0(), Tss = P * Rth;
  let e = 0;
  for (let k = 1; k <= N; k++) {
    st.step(x, [P], []);
    e = Math.max(e, Math.abs(x[0] - Tss * (1 - Math.exp(-k * dt / (Rth * Cth)))));
  }
  const rel = record('térmico RC vs analítico (T)', e, Tss, 1e-9);
  assert.ok(rel < 1e-9, `rel=${rel}`);
});

test('7. motor de indução, s=3%: torque médio x circuito equivalente em regime', () => {
  const Rs = 0.5, Rr = 0.4, Lls = 2.5e-3, Llr = 2.5e-3, Lm = 70e-3, p = 2, f = 50, s = 0.03, dt = 1e-5;
  const Vrms = 230, Vpk = Vrms * Math.SQRT2;
  const ws = 2 * Math.PI * f, wm = ws * (1 - s) / p;
  // circuito equivalente (T) em fasores, referência de fase = fase a
  const cmul = (a, b) => [a[0] * b[0] - a[1] * b[1], a[0] * b[1] + a[1] * b[0]];
  const cdiv = (a, b) => { const d = b[0] * b[0] + b[1] * b[1]; return [(a[0] * b[0] + a[1] * b[1]) / d, (a[1] * b[0] - a[0] * b[1]) / d]; };
  const cadd = (a, b) => [a[0] + b[0], a[1] + b[1]];
  const Zm = [0, ws * Lm], Zr = [Rr / s, ws * Llr], Zs = [Rs, ws * Lls];
  const Zpar = cdiv(cmul(Zm, Zr), cadd(Zm, Zr));
  const I1 = cdiv([Vrms, 0], cadd(Zs, Zpar));
  const I2 = cmul(I1, cdiv(Zm, cadd(Zm, Zr)));
  const I2sq = I2[0] * I2[0] + I2[1] * I2[1];
  const Tref = 3 * p / ws * I2sq * Rr / s;
  // motor linear (modelo do engine) com velocidade mecânica fixa
  const m = createInductionMotor({ Rs, Rr, Ls: Lls, Lr: Llr, Lm, p });
  const net = createNetwork({ elements: [
    ...['a', 'b', 'c'].map((ph, k) => ({ id: `V${ph}`, kind: 'V', a: ph, b: '0', input: k })),
    ...m.electricalElements('M', { a: 'a', b: 'b', c: 'c' }, 3)] });
  for (const ph of 'abc') net.addProbe({ id: `i${ph}`, type: 'i', element: `M_L${ph}` });
  const ii = ['ia', 'ib', 'ic'].map((n) => net.outputIndex(n));
  const st = net.stepper(dt), x = net.x0(), y = new Float64Array(net.ny), S = m.initialState();
  const tEnd = 2.0, tAvg = 0.2;   // média sobre 10 ciclos (inteiro) após o transitório (τr ≈ 0.18 s)
  const u = new Float64Array(6);
  let sumT = 0, nT = 0, sumI2 = 0;
  const nSteps = Math.round(tEnd / dt);
  for (let k = 0; k < nSteps; k++) {
    const t = k * dt;
    for (let q = 0; q < 3; q++) u[q] = Vpk * Math.cos(ws * t - q * 2 * Math.PI / 3);
    const e = m.emf(S, wm); u[3] = e[0]; u[4] = e[1]; u[5] = e[2];
    st.step(x, u, [], y);
    const i = [y[ii[0]], y[ii[1]], y[ii[2]]];
    if (t >= tEnd - tAvg) { sumT += m.torque(S, i); nT++; sumI2 += i[0] * i[0]; }
    m.stepFlux(S, i, wm, dt);
  }
  const Tavg = sumT / nT;
  const I1rms = Math.sqrt(sumI2 / nT);   // valor eficaz de ia em regime
  const relT = Math.abs(Tavg - Tref) / Math.abs(Tref);
  record('motor indução (s=3%): torque médio vs T-equiv.', Math.abs(Tavg - Tref), Math.abs(Tref), 0.03);
  console.log(`   motor: Tref=${Tref.toFixed(3)} N·m, Tsim=${Tavg.toFixed(3)} N·m, |I2'|=${Math.sqrt(I2sq).toFixed(3)} A, Ia_rms sim=${I1rms.toFixed(3)} A vs |I1|=${Math.hypot(I1[0], I1[1]).toFixed(3)} A`);
  assert.ok(relT < 0.03, `Tsim=${Tavg} Tref=${Tref} rel=${relT}`);
});

test('8. buck com chave ideal, período fixo: média de Vout x D·Vin (com Ron)', () => {
  const Vin = 100, D = 0.5, L = 1e-3, Cc = 100e-6, R = 10, Ron = 1e-2, dt = 1e-6, fsw = 10e3, N = 100000;
  const net = createNetwork({ elements: [
    { id: 'V1', kind: 'V', a: 'in', b: '0', input: 0 },
    { id: 'S1', kind: 'SW', a: 'in', b: 'x', ron: Ron, roff: 1e7 },
    { id: 'D1', kind: 'D', a: '0', b: 'x', ron: Ron, roff: 1e7, vf: 0 },
    { id: 'L1', kind: 'L', a: 'x', b: 'out', value: L },
    { id: 'C1', kind: 'C', a: 'out', b: '0', value: Cc },
    { id: 'R1', kind: 'R', a: 'out', b: '0', value: R }] });
  net.addProbe({ id: 'vo', type: 'v', a: 'out', b: '0' });
  const iv = net.outputIndex('vo');
  const st = net.stepper(dt), x = net.x0(), y = new Float64Array(net.ny);
  const Tsw = 1 / fsw, nPer = Math.round(Tsw / dt);
  let sum = 0, cnt = 0;
  for (let k = 0; k < N; k++) {
    const on = (k % nPer) < D * nPer ? 1 : 0;   // período fixo, comutação quantizada em dt
    st.step(x, [Vin], [on], y);
    if (k >= N - 20 * nPer) { sum += y[iv]; cnt++; }   // 20 períodos inteiros no regime
  }
  const avg = sum / cnt;
  // média de v_L = 0 e <i_L> = <v_out>/R com queda Ron: Vout = D Vin / (1 + (D Ron + (1-D) Ron)/R)
  const formula = D * Vin / (1 + (D * Ron + (1 - D) * Ron) / R);
  record('buck ideal: média Vout vs D·Vin', Math.abs(avg - D * Vin), D * Vin, 1e-2);
  const rel = record('buck ideal: média Vout vs fórmula com Ron', Math.abs(avg - formula), formula, 1e-3);
  console.log(`   buck: média=${avg.toFixed(4)} V, D·Vin=${D * Vin} V, fórmula com Ron=${formula.toFixed(4)} V`);
  assert.ok(Math.abs(avg - D * Vin) / (D * Vin) < 0.01, `avg=${avg}`);
  assert.ok(rel < 1e-3, `avg=${avg} formula=${formula}`);
});
