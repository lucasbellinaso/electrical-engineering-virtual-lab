import test from 'node:test';
import assert from 'node:assert/strict';
import { hopPathData } from '../assets/js/editor/wire-geometry.js';
import { createDocTabs, uniqueTabName } from '../assets/js/ui/doc-tabs.js';

const P = (x, y) => ({ x, y });

test('hopPathData: a horizontal wire hops over a vertical wire it crosses without connection', () => {
  const h = [P(0, 50), P(100, 50)], v = [P(50, 0), P(50, 100)];
  const d = hopPathData(h, [v]);
  assert.match(d, /^M0,50L45,50A5,5 0 0 1 55,50L100,50$/);
  assert.equal(hopPathData(v, [h]), 'M50,0L50,100', 'the vertical wire stays straight');
});

test('hopPathData: right-to-left wires hop with the opposite sweep; ends and T contacts do not hop', () => {
  assert.match(hopPathData([P(100, 50), P(0, 50)], [[P(50, 0), P(50, 100)]]), /A5,5 0 0 0 45,50/);
  assert.equal(hopPathData([P(0, 50), P(100, 50)], [[P(50, 50), P(50, 100)]]), 'M0,50L100,50', 'other wire ends on this one (T): connected');
  assert.equal(hopPathData([P(0, 50), P(100, 50)], [[P(100, 0), P(100, 100)]]), 'M0,50L100,50', 'crossing at the end of the segment: no hop');
});

test('hopPathData: two crossings closer than a hop leave the second flat; elbows keep their shape', () => {
  const others = [[P(40, 0), P(40, 100)], [P(46, 0), P(46, 100)], [P(80, 0), P(80, 100)]];
  const d = hopPathData([P(0, 50), P(100, 50), P(100, 80)], others);
  assert.equal((d.match(/A5,5/g) ?? []).length, 2);
  assert.ok(d.endsWith('L100,50L100,80'));
});

test('hopPathData: a wire of another net that only ENDS on this one (pin of the same component on the wire) also gets the hop', () => {
  const h = [P(0, 50), P(100, 50)], pinWire = [P(50, 50), P(50, 100)];   // the pin sits on h; its wire leaves downward
  assert.equal(hopPathData(h, [pinWire]), 'M0,50L100,50', 'without the net information the contact is not a crossing');
  assert.match(hopPathData(h, [pinWire], 5, [pinWire]), /^M0,50L45,50A5,5 0 0 1 55,50L100,50$/);
  // the wire of the pin ends on a vertical wire from the side: the vertical hops away from it
  const v = [P(50, 0), P(50, 100)], landing = [P(50, 50), P(80, 50)];
  assert.match(hopPathData(v, [], 5, [landing]), /^M50,0L50,45A5,5 0 0 0 50,55L50,100$/, 'the wire comes from the right, the arc bulges to the left');
  assert.match(hopPathData(v, [], 5, [[P(50, 50), P(20, 50)]]), /A5,5 0 0 1 50,55/, 'from the left: bulges to the right');
  assert.equal(hopPathData(v, [], 5, [[P(50, 3), P(80, 3)]]), 'M50,0L50,100', 'too close to the end of the segment: left alone');
});

test('uniqueTabName', () => {
  assert.equal(uniqueTabName('a', []), 'a');
  assert.equal(uniqueTabName('a', ['A']), 'a (2)');
  assert.equal(uniqueTabName('a', ['a', 'a (2)']), 'a (3)');
});

// minimal DOM stand-in: enough for the tab bar (createElement, append, replaceChildren, attributes, events)
function fakeDom() {
  const mk = () => {
    const e = { children: [], attrs: {}, listeners: {}, hidden: false, className: '', textContent: '', style: {} };
    e.append = (...c) => { e.children.push(...c); };
    e.replaceChildren = (...c) => { e.children = [...c]; };
    e.setAttribute = (k, v) => { e.attrs[k] = String(v); };
    e.addEventListener = (t, f) => { (e.listeners[t] ??= []).push(f); };
    e.querySelector = () => null;
    e.click = () => (e.listeners.click ?? []).forEach((f) => f({}));
    return e;
  };
  globalThis.document = { createElement: mk };
  return mk;
}
const names = (bar) => bar.children.map((w) => w.children[0].children[0].textContent);

test('createDocTabs: the bar shows from two projects on; switching restores each snapshot; a failed open leaves the project alone', () => {
  const mk = fakeDom(), host = mk();
  let live = { v: 'first', empty: true }; const log = [];
  const tabs = createDocTabs({ host, tr: (k, p) => k + JSON.stringify(p ?? {}), capture: () => structuredClone(live), restore: (s) => { log.push(s.v); live = structuredClone(s); }, isPristine: () => live.empty, confirmClose: () => true });
  const shell = host.children[0], bar = shell.children[0];
  assert.equal(shell.hidden, true);
  assert.equal(tabs.open({ name: 'A', load: () => { live = { v: 'A', empty: false }; return { ok: true }; } }).ok, true, 'pristine first tab is reused');
  assert.equal(tabs.count, 1); assert.equal(shell.hidden, true);
  tabs.open({ name: 'B', load: () => { live = { v: 'B', empty: false }; return { ok: true }; } });
  assert.equal(tabs.count, 2); assert.equal(shell.hidden, false); assert.deepEqual(names(bar), ['A', 'B']);
  const r = tabs.open({ name: 'C', load: () => { live = { v: 'broken', empty: false }; return { ok: false, message: 'x' }; } });
  assert.equal(r.ok, false); assert.equal(tabs.count, 2); assert.equal(live.v, 'B', 'previous project restored after the failed load');
  tabs.open({ name: 'A', load: () => { live = { v: 'A2', empty: false }; return { ok: true }; } });
  assert.deepEqual(names(bar), ['A', 'B', 'A (2)']);
  tabs.switchTo(tabs.list()[0].id); assert.equal(live.v, 'A');
  tabs.markDirty(); assert.equal(tabs.list()[0].dirty, true);
  tabs.close(tabs.list()[0].id);
  assert.equal(tabs.count, 2); assert.equal(live.v, 'B', 'closing the active tab activates its neighbour');
});

test('createDocTabs: a page-driven restore does not mark the project modified; closing a modified tab asks first', () => {
  const mk = fakeDom(), host = mk();
  let live = { v: 'x', empty: false }, tabsRef;
  const tabs = tabsRef = createDocTabs({ host, tr: (k) => k, capture: () => structuredClone(live), restore: (s) => { live = structuredClone(s); tabsRef.markDirty(); }, isPristine: () => false, confirmClose: () => false });
  tabs.open({ name: 'A', load: () => { live = { v: 'A', empty: false }; tabsRef.markDirty(); return { ok: true }; } });
  assert.deepEqual(tabs.list().map((t) => t.dirty), [false, false]);
  tabs.markDirty(); assert.equal(tabs.list()[1].dirty, true);
  tabs.close(tabs.list()[1].id); assert.equal(tabs.count, 2, 'declined');
});

test('tabs preserve independent view state and duplicate without sharing a file handle', () => {
  const mk=fakeDom(),host=mk(); let live={value:'first'}, guide={areas:[{x:10}]};
  const tabs=createDocTabs({host,tr:(k)=>k,capture:()=>structuredClone(live),restore:(s)=>{live=structuredClone(s);},isPristine:()=>false});
  tabs.setAuxiliaryState({capture:()=>structuredClone(guide),restore:(s)=>{guide=structuredClone(s);}});
  const first=tabs.activeId;tabs.setActiveName('First');tabs.setFileHandle({name:'first.json'});
  assert.equal(tabs.duplicate().ok,true);const copy=tabs.activeId;
  assert.equal(tabs.activeName,'First (2)');assert.equal(tabs.fileHandle,null);assert.equal(tabs.list().find((t)=>t.id===copy).dirty,true);
  guide.areas[0].x=30;live.value='copy';tabs.switchTo(first);
  assert.equal(guide.areas[0].x,10);assert.equal(live.value,'first');assert.equal(tabs.fileHandle.name,'first.json');
  tabs.switchTo(copy);assert.equal(guide.areas[0].x,30);assert.equal(live.value,'copy');
  const failed=tabs.open({name:'bad',load:()=>({ok:false})});assert.equal(failed.ok,false);assert.equal(guide.areas[0].x,30);
  tabs.open({name:'new',reusePristine:false,load:()=>({ok:true})});assert.equal(guide,null);
});

test('opening another project in a reused pristine tab clears its previous file handle', () => {
  const mk=fakeDom(),host=mk();let live={value:'first'};
  const tabs=createDocTabs({host,tr:(k)=>k,capture:()=>structuredClone(live),restore:(s)=>{live=structuredClone(s);},isPristine:()=>true});
  const oldHandle={name:'old.cir'};tabs.setFileHandle(oldHandle);
  assert.equal(tabs.open({name:'bad',load:()=>({ok:false})}).ok,false);assert.equal(tabs.fileHandle,oldHandle);
  assert.equal(tabs.open({name:'new',load:()=>({ok:true})}).ok,true);assert.equal(tabs.fileHandle,null);
});

test('tab ordering and close others preserve a modified tab when closing is cancelled', async () => {
  const mk=fakeDom(),host=mk();let live={value:'first'},decision='cancel';
  const tabs=createDocTabs({host,tr:k=>k,capture:()=>structuredClone(live),restore:s=>{live=structuredClone(s);},isPristine:()=>false,requestClose:async()=>decision});
  const first=tabs.activeId;tabs.markDirty();tabs.open({name:'second',load:()=>({ok:true})});const second=tabs.activeId;
  assert.equal(tabs.move(first,1),true);assert.deepEqual(tabs.list().map(t=>t.id),[second,first]);
  await tabs.closeOthers(second);assert.equal(tabs.count,2);
  decision='discard';await tabs.closeOthers(second);assert.equal(tabs.count,1);assert.equal(tabs.activeId,second);
});
