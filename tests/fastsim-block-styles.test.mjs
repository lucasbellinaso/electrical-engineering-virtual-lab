import test from 'node:test';
import assert from 'node:assert/strict';
import {createRegistry} from '../assets/js/editor/document.js';
import {fastsimDomain, getSpec, sumLayout} from '../assets/js/editor/domains/fastsim.js';
import {BLOCK_SYMBOL_STYLES} from '../assets/js/editor/block-symbols.js';

test('Fast Sim gain and sum have the same graphic variants as the EEVL Spice blocks (default first, positional value stays first)', () => {
  const registry = createRegistry([fastsimDomain]);
  for (const [type, shape] of [['gain', 'gain'], ['sum', 'sum']]) {
    const d = registry.getType(type), s = d.params.symbolStyle;
    assert.deepEqual([...s.options].sort(), [...BLOCK_SYMBOL_STYLES[shape], ...(type === 'sum' ? ['circle-sigma'] : [])].sort(), type);   // the Σ circle with one vector input is Fast Sim only
    assert.equal(s.default, s.options[0]);
    assert.notEqual(Object.keys(d.params)[0], 'symbolStyle');
  }
});

test('Fast Sim sum: five layouts, the layout defines the inputs, old files get the nearest layout', () => {
  const ids = (p) => getSpec('sum', p).ports.filter((q) => q.kind === 'in' || q.id.startsWith('u')).map((q) => [q.id, q.offset.x, q.offset.y]);
  assert.deepEqual(ids({signs: '+-', symbolStyle: 'circle'}), [['u1', 0, 30], ['u2', 40, 60]]);
  assert.deepEqual(ids({signs: '+-', symbolStyle: 'circle-tb'}), [['u1', 40, 0], ['u2', 40, 60]]);
  assert.deepEqual(ids({signs: '+-+', symbolStyle: 'circle3'}), [['u1', 0, 30], ['u2', 40, 60], ['u3', 40, 0]]);
  assert.deepEqual(ids({signs: '+', over: 'elements', symbolStyle: 'circle-sigma'}), [['u1', 0, 30]]);
  // nearest layout for a count that does not fit
  assert.equal(sumLayout({signs: '+-+', symbolStyle: 'circle'}), 'circle3');
  assert.equal(sumLayout({signs: '+-+-', symbolStyle: 'circle'}), 'box');
  assert.equal(sumLayout({signs: '+', over: 'elements'}), 'circle-sigma');
  assert.equal(sumLayout({signs: '++', symbolStyle: 'box'}), 'box');
});

test('Fast Sim sum: choosing a layout sets the signs and `over`; changing them picks the layout', () => {
  const d = createRegistry([fastsimDomain]).getType('sum');
  assert.deepEqual(d.derive({signs: '+-+-', over: 'ports', symbolStyle: 'circle'}, 'symbolStyle'), {set: {signs: '+-', over: 'ports'}});
  assert.deepEqual(d.derive({signs: '+-', over: 'ports', symbolStyle: 'circle-sigma'}, 'symbolStyle'), {set: {signs: '+', over: 'elements'}});
  assert.deepEqual(d.derive({signs: '+', over: 'elements', symbolStyle: 'circle'}, 'over').set?.symbolStyle, 'circle-sigma');
});
