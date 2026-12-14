// One palette item with icon topologies: Limiter (FastSim) and Min / Max (Spice).
import test from 'node:test';
import assert from 'node:assert/strict';
import {FASTSIM_CATEGORIES, fastsimDomain} from '../assets/js/editor/domains/fastsim.js';
import {analogDomain} from '../assets/js/editor/domains/analog.js';
import {aliasMatches} from '../assets/js/editor/palette-aliases.js';
import {createDocument, createRegistry} from '../assets/js/editor/document.js';
import {createCommandStack} from '../assets/js/editor/commands.js';

const fold = (x) => x.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase();

test('FastSim: one Limiter in the palette; dynamic saturation and rate limiter are its topologies', () => {
  const types = FASTSIM_CATEGORIES.flatMap((c) => c.types);
  assert.ok(types.includes('saturation') && !types.includes('dynamic_saturation') && !types.includes('rate_limiter'));
  assert.deepEqual(fastsimDomain.types.saturation.variants.options.map((o) => o.type), ['saturation', 'dynamic_saturation', 'rate_limiter']);
  for (const q of ['satur', 'limitador de derivada', 'rate']) assert.ok(aliasMatches('saturation', fold(q), fold), q);
});

test('changing the limiter topology keeps the input and output wires', () => {
  const registry = createRegistry([fastsimDomain]), doc = createDocument({registry}), stack = createCommandStack(doc);
  stack.transaction('x', (s) => {
    s.addComponent({type: 'constant', position: {x: 0, y: 0}, rotation: 0, mirror: false});
    s.addComponent({type: 'saturation', position: {x: 200, y: 0}, rotation: 0, mirror: false});
  });
  const [src, sat] = doc.state.components.map((c) => c.id);
  stack.transaction('w', (s) => s.addWire({from: {componentId: src, portId: 'y'}, to: {componentId: sat, portId: 'u'}}));
  for (const type of ['dynamic_saturation', 'rate_limiter', 'saturation']) {
    stack.convertComponentType(sat, type);
    assert.equal(doc.getComponent(sat).type, type);
    assert.deepEqual(doc.state.wires.map((w) => w.to.portId), ['u']);
  }
});

test('Spice: Min and Max are the two topologies of one family', () => {
  for (const t of ['math_min', 'math_max']) assert.deepEqual(analogDomain.types[t].variants.options.map((o) => o.type), ['math_min', 'math_max']);
});

test('FastSim: relay, dead zone and backlash are one palette item', () => {
  const types = FASTSIM_CATEGORIES.flatMap((c) => c.types);
  assert.ok(types.includes('relay') && !types.includes('deadzone') && !types.includes('backlash'));
  assert.deepEqual(fastsimDomain.types.relay.variants.options.map((o) => o.type), ['relay', 'deadzone', 'backlash']);
  for (const q of ['zona morta', 'folga', 'histerese']) assert.ok(aliasMatches('relay', fold(q), fold), q);
});
