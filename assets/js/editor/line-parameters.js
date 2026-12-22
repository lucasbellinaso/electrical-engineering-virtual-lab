// Etapa C5 (docs/evlm/PLANO-REPRESENTACAO-UNIFILAR-SEP.md, seção 7, `line`; decisão R8): matrizes 3×3 de uma linha trifásica de parâmetros concentrados (π). Módulo puro, sem DOM nem motor.
//
// Unidades: R em Ω/km, L em H/km, C em F/km e comprimento em km; saída em Ω, H e F (linha inteira). L e C são grandezas físicas, então o modelo NÃO depende de uma frequência de referência
// (decisão R6); R constante, sem efeito pelicular nem correção de retorno pelo solo dependente da frequência.
// Linha transposta, por sequências: X_próprio = (X0 + 2·X1)/3 e X_mútuo = (X0 − X1)/3 para R, L e C (na matriz nodal de capacitâncias o mútuo é negativo, porque C0 < C1 numa linha real).

export class LineError extends Error {
  constructor(code, message, details = {}) { super(message); this.name = 'LineError'; this.code = code; this.details = details; }
}
const scalar = (name, v, {positive = false} = {}) => {
  if (typeof v !== 'number' || !Number.isFinite(v) || (positive ? v <= 0 : v < 0)) throw new LineError('line-invalid-input', `${name} deve ser um número finito ${positive ? '> 0' : '≥ 0'} (valor: ${v})`, {name, value: v});
  return v;
};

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

const matrix3 = (name, M) => {
  if (!Array.isArray(M) || M.length !== 3 || M.some((r) => !Array.isArray(r) || r.length !== 3 || r.some((x) => typeof x !== 'number' || !Number.isFinite(x)))) throw new LineError('line-invalid-matrix', `${name} deve ser uma matriz 3×3 de números finitos`, {name});
  const scale = Math.max(...M.flat().map(Math.abs));
  for (let i = 0; i < 3; i++) for (let j = 0; j < i; j++) if (Math.abs(M[i][j] - M[j][i]) > 1e-9 * scale) throw new LineError('line-not-symmetric', `${name} deve ser simétrica (${name}(${i + 1},${j + 1}) ≠ ${name}(${j + 1},${i + 1}))`, {name});
  return M.map((r, i) => r.map((x, j) => (x + M[j][i]) / 2));
};
/** Pivôs da fatoração LDLᵀ sem pivoteamento, relativos ao maior elemento da diagonal; todos > 0 ⇔ definida positiva (Sylvester). */
function pivots(M) {
  const A = M.map((r) => [...r]), scale = Math.max(...A.map((r, i) => Math.abs(r[i])), Number.MIN_VALUE), out = [];
  for (let k = 0; k < 3; k++) {
    out.push(A[k][k] / scale);
    if (Math.abs(A[k][k]) > 1e-12 * scale) for (let i = k + 1; i < 3; i++) for (let j = k + 1; j < 3; j++) A[i][j] -= A[i][k] * A[k][j] / A[k][k];
    else if (A[k].slice(k + 1).some((x) => Math.abs(x) > 1e-9 * scale)) out.push(-1);   // pivô nulo com acoplamento: indefinida
  }
  return out;
}
const definite = (name, M) => { if (pivots(M).some((p) => !(p > 1e-9))) throw new LineError('line-not-passive', `${name} deve ser definida positiva (energia armazenada > 0 para qualquer corrente ou tensão)`, {name}); };
const semidefinite = (name, M) => { if (pivots(M).some((p) => p < -1e-9)) throw new LineError('line-not-passive', `${name} deve ser semidefinida positiva (a linha não pode gerar energia)`, {name}); };

/**
 * Matrizes totais da linha. `input` = 'sequence' (R1, L1, C1, R0, L0, C0 por km) ou 'matrix' (Rm, Lm, Cm 3×3 por km, simétricas; Cm é a matriz NODAL, com mútuos ≤ 0).
 * `model` = 'pi' (com capacitâncias) ou 'series' (linha curta, sem capacitâncias: C não é lida).
 * @returns {{R:number[][], L:number[][], C:number[][]|null}}
 */
export function lineMatrices({input = 'sequence', model = 'pi', len, R1, L1, C1, R0, L0, C0, Rm, Lm, Cm}) {
  if (input !== 'sequence' && input !== 'matrix') throw new LineError('line-invalid-input', `input deve ser sequence ou matrix (valor: ${input})`, {name: 'input'});
  if (model !== 'pi' && model !== 'series') throw new LineError('line-invalid-input', `model deve ser pi ou series (valor: ${model})`, {name: 'model'});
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
    R = matrix3('Rm', Rm); L = matrix3('Lm', Lm);
    semidefinite('Rm', R); definite('Lm', L);
    if (pi) {
      C = matrix3('Cm', Cm); definite('Cm', C);
      if ([C[0][1], C[0][2], C[1][2]].some((x) => x > 0)) throw new LineError('line-capacitance', 'Cm é a matriz nodal de capacitâncias: os termos fora da diagonal devem ser ≤ 0', {name: 'Cm'});
    }
  }
  const total = (M) => M.map((r) => r.map((x) => x * len));
  return {R: total(R), L: total(L), C: C && total(C)};
}
