// Model-side tests: vertical flip, centre pivot, net labels, rename codes, display flags, lead lengths, v2 -> v3 migration, port directions.
import test from 'node:test';
import assert from 'node:assert/strict';
import {createRegistry, createDocument, fromJSON, transformPoint, positionForPivot, placementAfter, centerOfPorts, EditorError} from '../assets/js/editor/document.js';
import {createCommandStack} from '../assets/js/editor/commands.js';
import {analogDomain, buildNetlist, simulatableTypes, SNAP_GRID, MIN_LEAD} from '../assets/js/editor/domains/analog.js';
import {solveNonlinearDC} from '../assets/js/circuits/nonlinear-dc.js';

const P = (componentId, portId) => ({componentId, portId});
const setup = () => { const registry = createRegistry([analogDomain]); const doc = createDocument({domain: 'analog', registry}); return {registry, doc, cs: createCommandStack(doc)}; };
const code = (fn) => { try { fn(); } catch (e) { if (e instanceof EditorError) return e.code; throw e; } return null; };
const onGrid = (v) => v % SNAP_GRID === 0;
const SIM = simulatableTypes();
const worldPivot = (doc, id) => { const c = doc.getComponent(id), d = doc.registry.getType(c.type); return transformPoint(d.pivot, c.rotation, c.mirror, c.position); };
const portMap = (doc, id) => Object.fromEntries(doc.ports(id).map((p) => [p.id, p.position]));

test('flipVertical is an exact reflection about the pivot, flip horizontal likewise, each one undo step', () => {
  for (const d of SIM) for (const rot of [0, 90, 180, 270]) for (const mirror of [false, true]) {
    const {doc, cs} = setup();
    const id = cs.addComponent({type: d.id, position: {x: 100, y: 60}, rotation: rot, mirror});
    const c0 = worldPivot(doc, id), p0 = portMap(doc, id), before = JSON.stringify(doc.toJSON());
    cs.flipVertical(id);
    assert.equal(cs.undoDepth, 2);
    assert.deepEqual(worldPivot(doc, id), c0);
    for (const [k, p] of Object.entries(portMap(doc, id))) assert.deepEqual(p, {x: p0[k].x, y: 2 * c0.y - p0[k].y}, `${d.id} ${rot} ${mirror} ${k}`);
    cs.undo(); assert.equal(JSON.stringify(doc.toJSON()), before);
    cs.mirror(id);
    for (const [k, p] of Object.entries(portMap(doc, id))) assert.deepEqual(p, {x: 2 * c0.x - p0[k].x, y: p0[k].y}, `${d.id} mirror ${k}`);
    cs.undo(); assert.equal(JSON.stringify(doc.toJSON()), before);
    cs.flipVertical(id); cs.flipVertical(id);                       // involution
    assert.equal(JSON.stringify(doc.toJSON()), before);
  }
});

test('rotation and flips act about the centre: pivot fixed, pins and position on the grid, for every analog type', () => {
  for (const d of SIM) {
    const {doc, cs} = setup();
    const id = cs.addComponent({type: d.id, position: {x: 200, y: 100}});
    const c0 = worldPivot(doc, id);
    assert.ok(onGrid(doc.registry.getType(d.id).pivot.x) && onGrid(doc.registry.getType(d.id).pivot.y));
    for (const mirror of [false, true]) {
      if (doc.getComponent(id).mirror !== mirror) cs.mirror(id);
      for (let k = 0; k < 4; k++) {
        cs.rotate(id, 90);
        const c = doc.getComponent(id);
        assert.deepEqual(worldPivot(doc, id), c0);
        assert.ok(onGrid(c.position.x) && onGrid(c.position.y));
        for (const p of doc.ports(id)) assert.ok(onGrid(p.position.x) && onGrid(p.position.y), `${d.id} ${p.id}`);
      }
      cs.flipVertical(id);
      assert.deepEqual(worldPivot(doc, id), c0);
      for (const p of doc.ports(id)) assert.ok(onGrid(p.position.x) && onGrid(p.position.y));
    }
  }
});

test('helpers: positionForPivot places the centre; centerOfPorts rounds to the grid', () => {
  const reg = createRegistry([analogDomain]), r = reg.getType('resistor');
  assert.deepEqual(r.pivot, {x: 30, y: 10});
  for (const rot of [0, 90, 180, 270]) for (const m of [false, true]) {
    const pos = positionForPivot(r, {x: 500, y: 300}, rot, m);
    assert.deepEqual(transformPoint(r.pivot, rot, m, pos), {x: 500, y: 300});
    const a = placementAfter(r, {position: pos, rotation: rot, mirror: m}, {rotate: 90});
    assert.deepEqual(transformPoint(r.pivot, a.rotation, a.mirror, a.position), {x: 500, y: 300});
  }
  assert.deepEqual(centerOfPorts(r.ports, 10), {x: 30, y: 10});
  assert.deepEqual(centerOfPorts([{offset: {x: 0, y: 0}}, {offset: {x: 50, y: 0}}], 10), {x: 30, y: 0});
});

test('port outward directions follow rotation and flips', () => {
  const {doc, cs} = setup();
  const r = cs.addComponent({type: 'resistor', position: {x: 0, y: 0}}), v = cs.addComponent({type: 'vsource', position: {x: 100, y: 0}});
  const dir = (id, p) => doc.ports(id).find((q) => q.id === p).dir;
  assert.deepEqual(dir(r, 'a'), {x: -1, y: 0}); assert.deepEqual(dir(r, 'b'), {x: 1, y: 0});
  cs.rotate(r, 90);
  assert.deepEqual(dir(r, 'a'), {x: 0, y: -1}); assert.deepEqual(dir(r, 'b'), {x: 0, y: 1});
  cs.mirror(r);                                                    // screen left-right flip leaves vertical directions alone
  assert.deepEqual(dir(r, 'a'), {x: 0, y: -1});
  cs.flipVertical(r);
  assert.deepEqual(dir(r, 'a'), {x: 0, y: 1});
  assert.deepEqual(dir(v, 'plus'), {x: 0, y: -1});
  cs.flipVertical(v); assert.deepEqual(dir(v, 'plus'), {x: 0, y: 1});
  // direction points away from the pivot along the lead axis
  for (const c of doc.state.components) for (const p of doc.ports(c.id)) {
    const w = worldPivot(doc, c.id), vx = p.position.x - w.x, vy = p.position.y - w.y;
    assert.ok(p.dir.x * vx + p.dir.y * vy > 0, `${c.id}.${p.id}`);
  }
});

test('wires follow flips and keep orthogonality; whole flip undoes in one step', () => {
  const {doc, cs} = setup();
  cs.addComponent({type: 'resistor', position: {x: 0, y: 0}}); cs.addComponent({type: 'resistor', position: {x: 200, y: 100}});
  cs.addWire({from: P('R1', 'b'), to: P('R2', 'a')});
  const before = JSON.stringify(doc.toJSON());
  cs.flipVertical(['R1', 'R2']);
  const pts = doc.wirePoints('W1');
  assert.deepEqual(pts[0], doc.ports('R1').find((p) => p.id === 'b').position);
  assert.deepEqual(pts.at(-1), doc.ports('R2').find((p) => p.id === 'a').position);
  assert.ok(pts.every((p, i) => !i || p.x === pts[i - 1].x || p.y === pts[i - 1].y));
  cs.undo(); assert.equal(JSON.stringify(doc.toJSON()), before);
});

const dividerPieces = (cs) => {
  cs.addComponent({type: 'vsource', position: {x: 0, y: 0}, params: {dc: 5}});
  cs.addComponent({type: 'resistor', position: {x: 200, y: 0}, params: {value: 1000}});
  cs.addComponent({type: 'resistor', position: {x: 200, y: 300}, params: {value: 1000}});
  cs.addComponent({type: 'ground', position: {x: 300, y: 500}}); cs.addComponent({type: 'ground', position: {x: 20, y: 500}});
};
test('net labels merge distant islands; netlist uses the label; OP equals the wired divider', () => {
  const wired = setup();
  dividerPieces(wired.cs);
  const w = wired.cs;
  w.addWire({from: P('V1', 'plus'), to: P('R1', 'a')}); w.addWire({from: P('R1', 'b'), to: P('R2', 'a')});
  w.addWire({from: P('R2', 'b'), to: P('GND1', 'gnd')}); w.addWire({from: P('V1', 'minus'), to: P('GND2', 'gnd')});
  const ref = solveNonlinearDC(buildNetlist(wired.doc).text, {});
  const vRef = ref.nodeVoltages[Object.keys(ref.nodeVoltages).find((k) => k !== '0' && Math.abs(ref.nodeVoltages[k] - 2.5) < 1e-9)];
  assert.ok(Math.abs(vRef - 2.5) < 1e-9);

  const {doc, cs} = setup();
  dividerPieces(cs);
  const l1 = cs.addComponent({type: 'netlabel', position: {x: 500, y: 0}, params: {name: 'Mid'}});
  const l2 = cs.addComponent({type: 'netlabel', position: {x: 500, y: 300}, params: {name: 'mid'}});   // case-insensitive, like SPICE nodes
  assert.deepEqual([l1, l2], ['LBL1', 'LBL2']);
  cs.addWire({from: P('V1', 'plus'), to: P('R1', 'a')});
  cs.addWire({from: P('R1', 'b'), to: P('LBL1', 'p')});
  cs.addWire({from: P('LBL2', 'p'), to: P('R2', 'a')});
  cs.addWire({from: P('R2', 'b'), to: P('GND1', 'gnd')}); cs.addWire({from: P('V1', 'minus'), to: P('GND2', 'gnd')});
  const net = doc.netOf('R1', 'b');
  assert.ok(net.ports.some((p) => p.componentId === 'R2' && p.portId === 'a'));
  assert.deepEqual(net.labels.map((x) => x.componentId), ['LBL1', 'LBL2']);
  const {text, diagnostics} = buildNetlist(doc);
  assert.deepEqual(diagnostics, []);
  assert.match(text, /^R1 N001 Mid 1k$/m); assert.match(text, /^R2 Mid 0 1k$/m);
  const r = solveNonlinearDC(text, {});
  assert.ok(Math.abs(r.nodeVoltages.mid - 2.5) < 1e-9);
  assert.deepEqual(JSON.parse(JSON.stringify(buildNetlist(fromJSON(JSON.stringify(doc), doc.registry)))), JSON.parse(JSON.stringify({text, diagnostics})));
  // a differently named label is a different net
  cs.setParam('LBL2', 'name', 'other');
  assert.ok(!doc.netOf('R1', 'b').ports.some((p) => p.componentId === 'R2'));
});

test('net label names: validation, ground label "0", conflicts and diagnostics', () => {
  const {doc, cs} = setup();
  for (const bad of ['', ' ', 'a b', 'x\ty', 'a,b', 'é']) assert.equal(code(() => cs.addComponent({type: 'netlabel', params: {name: bad}})), 'invalid-label-name', JSON.stringify(bad));
  cs.addComponent({type: 'netlabel'});
  assert.equal(doc.getComponent('LBL1').params.name, 'NET');
  assert.equal(code(() => cs.setParam('LBL1', 'name', ' ')), 'invalid-label-name');
  assert.equal(code(() => cs.setParam('LBL1', 'name', '')), 'invalid-label-name');
  assert.equal(doc.getComponent('LBL1').params.name, 'NET');
  cs.addComponent({type: 'vsource', position: {x: 0, y: 0}, params: {dc: 1}}); cs.addComponent({type: 'resistor', position: {x: 100, y: 0}});
  cs.addComponent({type: 'netlabel', position: {x: 300, y: 0}, params: {name: '0'}}); cs.addComponent({type: 'netlabel', position: {x: 300, y: 100}, params: {name: 'A'}});
  cs.addComponent({type: 'netlabel', position: {x: 300, y: 200}, params: {name: 'gnd'}});
  cs.addWire({from: P('V1', 'plus'), to: P('R1', 'a')});
  cs.addWire({from: P('R1', 'b'), to: P('LBL2', 'p')});           // label "0": ground
  cs.addWire({from: P('V1', 'minus'), to: P('LBL2', 'p')});
  const t = buildNetlist(doc);
  assert.match(t.text, /^V1 N001 0 DC 1$/m); assert.match(t.text, /^R1 N001 0 /m);
  assert.deepEqual(t.diagnostics.map((d) => d.code), ['floating-label', 'floating-label', 'floating-label']);   // LBL1, LBL3, LBL4 not wired yet
  // two different labels wired together: first (component order) wins, diagnostic reports it
  cs.addWire({from: P('LBL3', 'p'), to: P('LBL4', 'p')});
  const t2 = buildNetlist(doc);
  assert.deepEqual(t2.diagnostics.map((d) => d.code), ['label-conflict', 'label-looks-like-ground', 'floating-label']);
  assert.deepEqual(t2.diagnostics[0].labels, ['A', 'gnd']); assert.equal(t2.diagnostics[0].used, 'A');
  // unwired label is reported, not emitted
  assert.ok(buildNetlist(doc).diagnostics.some((d) => d.code === 'floating-label' && d.component === 'LBL1'));
  // an auto name never collides with a label name
  const g = setup();
  g.cs.addComponent({type: 'vsource', params: {dc: 1}}); g.cs.addComponent({type: 'resistor', position: {x: 100, y: 0}}); g.cs.addComponent({type: 'ground', position: {x: 100, y: 100}});
  g.cs.addComponent({type: 'netlabel', position: {x: 200, y: 0}, params: {name: 'n001'}});
  g.cs.addWire({from: P('V1', 'plus'), to: P('R1', 'a')}); g.cs.addWire({from: P('R1', 'b'), to: P('GND1', 'gnd')}); g.cs.addWire({from: P('V1', 'minus'), to: P('GND1', 'gnd')});
  g.cs.addWire({from: P('LBL1', 'p'), to: P('V1', 'plus')});
  assert.match(buildNetlist(g.doc).text, /^V1 n001 0 /m);
});

test('rename: explicit codes, SPICE-letter rule, case-insensitive duplicates, undoable', () => {
  const {doc, cs} = setup();
  cs.addComponent({type: 'resistor'}); cs.addComponent({type: 'resistor'}); cs.addComponent({type: 'capacitor'});
  cs.addWire({from: P('R1', 'b'), to: P('R2', 'a')});
  assert.equal(code(() => cs.renameComponent('R9', 'R5')), 'unknown-component');
  assert.equal(code(() => cs.renameComponent('R1', '1R')), 'invalid-id');
  assert.equal(code(() => cs.renameComponent('R1', '')), 'invalid-id');
  assert.equal(code(() => cs.renameComponent('R1', 'a b')), 'invalid-id');
  assert.equal(code(() => cs.renameComponent('R1', 'R2')), 'duplicate-id');
  assert.equal(code(() => cs.renameComponent('R1', 'r2')), 'duplicate-id');
  assert.equal(code(() => cs.renameComponent('R1', 'C7')), 'invalid-designator');
  assert.equal(code(() => cs.renameComponent('R1', 'Rload__x')), 'invalid-id');
  assert.equal(code(() => cs.renameComponent('R1', 'R__x')), 'invalid-id');
  assert.equal(cs.undoDepth, 4);                                  // failures leave no history
  assert.equal(cs.renameComponent('R1', 'Rload'), 'Rload');
  assert.equal(doc.wirePoints('W1')[0] !== undefined, true);
  assert.match(buildNetlist(doc).text, /^Rload /m);
  assert.equal(cs.renameComponent('Rload', 'Rload'), false);
  cs.undo(); assert.ok(doc.getComponent('R1')); assert.equal(doc.getComponent('Rload'), null);
});

test('display flags: defaults, setDisplay undo/redo, JSON round trip and backward compatibility', () => {
  const {doc, cs, registry} = setup();
  cs.addComponent({type: 'resistor'}); cs.addComponent({type: 'capacitor'});
  const base = JSON.stringify(doc.toJSON());
  assert.equal('display' in doc.getComponent('R1'), false);
  cs.setDisplay('R1', {value: false});
  assert.deepEqual(doc.getComponent('R1').display, {name: true, value: false});
  cs.setDisplay(['R1', 'C1'], {name: false});
  assert.deepEqual(doc.getComponent('R1').display, {name: false, value: false});
  assert.deepEqual(doc.getComponent('C1').display, {name: false, value: true});
  const json = JSON.stringify(doc);
  assert.equal(JSON.stringify(fromJSON(json, registry)), json);
  cs.undo(); assert.deepEqual(doc.getComponent('R1').display, {name: true, value: false});
  cs.undo(); assert.equal(JSON.stringify(doc.toJSON()), base);
  cs.redo(); assert.deepEqual(doc.getComponent('R1').display, {name: true, value: false});
  cs.setDisplay('R1', {value: true});                              // back to defaults: the field disappears
  assert.equal('display' in doc.getComponent('R1'), false);
  assert.equal(cs.setDisplay('R1', {value: true}), false);
  assert.equal(code(() => cs.setDisplay('R1', {name: 'no'})), 'invalid-display');
  assert.equal(code(() => cs.setDisplay('R1', {color: true})), 'invalid-display');
  const bad = JSON.parse(base); bad.components[0].display = {name: 1};
  assert.equal(code(() => fromJSON(bad, registry)), 'invalid-display');
});

const rectDist = (p, b) => Math.hypot(Math.max(b.x1 - p.x, 0, p.x - b.x2), Math.max(b.y1 - p.y, 0, p.y - b.y2));
test('leads: every 2-terminal/ground symbol has pins on the grid at least MIN_LEAD from the body; R/V/I spans >= C/L/D', () => {
  const span = {};
  for (const d of SIM.filter((t) => t.netlist.kind !== 'label')) {
    for (const p of d.ports) {
      assert.ok(onGrid(p.offset.x) && onGrid(p.offset.y), `${d.id}.${p.id}`);
      if (d.symbol.renderer !== 'spice-ts') continue; // vgnd/meters draw their own; op-amp/MOSFET: lead drawn from the tscircuit geometry, not a body rectangle
      assert.ok(rectDist(p.offset, d.symbol.body) >= MIN_LEAD, `${d.id}.${p.id} lead ${rectDist(p.offset, d.symbol.body)}`);
    }
    if (d.ports.length === 2) span[d.id] = Math.hypot(d.ports[1].offset.x - d.ports[0].offset.x, d.ports[1].offset.y - d.ports[0].offset.y);
  }
  for (const k of ['resistor', 'vsource', 'isource']) for (const o of ['capacitor', 'inductor', 'diode']) assert.ok(span[k] >= span[o], `${k} ${span[k]} vs ${o} ${span[o]}`);
  for (const d of SIM.filter((t) => t.netlist.kind === 'card' && t.symbol.renderer === 'spice-ts')) assert.ok(d.symbol.extend.every(([a, b, c, e]) => onGrid(a) && onGrid(b) && onGrid(c) && onGrid(e)));
});

test('v2 documents migrate: bodies stay, pins move outward, wires stay attached, connectivity and netlist identical', () => {
  const comp = (id, type, x, y, rotation, params) => ({id, type, domainId: 'analog', position: {x, y}, rotation, mirror: false, params});
  const v2 = {format: 'eevl-editor-document', version: 2, domain: 'analog', meta: {}, junctions: [],
    counters: {component: {V: 1, R: 1, GND: 1}, wire: 3, junction: 0},
    components: [comp('V1', 'vsource', 0, 0, 0, {mode: 'dc', dc: 5, acMag: 1, acPhase: 0, v1: 0, v2: 1, td: 0, tr: 1e-6, tf: 1e-6, pw: 5e-4, per: 1e-3, vo: 0, va: 1, freq: 1e3, theta: 0, phase: 0, points: '0 0 0.001 1'}),
      comp('R1', 'resistor', 100, 0, 0, {value: 1000}), comp('GND1', 'ground', 100, 100, 0, {})],
    wires: [{id: 'W1', from: {componentId: 'V1', portId: 'plus'}, to: {componentId: 'R1', portId: 'a'}, vertices: [{x: 20, y: 10}]},
      {id: 'W2', from: {componentId: 'R1', portId: 'b'}, to: {componentId: 'GND1', portId: 'gnd'}, vertices: [{x: 140, y: 100}]},
      {id: 'W3', from: {componentId: 'V1', portId: 'minus'}, to: {componentId: 'GND1', portId: 'gnd'}, vertices: [{x: 20, y: 100}]}]};
  const registry = createRegistry([analogDomain]);
  const doc = fromJSON(JSON.stringify(v2), registry);
  assert.equal(doc.state.version, 6);
  // body of R1 stayed (local x 14 -> 90 + 24 = 114 == 100 + 14 before); pin a moved outward from x=100 to x=90
  assert.deepEqual(doc.getComponent('R1').position, {x: 90, y: 0});
  assert.deepEqual(portMap(doc, 'R1').a, {x: 90, y: 10}); assert.deepEqual(portMap(doc, 'R1').b, {x: 150, y: 10});
  assert.deepEqual(doc.getComponent('V1').position, {x: 0, y: -10});
  assert.deepEqual(portMap(doc, 'V1').plus, {x: 20, y: -10}); assert.deepEqual(portMap(doc, 'V1').minus, {x: 20, y: 50});
  assert.deepEqual(doc.getComponent('GND1').position, {x: 100, y: 90});
  for (const w of doc.state.wires) {
    const pts = doc.wirePoints(w.id);
    assert.ok(pts.every((p, i) => !i || p.x === pts[i - 1].x || p.y === pts[i - 1].y), w.id);
  }
  // identical connectivity and netlist to the same circuit created directly with the new geometry
  const {doc: ref, cs} = setup();
  cs.addComponent({type: 'vsource', position: {x: 0, y: 0}, params: {dc: 5}}); cs.addComponent({type: 'resistor', position: {x: 100, y: 0}, params: {value: 1000}});
  cs.addComponent({type: 'ground', position: {x: 100, y: 100}});
  cs.addWire({from: P('V1', 'plus'), to: P('R1', 'a')}); cs.addWire({from: P('R1', 'b'), to: P('GND1', 'gnd')}); cs.addWire({from: P('V1', 'minus'), to: P('GND1', 'gnd')});
  assert.equal(buildNetlist(doc).text, buildNetlist(ref).text);
  assert.deepEqual(doc.nets().map((n) => n.ports), ref.nets().map((n) => n.ports));
  // rotated component: body still stays put
  const rot = JSON.parse(JSON.stringify(v2)); rot.components[1].rotation = 90;
  rot.wires = [];
  const dr = fromJSON(rot, registry);
  assert.deepEqual(dr.getComponent('R1').position, {x: 100, y: -10});
  assert.deepEqual(portMap(dr, 'R1').a, {x: 90, y: -10});
  // v1 documents chain through both migrations
  const v1 = JSON.parse(JSON.stringify(v2)); v1.version = 1; v1.wires[0].vertices = [];
  const d1 = fromJSON(v1, registry);
  assert.equal(d1.state.version, 6);
  assert.deepEqual(d1.wirePoints('W1')[0], {x: 20, y: -10});
});

test('net label lead: pin 10 px (one grid) from the flag; v3 documents migrate keeping body, attachment and netlist', () => {
  const {doc, cs} = setup();
  const id = cs.addComponent({type: 'netlabel', position: {x: 100, y: 50}, params: {name: 'OUT'}});
  const d = analogDomain.descriptors.find((x) => x.id === 'netlabel');
  assert.deepEqual(d.ports[0].offset, {x: 0, y: 0}); assert.equal(d.symbol.body.x1, 10); assert.deepEqual(d.symbol.extend, [[0, 0, 10, 0]]);
  assert.deepEqual(portMap(doc, id).p, {x: 100, y: 50});
  const comp = (cid, type, x, y, rotation, params) => ({id: cid, type, domainId: 'analog', position: {x, y}, rotation, mirror: false, params});
  const v3 = {format: 'eevl-editor-document', version: 3, domain: 'analog', meta: {}, junctions: [], counters: {component: {R: 1, LBL: 2, GND: 1}, wire: 2, junction: 0},
    components: [comp('R1', 'resistor', 0, 0, 0, {value: 1000}), comp('LBL1', 'netlabel', 120, 10, 0, {name: 'OUT'}), comp('LBL2', 'netlabel', 120, 60, 90, {name: 'OUT'}), comp('GND1', 'ground', 0, 100, 0, {})],
    wires: [{id: 'W1', from: P('R1', 'b'), to: P('LBL1', 'p'), vertices: []}, {id: 'W2', from: P('R1', 'a'), to: P('GND1', 'gnd'), vertices: []}]};
  const registry = createRegistry([analogDomain]);
  const m = fromJSON(JSON.stringify(v3), registry);
  assert.equal(m.state.version, 6);
  assert.deepEqual(m.getComponent('LBL1').position, {x: 110, y: 10});           // body stays at x = 120 (local 10 + 110 = 120 before: 0 + 120)
  assert.deepEqual(portMap(m, 'LBL1').p, {x: 110, y: 10});
  assert.deepEqual(m.getComponent('LBL2').position, {x: 120, y: 50});           // rotated 90: lead axis is y
  const pts = m.wirePoints('W1');
  assert.deepEqual(pts[0], portMap(m, 'R1').b); assert.deepEqual(pts.at(-1), {x: 110, y: 10});
  assert.ok(pts.every((p, i) => !i || p.x === pts[i - 1].x || p.y === pts[i - 1].y));
  assert.equal(m.nets().find((n) => n.ports.some((q) => q.componentId === 'LBL1')).ports.length, 3);
  assert.match(buildNetlist(m).text, /^R1 .* OUT 1k$/m);
});

test('coincident ports connect without a wire (same domain, electrical); a wire end on a pin connects; dots need >= 3 connections', () => {
  const {doc, cs} = setup();
  cs.addComponent({type: 'resistor', position: {x: 0, y: 0}});                 // R1.b at (70,10)... use the real pin positions
  const rb = portMap(doc, 'R1').b;
  const lbl = cs.addComponent({type: 'netlabel', position: {x: rb.x, y: rb.y}, params: {name: 'OUT'}});
  assert.deepEqual(portMap(doc, lbl).p, rb);
  assert.ok(doc.isPortConnected('R1', 'b') && doc.isPortConnected(lbl, 'p'));
  assert.ok(doc.connectedPorts().has('R1.b') && doc.connectedPorts().has(lbl + '.p'));
  assert.ok(!doc.isPortConnected('R1', 'a'));
  const n = doc.netOf('R1', 'b'); assert.ok(n && n.ports.length === 2 && n.wires.length === 0);
  assert.equal(doc.netOf('R1', 'a'), null);
  assert.deepEqual(doc.connectionDots(), [], 'two connections only: no dot');
  assert.match(buildNetlist(doc).text, /^R1 \S+ OUT 1k$/m);
  assert.ok(!buildNetlist(doc).diagnostics?.some((x) => x.code === 'floating-label'));
  // add a wire from R1.b to ground: three connections meet -> a dot, nets unchanged
  cs.addComponent({type: 'ground', position: {x: 200, y: 100}});
  cs.addWire({from: P('R1', 'b'), to: P('GND1', 'gnd')});
  assert.deepEqual(doc.connectionDots().map((d) => [d.kind, d.id, d.degree]), [['port', 'R1.b', 2]]);
  assert.equal(doc.nets().length, 1); assert.equal(doc.nets()[0].ports.length, 3);
  // a wire whose free end lands exactly on a pin is connected to it (no component endpoint on that side)
  const ra = portMap(doc, 'R1').a;
  cs.addWire({from: {point: {x: ra.x, y: ra.y - 40}}, to: {point: {x: ra.x, y: ra.y}}, vertices: []});
  assert.ok(doc.isPortConnected('R1', 'a'));
  assert.equal(doc.netOf('R1', 'a').wires.length, 1);
});
