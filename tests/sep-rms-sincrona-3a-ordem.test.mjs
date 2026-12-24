// Máquina síncrona de campo na RMS: modelo de 3ª ordem (docs/SEP-RMS-ANATEM.md §8) com a queda de fluxo −(Xd − X′d)·Id e o Xq no eixo q, contra o clássico.
// Conferência independente: um degrau de potência mecânica numa máquina ligada a uma rede de Thévenin, integrado por RK4 com as equações do eixo d e q resolvidas à mão
// (sem usar o motor de rede): Z·I + j·k·e^{jδ}·Iq = e^{jδ}·E′q − Vinf, k = Xq − X′d, Iq = Re(I·e^{−jδ}), Idm = −Im(I·e^{−jδ}).
import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync, rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {resolveComponents} from '../assets/js/fastsim/runner.js';
import {solveRegionRms} from '../assets/js/fastsim/sep-rms.js';
import {normalizeRegion} from '../assets/js/editor/regions.js';
import {C, makeLoader} from './helpers/harness.mjs';

const dir = mkdtempSync(join(tmpdir(), 'eevl-sync3-')), loader = makeLoader(dir);
test.after(() => rmSync(dir, {recursive: true, force: true}));
const PH = ['a', 'b', 'c'], abc = (net, s = '') => Object.fromEntries(PH.map((k) => [k + s, net + k]));
const W = 2 * Math.PI * 60, Sb = 10e6, Vn = 13800, GRID = {Vn, Scc: 300e6, xr: 8}, LINE = {lineModel: 'series', R1: 0.1, L1: 1.2e-3, R0: 0.3, L0: 3e-3, len: 8};
const MP = {Rs: 0.01, Ls: 0.012, Ld: 0.012, Lq: 0.010, Maf: 0.08, Rf: 4, Lf: 1, p: 2, J: 3000, B: 0, flowPm: -3e6, flowExc: 'voltage', flowV: Vn};
const list = [C('EQ', 'equivalent_grid', {...abc('g'), n: '0'}, GRID), C('L1', 'line', {...abc('g'), ...abc('x', '2')}, LINE), C('G', 'wfsm', {...abc('x'), shaft: 'sh', f: 'f1', fn: '0'}, MP)];
const model = {format: 'eevl-fastsim-model', version: 1, name: 't', netlist: {components: list}};
const region = (rms) => normalizeRegion({id: 'SEP1', rect: {x: 0, y: 0, w: 800, h: 400}, members: list.map((p) => p.id), Sbase: Sb, representation: 'positive', mode: 'rms', analysis: 'rms-dynamics', rms}).region;
const run = async (syncModel, pm1, tStop = 4) => solveRegionRms(await resolveComponents(model, {}, {loader}), region({tStop, step: 0.005, method: 'ode45', syncModel}), {events: [{time: 0.5, type: 'mechanicalPower', id: 'G', value: pm1}], maxStep: 0.002, relTol: 1e-9, absTol: 1e-11});

// ---- cálculo independente (SI, fase, valores eficazes) ------------------------------------------------------------------------------------------------------------
const cx = (re, im = 0) => ({re, im}), add = (a, b) => cx(a.re + b.re, a.im + b.im), mul = (a, b) => cx(a.re * b.re - a.im * b.im, a.re * b.im + a.im * b.re), cj = (a) => cx(a.re, -a.im);
const ej = (t) => cx(Math.cos(t), Math.sin(t)), abs = (a) => Math.hypot(a.re, a.im), arg = (a) => Math.atan2(a.im, a.re);
const Zg = Vn ** 2 / GRID.Scc, th = Math.atan(GRID.xr), Zth = cx(Zg * Math.cos(th) + LINE.len * LINE.R1, Zg * Math.sin(th) + LINE.len * W * LINE.L1), Vinf = cx(Vn / Math.sqrt(3));
const Xd = W * MP.Ld, Xq = W * MP.Lq, Xdp = W * (MP.Ld - 1.5 * MP.Maf ** 2 / MP.Lf), Tdo = MP.Lf / MP.Rf, wm = W / MP.p, Jm = MP.J;
function network(delta, Epq, k) {   // corrente, potência elétrica (trifásica), tensão e Idm para (δ, E′q) com k = Xq − X′d
  const Z = add(Zth, cx(0, Xdp)), c = Math.cos(delta), s = Math.sin(delta), E = ej(delta), rhs = add(mul(E, cx(Epq)), cx(-Vinf.re, -Vinf.im));
  const A = [[Z.re - k * s * c, -Z.im - k * s * s], [Z.im + k * c * c, Z.re + k * c * s]], det = A[0][0] * A[1][1] - A[0][1] * A[1][0];
  const a = (rhs.re * A[1][1] - A[0][1] * rhs.im) / det, b = (A[0][0] * rhs.im - A[1][0] * rhs.re) / det, I = cx(a, b), Iq = a * c + b * s;
  const EF = add(mul(E, cx(Epq)), mul(cx(0, -k * Iq), E)), Ir = mul(I, ej(-delta));
  return {I, Pe: 3 * mul(EF, cj(I)).re, Vt: abs(add(Vinf, mul(Zth, I))), Idm: -Ir.im};
}
function equilibrium(P0, Vt0) {   // (I) tal que |V| = Vt0 e P = P0, depois E_Q, δ, E′q, Efd
  let I = cx(P0 / (3 * Vt0 / Math.sqrt(3)), 0);
  const f = (i) => { const V = add(Vinf, mul(Zth, i)); return [abs(V) - Vt0 / Math.sqrt(3), 3 * mul(V, cj(i)).re - P0]; };
  for (let it = 0; it < 50; it++) {
    const f0 = f(I), h = 1e-6 * Math.max(1, abs(I)), fa = f(cx(I.re + h, I.im)), fb = f(cx(I.re, I.im + h));
    const J = [[(fa[0] - f0[0]) / h, (fb[0] - f0[0]) / h], [(fa[1] - f0[1]) / h, (fb[1] - f0[1]) / h]], d = J[0][0] * J[1][1] - J[0][1] * J[1][0];
    I = cx(I.re - (f0[0] * J[1][1] - J[0][1] * f0[1]) / d, I.im - (J[0][0] * f0[1] - J[1][0] * f0[0]) / d);
  }
  const V = add(Vinf, mul(Zth, I)), EQ = add(V, mul(cx(0, Xq), I)), delta = arg(EQ), Idm = -mul(I, ej(-delta)).im, Epq = abs(EQ) - (Xq - Xdp) * Idm;
  return {delta, Epq, Efd: Epq + (Xd - Xdp) * Idm, Idm};
}
function integrate(P0, Vt0, Pm1, t1, tEnd, h, k) {
  const q = equilibrium(P0, Vt0), Pm = (t) => (t >= t1 ? Pm1 : P0);
  let x = [q.delta, 0, q.Epq];
  const out = [];
  const f = (t, x) => {
    const n = network(x[0], x[2], k);
    return [W * x[1], (Pm(t) - n.Pe) / (Jm * wm * wm), (q.Efd - x[2] - (Xd - Xdp) * n.Idm) / Tdo];
  };
  for (let t = 0; t <= tEnd + 1e-12; t += h) {
    const n = network(x[0], x[2], k); out.push({t, delta: x[0], Pe: n.Pe, Vt: n.Vt, Epq: x[2], Idm: n.Idm});
    const k1 = f(t, x), k2 = f(t + h / 2, x.map((v, i) => v + h / 2 * k1[i])), k3 = f(t + h / 2, x.map((v, i) => v + h / 2 * k2[i])), k4 = f(t + h, x.map((v, i) => v + h * k3[i]));
    x = x.map((v, i) => v + h / 6 * (k1[i] + 2 * k2[i] + 2 * k3[i] + k4[i]));
  }
  return {out, q};
}
const at = (out, t, h) => { const i = Math.min(out.length - 2, Math.floor(t / h + 1e-9)), a = out[i], b = out[i + 1], f = (t - a.t) / h; return Object.fromEntries(['delta', 'Pe', 'Vt', 'Epq', 'Idm'].map((k) => [k, a[k] + f * (b[k] - a[k])])); };

test('3ª ordem com saliência: a oscilação após o degrau de potência mecânica coincide com o RK4 independente (δ, Pe, Vt, E′q)', async () => {
  const r = await run('transient', 0.6);
  assert.ok(r.ok, JSON.stringify(r.diagnostics));
  const P0 = r.signals['G.Pm'][0], Vt0 = r.signals['G.Vt'][0], Pm1 = r.signals['G.Pm'].at(-1), h = 1e-4;
  const {out, q} = integrate(P0, Vt0, Pm1, 0.5, 4, h, Xq - Xdp);
  assert.ok(Xq > Xdp, 'o caso exercita Xq ≠ X′d');
  const d0 = r.signals['G.delta'][0];
  let worstD = 0, worstP = 0, worstV = 0, swing = 0, flux = 0;
  r.time.forEach((t, i) => {
    const s = at(out, t, h);
    worstD = Math.max(worstD, Math.abs((r.signals['G.delta'][i] - d0) - (s.delta - q.delta)));
    worstP = Math.max(worstP, Math.abs(r.signals['G.Pe'][i] - s.Pe) / Pm1); worstV = Math.max(worstV, Math.abs(r.signals['G.Vt'][i] - s.Vt * Math.sqrt(3)) / Vt0);
    swing = Math.max(swing, Math.abs(s.delta - q.delta)); flux = Math.max(flux, Math.abs(s.Epq - q.Epq) / q.Epq);
  });
  assert.ok(swing > 0.1, `a oscilação é grande (${swing} rad)`);
  assert.ok(flux > 0.005, `o fluxo E′q varia (${flux}): a queda de fluxo está em jogo`);
  assert.ok(worstD < 2e-4, `δ: pior diferença ${worstD} rad sobre oscilação de ${swing}`);
  assert.ok(worstP < 1e-4, `Pe: ${worstP}`); assert.ok(worstV < 1e-5, `Vt: ${worstV}`);
  assert.ok(Math.abs(r.signals['G.Efd'][0] - r.signals['G.Efd'].at(-1)) < 1e-12, 'sem AVR a Efd fica no valor de partida');
});

test('o clássico (syncModel: classic) mantém o fluxo constante e difere do 3ª ordem na mesma oscilação', async () => {
  const [tr, cl] = [await run('transient', 0.6), await run('classic', 0.6)];
  assert.ok(tr.ok && cl.ok, JSON.stringify([tr.diagnostics, cl.diagnostics]));
  const dTr = Math.max(...tr.signals['G.delta']) - tr.signals['G.delta'][0], dCl = Math.max(...cl.signals['G.delta']) - cl.signals['G.delta'][0];
  assert.ok(Math.abs(dTr - dCl) > 0.01, `excursões ${dTr} × ${dCl}`);
  // o clássico: emf constante atrás de X′d, comparado com o mesmo RK4 sem a dinâmica de fluxo e sem Xq (k = 0)
  const P0 = cl.signals['G.Pm'][0], Vt0 = cl.signals['G.Vt'][0], Pm1 = cl.signals['G.Pm'].at(-1), h = 1e-4;
  const E = equilibrium(P0, Vt0);
  const {out} = integrateClassic(P0, Vt0, Pm1, h);
  let worst = 0;
  cl.time.forEach((t, i) => { const s = at(out, t, h); worst = Math.max(worst, Math.abs(cl.signals['G.Pe'][i] - s.Pe) / Pm1); });
  assert.ok(E.Epq > 0 && worst < 2e-4, `Pe clássico vs RK4 independente: ${worst}`);
});

function integrateClassic(P0, Vt0, Pm1, h) {   // emf constante E atrás de X′d (sem saliência)
  const Z = add(Zth, cx(0, Xdp));
  // equilíbrio: |E| e δ tais que a potência é P0 e |Vt| = Vt0 — mesma Newton, com a corrente do circuito série
  let I = cx(P0 / (3 * Vt0 / Math.sqrt(3)), 0);
  const f = (i) => { const V = add(Vinf, mul(Zth, i)); return [abs(V) - Vt0 / Math.sqrt(3), 3 * mul(V, cj(i)).re - P0]; };
  for (let it = 0; it < 50; it++) {
    const f0 = f(I), e = 1e-6 * Math.max(1, abs(I)), fa = f(cx(I.re + e, I.im)), fb = f(cx(I.re, I.im + e)), J = [[(fa[0] - f0[0]) / e, (fb[0] - f0[0]) / e], [(fa[1] - f0[1]) / e, (fb[1] - f0[1]) / e]], d = J[0][0] * J[1][1] - J[0][1] * J[1][0];
    I = cx(I.re - (f0[0] * J[1][1] - J[0][1] * f0[1]) / d, I.im - (J[0][0] * f0[1] - J[1][0] * f0[0]) / d);
  }
  const E0 = add(add(Vinf, mul(Zth, I)), mul(cx(0, Xdp), I)), Em = abs(E0), d0 = arg(E0), out = [];
  let x = [d0, 0];
  const net = (d) => { const E = mul(cx(Em), ej(d)), Ic = mul(add(E, cx(-Vinf.re, -Vinf.im)), cx(Z.re / (Z.re ** 2 + Z.im ** 2), -Z.im / (Z.re ** 2 + Z.im ** 2))); return 3 * mul(E, cj(Ic)).re; };
  const Pm = (t) => (t >= 0.5 ? Pm1 : P0), g = (t, y) => [W * y[1], (Pm(t) - net(y[0])) / (Jm * wm * wm)];
  for (let t = 0; t <= 4 + 1e-12; t += h) {
    out.push({t, delta: x[0], Pe: net(x[0]), Vt: 0, Epq: Em, Idm: 0});
    const k1 = g(t, x), k2 = g(t + h / 2, x.map((v, i) => v + h / 2 * k1[i])), k3 = g(t + h / 2, x.map((v, i) => v + h / 2 * k2[i])), k4 = g(t + h, x.map((v, i) => v + h * k3[i]));
    x = x.map((v, i) => v + h / 6 * (k1[i] + 2 * k2[i] + 2 * k3[i] + k4[i]));
  }
  return {out};
}
