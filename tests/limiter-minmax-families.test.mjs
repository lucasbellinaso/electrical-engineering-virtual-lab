// One palette item with icon topologies: Limiter (FastSim) and Min / Max (Spice).
import test from 'node:test';
import assert from 'node:assert/strict';
import {FASTSIM_CATEGORIES, fastsimDomain} from '../assets/js/editor/domains/fastsim.js';
import {analogDomain} from '../assets/js/editor/domains/analog.js';
import {aliasMatches} from '../assets/js/editor/palette-aliases.js';
import {createDocument, createRegistry} from '../assets/js/editor/document.js';
import {createCommandStack} from '../assets/js/editor/commands.js';

const fold = (x) => x.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase();

const KINDS = ['saturation', 'dynamic_saturation', 'rate_limiter', 'deadzone', 'relay', 'backlash'];

test('FastSim: one Nonlinearity in the palette; the six kinds are its topologies', () => {
  const types = FASTSIM_CATEGORIES.flatMap((c) => c.types);
  assert.deepEqual(KINDS.filter((t) => types.includes(t)), ['saturation']);
  assert.deepEqual(fastsimDomain.types.saturation.variants.options.map((o) => o.type), KINDS);
  for (const q of ['satur', 'limitador de derivada', 'rate', 'zona morta', 'folga', 'histerese']) assert.ok(aliasMatches('saturation', fold(q), fold), q);
});

test('changing the nonlinearity topology keeps the input and output wires', () => {
  const registry = createRegistry([fastsimDomain]), doc = createDocument({registry}), stack = createCommandStack(doc);
  stack.transaction('x', (s) => {
    s.addComponent({type: 'constant', position: {x: 0, y: 0}, rotation: 0, mirror: false});
    s.addComponent({type: 'saturation', position: {x: 200, y: 0}, rotation: 0, mirror: false});
  });
  const [src, sat] = doc.state.components.map((c) => c.id);
  stack.transaction('w', (s) => s.addWire({from: {componentId: src, portId: 'y'}, to: {componentId: sat, portId: 'u'}}));
  for (const type of [...KINDS.slice(1), 'saturation']) {
    stack.convertComponentType(sat, type);
    assert.equal(doc.getComponent(sat).type, type);
    assert.deepEqual(doc.state.wires.map((w) => w.to.portId), ['u']);
  }
});

test('Spice: Min and Max are the two topologies of one family', () => {
  for (const t of ['math_min', 'math_max']) assert.deepEqual(analogDomain.types[t].variants.options.map((o) => o.type), ['math_min', 'math_max']);
});

test('the nonlinearity has its own designator prefix (not the net labels\' one)', () => {
  const pre = fastsimDomain.types.saturation.prefix;
  const others = Object.entries(fastsimDomain.types).filter(([t]) => !KINDS.includes(t)).map(([, d]) => d.prefix);
  assert.ok(!others.includes(pre), pre);
});
