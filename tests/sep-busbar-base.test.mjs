// Tensão de base de uma barra desenhada (busbar): as propriedades da barra e o painel "Bases e zonas" usam a mesma lista `bases` da região.
import test from 'node:test';
import assert from 'node:assert/strict';
import {portsOf, fromJSON, descriptorPorts} from '../assets/js/editor/document.js';
import {createFastSimRegistry} from '../assets/js/fastsim/submodel.js';
import {toNetlist} from '../assets/js/fastsim/model.js';
import {regionsOfState, regionFromComponent} from '../assets/js/editor/region-component.js';
import {basesReport} from '../assets/js/editor/region-bases-model.js';
import {busbarPins, busbarNamer, busbarBaseInfo, basesWithBusbar} from '../assets/js/editor/busbar-base.js';

const reg = createFastSimRegistry(), str = (o) => Object.fromEntries(Object.entries(o).map(([k, v]) => [k, String(v)]));
const comp = (id, type, x, y, params = {}, o = {}) => ({id, type, domainId: reg.getType(type).domainId, position: {x, y}, rotation: 0, mirror: false, ...o,
  params: {...Object.fromEntries(Object.entries(reg.getType(type).params).map(([k, p]) => [k, p.default])), ...params}});
const uni = (o) => ({...str(o), view: 'uni'}), bar = {rotation: 90};
const isElectrical = (type, pin, params) => { const d = reg.hasType(type) ? reg.getType(type) : null; return !!d && descriptorPorts(d, params).some((p) => p.id === pin && p.domain === 'electrical'); };
function model(regionParams = {}) {
  const pinOf = reg.getType('ground').ports[0].offset;
  const components = [comp('EQ1', 'equivalent_grid', 100, 190, uni({Vn: 69000, Scc: 1e9, xr: 10})), comp('G1', 'ground', 130 - pinOf.x, 270 - pinOf.y), comp('BB1', 'busbar', 260, 200, {}, bar),
    comp('T1', 'transformer3ph', 320, 170, uni({conn1: 'D', conn2: 'Y', n1: 69000, n2: 7967.434, r1: 3.6, ll1: 0.11, r2: 0.05, ll2: 1.5e-3, lm: 200})), comp('G2', 'ground', 400 - pinOf.x, 270 - pinOf.y), comp('BB2', 'busbar', 540, 200, {}, bar),
    comp('LN1', 'line', 620, 170, uni({lineModel: 'series', len: 5, R1: 0.12, L1: 1e-3, R0: 0.35, L0: 3e-3}))];
  components.push(comp('SEP1', 'sep_region', 60, 90, {members: JSON.stringify(components.map((c) => c.id)), S_base: 10e6, width: 1160, height: 400, ...regionParams}));
  const at = (id) => portsOf(reg, components.find((c) => c.id === id));
  const wires = [['EQ1.S', 'BB1.U2b'], ['BB1.U2t', 'T1.H'], ['T1.X', 'BB2.U2b'], ['BB2.U2t', 'LN1.P']].map((pair, k) => {
    const [from, to] = pair.map((r) => ({componentId: r.split('.')[0], portId: r.split('.')[1]})), [a, b] = [from, to].map((e) => at(e.componentId).find((q) => q.id === e.portId).position);
    return {id: `W${k + 1}`, from, to, vertices: a.x === b.x || a.y === b.y ? [] : [{x: a.x + 40, y: a.y}, {x: a.x + 40, y: b.y}]};
  });
  return {format: 'eevl-editor-document', version: 4, domain: 'fastsim', components, junctions: [], wires, meta: {}, counters: {component: {}, wire: 0, junction: 0}};
}
const open = (regionParams) => {
  const diagram = model(regionParams), {state} = fromJSON(diagram, reg), netlist = toNetlist({diagram}, reg, {live: true});
  const regions = regionsOfState(state).regions, reportOf = (r) => basesReport(r, netlist, {isElectrical});
  return {state, netlist, regions, reportOf, info: (id) => busbarBaseInfo(state, reg, id, {regions, netlist, reportOf})};
};

test('a barra desenhada nomeia os pinos de fase A dos componentes ligados a ela', () => {
  const {state} = open();
  assert.deepEqual(busbarPins(state, reg, 'BB1').sort(), ['EQ1.a', 'T1.A']);
  assert.deepEqual(busbarPins(state, reg, 'BB2').sort(), ['LN1.a', 'T1.a']);
  assert.deepEqual(busbarPins(state, reg, 'NOPE'), []);
});

test('sem base declarada a barra não tem Vb; a base manual gravada pela barra vale para a zona e aparece no painel', () => {
  const o = open({anchor: 'EQ1.a', V_base: 69e3});
  const before = o.info('BB2');
  assert.equal(before.manual, null);
  assert.ok(Math.abs(before.Vb - 13800) < 50, `propagated ${before.Vb}`);   // 69 kV x 7967.434*sqrt(3)/69000 ~ 13.8 kV
  assert.equal(before.source, 'propagated');
  const text = basesWithBusbar(before.region, before, o.netlist, 13200);
  assert.deepEqual(JSON.parse(text), [`${before.pin}=13200`]);
  const r = o.regions[0], changed = {...r, base: {...r.base, points: JSON.parse(text).map((t) => ({pin: t.split('=')[0], Vb: Number(t.split('=')[1])}))}};
  const rep = basesReport(changed, o.netlist, {isElectrical});
  assert.equal(rep.messages.filter((m) => m.severity === 'error').length, 0, JSON.stringify(rep.messages));
  assert.equal(rep.pins.get(before.pin).Vb, 13200);
  assert.equal(basesWithBusbar(changed, {...before}, o.netlist, null), '[]');
});

test('a mesma barra nunca fica com duas bases: a antiga de outro pino da rede sai', () => {
  const o = open({anchor: 'EQ1.a', V_base: 69e3, bases: JSON.stringify(['T1.a=13000'])});
  const info = o.info('BB2');
  assert.equal(info.manual, 13000);
  assert.deepEqual(JSON.parse(basesWithBusbar(info.region, info, o.netlist, 13500)), [`${info.pin}=13500`]);
});

test('barra sem região: sem região nem pino de base', () => {
  const o = open();
  const none = busbarBaseInfo(o.state, reg, 'BB1', {regions: [], netlist: o.netlist, reportOf: o.reportOf});
  assert.equal(none.region, null);
});

test('busbarNamer: os pinos da rede da barra levam o nome dela', () => {
  const o = open(), name = busbarNamer(o.state, reg, o.netlist);
  assert.equal(name('EQ1.a'), 'BB1'); assert.equal(name('T1.A'), 'BB1'); assert.equal(name('T1.a'), 'BB2'); assert.equal(name('T1.B'), null);   // só a fase A leva o nome assert.equal(name('G1.p'), null);
});

test('barra desconectada fica sem região e sem pino; duas barras na mesma rede dividem a mesma base manual', () => {
  const diagram = model({anchor: 'EQ1.a', V_base: 69e3});
  const lone = comp('BB9', 'busbar', 700, 300, {}, bar), twin = comp('BB8', 'busbar', 260, 320, {}, bar);
  diagram.components.push(lone, twin);
  const tpin = portsOf(reg, twin), epin = portsOf(reg, diagram.components.find((c) => c.id === 'EQ1')).find((q) => q.id === 'S').position;
  diagram.wires.push({id: 'W9', from: {componentId: 'EQ1', portId: 'S'}, to: {componentId: 'BB8', portId: 'U2t'}, vertices: [{x: epin.x, y: tpin.find((q) => q.id === 'U2t').position.y}]});
  const {state} = fromJSON(diagram, reg), netlist = toNetlist({diagram}, reg, {live: true}), regions = regionsOfState(state).regions, reportOf = (r) => basesReport(r, netlist, {isElectrical});
  const info = (id) => busbarBaseInfo(state, reg, id, {regions, netlist, reportOf});
  assert.equal(info('BB9').region, null);
  assert.equal(info('BB9').pin, null);
  const a = info('BB1'), b = info('BB8');
  assert.equal(b.pin, a.pin);   // a mesma rede nomeia a mesma barra: um só valor para as duas
  const name = busbarNamer(state, reg, netlist);
  assert.equal(name(a.pin), 'BB1');
});
