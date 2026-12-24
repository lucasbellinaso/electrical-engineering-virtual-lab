// Fonte shunt comandada na RMS (docs/SEP-RMS-INVERTER.md): corrente com admitância em paralelo ou fem com impedância em série, comandada por blocos do FastSim fora da região.
// Conferência independente: máquina de fem constante contra a rede, linhas e a fonte; Norton resolvido a cada passo e oscilação clássica por RK4, escritos no teste.
import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync, rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {resolveComponents} from '../assets/js/fastsim/runner.js';
import {solveRegionRms} from '../assets/js/fastsim/sep-rms.js';
import {normalizeRegion} from '../assets/js/editor/regions.js';
import {C, makeLoader} from './helpers/harness.mjs';

const dir = mkdtempSync(join(tmpdir(), 'eevl-rmsinv-')), loader = makeLoader(dir);
test.after(() => rmSync(dir, {recursive: true, force: true}));
const PH = ['a', 'b', 'c'], abc = (net, s = '') => Object.fromEntries(PH.map((k) => [k + s, net + k]));
const model = (parts) => ({format: 'eevl-fastsim-model', version: 1, name: 't', netlist: {components: parts}});
const Sb = 10e6, V = 13800, Zb = V * V / Sb, W = 2 * Math.PI * 60;
const GRID = {Vn: V, Scc: 300e6, xr: 8}, LINE = {lineModel: 'series', R1: 0.1, L1: 1.2e-3, R0: 0.3, L0: 3e-3}, L1 = 8, L2 = 5;
const MP = {Rs: 0.01, Ls: 8e-3, Ld: 8e-3, Lq: 8e-3, lambda: 23, p: 2, B: 20, J: 800, flowPm: -1.8e6};
const NET = [C('EQ', 'equivalent_grid', {...abc('g'), n: '0'}, GRID), C('L1', 'line', {...abc('g'), ...abc('m', '2')}, {...LINE, len: L1}), C('G', 'pmsm', {...abc('x'), shaft: 'sh'}, MP),
  C('L2', 'line', {...abc('x'), ...abc('m', '2')}, {...LINE, len: L2})];
const BUS = 'L1.a2';
const run = async (blocks, inv, rms = {}) => {
  const list = [...NET, ...blocks], region = normalizeRegion({id: 'SEP1', rect: {x: 0, y: 0, w: 800, h: 400}, members: list.map((p) => p.id), Sbase: Sb, representation: 'positive', mode: 'rms', analysis: 'rms-dynamics', rms: {tStop: 2, step: 0.005, ...rms}}).region;
  return solveRegionRms(await resolveComponents(model(list), {}, {loader}), region, {inverters: [{id: 'INV1', bus: BUS, ...inv}]});
};
const K = (id, y, value) => C(id, 'constant', {y}, {value}), STEP = (id, y, before, after, t0) => C(id, 'step', {y}, {t0, before, after});
/** Valores de partida que o fluxo exige de cada comando: a verificação da partida aponta um comando por vez, então se corrige um e roda de novo. */
const calibrate = async (nets, inv) => {
  const v = Object.fromEntries(nets.map((n) => [n, 0]));
  for (let i = 0; i <= nets.length; i++) {
    const r = await run(nets.map((n, k) => K(`K${k}`, `INV1_${n}`, v[n])), inv), d = r.diagnostics.find((q) => q.code === 'rms-control-init-command');
    if (!d) return v;
    v[d.component.split('.')[1]] = d.expected;
  }
  throw new Error('a partida não fechou');
};

// ---- cálculo independente --------------------------------------------------------------------------------------------------------------------------------------
const cx = (re, im = 0) => ({re, im}), add = (a, b) => cx(a.re + b.re, a.im + b.im), sub = (a, b) => cx(a.re - b.re, a.im - b.im), mul = (a, b) => cx(a.re * b.re - a.im * b.im, a.re * b.im + a.im * b.re);
const inv = (a) => { const d = a.re * a.re + a.im * a.im; return cx(a.re / d, -a.im / d); }, cj = (a) => cx(a.re, -a.im);
function solve3(A, b) {   // eliminação de Gauss complexa 3×3
  const M = A.map((row, i) => [...row, b[i]]);
  for (let k = 0; k < 3; k++) { const p = inv(M[k][k]); M[k] = M[k].map((v) => mul(v, p)); for (let i = 0; i < 3; i++) if (i !== k) { const f = M[i][k]; M[i] = M[i].map((v, j) => sub(v, mul(f, M[k][j]))); } }
  return M.map((row) => row[3]);
}
/** Rede: nós g (fem da rede por Norton), m (fonte), x (máquina por Norton). Fonte Norton Is com admitância y no nó m. Devolve a tensão dos nós para as fems Eg e Em. */
function network(Em, Is, y) {
  const zg = (() => { const z = V * V / GRID.Scc / Math.sqrt(1 + GRID.xr ** 2); return cx(z / Zb, z * GRID.xr / Zb); })(), zl = (len) => cx(len * LINE.R1 / Zb, len * W * LINE.L1 / Zb), jxd = cx(0, W * MP.Ld / Zb);
  const yg = inv(zg), ym = inv(jxd), y1 = inv(zl(L1)), y2 = inv(zl(L2));
  const A = [[add(yg, y1), sub(cx(0), y1), cx(0)], [sub(cx(0), y1), add(add(y1, y2), y), sub(cx(0), y2)], [cx(0), sub(cx(0), y2), add(ym, y2)]];
  const Vn = solve3(A, [yg, Is, mul(Em, ym)]);   // Eg = 1∠0
  return {Vn, Pe: mul(Em, cj(mul(sub(Em, Vn[2]), ym))).re};
}
/** Oscilação clássica da máquina com o comando da fonte `cmd(t)` (corrente Norton em pu, rede): RK4 de passo h. */
function independent(E0, d0, Pm, y, cmd, tEnd, h) {
  const H = 0.5 * MP.J * (W / MP.p) ** 2 / Sb, D = MP.B * (W / MP.p) ** 2 / Sb;
  const f = (t, x) => { const Em = cx(E0 * Math.cos(x[0]), E0 * Math.sin(x[0])), {Pe} = network(Em, cmd(t), y); return [W * x[1], (Pm / Sb - Pe - D * x[1]) / (2 * H)]; };
  let x = [d0, 0], t = 0; const out = [{t, x: x.slice()}];
  for (let n = 0; n < Math.round(tEnd / h); n++) {
    const a = f(t, x), b = f(t + h / 2, x.map((q, i) => q + h / 2 * a[i])), c = f(t + h / 2, x.map((q, i) => q + h / 2 * b[i])), d = f(t + h, x.map((q, i) => q + h * c[i]));
    x = x.map((q, i) => q + h / 6 * (a[i] + 2 * b[i] + 2 * c[i] + d[i])); t += h; out.push({t, x: x.slice()});
  }
  return out;
}

test('sem controle a fonte mantém a injeção do fluxo de partida: P, Q e a tensão ficam planos', async () => {
  const r = await run([], {kind: 'current', P: 1.5e6, Q: 0.3e6});
  assert.ok(r.ok, JSON.stringify(r.diagnostics));
  r.time.forEach((t, k) => { assert.ok(Math.abs(r.signals['INV1.P'][k] - 1.5e6) < 1, 'P'); assert.ok(Math.abs(r.signals['INV1.Q'][k] - 0.3e6) < 1, 'Q'); assert.ok(Math.abs(r.signals['INV1.vmag'][k] - r.signals['INV1.vmag'][0]) < 1e-9, 'V'); });
});

test('comando em corrente (referencial da rede): a resposta ao degrau coincide com a oscilação clássica por RK4 independente', async () => {
  const cfg = {kind: 'current', P: 1.5e6, Q: 0.3e6}, step = {re: 0.05, im: -0.04}, t0 = 0.3;
  const {ire: re0, iim: im0} = await calibrate(['ire', 'iim'], cfg);
  const r = await run([STEP('KR', 'INV1_ire', re0, re0 + step.re, t0), STEP('KI', 'INV1_iim', im0, im0 + step.im, t0)], cfg, {method: 'ode45', maxStep: 0.002, relTol: 1e-9, absTol: 1e-11});
  assert.ok(r.ok, JSON.stringify(r.diagnostics));
  const s = r.signals, y = cx(0), cmd = (t) => cx(re0 + (t >= t0 ? step.re : 0), im0 + (t >= t0 ? step.im : 0));
  // a partida: tensão da barra, injeção e equilíbrio da máquina batem com o circuito resolvido de forma independente
  const E0 = s['G.Efd'][0], d0 = s['G.delta'][0], Pm = s['G.Pm'][0];
  const at0 = network(cx(E0 * Math.cos(d0), E0 * Math.sin(d0)), cmd(0), y);
  assert.ok(Math.abs(Math.hypot(at0.Vn[1].re, at0.Vn[1].im) - s['INV1.vmag'][0]) < 1e-6, `tensão da barra na partida ${Math.hypot(at0.Vn[1].re, at0.Vn[1].im)} × ${s['INV1.vmag'][0]}`);
  assert.ok(Math.abs(at0.Pe * Sb - Pm) < 1e-3 * Math.abs(Pm), `equilíbrio da máquina: ${at0.Pe * Sb} × ${Pm}`);
  assert.ok(Math.abs(mul(at0.Vn[1], cj(cmd(0))).re * Sb - 1.5e6) < 1e3, 'a injeção de partida é a do fluxo (1,5 MW)');
  const ref = independent(E0, d0, Pm, y, cmd, 2, 1e-4), at = (t) => { const i = Math.min(ref.length - 2, Math.floor(t / 1e-4 + 1e-9)), a = ref[i], b = ref[i + 1], f = (t - a.t) / 1e-4; return a.x.map((q, j) => q + f * (b.x[j] - q)); };
  let worstAngle = 0, worstV = 0, swing = 0;
  r.time.forEach((t, k) => {
    const x = at(t), Em = cx(E0 * Math.cos(x[0]), E0 * Math.sin(x[0])), Vm = network(Em, cmd(t), y).Vn[1];
    worstAngle = Math.max(worstAngle, Math.abs(s['G.delta'][k] - x[0])); swing = Math.max(swing, Math.abs(x[0] - d0));
    // a tensão do instante do degrau tem dois valores (antes/depois): compara só fora dos instantes de evento
    if (Math.abs(t - t0) > 1e-9) worstV = Math.max(worstV, Math.hypot(s['INV1.vre'][k] - Vm.re, s['INV1.vim'][k] - Vm.im));
  });
  assert.ok(swing > 0.01, `o degrau move a máquina (${swing} rad)`);
  assert.ok(worstAngle < 2e-4, `ângulo da máquina: diferença máxima ${(worstAngle * 180 / Math.PI).toFixed(4)}° para oscilação de ${(swing * 180 / Math.PI).toFixed(2)}°`);
  assert.ok(worstV < 2e-4, `fasor da tensão da barra: diferença máxima ${worstV} pu`);
});

test('comando em corrente no eixo da tensão (Ip, Iq): P = |V|·Ip e Q = |V|·Iq depois do degrau', async () => {
  const cfg = {kind: 'current', P: 1.5e6, Q: 0.3e6}, {ip: ip0, iq: iq0} = await calibrate(['ip', 'iq'], cfg);
  const r = await run([STEP('KP', 'INV1_ip', ip0, ip0 + 0.1, 0.3), K('KQ', 'INV1_iq', iq0)], cfg, {tStop: 1});
  assert.ok(r.ok, JSON.stringify(r.diagnostics));
  const s = r.signals, k = r.time.length - 1;
  assert.ok(Math.abs(s['INV1.P'][0] - 1.5e6) < 1 && Math.abs(s['INV1.Q'][0] - 0.3e6) < 1, 'a partida é a injeção do fluxo');
  assert.ok(Math.abs(s['INV1.P'][k] / Sb - s['INV1.vmag'][k] * (ip0 + 0.1)) < 1e-3, `P = V·Ip: ${s['INV1.P'][k] / Sb} × ${s['INV1.vmag'][k] * (ip0 + 0.1)}`);
  assert.ok(Math.abs(s['INV1.Q'][k] / Sb - s['INV1.vmag'][k] * iq0) < 1e-3, 'Q = V·Iq');
  assert.ok(Math.abs(s['INV1.ipt'][k] - (ip0 + 0.1)) < 1e-3 && Math.abs(s['INV1.iqt'][k] - iq0) < 1e-3, 'as medidas Ip, Iq devolvem o comando');
});

test('fonte de tensão com impedância em série: o comando é a fem; Norton equivalente confere com o cálculo independente', async () => {
  const cfg = {kind: 'voltage', P: 1.5e6, Q: 0.3e6, r: 1.5, x: 6}, zs = cx(cfg.r / Zb, cfg.x / Zb), cal = await calibrate(['ere', 'eim'], cfg);
  const e0 = cx(cal.ere, cal.eim), t0 = 0.3, de = cx(-0.02, 0.01);
  const r = await run([STEP('KR', 'INV1_ere', e0.re, e0.re + de.re, t0), STEP('KI', 'INV1_eim', e0.im, e0.im + de.im, t0)], cfg, {method: 'ode45', maxStep: 0.002, relTol: 1e-9, absTol: 1e-11});
  assert.ok(r.ok, JSON.stringify(r.diagnostics));
  const s = r.signals, y = inv(zs), cmd = (t) => mul(cx(e0.re + (t >= t0 ? de.re : 0), e0.im + (t >= t0 ? de.im : 0)), y);
  const E0 = s['G.Efd'][0], d0 = s['G.delta'][0], Pm = s['G.Pm'][0], ref = independent(E0, d0, Pm, y, cmd, 2, 1e-4);
  const at = (t) => { const i = Math.min(ref.length - 2, Math.floor(t / 1e-4 + 1e-9)), a = ref[i], b = ref[i + 1], f = (t - a.t) / 1e-4; return a.x.map((q, j) => q + f * (b.x[j] - q)); };
  assert.ok(Math.abs(s['INV1.P'][0] - 1.5e6) < 1 && Math.abs(s['INV1.Q'][0] - 0.3e6) < 1, 'a partida é a injeção do fluxo');
  let worst = 0, swing = 0;
  r.time.forEach((t, k) => { const x = at(t); worst = Math.max(worst, Math.abs(s['G.delta'][k] - x[0])); swing = Math.max(swing, Math.abs(x[0] - d0)); });
  assert.ok(swing > 0.005 && worst < 2e-4, `ângulo: diferença máxima ${worst} para oscilação de ${swing} rad`);
});

test('passo do controlador menor que o da RMS: a rede é integrada em passos de até o período do controlador, o aviso diz o período, e o resultado concorda', async () => {
  const cfg = {kind: 'current', P: 1.5e6, Q: 0.3e6}, {ire: re0, iim: im0} = await calibrate(['ire', 'iim'], cfg);
  const blocks = [STEP('KR', 'INV1_ire', re0, re0 + 0.05, 0.3), K('KI', 'INV1_iim', im0)];
  const slow = await run(blocks, cfg, {tStop: 1}), fast = await run(blocks, cfg, {tStop: 1, controlDt: 0.001});
  assert.ok(slow.ok && fast.ok, JSON.stringify([slow.diagnostics, fast.diagnostics]));
  assert.ok(fast.diagnostics.some((d) => d.code === 'rms-control-sampled' && d.dt === 0.001), JSON.stringify(fast.diagnostics));
  assert.ok(fast.diagnostics.some((d) => d.code === 'rms-control-fast' && d.dt === 0.001 && d.step === 0.005), 'aviso de passo menor que o da RMS');
  assert.ok(Math.abs(slow.signals['G.delta'].at(-1) - fast.signals['G.delta'].at(-1)) < 5e-3, 'mesmo regime final');
  assert.ok(fast.time.length > slow.time.length, 'a rede foi integrada em passos menores');
});

test('configuração inválida diz o motivo', async () => {
  for (const bad of [{bus: 'nada'}, {kind: 'x'}, {kind: 'voltage', r: 0, x: 0}, {id: '1abc'}]) {
    const r = await run([], {kind: 'current', P: 1e6, Q: 0, ...bad});
    assert.ok(!r.ok && r.diagnostics.some((d) => d.code === 'rms-inverter'), JSON.stringify(bad) + JSON.stringify(r.diagnostics));
  }
});
