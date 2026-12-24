import assert from 'node:assert/strict';
import { test } from 'node:test';
import { LectureFormatError, serializeLecture, validateLecture } from '../assets/js/lecture/document.js';
import { isLectureReadingFirst, joinLectureNotes, lectureNote, placeLectureReading, readLectureNote, settleLectureReading, writeLectureNote } from '../assets/js/lecture/notes.js';
import { lectureNumbers } from '../assets/js/lecture/numbering.js';
import { addLectureCopies, duplicateLectureSlide } from '../assets/js/lecture/objects.js';
import { buildLecturePage } from '../assets/js/lecture/page.js';
import { lectureDrawings, lectureReadingOrder, lectureReadingSource } from '../assets/js/lecture/reading.js';
import { applyLectureLayout } from '../assets/js/lecture/slide-layout.js';

const node = (tag, children, attrs = {}) => ({ tag, attrs, children });
const box = (...children) => node('div', [node('p', children)], { 'data-role': 'text' });
const equation = id => node('code', ['x'], { 'data-math': 'display', id, 'data-number': '' });
const place = (x, y, width = 100, height = 40, layer = 0) => ({ x, y, width, height, layer });
const lesson = objects => ({ version: 1, lang: 'pt-BR', title: 'Aula', slides: [{ id: 'slide-1', title: 'Um', objects }] });
const reading = (id, ...children) => ({ id, show: 'reading', content: box(...children) });
const ids = slide => slide.objects.map(({ id }) => id);

test('Leitura: de cima para baixo e, lado a lado, da esquerda para a direita', () => {
  assert.deepEqual(lectureReadingOrder([place(0, 300), place(200, 10), place(0, 20)]), [2, 1, 0]);
  assert.deepEqual(lectureReadingOrder([place(0, 300), undefined, place(0, 20)]), [0, 1, 2], 'No fluxo vale a ordem do arquivo');
});

test('Leitura: a seta fica com o que ela toca, e o resto vira texto corrido', () => {
  const shape = (...box) => ({ ...place(...box), shape: true });
  const source = shape(0, 0, 100, 60), filter = shape(300, 0, 100, 60), arrow = shape(110, 22, 180, 16);
  const label = place(150, 0, 60, 20), text = place(500, 0, 300, 200);
  assert.deepEqual(lectureDrawings([text, source, arrow, filter, label]), [[1, 2, 3, 4]]);
  assert.deepEqual(lectureDrawings([text, label]), []);
  assert.deepEqual(lectureDrawings([source, shape(0, 300, 100, 60)]), [[0], [1]], 'Duas formas distantes são dois desenhos');
  const picture = { ...place(0, 0, 400, 300), picture: true };
  assert.deepEqual(lectureDrawings([picture, place(20, 20, 80, 30)]), [[0, 1]], 'Um rótulo sobre a imagem faz parte dela');
  assert.deepEqual(lectureDrawings([picture, place(390, 20, 200, 30)]), [], 'Só encostar na imagem não basta');
  assert.deepEqual(lectureDrawings([{ ...text, turned: true }, source]), [[0], [1]]);
  // A group with a shape stays whole. One with only texts goes on as text.
  assert.deepEqual(lectureDrawings([{ ...source, group: 'grupo-1' }, { ...shape(0, 300, 100, 60), group: 'grupo-1' }, { ...text, group: 'grupo-1' }]), [[0, 1, 2]]);
  assert.deepEqual(lectureDrawings([{ ...label, group: 'grupo-1' }, { ...text, group: 'grupo-1' }]), []);
  // What the reading hides does not make a drawing, but it is kept with the one that it touches.
  assert.deepEqual(lectureDrawings([text, { ...shape(480, 0, 60, 60), hidden: true }]), []);
  assert.deepEqual(lectureDrawings([{ ...shape(90, 50, 40, 40), hidden: true }, source]), [[0, 1]]);
});

test('Leitura: as funções embutidas no arquivo não usam nada de fora delas', () => {
  const embedded = new Function(`return ${lectureReadingSource()}`)();
  assert.deepEqual(embedded.order([place(0, 300), place(0, 20)]), [1, 0]);
  assert.deepEqual(embedded.drawings([{ ...place(0, 0), shape: true }]), [[0]]);
  assert.ok(buildLecturePage(lesson([{ id: 'texto-1', content: box('a') }])).includes(lectureReadingSource()));
});

test('Leitura: data-show no arquivo e validação', () => {
  const model = lesson([{ id: 'texto-1', content: box('Tópico'), show: 'slides', layout: place(0, 90) }, reading('leitura-1', 'Explicação')]);
  validateLecture(model);
  const html = serializeLecture(model);
  assert.match(html, /<div data-layout-height="40"[^>]* data-role="text" data-show="slides" id="texto-1">/);
  assert.match(html, /<div data-role="text" data-show="reading" id="leitura-1">/);
  const fails = object => assert.throws(() => validateLecture(lesson([{ id: 'x', content: box('a'), ...object }])), error => error instanceof LectureFormatError && error.code === 'invalid-show');
  fails({ show: 'print' });
  fails({ show: 'reading', layout: place(0, 0) });
  fails({ show: 'reading', content: node('pre', [node('code', ['a'])]) });
  fails({ show: 'slides', content: node('aside', [node('p', ['a'])], { 'data-role': 'speaker-note' }) });
});

test('Leitura: o texto entra na numeração, antes ou depois do conteúdo do slide', () => {
  const model = lesson([{ id: 'baixo', content: box(equation('eq-b')), layout: place(0, 300) }, { id: 'alto', content: box(equation('eq-a')), layout: place(0, 90) }, reading('leitura-1', equation('eq-l'))]);
  const numbers = () => ['eq-a', 'eq-b', 'eq-l'].map(id => lectureNumbers(model).targets.get(id).text);
  assert.deepEqual(numbers(), ['(1)', '(2)', '(3)'], 'O texto sem posição não desfaz a ordem visual');
  placeLectureReading(model.slides[0], true);
  assert.deepEqual(numbers(), ['(2)', '(3)', '(1)']);
  assert.equal(isLectureReadingFirst(model.slides[0]), true);
});

test('Leitura: um texto por slide, separado da anotação do apresentador', () => {
  const model = lesson([]);
  writeLectureNote(model, 'slide-1', 'Falar devagar');
  writeLectureNote(model, 'slide-1', 'Um **texto**\n- item', 'reading');
  validateLecture(model);
  assert.deepEqual([readLectureNote(model.slides[0]).text, readLectureNote(model.slides[0], 'reading').text], ['Falar devagar', 'Um **texto**\n- item']);
  // Written before anything was on the slide, it stays after what arrives.
  const before = structuredClone(model);
  model.slides[0].objects.push({ id: 'texto-1', content: box('a') });
  settleLectureReading(model, before);
  assert.deepEqual(ids(model.slides[0]), ['nota-1', 'texto-1', 'leitura-1']);
  writeLectureNote(model, 'slide-1', '', 'reading');
  assert.equal(lectureNote(model.slides[0], 'reading'), undefined);
  assert.equal(readLectureNote(model.slides[0]).text, 'Falar devagar');
  // A file written elsewhere can have several.
  model.slides[0].objects.push(reading('a', 'Primeiro'), reading('b', 'Segundo'), { id: 'c', content: box(node('a', ['ver'], { href: '#b' })) });
  joinLectureNotes(model);
  validateLecture(model);
  assert.equal(readLectureNote(model.slides[0], 'reading').text, 'Primeiro\nSegundo');
});

test('Leitura: a escolha acompanha a cópia, e o texto não ocupa uma área do layout', () => {
  const model = lesson([{ id: 'texto-1', content: box('a'), show: 'slides' }, reading('leitura-1', 'b')]);
  const [copy] = addLectureCopies(model, 'slide-1', [model.slides[0].objects[0]]);
  assert.equal(model.slides[0].objects.find(({ id }) => id === copy).show, 'slides');
  applyLectureLayout(model, 'slide-1', 'title-content');
  validateLecture(model);
  assert.deepEqual(lectureNote(model.slides[0], 'reading'), reading('leitura-1', 'b'));
  duplicateLectureSlide(model, 'slide-1');
  validateLecture(model);
  assert.equal(readLectureNote(model.slides[1], 'reading').text, 'b');
});
