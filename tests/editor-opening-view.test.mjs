import test from 'node:test';
import assert from 'node:assert/strict';
import {fitBox, openingBox} from '../assets/js/editor/view/geometry.js';

const buck = {x: 60, y: 180, w: 960, h: 638};
test('portrait opening keeps labels readable and full fit still shows the entire schematic', () => {
  const initial = openingBox(buck, 390, 634);
  assert.ok(390 / initial.w >= 0.9);
  assert.equal(initial.x + initial.w / 2, 540);
  assert.equal(initial.y + initial.h / 2, 499);
  assert.equal(fitBox(buck, 390, 634, 40, 360).w, 1040);
});

test('compact divider, desktop, landscape and empty drawings retain full fit', () => {
  for (const [box, w, h] of [[{x: 0, y: 0, w: 230, h: 312}, 390, 653],
    [buck, 800, 920], [buck, 510, 310], [null, 390, 634]]) {
    assert.deepEqual(openingBox(box, w, h), fitBox(box, w, h, 40, 360));
  }
});

test('a sparse opening centers a nearby component instead of empty space', () => {
  const initial = openingBox(buck, 390, 634, [{x: 60, y: 200, w: 60, h: 40}]);
  assert.equal(initial.x + initial.w / 2, 90);
  assert.equal(initial.y + initial.h / 2, 220);
});
