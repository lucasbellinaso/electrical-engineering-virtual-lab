import assert from 'node:assert/strict';
import { test } from 'node:test';
import { lectureRecropLayout, readLectureCrop } from '../assets/js/lecture/crop.js';
import { serializeLecture, validateLecture } from '../assets/js/lecture/document.js';
import {
  alignLectureBox, LECTURE_IMAGE_FRAME, LECTURE_RESIZE_HANDLES, lectureBounds, lectureCenter, lectureGuides, resizeLectureLayout,
  rotateLecturePoint, turnLectureLayout,
} from '../assets/js/lecture/placement.js';

const box = { x: 100, y: 60, width: 200, height: 100, layer: 2 };
// Place on the slide of a side or corner: -1, 0 or 1 in each axis of the object.
const spot = (layout, sx, sy) => {
  const center = lectureCenter(layout);
  const from = rotateLecturePoint({ x: sx * layout.width / 2, y: sy * layout.height / 2 }, layout.rotation ?? 0);
  return { x: center.x + from.x, y: center.y + from.y };
};
const sides = handle => [handle.includes('e') ? 1 : handle.includes('w') ? -1 : 0, handle.includes('s') ? 1 : handle.includes('n') ? -1 : 0];

test('Lecture: redimensionar mantém o lado oposto no lugar, também em objeto girado', () => {
  for (const rotation of [0, 30, 90, 200.5]) for (const handle of LECTURE_RESIZE_HANDLES) for (const keep of [false, true]) {
    const start = turnLectureLayout(box, rotation);
    const [sx, sy] = sides(handle);
    for (const [dx, dy] of [[37, 21], [-50, 12], [900, -900]]) {
      const next = resizeLectureLayout(start, handle, dx, dy, { keep });
      const [fixed, after] = [spot(start, -sx, -sy), spot(next, -sx, -sy)];
      assert.ok(Math.hypot(fixed.x - after.x, fixed.y - after.y) < .03, `${handle} a ${rotation}°`);
      assert.ok(next.width >= 40 && next.height >= 32);
      assert.equal(next.rotation, start.rotation);
      if (!sx) assert.equal(next.width, 200);
      if (!sy) assert.equal(next.height, 100);
      if (keep && sx && sy) assert.ok(Math.abs(next.width / next.height - 2) < .01);
    }
  }
  assert.deepEqual(resizeLectureLayout(box, 'se', 41, 19, { grid: 4 }), { ...box, width: 240, height: 120 });
  // The pointer moves along the turned side.
  assert.equal(resizeLectureLayout({ ...box, rotation: 90 }, 'e', 0, 40).width, 240);
});

test('Lecture: canto de imagem preserva a proporção da imagem, sem a moldura', () => {
  const image = { ...box, width: 220, height: 110 };
  for (const [dx, dy] of [[12, 0], [0, 12]]) {
    const next = resizeLectureLayout(image, 'se', dx, dy, { keep: true, single: true, frame: LECTURE_IMAGE_FRAME });
    assert.ok(Math.abs((next.width - 20) / (next.height - 10) - 2) < .01);
    assert.equal(dx ? next.width : next.height, dx ? 232 : 122);
  }
});

test('Lecture: rotação de 0 a 360, sem campo quando é zero, e caixa em volta', () => {
  assert.deepEqual([-15, 720, 359.999, 45.126].map(value => turnLectureLayout(box, value).rotation), [345, undefined, undefined, 45.13]);
  assert.ok(!Object.hasOwn(turnLectureLayout({ ...box, rotation: 30 }, 0), 'rotation'));
  assert.deepEqual(lectureBounds(box), { x: 100, y: 60, width: 200, height: 100 });
  assert.deepEqual(lectureBounds({ ...box, rotation: 90 }), { x: 150, y: 10, width: 100, height: 200 });
});

test('Lecture: guias pelo lado ou centro mais próximo', () => {
  const guides = lectureGuides([{ x: 300, y: 0, width: 100, height: 50 }]);
  assert.deepEqual(guides.x, [300, 350, 400]);
  assert.deepEqual(alignLectureBox({ x: 97, y: 200, width: 200, height: 40 }, guides, 6), { x: { shift: 3, at: 300 }, y: null });
  assert.equal(alignLectureBox({ x: 90, y: 200, width: 200, height: 40 }, guides, 6).x, null);
});

test('Lecture: rotação opcional no arquivo, sem mudar aulas antigas', () => {
  const lesson = (layout, content = { tag: 'div', attrs: { 'data-role': 'text' }, children: [{ tag: 'p', attrs: {}, children: ['Texto'] }] }) => ({
    version: 1, lang: 'pt-BR', title: 'Aula', slides: [{ id: 'slide-1', title: 'Slide', objects: [{ id: 'texto', content, layout }] }],
  });
  assert.match(serializeLecture(lesson({ ...box, rotation: 12.5 })), /data-layout-rotation="12.5"/);
  for (const layout of [box, { ...box, rotation: 0 }]) assert.doesNotMatch(serializeLecture(lesson(layout)), /rotation/);
  assert.throws(() => validateLecture(lesson({ ...box, rotation: '30' })), { code: 'invalid-layout' });
  const shape = name => ({ tag: 'div', attrs: { 'data-shape': name }, children: [] });
  assert.ok(validateLecture(lesson({ ...box, rotation: 30 }, shape('box'))));
  assert.throws(() => validateLecture(lesson({ ...box, rotation: 30 }, shape('arrow'))), { code: 'invalid-layout' });
});

test('Lecture: o recorte de uma imagem girada fica no lugar', () => {
  const size = { width: 400, height: 200 };
  const [whole, part] = [readLectureCrop({}), readLectureCrop({ 'data-crop': '0 0 50 100' })];
  const layout = { x: 100, y: 60, width: 420, height: 210, layer: 0, rotation: 90 };
  const cropped = lectureRecropLayout(layout, whole, part, size);
  assert.equal(cropped.rotation, 90);
  // Turned by 90 degrees, the left half is the upper one.
  assert.deepEqual(lectureCenter(cropped), { x: 310, y: 65 });
  assert.deepEqual(lectureRecropLayout(cropped, part, whole, size), layout);
});
