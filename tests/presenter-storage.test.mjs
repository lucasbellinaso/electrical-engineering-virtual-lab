import test from 'node:test';
import assert from 'node:assert/strict';
import { createPresenterPreferences } from '../assets/js/presenter/preferences.js';

const normalize = value => ({ scale: [1, 2, 3].includes(value.scale) ? value.scale : 1 });
const memory = () => {
  const entries = new Map();
  return { getItem: key => entries.get(key) ?? null, setItem: (key, value) => entries.set(key, value) };
};

test('shared preferences restore the existing key, normalize content and survive recreation', () => {
  const storage = memory(), key = 'eevl-presenter-tools-v1';
  storage.setItem(key, '{"scale":2,"ignored":true}');
  const options = { key, normalize, storage: () => storage };
  const prefs = createPresenterPreferences(options);
  assert.deepEqual(prefs.get(), { scale: 2 });
  prefs.set({ scale: 3 });
  assert.deepEqual(createPresenterPreferences(options).get(), { scale: 3 });
  assert.deepEqual(prefs.set({ scale: 99 }), { scale: 1 });
});

test('storage getter, read and write denial retain usable in-memory preferences', () => {
  for (const storage of [() => { throw Error('getter denied'); },
    () => ({ getItem() { throw Error('read denied'); }, setItem() { throw Error('write denied'); } }),
    () => undefined]) {
    const prefs = createPresenterPreferences({ key: 'tools', normalize, storage });
    assert.deepEqual(prefs.get(), { scale: 1 });
    assert.deepEqual(prefs.set({ scale: 2 }), { scale: 2 });
    assert.deepEqual(prefs.get(), { scale: 2 });
  }
});

test('malformed stored JSON and null use the application defaults', () => {
  for (const raw of ['{broken', 'null', 'false', '[]']) {
    const prefs = createPresenterPreferences({ key: 'tools', normalize, storage: () => ({ getItem: () => raw }) });
    assert.deepEqual(prefs.get(), { scale: 1 });
  }
});

test('snapshots and caller-owned values cannot mutate stored preferences', () => {
  const storage = memory(), input = { nested: { scale: 2 } };
  const prefs = createPresenterPreferences({ key: 'tools', normalize: value => value, storage: () => storage });
  const saved = prefs.set(input); input.nested.scale = 9; saved.nested.scale = 8;
  const copy = prefs.get(); copy.nested.scale = 7;
  assert.deepEqual(prefs.get(), { nested: { scale: 2 } });
  assert.deepEqual(JSON.parse(storage.getItem('tools')), prefs.get());
});

test('separate preference keys do not overwrite each other', () => {
  const storage = memory(), options = { normalize, storage: () => storage };
  const first = createPresenterPreferences({ ...options, key: 'first' });
  const second = createPresenterPreferences({ ...options, key: 'second' });
  first.set({ scale: 2 }); second.set({ scale: 3 });
  assert.equal(JSON.parse(storage.getItem('first')).scale, 2);
  assert.equal(JSON.parse(storage.getItem('second')).scale, 3);
});
