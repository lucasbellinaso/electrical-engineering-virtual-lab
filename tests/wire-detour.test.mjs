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

// Resistor inserted in series on a wire with a corner and slid past the corner: the wire from its lower pin went straight through its body.
import { createRegistry, createDocument } from '../assets/js/editor/document.js';
import { createCommandStack } from '../assets/js/editor/commands.js';
import { analogDomain } from '../assets/js/editor/domains/analog.js';
const registry = createRegistry([analogDomain]);
function slidPastCorner(dy) {
  const doc = createDocument({ domain: 'analog', registry }), cs = createCommandStack(doc);
  const v = cs.addComponent({ type: 'vsource', position: { x: 300, y: 400 }, rotation: 90 });
  const p = doc.ports(v)[0].position;
  cs.addWire({ from: { componentId: v, portId: doc.ports(v)[0].id }, to: { point: { x: 200, y: 100 } }, vertices: [{ x: 200, y: p.y }] });
  const r = cs.addComponent({ type: 'resistor', position: { x: 210, y: 270 }, rotation: 90 });
  cs.joinPortsToWires([r]); cs.breakCoalescing();
  cs.moveComponents([r], 0, dy); cs.joinPortsToWires([r]);
  const [a, b] = doc.ports(r).slice(0, 2).map((q) => q.position);
  const body = { x: a.x - 10, y: Math.min(a.y, b.y), width: 20, height: Math.abs(a.y - b.y) };
  return { doc, cs, r, a, b, body };
}
test('resistor deslocado em série além da esquina: o fio do pino é desviado do corpo e não passa por outro pino', () => {
  const { doc, cs, r, a, b, body } = slidPastCorner(150);
  const w = doc.state.wires.find((x) => [x.from, x.to].some((e) => e.componentId === r && e.portId === doc.ports(r)[1].id));
  const before = doc.wirePoints(w.id);
  assert.ok(pathBlocked(before, [body]), 'o fio original atravessa o corpo');
  const pin = { x: a.x - 1, y: a.y - 1, width: 2, height: 2 };
  const out = detourPath(before, [body, pin]);
  assert.ok(out && !pathBlocked(out, [body, pin]));
  assert.deepEqual(out[0], before[0]); assert.deepEqual(out.at(-1), before.at(-1));
  assert.ok(out.slice(1).every((q, i) => q.x === out[i].x || q.y === out[i].y));
  cs.setWireVertices(w.id, out.slice(1, -1));
  assert.equal(doc.nets().filter((n) => n.ports.some((q) => q.componentId === r)).length, 2, 'R continua em série: dois nós distintos');
  void b;
});
test('resistor deslocado em série sobre o fio: continua ligado nos dois lados sem pino solto', () => {
  for (const dy of [0, 30, 60, 90, 120, 150]) {
    const { doc, r } = slidPastCorner(dy);
    for (const q of doc.ports(r).slice(0, 2)) assert.ok(doc.state.wires.some((x) => [x.from, x.to].some((e) => e.componentId === r && e.portId === q.id)), `dy ${dy}: pino ${q.id} ligado`);
  }
});
