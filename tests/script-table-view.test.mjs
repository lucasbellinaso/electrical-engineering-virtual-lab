// Etapa E das tabelas (docs/PROPOSTA-SCRIPTS-TABLE.md): exibição das linhas no console e lógica do visualizador do Workspace
// (esquema, ordenação da vista sem mudar a tabela, janela visível, formatação estável, reação a Stop/clear), com medições de tempo
// e memória para 500, 10 mil e 1 milhão de linhas numéricas. A interface (table-view.js) é verificada em Chrome por
// scripts/lib/studio-table-view-checks.mjs.
import test from 'node:test';
import assert from 'node:assert/strict';
import { runScript } from './helpers/run-script.mjs';
import {
  tableSchema, nextSort, viewOrder, visibleRange, columnFormatters, windowRows, workspaceChange, ROW_HEIGHT,
} from '../experiments/scripts/table-view-core.js';
import { wsEntry, summarizeValue } from '../assets/js/script/exec/conductor.js';
import { makeTable } from '../assets/js/script/runtime/table.js';
import { makeMatrix } from '../assets/js/script/runtime/value.js';
import { makeCell } from '../assets/js/script/runtime/cell-core.js';

async function envOf(src) {
  const r = await runScript(src, { mode: 'debug' });
  assert.equal(r.error, null, JSON.stringify(r.error));
  return r;
}
const lines = (t) => t.split('\n').map((l) => l.trimEnd());

test('console: a tabela mostra nomes sublinhados e as linhas, nos dois modos', async () => {
  const src = "T = table([1; 2; 30], {'buck'; 'boost'; 'x'}, [true; false; true], [0.001 2; 1e-5 3; NaN 4], 'VariableNames', {'n', 'Nome', 'ok', 'M'});\ndisp(T)";
  const d = await runScript(src, { mode: 'debug' }), f = await runScript(src, { mode: 'fast' });
  assert.equal(d.error, null); assert.equal(f.text, d.text);
  assert.deepEqual(lines(d.text.trim()), [
    '3×4 table', '', '     n    Nome         ok                   M', '     _    ____         __                   _',
    '     1    {\'buck\'}     true     1.0000e-03  2', '     2    {\'boost\'}    false    1.0000e-05  3', '    30    {\'x\'}        true            NaN  4',
  ]);
});

test('console: tabela longa mostra as primeiras e as últimas linhas e conta as omitidas, nas três línguas', async () => {
  for (const [lang, word] of [['pt-BR', 'omitida'], ['en', 'not shown'], ['es', 'omitida']]) {
    const r = await runScript("disp(table((1:45)'))", { lang });
    const out = lines(r.text);
    assert.ok(out.includes('      20'), lang); assert.ok(out.includes('      41'), lang); assert.ok(!out.includes('      21'), lang);
    assert.ok(out.some((l) => l.includes('20') && l.includes(word)), `${lang}: ${r.text}`);
  }
});

test('esquema: nomes, tipos, largura, unidades (descrições do readtable) e se a variável ordena', async () => {
  const r = await runScript("T = readtable('e.csv'); T.c = {1; 'a'};", { files: { files: { 'e.csv': 'L (mH),Nome,ok\n1,a,true\n2,b,false\n' }, folder: 'p' } });
  assert.equal(r.error, null, JSON.stringify(r.error));
  const s = tableSchema({ value: r.env.T });
  assert.equal(s.full, true); assert.equal(s.rows, 2); assert.equal(s.cols, 4);
  assert.deepEqual(s.vars.map((v) => [v.name, v.type, v.width, v.unit, v.sortable]), [
    ['L_mH_', 'double', 1, 'L (mH)', true], ['Nome', 'cell', 1, '', true], ['ok', 'logical', 1, '', true], ['c', 'cell', 1, '', false],
  ]);
});

test('ordenar a vista não muda a tabela e segue sortrows (estável, NaN no fim em crescente e no começo em decrescente)', async () => {
  const r = await envOf("T = table([3; 1; NaN; 1], {'c'; 'a'; 'b'; 'z'}, 'VariableNames', {'k', 's'});\n[~, ia] = sortrows(T, 'k'); [~, id] = sortrows(T, 'k', 'descend'); [~, is] = sortrows(T, 's', 'descend');");
  const T = r.env.T, before = Float64Array.from(T.columns[0].re);
  let sort = nextSort(null, 0);
  assert.deepEqual(sort, { j: 0, dir: 1 });
  assert.deepEqual([...viewOrder(T, sort)].map((i) => i + 1), [...r.env.ia.re]);
  sort = nextSort(sort, 0);
  assert.deepEqual([...viewOrder(T, sort)].map((i) => i + 1), [...r.env.id.re]);
  assert.equal(nextSort(sort, 0), null);
  assert.equal(viewOrder(T, null), null);
  assert.deepEqual([...viewOrder(T, { j: 1, dir: -1 })].map((i) => i + 1), [...r.env.is.re]);
  assert.deepEqual(T.columns[0].re, before, 'a tabela não muda');
  const fmts = columnFormatters(T);
  assert.deepEqual(windowRows(T, viewOrder(T, { j: 0, dir: 1 }), 0, 4, fmts).map((x) => [x.row, ...x.cells]), [
    [2, '1', "{'a'}"], [4, '1', "{'z'}"], [1, '3', "{'c'}"], [3, 'NaN', "{'b'}"],
  ]);
});

test('janela visível: só as linhas na tela mais a folga, nos extremos e numa tabela vazia', () => {
  assert.deepEqual(visibleRange({ scrollTop: 0, viewport: 240, total: 1e6 }), { start: 0, end: 18 });
  assert.deepEqual(visibleRange({ scrollTop: 1000 * ROW_HEIGHT, viewport: 240, total: 1e6 }), { start: 992, end: 1018 });
  assert.deepEqual(visibleRange({ scrollTop: 1e6 * ROW_HEIGHT, viewport: 240, total: 1e6 }), { start: 1e6 - 8, end: 1e6 });
  assert.deepEqual(visibleRange({ scrollTop: 0, viewport: 240, total: 0 }), { start: 0, end: 0 });
  assert.deepEqual(visibleRange({ scrollTop: -50, viewport: 240, total: 5 }), { start: 0, end: 5 });
});

test('formato decidido com a subcoluna inteira: não muda ao rolar; multicoluna, complexo, lógico e estrutura', () => {
  const n = 100;
  const x = Float64Array.from({ length: n }, (_, i) => (i < 99 ? i + 1 : 1e-6));
  const z = makeMatrix(n, 1, Float64Array.from({ length: n }, () => 1), Float64Array.from({ length: n }, () => -2));
  const M = makeMatrix(n, 2, Float64Array.from({ length: 2 * n }, (_, i) => i));
  const ok = makeMatrix(n, 1, Float64Array.from({ length: n }, (_, i) => i % 2), null, true);
  const T = makeTable(['x', 'z', 'M', 'ok'], [makeMatrix(n, 1, x), z, M, ok]);
  const f = columnFormatters(T);
  const first = windowRows(T, null, 0, 1, f)[0].cells, last = windowRows(T, null, 99, 100, f)[0].cells;
  assert.equal(first[0], '1.0000e+00'); assert.equal(last[0], '1.0000e-06');
  assert.equal(first[1], '1-2i'); assert.equal(first[2], '0  100'); assert.equal(first[3], 'false'); assert.equal(last[3], 'true');
});

test('resumo de tabela grande (só o esquema chega ao Workspace) e reação a Stop, clear e nova execução', () => {
  const n = 600000;
  const T = makeTable(['a', 'b'], [makeMatrix(n, 1), makeMatrix(n, 1, null, null, true)], n, ['A (V)', '']);
  const e = wsEntry('T', T);
  assert.equal(e.value, null, 'acima de 10⁶ elementos vai só o resumo');
  const s = tableSchema(e);
  assert.deepEqual([s.rows, s.cols, s.full], [n, 2, false]);
  assert.deepEqual(s.vars.map((v) => [v.name, v.type, v.unit, v.sortable]), [['a', 'double', 'A (V)', false], ['b', 'logical', '', false]]);
  assert.deepEqual(summarizeValue(T).names, ['a', 'b']);
  const small = { value: makeTable(['a'], [makeMatrix(2, 1)]) };
  const vars = new Map([['T', small]]);
  assert.equal(workspaceChange('T', small, vars), 'keep');
  assert.equal(workspaceChange('T', small, new Map([['T', { value: makeTable(['a'], [makeMatrix(3, 1)]) }]])), 'refresh');
  assert.equal(workspaceChange('T', small, new Map()), 'gone');
  assert.equal(workspaceChange('T', small, new Map([['T', { value: 3 }]])), 'gone');
  assert.equal(tableSchema({ value: makeCell(1, 1, [1]) }), null);
});

// Medições (impressas como diagnóstico; os limites só pegam regressões grosseiras): construir a vista, ordenar e formatar uma
// janela, para 500, 10 mil e 1 milhão de linhas com 4 variáveis numéricas. A memória extra da vista é a ordem (4 bytes por linha).
test('medições: abertura, ordenação e janela visível para 500, 10⁴ e 10⁶ linhas', () => {
  for (const n of [500, 1e4, 1e6]) {
    const cols = Array.from({ length: 4 }, (_, k) => makeMatrix(n, 1, Float64Array.from({ length: n }, (_, i) => Math.sin(i * (k + 1)) * 10 ** k)));
    const T = makeTable(['a', 'b', 'c', 'd'], cols);
    const heap0 = process.memoryUsage().heapUsed;
    let t = performance.now();
    const fmts = columnFormatters(T);
    const open = windowRows(T, null, 0, 40, fmts);
    const openMs = performance.now() - t;
    t = performance.now();
    const order = viewOrder(T, { j: 1, dir: 1 });
    const sortMs = performance.now() - t;
    t = performance.now();
    let rendered = 0;
    for (let k = 0; k < 50; k++) { const s = Math.floor((k / 50) * Math.max(0, n - 40)); rendered += windowRows(T, order, s, s + 40, fmts).length; }
    const scrollMs = (performance.now() - t) / 50;
    const heapMB = (process.memoryUsage().heapUsed - heap0) / 1e6;
    console.log(`# vista ${n} linhas: abrir ${openMs.toFixed(1)} ms, ordenar ${sortMs.toFixed(1)} ms, janela ${scrollMs.toFixed(3)} ms, ordem ${(order.byteLength / 1e6).toFixed(1)} MB, heap +${heapMB.toFixed(1)} MB`);
    assert.equal(open.length, Math.min(40, n)); assert.equal(rendered, 50 * Math.min(40, n));
    assert.equal(order.byteLength, 4 * n);
    assert.ok(scrollMs < 50, `janela de 40 linhas em ${scrollMs} ms`);
  }
});
