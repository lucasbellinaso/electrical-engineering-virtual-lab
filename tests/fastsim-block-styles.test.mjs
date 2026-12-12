import test from 'node:test';
import assert from 'node:assert/strict';
import {createRegistry} from '../assets/js/editor/document.js';
import {fastsimDomain} from '../assets/js/editor/domains/fastsim.js';
import {BLOCK_SYMBOL_STYLES} from '../assets/js/editor/block-symbols.js';

test('Fast Sim gain and sum have the same graphic variants as the EEVL Spice blocks (default first, positional value stays first)', () => {
  const registry = createRegistry([fastsimDomain]);
  for (const [type, shape] of [['gain', 'gain'], ['sum', 'sum']]) {
    const d = registry.getType(type), s = d.params.symbolStyle;
    assert.deepEqual([...s.options].sort(), [...BLOCK_SYMBOL_STYLES[shape]].sort(), type);
    assert.equal(s.default, s.options[0]);
    assert.notEqual(Object.keys(d.params)[0], 'symbolStyle');
  }
});
