// CSV import/export and preview spec of the 2-D table of the `lut` block (docs/FAST-SIM.md, plan C4b).
import test from 'node:test';
import assert from 'node:assert/strict';
import {MAX_LUT_CSV_CHARS, parseLutCsv, lutCsvText, literalLutTable, literalMatrix, lutSurfaceAxes, previewTable, LutCsvError} from '../assets/js/fastsim/lut-table.js';
import {buildScene} from '../assets/js/ui/figures/figure-3d-core.js';
import {prepareGrid2, interp2Grid} from '../assets/js/core/numeric.js';

const ok = 'y\\x,0,0.5,1\n0,1,2,3\n1,4,5,6\n';
test('CSV: first row = X after a free corner cell, first column = Y, interior = Z (ny rows by nx columns)', () => {
  const t = parseLutCsv(ok);
  assert.deepEqual([t.x, t.y, t.z, t.nx, t.ny], [[0, 0.5, 1], [0, 1], [[1, 2, 3], [4, 5, 6]], 3, 2]);
  assert.deepEqual([t.xtab, t.ytab, t.ztab], ['[0 0.5 1]', '[0 1]', '[1 2 3; 4 5 6]']);
  assert.equal(parseLutCsv('\n' + ok.replace('y\\x', '')).nx, 3);                       // empty corner, leading blank line
  assert.equal(parseLutCsv(ok.replace(/\n/g, '\r\n')).ny, 2);
});
test('CSV: ";" and tab accept the decimal comma, "," only the decimal point; the mark is never guessed from the numbers', () => {
  const t = parseLutCsv('c;0;0,5;1\n0;1;2;3\n1;4;5,5;6\n');
  assert.deepEqual([t.x, t.z[1]], [[0, 0.5, 1], [4, 5.5, 6]]);
  assert.equal(parseLutCsv('c\t0\t1\n0\t1\t2\n1\t3\t4\n').nx, 2);
  assert.throws(() => parseLutCsv('c,0,0,5,1\n0,1,2,3\n1,4,5,6\n'), /cells/);       // decimal comma with "," delimiter is ambiguous: refused
  assert.throws(() => parseLutCsv('c 0 1\n0 1 2\n1 3 4\n'), /corner cell|delimiter/);   // whitespace is not a delimiter
});
test('CSV: invalid input is refused with the position: shape, axes, NaN/Infinity/text, size', () => {
  assert.throws(() => parseLutCsv('c,0,1\n0,1,2\n'), /at least 2 data rows/);
  assert.throws(() => parseLutCsv('c,0\n0,1\n1,2\n'), /at least 2 X values/);
  assert.throws(() => parseLutCsv('c,0,1\n0,1,2\n1,3\n'), /row 3 has 2 cells/);
  assert.throws(() => parseLutCsv('c,0,0\n0,1,2\n1,3,4\n'), /X axis must be strictly increasing \(fails at X\[2\]\)/);
  assert.throws(() => parseLutCsv('c,0,1\n1,1,2\n0,3,4\n'), /Y axis must be strictly increasing/);
  for (const bad of ['NaN', 'Infinity', 'abc', '1e999', '1 2', '0x10']) assert.throws(() => parseLutCsv(`c,0,1\n0,1,${bad}\n1,3,4\n`), /not a finite number/, bad);
  assert.throws(() => parseLutCsv('c,0,1\n0,1,\n1,3,4\n'), /not a finite number/);      // empty cell
  assert.throws(() => parseLutCsv('x'.repeat(MAX_LUT_CSV_CHARS + 1)), /too large/);
});
test('CSV: round trip through lutCsvText; the parsed table is accepted by the engine grid and interpolates the analytic surface', () => {
  const x = [0, 0.5, 1], y = [0, 1], f = (a, b) => 1 + 2 * a + 3 * b + 0.5 * a * b, z = y.map((b) => x.map((a) => f(a, b)));
  const t = parseLutCsv(lutCsvText(x, y, z));
  assert.deepEqual([t.x, t.y, t.z], [x, y, z]);
  const g = prepareGrid2(t.x, t.y, t.z);
  assert.ok(Math.abs(interp2Grid(g, 0.25, 0.5, 'linear', 'clamp') - f(0.25, 0.5)) < 1e-12);
});
test('literal table of the block: matrix, flat vector ny·nx, expressions -> null', () => {
  assert.deepEqual(literalMatrix('[1 2; 3 4]'), [[1, 2], [3, 4]]);
  assert.deepEqual(literalMatrix('[1, 2, 3]'), [[1, 2, 3]]);
  assert.equal(literalMatrix('linspace(0,1,5)'), null);
  assert.equal(literalMatrix('[a 2]'), null);
  assert.deepEqual(literalLutTable({xtab: '[0 1 2]', ytab: '[0 1]', ztab: '[1 2 3; 4 5 6]'}).z, [[1, 2, 3], [4, 5, 6]]);
  assert.deepEqual(literalLutTable({xtab: '[0 1 2]', ytab: '[0 1]', ztab: '[1 2 3 4 5 6]'}).z, [[1, 2, 3], [4, 5, 6]]);
  assert.equal(literalLutTable({xtab: '[0 1 2]', ytab: '[0 1]', ztab: '[1 2; 3 4]'}).error.code, 'shape');
  assert.equal(literalLutTable({xtab: 'X', ytab: '[0 1]', ztab: '[1 2; 3 4]'}), null);
});
test('surface spec renders in the 3-D core: ny·nx vertices, (ny-1)(nx-1) faces, z values kept', () => {
  const t = parseLutCsv(ok);
  const ax = lutSurfaceAxes(t.x, t.y, t.z);
  assert.equal(ax.traces[0].rows, 2); assert.equal(ax.traces[0].cols, 3);
  assert.deepEqual(ax.traces[0].z, [1, 2, 3, 4, 5, 6]);
  assert.deepEqual(ax.traces[0].x, [0, 0.5, 1, 0, 0.5, 1]);
  const scene = buildScene(ax, {width: 400, height: 300});
  assert.equal(scene.info.faces, 2);
  assert.match(scene.markup, /<path/);
});

// ---- review of #1072 ----
test('TSV with an empty corner cell is valid (the leading tab is a cell); an empty last cell is refused', () => {
  const t = parseLutCsv('\t0\t1\n0\t1\t2\n1\t3\t4\n');
  assert.deepEqual([t.x, t.y, t.z], [[0, 1], [0, 1], [[1, 2], [3, 4]]]);
  assert.equal(parseLutCsv(';0;1\n0;1;2\n1;3;4').nx, 2);                    // empty corner with ";"
  assert.equal(parseLutCsv(',0,1\n0,1,2\n1,3,4').nx, 2);                    // and with ","
  assert.throws(() => parseLutCsv('c\t0\t1\n0\t1\t2\n1\t3\t\n'), /not a finite number|cells/);   // empty final cell
  assert.throws(() => parseLutCsv('c\t0\t1\n0\t1\t2\n1\t3\n'), /row 3 has 2 cells/);
  assert.equal(parseLutCsv('c\t0\t1\n\n0\t1\t2\n   \n1\t3\t4\n').ny, 2);       // really empty lines are ignored
});
test('errors carry a stable code and parameters for translation', () => {
  const codes = (text) => { try { parseLutCsv(text); } catch (e) { assert.ok(e instanceof LutCsvError); return [e.code, e.params]; } };
  assert.deepEqual(codes('c,0,1\n0,1,2\n'), ['tooFewRows', {}]);
  assert.deepEqual(codes('c,0,0\n0,1,2\n1,3,4\n'), ['axis', {axis: 'X', at: 2}]);
  assert.equal(codes('c,0,1\n0,1,x\n1,3,4\n')[0], 'notNumber');
  assert.deepEqual(codes('c,0,1\n0,1,2\n1,3\n'), ['rowWidth', {row: 3, n: 2, width: 3}]);
});
test('literal table: invalid literals are reported (not confused with expressions), so export/preview cannot produce a file the import refuses', () => {
  const lit = (xtab, ytab = '[0 1]', ztab = '[1 2; 3 4]') => literalLutTable({xtab, ytab, ztab});
  assert.equal(lit('[0 1e999]').error.code, 'notNumber');
  assert.equal(lit('[1 0]').error.code, 'axis');
  assert.equal(lit('[0 0]').error.code, 'axis');
  assert.equal(lit('[0]').error.code, 'tooFewX');
  assert.equal(lit('[0 1]', '[0 1]', '[1 1e999; 3 4]').error.code, 'notNumber');
  assert.equal(lit('linspace(0,1,3)'), null);
  assert.deepEqual(lit('[0 1]').x, [0, 1]);
});
test('preview table: at most max points per axis with the corners kept; small tables untouched; the full table is never altered', () => {
  const n = 500, x = Array.from({length: n}, (_, i) => i), y = x.slice(), z = y.map((_, j) => x.map((_, i) => i + 1000 * j));
  const p = previewTable({x, y, z}, 48);
  assert.equal(p.x.length, 48); assert.equal(p.y.length, 48); assert.equal(p.decimated, true);
  assert.deepEqual([p.x[0], p.x.at(-1), p.y[0], p.y.at(-1)], [0, 499, 0, 499]);
  assert.equal(p.z[47][47], 499 + 1000 * 499); assert.equal(p.z[0][1], p.x[1]);
  assert.ok(p.x.every((v, i) => !i || v > p.x[i - 1]));
  const small = previewTable({x: [0, 1, 2], y: [0, 1], z: [[1, 2, 3], [4, 5, 6]]});
  assert.equal(small.decimated, false); assert.deepEqual(small.z, [[1, 2, 3], [4, 5, 6]]);
  assert.equal(z.length, n);
  const scene = lutSurfaceAxes(p.x, p.y, p.z); assert.ok(scene.traces[0].z.length <= 48 * 48);
});

// ---- review of #1072 (second round) ----
test('export and import share the size limit: a 500 x 500 table written by the application is read back; a larger one is refused on export, not written', () => {
  const n = 500, x = Array.from({length: n}, (_, i) => i), z = x.map((_, j) => x.map((_, i) => 0.123456789 + i + 1000 * j));
  const text = lutCsvText(x, x, z);
  assert.ok(text.length > 2e6 && text.length <= MAX_LUT_CSV_CHARS, `${text.length}`);
  const back = parseLutCsv(text);
  assert.deepEqual([back.nx, back.ny, back.z[499][499]], [500, 500, z[499][499]]);
  const m = 720, big = Array.from({length: m}, (_, i) => i), bz = big.map((_, j) => big.map((_, i) => 0.123456789 + i + 1000 * j));
  assert.throws(() => lutCsvText(big, big, bz), (e) => e instanceof LutCsvError && e.code === 'exportTooLarge');
});
test('one delimiter per file, chosen by the header row: mixed rows and delimiter-only lines are diagnosed', () => {
  assert.throws(() => parseLutCsv('c;0;1\n0\t1\t2\n1;3;4\n'), /row 2 has 1 cells/);
  assert.throws(() => parseLutCsv('c\t0;1\n0\t1\t2\n1\t3\t4\n'), /mixes/);
  assert.throws(() => parseLutCsv('c,0,1\n0;1;2\n1,3,4\n'), /row 2 has 1 cells/);
  assert.throws(() => parseLutCsv('c\t0\t1\n0\t1\t2\n\t\t\n1\t3\t4\n'), /not a finite number/);       // a line of empty cells is not silently dropped
  assert.equal(parseLutCsv('c\t0\t1\n0\t1\t2\n   \n1\t3\t4\n').ny, 2);                           // blank-with-spaces line is empty
  assert.throws(() => parseLutCsv('c,0,1\n0,1,2\n1,3,4\n\t\t\n'), /row 4/);
});
