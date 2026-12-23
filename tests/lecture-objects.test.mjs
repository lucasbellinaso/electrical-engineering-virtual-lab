import assert from 'node:assert/strict';
import { test } from 'node:test';
import { validateLecture } from '../assets/js/lecture/document.js';
import { addLectureCopies, arrangeLectureObjects, centerLectureLayout, duplicateLectureSlide } from '../assets/js/lecture/objects.js';
import { canEditLectureTable, editLectureTable } from '../assets/js/lecture/table.js';

const addLectureCopy = (lesson, slide, source, ...rest) => addLectureCopies(lesson, slide, [source], ...rest)[0];
const node = (tag, children = [], attrs = {}) => ({ tag, attrs, children });
const text = (...children) => node('div', [node('p', children)], { 'data-role': 'text' });
const box = (x, y, layer = 0) => ({ x, y, width: 100, height: 50, layer });
const lesson = () => ({ version: 1, lang: 'pt-BR', title: 'Aula', slides: [
  { id: 'slide-1', title: 'A', objects: [
    { id: 'texto-1', content: text('Veja ', node('a', ['a nota'], { href: '#nota' }), ' e ', node('a', ['o slide'], { href: '#slide-1' })), layout: box(10, 20) },
    { id: 'nota', content: text('Nota') },
  ] },
  { id: 'slide-2', title: 'B', objects: [] },
] });

test('Lecture objetos: a cópia tem ID próprio, não cobre outra e mantém só links com destino', () => {
  const data = lesson();
  const [source] = structuredClone(data.slides[0].objects);
  assert.equal(addLectureCopy(data, 'slide-1', source, 'texto-1'), 'texto-2');
  assert.equal(addLectureCopy(data, 'slide-1', source), 'texto-3');
  assert.deepEqual(data.slides[0].objects.map(({ id }) => id), ['texto-1', 'texto-2', 'nota', 'texto-3']);
  assert.deepEqual(data.slides[0].objects[3].layout, box(42, 52));
  addLectureCopy(data, 'slide-2', source);
  assert.deepEqual(data.slides[1].objects[0].layout, box(10, 20));
  validateLecture(data);
  const other = { ...lesson(), slides: [{ id: 'inicio', title: 'C', objects: [] }] };
  addLectureCopy(other, 'inicio', source);
  assert.deepEqual(other.slides[0].objects[0].content.children[0].children, ['Veja ', 'a nota', ' e ', 'o slide']);
  validateLecture(other);
});

test('Lecture objetos: o slide duplicado aponta para as próprias cópias', () => {
  const data = lesson();
  assert.equal(duplicateLectureSlide(data, 'slide-1'), 'slide-3');
  assert.deepEqual(data.slides.map(({ id }) => id), ['slide-1', 'slide-3', 'slide-2']);
  const [first, note] = data.slides[1].objects;
  assert.deepEqual([first.content.children[0].children[1].attrs.href, first.content.children[0].children[3].attrs.href], [`#${note.id}`, '#slide-3']);
  assert.equal(data.slides[0].objects[0].content.children[0].children[1].attrs.href, '#nota');
  validateLecture(data);
});

test('Lecture objetos: ordem em profundidade com e sem layout', () => {
  const object = (id, layer) => ({ id, ...(layer === undefined ? {} : { layout: box(0, 0, layer) }) });
  const objects = [object('a'), object('b', 0), object('c', 2), object('d', 0)];
  const painted = changes => objects.map(({ id, layout }, index) => ({ id, index, layer: changes?.get(id) ?? layout?.layer ?? 0 }))
    .sort((x, y) => x.layer - y.layer || x.index - y.index).map(({ id }) => id).join('');
  assert.equal(painted(), 'abdc');
  for (const [id, where, expected] of [['a', 'front', 'bdca'], ['a', 'forward', 'badc'], ['c', 'back', 'cabd'], ['d', 'backward', 'adbc'], ['b', 'front', 'adcb'], ['d', 'back', 'dabc']]) {
    assert.equal(painted(arrangeLectureObjects(objects, id, where)), expected, `${id} ${where}`);
  }
  assert.equal(arrangeLectureObjects(objects, 'c', 'front'), null);
  assert.equal(arrangeLectureObjects(objects, 'a', 'backward'), null);
  // One step passes the nearest object that it touches.
  assert.equal(painted(arrangeLectureObjects(objects, 'a', 'forward', id => id === 'd')), 'bdac');
  assert.deepEqual(centerLectureLayout({ ...box(3, 4), rotation: 30 }, { x: -43, y: -96, width: 960, height: 540 }, 'x'), { ...box(387, 4), rotation: 30 });
});

test('Lecture tabela: linhas e colunas novas seguem o cabeçalho e a última não é excluída', () => {
  const table = node('table', [node('caption', ['T']), node('thead', [node('tr', [node('th', ['A'], { scope: 'col' }), node('th', ['B'], { scope: 'col' })])]),
    node('tbody', [node('tr', [node('th', ['1'], { scope: 'row' }), node('td', ['2'])])])]);
  const text = () => table.children.slice(1).map(({ children }) => children.map(row => row.children.map(cell => `${cell.tag}${cell.children.join('')}`).join(' ')).join('/')).join('|');
  assert.equal(canEditLectureTable(table, [1, 0, 0], 'row-above'), false);
  assert.deepEqual(editLectureTable(table, [1, 0, 1], 'row-below'), [2, 0, 1]);
  assert.equal(text(), 'thA thB|th td/th1 td2');
  assert.deepEqual(editLectureTable(table, [2, 1, 0], 'column-right'), [2, 1, 1]);
  assert.equal(text(), 'thA th thB|th td td/th1 td td2');
  assert.deepEqual(table.children[1].children[0].children[1].attrs, { scope: 'col' });
  assert.deepEqual(editLectureTable(table, [2, 1, 1], 'column-delete'), [2, 1, 1]);
  assert.deepEqual(editLectureTable(table, [2, 0, 1], 'row-delete'), [2, 0, 1]);
  assert.deepEqual(editLectureTable(table, [1, 0, 0], 'row-delete'), [1, 0, 0]);
  assert.equal(text(), 'th1 td2');
  assert.equal(canEditLectureTable(table, [1, 0, 0], 'row-delete'), false);
  editLectureTable(table, [1, 0, 0], 'column-delete');
  assert.equal(canEditLectureTable(table, [1, 0, 0], 'column-delete'), false);
  assert.equal(text(), 'td2');
});

test('Lecture objetos: duplicar termina também com posição fora da precisão dos números', () => {
  const data = lesson();
  const [source] = data.slides[0].objects;
  source.layout = box(1e18, 1e18);
  validateLecture(data);
  const id = addLectureCopy(data, 'slide-1', source);
  assert.deepEqual(data.slides[0].objects.find(object => object.id === id).layout, box(0, 0));
  assert.deepEqual(source.layout, box(1e18, 1e18));
  validateLecture(data);
});
