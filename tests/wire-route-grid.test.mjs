import test from 'node:test';
import assert from 'node:assert/strict';
import {routeOrthogonal} from '../assets/js/editor/view/wire-route.js';

test('routeOrthogonal: every vertex is on the grid even when an obstacle edge is between grid lines', () => {
  // body whose edges (389, 411 / 139, 161) are not multiples of 10: the lanes around it must still be
  const obstacles = [{x: 389, y: 139, width: 22, height: 22}];
  for (const [start, end] of [[{x: 390, y: 210}, {x: 330, y: 110}], [{x: 390, y: 100}, {x: 410, y: 200}], [{x: 300, y: 150}, {x: 500, y: 150}]]) {
    const r = routeOrthogonal(start, end, {obstacles, grid: 10});
    for (const p of r.points) assert.ok(p.x % 10 === 0 && p.y % 10 === 0, JSON.stringify(r.points));
  }
});
