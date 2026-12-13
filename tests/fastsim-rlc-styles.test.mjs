import test from 'node:test';
import assert from 'node:assert/strict';
import {createRegistry} from '../assets/js/editor/document.js';
import {fastsimDomain} from '../assets/js/editor/domains/fastsim.js';

test('Fast Sim R, L, C: the symbol styles of EEVL Spice plus the series RL / RC drawings, default first, workspace value stays the first parameter', () => {
  const registry = createRegistry([fastsimDomain]);
  const styles = {resistor: ['zigzag', 'rectangle'], capacitor: ['parallel-plates', 'polarized', 'series-rc'], inductor: ['air-core', 'iron-core', 'series-rl']};
  for (const [type, options] of Object.entries(styles)) {
    const d = registry.getType(type), s = d.params.symbolStyle;
    assert.deepEqual(s.options, options, type);
    assert.equal(s.default, options[0]);
    assert.notEqual(Object.keys(d.params)[0], 'symbolStyle', 'the positional value of the text model stays first');
  }
});

test('Fast Sim diode: the symbol styles of the EEVL Spice diode (without the BV-based automatic one), default first', async () => {
  const registry = createRegistry([fastsimDomain]), d = registry.getType('diode');
  assert.deepEqual(d.params.symbolStyle.options, ['standard-diode', 'schottky', 'zener', 'tvs']);
  assert.equal(d.params.symbolStyle.default, 'standard-diode');
  assert.notEqual(Object.keys(d.params)[0], 'symbolStyle');
  const {analogDomain} = await import('../assets/js/editor/domains/analog.js');
  const spice = analogDomain.parameterSchema.diode.symbolStyle.values;
  for (const s of d.params.symbolStyle.options) assert.ok(spice.includes(s), s + ' exists in the Spice diode');
});
