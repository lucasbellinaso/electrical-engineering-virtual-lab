import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { runModel, runScriptRole } from '../assets/js/fastsim/runner.js';
import { workspaceRows } from '../assets/js/fastsim/workspace-summary.js';
import { C, makeLoader } from './helpers/harness.mjs';

const dir = mkdtempSync(join(tmpdir(), 'eevl-fs-role-'));
const loader = makeLoader(dir);
test.after(() => rmSync(dir, { recursive: true, force: true }));

const model = (post, init = 'Rtot = 2; disp(Rtot);') => ({ format: 'eevl-fastsim-model', version: 1, name: 't',
  netlist: { components: [C('V', 'vdc', { p: 'n1', n: '0' }, { V: 'Vs/2' }), C('R1', 'resistor', { p: 'n1', n: 'n2' }, { R: 'Rv*2' }), C('R2', 'resistor', { p: 'n2', n: '0' }, { R: 'Rv*2' }),
    C('VM', 'voltmeter', { p: 'n2', n: '0', v: 'vo' }), C('P', 'probe', { u: 'vo' }, { name: 'out.v' })] },
  simulation: { tStop: 1e-4, dt: 1e-5, decimation: 1 }, parameters: { Vs: { value: 20 } }, constants: { Rv: 100 }, scripts: { init, functions: '', post } });

test('▶ init: roda só o init e devolve as variáveis e a saída', async () => {
  const lines = [];
  const r = await runScriptRole(model('m = mean(out_v);'), 'init', { Vs: 40 }, { loader, onLog: (s) => lines.push(s) });
  assert.equal(r.initVars.Rtot, 2);
  assert.equal(r.vars.m, undefined);   // post did not run
  assert.ok(lines.join('').includes('2'));
  const rows = workspaceRows({ initVars: r.initVars, postVars: r.postVars, instances: r.instances, constants: { Rv: 100 }, parameters: { Vs: {} } });
  assert.ok(rows.some((x) => x.name === 'Rtot' && x.group === 'init'));
});

test('▶ post: roda o post sobre o resultado de uma simulação e dá o mesmo que a simulação completa', async () => {
  const m = model('m = mean(out_v) + Rtot; figure(1); plot(t, out_v); disp(m);');
  const full = await runModel(m, { Vs: 40 }, { loader });
  const sim = { t: full.t, signals: full.signals, times: full.times };
  const lines = [];
  const r = await runScriptRole(m, 'post', { Vs: 40 }, { loader, onLog: (s) => lines.push(s), result: sim });
  assert.ok(Math.abs(r.postVars.m - full.postVars.m) < 1e-12);
  assert.ok(Math.abs(r.postVars.m - 12) < 1e-6);
  assert.equal(r.figures.length, 1);
  assert.deepEqual(r.output, full.output);
});

test('▶ post sem resultado de simulação é erro explícito; erro no script chega ao chamador', async () => {
  await assert.rejects(runScriptRole(model('x = 1;'), 'post', {}, { loader }), /no simulation result/);
  await assert.rejects(runScriptRole(model('x = 1;', 'y = ;'), 'init', {}, { loader }));
});
