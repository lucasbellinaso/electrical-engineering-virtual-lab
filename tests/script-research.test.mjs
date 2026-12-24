// A script opened from a link and the analysis of who reads it (experiments/scripts/research-core.js), and the two sessions of the host.
import test from 'node:test';
import assert from 'node:assert/strict';
import { READER_FIG, ownership, readerFigures, sameValue, splitFigures, toReaderSpec, validLink } from '../experiments/scripts/research-core.js';
import { createTabs, parseSession } from '../experiments/scripts/files-core.js';
import { createSession } from '../assets/js/script/exec/host.js';

const M = (re, rows = re.length, cols = 1, im) => ({ rows, cols, re: Float64Array.from(re), ...(im ? { im: Float64Array.from(im) } : {}) });
test('whose each variable is: one element, a type or a field changed is seen; NaN is NaN', () => {
  assert.equal(sameValue(M([1, NaN, 3]), M([1, NaN, 3])), true); assert.equal(sameValue(M([1, 2, 3]), M([1, 2, 4])), false); assert.equal(sameValue(M([1, 2, 3, 4], 2, 2), M([1, 2, 3, 4], 4, 1)), false); assert.equal(sameValue(M([1]), M([1], 1, 1, [2])), false);
  const s = (x) => ({ type: 'struct', elems: [new Map([['a', M([1])], ['b', { type: 'cell', items: ['x', x] }]])] }); assert.equal(sameValue(s(2), s(2)), true); assert.equal(sameValue(s(2), s(3)), false); assert.equal(sameValue(1, true), false); assert.equal(sameValue('a', 'a'), true);
  assert.deepEqual([...ownership({ a: 1, v: M([1, 2]), same: 'x' }, { a: 1, v: M([1, 99]), nova: 3 })], [['a', 'author'], ['v', 'changed'], ['nova', 'reader']]);
  assert.deepEqual([...ownership({}, { constructor: 1 })], [['constructor', 'reader']]);
});

test("the reader's figures: A1, A2..., and closing all of them never reaches the author's", () => {
  const spec = { id: 1, axes: [] }, m = readerFigures({ type: 'fig', ops: [{ op: 'set', id: 1, spec }, { op: 'close', id: 2 }], current: 1 });
  assert.deepEqual(m.ops, [{ op: 'set', id: READER_FIG + 1, spec: { id: READER_FIG + 1, axes: [], tab: 'A1' } }, { op: 'close', id: READER_FIG + 2 }]); assert.equal(m.current, READER_FIG + 1); assert.deepEqual(spec, { id: 1, axes: [] });
  assert.deepEqual(readerFigures({ ops: [{ op: 'reset' }] }, [1001, 1003]).ops, [{ op: 'close', id: 1001 }, { op: 'close', id: 1003 }]);
  assert.deepEqual(splitFigures([1, 1001, 2 ** 31, READER_FIG + 1, READER_FIG + 1001]), { reader: [1, 1001], author: [1, 1001, 2 ** 31] }); assert.deepEqual(toReaderSpec(m.ops[0].spec), spec);
});

test('a reload keeps the protection, and a stored session cannot invent an origin', () => {
  const link = { url: 'https://raw.githubusercontent.com/a/b/c/x.m', sha256: 'a'.repeat(64) }, tabs = createTabs(); const t = tabs.add({ name: 'x.m', text: 'x=1;' }); t.link = link; tabs.add({ name: 'y.m', text: '' }).analysisOf = t.id;
  const back = parseSession(tabs.serialize()); assert.deepEqual(back.tabs.map((x) => [x.link, x.analysisOf]), [[link, undefined], [undefined, t.id]]);
  assert.deepEqual([{ url: 'javascript:alert(1)' }, { url: 'https://evil.org/x.m' }, { url: 5 }, null, 'x'].map(validLink), [null, null, null, null, null]); assert.deepEqual(validLink({ url: link.url, sha256: 'x', extra: 1 }), { url: link.url, sha256: '' });
});

test('host: the Workspace of one session is where another begins', async () => {
  const sent = [], make = () => { const w = { postMessage: (m) => sent.push(m), terminate() {} }; queueMicrotask(() => w.onmessage({ data: { type: 'ready' } })); return w; };
  let worker; const s = createSession({ createWorker: () => (worker = make()), onMessage() {} }); await Promise.resolve();
  assert.equal(s.getSnapshot(), null); worker.onmessage({ data: { type: 'snapshot', env: { a: 1 }, decls: {} } }); const base = s.getSnapshot(); assert.deepEqual(base, { env: { a: 1 }, decls: {} });
  const other = createSession({ createWorker: make, onMessage() {} }); await Promise.resolve(); sent.length = 0; assert.equal(other.load(base), true); await Promise.resolve();
  assert.deepEqual(sent.map((m) => [m.type, m.snapshot.env, 'figures' in m]), [['restore', { a: 1 }, false]]); other.run('x = 1;'); assert.equal(other.load(base), false, 'not in the middle of a run'); s.dispose(); other.dispose();
});
