// Máquina como referência (sem barra infinita, docs/SEP-RMS-ANATEM.md): duas máquinas de fem constante ligadas por uma rede com carga e falta.
// A conferência é um cálculo independente: oscilação clássica de duas máquinas, rede reduzida às fems (Kron) e RK4 próprios, só com os dados do circuito.
import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync, rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {resolveComponents} from '../assets/js/fastsim/runner.js';
import {solveRegionRms} from '../assets/js/fastsim/sep-rms.js';
import {normalizeRegion} from '../assets/js/editor/regions.js';
import {C, makeLoader} from './helpers/harness.mjs';

const dir = mkdtempSync(join(tmpdir(), 'eevl-rmsref-')), loader = makeLoader(dir);
test.after(() => rmSync(dir, {recursive: true, force: true}));
const PH = ['a', 'b', 'c'], abc = (net, s = '') => Object.fromEntries(PH.map((k) => [k + s, net + k]));
const model = (parts) => ({format: 'eevl-fastsim-model', version: 1, name: 't', netlist: {components: parts}});
const Sb = 10e6, V = 13800, Zb = V * V / Sb, W = 2 * Math.PI * 60;
const LINE = {lineModel: 'series', R1: 0.1, L1: 1.2e-3, R0: 0.3, L0: 3e-3}, JJ = [3000, 1500], PL = 3.2e6, QL = 6e5, RF = 1;
const MP = {Rs: 0.01, Ls: 8e-3, Ld: 8e-3, Lq: 8e-3, lambda: 23, p: 2, B: 0};
const parts = [C('G1', 'pmsm', {...abc('x'), shaft: 's1'}, {...MP, J: JJ[0], flowPm: -2e6, flowV: 13800}), C('G2', 'pmsm', {...abc('y'), shaft: 's2'}, {...MP, J: JJ[1], flowPm: -2e6}),
  C('L1', 'line', {...abc('x'), ...abc('m', '2')}, {...LINE, len: 10}), C('L2', 'line', {...abc('m'), ...abc('y', '2')}, {...LINE, len: 15}),
  C('CP', 'cpl_ac3', abc('m'), {pqmode: 'pq', P: PL, Q: QL, Imax: 1e5, Vmin: 100}), C('F', 'fault', abc('m'), {control: 'time', faultType: 'abcg', grounding: 'solid', Rf: RF, Rg: 0.01, t_on: 0.1, t_off: 0.22})];
parts[2] = C('L1', 'line', {...abc('x'), ...abc('m', '2')}, {...LINE, len: 10}); parts[3] = C('L2', 'line', {...abc('m'), ...abc('y', '2')}, {...LINE, len: 15});
const region = (rms) => normalizeRegion({id: 'SEP1', rect: {x: 0, y: 0, w: 800, h: 400}, members: parts.map((p) => p.id), Sbase: Sb, representation: 'positive', mode: 'rms', analysis: 'rms-dynamics', rms}).region;
const run = async (rms, opt = {}) => solveRegionRms(await resolveComponents(model(parts), {}, {loader}), region({tStop: 2, step: 0.001, ...rms}), opt);

test('sem barra infinita: a referência é pedida, e os pedidos inválidos dizem o motivo', async () => {
  const plain = await run({});
  assert.equal(plain.ok, false);
  assert.ok(plain.diagnostics.some((d) => /no-source|flow/.test(d.code)), JSON.stringify(plain.diagnostics));
  assert.ok((await run({reference: 'CP'})).diagnostics.some((d) => d.code === 'rms-reference'));
  assert.ok((await run({reference: 'G1', angleRef: 'XX'})).diagnostics.some((d) => d.code === 'rms-angle-ref'));
});

// ---- cálculo independente: fems constantes atrás de jXd, rede reduzida às duas fems, oscilação clássica por RK4 ----
const cx = (re, im = 0) => ({re, im}), add = (a, b) => cx(a.re + b.re, a.im + b.im), sub = (a, b) => cx(a.re - b.re, a.im - b.im), mul = (a, b) => cx(a.re * b.re - a.im * b.im, a.re * b.im + a.im * b.re);
const inv = (a) => { const d = a.re * a.re + a.im * a.im; return cx(a.re / d, -a.im / d); };
function independent(emf, delta0, Pm, tEnd, h, mPu) {
  const xd = W * MP.Ld / Zb, zl = (len) => cx(len * LINE.R1 / Zb, len * W * LINE.L1 / Zb), H = JJ.map((J) => 0.5 * J * (W / MP.p) ** 2 / Sb);
  const yLoad = (Vm) => cx(PL / Sb / (Vm * Vm), -QL / Sb / (Vm * Vm));
  // nós: 0 e1, 1 x, 2 m, 3 y, 4 e2
  const link = (Y, i, j, z) => { const g = inv(z); Y[i][i] = add(Y[i][i], g); Y[j][j] = add(Y[j][j], g); Y[i][j] = sub(Y[i][j], g); Y[j][i] = sub(Y[j][i], g); };
  const reduced = (fault) => {
    const Y = Array.from({length: 5}, () => Array.from({length: 5}, () => cx(0)));
    link(Y, 0, 1, cx(0, xd)); link(Y, 1, 2, zl(10)); link(Y, 2, 3, zl(15)); link(Y, 3, 4, cx(0, xd));
    Y[2][2] = add(Y[2][2], yLoad(mPu)); if (fault) Y[2][2] = add(Y[2][2], cx(Zb / RF));
    const keep = [0, 4], drop = [1, 2, 3], M = drop.map((i) => [...drop.map((j) => Y[i][j]), ...keep.map((j) => Y[i][j])]);
    for (let k = 0; k < 3; k++) { const p = inv(M[k][k]); M[k] = M[k].map((v) => mul(v, p)); for (let i = 0; i < 3; i++) if (i !== k) { const f = M[i][k]; M[i] = M[i].map((v, j) => sub(v, mul(f, M[k][j]))); } }
    return keep.map((i, a) => keep.map((j, b) => { let v = Y[i][j]; for (let k = 0; k < 3; k++) v = sub(v, mul(Y[i][drop[k]], M[k][3 + b])); return v; }));
  };
  const Yn = reduced(false), Yf = reduced(true);
  const power = (Yr, th) => { const e = th.map((t, k) => cx(emf[k] * Math.cos(t), emf[k] * Math.sin(t))); return [0, 1].map((a) => { let I = cx(0); for (let b = 0; b < 2; b++) I = add(I, mul(Yr[a][b], e[b])); const S = mul(e[a], cx(I.re, -I.im)); return S.re; }); };
  const deriv = (t, x) => { const Pe = power(t >= 0.1 && t < 0.22 ? Yf : Yn, [x[0], x[1]]); return [W * x[2], W * x[3], (Pm[0] / Sb - Pe[0]) / (2 * H[0]), (Pm[1] / Sb - Pe[1]) / (2 * H[1])]; };
  let x = [delta0[0], delta0[1], 0, 0], t = 0; const out = [{t, x: x.slice()}];
  const at = (t0, v, d, k) => v.map((q, i) => q + d[i] * k);
  for (let n = 0; n < Math.round(tEnd / h); n++) {
    const a = deriv(t, x), b = deriv(t + h / 2, at(0, x, a, h / 2)), c2 = deriv(t + h / 2, at(0, x, b, h / 2)), d = deriv(t + h, at(0, x, c2, h));
    x = x.map((q, i) => q + h / 6 * (a[i] + 2 * b[i] + 2 * c2[i] + d[i])); t += h; out.push({t, x: x.slice()});
  }
  return {out, equilibrium: power(Yn, [delta0[0], delta0[1]]), H};
}

test('dinâmica: ângulo relativo, velocidades e partida coincidem com a oscilação clássica de duas máquinas (RK4 independente)', async () => {
  const r = await run({reference: 'G1', angleRef: 'coi', method: 'ode45', maxStep: 0.002, relTol: 1e-9, absTol: 1e-11, tStop: 2});
  assert.ok(r.ok, JSON.stringify(r.diagnostics));
  const s = r.signals, emf = [s['G1.Efd'][0], s['G2.Efd'][0]], d0 = [s['G1.delta'][0], s['G2.delta'][0]], Pm = [s['G1.Pm'][0], s['G2.Pm'][0]], mPu = s['L1.a2.V'][0] / V;
  const ref = independent(emf, d0, Pm, 2, 1e-4, mPu), pu = (k) => ref.equilibrium[k] * Sb;
  for (const k of [0, 1]) assert.ok(Math.abs(pu(k) - Pm[k]) < 1e-3 * Math.abs(Pm[k]), `a partida é o equilíbrio do circuito (máquina ${k + 1}): ${pu(k)} × ${Pm[k]}`);
  const interp = (t) => { const i = Math.min(ref.out.length - 2, Math.floor(t / 1e-4 + 1e-9)), a = ref.out[i], b = ref.out[i + 1], f = (t - a.t) / 1e-4; return a.x.map((q, k) => q + f * (b.x[k] - q)); };
  let worstAngle = 0, worstSpeed = 0, swing = 0, peak = 0;
  r.time.forEach((t, k) => {
    const x = interp(t), dEngine = s['G1.delta'][k] - s['G2.delta'][k];
    worstAngle = Math.max(worstAngle, Math.abs(dEngine - (x[0] - x[1]))); worstSpeed = Math.max(worstSpeed, Math.abs(s['G1.speed'][k] - x[2]), Math.abs(s['G2.speed'][k] - x[3])); peak = Math.max(peak, Math.abs(x[2]), Math.abs(x[3]));
    swing = Math.max(swing, Math.abs(dEngine - (d0[0] - d0[1])));
  });
  assert.ok(swing > 0.05, `a falta de fato move os ângulos (${swing} rad)`);
  assert.ok(worstAngle < 1.7e-4, `ângulo relativo: diferença máxima ${(worstAngle * 180 / Math.PI).toFixed(4)}°`);
  assert.ok(worstSpeed < 1e-3 * peak, `velocidades: diferença máxima ${worstSpeed} para pico ${peak}`);
  // com a referência 'coi' os ângulos de saída somam zero ponderados pela inércia; com uma máquina, o ângulo dela é zero
  r.time.forEach((t, k) => assert.ok(Math.abs(ref.H[0] * s['G1.delta'][k] + ref.H[1] * s['G2.delta'][k]) < 1e-9, 'COI'));
  const g2 = await run({reference: 'G1', angleRef: 'G2', tStop: 0.5});
  assert.ok(g2.signals['G2.delta'].every((v) => v === 0) && g2.signals['G1.delta'].some((v) => v !== 0));
});

test('qualquer máquina pode ser a referência: a partida é de equilíbrio nos dois casos e a falta oscila a diferença de ângulo', async () => {
  for (const reference of ['G1', 'G2']) {
    const r = await run({reference, angleRef: 'coi', tStop: 1.5});
    assert.ok(r.ok, JSON.stringify(r.diagnostics));
    r.time.forEach((t, k) => { if (t < 0.0999) for (const q of ['G1.speed', 'G2.speed', 'G1.Pe', 'G2.Pe']) assert.ok(Math.abs(r.signals[q][k] - r.signals[q][0]) < 1e-6 * (1 + Math.abs(r.signals[q][0])), `${reference}: ${q} plano em ${t}`); });
    const rel = r.signals['G1.delta'].map((v, k) => v - r.signals['G2.delta'][k]);
    assert.ok(Math.max(...rel) - Math.min(...rel) > 0.05, `${reference}: a falta move a diferença de ângulo`);
  }
});
