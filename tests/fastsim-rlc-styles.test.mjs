import test from 'node:test';
import assert from 'node:assert/strict';
import {createRegistry} from '../assets/js/editor/document.js';
import {fastsimDomain} from '../assets/js/editor/domains/fastsim.js';

test('Fast Sim R, L, C: same symbol styles as EEVL Spice, default first, workspace value stays the first parameter', () => {
  const registry = createRegistry([fastsimDomain]);
  const styles = {resistor: ['zigzag', 'rectangle'], capacitor: ['parallel-plates', 'polarized'], inductor: ['air-core', 'iron-core']};
  for (const [type, options] of Object.entries(styles)) {
    const d = registry.getType(type), s = d.params.symbolStyle;
    assert.deepEqual(s.options, options, type);
    assert.equal(s.default, options[0]);
    assert.notEqual(Object.keys(d.params)[0], 'symbolStyle', 'the positional value of the text model stays first');
  }
});
