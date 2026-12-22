import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  addLectureCropPoint, changeLectureCropShape, lectureCropAttributes, lectureCropProblem, lectureRecropLayout, moveLectureCrop,
  readLectureCrop, removeLectureCropPoint,
} from '../assets/js/lecture/crop.js';
import { serializeLecture, validateLecture } from '../assets/js/lecture/document.js';
import { blankLecture } from '../assets/js/lecture/editor-state.js';

const lesson = attrs => {
  const data = blankLecture('pt-BR', 'Aula', 'Início');
  data.slides[0].objects.push({ id: 'foto', content: { tag: 'img', attrs: { alt: '', src: 'foto.png', ...attrs }, children: [] } });
  return data;
};

test('Lecture L4c: recorte em atributos, com a imagem original intacta', () => {
  const html = serializeLecture(lesson({ 'data-crop': '10 20 50 40.5', 'data-crop-shape': 'ellipse' }));
  assert.match(html, /<img alt="" data-crop="10 20 50 40.5" data-crop-shape="ellipse" id="foto" src="foto.png">/);
});

test('Lecture L4c: recusa áreas, formatos e pontos inválidos', () => {
  for (const [attrs, name] of [
    [{ 'data-crop': '0 0 50' }, 'data-crop'], [{ 'data-crop': '60 0 50 50' }, 'data-crop'], [{ 'data-crop': '-1 0 50 50' }, 'data-crop'],
    [{ 'data-crop': '0 0 0 50' }, 'data-crop'], [{ 'data-crop': '0 0 1e1 50' }, 'data-crop'], [{ 'data-crop-shape': 'box' }, 'data-crop'],
    [{ 'data-crop': '0 0 50 50', 'data-crop-shape': 'url(#a)' }, 'data-crop-shape'],
    [{ 'data-crop': '0 0 50 50', 'data-crop-shape': 'polygon' }, 'data-crop-points'],
    [{ 'data-crop': '0 0 50 50', 'data-crop-points': '0 0, 1 1, 2 0' }, 'data-crop-points'],
    [{ 'data-crop': '0 0 50 50', 'data-crop-shape': 'polygon', 'data-crop-points': '0 0, 100 0' }, 'data-crop-points'],
    [{ 'data-crop': '0 0 50 50', 'data-crop-shape': 'polygon', 'data-crop-points': '0 0, 100 0, 0 101' }, 'data-crop-points'],
  ]) {
    assert.equal(lectureCropProblem(attrs)?.name, name, JSON.stringify(attrs));
    assert.throws(() => validateLecture(lesson(attrs)), { code: 'invalid-crop' });
  }
  assert.equal(lectureCropProblem({}), null);
});

test('Lecture L4c: leitura e escrita preservam o recorte', () => {
  for (const attrs of [
    {}, { 'data-crop': '10 20 50 40.5' }, { 'data-crop': '0 0 100 100', 'data-crop-shape': 'ellipse' },
    { 'data-crop': '20 10 40 50', 'data-crop-shape': 'polygon', 'data-crop-points': '0 0, 100 20, 50 100' },
  ]) assert.deepEqual(lectureCropAttributes(readLectureCrop(attrs)), attrs);
  assert.equal(lectureCropAttributes({ shape: 'polygon', points: [{ x: 1, y: 1 }, { x: 50, y: 1 }, { x: 90, y: 1 }] }), null);
});

test('Lecture L4c: alças respeitam os limites da imagem', () => {
  const start = readLectureCrop({ 'data-crop': '20 20 40 40' });
  const area = ({ x, y, width, height }) => [x, y, width, height];
  assert.deepEqual(area(moveLectureCrop(start, 'move', 100, -100)), [60, 0, 40, 40]);
  assert.deepEqual(area(moveLectureCrop(start, 'nw', -50, 10)), [0, 30, 60, 30]);
  assert.deepEqual(area(moveLectureCrop(start, 'se', 90, -90)), [20, 20, 80, 1]);
  let polygon = changeLectureCropShape(start, 'polygon');
  assert.deepEqual(polygon.points, [{ x: 20, y: 20 }, { x: 60, y: 20 }, { x: 60, y: 60 }, { x: 20, y: 60 }]);
  polygon = moveLectureCrop(polygon, 1, 80, -5);
  assert.deepEqual(polygon.points[1], { x: 100, y: 15 });
  assert.deepEqual(area(changeLectureCropShape(polygon, 'box')), [20, 15, 80, 45]);
  // The longest side depends on the pixels, not on the percentages.
  const added = addLectureCropPoint(changeLectureCropShape(start, 'polygon'), { width: 100, height: 900 });
  assert.deepEqual(added.points[2], { x: 60, y: 40 });
  assert.equal(removeLectureCropPoint(added, 2).points.length, 4);
  assert.equal(removeLectureCropPoint({ ...added, points: added.points.slice(0, 3) }, 0).points.length, 3);
});

test('Lecture L4c: novo recorte mantém escala e posição no slide, e desfaz sem desvio', () => {
  const size = { width: 400, height: 200 };
  const [whole, part] = [readLectureCrop({}), readLectureCrop({ 'data-crop': '25 50 50 50' })];
  const layout = { x: 100, y: 60, width: 420, height: 210, layer: 3 };
  const cropped = lectureRecropLayout(layout, whole, part, size);
  assert.deepEqual(cropped, { x: 200, y: 160, width: 220, height: 110, layer: 3 });
  assert.deepEqual(lectureRecropLayout(cropped, part, whole, size), layout);
});
