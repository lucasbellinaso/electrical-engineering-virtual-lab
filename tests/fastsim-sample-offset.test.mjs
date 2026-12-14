// The instant of the first sample is edited only on the zero-order hold and the sampler; the other sampled blocks keep it, hidden.
import test from 'node:test';
import assert from 'node:assert/strict';
import {FASTSIM_CATEGORIES, fastsimDomain} from '../assets/js/editor/domains/fastsim.js';
import {createDocument, createRegistry} from '../assets/js/editor/document.js';
import {createCommandStack} from '../assets/js/editor/commands.js';

test('only the zero-order hold and the sampler show the sampling offset', () => {
  const shown = FASTSIM_CATEGORIES.flatMap((c) => c.types).filter((type) => {
    const offset = fastsimDomain.types[type].params?.offset;
    return offset?.unit === 's' && !offset.hidden;
  });
  assert.deepEqual(shown.sort(), ['sampler', 'zoh']);
});

test('a saved offset stays in the blocks that hide it', () => {
  const doc = createDocument({registry: createRegistry([fastsimDomain])}), stack = createCommandStack(doc);
  stack.transaction('x', (s) => s.addComponent({type: 'delay', position: {x: 0, y: 0}, rotation: 0, mirror: false, params: {offset: '5e-5'}}));
  assert.equal(doc.state.components[0].params.offset, '5e-5');
});
