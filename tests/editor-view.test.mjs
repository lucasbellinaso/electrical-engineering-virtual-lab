import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {snap, snapPoint, fixAspect, clientToWorld, worldToClient, zoomAt, panBy, fitBox, unionBox, rectFromPoints, hitTest, nearestPort,
  marqueeSelect, transformBBox, placementMatrix, distToSegment, isOrthogonalPath, ZOOM_LIMITS} from '../assets/js/editor/view/geometry.js';
import {keyToAction} from '../assets/js/editor/view/keymap.js';
import {buildContextMenu, menuNavigate, placeMenu} from '../assets/js/editor/view/context-menu-model.js';
import {routeVertices, lShapeVertices, simplify} from '../assets/js/editor/view/wire-route.js';
import {parseField} from '../assets/js/editor/view/inspector.js';
import {transformPoint} from '../assets/js/editor/document.js';
import {analogDomain, parseSpiceNumber, formatSpiceNumber} from '../assets/js/editor/domains/analog.js';

test('snap rounds to grid and never returns -0', () => {
  assert.equal(snap(14, 10), 10); assert.equal(snap(15, 10), 20); assert.equal(snap(-4, 10), 0);
  assert.ok(!Object.is(snap(-4, 10), -0));
  assert.deepEqual(snapPoint({x: 23, y: -26}, 10), {x: 20, y: -30});
  assert.throws(() => snap(NaN)); assert.throws(() => snap(1, 0));
});
test('viewBox math: aspect, client<->world, zoom keeps the anchor fixed, pan, fit', () => {
  const rect = {left: 10, top: 20, width: 400, height: 200};
  const vb = fixAspect({x: 0, y: 0, w: 200, h: 200}, 400, 200);
  assert.equal(vb.h, 100); assert.equal(vb.y, 50);
  const w = clientToWorld(vb, rect, 210, 120);
  assert.deepEqual(w, {x: 100, y: 100});
  assert.deepEqual(worldToClient(vb, rect, w.x, w.y), {x: 210, y: 120});
  const z = zoomAt(vb, 2, w.x, w.y);
  assert.equal(z.w, 100);
  assert.deepEqual(worldToClient(z, rect, w.x, w.y), {x: 210, y: 120});
  assert.equal(zoomAt(vb, 1e9, 0, 0).w, ZOOM_LIMITS.minW);
  assert.equal(zoomAt(vb, 1e-9, 0, 0).w, ZOOM_LIMITS.maxW);
  assert.throws(() => zoomAt(vb, 0, 0, 0));
  assert.deepEqual(panBy({x: 0, y: 0, w: 10, h: 10}, 3, -2), {x: -3, y: 2, w: 10, h: 10});
  const f = fitBox({x: 0, y: 0, w: 200, h: 100}, 800, 400, 0);
  assert.equal(f.w, 200); assert.equal(f.h, 100);
  const tall = fitBox({x: 0, y: 0, w: 100, h: 400}, 800, 400, 0);
  assert.equal(tall.h, 400); assert.equal(tall.w, 800);
  assert.deepEqual(unionBox([{x: 0, y: 0, w: 1, h: 1}, null, {x: 5, y: 5, w: 1, h: 1}]), {x: 0, y: 0, w: 6, h: 6});
  assert.equal(unionBox([]), null);
});
test('placement matrix and bbox follow document.transformPoint', () => {
  for (const rot of [0, 90, 180, 270]) for (const mirror of [false, true]) {
    const m = placementMatrix(rot, mirror, {x: 30, y: 40});
    for (const p of [{x: 0, y: 10}, {x: 40, y: 10}, {x: 7, y: -3}]) {
      const q = transformPoint(p, rot, mirror, {x: 30, y: 40});
      assert.deepEqual({x: m[0] * p.x + m[2] * p.y + m[4], y: m[1] * p.x + m[3] * p.y + m[5]}, q);
    }
  }
  assert.deepEqual(transformBBox({x: 0, y: 0, w: 40, h: 20}, 90, false, {x: 100, y: 100}), {x: 80, y: 100, w: 20, h: 40});
});
const scene = {
  ports: [{componentId: 'R1', portId: 'a', x: 0, y: 10}, {componentId: 'R1', portId: 'b', x: 40, y: 10}, {componentId: 'R2', portId: 'a', x: 100, y: 10}],
  components: [{id: 'R1', bbox: {x: 0, y: 0, w: 40, h: 20}}, {id: 'R2', bbox: {x: 100, y: 0, w: 40, h: 20}}],
  wires: [{id: 'W1', points: [{x: 40, y: 10}, {x: 70, y: 10}, {x: 70, y: 60}]}]
};
test('hit-testing priority and tolerance', () => {
  assert.deepEqual(hitTest(scene, {x: 2, y: 12}), {kind: 'port', componentId: 'R1', portId: 'a', x: 0, y: 10});
  assert.deepEqual(hitTest(scene, {x: 20, y: 10}), {kind: 'component', id: 'R1'});
  assert.deepEqual(hitTest(scene, {x: 70, y: 40}), {kind: 'wire', id: 'W1'});
  assert.deepEqual(hitTest(scene, {x: 73, y: 40}), {kind: 'wire', id: 'W1'});
  assert.equal(hitTest(scene, {x: 90, y: 40}), null);
  assert.equal(hitTest(scene, {x: 20, y: 10}, {portRadius: 0}).kind, 'component');
  assert.equal(nearestPort(scene, {x: 98, y: 12}, 8).componentId, 'R2');
  assert.equal(nearestPort(scene, {x: 98, y: 12}, 8, {componentId: 'R2', portId: 'a'}), null);
  assert.equal(distToSegment({x: 5, y: 5}, {x: 0, y: 0}, {x: 0, y: 0}), Math.hypot(5, 5));
});
test('marquee selects intersecting components and fully-inside wires', () => {
  assert.deepEqual(marqueeSelect(scene, rectFromPoints({x: -5, y: -5}, {x: 50, y: 30})), ['c:R1']);
  assert.deepEqual(marqueeSelect(scene, rectFromPoints({x: 30, y: -5}, {x: 80, y: 70})), ['c:R1', 'w:W1']);
  assert.deepEqual(marqueeSelect(scene, rectFromPoints({x: 200, y: 200}, {x: 300, y: 300})), []);
  assert.ok(isOrthogonalPath(scene.wires[0].points)); assert.ok(!isOrthogonalPath([{x: 0, y: 0}, {x: 1, y: 1}]));
});
test('keymap', () => {
  const k = (key, o = {}) => keyToAction({key, ...o});
  assert.equal(k('z', {ctrlKey: true}), 'undo'); assert.equal(k('Z', {ctrlKey: true, shiftKey: true}), 'redo');
  assert.equal(k('y', {metaKey: true}), 'redo'); assert.equal(k('r'), 'rotate'); assert.equal(k('M'), 'mirror');
  assert.equal(k('m'), 'mirror'); assert.equal(k('M', {shiftKey: true}), 'flip-vertical'); assert.equal(k('m', {shiftKey: true}), 'flip-vertical');
  assert.equal(k('M', {ctrlKey: true, shiftKey: true}), null); assert.equal(k('R', {shiftKey: true}), 'rotate-45');
  assert.equal(k('Delete'), 'delete'); assert.equal(k('Backspace'), 'delete'); assert.equal(k('+'), 'zoom-in'); assert.equal(k('-'), 'zoom-out');
  assert.equal(k('F10', {shiftKey: true}), 'context-menu'); assert.equal(k('ContextMenu'), 'context-menu'); assert.equal(k('F10'), null);
  assert.equal(k('ArrowLeft'), 'nudge-left'); assert.equal(k('ArrowLeft', {shiftKey: true}), 'pan-left');
  assert.equal(k('Enter'), null); assert.equal(keyToAction({key: 'Enter'}, {tool: 'insert'}), 'place'); assert.equal(keyToAction({key: 'Enter'}, {tool: 'wire'}), 'wire-finish');
  assert.equal(k('r', {ctrlKey: true}), null); assert.equal(k('x'), null);
  assert.deepEqual(['c', 'x', 'v', 'd'].map((l) => k(l, {ctrlKey: true})), ['copy', 'cut', 'paste', 'duplicate']); assert.equal(k('c', {ctrlKey: true, altKey: true}), null);
});
test('context menu model and navigation', () => {
  const one = buildContextMenu({kind: 'component', components: 1, wires: 0, hasParams: true});
  assert.deepEqual(one.map((i) => i.id), ['rotate', 'mirror', 'flip-vertical', 'copy', 'duplicate', 'delete', 'params']);
  assert.ok(one.every((i) => i.enabled));
  assert.deepEqual(one.find((i) => i.id === 'flip-vertical'), {id: 'flip-vertical', labelKey: 'menu.flipVertical', shortcut: 'Shift+M', icon: 'flip-vertical', enabled: true});
  assert.equal(buildContextMenu({kind: 'component', components: 1, wires: 0, hasParams: false}).at(-1).enabled, false);
  const many = buildContextMenu({kind: 'component', components: 2, wires: 0, hasParams: true});
  assert.ok(!many.some((i) => i.id === 'params'));
  const wire = buildContextMenu({kind: 'wire', components: 0, wires: 1});
  assert.deepEqual(wire.map((i) => [i.id, i.enabled]), [['delete-wire', true], ['delete-segment', false], ['node-probe', false]]);
  assert.equal(buildContextMenu({kind: 'wire', components: 0, wires: 1, hasSegment: true}).at(-1).enabled, true);
  const canvas = buildContextMenu({kind: 'canvas', components: 0, wires: 0}, {canUndo: true, canRedo: false});
  assert.deepEqual(canvas.map((i) => [i.id, i.enabled]), [['undo', true], ['redo', false], ['zoom-out', true], ['zoom-in', true], ['fit', true], ['paste', false]]);
  assert.equal(menuNavigate(canvas, 0, 'ArrowDown'), 2); assert.equal(menuNavigate(canvas, 2, 'ArrowDown'), 3);
  assert.equal(buildContextMenu({kind: 'canvas', components: 0, wires: 0}, {canPaste: true}).at(-1).enabled, true);
  assert.equal(menuNavigate(canvas, 0, 'ArrowUp'), 4); assert.equal(menuNavigate(canvas, 0, 'End'), 4); assert.equal(menuNavigate([], 0, 'Home'), -1);
  assert.deepEqual(buildContextMenu({kind:'canvas'}, {showZoom:false}).map(i=>i.id),['undo','redo','fit','paste']);
  assert.deepEqual(placeMenu(790, 590, 200, 100, 800, 600), {x: 596, y: 496}); assert.deepEqual(placeMenu(-5, -5, 10, 10, 800, 600), {x: 4, y: 4});
});
test('wire routing: integer grid vertices, avoids obstacle, L-shape fallback', () => {
  assert.deepEqual(lShapeVertices({x: 0, y: 0}, {x: 10, y: 10}), [{x: 10, y: 0}]); assert.deepEqual(lShapeVertices({x: 0, y: 0}, {x: 10, y: 0}), []);
  assert.deepEqual(simplify([{x: 0, y: 0}, {x: 5, y: 0}, {x: 9, y: 0}, {x: 9, y: 4}]), [{x: 0, y: 0}, {x: 9, y: 0}, {x: 9, y: 4}]);
  const free = routeVertices({x: 0, y: 0}, {x: 50, y: 30}, []);
  assert.ok(free.routed); assert.equal(free.vertices.length, 1);
  const body = [{x: 10, y: -10, width: 20, height: 20}];
  const r = routeVertices({x: 0, y: 0}, {x: 50, y: 0}, body);
  assert.ok(r.routed && r.vertices.length >= 2);
  assert.ok(r.vertices.every((v) => v.x % 10 === 0 && v.y % 10 === 0));
  assert.ok(isOrthogonalPath([{x: 0, y: 0}, ...r.vertices, {x: 50, y: 0}]));
});
test('inspector field parsing uses the domain number parser (SPICE suffixes)', () => {
  const numbers = {parse: parseSpiceNumber, format: formatSpiceNumber};
  const s = {type: 'number', unit: 'ohm', min: 1e-6, max: 1e12, default: 1000};
  assert.deepEqual(parseField(s, '4.7k', numbers), {ok: true, value: 4700});
  assert.equal(parseField(s, '1meg', numbers).value, 1e6);
  assert.equal(parseField(s, 'abc', numbers).key, 'inspector.invalidNumber');
  assert.equal(parseField(s, '', numbers).key, 'inspector.required');
  assert.equal(parseField(s, '1e13', numbers).key, 'inspector.aboveMax');
  assert.equal(parseField(s, '0', numbers).key, 'inspector.belowMin');
  assert.equal(parseField({type: 'integer', default: 1}, '1.5').key, 'inspector.notInteger');
  assert.deepEqual(parseField({type: 'boolean', default: true}, false), {ok: true, value: false});
  assert.deepEqual(parseField({type: 'string', default: ''}, 'x'), {ok: true, value: 'x'});
});
test('locales: pt-BR/en/es have the same keys and placeholders; used keys exist', () => {
  const L = JSON.parse(readFileSync(new URL('../experiments/circuit-editor/locales.json', import.meta.url), 'utf8'));
  const ph = (s) => (s.match(/\{\w+\}/g) ?? []).sort().join();
  for (const lang of ['pt-BR', 'es']) {
    assert.deepEqual(Object.keys(L[lang]).sort(), Object.keys(L.en).sort(), lang);
    for (const k of Object.keys(L.en)) assert.equal(ph(L[lang][k]), ph(L.en[k]), `${lang}:${k}`);
  }
  const src = ['assets/js/editor/view/editor-view.js', 'assets/js/editor/view/inspector.js', 'assets/js/editor/view/context-menu-model.js', 'experiments/circuit-editor/app.js', 'experiments/circuit-editor/index.html']
    .map((f) => readFileSync(new URL('../' + f, import.meta.url), 'utf8')).join('\n');
  const keys = new Set([...src.matchAll(/\btr?\('([\w.-]+)'/g)].map((m) => m[1]).concat([...src.matchAll(/(?:labelKey|key): '([\w.]+)'/g)].map((m) => m[1]),
    [...src.matchAll(/data-m(?:-tip|-aria)?="(\w+)"/g)].map((m) => m[1])));
  for (const k of keys) if (!k.endsWith('.')) assert.ok(k in L.en, 'missing locale key ' + k);
  for (const [tn, d] of Object.entries(analogDomain.types)) {
    assert.ok('type.' + tn in L.en || d.status === 'visual-only', 'type.' + tn);
    for (const [pn, ps] of Object.entries(d.params)) {
      if (ps.hidden) continue;
      assert.ok('param.' + pn in L.en || `param.${tn}.${pn}` in L.en, 'param.' + pn);   // a type may name its own parameters (param.<type>.<name>, inspector.js)
      for (const o of ps.options ?? []) assert.ok('opt.' + o in L.en || `opt.${pn}.${o}` in L.en || `opt.${tn}.${o}` in L.en, 'opt.' + o);
    }
  }
  for (const c of ['domain-mismatch', 'kind-mismatch', 'signal-direction', 'multiple-drivers', 'duplicate-wire', 'same-endpoint', 'domain-rule']) assert.ok('reason.' + c in L.en);
});
test('fitBox honours a minimum world width', () => {
  assert.equal(fitBox({x: 0, y: 0, w: 100, h: 50}, 800, 400, 0, 360).w, 360);
});
