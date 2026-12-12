import test from 'node:test';
import assert from 'node:assert/strict';
import {evaluateWorkspace as evaluate, needsWorkspace} from '../assets/js/circuits/circuit-workspace.js';
import {parseSpiceNumber} from '../assets/js/editor/domains/analog.js';
import {mkdtempSync, writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {pathToFileURL} from 'node:url';

const dir = mkdtempSync(join(tmpdir(), 'ewf-'));
let seq = 0;
const loader = (code) => { const f = join(dir, `m${seq++}.mjs`); writeFileSync(f, code); return import(pathToFileURL(f).href); };
const evaluateWorkspace = (init, ex) => evaluate(init, ex, {loader});

test('init defines variables; field expressions resolve to numbers', async () => {
  const r = await evaluateWorkspace('Rl = 2*1000;\nf0 = 1e3;', {'R1.value': 'Rl/2', 'L1.value': '1/(2*pi*f0)^2/1e-6'});
  assert.ok(r.ok, r.message);
  assert.equal(r.values['R1.value'], 1000);
  assert.ok(Math.abs(r.values['L1.value'] - 1 / (2 * Math.PI * 1e3) ** 2 / 1e-6) < 1e-12);
  assert.equal(r.vars.Rl, 2000);
});

test('an undefined variable is an error with the name; an init error carries its line', async () => {
  const bad = await evaluateWorkspace('', {'R1.value': 'Rx*2'});
  assert.equal(bad.ok, false);
  assert.match(bad.message, /Rx/);
  const syn = await evaluateWorkspace('a = ;', {});
  assert.equal(syn.ok, false);
  assert.match(syn.message, /init/);
});

test('needsWorkspace: only text that is not already a number', () => {
  const p = (t) => { try { return parseSpiceNumber(t); } catch { return NaN; } };
  assert.equal(needsWorkspace('4.7k', p), false);
  assert.equal(needsWorkspace('Rl/2', p), true);
  assert.equal(needsWorkspace(12, p), false);
});
