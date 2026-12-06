// Function Registry do Script Studio: mais gráficos 2-D usados em aulas de Engenharia Elétrica (fase 7, extensão):
// histogram, errorbar, polarplot (e o legado polar), yyaxis, fill, contour e contourf. Complementa fn-graphics.js
// (mesmos utilitários, mesmo estado em figures.js). Módulo ESM puro, sem DOM. Todas têm efeitos (pure: false) e maxOut 0.
//
// Divergências em relação ao MATLAB (resumo; a lista completa está em docs/SCRIPT-RUNTIME.md, "Gráficos"):
//  1. histogram(x[, nbins | edges]) com 'Normalization' (count, probability, pdf, countdensity, cumcount, cdf), 'BinWidth', 'NumBins',
//     'BinEdges', 'FaceColor', 'FaceAlpha', 'EdgeColor' e 'DisplayName'. A contagem é a de `histcounts` (fn-stats.js). Sem nbins nem
//     bordas, o número de classes vem da regra de Scott (3,5·σ·n^(-1/3), entre 1 e 100); o MATLAB tem o seu algoritmo 'auto'
//     (bordas "bonitas", dados inteiros), que NÃO é reproduzido. 'BinWidth' começa as bordas no mínimo dos dados. Sem 'BinLimits',
//     'Orientation', 'DisplayStyle', histogram2 nem objeto Histogram (sem handles).
//  2. errorbar(y, err), (x, y, err), (x, y, neg, pos) com LineSpec e os pares de plot; vetores apenas (sem matriz), err escalar vale
//     para todos os pontos. Sem barras em x (6 argumentos), 'horizontal' nem 'both'.
//  3. polarplot(theta, rho[, LineSpec]) e polarplot(rho) (ângulos igualmente espaçados em [0, 2π]); theta em radianos; matriz: uma
//     curva por coluna. `polar(theta, rho)` é o nome legado do MATLAB (não recomendado desde a R2016a) e é aceito com o mesmo efeito.
//     Sem rlim, thetalim, thetaticks nem rticks; xlabel, ylabel, xlim, ylim e axis não têm efeito em eixos polares.
//  4. yyaxis('left' | 'right') (forma de função): o eixo y direito é criado vazio na primeira vez; plot, ylabel, ylim e escala y
//     seguem o lado ativo; com hold off, um novo gráfico substitui só as séries do lado ativo.
//  5. fill(x, y, cor) com 'FaceAlpha', 'EdgeColor', 'LineWidth', 'LineStyle', 'DisplayName' e 'FaceColor'; vários polígonos (colunas ou
//     trios x, y, cor). Cor por vértice (C numérico) e `patch` não existem.
//  6. contour(Z), contour(Z, n | v), contour(X, Y, Z[, n | v]) e contourf; X e Y vetores ou matrizes de meshgrid. n é o número de
//     níveis (equidistantes); v, o vetor de níveis (dois iguais [v v] = um nível). Sem níveis, escolhe valores "redondos"
//     (5 a 10). contourf exige níveis equidistantes. Sem rótulos nos níveis (clabel), barra de cores nem contour3.
//  7. NÃO há 3-D (surf, mesh, plot3, contour3): o Plotly 3-D usa WebGL (regl), incompatível com a CSP sem unsafe-eval.

import { fail } from './errors.js';
import { toMatrix } from './value.js';
import { entry, build } from './fnlib.js';
import { callFunction } from './registry.js';
import * as F from './figures.js';
import {
  parseLineSpec, bad, num, text, colorValue, columns, pairs, parsePlotArgs, parseProps, isProp, isNumeric, merge, onoff,
} from './fn-graphics.js';

export const ENTRIES = [];
const add = (e) => ENTRIES.push(entry({ pure: false, retKind: 'none', onComplex: 'n/a', maxOut: 0, ...e }));

const lower = (v) => (typeof v === 'string' ? v.toLowerCase() : v);
const isText = (v) => typeof v === 'string';

/** Dados numéricos reais (matriz, escalar ou lógico) como Float64Array e forma. */
function realData(v, fname, what) {
  if (!isNumeric(v) || isText(v)) return bad(fname, `${what} deve ser numérico.`);
  const M = toMatrix(v);
  if (M.im) return bad(fname, `${what} deve ser real.`);
  return M;
}

/** Vetor real (linha ou coluna) como array. */
function vectorOf(v, fname, what) {
  const M = realData(v, fname, what);
  if (!(M.rows === 1 || M.cols === 1)) bad(fname, `${what} deve ser um vetor.`);
  return Array.from(M.re);
}

const numLike = (v) => (typeof v === 'number' ? v : typeof v === 'boolean' ? (v ? 1 : 0) : null);

// ---- histogram ---------------------------------------------------------------------------------------

const HIST_NORM = ['count', 'probability', 'pdf', 'countdensity', 'cumcount', 'cdf'];

/** Número de classes pela regra de Scott (σ amostral dos dados finitos), entre 1 e 100. */
function scottBins(re) {
  let n = 0; let s = 0; let lo = Infinity; let hi = -Infinity;
  for (const v of re) if (Number.isFinite(v)) { n++; s += v; if (v < lo) lo = v; if (v > hi) hi = v; }
  if (n < 2 || !(hi > lo)) return 1;
  const mean = s / n; let q = 0;
  for (const v of re) if (Number.isFinite(v)) q += (v - mean) ** 2;
  const h = (3.5 * Math.sqrt(q / (n - 1))) / Math.cbrt(n);
  return Math.min(100, Math.max(1, Math.ceil((hi - lo) / h)));
}

function histogramFn(args) {
  if (args.length < 1) bad('histogram', 'use histogram(x), histogram(x, nbins) ou histogram(x, edges).');
  const X = realData(args[0], 'histogram', 'x');
  let i = 1; let binArg = null;
  if (args.length > 1 && isNumeric(args[1]) && !isText(args[1])) { binArg = args[1]; i = 2; }
  const o = { norm: 'count', width: null, nbins: null, edges: null, face: null, alpha: 0.6, edge: '#000000', name: '' };
  if ((args.length - i) % 2) bad('histogram', 'os pares nome-valor devem vir completos.');
  for (; i < args.length; i += 2) {
    const k = lower(args[i]); const v = args[i + 1];
    if (!isText(args[i])) bad('histogram', 'propriedade inválida (use Normalization, BinWidth, NumBins, BinEdges, FaceColor, FaceAlpha, EdgeColor, DisplayName).');
    if (k === 'normalization') {
      if (!isText(v) || !HIST_NORM.includes(v.toLowerCase())) bad('histogram', "Normalization deve ser 'count', 'probability', 'pdf', 'countdensity', 'cumcount' ou 'cdf'.");
      o.norm = v.toLowerCase();
    } else if (k === 'binwidth') { o.width = num(v, 'histogram', 'BinWidth'); if (!(o.width > 0) || !Number.isFinite(o.width)) bad('histogram', 'BinWidth deve ser positivo.'); }
    else if (k === 'numbins') { o.nbins = num(v, 'histogram', 'NumBins'); if (!Number.isInteger(o.nbins) || o.nbins < 1) bad('histogram', 'NumBins deve ser um inteiro positivo.'); }
    else if (k === 'binedges') o.edges = vectorOf(v, 'histogram', 'BinEdges');
    else if (k === 'facecolor') o.face = colorValue(v, 'histogram');
    else if (k === 'facealpha') { o.alpha = num(v, 'histogram', 'FaceAlpha'); if (!(o.alpha >= 0 && o.alpha <= 1)) bad('histogram', 'FaceAlpha deve estar entre 0 e 1.'); }
    else if (k === 'edgecolor') o.edge = v === 'none' ? 'none' : colorValue(v, 'histogram');
    else if (k === 'displayname') { if (!isText(v)) bad('histogram', 'DisplayName deve ser um texto.'); o.name = v; }
    else bad('histogram', 'propriedade não suportada (use Normalization, BinWidth, NumBins, BinEdges, FaceColor, FaceAlpha, EdgeColor, DisplayName).');
  }
  // bordas: BinEdges / segundo argumento vetor > NumBins / segundo argumento escalar > BinWidth > automático (Scott)
  let edges = o.edges; let nbins = o.nbins;
  if (binArg !== null) {
    const B = realData(binArg, 'histogram', 'nbins/edges');
    if (B.rows * B.cols === 1) nbins = num(binArg, 'histogram', 'nbins'); else edges = vectorOf(binArg, 'histogram', 'edges');
  }
  const maxBins = F.FIGURE_LIMITS.maxBarPoints;
  if (!edges && nbins !== null && !(nbins >= 1 && Number.isInteger(nbins))) bad('histogram', 'nbins deve ser um inteiro positivo.');
  if (!edges && o.width !== null && nbins === null) {
    let lo = Infinity; let hi = -Infinity;
    for (const v of X.re) if (Number.isFinite(v)) { if (v < lo) lo = v; if (v > hi) hi = v; }
    if (!(lo <= hi)) bad('histogram', 'x não tem valores finitos para calcular as bordas.');
    const nb = Math.max(1, Math.ceil((hi - lo) / o.width - 1e-9));
    if (nb > maxBins) fail('figureLimit', { what: 'pontos em histogram', limit: maxBins });
    edges = Array.from({ length: nb + 1 }, (_, k) => lo + k * o.width);
  }
  if (!edges) {
    if (nbins === null) nbins = scottBins(X.re);
    if (nbins > maxBins) fail('figureLimit', { what: 'pontos em histogram', limit: maxBins });
  } else if (edges.length - 1 > maxBins) fail('figureLimit', { what: 'pontos em histogram', limit: maxBins });
  // a contagem é a de histcounts (fn-stats.js): mesma regra de bordas e de NaN
  const arg2 = edges ? build(1, edges.length, Float64Array.from(edges)) : nbins;
  const [counts, edgeV] = callFunction('histcounts', [args[0], arg2], 2);
  const cnt = Array.from(toMatrix(counts).re); const ed = Array.from(toMatrix(edgeV).re);
  let total = 0;
  for (const v of X.re) if (!Number.isNaN(v)) total++;
  const w = cnt.map((_, k) => ed[k + 1] - ed[k]);
  let y;
  if (o.norm === 'count') y = cnt;
  else if (o.norm === 'probability') y = cnt.map((c) => c / total);
  else if (o.norm === 'pdf') y = cnt.map((c, k) => c / (total * w[k]));
  else if (o.norm === 'countdensity') y = cnt.map((c, k) => c / w[k]);
  else { let acc = 0; y = cnt.map((c) => { acc += c; return o.norm === 'cdf' ? acc / total : acc; }); }
  const centers = cnt.map((_, k) => (ed[k] + ed[k + 1]) / 2);
  const uniform = w.every((v) => Math.abs(v - w[0]) <= 1e-12 * Math.abs(w[0]));
  F.beginPlot();
  F.addSeries({ kind: 'bar', x: centers, y, barWidth: uniform ? w[0] : w, faceAlpha: o.alpha, edge: o.edge, name: o.name, ...(o.face ? { color: o.face } : {}) });
  F.curAxes().barmode = 'overlay';
}

// ---- errorbar ---------------------------------------------------------------------------------------

function errorbarFn(args, _nargout, _io, _decls, names) {
  let end = args.findIndex((v) => isProp(v));
  if (end < 0) end = args.length;
  const props = parseProps(args.slice(end), 'errorbar');
  const body = args.slice(0, end);
  let spec = null;
  if (body.length && isText(body[body.length - 1])) {
    spec = parseLineSpec(body.pop());
    if (!spec) bad('errorbar', "especificação de linha inválida (exemplos: '-r', 'o--', 'k*').");
  }
  if (body.some((v) => !isNumeric(v) || isText(v))) bad('errorbar', 'os dados devem ser numéricos.');
  if (body.length === 6) bad('errorbar', 'barras de erro em x (seis argumentos) não são suportadas; use errorbar(x, y, err) ou errorbar(x, y, neg, pos).');
  if (body.length < 2 || body.length > 4) bad('errorbar', 'use errorbar(y, err), errorbar(x, y, err) ou errorbar(x, y, neg, pos).');
  const hasX = body.length >= 3;
  const y = vectorOf(hasX ? body[1] : body[0], 'errorbar', 'y');
  const x = hasX ? vectorOf(body[0], 'errorbar', 'x') : y.map((_, k) => k + 1);
  if (x.length !== y.length) bad('errorbar', `x e y devem ter o mesmo número de elementos (${x.length} e ${y.length}).`);
  const errOf = (v, what) => {
    const M = realData(v, 'errorbar', what);
    if (M.rows * M.cols === 1) return y.map(() => M.re[0]);
    const e = vectorOf(v, 'errorbar', what);
    if (e.length !== y.length) bad('errorbar', `${what} deve ter um elemento por ponto (ou ser escalar).`);
    return e;
  };
  const tail = body.slice(hasX ? 2 : 1);
  const neg = errOf(tail[0], 'err');
  const pos = tail.length > 1 ? errOf(tail[1], 'err') : neg;
  F.beginPlot();
  F.addSeries({ kind: 'errorbar', x, y, xName: hasX ? names?.[0] ?? null : null, yName: names?.[hasX ? 1 : 0] ?? null, errNeg: neg, errPos: pos, ...merge(spec, props) });
}

// ---- polarplot / polar -----------------------------------------------------------------------------

function polarFn(fname) {
  return (args) => {
    const { groups, props } = parsePlotArgs(args, fname);
    F.beginPlot();
    for (const g of groups) {
      const rho = g.y;
      let prs;
      if (g.x === undefined) { // polarplot(rho): ângulos igualmente espaçados em [0, 2π]
        const R = columns(rho);
        if (R.imc) bad(fname, 'rho deve ser real.');
        prs = (R.vector ? [R.cols.flat()] : R.cols).map((c) => [c.map((_, k) => (c.length > 1 ? (2 * Math.PI * k) / (c.length - 1) : 0)), c]);
      } else {
        if (columns(g.x).imc || columns(rho).imc) bad(fname, 'theta e rho devem ser reais.');
        prs = pairs(g.x, rho, fname);
      }
      for (const [theta, r] of prs) F.addSeries({ kind: 'polar', x: theta, y: r, ...merge(g.spec, props) });
    }
  };
}

// ---- yyaxis -------------------------------------------------------------------------------------------

function yyaxisFn(args) {
  const s = lower(args[0]);
  if (s !== 'left' && s !== 'right') bad('yyaxis', "use yyaxis('left') ou yyaxis('right').");
  F.setYSide(s);
}

// ---- fill ----------------------------------------------------------------------------------------------

function fillFn(args) {
  let end = args.findIndex((v) => isProp(v) || (isText(v) && ['facealpha', 'edgecolor', 'facecolor', 'linestyle'].includes(v.toLowerCase())));
  if (end < 0) end = args.length;
  const rest = args.slice(end);
  const o = { alpha: 1, edge: '#000000', width: 0.5, style: '-', name: '', face: null };
  if (rest.length % 2) bad('fill', 'os pares nome-valor devem vir completos.');
  for (let i = 0; i < rest.length; i += 2) {
    const k = lower(rest[i]); const v = rest[i + 1];
    if (k === 'facealpha') { o.alpha = num(v, 'fill', 'FaceAlpha'); if (!(o.alpha >= 0 && o.alpha <= 1)) bad('fill', 'FaceAlpha deve estar entre 0 e 1.'); }
    else if (k === 'edgecolor') o.edge = v === 'none' ? 'none' : colorValue(v, 'fill');
    else if (k === 'facecolor') o.face = colorValue(v, 'fill');
    else if (k === 'linewidth') { o.width = num(v, 'fill', 'LineWidth'); if (!(o.width > 0)) bad('fill', 'LineWidth deve ser positivo.'); }
    else if (k === 'linestyle') { if (!['-', '--', ':', '-.', 'none'].includes(v)) bad('fill', "LineStyle deve ser '-', '--', ':', '-.' ou 'none'."); o.style = v; }
    else if (k === 'displayname') { if (!isText(v)) bad('fill', 'DisplayName deve ser um texto.'); o.name = v; }
    else bad('fill', 'propriedade não suportada (use FaceAlpha, EdgeColor, FaceColor, LineWidth, LineStyle, DisplayName).');
  }
  const body = args.slice(0, end);
  if (body.length < 3 || body.length % 3) bad('fill', 'use fill(x, y, cor) (a cor por vértice e patch não são suportados).');
  F.beginPlot();
  for (let g = 0; g < body.length; g += 3) {
    const c = body[g + 2];
    if (!(isText(c) || (isNumeric(c) && toMatrix(c).rows * toMatrix(c).cols === 3))) bad('fill', 'a cor deve ser uma letra, um nome, "#rrggbb" ou um vetor [r g b] (cor por vértice não é suportada).');
    const color = o.face || colorValue(c, 'fill');
    for (const [x, y] of pairs(body[g], body[g + 1], 'fill')) {
      if (y.length < 3) bad('fill', 'o polígono precisa de pelo menos 3 vértices.');
      F.addSeries({ kind: 'fill', x, y, color, faceAlpha: o.alpha, edge: o.edge, lineWidth: o.width, lineStyle: o.style, name: o.name });
    }
  }
}

// ---- contour / contourf ------------------------------------------------------------------------------

/** Passo "redondo" (1, 2 ou 5 × 10^k) para ~10 níveis. */
function niceStep(range) {
  const raw = range / 10;
  const e = Math.pow(10, Math.floor(Math.log10(raw)));
  const m = raw / e;
  return (m <= 1 ? 1 : m <= 2 ? 2 : m <= 5 ? 5 : 10) * e;
}
const tidy = (v) => Number(v.toPrecision(12));

/** Níveis equidistantes? (contourf e o traço único do Plotly exigem.) */
export function uniformLevels(lv) {
  if (lv.length < 3) return true;
  const d = lv[1] - lv[0];
  return lv.every((v, k) => k === 0 || Math.abs(v - lv[k - 1] - d) <= 1e-9 * Math.max(Math.abs(d), Math.abs(lv[lv.length - 1] - lv[0])));
}

function axisValues(v, len, fname, what) {
  const M = realData(v, fname, what);
  const isVec = M.rows === 1 || M.cols === 1;
  let out;
  if (isVec && M.rows * M.cols === len) out = Array.from(M.re);
  else if (!isVec && what === 'X' && M.cols === len) out = Array.from({ length: len }, (_, j) => M.re[j * M.rows]);
  else if (!isVec && what === 'Y' && M.rows === len) out = Array.from(M.re.subarray(0, len));
  else bad(fname, `${what} deve ser um vetor com um elemento por coluna/linha de Z ou uma matriz do tamanho de Z (meshgrid).`);
  if (!out.every(Number.isFinite)) bad(fname, `${what} deve ser finito.`);
  const inc = out[1] > out[0];
  if (!out.every((q, k) => k === 0 || (inc ? q > out[k - 1] : q < out[k - 1]))) bad(fname, `${what} deve ser estritamente monótono.`);
  return out;
}

function contourFn(filled) {
  const fname = filled ? 'contourf' : 'contour';
  return (args) => {
    let end = args.findIndex((v) => isText(v));
    if (end < 0) end = args.length;
    const body = args.slice(0, end);
    let rest = args.slice(end);
    const o = { color: null, width: null, level: null };
    if (rest.length && !isProp(rest[0]) && !['levellist', 'linecolor', 'linewidth'].includes(lower(rest[0]))) {
      const spec = parseLineSpec(rest[0]);
      if (!spec) bad(fname, "especificação de linha inválida (use uma cor, por exemplo 'k', ou pares nome-valor).");
      if (spec.color) o.color = spec.color;
      rest = rest.slice(1);
    }
    if (rest.length % 2) bad(fname, 'os pares nome-valor devem vir completos.');
    for (let i = 0; i < rest.length; i += 2) {
      const k = lower(rest[i]); const v = rest[i + 1];
      if (k === 'linewidth') { o.width = num(v, fname, 'LineWidth'); if (!(o.width > 0)) bad(fname, 'LineWidth deve ser positivo.'); }
      else if (k === 'linecolor') o.color = colorValue(v, fname);
      else if (k === 'levellist') o.level = v;
      else bad(fname, 'propriedade não suportada (use LevelList, LineColor, LineWidth).');
    }
    if (body.some((v) => !isNumeric(v))) bad(fname, 'os dados devem ser numéricos.');
    if (body.length < 1 || body.length > 4) bad(fname, 'use contour(Z), contour(X, Y, Z) ou contour(X, Y, Z, níveis) (o mesmo vale para contourf).');
    const full = body.length >= 3;
    const Zv = full ? body[2] : body[0];
    const lvArg = full ? body[3] : body[1];
    const Z = realData(Zv, fname, 'Z');
    if (Z.rows < 2 || Z.cols < 2) bad(fname, 'Z deve ter pelo menos 2 linhas e 2 colunas.');
    const x = full ? axisValues(body[0], Z.cols, fname, 'X') : Array.from({ length: Z.cols }, (_, j) => j + 1);
    const y = full ? axisValues(body[1], Z.rows, fname, 'Y') : Array.from({ length: Z.rows }, (_, i) => i + 1);
    let zmin = Infinity; let zmax = -Infinity;
    for (const v of Z.re) if (Number.isFinite(v)) { if (v < zmin) zmin = v; if (v > zmax) zmax = v; }
    if (!(zmin <= zmax)) bad(fname, 'Z não tem valores finitos.');
    // níveis
    const spec = o.level !== null ? o.level : lvArg;
    let levels;
    if (spec !== undefined && spec !== null) {
      const L = realData(spec, fname, 'níveis');
      if (L.rows * L.cols === 0) bad(fname, 'os níveis não podem ser vazios.');
      if (L.rows * L.cols === 1 && o.level === null) {
        const n = L.re[0];
        if (!Number.isInteger(n) || n < 1 || n > 1000) bad(fname, 'o número de níveis deve ser um inteiro entre 1 e 1000.');
        levels = filled ? Array.from({ length: n + 1 }, (_, k) => tidy(zmin + ((zmax - zmin) * k) / n)) : Array.from({ length: n }, (_, k) => tidy(zmin + ((zmax - zmin) * (k + 1)) / (n + 1)));
      } else {
        if (!(L.rows === 1 || L.cols === 1)) bad(fname, 'os níveis devem ser um vetor.');
        levels = Array.from(L.re);
        if (!levels.every(Number.isFinite)) bad(fname, 'os níveis devem ser finitos.');
        levels = [...new Set(levels)].sort((p, q) => p - q);
        if (levels.length === 1 && L.rows * L.cols === 2) levels = [levels[0]];
      }
    } else if (zmax === zmin) levels = [zmin];
    else {
      const step = niceStep(zmax - zmin);
      const k0 = filled ? Math.floor(zmin / step) : Math.floor(zmin / step) + 1;
      const k1 = filled ? Math.ceil(zmax / step) : Math.ceil(zmax / step) - 1;
      levels = [];
      for (let k = k0; k <= k1; k++) levels.push(tidy(k * step));
      if (levels.length === 0) levels = [tidy((zmin + zmax) / 2)];
    }
    if (filled && !uniformLevels(levels)) bad(fname, 'contourf exige níveis equidistantes.');
    const z = Array.from({ length: Z.rows }, (_, i) => Array.from({ length: Z.cols }, (__, j) => Z.re[j * Z.rows + i]));
    F.beginPlot();
    F.addSeries({ kind: 'contour', x, y, z, levels, filled, lineWidth: o.width ?? (filled ? 0.5 : 1), ...(o.color ? { color: o.color } : {}) });
  };
}

// ---- tabela -------------------------------------------------------------------------------------------

const G = (name, fn, o) => add({ name, fn: (a, _n, _io, _d, names) => { fn(a, _n, _io, _d, names); return []; }, ...o });
G('histogram', histogramFn, { minIn: 1, maxIn: Infinity, doc: 'Histograma: histogram(x), histogram(x, nbins), histogram(x, edges), com "Normalization" (count, probability, pdf...) e "BinWidth".', example: 'histogram([1 2 2 3 3 3 4 4 5], 5)' });
G('errorbar', errorbarFn, { minIn: 2, maxIn: Infinity, doc: 'Linha com barras de erro: errorbar(y, err), errorbar(x, y, err), errorbar(x, y, neg, pos), com especificação de linha.', example: 'errorbar(1:4, [2 3 5 4], [0.2 0.3 0.4 0.2])' });
G('yyaxis', yyaxisFn, { minIn: 1, maxIn: 1, doc: 'Eixos y duplos: yyaxis("right") ou yyaxis("left") escolhe o lado em que os próximos plot, ylabel e ylim atuam. Também vale a sintaxe de comando: yyaxis right.', example: 'yyaxis("right")' });
G('polarplot', polarFn('polarplot'), { minIn: 1, maxIn: Infinity, doc: 'Gráfico em coordenadas polares: polarplot(theta, rho[, "-r"]) com theta em radianos; polarplot(rho) usa ângulos de 0 a 2π.', example: 'polarplot(0:0.1:2*pi, 1 + cos(0:0.1:2*pi))' });
G('polar', polarFn('polar'), { minIn: 2, maxIn: Infinity, doc: 'Nome legado de polarplot (MATLAB não recomenda desde a R2016a): polar(theta, rho[, "-r"]).', example: 'polar(0:0.1:2*pi, 1 + cos(0:0.1:2*pi))' });
G('fill', fillFn, { minIn: 3, maxIn: Infinity, doc: 'Polígono preenchido: fill(x, y, cor), com "FaceAlpha" e "EdgeColor"; matrizes: um polígono por coluna.', example: 'fill([0 1 1 0], [0 0 1 1], "r")' });
G('contour', contourFn(false), { minIn: 1, maxIn: Infinity, doc: 'Curvas de nível: contour(Z), contour(X, Y, Z), com número n ou vetor de níveis (contour(X, Y, Z, n)).', example: 'contour([1 2 3; 2 4 6; 3 6 9])' });
G('contourf', contourFn(true), { minIn: 1, maxIn: Infinity, doc: 'Curvas de nível preenchidas: contourf(Z), contourf(X, Y, Z[, n]); níveis equidistantes.', example: 'contourf([1 2 3; 2 4 6; 3 6 9])' });
