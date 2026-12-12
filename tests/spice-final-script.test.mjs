// Slice 5 of the EEVL Spice workspace: the FINAL script runs over the signals of a simulation (vectors) plus the variables of the initial script.
import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync, writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {pathToFileURL} from 'node:url';
import {evaluateFinal, signalIdentifier} from '../assets/js/circuits/circuit-workspace.js';

const dir = mkdtempSync(join(tmpdir(), 'final-'));
let seq = 0;
const loader = (code) => { const f = join(dir, `m${seq++}.mjs`); writeFileSync(f, code); return import(pathToFileURL(f).href); };
const t = Float64Array.from([0, 1, 2, 3]), vout = Float64Array.from([0, 2, 4, 6]);

test('signalIdentifier: names of signals become identifiers', () => {
  assert.equal(signalIdentifier('V(out)'), 'V_out_');
  assert.equal(signalIdentifier('I(R1)'), 'I_R1_');
  assert.equal(signalIdentifier('3v'), '_3v');
  assert.equal(signalIdentifier('vo'), 'vo');
});

test('final script sees the init variables and the signals; what it defines comes back in `fresh`', async () => {
  const r = await evaluateFinal('k = 10;', 'peak = max(vo) * k;\nn = length(t);', {t, vo: vout}, {loader});
  assert.ok(r.ok, r.message);
  assert.equal(r.fresh.peak, 60);
  assert.equal(r.fresh.n, 4);
  assert.ok(!('k' in r.fresh) && !('vo' in r.fresh), 'inputs are not listed as new');
});

test('final script plots: figure operations come back for the Figures panel', async () => {
  const r = await evaluateFinal('', 'plot(t, vo);', {t, vo: vout}, {loader});
  assert.ok(r.ok, r.message);
  assert.ok(r.figureOps.some((o) => o.op === 'set'), JSON.stringify(r.figureOps).slice(0, 200));
  structuredClone(r.figureOps);   // it crosses the Worker boundary
});

test('errors: an undefined variable in the final script names the script, a bad init stops before it', async () => {
  const a = await evaluateFinal('', 'y = nada + 1;', {t}, {loader});
  assert.equal(a.ok, false); assert.match(a.message, /^final: /);
  const b = await evaluateFinal('x = ;', 'y = 1;', {t}, {loader});
  assert.equal(b.ok, false); assert.match(b.message, /^init: /);
});

test('.step: {columns} becomes a matrix (rows x steps) the script can index', async () => {
  const cols = [Float64Array.from([1, 2, 3]), Float64Array.from([10, 20, 30])];
  const r = await evaluateFinal('', 'sz = size(vo, 2);\nlast = vo(3, 2);\nm = max(vo(:, 1));', {t: Float64Array.from([0, 1, 2]), vo: {columns: cols}}, {loader});
  assert.ok(r.ok, r.message);
  assert.deepEqual([r.fresh.sz, r.fresh.last, r.fresh.m], [2, 30, 3]);
});
