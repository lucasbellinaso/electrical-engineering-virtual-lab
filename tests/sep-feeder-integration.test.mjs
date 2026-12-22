// Etapa C6: ensaio integrador do alimentador 3φ no perfil unifilar. Rede equivalente 69 kV → transformador Dyn 69/13,8 kV → linha de 5 km → carga RL em derivação, com uma falta
// fase–terra no fim. O mesmo circuito é desenhado (a) convencional, com um fio por condutor, e (b) unifilar, com portas de grupo (S, H, X, P, Q, F) e fios agrupados; a resposta é a mesma
// amostra a amostra. As tensões de regime (antes e durante a falta) conferem com a rede de sequência resolvida em complexos, com os números de grid-equivalent.js e line-parameters.js.
import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync, rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {createFastSimRegistry} from '../assets/js/fastsim/submodel.js';
import {runModel} from '../assets/js/fastsim/runner.js';
import {gridImpedances} from '../assets/js/editor/grid-equivalent.js';
import {lineMatrices, phaseToSequence} from '../assets/js/editor/line-parameters.js';
import {C, makeLoader} from './helpers/harness.mjs';
import {diagramOf} from './helpers/diagram-builder.mjs';

const reg = createFastSimRegistry();
const dir = mkdtempSync(join(tmpdir(), 'eevl-c6-'));
const loader = makeLoader(dir);
test.after(() => rmSync(dir, {recursive: true, force: true}));

// ---- dados do alimentador (pu na base de 10 MVA do transformador) ----
const F = 60, W = 2 * Math.PI * F, T_ON = 0.15, SIM = {tStop: 0.32, dt: 2e-5, decimation: 1};
const GRID = {Vn: 69000, Scc: 1e9, xr: 10, f: F};
const SBASE = 10e6, Z2BASE = 13800 ** 2 / SBASE, ZW1 = 69000 ** 2 / (SBASE / 3), ZW2 = (13800 / Math.sqrt(3)) ** 2 / (SBASE / 3);   // base do enrolamento: Δ no primário e Y no secundário
const TR = {conn1: 'D', conn2: 'Y', n1: 69000, n2: 13800 / Math.sqrt(3), r1: 0.0025 * ZW1, ll1: 0.0296 * ZW1 / W, r2: 0.0025 * ZW2, ll2: 0.0296 * ZW2 / W, lm: 200 * ZW1 / W};
const LINE = {lineModel: 'series', len: 5, R1: 0.12, L1: 1.0e-3, R0: 0.35, L0: 3.0e-3};
const LOAD = {Pn: 2e6, Qn: 1e6, Vn: 13800};
const FAULT = {faultType: 'ag', Rf: 0.05, Rg: 0.01, t_on: T_ON, t_off: -1};
const str = (o) => Object.fromEntries(Object.entries(o).map(([k, v]) => [k, String(v)]));

/** Amperímetros nas três fases entre o transformador e a linha (corrente de entrada do alimentador); no unifilar, Separar → amperímetros → Agrupar em volta do fio B2. */
const amm = (uni) => [...(uni ? [C('SB', 'demux', {u: 'B2', y1: 'sa', y2: 'sb', y3: 'sc'}, {n: 3, as: 'bundle', conductors: 'ABC'}), C('JB', 'mux', {u1: 'ma', u2: 'mb', u3: 'mc', y: 'B2b'}, {n: 3, as: 'bundle', conductors: 'ABC'})] : []),
  ...['a', 'b', 'c'].flatMap((k) => [C('AM' + k, 'ammeter', {p: 's' + k, n: 'm' + k, i: 'i' + k}, {output: true}), C('PRi' + k, 'probe', {u: 'i' + k}, {name: 'i' + k})])];
function feeder(uni) {
  const bun = (name, nets) => C('J' + name, 'mux', {u1: nets[0], u2: nets[1], u3: nets[2], y: name}, {n: 3, as: 'bundle', conductors: 'ABC'});
  const probes = ['va', 'vb', 'vc'].map((s) => C('PR' + s, 'probe', {u: s}, {name: s}));
  const meters = ['a', 'b', 'c'].map((k) => C('VM' + k, 'voltmeter', {p: 'x' + k, v: 'v' + k}, {output: true}));   // tensão no fim da linha
  if (!uni) {
    return [C('G', 'equivalent_grid', {a: 'ga', b: 'gb', c: 'gc', n: '0'}, str(GRID)),
      C('T', 'transformer3ph', {A: 'ga', B: 'gb', C: 'gc', a: 'sa', b: 'sb', c: 'sc', n: 'N2'}, str(TR)), C('RN2', 'resistor', {p: 'N2', n: '0'}, {R: '1e-3'}),
      ...amm(false), C('L', 'line', {a: 'ma', b: 'mb', c: 'mc', a2: 'xa', b2: 'xb', c2: 'xc'}, str(LINE)),
      C('RL', 'resistor3ph', {a: 'xa', b: 'xb', c: 'xc'}, str({input: 'power', Pn: LOAD.Pn, Vn: LOAD.Vn, connection: 'Y'})),
      C('XL', 'inductor3ph', {a: 'xa', b: 'xb', c: 'xc'}, str({input: 'power', Qn: LOAD.Qn, Vn: LOAD.Vn, fnom: F, connection: 'Y', rpar: 1e8})),
      C('FT', 'fault', {a: 'xa', b: 'xb', c: 'xc', n: '0'}, str(FAULT)), ...meters, ...probes];
  }
  return [C('G', 'equivalent_grid', {S: 'B1', Sn: '0'}, {...str(GRID), view: 'uni'}),
    C('T', 'transformer3ph', {H: 'B1', X: 'B2', Xn: 'N2'}, {...str(TR), view: 'uni'}), C('RN2', 'resistor', {p: 'N2', n: '0'}, {R: '1e-3'}),
    ...amm(true), C('L', 'line', {P: 'B2b', Q: 'B3'}, {...str(LINE), view: 'uni'}),
    C('RL', 'resistor3ph', {P: 'B3'}, {...str({input: 'power', Pn: LOAD.Pn, Vn: LOAD.Vn, connection: 'Y'}), view: 'uni'}),
    C('XL', 'inductor3ph', {P: 'B3'}, {...str({input: 'power', Qn: LOAD.Qn, Vn: LOAD.Vn, fnom: F, connection: 'Y', rpar: 1e8}), view: 'uni'}),
    C('FT', 'fault', {F: 'B3', Fn: '0'}, {...str(FAULT), view: 'uni'}),
    C('SX', 'demux', {u: 'B3', y1: 'xa', y2: 'xb', y3: 'xc'}, {n: 3, as: 'bundle', conductors: 'ABC'}), ...meters, ...probes];
}
const run = (parts) => runModel({format: 'eevl-fastsim-model', version: 1, diagram: diagramOf(reg, parts), simulation: SIM}, {}, {loader});


// ---- referência: rede de sequência em complexos (outra formulação: sem EMT, sem chaves) ----
const cadd = (a, b) => ({re: a.re + b.re, im: a.im + b.im}), cmul = (a, b) => ({re: a.re * b.re - a.im * b.im, im: a.re * b.im + a.im * b.re});
const cinv = (a) => { const d = a.re * a.re + a.im * a.im; return {re: a.re / d, im: -a.im / d}; }, cdiv = (a, b) => cmul(a, cinv(b)), cabs = (a) => Math.hypot(a.re, a.im);
const par = (a, b) => cinv(cadd(cinv(a), cinv(b))), Z = (R, X) => ({re: R, im: X}), scale = (a, k) => ({re: a.re * k, im: a.im * k});
function reference() {
  const g = gridImpedances({...GRID, fn: F}), k2 = (13800 / 69000) ** 2, lm = lineMatrices({...LINE, C1: 1e-9, C0: 6e-10})   // C só entra por exigência da função: o modelo série não a lê
  , R = phaseToSequence(lm.R), L = phaseToSequence(lm.L);
  const Zg = Z(g.Z1.R * k2, g.Z1.X * k2), Zt = Z(0.005 * ZW2, 0.0592 * ZW2), Zl1 = Z(R.x1, W * L.x1), Zl0 = Z(R.x0, W * L.x0);
  const Zth = cadd(cadd(Zg, Zt), Zl1), ZL = par(Z(13800 ** 2 / LOAD.Pn, 0), Z(0, 13800 ** 2 / LOAD.Qn));
  const E = {re: 69000 / Math.sqrt(3) * (13800 / 69000), im: 0}, Vpre = cmul(E, cdiv(ZL, cadd(ZL, Zth)));
  const Z1 = par(Zth, ZL), Z0 = cadd(Zt, Zl0), Zf = FAULT.Rf + FAULT.Rg, I = cdiv(Vpre, cadd(cadd(scale(Z1, 2), Z0), Z(3 * Zf, 0)));   // I0 = I1 = I2
  const a = {re: -0.5, im: Math.sqrt(3) / 2}, a2 = cmul(a, a), V1 = cadd(Vpre, scale(cmul(I, Z1), -1)), V2 = scale(cmul(I, Z1), -1), V0 = scale(cmul(I, Z0), -1);
  return {pre: cabs(Vpre), Va: cabs(scale(I, 3 * Zf)), Vb: cabs(cadd(V0, cadd(cmul(a2, V1), cmul(a, V2))))};
}
const CYC = Math.round(1 / F / SIM.dt), rms = (a, t1) => { const e = Math.round(t1 / SIM.dt); return Math.sqrt(a.slice(e - CYC, e).reduce((s, v) => s + v * v, 0) / CYC); };
/** Valor rms do 60 Hz na janela de um ciclo que termina em t1 (a energização deixa um nível contínuo que só decai devagar nas correntes). */
const fundamental = (a, t1) => { const e = Math.round(t1 / SIM.dt); let re = 0, im = 0; for (let k = e - CYC; k < e; k++) { const t = k * SIM.dt; re += a[k] * Math.cos(W * t); im += a[k] * Math.sin(W * t); } return Math.hypot(re, im) * 2 / CYC / Math.SQRT2; };
const near = (a, b, rel, msg) => assert.ok(Math.abs(a - b) <= rel * Math.max(Math.abs(a), Math.abs(b)), `${msg}: ${a} vs ${b}`);

test('regime antes e durante a falta fase–terra no fim do alimentador: tensões rms conferem com a rede de sequência (convencional)', async () => {
  const S = (await run(feeder(false))).signals, ref = reference();
  near(rms(S.va, T_ON - 0.01), ref.pre, 0.01, 'pré-falta, fase a');
  near(rms(S.vb, T_ON - 0.01), ref.pre, 0.01, 'pré-falta, fase b');
  near(rms(S.va, SIM.tStop - 0.01), ref.Va, 0.03, 'fase em falta');
  near(rms(S.vb, SIM.tStop - 0.01), ref.Vb, 0.02, 'fase sã (sobretensão por Z0 maior que Z1)');
});

test('o alimentador desenhado com portas de grupo e fios agrupados responde igual ao desenhado com um fio por condutor, antes e durante a falta', async () => {
  const a = (await run(feeder(false))).signals, b = (await run(feeder(true))).signals;
  const Fmax = Math.max(...a.vb.map(Math.abs));
  assert.ok(Fmax > 9000, `pico da tensão de fase: ${Fmax}`);
  for (const n of ['va', 'vb', 'vc']) {
    assert.equal(a[n].length, b[n].length);
    for (let k = 0; k < a[n].length; k++) assert.ok(Math.abs(a[n][k] - b[n][k]) <= 1e-9 * Fmax, `${n}[${k}]`);
  }
  // correntes de entrada do alimentador, com escala em ampères própria (a divisão de corrente entre os ramos do circuito não pode depender do desenho)
  const Imax = Math.max(...a.ia.map(Math.abs));
  assert.ok(Imax > 10, `pico da corrente de entrada: ${Imax}`);
  for (const n of ['ia', 'ib', 'ic']) for (let k = 0; k < a[n].length; k++) assert.ok(Math.abs(a[n][k] - b[n][k]) <= 1e-9 * Imax, `${n}[${k}]`);
});

test('a corrente de entrada sobe na fase em falta e a de carga antes da falta é a da potência nominal (corrente rms de 2 MW e 1 Mvar a 13,8 kV, na entrada do primário da linha)', async () => {
  const S = (await run(feeder(false))).signals, ref = reference();
  const Iload = Math.hypot(LOAD.Pn, LOAD.Qn) / (Math.sqrt(3) * 13800) * (ref.pre / (13800 / Math.sqrt(3)));   // S ≈ √3·V·I, com a tensão real da carga
  for (const n of ['ia', 'ib', 'ic']) near(fundamental(S[n], T_ON - 0.01), Iload, 0.02, `corrente de carga, fase ${n.slice(1)}`);
  assert.ok(fundamental(S.ia, SIM.tStop - 0.01) > 8 * fundamental(S.ib, SIM.tStop - 0.01), 'a falta fase–terra em a leva a corrente da fase a, bem acima da das fases sãs');
});
