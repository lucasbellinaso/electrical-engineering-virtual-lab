// The example that accompanies a paper (experiments/fast-sim/examples/pv-boost-mrac.evlm): what is shown on the canvas and cited, and the
// behaviour it is there to show. The limits are wide: they check the behaviour of this simulation, they do not validate the paper.
import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createEvlmDocument } from '../assets/js/evlm/edit.js';
import { runModel } from '../assets/js/fastsim/runner.js';
import { buildSimpleC } from '../assets/js/fastsim/simple-c-build.js';
import { compileWithWcc } from '../assets/js/c-compiler/compile-core.js';
import { makeLoader } from './helpers/harness.mjs';

const at = (p) => new URL(`../${p}`, import.meta.url), DOI = '10.1109/OJIA.2026.3687471';
const text = readFileSync(at('experiments/fast-sim/examples/pv-boost-mrac.evlm'), 'utf8');
const wasmBytes = readFileSync(at('assets/vendor/wcc/1/cc.wasm')), sysroot = JSON.parse(readFileSync(at('assets/vendor/wcc/1/sysroot.json'), 'utf8'));
const loader = makeLoader(mkdtempSync(join(tmpdir(), 'fs-pv-boost-')));
const view = createEvlmDocument(text).view, model = view.model;

test('the paper is cited in the model and on the canvas, and what is not in it is said', () => {
  assert.equal(view.canSimulate, true, JSON.stringify(view.problems));
  assert.equal(model.references.length, 1); assert.ok(model.references[0].includes(DOI));
  const notes = model.diagram.components.map((c) => c.params?.text).filter((t) => typeof t === 'string').join('\n');
  for (const name of ['Andrei C. Lima', 'Charles Schardong', 'Lucas V. Bellinaso', 'Rodrigo V. Tambara', 'Leandro Michels']) assert.ok(notes.includes(name), name);
  assert.ok(notes.includes(`https://doi.org/${DOI}`)); assert.match(notes, /CC BY 4\.0/); assert.match(notes, /Not given in the paper and chosen for this model/);
  for (const p of ['th0', 'Adist', 'fdist', 'KpV', 'KiV', 'tG']) assert.match(model.parameters[p].description, /not in the paper/, p);
});

test('irradiance step: at low irradiance the PI oscillates and the adaptive controller does not; both end on the reference', async () => {
  const m = structuredClone(model);
  await buildSimpleC(m, (job) => compileWithWcc(job, { wasmBytes, sysroot }));
  const { t, signals } = await runModel(m, { test: "'G 50-1000'" }, { loader });
  const n = Math.round(1e-4 / (t[1] - t[0]));   // mean of four switching periods
  const mean = (v) => { const out = []; let sum = 0; for (let i = 0; i < v.length; i++) { sum += v[i] - (i >= n ? v[i - n] : 0); out.push(sum / Math.min(i + 1, n)); } return out; };
  const range = (v, a, b) => { const x = v.filter((_, i) => t[i] >= a && t[i] < b); return [Math.min(...x), Math.max(...x)]; };
  const mrac = mean(signals.v_mrac), pi = mean(signals.v_pi);
  const [lo, hi] = range(mrac, 0.03, 0.04), [plo, phi] = range(pi, 0.03, 0.04);
  assert.ok(hi - lo < 3, `MRAC at 50 W/m2: ${lo}..${hi}`); assert.ok(phi - plo > 8, `PI at 50 W/m2: ${plo}..${phi}`);
  for (const v of [mrac, pi]) { const [a, b] = range(v, 0.055, 0.08); assert.ok(a > 0.95 * 67 && b < 1.05 * 67, `after the step: ${a}..${b}`); }
  assert.ok(Math.max(...range(mrac, 0.04, 0.05)) < 1.35 * 67);
});

test('the probing signal never passes its amplitude, for any released frequency and beyond it', async () => {
  const run = async (fdist, forced) => {
    const m = structuredClone(model); m.simulation.tStop = 0.05;
    if (forced) delete m.parameters.fdist.max;          // a copy may lose the limit of the field: the C code has its own
    if (forced) for (const d of Object.values(m.submodels ?? {})) delete d.parameters?.fdist?.max;
    await buildSimpleC(m, (job) => compileWithWcc(job, { wasmBytes, sysroot }));
    const { signals } = await runModel(m, { test: "'G 50-1000'", fdist: String(fdist), Adist: '1.5' }, { loader });
    const k = Object.keys(signals).find((x) => /disturbance/.test(x) && /DSPA/.test(x));
    assert.ok(k, Object.keys(signals).join(' ')); const v = Array.from(signals[k]);
    assert.ok(v.every(Number.isFinite)); return Math.max(...v.map(Math.abs));
  };
  assert.equal(model.parameters.fdist.max, 2000); assert.equal(await run(0), 0, 'no frequency, no signal');
  for (const f of [50, 700, 2000]) { const a = await run(f); assert.ok(a > 0.5 && a <= 1.5 + 1e-6, `${f} Hz: ${a}`); }
  const a = await run(20000, true); assert.ok(a > 0.5 && a <= 1.5 + 1e-6, `20 kHz: ${a}`);
});
