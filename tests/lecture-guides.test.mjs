import assert from 'node:assert/strict';
import { test } from 'node:test';
import { serializeLecture, validateLecture } from '../assets/js/lecture/document.js';
import { createLectureEditor } from '../assets/js/lecture/editor-state.js';
import {
  clearLectureGuides, freeLectureGuide, lectureGuidesOf, lectureRulerMarks, placeLectureGuide, readLectureGuides, removeLectureGuide, writeLectureGuide,
} from '../assets/js/lecture/guides.js';
import { joinLectureNotes, lectureNote, readLectureNote, writeLectureNote } from '../assets/js/lecture/notes.js';
import { duplicateLectureSlide } from '../assets/js/lecture/objects.js';
import { buildLecturePage } from '../assets/js/lecture/page.js';
import { alignLectureResize, LECTURE_IMAGE_FRAME, lectureBounds } from '../assets/js/lecture/placement.js';

const node = (tag, children = [], attrs = {}) => ({ tag, attrs, children });
const box = (...children) => node('div', [node('p', children)], { 'data-role': 'text' });
const aside = (...children) => node('aside', children, { 'data-role': 'speaker-note' });
const lesson = (...objects) => ({ version: 1, lang: 'pt-BR', title: 'Aula', slides: [{ id: 'slide-1', title: 'Um', objects }, { id: 'slide-2', title: 'Dois', objects: [] }] });

test('Guias: criar, mover, juntar, remover e gravar na aula', () => {
  const data = lesson();
  placeLectureGuide(data, 'y', 270);
  placeLectureGuide(data, 'x', 700);
  placeLectureGuide(data, 'x', 120.5);
  assert.equal(JSON.stringify(data.guides), '{"x":[120.5,700],"y":[270]}');
  const html = serializeLecture(data);
  assert.match(html, /<main data-eevl-lecture-version="1" lang="pt-BR" data-guides-x="120\.5 700" data-guides-y="270">/);
  placeLectureGuide(data, 'x', 480, 700);
  assert.deepEqual(lectureGuidesOf(data).x, [120.5, 480]);
  placeLectureGuide(data, 'x', 480, 120.5);
  assert.deepEqual(data.guides.x, [480]);
  placeLectureGuide(data, 'x', 2000);
  assert.deepEqual(data.guides.x, [480, 960]);
  removeLectureGuide(data, 'y', 270);
  assert.ok(!Object.hasOwn(data.guides, 'y'));
  clearLectureGuides(data);
  assert.ok(!Object.hasOwn(data, 'guides'));
  assert.doesNotMatch(serializeLecture(data), /guides/);
  assert.deepEqual(lectureGuidesOf(data), { x: [], y: [] });
});

test('Guias: posições válidas no arquivo e no modelo', () => {
  assert.deepEqual(readLectureGuides(' 480 120\n120 ', 'x'), [120, 480]);
  for (const text of ['', '-1', '541', '1e2', '10,20', 'a']) assert.equal(readLectureGuides(text, 'y'), null, text);
  for (const guides of [{}, [], null, { x: [] }, { x: [2, 1] }, { x: [1, 1] }, { y: [541] }, { x: ['1'] }, { x: [NaN] }, { z: [1] }]) {
    assert.throws(() => validateLecture({ ...lesson(), guides }), { code: 'invalid-guide' }, JSON.stringify(guides));
  }
});

test('Guias: a nova guia começa no centro e não cobre outra', () => {
  const data = lesson();
  const made = [];
  for (let count = 0; count < 4; count++) {
    made.push(freeLectureGuide(data, 'x'));
    placeLectureGuide(data, 'x', made.at(-1));
  }
  assert.deepEqual(made, [480, 520, 440, 560]);
  assert.equal(freeLectureGuide(data, 'y'), 270);
});

test('Réguas: marcas a partir do zero, com números legíveis em qualquer escala', () => {
  for (const scale of [.3, .5, .85, 1]) {
    const marks = lectureRulerMarks(960, scale);
    const numbers = marks.filter(({ text }) => text);
    assert.deepEqual(numbers[0], { at: 0, size: 2, text: '0' });
    for (let index = 1; index < marks.length; index++) assert.ok((marks[index].at - marks[index - 1].at) * scale >= 5);
    for (let index = 1; index < numbers.length; index++) assert.ok((numbers[index].at - numbers[index - 1].at) * scale >= 40);
    assert.ok((960 - numbers.at(-1).at) * scale >= 24);
  }
  assert.deepEqual(lectureRulerMarks(960, 1).slice(0, 6).map(({ size }) => size), [2, 0, 0, 0, 0, 2]);
});

test('Encaixe ao redimensionar: só o lado que se move vai à guia', () => {
  const layout = { x: 100, y: 100, width: 200, height: 100, layer: 0 };
  const guides = { x: [303, 98.5], y: [205.25] };
  const right = alignLectureResize(layout, 'se', 1, 2, guides, 6, { grid: 4 });
  assert.deepEqual(right.layout, { ...layout, width: 203, height: 105.25 });
  assert.deepEqual([right.x.at, right.y.at], [303, 205.25]);
  // The left side is near a guide too, but it does not move. Without a guide the grid applies.
  const free = alignLectureResize(layout, 'se', 30, 41, guides, 6, { grid: 4 });
  assert.deepEqual([free.layout.width, free.layout.height, free.x, free.y], [232, 140, null, null]);
  assert.deepEqual(alignLectureResize(layout, 'w', 1, 50, guides, 6, { grid: 4 }).layout, { ...layout, x: 98.5, width: 201.5 });
  // Turned by a right angle, the handle of the right side moves the lower one.
  const turned = alignLectureResize({ ...layout, rotation: 90 }, 'e', 0, 3, { x: [], y: [255] }, 6, { grid: 4 });
  assert.equal(lectureBounds(turned.layout).y + lectureBounds(turned.layout).height, 255);
  assert.equal(lectureBounds(turned.layout).y, 50);
  assert.equal(alignLectureResize({ ...layout, rotation: 30 }, 'e', 1, 0, guides, 600, { grid: 4 }).x, null);
  // The smallest size does not reach the guide, and then no line is shown.
  assert.equal(alignLectureResize(layout, 'e', -190, 0, { x: [112], y: [] }, 6).x, null);
});

test('Encaixe ao redimensionar: a proporção é mantida', () => {
  const layout = { x: 100, y: 100, width: 220, height: 110, layer: 0 };
  const options = { keep: true, frame: LECTURE_IMAGE_FRAME, grid: 4 };
  for (const [guides, axis, side] of [[{ x: [363], y: [] }, 'x', 'width'], [{ x: [], y: [231] }, 'y', 'height']]) {
    const next = alignLectureResize(layout, 'se', 42, 20, guides, 6, options);
    assert.equal(next.layout[axis] + next.layout[side], guides[axis][0]);
    assert.ok(Math.abs((next.layout.width - 20) / (next.layout.height - 10) - 2) < .001);
  }
  // Both sides near a guide: the nearest one is followed.
  const both = alignLectureResize(layout, 'se', 40, 20, { x: [365], y: [231] }, 6, options);
  assert.deepEqual([both.x, both.y.at, both.layout.height], [null, 231, 131]);
});

test('Anotações: escrever, limpar e duplicar o slide, sem número novo no slide', () => {
  const data = lesson({ id: 'texto', content: box('Texto') });
  writeLectureNote(data, 'slide-1', 'Lembrar do **capacitor**\n- item com $x$');
  const note = lectureNote(data.slides[0]);
  assert.deepEqual([note.id, note.content.children.map(({ tag }) => tag)], ['nota-1', ['p', 'ul']]);
  assert.deepEqual(readLectureNote(data.slides[0]), { text: 'Lembrar do **capacitor**\n- item com $x$', faithful: true });
  assert.match(serializeLecture(data), /<aside data-role="speaker-note" id="nota-1" hidden>/);
  const copy = duplicateLectureSlide(data, 'slide-1');
  const copied = data.slides.find(({ id }) => id === copy);
  assert.deepEqual(readLectureNote(copied), readLectureNote(data.slides[0]));
  assert.notEqual(lectureNote(copied).id, note.id);
  writeLectureNote(data, copy, ' \n');
  assert.equal(lectureNote(copied), undefined);
  assert.equal(readLectureNote(copied).text, '');
  assert.ok(lectureNote(data.slides[0]));
  validateLecture(data);
});

test('Anotações: uma edição contínua é um passo do histórico', () => {
  const editor = createLectureEditor(lesson());
  for (const text of ['a', 'ab', 'abc']) editor.change(draft => writeLectureNote(draft, 'slide-1', text), 'notes:slide-1');
  editor.undo();
  assert.equal(lectureNote(editor.model.slides[0]), undefined);
  assert.equal(editor.canUndo, false);
  editor.redo();
  assert.equal(readLectureNote(editor.model.slides[0]).text, 'abc');
});

test('Anotações: várias notas de um arquivo viram uma, com os links para ela', () => {
  const data = lesson(
    { id: 'n1', content: aside(node('p', ['Primeira'])), layout: { x: 0, y: 0, width: 100, height: 50, layer: 0 } },
    { id: 'texto', content: box(node('a', ['nota'], { href: '#n2' }), node('a', [], { 'data-ref': 'n2' })) },
    { id: 'n2', content: aside(node('p', ['Segunda'])) },
  );
  joinLectureNotes(data);
  assert.deepEqual(data.slides[0].objects.map(({ id }) => id), ['n1', 'texto']);
  assert.ok(!Object.hasOwn(data.slides[0].objects[0], 'layout'));
  assert.equal(readLectureNote(data.slides[0]).text, 'Primeira\nSegunda');
  validateLecture(data);
  // The target of a link stays, empty.
  writeLectureNote(data, 'slide-1', '');
  validateLecture(data);
  assert.equal(readLectureNote(data.slides[0]).text, '');
});

test('Anotações: uma estrutura sem marca correspondente não é trocada em silêncio', () => {
  const data = lesson({ id: 'nota', content: aside(node('ul', [node('li', [node('p', ['- um *literal*']), node('p', ['dois'])])])) });
  const { text, faithful } = readLectureNote(data.slides[0]);
  assert.equal(faithful, false);
  assert.equal(text.split('\n').length, 2);
  writeLectureNote(data, 'slide-1', text);
  assert.equal(readLectureNote(data.slides[0]).faithful, true);
  assert.match(serializeLecture(data), /- um \*literal\*/);
});

test('Guias e anotações não têm regra nem elemento na página do aluno', () => {
  const data = lesson({ id: 'texto', content: box('Texto') });
  const plain = buildLecturePage(data);
  placeLectureGuide(data, 'x', 480);
  writeLectureNote(data, 'slide-1', 'Segredo');
  const page = buildLecturePage(data);
  assert.equal(page.replace(' data-guides-x="480"', '').replace(/\n *<aside[\s\S]*?<\/aside>/, ''), plain);
});

test('Guias: posição muito pequena é gravada em decimal e a aula volta a abrir', () => {
  assert.equal(writeLectureGuide(1e-7), '0.0000001');
  assert.equal(writeLectureGuide(1.5e-7), '0.00000015');
  assert.equal(writeLectureGuide(120.5), '120.5');
  assert.equal(writeLectureGuide(480), '480');
  const data = lesson({ id: 'texto', content: box('Texto') });
  data.guides = { x: [1e-7, 120.5] };
  const written = serializeLecture(data);
  assert.match(written, / data-guides-x="0\.0000001 120\.5"/);
  assert.deepEqual(readLectureGuides('0.0000001 120.5', 'x'), [1e-7, 120.5]);
});
