import test from 'node:test';
import assert from 'node:assert/strict';
import {displayTex, exprTex, polyTex, addLabel, labelScale} from '../assets/js/editor/domains/fastsim-tex.js';

test('display text preserves mixed math and escapes plain text', () => {
  assert.equal(displayTex('Gain $K_1$'), '\\text{Gain }{K_1}');
  assert.equal(displayTex('cost 50%'), '\\text{cost 50\\%}');
  assert.doesNotThrow(() => displayTex('unclosed $x'));
});

test('expression and polynomial sources remain mathematical', () => {
  assert.equal(exprTex('2*x'), '2\\cdot\\,x');
  assert.equal(polyTex('[1 2 3]'), 's^{2}+2s+3');
});

test('fallback labels respect the minimum size without compressing glyphs', () => {
  const node = () => ({
    attrs: {}, children: [],
    setAttribute(k, v) { this.attrs[k] = v; },
    appendChild(n) { this.children.push(n); },
  });
  const doc = {createElementNS: node};
  const parent = node();
  const label = addLabel(doc, parent, {text: 'long label', size: 5, transform: 'translate(0 0)', maxWidth: 20});
  assert.equal(label.children[0].attrs['font-size'], '8');
  assert.equal(label.children[0].attrs.textLength, undefined);
});

test('fitting never reduces the rendered em below eight pixels', () => {
  for (const size of [8, 10, 14]) {
    const scale = labelScale(size, 1000, 100, 20, 10);
    assert.ok(size * 1.08 * scale >= 8);
  }
});
