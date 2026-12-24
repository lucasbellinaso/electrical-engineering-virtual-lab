import assert from 'node:assert/strict';
import { test } from 'node:test';
import { alignLectureBoxes } from '../assets/js/lecture/group.js';

const item = (id, x, y, width = 10, height = 10, unit = id) => ({ id, unit, box: { x, y, width, height } });
const moved = (items, where) => Object.fromEntries(Array.from(alignLectureBoxes(items, where), ([id, { x, y }]) => [id, [x, y]]));

test('Lecture: alinhar pela caixa da seleção, com o grupo inteiro junto', () => {
  const items = [item('a', 0, 0, 20, 10), item('b', 50, 30, 10, 30)];
  assert.deepEqual(moved(items, 'left'), { a: [0, 0], b: [-50, 0] });
  assert.deepEqual(moved(items, 'center'), { a: [20, 0], b: [-25, 0] });
  assert.deepEqual(moved(items, 'bottom'), { a: [0, 50], b: [0, 0] });
  const grouped = [item('a', 10, 0, 10, 10, 'g'), item('b', 30, 0, 10, 10, 'g'), item('c', 100, 0)];
  assert.deepEqual(moved(grouped, 'right'), { a: [70, 0], b: [70, 0], c: [0, 0] });
  assert.deepEqual(moved(grouped.slice(0, 2), 'left'), {}, 'um grupo sozinho não tem com o que se alinhar');
});

test('Lecture: distribuir deixa o mesmo espaço entre três ou mais', () => {
  const items = [item('c', 90, 0), item('a', 0, 0), item('b', 20, 0, 30)];
  assert.deepEqual(moved(items, 'distribute-x'), { c: [0, 0], a: [0, 0], b: [15, 0] });
  assert.deepEqual(moved(items.slice(0, 2), 'distribute-x'), {});
});
