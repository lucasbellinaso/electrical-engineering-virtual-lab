// Function Registry do Script Studio: estatística descritiva, duas variáveis e histogramas.
// quantile, prctile, iqr, range, bounds, skewness, kurtosis, mad, zscore, cummax, cummin, movmean, cov, corrcoef,
// histcounts, hist. (mean, median, mode, std, var, min, max, sum, prod, cumsum, cumprod e sort ficam nos módulos
// anteriores; as funções especiais e distribuições estão em fn-special.js.) Módulo ESM puro.
//
// Convenções (o MATLAB é a referência; o Octave só é citado onde difere):
//  1. Por coluna em matrizes e ao longo da primeira dimensão não singleton em vetores; o argumento `dim` (1 ou 2) escolhe
//     a dimensão quando o MATLAB aceita. `dim` > 2 trata cada elemento como uma fatia (como as outras reduções do
//     registro); funções cujo resultado teria mais de um elemento por fatia (quantile, prctile) dão `tooManyDims` ali.
//     Vazios: um vetor vazio sem `dim` (0×0) é uma fatia vazia; `dim` explícito reduz só o que existe (0×3 por colunas dá
//     um resultado 1×3 de NaN). Fatia vazia dá NaN em tudo (nada de erro).
//  2. NaN. Como no MATLAB, `quantile`, `prctile`, `iqr`, `range`, `bounds`, `cummax` e `cummin` IGNORAM NaN (como `max` e
//     `min` do registro); `skewness`, `kurtosis`, `mad`, `zscore`, `movmean`, `cov` e `corrcoef` PROPAGAM NaN (opção padrão
//     'includenan'). As opções 'omitnan' / 'includenan', 'Endpoints', 'Normalization', 'all', vecdim e as demais de texto NÃO são
//     suportadas: qualquer argumento de texto fora do dado dá `badArgument` com essa explicação.
//  3. Só reais (double, lógico e texto como códigos): complexo dá `badArgument`, mesmo vazio. Saída sempre double.
//  4. quantile(x, p[, dim]) e prctile(x, p[, dim]): método do MATLAB e do Octave (método 5 do Octave, "Hazen": os valores
//     ordenados são os quantis em (k - 0.5)/n; interpolação linear entre eles; abaixo de 0.5/n e acima de 1 - 0.5/n o mínimo
//     e o máximo). NÃO é o método do NumPy (tipo 7) que o core usa em `quantile`/`percentile` de numeric.js. p é escalar ou
//     vetor (qualquer orientação) em [0, 1] (quantile) ou [0, 100] (prctile); o resultado tem o tamanho de x com a dimensão
//     `dim` trocada por numel(p) (x linha → linha, x coluna → coluna, x matriz → numel(p) × colunas). p é obrigatório (sem
//     a forma de um argumento e sem `quantile(x, n)` com n inteiro > 1 do MATLAB). Mediana de n par = média dos centrais.
//  5. iqr = quantil 0.75 - quantil 0.25 (mesmo método, NaN ignorado). range = max - min (NaN ignorado; [Inf Inf] dá NaN).
//     [S, L] = bounds(x[, dim]): mínimo e máximo, NaN ignorado, fatia vazia ou só NaN dá NaN.
//  6. skewness(x[, flag[, dim]]) e kurtosis(x[, flag[, dim]]): flag 1 (padrão) = momentos amostrais sem correção (M3/M2^1.5 e
//     M4/M2^2, Mk = média de (x - média)^k); flag 0 corrige o viés (n > 2 para a assimetria, n > 3 para a curtose; senão
//     NaN). Fatia CONSTANTE (todos os valores iguais) dá NaN, como o MATLAB (0/0). `[]` no lugar de flag usa o padrão.
//  7. mad(x[, opt[, dim]]): opt 0 (padrão) = desvio absoluto médio, mean(|x - mean(x)|); opt 1 = desvio absoluto mediano,
//     median(|x - median(x)|). Convenção do MATLAB (o `mad` antigo do Octave tinha outro padrão, ver README do Octave).
//  8. [Z, mu, sigma] = zscore(x[, flag[, dim]]): Z = (x - mu)/sigma por fatia; sigma = std com N-1 (flag 0, padrão) ou N
//     (flag 1). Fatia com sigma = 0 (constante ou um só elemento): Z = x - mu (divide-se por 1), e a terceira saída continua
//     sendo o desvio verdadeiro, 0.
//  9. cummax/cummin(x[, dim]), [M, I]: máximo/mínimo acumulado; NaN é ignorado (NaN iniciais ficam NaN, com índice 1); I é
//     o índice 1-based do primeiro valor que atingiu o extremo corrente. Sem as opções 'reverse' e 'omitnan'.
// 10. movmean(x, k[, dim]): média móvel centrada. k escalar inteiro ≥ 1: ímpar = (k-1)/2 antes e depois; par = k/2 antes e
//     k/2 - 1 depois (como o MATLAB); k = [nb na]: nb antes e na depois (inteiros ≥ 0). Pontas truncadas ('shrink': a média
//     usa só os elementos que existem). NaN na janela dá NaN. Janelas pequenas somam direto (resultado igual ao da soma
//     ordenada); com n·janela > 2e6 usa somas acumuladas (erro absoluto da ordem de eps·soma dos |x|, não de eps·janela).
// 11. cov(x), cov(x, y), cov(x, opt), cov(x, y, opt): normalização N - 1 (opt 0, padrão) ou N (opt 1); N = 1 dá 0. x vetor
//     (qualquer forma) é UMA variável; x matriz N×p dá a matriz p×p das colunas; cov(x, y) usa x(:) e y(:) e dá 2×2
//     (MATLAB R2018a+). Segundo argumento escalar com numel(x) > 1 é `opt` (0 ou 1); com x escalar é y.
//     cov([]) = NaN. Simétrica exata. corrcoef(x), corrcoef(x, y): matriz de correlação de Pearson; r = c_ij/√(c_ii c_jj),
//     limitada a [-1, 1]; diagonal 1 quando a variância é positiva e finita, senão NaN (variável constante), como o
//     corrcoef do MATLAB. Sem [R, P] (p-valores) nem 'Alpha', 'Rows'.
// 12. [N, edges] = histcounts(x, nbins) e histcounts(x, edges): x é tratado como x(:); NaN é ignorado; N e edges são linhas.
//     Com nbins: bordas igualmente espaçadas de min a max dos dados FINITOS (sem dados finitos: [0, 1]; dados todos iguais:
//     [v - 0.5, v + 0.5]). Com edges (estritamente crescentes, podem ser ±Inf): cada classe é [e_k, e_{k+1}), exceto a última,
//     fechada [e_{n}, e_{n+1}]; o que cai fora de [e_1, e_{n+1}] não é contado. O número de classes automático do MATLAB
//     ('auto': Scott, Freedman-Diaconis, inteiros, bordas "bonitas") NÃO é reproduzido: histcounts(x) sem segundo argumento
//     dá `badArgument`. Sem 'BinWidth', 'BinLimits', 'Normalization'.
// 13. [counts, centers] = hist(x[, nbins | centers]): x vetor; nbins = 10 por padrão; centros igualmente espaçados com a
//     convenção do MATLAB/Octave (primeiro = min + delta, último = max - delta, delta = (max - min)/(2 nbins)); dados todos
//     iguais usam centros inteiros em torno do valor; com `centers` (vetor estritamente crescente) as classes são separadas
//     pelos pontos médios, um valor exatamente num ponto médio vai para a classe de cima, a primeira classe vai até -Inf e
//     a última até +Inf. NaN é ignorado; Inf nos dados dá `badArgument` (o centro seria indefinido). counts e centers
//     são linhas. Matriz como x NÃO é suportada (use histcounts(x(:, j))). Chamada como instrução (sem saída) desenharia o
//     gráfico do MATLAB: dá `graphicsNotAvailable` até a fase 7 (campo plotsWithoutOutput).
//
// O tipo do resultado depende só dos tipos dos argumentos (requisito 2); a forma pode depender dos valores de p, dim, k e nbins.

import { fail } from './errors.js';
import { makeMatrix, canon, isComplex, toRealScalar, limits } from './value.js';
import { numeric, build, bad, dimArg, defaultDim, isEmptyArg, entry } from './fnlib.js';
import { quantileSorted, linspace as coreLinspace } from '../../core/numeric.js';

export const ENTRIES = [];

// ---- argumentos ----------------------------------------------------------------------------------

const OPTIONS_HINT = "as opções de texto ('omitnan', 'includenan', 'Endpoints', 'all', ...) não são suportadas; remova NaN antes (x(~isnan(x)))";

/** Rejeita argumentos de texto (opções do MATLAB não suportadas) nas posições que não são dados. */
function noText(args, fname, from = 1) {
  for (let k = from; k < args.length; k++) if (typeof args[k] === 'string') bad(fname, `argumento ${k + 1} é um texto: ${OPTIONS_HINT}.`);
}

/** Dado real (double, lógico ou texto como códigos); complexo, mesmo vazio, dá badArgument. */
function realData(v, fname, what = 'x') {
  const M = numeric(v, fname);
  if (M.im) bad(fname, `${what} complexo não é suportado.`);
  return M;
}

/** Argumento escalar opcional (flag, opt) restrito a `allowed`; [] usa o padrão. */
function flagArg(v, fname, what, allowed, dflt) {
  if (isComplex(v)) bad(fname, `${what} deve ser real.`);
  if (isEmptyArg(v)) return dflt;
  const x = toRealScalar(v, what);
  if (!allowed.includes(x)) bad(fname, `${what} deve ser ${allowed.join(' ou ')}${allowed.length ? ' (ou [] para o padrão)' : ''}.`);
  return x;
}

/** Vetor de probabilidades p em [0, max] como Float64Array dividido por `div` (1 para quantile, 100 para prctile). */
function probabilities(v, fname, max, div) {
  const P = realData(v, fname, 'p');
  const n = P.rows * P.cols;
  if (n === 0 || !(P.rows === 1 || P.cols === 1)) bad(fname, 'p deve ser um escalar ou um vetor não vazio.');
  const out = new Float64Array(n);
  for (let k = 0; k < n; k++) {
    const x = P.re[k];
    if (!(x >= 0 && x <= max)) bad(fname, `p deve estar em [0, ${max}] (sem NaN).`);
    out[k] = x / div;
  }
  return out;
}

// ---- fatias --------------------------------------------------------------------------------------

/** Fatias ao longo de dim (dim > 2: cada elemento é uma fatia de um elemento). */
function layout(M, dim) {
  if (dim === 1) return { count: M.rows, slices: M.cols, off: (s) => s * M.rows, step: 1 };
  if (dim === 2) return { count: M.cols, slices: M.rows, off: (s) => s, step: M.rows };
  return { count: 1, slices: M.rows * M.cols, off: (s) => s, step: 1 };
}

const sliceDim = (M, args, at, fname) => (args.length > at ? dimArg(args[at], fname) : defaultDim(M));

/**
 * Reduz cada fatia a `outLen` valores. kernel(data, o): data é uma cópia (Float64Array) que o kernel pode alterar; escreve
 * o[0..outLen-1]. Resultado: dim 1 → outLen × colunas; dim 2 → linhas × outLen; dim > 2 → mesmo tamanho (só outLen = 1).
 */
function reduceSlices(M, dim, explicit, outLen, kernel) {
  const o = new Float64Array(outLen);
  if (!explicit && M.rows === 0 && M.cols === 0) {
    kernel(new Float64Array(0), o);
    return build(outLen, 1, o.slice());
  }
  if (dim > 2 && outLen !== 1) fail('tooManyDims');
  const L = layout(M, dim);
  const [oR, oC] = dim === 1 ? [outLen, M.cols] : dim === 2 ? [M.rows, outLen] : [M.rows, M.cols];
  const out = makeMatrix(oR, oC);
  const buf = new Float64Array(L.count);
  for (let s = 0; s < L.slices; s++) {
    const off = L.off(s);
    const data = buf.slice();
    for (let p = 0; p < L.count; p++) data[p] = M.re[off + p * L.step];
    kernel(data, o);
    for (let j = 0; j < outLen; j++) {
      // posição de (fatia s, valor j) na saída
      const idx = dim === 1 ? s * outLen + j : dim === 2 ? j * M.rows + s : s;
      out.re[idx] = o[j];
    }
  }
  return canon(out);
}

/** Aplica kernel(data, outs[], s) a cada fatia; devolve nOut matrizes do tamanho de M (outs[k] tem o tamanho da fatia). */
function mapSlices(M, dim, nOut, kernel) {
  const outs = Array.from({ length: nOut }, () => makeMatrix(M.rows, M.cols));
  const L = layout(M, dim);
  const data = new Float64Array(L.count);
  const bufs = Array.from({ length: nOut }, () => new Float64Array(L.count));
  for (let s = 0; s < L.slices; s++) {
    const off = L.off(s);
    for (let p = 0; p < L.count; p++) data[p] = M.re[off + p * L.step];
    kernel(data, bufs, s);
    for (let k = 0; k < nOut; k++) for (let p = 0; p < L.count; p++) outs[k].re[off + p * L.step] = bufs[k][p];
  }
  return outs.map(canon);
}

/** Cópia ordenada dos valores que não são NaN. */
const sortedValid = (d) => d.filter((x) => x === x).sort();

function meanOf(d) {
  const n = d.length;
  if (n === 0) return NaN;
  let s = 0;
  for (let k = 0; k < n; k++) s += d[k];
  return s / n;
}

function medianOf(d) {
  const n = d.length;
  if (n === 0) return NaN;
  for (let k = 0; k < n; k++) if (d[k] !== d[k]) return NaN;
  const s = Float64Array.from(d).sort();
  return n % 2 ? s[(n - 1) / 2] : s[n / 2 - 1] === s[n / 2] ? s[n / 2] : (s[n / 2 - 1] + s[n / 2]) / 2;
}

/** [média, desvio] com N - 1 (flag 0) ou N (flag 1); um elemento dá desvio 0; vazio dá NaN. */
function meanStd(d, flag) {
  const n = d.length;
  const m = meanOf(d);
  if (n === 0) return [NaN, NaN];
  let ss = 0;
  for (let k = 0; k < n; k++) ss += (d[k] - m) * (d[k] - m);
  return [m, Math.sqrt(ss / (n === 1 ? 1 : flag === 1 ? n : n - 1))];
}

// ---- quantile, prctile, iqr, range, bounds -------------------------------------------------------

function quantileFn(fname, max, div) {
  return (args) => {
    noText(args, fname);
    const M = realData(args[0], fname);
    const p = probabilities(args[1], fname, max, div);
    const explicit = args.length > 2;
    const dim = sliceDim(M, args, 2, fname);
    return [reduceSlices(M, dim, explicit, p.length, (d, o) => {
      const v = sortedValid(d);
      for (let j = 0; j < p.length; j++) o[j] = quantileSorted(v, p[j], 5);
    })];
  };
}

function simpleReduce(fname, kernel) {
  return (args) => {
    noText(args, fname);
    const M = realData(args[0], fname);
    const explicit = args.length > 1;
    return [reduceSlices(M, sliceDim(M, args, 1, fname), explicit, 1, (d, o) => { o[0] = kernel(d); })];
  };
}

function extremes(d) {
  let lo = Infinity, hi = -Infinity, any = false;
  for (let k = 0; k < d.length; k++) {
    const x = d[k];
    if (x !== x) continue;
    any = true;
    if (x < lo) lo = x;
    if (x > hi) hi = x;
  }
  return any ? [lo, hi] : [NaN, NaN];
}

function bounds(args, nargout) {
  noText(args, 'bounds');
  const M = realData(args[0], 'bounds');
  const explicit = args.length > 1;
  const dim = sliceDim(M, args, 1, 'bounds');
  const S = reduceSlices(M, dim, explicit, 1, (d, o) => { o[0] = extremes(d)[0]; });
  return nargout > 1 ? [S, reduceSlices(M, dim, explicit, 1, (d, o) => { o[0] = extremes(d)[1]; })] : [S];
}

// ---- assimetria, curtose, desvio absoluto, escore z ----------------------------------------------

function moment(fname, order) {
  return (args) => {
    noText(args, fname);
    const M = realData(args[0], fname);
    const flag = args.length > 1 ? flagArg(args[1], fname, 'flag', [0, 1], 1) : 1;
    const explicit = args.length > 2;
    const dim = sliceDim(M, args, 2, fname);
    return [reduceSlices(M, dim, explicit, 1, (d, o) => {
      const n = d.length;
      if (n === 0) { o[0] = NaN; return; }
      let constant = true;
      for (let k = 1; k < n; k++) if (d[k] !== d[0]) { constant = false; break; }
      if (constant) { o[0] = NaN; return; }
      const m = meanOf(d);
      let c2 = 0, ck = 0;
      for (let k = 0; k < n; k++) {
        const dx = d[k] - m;
        const dx2 = dx * dx;
        c2 += dx2;
        ck += order === 3 ? dx2 * dx : dx2 * dx2;
      }
      const m2 = c2 / n;
      const mk = ck / n;
      if (order === 3) {
        const g = mk / (m2 * Math.sqrt(m2));
        o[0] = flag === 1 ? g : n > 2 ? g * Math.sqrt(n * (n - 1)) / (n - 2) : NaN;
      } else {
        const k4 = mk / (m2 * m2);
        o[0] = flag === 1 ? k4 : n > 3 ? ((n - 1) / ((n - 2) * (n - 3))) * ((n + 1) * k4 - 3 * (n - 1)) + 3 : NaN;
      }
    })];
  };
}

function mad(args) {
  noText(args, 'mad');
  const M = realData(args[0], 'mad');
  const opt = args.length > 1 ? flagArg(args[1], 'mad', 'opt', [0, 1], 0) : 0;
  const explicit = args.length > 2;
  const dim = sliceDim(M, args, 2, 'mad');
  return [reduceSlices(M, dim, explicit, 1, (d, o) => {
    const n = d.length;
    if (n === 0) { o[0] = NaN; return; }
    const c = opt === 0 ? meanOf(d) : medianOf(d);
    const dev = new Float64Array(n);
    for (let k = 0; k < n; k++) dev[k] = Math.abs(d[k] - c);
    o[0] = opt === 0 ? meanOf(dev) : medianOf(dev);
  })];
}

function zscore(args, nargout) {
  noText(args, 'zscore');
  const M = realData(args[0], 'zscore');
  const flag = args.length > 1 ? flagArg(args[1], 'zscore', 'flag', [0, 1], 0) : 0;
  const explicit = args.length > 2;
  const dim = sliceDim(M, args, 2, 'zscore');
  const [Z] = mapSlices(M, dim, 1, (d, outs) => {
    const [m, s] = meanStd(d, flag);
    const div = s === 0 ? 1 : s;
    for (let k = 0; k < d.length; k++) outs[0][k] = (d[k] - m) / div;
  });
  if (nargout <= 1) return [Z];
  const stat = (idx) => reduceSlices(M, dim, explicit, 1, (d, o) => { o[0] = meanStd(d, flag)[idx]; });
  return [Z, stat(0), stat(1)];
}

// ---- cummax, cummin ------------------------------------------------------------------------------

function cumExtremum(isMax) {
  const fname = isMax ? 'cummax' : 'cummin';
  return (args, nargout) => {
    noText(args, fname);
    const M = realData(args[0], fname);
    const dim = sliceDim(M, args, 1, fname);
    const outs = mapSlices(M, dim, nargout > 1 ? 2 : 1, (d, bufs) => {
      let best = NaN, at = 1;
      for (let k = 0; k < d.length; k++) {
        const x = d[k];
        if (x === x && (best !== best || (isMax ? x > best : x < best))) { best = x; at = k + 1; }
        bufs[0][k] = best;
        if (bufs.length > 1) bufs[1][k] = best === best ? at : 1;
      }
    });
    return outs;
  };
}

// ---- movmean -------------------------------------------------------------------------------------

const MOV_DIRECT_LIMIT = 2e6; // n·janela acima disso usa somas acumuladas

function windowArg(v) {
  const W = realData(v, 'movmean', 'k');
  const n = W.rows * W.cols;
  const isInt = (x) => Number.isInteger(x);
  if (n === 1) {
    const k = W.re[0];
    if (!isInt(k) || k < 1) bad('movmean', 'k deve ser um inteiro positivo.');
    return k % 2 ? [(k - 1) / 2, (k - 1) / 2] : [k / 2, k / 2 - 1];
  }
  if (n === 2 && (W.rows === 1 || W.cols === 1)) {
    const [nb, na] = [W.re[0], W.re[1]];
    if (!isInt(nb) || !isInt(na) || nb < 0 || na < 0) bad('movmean', '[nb na] deve conter inteiros não negativos.');
    return [nb, na];
  }
  return bad('movmean', 'k deve ser um escalar inteiro positivo ou um vetor [nb na].');
}

function movmean(args) {
  noText(args, 'movmean', 2);
  const M = realData(args[0], 'movmean');
  const [nb, na] = windowArg(args[1]);
  const dim = sliceDim(M, args, 2, 'movmean');
  const [R] = mapSlices(M, dim, 1, (d, outs) => {
    const n = d.length;
    const out = outs[0];
    if (n === 0) return;
    if (n * (nb + na + 1) <= MOV_DIRECT_LIMIT) {
      for (let i = 0; i < n; i++) {
        const lo = Math.max(0, i - nb);
        const hi = Math.min(n - 1, i + na);
        let s = 0;
        for (let k = lo; k <= hi; k++) s += d[k];
        out[i] = s / (hi - lo + 1);
      }
      return;
    }
    // Somas acumuladas dos valores finitos e contadores de NaN, +Inf e -Inf (propagam como na soma direta).
    const P = new Float64Array(n + 1);
    const cNaN = new Int32Array(n + 1), cPos = new Int32Array(n + 1), cNeg = new Int32Array(n + 1);
    for (let k = 0; k < n; k++) {
      const x = d[k];
      const fin = Number.isFinite(x);
      P[k + 1] = P[k] + (fin ? x : 0);
      cNaN[k + 1] = cNaN[k] + (x !== x ? 1 : 0);
      cPos[k + 1] = cPos[k] + (x === Infinity ? 1 : 0);
      cNeg[k + 1] = cNeg[k] + (x === -Infinity ? 1 : 0);
    }
    for (let i = 0; i < n; i++) {
      const lo = Math.max(0, i - nb);
      const hi = Math.min(n - 1, i + na) + 1;
      const pos = cPos[hi] - cPos[lo], neg = cNeg[hi] - cNeg[lo];
      if (cNaN[hi] - cNaN[lo] > 0 || (pos > 0 && neg > 0)) out[i] = NaN;
      else if (pos > 0) out[i] = Infinity;
      else if (neg > 0) out[i] = -Infinity;
      else out[i] = (P[hi] - P[lo]) / (hi - lo);
    }
  });
  return [R];
}

// ---- cov, corrcoef -------------------------------------------------------------------------------

/** Colunas de dados (variáveis) de cov/corrcoef: [x] ou [x(:), y(:)] ou as colunas de uma matriz. */
function variables(fname, X, Y) {
  if (Y === null) {
    const vec = X.rows === 1 || X.cols === 1 || (X.rows === 0 && X.cols === 0);
    if (vec) return { N: X.rows * X.cols, cols: [X.re] };
    const cols = [];
    for (let j = 0; j < X.cols; j++) cols.push(X.re.subarray(j * X.rows, (j + 1) * X.rows));
    return { N: X.rows, cols };
  }
  if (X.rows * X.cols !== Y.rows * Y.cols) bad(fname, 'x e y devem ter o mesmo número de elementos.');
  return { N: X.rows * X.cols, cols: [X.re, Y.re] };
}

/** Matriz de covariância das colunas (p × p), simétrica exata; opt 0 = N - 1, 1 = N (N = 1 usa 1). */
function covarianceOf({ N, cols }, opt) {
  const p = cols.length;
  const C = makeMatrix(p, p);
  const mu = cols.map((c) => meanOf(c.subarray(0, N)));
  const den = N === 0 ? NaN : N === 1 ? 1 : opt === 1 ? N : N - 1;
  for (let i = 0; i < p; i++) {
    for (let j = i; j < p; j++) {
      let s = 0;
      for (let k = 0; k < N; k++) s += (cols[i][k] - mu[i]) * (cols[j][k] - mu[j]);
      C.re[j * p + i] = s / den;
      C.re[i * p + j] = s / den;
    }
  }
  return C;
}

function cov(args) {
  noText(args, 'cov', 1);
  const X = realData(args[0], 'cov');
  let Y = null;
  let opt = 0;
  if (args.length === 2) {
    const second = numeric(args[1], 'cov');
    if (second.im) bad('cov', 'o segundo argumento deve ser real.');
    if (second.rows * second.cols === 1 && X.rows * X.cols > 1) opt = flagArg(args[1], 'cov', 'opt', [0, 1], 0);
    else Y = second;
  } else if (args.length === 3) {
    Y = realData(args[1], 'cov', 'y');
    opt = flagArg(args[2], 'cov', 'opt', [0, 1], 0);
  }
  return [canon(covarianceOf(variables('cov', X, Y), opt))];
}

function corrcoef(args) {
  noText(args, 'corrcoef', 1);
  const X = realData(args[0], 'corrcoef');
  const Y = args.length > 1 ? realData(args[1], 'corrcoef', 'y') : null;
  const C = covarianceOf(variables('corrcoef', X, Y), 0);
  const p = C.rows;
  const R = makeMatrix(p, p);
  for (let i = 0; i < p; i++) {
    for (let j = 0; j < p; j++) {
      if (i === j) {
        const v = C.re[i * p + i];
        R.re[i * p + i] = v > 0 && Number.isFinite(v) ? 1 : NaN;
      } else {
        const r = C.re[j * p + i] / Math.sqrt(C.re[i * p + i] * C.re[j * p + j]);
        R.re[j * p + i] = r > 1 ? 1 : r < -1 ? -1 : r;
      }
    }
  }
  return [canon(R)];
}

// ---- histcounts, hist ----------------------------------------------------------------------------

/** Quantidade de classes (inteiro ≥ 1) respeitando o limite de elementos. */
function binCount(v, fname) {
  const n = toRealScalar(v, 'nbins');
  if (!Number.isInteger(n) || n < 1) bad(fname, 'nbins deve ser um inteiro positivo.');
  if (n + 1 > limits.maxElements) makeMatrix(1, n + 1); // lança matrixTooLarge
  return n;
}

/** Menor e maior dados finitos (NaN e Inf ignorados); sem dados: [0, 1]. */
function finiteRange(X) {
  let lo = Infinity, hi = -Infinity;
  for (let k = 0; k < X.re.length; k++) {
    const x = X.re[k];
    if (Number.isFinite(x)) { if (x < lo) lo = x; if (x > hi) hi = x; }
  }
  return lo > hi ? [0, 1] : [lo, hi];
}

/** Índice da classe de x (0-based) em bordas crescentes, ou -1 se fora; a última classe é fechada. */
function binIndex(edges, x) {
  const m = edges.length - 1;
  if (!(x >= edges[0]) || x > edges[m]) return -1;
  if (x === edges[m]) return m - 1;
  let lo = 0, hi = m;
  while (hi - lo > 1) {
    const mid = (lo + hi) >> 1;
    if (edges[mid] <= x) lo = mid; else hi = mid;
  }
  return lo;
}

function histcounts(args, nargout) {
  noText(args, 'histcounts');
  const X = realData(args[0], 'histcounts');
  if (args.length < 2) bad('histcounts', 'informe nbins ou as bordas: histcounts(x, nbins) ou histcounts(x, edges); o número automático de classes do MATLAB não é reproduzido.');
  const B = realData(args[1], 'histcounts', 'nbins/edges');
  let edges;
  if (B.rows * B.cols === 1) {
    const n = binCount(B.re[0], 'histcounts');
    let [lo, hi] = finiteRange(X);
    if (lo === hi) { lo -= 0.5; hi += 0.5; }
    if (!Number.isFinite(hi - lo)) bad('histcounts', 'a amplitude dos dados é grande demais para dividir em classes.');
    edges = Float64Array.from(coreLinspace(lo, hi, n + 1));
  } else {
    if (B.rows * B.cols < 2 || !(B.rows === 1 || B.cols === 1)) bad('histcounts', 'edges deve ser um vetor com pelo menos 2 bordas.');
    edges = B.re;
    for (let k = 0; k < edges.length; k++) {
      if (edges[k] !== edges[k]) bad('histcounts', 'edges não pode ter NaN.');
      if (k > 0 && !(edges[k] > edges[k - 1])) bad('histcounts', 'edges deve ser estritamente crescente.');
    }
  }
  const counts = makeMatrix(1, edges.length - 1);
  for (let k = 0; k < X.re.length; k++) {
    const i = binIndex(edges, X.re[k]);
    if (i >= 0) counts.re[i]++;
  }
  const outs = [canon(counts)];
  if (nargout > 1) outs.push(build(1, edges.length, Float64Array.from(edges)));
  return outs;
}

function hist(args, nargout) {
  noText(args, 'hist');
  const X = realData(args[0], 'hist');
  if (!(X.rows === 1 || X.cols === 1 || (X.rows === 0 && X.cols === 0))) bad('hist', 'x deve ser um vetor (para matriz, use histcounts(x(:, j))).');
  for (let k = 0; k < X.re.length; k++) if (X.re[k] === Infinity || X.re[k] === -Infinity) bad('hist', 'x não pode ter Inf.');
  let centers;
  if (args.length < 2) centers = null;
  else {
    const B = realData(args[1], 'hist', 'nbins/centers');
    if (B.rows * B.cols !== 1) {
      if (B.rows * B.cols === 0 || !(B.rows === 1 || B.cols === 1)) bad('hist', 'centers deve ser um vetor não vazio.');
      for (let k = 0; k < B.re.length; k++) if (!(B.re[k] > (k ? B.re[k - 1] : -Infinity)) || !Number.isFinite(B.re[k])) bad('hist', 'centers deve ser finito e estritamente crescente.');
      centers = Float64Array.from(B.re);
    }
  }
  if (!centers) {
    const n = args.length < 2 ? 10 : binCount(args[1], 'hist');
    let [lo, hi] = finiteRange(X);
    if (lo === hi) { lo -= Math.floor(n / 2) + 0.5; hi += Math.ceil(n / 2) - 0.5; }
    if (!Number.isFinite(hi - lo)) bad('hist', 'a amplitude dos dados é grande demais para dividir em classes.');
    const delta = (hi - lo) / n / 2;
    centers = Float64Array.from(coreLinspace(lo + delta, hi - delta, n));
  }
  const m = centers.length;
  const mids = new Float64Array(Math.max(m - 1, 0));
  for (let k = 0; k < m - 1; k++) mids[k] = (centers[k] + centers[k + 1]) / 2;
  const counts = makeMatrix(1, m);
  for (let k = 0; k < X.re.length; k++) {
    const x = X.re[k];
    if (x !== x) continue;
    let lo = 0, hi = mids.length; // número de pontos médios <= x
    while (lo < hi) { const mid = (lo + hi) >> 1; if (mids[mid] <= x) lo = mid + 1; else hi = mid; }
    counts.re[lo]++;
  }
  return nargout > 1 ? [canon(counts), build(1, m, centers)] : [canon(counts)];
}

// ---- registro ------------------------------------------------------------------------------------

const common = { retClass: 'alwaysReal', onComplex: 'error' };

ENTRIES.push(
  entry({
    name: 'quantile', fn: quantileFn('quantile', 1, 1), minIn: 2, maxIn: 3, ...common,
    doc: 'Quantis por coluna (ou ao longo de dim), p em [0,1], método do MATLAB/Octave (interpolação linear entre os pontos médios das posições); NaN é ignorado.',
    example: 'quantile([1 2 3 4], [0.25 0.5 0.75])',
  }),
  entry({
    name: 'prctile', fn: quantileFn('prctile', 100, 100), minIn: 2, maxIn: 3, ...common,
    doc: 'Percentis por coluna (ou ao longo de dim), p em [0,100]; mesmo método e tratamento de NaN de quantile.',
    example: 'prctile([1 2 3 4], 50)',
  }),
  entry({
    name: 'iqr', fn: simpleReduce('iqr', (d) => { const v = sortedValid(d); return quantileSorted(v, 0.75, 5) - quantileSorted(v, 0.25, 5); }),
    minIn: 1, maxIn: 2, ...common,
    doc: 'Intervalo interquartil (quantil 0,75 menos quantil 0,25) por coluna ou ao longo de dim; NaN é ignorado.',
    example: 'iqr([1 2 3 4 5 6 7 8])',
  }),
  entry({
    name: 'range', fn: simpleReduce('range', (d) => { const [lo, hi] = extremes(d); return hi - lo; }), minIn: 1, maxIn: 2, ...common,
    doc: 'Amplitude (máximo menos mínimo) por coluna ou ao longo de dim; NaN é ignorado.', example: 'range([4 9 1 7])',
  }),
  entry({
    name: 'bounds', fn: bounds, minIn: 1, maxIn: 2, maxOut: 2, ...common,
    doc: '[S, L] = bounds(x): mínimo e máximo por coluna (ou ao longo de dim); NaN é ignorado.', example: '[s, l] = bounds([4 9 1 7])',
  }),
  entry({
    name: 'skewness', fn: moment('skewness', 3), minIn: 1, maxIn: 3, ...common,
    doc: 'Assimetria por coluna: skewness(x, flag, dim); flag 1 (padrão) sem correção de viés, 0 com correção. NaN se propaga; dado constante dá NaN.',
    example: 'skewness([1 2 3 10])',
  }),
  entry({
    name: 'kurtosis', fn: moment('kurtosis', 4), minIn: 1, maxIn: 3, ...common,
    doc: 'Curtose por coluna (normal = 3): kurtosis(x, flag, dim); flag 1 (padrão) sem correção de viés, 0 com correção. NaN se propaga; dado constante dá NaN.',
    example: 'kurtosis([1 2 3 10])',
  }),
  entry({
    name: 'mad', fn: mad, minIn: 1, maxIn: 3, ...common,
    doc: 'Desvio absoluto por coluna: mad(x, opt, dim); opt 0 (padrão) é o desvio absoluto médio, 1 o mediano. NaN se propaga.',
    example: 'mad([1 2 3 10])',
  }),
  entry({
    name: 'zscore', fn: zscore, minIn: 1, maxIn: 3, maxOut: 3, ...common,
    doc: '[Z, mu, sigma] = zscore(x, flag, dim): (x - média)/desvio por coluna; flag 0 (padrão) usa N-1, 1 usa N; desvio nulo divide por 1.',
    example: '[z, mu, sigma] = zscore([1 2 3 4])',
  }),
  entry({
    name: 'cummax', fn: cumExtremum(true), minIn: 1, maxIn: 2, maxOut: 2, ...common,
    doc: 'Máximo acumulado por coluna (ou ao longo de dim); [M, I] também dá os índices. NaN é ignorado.', example: 'cummax([1 3 2 5 4])',
  }),
  entry({
    name: 'cummin', fn: cumExtremum(false), minIn: 1, maxIn: 2, maxOut: 2, ...common,
    doc: 'Mínimo acumulado por coluna (ou ao longo de dim); [M, I] também dá os índices. NaN é ignorado.', example: 'cummin([5 3 4 1 2])',
  }),
  entry({
    name: 'movmean', fn: movmean, minIn: 2, maxIn: 3, ...common,
    doc: 'Média móvel centrada com janela k (ou [antes depois]); nas pontas a janela é truncada. NaN na janela dá NaN.',
    example: 'movmean([1 2 3 4 5], 3)',
  }),
  entry({
    name: 'cov', fn: cov, minIn: 1, maxIn: 3, ...common,
    doc: 'Covariância: cov(x) (variância de vetor, matriz p×p para matriz N×p), cov(x, y) (2×2), cov(x, opt) e cov(x, y, opt); opt 0 usa N-1, 1 usa N.',
    example: 'cov([1 2 3 4], [2 4 5 9])',
  }),
  entry({
    name: 'corrcoef', fn: corrcoef, minIn: 1, maxIn: 2, ...common,
    doc: 'Coeficientes de correlação de Pearson: corrcoef(x) (matriz p×p das colunas) ou corrcoef(x, y) (2×2).',
    example: 'corrcoef([1 2 3 4], [2 4 5 9])',
  }),
  entry({
    name: 'histcounts', fn: histcounts, minIn: 1, maxIn: 2, maxOut: 2, ...common,
    doc: '[N, edges] = histcounts(x, nbins) ou histcounts(x, edges): contagens por classe [e_k, e_k+1), a última fechada; NaN é ignorado. Sem número automático de classes.',
    example: '[n, e] = histcounts([1 2 2 3 3 3], 3)',
  }),
  entry({
    name: 'hist', fn: hist, minIn: 1, maxIn: 2, maxOut: 2, ...common, plotsWithoutOutput: '[counts, centers] = hist(x, nbins)',
    doc: '[counts, centers] = hist(x, nbins) (10 por padrão) ou hist(x, centers): contagens por centro de classe, sem desenhar.',
    example: '[c, x] = hist([1 2 2 3 3 3], 3)',
  }),
);

const rowV = (...x) => build(1, x.length, Float64Array.from(x));

/** Argumentos de exemplo para o teste de fumaça do registro (tests/script-runtime-registry.test.mjs), por nome. */
export const SAMPLES = {
  quantile: [rowV(1, 2, 3, 4), 0.5], prctile: [rowV(1, 2, 3, 4), 50], iqr: [rowV(1, 2, 3, 4)], range: [rowV(1, 2, 3, 4)],
  bounds: [rowV(1, 2, 3, 4)], skewness: [rowV(1, 2, 3, 10)], kurtosis: [rowV(1, 2, 3, 10)], mad: [rowV(1, 2, 3, 10)],
  zscore: [rowV(1, 2, 3, 4)], cummax: [rowV(1, 3, 2)], cummin: [rowV(3, 1, 2)], movmean: [rowV(1, 2, 3, 4, 5), 3],
  cov: [rowV(1, 2, 3, 4), rowV(2, 4, 5, 9)], corrcoef: [rowV(1, 2, 3, 4), rowV(2, 4, 5, 9)],
  histcounts: [rowV(1, 2, 2, 3), 3], hist: [rowV(1, 2, 2, 3), 3],
};
