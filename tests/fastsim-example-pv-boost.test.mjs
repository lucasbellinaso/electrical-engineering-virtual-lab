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
import { isOff, offId, partsOf, unfold } from '../assets/js/fastsim/scenarios.js';
import { curveSource } from '../assets/js/core/photovoltaic.js';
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
  for (const p of ['th0', 'Adist', 'fdist', 'KpV', 'KiV', 'tG', 'Gsweep']) assert.match(model.parameters[p].description, /not in the paper/, p);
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

/** Runs a scenario of the file, for a shorter time when asked. */
const scenario = async (name, sim = {}, output = true, test = null) => {   // `test`: another test of the paper, run as this scenario is
  const s = structuredClone(model.scenarios.find((x) => x.name === name)), m = structuredClone(model); if (test) s.values.test = `'${test}'`;
  Object.assign(m.simulation, { tStop: s.tStop, dt: s.dt, decimation: s.decimation }, sim);
  const parts = partsOf(m.diagram), out = new Map(Object.entries(unfold(m.scenarios, parts).find((x) => x.name === name).values).filter(([k]) => isOff(k)).map(([k, v]) => [offId(k), v]));
  for (const c of m.diagram.components) if (out.has(c.id)) { if (out.get(c.id)) c.disabled = true; else delete c.disabled; }
  if (!output) m.scripts.post = '';
  await buildSimpleC(m, (job) => compileWithWcc(job, { wasmBytes, sysroot }));
  return runModel(m, s.values, { loader });
};
const tail = (r, k, from) => { const t = r.t, v = r.signals[k]; let sum = 0, n = 0; for (let i = 0; i < t.length; i++) if (t[i] >= from) { sum += v[i]; n++; } return sum / n; };

test('there is one scenario for each simulation that a figure of the paper shows, and each one names its figure', () => {
  const list = model.scenarios, text = list.map((s) => s.label).join('\n'), choices = model.parameters.test.choices.map((c) => String(c).replace(/'/g, ''));
  for (const what of ['Fig. 6', 'Fig. 7(a)', 'Fig. 7(b)', '9(a)', 'Fig. 9(b)', '9(c)', '9(d)', 'Fig. 10', 'Fig. 11', 'Fig. 12']) assert.ok(text.includes(what), what);
  assert.equal(list.length, 7); for (const s of list) { assert.match(s.label, /^Fig\. /); assert.ok(choices.includes(String(s.values.test).replace(/'/g, '')), s.name); }
  const groups = partsOf(model.diagram).groups; for (const s of list) { assert.equal(s.disabled.length, 1); assert.ok(groups.has(s.disabled[0]), s.name); assert.ok(s.dt > 0 && s.tStop > 0); }
});

test('the averaged converter gives the mean values of the switched one, in continuous and discontinuous conduction', async () => {
  for (const [name, irr] of [['triangle, MPPT', 100], ['ramp 875-1000', 875]]) {
    const avg = await scenario('fig12', { tStop: 0.1 }, false, name), m = structuredClone(model); m.simulation.tStop = 0.1; m.scripts.post = '';
    await buildSimpleC(m, (job) => compileWithWcc(job, { wasmBytes, sysroot }));
    const sw = await runModel(m, { test: `'${name}'` }, { loader });
    assert.equal(sw.signals.irradiance.at(-1), irr); assert.equal(avg.signals.irradiance.at(-1), irr);
    assert.equal(tail(avg, 'ccm_mrac', 0.09) > 0.5, irr > 500, 'conduction mode');
    for (const k of ['v_mrac', 'v_pi', 'i_mrac', 'i_pi']) { const a = tail(avg, k, 0.06), b = tail(sw, k, 0.06); assert.ok(Math.abs(a - b) < 0.03 * Math.abs(b), `${name} ${k}: ${a} and ${b}`); }
  }
});

test('MPPT on a ramp: both controllers stay near the maximum power, and the energy is of the slope of the paper', async () => {
  const out = (await scenario('fig12', { tStop: 3 }, true, 'ramp 625-875')).output.join(''), m = /Available energy: ([\d.]+) Wh. Captured: MRAC ([\d.]+) %, PI ([\d.]+) %/.exec(out);
  assert.ok(m, out); assert.ok(Math.abs(Number(m[1]) - 0.2749) < 0.003, m[1]); for (const x of [m[2], m[3]]) assert.ok(Number(x) > 98 && Number(x) < 100.3, x);
});

test('the maximum power written in the output script is the one of the array on the canvas', () => {
  const src = curveSource('desoto', { voc: 95, isc: 8.33, vmp: 67, imp: 7.5, alpha: 0.045, beta: -0.275, cells: 144, series: 1, parallel: 1, rd: 1, irradiance: 1000, temperature: 25 });
  const pv = model.diagram.components.find((c) => c.id === 'PVA').params; assert.deepEqual([pv.Voc, pv.Isc, pv.Vmp, pv.Imp].map(String), ['95', '8.33', '67', '7.5']);
  const Pp = /Pp = \[([^\]]+)\]/.exec(model.scripts.post)[1].trim().split(/\s+/).map(Number); assert.equal(Pp.length, 11);
  for (let g = 1; g <= 10; g++) { const y = src.exact(100 * g, 25); let best = 0; src.x.forEach((x, i) => { if (x > 40 && x < 95) best = Math.max(best, -x * y[i]); }); assert.ok(Math.abs(best - Pp[g]) < 0.004 * Pp[g], `${100 * g} W/m2: ${best} and ${Pp[g]}`); }
});
