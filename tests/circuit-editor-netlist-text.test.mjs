import test from 'node:test';
import assert from 'node:assert/strict';
import {isLayoutLine, splitLayout, mergeLayout, visibleLine, fullLine, lineKey, matchLine, minimalChange, describeDiagnostic} from '../experiments/circuit-editor/netlist-text-core.js';

const FULL = 'title\nV1 in 0 DC 5\nR1 in out 1k\n* user note\n.op\n* @pos V1 0 0 r0\n* @pos R1 10 0 r90\n* @wire W1 V1.plus R1.a 0 0 10 0\n.end\n';

test('layout lines are recognised; ordinary comments are not', () => {
  assert.ok(isLayoutLine('* @pos R1 1 2 r0') && isLayoutLine('  *@wire W1 a b') && isLayoutLine('* @label L1 out 1 2 r0'));
  assert.ok(!isLayoutLine('* user note') && !isLayoutLine('R1 a b 1') && !isLayoutLine('; @pos'));
});
test('split then merge restores the text byte for byte (generated layout sits before .end)', () => {
  const {visible, hidden} = splitLayout(FULL);
  assert.equal(hidden.length, 3);
  assert.ok(!visible.includes('@pos') && visible.includes('* user note'));
  const m = mergeLayout(visible, hidden);
  assert.equal(m.text, FULL);
  assert.deepEqual([m.insertAt, m.count], [5, 3]);
});
test('merge: edits of the visible text keep the layout lines before .end; no .end appends; CRLF is normalised', () => {
  const {hidden} = splitLayout(FULL);
  const edited = 'title\r\nV1 in 0 DC 5\r\nR1 in out 2k\r\nR9 out 0 2k\r\n.end\r\n';
  const m = mergeLayout(edited, hidden);
  assert.equal(m.text, 'title\nV1 in 0 DC 5\nR1 in out 2k\nR9 out 0 2k\n' + hidden.join('\n') + '\n.end\n');
  assert.equal(mergeLayout('t\nR1 a 0 1\n', ['* @pos R1 0 0 r0']).text, 't\nR1 a 0 1\n* @pos R1 0 0 r0\n');
  assert.equal(mergeLayout('t\n.end', []).text, 't\n.end');
  // the last .end line wins
  assert.equal(mergeLayout('t\n.end\nR1 a 0 1\n.end', ['* @pos R1 0 0 r0']).text, 't\n.end\nR1 a 0 1\n* @pos R1 0 0 r0\n.end');
});
test('line mapping between the full and the visible text', () => {
  const {visible, hidden} = splitLayout(FULL), map = mergeLayout(visible, hidden);
  assert.deepEqual(visibleLine(3, map), {line: 3, hidden: false});
  assert.deepEqual(visibleLine(7, map), {line: 5, hidden: true});     // @pos R1 (hidden) -> last visible line before
  assert.deepEqual(visibleLine(9, map), {line: 6, hidden: false});    // .end
  assert.deepEqual(visibleLine(0, map), {line: 0, hidden: false});
  assert.equal(fullLine(6, map), 9); assert.equal(fullLine(3, map), 3);
  const full = FULL.split('\n'), vis = visible.split('\n');
  for (let v = 1; v <= vis.length; v++) assert.equal(full[fullLine(v, map) - 1], vis[v - 1]);
});
test('matchLine follows a card to its new line and falls back to the clamped index', () => {
  const a = 'title\nV1 a 0 1\nR1 a b 1\nR2 b 0 1\n.end', b = 'title\nV1 a 0 1\nR9 x 0 1\nR1 a b 1\nR2 b 0 1\n.end';
  assert.equal(matchLine(a, b, 3), 4); assert.equal(matchLine(a, b, 4), 5);
  assert.equal(matchLine('t\nR1 a 0 1\nzzz', 't\nR1 a 0 1', 3), 2);
  assert.equal(lineKey('* @pos R1 1 2 r0'), '* @pos r1'); assert.equal(lineKey('.op'), '.op'); assert.equal(lineKey(''), '');
});
test('minimalChange isolates the differing middle', () => {
  assert.equal(minimalChange('abc', 'abc'), null);
  assert.deepEqual(minimalChange('R1 a b 1k\nR2', 'R1 a b 2k\nR2'), {from: 7, to: 8, insert: '2'});
  assert.deepEqual(minimalChange('', 'xy'), {from: 0, to: 0, insert: 'xy'});
  assert.deepEqual(minimalChange('aXa', 'aa'), {from: 1, to: 2, insert: ''});
  const a = 'one\ntwo\nthree', b = 'one\ntwo\nTWO\nthree', c = minimalChange(a, b);
  assert.equal(a.slice(0, c.from) + c.insert + a.slice(c.to), b);
});
test('describeDiagnostic gives key, line and the offending word; hidden lines are flagged', () => {
  const text = 'title\nR1 a 0 1xx\n.end';
  const d = describeDiagnostic({line: 2, column: 8, severity: 'error', code: 'invalid-number', message: 'Invalid number: 1xx'}, text);
  assert.deepEqual([d.line, d.key, d.params.name, d.params.token, d.hiddenLine], [2, 'nlErr.invalid-number', 'R1', '1xx', false]);
  const {visible, hidden} = splitLayout(FULL), map = mergeLayout(visible, hidden);
  const h = describeDiagnostic({line: 7, severity: 'error', code: 'duplicate-id', message: 'x'}, map.text, map);
  assert.deepEqual([h.line, h.hiddenLine], [5, true]);
  assert.equal(describeDiagnostic({line: 0, severity: 'error', code: 'netlist-limit', message: 'm'}, 'x').line, 0);
});
