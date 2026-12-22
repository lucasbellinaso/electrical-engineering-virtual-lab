// Etapa U2b: marcas do fio agrupado (geometria pura) e derivações sobre o fio agrupado.
import test from 'node:test';
import assert from 'node:assert/strict';
import {conductorMarks, MIN_MARK_SEGMENT} from '../assets/js/editor/view/conductor-marks.js';
import {createFastSimRegistry} from '../assets/js/fastsim/submodel.js';
import {fromJSON, createDocument, checkConnection, computeNets} from '../assets/js/editor/document.js';
import {createCommandStack} from '../assets/js/editor/commands.js';

const near = (a, b) => Math.abs(a - b) < 1e-9;

test('uma marca por condutor, no meio do trecho mais longo, e etiqueta do conjunto', () => {
  for (const [set, n] of [['ABC', 3], ['ABCN', 4], ['AB', 2], ['A', 1]]) {
    const m = conductorMarks([{x: 0, y: 0}, {x: 100, y: 0}], set);
    assert.equal(m.ticks.length, n, set);
    assert.equal(m.label.text, set);
    assert.ok(near(m.label.x, 50));
    // todas as marcas são paralelas e oblíquas (nem perpendiculares nem paralelas ao fio)
    const dirs = m.ticks.map((t) => [t.x2 - t.x1, t.y2 - t.y1]);
    for (const d of dirs) { assert.ok(near(d[0], dirs[0][0]) && near(d[1], dirs[0][1])); assert.ok(d[0] !== 0 && d[1] !== 0); }
    // centradas no meio do fio
    const cx = m.ticks.reduce((s, t) => s + (t.x1 + t.x2) / 2, 0) / n;
    assert.ok(near(cx, 50), set);
  }
});

test('o trecho mais longo da polilinha recebe as marcas; fio curto ou inválido não', () => {
  const m = conductorMarks([{x: 0, y: 0}, {x: 20, y: 0}, {x: 20, y: 120}], 'ABC');
  assert.ok(near(m.label.x - 0, m.label.x) && m.ticks.every((t) => near((t.x1 + t.x2) / 2, 20)));   // trecho vertical em x = 20
  assert.ok(m.ticks.every((t) => (t.y1 + t.y2) / 2 > 0 && (t.y1 + t.y2) / 2 < 120));
  assert.equal(conductorMarks([{x: 0, y: 0}, {x: MIN_MARK_SEGMENT - 1, y: 0}], 'ABC'), null);
  assert.equal(conductorMarks([{x: 0, y: 0}, {x: 0, y: 0}], 'ABC'), null);
  assert.equal(conductorMarks([{x: 0, y: 0}], 'ABC'), null);
  for (const bad of ['', 'AAB', 'X', null, undefined]) assert.equal(conductorMarks([{x: 0, y: 0}, {x: 100, y: 0}], bad), null, String(bad));
});

test('a etiqueta fica de um lado do fio, sem cobrir as marcas', () => {
  const h = conductorMarks([{x: 0, y: 50}, {x: 100, y: 50}], 'ABC');
  assert.ok(h.label.y < 50 - 5);                                       // acima do fio horizontal
  const v = conductorMarks([{x: 50, y: 0}, {x: 50, y: 100}], 'ABC');
  assert.ok(v.label.x > 50 && near(v.label.y - 4, 50));              // à direita do fio vertical
  assert.equal(v.label.anchor, 'start');                              // cresce para longe do fio: ABCN não cobre as marcas
  assert.equal(h.label.anchor, 'middle');
  const vn = conductorMarks([{x: 50, y: 0}, {x: 50, y: 100}], 'ABCN');
  assert.equal(vn.label.anchor, 'start');
  for (const t of vn.ticks) assert.ok(vn.label.x > Math.max(t.x1, t.x2), 'a etiqueta começa depois da maior extensão horizontal das marcas');
  const vl = conductorMarks([{x: 50, y: 100}, {x: 50, y: 0}], 'ABCN');   // fio desenhado de baixo para cima: mesmo lado
  assert.ok(vl.label.x > 50 && vl.label.anchor === 'start');
  for (const t of h.ticks) assert.ok(Math.min(t.y1, t.y2) >= 50 - 5 - 1e-9 && Math.max(t.y1, t.y2) <= 50 + 5 + 1e-9);
});

test('determinismo: a mesma entrada dá as mesmas marcas', () => {
  const p = [{x: 10, y: 10}, {x: 90, y: 10}];
  assert.deepEqual(conductorMarks(p, 'ABCN'), conductorMarks(p, 'ABCN'));
});

const reg = createFastSimRegistry();
const e = (c, p) => ({componentId: c, portId: p});
const mk = (id, type, x, params) => ({id, type, domainId: reg.getType(type).domainId, position: {x, y: 0}, rotation: 0, mirror: false,
  params: {...Object.fromEntries(Object.entries(reg.getType(type).params).map(([k, s]) => [k, s.default])), ...params}});

test('derivação (junção) sobre fio agrupado mantém o conjunto da rede; conjunto diferente é recusado', () => {
  const comps = [mk('B', 'mux', 0, {n: 3, as: 'bundle', conductors: 'ABC'}), mk('U1', 'demux', 400, {n: 3, as: 'bundle', conductors: 'ABC'}),
    mk('U2', 'demux', 600, {n: 3, as: 'bundle', conductors: 'ABC'}), mk('N', 'demux', 800, {n: 4, as: 'bundle', conductors: 'ABCN'})];
  const d = {format: 'eevl-editor-document', version: 4, domain: 'fastsim', components: comps, junctions: [], wires: [], meta: {}, counters: {component: {}, wire: 0, junction: 0}};
  const doc = createDocument({registry: reg, state: fromJSON(d, reg).state}), st = createCommandStack(doc);
  const j = st.addJunction({position: {x: 300, y: 200}});
  st.addWire({from: e('B', 'y'), to: {junctionId: j}});
  st.addWire({from: {junctionId: j}, to: e('U1', 'u')});
  st.addWire({from: {junctionId: j}, to: e('U2', 'u')});
  const nets = computeNets(doc.state, reg), net = nets.find((n) => n.ports.some((p) => p.componentId === 'B' && p.portId === 'y'));
  assert.equal(net.kind, 'bundle');
  assert.equal(net.domain, 'b.e#ABC');
  assert.equal(net.ports.length, 3);
  const r = checkConnection(doc.state, reg, {junctionId: j}, e('N', 'u'));
  assert.deepEqual([r.ok, r.code], [false, 'bundle-mismatch']);
  assert.match(r.reason, /b\.e#ABC, b\.e#ABCN/);
});
