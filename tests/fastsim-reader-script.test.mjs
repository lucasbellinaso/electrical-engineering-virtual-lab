// The output script that fails keeps the simulation, and the analysis of who reads the model runs apart from the author's (assets/js/fastsim/runner.js).
import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { changesByRun, runModel, runReaderScript } from '../assets/js/fastsim/runner.js';
import { C, makeLoader } from './helpers/harness.mjs';

const dir = mkdtempSync(join(tmpdir(), 'eevl-fs-reader-')), loader = makeLoader(dir);
test.after(() => rmSync(dir, { recursive: true, force: true }));
const model = (post, sub = '') => ({ format: 'eevl-fastsim-model', version: 1, name: 't',
  netlist: { components: [C('V', 'vdc', { p: 'n1', n: '0' }, { V: 'Vs/2' }), C('R1', 'resistor', { p: 'n1', n: '0' }, { R: 'Rv' }), C('VM', 'voltmeter', { p: 'n1', n: '0', v: 'vo' }), C('P', 'probe', { u: 'vo' }, { name: 'vo' })] },
  simulation: { tStop: 1e-4, dt: 1e-5, decimation: 1 }, parameters: { Vs: { value: 20 } }, constants: { Rv: 100 }, scripts: { init: 'nome = \'boost\'; k = 3;', functions: sub, post } });
const POST = "m = mean(vo); M = [1 2; 3 4]; titulo = 'autor'; figure(1); plot(t, vo); title('do autor'); writematrix(m, 'autor.csv');";

test('an output script that fails: thrown as before, or the whole result with the reason and what it had made', async () => {
  const bad = model("a = 1; disp('antes'); figure(1); plot(t, vo); b = naoexiste(2); c = 3;"), logs = [];
  await assert.rejects(runModel(bad, {}, { loader }), /post/);
  const r = await runModel(bad, {}, { loader, keepResult: true, onLog: (s) => logs.push(s) }), good = await runModel(model(''), {}, { loader });
  assert.match(r.postError, /post.*naoexiste/s); assert.deepEqual([...r.signals.vo], [...good.signals.vo]); assert.deepEqual([...r.t], [...good.t]); assert.equal(good.postError, undefined);
  assert.equal(r.postVars.a, 1); assert.equal('c' in r.postVars, false); assert.match(r.output.join('\n'), /antes/); assert.equal(r.figures.length, 1);
  const syntax = await runModel(model('x = ;'), {}, { loader, keepResult: true }); assert.match(syntax.postError, /post/); assert.equal(syntax.signals.vo.length, good.signals.vo.length);
});

test("the reader starts from the author's workspace, and nothing of it reaches the author", async () => {
  const m = model(POST), before = JSON.stringify(m), sim = await runModel(m, { Vs: 40 }, { loader }), kept = [...sim.signals.vo];
  const read = (code) => runReaderScript(m, code, { Vs: 40 }, { loader, result: sim });
  const r = await read("vo(2) = 99; M(1,1) = -1; q = 2*m + k; fprintf('%s %s\\n', titulo, class(M)); figure(1); plot(t, 2*vo); title('minha'); writematrix(q, 'meu.csv');");
  assert.equal(r.error, null); assert.deepEqual(r.vars, { q: 43 }); assert.deepEqual(Object.keys(r.changed).sort(), ['M', 'vo']); assert.deepEqual(r.changed.M, [[-1, 2], [3, 4]]);
  assert.deepEqual([...sim.signals.vo], kept); assert.equal(JSON.stringify(m), before);
  assert.match(r.output.join(''), /autor double/); assert.deepEqual(Object.keys(r.files), ['meu.csv'], "the author's file is not written again");
  const spec = r.figureOps.findLast((o) => o.op === 'set').spec; assert.equal(spec.axes[0].title, 'minha'); assert.equal(spec.axes[0].traces.length, 1, 'its own figure 1');
  const wipe = await read('clear; close all; z = 7;'); assert.equal(wipe.error, null); assert.deepEqual(wipe.vars, { z: 7 }); assert.equal(wipe.figureOps.filter((o) => o.op === 'set').length, 0);
});

test('an error of the reader is only of the reader, and an author script that fails still gives what it had', async () => {
  const m = model(POST), sim = await runModel(m, {}, { loader }), r = await runReaderScript(m, "a = 1; b = nada(1);", {}, { loader, result: sim });
  assert.match(r.error, /análise.*nada/s); assert.deepEqual(r.vars, { a: 1 }); assert.match((await runReaderScript(m, 'x = ;', {}, { loader, result: sim })).error, /análise/);
  const half = model('a = 5; b = nada(1);'), s2 = await runModel(half, {}, { loader, keepResult: true }); assert.deepEqual((await runReaderScript(half, 'c = a + 1;', {}, { loader, result: s2 })).vars, { c: 6 });
  await assert.rejects(runReaderScript(m, 'x = 1;', {}, { loader }), /no simulation result/);
});

test('a script that draws: the analysis has the values of the result, not the ones of another draw', async () => {
  assert.equal(changesByRun(model(POST)), false); assert.equal(changesByRun({ ...model(''), submodels: { s: model('t0 = tic;') } }), true);
  const m = model("b = rand(); quem = 'autor';"); m.scripts.init = "rng('shuffle'); a = rand();"; assert.equal(changesByRun(m), true);
  const sim = await runModel(m, {}, { loader }), read = (code, result) => runReaderScript(m, code, {}, { loader, result: { ...sim, scriptVars: { init: sim.initVars, post: sim.postVars }, ...result } });
  const r = await read('x = a; y = b; b = 1;'); assert.equal(r.error, null); assert.deepEqual(r.vars, { x: sim.initVars.a, y: sim.postVars.b }); assert.deepEqual(Object.keys(r.changed), ['b']);
  const t = await read('z = 1*strcmp(quem, "antes");', { scriptVars: { init: {}, post: { quem: 'antes' } } }); assert.equal(t.error, null); assert.deepEqual(t.vars, { z: 1 });
});
