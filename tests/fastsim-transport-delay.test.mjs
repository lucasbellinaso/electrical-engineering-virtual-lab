import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync, rmSync, writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {pathToFileURL} from 'node:url';
import {FASTSIM_CATEGORIES} from '../assets/js/editor/domains/fastsim.js';
import {runModel} from '../assets/js/fastsim/runner.js';

const dir = mkdtempSync(join(tmpdir(), 'eevl-fstd-'));
let seq = 0;
const loader = (code) => { const file = join(dir, `m${seq++}.mjs`); writeFileSync(file, code); return import(pathToFileURL(file).href); };
test.after(() => rmSync(dir, {recursive: true, force: true}));

const run = (tau) => runModel({
  format: 'eevl-fastsim-model', version: 1,
  netlist: {components: [
    {id: 'R', type: 'ramp', ports: {y: 'u'}, params: {slope: '1000'}},
    {id: 'D', type: 'tdelay', ports: {u: 'u', y: 'y'}, params: {tau, x0: '-1'}},
    {id: 'P', type: 'probe', ports: {u: 'y'}, params: {name: 'y'}},
  ]},
  simulation: {tStop: 0.01, dt: 1e-4, decimation: 1},
}, {}, {loader});

test('the delay block is in the math menu', () => assert.ok(FASTSIM_CATEGORIES.find((c) => c.id === 'math').types.includes('tdelay')));

test('y(t) = u(t - tau), exact on a multiple of the step and interpolated otherwise', async () => {
  for (const tau of [0.002, 0.00235, 1e-4]) {
    const res = await run(String(tau));
    res.t.forEach((t, k) => {
      const want = t >= tau - 1e-9 ? 1000 * (t - tau) : -1;
      if (t >= tau + 1e-4 || t < tau - 1e-4) assert.ok(Math.abs(res.signals.y[k] - want) < 1e-6, `tau ${tau} t ${t}: ${res.signals.y[k]} != ${want}`);
    });
  }
});
