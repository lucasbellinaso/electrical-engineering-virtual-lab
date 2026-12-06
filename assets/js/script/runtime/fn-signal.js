// Function Registry do Script Studio: polinômios, sinais e funções numéricas sobre o core (polynomial.js, residue.js, signal.js, eigen.js): roots, poly, polyval, polyfit, polyder, polyint, conv, deconv, residue, fft, ifft, fftshift, ifftshift, filter, butter, filtfilt, unwrap, xcorr, freqz, janelas (hamming, hann, blackman), std, var, median, mode, trapz, cumtrapz, diff, interp1, logspace, meshgrid.
// Módulo ESM puro. Formato das entradas e utilitários em fnlib.js; ver o comentário inicial de registry.js.
//
// O core trabalha com vetores JS; aqui ficam os adaptadores: orientação linha/coluna do MATLAB, operação por coluna em
// matrizes, argumento `dim`, tipos real/complexo e erros pt-BR (RangeError/TypeError do core viram `badArgument`).
//
// Divergências deliberadas / decisões (seguimos o MATLAB onde o Octave difere):
//  1. Polinômios são vetores (linha ou coluna); matriz não vetor dá `badArgument`. roots, residue, deconv, polyfit e
//     poly de matriz exigem coeficientes REAIS e finitos (complexo dá `badArgument`); polyval, polyder, polyint, conv e
//     poly de vetor de raízes aceitam complexos. roots usa Aberth (core): raízes com |Im| < 1e-7·(1+|Re|) saem reais
//     (a precisão de raízes múltiplas é da ordem de 1e-8, como no MATLAB). Zeros à esquerda exatos são descartados;
//     raízes nulas (zeros à direita) vão para o fim do vetor. A ordem das demais raízes é a do algoritmo do core.
//  2. roots é sempre complexa (coluna n×1, 0×0 se o grau é 0); com NaN/Inf dá erro. poly(r) de vetor real é real; de
//     vetor complexo é SEMPRE complexo (sem colapso para real, mesmo se conjugado); poly(A) exige A real.
//  3. polyfit(x, y, n) devolve só p (linha). Não há struct, então [p, S, mu] não existe (tooManyOutputs). n ≥ número de
//     pontos distintos de x é erro (o MATLAB dá aviso e uma solução subdeterminada).
//  4. deconv: [q, r] com r do MESMO tamanho de b (zeros à esquerda), como o MATLAB; o divisor não pode começar por zero.
//     polyder(b, a) com 2 saídas devolve [q, d], derivada de b/a, com zeros à esquerda removidos.
//  5. residue(b, a) devolve [r, p, k] com r e p colunas complexas (sempre complexas) e k linha real (0×0 se não há termo
//     direto). Polos repetidos são agrupados pela tolerância do core (1e-3, valor 'avg') e ordenados por módulo; a ordem
//     pode diferir da do MATLAB. Não há a 4ª saída `e`.
//  6. conv(u, v): saída com a orientação de u (a de v se u é escalar). 'same' devolve a parte central de tamanho de u
//     começando em ceil((length(v)-1)/2) (como o MATLAB e o Octave; o numpy difere para v de comprimento par);
//     'valid' dá length(u)-length(v)+1 elementos, ou vazio se v é maior.
//  7. fft/ifft operam por coluna (primeira dimensão não singleton) e aceitam (x, N, dim); N completa com zeros ou trunca.
//     O resultado é SEMPRE complexo, também em ifft de espectro conjugado simétrico (o MATLAB devolve real nesse caso).
//     Uma fatia com NaN ou Inf dá NaN em toda a fatia. Só 2-D: dim > 2 com N ≠ 1 dá `tooManyDims`. fftshift/ifftshift:
//     vetor desloca o próprio eixo, matriz desloca as duas dimensões, com dim só ela; o resultado é double.
//  8. filter(b, a, x, zi, dim): filtra a primeira dimensão não singleton (forma direta II transposta, a(1) ≠ 0, normaliza
//     por a(1)). zi (vetor, ou uma coluna por sinal) tem max(length(a), length(b)) - 1 elementos por sinal; zf é
//     max-1 × nº de sinais (coluna para vetor). Complexo se b, a, x ou zi forem complexos. NaN/Inf na entrada é erro
//     (o core exige valores finitos; o MATLAB propagaria NaN).
//  9. unwrap(p, cutoff, dim): real; cutoff padrão π (salto ≥ cutoff é corrigido, como o MATLAB e np.unwrap).
// 10. Janelas hamming/hann/blackman(N, flag): coluna N×1, 'symmetric' (padrão; hann com extremos nulos) ou 'periodic';
//     N deve ser inteiro ≥ 0 (o MATLAB arredonda); N = 1 dá 1; N = 0 dá 0×1.
// 11. std/var(x, w, dim): w = 0 (N-1, padrão), 1 (N) ou [] (0); pesos vetoriais não são suportados; complexo usa |x - média|²
//     (resultado real). Segunda saída = média (complexa se a entrada é). N = 1 dá 0; vazio dá NaN (0×0 sem dim dá escalar,
//     como sum/mean). NaN se propaga. Sem as opções 'omitnan', 'all', vecdim.
// 12. median: real; NaN propaga (padrão do MATLAB); vazio dá NaN; número par de elementos dá a média dos dois centrais.
//     mode: real; devolve o menor dos mais frequentes; [m, f] com a frequência; NaN é ignorado, e vazio ou só NaN dá NaN
//     com f = 0 (sem a 3ª saída em célula).
// 13. diff(x, n, dim): sem dim, quando a dimensão se esgota (tamanho 1) continua na próxima não singleton e, esgotadas
//     todas, devolve 0×0 (diff(5) é []). Com dim, o tamanho nessa dimensão cai a max(0, tamanho - n); dim > 2 dá `tooManyDims`.
// 14. trapz/cumtrapz(y), (x, y), (y, dim), (x, y, dim): x é vetor com o comprimento de y ao longo de dim, ou do tamanho de
//     y; y pode ser complexo. Menos de 2 pontos dá 0. trapz de 0×0 dá 0.
// 15. interp1(x, y, xi, método, 'extrap' | valor): 'linear' (padrão), 'nearest' (empate vai para o ponto de cima),
//     'previous', 'next' e 'spline' (not-a-knot, como o MATLAB); sem 'pchip', 'cubic', 'makima'. Fora de [x(1), x(end)]
//     dá NaN (ou o valor dado); 'extrap' prolonga o polinômio extremo (linear/spline), o vizinho mais próximo (nearest) ou
//     o último ponto (previous à direita, next à esquerda; no outro lado continua NaN). x é ordenado se preciso e
//     deve ter pontos únicos e ≥ 2 pontos. y vetor dá saída no formato de xi; y matriz (colunas) dá numel(xi) × colunas.
//     Só real. interp1(y, xi) usa x = 1:n.
// 16. logspace(a, b, n): n padrão 50, truncado; n = 1 dá 10^b; n < 1 dá 1×0. a e b reais.
// 17. meshgrid(x, y) e meshgrid(x): só 2-D (sem z); x e y reais, qualquer forma (usa x(:) e y(:)).
// 18. Sem tipos inteiros nem 'single': tudo double. Texto e lógico viram double nas funções numéricas.
// 19. xcorr(x), xcorr(x, y), xcorr(x, maxlag), xcorr(x, y, maxlag) e, no fim, o modo 'none' (padrão), 'biased', 'unbiased' ou
//     'coeff'; [r, lags] = xcorr(...). Definição r(m) = Σ x(n+m)·conj(y(n)) (core/signal.js xcorr), vetores de comprimentos
//     diferentes são completados com zeros no fim, maxlag padrão = max(length(x), length(y)) - 1 e deve ser inteiro ≥ 0.
//     Um segundo argumento ESCALAR é maxlag (como no MATLAB), um vetor é y. r é linha só se x e y (ou só x, na
//     autocorrelação) são linhas; senão coluna. lags é sempre linha (-maxlag:maxlag). Complexo suportado (resultado complexo
//     se alguma entrada é). NÃO suportado: matrizes (multicanal: x deve ser vetor), 'normalized', 'ComparisonMethod'. 'coeff' com
//     energia nula dá NaN (0/0). O formato de r (linha/coluna) e dos casos de borda ainda não foi conferido no Octave: ver os
//     casos P2 em tests/script-studio/octave/cases.mjs.
// 20. [h, w] = freqz(b, a, n), freqz(b), freqz(b, a), freqz(b, a, w) (core/signal.js freqz): n pontos em [0, π) (padrão 512, não
//     inclui π) ou o vetor de frequências w (rad/amostra, ≥ 2 elementos; um escalar é sempre n). h e w são colunas; h é sempre
//     complexo (retClass 'alwaysComplex'), w real. a não é normalizada por a(1). Sem 'whole', sem a frequência de amostragem
//     fs (w sai em rad/amostra) e sem filtros em seções (SOS) ou sys. Sem argumentos de saída é um gráfico no MATLAB: o
//     Script Studio dá erro até a fase 7 (campo plotsWithoutOutput do registro, ver registry.js).
// 21. [b, a] = butter(n, Wn[, tipo][, 's']) (core/signal.js butter): protótipo analógico de Butterworth (polos -exp(jπm/2n), sem zeros),
//     transformação de banda (lp2lp/lp2hp/lp2bp/lp2bs em zpk) e, no caso digital, bilinear com pré-distorção ω = 4·tan(πWn/2) (Wn
//     normalizado à frequência de Nyquist, em (0, 1)); 's' dá o filtro analógico (Wn em rad/s, > 0). Tipos 'low' (padrão com
//     escalar), 'high', 'bandpass' (padrão com [W1 W2], ordem 2n) e 'stop'; 'bandpass'/'stop' exigem [W1 W2] com W1 < W2. b e a
//     saem em linha, a(1) = 1. Só 1 ou 2 saídas: [z, p, k] NÃO é suportado, porque o tipo da 1ª saída dependeria de nargout
//     (b real contra z complexo) e o tipo do resultado só pode depender dos tipos dos argumentos; use roots(b), roots(a). Sem a
//     forma [A, B, C, D]. n inteiro de 1 a 500. Referência: scipy.signal.butter (mesma convenção), erro relativo ≤ 5e-15 nos
//     casos testados; casos marcados para o Octave em tests/script-studio/octave/cases.mjs.
// 22. y = filtfilt(b, a, x) (core/signal.js filtfilt): fase zero, só real. Reflexão ímpar de 3·(max(length(a), length(b)) - 1) amostras
//     em cada borda (convenção do MATLAB; o scipy usa 3·max(...)) e estado inicial de regime zi = lfilter_zi (sistema
//     (I - Aᵀ)zi = b(2:end) - a(2:end)b(1)) vezes a primeira amostra do sinal estendido, nas duas passagens: é a variante simples
//     do scipy, não o método de Gustafsson completo do MATLAB (que escolhe condições iniciais que igualam as duas passagens). x deve ter MAIS
//     amostras que o padlen (senão erro); matriz filtra por coluna; sem o argumento 'padtype'/'padlen' e sem SOS. a com soma zero
//     (polo em z = 1) dá erro.

import { fail } from './errors.js';
import { makeMatrix, canon, toRealScalar, numelOf, isComplex, complexScalar, limits } from './value.js';
import { numeric, build, bad, dimArg, defaultDim, isEmptyArg, entry } from './fnlib.js';
import { aberth, polyFromRoots, polyder as corePolyder, polyint as corePolyint, polyfit as corePolyfit, deconv as coreDeconv } from '../../core/polynomial.js';
import { residue as coreResidue } from '../../core/residue.js';
import { fft as coreFft, ifft as coreIfft, lfilter, filtfilt as coreFiltfilt, butter as coreButter, xcorr as coreXcorr, freqz as coreFreqz, hamming as coreHamming, hann as coreHann, blackman as coreBlackman } from '../../core/signal.js';
import { eigvals } from '../../core/eigen.js';

export const ENTRIES = [];

// ---- utilidades locais ---------------------------------------------------------------------------

const alloc = (r, c, cplx = false) => makeMatrix(r, c, null, cplx ? true : null);
const isStr = (v) => typeof v === 'string';

/** Executa um núcleo do core convertendo RangeError/TypeError em badArgument. */
function core(fname, f) {
  try { return f(); } catch (e) {
    if (e instanceof RangeError || e instanceof TypeError) return bad(fname, e.message);
    throw e;
  }
}

/** Vetor (linha, coluna, escalar ou 0×0) como matriz; senão badArgument. */
function vectorArg(v, fname, what) {
  const M = numeric(v, fname);
  if (!(M.rows === 1 || M.cols === 1 || (M.rows === 0 && M.cols === 0))) bad(fname, `${what} deve ser um vetor.`);
  return M;
}

function needFinite(M, fname, what) {
  for (let k = 0; k < M.re.length; k++) {
    if (!Number.isFinite(M.re[k]) || (M.im && !Number.isFinite(M.im[k]))) bad(fname, `${what} não pode conter NaN nem Inf.`);
  }
}

function needReal(M, fname, what) {
  if (M.im) bad(fname, `${what} complexo não é suportado.`);
  return M;
}

const len = (M) => M.rows * M.cols;
/** Argumento auxiliar (cutoff, n, S...) que deve ser real, mesmo vazio: um complexo vazio não pode ser ignorado em silêncio. */
const realAux = (v, fname, what) => { if (isComplex(v)) bad(fname, `${what} deve ser real.`); return v; };
/** Vetor linha (row=true) ou coluna com os dados; im opcional. */
const vecOut = (row, re, im = null) => (row ? build(1, re.length, re, im) : build(re.length, 1, re, im));
const emptyLike = (row) => (row ? build(1, 0) : build(0, 1));
const intArg = (v, fname, what, min = 0) => {
  const x = toRealScalar(v, what);
  if (!Number.isInteger(x) || x < min) bad(fname, `${what} deve ser um inteiro ≥ ${min}.`);
  return x;
};
const copyOf = (M) => build(M.rows, M.cols, M.re.slice(), M.im ? M.im.slice() : null);

/** Fatias ao longo de dim (dim > 2: fatias de um elemento). */
function layout(M, dim) {
  if (dim === 1) return { count: M.rows, slices: M.cols, off: (s) => s * M.rows, step: 1 };
  if (dim === 2) return { count: M.cols, slices: M.rows, off: (s) => s, step: M.rows };
  return { count: 1, slices: M.rows * M.cols, off: (s) => s, step: 1 };
}

/** Reduz cada fatia a um escalar. kernel(re, im, o) escreve o.re (e o.im se cplxOut). */
function reduce(M, dim, explicit, cplxOut, kernel) {
  const o = { re: 0, im: 0 };
  if (!explicit && M.rows === 0 && M.cols === 0) {
    kernel(new Float64Array(0), null, o);
    return build(1, 1, Float64Array.of(o.re), cplxOut ? Float64Array.of(o.im) : null);
  }
  const L = layout(M, dim);
  const [oR, oC] = dim === 1 ? [1, M.cols] : dim === 2 ? [M.rows, 1] : [M.rows, M.cols];
  const out = alloc(oR, oC, cplxOut);
  const bre = new Float64Array(L.count);
  const bim = M.im ? new Float64Array(L.count) : null;
  for (let s = 0; s < L.slices; s++) {
    const off = L.off(s);
    for (let p = 0; p < L.count; p++) {
      bre[p] = M.re[off + p * L.step];
      if (bim) bim[p] = M.im[off + p * L.step];
    }
    o.im = 0;
    kernel(bre, bim, o);
    out.re[s] = o.re;
    if (cplxOut) out.im[s] = o.im;
  }
  return canon(out);
}

// ---- polinômios ----------------------------------------------------------------------------------

function stripLeadingZeros(re, im) {
  let s = 0;
  while (s < re.length - 1 && re[s] === 0 && (!im || im[s] === 0)) s++;
  return s;
}

function roots(args) {
  const M = vectorArg(args[0], 'roots', 'p');
  needReal(M, 'roots', 'p (coeficientes)');
  needFinite(M, 'roots', 'p');
  const p = Array.from(M.re);
  let a = 0;
  while (a < p.length && p[a] === 0) a++;
  let z = p.length;
  while (z > a && p[z - 1] === 0) z--;
  const nz = p.length - z; // raízes nulas
  const mid = p.slice(a, z);
  const n = mid.length - 1;
  const found = [];
  if (n === 1) found.push([-mid[1] / mid[0], 0]);
  else if (n === 2) {
    const b = mid[1] / mid[0], c = mid[2] / mid[0], disc = b * b - 4 * c;
    if (disc >= 0) {
      const q = -(b + (b >= 0 ? 1 : -1) * Math.sqrt(disc)) / 2;
      found.push([q, 0], [q !== 0 ? c / q : 0, 0]);
    } else found.push([-b / 2, Math.sqrt(-disc) / 2], [-b / 2, -Math.sqrt(-disc) / 2]);
  } else if (n >= 3) found.push(...core('roots', () => aberth(mid.map((v) => v / mid[0]), n)));
  const total = found.length + nz;
  const out = alloc(total, total === 0 ? 0 : 1, true);
  found.forEach(([r, i], k) => { out.re[k] = r; out.im[k] = i; });
  return [canon(out)];
}

function poly(args) {
  const M = numeric(args[0], 'poly');
  needFinite(M, 'poly', 'a entrada');
  const n = len(M);
  if (n === 0) return [M.im ? complexScalar(1, 0) : 1]; // poly([]) = 1; entrada complexa dá resultado complexo
  if (M.rows !== 1 && M.cols !== 1) {
    if (M.rows !== M.cols) bad('poly', 'a entrada deve ser um vetor ou uma matriz quadrada.');
    needReal(M, 'poly', 'a matriz');
    const A = [];
    for (let i = 0; i < M.rows; i++) A.push(Array.from({ length: M.cols }, (_, j) => M.re[j * M.rows + i]));
    const c = core('poly', () => polyFromRoots(eigvals(A)));
    return [build(1, c.length, Float64Array.from(c))];
  }
  if (!M.im) {
    const c = core('poly', () => polyFromRoots(Array.from(M.re, (r) => [r, 0])));
    return [build(1, c.length, Float64Array.from(c))];
  }
  let re = [1], im = [0]; // produto de (x - r) com aritmética complexa
  for (let k = 0; k < n; k++) {
    const a = M.re[k], b = M.im[k];
    const nr = new Array(re.length + 1).fill(0), ni = new Array(re.length + 1).fill(0);
    for (let i = 0; i < re.length; i++) {
      nr[i] += re[i]; ni[i] += im[i];
      nr[i + 1] -= re[i] * a - im[i] * b; ni[i + 1] -= re[i] * b + im[i] * a;
    }
    re = nr; im = ni;
  }
  return [build(1, re.length, Float64Array.from(re), Float64Array.from(im))];
}

function polyval(args) {
  const P = vectorArg(args[0], 'polyval', 'p');
  const X = numeric(args[1], 'polyval');
  if (args.length > 2) realAux(args[2], 'polyval', 'S');
  if (args.length > 2 && !isEmptyArg(args[2])) bad('polyval', 'a estrutura S (estimativa de erro) não é suportada; use [] no terceiro argumento.');
  let mu0 = 0, mu1 = 1;
  if (args.length > 3) {
    const mu = numeric(args[3], 'polyval');
    if (len(mu) < 2 || mu.im) bad('polyval', 'mu deve ser um vetor real [média, desvio].');
    mu0 = mu.re[0]; mu1 = mu.re[1];
  }
  const n = len(P);
  const cplx = !!(P.im || X.im);
  const out = alloc(X.rows, X.cols, cplx);
  for (let k = 0; k < out.re.length; k++) {
    const xr = (X.re[k] - mu0) / mu1;
    const xi = X.im ? X.im[k] / mu1 : 0;
    let yr = 0, yi = 0;
    for (let j = 0; j < n; j++) {
      const t = yr * xr - yi * xi + P.re[j];
      yi = yr * xi + yi * xr + (P.im ? P.im[j] : 0);
      yr = t;
    }
    out.re[k] = yr;
    if (cplx) out.im[k] = yi;
  }
  return [canon(out)];
}

function polyfit(args) {
  const X = vectorArg(args[0], 'polyfit', 'x');
  const Y = vectorArg(args[1], 'polyfit', 'y');
  needReal(X, 'polyfit', 'x'); needReal(Y, 'polyfit', 'y');
  needFinite(X, 'polyfit', 'x'); needFinite(Y, 'polyfit', 'y');
  if (len(X) !== len(Y)) bad('polyfit', 'x e y devem ter o mesmo número de elementos.');
  if (len(X) === 0) bad('polyfit', 'x e y não podem ser vazios.');
  const n = intArg(args[2], 'polyfit', 'n');
  const r = core('polyfit', () => corePolyfit(Array.from(X.re), Array.from(Y.re), n));
  return [build(1, r.p.length, Float64Array.from(r.p))];
}

/** Derivada de polinômio complexo (zeros à esquerda exatos removidos; constante dá 0). */
function complexDer(re, im) {
  const s = stripLeadingZeros(re, im);
  const n = re.length - 1 - s;
  if (n === 0) return [[0], [0]];
  const dr = [], di = [];
  for (let i = 0; i < n; i++) { dr.push(re[s + i] * (n - i)); di.push(im[s + i] * (n - i)); }
  return [dr, di];
}

function convFull(ur, ui, vr, vi) {
  const nu = ur.length, nv = vr.length;
  const cplx = !!(ui || vi);
  const n = Math.max(nu + nv - 1, 0);
  const re = new Float64Array(n);
  const im = cplx ? new Float64Array(n) : null;
  for (let i = 0; i < nu; i++) {
    for (let j = 0; j < nv; j++) {
      const a = ur[i], b = ui ? ui[i] : 0, c = vr[j], d = vi ? vi[j] : 0;
      re[i + j] += a * c - b * d;
      if (cplx) im[i + j] += a * d + b * c;
    }
  }
  return { re, im };
}

const derOut = (re, im) => build(1, re.length, Float64Array.from(re), im ? Float64Array.from(im) : null);

function polyder(args, nargout) {
  const A = vectorArg(args[0], 'polyder', 'a');
  needFinite(A, 'polyder', 'a');
  if (args.length === 1) {
    if (nargout > 1) bad('polyder', 'duas saídas exigem dois argumentos: [q, d] = polyder(b, a).');
    if (len(A) === 0) return [build(0, 0, new Float64Array(0), A.im ? new Float64Array(0) : null)];
    if (!A.im) return [derOut(core('polyder', () => corePolyder(Array.from(A.re))), null)];
    const [dr, di] = complexDer(A.re, A.im);
    return [derOut(dr, di)];
  }
  const B = vectorArg(args[1], 'polyder', 'b');
  needFinite(B, 'polyder', 'b');
  if (len(A) === 0 || len(B) === 0) {
    const e = () => build(0, 0, new Float64Array(0), A.im || B.im ? new Float64Array(0) : null);
    return [e(), e()];
  }
  if (nargout <= 1) { // derivada do produto
    const f = convFull(A.re, A.im, B.re, B.im);
    if (!f.im) return [derOut(core('polyder', () => corePolyder(Array.from(f.re))), null)];
    const [dr, di] = complexDer(f.re, f.im);
    return [derOut(dr, di)];
  }
  needReal(A, 'polyder', 'o numerador'); needReal(B, 'polyder', 'o denominador');
  // [q, d] = polyder(b, a): derivada de b/a = (b' a - b a') / a²; o primeiro argumento é o numerador.
  const bN = Array.from(A.re), aD = Array.from(B.re);
  const t1 = convFull(core('polyder', () => corePolyder(bN)), null, aD, null).re;
  const t2 = convFull(bN, null, core('polyder', () => corePolyder(aD)), null).re;
  const m = Math.max(t1.length, t2.length);
  const q = new Float64Array(m);
  for (let i = 0; i < t1.length; i++) q[m - t1.length + i] += t1[i];
  for (let i = 0; i < t2.length; i++) q[m - t2.length + i] -= t2[i];
  const d = convFull(aD, null, aD, null).re;
  const trim = (v) => { let s = 0; while (s < v.length - 1 && v[s] === 0) s++; return v.slice(s); };
  return [derOut(trim(q), null), derOut(trim(d), null)];
}

function polyint(args) {
  const P = vectorArg(args[0], 'polyint', 'p');
  needFinite(P, 'polyint', 'p');
  let kr = 0, ki = 0, kCplx = false;
  if (args.length > 1) {
    const K = numeric(args[1], 'polyint');
    if (len(K) !== 1) bad('polyint', 'k deve ser um escalar.');
    kr = K.re[0]; ki = K.im ? K.im[0] : 0; kCplx = !!K.im;
  }
  if (len(P) === 0) return [build(0, 0, new Float64Array(0), P.im || kCplx ? new Float64Array(0) : null)];
  const n = len(P);
  if (!P.im && !kCplx) {
    const r = core('polyint', () => corePolyint(Array.from(P.re), kr));
    return [derOut(r, null)];
  }
  const re = new Float64Array(n + 1), im = new Float64Array(n + 1);
  for (let i = 0; i < n; i++) { re[i] = P.re[i] / (n - i); im[i] = P.im ? P.im[i] / (n - i) : 0; }
  re[n] = kr; im[n] = ki;
  return [build(1, n + 1, re, im)];
}

function conv(args) {
  const U = vectorArg(args[0], 'conv', 'u');
  const V = vectorArg(args[1], 'conv', 'v');
  let shape = 'full';
  if (args.length > 2) {
    if (!isStr(args[2])) bad('conv', "o terceiro argumento deve ser 'full', 'same' ou 'valid'.");
    shape = args[2].toLowerCase();
    if (!['full', 'same', 'valid'].includes(shape)) bad('conv', "o terceiro argumento deve ser 'full', 'same' ou 'valid'.");
  }
  const nu = len(U), nv = len(V);
  const row = nu === 1 ? V.rows === 1 : U.rows === 1;
  const cplx = !!(U.im || V.im);
  if (nu === 0 || nv === 0) return [build(0, 0, null, cplx ? new Float64Array(0) : null)];
  const f = convFull(U.re, U.im, V.re, V.im);
  let start = 0, count = nu + nv - 1;
  if (shape === 'same') { start = Math.ceil((nv - 1) / 2); count = nu; }
  else if (shape === 'valid') { start = nv - 1; count = Math.max(nu - nv + 1, 0); }
  if (count === 0) return [emptyLike(row)];
  return [vecOut(row, f.re.slice(start, start + count), f.im ? f.im.slice(start, start + count) : null)];
}

function deconv(args) {
  const B = vectorArg(args[0], 'deconv', 'b');
  const A = vectorArg(args[1], 'deconv', 'a');
  needReal(B, 'deconv', 'b'); needReal(A, 'deconv', 'a');
  needFinite(B, 'deconv', 'b'); needFinite(A, 'deconv', 'a');
  if (len(B) === 0 || len(A) === 0) bad('deconv', 'b e a não podem ser vazios.');
  if (A.re[0] === 0) bad('deconv', 'o primeiro coeficiente de a deve ser diferente de zero.');
  const row = B.rows === 1;
  const r = core('deconv', () => coreDeconv(Array.from(B.re), Array.from(A.re)));
  const full = new Float64Array(len(B));
  full.set(r.r, len(B) - r.r.length);
  return [vecOut(row, Float64Array.from(r.q)), vecOut(row, full)];
}

function residue(args) {
  const B = vectorArg(args[0], 'residue', 'b');
  const A = vectorArg(args[1], 'residue', 'a');
  needReal(B, 'residue', 'b'); needReal(A, 'residue', 'a');
  needFinite(B, 'residue', 'b'); needFinite(A, 'residue', 'a');
  if (len(A) === 0) bad('residue', 'o denominador a não pode ser vazio.');
  if (Array.from(A.re).every((v) => v === 0)) bad('residue', 'o denominador a não pode ser zero.');
  const res = core('residue', () => coreResidue(Array.from(B.re), Array.from(A.re)));
  const n = res.p.length;
  const r = alloc(n, n === 0 ? 0 : 1, true), p = alloc(n, n === 0 ? 0 : 1, true);
  res.r.forEach(([a, b], i) => { r.re[i] = a; r.im[i] = b; });
  res.p.forEach(([a, b], i) => { p.re[i] = a; p.im[i] = b; });
  const k = res.k.length ? build(1, res.k.length, Float64Array.from(res.k)) : build(0, 0);
  return [canon(r), canon(p), k];
}

// ---- FFT, filtros e janelas ---------------------------------------------------------------------

/** Aplica um kernel complexo (array de {re,im} → array de {re,im}) ao longo de dim, com comprimento de saída N. */
function transformAlong(fname, M, N, dim, kernel) {
  if (dim > 2) {
    if (N !== null && N !== 1) fail('tooManyDims');
    const out = alloc(M.rows, M.cols, true); // fatias de 1 elemento: a DFT de um ponto é o próprio ponto
    for (let k = 0; k < len(M); k++) { out.re[k] = M.re[k]; out.im[k] = M.im ? M.im[k] : 0; }
    return canon(out);
  }
  const L = layout(M, dim);
  const n = N === null ? L.count : N;
  const [oR, oC] = dim === 1 ? [n, M.cols] : [M.rows, n];
  const out = alloc(oR, oC, true);
  const ostep = dim === 1 ? 1 : oR;
  for (let s = 0; s < L.slices; s++) {
    const off = L.off(s);
    const m = Math.min(n, L.count);
    const buf = new Array(n);
    let finite = true;
    for (let p = 0; p < n; p++) {
      if (p < m) {
        const re = M.re[off + p * L.step], im = M.im ? M.im[off + p * L.step] : 0;
        if (!Number.isFinite(re) || !Number.isFinite(im)) finite = false;
        buf[p] = { re, im };
      } else buf[p] = { re: 0, im: 0 };
    }
    const ooff = dim === 1 ? s * oR : s;
    if (!finite) { // NaN/Inf: a fatia inteira vira NaN, como no MATLAB
      for (let p = 0; p < n; p++) { out.re[ooff + p * ostep] = NaN; out.im[ooff + p * ostep] = NaN; }
      continue;
    }
    const y = n === 0 ? [] : core(fname, () => kernel(buf));
    for (let p = 0; p < n; p++) { out.re[ooff + p * ostep] = y[p].re; out.im[ooff + p * ostep] = y[p].im; }
  }
  return canon(out);
}

const spectrum = (fname, kernel) => (args) => {
  const M = numeric(args[0], fname);
  const N = args.length > 1 && !isEmptyArg(args[1]) ? intArg(args[1], fname, 'N') : null;
  const dim = args.length > 2 ? dimArg(args[2], fname) : defaultDim(M);
  return [transformAlong(fname, M, N, dim, kernel)];
};

function shiftFn(inverse) {
  const fname = inverse ? 'ifftshift' : 'fftshift';
  const amount = (n) => (inverse ? Math.ceil(n / 2) : Math.floor(n / 2));
  return (args) => {
    const M = numeric(args[0], fname);
    let dims;
    if (args.length > 1) dims = [dimArg(args[1], fname)];
    else if (M.rows === 1 || M.cols === 1) dims = [defaultDim(M)];
    else dims = [1, 2];
    const sR = dims.includes(1) ? amount(M.rows) : 0;
    const sC = dims.includes(2) ? amount(M.cols) : 0;
    const out = alloc(M.rows, M.cols, !!M.im);
    for (let j = 0; j < M.cols; j++) {
      for (let i = 0; i < M.rows; i++) {
        const k = ((j + sC) % M.cols) * M.rows + ((i + sR) % M.rows);
        out.re[k] = M.re[j * M.rows + i];
        if (M.im) out.im[k] = M.im[j * M.rows + i];
      }
    }
    return [canon(out)];
  };
}

function filter(args, nargout) {
  const B = vectorArg(args[0], 'filter', 'b');
  const A = vectorArg(args[1], 'filter', 'a');
  const X = numeric(args[2], 'filter');
  for (const [m, w] of [[B, 'b'], [A, 'a'], [X, 'x']]) needFinite(m, 'filter', w);
  if (len(B) === 0 || len(A) === 0) bad('filter', 'b e a não podem ser vazios.');
  if (A.re[0] === 0 && (!A.im || A.im[0] === 0)) bad('filter', 'o primeiro coeficiente de a deve ser diferente de zero.');
  const hasZi = args.length > 3 && !isEmptyArg(args[3]);
  const Z = hasZi ? numeric(args[3], 'filter') : null;
  if (Z) needFinite(Z, 'filter', 'zi');
  const dim = args.length > 4 ? dimArg(args[4], 'filter') : defaultDim(X);
  const order = Math.max(len(A), len(B)) - 1;
  const L = layout(X, dim);
  const cplx = !!(B.im || A.im || X.im || (Z && Z.im));
  if (Z && len(Z) !== order * L.slices) bad('filter', `zi deve ter ${order} elemento(s) por sinal (${order * L.slices} no total).`);
  const asArr = (M, from, count, stepSize = 1) => {
    if (!cplx) return Array.from({ length: count }, (_, k) => M.re[from + k * stepSize]);
    return Array.from({ length: count }, (_, k) => ({ re: M.re[from + k * stepSize], im: M.im ? M.im[from + k * stepSize] : 0 }));
  };
  const b = asArr(B, 0, len(B)), a = asArr(A, 0, len(A));
  const y = alloc(X.rows, X.cols, cplx);
  const zf = alloc(order, order === 0 ? 0 : L.slices, cplx);
  for (let s = 0; s < L.slices; s++) {
    const off = L.off(s);
    const x = asArr(X, off, L.count, L.step);
    const zi = Z ? asArr(Z, s * order, order) : undefined;
    const r = core('filter', () => lfilter(b, a, x, zi));
    for (let p = 0; p < L.count; p++) {
      const k = off + p * L.step;
      if (cplx) { y.re[k] = r.y[p].re; y.im[k] = r.y[p].im; } else y.re[k] = r.y[p];
    }
    for (let p = 0; p < order; p++) {
      if (cplx) { zf.re[s * order + p] = r.zf[p].re; zf.im[s * order + p] = r.zf[p].im; } else zf.re[s * order + p] = r.zf[p];
    }
  }
  return nargout > 1 ? [canon(y), canon(zf)] : [canon(y)];
}

// ---- butter, filtfilt -----------------------------------------------------------------------------

/** Linha 1×N com os coeficientes (butter devolve polinômios em linha, como o MATLAB e o Octave). */
function butterFn(args, nargout) {
  const fname = 'butter';
  const n = toRealScalar(args[0], 'n');
  if (!Number.isInteger(n) || n < 1 || n > 500) bad(fname, 'n deve ser um inteiro entre 1 e 500.');
  const W = vectorArg(args[1], fname, 'Wn');
  needReal(W, fname, 'Wn'); needFinite(W, fname, 'Wn');
  if (len(W) !== 1 && len(W) !== 2) bad(fname, 'Wn deve ser um escalar ou um vetor [W1 W2].');
  let type, analog = false;
  for (let k = 2; k < args.length; k++) {
    if (!isStr(args[k])) bad(fname, "os argumentos opcionais devem ser texto: 'low', 'high', 'bandpass', 'stop' ou 's'.");
    const t = args[k].toLowerCase();
    if (t === 's') analog = true;
    else if (['low', 'high', 'bandpass', 'stop'].includes(t)) {
      if (type) bad(fname, 'o tipo do filtro foi dado duas vezes.');
      type = t;
    } else bad(fname, `opção desconhecida '${args[k]}': use 'low', 'high', 'bandpass', 'stop' ou 's'.`);
  }
  const wv = Array.from(W.re);
  const bandType = type === 'bandpass' || type === 'stop' || (!type && wv.length === 2);
  if (bandType && wv.length !== 2) bad(fname, `o tipo '${type}' exige Wn = [W1 W2].`);
  if (!bandType && wv.length !== 1) bad(fname, `o tipo '${type || 'low'}' exige Wn escalar.`);
  if (wv.length === 2 && !(wv[0] < wv[1])) bad(fname, 'Wn deve ser crescente: W1 < W2.');
  if (analog && !wv.every((v) => v > 0)) bad(fname, 'Wn (analógico) deve ser positivo, em rad/s.');
  if (!analog && !wv.every((v) => v > 0 && v < 1)) bad(fname, 'Wn digital deve estar em (0, 1), normalizado pela frequência de Nyquist.');
  const r = core(fname, () => coreButter(n, len(W) === 1 ? W.re[0] : [W.re[0], W.re[1]], { type, analog }));
  return [build(1, r.b.length, Float64Array.from(r.b)), build(1, r.a.length, Float64Array.from(r.a))].slice(0, Math.max(nargout, 1));
}

function filtfiltFn(args) {
  const fname = 'filtfilt';
  const B = vectorArg(args[0], fname, 'b');
  const A = vectorArg(args[1], fname, 'a');
  const X = numeric(args[2], fname);
  for (const [m, w] of [[B, 'b'], [A, 'a'], [X, 'x']]) { needReal(m, fname, w); needFinite(m, fname, w); }
  if (len(B) === 0 || len(A) === 0) bad(fname, 'b e a não podem ser vazios.');
  if (A.re[0] === 0) bad(fname, 'o primeiro coeficiente de a deve ser diferente de zero.');
  const dim = defaultDim(X);
  const L = layout(X, dim);
  const out = alloc(X.rows, X.cols);
  const b = Array.from(B.re), a = Array.from(A.re);
  for (let s = 0; s < L.slices; s++) {
    const off = L.off(s);
    const x = Array.from({ length: L.count }, (_, p) => X.re[off + p * L.step]);
    const padlen = 3 * (Math.max(b.length, a.length) - 1);
    if (x.length <= padlen) bad(fname, `x deve ter mais de ${padlen} amostras (3 vezes a ordem do filtro); recebido ${x.length}.`);
    const y = core(fname, () => coreFiltfilt(b, a, x));
    for (let p = 0; p < L.count; p++) out.re[off + p * L.step] = y[p];
  }
  return [canon(out)];
}

function unwrap(args) {
  const M = needReal(numeric(args[0], 'unwrap'), 'unwrap', 'x');
  for (let k = 1; k < args.length; k++) realAux(args[k], 'unwrap', k === 1 ? 'cutoff' : 'dim');
  const cutoff = args.length > 1 && !isEmptyArg(args[1]) ? toRealScalar(args[1], 'cutoff') : Math.PI;
  if (!(cutoff >= 0)) bad('unwrap', 'cutoff deve ser um número ≥ 0.');
  const dim = args.length > 2 ? dimArg(args[2], 'unwrap') : defaultDim(M);
  const out = alloc(M.rows, M.cols);
  const L = layout(M, dim);
  const TWO_PI = 2 * Math.PI;
  for (let s = 0; s < L.slices; s++) {
    const off = L.off(s);
    let cum = 0;
    for (let p = 0; p < L.count; p++) {
      const k = off + p * L.step;
      if (p > 0) {
        const dp = M.re[k] - M.re[k - L.step];
        let dps = dp + Math.PI;
        dps = dps - TWO_PI * Math.floor(dps / TWO_PI) - Math.PI;
        if (dps === -Math.PI && dp > 0) dps = Math.PI;
        if (Math.abs(dp) >= cutoff) cum += dps - dp;
      }
      out.re[k] = M.re[k] + cum;
    }
  }
  return [canon(out)];
}

const windowFn = (fname, kernel) => (args) => {
  const N = intArg(args[0], fname, 'N');
  let flag;
  if (args.length > 1) {
    if (!isStr(args[1])) bad(fname, "o segundo argumento deve ser 'symmetric' ou 'periodic'.");
    flag = args[1].toLowerCase();
    if (flag !== 'symmetric' && flag !== 'periodic') bad(fname, "o segundo argumento deve ser 'symmetric' ou 'periodic'.");
  }
  makeMatrix(N, 1); // verifica o limite de tamanho
  const w = core(fname, () => kernel(N, flag));
  return [build(N, 1, Float64Array.from(w))];
};

// ---- estatística ---------------------------------------------------------------------------------

function meanKernel(re, im, o) {
  const n = re.length;
  if (n === 0) { o.re = NaN; o.im = NaN; return; }
  let sr = 0, si = 0;
  for (let k = 0; k < n; k++) { sr += re[k]; if (im) si += im[k]; }
  o.re = sr / n; o.im = im ? si / n : 0;
}

function varKernel(w, root) {
  const m = { re: 0, im: 0 };
  return (re, im, o) => {
    const n = re.length;
    if (n === 0) { o.re = NaN; return; }
    meanKernel(re, im, m);
    let ss = 0;
    for (let k = 0; k < n; k++) {
      const dr = re[k] - m.re, di = im ? im[k] - m.im : 0;
      ss += dr * dr + di * di;
    }
    const v = ss / (n === 1 ? 1 : w === 1 ? n : n - 1);
    o.re = root ? Math.sqrt(v) : v;
  };
}

function stdvar(root) {
  const fname = root ? 'std' : 'var';
  return (args, nargout) => {
    const M = numeric(args[0], fname);
    let w = 0;
    if (args.length > 1) realAux(args[1], fname, 'w');
    if (args.length > 1 && !isEmptyArg(args[1])) {
      w = toRealScalar(args[1], 'w');
      if (w !== 0 && w !== 1) bad(fname, 'w deve ser 0, 1 ou [] (pesos vetoriais não são suportados).');
    }
    const explicit = args.length > 2;
    const dim = explicit ? dimArg(args[2], fname) : defaultDim(M);
    const outs = [reduce(M, dim, explicit, false, varKernel(w, root))];
    if (nargout > 1) outs.push(reduce(M, dim, explicit, !!M.im, meanKernel));
    return outs;
  };
}

function median(args) {
  const M = needReal(numeric(args[0], 'median'), 'median', 'x');
  const explicit = args.length > 1;
  const dim = explicit ? dimArg(args[1], 'median') : defaultDim(M);
  return [reduce(M, dim, explicit, false, (re, im, o) => {
    const n = re.length;
    if (n === 0) { o.re = NaN; return; }
    for (let k = 0; k < n; k++) if (Number.isNaN(re[k])) { o.re = NaN; return; }
    re.sort(); // Float64Array.sort é numérico
    o.re = n % 2 ? re[(n - 1) / 2] : re[n / 2 - 1] === re[n / 2] ? re[n / 2] : (re[n / 2 - 1] + re[n / 2]) / 2;
  })];
}

function mode(args, nargout) {
  const M = needReal(numeric(args[0], 'mode'), 'mode', 'x');
  const explicit = args.length > 1;
  const dim = explicit ? dimArg(args[1], 'mode') : defaultDim(M);
  const run = (wantFreq) => reduce(M, dim, explicit, false, (re, im, o) => {
    const s = Array.from(re).filter((v) => !Number.isNaN(v)).sort((a, b) => a - b);
    if (s.length === 0) { o.re = wantFreq ? 0 : NaN; return; }
    let best = s[0], bestN = 0, i = 0;
    while (i < s.length) {
      let j = i;
      while (j < s.length && s[j] === s[i]) j++;
      if (j - i > bestN) { bestN = j - i; best = s[i]; }
      i = j;
    }
    o.re = wantFreq ? bestN : best;
  });
  return nargout > 1 ? [run(false), run(true)] : [run(false)];
}

// ---- integração e diferenças --------------------------------------------------------------------

function trapzImpl(cumulative) {
  const fname = cumulative ? 'cumtrapz' : 'trapz';
  return (args) => {
    let X = null, Y, dimGiven = null;
    if (args.length === 1) Y = args[0];
    else if (args.length === 2) {
      const dimForm = !isStr(args[1]) && numelOf(args[1]) === 1 && numelOf(args[0]) !== 1;
      if (dimForm) { Y = args[0]; dimGiven = args[1]; } else { X = args[0]; Y = args[1]; }
    } else { X = args[0]; Y = args[1]; dimGiven = args[2]; }
    const Ym = numeric(Y, fname);
    const dim = dimGiven !== null ? dimArg(dimGiven, fname) : defaultDim(Ym);
    const L = layout(Ym, dim);
    let xAt = (off, p) => p; // espaçamento unitário
    if (X !== null) {
      const Xm = needReal(numeric(X, fname), fname, 'x');
      const isVec = (Xm.rows === 1 || Xm.cols === 1) && len(Xm) === L.count && dim <= 2;
      const sameSize = Xm.rows === Ym.rows && Xm.cols === Ym.cols;
      if (!isVec && !sameSize) bad(fname, 'x deve ser um vetor com o comprimento de y ao longo de dim, ou ter o mesmo tamanho de y.');
      xAt = isVec ? (off, p) => Xm.re[p] : (off, p) => Xm.re[off + p * L.step];
    }
    const cplx = !!Ym.im;
    const seg = (off, p, o) => { // trapézio entre p e p+1
      const k = off + p * L.step, k2 = k + L.step;
      const dx = xAt(off, p + 1) - xAt(off, p);
      o.re = dx * (Ym.re[k] + Ym.re[k2]) / 2;
      o.im = cplx ? dx * (Ym.im[k] + Ym.im[k2]) / 2 : 0;
    };
    const o = { re: 0, im: 0 };
    if (cumulative) {
      const out = alloc(Ym.rows, Ym.cols, cplx);
      for (let s = 0; s < L.slices; s++) {
        const off = L.off(s);
        let ar = 0, ai = 0;
        for (let p = 0; p < L.count; p++) {
          const k = off + p * L.step;
          if (p > 0) { seg(off, p - 1, o); ar += o.re; ai += o.im; }
          out.re[k] = ar;
          if (cplx) out.im[k] = ai;
        }
      }
      return [canon(out)];
    }
    if (Ym.rows === 0 && Ym.cols === 0 && dimGiven === null) return [cplx ? complexScalar(0, 0) : 0];
    const [oR, oC] = dim === 1 ? [1, Ym.cols] : dim === 2 ? [Ym.rows, 1] : [Ym.rows, Ym.cols];
    const out = alloc(oR, oC, cplx);
    for (let s = 0; s < L.slices; s++) {
      const off = L.off(s);
      let ar = 0, ai = 0;
      for (let p = 0; p + 1 < L.count; p++) { seg(off, p, o); ar += o.re; ai += o.im; }
      out.re[s] = ar;
      if (cplx) out.im[s] = ai;
    }
    return [canon(out)];
  };
}

function diffOnce(M, dim) {
  const oR = dim === 1 ? Math.max(M.rows - 1, 0) : M.rows;
  const oC = dim === 2 ? Math.max(M.cols - 1, 0) : M.cols;
  const out = alloc(oR, oC, !!M.im);
  for (let j = 0; j < oC; j++) {
    for (let i = 0; i < oR; i++) {
      const k1 = j * M.rows + i;
      const k2 = dim === 1 ? k1 + 1 : k1 + M.rows;
      const k = j * oR + i;
      out.re[k] = M.re[k2] - M.re[k1];
      if (M.im) out.im[k] = M.im[k2] - M.im[k1];
    }
  }
  return out;
}

function diff(args) {
  let M = numeric(args[0], 'diff');
  for (let k = 1; k < args.length; k++) realAux(args[k], 'diff', k === 1 ? 'n' : 'dim');
  const n = args.length > 1 && !isEmptyArg(args[1]) ? intArg(args[1], 'diff', 'n') : 1;
  if (n === 0) return [copyOf(M)];
  if (args.length > 2) {
    const dim = dimArg(args[2], 'diff');
    if (dim > 2) fail('tooManyDims');
    for (let k = 0; k < n && len(M) > 0; k++) M = diffOnce(M, dim);
    return [canon(M)];
  }
  for (let k = 0; k < n; k++) {
    if (len(M) === 0) break;
    if (M.rows === 1 && M.cols === 1) { M = alloc(0, 0, !!M.im); break; }
    M = diffOnce(M, M.rows !== 1 ? 1 : 2);
  }
  return [canon(M)];
}

// ---- interpolação, logspace e meshgrid -----------------------------------------------------------

/** Inclinações do spline cúbico not-a-knot (n ≥ 4): sistema tridiagonal nas inclinações s (formulação do spline.m do MATLAB). */
function splineSlopes(x, y) {
  const n = x.length;
  const h = [], d = [];
  for (let i = 0; i < n - 1; i++) { h.push(x[i + 1] - x[i]); d.push((y[i + 1] - y[i]) / h[i]); }
  const lo = new Array(n).fill(0), di = new Array(n).fill(0), up = new Array(n).fill(0), r = new Array(n).fill(0);
  const x31 = h[0] + h[1];
  di[0] = h[1]; up[0] = x31;
  r[0] = ((h[0] + 2 * x31) * h[1] * d[0] + h[0] * h[0] * d[1]) / x31;
  for (let i = 1; i < n - 1; i++) {
    lo[i] = h[i]; di[i] = 2 * (h[i - 1] + h[i]); up[i] = h[i - 1];
    r[i] = 3 * (h[i] * d[i - 1] + h[i - 1] * d[i]);
  }
  const xn = h[n - 2] + h[n - 3];
  lo[n - 1] = xn; di[n - 1] = h[n - 3];
  r[n - 1] = (h[n - 2] * h[n - 2] * d[n - 3] + (2 * xn + h[n - 2]) * h[n - 3] * d[n - 2]) / xn;
  for (let i = 1; i < n; i++) { // eliminação de Gauss tridiagonal
    const m = lo[i] / di[i - 1];
    di[i] -= m * up[i - 1];
    r[i] -= m * r[i - 1];
  }
  const s = new Array(n);
  s[n - 1] = r[n - 1] / di[n - 1];
  for (let i = n - 2; i >= 0; i--) s[i] = (r[i] - up[i] * s[i + 1]) / di[i];
  return { s, h, d };
}

function makeEvaluator(method, x, y) {
  const n = x.length;
  const sp = method === 'spline' && n >= 4 ? splineSlopes(x, y) : null;
  const interval = (q) => { // maior i em [0, n-2] com x[i] ≤ q
    let lo = 0, hi = n - 1;
    while (hi - lo > 1) { const mid = (lo + hi) >>> 1; if (x[mid] <= q) lo = mid; else hi = mid; }
    return lo;
  };
  return (q, extrap) => {
    if ((q < x[0] || q > x[n - 1]) && !extrap) return NaN;
    const i = interval(q);
    if (method === 'nearest') {
      if (q <= x[0]) return y[0];
      if (q >= x[n - 1]) return y[n - 1];
      return q >= (x[i] + x[i + 1]) / 2 ? y[i + 1] : y[i];
    }
    if (method === 'previous') {
      if (q < x[0]) return NaN;
      return q >= x[n - 1] ? y[n - 1] : y[i];
    }
    if (method === 'next') {
      if (q > x[n - 1]) return NaN;
      return q <= x[0] ? y[0] : (q === x[i] ? y[i] : y[i + 1]);
    }
    if (method === 'spline' && n === 3) {
      const d0 = (y[1] - y[0]) / (x[1] - x[0]), d1 = (y[2] - y[1]) / (x[2] - x[1]);
      return y[0] + d0 * (q - x[0]) + ((d1 - d0) / (x[2] - x[0])) * (q - x[0]) * (q - x[1]);
    }
    if (sp) {
      const t = q - x[i];
      const c = (3 * sp.d[i] - 2 * sp.s[i] - sp.s[i + 1]) / sp.h[i];
      const dd = (sp.s[i] + sp.s[i + 1] - 2 * sp.d[i]) / (sp.h[i] * sp.h[i]);
      return y[i] + t * (sp.s[i] + t * (c + t * dd));
    }
    if (q === x[i]) return y[i];
    if (q === x[i + 1]) return y[i + 1];
    return y[i] + (q - x[i]) * (y[i + 1] - y[i]) / (x[i + 1] - x[i]);
  };
}

const INTERP_METHODS = ['linear', 'nearest', 'previous', 'next', 'spline'];

function interp1(args) {
  const fname = 'interp1';
  let split = args.findIndex(isStr);
  if (split < 0) split = args.length;
  const nums = args.slice(0, split), opts = args.slice(split);
  if (nums.length < 2 || nums.length > 3) bad(fname, 'use interp1(x, y, xi) ou interp1(y, xi), seguido de método e extrapolação opcionais.');
  let method = 'linear', extrap = false, fill = NaN;
  for (const o of opts) {
    if (isStr(o)) {
      const s = o.toLowerCase();
      if (s === 'extrap') extrap = true;
      else if (INTERP_METHODS.includes(s)) method = s;
      else bad(fname, `método '${o}' não suportado; use 'linear', 'nearest', 'previous', 'next' ou 'spline'.`);
    } else fill = toRealScalar(o, 'valor de extrapolação');
  }
  const Ym = needReal(numeric(nums.length === 3 ? nums[1] : nums[0], fname), fname, 'y');
  const Xi = needReal(numeric(nums[nums.length - 1], fname), fname, 'xi');
  const vecMode = Ym.rows === 1 || Ym.cols === 1;
  const n = vecMode ? len(Ym) : Ym.rows;
  const ncols = vecMode ? 1 : Ym.cols;
  let xs;
  if (nums.length === 3) {
    const Xm = needReal(vectorArg(nums[0], fname, 'x'), fname, 'x');
    if (len(Xm) !== n) bad(fname, 'x e y devem ter o mesmo número de pontos.');
    xs = Array.from(Xm.re);
  } else xs = Array.from({ length: n }, (_, k) => k + 1);
  if (n < 2) bad(fname, 'são necessários pelo menos 2 pontos de amostra.');
  if (xs.some((v) => Number.isNaN(v))) bad(fname, 'x não pode conter NaN.');
  const order = xs.map((_, k) => k).sort((p, q) => xs[p] - xs[q] || p - q);
  const xsorted = order.map((k) => xs[k]);
  for (let k = 1; k < n; k++) if (xsorted[k] === xsorted[k - 1]) bad(fname, 'os pontos de amostra x devem ser únicos.');
  if (!vecMode && !(Xi.rows === 1 || Xi.cols === 1 || len(Xi) === 0)) bad(fname, 'com y matriz, xi deve ser um vetor.');
  const nq = len(Xi);
  const out = vecMode ? alloc(Xi.rows, Xi.cols) : alloc(nq, ncols);
  for (let c = 0; c < ncols; c++) {
    const ys = order.map((k) => Ym.re[vecMode ? k : c * Ym.rows + k]);
    const ev = makeEvaluator(method, xsorted, ys);
    for (let k = 0; k < nq; k++) {
      const q = Xi.re[k];
      let v = NaN;
      if (!Number.isNaN(q)) {
        v = ev(q, extrap);
        if (!extrap && (q < xsorted[0] || q > xsorted[n - 1])) v = fill;
      }
      out.re[c * nq + k] = v;
    }
  }
  return [canon(out)];
}

function logspace(args) {
  const a = toRealScalar(args[0], 'a');
  const b = toRealScalar(args[1], 'b');
  let n = args.length > 2 ? toRealScalar(args[2], 'n') : 50;
  if (Number.isNaN(n)) bad('logspace', 'n não pode ser NaN.');
  n = Math.floor(n);
  if (n < 1) return [build(1, 0)];
  const out = makeMatrix(1, n);
  for (let k = 0; k < n - 1; k++) out.re[k] = Math.pow(10, a + k * (b - a) / (n - 1));
  out.re[n - 1] = Math.pow(10, b);
  return [canon(out)];
}

function meshgrid(args, nargout) {
  const X = needReal(numeric(args[0], 'meshgrid'), 'meshgrid', 'x');
  const Y = args.length > 1 ? needReal(numeric(args[1], 'meshgrid'), 'meshgrid', 'y') : X;
  const nx = len(X), ny = len(Y);
  const xx = alloc(ny, nx), yy = nargout > 1 ? alloc(ny, nx) : null;
  for (let j = 0; j < nx; j++) {
    for (let i = 0; i < ny; i++) {
      xx.re[j * ny + i] = X.re[j];
      if (yy) yy.re[j * ny + i] = Y.re[i];
    }
  }
  return yy ? [canon(xx), canon(yy)] : [canon(xx)];
}

// ---- entradas ------------------------------------------------------------------------------------

// ---- xcorr, freqz ------------------------------------------------------------------------------------

/** Vetor (linha, coluna ou escalar) não vazio e finito como array do core: números, ou {re, im} se complexo. */
function coreVec(v, fname, what) {
  const M = numeric(v, fname);
  if (!(M.rows === 1 || M.cols === 1) || M.rows * M.cols === 0) bad(fname, `${what} deve ser um vetor não vazio (matrizes não são suportadas).`);
  needFinite(M, fname, what);
  const n = M.rows * M.cols;
  return { M, arr: Array.from({ length: n }, (_, k) => (M.im ? { re: M.re[k], im: M.im[k] } : M.re[k])) };
}

const isTextArg = (v) => typeof v === 'string';

function xcorrFn(args, nargout) {
  const fname = 'xcorr';
  const X = coreVec(args[0], fname, 'x');
  const rest = args.slice(1);
  let scale;
  if (rest.length && isTextArg(rest[rest.length - 1])) {
    scale = rest.pop().toLowerCase();
    if (!['none', 'biased', 'unbiased', 'coeff'].includes(scale)) bad(fname, "o modo de escala deve ser 'none', 'biased', 'unbiased' ou 'coeff'.");
  }
  if (rest.some(isTextArg)) bad(fname, "o texto só é aceito como último argumento (modo de escala: 'none', 'biased', 'unbiased', 'coeff').");
  let Y = null;
  let maxlag;
  const lagOf = (v) => {
    const m = realAux(v, fname, 'maxlag');
    if (numelOf(m) !== 1) bad(fname, 'maxlag deve ser um escalar inteiro ≥ 0.');
    const x = toRealScalar(m, 'maxlag');
    if (!Number.isInteger(x) || x < 0) bad(fname, 'maxlag deve ser um inteiro ≥ 0.');
    return x;
  };
  if (rest.length === 1) {
    if (numelOf(rest[0]) === 1) maxlag = lagOf(rest[0]); // segundo argumento escalar: maxlag
    else Y = coreVec(rest[0], fname, 'y');
  } else if (rest.length === 2) {
    Y = coreVec(rest[0], fname, 'y');
    maxlag = lagOf(rest[1]);
  } else if (rest.length > 2) bad(fname, 'use xcorr(x), xcorr(x, y), xcorr(x, maxlag), xcorr(x, y, maxlag), opcionalmente com o modo de escala no fim.');
  const N = Math.max(numelOf(X.M), Y ? numelOf(Y.M) : 0);
  const L = maxlag === undefined ? N - 1 : maxlag;
  if (2 * L + 1 > limits.maxElements) fail('matrixTooLarge', { n: 2 * L + 1, mb: Math.round(((2 * L + 1) * 8) / 1e6), limit: limits.maxElements });
  const r = core(fname, () => coreXcorr(X.arr, Y ? Y.arr : null, { maxlag: L, scale }));
  const cplx = !!(X.M.im || (Y && Y.M.im));
  const n = r.r.length;
  const re = new Float64Array(n);
  const im = cplx ? new Float64Array(n) : null;
  r.r.forEach((z, k) => { if (cplx) { re[k] = z.re; im[k] = z.im; } else re[k] = z; });
  const rowOut = X.M.rows === 1 && (!Y || Y.M.rows === 1);
  const out = [rowOut ? build(1, n, re, im) : build(n, 1, re, im)];
  if (nargout > 1) out.push(build(1, n, Float64Array.from(r.lags)));
  return out;
}

function freqzFn(args, nargout) {
  const fname = 'freqz';
  const B = coreVec(args[0], fname, 'b');
  const A = args.length > 1 && !isEmptyArg(args[1]) ? coreVec(args[1], fname, 'a') : { arr: [1] };
  let n = 512;
  let w = null;
  let wIsRow = false;
  if (args.length > 2 && !isEmptyArg(args[2])) {
    realAux(args[2], fname, 'n');
    const M = numeric(args[2], fname);
    if (M.im) bad(fname, 'n (ou w) deve ser real.');
    if (!(M.rows === 1 || M.cols === 1)) bad(fname, 'n deve ser um escalar e w um vetor.');
    if (M.rows * M.cols === 1) {
      n = M.re[0];
      if (!Number.isInteger(n) || n < 1) bad(fname, 'n deve ser um inteiro ≥ 1 (um vetor de frequências w precisa de pelo menos 2 elementos).');
    } else {
      needFinite(M, fname, 'w');
      w = Array.from(M.re);
      wIsRow = M.rows === 1;
    }
  }
  const count = w ? w.length : n;
  if (count > limits.maxElements) fail('matrixTooLarge', { n: count, mb: Math.round((count * 8) / 1e6), limit: limits.maxElements });
  const r = core(fname, () => coreFreqz(B.arr, A.arr, w || n));
  const re = Float64Array.from(r.h, (z) => z.re);
  const im = Float64Array.from(r.h, (z) => z.im);
  // Com um vetor w, h (e w) têm a orientação de w (linha → 1×N), como no Octave 10.2 (p2-freqz-vector); com n, colunas.
  const [rows, cols] = w && wIsRow ? [1, count] : [count, 1];
  const out = [build(rows, cols, re, im)];
  if (nargout > 1) out.push(build(rows, cols, Float64Array.from(r.w)));
  return out;
}

ENTRIES.push(
  entry({
    name: 'roots', fn: roots, retClass: 'alwaysComplex', onComplex: 'error',
    doc: 'Raízes do polinômio p (coeficientes da maior para a menor potência): coluna complexa. Zeros à esquerda são ignorados e zeros à direita viram raízes nulas.',
    example: 'roots([1 -3 2])',
  }),
  entry({
    name: 'poly', fn: poly, retClass: 'realToReal',
    doc: 'Polinômio (linha) com as raízes dadas em um vetor, ou polinômio característico de uma matriz quadrada real.',
    example: 'poly([1 2])',
  }),
  entry({
    name: 'polyval', fn: polyval, minIn: 2, maxIn: 4, retClass: 'realToReal',
    doc: 'Valor do polinômio p em x, elemento a elemento (x real ou complexo). polyval(p, x, [], mu) usa (x - mu(1))/mu(2).',
    example: 'polyval([1 -3 2], [0 1 2 3])',
  }),
  entry({
    name: 'polyfit', fn: polyfit, minIn: 3, maxIn: 3, retClass: 'alwaysReal', onComplex: 'error',
    doc: 'Ajuste polinomial de grau n por mínimos quadrados: linha de coeficientes. Só devolve p (sem S nem mu).',
    example: 'polyfit([0 1 2 3], [1 3 5 7], 1)',
  }),
  entry({
    name: 'polyder', fn: polyder, minIn: 1, maxIn: 2, maxOut: 2, retClass: 'realToReal',
    doc: 'Derivada do polinômio p; polyder(a, b) é a derivada do produto; [q, d] = polyder(b, a) dá a derivada de b/a.',
    example: 'polyder([1 -3 2])',
  }),
  entry({
    name: 'polyint', fn: polyint, minIn: 1, maxIn: 2, retClass: 'realToReal',
    doc: 'Integral do polinômio p com constante de integração k (padrão 0).',
    example: 'polyint([3 2 1], 5)',
  }),
  entry({
    name: 'conv', fn: conv, minIn: 2, maxIn: 3, retClass: 'realToReal',
    doc: "Convolução de vetores (produto de polinômios); forma 'full' (padrão), 'same' ou 'valid'.",
    example: 'conv([1 2], [1 3])',
  }),
  entry({
    name: 'deconv', fn: deconv, minIn: 2, maxIn: 2, maxOut: 2, retClass: 'alwaysReal', onComplex: 'error',
    doc: 'Divisão de polinômios: [q, r] = deconv(b, a), com b = conv(a, q) + r (r do tamanho de b).',
    example: '[q, r] = deconv([1 5 6], [1 2])',
  }),
  entry({
    name: 'residue', fn: residue, minIn: 2, maxIn: 2, maxOut: 3, retClass: 'alwaysComplex', onComplex: 'error',
    doc: 'Frações parciais de b(s)/a(s): [r, p, k] com resíduos r, polos p (colunas complexas) e termo direto k.',
    example: '[r, p, k] = residue([1], [1 3 2])',
  }),
  entry({
    name: 'fft', fn: spectrum('fft', coreFft), minIn: 1, maxIn: 3, retClass: 'alwaysComplex', onComplex: 'complex',
    doc: 'Transformada discreta de Fourier por coluna (ou ao longo de dim); fft(x, N) completa com zeros ou trunca. Resultado sempre complexo.',
    example: 'fft([1 0 0 0])',
  }),
  entry({
    name: 'ifft', fn: spectrum('ifft', coreIfft), minIn: 1, maxIn: 3, retClass: 'alwaysComplex', onComplex: 'complex',
    doc: 'Transformada inversa de Fourier por coluna (ou ao longo de dim). Resultado sempre complexo, mesmo se a parte imaginária for nula.',
    example: 'ifft(fft([1 2 3 4]))',
  }),
  entry({
    name: 'fftshift', fn: shiftFn(false), minIn: 1, maxIn: 2, retClass: 'realToReal',
    doc: 'Move a componente de frequência zero para o centro (vetor: o próprio eixo; matriz: as duas dimensões, ou só dim).',
    example: 'fftshift([0 1 2 3 4])',
  }),
  entry({
    name: 'ifftshift', fn: shiftFn(true), minIn: 1, maxIn: 2, retClass: 'realToReal',
    doc: 'Inversa de fftshift.',
    example: 'ifftshift([3 4 0 1 2])',
  }),
  entry({
    name: 'filter', fn: filter, minIn: 3, maxIn: 5, maxOut: 2, retClass: 'realToReal',
    doc: 'Filtro digital y = filter(b, a, x) (forma direta II transposta) na primeira dimensão não singleton; [y, zf] = filter(b, a, x, zi) usa e devolve o estado.',
    example: 'filter(1, [1 -0.5], [1 0 0 0])',
  }),
  entry({
    name: 'butter', fn: butterFn, minIn: 2, maxIn: 4, maxOut: 2, retClass: 'alwaysReal', onComplex: 'error',
    doc: "Filtro de Butterworth: [b, a] = butter(n, Wn) passa-baixas digital de ordem n, com Wn em (0, 1) normalizado pela frequência de Nyquist; butter(n, Wn, 'high'), butter(n, [W1 W2]) (passa-faixa, ordem 2n), butter(n, [W1 W2], 'stop'); butter(n, Wn, 's') é o filtro analógico (Wn em rad/s). Protótipo analógico, transformação de banda e bilinear com pré-distorção.",
    example: '[b, a] = butter(2, 0.2)',
  }),
  entry({
    name: 'filtfilt', fn: filtfiltFn, minIn: 3, maxIn: 3, retClass: 'realToReal', onComplex: 'error',
    doc: 'Filtragem de fase zero: y = filtfilt(b, a, x) filtra para frente e para trás (resposta |H|²), com reflexão ímpar de 3·(max(length(a), length(b)) - 1) amostras nas bordas e condições iniciais de regime. x precisa de mais amostras que isso; matriz: por coluna.',
    example: 'filtfilt(1, [1 -0.5], [1 2 3 4 5 6 7])',
  }),
  entry({
    name: 'unwrap', fn: unwrap, minIn: 1, maxIn: 3, retClass: 'realToReal', onComplex: 'error',
    doc: 'Remove saltos de fase maiores que cutoff (padrão π) somando múltiplos de 2π, por coluna.',
    example: 'unwrap([0 3 6 9])',
  }),
  entry({
    name: 'hamming', fn: windowFn('hamming', coreHamming), minIn: 1, maxIn: 2, retClass: 'alwaysReal', onComplex: 'error',
    doc: "Janela de Hamming de N pontos (coluna); 'periodic' opcional (padrão 'symmetric').",
    example: 'hamming(5)',
  }),
  entry({
    name: 'hann', fn: windowFn('hann', coreHann), minIn: 1, maxIn: 2, retClass: 'alwaysReal', onComplex: 'error',
    doc: "Janela de Hann de N pontos (coluna, extremos nulos na forma simétrica); 'periodic' opcional.",
    example: 'hann(5)',
  }),
  entry({
    name: 'blackman', fn: windowFn('blackman', coreBlackman), minIn: 1, maxIn: 2, retClass: 'alwaysReal', onComplex: 'error',
    doc: "Janela de Blackman de N pontos (coluna); 'periodic' opcional (padrão 'symmetric').",
    example: 'blackman(5)',
  }),
  entry({
    name: 'std', fn: stdvar(true), minIn: 1, maxIn: 3, maxOut: 2, retClass: 'alwaysReal', onComplex: 'real',
    outputs: [null, { retClass: 'alwaysReal', onComplex: 'sameAsInput' }], // a média acompanha a complexidade da entrada
    doc: 'Desvio-padrão por coluna: std(x), std(x, w) com w = 0 (N-1) ou 1 (N), std(x, w, dim). Segunda saída: média.',
    example: 'std([1 2 3 4])',
  }),
  entry({
    name: 'var', fn: stdvar(false), minIn: 1, maxIn: 3, maxOut: 2, retClass: 'alwaysReal', onComplex: 'real',
    outputs: [null, { retClass: 'alwaysReal', onComplex: 'sameAsInput' }], // a média acompanha a complexidade da entrada
    doc: 'Variância por coluna: var(x), var(x, w) com w = 0 (N-1) ou 1 (N), var(x, w, dim). Segunda saída: média.',
    example: 'var([1 2 3 4])',
  }),
  entry({
    name: 'median', fn: median, minIn: 1, maxIn: 2, retClass: 'alwaysReal', onComplex: 'error',
    doc: 'Mediana por coluna (ou ao longo de dim). NaN se propaga.',
    example: 'median([3 1 4 1 5])',
  }),
  entry({
    name: 'mode', fn: mode, minIn: 1, maxIn: 2, maxOut: 2, retClass: 'alwaysReal', onComplex: 'error',
    doc: 'Valor mais frequente por coluna (o menor em caso de empate); [m, f] também dá a frequência.',
    example: '[m, f] = mode([1 2 2 3 3])',
  }),
  entry({
    name: 'trapz', fn: trapzImpl(false), minIn: 1, maxIn: 3, retClass: 'realToReal',
    doc: 'Integral pelo método dos trapézios: trapz(y), trapz(x, y), trapz(x, y, dim); por coluna em matrizes.',
    example: 'trapz([0 1 2], [0 1 4])',
  }),
  entry({
    name: 'cumtrapz', fn: trapzImpl(true), minIn: 1, maxIn: 3, retClass: 'realToReal',
    doc: 'Integral acumulada pelos trapézios (mesmo tamanho de y, começa em 0): cumtrapz(y), cumtrapz(x, y), cumtrapz(x, y, dim).',
    example: 'cumtrapz([0 1 2], [0 1 4])',
  }),
  entry({
    name: 'diff', fn: diff, minIn: 1, maxIn: 3, retClass: 'realToReal',
    doc: 'Diferenças entre elementos adjacentes: diff(x), diff(x, n) (ordem n), diff(x, n, dim).',
    example: 'diff([1 4 9 16])',
  }),
  entry({
    name: 'interp1', fn: interp1, minIn: 2, maxIn: 6, retClass: 'alwaysReal', onComplex: 'error',
    doc: "Interpolação 1-D: interp1(x, y, xi, método), com 'linear' (padrão), 'nearest', 'previous', 'next' ou 'spline'; fora do intervalo dá NaN, ou use 'extrap' ou um valor.",
    example: 'interp1([1 2 3], [10 20 30], 2.5)',
  }),
  entry({
    name: 'logspace', fn: logspace, minIn: 2, maxIn: 3, retClass: 'alwaysReal', onComplex: 'error',
    doc: 'n pontos (padrão 50) espaçados logaritmicamente de 10^a até 10^b.',
    example: 'logspace(0, 2, 3)',
  }),
  entry({
    name: 'xcorr', fn: xcorrFn, minIn: 1, maxIn: 4, maxOut: 2, retClass: 'realToReal', onComplex: 'sameAsInput',
    outputs: [null, { retClass: 'alwaysReal', onComplex: 'real' }],
    doc: "Correlação cruzada r(m) = Σ x(n+m)·conj(y(n)): [r, lags] = xcorr(x), xcorr(x, y), xcorr(x, maxlag), xcorr(x, y, maxlag) e, no fim, 'none' (padrão), 'biased', 'unbiased' ou 'coeff'. Só vetores.",
    example: "[r, lags] = xcorr([1 2 3], 'coeff')",
  }),
  entry({
    name: 'freqz', fn: freqzFn, minIn: 1, maxIn: 3, maxOut: 2, retClass: 'alwaysComplex', onComplex: 'complex',
    outputs: [null, { retClass: 'alwaysReal', onComplex: 'real' }],
    plotsWithoutOutput: '[h, w] = freqz(b, a, n)',
    doc: 'Resposta em frequência de filtro digital H = B(e^{jw})/A(e^{jw}): [h, w] = freqz(b, a, n) com n pontos em [0, π) (padrão 512), ou freqz(b, a, w) em um vetor w (rad/amostra). h e w são colunas (com um vetor w linha, h e w saem em linha).',
    example: '[h, w] = freqz([1 1], 1, 4)',
  }),
  entry({
    name: 'meshgrid', fn: meshgrid, minIn: 1, maxIn: 2, maxOut: 2, retClass: 'alwaysReal', onComplex: 'error',
    doc: 'Grades 2-D: [X, Y] = meshgrid(x, y) (ou meshgrid(x)); X repete x nas linhas e Y repete y nas colunas.',
    example: '[X, Y] = meshgrid(1:3, 1:2)',
  }),
);

const rowV = (...x) => build(1, x.length, Float64Array.from(x));

/** Argumentos de exemplo para o teste de fumaça do registro (tests/script-runtime-registry.test.mjs), por nome. */
export const SAMPLES = {
  roots: [rowV(1, -3, 2)], poly: [rowV(1, 2)], polyval: [rowV(1, 2), 3], polyfit: [rowV(0, 1, 2), rowV(1, 3, 5), 1],
  polyder: [rowV(1, 2, 3)], polyint: [rowV(1, 2, 3)], conv: [rowV(1, 2), rowV(1, 3)], deconv: [rowV(1, 5, 6), rowV(1, 2)],
  residue: [rowV(1), rowV(1, 3, 2)], fft: [rowV(1, 2, 3, 4)], ifft: [rowV(1, 2, 3, 4)], fftshift: [rowV(1, 2, 3, 4)],
  ifftshift: [rowV(1, 2, 3, 4)], filter: [1, rowV(1, -0.5), rowV(1, 0, 0)], unwrap: [rowV(0, 3, 6)],
  hamming: [4], hann: [4], blackman: [4], std: [rowV(1, 2, 3)], var: [rowV(1, 2, 3)], median: [rowV(3, 1, 2)],
  mode: [rowV(1, 2, 2)], trapz: [rowV(1, 2, 3)], cumtrapz: [rowV(1, 2, 3)], diff: [rowV(1, 4, 9)],
  interp1: [rowV(1, 2, 3), rowV(10, 20, 30), 2.5], logspace: [0, 2, 3], meshgrid: [rowV(1, 2, 3)],
  xcorr: [rowV(1, 2, 3)], freqz: [rowV(1, 1), 1, 8],
  butter: [2, 0.2], filtfilt: [1, rowV(1, -0.5), rowV(1, 2, 3, 4, 5, 6, 7)],
};
