import test from 'node:test';
import assert from 'node:assert/strict';
import {transformerLayout, transformerSymbolGeometry} from '../assets/js/editor/transformer-symbol.js';
import {transformerLayout as spiceLayout} from '../assets/js/editor/domains/analog.js';
import {fastsimDomain, getSpec} from '../assets/js/editor/domains/fastsim.js';
import {fastsimSymbolRenderer} from '../assets/js/editor/domains/fastsim-view.js';
import {createRegistry, fromJSON, FORMAT, FORMAT_VERSION, endpointPosition} from '../assets/js/editor/document.js';

const TYPES = {2: 'transformer', 3: 'transformer3', 4: 'transformer4', 5: 'transformer5', 6: 'transformer6'};

test('transformer pins: Fast Sim follows the shared (EEVL Spice) layout for 2 to 6 windings', () => {
  for (const N of [2, 3, 4, 5, 6]) {
    const lay = transformerLayout(N), d = fastsimDomain.types[TYPES[N]];
    assert.deepEqual(spiceLayout(N), lay);
    assert.equal(d.ports.length, 2 * N);
    for (const w of lay.windings) {
      const [a, b] = w.ids.map((id) => d.ports.find((p) => p.id === id));
      assert.deepEqual(a.offset, {x: w.left ? 0 : 60, y: w.y}, `${TYPES[N]} ${w.ids[0]}`);
      assert.deepEqual(b.offset, {x: w.left ? 0 : 60, y: w.y + 40}, `${TYPES[N]} ${w.ids[1]}`);
    }
  }
});

test('transformer drawing: Fast Sim draws the shared geometry (coils, core bars, polarity dots)', () => {
  const dom = {createElementNS: (ns, tag) => { const a = {}; return {tag, a, children: [], setAttribute(k, v) { a[k] = v; }, appendChild(c) { this.children.push(c); return c; }, set textContent(v) { this.text = v; }}; }};
  for (const N of [2, 3, 4, 6]) {
    const type = TYPES[N], geo = transformerSymbolGeometry(N);
    const r = fastsimSymbolRenderer({id: 'T1', type, params: {}, rotation: 0, mirror: false}, {document: dom});
    const paths = r.node.children.filter((c) => c.tag === 'path').map((c) => c.a.d);
    for (const d of geo.paths) assert.ok(paths.includes(d), `${type}: ${d}`);
    const dots = r.node.children.filter((c) => c.tag === 'circle' && c.a.class === 'fs-fill');
    assert.equal(dots.length, N);
    assert.equal(r.bbox.h, geo.height);
  }
});

test('format 4 documents with a Fast Sim transformer migrate: pins move, wires follow and stay orthogonal', () => {
  const registry = createRegistry([fastsimDomain]);
  const comp = (id, type, x, y) => ({id, type, domainId: 'fastsim', position: {x, y}, rotation: 0, mirror: false, params: Object.fromEntries(Object.entries(fastsimDomain.types[type].params).map(([k, v]) => [k, v.default]))});
  // old pins of the two-winding transformer: p1 (0,10) p2 (0,30) s1 (60,10) s2 (60,30); a resistor to p2 and one from s2
  const old = {format: FORMAT, version: 4, domain: 'fastsim', meta: {}, junctions: [], counters: {component: {TR: 1, R: 2}, wire: 2, junction: 0},
    components: [comp('TR1', 'transformer', 100, 100), comp('R1', 'resistor', 20, 130), comp('R2', 'resistor', 200, 130)],
    wires: [
      {id: 'W1', from: {componentId: 'R1', portId: 'n'}, to: {componentId: 'TR1', portId: 'p2'}, vertices: [{x: 100, y: 130}]},
      {id: 'W2', from: {componentId: 'TR1', portId: 's2'}, to: {componentId: 'R2', portId: 'p'}, vertices: [{x: 160, y: 130}]},
    ]};
  const doc = fromJSON(old, registry);
  assert.equal(doc.state.version, FORMAT_VERSION);
  assert.deepEqual(endpointPosition(doc.state, registry, {componentId: 'TR1', portId: 'p2'}), {x: 100, y: 150});
  for (const id of ['W1', 'W2']) {
    const pts = doc.wirePoints(id);
    assert.ok(pts.every((q, i) => i === 0 || q.x === pts[i - 1].x || q.y === pts[i - 1].y), id + ' orthogonal');
  }
  assert.deepEqual(doc.wirePoints('W1').at(-1), {x: 100, y: 150});
  assert.deepEqual(doc.wirePoints('W2')[0], {x: 160, y: 150});
});

test('three-phase transformer: its own palette item; the drawing follows the connection of each side', () => {
  const dom = {createElementNS: (ns, tag) => { const a = {}; return {tag, a, children: [], setAttribute(k, v) { a[k] = v; }, appendChild(c) { this.children.push(c); return c; }, set textContent(v) { this.text = v; }}; }};
  const draw = (conn1, conn2) => fastsimSymbolRenderer({id: 'T1', type: 'transformer3ph', params: {conn1, conn2}, rotation: 0, mirror: false}, {document: dom});
  const ds = (r) => r.node.children.filter((c) => c.tag === 'path').map((c) => c.a.d).join('|');
  assert.equal(fastsimDomain.types.transformer3ph.variants, undefined);
  assert.notEqual(ds(draw('Y', 'Y')), ds(draw('D', 'Y')));
  assert.notEqual(ds(draw('Y', 'Y')), ds(draw('Y', 'D')));
  assert.ok(ds(draw('Y', 'Y')).includes('M10 34V140H0') && ds(draw('Y', 'Y')).includes('M70 34V140H80'));
  assert.ok(!ds(draw('D', 'D')).includes('V140H'));   // no neutral lead on a delta side
  assert.equal(draw('Y', 'D').bbox.h, 160);
});

test('three-phase transformer: lm0 > 0 draws one core shared by the three legs', () => {
  const dom = {createElementNS: (ns, tag) => { const a = {}; return {tag, a, children: [], setAttribute(k, v) { a[k] = v; }, appendChild(c) { this.children.push(c); return c; }, set textContent(v) { this.text = v; }}; }};
  const ds = (lm0) => fastsimSymbolRenderer({id: 'T1', type: 'transformer3ph', params: {conn1: 'Y', conn2: 'Y', lm0}, rotation: 0, mirror: false}, {document: dom}).node.children.filter((c) => c.tag === 'path').map((c) => c.a.d).join('|');
  assert.ok(!ds('0').includes('M38 4V116'));
  assert.ok(ds('0.02').includes('M38 4V116M42 4V116'));
  assert.ok(!ds('0.02').includes('M38 4V36'));   // no separate bars per leg any more
});

test('three-phase transformer: a delta side has no neutral pin', () => {
  const ids = (p) => getSpec('transformer3ph', p).ports.map((q) => q.id).sort().join('');
  assert.equal(ids({conn1: 'Y', conn2: 'Y'}), 'ABCNabcn');
  assert.equal(ids({conn1: 'D', conn2: 'Y'}), 'ABCabcn');
  assert.equal(ids({conn1: 'Y', conn2: 'D'}), 'ABCNabc');
  assert.equal(ids({conn1: 'D', conn2: 'D'}), 'ABCabc');
});

test('three-phase transformer: circles drawing has its own pins and follows the connection icon', () => {
  const dom = {createElementNS: (ns, tag) => { const a = {}; return {tag, a, children: [], setAttribute(k, v) { a[k] = v; }, appendChild(c) { this.children.push(c); return c; }, set textContent(v) { this.text = v; }}; }};
  const draw = (params) => fastsimSymbolRenderer({id: 'T1', type: 'transformer3ph', params: {conn1: 'Y', conn2: 'D', ...params}, rotation: 0, mirror: false}, {document: dom});
  const circles = draw({symbolStyle: 'circles'});
  assert.deepEqual([circles.bbox.w, circles.bbox.h], [120, 100]);
  const ids = (p) => getSpec('transformer3ph', p).ports.map((q) => q.id).sort().join('');
  assert.equal(ids({symbolStyle: 'circles', conn1: 'Y', conn2: 'D'}), 'ABCNabc');
  const pin = (id) => getSpec('transformer3ph', {symbolStyle: 'circles', conn1: 'Y', conn2: 'Y'}).ports.find((q) => q.id === id).offset;
  assert.deepEqual([pin('A'), pin('N'), pin('n'), pin('c')], [{x: 0, y: 20}, {x: 40, y: 100}, {x: 80, y: 100}, {x: 120, y: 80}]);
  const text = (r) => r.node.children.filter((c) => c.tag === 'path').map((c) => c.a.d).join('|');
  const drawn = text(circles), off = draw({symbolStyle: 'circles', connIcon: 'off'});
  assert.ok(drawn.includes('M34 42L40 50L46 42M40 50V59'));                                                   // star inside the primary circle
  assert.ok(drawn.includes('M80 41L88 57H72Z'));                                                              // upright Δ inside the secondary circle
  assert.ok(!text(off).includes('M34 42L') && !text(off).includes('M80 41L'));
  assert.notEqual(text(draw({})), drawn);   // the legs drawing is the default
});

test('three-phase transformer with three windings: circles drawing with the P, S and T pins', () => {
  const dom = {createElementNS: (ns, tag) => { const a = {}; return {tag, a, children: [], setAttribute(k, v) { a[k] = v; }, appendChild(c) { this.children.push(c); return c; }, set textContent(v) { this.text = v; }}; }};
  const params = (o) => ({windings: '3', conn1: 'Y', conn2: 'Y', conn3: 'D', ...o});
  const ids = (o) => getSpec('transformer3ph', params(o)).ports.map((q) => q.id).sort().join(',');
  assert.equal(ids({}), 'A,B,C,N,a,b,c,n,t1,t2,t3');
  assert.equal(ids({conn3: 'Y', conn1: 'D'}), 'A,B,C,a,b,c,n,t1,t2,t3,tn');
  const r = fastsimSymbolRenderer({id: 'T1', type: 'transformer3ph', params: params({symbolStyle: 'legs'}), rotation: 0, mirror: false}, {document: dom});
  assert.deepEqual([r.bbox.w, r.bbox.h], [130, 130]);   // three windings always draw the circles
  const d = r.node.children.filter((c) => c.tag === 'path').map((c) => c.a.d).join('|');
  assert.ok(d.includes('M50 91.9V130') && d.includes('M90 28V10') && !d.includes('M90 112V130'));   // neutrals of P (down) and S (up); T is delta
  const pins = Object.fromEntries(getSpec('transformer3ph', params({})).ports.map((q) => [q.id, q.offset]));
  assert.deepEqual([pins.A, pins.a, pins.t3], [{x: 0, y: 40}, {x: 130, y: 20}, {x: 130, y: 120}]);
});
