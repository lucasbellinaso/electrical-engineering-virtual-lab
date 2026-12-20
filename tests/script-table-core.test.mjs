import test from 'node:test';
import assert from 'node:assert/strict';
import { makeTable, selectTable, withTableColumn, concatTables } from '../assets/js/script/runtime/table.js';
import { fromRows, makeMatrix, setLimits, toRows, COLON } from '../assets/js/script/runtime/value.js';
import { subsref, horzcat, vertcat } from '../assets/js/script/runtime/indexing.js';
import { snapshotValue, wsEntry } from '../assets/js/script/exec/conductor.js';
import { varInfo, plotKind } from '../experiments/scripts/ws-core.js';
import { runScript } from './helpers/run-script.mjs';
import { scalarStruct } from '../assets/js/script/runtime/struct.js';

test('table validates names, heights and the aggregate limit before selection', () => {
  assert.throws(() => makeTable(['x', 'x'], [1, 2]), { code: 'tableNames' });
  assert.throws(() => makeTable(['Properties'], [1]), { code: 'tableNames' });
  assert.throws(() => makeTable(['x', 'y'], [1, fromRows([[1], [2]])]), { code: 'tableHeight' });
  const base = makeTable(['x'], [fromRows([[1, 2]])]);
  const complex = makeMatrix(2, 1, null, true);
  setLimits({ maxElements: 3 });
  try {
    assert.throws(() => selectTable(base, [0, 0], [0]), { code: 'matrixTooLarge' });
    assert.throws(() => vertcat(base, base), { code: 'matrixTooLarge' });
    assert.throws(() => makeTable(['z'], [complex]), { code: 'matrixTooLarge' });
    assert.throws(() => makeTable(['x', 'y'], [fromRows([[1], [2]]), fromRows([[3], [4]])]), { code: 'matrixTooLarge' });
  } finally { setLimits({ maxElements: 1e7 }); }
});

test('column replacement and both concatenation directions preserve value and schema', () => {
  const a = makeTable(['x'], [fromRows([[1, 2], [3, 4]])]);
  const b = makeTable(['y'], [fromRows([[5], [6]])]);
  const c = concatTables([a, b], 'h');
  assert.deepEqual(c.names, ['x', 'y']);
  const changed = withTableColumn(c, 'y', fromRows([[7], [8]]));
  assert.deepEqual(toRows(c.columns[1]), [[5], [6]]);
  assert.deepEqual(toRows(changed.columns[1]), [[7], [8]]);
  const stacked = concatTables([a, a], 'v');
  assert.deepEqual(toRows(stacked.columns[0]), [[1, 2], [3, 4], [1, 2], [3, 4]]);
  assert.throws(() => concatTables([a, a], 'h'), { code: 'tableNames' });
  assert.throws(() => concatTables([a, b], 'v'), { code: 'tableSchema' });
  assert.throws(() => withTableColumn(c, 'y', 4), { code: 'tableHeight' });
});

test('selection preserves widths, logical and complex data, and empty schema', () => {
  const numeric = fromRows([[1, 2], [3, 4], [5, 6]]);
  numeric.owner = 'original';
  const logical = makeMatrix(3, 1, Float64Array.of(1, 0, 1), null, true);
  const complex = makeMatrix(3, 1, Float64Array.of(1, 2, 3), Float64Array.of(4, 5, 6));
  const table = makeTable(['x', 'flag', 'z'], [numeric, logical, complex]);
  assert.equal(numeric.owner, null);
  const selected = selectTable(table, [2, 0], [2, 0, 1]);
  assert.deepEqual(selected.names, ['z', 'x', 'flag']);
  assert.deepEqual(toRows(selected.columns[1]), [[5, 6], [1, 2]]);
  assert.deepEqual(Array.from(selected.columns[0].im), [6, 4]);
  assert.equal(selected.columns[2].logical, true);
  selected.columns[1].re[0] = 99;
  assert.equal(numeric.re[2], 5);
  const empty = selectTable(table, [], [0, 1, 2]);
  assert.deepEqual([empty.rows, empty.cols], [0, 3]);
  assert.equal(empty.columns[0].cols, 2);
  assert.equal(empty.columns[1].logical, true);
  assert.ok(empty.columns[2].im);
});

test('table snapshots copy column buffers and workspace limits count nested columns', () => {
  const column = fromRows([[1], [2]]);
  const table = makeTable(['x'], [column]);
  const copy = snapshotValue(table);
  copy.columns[0].re[0] = 9;
  assert.equal(column.re[0], 1);
  const large = makeTable(['x'], [makeMatrix(1_000_001, 1)]);
  const entry = wsEntry('t', large);
  assert.equal(entry.value, null);
  assert.equal(entry.summary.class, 'table');
  assert.equal(varInfo(entry).cls, 'table');
  assert.equal(plotKind(varInfo(entry)), null);
  assert.deepEqual(entry.summary.size, [1_000_001, 1]);
  assert.equal(wsEntry('nested', scalarStruct([['table', large]])).value, null);
});

test('runtime indexing accepts numeric and logical selectors and retains empty schema', () => {
  const t = makeTable(['x', 'y'], [fromRows([[1], [2], [3]]), fromRows([[4], [5], [6]])]);
  const mask = makeMatrix(3, 1, Float64Array.of(1, 0, 1), null, true);
  const rows = subsref(t, [mask, COLON]);
  assert.deepEqual(toRows(rows.columns[0]), [[1], [3]]);
  const empty = subsref(t, [false, COLON]);
  assert.deepEqual([empty.rows, empty.cols, empty.names], [0, 2, ['x', 'y']]);
  const selected = subsref(t, [2, 2]);
  assert.equal(selected.columns[0], 5);
  assert.equal(vertcat(rows, rows).rows, 4);
  assert.deepEqual(horzcat(subsref(t, [COLON, 1]), subsref(t, [COLON, 2])).names, ['x', 'y']);
});

for (const mode of ['debug', 'fast']) test(`existing tables have value semantics in ${mode}`, async () => {
  const table = makeTable(['x'], [fromRows([[1], [2], [3]])]);
  const result = await runScript('B = T; B.x(1) = 9; C = T([3 1],:); q = C.x;', { mode, env: { T: table } });
  assert.equal(result.ok, true, result.error?.message);
  assert.deepEqual(toRows(result.env.T.columns[0]), [[1], [2], [3]]);
  assert.deepEqual(toRows(result.env.B.columns[0]), [[9], [2], [3]]);
  assert.deepEqual(toRows(result.env.q), [[3], [1]]);
});

for (const mode of ['debug', 'fast']) {
  test('native table construction and filtering in ' + mode, async () => {
    const result = await runScript(`
      L = [1;2;3]; L(1)=4; T=table(L,L+1); L(1)=0;
      B=T; B.L(end)=8; T.P=T.L .* T.Var2;
      U=table([1;2;3],'VariableNames',{'id'});
      V=[U T]; R=V(V.L>2,[3 1]); S=[R; R];
      E=V(V.L<0,:); names=E.Properties.VariableNames;
      [h,w]=size(E); ok=istable(E); n=height(S); m=width(table([1 2]));
      disp(names);
    `, { mode });
    assert.equal(result.error, null);
    const {T,B,R,names,h,w,ok,n,m}=result.env;
    assert.deepEqual(names.items, ['id','L','Var2','P']);
    assert.deepEqual([h,w,ok,n,m], [0,4,true,4,1]);
    assert.deepEqual(toRows(T.columns[2]), [[20],[6],[12]]);
    assert.deepEqual(toRows(B.columns[0]), [[4],[2],[8]]);
    assert.deepEqual(toRows(R.columns[0]), [[5],[4]]);
  });
  test('invalid schemas in ' + mode, async () => {
    for (const source of ["T=table(1,'VariableNames',{'Tensão'});", "x=1; T=table(x,x);", "T=table(1,[1;2]);", "T=table(1,'VariableNames',{'end'});", "T=table(1,'VariableNames',{'a','b'});"]) {
      for (const lang of ['en','es','pt-BR']) assert.match((await runScript(source,{mode,lang})).error.code,/^table(Height|Names)$/);
    }
  });
}
