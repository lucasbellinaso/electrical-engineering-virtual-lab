// Carga/gerador de potência constante: um só item na paleta; CC, CA monofásica e CA trifásica são os seus tipos (seletor por ícones nas propriedades).
// Cada tipo mantém o seu identificador (arquivos salvos com cpl_dc, cpl_ac1 e cpl_ac3 abrem sem migração) e a conversão leva os fios pelo papel do pino.
import test from 'node:test';
import assert from 'node:assert/strict';
import {FASTSIM_CATEGORIES, fastsimDomain} from '../assets/js/editor/domains/fastsim.js';
import {createDocument, createRegistry} from '../assets/js/editor/document.js';
import {createCommandStack} from '../assets/js/editor/commands.js';

const KINDS = ['cpl_dc', 'cpl_ac1', 'cpl_ac3'];

test('um item na paleta (cpl_dc); os três tipos são suas variantes e o prefixo é o mesmo', () => {
  const types = FASTSIM_CATEGORIES.flatMap((c) => c.types);
  assert.deepEqual(KINDS.filter((t) => types.includes(t)), ['cpl_dc']);
  const v = fastsimDomain.types.cpl_dc.variants;
  assert.deepEqual(v.options.map((o) => o.type), KINDS);
  for (const t of KINDS) { assert.equal(fastsimDomain.types[t].variants, v); assert.equal(fastsimDomain.types[t].prefix, 'CP'); }
});

function setup() {
  const registry = createRegistry([fastsimDomain]), doc = createDocument({registry}), stack = createCommandStack(doc);
  stack.transaction('x', (s) => {
    s.addComponent({type: 'vdc', position: {x: 0, y: 0}, rotation: 0, mirror: false});
    s.addComponent({type: 'cpl_dc', position: {x: 200, y: 0}, rotation: 0, mirror: false, params: {extP: true}});
    s.addComponent({type: 'constant', position: {x: 0, y: 100}, rotation: 0, mirror: false});
  });
  return {doc, stack, ids: doc.state.components.map((c) => c.id)};
}

test('a conversão leva os fios dos terminais pela ordem e os de sinal pelo próprio nome', () => {
  const {doc, stack, ids: [src, cp, sig]} = setup();
  stack.transaction('w', (s) => {
    s.addWire({from: {componentId: src, portId: 'p'}, to: {componentId: cp, portId: 'p'}});
    s.addWire({from: {componentId: src, portId: 'n'}, to: {componentId: cp, portId: 'n'}});
    s.addWire({from: {componentId: sig, portId: 'y'}, to: {componentId: cp, portId: 'P'}});
  });
  const ends = () => doc.state.wires.map((w) => `${w.to.portId}`).sort().join();
  assert.equal(ends(), 'P,n,p');
  stack.convertComponentType(cp, 'cpl_ac1');
  assert.equal(doc.state.components.find((c) => c.id === cp).type, 'cpl_ac1');
  assert.equal(ends(), 'P,a,an');
  stack.convertComponentType(cp, 'cpl_ac3');
  assert.equal(ends(), 'P,a,b');   // an → b (second terminal); a third wire to c would follow c
  stack.convertComponentType(cp, 'cpl_dc');
  assert.equal(ends(), 'P,n,p');
});
