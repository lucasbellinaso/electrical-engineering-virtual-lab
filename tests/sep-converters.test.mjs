// Conversores: Agrupar e Separar trocam de tipo mantendo o par de cada pino (A, B e C não permutam), no feixe identificado e no vetor de sinais.
import test from 'node:test';
import assert from 'node:assert/strict';
import {fastsimDomain} from '../assets/js/editor/domains/fastsim.js';
import {createRegistry, descriptorPorts} from '../assets/js/editor/document.js';

const registry = createRegistry([fastsimDomain]);

const role = fastsimDomain.types.mux.variants.role;
test('o papel de cada pino é o mesmo nos dois lados da família', () => {
  for (let i = 1; i <= 6; i++) assert.equal(role(`u${i}`, 'mux'), role(`y${i}`, 'demux'), `elemento ${i}`);
  assert.equal(role('y', 'mux'), role('u', 'demux'), 'a linha / o feixe');
  assert.notEqual(role('u1', 'mux'), role('u2', 'mux'));
  assert.deepEqual(fastsimDomain.types.demux.variants.options.map((o) => o.type), ['mux', 'demux', 'phase_order', 'phase_select']);
});
test('toda troca leva cada pino a exatamente um pino do outro tipo (feixe ABC e vetor)', () => {
  for (const params of [{n: 3, as: 'bundle', conductors: 'ABC'}, {n: 2}, {n: 4}]) {
    const pins = (type) => { const d = registry.getType(type); return descriptorPorts(d, {...Object.fromEntries(Object.entries(d.params).map(([k, s]) => [k, s.default])), ...params}).map((p) => p.id); };
    const a = pins('mux'), b = pins('demux');
    assert.equal(a.length, b.length);
    const mapped = a.map((id) => b.find((q) => role(q, 'demux') === role(id, 'mux')));
    assert.deepEqual([...mapped].sort(), [...b].sort(), JSON.stringify(params));
  }
});
