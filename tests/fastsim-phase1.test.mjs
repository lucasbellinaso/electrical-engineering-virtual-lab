// Fast-sim: realimentação térmica→elétrica, localização do cruzamento por zero dos diodos, entradas de PWM de blocos com estado e complexo em tf/dtf/integrator/saturation.
import test from 'node:test';
import assert from 'node:assert/strict';
import { writeFileSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { runModel } from '../assets/js/fastsim/runner.js';
import { createNetwork } from '../assets/js/fastsim/network.js';
import { BLOCKS } from '../assets/js/fastsim/blocks.js';
import { thermalParams, THERMAL_BIN } from '../assets/js/fastsim/devices.js';
import { C, makeLoader } from './helpers/harness.mjs';

const dir = mkdtempSync(join(tmpdir(), 'eevl-fsp1-'));
const loader = makeLoader(dir);
test.after(() => rmSync(dir, { recursive: true, force: true }));
const model = (components, simulation, extra = {}) => ({ format: 'eevl-fastsim-model', version: 1, name: 't', netlist: { components }, simulation: { tStop: 1e-3, dt: 1e-4, decimation: 1, ...simulation }, ...extra });
const run = (m) => runModel(m, {}, { loader });
const last = (a) => a[a.length - 1];
const mean = (a, i0 = 0, i1 = a.length) => { let s = 0; for (let i = i0; i < i1; i++) s += a[i]; return s / (i1 - i0); };

/* ---------------------------------------------------------------- 1. Tj -> parâmetros elétricos */

/** Corrente constante I por um MOSFET ligado; junção (Rth_jc, Cth_j) ao ambiente Ta. Perdas = I² Ron(Tj). */
const mosModel = (th, { I = 20, Ron = 0.05, Rth = 1, Ta = 25, Cth = 0.02, tStop = 0.4, mosType = 'mosfet' } = {}) => model([
  C('I1', 'idc', { p: '0', n: 'n1' }, { I }), C('G', 'constant', { y: 'g' }, { value: 1 }),
  C('Q', mosType, { d: 'n1', s: '0', g: 'g', j: 'tj' }, { Ron, Roff: 1e7, Vf: 0.8, rf: 0.005, Eon: 0, Eoff: 0, Err: 0, Vref: 1, Iref: 1, measureP: true, measureTj: true, Rth_jc: Rth, Cth_j: Cth, Tj0: Ta, ...th }),
  C('Amb', 'ambient', { p: 'tj' }, { T: Ta }), C('VM', 'voltmeter', { p: 'n1', n: '0', v: 'v' }), C('P', 'probe', { u: 'v' }, { name: 'v' }), C('G0', 'ground', { p: '0' })],
{ tStop, dt: 1e-4, decimation: 10, thermalDecimation: 10 });

test('Tj→Ron: regime permanente = ponto fixo Tj = Ta + Rth·I²·Ron(Tj)', async () => {
  const I = 20, R0 = 0.05, Rth = 1, Ta = 25, a = 0.01, Tref = 25;
  const K = Rth * I * I * R0, Tfix = (Ta + K * (1 - a * Tref)) / (1 - K * a);   // = 50 °C
  const on = await run(mosModel({ alphaR: 0.01, Tref }));
  const off = await run(mosModel({}));
  const TjOn = last(on.signals['Q.Tj']), TjOff = last(off.signals['Q.Tj']);
  assert.ok(Math.abs(TjOff - (Ta + K)) < 0.05, `sem realimentação: ${TjOff}`);          // 45 °C: Ron fixo
  assert.ok(Math.abs(TjOn - Tfix) / (Tfix - Ta) < 0.02, `Tj ${TjOn} vs ponto fixo ${Tfix}`);   // bins de 1 % de Ron ⇒ ≲ 1 %
  const Ron = R0 * (1 + a * (TjOn - Tref));
  assert.ok(Math.abs(last(on.signals.v) - I * Ron) / (I * Ron) < 0.012, `queda ${last(on.signals.v)} vs ${I * Ron}`);   // a rede usa o Ron do bin
  assert.ok(Math.abs(last(on.signals['Q.Ploss']) - I * I * Ron) / (I * I * Ron) < 0.02);
  assert.ok(last(on.signals['Q.Ploss']) > 1.1 * last(off.signals['Q.Ploss']));
  assert.ok(on.stats.topologies >= 2 && on.stats.topologies <= 40, `topologias ${on.stats.topologies}`);   // um bin por degrau de ~1 % de Ron, não um por passo
  assert.ok(Math.abs(last(off.signals.v) - I * R0) < 1e-6);
});

test('Tj→Ron: coeficientes nulos ou ausentes não mudam nada; IGBT: Vce0(Tj), Vf(Tj) e E(Tj) só nas perdas/queda', async () => {
  const a = await run(mosModel({})), b = await run(mosModel({ alphaR: 0, kVf: 0, alphaE: 0, kVce0: 0 }));
  assert.deepEqual(Array.from(a.signals['Q.Tj']), Array.from(b.signals['Q.Tj']));
  assert.deepEqual(Array.from(a.signals.v), Array.from(b.signals.v));
  // IGBT com Vce0 crescente com a temperatura: P = I·(Vce0 + kVce0 (Tj−Tref) + rce·I), ponto fixo linear em Tj
  const I = 20, V0 = 1, k = 0.004, rce = 0.01, Rth = 1, Ta = 25;
  const m = model([
    C('I1', 'idc', { p: '0', n: 'n1' }, { I }), C('G', 'constant', { y: 'g' }, { value: 1 }),
    C('Q', 'igbt', { c: 'n1', e: '0', g: 'g', j: 'tj' }, { Ron: 0.01, Roff: 1e7, Vce0: V0, rce, Vf: 1, rf: 0.005, Eon: 0, Eoff: 0, Err: 0, Vref: 1, Iref: 1, measureP: true, measureTj: true, Rth_jc: Rth, Cth_j: 0.02, Tj0: Ta, kVce0: k, Tref: 25 }),
    C('Amb', 'ambient', { p: 'tj' }, { T: Ta }), C('G0', 'ground', { p: '0' })], { tStop: 0.4, dt: 1e-4, decimation: 10, thermalDecimation: 10 });
  const r = await run(m);
  const Tfix = (Ta + Rth * I * (V0 + rce * I - k * 25)) / (1 - Rth * I * k);   // Tj = Ta + Rth·I·(V0 + k(Tj−Tref) + rce·I)
  assert.ok(Math.abs(last(r.signals['Q.Tj']) - Tfix) < 0.05, `${last(r.signals['Q.Tj'])} vs ${Tfix}`);
});

test('thermalParams: fatores lineares, quantização em bins de 1 % e limites', () => {
  const p0 = { Vce0: 1, rce: 0.01, Vf: 0.7, rf: 0.005, Eon: 2e-3, Eoff: 1e-3, Err: 5e-4, Vref: 600, Iref: 50 };
  const th = { alphaR: 0.004, kVce0: 0.002, kVf: -0.002, alphaE: 0.003, Tref: 25 };
  const r = thermalParams(th, p0, 125);   // ΔT = 100
  assert.equal(r.rBin, 40); assert.ok(Math.abs(r.fR - 1.4) < 1e-12 && THERMAL_BIN === 0.01);
  assert.ok(Math.abs(r.p.rce - 0.014) < 1e-12 && Math.abs(r.p.rf - 0.007) < 1e-12);
  assert.ok(Math.abs(r.p.Vce0 - 1.2) < 1e-12);
  assert.ok(Math.abs(r.p.Vf - 0.5) < 0.0071 && r.vBin === Math.round((0.5 / 0.7 - 1) / 0.01));   // Vf quantizado em bins relativos
  assert.ok(Math.abs(r.p.Eon - 2e-3 * 1.3) < 1e-15);
  const cold = thermalParams({ alphaR: 0.01, Tref: 25, kVf: -0.1 }, p0, -300);   // fatores limitados: Ron ≥ 10 %, Vf ≥ 0
  assert.ok(cold.fR >= 0.1 - 1e-12 && cold.p.Vf >= 0);
});

test('network.setDeviceBins: Ron do bin entra na rede e na chave de topologia', () => {
  const net = createNetwork({ elements: [{ id: 'I', kind: 'I', a: '0', b: 'a', input: 0 }, { id: 'Q', kind: 'IGBTD', a: 'a', b: '0', ron: 0.1, roff: 1e7, vf: 0.7, tvar: true }] });
  const st = net.stepper(1e-4), x = net.x0(), y = new Float64Array(net.ny);
  const vOut = net.outputIndex('Q.v');
  st.step(x, [10], [1], y); assert.ok(Math.abs(y[vOut] - 1) < 1e-9);
  assert.equal(st.setDeviceBins('Q', 50, 0), true); st.step(x, [10], [1], y); assert.ok(Math.abs(y[vOut] - 1.5) < 1e-9);
  assert.equal(st.setDeviceBins('Q', 50, 0), false);
  st.setDeviceBins('Q', 0, 0); st.step(x, [10], [1], y); assert.ok(Math.abs(y[vOut] - 1) < 1e-9);
  assert.equal(st.stats().topologies, 2);   // o bin 0 volta do cache
  assert.throws(() => st.setDeviceBins('nada', 1, 1), /tvar/);
});

/* ---------------------------------------------------------------- 2. cruzamento por zero de diodos */

/** Retificador de meia onda com carga RL: fim da condução a partir das sub-etapas (gancho) com e sem localização do cruzamento. */
function rectifierEnd(dt, locate, f = 50) {
  const Vm = 100, R = 10, L = 0.03, ron = 1e-3, w = 2 * Math.PI * f, Rt = R + ron, tau = L / Rt, Z = Math.hypot(Rt, w * L), phi = Math.atan2(w * L, Rt);
  const net = createNetwork({ elements: [{ id: 'V', kind: 'V', a: 'a', b: '0', input: 0 }, { id: 'D', kind: 'D', a: 'a', b: 'b', ron, roff: 1e7, vf: 0 },
    { id: 'R', kind: 'R', a: 'b', b: 'c', value: R }, { id: 'L', kind: 'L', a: 'c', b: '0', value: L }] });
  const st = net.stepper(dt, { tauQuant: 1 / 64, locateDiodes: locate }), x = net.x0(), y = new Float64Array(net.ny), T = 1 / f;
  let tAcc = 0, onEnd = 0;
  st.setSubStepHook((h) => { tAcc += h; if (st.diodeStates[0] && tAcc > T && tAcc < 2 * T) onEnd = tAcc; });
  const n = Math.round(2 * T / dt);
  for (let k = 0; k < n; k++) st.step(x, [Vm * Math.sin(w * (k * dt + dt / 2))], [], y);
  // ângulo de extinção analítico: i(t) = Vm/Z [sin(wt−φ) + sinφ e^{−t/τ}] = 0 para t > T/2
  let t = 0.75 * T; for (let it = 0; it < 60; it++) { const g = Math.sin(w * t - phi) + Math.sin(phi) * Math.exp(-t / tau), dg = w * Math.cos(w * t - phi) - Math.sin(phi) / tau * Math.exp(-t / tau); t -= g / dg; }
  void Z;
  return { end: onEnd - T, exact: t, subSteps: st.stats().subSteps, splits: st.stats().diodeSplits };
}

test('diodo: localização do cruzamento por zero reduz >5x o erro do ângulo de extinção (retificador RL, dt grosso)', () => {
  let eOff = 0, eOn = 0, nSplit = 0;
  const dts = [200e-6, 170e-6, 130e-6, 230e-6, 190e-6];
  for (const dt of dts) {
    const a = rectifierEnd(dt, false), b = rectifierEnd(dt, true);
    eOff += Math.abs(a.end - a.exact); eOn += Math.abs(b.end - b.exact); nSplit += b.splits;
    assert.ok(Math.abs(b.end - b.exact) < dt / 20, `dt=${dt}: erro ${b.end - b.exact}`);
  }
  assert.ok(eOn * 5 < eOff, `com localização ${eOn / dts.length} s vs sem ${eOff / dts.length} s`);
  assert.ok(nSplit >= dts.length, 'passos divididos nos cruzamentos');
});

test('diodo: modelo completo (switchingEvents) divide os passos nos cruzamentos e mantém a média da corrente da referência fina (< 1 %)', async () => {
  const rect = (dt, ev) => model([C('Vs', 'vsine', { p: 'a', n: '0' }, { Vpk: 100, f: 50, phase: 0, offset: 0 }), C('D', 'diode', { a: 'a', k: 'b' }, { Ron: 1e-3, Roff: 1e7, Vf: 0 }),
    C('R', 'resistor', { p: 'b', n: 'c' }, { R: 10 }), C('L', 'inductor', { p: 'c', n: 'd' }, { L: 0.03 }), C('AM', 'ammeter', { p: 'd', n: '0', i: 'i' }),
    C('P', 'probe', { u: 'i' }, { name: 'i' }), C('G0', 'ground', { p: '0' })], { tStop: 0.1, dt, decimation: 1, switchingEvents: ev });
  const ref = await run(rect(2e-6, false)), off = await run(rect(200e-6, false)), on = await run(rect(200e-6, true));
  const configured = async (mode, enabled = true) => {
    const m = rect(200e-6, enabled);
    Object.assign(m.simulation, { diodeLocalization: mode, eventQuant: 1 / 64 });
    return run(m);
  };
  const fast = await configured('fast'), precise = await configured('precise');
  const boundaries = await configured('off'), disabled = await configured('precise', false);
  assert.deepEqual(fast.signals.i, on.signals.i);
  assert.deepEqual(disabled.signals.i, off.signals.i);
  assert.equal(boundaries.stats.diodeSplits, 0);
  assert.equal(boundaries.stats.eventDivisions, 64);
  assert.equal(precise.stats.eventDivisions, 64);
  assert.ok(precise.stats.diodeSplits > 0);
  assert.notDeepEqual(precise.signals.i, fast.signals.i);
  const avg = (r) => mean(r.signals.i, Math.round(0.04 / (r.t[1] - r.t[0])));   // 3 períodos completos
  const e0 = Math.abs(avg(off) - avg(ref)), e1 = Math.abs(avg(on) - avg(ref));
  assert.ok(on.stats.diodeSplits > 0 && off.stats.diodeSplits === 0);
  // a média é dominada pelo ZOH da fonte (liga no contorno do passo), por isso não melhora; a extinção da corrente é verificada no teste anterior
  assert.ok(e1 / avg(ref) < 1e-2 && e0 / avg(ref) < 1e-2, `média ${avg(on)} (erro ${e1}) vs sem eventos erro ${e0}`);
});

/* ---------------------------------------------------------------- 3. entradas de pwm vindas de blocos com estado */

test('pwm com modulante integrador (rampa de duty): extrapolação linear segue a referência fina; ZOH atrasa', async () => {
  // m(t) = K t; portadora triangular 0..1 a 10 kHz; RC = 1 ms filtra o duty: v_C ≈ Vin·duty(t − RC), duty = K t
  const K = 100;
  const sys = (dt, ev) => model([
    C('Vin', 'vdc', { p: 'n1', n: '0' }, { V: 100 }), C('K', 'constant', { y: 'k' }, { value: K }), C('Int', 'integrator', { u: 'k', y: 'm' }, { x0: 0 }),
    C('CR', 'carrier', { y: 'c' }, { f: 10000, min: 0, max: 1, phase: 0 }), C('PW', 'pwm', { m: 'm', c: 'c', g: 'g', gn: 'gn' }, { deadTime: 0 }),
    C('S', 'switch', { p: 'n1', n: 'sw', g: 'g' }, { Ron: 1e-3, Roff: 1e9 }), C('Rr', 'resistor', { p: 'sw', n: 'o' }, { R: 1000 }), C('Cc', 'capacitor', { p: 'o', n: '0' }, { C: 1e-6 }),
    C('Rl', 'resistor', { p: 'o', n: '0' }, { R: 1e7 }), C('VM', 'voltmeter', { p: 'o', n: '0', v: 'vo' }), C('P', 'probe', { u: 'vo' }, { name: 'vo' }), C('G0', 'ground', { p: '0' })],
  { tStop: 0.0099, dt, decimation: 1, switchingEvents: ev });
  const ref = await run(sys(1e-6, false)), ex = await run(sys(50e-6, true));
  const orig = BLOCKS.integrator.extrap;
  let zoh;
  try { BLOCKS.integrator.extrap = false; zoh = await run(sys(50e-6, true)); } finally { BLOCKS.integrator.extrap = orig; }
  // compara a tensão do capacitor ao final (média de 0,5 ms na grade de 1 µs da referência: reamostra por tempo)
  const at = (r, t) => { const dtr = r.t[1] - r.t[0], k = Math.min(r.t.length - 1, Math.round(t / dtr)); return r.signals.vo[k]; };
  let eEx = 0, eZ = 0;
  for (let t = 0.004; t < 0.0098; t += 5e-4) { eEx += Math.abs(at(ex, t) - at(ref, t)); eZ += Math.abs(at(zoh, t) - at(ref, t)); }
  assert.ok(eEx * 3 < eZ, `extrapolação ${eEx} vs ZOH ${eZ}`);
  assert.ok(ex.stats.events > 100);
});

/* ---------------------------------------------------------------- 4. complexo em tf, dtf, integrator, saturation */

test('tf e dtf complexos: H(a + jb) = H(a) + jH(b) (coeficientes reais), igual a dois filtros reais', async () => {
  const src = (pre) => [C(`${pre}S`, 'sine', { y: `${pre}a` }, { amp: 1, f: 100, phase: 0, offset: 0 }), C(`${pre}C`, 'sine', { y: `${pre}b` }, { amp: 1, f: 100, phase: 90, offset: 0 })];
  const r = await run(model([...src('x'),
    C('Z', 'real2complex', { re: 'xa', im: 'xb', z: 'z' }),
    C('Tc', 'tf', { u: 'z', y: 'yc' }, { num: [1], den: [1e-3, 1] }), C('Ta', 'tf', { u: 'xa', y: 'ya' }, { num: [1], den: [1e-3, 1] }), C('Tb', 'tf', { u: 'xb', y: 'yb' }, { num: [1], den: [1e-3, 1] }),
    C('Dc', 'dtf', { u: 'z', y: 'dc' }, { num: [0.2, 0.1], den: [1, -0.7], Ts: 1e-4 }), C('Da', 'dtf', { u: 'xa', y: 'da' }, { num: [0.2, 0.1], den: [1, -0.7], Ts: 1e-4 }), C('Db', 'dtf', { u: 'xb', y: 'db' }, { num: [0.2, 0.1], den: [1, -0.7], Ts: 1e-4 }),
    ...['yc', 'ya', 'yb', 'dc', 'da', 'db'].map((n) => C(`P${n}`, 'probe', { u: n }, { name: n }))], { tStop: 0.03, dt: 1e-5 }));
  for (let k = 0; k < r.t.length; k++) assert.ok(Math.abs(r.signals['yc.re'][k] - r.signals.ya[k]) < 1e-12 && Math.abs(r.signals['yc.im'][k] - r.signals.yb[k]) < 1e-12);
  assert.equal(r.signals['dc.re'].length, r.signals.da.length);   // dtf: sinais discretos, só as amostras (mesmos instantes)
  assert.deepEqual(Array.from(r.times['dc.re']), Array.from(r.times.da));
  for (let m = 0; m < r.signals.da.length; m++) assert.ok(Math.abs(r.signals['dc.re'][m] - r.signals.da[m]) < 1e-12 && Math.abs(r.signals['dc.im'][m] - r.signals.db[m]) < 1e-12);
  // regime: |y| = |H(jω)| = 1/√(1+(ωτ)²) para entrada de módulo 1 (xa = sen, xb = sen(+90°) ⇒ |z| = 1)
  const w = 2 * Math.PI * 100, mag = 1 / Math.hypot(1, w * 1e-3), k = r.t.length - 1;
  const ratio = Math.hypot(r.signals['yc.re'][k], r.signals['yc.im'][k]) / mag;
  assert.ok(ratio > 0.99 && ratio < 1.01, `|y|/|H| = ${ratio}`);
});

test('integrator complexo: re e im integrados; limites limitam o módulo preservando o ângulo', async () => {
  const comps = (extra) => [C('A', 'constant', { y: 'a' }, { value: 1 }), C('B', 'constant', { y: 'b' }, { value: 2 }), C('Z', 'real2complex', { re: 'a', im: 'b', z: 'z' }),
    C('I', 'integrator', { u: 'z', y: 'x' }, { x0: 0, ...extra }), C('P', 'probe', { u: 'x' }, { name: 'x' }), C('M', 'abs_angle', { z: 'x', abs: 'mag', ang: 'ang' }), C('P2', 'probe', { u: 'mag' }, { name: 'mag' }), C('P3', 'probe', { u: 'ang' }, { name: 'ang' })];
  const r = await run(model(comps({}), { tStop: 0.01, dt: 1e-4 }));   // x(t) = (1 + 2j) t (explícito: x_k = k·dt·u)
  const n = r.t.length - 1;
  assert.ok(Math.abs(r.signals['x.re'][n] - r.t[n]) < 1e-12 && Math.abs(r.signals['x.im'][n] - 2 * r.t[n]) < 1e-12);
  const s = await run(model(comps({ lower: -1, upper: 0.005 }), { tStop: 0.01, dt: 1e-4 }));
  assert.ok(Math.abs(last(s.signals.mag) - 0.005) < 1e-12 && Math.abs(last(s.signals.ang) - Math.atan2(2, 1)) < 1e-12);
  assert.ok(s.signals.mag.every((v) => v <= 0.005 + 1e-15));
});

test('saturation complexa: módulo em [lower, upper], ângulo preservado; real inalterada', async () => {
  const mk = (re, im, p) => run(model([C('A', 'constant', { y: 'a' }, { value: re }), C('B', 'constant', { y: 'b' }, { value: im }), C('Z', 'real2complex', { re: 'a', im: 'b', z: 'z' }),
    C('S', 'saturation', { u: 'z', y: 'y' }, p), C('P', 'probe', { u: 'y' }, { name: 'y' })], { tStop: 2e-4, dt: 1e-4 }));
  let r = await mk(3, 4, { lower: 0, upper: 2 }); assert.ok(Math.abs(r.signals['y.re'][1] - 1.2) < 1e-12 && Math.abs(r.signals['y.im'][1] - 1.6) < 1e-12);
  r = await mk(3, 4, { lower: 10, upper: 20 }); assert.ok(Math.abs(r.signals['y.re'][1] - 6) < 1e-12 && Math.abs(r.signals['y.im'][1] - 8) < 1e-12);
  r = await mk(0.3, 0.4, { lower: -5, upper: 2 }); assert.ok(Math.abs(r.signals['y.re'][1] - 0.3) < 1e-12 && Math.abs(r.signals['y.im'][1] - 0.4) < 1e-12);   // dentro: inalterada
  r = await mk(0, 0, { lower: 1, upper: 2 }); assert.ok(Math.abs(r.signals['y.re'][1] - 1) < 1e-12 && r.signals['y.im'][1] === 0);   // z = 0 com limite inferior: lower + 0j
  const re = await run(model([C('A', 'constant', { y: 'a' }, { value: -7 }), C('S', 'saturation', { u: 'a', y: 'y' }, { lower: -2, upper: 2 }), C('P', 'probe', { u: 'y' }, { name: 'y' })], { tStop: 2e-4, dt: 1e-4 }));
  assert.equal(re.signals.y[1], -2);
});

/* ---------------- nível 2: valores em duas temperaturas (T1, T2) e expoente da corrente ---------------- */
test('dois pontos T1/T2 ≡ coeficiente linear: Ron 0,05 Ω em 25 °C e 0,10 Ω em 75 °C dá o mesmo resultado que alphaR = 0,02 e Tref = 25', async () => {
  const two = await run(mosModel({ level: 'basic', T1: 25, T2: '75', Ron_2: 0.1, Vf_2: 0.8, rf_2: 0.005, Eon_2: 0, Eoff_2: 0, Err_2: 0 }));
  const old = await run(mosModel({ alphaR: 0.02, Tref: 25 }));
  assert.ok(Math.abs(last(two.signals['Q.Tj']) - last(old.signals['Q.Tj'])) < 1e-6);
  assert.ok(last(two.signals['Q.Tj']) > 58, `Tj=${last(two.signals['Q.Tj'])}`);   // a variação existe (sem ela daria 45 °C)
  // T2 vazio: sem variação, mesmo com valores em T2 diferentes
  const none = await run(mosModel({ level: 'basic', T1: 25, T2: '', Ron_2: 0.5 }));
  assert.ok(Math.abs(last(none.signals['Q.Tj']) - 45) < 0.05);
  await assert.rejects(run(mosModel({ level: 'basic', T1: 25, T2: '25', Ron_2: 0.1 })), /T2 deve ser/);
});

test('energias por temperatura e expoente b: Eon(Tj) = interpolação linear; E = Eref (|v|/Vref)(|i|/Iref)^b', async () => {
  const { switchingEnergy, thermalParams } = await import('../assets/js/fastsim/devices.js');
  const p = { Eon: 2, Eoff: 1, Err: 0.5, Vref: 100, Iref: 10, bOn: 1.4, bOff: 1, bRr: 0.5, Vce0: 1, rce: 0.01, rf: 0.01, Vf: 1 };
  assert.ok(Math.abs(switchingEnergy('on', 50, 20, p) - 2 * 0.5 * 2 ** 1.4) < 1e-12);
  assert.ok(Math.abs(switchingEnergy('off', 100, 5, p) - 0.5) < 1e-12);
  assert.ok(Math.abs(switchingEnergy('rr', 100, 40, p) - 0.5 * 2) < 1e-12);
  assert.equal(switchingEnergy('on', 100, 10, { Eon: 3, Vref: 100, Iref: 10 }), 3);   // no b: exponent 1
  // T1 = 25 (Eon 2), T2 = 125 (Eon 3): alphaEon = 0.5/100 per K in relation to the value at T1; at 75 °C it is 2.5; Eoff and Err do not vary
  const r = thermalParams({ Tref: 25, alphaEon: (3 - 2) / 2 / 100, alphaRf: 0.5 / 100 }, p, 75);
  assert.ok(Math.abs(r.p.Eon - 2.5) < 1e-12 && r.p.Eoff === 1 && r.p.Err === 0.5);
  assert.ok(Math.abs(r.p.rf - 0.0125) < 1e-12);   // rf has its own coefficient
});

/* ---------------- térmica como escolha de desenho: pino, rótulo (sem pino) ou sem dinâmica ---------------- */
test('thermal = label: o pino j é a rede térmica com o nome de thermalNet; thermal = none ignora j; sem a chave nada muda', async () => {
  const circ = (qp, qports) => model([
    C('I1', 'idc', { p: '0', n: 'n1' }, { I: 20 }), C('G', 'constant', { y: 'g' }, { value: 1 }),
    C('Q', 'mosfet', { d: 'n1', s: '0', g: 'g', ...qports }, { Ron: 0.05, Roff: 1e7, Vf: 0.8, rf: 0.005, Eon: 0, Eoff: 0, Err: 0, Vref: 1, Iref: 1, measureP: true, measureTj: true, Rth_jc: 1, Cth_j: 0.02, Tj0: 25, ...qp }),
    C('Amb', 'ambient', { p: 'tj' }, { T: 25 }), C('VM', 'voltmeter', { p: 'n1', n: '0', v: 'v' }), C('P', 'probe', { u: 'v' }, { name: 'v' }), C('G0', 'ground', { p: '0' })],
  { tStop: 0.2, dt: 1e-4, decimation: 10, thermalDecimation: 10 });
  const pin = await run(circ({}, { j: 'tj' })), label = await run(circ({ thermal: 'label', thermalNet: 'tj' }, {}));
  assert.ok(Math.abs(last(label.signals['Q.Tj']) - last(pin.signals['Q.Tj'])) < 1e-9 && last(pin.signals['Q.Tj']) > 40, `Tj ${last(label.signals['Q.Tj'])}`);
  const none = await run(circ({ thermal: 'none' }, { j: 'tj' }));
  assert.equal(none.signals['Q.Tj'], undefined);   // no thermal dynamics: the junction is not simulated
  assert.ok(last(none.signals.v) > 0.9 && last(none.signals.v) < 1.1);   // the electrical part is the same
});

/* ---------------------------------------------------------------- Switch com atraso de ligar / desligar */

test('Switch: tdOn / tdOff atrasam o comando; padrão 0 s não muda nada', async () => {
  // V = 10 V sobre R = 1 Ω em série com a chave (Ron 1 mΩ): v(b) ≈ 10 com a chave fechada. Comando: degrau em 1 ms (sobe ou desce).
  const mk = (before, after, extra) => model([
    C('V1', 'vdc', { p: 'a', n: '0' }, { V: 10 }), C('S', 'switch', { p: 'a', n: 'b', g: 'g' }, { Ron: 1e-3, Roff: 1e7, ...extra }),
    C('R', 'resistor', { p: 'b', n: '0' }, { R: 1 }), C('G', 'step', { y: 'g' }, { t0: 1e-3, before, after }),
    C('VM', 'voltmeter', { p: 'b', n: '0', v: 'v' }), C('P', 'probe', { u: 'v' }, { name: 'v' }), C('G0', 'ground', { p: '0' })],
  { tStop: 3e-3, dt: 1e-5, decimation: 1 });
  const edge = (r, rising) => { const v = r.signals.v, t = r.t; for (let i = 1; i < v.length; i++) if (rising ? v[i] > 5 && v[i - 1] <= 5 : v[i] < 5 && v[i - 1] >= 5) return t[i]; return NaN; };
  const base = edge(await run(mk('0', '1', {})), true), baseOff = edge(await run(mk('1', '0', {})), false);
  const on = edge(await run(mk('0', '1', { tdOn: 0.5e-3, tdOff: 0.3e-3 })), true);
  const off = edge(await run(mk('1', '0', { tdOn: 0.5e-3, tdOff: 0.3e-3 })), false);
  assert.ok(Math.abs(on - base - 0.5e-3) < 3e-5, `liga: ${base} → ${on}`);
  assert.ok(Math.abs(off - baseOff - 0.3e-3) < 3e-5, `desliga: ${baseOff} → ${off}`);
  assert.equal(edge(await run(mk('0', '1', { tdOn: 0, tdOff: 0 })), true), base);
});

/* ---------------- diodo com térmica (pino j): perdas de condução, Err e duas temperaturas ---------------- */
test('diodo com pino térmico: Tj = Ta + Rth·(Vf·i + Ron·i²); sem j nada muda; Vf em duas temperaturas muda a queda e Tj', async () => {
  const circ = (dp, ports = { j: 'tj' }) => model([
    C('V', 'vdc', { p: 'a', n: '0' }, { V: 10 }), C('D', 'diode', { a: 'a', k: 'b', ...ports }, { Ron: 0.01, Roff: 1e7, Vf: 0.7, Err: 0, Vref: 100, Iref: 10, measureP: true, measureTj: true, Rth_jc: 10, Cth_j: 0.002, Tj0: 25, ...dp }),
    C('R', 'resistor', { p: 'b', n: '0' }, { R: 10 }), C('Amb', 'ambient', { p: 'tj' }, { T: 25 }), C('VM', 'voltmeter', { p: 'b', n: '0', v: 'v' }), C('P', 'probe', { u: 'v' }, { name: 'v' }), C('G0', 'ground', { p: '0' })],
  { tStop: 0.5, dt: 1e-4, decimation: 10, thermalDecimation: 10 });
  const hot = await run(circ({}));
  const vb = last(hot.signals.v), i = vb / 10, P = 0.7 * i + 0.01 * i * i;
  assert.ok(Math.abs(vb - (10 - 0.7) * 10 / 10.01) < 0.02, `v(b)=${vb}`);
  assert.ok(Math.abs(last(hot.signals['D.Ploss']) - P) / P < 0.02, `Ploss ${last(hot.signals['D.Ploss'])} vs ${P}`);
  assert.ok(Math.abs(last(hot.signals['D.Tj']) - (25 + 10 * P)) < 0.3, `Tj ${last(hot.signals['D.Tj'])} vs ${25 + 10 * P}`);
  const cold = await run(circ({}, {}));   // no pin j: no thermal network, the same electrical result
  assert.ok(Math.abs(last(cold.signals.v) - vb) < 1e-6);
  // Vf 0.7 V at 25 °C and 0.5 V at 125 °C: hotter junction, lower drop
  const two = await run(circ({ T1: 25, T2: '125', Vf_2: 0.5, Ron_2: 0.01, Err_2: 0 }));
  assert.ok(last(two.signals.v) > vb + 0.005, `a queda diminui com a temperatura: ${last(two.signals.v)} vs ${vb}`);
  assert.ok(last(two.signals['D.Tj']) > 30);
});

test('acoplamento eletrotérmico preditivo mantém o ponto fixo do MOSFET com e sem eventos', async () => {
  for (const switchingEvents of [false, true]) {
    const m = mosModel({ alphaR: 0.01, Tref: 25 });
    Object.assign(m.simulation, {physicalCoupling: 'predictive', switchingEvents});
    const r = await run(m);
    assert.ok(Math.abs(last(r.signals['Q.Tj']) - 50) < 0.5);
    assert.ok(Math.abs(last(r.signals['Q.Ploss']) - 25) < 0.5);
  }
});

test('temperatura prevista atualiza a resistência do MOSFET entre passos térmicos', async () => {
  const runWith = async (physicalCoupling, thermalDecimation) => {
    const m = mosModel({ alphaR: 0.01, Tref: 25 }, { tStop: 0.01 });
    Object.assign(m.simulation, { physicalCoupling, thermalDecimation, decimation: 1 });
    return run(m);
  };
  const predicted = await runWith('predictive', 20);
  const held = await runWith('explicit', 20);
  const reference = await runWith('predictive', 1);
  // At 3 ms the slow temperature is still the 2 ms value, but its estimated
  // trajectory has already increased the quantized electrical resistance.
  const i = 30;
  assert.ok(predicted.signals.VM[i] > held.signals.VM[i]);
  assert.ok(Math.abs(predicted.signals.VM[i] - reference.signals.VM[i]) < Math.abs(held.signals.VM[i] - reference.signals.VM[i]));
});

test('measureP / measureTj: Ploss e Tj só são gravados sob pedido (o cálculo térmico não muda)', async () => {
  const ref = await run(mosModel({}));
  const off = await run(mosModel({ measureP: false, measureTj: false }));
  assert.equal(off.signals['Q.Ploss'], undefined); assert.equal(off.signals['Q.Tj'], undefined);
  const onlyP = await run(mosModel({ measureP: true, measureTj: false }));
  assert.ok(onlyP.signals['Q.Ploss'] && onlyP.signals['Q.Tj'] === undefined);
  const onlyT = await run(mosModel({ measureP: false, measureTj: true }));
  assert.ok(onlyT.signals['Q.Tj'] && onlyT.signals['Q.Ploss'] === undefined);
  // the electrical / thermal result is the same whatever is recorded
  assert.deepEqual(Array.from(off.signals.v), Array.from(ref.signals.v));
  assert.deepEqual(Array.from(onlyT.signals['Q.Tj']), Array.from(ref.signals['Q.Tj']));
});
