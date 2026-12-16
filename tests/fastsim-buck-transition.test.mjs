import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync, rmSync, writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {pathToFileURL} from 'node:url';
import {runModel} from '../assets/js/fastsim/runner.js';
import {makeBuckTransition} from '../scripts/validation/fastsim-buck-ccm-dcm/model.mjs';

const dir = mkdtempSync(join(tmpdir(), 'eevl-buck-transition-')); let seq = 0;
const loader = code => { const f = join(dir, `m${seq++}.mjs`); writeFileSync(f, code); return import(pathToFileURL(f).href); };
test.after(() => rmSync(dir, {recursive: true, force: true}));
const window = (r, name, start, end) => Array.from(r.signals[name]).filter((_, i) => r.t[i] >= start && r.t[i] < end);
const mean = x => x.reduce((a, b) => a + b, 0) / x.length;

test('Buck com PI: degrau de carga provoca transição CCM para DCM', async (t) => {
  for (const dt of [2e-6, 1e-6]) {
    const r = await runModel(makeBuckTransition(dt), {}, {loader});
    const before = window(r, 'il', .02, .03), after = window(r, 'il', .07, .08);
    const vbefore = mean(window(r, 'vo', .02, .03)), vafter = mean(window(r, 'vo', .07, .08));
    const zero = after.filter(i => Math.abs(i) < .01).length / after.length;
    assert.ok(Math.min(...before) > 2, `CCM dt=${dt}`);
    assert.ok(Math.min(...after) > -0.002, `corrente negativa dt=${dt}`);
    assert.ok(zero > 0.3 && zero < 0.5, `trecho sem condução dt=${dt}: ${zero}`);
    assert.ok(Math.max(...after) > 0.6 && Math.max(...after) < 0.9);
    assert.ok(Math.abs(vbefore - 24) < 0.2 && Math.abs(vafter - 24) < 0.2);
    assert.equal(r.times.duty.length, 801);
    // Reference independently evaluates the specified discrete PI using the measured v_o[k].
    let xi = 0.5;
    for (let k = 0; k < r.times.duty.length; k++) {
      const index = Math.round(r.times.duty[k] / dt), e = 24 - r.signals.vo[index];
      const u = xi + 0.012 * e, duty = Math.max(.02, Math.min(.95, u));
      assert.ok(Math.abs(duty - r.signals.duty[k]) < 1e-11, `PI amostra ${k}`);
      if (u === duty) xi += .002 * e;
    }
    t.diagnostic(`dt=${dt} CCM Imin=${Math.min(...before).toFixed(4)} A; DCM Imax=${Math.max(...after).toFixed(4)} A, zero≈${(100*zero).toFixed(1)}%; Vout=${vafter.toFixed(4)} V`);
  }
});
