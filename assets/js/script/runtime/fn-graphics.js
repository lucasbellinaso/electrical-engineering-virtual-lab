// Function Registry do Script Studio: gráficos (fase 7). figure, clf, cla, close, hold, subplot, plot, semilogx, semilogy, loglog, stem,
// stairs, bar, scatter, area, title, xlabel, ylabel, sgtitle, legend, grid, axis, xlim, ylim, text, drawnow.
// Módulo ESM puro. Formato das entradas e utilitários em fnlib.js; o estado e a decimação estão em figures.js.
//
// Todas têm efeitos (pure: false) e, exceto `figure` e `gcf`, maxOut 0: `h = plot(...)` é `noOutput` (sem handles de gráficos).
// A sintaxe de comando existe (regra do MATLAB, ver docs/SCRIPT-GRAMMAR.md, regra 7): `hold on` chama hold('on'), `grid on` grid('on') etc.; os argumentos chegam como texto.
//
// Divergências em relação ao MATLAB:
//  1. Sem handles, propriedades por set/get, imagens e `subplot` com 'position'. Gráficos 3-D: fn-graphics3d.js.
//  2. plot(Z) complexo desenha parte real × imaginária (como o MATLAB); plot(x, Z) ignora a parte imaginária, com aviso.
//  3. Pares nome-valor aceitos: LineWidth, DisplayName, Color, LineStyle, Marker, MarkerSize, MarkerFaceColor, MarkerEdgeColor.
//     LineSpec: cor (r g b c m y k w), linha (- -- : -.) e marcador (o + * . x s d ^ v > < p h), em qualquer ordem.
//     Só marcador (`'o'`) desenha só os marcadores, como o MATLAB.
//  4. plot sobre eixos vazios preserva título, rótulos e grade já definidos (o MATLAB os restauraria); com séries e hold off substitui.
//  5. Limites (figures.js): 20 figuras, 16 eixos por figura, 100 séries por eixos, 20 000 pontos por linha (acima, decimação que
//     preserva mínimo e máximo, com aviso), 5 000 em stem/bar, 500 000 por figura; acima disso `figureLimit`.
//  6. xlim/ylim/axis não devolvem os limites automáticos (a escala automática é calculada pela página).
//  7. bar aceita bar(y), bar(x, y), bar(x, y, largura) e 'stacked'/'grouped'; matriz y vira uma série por coluna.
//  9. Grade ligada por padrão em eixos novos (no MATLAB começa desligada); grid('off') desliga. Eixos polares já a têm.
// 10. Rótulos automáticos (o MATLAB não tem): sem xlabel/ylabel/legend explícitos, a ESPECIFICAÇÃO (figures.js, autoLabels) usa o nome
//     simples dos argumentos (o identificador que o tradutor informa; indexação, operador, chamada e literal não têm nome):
//     xlabel = x comum a todas as séries; ylabel = y da série única; legenda = nomes (y ou DisplayName) quando há mais de uma série e todas
//     têm nome. plot(y), matriz Y, y complexo, bar/scatter etc., eixos polares e yyaxis não geram rótulos. Explícitos (antes ou depois)
//     e legend('off') prevalecem. title não é automático. Os automáticos levam xlabelAuto/ylabelAuto/legend.auto/nameAuto.
//  8. scatter: s escalar ou vetor (área em pontos², padrão 36), c cor (letra, nome ou [r g b] 1×3),
//     vetor de n valores (cor por valor: mapa de cores aproximando o parula do MATLAB, escala de min a max de C, sem colorbar) ou matriz n×3 de RGB
//     (uma cor por ponto); um 1×3 é sempre uma cor única, mesmo com 3 pontos (como o MATLAB); 'filled' preenche.

import { fail } from './errors.js';
import { isMatrix, toMatrix, sizeOf } from './value.js';
import { entry } from './fnlib.js';
import { emitWarning, isValidOutputPath } from './io.js';
import * as F from './figures.js';

export const ENTRIES = [];
const add = (e) => ENTRIES.push(entry({ pure: false, retKind: 'none', onComplex: 'n/a', maxOut: 0, ...e }));
const bad = (name, detail) => fail('badArgument', { name, detail });

// ---- cores e estilos ------------------------------------------------------------------------------------

export const COLOR_LETTERS = Object.freeze({ r: '#ff0000', g: '#00ff00', b: '#0000ff', c: '#00ffff', m: '#ff00ff', y: '#ffff00', k: '#000000', w: '#ffffff' });
const COLOR_NAMES = { red: 'r', green: 'g', blue: 'b', cyan: 'c', magenta: 'm', yellow: 'y', black: 'k', white: 'w' };
const MARKERS = new Set(['o', '+', '*', '.', 'x', 's', 'd', '^', 'v', '>', '<', 'p', 'h']);
const hex2 = (v) => Math.round(Math.min(1, Math.max(0, v)) * 255).toString(16).padStart(2, '0');

function colorValue(v, fname) {
  if (typeof v === 'string') {
    const s = v.toLowerCase();
    const letter = s.length === 1 ? s : COLOR_NAMES[s];
    if (letter && COLOR_LETTERS[letter]) return COLOR_LETTERS[letter];
    if (/^#[0-9a-f]{6}$/.test(s)) return s;
    return bad(fname, `cor '${v}' desconhecida; use r g b c m y k w, um nome (red, blue...), '#rrggbb' ou [r g b].`);
  }
  if (isMatrix(v) && v.rows * v.cols === 3 && !v.im && Array.from(v.re).every((x) => x >= 0 && x <= 1)) return `#${hex2(v.re[0])}${hex2(v.re[1])}${hex2(v.re[2])}`;
  return bad(fname, 'a cor deve ser uma letra, um nome, "#rrggbb" ou um vetor [r g b] entre 0 e 1.');
}

/** Interpreta '-r', 'o--', 'k*'... Devolve {color, lineStyle, marker} ou null se o texto não for uma LineSpec. */
export function parseLineSpec(s) {
  let rest = s; let color = null; let lineStyle = null; let marker = null;
  while (rest.length) {
    const two = rest.slice(0, 2);
    if (two === '--' || two === '-.') { if (lineStyle) return null; lineStyle = two; rest = rest.slice(2); continue; }
    const ch = rest[0];
    if (ch === '-' || ch === ':') { if (lineStyle) return null; lineStyle = ch; } else if (COLOR_LETTERS[ch]) { if (color) return null; color = COLOR_LETTERS[ch]; } else if (MARKERS.has(ch)) { if (marker) return null; marker = ch; } else return null;
    rest = rest.slice(1);
  }
  return { color, lineStyle: lineStyle ?? (marker ? 'none' : null), marker };
}

const PROPS = new Map(['linewidth', 'displayname', 'color', 'linestyle', 'marker', 'markersize', 'markerfacecolor', 'markeredgecolor', 'interpreter'].map((p) => [p, p]));
const isProp = (v) => typeof v === 'string' && PROPS.has(v.toLowerCase());
const LINE_STYLES = new Set(['-', '--', ':', '-.', 'none']);

/** Pares nome-valor (depois dos dados). Devolve opções para addSeries. */
function parseProps(rest, fname) {
  const o = {};
  if (rest.length % 2) bad(fname, 'os pares nome-valor devem vir completos.');
  for (let i = 0; i < rest.length; i += 2) {
    if (!isProp(rest[i])) bad(fname, `propriedade ${typeof rest[i] === 'string' ? `'${rest[i]}'` : 'inválida'} não suportada (use LineWidth, DisplayName, Color, LineStyle, Marker, MarkerSize, MarkerFaceColor, MarkerEdgeColor).`);
    const k = rest[i].toLowerCase(); const v = rest[i + 1];
    if (k === 'displayname') { if (typeof v !== 'string') bad(fname, 'DisplayName deve ser um texto.'); o.name = v; }
    else if (k === 'interpreter') o.nameMode=interpreter(v,fname);
    else if (k === 'linewidth') { o.lineWidth = num(v, fname, 'LineWidth'); if (!(o.lineWidth > 0)) bad(fname, 'LineWidth deve ser positivo.'); }
    else if (k === 'markersize') { o.markerSize = num(v, fname, 'MarkerSize'); if (!(o.markerSize > 0)) bad(fname, 'MarkerSize deve ser positivo.'); }
    else if (k === 'color') o.color = colorValue(v, fname);
    else if (k === 'linestyle') { if (!LINE_STYLES.has(v)) bad(fname, "LineStyle deve ser '-', '--', ':', '-.' ou 'none'."); o.lineStyle = v; }
    else if (k === 'marker') { if (v !== 'none' && !MARKERS.has(v)) bad(fname, `Marker '${v}' desconhecido.`); o.marker = v; }
    else { const c = typeof v === 'string' && (v === 'none' || v === 'auto') ? v : colorValue(v, fname); if (k === 'markerfacecolor') o.markerFace = c; else o.markerEdge = c; }
  }
  return o;
}

function num(v, fname, what) {
  if (typeof v === 'number') return v;
  if (typeof v === 'boolean') return v ? 1 : 0;
  if (isMatrix(v) && v.rows * v.cols === 1 && !v.im) return v.re[0];
  return bad(fname, `${what} deve ser um escalar real.`);
}
const text = (v, fname, what) => (typeof v === 'string' ? v : bad(fname, `${what} deve ser um texto.`));
const isNumeric = (v) => typeof v === 'number' || typeof v === 'boolean' || isMatrix(v);

// ---- dados -----------------------------------------------------------------------------------------------

/** Colunas de uma matriz como arrays: {cols: number[][], n: linhas}. Complexos ficam com re/im separados. */
function columns(v) {
  const M = toMatrix(v);
  const cols = []; const imc = [];
  for (let j = 0; j < M.cols; j++) {
    cols.push(Array.from(M.re.subarray(j * M.rows, (j + 1) * M.rows)));
    if (M.im) imc.push(Array.from(M.im.subarray(j * M.rows, (j + 1) * M.rows)));
  }
  return { cols, imc: M.im ? imc : null, rows: M.rows, ncols: M.cols, vector: M.rows === 1 || M.cols === 1 };
}

const range = (n) => Array.from({ length: n }, (_, i) => i + 1);

/** (x, y) → lista de [xs, ys]: vetor/vetor, matriz Y com vetor x (linhas ou colunas), matrizes iguais (colunas); Y sozinho. */
function pairs(xv, yv, fname) {
  if (xv === undefined) { // plot(Y)
    const Y = columns(yv);
    if (Y.imc) { // complexo: parte real × imaginária
      return Y.vector ? [[Y.cols.flat(), Y.imc.flat()]] : Y.cols.map((c, j) => [c, Y.imc[j]]);
    }
    if (Y.vector) { const y = Y.cols.flat(); return [[range(y.length), y]]; }
    return Y.cols.map((c) => [range(Y.rows), c]);
  }
  const X = columns(xv); const Y = columns(yv);
  if (Y.imc || X.imc) emitWarning('as partes imaginárias de X e/ou Y complexos foram ignoradas.', 'Graphics:imaginaryIgnored');
  if (X.vector && Y.vector) {
    const x = X.cols.flat(); const y = Y.cols.flat();
    if (x.length !== y.length) bad(fname, `x e y devem ter o mesmo número de elementos (${x.length} e ${y.length}).`);
    return [[x, y]];
  }
  if (X.vector) {
    const x = X.cols.flat();
    if (x.length === Y.rows) return Y.cols.map((c) => [x, c]);
    if (x.length === Y.ncols) return Array.from({ length: Y.rows }, (_, i) => [x, Y.cols.map((c) => c[i])]);
    return bad(fname, `o comprimento de x (${x.length}) não combina com as dimensões de y (${Y.rows}×${Y.ncols}).`);
  }
  if (X.rows === Y.rows && X.ncols === Y.ncols) return X.cols.map((c, j) => [c, Y.cols[j]]);
  return bad(fname, 'X e Y matriciais devem ter o mesmo tamanho.');
}

/** Separa os argumentos em grupos {x, y, spec} + propriedades finais. */
function parsePlotArgs(args, fname) {
  let end = args.findIndex((v) => isProp(v));
  if (end < 0) end = args.length;
  const props = parseProps(args.slice(end), fname);
  const body = args.slice(0, end);
  const groups = [];
  let i = 0;
  while (i < body.length) {
    if (!isNumeric(body[i]) || typeof body[i] === 'string') bad(fname, 'os dados devem ser numéricos.');
    let x; let y; let xi = -1; let yi;
    if (i + 1 < body.length && isNumeric(body[i + 1]) && typeof body[i + 1] !== 'string') { x = body[i]; y = body[i + 1]; xi = i; yi = i + 1; i += 2; } else { y = body[i]; yi = i; i += 1; }
    let spec = null;
    if (typeof body[i] === 'string') {
      spec = parseLineSpec(body[i]);
      if (!spec) bad(fname, `especificação de linha '${body[i]}' inválida (exemplos: '-r', 'o--', 'k*').`);
      i += 1;
    }
    groups.push({ x, y, spec, xi, yi });
  }
  if (groups.length === 0) bad(fname, 'faltam os dados.');
  return { groups, props };
}

const merge = (spec, props) => {
  const o = { ...(spec || {}) };
  for (const k of Object.keys(o)) if (o[k] === null) delete o[k];
  return { ...o, ...props };
};

/**
 * Nomes simples (rótulos automáticos) de um grupo: {xName, yName}. `names` vem do tradutor (nome da variável de cada argumento ou
 * null), alinhado a `args`; sem ele, tudo null. yName só quando o grupo gera UMA série (matriz Y vira várias) e y não é complexo.
 */
function groupNames(g, names, count) {
  const none = { xName: null, yName: null };
  if (!names || (isMatrix(g.y) && g.y.im)) return none;
  const shape=v=>{const [rows,cols]=sizeOf(v);return {rows,cols};};
  return { xName: g.xi >= 0 ? names[g.xi] ?? null : null, yName: count === 1 ? names[g.yi] ?? null : null, xShape:shape(g.x), yShape:shape(g.y) };
}

function drawLines(fname, args, scales, names) {
  const { groups, props } = parsePlotArgs(args, fname);
  F.beginPlot();
  for (const g of groups) {
    const prs = pairs(g.x, g.y, fname);
    const nm = groupNames(g, names, prs.length);
    for (const [x, y] of prs) F.addSeries({ kind: 'line', x, y, ...nm, ...merge(g.spec, props) });
  }
  if (scales) F.setScale(scales[0], scales[1]);
}

// ---- implementações -----------------------------------------------------------------------------------------

const onoff = (v, fname) => {
  const s = typeof v === 'string' ? v.toLowerCase() : null;
  if (s === 'on' || s === 'off') return s;
  return bad(fname, `use '${fname}("on")' ou '${fname}("off")'.`);
};

function interpreter(v,name){
  const mode=text(v,name,'Interpreter').toLowerCase();
  if(!['auto','latex','none'].includes(mode))bad(name,'Interpreter deve ser auto, latex ou none.');
  return mode;
}
export function labelArgs(args,name,offset=0){
  const value=text(args[offset],name,'texto');
  if(args.length===offset+1)return [value,undefined];
  if(args.length!==offset+3||text(args[offset+1],name,'propriedade').toLowerCase()!=='interpreter')bad(name,'Use a propriedade Interpreter.');
  return [value,interpreter(args[offset+2],name)];
}
function figureFn(args){
  let i=0,n,style;const properties={};
  if(args.length&&typeof args[0]!=='string'){n=num(args[0],'figure','o número da figura');i++;}
  if((args.length-i)%2)bad('figure','As opções devem ser pares nome-valor.');
  for(;i<args.length;i+=2){const k=text(args[i],'figure','propriedade').toLowerCase();if(k==='plotstyle')style=text(args[i+1],'figure','PlotStyle');else if(k==='height'||k==='mathnotation')properties[k]=args[i+1];else bad('figure','Figura ou propriedade desconhecida.');}
  return [F.figure(n,style,properties)];
}
function graphicsSet(a){F.setGraphicsProperty(num(a[0],'set','handle'),text(a[1],'set','propriedade').toLowerCase(),a[2]);return [];}
function graphicsGet(a){return [F.getGraphicsProperty(num(a[0],'get','handle'),text(a[1],'get','propriedade').toLowerCase())];}
function closeFn(args) {
  if (args.length === 0) { F.closeFigure(); return []; }
  if (typeof args[0] === 'string') { if (args[0].toLowerCase() !== 'all') bad('close', "use close(), close(n) ou close('all')."); F.closeFigure('all'); return []; }
  F.closeFigure(num(args[0], 'close', 'o número da figura'));
  return [];
}
function holdFn(args) {
  F.setHold(args.length ? onoff(args[0], 'hold') : 'toggle');
  return [];
}
function gridFn(args) {
  if (args.length === 0) { F.setGrid('toggle'); return []; }
  const s = typeof args[0] === 'string' ? args[0].toLowerCase() : '';
  if (s === 'minor') { F.setGrid('minor'); return []; }
  F.setGrid(onoff(args[0], 'grid'));
  return [];
}
function subplotFn(args) {
  if (args.length === 1) {
    const v = num(args[0], 'subplot', 'o argumento');
    if (!Number.isInteger(v) || v < 111 || v > 999) bad('subplot', 'a forma de um argumento é subplot(mnp) com três dígitos, como subplot(211).');
    F.subplot(Math.floor(v / 100), Math.floor(v / 10) % 10, [v % 10]);
    return [];
  }
  if (args.length !== 3) bad('subplot', 'use subplot(m, n, p) ou subplot(mnp).');
  const m = num(args[0], 'subplot', 'm'); const n = num(args[1], 'subplot', 'n');
  const pm = toMatrix(args[2]);
  F.subplot(m, n, Array.from(pm.re));
  return [];
}
function limitFn(which) {
  const name = which === 'x' ? 'xlim' : 'ylim';
  return (args) => {
    const set = which === 'x' ? F.setXLim : F.setYLim;
    if (typeof args[0] === 'string') { if (!['auto', 'manual'].includes(args[0].toLowerCase())) bad(name, `use ${name}("auto") ou ${name}([min max]).`); if (args[0].toLowerCase() === 'auto') set(null); return []; }
    set(limitPair(args[0], name));
    return [];
  };
}
function limitPair(v, name) {
  const M = toMatrix(v);
  if (M.rows * M.cols !== 2 || M.im) bad(name, 'os limites devem ser um vetor real [min max].');
  const [a, b] = [M.re[0], M.re[1]];
  if (Number.isNaN(a) || Number.isNaN(b) || !(a < b)) bad(name, 'o limite inferior deve ser menor que o superior (e não NaN).');
  return [a, b];
}
function axisFn(args) {
  const v = args[0];
  if (typeof v === 'string') {
    const s = v.toLowerCase();
    if (s === 'equal' || s === 'square') F.setEqual(true);
    else if (s === 'tight') F.setTight(true);
    else if (s === 'auto' || s === 'normal') F.axisAuto();
    else bad('axis', `opção '${v}' não suportada (use [xmin xmax ymin ymax], 'equal', 'tight' ou 'auto').`);
    return [];
  }
  const M = toMatrix(v);
  if (M.rows * M.cols === 6 && !M.im) { // eixos 3-D: axis([xmin xmax ymin ymax zmin zmax])
    const [a0, a1, b0, b1, c0, c1] = M.re;
    if (![a0, a1, b0, b1, c0, c1].every((t) => !Number.isNaN(t)) || !(a0 < a1) || !(b0 < b1) || !(c0 < c1)) bad('axis', 'cada limite inferior deve ser menor que o superior.');
    F.setXLim([a0, a1]); F.setYLim([b0, b1]); F.setZLim([c0, c1]);
    return [];
  }
  if (M.im || (M.rows * M.cols !== 4)) bad('axis', 'use axis([xmin xmax ymin ymax]).');
  const [x0, x1, y0, y1] = M.re;
  if (![x0, x1, y0, y1].every((t) => !Number.isNaN(t)) || !(x0 < x1) || !(y0 < y1)) bad('axis', 'cada limite inferior deve ser menor que o superior.');
  F.setXLim([x0, x1]); F.setYLim([y0, y1]);
  return [];
}
function legendFn(args) {
  const labels = []; let show; let location; let mode;
  for (let i = 0; i < args.length; i++) {
    const a = args[i];
    if (typeof a !== 'string') bad('legend', 'os argumentos devem ser textos.');
    const s = a.toLowerCase();
    if (s === 'location') { const loc = text(args[i + 1], 'legend', 'Location').toLowerCase().replace(/outside$/, ''); if (!F.LEGEND_LOCATIONS.includes(loc)) bad('legend', `Location '${args[i + 1]}' desconhecida.`); location = loc; i += 1; }
    else if(s==='interpreter'){mode=interpreter(args[++i],'legend');}
    else if (labels.length === 0 && (s === 'show' || s === 'on')) show = true;
    else if (labels.length === 0 && (s === 'off' || s === 'hide')) show = false;
    else labels.push(a);
  }
  F.setLegend({ labels: labels.length ? labels : undefined, show, location, mode });
  return [];
}

function stemFn(args, _nargout, _io, _decls, names) {
  const isFilled = (a) => typeof a === 'string' && a.toLowerCase() === 'filled';
  const filled = args.some(isFilled);
  const a2 = args.filter((a) => !isFilled(a));
  const { groups, props } = parsePlotArgs(a2, 'stem');
  const n2 = names ? names.filter((_, i) => !isFilled(args[i])) : null;
  F.beginPlot();
  for (const g of groups) {
    const prs = pairs(g.x, g.y, 'stem');
    for (const [x, y] of prs) F.addSeries({ kind: 'stem', x, y, ...groupNames(g, n2, prs.length), marker: 'o', lineStyle: '-', filled, ...merge(g.spec ? { color: g.spec.color, marker: g.spec.marker, lineStyle: g.spec.lineStyle === 'none' ? null : g.spec.lineStyle } : null, props) });
  }
  return [];
}
function stairsFn(args, _nargout, _io, _decls, names) {
  const { groups, props } = parsePlotArgs(args, 'stairs');
  F.beginPlot();
  for (const g of groups) {
    const prs = pairs(g.x, g.y, 'stairs');
    for (const [x, y] of prs) F.addSeries({ kind: 'stairs', x, y, ...groupNames(g, names, prs.length), shape: 'hv', ...merge(g.spec, props) });
  }
  return [];
}
function areaFn(args) {
  const { groups, props } = parsePlotArgs(args, 'area');
  F.beginPlot();
  for (const g of groups) for (const [x, y] of pairs(g.x, g.y, 'area')) F.addSeries({ kind: 'area', x, y, ...merge(g.spec, props) });
  return [];
}
function barFn(args) {
  let barmode; let width;
  const a2 = [];
  for (const a of args) {
    if (typeof a === 'string' && ['stacked', 'grouped'].includes(a.toLowerCase())) barmode = a.toLowerCase() === 'stacked' ? 'stack' : 'group';
    else a2.push(a);
  }
  let end = a2.findIndex((a) => isProp(a));
  if (end < 0) end = a2.length;
  const props = parseProps(a2.slice(end), 'bar');
  let body = a2.slice(0, end);
  let color = null;
  if (typeof body[body.length - 1] === 'string') { color = colorValue(body.pop(), 'bar'); }
  const numel = (v) => sizeOf(v)[0] * sizeOf(v)[1];
  if (body.length === 3) { width = num(body[2], 'bar', 'a largura'); body = body.slice(0, 2); } else if (body.length === 2 && numel(body[1]) === 1 && numel(body[0]) > 1) { width = num(body[1], 'bar', 'a largura'); body = body.slice(0, 1); }
  if (body.length < 1 || body.length > 2) bad('bar', 'use bar(y), bar(x, y) ou bar(x, y, largura).');
  const prs = body.length === 1 ? pairs(undefined, body[0], 'bar') : pairs(body[0], body[1], 'bar');
  F.beginPlot();
  prs.forEach(([x, y]) => F.addSeries({ kind: 'bar', x, y, barWidth: width ?? null, ...(color ? { color } : {}), ...props }));
  if (barmode) F.curAxes().barmode = barmode;
  return [];
}
/**
 * Cor de scatter(x, y, s, C) com C numérico (como o MATLAB): vetor de n valores (cor por valor, mapa de cores da página, escala de
 * min a max de C) ou matriz n×3 de RGB em [0, 1] (uma cor por ponto). Um 1×3 já foi tratado como cor única (RGB), mesmo com n = 3.
 */
function scatterColors(c, n) {
  if (!isMatrix(c) || c.im) bad('scatter', 'C deve ser um texto de cor, um vetor [r g b], um vetor com um valor por ponto ou uma matriz n×3 de RGB.');
  const { rows, cols, re } = c;
  if (cols === 3 && rows === n) {
    const pointColors = [];
    for (let i = 0; i < n; i++) {
      const r = re[i]; const g = re[rows + i]; const b = re[2 * rows + i];
      if (![r, g, b].every((v) => v >= 0 && v <= 1)) bad('scatter', 'as cores RGB (matriz n×3) devem estar entre 0 e 1.');
      pointColors.push(`#${hex2(r)}${hex2(g)}${hex2(b)}`);
    }
    return { pointColors };
  }
  if ((rows === 1 || cols === 1) && rows * cols === n) {
    const cvalues = Array.from(re);
    const fin = cvalues.filter(Number.isFinite);
    let cmin = fin.length ? Math.min(...fin) : 0; let cmax = fin.length ? Math.max(...fin) : 1;
    if (cmax === cmin) cmax = cmin + 1;
    return { cvalues, cmin, cmax };
  }
  return bad('scatter', `C deve ter um valor por ponto (${n}) ou ser uma matriz ${n}×3 de RGB; recebeu ${rows}×${cols}.`);
}
function scatterFn(args) {
  const filled = args.some((a) => typeof a === 'string' && a.toLowerCase() === 'filled');
  const a2 = args.filter((a) => !(typeof a === 'string' && a.toLowerCase() === 'filled'));
  let end = a2.findIndex((a, i) => i >= 2 && isProp(a));
  if (end < 0) end = a2.length;
  const props = parseProps(a2.slice(end), 'scatter');
  const body = a2.slice(0, end);
  // scatter(x, y, 'g'): cor em texto no lugar de s vale como c (como o MATLAB); s fica no padrão
  if (typeof body[2] === 'string' && body.length === 3) body.splice(2, 0, undefined);
  if (body.length < 2) bad('scatter', 'use scatter(x, y[, s[, c]]).');
  const [xv, yv] = body;
  const [[x, y]] = pairs(xv, yv, 'scatter');
  let sizes = null;
  if (body[2] !== undefined) {
    const s = columns(body[2]).cols.flat();
    sizes = s.length === 1 ? null : s;
    if (sizes && sizes.length !== y.length) bad('scatter', 'o vetor de tamanhos deve ter um elemento por ponto.');
    props.markerSize = Math.sqrt(s.length === 1 ? s[0] : 36);
    if (sizes) sizes = sizes.map((v) => Math.sqrt(v));
  }
  let color = null; let byColor = {};
  if (body[3] !== undefined) {
    if (typeof body[3] === 'string' || (isMatrix(body[3]) && body[3].rows * body[3].cols === 3 && body[3].rows === 1 && !body[3].im)) color = colorValue(body[3], 'scatter');
    else byColor = scatterColors(body[3], y.length);
  }
  F.beginPlot();
  F.addSeries({ kind: 'scatter', x, y, marker: 'o', lineStyle: 'none', filled, sizes, ...(color ? { color } : {}), ...byColor, ...props });
  return [];
}
function textFn(args) {
  F.addText(num(args[0], 'text', 'x'), num(args[1], 'text', 'y'), ...labelArgs(args,'text',2));
  return [];
}

function exportGraphicsFn(args) {
  const name = 'exportgraphics';
  const id = num(args[0], name, 'figure');
  const filename = text(args[1], name, 'filename');
  if (!Number.isInteger(id) || id < 1 || !isValidOutputPath(filename) || !/\.(svg|png)$/i.test(filename)) bad(name, 'Informe o número da figura e um caminho relativo SVG ou PNG.');
  const format = filename.slice(-3).toLowerCase();
  let resolution = F.defaultExportResolution(id), background = '#ffffff';
  if ((args.length - 2) % 2) bad(name, 'As opções devem ser pares nome-valor.');
  const seen = new Set();
  for (let i = 2; i < args.length; i += 2) {
    const key = text(args[i], name, 'option').toLowerCase();
    if (seen.has(key)) bad(name, 'Opção repetida.');
    seen.add(key);
    if (key === 'resolution') {
      resolution = num(args[i+1], name, 'Resolution');
      if (format !== 'png' || !Number.isInteger(resolution) || resolution < 1 || resolution > 600) bad(name, 'Resolution para PNG deve ser um inteiro de 1 a 600.');
    } else if (key === 'backgroundcolor') {
      background = typeof args[i+1] === 'string' && args[i+1].toLowerCase() === 'none' ? 'none' : colorValue(args[i+1], name);
    } else bad(name, `Opção desconhecida: ${key}.`);
  }
  F.requestFigureExport(id, { filename, format, resolution, background });
  return [];
}

// ---- tabela ------------------------------------------------------------------------------------------------

const G = (name, fn, o) => add({ name, fn, ...o });
G('figure', figureFn, { minIn: 0, maxIn: 7, maxOut: 1, retKind: 'double', retClass: 'alwaysReal', doc: 'Cria uma figura (figure) ou torna a figura n a atual (figure(n)); devolve o número.', example: 'figure(2)' });
G('gcf', () => [F.gcf()], { minIn: 0, maxIn: 0, maxOut: 1, retKind: 'double', retClass: 'alwaysReal', doc: 'Número da figura atual (cria uma se não houver).', example: 'n = gcf()' });
G('groot', () => [0], {minIn:0,maxIn:0,maxOut:1,retKind:'double',doc:"Referência à raiz gráfica (0).",example:"groot"});
G('set', graphicsSet, {minIn:3,maxIn:3,doc:"Define PlotStyle de uma figura ou DefaultFigurePlotStyle da raiz gráfica.",example:"set(groot, 'DefaultFigurePlotStyle', 'ieee-single')"});
G('latexname', (a,n,io,d,names)=>{F.setLatexName(names?.[0]??(typeof a[0]==='string'?a[0]:null),a[1]);return [];}, {minIn:2,maxIn:2,doc:'Define a notação LaTeX de uma variável.',example:"latexname(A, '\\mathbf{A}')"});
G('get', graphicsGet, {minIn:2,maxIn:2,maxOut:1,retKind:'sameAsInput',doc:"Consulta PlotStyle de uma figura ou DefaultFigurePlotStyle da raiz gráfica.",example:"get(gcf, 'PlotStyle')"});
G('exportgraphics', exportGraphicsFn, { minIn: 2, maxIn: 6, doc: 'Exporta a figura para SVG ou PNG na pasta de trabalho ou por download.', example: 'exportgraphics(gcf, "figura.svg")' });
G('clf', () => { F.clf(); return []; }, { minIn: 0, maxIn: 0, doc: 'Limpa a figura atual (todos os eixos).', example: 'clf()' });
G('cla', () => { F.cla(); return []; }, { minIn: 0, maxIn: 0, doc: 'Limpa os eixos atuais.', example: 'cla()' });
G('close', closeFn, { minIn: 0, maxIn: 1, doc: 'Fecha a figura atual, a figura n ou todas: close(), close(n), close("all").', example: 'close("all")' });
G('hold', holdFn, { minIn: 0, maxIn: 1, doc: 'Mantém (hold("on")) ou não (hold("off")) o conteúdo dos eixos nos próximos gráficos; sem argumento alterna. Também vale a sintaxe de comando: hold on, hold off.', example: 'hold("on")' });
G('subplot', subplotFn, { minIn: 1, maxIn: 3, doc: 'Divide a figura em m×n eixos e torna o p-ésimo (contado por linhas) o atual: subplot(m, n, p); p pode ser um vetor.', example: 'subplot(2, 1, 1)' });
G('plot', (a, _n, _io, _d, names) => { drawLines('plot', a, undefined, names); return []; }, { minIn: 1, maxIn: Infinity, doc: 'Gráfico de linhas: plot(y), plot(x, y), plot(x, y, "-r"), vários pares, e pares LineWidth, DisplayName, Color, LineStyle, Marker, MarkerSize.', example: 'plot(0:5, (0:5).^2, "o--r")' });
G('semilogx', (a, _n, _io, _d, names) => { drawLines('semilogx', a, ['log', null], names); return []; }, { minIn: 1, maxIn: Infinity, doc: 'Como plot com eixo x logarítmico.', example: 'semilogx([1 10 100], [1 2 3])' });
G('semilogy', (a, _n, _io, _d, names) => { drawLines('semilogy', a, [null, 'log'], names); return []; }, { minIn: 1, maxIn: Infinity, doc: 'Como plot com eixo y logarítmico.', example: 'semilogy([1 2 3], [1 10 100])' });
G('loglog', (a, _n, _io, _d, names) => { drawLines('loglog', a, ['log', 'log'], names); return []; }, { minIn: 1, maxIn: Infinity, doc: 'Como plot com os dois eixos logarítmicos.', example: 'loglog([1 10 100], [1 100 10000])' });
G('stem', stemFn, { minIn: 1, maxIn: Infinity, doc: 'Haste e marcador por amostra (sinais discretos): stem(y), stem(x, y), "filled".', example: 'stem(0:4, [1 0 2 0 1])' });
G('stairs', stairsFn, { minIn: 1, maxIn: Infinity, doc: 'Gráfico em degraus (o valor se mantém até a próxima amostra).', example: 'stairs(0:4, [1 3 2 4 1])' });
G('bar', barFn, { minIn: 1, maxIn: Infinity, doc: 'Gráfico de barras: bar(y), bar(x, y), bar(x, y, largura), "stacked"; matriz vira uma série por coluna.', example: 'bar([3 1 4 1 5])' });
G('scatter', scatterFn, { minIn: 2, maxIn: Infinity, doc: 'Dispersão: scatter(x, y), com tamanho s (área), cor c (texto, [r g b], vetor de valores por ponto ou matriz n×3 de RGB) e "filled".', example: 'scatter([1 2 3], [2 1 3], 50, "r", "filled")' });
G('area', areaFn, { minIn: 1, maxIn: Infinity, doc: 'Curva com a área até o eixo x preenchida: area(y), area(x, y).', example: 'area(0:4, [1 3 2 4 1])' });
G('title', (a) => { F.setTitle(...labelArgs(a,'title')); return []; }, { minIn: 1, maxIn: 3, doc: 'Título dos eixos atuais.', example: 'title("Resposta")' });
G('xlabel', (a) => { F.setXLabel(...labelArgs(a,'xlabel')); return []; }, { minIn: 1, maxIn: 3, doc: 'Rótulo do eixo x.', example: 'xlabel("t (s)")' });
G('ylabel', (a) => { F.setYLabel(...labelArgs(a,'ylabel')); return []; }, { minIn: 1, maxIn: 3, doc: 'Rótulo do eixo y.', example: 'ylabel("v (V)")' });
G('sgtitle', (a) => { F.setSgtitle(...labelArgs(a,'sgtitle')); return []; }, { minIn: 1, maxIn: 3, doc: 'Título geral da figura (sobre os subplots).', example: 'sgtitle("Análise")' });
G('legend', legendFn, { minIn: 0, maxIn: Infinity, doc: 'Legenda: legend("a", "b"), legend("show"), legend("off"), com "Location", "northwest".', example: 'legend("show")' });
G('grid', gridFn, { minIn: 0, maxIn: 1, doc: 'Grade dos eixos: grid("on"), grid("off"), grid("minor"); sem argumento alterna.', example: 'grid("on")' });
G('axis', axisFn, { minIn: 1, maxIn: 1, doc: 'Limites e escala: axis([xmin xmax ymin ymax]), axis("equal"), axis("tight"), axis("auto").', example: 'axis([0 5 -1 1])' });
G('xlim', limitFn('x'), { minIn: 1, maxIn: 1, doc: 'Limites do eixo x: xlim([min max]) ou xlim("auto").', example: 'xlim([0 5])' });
G('ylim', limitFn('y'), { minIn: 1, maxIn: 1, doc: 'Limites do eixo y: ylim([min max]) ou ylim("auto").', example: 'ylim([-1 1])' });
G('text', textFn, { minIn: 3, maxIn: 5, doc: 'Texto nas coordenadas dos dados: text(x, y, "texto").', example: 'text(1, 2, "pico")' });
G('drawnow', () => [], { minIn: 0, maxIn: 0, doc: 'Sem efeito (os gráficos são enviados à página em lotes); existe por compatibilidade.', example: 'drawnow()' });

// Utilitários compartilhados com fn-graphics-more.js (histogram, errorbar, polarplot, fill, contour, yyaxis).
export { groupNames, bad, num, text, colorValue, columns, pairs, parsePlotArgs, parseProps, isProp, isNumeric, merge, onoff };
