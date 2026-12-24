// The official examples give what their reference says (data/reference-examples.json, scripts/reference-examples.mjs; docs/FAST-SIM.md, "Exemplos de referência").
import test from 'node:test';
import assert from 'node:assert/strict';
import { EXAMPLES } from '../experiments/fast-sim/examples.js';
import { sha256Text } from '../assets/js/evlm/sha256.js';
import { compareExample, exampleText, measureExample, numbers, readReference } from '../scripts/reference-examples.mjs';

const { examples } = readReference(), how = (id) => `Um exemplo de referência não muda para esconder uma regressão. Se a mudança é de propósito: node scripts/reference-examples.mjs --update ${id} --reason "..."`;

test('every example has a reference, with a version for each content and why it changed', () => {
  assert.deepEqual(Object.keys(examples), EXAMPLES.map((e) => e.id));
  for (const [id, r] of Object.entries(examples)) {
    assert.deepEqual(r.history.map((h) => h.version), r.history.map((_, i) => i + 1), id); assert.equal(r.version, r.history.length, id); assert.equal(r.sha256, r.history.at(-1).sha256, id);
    for (const h of r.history) { assert.ok(h.reason.trim(), id); assert.match(h.date, /^\d{4}-\d\d-\d\d$/); assert.match(h.sha256, /^[0-9a-f]{64}$/); } assert.ok(r.tolerance > 0 && r.tolerance <= 1e-3, id);
  }
});

for (const ex of EXAMPLES) test(`${ex.id}: the file and the numbers of the reference`, async () => {
  const r = examples[ex.id]; assert.equal(sha256Text(exampleText(ex)), r.sha256, how(ex.id)); assert.ok(Object.keys(r.signals).length);
  assert.deepEqual(compareExample(r, await measureExample(ex)), [], how(ex.id));
});

test('a difference above the tolerance, a signal that left and a new one are said', () => {
  const s = { min: -1, max: 2, mean: 0, rms: 1, last: 0 }, r = { points: 3, tolerance: 1e-3, signals: { a: s, b: s } };
  assert.deepEqual(compareExample(r, { points: 3, signals: { a: { ...s, mean: 1.9e-3 }, b: s } }), []);
  assert.deepEqual(compareExample(r, { points: 4, signals: { a: { ...s, mean: 2.1e-3 }, c: s } }), ['4 points, 3 in the reference', 'a, mean: 0.0021, 0 in the reference', 'b: missing', 'c: new']);
  assert.equal(compareExample(r, { points: 3, signals: { a: { ...s, last: NaN }, b: s } }).length, 1);
});

test('the same values at other instants are another result', () => {
  const v = Array.from({ length: 800 }, (_, i) => Math.sin(i / 40)), late = [v[0], ...v.slice(101, 799), ...v.slice(1, 101), v[799]], of = (x) => ({ points: x.length, tolerance: 1e-3, signals: { a: numbers(x) } }), five = ({ windows, ...n }) => { void windows; return Object.values(n); };
  five(numbers(v)).forEach((x, i) => assert.ok(Math.abs(x - five(numbers(late))[i]) < 1e-9, 'the five numbers do not tell them apart'));
  assert.deepEqual(compareExample(of(v), of(v)), []); assert.ok(compareExample(of(v), of(late)).some((t) => /window/.test(t)));
  for (const r of Object.values(examples)) for (const s of Object.values(r.signals)) assert.equal(s.windows.length, 8);
});
