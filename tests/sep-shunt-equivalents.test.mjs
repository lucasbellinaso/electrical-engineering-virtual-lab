// Etapa C4 (parte 1): equivalências puras do banco de capacitores, reator e resistor trifásicos (plano, seções 9.2 a 9.4). Os valores do plano saem do módulo e cada fórmula é
// conferida contra uma solução INDEPENDENTE por fasores complexos (admitâncias de ramo, nó do neutro flutuante resolvido por KCL), inclusive com tensões desequilibradas.
import test from 'node:test';
import assert from 'node:assert/strict';
import * as S from '../assets/js/editor/shunt-equivalents.js';

const near = (a, b, rel, msg = '') => assert.ok(Math.abs(a - b) <= rel * Math.max(Math.abs(a), Math.abs(b)), `${msg} ${a} vs ${b}`);
const A = {Qn: 1.2e6, VL: 13800, fn: 60};

test('exemplos numéricos do plano (13,8 kV, 60 Hz, 1,2 Mvar ou MW)', () => {
  near(S.capacitanceFromQ(A), 16.7144e-6, 1e-5); near(S.capacitanceFromQ({...A, connection: 'D'}), 5.5715e-6, 1e-4);
  near(S.capacitanceFromQ({...A, connection: 'Yg'}), S.capacitanceFromQ(A), 0, 'Y e Yg têm o mesmo valor');
  near(S.capacitanceFromQ({...A, Rs: 0.5}), 16.7146e-6, 1e-5);
  near(S.capacitorLossPerElement({C: S.capacitanceFromQ({...A, Rs: 0.5}), VL: 13800, fn: 60, Rs: 0.5}), 1260.25, 1e-5);
  near(S.inductanceFromQ(A), 0.4210, 1e-3); near(S.inductanceFromQ({...A, connection: 'D'}), 1.2629, 1e-4);
  near(S.resistanceFromP({Pn: 1.2e6, VL: 13800}), 158.70, 1e-5); near(S.resistanceFromP({Pn: 1.2e6, VL: 13800, connection: 'D'}), 476.10, 1e-5);
  near(S.puFromPower(1.2e6, 100e6), 0.012, 1e-12); near(S.powerFromPu(0.012, 100e6), 1.2e6, 1e-12);
});
test('em 50 Hz o mesmo C_Y entrega 1,0 Mvar (capacitor ideal: Q(f) = Qn·f/fn); Qn é dado de placa em fn', () => {
  near(S.reactiveFromCapacitance({C: S.capacitanceFromQ(A), VL: 13800, fn: 60, f: 50}), 1.0e6, 1e-12);
  near(S.reactiveFromInductance({L: S.inductanceFromQ(A), VL: 13800, fn: 60, f: 50}), 1.2e6 * 60 / 50, 1e-12);
});
test('ida e volta C ↔ Q (com e sem Rs) e L ↔ Q, R ↔ P em todas as ligações', () => {
  for (const connection of ['Y', 'Yg', 'D']) {
    for (const Rs of [0, 0.5, 5]) { const C = S.capacitanceFromQ({...A, connection, Rs}); near(S.reactiveFromCapacitance({C, VL: 13800, fn: 60, connection, Rs}), 1.2e6, 1e-12, `C ${connection} Rs=${Rs}`); }
    near(S.reactiveFromInductance({L: S.inductanceFromQ({...A, connection}), VL: 13800, fn: 60, connection}), 1.2e6, 1e-12);
    near(S.powerFromResistance({R: S.resistanceFromP({Pn: 1.2e6, VL: 13800, connection}), VL: 13800, connection}), 1.2e6, 1e-12);
  }
});
test('com Rs ≠ 0 a potência não é proporcional a f (só o caso limite Rs = 0)', () => {
  const Rs = 5, C = S.capacitanceFromQ({...A, Rs});
  const q50 = S.reactiveFromCapacitance({C, VL: 13800, fn: 60, f: 50, Rs}), q60 = S.reactiveFromCapacitance({C, VL: 13800, fn: 60, Rs});
  assert.ok(Math.abs(q50 / q60 - 50 / 60) > 1e-4);
});
test('existência: Rs grande demais não tem C (erro com código) e entradas inválidas são recusadas pelo nome', () => {
  assert.throws(() => S.capacitanceFromQ({...A, Rs: 1e4}), (e) => e.code === 'shunt-rs-too-large');
  for (const bad of [0, -1, NaN, Infinity, '1']) assert.throws(() => S.capacitanceFromQ({...A, Qn: bad}), (e) => e.code === 'shunt-invalid-input' && e.details.name === 'Qn');
  assert.throws(() => S.capacitanceFromQ({...A, fn: 0}), (e) => e.details.name === 'fn');
  assert.throws(() => S.capacitanceFromQ({...A, Rs: -1}), (e) => e.details.name === 'Rs');
  assert.throws(() => S.capacitanceFromQ({...A, connection: 'Z'}), (e) => e.code === 'shunt-invalid-connection');
  assert.throws(() => S.convertConnection({kind: 'X', value: 1, from: 'Y', to: 'D'}), (e) => e.code === 'shunt-invalid-kind');
  assert.throws(() => S.convertConnection({kind: 'X', value: 1, from: 'Y', to: 'Yg'}), (e) => e.code === 'shunt-invalid-kind', 'Y → Yg também valida o tipo');
});

// ---- conferência independente por fasores complexos ----
const cx = (re, im = 0) => ({re, im}), add = (a, b) => cx(a.re + b.re, a.im + b.im), sub = (a, b) => cx(a.re - b.re, a.im - b.im);
const mul = (a, b) => cx(a.re * b.re - a.im * b.im, a.re * b.im + a.im * b.re), conj = (a) => cx(a.re, -a.im);
const div = (a, b) => { const d = b.re ** 2 + b.im ** 2; return cx((a.re * b.re + a.im * b.im) / d, (a.im * b.re - a.re * b.im) / d); };
const pol = (m, deg) => cx(m * Math.cos(deg * Math.PI / 180), m * Math.sin(deg * Math.PI / 180));
/** Correntes de linha de um banco com admitância y por elemento ligado a tensões de FASE-TERRA va, vb, vc (Y isolado: nó do neutro por KCL; Δ: tensões de linha). */
function lineCurrents(y, conn, v) {
  if (conn === 'D') { const ab = sub(v[0], v[1]), bc = sub(v[1], v[2]), ca = sub(v[2], v[0]); return [mul(y, sub(ab, ca)), mul(y, sub(bc, ab)), mul(y, sub(ca, bc))]; }
  if (conn === 'Yg') return v.map((x) => mul(y, x));
  const vn = div(add(add(v[0], v[1]), v[2]), cx(3));   // elementos iguais, neutro isolado: V_N = média
  return v.map((x) => mul(y, sub(x, vn)));
}
const admC = (C, w, Rs) => div(cx(1), cx(Rs, -1 / (w * C))), admL = (L, w) => div(cx(1), cx(0, w * L)), admR = (R) => cx(1 / R);
const power = (curr, v) => curr.reduce((s, i, k) => add(s, mul(v[k], conj(i))), cx(0));   // S = Σ V·I*, ΣV = 0 não é exigido: neutro isolado => ΣI = 0

test('conferência por fasores: Qn e Pn dos três tipos em Y, Yg e Δ com tensões equilibradas', () => {
  const w = 2 * Math.PI * 60, Vf = 13800 / Math.sqrt(3), v = [pol(Vf, 0), pol(Vf, -120), pol(Vf, 120)];
  for (const connection of ['Y', 'Yg', 'D']) {
    for (const Rs of [0, 0.5]) { const C = S.capacitanceFromQ({...A, connection, Rs}), s = power(lineCurrents(admC(C, w, Rs), connection, v), v); near(-s.im, 1.2e6, 1e-12, `C ${connection} Rs=${Rs}`); }
    const sL = power(lineCurrents(admL(S.inductanceFromQ({...A, connection}), w), connection, v), v); near(sL.im, 1.2e6, 1e-12, `L ${connection}`);
    const sR = power(lineCurrents(admR(S.resistanceFromP({Pn: 1.2e6, VL: 13800, connection})), connection, v), v); near(sR.re, 1.2e6, 1e-12, `R ${connection}`);
  }
  // perda série com Rs = 0,5 Ω: potência ativa por elemento
  const C = S.capacitanceFromQ({...A, Rs: 0.5}), s = power(lineCurrents(admC(C, w, 0.5), 'Y', v), v);
  near(s.re / 3, S.capacitorLossPerElement({C, VL: 13800, fn: 60, Rs: 0.5}), 1e-12);
});
test('Y isolado e Δ (C_Y = 3 C_Δ) dão as MESMAS correntes de linha com tensões DESEQUILIBRADAS; Yg não', () => {
  const w = 2 * Math.PI * 60, v = [pol(8100, 3), pol(7600, -118), pol(8400, 126)];
  const cY = S.capacitanceFromQ(A), cD = S.convertConnection({kind: 'C', value: cY, from: 'Y', to: 'D'});
  near(cD, S.capacitanceFromQ({...A, connection: 'D'}), 1e-12);
  const iY = lineCurrents(admC(cY, w, 0), 'Y', v), iD = lineCurrents(admC(cD, w, 0), 'D', v), iG = lineCurrents(admC(cY, w, 0), 'Yg', v);
  for (let k = 0; k < 3; k++) { near(iY[k].re, iD[k].re, 1e-9); near(iY[k].im, iD[k].im, 1e-9); }
  assert.ok(Math.abs(iG[0].re - iY[0].re) + Math.abs(iG[0].im - iY[0].im) > 1e-3 * Math.hypot(iY[0].re, iY[0].im), 'Yg tem caminho de sequência zero');
  const lY = S.inductanceFromQ(A), lD = S.convertConnection({kind: 'L', value: lY, from: 'Y', to: 'D'});
  near(lD, S.inductanceFromQ({...A, connection: 'D'}), 1e-12); near(S.convertConnection({kind: 'L', value: lD, from: 'D', to: 'Yg'}), lY, 1e-12);
  const jY = lineCurrents(admL(lY, w), 'Y', v), jD = lineCurrents(admL(lD, w), 'D', v);
  for (let k = 0; k < 3; k++) { near(jY[k].re, jD[k].re, 1e-9); near(jY[k].im, jD[k].im, 1e-9); }
});

test('fronteira física do Rs (revisão da #630): em VL² = 2·Qn·Rs (Y) e 3·VL² = 2·Qn·Rs (Δ) a solução existe com X = Rs; logo abaixo vale, logo acima não', () => {
  const w = 2 * Math.PI * 60;
  const exact = S.capacitanceFromQ({Qn: 72200, VL: 380, fn: 60, Rs: 1});                        // Y: VL² = 144400 = 2·72200·1
  near(exact, 1 / w, 1e-12, 'X = Rs = 1 Ω');
  near(S.reactiveFromCapacitance({C: exact, VL: 380, fn: 60, Rs: 1}), 72200, 1e-12, 'a função inversa devolve Qn');
  const exactD = S.capacitanceFromQ({Qn: 216600, VL: 380, fn: 60, Rs: 1, connection: 'D'});     // Δ: 3·VL² = 433200 = 2·216600·1
  near(exactD, 1 / w, 1e-12);
  near(S.reactiveFromCapacitance({C: exactD, VL: 380, fn: 60, Rs: 1, connection: 'D'}), 216600, 1e-12);
  // logo abaixo do limite (Qn menor): existe, X ligeiramente maior que Rs, e volta a Qn
  for (const [Qn, connection] of [[72200 * (1 - 1e-6), 'Y'], [216600 * (1 - 1e-6), 'D']]) {
    const C = S.capacitanceFromQ({Qn, VL: 380, fn: 60, Rs: 1, connection});
    assert.ok(1 / (w * C) > 1, 'X > Rs');
    near(S.reactiveFromCapacitance({C, VL: 380, fn: 60, Rs: 1, connection}), Qn, 1e-9);
  }
  // logo acima (fora da tolerância de arredondamento): inviável, com código
  for (const [Qn, connection] of [[72200 * (1 + 1e-6), 'Y'], [216600 * (1 + 1e-6), 'D']]) assert.throws(() => S.capacitanceFromQ({Qn, VL: 380, fn: 60, Rs: 1, connection}), (e) => e.code === 'shunt-rs-too-large', connection);
  // vários pontos da fronteira, com arredondamento qualquer: a identidade Ve² = 2·Qe·Rs não depende de a expressão cair em −4,8e-7
  for (const VL of [380, 13800, 230e3, 1e3 / 3]) for (const Rs of [0.1, 1, 7.3]) {
    const Qn = VL * VL / (2 * Rs);
    near(S.capacitanceFromQ({Qn, VL, fn: 60, Rs}), 1 / (w * Rs), 1e-9, `VL=${VL} Rs=${Rs}`);
  }
});
