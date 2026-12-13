import test from 'node:test';
import assert from 'node:assert/strict';
import { writeFileSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { runModel } from '../assets/js/fastsim/runner.js';
import { summarizeVars } from '../assets/js/fastsim/workspace-summary.js';

const dir = mkdtempSync(join(tmpdir(), 'eevl-fstemp-'));
let seq = 0;
const loader = (code) => { const f = join(dir, `m${seq++}.mjs`); writeFileSync(f, code); return import(pathToFileURL(f).href); };
test.after(() => rmSync(dir, { recursive: true, force: true }));

test('generated script-argument temporaries preserve user workspace variables by origin', async () => {
  const model = {
    format: 'eevl-fastsim-model', version: 1, name: 'workspace temporaries',
    netlist: { components: [
      { id: 'R', type: 'ramp', ports: { y: 'u' }, params: { slope: 1 } },
      { id: 'S', type: 'script', ports: { u1: 'u', y1: 'y' }, params: { fn: 'f', nin: 1, nout: 1, Ts: 0, args: 'fsa_0_0' } },
    ] },
    simulation: { tStop: 0.001, dt: 0.001, decimation: 1 },
    scripts: { init: '__fs_internal_0 = 17; fsa_0_0 = 99; fsp_0 = 8; fss_0 = 7; fsq_0 = 6;', functions: 'function y = f(u, x)\ny = x;\nend', post: 'disp(fsa_0_0);' },
  };
  const result = await runModel(model, {}, { loader });
  assert.equal(result.initVars.__fs_internal_0, 17);
  assert.equal(Object.hasOwn(result.vars, '__fs_internal_1'), false);
  assert.equal(result.initVars.fsa_0_0, 99);
  assert.equal(result.initVars.fsp_0, 8);
  assert.equal(result.initVars.fss_0, 7);
  assert.equal(result.initVars.fsq_0, 6);
  assert.equal(result.output.at(-1), '99\n');
  assert.deepEqual(summarizeVars({ fsa_0_0: 1, fsp_0: 2, fss_0: 3, fsq_0: 4 }).map((x) => x.name), ['fsa_0_0', 'fsp_0', 'fsq_0', 'fss_0']);
});
