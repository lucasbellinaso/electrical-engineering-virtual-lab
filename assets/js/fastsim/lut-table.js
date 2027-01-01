/**
 * 2-D lookup-table text tools (pure, no DOM): explicit CSV import, CSV export and the surface spec of the 3-D preview of the `lut` block (plan C4b).
 *
 * CSV layout: the first row holds a free corner cell (may be empty or a label) followed by the X axis (nx >= 2 values); every next row (ny >= 2) holds the
 * Y value followed by nx Z values, so Z[row][col] = f(x[col], y[row]) as `ztab` of the block. Delimiter and decimal mark are never guessed from the numbers:
 * a `;` or a tab as delimiter means decimal point or comma; a `,` as delimiter means decimal point only. Anything else is refused and nothing is changed.
 * @module fastsim/lut-table
 */
import {MAX_GRID2_CELLS} from '../core/numeric.js';

/** Import and export share this limit, so a file the application writes can always be read back (500 × 500 cells take about 4 MB). */
export const MAX_LUT_CSV_CHARS = 8e6;
export const PREVIEW_MAX_POINTS = 48;   // per axis: the preview budget is independent of the solver limit (MAX_GRID2_CELLS)
/** Import error with a stable `code` and `params` so the page can translate it; `message` stays English (tests, logs). */
export class LutCsvError extends Error {
  constructor(code, params, message) { super(message); this.name = 'LutCsvError'; this.code = code; this.params = params; }
}
const fail = (code, params, message) => { throw new LutCsvError(code, params, message); };
const NUM = /^[+-]?(\d+(\.\d*)?|\.\d+)([eE][+-]?\d+)?$/;

/** @returns {{x:number[], y:number[], z:number[][], nx:number, ny:number, xtab:string, ytab:string, ztab:string}} Throws Error with a message in English (keys of the page translate the prefix). */
export function parseLutCsv(text) {
  const src = String(text ?? '').replace(/^﻿/, '');
  if (src.length > MAX_LUT_CSV_CHARS) fail('tooLarge', {}, 'file too large (limit about 8 MB)');
  const lines = src.split(/\r\n?|\n/).filter((l) => !/^ *$/.test(l));   // only empty (or blank-with-spaces) lines are dropped: a line of delimiters has empty cells and is diagnosed
  if (lines.length < 3) fail('tooFewRows', {}, 'needs a header row and at least 2 data rows');
  // one delimiter for the whole file, chosen by the header row: ";" or tab (decimal comma accepted) or "," (decimal point only); mixing them is refused
  const head = lines[0];
  if (head.includes(';') && head.includes('\t')) fail('mixedDelimiters', {}, 'the header row mixes ";" and tab');
  const semi = head.includes(';') || head.includes('\t'), sep = head.includes(';') ? ';' : head.includes('\t') ? '\t' : ',';
  const grid = lines.map((l) => l.split(sep).map((c) => c.trim()));
  const width = grid[0].length;
  if (width < 3) fail('tooFewX', {}, 'needs a corner cell and at least 2 X values (check the delimiter: ";", tab or ",")');
  grid.forEach((r, i) => { if (r.length !== width) fail('rowWidth', {row: i + 1, n: r.length, width}, `row ${i + 1} has ${r.length} cells and the first has ${width}`); });
  const num = (c, where, whereText) => {
    const s = semi ? c.replace(',', '.') : c;
    if (!NUM.test(s) || !Number.isFinite(Number(s))) fail('notNumber', {where, cell: c.slice(0, 20)}, `${whereText} is not a finite number: "${c.slice(0, 20)}"`);
    return Number(s);
  };
  const nx = width - 1, ny = grid.length - 1;
  if (nx * ny > MAX_GRID2_CELLS) fail('cells', {n: nx * ny, max: MAX_GRID2_CELLS}, `table too large (${nx * ny} cells, limit ${MAX_GRID2_CELLS})`);
  const x = grid[0].slice(1).map((c, i) => num(c, `X[${i + 1}]`, `X[${i + 1}] (row 1)`));
  const y = [], z = [];
  for (let j = 1; j <= ny; j++) {
    y.push(num(grid[j][0], `Y[${j}]`, `Y[${j}] (row ${j + 1}, column 1)`));
    z.push(grid[j].slice(1).map((c, i) => num(c, `Z(${j + 1},${i + 2})`, `Z row ${j + 1}, column ${i + 2}`)));
  }
  for (const [v, name] of [[x, 'X'], [y, 'Y']]) for (let i = 1; i < v.length; i++) if (!(v[i] > v[i - 1])) fail('axis', {axis: name, at: i + 1}, `${name} axis must be strictly increasing (fails at ${name}[${i + 1}])`);
  return {x, y, z, nx, ny, xtab: vectorText(x), ytab: vectorText(y), ztab: matrixText(z)};
}
const vectorText = (v) => `[${v.join(' ')}]`;
const matrixText = (rows) => `[${rows.map((r) => r.join(' ')).join('; ')}]`;

/** Literal numeric vector/matrix of a parameter (`[1 2 3]`, `[1 2; 3 4]`); null when it is an expression (workspace names, functions) or malformed. */
export function literalMatrix(text) {
  const m = /^\s*\[([^\]]*)\]\s*$/.exec(String(text ?? ''));
  if (!m) return null;
  const rows = m[1].split(';').map((r) => r.trim().split(/[\s,]+/).filter(Boolean)).filter((r) => r.length);
  if (!rows.length || !rows.every((r) => r.every((c) => NUM.test(c)))) return null;
  return rows.map((r) => r.map(Number));
}

/**
 * Axes and table of the block as numbers. null: some of xtab/ytab/ztab is not a literal (an expression: nothing to preview). {error:{code, params}}: literal but not acceptable
 * by the engine (shape, finiteness, axes strictly increasing, size). Otherwise {x, y, z}.
 */
export function literalLutTable({xtab, ytab, ztab}) {
  const xm = literalMatrix(xtab), ym = literalMatrix(ytab), zm = literalMatrix(ztab);
  if (!xm || !ym || !zm) return null;
  const x = xm.flat(), y = ym.flat(), bad = (code, params = {}) => ({error: {code, params}});
  if (x.length < 2 || y.length < 2) return bad('tooFewX');
  if (x.length * y.length > MAX_GRID2_CELLS) return bad('cells', {n: x.length * y.length, max: MAX_GRID2_CELLS});
  let z;
  if (zm.length === y.length && zm.every((r) => r.length === x.length)) z = zm;
  else { const flat = zm.flat(); if (zm.length === 1 && flat.length === x.length * y.length) z = y.map((_, j) => flat.slice(j * x.length, (j + 1) * x.length)); else return bad('shape', {nx: x.length, ny: y.length}); }
  for (const [v, name] of [[x, 'X'], [y, 'Y']]) for (let i = 0; i < v.length; i++) {
    if (!Number.isFinite(v[i])) return bad('notNumber', {where: `${name}[${i + 1}]`, cell: String(v[i])});
    if (i && !(v[i] > v[i - 1])) return bad('axis', {axis: name, at: i + 1});
  }
  for (let j = 0; j < z.length; j++) for (let i = 0; i < z[j].length; i++) if (!Number.isFinite(z[j][i])) return bad('notNumber', {where: `Z(${j + 1},${i + 1})`, cell: String(z[j][i])});
  return {x, y, z};
}

/** Table decimated for the preview: at most `max` points per axis, evenly spaced and always keeping the first and the last. `decimated` says whether anything was dropped. */
export function previewTable({x, y, z}, max = 48) {
  const pick = (n) => { if (n <= max) return Array.from({length: n}, (_, i) => i); return Array.from({length: max}, (_, k) => Math.round(k * (n - 1) / (max - 1))); };
  const ix = pick(x.length), iy = pick(y.length);
  return {x: ix.map((i) => x[i]), y: iy.map((j) => y[j]), z: iy.map((j) => ix.map((i) => z[j][i])), decimated: ix.length < x.length || iy.length < y.length};
}

/** CSV text (delimiter `,`, decimal point) of a table; the corner cell holds the label. Round trip of parseLutCsv. */
export function lutCsvText(x, y, z, corner = 'y\\x') {
  const text = [[corner, ...x].join(','), ...y.map((v, j) => [v, ...z[j]].join(','))].join('\n') + '\n';
  if (text.length > MAX_LUT_CSV_CHARS) fail('exportTooLarge', {chars: text.length, max: MAX_LUT_CSV_CHARS}, `the CSV would have ${text.length} characters (import limit ${MAX_LUT_CSV_CHARS})`);   // never write a file the import refuses
  return text;
}

/** Axes spec for buildScene (ui/figures/figure-3d-core.js): one surface, rows = ny, cols = nx, coordinates row-major. */
export function lutSurfaceAxes(x, y, z, {xlabel = 'x', ylabel = 'y', zlabel = 'z'} = {}) {
  const X = [], Y = [], Z = [];
  for (let j = 0; j < y.length; j++) for (let i = 0; i < x.length; i++) { X.push(x[i]); Y.push(y[j]); Z.push(z[j][i]); }
  const surf = {kind: 'surf', x: X, y: Y, z: Z, rows: y.length, cols: x.length, cvals: null, name: '', color: null, colorIndex: null, lineStyle: '-', lineWidth: 0.5, marker: 'none', markerSize: 6,
    markerFace: null, markerEdge: null, filled: false, sizes: null, crgb: null, faceColor: 'flat', edgeColor: '#000000', faceAlpha: 1};
  return {cell: {m: 1, n: 1, r0: 0, c0: 0, r1: 0, c1: 0}, title: '', xlabel, ylabel, zlabel, xlim: null, ylim: null, zlim: null, tight: false, equal: false, grid: {x: true, y: true, minor: false},
    legend: {show: false, labels: null, location: 'best'}, traces: [surf], dim3: true, view: null, colormap: 'parula', colorbar: true};
}
