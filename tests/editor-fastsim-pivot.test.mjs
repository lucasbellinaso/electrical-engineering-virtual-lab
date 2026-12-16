import test from 'node:test';
import assert from 'node:assert/strict';
import {createRegistry, createDocument, pivotOf, transformPoint} from '../assets/js/editor/document.js';
import {createCommandStack} from '../assets/js/editor/commands.js';
import {fastsimDomain, getSpec, pivotOfBox} from '../assets/js/editor/domains/fastsim.js';

const setup = () => {
  const registry = createRegistry([fastsimDomain]), doc = createDocument({domain: 'fastsim', registry});
  return {registry, doc, stack: createCommandStack(doc)};
};
const worldPivot = (registry, c) => transformPoint(pivotOf(registry.getType(c.type)), c.rotation, c.mirror, c.position);

test('FastSim: o pivô de todo tipo é o centro da caixa do símbolo, na grade de 10 px', () => {
  const {registry} = setup();
  for (const t of Object.keys(fastsimDomain.types)) {
    const s = getSpec(t); if (!s?.W) continue;
    const p = pivotOf(registry.getType(t));
    assert.deepEqual(p, pivotOfBox(s.W, s.H), t);
    assert.equal(p.x % 10, 0, `${t}: pivô x fora da grade`); assert.equal(p.y % 10, 0, `${t}: pivô y fora da grade`);
    assert.ok(Math.abs(p.x - s.W / 2) <= 5 && Math.abs(p.y - s.H / 2) <= 5, `${t}: pivô longe do centro`);
  }
});

test('FastSim: resistor, capacitor e indutor giram e espelham em torno do centro, sem sair da grade', () => {
  for (const type of ['resistor', 'capacitor', 'inductor']) {
    const {registry, doc, stack} = setup();
    const id = stack.addComponent({type, position: {x: 100, y: 100}});
    assert.deepEqual(worldPivot(registry, doc.getComponent(id)), {x: 130, y: 120}, `${type}: centro antes`);
    const center = worldPivot(registry, doc.getComponent(id));
    for (const op of [() => stack.rotate([id]), () => stack.rotate([id]), () => stack.mirror([id]), () => stack.rotate([id])]) {
      op();
      assert.deepEqual(worldPivot(registry, doc.getComponent(id)), center, `${type}: o centro se moveu`);
      for (const p of doc.ports(id)) { assert.equal(p.position.x % 10, 0); assert.equal(p.position.y % 10, 0); }
    }
    // os dois pinos ficam simétricos em relação ao centro (resistor de 60 px: ±30)
    const [a, b] = doc.ports(id);
    assert.deepEqual({x: (a.position.x + b.position.x) / 2, y: (a.position.y + b.position.y) / 2}, center, `${type}: pinos não simétricos ao centro`);
  }
});
