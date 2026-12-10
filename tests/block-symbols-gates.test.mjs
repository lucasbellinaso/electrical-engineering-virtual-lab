// The body of an AND / OR family gate grows with the number of inputs: every input pin lies inside the body (it used to stay 40 px tall
// while the pins spread over 20 px per input, leaving a bare vertical bar above and below the body).
import test from 'node:test';
import assert from 'node:assert/strict';
import {blockSymbol, blockInputOffsets, blockHeight} from '../assets/js/editor/block-symbols.js';

const GATES = ['and', 'nand', 'or', 'nor', 'xor', 'xnor'];
const bodyPath = (shape, n) => blockSymbol(shape, {inputs: n}).elements.find((e) => e.tag === 'path' && /[AQ]/.test(e.attrs.d));

test('gate body height follows blockHeight(n): the half height is 20 up to 2 inputs and 10 px per input beyond', () => {
  for (const shape of GATES) {
    for (const n of [2, 3, 4, 5, 6, 8]) {
      const h = blockHeight(n) / 2, {elements, bbox} = blockSymbol(shape, {inputs: n}), d = elements.find((e) => e.tag === 'path' && /[AQ]/.test(e.attrs.d)).attrs.d;
      assert.ok(d.includes(`${-h}`) && d.includes(` ${h}`) || d.includes(`${h}`), `${shape} ${n}: body path reaches ±${h}: ${d}`);
      assert.equal(bbox.h, blockHeight(n), `${shape} ${n}: bbox`);
      for (const y of blockInputOffsets(n)) assert.ok(Math.abs(y) <= h - 10, `${shape} ${n}: pin ${y} inside the body (half height ${h})`);
    }
  }
});

test('no bare bar: AND body is a half ellipse 20 x h, and the OR family has no vertical extension lines outside the body', () => {
  for (const n of [3, 4, 6]) {
    const h = blockHeight(n) / 2;
    assert.ok(bodyPath('and', n).attrs.d.includes(`A20 ${h} `), `and ${n}`);
    const lines = blockSymbol('or', {inputs: n}).elements.filter((e) => e.tag === 'path').map((e) => e.attrs.d);
    assert.ok(!lines.some((d) => /^M10 -?\d+V-?\d+$/.test(d)), `or ${n}: no extension bar: ${lines.join(' | ')}`);
  }
});

test('2-input gates keep their previous drawing', () => {
  assert.equal(bodyPath('and', 2).attrs.d, 'M10 -20H30A20 20 0 0 1 30 20H10Z');
  assert.equal(bodyPath('or', 2).attrs.d, 'M10 -20Q34 -20 50 0Q34 20 10 20Q24 0 10 -20Z');
});
