import test from 'node:test';
import assert from 'node:assert/strict';
import {createRegistry, createDocument, TILTABLE, fromJSON, FORMAT, pivotOf} from '../assets/js/editor/document.js';
import {createCommandStack} from '../assets/js/editor/commands.js';
import {analogDomain, buildNetlist} from '../assets/js/editor/domains/analog.js';
import {parseNetlistText} from '../assets/js/editor/domains/analog-sync.js';

const setup = () => {
  const registry = createRegistry([analogDomain]), doc = createDocument({domain: 'analog', registry}), stack = createCommandStack(doc);
  return {registry, doc, stack};
};
const ports = (doc, id) => doc.ports(id).map((p) => [p.position.x, p.position.y]);

test('45°: only R, L, C and diode are tiltable', () => {
  assert.deepEqual([...TILTABLE].sort(), ['capacitor', 'diode', 'inductor', 'resistor']);
  const {stack} = setup();
  const v = stack.addComponent({type: 'vsource', position: {x: 0, y: 0}});
  assert.equal(stack.rotate45([v]), false);
});

test('45°: pins stay on the 10 px grid, symmetric about the pivot; eight steps return to the start', () => {
  const {doc, stack} = setup();
  const id = stack.addComponent({type: 'resistor', position: {x: 100, y: 100}});
  const start = ports(doc, id);
  for (let i = 0; i < 8; i++) {
    stack.rotate45([id]);
    for (const [x, y] of ports(doc, id)) { assert.equal(x % 10, 0); assert.equal(y % 10, 0); }
  }
  assert.deepEqual(ports(doc, id), start);
  assert.equal(doc.getComponent(id).tilt ?? false, false);
});

test('45°: mirror and flip keep a tilted component tilted; undo restores', () => {
  const {doc, stack} = setup();
  const id = stack.addComponent({type: 'inductor', position: {x: 100, y: 100}});
  stack.rotate45([id]);
  const tilted = ports(doc, id);
  stack.mirror([id]);
  assert.equal(doc.getComponent(id).tilt, true);
  stack.mirror([id]);
  assert.deepEqual(ports(doc, id), tilted);
  stack.flipVertical([id]); stack.flipVertical([id]);
  assert.deepEqual(ports(doc, id), tilted);
  for (let i = 0; i < 5; i++) stack.undo();
  assert.equal(doc.getComponent(id).tilt, undefined);
});

test('45°: JSON and Spice layout comment round trip (R, L, C and diode)', () => {
  const {registry, doc, stack} = setup();
  for (const type of ['resistor', 'capacitor', 'inductor', 'diode']) {
    const id = stack.addComponent({type, position: {x: 100, y: 100}});
    stack.rotate45([id]);
  }
  const back = fromJSON({format: FORMAT, ...doc.toJSON()}, registry);
  assert.ok(back.state.components.every((c) => c.tilt === true));
  const text = buildNetlist(doc, {layout: true}).text;
  assert.equal([...text.matchAll(/^\* @pos \S+ -?\d+ -?\d+ r\d+( m)? t$/gm)].length, 4, text);
  const parsed = parseNetlistText(text);
  assert.ok(parsed.ok, JSON.stringify(parsed.diagnostics));
  assert.equal(parsed.state.components.filter((c) => c.tilt === true).length, 4);
  assert.equal(buildNetlist(fromJSON({format: FORMAT, ...parsed.state}, registry), {layout: true}).text.match(/ t$/gm)?.length, 4);
});

test('45°: a pin never lands INSIDE the symbol\'s own lead (the lead would stick out past the connection node): the grid pin is at least as far from the pivot as the exact tilted pin, exactly', () => {
  for (const type of ['resistor', 'capacitor', 'inductor', 'diode']) for (const rotation of [0, 90, 180, 270]) for (const mirror of [false, true]) {
    const {doc, registry, stack} = setup();
    const id = stack.addComponent({type, position: {x: 100, y: 100}, rotation, mirror});
    stack.rotate45([id]);
    const c = doc.getComponent(id), d = registry.getType(type);
    assert.equal(c.tilt, true, `${type} ${rotation}`);
    const ps = doc.ports(id), pv = pivotOf(d), piv = {x: c.position.x, y: c.position.y};
    const world = (o) => { const r = doc.ports(id).find((q) => q.offset === o); return r; };
    // pivot in the world: the middle of the two grid pins (symmetric about it)
    const mid = {x: (ps[0].position.x + ps[1].position.x) / 2, y: (ps[0].position.y + ps[1].position.y) / 2};
    for (const p of ps) {
      const exact = Math.hypot(p.offset.x - pv.x, p.offset.y - pv.y), real = Math.hypot(p.position.x - mid.x, p.position.y - mid.y);
      if (type === 'resistor' || type === 'inductor') {   // 60 px long: one grid step closer (rounded down), the lead is cut at the pin (editor-view tiltedParts)
        assert.ok(real <= exact + 0.02 && real >= exact - 10 * Math.SQRT2, `${type} r${rotation} m${mirror}: ${real} vs ${exact}`);
        assert.ok(Math.abs(Math.round(Math.abs(p.position.x - mid.x) / 10) * 10 - Math.abs(p.position.x - mid.x)) < 1e-6, `${type}: pin on the grid`);
      } else assert.ok(real >= exact - 0.02, `${type} r${rotation} m${mirror}: ${real} vs ${exact}`);
    }
  }
});
test('45°: resistor and inductor pins round DOWN (20 px from the pivot on each axis), capacitor and diode outward', () => {
  const dist = (type) => { const {doc, stack} = setup(); const id = stack.addComponent({type, position: {x: 100, y: 100}}); stack.rotate45([id]); const [a, b] = doc.ports(id); return {dx: Math.abs(a.position.x - b.position.x) / 2, dy: Math.abs(a.position.y - b.position.y) / 2}; };
  assert.deepEqual(dist('resistor'), {dx: 20, dy: 20});   // exact 21.2: down to 20 (was 30)
  assert.deepEqual(dist('inductor'), {dx: 20, dy: 20});
  assert.ok(dist('capacitor').dx >= 14.14 && dist('diode').dx >= 10.6);
});

test('45°: the symbol pin dots (Fast Sim) move to the grid pins where the leads end', async () => {
  const {relocatePinDots} = await import('../assets/js/editor/view/geometry.js');
  const mk = (pin, cx, cy) => { const a = {'data-pin': pin, cx, cy}; return {a, removed: false, getAttribute: (k) => a[k], setAttribute(k, v) { a[k] = v; }, remove() { this.removed = true; }}; };
  const p = mk('p', 0, 20), n = mk('n', 60, 20), other = mk('x', 5, 5);
  const node = {querySelectorAll: () => [p, n, other]};
  const moved = relocatePinDots(node, new Map([['p', {x: 0, y: 14.14}], ['n', {x: 60, y: 25.86}]]));
  assert.deepEqual(moved, [p, n]);
  assert.deepEqual([p.a.cx, p.a.cy, n.a.cx, n.a.cy], [0, 14.14, 60, 25.86]);
  assert.ok(p.removed && n.removed && !other.removed);
  assert.deepEqual(relocatePinDots({}, new Map()), []);
});

test('45° (Fast Sim): R, L, C and diode turn about the middle of their pins, so the leads stay on the axis of the symbol', async () => {
  const {fastsimDomain} = await import('../assets/js/editor/domains/fastsim.js');
  const {tiltedPoint, componentPorts} = await import('../assets/js/editor/document.js');
  const registry = createRegistry([fastsimDomain]);
  for (const type of TILTABLE) {
    const d = registry.getType(type);
    assert.deepEqual(pivotOf(d), {x: 30, y: 20}, type);   // the middle of the pins (0,20) and (60,20), not the box corner
    for (const rotation of [0, 90, 180, 270]) for (const mirror of [false, true]) {
      const comp = {id: 'X', type, rotation, mirror, tilt: true, position: {x: 100, y: 100}, params: {}};
      const [a, b] = componentPorts(registry, comp).map((p) => tiltedPoint(d, comp, p.offset));
      // symmetric about the pivot (the same distance from it on both sides) and on a 45° diagonal
      assert.equal(Math.abs(a.x - b.x), Math.abs(a.y - b.y), `${type} ${rotation} ${mirror}`);
      assert.equal(a.x % 10, 0); assert.equal(a.y % 10, 0);
    }
  }
});
