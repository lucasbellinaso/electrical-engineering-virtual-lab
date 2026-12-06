// Function Registry do Script Studio: funções especiais, distribuição normal e combinatória.
// erf, erfc, erfinv, erfcinv, normpdf, normcdf, norminv, gamma, gammaln, beta, betaln, factorial, nchoosek.
// (randperm, que usa o gerador de rand, está em fn-env.js.) Módulo ESM puro sobre core/special.js.
//
// Convenções (o MATLAB é a referência):
//  1. Elemento a elemento, só reais (double, lógico e texto como códigos); argumento complexo dá `badArgument`, mesmo vazio.
//     Saída sempre double. NaN entra e sai (exceto nas funções que dão erro, abaixo). Dois ou três argumentos usam broadcasting
//     (beta, betaln, normpdf, normcdf, norminv); dimensões incompatíveis dão `dimMismatch`.
//  2. erf, erfc: reais, resultado em [-1, 1] e [0, 2]; erf(±Inf) = ±1. erfinv(y) para y em [-1, 1] (±1 dá ±Inf); erfcinv(y) para
//     y em [0, 2] (0 dá Inf, 2 dá -Inf). Fora do domínio o resultado é NaN, como o MATLAB (não é erro). Exatidão: erfinv e
//     erfcinv refinam por Halley sobre erf/erfc do core (erro relativo da ordem de 1e-15; erfc(erfcinv(y)) reproduz y com o
//     erro de condicionamento de erfc, que cresce com x²).
//  3. normpdf(x, mu, sigma), normcdf(x, mu, sigma), norminv(p, mu, sigma): mu = 0 e sigma = 1 por padrão. sigma <= 0 (ou NaN) dá
//     NaN, como o MATLAB. norminv(p) é NaN fora de [0, 1]; norminv(0) = -Inf, norminv(1) = Inf. Usam ndtr e ndtri do core. No
//     MATLAB estas funções são do Statistics Toolbox e no Octave do pacote statistics; o Octave trata sigma = 0 como
//     distribuição degenerada (divergência aceita aqui: NaN).
//  4. gamma(x): reais, inclusive negativos não inteiros (fórmula da reflexão). Inteiros positivos até 171 saem exatos (tabela
//     arredondada corretamente), então gamma(n + 1) == factorial(n). x > 171.62... dá Inf; gamma(0) = Inf, gamma(-0) = -Inf e
//     os polos negativos (-1, -2, ...) dão Inf, como o MATLAB e o Octave; gamma(-Inf) = NaN; gamma(Inf) = Inf.
//  5. gammaln(x) = ln Γ(x) para x >= 0 (gammaln(0) = Inf, gammaln(Inf) = Inf); x negativo dá erro `badArgument`, como o MATLAB
//     (o lgamma do Octave devolve ln|Γ(x)|; use log(abs(gamma(x))) para isso). Erro absoluto da ordem de 1e-15.
//  6. beta(z, w) e betaln(z, w) exigem z, w >= 0 (negativo dá erro, como o MATLAB); beta(0, w) = Inf. betaln = ln Γ(z) + ln Γ(w)
//     - ln Γ(z + w) (perde dígitos relativos quando o resultado é próximo de 0).
//  7. factorial(n): n inteiro >= 0 (senão `badArgument`, inclusive NaN, como o MATLAB); n > 170 dá Inf (factorial(Inf) = Inf);
//     até 170 o resultado é o fatorial arredondado corretamente.
//  8. nchoosek(n, k) com n escalar: coeficiente binomial exato (aritmética inteira exata e um só arredondamento no fim, sem o
//     aviso de perda de precisão do MATLAB); n e k inteiros, 0 <= k <= n (senão erro); acima do double dá Inf.
//     nchoosek(v, k) com v vetor (mais de um elemento): matriz C(n, k) × k das combinações dos elementos de v(:), uma por
//     linha, em ordem lexicográfica das posições (como o MATLAB); k > numel(v) dá 0×k; k = 0 dá 1×0. A classe de v (texto,
//     lógico) NÃO é preservada: o resultado é sempre double (códigos de caractere). Mais de 1e7 elementos dá `matrixTooLarge`.
//
// O tipo do resultado depende só dos tipos dos argumentos (requisito 2).

import { fail } from './errors.js';
import { makeMatrix, canon, isComplex, toRealScalar, limits } from './value.js';
import { numeric, build, bad, unary, entry } from './fnlib.js';
import { erf as coreErf, erfc as coreErfc, erfinv as coreErfinv, erfcinv as coreErfcinv, ndtr, ndtri,
  gamma as coreGamma, gammaln as coreGammaln, beta as coreBeta, betaln as coreBetaln, factorial as coreFactorial,
  nchoosek as coreNchoosek } from '../../core/special.js';

export const ENTRIES = [];

const realMatrix = (v, fname, what = 'argumento') => {
  const M = numeric(v, fname);
  if (M.im) bad(fname, `${what} complexo não é suportado.`);
  return M;
};

/** Função elemento a elemento só para reais; f(x) deve devolver NaN para NaN. */
const realUnary = (fname, f) => (args) => {
  if (isComplex(args[0])) return bad(fname, 'não é definida para argumentos complexos.');
  return [unary(fname, args[0], { real: f })];
};

/** Aplica kernel(...valores) com broadcasting sobre matrizes reais; dimensões incompatíveis dão dimMismatch. */
function broadcast(fname, mats, kernel) {
  let rows = 1, cols = 1;
  let first = null;
  for (const M of mats) {
    const ok = (a, b) => b === 1 || a === 1 || a === b;
    if (!ok(rows, M.rows) || !ok(cols, M.cols)) {
      return fail('dimMismatch', { op: fname, r1: first.rows, c1: first.cols, r2: M.rows, c2: M.cols });
    }
    if (first === null) first = M;
    rows = rows === 1 ? M.rows : rows;
    cols = cols === 1 ? M.cols : cols;
  }
  const out = makeMatrix(rows, cols);
  const vals = new Array(mats.length);
  let k = 0;
  for (let j = 0; j < cols; j++) {
    for (let i = 0; i < rows; i++, k++) {
      for (let m = 0; m < mats.length; m++) {
        const M = mats[m];
        vals[m] = M.re[(M.cols === 1 ? 0 : j * M.rows) + (M.rows === 1 ? 0 : i)];
      }
      out.re[k] = kernel(...vals);
    }
  }
  return canon(out);
}

// ---- erf, erfc, erfinv, erfcinv ------------------------------------------------------------------

const nanSafe = (f) => (x) => (x !== x ? NaN : f(x));

// ---- distribuição normal -------------------------------------------------------------------------

function normalFn(fname, kernel) {
  return (args) => {
    const mats = args.map((a, k) => realMatrix(a, fname, ['x', 'mu', 'sigma'][k]));
    while (mats.length < 3) mats.push(makeMatrix(1, 1, Float64Array.of(mats.length === 1 ? 0 : 1)));
    return [broadcast(fname, mats, (x, mu, sigma) => (sigma > 0 ? kernel(x, mu, sigma) : NaN))];
  };
}

const SQRT_2PI = Math.sqrt(2 * Math.PI);
const normpdfKernel = (x, mu, sigma) => { const z = (x - mu) / sigma; return Math.exp(-0.5 * z * z) / (sigma * SQRT_2PI); };
const normcdfKernel = (x, mu, sigma) => { const z = (x - mu) / sigma; return z !== z ? NaN : ndtr(z); };
const norminvKernel = (p, mu, sigma) => (p >= 0 && p <= 1 ? mu + sigma * ndtri(p) : NaN);

// ---- gamma, beta, factorial ----------------------------------------------------------------------

const needNonNegative = (fname) => (x) => (x < 0 ? bad(fname, 'os argumentos devem ser reais não negativos (para x negativo use log(abs(gamma(x)))).') : x);

function gammalnFn(args) {
  if (isComplex(args[0])) return bad('gammaln', 'não é definida para argumentos complexos.');
  const nn = needNonNegative('gammaln');
  return [unary('gammaln', args[0], { real: (x) => (x !== x ? NaN : coreGammaln(nn(x))) })];
}

function betaFn(fname, core) {
  return (args) => {
    const mats = [realMatrix(args[0], fname, 'z'), realMatrix(args[1], fname, 'w')];
    for (const M of mats) for (let k = 0; k < M.re.length; k++) if (M.re[k] < 0) bad(fname, 'z e w devem ser reais não negativos.');
    return [broadcast(fname, mats, core)];
  };
}

function factorialFn(args) {
  if (isComplex(args[0])) return bad('factorial', 'não é definida para argumentos complexos.');
  return [unary('factorial', args[0], {
    real: (x) => (x === Infinity ? Infinity : Number.isInteger(x) && x >= 0 ? coreFactorial(x) : bad('factorial', 'n deve ser um inteiro não negativo.')),
  })];
}

function nonNegInt(v, fname, what) {
  const x = toRealScalar(v, what);
  if (!Number.isInteger(x) || x < 0) bad(fname, `${what} deve ser um inteiro não negativo.`);
  return x;
}

function nchoosek(args) {
  const V = realMatrix(args[0], 'nchoosek', 'n');
  const k = nonNegInt(args[1], 'nchoosek', 'k');
  if (V.rows * V.cols === 1) {
    const n = nonNegInt(V.re[0], 'nchoosek', 'n');
    if (k > n) bad('nchoosek', 'k deve estar entre 0 e n.');
    return [coreNchoosek(n, k)];
  }
  if (!(V.rows === 1 || V.cols === 1)) bad('nchoosek', 'v deve ser um escalar (n) ou um vetor.');
  const n = V.rows * V.cols;
  if (k === 0) return [makeMatrix(1, 0)];
  if (k > n) return [makeMatrix(0, k)];
  const rows = coreNchoosek(n, k);
  if (!(rows * k <= limits.maxElements)) makeMatrix(rows === Infinity ? limits.maxElements + 1 : rows, k); // lança matrixTooLarge
  const out = makeMatrix(rows, k);
  const idx = Array.from({ length: k }, (_, i) => i);
  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < k; c++) out.re[c * rows + r] = V.re[idx[c]];
    let c = k - 1;
    while (c >= 0 && idx[c] === n - k + c) c--;
    if (c < 0) break;
    idx[c]++;
    for (let t = c + 1; t < k; t++) idx[t] = idx[t - 1] + 1;
  }
  return [canon(out)];
}

// ---- registro ------------------------------------------------------------------------------------

const common = { retClass: 'alwaysReal', onComplex: 'error' };

ENTRIES.push(
  entry({ name: 'erf', fn: realUnary('erf', nanSafe(coreErf)), ...common, doc: 'Função erro, elemento a elemento (reais): erf(Inf) = 1.', example: 'erf(0.5)' }),
  entry({ name: 'erfc', fn: realUnary('erfc', nanSafe(coreErfc)), ...common, doc: 'Função erro complementar 1 - erf(x), elemento a elemento (reais).', example: 'erfc(0.5)' }),
  entry({
    name: 'erfinv', fn: realUnary('erfinv', nanSafe(coreErfinv)), ...common,
    doc: 'Inversa de erf, para y em [-1, 1] (±1 dá ±Inf; fora do intervalo dá NaN).', example: 'erfinv(0.5)',
  }),
  entry({
    name: 'erfcinv', fn: realUnary('erfcinv', nanSafe(coreErfcinv)), ...common,
    doc: 'Inversa de erfc, para y em [0, 2] (0 dá Inf, 2 dá -Inf; fora do intervalo dá NaN).', example: 'erfcinv(0.5)',
  }),
  entry({
    name: 'normpdf', fn: normalFn('normpdf', normpdfKernel), minIn: 1, maxIn: 3, ...common,
    doc: 'Densidade da normal: normpdf(x), normpdf(x, mu, sigma) com broadcasting; sigma <= 0 dá NaN.', example: 'normpdf(0)',
  }),
  entry({
    name: 'normcdf', fn: normalFn('normcdf', normcdfKernel), minIn: 1, maxIn: 3, ...common,
    doc: 'Distribuição acumulada da normal: normcdf(x), normcdf(x, mu, sigma) com broadcasting; sigma <= 0 dá NaN.', example: 'normcdf(1.96)',
  }),
  entry({
    name: 'norminv', fn: normalFn('norminv', norminvKernel), minIn: 1, maxIn: 3, ...common,
    doc: 'Inversa da distribuição normal: norminv(p), norminv(p, mu, sigma) com broadcasting; p fora de [0, 1] ou sigma <= 0 dá NaN.', example: 'norminv(0.975)',
  }),
  entry({
    name: 'gamma', fn: realUnary('gamma', nanSafe(coreGamma)), ...common,
    doc: 'Função gama, elemento a elemento (reais); gamma(n + 1) = n!; polos dão Inf.', example: 'gamma(5)',
  }),
  entry({
    name: 'gammaln', fn: gammalnFn, ...common,
    doc: 'Logaritmo da função gama, para x >= 0 (negativo é erro, como no MATLAB); sem overflow para x grande.', example: 'gammaln(100)',
  }),
  entry({
    name: 'beta', fn: betaFn('beta', coreBeta), minIn: 2, maxIn: 2, ...common,
    doc: 'Função beta B(z, w) = gamma(z) gamma(w) / gamma(z + w), z e w >= 0, com broadcasting.', example: 'beta(2, 3)',
  }),
  entry({
    name: 'betaln', fn: betaFn('betaln', coreBetaln), minIn: 2, maxIn: 2, ...common,
    doc: 'Logaritmo da função beta, z e w >= 0, com broadcasting.', example: 'betaln(2, 3)',
  }),
  entry({
    name: 'factorial', fn: factorialFn, ...common,
    doc: 'Fatorial de inteiros não negativos, elemento a elemento; n > 170 dá Inf.', example: 'factorial(5)',
  }),
  entry({
    name: 'nchoosek', fn: nchoosek, minIn: 2, maxIn: 2, ...common,
    doc: 'nchoosek(n, k) é o coeficiente binomial; nchoosek(v, k) com vetor v lista as combinações de k elementos, uma por linha.',
    example: 'nchoosek(5, 2)',
  }),
);

/** Argumentos de exemplo para o teste de fumaça do registro (tests/script-runtime-registry.test.mjs), por nome. */
export const SAMPLES = {
  erf: [0.5], erfc: [0.5], erfinv: [0.5], erfcinv: [0.5], normpdf: [0], normcdf: [1.96, 0, 1], norminv: [0.975, 0, 1],
  gamma: [5], gammaln: [5], beta: [2, 3], betaln: [2, 3], factorial: [5], nchoosek: [5, 2],
};
