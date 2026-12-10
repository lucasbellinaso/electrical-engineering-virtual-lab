/**
 * EEVL · Função de transferência racional SISO contínua com realização escalada (módulo puro: ESM, sem DOM, sem eval)
 *
 * Modelo estruturado e independente de sintaxe: H(s) = N(s)/D(s), coeficientes reais e finitos em ordem
 * decrescente de potência (mesma convenção de polynomial.js / control.js). Consumidor inicial: a fonte dinâmica
 * `LAPLACE` do EEVL Spice (assets/js/circuits/laplace-source.js); não depende de circuitos.
 *
 * Reuso: validação e corte de zeros à esquerda por models.tf (ptrim exato), realização por control.tf2ss
 * (forma canônica controlável), avaliação por control.evalTF (Horner complexo) e polos/zeros por polynomial.roots.
 *
 * Contrato de rationalTF(num, den, {maxOrder}):
 * - D(s) não identicamente nulo; grau(N) ≤ grau(D) (causal/próprio), senão RangeError code 'TF_IMPROPER';
 * - fatores comuns s^k (zeros exatos no fim de N e de D) são cancelados exatamente; nenhum outro fator comum é
 *   cancelado (cancelamento numérico não é seguro): (s+1)/(s+1) continua de ordem 1;
 * - D é normalizado para coeficiente líder 1 (N e D divididos pelo mesmo número: mesma H);
 * - ordem = grau(D) ≤ maxOrder (padrão 8), senão RangeError code 'TF_ORDER'.
 *
 * Realização escalada (realizeRationalTF):
 *   variável normalizada p = s/ω0  (ω0 > 0, rad/s)   e   estado escalado x̃ = σ·x  (σ > 0)
 *   (1/ω0)·dx̃/dt = A x̃ + B u,     y = C x̃ + D u
 *   com {A, B, C, D} = forma canônica controlável de Ĥ(p) = H(ω0 p) (tf2ss), B multiplicado por σ e C dividido por σ.
 *   ω0: média geométrica dos módulos dos polos não nulos, |a_k|^(1/(n-k)) onde a_k é o coeficiente não nulo de menor
 *   potência de D mônico (sem calcular raízes). Se todos os polos estão na origem (1/s, 1/s²), usa-se o ganho de alta
 *   frequência |b_m|^(1/(n-m)) quando n > m; caso contrário ω0 = 1. σ = max|C| da forma não escalada (1 se C = 0),
 *   de modo que os estados tenham a escala da saída. As escalas não mudam H (similaridade e mudança de variável);
 *   servem para manter coeficientes O(1) e tolerâncias absolutas dos integradores coerentes com volts na saída.
 *
 * Limitações: a forma companheira é mal condicionada para ordens altas com polos muito espalhados (ex.: ordem 8 com
 * polos de 1 a 1e6 rad/s); por isso o limite de ordem é baixo. Polos na origem tornam o ganho DC singular
 * (dcGainRationalTF devolve {singular: true}); quem usa a realização deve tratar a singularidade explicitamente.
 *
 * Erros: TypeError para tipo inválido; RangeError para valor inválido.
 */

import {tf} from './models.js';
import {tf2ss, evalTF} from './control.js';
import {roots} from './polynomial.js';

export const RATIONAL_TF_LIMITS = Object.freeze({maxOrder: 8});

const fail = (code, message) => { throw Object.assign(new RangeError(message), {code}); };

/** Remove zeros exatos no fim (fator s^k) de ambos: devolve [N, D] sem o fator comum. */
function cancelOriginFactors(n, d) {
  let a = n.slice(), b = d.slice();
  while (a.length > 1 && b.length > 1 && a[a.length - 1] === 0 && b[b.length - 1] === 0) { a.pop(); b.pop(); }
  return [a, b];
}

/**
 * Função de transferência racional validada e normalizada (D mônico).
 * @param {number[]} num coeficientes de N(s), maior potência primeiro
 * @param {number[]} den coeficientes de D(s), maior potência primeiro
 * @param {{maxOrder?:number}} [options]
 * @returns {{num:number[], den:number[], order:number, relativeDegree:number}} objeto congelado
 */
export function rationalTF(num, den, {maxOrder = RATIONAL_TF_LIMITS.maxOrder} = {}) {
  if (!Number.isInteger(maxOrder) || maxOrder < 0) throw new RangeError('maxOrder deve ser inteiro >= 0');
  const t = tf(num, den);                       // valida (finitos, não vazio, D ≠ 0) e remove zeros à esquerda
  let [n, d] = cancelOriginFactors(t.num, t.den);
  if (n.length === 1 && n[0] === 0) d = [1];     // H ≡ 0
  if (n.length > d.length) fail('TF_IMPROPER', `função imprópria: grau do numerador (${n.length - 1}) > grau do denominador (${d.length - 1})`);
  const order = d.length - 1;
  if (order > maxOrder) fail('TF_ORDER', `ordem ${order} acima do limite ${maxOrder}`);
  const lead = d[0];
  const dn = d.map((v) => v / lead), nn = n.map((v) => v / lead);
  if (![...dn, ...nn].every(Number.isFinite)) fail('TF_NONFINITE', 'coeficientes não finitos após a normalização');
  return Object.freeze({num: Object.freeze(nn), den: Object.freeze(dn), order, relativeDegree: order - (nn.length - 1)});
}

function assertTF(h) {
  if (!h || !Array.isArray(h.num) || !Array.isArray(h.den) || !Number.isInteger(h.order)) throw new TypeError('esperado objeto de rationalTF');
}

/** H(jω) para ω real (rad/s), como [re, im]. */
export function evalRationalTF(h, omega) {
  assertTF(h);
  if (typeof omega !== 'number' || !Number.isFinite(omega)) throw new RangeError('omega deve ser finito');
  return evalTF(h.num, h.den, [0, omega]);
}

/**
 * Ganho DC H(0). Com polo na origem (D(0) = 0), {value: NaN, singular: true}: não há ganho DC finito
 * (integrador); nenhum valor é inventado.
 */
export function dcGainRationalTF(h) {
  assertTF(h);
  const d0 = h.den[h.den.length - 1], n0 = h.num[h.num.length - 1];
  if (d0 === 0) return {value: NaN, singular: true};
  return {value: n0 / d0, singular: false};
}

/** Número de polos na origem (zeros exatos no fim de D). */
export function originPoleCount(h) {
  assertTF(h);
  let k = 0;
  for (let i = h.den.length - 1; i > 0 && h.den[i] === 0; i--) k++;
  return k;
}

/** Polos e zeros como pares [re, im] (polynomial.roots). */
export function polesZerosRationalTF(h) {
  assertTF(h);
  return {poles: h.order ? roots(h.den) : [], zeros: h.num.length > 1 ? roots(h.num) : []};
}

/** Escala de frequência ω0 > 0 (rad/s) descrita no cabeçalho. */
export function frequencyScale(h) {
  assertTF(h);
  const n = h.order, d = h.den;
  if (n === 0) return 1;
  for (let k = 0; k < n; k++) {                      // menor potência com coeficiente não nulo: d[n-k]
    const a = d[n - k];
    if (a !== 0) { const w = Math.pow(Math.abs(a), 1 / (n - k)); if (w > 0 && Number.isFinite(w)) return w; break; }
  }
  const m = h.num.length - 1;
  if (n > m && h.num[0] !== 0) { const w = Math.pow(Math.abs(h.num[0]), 1 / (n - m)); if (w > 0 && Number.isFinite(w)) return w; }
  return 1;
}

/**
 * Realização em espaço de estados escalada (ver cabeçalho).
 * @returns {{A:number[][], B:number[], C:number[], D:number, n:number, omega0:number, sigma:number}}
 *   B e C como vetores; a equação é (1/omega0)·x' = A x + B u, y = C x + D u.
 */
export function realizeRationalTF(h) {
  assertTF(h);
  const n = h.order, omega0 = frequencyScale(h);
  if (n === 0) return Object.freeze({A: [], B: [], C: [], D: h.num[0], n: 0, omega0, sigma: 1});
  // Ĥ(p) = H(ω0 p): coeficiente de p^k multiplicado por ω0^k; dividir N e D por ω0^n mantém D mônico.
  const scaleCoeffs = (c) => c.map((v, i) => v * Math.pow(omega0, (c.length - 1 - i) - n));
  const ss = tf2ss(scaleCoeffs(h.num), scaleCoeffs(h.den));
  const Craw = ss.C[0], cmax = Math.max(...Craw.map(Math.abs));
  const sigma = cmax > 0 && Number.isFinite(cmax) ? cmax : 1;
  const A = ss.A.map((r) => r.slice()), B = ss.B.map((r) => r[0] * sigma), C = Craw.map((v) => v / sigma);
  if (![...A.flat(), ...B, ...C, ss.D].every(Number.isFinite)) fail('TF_NONFINITE', 'realização com coeficientes não finitos');
  return Object.freeze({A, B, C, D: ss.D, n, omega0, sigma});
}
