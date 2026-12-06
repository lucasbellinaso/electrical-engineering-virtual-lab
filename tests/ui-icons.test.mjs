import test from 'node:test';
import assert from 'node:assert/strict';
import {ICON_PATHS, strokeIcon} from '../assets/js/ui/icons.js';
import {presenterIcon} from '../assets/js/presenter/icons.js';

// Values hard-coded from assets/js/annotations/view.js and assets/js/presenter/icons.js before they moved to the shared module.
const ANNOTATION_OLD = {
  pointer: 'M6 3l13 10-6 1-3 7-4-18Z',
  pen: 'M4 20l1-5L16 4a2.1 2.1 0 0 1 3 3L8 18l-4 2Zm10-14 4 4',
  highlight: 'M7 3v7l3 6h4l3-6V3M7 10h10M10 16v4l4-2v-2',
  line: 'M4 20 20 4', arrow: 'M4 20 20 4M12 4h8v8',
  box: 'M6 5h12a3 3 0 0 1 3 3v9a3 3 0 0 1-3 3H6a3 3 0 0 1-3-3V8a3 3 0 0 1 3-3Z',
  circle: 'M21 12a9 9 0 1 1-18 0 9 9 0 0 1 18 0Z',
  text: 'M5 4h14M12 4v16',
  eraser: 'M4 12 14 2a2 2 0 0 1 3 0l5 5a2 2 0 0 1 0 3L12 20a5.7 5.7 0 0 1-8-8Zm1-1 8 8M16 3l5 5',
  undo: 'M8 7H4V3M4 7c4-5 14-3 15 3 1 6-6 10-11 7',
  clear: 'M4 7h16M9 3h6M6 7l1 14h10l1-14M10 10v7M14 10v7',
  down: 'm6 9 6 6 6-6',
  size: 'M3 19 8 5l5 14M5 14h6M19 4v16m-3-13 3-3 3 3m-6 10 3 3 3-3',
};
const PRESENTER_OLD = {
  presenter: 'M3 3h18M4 3v13h16V3M12 16v3m0 0-4 3m4-3 4 3M6 12l4-5 4 3 4-4',
  open: 'M3 3h18M4 3v13h16V3M12 16v3m0 0-4 3m4-3 4 3M9 9h6m-3-3v6',
  close: 'M3 3h18M4 3v13h16V3M12 16v3m0 0-4 3m4-3 4 3M9 6l6 6m0-6-6 6',
  dismiss: 'M6 6l12 12M18 6 6 18',
};

class FakeNode {
  constructor(tag) { this.tag = tag; this.attrs = new Map(); this.children = []; const set = new Set(); this.classList = {add: (c) => set.add(c), list: () => [...set]}; }
  setAttribute(k, v) { this.attrs.set(k, String(v)); }
  append(...n) { this.children.push(...n); }
}
const fakeDocument = {createElementNS: (ns, tag) => { assert.equal(ns, 'http://www.w3.org/2000/svg'); return new FakeNode(tag); }};
const attrs = (n) => Object.fromEntries([...n.attrs].sort());
const BASE = {viewBox: '0 0 24 24', 'aria-hidden': 'true', fill: 'none', stroke: 'currentColor', 'stroke-width': '1.6', 'stroke-linecap': 'round', 'stroke-linejoin': 'round'};

test('moved annotation and presenter paths are byte-identical to the previous values', () => {
  for (const [name, d] of Object.entries({...ANNOTATION_OLD, ...PRESENTER_OLD})) assert.equal(ICON_PATHS[name], d, name);
});
test('annotation icon output matches the previous attributes (class, no width/height/focusable)', () => {
  for (const name of Object.keys(ANNOTATION_OLD)) {
    const svg = strokeIcon(name, {document: fakeDocument, className: 'presenter-tool-icon'});
    assert.deepEqual(attrs(svg), BASE);
    assert.deepEqual(svg.classList.list(), ['presenter-tool-icon']);
    assert.equal(svg.children.length, 1); assert.equal(svg.children[0].tag, 'path');
    assert.deepEqual(attrs(svg.children[0]), {d: ANNOTATION_OLD[name]});
  }
});
test('presenterIcon keeps its API and attributes (24x24, focusable=false)', () => {
  for (const [name, d] of Object.entries(PRESENTER_OLD)) {
    const svg = presenterIcon(name, fakeDocument);
    assert.deepEqual(attrs(svg), {...BASE, width: '24', height: '24', focusable: 'false'});
    assert.deepEqual(attrs(svg.children[0]), {d});
  }
});
test('editor icons exist, are static path strings and unknown names throw', () => {
  for (const name of ['wire', 'redo', 'rotate', 'rotate-arrows', 'mirror', 'flip-vertical', 'zoom-in', 'zoom-out', 'fit', 'example', 'operating-point']) assert.match(ICON_PATHS[name], /^[MmLlHhVvCcAaZz0-9 .,-]+$/, name);
  assert.throws(() => strokeIcon('nope', {document: fakeDocument}), RangeError);
});
