// Function Registry do Script Studio: gráficos 3-D (renderizador próprio em SVG, sem WebGL e sem unsafe-eval; ver
// docs/SCRIPT-EXECUTION.md, "Figuras", e docs/SCRIPT-RUNTIME.md, "Gráficos 3-D"). plot3, scatter3, surf, mesh, shading, zlabel, zlim,
// view, colorbar, colormap. Complementa fn-graphics.js (mesmos utilitários, mesmo estado em figures.js). Módulo ESM puro, sem DOM.
//
// Divergências em relação ao MATLAB (resumo; a lista completa está em docs/SCRIPT-RUNTIME.md):
//  1. plot3(x, y, z[, LineSpec], pares) e vários trios na mesma chamada; vetores de mesmo tamanho ou matrizes de mesmo tamanho (uma linha
//     por coluna). Pares: LineWidth, DisplayName, Color, LineStyle, Marker, MarkerSize, MarkerFaceColor, MarkerEdgeColor.
//  2. scatter3(x, y, z[, S[, C]][, 'filled'], pares): S área em pontos² (escalar ou vetor, padrão 36); C letra/nome/#rrggbb/[r g b],
//     vetor de n valores (cor por valor no colormap) ou matriz n×3 (RGB por ponto). Marcadores desenhados: o . s d ^ v < > + x *;
//     p e h saem como círculos.
//  3. surf/mesh: surf(Z), surf(Z, C), surf(X, Y, Z[, C]) com X e Y vetores (x tem uma entrada por coluna de Z, y uma por linha) ou
//     matrizes do tamanho de Z (meshgrid). Pares: FaceAlpha, EdgeColor, FaceColor, DisplayName, LineWidth. 'interp' é tratado como 'flat'
//     (cor por face, sem interpolação de Gouraud). Faces com NaN/Inf em qualquer vértice não são desenhadas. Sem surfc, meshc, contour3,
//     surfl, waterfall, ribbon nem handles.
//  4. Limites (figures.js): até 200 × 200 faces por superfície (201 × 201 vértices); acima, subamostra por passo inteiro (sempre com a
//     primeira e a última linha/coluna) com aviso `Graphics:decimated3`; plot3/scatter3 acima de 20 000 pontos são subamostrados com o
//     aviso `Graphics:decimated`.
//  5. colormap('parula' | 'jet' | 'gray' | 'viridis'): o padrão é uma aproximação de parula (8 pontos de controle, ver figure-3d-core.js).
//     colormap vale por eixos (no MATLAB, por figura) e não aceita matriz. Sem caxis/clim: a escala de cor é o intervalo de Z (ou de C).
//  6. view(az, el), view([az el]), view(2) e view(3); sem saída ([az, el] = view não existe). zlim([min max]) ou zlim('auto').
//  7. Eixos 2-D e 3-D não se misturam no mesmo conjunto de eixos (subplot separa).

import { toMatrix } from './value.js';
import { entry } from './fnlib.js';
import { emitWarning } from './io.js';
import * as F from './figures.js';
import { labelArgs, bad, num, text, colorValue, columns, parseProps, parseLineSpec, isProp, isNumeric, merge, onoff } from './fn-graphics.js';

export const ENTRIES = [];
const add = (e) => ENTRIES.push(entry({ pure: false, retKind: 'none', onComplex: 'n/a', maxOut: 0, ...e }));
const isText = (v) => typeof v === 'string';
const lower = (v) => (typeof v === 'string' ? v.toLowerCase() : v);

/** Matriz real do argumento (erro se não numérica ou complexa). */
function realMatrix(v, fname, what) {
  if (!isNumeric(v) || isText(v)) return bad(fname, `${what} deve ser numérico.`);
  const M = toMatrix(v);
  if (M.im) return bad(fname, `${what} deve ser real.`);
  return M;
}

// ---- plot3 ---------------------------------------------------------------------------------------------

/** Trios (x, y, z, LineSpec opcional) até o primeiro par nome-valor. */
function parsePlot3Args(args, fname) {
  let end = args.findIndex((v) => isProp(v));
  if (end < 0) end = args.length;
  const props = parseProps(args.slice(end), fname);
  const body = args.slice(0, end);
  const groups = [];
  let i = 0;
  while (i < body.length) {
    if (i + 2 >= body.length || ![body[i], body[i + 1], body[i + 2]].every((v) => isNumeric(v) && !isText(v))) bad(fname, 'use plot3(x, y, z[, LineSpec]) com dados numéricos.');
    const g = { xi: i, yi: i + 1, zi: i + 2, x: body[i], y: body[i + 1], z: body[i + 2], spec: null };
    i += 3;
    if (isText(body[i])) {
      g.spec = parseLineSpec(body[i]);
      if (!g.spec) bad(fname, `especificação de linha '${body[i]}' inválida (exemplos: '-r', 'o--', 'k*').`);
      i += 1;
    }
    groups.push(g);
  }
  if (groups.length === 0) bad(fname, 'faltam os dados.');
  return { groups, props };
}

/** (x, y, z) como lista de [xs, ys, zs]: vetores de mesmo comprimento ou matrizes de mesmo tamanho (uma curva por coluna). */
function triples(g, fname) {
  const X = columns(g.x); const Y = columns(g.y); const Z = columns(g.z);
  if (X.imc || Y.imc || Z.imc) bad(fname, 'x, y e z devem ser reais.');
  if (X.vector && Y.vector && Z.vector) {
    const x = X.cols.flat(); const y = Y.cols.flat(); const z = Z.cols.flat();
    if (x.length !== y.length || x.length !== z.length) bad(fname, `x, y e z devem ter o mesmo número de elementos (${x.length}, ${y.length} e ${z.length}).`);
    return [[x, y, z]];
  }
  if (X.rows === Y.rows && X.ncols === Y.ncols && X.rows === Z.rows && X.ncols === Z.ncols) return X.cols.map((c, j) => [c, Y.cols[j], Z.cols[j]]);
  return bad(fname, 'x, y e z devem ser vetores do mesmo comprimento ou matrizes do mesmo tamanho.');
}

function plot3Fn(args, _nargout, _io, _decls, names) {
  const { groups, props } = parsePlot3Args(args, 'plot3');
  F.beginPlot();
  for (const g of groups) {
    const trs = triples(g, 'plot3');
    const single = trs.length === 1;
    const nm = names ? { xName: names[g.xi] ?? null, yName: names[g.yi] ?? null, zName: single ? names[g.zi] ?? null : null } : {};
    for (const [x, y, z] of trs) F.addSeries3({ kind: 'line3', fname: 'plot3', x, y, z, ...nm, ...merge(g.spec, props) });
  }
}

// ---- scatter3 ------------------------------------------------------------------------------------------

const hex2 = (v) => Math.round(Math.min(1, Math.max(0, v)) * 255).toString(16).padStart(2, '0');

function scatter3Fn(args, _nargout, _io, _decls, names) {
  const isFilled = (a) => isText(a) && a.toLowerCase() === 'filled';
  const filled = args.some(isFilled);
  const keep = args.map((a, i) => i).filter((i) => !isFilled(args[i]));
  const a2 = keep.map((i) => args[i]);
  let end = a2.findIndex((a, i) => i >= 3 && isProp(a));
  if (end < 0) end = a2.length;
  const props = parseProps(a2.slice(end), 'scatter3');
  const body = a2.slice(0, end);
  // scatter3(x, y, z, 'g'): cor em texto no lugar de S vale como C (como o MATLAB); S fica no padrão
  if (isText(body[3]) && body.length === 4) body.splice(3, 0, undefined);
  if (body.length < 3 || body.length > 5) bad('scatter3', 'use scatter3(x, y, z[, S[, C]]).');
  const vec = (v, what) => { const M = realMatrix(v, 'scatter3', what); return Array.from(M.re); };
  const x = vec(body[0], 'x'); const y = vec(body[1], 'y'); const z = vec(body[2], 'z');
  if (x.length !== y.length || x.length !== z.length) bad('scatter3', `x, y e z devem ter o mesmo número de elementos (${x.length}, ${y.length} e ${z.length}).`);
  const n = x.length;
  let sizes = null;
  if (body[3] !== undefined && !(isNumeric(body[3]) && !isText(body[3]) && toMatrix(body[3]).re.length === 0)) {
    const s = vec(body[3], 'S');
    if (s.length !== 1 && s.length !== n) bad('scatter3', 'o vetor de tamanhos deve ter um elemento por ponto.');
    props.markerSize = Math.sqrt(s.length === 1 ? s[0] : 36);
    if (s.length > 1) sizes = s.map((v) => Math.sqrt(v));
  }
  let color = null; let cvals = null; let crgb = null;
  const C = body[4];
  if (C !== undefined) {
    if (isText(C)) color = colorValue(C, 'scatter3');
    else {
      const M = realMatrix(C, 'scatter3', 'C');
      const rgbRow = M.rows === 1 && M.cols === 3 && Array.from(M.re).every((q) => q >= 0 && q <= 1);
      if (rgbRow) color = `#${hex2(M.re[0])}${hex2(M.re[1])}${hex2(M.re[2])}`;
      else if (M.cols === 3 && M.rows === n && n > 1) {
        crgb = Array.from({ length: n }, (_, i) => `#${hex2(M.re[i])}${hex2(M.re[M.rows + i])}${hex2(M.re[2 * M.rows + i])}`);
      } else if (M.re.length === n) cvals = Array.from(M.re);
      else bad('scatter3', 'C deve ser uma cor, um vetor com um valor por ponto ou uma matriz n×3 (RGB por ponto).');
    }
  }
  F.beginPlot();
  const nm = names ? { xName: names[keep[0]] ?? null, yName: names[keep[1]] ?? null, zName: names[keep[2]] ?? null } : {};
  F.addSeries3({ kind: 'scatter3', fname: 'scatter3', x, y, z, marker: 'o', lineStyle: 'none', filled, sizes, cvals, crgb, ...(color ? { color } : {}), ...nm, ...props });
}

// ---- surf / mesh -------------------------------------------------------------------------------------

/** Índices amostrados de 0..n-1 com no máximo `maxFaces` + 1 pontos (passo inteiro; sempre inclui o último). */
export function gridIndices(n, maxFaces = F.FIGURE_LIMITS.maxSurfFaces) {
  const step = Math.max(1, Math.ceil((n - 1) / maxFaces));
  const out = [];
  for (let i = 0; i < n; i += step) out.push(i);
  if (out[out.length - 1] !== n - 1) out.push(n - 1);
  return out;
}

const SURF_PROPS = ['facealpha', 'edgecolor', 'facecolor', 'displayname', 'linewidth'];

function surfFn(kind) {
  const fname = kind;
  return (args, _nargout, _io, _decls, names) => {
    let end = args.findIndex((v) => isText(v));
    if (end < 0) end = args.length;
    const rest = args.slice(end);
    const o = {};
    if (rest.length % 2) bad(fname, 'os pares nome-valor devem vir completos.');
    for (let i = 0; i < rest.length; i += 2) {
      const k = lower(rest[i]); const v = rest[i + 1];
      if (!SURF_PROPS.includes(k)) bad(fname, 'propriedade não suportada (use FaceAlpha, EdgeColor, FaceColor, DisplayName, LineWidth).');
      if (k === 'facealpha') { o.faceAlpha = num(v, fname, 'FaceAlpha'); if (!(o.faceAlpha >= 0 && o.faceAlpha <= 1)) bad(fname, 'FaceAlpha deve estar entre 0 e 1.'); }
      else if (k === 'linewidth') { o.lineWidth = num(v, fname, 'LineWidth'); if (!(o.lineWidth > 0)) bad(fname, 'LineWidth deve ser positivo.'); }
      else if (k === 'displayname') { if (!isText(v)) bad(fname, 'DisplayName deve ser um texto.'); o.name = v; }
      else {
        const mode = isText(v) ? v.toLowerCase() : '';
        const val = mode === 'none' ? 'none' : mode === 'flat' || mode === 'interp' ? 'flat' : colorValue(v, fname);
        if (k === 'edgecolor') o.edgeColor = val; else o.faceColor = val;
      }
    }
    const body = args.slice(0, end);
    if (body.length < 1 || body.length > 4) bad(fname, 'use surf(Z) ou surf(X, Y, Z[, C]) (o mesmo vale para mesh).');
    if (body.some((v) => !isNumeric(v))) bad(fname, 'os dados devem ser numéricos.');
    let Xv; let Yv; let Zv; let Cv; let zi;
    if (body.length === 1) { Zv = body[0]; zi = 0; } else if (body.length === 2) { [Zv, Cv] = body; zi = 0; } else { [Xv, Yv, Zv, Cv] = body; zi = 2; }
    const Z = realMatrix(Zv, fname, 'Z');
    const { rows, cols } = Z;
    if (rows < 2 || cols < 2) bad(fname, 'Z deve ter pelo menos 2 linhas e 2 colunas.');
    const axisOf = (v, len, along, what) => { // vetor com um valor por coluna/linha, ou matriz do tamanho de Z
      if (v === undefined) return { at: (i, j) => (along === 'x' ? j + 1 : i + 1) };
      const M = realMatrix(v, fname, what);
      const isVec = M.rows === 1 || M.cols === 1;
      if (isVec && M.re.length === len) return { at: (i, j) => M.re[along === 'x' ? j : i] };
      if (M.rows === rows && M.cols === cols) return { at: (i, j) => M.re[j * rows + i] };
      if (along === 'x') return bad(fname, `${what} deve ser um vetor com um elemento por coluna de Z ou uma matriz do tamanho de Z (meshgrid).`);
      return bad(fname, `${what} deve ser um vetor com um elemento por linha de Z ou uma matriz do tamanho de Z (meshgrid).`);
    };
    const gx = axisOf(Xv, cols, 'x', 'X'); const gy = axisOf(Yv, rows, 'y', 'Y');
    let gc = null;
    if (Cv !== undefined) {
      const Cm = realMatrix(Cv, fname, 'C');
      if (Cm.rows !== rows || Cm.cols !== cols) bad(fname, 'C deve ter o tamanho de Z.');
      gc = { at: (i, j) => Cm.re[j * rows + i] };
    }
    const ri = gridIndices(rows); const ci = gridIndices(cols);
    const nr = ri.length; const nc = ci.length;
    const x = new Array(nr * nc); const y = new Array(nr * nc); const z = new Array(nr * nc); const c = gc ? new Array(nr * nc) : null;
    for (let a = 0; a < nr; a++) {
      for (let b = 0; b < nc; b++) {
        const i = ri[a]; const j = ci[b]; const k = a * nc + b;
        x[k] = gx.at(i, j); y[k] = gy.at(i, j); z[k] = Z.re[j * rows + i];
        if (c) c[k] = gc.at(i, j);
      }
    }
    let decimated = 0;
    if (nr !== rows || nc !== cols) {
      decimated = rows * cols;
      emitWarning(`superfície de ${rows}×${cols} pontos reduzida a ${nr}×${nc} para o gráfico (os valores do workspace não mudam).`, 'Graphics:decimated3', { rows, cols, nr, nc });
    }
    F.beginPlot();
    const nm = names ? { xName: zi === 2 ? names[0] ?? null : null, yName: zi === 2 ? names[1] ?? null : null, zName: names[zi] ?? null } : {};
    const defaults = kind === 'mesh' ? { faceColor: 'background', edgeColor: 'flat' } : {};
    F.addSeries3({ kind: kind === 'mesh' ? 'mesh' : 'surf', fname, x, y, z, rows: nr, cols: nc, cvals: c, decimated, ...defaults, ...nm, ...o });
  };
}

function shadingFn(args) {
  const s = lower(args[0]);
  if (!['flat', 'interp', 'faceted'].includes(s)) bad('shading', "use shading('flat'), shading('interp') ou shading('faceted').");
  F.setShading(s);
}

// ---- eixos 3-D -----------------------------------------------------------------------------------------

function zlimFn(args) {
  if (typeof args[0] === 'string') {
    if (!['auto', 'manual'].includes(args[0].toLowerCase())) bad('zlim', 'use zlim("auto") ou zlim([min max]).');
    if (args[0].toLowerCase() === 'auto') F.setZLim(null);
    return;
  }
  const M = toMatrix(args[0]);
  if (M.rows * M.cols !== 2 || M.im) bad('zlim', 'os limites devem ser um vetor real [min max].');
  const [a, b] = [M.re[0], M.re[1]];
  if (Number.isNaN(a) || Number.isNaN(b) || !(a < b)) bad('zlim', 'o limite inferior deve ser menor que o superior (e não NaN).');
  F.setZLim([a, b]);
}

function viewFn(args) {
  if (args.length === 1) {
    const M = realMatrix(args[0], 'view', 'o argumento');
    if (M.re.length === 1) {
      if (M.re[0] === 2) { F.setView(0, 90); return; }
      if (M.re[0] === 3) { F.setView(-37.5, 30); return; }
      bad('view', 'view(n) aceita n = 2 ou n = 3.');
    }
    if (M.re.length !== 2) bad('view', 'use view(az, el), view([az el]), view(2) ou view(3).');
    args = [M.re[0], M.re[1]];
  } else if (args.length !== 2) bad('view', 'use view(az, el), view([az el]), view(2) ou view(3).');
  const az = num(args[0], 'view', 'az'); const el = num(args[1], 'view', 'el');
  if (!Number.isFinite(az) || !Number.isFinite(el)) bad('view', 'az e el devem ser finitos.');
  if (el < -90 || el > 90) bad('view', 'a elevação deve estar entre -90 e 90 graus.');
  F.setView(((((az + 180) % 360) + 360) % 360) - 180, el);
}

function colorbarFn(args) {
  if (args.length > 1) bad('colorbar', "use colorbar(), colorbar('on') ou colorbar('off').");
  const on = args.length ? onoff(args[0], 'colorbar') === 'on' : true;
  F.setColorbar(on);
}

function colormapFn(args) {
  const s = lower(args[0]);
  if (s === 'default') { F.setColormap('parula'); return; }
  if (!F.COLORMAPS.includes(s)) bad('colormap', "mapas de cores disponíveis: 'parula' (padrão), 'jet', 'gray' e 'viridis'.");
  F.setColormap(s);
}

// ---- tabela --------------------------------------------------------------------------------------------

const G = (name, fn, o) => add({ name, fn: (a, n, io, d, names) => { fn(a, n, io, d, names); return []; }, ...o });
G('plot3', plot3Fn, { minIn: 3, maxIn: Infinity, doc: 'Linha 3-D: plot3(x, y, z[, "-r"]), vários trios, matrizes (uma curva por coluna) e pares LineWidth, DisplayName, Color, Marker...', example: 'plot3(cos(0:0.1:6), sin(0:0.1:6), 0:0.1:6)' });
G('scatter3', scatter3Fn, { minIn: 3, maxIn: Infinity, doc: 'Dispersão 3-D: scatter3(x, y, z[, S[, C]]), com tamanho S (área), cor C (cor, valores pelo colormap ou RGB por ponto) e "filled".', example: 'scatter3([1 2 3], [2 1 3], [3 2 1], 50, [1 2 3], "filled")' });
G('surf', surfFn('surf'), { minIn: 1, maxIn: Infinity, doc: 'Superfície 3-D: surf(Z), surf(X, Y, Z[, C]) com cor por Z (colormap) e pares FaceAlpha, EdgeColor, FaceColor, DisplayName.', example: 'surf([1 2; 3 4])' });
G('mesh', surfFn('mesh'), { minIn: 1, maxIn: Infinity, doc: 'Malha 3-D: mesh(Z), mesh(X, Y, Z[, C]): arestas coloridas por Z, faces na cor de fundo (linhas ocultas).', example: 'mesh([1 2; 3 4])' });
G('shading', shadingFn, { minIn: 1, maxIn: 1, doc: 'Bordas das superfícies: shading("flat") (sem bordas), shading("interp") (como flat) ou shading("faceted") (bordas pretas).', example: 'shading("flat")' });
G('zlabel', (a) => { F.setZLabel(...labelArgs(a,'zlabel')); return []; }, { minIn: 1, maxIn: 3, doc: 'Rótulo do eixo z (eixos 3-D).', example: 'zlabel("z (m)")' });
G('zlim', zlimFn, { minIn: 1, maxIn: 1, doc: 'Limites do eixo z: zlim([min max]) ou zlim("auto").', example: 'zlim([0 1])' });
G('view', viewFn, { minIn: 1, maxIn: 2, doc: 'Ponto de vista 3-D: view(az, el) em graus (padrão -37.5, 30), view([az el]), view(2) (de cima) e view(3).', example: 'view(45, 30)' });
G('colorbar', colorbarFn, { minIn: 0, maxIn: 1, doc: 'Barra de cores dos eixos 3-D: colorbar() liga, colorbar("off") desliga.', example: 'colorbar()' });
G('colormap', colormapFn, { minIn: 1, maxIn: 1, doc: 'Mapa de cores dos eixos 3-D: colormap("parula") (padrão, aproximado), "jet", "gray" ou "viridis".', example: 'colormap("jet")' });

