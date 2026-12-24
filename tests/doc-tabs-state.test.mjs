import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { createDocTabs } from '../assets/js/ui/doc-tabs.js';

// minimal DOM stand-in: enough for the tab bar
function fakeDom() {
  const mk = () => {
    const e = { children: [], attrs: {}, listeners: {}, hidden: false, className: '', textContent: '', style: {} };
    e.append = (...c) => { e.children.push(...c); };
    e.replaceChildren = (...c) => { e.children = [...c]; };
    e.setAttribute = (k, v) => { e.attrs[k] = String(v); };
    e.addEventListener = (t, f) => { (e.listeners[t] ??= []).push(f); };
    e.querySelector = () => null;
    return e;
  };
  globalThis.document = { createElement: mk };
  return mk;
}
function setup(extra = {}) {
  const mk = fakeDom(), host = mk();
  const page = { model: 'first', empty: true, sim: null, guide: 'g0' };
  const tabs = createDocTabs({ host, tr: (k) => k, capture: () => ({ model: page.model }), restore: (s) => { page.model = s.model; }, isPristine: () => page.empty, confirmClose: () => true, ...extra });
  tabs.registerState('sim', { capture: () => page.sim, restore: (v) => { page.sim = v; } });
  return { page, tabs };
}
const open = (tabs, page, name) => tabs.open({ name, reusePristine: false, load: () => { page.model = name; page.empty = false; return { ok: true }; } });

test('registerState: each tab keeps its own state across switches (results are not lost)', () => {
  const { page, tabs } = setup();
  page.sim = { run: 'A' };
  open(tabs, page, 'B');
  assert.equal(page.sim, null, 'a new tab starts without the previous tab results');
  page.sim = { run: 'B' };
  const [a, b] = tabs.list();
  tabs.switchTo(a.id); assert.deepEqual(page.sim, { run: 'A' }); assert.equal(page.model, 'first');
  tabs.switchTo(b.id); assert.deepEqual(page.sim, { run: 'B' });
});

test('registerState: several providers coexist, including the legacy auxiliary state', () => {
  const { page, tabs } = setup();
  tabs.setAuxiliaryState({ capture: () => page.guide, restore: (v) => { page.guide = v ?? 'g0'; } });
  page.guide = 'gA'; page.sim = 'sA';
  open(tabs, page, 'B');
  assert.equal(page.guide, 'g0'); assert.equal(page.sim, null);
  tabs.switchTo(tabs.list()[0].id);
  assert.equal(page.guide, 'gA'); assert.equal(page.sim, 'sA');
});

test('registerState: a failed open restores the previous tab state; opening onto a pristine tab keeps it', () => {
  const { page, tabs } = setup();
  page.sim = 'keep';
  const r = tabs.open({ name: 'X', reusePristine: false, load: () => { page.sim = 'garbage'; return { ok: false, message: 'x' }; } });
  assert.equal(r.ok, false); assert.equal(tabs.count, 1);
  assert.equal(page.sim, 'keep');
  const { page: p2, tabs: t2 } = setup();
  p2.sim = 'pristine';
  t2.open({ name: 'Y', load: () => ({ ok: true }) });
  assert.equal(t2.count, 1); assert.equal(p2.sim, 'pristine', 'reused tab: the page keeps what it had');
});

test('registerState: closing the active tab restores the neighbour state; closing another drops its state', () => {
  const { page, tabs } = setup();
  page.sim = 'A'; open(tabs, page, 'B'); page.sim = 'B'; open(tabs, page, 'C'); page.sim = 'C';
  const [a, b, c] = tabs.list();
  tabs.close(c.id); assert.equal(page.sim, 'B'); assert.equal(tabs.count, 2);
  tabs.close(a.id); assert.equal(page.sim, 'B'); assert.equal(tabs.count, 1);
  assert.equal(tabs.activeId, b.id);
});

test('registerState: duplicate() clones states by default, or starts empty when clone returns null', () => {
  const { page, tabs } = setup();
  page.sim = { v: [1, 2] };
  tabs.duplicate();
  assert.deepEqual(page.sim, { v: [1, 2] });
  page.sim.v.push(3);
  tabs.switchTo(tabs.list()[0].id);
  assert.deepEqual(page.sim, { v: [1, 2] }, 'the copy is independent of the original');
  tabs.registerState('sim', { capture: () => page.sim, restore: (v) => { page.sim = v; }, clone: () => null });
  tabs.duplicate();
  assert.equal(page.sim, null);
});

test('figure panel exposes exportState/importState for per-tab figures', async () => {
  const src = await readFile(new URL('../assets/js/ui/figures/figures.js', import.meta.url), 'utf8');
  assert.match(src, /function exportState\(\)/);
  assert.match(src, /function importState\(state\)/);
  assert.match(src, /apply, exportState, importState,/);
});

import { estimateBytes } from '../assets/js/ui/state-size.js';

test('estimateBytes counts typed arrays, long numeric arrays and strings', () => {
  assert.equal(estimateBytes(new Float64Array(1000)), 8000);
  assert.equal(estimateBytes({a: new Float64Array(10), b: 'xy'}) >= 84, true);
  assert.equal(estimateBytes(Array.from({length: 1000}, (_, i) => i)), 8000);
  assert.equal(estimateBytes(null), 0);
});

test('registerState budget: the least recently left tabs lose their state first; the tab just left keeps it', () => {
  const {page, tabs} = setup();
  const evicted = [];
  tabs.registerState('sim', {capture: () => page.sim, restore: (v) => { page.sim = v; }, size: (v) => v.bytes, budget: 250, onEvict: (n) => evicted.push(n)});
  page.sim = {bytes: 100}; open(tabs, page, 'B');
  page.sim = {bytes: 100}; open(tabs, page, 'C');
  page.sim = {bytes: 100}; open(tabs, page, 'D');   // leaving C: A, B, C hold 300 > 250 -> A (oldest) is dropped
  assert.deepEqual(evicted, ['model']);
  const [a, b, c] = tabs.list();
  tabs.switchTo(a.id); assert.equal(page.sim, null, 'the evicted tab comes back without results');
  tabs.switchTo(b.id); assert.deepEqual(page.sim, {bytes: 100});
  tabs.switchTo(c.id); assert.deepEqual(page.sim, {bytes: 100});
});

test('example origin follows the selected tab, survives rejected loads and clears on reuse', () => {
  let origin;
  const {page, tabs} = setup({onChange: value => { origin = value; }});
  tabs.open({name:'DAB', origin:'dab-battery', load: () => ({ok:true})});
  const first = tabs.activeId;
  assert.equal(origin, 'dab-battery');
  tabs.open({name:'bad', origin:'other', load: () => ({ok:false})});
  assert.equal(origin, 'dab-battery');
  open(tabs, page, 'own');
  assert.equal(origin, null);
  tabs.switchTo(first);
  assert.equal(origin, 'dab-battery');
  page.empty = true;
  tabs.open({name:'local', load: () => ({ok:true})});
  assert.equal(origin, null);
});

test('peekStates: the state kept for the OTHER tabs, read-only, and gone when the tab closes', () => {
  const { page, tabs } = setup();
  page.sim = { run: 'A' };
  open(tabs, page, 'B');
  page.sim = { run: 'B' };
  const names = tabs.list().map((t) => t.name);
  assert.deepEqual(tabs.peekStates('sim').map((p) => [p.name, p.state]), [[names[0], { run: 'A' }]], 'the active tab is live in the page, not listed');
  assert.deepEqual(tabs.peekStates('nope'), []);
  const [a, b] = tabs.list();
  tabs.switchTo(a.id);
  assert.deepEqual(tabs.peekStates('sim').map((p) => [p.name, p.state]), [[names[1], { run: 'B' }]]);
  tabs.close(b.id);
  assert.deepEqual(tabs.peekStates('sim'), []);
});
