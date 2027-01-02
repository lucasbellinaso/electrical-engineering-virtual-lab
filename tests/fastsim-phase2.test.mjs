// Fast-sim fase 2: PMSM com saliência, perdas no ferro (Rc), transformador ideal por restrição exata e submodelos aninhados com funções com prefixo.
import test from 'node:test';
import assert from 'node:assert/strict';
import { writeFileSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { runModel } from '../assets/js/fastsim/runner.js';
import { createNetwork } from '../assets/js/fastsim/network.js';
import { createPmsm, createInductionMotor } from '../assets/js/fastsim/devices.js';
import { flattenModel, validateModel } from '../assets/js/fastsim/model.js';
import { renameFunctions, functionNames, reconcileModel, createFastSimRegistry } from '../assets/js/fastsim/submodel.js';
import { fromJSON } from '../assets/js/editor/document.js';
import { C, makeLoader } from './helpers/harness.mjs';

const dir = mkdtempSync(join(tmpdir(), 'eevl-fsp2-'));
const loader = makeLoader(dir);
test.after(() => rmSync(dir, { recursive: true, force: true }));
const model = (components, simulation, extra = {}) => ({ format: 'eevl-fastsim-model', version: 1, name: 't', netlist: { components }, simulation: { tStop: 1e-3, dt: 1e-4, decimation: 1, ...simulation }, ...extra });
const run = (m) => runModel(m, {}, { loader });
const last = (a) => a[a.length - 1];
const peak = (a) => a.reduce((m, x) => Math.max(m, Math.abs(x)), 0);
const rel = (x, ref) => Math.abs(x - ref) / Math.abs(ref);

/* ================================================================ 1. PMSM com saliência ================================================================ */

const f0 = 50, we0 = 2 * Math.PI * f0, P = 4, LAM = 0.1;
/** PMSM a velocidade mecânica constante (J enorme) alimentado por fonte trifásica; devolve as séries medidas e a solução dq em regime. */
async function pmsmRun({ physicalCoupling = 'explicit', Rs = 0.5, Ld, Lq, Ls = 0.012, f = f0, Vll = 173.2, ph = 10, dt = 1e-5, tStop = 0.3, Rc = 0, J = 1e6, rpar }) {
  const we = 2 * Math.PI * f, wm = we / P, Vp = Vll * Math.sqrt(2 / 3);
  const r = await run(model([
    C('S', 'vsine3', { a: 'na', b: 'nb', c: 'nc', n: '0' }, { Vll, f, phase: 0 }),
    ...['a', 'b', 'c'].map((x) => C('A' + x, 'ammeter', { p: 'n' + x, n: 'm' + x, i: 'i' + x })),
    C('M', 'pmsm', { a: 'ma', b: 'mb', c: 'mc', shaft: 'sh', theta: 'th' }, { Rs, Ls, lambda: LAM, p: P, theta0: -ph, J, B: 0, w0: wm, ...(rpar ? { rpar } : {}), ...(Ld ? { Ld } : {}), ...(Lq ? { Lq } : {}), ...(Rc ? { Rc } : {}) }),
    C('PT', 'probe', { u: 'th' }, { name: 'theta' })], { tStop, dt, decimation: 1, physicalCoupling }));
  const n = r.t.length, k0 = Math.floor(n * 0.8);
  const m = { id: 0, iq: 0, Te: 0, Pfe: 0, ia: 0, c: 0 };
  for (let k = k0; k < n; k++) {
    const th = r.signals.theta[k], a = r.signals.Aa[k], b = r.signals.Ab[k], c = r.signals.Ac[k];
    m.id += (2 / 3) * (a * Math.cos(th) + b * Math.cos(th - 2 * Math.PI / 3) + c * Math.cos(th + 2 * Math.PI / 3));
    m.iq -= (2 / 3) * (a * Math.sin(th) + b * Math.sin(th - 2 * Math.PI / 3) + c * Math.sin(th + 2 * Math.PI / 3));
    m.Te += r.signals['M.Te'][k]; if (Rc) m.Pfe += r.signals['M.Pfe'][k]; m.c++;
  }
  for (const k of ['id', 'iq', 'Te', 'Pfe']) m[k] /= m.c;
  // tensões dq da fonte: v = −j Vp e^{j(ωt + 0)} em αβ, θe = ωt − ph  ->  δ = ph
  const d = ph * Math.PI / 180, vd = Vp * Math.sin(d), vq = -Vp * Math.cos(d);
  return { r, m, we, wm, vd, vq, Vp };
}
/** Regime permanente dq com Ld, Lq e (opcional) Rc: v = Rs i_s + e, i_s = i_m + e/Rc, ed = −ωe Lq iq, eq = ωe (Ld id + λ). */
function dqSteady({ Rs, Ld, Lq, we, vd, vq, Rc = 0 }) {
  const kap = Rc ? 1 + Rs / Rc : 1;
  // vd = Rs id − κ ωe Lq iq ;  vq − κ ωe λ = κ ωe Ld id + Rs iq
  const a = Rs, b = -kap * we * Lq, c = kap * we * Ld, d = Rs, r1 = vd, r2 = vq - kap * we * LAM, det = a * d - b * c;
  const id = (r1 * d - b * r2) / det, iq = (a * r2 - c * r1) / det;
  const ed = -we * Lq * iq, eq = we * (Ld * id + LAM);
  return { id, iq, Te: 1.5 * P * (LAM * iq + (Ld - Lq) * id * iq), ed, eq, Pfe: Rc ? 1.5 * (ed * ed + eq * eq) / Rc : 0,
    ids: id + (Rc ? ed / Rc : 0), iqs: iq + (Rc ? eq / Rc : 0) };
}

// Precisão declarada em docs/FAST-SIM.md (PMSM, «Precisão em regime»): Te, id e iq dentro de 0,1 % da solução dq algébrica com ωe·dt até 0,06.
// Medido (2027-01): erro ≤ 8·10⁻⁵ nestes casos; o que sobra com dt → 0 (~3·10⁻⁵) vem do ensaio (rpar = 1 MΩ da máquina, transitório e desaceleração com J finito), não do passo.
test('PMSM saliente: torque Te = 1,5p[λ iq + (Ld−Lq) id iq] e correntes dq em regime, Ld<Lq e Ld>Lq, dentro de 0,1 %', async () => {
  for (const [Ld, Lq, ph] of [[0.008, 0.016, 10], [0.016, 0.008, -20]]) {
    const { m, we, vd, vq } = await pmsmRun({ Ld, Lq, ph });
    const ref = dqSteady({ Rs: 0.5, Ld, Lq, we, vd, vq });
    assert.ok(rel(m.id, ref.id) < 1e-3 && rel(m.iq, ref.iq) < 1e-3, `id ${m.id} vs ${ref.id}, iq ${m.iq} vs ${ref.iq}`);
    assert.ok(rel(m.Te, ref.Te) < 1e-3, `Te ${m.Te} vs ${ref.Te}`);
    // o torque medido é a fórmula aplicada às correntes medidas
    const fromI = 1.5 * P * (LAM * m.iq + (Ld - Lq) * m.id * m.iq);
    assert.ok(rel(m.Te, fromI) < 1e-3, `Te ${m.Te} vs fórmula ${fromI}`);
    // sem o termo de saliência o torque seria outro (o teste não passa por acaso)
    assert.ok(Math.abs(1.5 * P * (Ld - Lq) * m.id * m.iq) > 0.15 * Math.abs(m.Te));
  }
});

test('PMSM saliente: o erro de regime cai com dt² (passo grande mantém < 0,1 % com ωe·dt = 0,06) e Ld = Lq reproduz o modelo de polos lisos', async () => {
  const big = await pmsmRun({ Ld: 0.008, Lq: 0.016, dt: 2e-4, tStop: 0.3 });
  const ref = dqSteady({ Rs: 0.5, Ld: 0.008, Lq: 0.016, we: big.we, vd: big.vd, vq: big.vq });
  assert.ok(rel(big.m.id, ref.id) < 1e-3 && rel(big.m.Te, ref.Te) < 1e-3 && rel(big.m.iq, ref.iq) < 1e-3, `id ${big.m.id} vs ${ref.id}, iq ${big.m.iq} vs ${ref.iq}, Te ${big.m.Te} vs ${ref.Te}`);
  // ordem do erro de discretização: sem o que não depende do passo (rpar quase infinito, J enorme, transitório extinto em 1,2 s), o erro do torque cai ~4× a cada dt/2.
  // Medido: 9,6·10⁻⁵, 2,4·10⁻⁵ e 6,4·10⁻⁶ com ωe·dt = 0,063, 0,031 e 0,016 (razões 4,1 e 3,7).
  const errTe = [];
  for (const dt of [2e-4, 1e-4, 5e-5]) {
    const q = await pmsmRun({ Ld: 0.008, Lq: 0.016, dt, tStop: 1.2, J: 1e12, rpar: 1e10 });
    errTe.push(rel(q.m.Te, dqSteady({ Rs: 0.5, Ld: 0.008, Lq: 0.016, we: q.we, vd: q.vd, vq: q.vq }).Te));
  }
  assert.ok(errTe[0] < 2e-4 && errTe[0] / errTe[1] > 3 && errTe[1] / errTe[2] > 3, `erro de Te por dt: ${errTe.map((e) => e.toExponential(2)).join(', ')}`);
  const a = await pmsmRun({ Ls: 0.012 }), b = await pmsmRun({ Ld: 0.012, Lq: 0.012, Ls: 0.001 });
  assert.deepEqual(Array.from(a.r.signals['M.Te']), Array.from(b.r.signals['M.Te']));   // Ld = Lq: nenhuma fonte de saliência, mesma rede
});

test('PMSM saliente: sem o limite de passo h < Rs/(2 L0 ωe² r²) que as derivadas atrasadas tinham', async () => {
  const Rs = 0.5, Ld = 0.016, Lq = 0.004, f = 200, L0 = (Ld + Lq) / 2, r = (Ld - Lq) / (Ld + Lq), we = 2 * Math.PI * f;
  const bound = Rs / (2 * L0 * we * we * r * r);   // ≈ 4,4e-5 s
  const ok = await pmsmRun({ Rs, Ld, Lq, f, Vll: 150, ph: 10, dt: bound / 3, tStop: 0.2 });
  const ref = dqSteady({ Rs, Ld, Lq, we, vd: ok.vd, vq: ok.vq });
  assert.ok(rel(ok.m.Te, ref.Te) < 1e-3 && rel(ok.m.iq, ref.iq) < 1e-3 && rel(ok.m.id, ref.id) < 1e-3, `Te ${ok.m.Te} vs ${ref.Te}, iq ${ok.m.iq} vs ${ref.iq}, id ${ok.m.id} vs ${ref.id}`);   // ωe·dt = 0,018: dentro da precisão declarada
  const wide = await pmsmRun({ Rs, Ld, Lq, f, Vll: 150, ph: 10, dt: bound * 5, tStop: 0.2 }), at = dqSteady({ Rs, Ld, Lq, we, vd: wide.vd, vq: wide.vq });
  assert.ok(rel(wide.m.Te, at.Te) < 0.05 && rel(wide.m.iq, at.iq) < 0.05, `dt = 5·limite: Te ${wide.m.Te} vs ${at.Te}, iq ${wide.m.iq} vs ${at.iq}`);   // ωe·dt = 0,28
  assert.ok(bound > 1e-5 && bound < 1e-4);
});

// Máquina de polos salientes no fim de uma linha π, em regime (docs/SEP-EMT-START.md). A ressonância das capacitâncias divergia com as derivadas atrasadas em qualquer passo; hoje só numa faixa estreita, avisada.
test('polos salientes com linha π: estável fora da ressonância de meio ciclo por passo, e avisado nela', async () => {
  const abc = (n, s = '') => Object.fromEntries(['a', 'b', 'c'].map((k) => [k + s, n + k]));
  const go = async (dt, tStop = 0.05) => {
    const log = [], r = await runModel({ format: 'eevl-fastsim-model', version: 1, name: 't', simulation: { tStop, dt, decimation: 1, steadyStart: true }, netlist: { components: [
      C('EQ', 'equivalent_grid', { ...abc('g'), n: '0' }, { Vn: 465, Scc: 3754435, xr: 4.846 }), C('LN', 'line', { ...abc('g'), ...abc('x', '2'), g: '0' }, { lineModel: 'pi', len: 2.837, R1: 0.1718, L1: 1.134e-3, R0: 0.5154, L0: 3.969e-3, C1: 8.381e-9, C0: 5.867e-9, sections: 1 }),
      C('M', 'pmsm', { ...abc('x'), shaft: 'sh' }, { Rs: 0.03476, Ls: 2.627e-3, Ld: 3.182e-3, Lq: 2.072e-3, p: 3, J: 11.32, B: 0, lambda: 0.9222 }), C('T', 'constant', { y: 't' }, { value: -431.2 }), C('Q', 'shaft_torque', { p: 'sh', u: 't' }, { gain: 1 })] } }, {}, { loader, onLog: (m) => log.push(m) });
    return { te: r.signals['M.Te'], warned: log.some((m) => /^aviso: máquina M: .*ressonância perto de/.test(m)) };
  };
  for (const dt of [5e-6, 1e-5, 2e-5]) { const r = await go(dt); assert.equal(r.warned, false); r.te.forEach((v) => assert.ok(Math.abs(v - 431.2) < 1, `dt ${dt}: ${v}`)); }
  const r = await go(1.25e-5); assert.equal(r.warned, true); assert.ok(r.te.some((v) => !(Math.abs(v) < 1e4)), 'o aviso corresponde a uma divergência');
  // bordas da faixa em 0,3 s: a 12,436 µs o rotor parado ainda é estável (raio 0,9998), e a divergência vem do giro
  for (const dt of [1.2436e-5, 1.24363e-5, 1.37265e-5]) { const q = await go(dt, 0.3); assert.ok(q.te.some((v) => !(Math.abs(v) < 1e4)), `dt ${dt} diverge`); assert.equal(q.warned, true, `dt ${dt} sem aviso`); }
  (await go(1.2435e-5, 0.3)).te.forEach((v) => assert.ok(Math.abs(v - 431.2) < 0.1, `dt 12,435 µs: ${v}`));
});

test('PMSM: Ld/Lq omitidos valem Ls; Ls inválido sem Ld e Lq é erro; fem ao quadrado (λ ωe) em vazio não muda com a saliência', async () => {
  assert.throws(() => createPmsm({ Rs: 1, Ls: 0, lambda: 0.1, p: 4 }), /Ld \(ou Ls\)/);
  const m = createPmsm({ Rs: 1, Ls: 0.01, Ld: 0.02, lambda: 0.1, p: 4 });
  assert.equal(m.Ld, 0.02); assert.equal(m.Lq, 0.01); assert.ok(Math.abs(m.L0 - 0.015) < 1e-15 && Math.abs(m.dL - 0.005) < 1e-15);
  const st = m.initialState(), e = m.emf(st, 100, 0);   // correntes nulas: só a fem do ímã
  assert.ok(Math.abs(e[0] + 0.1 * 400 * Math.sin(st.theta)) < 1e-12);
  assert.throws(() => createPmsm({ Rs: 1, Ls: 0.01, lambda: 0.1, p: 4, Rc: -1 }), /Rc/);
});

/* ================================================================ 2. Perdas no ferro (Rc) ================================================================ */

const IM = { Rs: 1.405, Rr: 1.395, Ls: 5.839e-3, Lr: 5.839e-3, Lm: 0.1722, p: 2 };
async function imRun(Rc, { wm = 151.8, Vll = 380, f = 50, dt = 2e-5, tStop = 1.5 } = {}) {
  const r = await run(model([
    C('S', 'vsine3', { a: 'na', b: 'nb', c: 'nc', n: '0' }, { Vll, f, phase: 0 }),
    ...['a', 'b', 'c'].map((x) => C('A' + x, 'ammeter', { p: 'n' + x, n: 'm' + x, i: 'i' + x })),
    C('M', 'induction_motor', { a: 'ma', b: 'mb', c: 'mc', shaft: 'sh' }, { ...IM, J: 1e6, B: 0, w0: wm, ...(Rc ? { Rc } : {}) })], { tStop, dt, decimation: 1 }));
  const n = r.t.length, k0 = n - Math.round(0.1 / dt);
  const o = { ipk: 0, Te: 0, Pfe: 0, pin: 0, pcu: 0, c: 0, r };
  const ws = 2 * Math.PI * f, Vp = Vll * Math.sqrt(2 / 3);
  for (let k = k0; k < n; k++) {
    const t = r.t[k], ia = r.signals.Aa[k], ib = r.signals.Ab[k], ic = r.signals.Ac[k];
    o.ipk = Math.max(o.ipk, Math.abs(ia));
    o.Te += r.signals['M.Te'][k]; if (Rc) o.Pfe += r.signals['M.Pfe'][k];
    // potência de entrada: v_k medido no instante do fim do passo (fonte avaliada em t)
    o.pin += Vp * (Math.sin(ws * t) * ia + Math.sin(ws * t - 2 * Math.PI / 3) * ib + Math.sin(ws * t + 2 * Math.PI / 3) * ic);
    o.pcu += IM.Rs * (ia * ia + ib * ib + ic * ic); o.c++;
  }
  for (const k of ['Te', 'Pfe', 'pin', 'pcu']) o[k] /= o.c;
  return o;
}
/** Circuito equivalente por fase em regime (Rc ∥ jXm ∥ (Rr/s + jXlr), em série com Rs + jXls), tensão de fase em fase com a referência. */
function phasorIM(Rc, { wm = 151.8, Vll = 380, f = 50 } = {}) {
  const ws = 2 * Math.PI * f, s = (ws - IM.p * wm) / ws;
  const add = (x, y) => ({ a: x.a + y.a, b: x.b + y.b }), mul = (x, y) => ({ a: x.a * y.a - x.b * y.b, b: x.a * y.b + x.b * y.a });
  const inv = (x) => { const d = x.a * x.a + x.b * x.b; return { a: x.a / d, b: -x.b / d }; }, abs = (x) => Math.hypot(x.a, x.b);
  const Zr = { a: IM.Rr / s, b: ws * IM.Lr };
  const Y = add(add(Rc ? { a: 1 / Rc, b: 0 } : { a: 0, b: 0 }, inv({ a: 0, b: ws * IM.Lm })), inv(Zr));
  const Zg = inv(Y), Z = add({ a: IM.Rs, b: ws * IM.Ls }, Zg), V = { a: Vll / Math.sqrt(3), b: 0 };
  const I1 = mul(V, inv(Z)), Eg = mul(I1, Zg), I2 = mul(Eg, inv(Zr));
  return { ipk: Math.SQRT2 * abs(I1), Pfe: Rc ? 3 * abs(Eg) ** 2 / Rc : 0, Te: IM.p * 3 * abs(I2) ** 2 * IM.Rr / s / ws, Pag: 3 * abs(I2) ** 2 * IM.Rr / s, ws };
}

test('motor de indução com Rc: corrente, Pfe e torque em regime = circuito equivalente por fase (fasor) em 2 %', async () => {
  for (const Rc of [0, 400, 150]) {
    const o = await imRun(Rc), ref = phasorIM(Rc);
    assert.ok(rel(o.ipk, ref.ipk) < 0.02, `Rc=${Rc}: ipk ${o.ipk} vs ${ref.ipk}`);
    assert.ok(rel(o.Te, ref.Te) < 0.02, `Rc=${Rc}: Te ${o.Te} vs ${ref.Te}`);
    if (Rc) assert.ok(rel(o.Pfe, ref.Pfe) < 0.02, `Rc=${Rc}: Pfe ${o.Pfe} vs ${ref.Pfe}`);
    else assert.equal(o.r.signals['M.Pfe'], undefined);   // sem Rc não há sinal Pfe
  }
  // balanço de potência: P_entrada − P_cobre_estator − Pfe = potência no entreferro = Te ωs/p
  const o = await imRun(400), Pag = o.Te * (2 * Math.PI * 50) / IM.p;
  assert.ok(rel(o.pin - o.pcu - o.Pfe, Pag) < 0.01, `balanço: ${o.pin - o.pcu - o.Pfe} vs ${Pag}`);
  // Rc maior ⇒ menos perdas, corrente menor (monotonia)
  assert.ok((await imRun(150)).Pfe > o.Pfe);
});

test('motor de indução: Rc = 0 ou ausente é idêntico ao modelo anterior (sem sinal Pfe, mesma rede)', async () => {
  const a = await imRun(0, { tStop: 0.05 }), net = (c) => run(model([
    C('S', 'vsine3', { a: 'na', b: 'nb', c: 'nc', n: '0' }, { Vll: 380, f: 50, phase: 0 }),
    C('M', 'induction_motor', { a: 'na', b: 'nb', c: 'nc', shaft: 'sh' }, { ...IM, J: 1e6, B: 0, w0: 151.8, ...c })], { tStop: 0.05, dt: 2e-5, decimation: 1 }));
  const b = await net({ Rc: 0 }), c = await net({});
  assert.deepEqual(Array.from(b.signals['M.Te']), Array.from(c.signals['M.Te']));
  assert.deepEqual(Array.from(a.r.signals['M.Te']), Array.from(b.signals['M.Te']));
  assert.throws(() => createInductionMotor({ ...IM, Rc: -5 }), /Rc/);
});

test('PMSM com Rc: Pfe = Σ v_G²/Rc igual ao regime dq (i_s = i_m + e/Rc) e balanço de potência', async () => {
  const Rc = 60, Ld = 0.008, Lq = 0.016, Rs = 0.5, ph = 10;
  const { m, we, vd, vq, r } = await pmsmRun({ Ld, Lq, Rc, ph });
  const ref = dqSteady({ Rs, Ld, Lq, we, vd, vq, Rc });
  assert.ok(m.Pfe > 20 && rel(m.Pfe, ref.Pfe) < 0.02, `Pfe ${m.Pfe} vs ${ref.Pfe}`);
  assert.ok(rel(m.Te, ref.Te) < 0.02, `Te ${m.Te} vs ${ref.Te}`);
  assert.ok(rel(m.id, ref.ids) < 0.02 && rel(m.iq, ref.iqs) < 0.02, `terminal: id ${m.id} vs ${ref.ids}, iq ${m.iq} vs ${ref.iqs}`);   // corrente do terminal inclui a do ferro
  // balanço: P_terminal = P_cobre + Pfe + Te ωm
  const n = r.t.length, k0 = Math.floor(n * 0.8), ws = we, Vp = 173.2 * Math.sqrt(2 / 3);
  let pin = 0, pcu = 0, c = 0;
  for (let k = k0; k < n; k++) {
    const t = r.t[k], a = r.signals.Aa[k], b = r.signals.Ab[k], cc = r.signals.Ac[k];
    pin += Vp * (Math.sin(ws * t) * a + Math.sin(ws * t - 2 * Math.PI / 3) * b + Math.sin(ws * t + 2 * Math.PI / 3) * cc);
    pcu += Rs * (a * a + b * b + cc * cc); c++;
  }
  pin /= c; pcu /= c;
  assert.ok(rel(pin - pcu - m.Pfe, m.Te * (we / P)) < 0.02, `balanço ${pin - pcu - m.Pfe} vs ${m.Te * we / P}`);
});

/* ================================================================ 3. Transformador ideal ================================================================ */

test('network XF: v1 = n v2, i2 = −n i1, potência instantânea nula; também sem estados e com um capacitor no secundário', () => {
  const ratio = 3, V = 12;
  const mk = (extra = []) => createNetwork({ elements: [
    { id: 'V', kind: 'V', a: 'a', b: '0', input: 0 }, { id: 'T', kind: 'XF', a: 'a', b: '0', sa: 's', sb: '0', ratio },
    { id: 'R', kind: 'R', a: 's', b: '0', value: 6 }, ...extra], probes: [{ id: 'vs', type: 'v', a: 's', b: '0' }, { id: 'i1', type: 'i', element: 'T' }, { id: 'iR', type: 'i', element: 'R' }] });
  const net = mk(), st = net.stepper(1e-4), x = net.x0(), y = new Float64Array(net.ny);
  assert.equal(net.nx, 0);
  st.step(x, [V], [], y);
  const vs = y[net.outputIndex('vs')], i1 = y[net.outputIndex('i1')], iR = y[net.outputIndex('iR')];
  assert.ok(Math.abs(vs - V / ratio) < 1e-12 && Math.abs(iR - V / 18) < 1e-12);
  assert.ok(Math.abs(i1 - V / 54) < 1e-12);   // i1 = ratio·(i do secundário)... = V/(ratio² R)
  assert.ok(Math.abs(V * i1 - vs * iR) < 1e-12);   // v1 i1 + v2 i2 = 0 com i2 = −iR
  assert.throws(() => createNetwork({ elements: [{ id: 'T', kind: 'XF', a: 'a', b: '0', sa: 's', sb: '0', ratio: 0 }] }), /ratio/);
  // com capacitor no secundário e resistência de 9 Ω no primário (1 Ω refletido): Thévenin no secundário Vth = (V/n)·6/7, Rth = 6/7 Ω, τ = Rth·C
  const net2 = createNetwork({ elements: [
    { id: 'V', kind: 'V', a: 'v', b: '0', input: 0 }, { id: 'Rp', kind: 'R', a: 'v', b: 'a', value: 9 }, { id: 'T', kind: 'XF', a: 'a', b: '0', sa: 's', sb: '0', ratio },
    { id: 'R', kind: 'R', a: 's', b: '0', value: 6 }, { id: 'C', kind: 'C', a: 's', b: '0', value: 1e-3 }], probes: [{ id: 'vs', type: 'v', a: 's', b: '0' }] });
  const st2 = net2.stepper(1e-4), x2 = net2.x0(), y2 = new Float64Array(net2.ny), Vth = (V / ratio) * 6 / 7, tau = (6 / 7) * 1e-3;
  for (let k = 1; k <= 400; k++) {
    st2.step(x2, [V], [], y2);
    if (k === 5 || k === 400) assert.ok(Math.abs(y2[0] - Vth * (1 - Math.exp(-k * 1e-4 / tau))) < 1e-9, `k=${k}: ${y2[0]}`);
  }
});

const trafo = (params, R2, { tStop = 0.1, dt = 1e-5, Vpk = 100, f = 50, extra = [] } = {}) => model([
  C('Vs', 'vsine', { p: 'a', n: '0' }, { Vpk, f, phase: 90, offset: 0 }), C('AM', 'ammeter', { p: 'a', n: 'p1', i: 'i1' }),
  C('T', 'transformer', { p1: 'p1', p2: '0', s1: 's', s2: '0' }, params),
  C('RL', 'resistor', { p: 's', n: '0' }, { R: R2 }), C('V1', 'voltmeter', { p: 'p1', n: '0', v: 'v1' }), C('V2', 'voltmeter', { p: 's', n: '0', v: 'v2' }), ...extra], { tStop, dt });

test('transformador ideal (ll = 0): relação de tensões exata em qualquer carga, magnetização e balanço de potência', async () => {
  const lm = 1, Vpk = 100, f = 50;
  const loaded = await run(trafo({ lm, n1: 1, n2: 2 }, 1e3));
  const dev = Math.max(...Array.from(loaded.signals.V2, (v, k) => Math.abs(v - 2 * loaded.signals.V1[k])));
  assert.ok(dev < 1e-9 * Vpk, `|v2 − 2 v1| = ${dev}`);
  // corrente do primário: carga refletida (2·200/1000 = 0,4 A) em fase + magnetização Vpk/(ω lm) em quadratura (sem dispersão)
  const Im = Vpk / (2 * Math.PI * f * lm), tail = (a) => a.slice(-2000);
  assert.ok(rel(peak(tail(loaded.signals.AM)), Math.hypot(0.4, Im)) < 0.005, `i1 ${peak(tail(loaded.signals.AM))}`);
  const open = await run(trafo({ lm, n1: 1, n2: 2 }, 1e12));
  assert.ok(rel(peak(tail(open.signals.AM)), Im) < 0.005, `magnetização ${peak(tail(open.signals.AM))} vs ${Im}`);
  // potência: fonte = carga (sem perdas, a magnetização é reativa), média sobre 2 ciclos
  let pin = 0, pl = 0;
  for (let k = loaded.t.length - 4000; k < loaded.t.length; k++) { pin += loaded.signals.V1[k] * loaded.signals.AM[k]; pl += loaded.signals.V2[k] ** 2 / 1e3; }
  assert.ok(rel(pin, pl) < 0.002, `Pin ${pin / 4000} Pcarga ${pl / 4000}`);
  // sem magnetização (lm = 0): corrente do primário = carga refletida, exata
  const nolm = await run(trafo({ level: 'ideal', n1: 1, n2: 2 }, 100));
  const e2 = Math.max(...Array.from(nolm.signals.AM, (i, k) => Math.abs(i - 4 * nolm.signals.V1[k] / 100)));
  assert.ok(e2 < 1e-9, `|i1 − n² v1/R| = ${e2}`);
});

test('transformador: nível ideal ignora dispersões; equivalente mantém a dispersão física', async () => {
  const r = await run(trafo({level: 'ideal', n1: 1, n2: 2, ll1: 1e-4}, 10));
  assert.ok(Math.max(...r.signals.V2.map((v, i) => Math.abs(v - 2*r.signals.V1[i]))) < 1e-9);
  const leak = await run(trafo({level: 'equivalent', lm: 1, n1: 1, n2: 2, ll1: 1e-4, ll2: 4e-4}, 1e12));
  assert.ok(peak(leak.signals.V2.slice(-2000)) > 190);
  await assert.rejects(run(trafo({level: 'unknown'}, 10)), /nível/);
});

test('transformer3 ideal 1:1:2: tensões exatas, Σ n_k i_k = 0 sem magnetização e resistências série r_k', async () => {
  const mk = (extra = {}) => model([
    C('Vs', 'vsine', { p: 'a', n: '0' }, { Vpk: 50, f: 60, phase: 90, offset: 0 }), C('A1', 'ammeter', { p: 'a', n: 'w1a', i: 'i1' }),
    C('T', 'transformer3', { w1a: 'w1a', w1b: '0', w2a: 'w2a', w2b: '0', w3a: 'w3a', w3b: '0' }, { lm: 0, rpar: 0, n1: 1, n2: 1, n3: 2, ...extra }),
    C('L2', 'resistor', { p: 'l2', n: '0' }, { R: 100 }), C('A2', 'ammeter', { p: 'l2', n: 'w2a', i: 'i2' }),
    C('L3', 'resistor', { p: 'l3', n: '0' }, { R: 50 }), C('A3', 'ammeter', { p: 'l3', n: 'w3a', i: 'i3' }),
    C('V2', 'voltmeter', { p: 'l2', n: '0', v: 'v2' }), C('V3', 'voltmeter', { p: 'l3', n: '0', v: 'v3' }), C('V1', 'voltmeter', { p: 'w1a', n: '0', v: 'v1' })], { tStop: 0.05, dt: 1e-5 });
  const r = await run(mk());
  let dv = 0, di = 0;
  for (let k = 0; k < r.t.length; k++) {
    dv = Math.max(dv, Math.abs(r.signals.V2[k] - r.signals.V1[k]), Math.abs(r.signals.V3[k] - 2 * r.signals.V1[k]));
    di = Math.max(di, Math.abs(r.signals.A1[k] + r.signals.A2[k] + 2 * r.signals.A3[k]));   // ampères-espiras (correntes entrando nos enrolamentos)
  }
  assert.ok(dv < 1e-9 && di < 1e-9, `dv ${dv} di ${di}`);
  assert.ok(peak(r.signals.A3) > 0.5);
  // com r2 > 0 a relação deixa de ser exata de propósito (queda no enrolamento 2), mas o modelo continua válido
  const rr = await run(mk({ r2: 1 }));
  assert.ok(peak(rr.signals.V2) < peak(r.signals.V2) && peak(rr.signals.V2) > 0.9 * peak(r.signals.V2));
});

/* ================================================================ 4. Submodelos: bibliotecas aninhadas e funções com prefixo ================================================================ */

const SUB = (netlist, extra = {}) => ({ format: 'eevl-fastsim-model', version: 1, name: 'x', constants: {}, parameters: {}, states: {}, scripts: { init: '', functions: '', post: '' }, netlist: { components: netlist }, ...extra });
const PIN = (id, name, net) => C(id, 'port', { y: net }, { name, portKind: 'in' }), POUT = (id, name, net) => C(id, 'port', { u: net }, { name, portKind: 'out' });
const ctrlFn = (k, helper = false) => `function [y, S] = ctrl(u, t, S)\n  % ctrl: ganho ${k}\n  msg = 'ctrl';\n  y = ${helper ? 'twice(u)' : `${k}*u`};\nend\n${helper ? `function y = twice(u)\n  y = ${k}*u;\nend\n` : ''}`;
/** submodelo com um bloco de script que chama `ctrl` (definida em seu próprio `functions`) */
const scriptSub = (k, helper = false) => SUB([PIN('PI', 'u', 'a'), C('SC', 'script', { u1: 'a', y1: 'b' }, { fn: 'ctrl', nin: 1, nout: 1, Ts: 0, state: '' }), POUT('PO', 'y', 'b')], { scripts: { init: '', post: '', functions: ctrlFn(k, helper) } });

test('dois submodelos que definem `ctrl` (e o modelo raiz também) convivem: nomes ganham prefixo da chave, chamadas internas e `fn` dos blocos são reescritos', async () => {
  const m = model([
    C('K', 'constant', { y: 'c' }, { value: 1 }),
    C('A', 'sa', { u: 'c', y: 'ya' }), C('B', 'sb', { u: 'c', y: 'yb' }),
    C('R', 'script', { u1: 'c', y1: 'yr' }, { fn: 'ctrl', nin: 1, nout: 1, Ts: 0, state: '' }),
    C('PA', 'probe', { u: 'ya' }, { name: 'a' }), C('PB', 'probe', { u: 'yb' }, { name: 'b' }), C('PR', 'probe', { u: 'yr' }, { name: 'r' })], { tStop: 1e-3, dt: 1e-4 },
  { submodels: { sa: scriptSub(2, true), sb: scriptSub(3) }, scripts: { init: '', post: '', functions: ctrlFn(5) } });
  const chk = validateModel(m); assert.ok(chk.ok, chk.errors.join('; '));
  const fl = chk.flat, fns = functionNames(fl.scripts.functions);
  assert.deepEqual(fns.sort(), ['ctrl', 'sa__ctrl', 'sa__twice', 'sb__ctrl']);
  assert.deepEqual(fl.components.filter((c) => c.type === 'script').map((c) => [c.id, c.params.fn]).sort(), [['A/SC', 'sa__ctrl'], ['B/SC', 'sb__ctrl'], ['R', 'ctrl']]);
  assert.ok(/y = sa__twice\(u\)/.test(fl.scripts.functions));          // chamada interna reescrita
  assert.ok(/msg = 'ctrl';/.test(fl.scripts.functions) && /% ctrl: ganho 2/.test(fl.scripts.functions));   // string e comentário intactos
  const r = await run(m);
  assert.equal(last(r.signals.a), 2); assert.equal(last(r.signals.b), 3); assert.equal(last(r.signals.r), 5);
  // duas instâncias do mesmo submodelo compartilham a função (um só texto)
  const m2 = model([C('K', 'constant', { y: 'c' }, { value: 1 }), C('A', 'sa', { u: 'c', y: 'ya' }), C('A2', 'sa', { u: 'c', y: 'ya2' }), C('PA', 'probe', { u: 'ya' }, { name: 'a' }), C('PA2', 'probe', { u: 'ya2' }, { name: 'a2' })], { tStop: 1e-3, dt: 1e-4 }, { submodels: { sa: scriptSub(2) } });
  assert.equal(functionNames(flattenModel(m2).scripts.functions).length, 1);
  assert.equal(last((await run(m2)).signals.a2), 2);
});

test('renameFunctions: só identificadores (nem strings, comentários, campos, números nem prefixos de outros nomes)', () => {
  const src = "function [y] = ctrl(u)\n  % ctrl aqui\n  s = 'ctrl'; t = \"ctrl\";\n  y = ctrl2(u) + z.ctrl + @ctrl + ctrl(u);\n  w = [ctrl(1) 2];\nend\n";
  const out = renameFunctions(src, new Map([['ctrl', 'a__ctrl']]));
  assert.equal(out, "function [y] = a__ctrl(u)\n  % ctrl aqui\n  s = 'ctrl'; t = \"ctrl\";\n  y = ctrl2(u) + z.ctrl + @a__ctrl + a__ctrl(u);\n  w = [a__ctrl(1) 2];\nend\n");
  assert.equal(renameFunctions(src, new Map()), src);
  assert.equal(renameFunctions("x = 'abc", new Map([['x', 'y']])), "x = 'abc");   // erro léxico: texto inalterado
  assert.deepEqual(functionNames(out), ['a__ctrl']);
});

test('bibliotecas aninhadas: o tipo é buscado na biblioteca do próprio submodelo, depois na do pai e por fim na raiz', async () => {
  const gain = (K) => SUB([PIN('PI', 'u', 'a'), C('G', 'gain', { u: 'a', y: 'b' }, { K }), POUT('PO', 'y', 'b')]);
  const inst = (id, type, u, y) => C(id, type, { u, y });
  // raiz define leaf (K = 100); `outer` define o seu próprio leaf (K = 10) e o usa; `mid` define `deep`, que usa `leaf2` definido só em `mid`
  const outer = SUB([PIN('PI', 'u', 'a'), inst('L', 'leaf', 'a', 'b'), POUT('PO', 'y', 'b')], { submodels: { leaf: gain(10) } });
  const deep = SUB([PIN('PI', 'u', 'a'), inst('L', 'leaf2', 'a', 'b'), POUT('PO', 'y', 'b')]);
  const mid = SUB([PIN('PI', 'u', 'a'), inst('D', 'deep', 'a', 'b'), POUT('PO', 'y', 'b')], { submodels: { deep, leaf2: gain(7) } });
  const m = model([
    C('K', 'constant', { y: 'c' }, { value: 1 }), inst('O', 'outer', 'c', 'yo'), inst('M', 'mid', 'c', 'ym'), inst('Lr', 'leaf', 'c', 'yl'),
    C('P1', 'probe', { u: 'yo' }, { name: 'o' }), C('P2', 'probe', { u: 'ym' }, { name: 'm' }), C('P3', 'probe', { u: 'yl' }, { name: 'l' })], { tStop: 1e-3, dt: 1e-4 },
  { submodels: { leaf: gain(100), outer, mid } });
  const chk = validateModel(m); assert.ok(chk.ok, chk.errors.join('; '));
  assert.deepEqual(chk.flat.components.map((c) => c.id).filter((i) => i.includes('/')).sort(), ['Lr/G', 'M/D/L/G', 'O/L/G']);
  const r = await run(m);
  assert.equal(last(r.signals.o), 10);    // leaf do próprio `outer`, não o da raiz
  assert.equal(last(r.signals.m), 7);     // leaf2 do pai (`mid`), visto por `deep`
  assert.equal(last(r.signals.l), 100);   // raiz
  // o mesmo nome em escopos diferentes não é ciclo: a (raiz) contém um `a` próprio, folha
  const shadow = model([C('K', 'constant', { y: 'c' }, { value: 1 }), inst('X', 'a', 'c', 'y'), C('P', 'probe', { u: 'y' }, { name: 'y' })], { tStop: 1e-3, dt: 1e-4 },
    { submodels: { a: SUB([PIN('PI', 'u', 'a'), inst('I', 'a', 'a', 'b'), POUT('PO', 'y', 'b')], { submodels: { a: gain(4) } }) } });
  assert.equal(last((await run(shadow)).signals.y), 4);
});

test('ciclos entre submodelos (direto, indireto e via biblioteca aninhada) são erro com o caminho', () => {
  const inst = (type) => SUB([C('I', type, {})]);
  const direct = model([C('X', 'a', {})], {}, { submodels: { a: inst('a') } });
  assert.throws(() => flattenModel(direct), /ciclo: a > a/);
  const indirect = model([C('X', 'a', {})], {}, { submodels: { a: inst('b'), b: inst('c'), c: inst('a') } });
  assert.throws(() => flattenModel(indirect), /ciclo: a > b > c > a/);
  const nested = model([C('X', 'a', {})], {}, { submodels: { a: SUB([C('I', 'b', {})], { submodels: { b: SUB([C('J', 'a', {})]) } }) } });   // b (aninhado em a) instancia `a` da raiz
  assert.throws(() => flattenModel(nested), /ciclo: a > b > a/);
  assert.equal(validateModel(direct).ok, false);
});

test('reconcileModel é recursivo: instâncias de submodelos da biblioteca aninhada não são apagadas', () => {
  const base = createFastSimRegistry();
  const leaf = SUB([PIN('PI', 'u', 'a'), POUT('PO', 'y', 'a')]);
  const regOuter = createFastSimRegistry({ leaf });
  const d = regOuter.getType('sub.leaf');
  const doc = { format: 'eevl-editor-document', version: 4, domain: 'fastsim', components: [{ id: 'X1', type: 'sub.leaf', domainId: d.domainId, position: { x: 0, y: 0 }, rotation: 0, mirror: false, params: {} }], junctions: [], wires: [], meta: {}, counters: { component: {}, wire: 0, junction: 0 } };
  const outer = { ...SUB([]), diagram: fromJSON(doc, regOuter).toJSON(), submodels: { leaf } };
  const root = { ...SUB([]), diagram: fromJSON({ ...doc, components: [] }, base).toJSON(), submodels: { outer } };
  reconcileModel(root);
  assert.equal(root.submodels.outer.diagram.components.length, 1);   // `sub.leaf` existe na biblioteca de `outer`
  assert.ok(validateModel({ ...root, diagram: undefined, netlist: { components: [] } }).ok);
});

test('PMSM preditiva mantém correntes dq e torque da solução em regime', async () => {
  const Ld = 0.008, Lq = 0.016;
  const { m, we, vd, vq } = await pmsmRun({ Ld, Lq, physicalCoupling: 'predictive' });
  const ref = dqSteady({ Rs: 0.5, Ld, Lq, we, vd, vq });
  assert.ok(rel(m.id, ref.id) < 1e-3 && rel(m.iq, ref.iq) < 1e-3, `id ${m.id} vs ${ref.id}, iq ${m.iq} vs ${ref.iq}`);
  assert.ok(rel(m.Te, ref.Te) < 1e-3, `Te ${m.Te} vs ${ref.Te}`);
});
