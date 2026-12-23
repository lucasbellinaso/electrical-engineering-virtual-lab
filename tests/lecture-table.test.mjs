import assert from 'node:assert/strict';
import { test } from 'node:test';
import { serializeLecture, validateLecture } from '../assets/js/lecture/document.js';
import { blankLecture } from '../assets/js/lecture/editor-state.js';
import { lectureInkOver } from '../assets/js/lecture/fill.js';
import {
  editLectureTable, hasLectureHeading, lectureCellPaths, lectureCellsIn, lectureColumns, lectureTableProblem, lectureTableSource, moveLectureColumn,
  newLectureTable, nextLectureCell, setLectureColumns, setLectureHeading, shareLectureColumn,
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
  const table = {
    ownerDocument: { createElement: tag => { const node = { tag, style: style(), children: [], append(child) { this.children.push(child); } }; made.push(node); return node; } },
    style: style(), querySelector: () => null, querySelectorAll: () => [cell], prepend() {},
    getAttribute: name => ({ 'data-columns': '3 1', 'data-stroke': 'accent', 'data-stroke-width': '2' })[name] ?? null,
  };
  new Function(`return ${lectureTableSource()}`)()(table);
  assert.deepEqual(made.filter(({ tag }) => tag === 'col').map(col => col.style.set.width), ['75%', '25%']);
  assert.deepEqual(table.style.set, { '--table-stroke': 'var(--lecture-accent)', '--table-weight': '2px' });
  assert.deepEqual(cell.style.set, { 'background-color': '#ffff00', color: '#111111' });
  assert.deepEqual(['#102a49', 'accent', 'surface'].map(lectureInkOver), ['#ffffff', 'var(--lecture-background)', 'var(--lecture-text)']);
});

test('Lecture tabela: linha sem células aceita uma coluna nova, e o painel respeita a largura mínima', () => {
  const row = (...cells) => ({ tag: 'tr', attrs: {}, children: cells });
  for (const action of ['column-left', 'column-right']) {
    const table = { tag: 'table', attrs: {}, children: [{ tag: 'tbody', attrs: {}, children: [row(), row({ tag: 'td', attrs: {}, children: ['a'] })] }] };
    editLectureTable(table, [0, 1, 0], action);
    assert.deepEqual(table.children[0].children.map(line => line.children.length), [1, 2], action);
    assert.doesNotThrow(() => validateLecture(lesson(table)));
  }
  assert.equal(shareLectureColumn([100, 100, 100], 0, 5, 24), null, 'A coluna escolhida ficaria estreita');
  assert.equal(shareLectureColumn([100, 100, 100], 0, 90, 24), null, 'As outras ficariam estreitas');
  assert.deepEqual(shareLectureColumn([100, 100, 100], 0, 8, 24), [8, 46, 46]);
});
