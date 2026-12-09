import {test} from 'node:test';
import assert from 'node:assert/strict';
import {FIGURE_PRESETS, UNITS_PER_MM, figureBox, rulerStep} from '../assets/js/editor/view/figure-guide-geometry.js';

test('IEEE dimensions convert to canvas units at 96 units per inch', () => {
  assert.ok(Math.abs(figureBox(FIGURE_PRESETS.ieeeSingle).w - 336) < 1e-9);
  assert.equal(figureBox(FIGURE_PRESETS.ieeeDouble).w, 182 * 96 / 25.4);
  assert.equal(figureBox(FIGURE_PRESETS.ieeeSingle).h, 216 * UNITS_PER_MM);
});
test('custom dimensions and position are validated', () => {
  assert.deepEqual(figureBox({x:-10,y:20,width:25.4,height:50.8}), {x:-10,y:20,w:96,h:192});
  for (const width of [0,-1,NaN,Infinity,2001]) assert.throws(() => figureBox({width,height:10}), RangeError);
});
test('ruler tick intervals adapt to zoom', () => {
  assert.equal(rulerStep(10), 5);
  assert.equal(rulerStep(1), 50);
  assert.equal(rulerStep(.1), 500);
});
