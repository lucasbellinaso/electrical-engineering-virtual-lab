import test from 'node:test';
import assert from 'node:assert/strict';
import { detourPath, pathBlocked } from '../assets/js/editor/view/wire-route.js';

const body = { x: 40, y: 40, width: 40, height: 40 };
test('fio que atravessa o corpo de um componente contorna e volta à rota original', () => {
  const pts = [{ x: 0, y: 60 }, { x: 120, y: 60 }];
  assert.ok(pathBlocked(pts, [body]));
  const out = detourPath(pts, [body]);
  assert.ok(out && !pathBlocked(out, [body]));
  assert.deepEqual(out[0], pts[0]); assert.deepEqual(out[out.length - 1], pts[1]);
  assert.ok(out.every((p) => p.x % 10 === 0 && p.y % 10 === 0));
  assert.ok(out.slice(1).every((p, i) => p.x === out[i].x || p.y === out[i].y));
});
test('fio livre não muda; vértice dentro do corpo é substituído por um desvio limpo', () => {
  assert.equal(detourPath([{ x: 0, y: 0 }, { x: 120, y: 0 }], [body]), null);
  const out = detourPath([{ x: 0, y: 60 }, { x: 60, y: 60 }, { x: 120, y: 60 }], [body]);
  assert.ok(out && !pathBlocked(out, [body]));
  assert.deepEqual(out[0], { x: 0, y: 60 }); assert.deepEqual(out[out.length - 1], { x: 120, y: 60 });
});
test('só o trecho bloqueado é refeito; o resto do fio permanece', () => {
  const pts = [{ x: 0, y: 0 }, { x: 0, y: 60 }, { x: 120, y: 60 }, { x: 120, y: 0 }];
  const out = detourPath(pts, [body]);
  assert.ok(out && !pathBlocked(out, [body]));
  assert.deepEqual(out[0], pts[0]); assert.deepEqual(out[out.length - 1], pts[3]);
  assert.ok(out.every((p) => p.x === 0 || p.x === 120 || p.y === 30 || p.y === 0), 'volta pelas verticais originais');
});
