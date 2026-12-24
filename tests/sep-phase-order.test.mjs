// Ordem das fases (Conversores): o bloco liga o condutor i do feixe de entrada ao condutor order[i] do feixe de saída; só desenho, a rede do simulador vem da permutação.
import test from 'node:test';
import assert from 'node:assert/strict';
import {createRegistry, createDocument} from '../assets/js/editor/document.js';
import {createCommandStack} from '../assets/js/editor/commands.js';
import {fastsimDomain} from '../assets/js/editor/domains/fastsim.js';
import {toNetlist} from '../assets/js/fastsim/model.js';

function build(order, {chain = false} = {}) {
  const registry = createRegistry([fastsimDomain]), doc = createDocument({domain: fastsimDomain.id, registry}), s = createCommandStack(doc);
  const pin = (componentId, portId) => ({componentId, portId});
  const J = s.addComponent({type: 'mux', position: {x: 100, y: 100}, params: {n: 3, as: 'bundle', conductors: 'ABC'}});
  const S = s.addComponent({type: 'demux', position: {x: 500, y: 100}, params: {n: 3, as: 'bundle', conductors: 'ABC'}});
  const Po = s.addComponent({type: 'phase_order', position: {x: 300, y: 100}, params: {order}});
  const left = ['a', 'b', 'c'].map((n, i) => s.addComponent({type: 'resistor', position: {x: 20, y: 100 + 60 * i}}));
  const right = ['a', 'b', 'c'].map((n, i) => s.addComponent({type: 'resistor', position: {x: 640, y: 100 + 60 * i}}));
  left.forEach((r, i) => s.addWire({from: pin(r, 'p'), to: pin(J, 'u' + (i + 1))}));
  right.forEach((r, i) => s.addWire({from: pin(r, 'p'), to: pin(S, 'y' + (i + 1))}));
  if (chain) {   // two blocks in series: ACB then ACB is the identity
    const P2 = s.addComponent({type: 'phase_order', position: {x: 400, y: 100}, params: {order}});
    s.addWire({from: pin(J, 'y'), to: pin(Po, 'u')}); s.addWire({from: pin(Po, 'y'), to: pin(P2, 'u')}); s.addWire({from: pin(P2, 'y'), to: pin(S, 'u')});
  } else { s.addWire({from: pin(J, 'y'), to: pin(Po, 'u')}); s.addWire({from: pin(Po, 'y'), to: pin(S, 'u')}); }
  const net = toNetlist({diagram: doc.toJSON()});
  const netOf = (id) => net.components.find((c) => c.id === id).ports.p;
  return {left, right, netOf, net};
}

test('a ordem das fases liga o condutor i da entrada ao condutor order[i] da saída', () => {
  for (const order of ['ACB', 'BAC', 'BCA', 'CAB', 'CBA']) {
    const {left, right, netOf} = build(order);
    left.forEach((r, i) => assert.equal(netOf(r), netOf(right['ABC'.indexOf(order[i])]), `${order}: condutor ${'ABC'[i]} da entrada vai a ${order[i]} da saída`));
    assert.equal(new Set([...left, ...right].map(netOf)).size, 3, `${order}: três redes, uma por condutor`);
  }
});
test('o bloco é só desenho: não vira componente do simulador', () => {
  assert.ok(!build('ACB').net.components.some((c) => c.type === 'phase_order'));
});
test('dois blocos em série compõem as permutações (ACB duas vezes é a identidade; BCA duas vezes é CAB)', () => {
  const id = build('ACB', {chain: true});
  id.left.forEach((r, i) => assert.equal(id.netOf(r), id.netOf(id.right[i])));
  const twice = build('BCA', {chain: true});
  twice.left.forEach((r, i) => assert.equal(twice.netOf(r), twice.netOf(twice.right['ABC'.indexOf('CAB'[i])])));
});
