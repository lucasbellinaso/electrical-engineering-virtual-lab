import {runModel} from '../../../assets/js/fastsim/runner.js';
import {makeBuckTransition} from './model.mjs';
import {writeFileSync, mkdtempSync, rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {pathToFileURL} from 'node:url';

const path = process.argv[2], step = Number(process.argv[3] ?? 2e-6);
if (!path || !(Number.isFinite(step) && step > 0)) throw Error('Usage: node run.mjs output.json [dt_seconds]');
const dir = mkdtempSync(join(tmpdir(), 'eevl-buck-')); let seq = 0;
const loader = code => { const f = join(dir, `m${seq++}.mjs`); writeFileSync(f, code); return import(pathToFileURL(f).href); };
try {
  const r = await runModel(makeBuckTransition(step), {}, {loader});
  const signals = r.signals, t = r.t;
  const data = {t: [...t], i: [...signals.il], v: [...signals.vo], d: [...signals.duty], td: [...r.times.duty],
    switchT: [...r.times.analysis_S_switch], switchV: [...signals.analysis_S_switch]};
  writeFileSync(path, JSON.stringify(data));
  console.log(`FastSim: ${t.length} pontos, ${r.times.duty.length} amostras do controlador, ${r.stats.events} eventos, dt=${step} s.`);
} finally { rmSync(dir, {recursive: true, force: true}); }
