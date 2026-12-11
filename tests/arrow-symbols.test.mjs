import test from 'node:test';
import assert from 'node:assert/strict';
import {openArrow, hasInputArrows, ARROW_LEN, ARROW_WIDTH} from '../assets/js/editor/arrow-symbols.js';
import {blockHasArrows} from '../assets/js/editor/block-symbols.js';

test('open arrowhead: two strokes in a V, 6 px long and 7 px wide, pointing along the given direction', () => {
  assert.equal(ARROW_LEN, 6); assert.equal(ARROW_WIDTH, 7);
  assert.equal(openArrow(10, 0), 'M4 -3.5L10 0L4 3.5');            // to the right
  assert.equal(openArrow(30, 12, 0, -1), 'M26.5 18L30 12L33.5 18');   // upwards (an input from below)
  assert.equal(openArrow(30, -12, 0, 1), 'M33.5 -18L30 -12L26.5 -18'); // downwards
  assert.doesNotMatch(openArrow(10, 0), /Z/);
});
test('inputs only: NOT and the logic gates have no arrows, every other block (gain triangle, comparator, latches) has them', () => {
  for (const s of ['not', 'and', 'nand', 'or', 'nor', 'xor', 'xnor', 'logic']) assert.equal(hasInputArrows(s), false, s);
  for (const s of ['gain', 'comparator', 'sum', 'integrator', 'transfer']) assert.equal(hasInputArrows(s), true, s);
  assert.equal(blockHasArrows('comparator'), true); assert.equal(blockHasArrows('not'), false);
});
test('Fast Sim draws the same open head on its signal inputs and none on NOT / logic gates (no filled polygon any more)', async () => {
  const {createRegistry} = await import('../assets/js/editor/document.js');
  const fs = await import('../assets/js/editor/domains/fastsim.js'), view = await import('../assets/js/editor/domains/fastsim-view.js');
  const dom = fs.fastsimDomain ?? Object.values(fs).find((v) => v?.id === fs.FASTSIM_DOMAIN_ID);
  const registry = createRegistry([dom]);
  const arrows = (type) => {
    const d = registry.getType(type), params = Object.fromEntries(Object.entries(d.params).map(([k, sc]) => [k, sc.default]));
    const fake = {createElementNS: (ns, tag) => ({tag, attrs: {}, children: [], style: {}, setAttribute(k, v) { this.attrs[k] = v; }, append(...c) { this.children.push(...c); }, appendChild(c) { this.children.push(c); return c; }, set textContent(v) { this.text = v; }})};
    const out = view.fastsimSymbolRenderer({id: 'P', type, domainId: d.domainId, position: {x: 0, y: 0}, rotation: 0, mirror: false, params}, {document: fake});
    const all = []; const walk = (n) => { all.push(n); for (const c of n.children ?? []) walk(c); };
    walk(out.node); return all.filter((n) => String(n.attrs?.class ?? '').includes('fs-arrow'));
  };
  const gain = arrows('gain');
  assert.ok(gain.length >= 1 && gain.every((n) => n.tag === 'path' && !/Z/.test(n.attrs.d)), 'gain: open arrow(s) on the input');
  assert.equal(arrows('not').length, 0, 'NOT: no arrow'); assert.equal(arrows('logic').length, 0, 'logic gate: no arrow');
});
