import test from 'node:test';
import assert from 'node:assert/strict';
import { createAnnotationSession } from '../assets/js/annotations/session.js';
import { ANNOTATION_LIMITS, COLORS, toolPreferences } from '../assets/js/annotations/core.js';
import { validItems, validAnnotationAction, validToolPreferences } from '../assets/js/annotations/schema.js';

const line = { type: 'line', color: COLORS[4], points: [{ x: .1, y: .2 }, { x: .9, y: .8 }] };
const change = items => ({ type: 'annotations', context: 'screen', items });
const undo = { type: 'annotation-undo', context: 'screen' };

test('shared annotation session owns one overlay, independent of content or presentation', () => {
  const session = createAnnotationSession();
  assert.equal(session.apply(change([line])), true);
  assert.deepEqual(session.snapshot().annotations.screen, [line]);
  assert.equal(session.apply({ ...change([]), context: 'document:other' }), false);
  assert.deepEqual(session.snapshot().annotations.screen, [line]);
  assert.equal(session.getRevision(), 1);
  assert.equal(session.apply(change([line])), false);
  assert.equal(session.getRevision(), 1);
});

test('eraser replacement and clear share the authoritative undo history', () => {
  const session = createAnnotationSession(), text = { type: 'text', color: COLORS[6], points: [{ x: .2, y: .3 }], text: '<b>Δ</b>', size: 44 };
  session.apply(change([line, text]));
  session.apply(change([text]));
  session.apply(change([]));
  session.apply(undo); assert.deepEqual(session.snapshot().annotations.screen, [text]);
  session.apply(undo); assert.deepEqual(session.snapshot().annotations.screen, [line, text]);
  session.apply(undo); assert.deepEqual(session.snapshot().annotations.screen, []);
  const revision = session.getRevision(); session.apply(undo);
  assert.equal(session.getRevision(), revision);
});

test('malformed actions are rejected atomically without changing document or history', () => {
  const session = createAnnotationSession(); session.apply(change([line]));
  const before = session.snapshot();
  for (const action of [change([{ ...line, points: [{ x: NaN, y: 0 }] }]),
    { ...change([]), command: 'run' }, { type: 'execute', code: 'x' },
    { type: 'pointer', context: 'screen', point: { x: 1.01, y: .5 } },
    { type: 'text-size', size: 999 }, { type: 'color', tool: 'pen', color: 'url(x)' }]) {
    assert.equal(validAnnotationAction(action), false);
    assert.equal(session.apply(action), false);
    assert.deepEqual(session.snapshot(), before);
  }
  session.apply(undo); assert.deepEqual(session.snapshot().annotations.screen, []);
});

test('caller mutations cannot alter snapshots, pointer, preferences or undo entries', () => {
  const session = createAnnotationSession(), item = structuredClone(line);
  session.apply(change([item])); item.points[0].x = .7;
  const snapshot = session.snapshot(); snapshot.annotations.screen[0].points[0].x = .6;
  snapshot.toolPrefs.colors.pen = '#000000';
  const point = { x: .5, y: .5 }; session.apply({ type: 'pointer', context: 'screen', point }); point.x = 0;
  assert.equal(session.snapshot().pointer.x, .5);
  session.apply(change([])); session.apply(undo);
  assert.deepEqual(session.snapshot().annotations.screen, [line]);
  assert.equal(session.snapshot().toolPrefs.colors.pen, COLORS[4]);
});

test('per-tool colors, text size and pointer update without changing drawing undo', () => {
  const saved = [], session = createAnnotationSession({ onPreferences: value => saved.push(value) });
  session.apply(change([line]));
  session.apply({ type: 'color', tool: 'highlight', color: COLORS[1] });
  session.apply({ type: 'tool', tool: 'highlight' });
  session.apply({ type: 'text-size', size: 32 });
  assert.equal(session.snapshot().toolPrefs.ink, COLORS[1]);
  assert.equal(session.snapshot().toolPrefs.colors.pen, COLORS[4]);
  assert.equal(session.snapshot().toolPrefs.textSize, 32);
  assert.ok(validToolPreferences(saved.at(-1)));
  saved.at(-1).colors.highlight = COLORS[0];
  assert.equal(session.snapshot().toolPrefs.colors.highlight, COLORS[1]);
  session.apply(undo); assert.deepEqual(session.snapshot().annotations.screen, []);
});

test('undo keeps at most twenty steps', () => {
  const session = createAnnotationSession();
  for (let i = 0; i < 25; i++) session.apply(change([{ ...line, points: [{ x: i / 100, y: .2 }, { x: .9, y: .8 }] }]));
  for (let i = 0; i < ANNOTATION_LIMITS.historySteps; i++) session.apply(undo);
  assert.equal(session.snapshot().annotations.screen[0].points[0].x, .04);
  const revision = session.getRevision(); session.apply(undo);
  assert.equal(session.getRevision(), revision);
});

test('undo also enforces the aggregate history point budget', () => {
  const session = createAnnotationSession(), points = Array.from({ length: 10000 }, () => ({ x: .5, y: .5 }));
  for (let i = 0; i < 8; i++) session.apply(change(Array.from({ length: 10 }, () => ({ type: 'pen', color: COLORS[i % COLORS.length], points }))));
  const revision = session.getRevision();
  for (let i = 0; i < 6; i++) session.apply(undo);
  assert.equal(session.getRevision() - revision, 5); // 500,000 / 100,000 points
});

test('strict schema bounds items, points and text while preserving the existing preference format', () => {
  assert.equal(validItems(Array(5001).fill(line)), false);
  assert.equal(validItems([{ type: 'pen', color: COLORS[4], points: Array(10001).fill({ x: .5, y: .5 }) }]), false);
  assert.equal(validItems([{ type: 'text', color: COLORS[4], points: [{ x: .5, y: .5 }], text: 'x'.repeat(2001) }]), false);
  assert.equal(validToolPreferences(toolPreferences()), true);
  assert.throws(() => createAnnotationSession({ context: 'x'.repeat(513) }), TypeError);
});

test('sessions of different slides share tools and colors: going A→B→A keeps changes made in each', async () => {
  const { createPresenterPreferences } = await import('../assets/js/presenter/preferences.js');
  const memory = new Map(), storage = () => ({ getItem: k => memory.get(k) ?? null, setItem: (k, v) => memory.set(k, v) });
  const preferences = createPresenterPreferences({ key: 'test-tools', normalize: toolPreferences, storage });
  const session = context => createAnnotationSession({ context, preferences: preferences.get, onPreferences: preferences.set });
  const a = session('slide:a'), b = session('slide:b');
  const color = COLORS.find(c => c !== toolPreferences({}).colors.pen);
  assert.equal(b.apply({ type: 'color', tool: 'pen', color }), true);
  assert.equal(a.apply({ type: 'text-size', size: 44 }), true);
  for (const value of [preferences.get(), a.snapshot().toolPrefs, b.snapshot().toolPrefs]) {
    assert.equal(value.colors.pen, color); assert.equal(value.textSize, 44);
  }
  assert.equal(a.apply({ type: 'tool', tool: 'eraser' }), true);
  assert.equal(b.snapshot().toolPrefs.tool, 'eraser'); assert.equal(preferences.get().colors.pen, color);
  // Drawings stay in their own slide, with their own undo history.
  assert.equal(a.apply({ type: 'annotations', context: 'slide:a', items: [line] }), true);
  assert.deepEqual(b.snapshot().annotations['slide:b'], []);
  assert.deepEqual(a.snapshot().annotations['slide:a'], [line]);
});

test('the presenter controller hands every slide the shared preferences, read when used', async () => {
  const { readFile } = await import('node:fs/promises');
  const source = await readFile(new URL('../assets/js/presenter/controller.js', import.meta.url), 'utf8');
  assert.match(source, /createAnnotationSession\(\{ context, preferences: preferences\.get, onPreferences: preferences\.set \}\)/);
});
