import test from 'node:test';
import assert from 'node:assert/strict';
import {isDrag, isDoubleClick, appendTrace, bendCount, nearestSegment, snapOnSegment, nearestOnWires, pickTarget, pickSlim, cursorFor,
  chooseLabelPlacement, labelSize, ghostPosition} from '../assets/js/editor/view/interaction.js';
import {orthogonalizeTrace, pathBlocked} from '../assets/js/editor/view/wire-route.js';
import {netlistNodeNames, displayNodeName} from '../experiments/circuit-editor/op-names.js';

test('click vs drag: threshold per pointer type, quick flick stays a click', () => {
  assert.equal(isDrag({distPx: 2}), false); assert.equal(isDrag({distPx: 4, ms: 500}), true);
  assert.equal(isDrag({distPx: 6, ms: 50}), false); assert.equal(isDrag({distPx: 9, ms: 50}), true);
  assert.equal(isDrag({distPx: 6, pointerType: 'touch'}), false); assert.equal(isDrag({distPx: 10, pointerType: 'touch'}), true);
  assert.equal(isDoubleClick({t: 0, x: 0, y: 0}, {t: 200, x: 3, y: 3}), true);
  assert.equal(isDoubleClick({t: 0, x: 0, y: 0}, {t: 600, x: 0, y: 0}), false);
  assert.equal(isDoubleClick({t: 0, x: 0, y: 0}, {t: 100, x: 30, y: 0}), false); assert.equal(isDoubleClick(null, {t: 1, x: 0, y: 0}), false);
});
test('trace decimation and bend counting', () => {
  const tr = [];
  for (let i = 0; i < 10; i++) appendTrace(tr, {x: i * 0.5, y: 0}, 2);
  assert.ok(tr.length <= 3);
  assert.equal(bendCount([{x: 0, y: 0}, {x: 10, y: 0}, {x: 10, y: 10}, {x: 20, y: 10}]), 2);
  assert.equal(bendCount([{x: 0, y: 0}, {x: 5, y: 0}, {x: 10, y: 0}]), 0);
  // noisy trace -> few bends
  const noisy = []; for (let x = 0; x <= 100; x += 5) noisy.push({x, y: (x % 10 ? 3 : -2)});
  for (let y = 0; y <= 60; y += 5) noisy.push({x: 100 + (y % 10 ? 2 : -3), y});
  const pts = orthogonalizeTrace(noisy, {start: {x: 0, y: 0}, end: {x: 100, y: 60}});
  assert.ok(bendCount(pts) <= 2, JSON.stringify(pts));
  assert.equal(pathBlocked([{x: 0, y: 0}, {x: 50, y: 0}], [{x: 10, y: -5, width: 10, height: 10}]), true);
  assert.equal(pathBlocked([{x: 0, y: 20}, {x: 50, y: 20}], [{x: 10, y: -5, width: 10, height: 10}]), false);
});
const wires = [{id: 'W1', points: [{x: 0, y: 0}, {x: 100, y: 0}, {x: 100, y: 50}]}, {id: 'W2', points: [{x: 0, y: 30}, {x: 60, y: 30}]}];
test('segment hit-testing and snapping to the grid along a segment', () => {
  const n = nearestSegment(wires, {x: 40, y: 3}, 5);
  assert.equal(n.wire.id, 'W1'); assert.equal(n.segment, 0); assert.deepEqual(n.proj, {x: 40, y: 0});
  assert.equal(nearestSegment(wires, {x: 40, y: 15}, 5), null);
  assert.deepEqual(snapOnSegment({x: 0, y: 0}, {x: 100, y: 0}, {x: 47, y: 4}, 10), {x: 50, y: 0});
  assert.deepEqual(snapOnSegment({x: 100, y: 0}, {x: 100, y: 50}, {x: 98, y: 200}, 10), {x: 100, y: 50}, 'clamped to the segment');
  assert.deepEqual(nearestOnWires(wires, {x: 33, y: -2}, 5, 10), {wireId: 'W1', segment: 0, point: {x: 30, y: 0}, dist: 2});
  assert.equal(nearestOnWires(wires, {x: 33, y: -20}, 5, 10), null);
});
test('pickTarget priority: port > junction > body > vertex > segment', () => {
  const scene = {ports: [{componentId: 'R1', portId: 'a', x: 0, y: 0}], components: [{id: 'R1', bbox: {x: 0, y: -10, w: 40, h: 20}}],
    wires, junctions: [{id: 'J1', x: 100, y: 25}]};
  assert.equal(pickTarget(scene, {x: 2, y: 1}).kind, 'port');
  assert.equal(pickTarget(scene, {x: 20, y: 0}).kind, 'component');
  assert.equal(pickTarget(scene, {x: 100, y: 27}).kind, 'junction');
  const v = pickTarget(scene, {x: 98, y: 2}); assert.deepEqual([v.kind, v.wireId, v.index], ['vertex', 'W1', 0]);
  const s = pickTarget(scene, {x: 70, y: 2}); assert.deepEqual([s.kind, s.segment, s.horiz], ['segment', 0, true]);
  assert.equal(cursorFor(s), 'seg-h'); assert.equal(cursorFor(pickTarget(scene, {x: 100, y: 40})), 'seg-v'); assert.equal(cursorFor(v), 'move'); assert.equal(cursorFor(null), '');
  assert.equal(pickTarget(scene, {x: 200, y: 200}), null);
});
test('label placement picks the side with fewest overlaps, ties keep the default order', () => {
  const bbox = {x: 0, y: 0, w: 60, h: 20}, size = labelSize('R1 1kΩ');
  assert.equal(chooseLabelPlacement(bbox, size, {}).side, 'bottom');
  const wireBelow = {segments: [[{x: -20, y: 28}, {x: 100, y: 28}]]};
  assert.equal(chooseLabelPlacement(bbox, size, wireBelow).side, 'top');
  const pinsAround = {segments: [[{x: -20, y: 28}, {x: 100, y: 28}], [{x: -20, y: -10}, {x: 100, y: -10}]]};
  const p = chooseLabelPlacement(bbox, size, pinsAround); assert.ok(['right', 'left'].includes(p.side)); assert.equal(p.score, 0);
  const boxed = chooseLabelPlacement(bbox, size, {segments: [[{x: -50, y: 28}, {x: 150, y: 28}], [{x: -50, y: -10}, {x: 150, y: -10}], [{x: 70, y: -50}, {x: 70, y: 50}], [{x: -10, y: -50}, {x: -10, y: 50}]]});
  assert.equal(boxed.side, 'bottom', 'all candidates equally bad: first wins');
});
test('ghost position follows rotation and stays on the grid', () => {
  const bbox = {x: 0, y: -10, w: 60, h: 20};
  assert.deepEqual(ghostPosition(bbox, 0, false, {x: 100, y: 100}), {x: 70, y: 100});
  const r = ghostPosition(bbox, 90, false, {x: 100, y: 100});
  assert.ok(r.x % 10 === 0 && r.y % 10 === 0); assert.notDeepEqual(r, {x: 70, y: 100});
});
test('operating-point node names use the netlist spelling', () => {
  const names = netlistNodeNames('* t\nV1 N001 0 DC 5\nR1 N001 N002 1k\n.end');
  assert.equal(displayNodeName(names, 'n001'), 'N001'); assert.equal(displayNodeName(names, 'n002'), 'N002');
  assert.equal(displayNodeName(names, '0'), '0'); assert.equal(displayNodeName(names, 'zz'), 'zz');
});
test('a line symbol is picked by its value or its middle; a pin that is nearer still starts a wire', () => {
  // L1 from (0, 0) to (40, 0) with its value below; R1 is a neighbour whose pin P lies under the end of the value
  const scene = {labels: [{x: -10, y: 8, w: 60, h: 14, hit: 'L1'}], ports: [{componentId: 'L1', portId: 'a', x: 0, y: 0}, {componentId: 'L1', portId: 'b', x: 40, y: 0}, {componentId: 'R1', portId: 'P', x: 44, y: 18}],
    components: [{id: 'L1', bbox: {x: 0, y: -10, w: 40, h: 20}}, {id: 'R1', bbox: {x: 51, y: 8, w: 40, h: 20}}]};
  const bodies = [{hit: 'L1', x: 10, y: -10, w: 20, h: 20}], L1 = {kind: 'component', id: 'L1'}, coarse = {labelTol: 8, bodyTol: 4, portRadius: 30};
  assert.deepEqual(pickSlim(scene, bodies, {x: 20, y: 15}), L1); assert.deepEqual(pickSlim(scene, bodies, {x: 20, y: 0}), L1);
  assert.deepEqual(pickSlim(scene, bodies, {x: 20, y: 15}, coarse), L1, 'small on the screen: the middle of the value keeps the press'); assert.deepEqual(pickSlim(scene, bodies, {x: 20, y: 0}, coarse), L1);
  for (const o of [undefined, coarse]) assert.equal(pickSlim(scene, bodies, {x: 44, y: 18}, o), null, 'the pin of the neighbour under the value');
  for (const x of [0, 40]) assert.equal(pickSlim(scene, bodies, {x, y: 0}, coarse), null, 'its own pins');
  assert.equal(pickSlim({...scene, ports: []}, bodies, {x: 54, y: 10}, coarse), null, 'the tolerance around the value does not take the neighbour'); assert.equal(pickSlim(scene, bodies, {x: 100, y: 100}), null);
});
