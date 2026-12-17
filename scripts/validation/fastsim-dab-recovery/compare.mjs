// Run from repository root with the DAB JSON from #432 as the optional argument.
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {runModel} from '../../../assets/js/fastsim/runner.js';

const path = process.argv[2] ?? 'experiments/fast-sim/examples/dab-battery.json';
const model = JSON.parse(readFileSync(path, 'utf8'));
const loader = source => import('data:text/javascript;base64,' + Buffer.from(source).toString('base64'));
for (const dt of [50e-9,25e-9,100e-9]) {
  Object.assign(model.simulation, {dt, diodeLocalization:'precise',analysisPeriod:20e-6});
  const a = await runModel(model, {}, {loader});
  const mean = a.signals.analysis_AM3_mean;
  assert.equal(mean.length,200);
  assert.ok(mean.every(Number.isFinite));
  assert.equal(a.stats.diodeLocalization,'precise');
  const final = mean.slice(-10).reduce((s,v)=>s+v,0)/10;
  assert.ok(Math.abs(final-15)<0.02);
  let gates = 0;
  for (let k=1;k<=8;k++) {
    const key = 'analysis_MQ'+k+'_switch';
    const rises = a.times[key].filter((t,i)=>t>0 && a.signals[key][i]);
    assert.equal(rises.length,200);
    for (const t of rises.slice(-20)) {
      const v = a.signals['V_C'+k][Math.ceil(t/dt-1e-7)-1];
      assert.ok(v<0 && v>-2, 'MQ'+k+' before turn-on: '+v);
      gates++;
    }
  }
  model.simulation.analysisPeriod = 0;
  const b = await runModel(model, {}, {loader});
  for (const key of Object.keys(b.signals)) assert.deepEqual(b.signals[key],a.signals[key],key);
  assert.equal(a.stats.diodeSplits,b.stats.diodeSplits);
  assert.equal(a.stats.recoverySplits,b.stats.recoverySplits);
  console.log({dt,final,gates,periods:mean.length,recoveries:a.stats.recoverySplits});
}
