import test from 'node:test';
import assert from 'node:assert/strict';
import { validPresentationState, validPresentationAction, validPlainData } from '../assets/js/presenter/schema.js';
import { validPresenterCommand, dispatchPresenterCommand } from '../assets/js/presenter/commands.js';
import { createAnnotationSession } from '../assets/js/annotations/session.js';
import { hoverPlotlyAt } from '../assets/js/presenter/plotly-hover.js';
import { validMirror } from '../assets/js/presenter/mirror-schema.js';

const state = () => ({ mirror: { width: 640, height: 480, revision: 1, context: 1,
  root: { className: '', styles: {}, bodyStyles: {}, dataset: {} }, sheets: [], tree: [], cursor: { x: 0, y: 0, visible: false } },
  lang: 'pt-BR', theme: 'light', options: { layout: 'mirror', showConsole: false, fontSize: 22 }, ...createAnnotationSession().snapshot() });

test('shared presentation accepts a mirror without editor, console, runtime or figure fields', () => {
  assert.equal(validPresentationState(state()), true);
  for (const change of [s => s.mirror.width = Infinity, s => s.theme = 'other', s => s.pointer = { x: 2, y: 0 },
    s => s.extra = 'unrecognized', s => s.mirror.tree.push({ tag: 'script', ns: 'html', attrs: {}, styles: {}, children: [] }),
    s => s.toolPrefs.colors.pen = 'url(x)']) {
    const s = state(); change(s); assert.equal(validPresentationState(s), false);
  }
  assert.equal(validPresentationAction({ type: 'execute', code: 'x' }), false);
  assert.equal(validPresentationAction({ type: 'annotation-undo', context: 'screen' }), true);
});

test('plain-data guard rejects cycles, functions and non-data objects', () => {
  const cycle = {}; cycle.self = cycle;
  for (const value of [cycle, { fn() {} }, { date: new Date() }]) assert.equal(validPlainData(value), false);
  assert.equal(validPlainData({ array: [null, true, 1, NaN, Infinity] }), true);
});

test('source diagram markers preserve arrows and subscripts without allowing executable SVG', () => {
  const s = state();
  s.mirror.tree = [{ tag: 'marker', ns: 'svg', attrs: { refX: '9', refY: '5', markerWidth: '7', markerHeight: '7', orient: 'auto' }, styles: {}, children: [] },
    { tag: 'line', ns: 'svg', attrs: { 'marker-end': 'url(#ah)' }, styles: {}, children: [] },
    { tag: 'tspan', ns: 'svg', attrs: { 'baseline-shift': 'sub' }, styles: {}, children: [{ text: 'c' }] }];
  assert.equal(validMirror(s.mirror), true);
  s.mirror.tree[0].attrs.onload = 'run()'; assert.equal(validMirror(s.mirror), false);
});

test('embedded commands are synchronous, versioned, same-origin and restricted to window controls', () => {
  const target = Object.assign(new EventTarget(), { location: { origin: 'https://example.test' }, CustomEvent });
  const source = { location: { origin: 'https://example.test' } }, received = [];
  target.addEventListener('eevl-presenter-command', event => received.push(event.detail));
  const request = { target, source, session: 'a'.repeat(32), command: 'open' };
  assert.equal(dispatchPresenterCommand(request), true);
  assert.equal(received.length, 1); assert.equal(received[0].source, source);
  assert.equal(validPresenterCommand({ ...received[0], command: 'run' }), false);
  assert.equal(dispatchPresenterCommand({ ...request, command: 'run' }), false);
  assert.equal(dispatchPresenterCommand({ ...request, session: 'other' }), false);
  assert.equal(dispatchPresenterCommand({ ...request, source: { location: { origin: 'https://other.test' } } }), false);
  assert.equal(received.length, 1);
});

test('shared visual hover maps viewport coordinates through existing Plotly axes and clears on leave', () => {
  const calls = [], P = { Fx: { hover: (...args) => calls.push(['hover', ...args]), unhover: div => calls.push(['unhover', div]) } };
  const div = { getBoundingClientRect: () => ({ left: 100, top: 50 }), _fullLayout: { _plots: { xy: {
    xaxis: { _offset: 10, _length: 100, p2d: x => x / 10 }, yaxis: { _offset: 20, _length: 200, p2d: y => -y / 10 },
  } } } };
  hoverPlotlyAt(P, [div], { x: 160, y: 100 });
  assert.deepEqual(calls[0], ['hover', div, { xval: 5, yval: -3 }, ['xy']]);
  hoverPlotlyAt(P, [div], null); assert.deepEqual(calls[1], ['unhover', div]);
});
