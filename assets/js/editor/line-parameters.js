// Etapa C5 (docs/evlm/PLANO-REPRESENTACAO-UNIFILAR-SEP.md, seção 7, `line`; decisão R8): matrizes 3×3 de uma linha trifásica de parâmetros concentrados (π). Módulo puro, sem DOM nem motor.
//
// Unidades: R em Ω/km, L em H/km, C em F/km e comprimento em km; saída em Ω, H e F (linha inteira). L e C são grandezas físicas, então o modelo NÃO depende de uma frequência de referência
// (decisão R6); R constante, sem efeito pelicular nem correção de retorno pelo solo dependente da frequência.
// Linha transposta, por sequências: X_próprio = (X0 + 2·X1)/3 e X_mútuo = (X0 − X1)/3 para R, L e C (na matriz nodal de capacitâncias o mútuo é negativo, porque C0 < C1 numa linha real).

import {overheadMatrices} from './line-geometry.js?v=1.1.183';
import {phaseList} from './phase-sets.js?v=1.1.183';
import {cinv, cmmul, csub} from '../core/cmatrix.js';
import {make as complex} from '../core/complex.js';

export class LineError extends Error {
  constructor(code, message, details = {}) { super(message); this.name = 'LineError'; this.code = code; this.details = details; }
}
const scalar = (name, v, {positive = false} = {}) => {
  if (typeof v !== 'number' || !Number.isFinite(v) || (positive ? v <= 0 : v < 0)) throw new LineError('line-invalid-input', `${name} deve ser um número finito ${positive ? '> 0' : '≥ 0'} (valor: ${v})`, {name, value: v});
  return v;
};

/**
 * A linha tem o pino de terra (`g`; `G` no perfil unifilar)? Só no modelo π com `grounding` = pin (padrão, também dos desenhos antigos). Com `grounding` = solid a referência das capacitâncias
 * é a terra, ligada por dentro: não há pino nem símbolo de terra. A mesma regra vale no editor, no perfil de portas e nos motores.
 */
export const lineGroundPin = (params = {}) => lineHasShunt(params) && !lineNeutral(params) && String(params.grounding ?? 'pin') === 'pin';
/**
 * A linha tem condutor de neutro próprio, com os pinos `pn` e `qn` (`Pn` e `Qn` no perfil unifilar)? `neutral` = wire, nos modelos por km. Com ele a referência das capacitâncias é sempre a terra, por dentro.
 * `neutral` = grounded é o neutro multiaterrado, reduzido nas matrizes das fases (Kron), sem pinos.
 */
export const lineNeutral = (params = {}) => String(params.neutral ?? 'none') === 'wire' && String(params.lineModel ?? 'pi') !== 'impedance';

/** Matriz de fase 3×3 de uma linha transposta a partir dos valores de sequência positiva e zero. */
export function sequenceToPhase(x1, x0) {
  const s = (x0 + 2 * x1) / 3, m = (x0 - x1) / 3;
  return [0, 1, 2].map((i) => [0, 1, 2].map((j) => (i === j ? s : m)));
}
/** Valores de sequência (positiva e zero) da linha transposta equivalente: média dos próprios e dos mútuos. Exato se a matriz já é balanceada. */
export function phaseToSequence(M) {
  const s = (M[0][0] + M[1][1] + M[2][2]) / 3, m = (M[0][1] + M[0][2] + M[1][2]) / 3;
  return {x1: s - m, x0: s + 2 * m};
}

const matrixOf = (name, M, n) => {
  if (!Array.isArray(M) || M.length !== n || M.some((r) => !Array.isArray(r) || r.length !== n || r.some((x) => typeof x !== 'number' || !Number.isFinite(x)))) throw new LineError('line-invalid-matrix', `${name} deve ser uma matriz ${n}×${n} de números finitos${n === 4 ? ' (ordem A, B, C, neutro)' : ''}`, {name});
  const scale = Math.max(...M.flat().map(Math.abs));
  for (let i = 0; i < n; i++) for (let j = 0; j < i; j++) if (Math.abs(M[i][j] - M[j][i]) > 1e-9 * scale) throw new LineError('line-not-symmetric', `${name} deve ser simétrica (${name}(${i + 1},${j + 1}) ≠ ${name}(${j + 1},${i + 1}))`, {name});
  return M.map((r, i) => r.map((x, j) => (x + M[j][i]) / 2));
};
/**
 * Autovalores de uma matriz simétrica pequena (n×n) pelas rotações de Jacobi. Transformações ortogonais: o erro é da ordem de eps·‖M‖, sem divisão por pivô, e o resultado não depende da ordem das fases.
 * (Uma LDLᵀ sem pivoteamento aceitava matriz indefinida: um pivô de −1e−10 passava na tolerância e a divisão por ele escondia o autovalor negativo.)
 */
export function symmetricEigenvalues(M) {
  const A = M.map((r) => [...r]), n = A.length, idx = A.map((_, k) => k);
  for (let sweep = 0; sweep < 50; sweep++) {
    const off = Math.hypot(...idx.flatMap((p) => A[p].slice(p + 1))), diag = Math.hypot(...idx.map((k) => A[k][k]));
    if (off <= 1e-16 * diag || off === 0) break;
    for (let p = 0; p < n; p++) for (let q = p + 1; q < n; q++) {
      if (A[p][q] === 0) continue;
      const th = (A[q][q] - A[p][p]) / (2 * A[p][q]), t = (th < 0 ? -1 : 1) / (Math.abs(th) + Math.hypot(1, th)), c = 1 / Math.hypot(1, t), s = t * c, apq = A[p][q];
      A[p][p] -= t * apq; A[q][q] += t * apq; A[p][q] = A[q][p] = 0;
      for (const r of idx) if (r !== p && r !== q) { const rp = A[r][p], rq = A[r][q]; A[r][p] = A[p][r] = c * rp - s * rq; A[r][q] = A[q][r] = s * rp + c * rq; }
    }
  }
  return idx.map((k) => A[k][k]).sort((a, b) => a - b);
}
const PASSIVE_TOL = 1e-9;   // relativa à norma (maior autovalor em módulo): cobre o arredondamento de dados com cerca de 10 algarismos
const lowest = (M) => { const e = symmetricEigenvalues(M), norm = Math.max(Math.abs(e[0]), Math.abs(e.at(-1))); return norm > 0 ? e[0] / norm : 0; };
const definite = (name, M) => { if (!(lowest(M) > PASSIVE_TOL)) throw new LineError('line-not-passive', `${name} deve ser definida positiva (energia armazenada > 0 para qualquer corrente ou tensão)`, {name}); };
const semidefinite = (name, M) => { if (!(lowest(M) >= -PASSIVE_TOL)) throw new LineError('line-not-passive', `${name} deve ser semidefinida positiva (a linha não pode gerar energia)`, {name}); };

/** O modelo da linha tem capacitâncias (e o pino `g`)? Só o π; `series` e `impedance` são ramos em série. */
export const lineHasShunt = (params = {}) => String(params.lineModel ?? 'pi') === 'pi';
/** Linha no modelo de impedância com tudo vazio ou zero: a ligação ideal, eletricamente o próprio fio. `params` já avaliados. */
export const isIdealLine = (params = {}) => String(params.lineModel ?? 'pi') === 'impedance' && ['R1t', 'X1t', 'R0t', 'X0t'].every((k) => Number(params[k] ?? 0) === 0);
/**
 * Impedância TOTAL da linha (`model` = 'impedance'): R + jX em Ω de sequência positiva (`R1t`, `X1t`) e zero (`R0t`, `X0t`; vazio = igual à positiva), com X na frequência `fX` (Hz): L = X/(2π·fX).
 * R = X = 0 nas duas sequências é a ligação ideal. Com X = 0 a linha é só resistiva e sem acoplamento, então pede R0 = R1; com X > 0, as duas reatâncias são positivas (energia > 0).
 */
function impedanceMatrices({R1t = 0, X1t = 0, R0t = '', X0t = '', fX = 60}) {
  const blank = (v) => v === undefined || v === null || v === '', w = 2 * Math.PI * scalar('fX', fX, {positive: true});
  const R1 = scalar('R1t', blank(R1t) ? 0 : R1t), X1 = scalar('X1t', blank(X1t) ? 0 : X1t), R0 = blank(R0t) ? R1 : scalar('R0t', R0t), X0 = blank(X0t) ? X1 : scalar('X0t', X0t);
  if ((X1 > 0) !== (X0 > 0)) throw new LineError('line-impedance-sequence', `X1t e X0t devem ser ambas > 0 ou ambas nulas (X1t = ${X1}, X0t = ${X0})`, {name: 'X0t'});
  if (X1 === 0 && Math.abs(R1 - R0) > 1e-9 * Math.max(R1, R0)) throw new LineError('line-impedance-sequence', `sem reatância, R0t deve ser igual a R1t (R1t = ${R1}, R0t = ${R0}); informe X1t e X0t > 0 para sequências diferentes`, {name: 'R0t'});
  return {R: sequenceToPhase(R1, X1 === 0 ? R1 : R0), L: sequenceToPhase(X1 / w, X0 / w), C: null};
}

/** Submatriz das fases `idx`. */
const pick = (M, idx) => idx.map((i) => idx.map((j) => M[i][j]));
/** Inversa de uma matriz simétrica definida positiva pequena (Gauss–Jordan; os pivôs são positivos). */
function invert(M) {
  const n = M.length, A = M.map((r, i) => [...r, ...r.map((_, j) => (i === j ? 1 : 0))]);
  for (let k = 0; k < n; k++) { const p = A[k][k]; A[k] = A[k].map((x) => x / p); for (let i = 0; i < n; i++) if (i !== k) { const f = A[i][k]; A[i] = A[i].map((x, j) => x - f * A[k][j]); } }
  return A.map((r) => r.slice(n));
}
/**
 * Matrizes da mesma linha só com os condutores das fases `idx` (docs/SEP-LATERALS.md). A corrente num condutor que não existe é zero: R e L são as submatrizes. A carga dele também é zero: a submatriz é a dos
 * coeficientes de potencial, P = C⁻¹, e C = (P das fases presentes)⁻¹. Tirar só a linha e a coluna de C deixaria o condutor ausente aterrado e a capacitância maior do que é.
 */
export const reduceLine = ({R, L, C}, idx) => (idx.length === R.length ? {R, L, C} : {R: pick(R, idx), L: pick(L, idx), C: C && invert(pick(invert(C), idx))});

/** Um valor por condutor presente: um número para todos, um vetor com um valor por fase presente ou, num ramal, o da linha trifásica com os três. */
function perWire(name, v, idx, positive) {
  const list = (typeof v === 'number' ? idx.map(() => v) : Array.isArray(v) || ArrayBuffer.isView(v) ? Array.from(v).flat() : []), own = list.length === 3 && idx.length < 3 ? idx.map((k) => list[k]) : list;
  if (own.length !== idx.length || own.some((x) => typeof x !== 'number' || !Number.isFinite(x) || (positive && !(x > 0)))) throw new LineError('line-invalid-geometry', `${name} deve ser um número${positive ? ' > 0' : ''} ou um vetor com um valor${positive ? ' > 0' : ''} por fase (${idx.length === 3 ? '3' : `${idx.length}, ou os 3 da linha trifásica`})`, {name});
  return own;
}
/**
 * `input` = 'geometry': matrizes por km dos condutores presentes, já com o retorno pela terra (line-geometry.js). `Rc` em Ω/km, `gmr` e `diam` em mm, `xc` e `hc` em m, `rho` em Ω·m, `fg` em Hz. O condutor ausente
 * de um ramal não existe, e com uma fase só ela está em x = 0 (`xc` não é lido): dá o mesmo que a linha trifásica com a corrente e a carga dele nulas.
 */
function geometryMatrices({Rc, gmr, diam, xc, hc, rho, fg, neutral = 'none', Rn, gmrn, diamn, xn, hn}, idx, pi) {
  const h = perWire('hc', hc, idx, true), fourth = neutral !== 'none', x = idx.length > 1 ? perWire('xc', xc, idx, false) : [0], G = scalar('gmr', gmr, {positive: true}) / 1e3, r = pi ? scalar('diam', diam, {positive: true}) / 2e3 : 0;
  const wires = idx.map((_, k) => ({x: x[k], h: h[k], R: scalar('Rc', Rc), gmr: G, r}));
  if (fourth) wires.push({x: scalar('xn', Math.abs(xn)) * (xn < 0 ? -1 : 1), h: scalar('hn', hn, {positive: true}), R: scalar('Rn', Rn), gmr: scalar('gmrn', gmrn, {positive: true}) / 1e3, r: pi ? scalar('diamn', diamn, {positive: true}) / 2e3 : 0});
  for (let i = 0; i < wires.length; i++) for (let j = 0; j < i; j++) { const [a, b] = [wires[i], wires[j]]; if (!(Math.hypot(a.x - b.x, a.h - b.h) > Math.max(a.gmr, a.r) + Math.max(b.gmr, b.r))) throw new LineError('line-invalid-geometry', 'as posições põem dois condutores no mesmo lugar', {name: i < idx.length ? 'xc' : 'xn'}); }
  if (pi && wires.some((w) => !(w.h > w.r))) throw new LineError('line-invalid-geometry', 'hc deve ser maior que o raio do condutor', {name: 'hc'});
  const {R, L, P} = overheadMatrices(wires, {rho: scalar('rho', rho, {positive: true}), f: scalar('fg', fg, {positive: true}), shunt: pi});
  definite('L', L);
  if (P) definite('C', P);
  const all = {R, L, C: P && invert(P)};
  return neutral === 'grounded' ? groundNeutral(all, fg) : all;
}

/**
 * Neutro (o último condutor) em potencial de terra ao longo de toda a linha: Z = Z_ff − Z_fn·Z_nn⁻¹·Z_nf na frequência `f`, de onde saem R e L, e as linhas das fases de C (tensão nula no neutro).
 */
function groundNeutral({R, L, C}, f) {
  const n = R.length - 1, w = 2 * Math.PI * f, own = [...Array(n).keys()], part = (rows, cols) => rows.map((i) => cols.map((j) => complex(R[i][j], w * L[i][j])));
  const Z = csub(part(own, own), cmmul(cmmul(part(own, [n]), cinv(part([n], [n]))), part([n], own)));
  return {R: Z.map((r) => r.map((z) => z.re)), L: Z.map((r) => r.map((z) => z.im / w)), C: C && pick(C, own)};
}

/**
 * Matrizes totais da linha, com uma linha e uma coluna por fase presente (`phases`, na ordem A, B, C). `input` = 'sequence' (R1, L1, C1, R0, L0, C0 por km) ou 'matrix' (Rm, Lm, Cm 3×3 por km, simétricas; Cm é a matriz NODAL, com mútuos ≤ 0)
 * ou 'geometry' (condutor, posições e resistividade do solo: geometryMatrices).
 * `neutral` = 'wire': o condutor de neutro é a última linha e coluna, e as matrizes por km são 4×4; 'grounded', só com 'geometry': reduzido nas das fases (groundNeutral).
 * `model` = 'pi' (com capacitâncias), 'series' (linha curta, sem capacitâncias: C não é lida) ou 'impedance' (impedância total em Ω, sem comprimento: impedanceMatrices).
 * @returns {{R:number[][], L:number[][], C:number[][]|null}}
 */
export function lineMatrices(p) {
  const idx = phaseList(p), neutral = p.model === 'impedance' ? 'none' : String(p.neutral ?? 'none');
  if (!['none', 'wire', 'grounded'].includes(neutral)) throw new LineError('line-invalid-input', `neutral deve ser none, wire ou grounded (valor: ${neutral})`, {name: 'neutral'});
  if (neutral === 'wire' && (p.input ?? 'sequence') === 'sequence') throw new LineError('line-neutral-data', 'os valores de sequência não descrevem o condutor de neutro: use as matrizes 4×4 ou os condutores e o solo', {name: 'neutral'});
  if (neutral === 'grounded' && p.input !== 'geometry') throw new LineError('line-neutral-data', 'o neutro multiaterrado só é reduzido com os condutores e o solo; nas outras entradas, informe os dados já reduzidos e use neutral = none', {name: 'neutral'});
  if (p.input !== 'geometry' || p.model === 'impedance') return reduceLine(fullMatrices(p), neutral === 'wire' ? [...idx, 3] : idx);
  if ((p.model ?? 'pi') !== 'pi' && p.model !== 'series') return fullMatrices(p);   // a recusa do modelo desconhecido
  const len = scalar('len', p.len, {positive: true}), {R, L, C} = geometryMatrices(p, idx, (p.model ?? 'pi') === 'pi'), whole = (M) => M.map((r) => r.map((x) => x * len));
  return {R: whole(R), L: whole(L), C: C && whole(C)};
}
function fullMatrices({input = 'sequence', model = 'pi', neutral = 'none', len, R1, L1, C1, R0, L0, C0, Rm, Lm, Cm, ...total}) {
  if (model === 'impedance') return impedanceMatrices(total);
  if (input !== 'sequence' && input !== 'matrix') throw new LineError('line-invalid-input', `input deve ser sequence, matrix ou geometry (valor: ${input})`, {name: 'input'});
  if (model !== 'pi' && model !== 'series') throw new LineError('line-invalid-input', `model deve ser pi, series ou impedance (valor: ${model})`, {name: 'model'});
  scalar('len', len, {positive: true});
  const pi = model === 'pi';
  let R, L, C = null;
  if (input === 'sequence') {
    R = sequenceToPhase(scalar('R1', R1), scalar('R0', R0));
    L = sequenceToPhase(scalar('L1', L1, {positive: true}), scalar('L0', L0, {positive: true}));
    if (pi) {
      C = sequenceToPhase(scalar('C1', C1, {positive: true}), scalar('C0', C0, {positive: true}));
      if (C0 > C1 * (1 + 1e-9)) throw new LineError('line-capacitance', `C0 deve ser ≤ C1 (a capacitância entre fases, (C1 − C0)/3, não pode ser negativa; C0 = ${C0}, C1 = ${C1})`, {name: 'C0'});
    }
  } else {
    const n = neutral === 'wire' ? 4 : 3;
    R = matrixOf('Rm', Rm, n); L = matrixOf('Lm', Lm, n);
    semidefinite('Rm', R); definite('Lm', L);
    if (pi) {
      C = matrixOf('Cm', Cm, n); definite('Cm', C);
      if (C.some((r, i) => r.some((x, j) => j > i && x > 0))) throw new LineError('line-capacitance', 'Cm é a matriz nodal de capacitâncias: os termos fora da diagonal devem ser ≤ 0', {name: 'Cm'});
    }
  }
  const whole = (M) => M.map((r) => r.map((x) => x * len));
  return {R: whole(R), L: whole(L), C: C && whole(C)};
}
