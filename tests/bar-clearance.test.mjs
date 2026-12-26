// Busbar clearance: a wire does not run parallel to a bar closer than two grid steps; the automatic layout and the hand routing keep it, and the rule finds the ones that do not.
import test from 'node:test';
import assert from 'node:assert/strict';
import {createFastSimRegistry} from '../assets/js/fastsim/submodel.js';
import {createDocument} from '../assets/js/editor/document.js';
import {createCommandStack} from '../assets/js/editor/commands.js';
import {routeOrthogonal} from '../assets/js/editor/view/wire-route.js';
import {barParallelClose, barAxes, BAR_CLEARANCE} from '../assets/js/editor/bar-clearance.js';

const reg = createFastSimRegistry();
const scene = () => {
  const doc = createDocument({registry: reg, domain: 'fastsim'}), st = createCommandStack(doc);
  const bus = st.addComponent({type: 'busbar', position: {x: 200, y: 200}, params: {length: 160}});
  const load = (x, y) => st.addComponent({type: 'demux', position: {x, y}, params: {n: 3, as: 'bundle', conductors: 'ABC'}});
  return {doc, st, bus, load};
};
const at = (c, p) => ({componentId: c, portId: p});

test('eixo da barra: dos pinos, um passo de grade além do primeiro e do último, na altura 20 do símbolo', () => {
  const {doc, bus} = scene();
  assert.deepEqual(barAxes(doc.state, reg), [{id: bus, a: {x: 200, y: 220}, b: {x: 360, y: 220}}]);
});

test('fio que corre ao lado da barra a menos de 20 px é apontado; o que a cruza ou sai dela não', () => {
  const {doc, st, bus, load} = scene();
  const a = load(100, 300), b = load(400, 100), c = load(100, 100);
  st.addWire({from: at(bus, 'U4b'), to: at(a, 'u'), vertices: [{x: 240, y: 230}, {x: 150, y: 230}]});   // 10 px below the axis, along it
  st.addWire({from: at(bus, 'U12t'), to: at(b, 'u'), vertices: [{x: 320, y: 120}]});                    // leaves upwards and goes away
  assert.deepEqual(barParallelClose(doc.state, reg).map((x) => [x.wire, x.bar, x.distance]), [['W1', bus, 10]]);
  assert.equal(BAR_CLEARANCE, 20);
  st.addWire({from: at(bus, 'U8t'), to: at(c, 'u'), vertices: [{x: 280, y: 200}, {x: 160, y: 200}]});     // 20 px above: allowed
  assert.deepEqual(barParallelClose(doc.state, reg).map((x) => x.wire), ['W1']);
});

test('roteamento à mão: saindo de um pino da barra com a perna de 20 px, o fio não corre ao lado da barra', () => {
  const {doc, st, bus, load} = scene();
  const a = load(100, 190), pin = doc.ports(bus).find((p) => p.id === 'U8b'), end = doc.ports(a).find((p) => p.id === 'u').position;
  const r = routeOrthogonal(end, pin.position, {grid: 10, lead: 20, startDir: null, endDir: pin.dir});
  st.addWire({from: at(a, 'u'), to: at(bus, 'U8b'), vertices: r.points.slice(1, -1)});
  assert.deepEqual(barParallelClose(doc.state, reg), [], JSON.stringify(r.points));
  // com a perna padrão de 10 px o mesmo fio passa a 10 px da barra: é o que a perna de 20 px evita
  const short = routeOrthogonal(end, pin.position, {grid: 10, lead: 10, startDir: null, endDir: pin.dir}), d2 = createDocument({registry: reg, domain: 'fastsim'}), s2 = createCommandStack(d2);
  const b2 = s2.addComponent({type: 'busbar', position: {x: 200, y: 200}, params: {length: 160}}), a2 = s2.addComponent({type: 'demux', position: {x: 100, y: 190}, params: {n: 3, as: 'bundle', conductors: 'ABC'}});
  s2.addWire({from: at(a2, 'u'), to: at(b2, 'U8b'), vertices: short.points.slice(1, -1)});
  assert.equal(barParallelClose(d2.state, reg).length, 1, JSON.stringify(short.points));
});
