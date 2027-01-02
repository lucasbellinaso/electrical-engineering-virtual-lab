// Fonte shunt de corrente, fonte shunt de tensão e medidor de fasor DESENHADOS numa região RMS (sep_shunt_current, sep_shunt_voltage, sep_phasor_meter),
// conferidos contra valores calculados À MÃO neste teste (aritmética complexa, Thévenin da rede equivalente, Millman), sem chamar o fluxo, o motor RMS
// nem a configuração em texto (rms_inverters) como referência. Fecha as três lacunas da matriz docs/validation/COBERTURA-COMPONENTES.md, em que esses
// componentes só eram comparados com a configuração em texto do mesmo motor (tests/sep-rms-inverter-drawn.test.mjs).
//
// Montagem: a RMS exige ao menos uma máquina (erro `rms-no-machine`, assets/js/fastsim/sep-rms.js). A máquina fica numa ILHA SEPARADA (pmsm + linha + carga),
// que é a referência do fluxo dessa ilha (`reference: 'G'`, docs/SEP-RMS-ANATEM.md:70). A ilha medida tem só a rede equivalente, linhas e o componente em
// teste: a fem da rede é fonte de tensão fixa (docs/SEP-RMS.md:12, "Slack é equivalente ideal de tensão fixa"), então a tensão da barra é algébrica e tem
// solução fechada, sem depender do ângulo de rotor de nenhuma máquina.
//
// Convenções usadas (com a linha da documentação):
//  - pu: Zb = Vb²/Sb (docs/SEP-BASES.md:6), Vb = 13,8 kV de linha, Sb = 10 MVA; tensão em pu é a mesma de fase ou de linha.
//  - rede equivalente: Z1 = Vn²/Scc por fase com a relação X/R (help equivalent_grid, notes[0] e parâmetro xr); fem de módulo 1 pu de Vn e ângulo `phase`
//    (aqui 0) é a fonte de Thévenin (help equivalent_grid, parâmetro flowBus: "emf = the same Thévenin source").
//  - linha `series`: R1·len + jω·L1·len (help line, lineModel/R1/L1/len).
//  - carga PQ vira admitância constante no ponto de operação (docs/SEP-RMS.md:13-14): em regime ela absorve exatamente P + jQ na tensão do fluxo.
//  - fonte de corrente: fonte ideal `cmd` em paralelo com g + jb (S) (docs/SEP-RMS-INVERTER.md:8); a corrente que chega à rede é cmd − Y·V (linha 12).
//  - fonte de tensão: fem E atrás de r + jx (Ω), Norton E/Z com 1/Z (docs/SEP-RMS-INVERTER.md:9).
//  - P0, Q0 (W, var; positivos = geração) são a injeção do fluxo de partida (docs/SEP-RMS-INVERTER.md:10, 22); a partida EXIGE que o comando seja o do
//    fluxo (decisão 4, linha 21; tolerância 1e-6·(1 + |esperado|) em assets/js/fastsim/sep-rms-control.js).
//  - medidas: vre, vim (pu do sistema, referencial da rede), itre, itim (corrente injetada, pu), ipt, iqt (no eixo da tensão, iqt > 0 injeta Q) e os sinais de
//    gráfico <id>.P em W e <id>.Q em var (docs/SEP-RMS-INVERTER.md:11, 13); comandos ire/iim e ere/eim no referencial da rede, ip/iq com I = e^{jθ}(ip − j·iq)
//    (linha 12); help sep_phasor_meter: vre/vim "bus voltage phasor (network frame)", vmag "phase, pu of the bus base".
//  - referencial: o da rede, com a fem da rede equivalente (phase = 0) no ângulo zero (docs/SEP-RMS-INVERTER.md:18).
import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync, rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {resolveComponents} from '../assets/js/fastsim/runner.js';
import {solveRegionRms} from '../assets/js/fastsim/sep-rms.js';
import {normalizeRegion} from '../assets/js/editor/regions.js';
import {C, makeLoader} from './helpers/harness.mjs';

const dir = mkdtempSync(join(tmpdir(), 'eevl-rmsfm-')), loader = makeLoader(dir);
test.after(() => rmSync(dir, {recursive: true, force: true}));
const PH = ['a', 'b', 'c'], abc = (net, s = '') => Object.fromEntries(PH.map((k) => [k + s, net + k]));
const model = (parts) => ({format: 'eevl-fastsim-model', version: 1, name: 't', netlist: {components: parts}});
const Sb = 10e6, Vb = 13800, Zb = Vb * Vb / Sb, W = 2 * Math.PI * 60;
const GRID = {Vn: Vb, Scc: 300e6, xr: 8, phase: 0}, LINE = {lineModel: 'series', R1: 0.1, L1: 1.2e-3, R0: 0.3, L0: 3e-3};
// ilha da máquina (só para a RMS ter uma máquina; nada nela toca a ilha medida)
const ISLAND_G = [C('G', 'pmsm', {...abc('x'), shaft: 'sh'}, {Rs: 0.01, Ls: 8e-3, Ld: 8e-3, Lq: 8e-3, lambda: 23, p: 2, B: 20, J: 800, flowPm: -1.8e6}),
  C('L9', 'line', {...abc('x'), ...abc('y', '2')}, {...LINE, len: 5}),
  C('CG', 'cpl_ac3', {...abc('y'), theta: 'thCG'}, {pqmode: 'pq', P: 1.8e6, Q: 2e5, pdir: 'load', qdir: 'ind', Imax: 1e5, Vmin: 100}), C('KCG', 'constant', {y: 'thCG'}, {})];
const EQ = C('EQ', 'equivalent_grid', {...abc('g'), n: '0'}, GRID), L1 = C('L1', 'line', {...abc('g'), ...abc('m', '2')}, {...LINE, len: 8});
const T0 = 0.1, STEP = 0.005, TSTOP = 0.2;
const run = async (parts) => {
  const list = [EQ, L1, ...ISLAND_G, ...parts], blocks = new Set(['constant', 'step']);
  const region = normalizeRegion({id: 'SEP1', rect: {x: 0, y: 0, w: 800, h: 400}, members: list.filter((p) => !blocks.has(p.type)).map((p) => p.id), Sbase: Sb, representation: 'positive',
    mode: 'rms', analysis: 'rms-dynamics', rms: {tStop: TSTOP, step: STEP}}).region;
  return solveRegionRms(await resolveComponents(model(list), {}, {loader}), region, {reference: 'G'});
};
const K = (id, y, value) => C(id, 'constant', {y}, {value}), STEPB = (id, y, before, after) => C(id, 'step', {y}, {t0: T0, before, after});

// ---- aritmética complexa e cálculo à mão -------------------------------------------------------------------------------------------------------------------
const cx = (re, im = 0) => ({re, im}), add = (a, b) => cx(a.re + b.re, a.im + b.im), sub = (a, b) => cx(a.re - b.re, a.im - b.im);
const mul = (a, b) => cx(a.re * b.re - a.im * b.im, a.re * b.im + a.im * b.re), cj = (a) => cx(a.re, -a.im), abs = (a) => Math.hypot(a.re, a.im);
const inv = (a) => { const d = a.re * a.re + a.im * a.im; return cx(a.re / d, -a.im / d); }, div = (a, b) => mul(a, inv(b)), polar = (m, th) => cx(m * Math.cos(th), m * Math.sin(th));
const E = polar(1, GRID.phase * Math.PI / 180);   // fem da rede equivalente, 1 pu de Vn
const Zcc = (() => { const m = Vb * Vb / GRID.Scc / Zb, r = m / Math.sqrt(1 + GRID.xr ** 2); return cx(r, GRID.xr * r); })();   // |Z1| = Vn²/Scc, X/R = xr, em pu
const Zline = (len) => cx(len * LINE.R1 / Zb, len * W * LINE.L1 / Zb), ZA = add(Zcc, Zline(8));   // Thévenin visto da barra m: rede + L1
/** Ponto fixo V = E + Z·conj(S/V): barra atrás de Z que recebe a injeção S (pu; S > 0 = gera). Converge porque |Z·S/V²| < 0,25 nos casos daqui (contração). */
const flowBus = (Z, S) => {
  let V = cx(1);
  for (let i = 0; i < 500; i++) { const n = add(E, mul(Z, cj(div(S, V)))); if (abs(sub(n, V)) < 1e-16) return n; V = n; }
  throw new Error('o ponto fixo da barra não fechou');
};
const dist = (re, im, z) => Math.hypot(re - z.re, im - z.im);
// Tolerâncias. (a) Valores que vêm do fluxo de partida: o fluxo para com desequilíbrio de potência ≤ 1e-9 pu (FLOW_DEFAULTS.tolerance,
// assets/js/editor/regions.js); um resíduo ΔS na barra desloca a tensão em ~|Z|·|ΔS|/|V| < 5e-10 pu (|Z| ≤ 0,4 pu, |V| > 0,85 pu aqui). Tolerância 1e-8 pu (20× de folga; observado ~5e-12).
// (b) Depois de um degrau, a ilha medida é linear e resolvida sem iteração de fluxo: só o arredondamento da eliminação complexa (~1e-15) e o Newton do
// acoplamento implícito, que com comandos constantes fecha na primeira iteração. Tolerância 1e-10 pu (observado < 1e-14). Potências em W: a tolerância em pu vezes Sb.
const TOL_FLOW = 1e-8, TOL_LIN = 1e-10;
const noInitError = (r) => assert.ok(r.ok && !r.diagnostics.some((d) => d.code === 'rms-control-init-command' || d.severity === 'error'), JSON.stringify(r.diagnostics));
const idx = (r, pred) => r.time.map((t, k) => [t, k]).filter(([t]) => pred(t)).map(([, k]) => k);

test('sep_phasor_meter: fasor da barra do meio e da barra da carga igual ao Thévenin resolvido à mão, também durante uma falta trifásica', async () => {
  // rede — L1 — m (medidor FM1) — L3 — k (carga PQ 4 MW + 1,5 Mvar indutiva e medidor FM2); falta trifásica Rf = 5 Ω em k de 0,05 s a 0,15 s
  const Sload = cx(4e6 / Sb, 1.5e6 / Sb), Rf = 5, tOn = 0.05, tOff = 0.15;
  const r = await run([C('L3', 'line', {...abc('m'), ...abc('k', '2')}, {...LINE, len: 6}),
    C('CK', 'cpl_ac3', {...abc('k'), theta: 'thCK'}, {pqmode: 'pq', P: 4e6, Q: 1.5e6, pdir: 'load', qdir: 'ind', Imax: 1e5, Vmin: 100}), K('KCK', 'thCK', 0),
    C('F', 'fault', {...abc('k')}, {control: 'time', faultType: 'abc', grounding: 'solid', Rf, t_on: tOn, t_off: tOff}),
    C('FM1', 'sep_phasor_meter', {...abc('m'), vre: 'mre', vim: 'mim', vmag: 'mmag', vang: 'mang'}, {}), C('FM2', 'sep_phasor_meter', {...abc('k'), vre: 'kre', vim: 'kim'}, {})]);
  assert.ok(r.ok, JSON.stringify(r.diagnostics));
  // à mão, antes da falta: a carga absorve S na tensão de regime, Vk = E − Ztot·conj(S/Vk); Vm = E − ZA·I (I = corrente da carga, que atravessa rede, L1 e L3)
  const Ztot = add(ZA, Zline(6)), Vk = flowBus(Ztot, cx(-Sload.re, -Sload.im)), I = cj(div(Sload, Vk)), Vm = sub(E, mul(ZA, I));
  assert.ok(abs(Vm) < 0.95 && Math.abs(Math.atan2(Vm.im, Vm.re)) > 0.05, 'caso não trivial: queda e ângulo apreciáveis');
  // durante a falta: a carga é a admitância constante Yc = conj(S)/|Vk|² (docs/SEP-RMS.md:13) e a falta trifásica é Yf = Zb/Rf (pu); Millman na barra k
  const Yc = div(cj(Sload), cx(abs(Vk) ** 2)), Yf = cx(Zb / Rf), VkF = div(div(E, Ztot), add(inv(Ztot), add(Yc, Yf))), VmF = sub(E, mul(ZA, div(sub(E, VkF), Ztot)));
  const s = r.signals, pre = idx(r, (t) => t < tOn - 1e-9), during = idx(r, (t) => t > tOn + 1e-9 && t < tOff - 1e-9), post = idx(r, (t) => t > tOff + 1e-9);
  assert.ok(pre.length && during.length && post.length);
  for (const k of [...pre, ...post]) {
    assert.ok(dist(s['FM1.vre'][k], s['FM1.vim'][k], Vm) < TOL_FLOW, `FM1 em t=${r.time[k]}: (${s['FM1.vre'][k]}, ${s['FM1.vim'][k]}) × à mão (${Vm.re}, ${Vm.im})`);
    assert.ok(dist(s['FM2.vre'][k], s['FM2.vim'][k], Vk) < TOL_FLOW, `FM2 em t=${r.time[k]}`);
  }
  for (const k of during) {
    assert.ok(dist(s['FM1.vre'][k], s['FM1.vim'][k], VmF) < TOL_FLOW, `FM1 na falta, t=${r.time[k]}: (${s['FM1.vre'][k]}, ${s['FM1.vim'][k]}) × à mão (${VmF.re}, ${VmF.im})`);
    assert.ok(dist(s['FM2.vre'][k], s['FM2.vim'][k], VkF) < TOL_FLOW, `FM2 na falta, t=${r.time[k]}`);
  }
  // módulo e ângulo coerentes com o fasor; o módulo em volts de linha é |V|·Vb, como o sinal da barra (<barra>.V, V de linha)
  const k0 = pre[0];
  assert.ok(Math.abs(s['FM1.vmag'][k0] - abs(Vm)) < TOL_FLOW && Math.abs(s['FM1.vang'][k0] - Math.atan2(Vm.im, Vm.re)) < TOL_FLOW, 'vmag e vang');
  assert.ok(Math.abs(s['L1.a2.V'][k0] - abs(Vm) * Vb) < TOL_FLOW * Vb, `tensão de linha da barra: ${s['L1.a2.V'][k0]} × ${abs(Vm) * Vb}`);
});

test('sep_shunt_current (referencial da rede): partida com o comando calculado à mão, V = E + ZA·(cmd − Y·V), P + jQ = V·conj(cmd − Y·V), e degrau do comando', async () => {
  const S0 = cx(1.5e6 / Sb, 3e5 / Sb), g = 0.002, b = -0.001, Y = cx(g * Zb, b * Zb);   // admitância em paralelo, S -> pu
  // à mão: o fluxo trata a fonte como geração S0 na barra m; a corrente que chega à rede é conj(S0/V0) e o comando da fonte ideal é essa mais Y·V0
  const V0 = flowBus(ZA, S0), In0 = cj(div(S0, V0)), cmd0 = add(In0, mul(Y, V0)), dI = cx(0.06, -0.05), cmd1 = add(cmd0, dI);
  const r = await run([C('INV1', 'sep_shunt_current', {...abc('m'), ire: 'sre', iim: 'sim'}, {P0: S0.re * Sb, Q0: S0.im * Sb, g, b}),
    STEPB('K1', 'sre', cmd0.re, cmd1.re), STEPB('K2', 'sim', cmd0.im, cmd1.im)]);
  noInitError(r);   // a partida aceita o comando calculado à mão (a verificação exige o comando do fluxo, a 1e-6 relativo)
  // depois do degrau a barra é linear (fem fixa, sem carga na ilha): nó m, (V − E)/ZA + Y·V = cmd  =>  V = (E/ZA + cmd)/(1/ZA + Y)
  const V1 = div(add(div(E, ZA), cmd1), add(inv(ZA), Y)), In1 = sub(cmd1, mul(Y, V1)), S1 = mul(V1, cj(In1));
  // o degrau vale já na amostra t = T0, sem passo de atraso: grupo só de blocos contínuos = controle e rede no mesmo instante (docs/SEP-RMS-INVERTER.md:26-29)
  const s = r.signals, before = idx(r, (t) => t < T0 - 1e-9), after = idx(r, (t) => t >= T0 - 1e-9);
  assert.ok(before.length > 5 && after.length > 5);
  for (const k of before) {
    assert.ok(dist(s['INV1.vre'][k], s['INV1.vim'][k], V0) < TOL_FLOW, `V antes do degrau, t=${r.time[k]}: (${s['INV1.vre'][k]}, ${s['INV1.vim'][k]}) × à mão (${V0.re}, ${V0.im})`);
    assert.ok(dist(s['INV1.itre'][k], s['INV1.itim'][k], In0) < TOL_FLOW, 'corrente injetada na rede = conj(S0/V0)');
    assert.ok(Math.abs(s['INV1.P'][k] - S0.re * Sb) < TOL_FLOW * Sb && Math.abs(s['INV1.Q'][k] - S0.im * Sb) < TOL_FLOW * Sb, `P, Q de partida: ${s['INV1.P'][k]}, ${s['INV1.Q'][k]}`);
  }
  assert.ok(abs(sub(V1, V0)) > 1e-3, `o degrau move a tensão (${abs(sub(V1, V0))} pu)`);
  for (const k of after) {
    assert.ok(dist(s['INV1.vre'][k], s['INV1.vim'][k], V1) < TOL_LIN, `V depois do degrau, t=${r.time[k]}: (${s['INV1.vre'][k]}, ${s['INV1.vim'][k]}) × à mão (${V1.re}, ${V1.im})`);
    assert.ok(dist(s['INV1.itre'][k], s['INV1.itim'][k], In1) < TOL_LIN, 'corrente injetada = cmd − Y·V');
    assert.ok(Math.abs(s['INV1.P'][k] - S1.re * Sb) < TOL_LIN * Sb && Math.abs(s['INV1.Q'][k] - S1.im * Sb) < TOL_LIN * Sb, `P, Q depois do degrau: ${s['INV1.P'][k]}, ${s['INV1.Q'][k]} × ${S1.re * Sb}, ${S1.im * Sb}`);
    // eixo da tensão: (ipt − j·iqt) = In·e^{−jθ}, θ = ângulo de V; então P = |V|·ipt e Q = |V|·iqt (iqt > 0 injeta Q)
    const th = Math.atan2(V1.im, V1.re), ax = mul(In1, polar(1, -th));
    assert.ok(Math.abs(s['INV1.ipt'][k] - ax.re) < TOL_LIN && Math.abs(s['INV1.iqt'][k] + ax.im) < TOL_LIN, `ipt, iqt: ${s['INV1.ipt'][k]}, ${s['INV1.iqt'][k]} × ${ax.re}, ${-ax.im}`);
  }
});

test('sep_shunt_current (eixo da tensão, ip/iq): partida e novo regime depois do degrau de ip iguais ao ponto fixo V = (E/ZA + e^{jθ}(ip − j·iq))/(1/ZA + Y) à mão', async () => {
  const S0 = cx(1.2e6 / Sb, -2e5 / Sb), g = 0.001, b = 0.0005, Y = cx(g * Zb, b * Zb);
  const V0 = flowBus(ZA, S0), cmd0 = add(cj(div(S0, V0)), mul(Y, V0)), ax0 = mul(cmd0, polar(1, -Math.atan2(V0.im, V0.re)));   // ip − j·iq = cmd·e^{−jθ}
  const ip0 = ax0.re, iq0 = -ax0.im, ip1 = ip0 + 0.08;
  const r = await run([C('INV1', 'sep_shunt_current', {...abc('m'), ip: 'sp', iq: 'sq'}, {frame: 'voltage', P0: S0.re * Sb, Q0: S0.im * Sb, g, b}),
    STEPB('KP', 'sp', ip0, ip1), K('KQ', 'sq', iq0)]);
  noInitError(r);
  // à mão, o regime novo: ponto fixo em θ (o comando gira com o ângulo da tensão); contração ≈ |ZA·I|/|V| ≈ 0,03 por iteração
  let V1 = V0;
  for (let i = 0; i < 200; i++) V1 = div(add(div(E, ZA), mul(polar(1, Math.atan2(V1.im, V1.re)), cx(ip1, -iq0))), add(inv(ZA), Y));
  const s = r.signals, k0 = 0, kEnd = r.time.length - 1, In1 = sub(mul(polar(1, Math.atan2(V1.im, V1.re)), cx(ip1, -iq0)), mul(Y, V1)), S1 = mul(V1, cj(In1));
  assert.ok(dist(s['INV1.vre'][k0], s['INV1.vim'][k0], V0) < TOL_FLOW, `V de partida: (${s['INV1.vre'][k0]}, ${s['INV1.vim'][k0]}) × (${V0.re}, ${V0.im})`);
  assert.ok(Math.abs(s['INV1.Q'][k0] - S0.im * Sb) < TOL_FLOW * Sb, 'Q de partida negativo (absorve), como Q0');
  assert.ok(abs(sub(V1, V0)) > 1e-3, 'o degrau move a tensão');
  // o eixo usa o ângulo da última amostra (docs/SEP-RMS-INVERTER.md:18): o regime é o ponto fixo; 20 amostras depois do degrau o resíduo da contração é desprezível
  assert.ok(dist(s['INV1.vre'][kEnd], s['INV1.vim'][kEnd], V1) < TOL_LIN, `V no regime novo: (${s['INV1.vre'][kEnd]}, ${s['INV1.vim'][kEnd]}) × à mão (${V1.re}, ${V1.im})`);
  assert.ok(Math.abs(s['INV1.P'][kEnd] - S1.re * Sb) < TOL_LIN * Sb && Math.abs(s['INV1.Q'][kEnd] - S1.im * Sb) < TOL_LIN * Sb, `P, Q no regime novo: ${s['INV1.P'][kEnd]}, ${s['INV1.Q'][kEnd]} × ${S1.re * Sb}, ${S1.im * Sb}`);
});

test('sep_shunt_voltage: fem E atrás de r + jx; partida com a fem calculada à mão e, depois do degrau da fem, tensão e potência pela solução de duas fontes (Millman)', async () => {
  const S0 = cx(1.5e6 / Sb, 3e5 / Sb), rs = 1.5, xs = 6, Zs = cx(rs / Zb, xs / Zb);   // impedância série em Ω -> pu
  // à mão: a barra recebe a geração S0 (fluxo); a fem é a tensão da barra mais a queda na impedância série com a corrente injetada
  const V0 = flowBus(ZA, S0), In0 = cj(div(S0, V0)), Es0 = add(V0, mul(Zs, In0)), dE = cx(-0.02, 0.015), Es1 = add(Es0, dE);
  const r = await run([C('INV1', 'sep_shunt_voltage', {...abc('m'), ere: 'sre', eim: 'sim'}, {P0: S0.re * Sb, Q0: S0.im * Sb, r: rs, x: xs}),
    STEPB('K1', 'sre', Es0.re, Es1.re), STEPB('K2', 'sim', Es0.im, Es1.im)]);
  noInitError(r);
  // Millman com as duas fontes (rede E atrás de ZA, fonte Es1 atrás de Zs): V = (E/ZA + Es/Zs)/(1/ZA + 1/Zs); potência entregue S = V·conj((Es − V)/Zs)
  const V1 = div(add(div(E, ZA), div(Es1, Zs)), add(inv(ZA), inv(Zs))), In1 = div(sub(Es1, V1), Zs), S1 = mul(V1, cj(In1));
  const s = r.signals, before = idx(r, (t) => t < T0 - 1e-9), after = idx(r, (t) => t >= T0 - 1e-9);
  assert.ok(before.length > 5 && after.length > 5);
  for (const k of before) {
    assert.ok(dist(s['INV1.vre'][k], s['INV1.vim'][k], V0) < TOL_FLOW, `V antes do degrau, t=${r.time[k]}`);
    assert.ok(Math.abs(s['INV1.P'][k] - S0.re * Sb) < TOL_FLOW * Sb && Math.abs(s['INV1.Q'][k] - S0.im * Sb) < TOL_FLOW * Sb, `P, Q de partida: ${s['INV1.P'][k]}, ${s['INV1.Q'][k]}`);
  }
  assert.ok(abs(sub(V1, V0)) > 1e-3 && Math.abs(S1.re - S0.re) > 1e-2, 'o degrau da fem move tensão e potência');
  for (const k of after) {
    assert.ok(dist(s['INV1.vre'][k], s['INV1.vim'][k], V1) < TOL_LIN, `V depois do degrau, t=${r.time[k]}: (${s['INV1.vre'][k]}, ${s['INV1.vim'][k]}) × Millman (${V1.re}, ${V1.im})`);
    assert.ok(dist(s['INV1.itre'][k], s['INV1.itim'][k], In1) < TOL_LIN, 'corrente injetada = (Es − V)/Zs');
    assert.ok(Math.abs(s['INV1.P'][k] - S1.re * Sb) < TOL_LIN * Sb && Math.abs(s['INV1.Q'][k] - S1.im * Sb) < TOL_LIN * Sb, `P, Q depois do degrau: ${s['INV1.P'][k]}, ${s['INV1.Q'][k]} × ${S1.re * Sb}, ${S1.im * Sb}`);
  }
});
