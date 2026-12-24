import assert from 'node:assert/strict';
import test from 'node:test';
import { lectureAnchors, settleLectureConnections } from '../assets/js/lecture/connect.js';
import { blankLecture } from '../assets/js/lecture/editor-state.js';
import { validateLecture } from '../assets/js/lecture/document.js';
import { duplicateLectureSlides, addLectureCopies } from '../assets/js/lecture/objects.js';
import { lectureLineEnds } from '../assets/js/lecture/shape.js';

const box = (id, x, y) => ({ id, layout: { x, y, width: 100, height: 60, layer: 0 }, content: { tag: 'div', attrs: { 'data-shape': 'box' }, children: [] } });
function lesson() {
  const document = blankLecture('pt-BR', 'Aula', 'Início');
  document.slides[0].objects = [box('forma-1', 0, 0), box('forma-2', 300, 200),
    { id: 'seta-1', layout: { x: 100, y: 30, width: 200, height: 200, layer: 1 }, content: { tag: 'div', attrs: { 'data-shape': 'arrow', 'data-direction': 'right-down', 'data-from': 'forma-1 right', 'data-to': 'forma-2 left' }, children: [] } }];
  return document;
}
const line = document => document.slides[0].objects.find(({ id }) => id === 'seta-1');
const ends = document => lectureLineEnds(line(document).layout, line(document).content.attrs['data-direction']);
const change = operation => { const before = lesson(); const after = structuredClone(before); operation(after.slides[0].objects); settleLectureConnections(after, before); validateLecture(after); return after; };

test('anchors turn with the object', () => {
  assert.deepEqual(lectureAnchors({ x: 0, y: 0, width: 100, height: 60, rotation: 90 }).right, { x: 50, y: 80 });
});

test('the arrow follows what it holds, in any direction', () => {
  const moved = change(([first]) => { first.layout.x = 600; first.layout.y = 400; });
  assert.deepEqual(ends(moved), [{ x: 700, y: 430 }, { x: 300, y: 230 }]);
  assert.equal(line(moved).content.attrs['data-direction'], 'left-up');
});

test('an end that is moved away, or whose object is gone, lets go', () => {
  const dragged = change(objects => { objects[2].layout.y = 100; });
  assert.ok(!('data-from' in line(dragged).content.attrs) && !('data-to' in line(dragged).content.attrs));
  const alone = change(objects => { objects.splice(0, 1); });
  assert.ok(!('data-from' in line(alone).content.attrs));
  assert.equal(line(alone).content.attrs['data-to'], 'forma-2 left');
  const together = change(objects => { for (const object of objects) { object.layout.x += 40; } });
  assert.equal(line(together).content.attrs['data-from'], 'forma-1 right');
});

test('copies hold on to the copies, and the file keeps the links', () => {
  const document = lesson();
  const [slide] = duplicateLectureSlides(document, [document.slides[0].id]);
  const copy = document.slides.find(({ id }) => id === slide);
  assert.equal(copy.objects[2].content.attrs['data-from'], `${copy.objects[0].id} right`);
  const ids = addLectureCopies(document, document.slides[0].id, document.slides[0].objects);
  const added = document.slides[0].objects.find(({ id }) => id === ids[2]);
  assert.equal(added.content.attrs['data-to'], `${ids[1]} left`);
  validateLecture(document);
  document.slides[0].objects[0].content.attrs['data-from'] = 'forma-2 top';
  assert.throws(() => validateLecture(document), /linhas e setas/);
});

test('an arrow from another lesson does not hold on to what only has the same id', () => {
  const target = lesson();
  const arrow = structuredClone(target.slides[0].objects[2]);
  const [id] = addLectureCopies(target, target.slides[0].id, [arrow], null, { foreign: true });
  const added = target.slides[0].objects.find(object => object.id === id);
  assert.ok(!('data-from' in added.content.attrs) && !('data-to' in added.content.attrs));
  const all = addLectureCopies(target, target.slides[0].id, lesson().slides[0].objects, null, { foreign: true });
  assert.equal(target.slides[0].objects.find(object => object.id === all[2]).content.attrs['data-from'], `${all[0]} right`);
});
