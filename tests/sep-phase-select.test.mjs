// Seletor de fase (Conversores): leva o condutor `phase` do feixe ABC ao feixe de um condutor; só desenho, a rede é a do condutor.
import test from 'node:test';
import assert from 'node:assert/strict';
import {createRegistry, createDocument} from '../assets/js/editor/document.js';
import {createCommandStack} from '../assets/js/editor/commands.js';
import {fastsimDomain} from '../assets/js/editor/domains/fastsim.js';
import {toNetlist} from '../assets/js/fastsim/model.js';

function build(phase, {order} = {}) {
  const registry = createRegistry([fastsimDomain]), doc = createDocument({domain: fastsimDomain.id, registry}), s = createCommandStack(doc);
  const pin = (componentId, portId) => ({componentId, portId});
  const J = s.addComponent({type: 'mux', position: {x: 100, y: 100}, params: {n: 3, as: 'bundle', conductors: 'ABC'}});
  const Sel = s.addComponent({type: 'phase_select', position: {x: 300, y: 100}, params: {phase}});
  const S = s.addComponent({type: 'demux', position: {x: 500, y: 100}, params: {n: 1, as: 'bundle', conductors: phase}});
  const left = [0, 1, 2].map((i) => s.addComponent({type: 'resistor', position: {x: 20, y: 100 + 60 * i}}));
  const out = s.addComponent({type: 'resistor', position: {x: 640, y: 100}});
  left.forEach((r, i) => s.addWire({from: pin(r, 'p'), to: pin(J, 'u' + (i + 1))}));
  s.addWire({from: pin(out, 'p'), to: pin(S, 'y1')});
  if (order) { const P = s.addComponent({type: 'phase_order', position: {x: 200, y: 100}, params: {order}}); s.addWire({from: pin(J, 'y'), to: pin(P, 'u')}); s.addWire({from: pin(P, 'y'), to: pin(Sel, 'u')}); }
  else s.addWire({from: pin(J, 'y'), to: pin(Sel, 'u')});
  s.addWire({from: pin(Sel, 'y'), to: pin(S, 'u')});
  const net = toNetlist({diagram: doc.toJSON()});
  return {left, out, net, netOf: (id) => net.components.find((c) => c.id === id).ports.p};
}
test('o seletor leva a fase escolhida à saída e só ela', () => {
  for (const [k, ph] of ['A', 'B', 'C'].entries()) {
    const {left, out, netOf} = build(ph);
    assert.equal(netOf(out), netOf(left[k]), `fase ${ph}`);
    left.forEach((r, i) => i !== k && assert.notEqual(netOf(out), netOf(r)));
  }
});
test('o seletor depois da ordem das fases escolhe a fase permutada', () => {
  const {left, out, netOf} = build('A', {order: 'CBA'});   // CBA: A da entrada vai a C; a fase A da saída vem do condutor C da entrada
  assert.equal(netOf(out), netOf(left[2]));
});
test('o bloco é só desenho: não vira componente do simulador', () => {
  assert.ok(!build('B').net.components.some((c) => c.type === 'phase_select'));
});
