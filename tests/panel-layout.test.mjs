import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { boundsPx, clampPx, keyTarget, STEP_PX, BIG_STEP_PX, parsePanelState, serializePanelState } from '../assets/js/ui/panel-layout-core.js?v=1.1.138';   // the same URL the apps import (a module is identified by its full URL)
import * as studio from '../experiments/scripts/layout-core.js';
import { SPEC, STORAGE_KEY } from '../experiments/circuit-editor/shell.js';

test('panel-layout-core: EEVL Scripts re-exports the shared maths (same functions)', () => {
  for (const n of ['boundsPx', 'clampPx', 'pxToPct', 'pctToPx', 'keyTarget', 'STEP_PX', 'BIG_STEP_PX']) assert.ok(n in studio, n);
  assert.equal(studio.keyTarget, keyTarget);
  assert.equal(studio.boundsPx, boundsPx);
});

test('panel-layout-core: bounds, clamp and keyboard for a left panel (sign +1) and a right panel (sign -1)', () => {
  const b = boundsPx(150, 1200, 700);
  assert.deepEqual(b, { min: 150, max: 500 });
  assert.equal(clampPx(9999, b), 500);
  assert.equal(clampPx(NaN, b), 150);
  const left = { axis: 'x', sign: 1 }, right = { axis: 'x', sign: -1 };
  assert.equal(keyTarget('ArrowRight', 300, b, left), 300 + STEP_PX);
  assert.equal(keyTarget('ArrowRight', 300, b, right), 300 - STEP_PX);
  assert.equal(keyTarget('ArrowLeft', 300, b, left, true), 300 - BIG_STEP_PX);
  assert.equal(keyTarget('Home', 300, b, left), 150);
  assert.equal(keyTarget('End', 300, b, left), 500);
  assert.equal(keyTarget('ArrowDown', 300, b, left), null);
});

test('panel-layout-core: stored state is validated per field and falls back to defaults', () => {
  const def = parsePanelState(null, SPEC);
  assert.deepEqual(def.sizes, { left: 280, right: 340, ws: 200, console: 180 });
  assert.deepEqual(def.collapsed, { left: false, right: false, console: true });   // the Warnings / Output panel starts minimized
  for (const bad of ['', 'x', '[]', '{"sizes":{"left":"9"}}', '{"sizes":{"left":1}}']) assert.deepEqual(parsePanelState(bad, SPEC).sizes, def.sizes, bad);
  const ok = parsePanelState('{"sizes":{"left":300,"right":9999,"ws":120},"collapsed":{"right":true,"x":true,"left":"yes"}}', SPEC);
  assert.deepEqual(ok.sizes, { left: 300, right: 340, ws: 120, console: 180 });
  assert.deepEqual(ok.collapsed, { left: false, right: true, console: true });
  assert.deepEqual(parsePanelState(serializePanelState(ok), SPEC), ok);
  assert.equal(STORAGE_KEY, 'eevl-circuit-editor-layout-v3');
});

test('panel-layout.js: no eval, no innerHTML, no inline style strings', async () => {
  for (const f of ['../assets/js/ui/panel-layout.js', '../experiments/circuit-editor/shell.js', '../experiments/circuit-editor/workspace-view.js']) {
    const src = await readFile(new URL(f, import.meta.url), 'utf8');
    assert.doesNotMatch(src, /\beval\s*\(|new Function|innerHTML|insertAdjacentHTML|\.cssText|setAttribute\('style'/, f);
  }
});

test('panel-layout-core: spec.collapsed sets a panel that starts minimized; a stored choice (true or false) wins', () => {
  const spec = { ...SPEC, panels: ['left', 'right'], collapsed: { right: true } };
  assert.deepEqual(parsePanelState(null, spec).collapsed, { left: false, right: true });
  assert.deepEqual(parsePanelState('{"collapsed":{"right":false}}', spec).collapsed, { left: false, right: false });
  assert.deepEqual(parsePanelState('{"collapsed":{"left":true}}', spec).collapsed, { left: true, right: true });
});
