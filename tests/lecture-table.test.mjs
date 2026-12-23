import assert from 'node:assert/strict';
import { test } from 'node:test';
import { serializeLecture, validateLecture } from '../assets/js/lecture/document.js';
import { blankLecture } from '../assets/js/lecture/editor-state.js';
import { lectureInkOver } from '../assets/js/lecture/fill.js';
import {
  canEditLectureTable, canSplitLectureCells, editLectureTable, hasLectureHeading, lectureArea, lectureCellBeside, lectureCellPaths, lectureCellsIn, lectureColumns, lectureGrid, lectureMergeProblem, LECTURE_SPAN_MAX, lectureRowHeights, lectureTableProblem, lectureTableSource, moveLectureColumn,
  newLectureTable, nextLectureCell, setLectureColumns, setLectureHeading, setLectureRows, shareLectureColumn, mergeLectureCells, scaleLectureRows, splitLectureCells,
} from '../assets/js/lecture/table.js';

const lesson = content => {
  const data = blankLecture('pt-BR', 'Aula', 'Início');
  data.slides[0].objects.push({ id: 'tabela', content });
  return data;
};
const shape = table => table.children.map(({ tag, children }) => `${tag}:${children.map(row => row.children.map(cell => cell.tag).join(' ')).join('/')}`).join('|');

test('Lecture tabela: nova tabela com cabeçalho, aceita pelo formato', () => {
  assert.equal(shape(newLectureTable(3, 2)), 'thead:th th|tbody:td td/td td');
  assert.equal(shape(newLectureTable(1, 2)), 'tbody:td td');
  for (const [rows, columns] of [[1, 1], [8, 10]]) {
    const table = newLectureTable(rows, columns);
    assert.equal(lectureCellPaths(table).length, rows * columns);
    validateLecture(lesson(table));
  }
});

test('Lecture tabela: atributos em listas fechadas, no HTML e na recusa', () => {
  const table = newLectureTable(2, 2);
  Object.assign(table.attrs, { 'data-borders': 'rules', 'data-stroke': '#aa3300', 'data-stroke-width': '2', 'data-columns': '2 1' });
  table.children[1].children[0].children[0].attrs['data-fill'] = 'accent';
  const html = serializeLecture(lesson(table));
  assert.match(html, /<table data-borders="rules" data-columns="2 1" data-stroke="#aa3300" data-stroke-width="2" id="tabela">/);
  assert.match(html, /<td data-fill="accent"><\/td>/);
  for (const [name, value] of [['data-borders', 'dotted'], ['data-stroke', 'none'], ['data-stroke', 'red'], ['data-stroke-width', '5'], ['data-columns', '1'], ['data-columns', '1 2 3'],
    ['data-columns', '1  2'], ['data-columns', '0 1'], ['data-columns', '-1 1'], ['data-columns', '1e3 1'], ['data-columns', '50% 50%'], ['data-columns', '']]) {
    const wrong = newLectureTable(2, 2);
    wrong.attrs[name] = value;
    assert.equal(lectureTableProblem(wrong)?.name, name, value);
    assert.throws(() => validateLecture(lesson(wrong)), { code: 'invalid-table' });
  }
  for (const value of ['red', 'url(#a)', 'toString', '#12']) {
    const wrong = newLectureTable(2, 2);
    wrong.children[0].children[0].children[0].attrs['data-fill'] = value;
    assert.throws(() => validateLecture(lesson(wrong)), { code: 'invalid-table' });
  }
  const styled = newLectureTable(1, 1);
  styled.attrs.style = 'color:red';
  assert.throws(() => validateLecture(lesson(styled)), { code: 'unsupported-attribute' });
});

test('Lecture tabela: percurso das células e partes', () => {
  const table = newLectureTable(3, 2);
  assert.deepEqual(nextLectureCell(table, [0, 0, 1], 1), [1, 0, 0]);
  assert.deepEqual(nextLectureCell(table, [1, 0, 0], -1), [0, 0, 1]);
  assert.equal(nextLectureCell(table, [1, 1, 1], 1), null);
  assert.equal(nextLectureCell(table, [0, 0, 0], -1), null);
  assert.deepEqual(['cell', 'row', 'column', 'table'].map(part => lectureCellsIn(table, [1, 1, 0], part).length), [1, 2, 3, 6]);
  assert.equal(lectureCellsIn(table, [1, 1, 0], 'cell')[0], table.children[1].children[1].children[0]);
});

test('Lecture tabela: cabeçalho liga e desliga, com a célula escolhida no lugar', () => {
  const table = newLectureTable(3, 2);
  table.children[0].children[0].children[0].attrs['data-fill'] = 'accent';
  assert.deepEqual(setLectureHeading(table, [1, 1, 0], false), [0, 2, 0]);
  assert.equal(shape(table), 'tbody:td td/td td/td td');
  assert.deepEqual(table.children[0].children[0].children[0].attrs, { 'data-fill': 'accent' });
  assert.equal(hasLectureHeading(table), false);
  assert.deepEqual(setLectureHeading(table, [0, 0, 1], true), [0, 0, 1]);
  assert.equal(shape(table), 'thead:th th|tbody:td td/td td');
  assert.equal(table.children[0].children[0].children[1].attrs.scope, 'col');
  table.children.unshift({ tag: 'caption', attrs: {}, children: ['c'] });
  assert.equal(setLectureHeading(table, null, false), null);
  assert.deepEqual(table.children.map(({ tag }) => tag), ['caption', 'tbody']);
  // A heading alone still receives rows below it, as ordinary rows.
  const single = newLectureTable(1, 2);
  setLectureHeading(single, [0, 0, 0], true);
  assert.deepEqual(editLectureTable(single, [0, 0, 0], 'row-below'), [1, 0, 0]);
  assert.equal(shape(single), 'thead:th th|tbody:td td');
  validateLecture(lesson(single));
});

test('Lecture tabela: larguras em porcentagem acompanham colunas novas e excluídas', () => {
  const table = newLectureTable(2, 3);
  setLectureColumns(table, [300, 100, 100]);
  assert.deepEqual(lectureColumns(table), [60, 20, 20]);
  table.children[1].children[0].children[0].attrs['data-fill'] = 'surface';
  editLectureTable(table, [1, 0, 0], 'column-right');
  assert.deepEqual(lectureColumns(table), [37.5, 37.5, 12.5, 12.5]);
  assert.deepEqual(table.children[1].children[0].children[1].attrs, { 'data-fill': 'surface' }, 'A coluna nova tem a aparência da vizinha');
  editLectureTable(table, [1, 0, 0], 'column-delete');
  assert.deepEqual(lectureColumns(table), [60, 20, 20]);
  validateLecture(lesson(table));
  setLectureColumns(table, null);
  assert.equal(lectureColumns(table), null);
  assert.deepEqual(moveLectureColumn([100, 100, 100], 0, 40, 24), [140, 60, 100]);
  assert.deepEqual(moveLectureColumn([100, 100, 100], 1, -200, 24), [100, 24, 176]);
  assert.deepEqual(moveLectureColumn([10, 100], 0, -20, 24), [10, 100], 'Uma coluna já estreita não é alargada');
  assert.deepEqual(shareLectureColumn([1, 1, 2], 2, 40), [30, 30, 40]);
  for (const value of [0, 99, NaN]) assert.equal(shareLectureColumn([1, 1, 2], 2, value), null);
  assert.equal(shareLectureColumn([1], 0, 50), null);
});

test('Lecture tabela: o desenho incorporado é autocontido', () => {
  const made = [];
  const style = () => ({ set: {}, setProperty(name, value) { this.set[name] = value; } });
  const cell = { style: style(), getAttribute: () => '#ffff00' };
  const line = { style: style(), getAttribute: name => name === 'data-height' ? '48' : null };
  const table = {
    ownerDocument: { createElement: tag => { const node = { tag, style: style(), children: [], append(child) { this.children.push(child); } }; made.push(node); return node; } },
    style: style(), querySelector: () => null, querySelectorAll: selector => selector === 'tr' ? [line] : [cell], prepend() {},
    getAttribute: name => ({ 'data-columns': '3 1', 'data-stroke': 'accent', 'data-stroke-width': '2' })[name] ?? null,
  };
  new Function(`return ${lectureTableSource()}`)()(table);
  assert.deepEqual(made.filter(({ tag }) => tag === 'col').map(col => col.style.set.width), ['75%', '25%']);
  assert.deepEqual(table.style.set, { '--table-stroke': 'var(--lecture-accent)', '--table-weight': '2px' });
  assert.deepEqual(line.style.set, { height: '48px' });
  assert.deepEqual(cell.style.set, { 'background-color': '#ffff00', color: '#111111' });
  assert.deepEqual(['#102a49', 'accent', 'surface'].map(lectureInkOver), ['#ffffff', 'var(--lecture-background)', 'var(--lecture-text)']);
});

/** Table with a letter in each cell: a b c / d e f… */
const lettered = (rows, columns) => {
  const table = newLectureTable(rows, columns);
  lectureGrid(table).cells.forEach(({ node }, index) => { node.children = [String.fromCharCode(97 + index)]; });
  return table;
};
const textOf = node => node.children.map(child => typeof child === 'string' ? child : '/').join('');
/** Grid as text: each place with the text of its cell. */
const picture = table => lectureGrid(table).slots.map(line => Array.from(line, cell => cell ? textOf(cell.node) || '-' : '?').join(' ')).join(' | ');

test('Lecture tabela: mesclar mantém os textos, e desfazer devolve as células', () => {
  const table = lettered(4, 3);
  assert.deepEqual(mergeLectureCells(table, [1, 0, 1], [1, 1, 2]), [1, 0, 1]);
  assert.equal(picture(table), 'a b c | d e/f/h/i e/f/h/i | g e/f/h/i e/f/h/i | j k l');
  const [cell] = lectureCellsIn(table, [1, 0, 1], 'cell');
  assert.deepEqual([cell.attrs.colspan, cell.attrs.rowspan], ['2', '2']);
  validateLecture(lesson(table));
  assert.match(serializeLecture(lesson(table)), /<td colspan="2" rowspan="2">e<br>f<br>h<br>i<\/td>/);
  assert.equal(canSplitLectureCells(table, [1, 0, 0]), false);
  assert.equal(canSplitLectureCells(table, [1, 0, 1]), true);
  cell.attrs['data-fill'] = 'accent';
  assert.deepEqual(splitLectureCells(table, [1, 0, 1]), [1, 0, 1]);
  assert.equal(picture(table), 'a b c | d e/f/h/i - | g - - | j k l');
  assert.ok(lectureCellsIn(table, [1, 0, 1], 'cell', [1, 1, 2]).every(({ attrs }) => attrs['data-fill'] === 'accent' && !attrs.colspan && !attrs.rowspan));
  // Empty cells add no line, and the heading and the body stay apart.
  mergeLectureCells(table, [1, 0, 1], [1, 1, 1]);
  assert.equal(picture(table), 'a b c | d e/f/h/i - | g e/f/h/i - | j k l');
  assert.equal(lectureMergeProblem(table, [0, 0, 0], [1, 0, 0]), 'heading');
  assert.equal(lectureMergeProblem(table, [0, 0, 0]), 'one');
  const before = JSON.stringify(table);
  mergeLectureCells(table, [0, 0, 0], [1, 0, 0]);
  assert.equal(JSON.stringify(table), before);
});

test('Lecture tabela: a seleção abrange a célula mesclada inteira', () => {
  const table = lettered(4, 4);
  mergeLectureCells(table, [1, 0, 1], [1, 1, 2]);
  const { top, left, bottom, right, cells } = lectureArea(table, [1, 0, 0], [1, 0, 1]);
  assert.deepEqual([top, left, bottom, right, cells.length], [1, 0, 2, 2, 3]);
  assert.deepEqual(['row', 'column', 'table'].map(part => lectureCellsIn(table, [1, 1, 0], part).length), [3, 4, 13]);
  assert.deepEqual(lectureCellBeside(table, [1, 0, 0], 1, 0), [1, 0, 1]);
  assert.deepEqual(lectureCellBeside(table, [1, 0, 1], 1, 0), [1, 0, 2]);
  assert.deepEqual(lectureCellBeside(table, [1, 0, 1], 0, 1), [1, 2, 1]);
  assert.deepEqual(lectureCellBeside(table, [1, 1, 1], -1, 0), [1, 0, 1]);
  assert.equal(lectureCellBeside(table, [0, 0, 0], 0, -1), null);
  assert.deepEqual(nextLectureCell(table, [1, 1, 0], 1), [1, 1, 1]);
});

test('Lecture tabela: linhas e colunas que atravessam uma célula mesclada', () => {
  const table = lettered(4, 3);
  setLectureColumns(table, [2, 1, 1]);
  mergeLectureCells(table, [1, 0, 0], [1, 1, 1]);
  editLectureTable(table, [1, 0, 1], 'row-below');
  assert.equal(picture(table), 'a b c | d/e/g/h d/e/g/h f | d/e/g/h d/e/g/h - | d/e/g/h d/e/g/h i | j k l');
  editLectureTable(table, [0, 0, 0], 'column-right');
  assert.equal(picture(table), 'a - b c | d/e/g/h d/e/g/h d/e/g/h f | d/e/g/h d/e/g/h d/e/g/h - | d/e/g/h d/e/g/h d/e/g/h i | j - k l');
  assert.equal(lectureColumns(table).length, 4);
  // The first row of the joined cell goes away, and the cell stays with its text.
  editLectureTable(table, [1, 0, 1], 'row-delete');
  assert.equal(picture(table), 'a - b c | d/e/g/h d/e/g/h d/e/g/h - | d/e/g/h d/e/g/h d/e/g/h i | j - k l');
  editLectureTable(table, [0, 0, 0], 'column-delete');
  assert.equal(picture(table), '- b c | d/e/g/h d/e/g/h - | d/e/g/h d/e/g/h i | - k l');
  // The place of a joined cell is all of its columns.
  assert.equal(canEditLectureTable(table, [1, 0, 0], 'column-delete', [1, 0, 1]), false);
  editLectureTable(table, [1, 0, 0], 'column-delete');
  assert.equal(picture(table), 'c | - | i | l');
  validateLecture(lesson(table));
});

test('Lecture tabela: cabeçalho leva as linhas presas por uma célula mesclada', () => {
  const table = lettered(4, 2);
  setLectureHeading(table, null, false);
  mergeLectureCells(table, [0, 0, 0], [0, 1, 0]);
  assert.deepEqual(setLectureHeading(table, [0, 2, 0], true), [1, 0, 0]);
  assert.equal(shape(table), 'thead:th th/th|tbody:td td/td td');
  validateLecture(lesson(table));
  editLectureTable(table, [0, 0, 0], 'row-below');
  assert.equal(shape(table), 'thead:th th/th|tbody:td td/td td/td td');
  setLectureHeading(table, null, false);
  assert.equal(shape(table), 'tbody:td td/td/td td/td td/td td');
});

test('Lecture tabela: o formato recusa mesclagens sobrepostas, fora da parte ou do limite, e alturas inválidas', () => {
  const cell = (attrs = {}) => ({ tag: 'td', attrs, children: [] });
  const of = (...rows) => ({ tag: 'table', attrs: {}, children: [{ tag: 'tbody', attrs: {}, children: rows.map(children => ({ tag: 'tr', attrs: {}, children })) }] });
  for (const [name, table] of [
    ['colspan', of([cell(), cell({ rowspan: '2' })], [cell({ colspan: '2' })])], ['rowspan', of([cell({ rowspan: '3' })], [cell()])],
    ['colspan', of([cell({ colspan: '101' })])], ['colspan', of([cell({ colspan: '0' })])], ['rowspan', of([cell({ rowspan: '1.5' })])], ['colspan', of([cell({ colspan: '-1' })])],
    ['data-valign', of([cell({ 'data-valign': 'baseline' })])],
  ]) {
    const error = (() => { try { validateLecture(lesson(table)); return null; } catch (problem) { return problem; } })();
    assert.equal(error?.code, 'invalid-table', name);
    assert.ok(error.path.endsWith(name), error.path);
  }
  validateLecture(lesson(of([cell({ rowspan: '2', colspan: '2' })], [])));
  for (const value of ['0', '2001', '1e2', '-5', '10px', '']) {
    const table = lettered(1, 1);
    table.children[0].children[0].attrs['data-height'] = value;
    assert.throws(() => validateLecture(lesson(table)), { code: 'invalid-table' }, value);
  }
  // A damaged tree is refused with its own mistake.
  assert.throws(() => validateLecture(lesson({ tag: 'table', attrs: {}, children: ['x'] })), { code: 'unexpected-text' });
});

test('Lecture tabela: alturas das linhas e da tabela', () => {
  const table = lettered(3, 2);
  setLectureRows(table, [undefined, 48.456, 5000]);
  assert.deepEqual(lectureRowHeights(table), [null, 48.46, 2000]);
  editLectureTable(table, [1, 0, 0], 'row-below');
  assert.deepEqual(lectureRowHeights(table), [null, 48.46, 48.46, 2000]);
  setLectureRows(table, [null, null, null, null]);
  assert.deepEqual(lectureRowHeights(table), [null, null, null, null]);
  validateLecture(lesson(table));
  assert.deepEqual(scaleLectureRows([40, 40, 80], [30, 30, 30], 320), [80, 80, 160]);
  assert.deepEqual(scaleLectureRows([40, 40, 80], [38, 30, 30], 120), [38, 30, 52]);
  assert.deepEqual(scaleLectureRows([40, 40], [30, 35], 10), [30, 35]);
  // A row that is only of joined cells keeps the height that it had.
  const joined = lettered(3, 2);
  mergeLectureCells(joined, [1, 0, 0], [1, 1, 1], [40, 41, 42]);
  assert.deepEqual(lectureRowHeights(joined), [null, 41, 42]);
});

test('Lecture tabela: sequências de ações mantêm a grade completa, válida e sem perder texto ao mesclar', () => {
  let seed = 7;
  const random = limit => { seed = (seed * 48271) % 2147483647; return seed % limit; };
  for (let round = 0; round < 60; round++) {
    const table = lettered(2 + random(4), 2 + random(4));
    if (random(2)) setLectureColumns(table, Array.from({ length: lectureGrid(table).columns }, () => 1 + random(5)));
    for (let step = 0; step < 14; step++) {
      const paths = lectureCellPaths(table);
      const [from, to] = [paths[random(paths.length)], paths[random(paths.length)]];
      const words = () => lectureGrid(table).cells.map(({ node }) => textOf(node)).join('/').split('/').filter(Boolean).sort().join('');
      const before = words();
      const action = random(8);
      let path;
      if (action === 0) { path = mergeLectureCells(table, from, to); assert.equal(words(), before); } else if (action === 1) { path = splitLectureCells(table, from, to); assert.equal(words(), before); } else {
        const name = ['row-above', 'row-below', 'column-left', 'column-right', 'row-delete', 'column-delete'][action - 2];
        if (!canEditLectureTable(table, from, name, to) || lectureGrid(table).columns > 9) continue;
        path = editLectureTable(table, from, name, to);
        if (action < 6) assert.equal(words(), before, name);
      }
      validateLecture(lesson(table));
      const { rows, columns, slots } = lectureGrid(table);
      assert.ok(slots.every(line => line.length === columns && Array.from(line).every(cell => cell)), 'Grade completa');
      assert.equal(slots.length, rows.length);
      assert.ok(lectureCellPaths(table).some(item => item.join() === path.join()), `Célula escolhida existe: ${path}`);
    }
  }
});

test('Lecture tabela: linha sem células aceita uma coluna nova, e o painel respeita a largura mínima', () => {
  const row = (...cells) => ({ tag: 'tr', attrs: {}, children: cells });
  for (const action of ['column-left', 'column-right']) {
    const table = { tag: 'table', attrs: {}, children: [{ tag: 'tbody', attrs: {}, children: [row(), row({ tag: 'td', attrs: {}, children: ['a'] })] }] };
    editLectureTable(table, [0, 1, 0], action);
    assert.deepEqual(table.children[0].children.map(line => line.children.length), [2, 2], action);
    // The short row is completed: a joined cell needs all the places of the grid.
    assert.doesNotThrow(() => validateLecture(lesson(table)));
  }
  // The same with a joined cell: the row that it covers has no cells of its own.
  const joined = lettered(3, 2);
  mergeLectureCells(joined, [1, 0, 0], [1, 1, 1]);
  editLectureTable(joined, [1, 0, 0], 'column-right');
  assert.equal(picture(joined), 'a b - | c/d/e/f c/d/e/f - | c/d/e/f c/d/e/f -');
  editLectureTable(joined, [0, 0, 0], 'column-right');
  assert.equal(picture(joined), 'a - b - | c/d/e/f c/d/e/f c/d/e/f - | c/d/e/f c/d/e/f c/d/e/f -');
  validateLecture(lesson(joined));
  assert.equal(shareLectureColumn([100, 100, 100], 0, 5, 24), null, 'A coluna escolhida ficaria estreita');
  assert.equal(shareLectureColumn([100, 100, 100], 0, 90, 24), null, 'As outras ficariam estreitas');
  assert.deepEqual(shareLectureColumn([100, 100, 100], 0, 8, 24), [8, 46, 46]);
});

test('Lecture tabela: célula mesclada não passa do tamanho máximo, ao mesclar nem ao inserir', () => {
  for (const [rows, columns] of [[1, LECTURE_SPAN_MAX + 1], [LECTURE_SPAN_MAX + 1, 1]]) {
    const table = newLectureTable(rows, columns);
    // Without the heading, all the rows are in the body.
    if (rows > 1) table.children = [{ tag: 'tbody', attrs: {}, children: table.children.flatMap(part => part.children) }];
    const paths = lectureCellPaths(table);
    const before = JSON.stringify(table);
    assert.equal(lectureMergeProblem(table, paths[0], paths.at(-1)), 'limit');
    mergeLectureCells(table, paths[0], paths.at(-1));
    assert.equal(JSON.stringify(table), before);
    // At the limit it joins, and nothing more can go inside it.
    mergeLectureCells(table, paths[0], paths.at(-2));
    assert.ok(JSON.stringify(table).includes(`"${rows > 1 ? 'rowspan' : 'colspan'}":"${LECTURE_SPAN_MAX}"`));
    validateLecture(lesson(table));
  }
  const table = newLectureTable(2, LECTURE_SPAN_MAX);
  table.children = [{ tag: 'tbody', attrs: {}, children: [
    { tag: 'tr', attrs: {}, children: [{ tag: 'td', attrs: { colspan: String(LECTURE_SPAN_MAX) }, children: [] }] },
    { tag: 'tr', attrs: {}, children: Array.from({ length: LECTURE_SPAN_MAX }, () => ({ tag: 'td', attrs: {}, children: [] })) },
  ] }];
  const before = JSON.stringify(table);
  assert.equal(canEditLectureTable(table, [0, 1, 0], 'column-right'), false);
  editLectureTable(table, [0, 1, 0], 'column-right');
  assert.equal(JSON.stringify(table), before);
  assert.equal(canEditLectureTable(table, [0, 1, 0], 'column-left'), true);
  const tall = { tag: 'table', attrs: {}, children: [{ tag: 'tbody', attrs: {}, children: Array.from({ length: LECTURE_SPAN_MAX }, (_, at) =>
    ({ tag: 'tr', attrs: {}, children: [...(at ? [] : [{ tag: 'td', attrs: { rowspan: String(LECTURE_SPAN_MAX) }, children: [] }]), { tag: 'td', attrs: {}, children: [] }] })) }] };
  const untouched = JSON.stringify(tall);
  assert.equal(canEditLectureTable(tall, [0, 1, 0], 'row-below'), false);
  editLectureTable(tall, [0, 1, 0], 'row-below');
  assert.equal(JSON.stringify(tall), untouched);
});
