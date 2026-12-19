// The analysis of a model (type and DC/AC sweep settings) is saved in the .evlm as the model's default, and a caller that only simulates
// (readSimulationModel, for EEVL Scripts) reads the simulation part of the file, skips the drawing and overrides the analysis.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { runModel } from '../assets/js/fastsim/runner.js';
import { parseModelText, printModelText } from '../assets/js/fastsim/text-model.js';
import { checkAnalysis, defaultAnalysis, withAnalysisOverrides, isDefaultAnalysis } from '../assets/js/fastsim/analysis-settings.js';
import { readSimulationModel } from '../assets/js/fastsim/simulation-model.js';
import { modelFileText, readModelFile } from '../experiments/fast-sim/model-file.js';
import { makeLoader } from './helpers/harness.mjs';

const dir = mkdtempSync(join(tmpdir(), 'eevl-fsan-'));
const loader = makeLoader(dir);
test.after(() => rmSync(dir, { recursive: true, force: true }));
const example = (n) => readFileSync(new URL(`../experiments/fast-sim/examples/${n}`, import.meta.url), 'utf8');
const ANALYSIS = { type: 'ac', dc: { param: 'Vdc', start: 0, stop: '10k', points: 5 }, ac: { input: 'X1.g', amp: 0.02, out: 'vo, iL', fstart: 1, fstop: 1000 } };

test('analysis settings: defaults, validation and overrides', () => {
  assert.deepEqual(checkAnalysis(undefined).analysis, defaultAnalysis());
  assert.equal(defaultAnalysis().type, 'tran');
  const r = checkAnalysis(ANALYSIS);
  assert.equal(r.ok, true);
  assert.equal(r.analysis.ac.points, 20, 'missing keys take the default');
  for (const bad of [{ type: 'noise' }, { tran: {} }, { dc: { step: 1 } }, { ac: { amp: [1] } }, { dc: { param: 3 } }, []]) assert.equal(checkAnalysis(bad).ok, false, JSON.stringify(bad));
  const o = withAnalysisOverrides(ANALYSIS, { type: 'dc', dc: { stop: 20 } });
  assert.equal(o.ok, true);
  assert.deepEqual([o.analysis.type, o.analysis.dc.param, o.analysis.dc.stop, o.analysis.ac.amp], ['dc', 'Vdc', 20, 0.02]);
  assert.equal(withAnalysisOverrides(ANALYSIS, { type: 'x' }).ok, false);
  assert.equal(withAnalysisOverrides(ANALYSIS, { tStop: 1 }).ok, false);
  assert.equal(isDefaultAnalysis(defaultAnalysis()), true);
});

test('the analysis is written in the .evlm only when it differs from the default, and read back', () => {
  const m = readModelFile(example('buck-submodel.json'), 'buck.json').model;
  assert.ok(!/^\s*analysis\s*$/m.test(printModelText(m)), 'default analysis: no section');
  m.analysis = ANALYSIS;
  const text = printModelText(m);
  assert.match(text, /^ {2}analysis\n {4}type = ac\n {4}dc param=Vdc stop=10k points=5\n {4}ac input=X1\.g amp=0\.02 out='vo, iL' fstart=1 fstop=1000\n {2}end$/m);
  const parsed = parseModelText(text);
  assert.equal(parsed.ok, true, JSON.stringify(parsed.errors));
  assert.deepEqual(parsed.model.analysis, checkAnalysis(ANALYSIS).analysis);
  // through the page's file functions too
  const back = readModelFile(modelFileText(m).text, 'buck.evlm');
  assert.equal(back.ok, true, back.message);
  assert.deepEqual(back.model.analysis, checkAnalysis(ANALYSIS).analysis);
});

test('errors of the analysis section carry the line', () => {
  const src = (body) => `model m\n  analysis\n    ${body}\n  end\nend\n`;
  assert.equal(parseModelText(src('dc step=1')).errors[0].code, 'analysisSyntax');
  assert.equal(parseModelText(src('noise f=1')).errors[0].line, 3);
  assert.equal(parseModelText(src('type = noise')).errors[0].code, 'analysisSyntax');
  assert.equal(parseModelText('model m\n  model s\n    analysis\n      type = dc\n    end\n  end\nend\n').errors[0].code, 'analysisSyntax', 'only in the main model');
});

test('readSimulationModel: only the simulation part is read; the drawing is skipped, even when broken', async () => {
  const m = readModelFile(example('buck-submodel.json'), 'buck.json').model;
  m.simulation.tStop = 0.002;
  m.analysis = ANALYSIS;
  const saved = modelFileText(m).text;
  assert.match(saved, /^ {2}wires$/m);
  // a drawing nobody could draw: unknown component in layout, bad wire, bad drawing
  const broken = saved.replace(/^( {2}layout\n)/m, '$1    NOPE at (0, 0)\n').replace(/^( {2}wires\n)/m, '$1    W999 from ??? to\n').replace(/^( {2}end\nend\n?)$/, '  drawings\n    D1 = triangle() at (0, 0)\n  end\n$1');
  assert.equal(parseModelText(broken).ok, false, 'the full reader sees the broken drawing');
  const r = readSimulationModel(broken);
  assert.equal(r.ok, true, JSON.stringify(r.errors));
  for (const k of ['diagram', 'layout', 'wiring', 'drawings']) assert.equal(r.model[k], undefined, k);
  assert.deepEqual(r.analysis, checkAnalysis(ANALYSIS).analysis, 'the file default');
  const [ra, rb] = await Promise.all([runModel(m, {}, { loader }), runModel(r.model, {}, { loader })]);
  assert.equal(rb.t.length, ra.t.length);
  for (const k of ['vo', 'iL', 'duty']) assert.deepEqual(Array.from(rb.signals[k]), Array.from(ra.signals[k]), k);
  // overrides of the caller replace the file default, key by key
  const o = readSimulationModel(saved, { analysis: { type: 'dc', dc: { points: 21 } } });
  assert.deepEqual([o.analysis.type, o.analysis.dc.points, o.analysis.dc.param, o.model.analysis.type], ['dc', 21, 'Vdc', 'dc']);
  assert.equal(readSimulationModel(saved, { analysis: { type: 'noise' } }).ok, false);
  // syntax errors in the simulation part still stop it
  assert.equal(readSimulationModel(saved.replace('netlist\n', 'netlist\n    R9 = resitor(p=a, n=b)\n')).ok, false);
});
