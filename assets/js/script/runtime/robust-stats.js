// Estatísticas de vetores reais que não estouram sem necessidade: extremos iterativos (sem Math.min(...x), que estoura a pilha com
// centenas de milhares de elementos), mediana com ponto médio sem overflow, média e variância/desvio com reescala. Os vetores aqui
// não têm NaN (quem chama os separa antes); ±Infinity são tratados como no MATLAB (a média de [-Inf Inf] é NaN, var/std com Inf dão NaN).
//
// Reuso: summary (fn-table-ops.js) e groupsummary (fn-table-group.js) compartilham midpoint e medianOfSorted.
// Limites honestos: a soma (`sum`) e a variância podem exceder o double e então dão Infinity, como no MATLAB; o desvio padrão, a
// média e a mediana só dão Infinity quando o resultado realmente não cabe num double.

/** Menor e maior valor, em um laço (os NaN são ignorados); sem nenhum valor, [NaN, NaN]. */
export function extent(v) {
  let lo = Infinity, hi = -Infinity, any = false;
  for (let i = 0; i < v.length; i++) {
    const x = v[i];
    if (x !== x) continue; // eslint-disable-line no-self-compare
    any = true;
    if (x < lo) lo = x;
    if (x > hi) hi = x;
  }
  return any ? [lo, hi] : [NaN, NaN];
}

/** Média de dois valores: (a + b) / 2 sem estouro quando a soma passa do maior double. */
export function midpoint(a, b) {
  if (a === b) return a;
  const s = a + b;
  return Number.isFinite(s) || !Number.isFinite(a) || !Number.isFinite(b) ? s / 2 : a / 2 + b / 2;
}

/** Mediana de um vetor JÁ ORDENADO e sem NaN (vazio dá NaN). */
export function medianOfSorted(s) {
  const n = s.length;
  if (!n) return NaN;
  return n % 2 ? s[(n - 1) / 2] : midpoint(s[n / 2 - 1], s[n / 2]);
}

/** Soma ingênua em ordem (a mesma de sum). */
export function plainSum(v) {
  let s = 0;
  for (let i = 0; i < v.length; i++) s += v[i];
  return s;
}

const TWO_M64 = 2 ** -64;

/**
 * Média. Caminho comum: soma / n (idêntico a mean). Se a soma estoura com dados finitos, soma os valores reescalados por 2^-64 (potência
 * de 2: exata) com compensação de Neumaier e volta à escala; o resultado, que cabe no double, não estoura.
 */
export function meanOf(v) {
  const n = v.length;
  if (!n) return NaN;
  const s = plainSum(v);
  if (Number.isFinite(s)) return s / n;
  for (let i = 0; i < n; i++) if (!Number.isFinite(v[i])) return s / n; // ±Infinity: o resultado da soma ingênua vale (Inf, -Inf ou NaN)
  let sum = 0, c = 0;
  for (let i = 0; i < n; i++) {
    const x = v[i] * TWO_M64, t = sum + x;
    c += Math.abs(sum) >= Math.abs(x) ? (sum - t) + x : (x - t) + sum;
    sum = t;
  }
  return (sum / n + c / n) / TWO_M64; // divide antes de somar a correção: sum + c arredondaria de novo
}

/**
 * Variância amostral (n - 1; um elemento dá 0) e desvio padrão: duas passadas corrigidas, com os desvios divididos pelo maior deles, de
 * modo que o desvio não depende de uma variância intermediária que estoura (nem de um quadrado que some em subnormais). Valores acima de
 * 4e307 são reduzidos à metade (exato) antes de subtrair a média, para que x - média não estoure.
 * @returns {[number, number]} [variância, desvio]; NaN se algum valor não é finito.
 */
export function varianceStd(v) {
  const n = v.length;
  if (!n) return [NaN, NaN];
  let maxAbs = 0;
  for (let i = 0; i < n; i++) {
    const a = Math.abs(v[i]);
    if (!Number.isFinite(a)) return [NaN, NaN];
    if (a > maxAbs) maxAbs = a;
  }
  if (n === 1) return [0, 0];
  const f = maxAbs > 4e307 ? 2 : 1, h = 1 / f;
  const m = meanOf(v) * h;
  let scale = 0;
  for (let i = 0; i < n; i++) { const d = Math.abs(v[i] * h - m); if (d > scale) scale = d; }
  if (scale === 0) return [0, 0];
  let q = 0, c = 0;
  for (let i = 0; i < n; i++) { const r = (v[i] * h - m) / scale; q += r * r; c += r; }
  q = Math.max(0, q - (c * c) / n);
  const ratio = q / (n - 1);
  return [scale * (scale * (f * f * ratio)), scale * (f * Math.sqrt(ratio))];
}

/** Distância t1 - t0 entre posições: se estoura (posições de magnitude enorme), compara pela metade de cada uma (exato). */
export const gap = (t0, t1) => { const d = t1 - t0; return Number.isFinite(d) ? d : t1 * 0.5 - t0 * 0.5; };
/** Interpolação (ou extrapolação) linear em t pela reta (ta, ya)-(tb, yb), sem estouro: pesos em vez de (yb - ya) quando a diferença estoura. */
export function lerp(ya, yb, ta, tb, t) {
  const d = tb - ta, e = t - ta;
  const w = Number.isFinite(d) && Number.isFinite(e) ? e / d : (t * 0.5 - ta * 0.5) / (tb * 0.5 - ta * 0.5);
  const dy = yb - ya;
  return Number.isFinite(dy) ? ya + dy * w : (1 - w) * ya + w * yb;
}
