import test from 'node:test';
import assert from 'node:assert/strict';
import { addLectureSlides, duplicateLectureSlides, moveLectureSlides } from '../assets/js/lecture/objects.js';
import { LECTURE_VERSION, validateLecture } from '../assets/js/lecture/document.js';

const box = (id, ...children) => ({ id, content: { tag: 'div', attrs: { 'data-role': 'text' }, children: [{ tag: 'p', attrs: {}, children }] } });
const link = id => ({ tag: 'a', attrs: { href: `#${id}` }, children: ['ver'] });
function lesson() {
  const model = { version: LECTURE_VERSION, lang: 'pt-BR', title: 'Aula', slides: ['a', 'b', 'c', 'd'].map(id => ({ id, title: id.toUpperCase(), objects: [] })) };
  model.slides[1].objects = [box('texto-1', link('c'))];
  model.slides[2].objects = [box('texto-2', link('texto-1'))];
  model.slides[1].section = { id: 'secao-1', title: 'Parte' };
  return validateLecture(model);
}
const order = model => model.slides.map(({ id }) => id);

test('several slides move together and keep their order', () => {
  for (const [ids, index, expected] of [[['b', 'c'], 0, 'bcad'], [['a', 'b'], 4, 'cdab'], [['a', 'c'], 3, 'bacd'], [['b'], 2, 'abcd']]) {
    const model = lesson();
    moveLectureSlides(model, ids, index);
    assert.equal(order(model).join(''), expected, `${ids} to ${index}`);
  }
});

test('copies of several slides stay together, and their links point to each other', () => {
  const model = lesson();
  const added = duplicateLectureSlides(model, ['c', 'b']);
  validateLecture(model);
  assert.deepEqual(order(model), ['a', 'b', 'c', ...added, 'd']);
  const [first, second] = [model.slides[3], model.slides[4]];
  assert.equal(first.section, undefined);
  assert.equal(first.objects[0].content.children[0].children[0].attrs.href, `#${second.id}`);
  assert.equal(second.objects[0].content.children[0].children[0].attrs.href, `#${first.objects[0].id}`);
});

test('cut slides keep their ids, their links and their section', () => {
  const model = lesson();
  const cut = structuredClone(model.slides.slice(1, 3));
  model.slides.splice(1, 2);
  assert.deepEqual(addLectureSlides(model, cut, 2), ['b', 'c']);
  validateLecture(model);
  assert.equal(model.slides[2].section.id, 'secao-1');
  assert.equal(model.slides[2].objects[0].id, 'texto-1');
});

test('slides of another lesson bring their background image and leave behind links to what is not there', () => {
  const model = lesson();
  const src = 'data:image/png;base64,AAAA';
  const slide = { id: 'b', title: 'Outra', theme: { image: 'fundo-9' }, objects: [box('texto-1', link('c'))] };
  const [id] = addLectureSlides(model, [slide], 4, { foreign: true, images: [{ id: 'fundo-9', src }] });
  validateLecture(model);
  assert.notEqual(id, 'b');
  const added = model.slides[4];
  assert.equal(model.images.find(image => image.id === added.theme.image).src, src);
  assert.deepEqual(added.objects[0].content.children[0].children, ['ver']);
});
