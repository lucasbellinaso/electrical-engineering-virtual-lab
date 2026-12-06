import test from 'node:test';
import assert from 'node:assert/strict';
import {layoutLabelLines, chooseLabelPlacement} from '../assets/js/editor/view/interaction.js';
import {createRegistry, createDocument, displayOf} from '../assets/js/editor/document.js';
import {createCommandStack} from '../assets/js/editor/commands.js';
import {analogDomain, buildNetlist} from '../assets/js/editor/domains/analog.js';
import {parseNetlistText, applyNetlistText} from '../assets/js/editor/domains/analog-sync.js';

test('vertical component: one item per line, stacked', () => {
  const r = layoutLabelLines(['C1', '10uF', 'ic=0'], {x: 0, y: 0, w: 20, h: 60});
  assert.deepEqual(r.lines, ['C1', '10uF', 'ic=0']);
  assert.equal(r.size.h, 3 * r.lineHeight);
});
test('horizontal component: items share a line up to the width + 1 grid step each side, then wrap', () => {
  const box = {x: 0, y: 0, w: 60, h: 20};
  assert.deepEqual(layoutLabelLines(['R1', '1kΩ'], box).lines, ['R1 1kΩ']);
  const r = layoutLabelLines(['R1', '1kΩ', 'tolerance=5%', 'power=0.25W'], box);
  assert.ok(r.lines.length >= 2 && r.lines[0].startsWith('R1'));
  assert.ok(r.lines.every((l, i) => i === 0 && !l.includes(' ') || l.length * 11 * 0.58 + 4 <= 80 || !l.includes(' ')));
  assert.equal(layoutLabelLines([], box).lines.length, 0);
});
test('a forced side is the only candidate', () => {
  const p = chooseLabelPlacement({x: 0, y: 0, w: 20, h: 60}, {w: 30, h: 13}, {}, {sides: ['left']});
  assert.equal(p.side, 'left');
});
test('display.pos: command, text layout line and round trip', () => {
  const registry = createRegistry([analogDomain]), doc = createDocument({domain: 'analog', registry}), cs = createCommandStack(doc);
  cs.addComponent({type: 'resistor', position: {x: 100, y: 100}});
  assert.equal(displayOf(doc.getComponent('R1')).pos, 'auto');
  cs.setDisplay('R1', {pos: 'right'});
  assert.deepEqual(doc.getComponent('R1').display, {pos: 'right'});
  const text = buildNetlist(doc, {layout: true}).text;
  assert.match(text, /^\* @display R1 pos=right$/m);
  const doc2 = createDocument({domain: 'analog', registry}), cs2 = createCommandStack(doc2);
  assert.ok(applyNetlistText(cs2, text).ok);
  assert.equal(doc2.getComponent('R1').display.pos, 'right');
  cs.setDisplay('R1', {pos: 'auto'});
  assert.equal(doc.getComponent('R1').display, undefined);
  assert.throws(() => cs.setDisplay('R1', {pos: 'diagonal'}));
});
