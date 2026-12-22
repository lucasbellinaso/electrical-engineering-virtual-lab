// HVDC, fatia 2 (docs/evlm/PLANO-REPRESENTACAO-UNIFILAR-SEP.md, seção 12.1): matrizes de uma linha CC de parâmetros concentrados (π), uma linha e uma coluna por CONDUTOR do conjunto
// (`PR` monopolar, `PN` bipolar, `PMN` bipolar com retorno metálico). Módulo puro, sem DOM nem motor. Mesmas unidades da linha CA: R em Ω/km, L em H/km, C em F/km, comprimento em km; saída em Ω, H e F.
//
// Modelo (hipóteses, sem inferência implícita):
//  - os polos (P e N) têm a mesma R, L e C; o condutor de retorno (R no monopolar, M no bipolar com retorno metálico) tem R e L próprios (`Rr`, `Lr`);
//  - `Lm` é a indutância mútua entre quaisquer dois condutores do conjunto (mesmo valor); com `Lm` = 0 não há acoplamento magnético;
//  - a capacitância (`C`, por polo, à terra) existe só nos polos; o retorno NÃO tem capacitância própria e não é ligado à terra: o aterramento do retorno é do circuito, nunca da linha;
//  - sem acoplamento capacitivo entre condutores, sem efeito pelicular nem correção de retorno pelo solo; R constante. Sem frequência de referência: L e C são grandezas físicas.
import {canonicalDcSet} from './conductors.js?v=1.1.183';

export class DcLineError extends Error {
  constructor(code, message, details = {}) { super(message); this.name = 'DcLineError'; this.code = code; this.details = details; }
}
const scalar = (name, v, {positive = false} = {}) => {
  if (typeof v !== 'number' || !Number.isFinite(v) || (positive ? v <= 0 : v < 0)) throw new DcLineError('dc-line-invalid-input', `${name} deve ser um número finito ${positive ? '> 0' : '≥ 0'} (valor: ${v})`, {name, value: v});
  return v;
};
/** Papel de cada condutor: `pole` (P, N) ou `return` (M, R). */
export const conductorRole = (c) => (c === 'P' || c === 'N' ? 'pole' : 'return');

/** Cholesky de uma matriz simétrica pequena: verdadeiro se é definida positiva (com tolerância relativa à maior diagonal). */
function positiveDefinite(M) {
  const n = M.length, scale = Math.max(...M.map((r, i) => Math.abs(r[i]))), tol = 1e-12 * scale, A = M.map((r) => [...r]);
  for (let k = 0; k < n; k++) {
    if (!(A[k][k] > tol)) return false;
    for (let i = k + 1; i < n; i++) { const f = A[i][k] / A[k][k]; for (let j = k; j < n; j++) A[i][j] -= f * A[k][j]; }
  }
  return true;
}

/**
 * Matrizes totais da linha CC.
 * @param {{conductors:string, model?:'pi'|'series', len:number, R:number, L:number, Lm?:number, C?:number, Rr?:number, Lr?:number}} p
 * @returns {{list:string[], R:number[][], L:number[][], C:number[]|null}} `R` e `L` n×n (R diagonal: sem acoplamento resistivo); `C` = capacitância à terra de cada condutor (0 no retorno), ou null no modelo `series`.
 */
export function dcLineMatrices({conductors, model = 'pi', len, R, L, Lm = 0, C, Rr, Lr} = {}) {
  const set = canonicalDcSet(conductors);
  if (!set.ok) throw new DcLineError('dc-line-invalid-conductors', `conjunto de condutores CC inválido (${conductors}): ${set.code}`, {code: set.code});
  if (model !== 'pi' && model !== 'series') throw new DcLineError('dc-line-invalid-input', `model deve ser pi ou series (valor: ${model})`, {name: 'model'});
  scalar('len', len, {positive: true});
  const list = set.list, hasReturn = list.some((c) => conductorRole(c) === 'return');
  const r = scalar('R', R), l = scalar('L', L, {positive: true}), lm = scalar('Lm', Lm), pi = model === 'pi';
  const rr = hasReturn ? scalar('Rr', Rr) : 0, lr = hasReturn ? scalar('Lr', Lr, {positive: true}) : 0;
  const Rm = list.map((c, i) => list.map((_, j) => (i === j ? (conductorRole(c) === 'pole' ? r : rr) : 0)));
  const Lmat = list.map((c, i) => list.map((d, j) => (i === j ? (conductorRole(c) === 'pole' ? l : lr) : lm)));
  if (!positiveDefinite(Lmat)) throw new DcLineError('dc-line-not-passive', 'a matriz de indutâncias deve ser definida positiva (|Lm| menor que a média geométrica das indutâncias próprias)', {name: 'Lm'});
  const total = (M) => M.map((row) => row.map((x) => x * len));
  const out = {list, R: total(Rm), L: total(Lmat), C: null};
  if (pi) out.C = list.map((c) => (conductorRole(c) === 'pole' ? scalar('C', C, {positive: true}) * len : 0));
  return out;
}
