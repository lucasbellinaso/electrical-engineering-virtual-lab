// Máquina síncrona de campo externo (`wfsm`): regime com o campo em tensão contínua, equivalência com o ímã permanente, transitório
// (degrau de campo com o estator em carga) contra uma integração independente das equações dq, e validação de parâmetros.
import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { runModel } from '../assets/js/fastsim/runner.js';
import { createPmsm } from '../assets/js/fastsim/devices.js';
import { fastsimDomain, getSpec } from '../assets/js/editor/domains/fastsim.js';
import { C, makeLoader } from './helpers/harness.mjs';

const dir = mkdtempSync(join(tmpdir(), 'eevl-wfsm-'));
const loader = makeLoader(dir);
test.after(() => rmSync(dir, { recursive: true, force: true }));
const model = (components, simulation) => ({ format: 'eevl-fastsim-model', version: 1, name: 't', netlist: { components }, simulation: { tStop: 1e-3, dt: 1e-4, decimation: 1, ...simulation } });
const run = (m) => runModel(m, {}, { loader });
const rel = (x, ref) => Math.abs(x - ref) / Math.abs(ref);
const TWO_PI_3 = 2 * Math.PI / 3;

const P = 2, F = 60, WE = 2 * Math.PI * F, WM = WE / P;
const MACH = { Rs: 0.1, Ls: 0.0128, Maf: 0.1, Rf: 10, Lf: 4, p: P, J: 1e6, B: 0, w0: WM };   // κ² = 1,5·Maf²/(Ld·Lf) ≈ 0,29

/** Gerador a velocidade constante (J enorme), campo em `vf` (degrau em t = 0), estator em Y com carga R por fase (neutro da carga aterrado). */
async function generator({ vf = 48, RL = 5, dt = 5e-5, tStop = 3, theta0 = 0, extra = {}, field = 'vdc' } = {}) {
  const r = await run(model([
    C('F', 'vdc', { p: 'fs', n: '0' }, { V: vf }),
    C('Af', 'ammeter', { p: 'fs', n: 'f', i: 'iff' }),
    C('M', 'wfsm', { a: 'na', b: 'nb', c: 'nc', shaft: 'sh', theta: 'th', f: 'f', fn: '0' }, { ...MACH, theta0, ...extra }),
    ...['a', 'b', 'c'].map((x) => C('R' + x, 'resistor', { p: 'm' + x, n: 'n0' }, { R: RL })),
    C('G', 'ground', { p: 'n0' }),
    ...['a', 'b', 'c'].map((x) => C('A' + x, 'ammeter', { p: 'n' + x, n: 'm' + x, i: 'i' + x })),
    C('PT', 'probe', { u: 'th' }, { name: 'theta' })], { tStop, dt, decimation: 4 }));
  return r;
}

test('wfsm: gerador em vazio: fem de pico Maf·if·ωe e frequência de 60 Hz, com if = Vf/Rf', async () => {
  const r = await run(model([
    C('F', 'vdc', { p: 'f', n: '0' }, { V: 48 }),
    C('M', 'wfsm', { a: 'na', b: 'nb', c: 'nc', shaft: 'sh', theta: 'th', f: 'f', fn: '0' }, { ...MACH, theta0: 0 }),
    ...['a', 'b', 'c'].map((x) => C('R' + x, 'resistor', { p: 'n' + x, n: 'n0' }, { R: 1e7 })),
    C('G', 'ground', { p: 'n0' }),
    C('Va', 'voltmeter', { p: 'na', n: 'nb', v: 'vab' })], { tStop: 4, dt: 1e-4, decimation: 4 }));
  const n = r.t.length, tail = r.signals.Va.slice(Math.floor(n * 0.9));
  const pk = Math.max(...tail.map(Math.abs)), ifinal = 48 / MACH.Rf;
  // tensão de linha de pico = √3·Maf·if·ωe (fases a e b defasadas de 120°)
  assert.ok(rel(pk, Math.sqrt(3) * MACH.Maf * ifinal * WE) < 0.01, `pico ${pk}`);
  let zc = 0; for (let k = 1; k < tail.length; k++) if (tail[k - 1] < 0 && tail[k] >= 0) zc++;
  const T = r.t[n - 1] - r.t[Math.floor(n * 0.9)];
  assert.ok(rel(zc / T, F) < 0.03, `frequência ${zc / T}`);
});

test('wfsm: em carga, o campo em tensão mantém if = Vf/Rf e o torque eletromagnético fecha o balanço de potência', async () => {
  const r = await generator({ vf: 48, RL: 6 });
  const n = r.t.length, k0 = Math.floor(n * 0.9);
  const mean = (a) => a.slice(k0).reduce((s, x) => s + x, 0) / (n - k0);
  const ifm = mean(r.signals.Af);
  assert.ok(rel(ifm, 4.8) < 0.01, `if = ${ifm}`);
  // fasor por fase (Ld = Lq): E = Maf·if·ωe (pico), Z = Rs + RL + jωe·Ls; potência de saída 3/2·|I|²·RL
  const E = MACH.Maf * ifm * WE, Zr = MACH.Rs + 6, Zi = WE * MACH.Ls, I = E / Math.hypot(Zr, Zi);
  const peak = Math.max(...r.signals.Aa.slice(k0).map(Math.abs));
  assert.ok(rel(peak, I) < 0.02, `corrente de pico ${peak} vs ${I}`);
  const Te = mean(r.signals['M.Te']), Pel = 1.5 * I * I * Zr;   // potência convertida = saída + perdas no estator
  assert.ok(rel(-Te * WM, Pel) < 0.02, `Te·ωm = ${-Te * WM} vs ${Pel}`);
});

test('wfsm com Maf·if constante equivale ao pmsm com λ = Maf·if (mesmas correntes e torque)', async () => {
  const lam = MACH.Maf * 4.8;
  const a = await generator({ vf: 48, RL: 6, tStop: 3 });
  const b = await run(model([
    C('M', 'pmsm', { a: 'na', b: 'nb', c: 'nc', shaft: 'sh', theta: 'th' }, { Rs: MACH.Rs, Ls: MACH.Ls, lambda: lam, p: P, theta0: 0, J: 1e6, B: 0, w0: WM }),
    ...['a', 'b', 'c'].map((x) => C('R' + x, 'resistor', { p: 'm' + x, n: 'n0' }, { R: 6 })),
    C('G', 'ground', { p: 'n0' }),
    ...['a', 'b', 'c'].map((x) => C('A' + x, 'ammeter', { p: 'n' + x, n: 'm' + x, i: 'i' + x }))], { tStop: 3, dt: 5e-5, decimation: 4 }));
  const tail = (r, k) => { const s = r.signals[k]; return s.slice(Math.floor(s.length * 0.9)); };
  const amp = (v) => Math.max(...v.map(Math.abs));
  assert.ok(rel(amp(tail(a, 'Aa')), amp(tail(b, 'Aa'))) < 0.02);
  const m = (v) => v.reduce((s, x) => s + x, 0) / v.length;
  assert.ok(rel(m(tail(a, 'M.Te')), m(tail(b, 'M.Te'))) < 0.02);
});

/** Referência independente: Ld id' + Maf if' = vd − Rs id + ωe Lq iq ; Lq iq' = vq − Rs iq − ωe(Ld id + Maf if) ; 1,5 Maf id' + Lf if' = vf − Rf if, com v = −RL i (carga). */
function referenceStep({ vf, RL, tStop, h }) {
  const { Rs, Ls, Maf, Rf, Lf } = MACH, Ld = Ls, Lq = Ls, R = Rs + RL;
  let id = 0, iq = 0, ifc = 0, t = 0; const out = [];
  const f = ([d, q, fl]) => {
    // [Ld Maf; 1,5Maf Lf][id'; if'] = [−R id + ωe Lq iq ; vf − Rf if]
    const r1 = -R * d + WE * Lq * q, r2 = vf - Rf * fl, det = Ld * Lf - 1.5 * Maf * Maf;
    return [(r1 * Lf - Maf * r2) / det, (-R * q - WE * (Ld * d + Maf * fl)) / Lq, (Ld * r2 - 1.5 * Maf * r1) / det];
  };
  let x = [id, iq, ifc];
  while (t < tStop) {
    const k1 = f(x), k2 = f(x.map((v, i) => v + 0.5 * h * k1[i])), k3 = f(x.map((v, i) => v + 0.5 * h * k2[i])), k4 = f(x.map((v, i) => v + h * k3[i]));
    x = x.map((v, i) => v + (h / 6) * (k1[i] + 2 * k2[i] + 2 * k3[i] + k4[i])); t += h; out.push({ t, id: x[0], iq: x[1], if: x[2] });
  }
  return out;
}

test('wfsm: degrau de campo com o estator em carga acompanha a integração independente das equações dq (campo e eixos d/q acoplados)', async () => {
  const RL = 4, vf = 48, tStop = 1.0;
  const r = await generator({ vf, RL, tStop, dt: 2e-5, theta0: 0 });
  const ref = referenceStep({ vf, RL, tStop, h: 2e-5 });
  // projeção dq das correntes simuladas (θe medido do sinal theta)
  let maxErrIf = 0, maxErrId = 0, scaleIf = 0, scaleId = 0, count = 0;
  for (let k = 0; k < r.t.length; k++) {
    const th = r.signals.theta[k], a = -r.signals.Aa[k], b = -r.signals.Ab[k], c = -r.signals.Ac[k];   // o amperímetro mede a corrente que sai do terminal; a referência usa a convenção de motor
    const id = (2 / 3) * (a * Math.cos(th) + b * Math.cos(th - TWO_PI_3) + c * Math.cos(th + TWO_PI_3));
    const kref = Math.min(ref.length - 1, Math.round(r.t[k] / 2e-5) - 1); if (kref < 0) continue;
    maxErrIf = Math.max(maxErrIf, Math.abs(r.signals.Af[k] - ref[kref].if)); scaleIf = Math.max(scaleIf, Math.abs(ref[kref].if));
    maxErrId = Math.max(maxErrId, Math.abs(id - ref[kref].id)); scaleId = Math.max(scaleId, Math.abs(ref[kref].id)); count++;
  }
  assert.ok(count > 100);
  assert.ok(maxErrIf / scaleIf < 0.03, `erro de if ${maxErrIf / scaleIf}`);
  assert.ok(maxErrId / scaleId < 0.05, `erro de id ${maxErrId / scaleId}`);
});

test('wfsm: parâmetros incoerentes são recusados (1,5·Maf² ≥ Ld·Lf) e o campo exige Rf e Lf positivos', () => {
  const ok = { Rs: 0.1, Ls: 0.01, lambda: 0, p: 2 };
  assert.ok(createPmsm({ ...ok, field: { Rf: 10, Lf: 5, Maf: 0.1 } }).hasField);
  assert.throws(() => createPmsm({ ...ok, field: { Rf: 10, Lf: 0.1, Maf: 0.2 } }), /incoerentes/);
  assert.throws(() => createPmsm({ ...ok, field: { Rf: 0, Lf: 5, Maf: 0.1 } }), /Rf/);
  assert.equal(createPmsm({ ...ok, lambda: 0.1 }).hasField, false);
});

test('Máquina síncrona: um item na paleta com duas excitações (ímãs permanentes e campo externo), mesmos primeiros cinco pinos', () => {
  const t = fastsimDomain.types;
  assert.equal(t.pmsm.variants.param, 'excitation');
  assert.deepEqual(t.pmsm.variants.options.map((o) => o.type), ['pmsm', 'wfsm']);
  const portsOf = (type, params = {}) => (typeof t[type].ports === 'function' ? t[type].ports(params) : t[type].ports).map((p) => p.id);   // com perfil unifilar (C3) a lista depende de `view`
  for (const params of [{}, {view: 'uni'}]) {
    assert.deepEqual(portsOf('wfsm', params).slice(0, portsOf('pmsm', params).length), portsOf('pmsm', params), 'a conversão preserva os fios pelo índice do pino');
    assert.deepEqual(portsOf('wfsm', params).slice(portsOf('pmsm', params).length), ['f', 'fn']);
  }
  assert.equal(getSpec('pmsm').cat, 'machines'); assert.equal(getSpec('wfsm').cat, 'variant');   // wfsm is chosen in the properties, not listed in the palette
});
