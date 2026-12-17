import assert from 'node:assert/strict';
import test from 'node:test';
import {readFileSync, mkdtempSync, rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {makeLoader} from './helpers/harness.mjs';
import {runModel} from '../assets/js/fastsim/runner.js';
import {EXAMPLES} from '../scripts/build-fastsim-examples.mjs';

const load = () => JSON.parse(readFileSync(new URL('../experiments/fast-sim/examples/dab-battery.json',import.meta.url)));
test('DAB generator verifies routing and preserves the eight shunts and equivalent transformer', () => {
  const model = load();
  assert.deepEqual(EXAMPLES['dab-battery']().model, model);
  const parts = model.diagram.components;
  assert.equal(parts.filter(c => c.type === 'mosfet').length, 8);
  assert.equal(parts.filter(c => c.type === 'capacitor' && c.params.C === 'Coss').length, 8);
  assert.equal(parts.filter(c => c.type === 'inductor').length, 0);
  const tr = parts.find(c => c.type === 'transformer').params;
  assert.equal(tr.level, 'equivalent');
  assert.deepEqual(['n1','n2','r1','r2','ll1','ll2','lm','rpar'].map(k => +tr[k]), [1,1,.02,.02,1e-5,1e-5,.002,1e5]);
});

test('DAB tracks a current ramp and reaches diode clamping before all eight gates rise', async t => {
  const dir = mkdtempSync(join(tmpdir(),'eevl-dab-'));
  t.after(() => rmSync(dir,{recursive:true,force:true}));
  const model = load();
  for (const c of model.diagram.components) {   // the example asks for no analysis: this test asks them on AM3 (period mean) and on the eight switches (command)
    if (c.id === 'AM3') Object.assign(c.params, {analysisMean: true, analysisPeriod: '2e-05'});
    if (c.type === 'mosfet') c.params.analysisSwitch = true;
  }
  const {signals:s, times, stats, figureOps} = await runModel(model, {}, {loader:makeLoader(dir)});
  assert.equal(stats.scriptCalls,201);
  assert.equal(s.phiDeg.length,201);
  assert.ok(s.phiDeg.every(v => Math.abs(v) <= 45));
  assert.deepEqual([...new Set(figureOps.filter(o => o.op === 'set').map(o => o.id))],[1,2,3]);
  assert.equal(s.iref[0],0);
  assert.equal(s.iref[20000],7.5);
  assert.equal(s.iref[40000],15);
  const avg = s.analysis_AM3_mean;
  assert.equal(avg.length,200);
  assert.ok(avg.every((v,i) => Math.abs(v - Math.min(15,(i+.5)*.15)) < 1));
  assert.ok(Math.abs(avg.slice(-10).reduce((a,b)=>a+b,0)/10 - 15) < .02);
  for (let k=1;k<=8;k++) {
    const key = 'analysis_MQ'+k+'_switch', pair = 'analysis_MQ'+(k%2?k+1:k-1)+'_switch';
    const timesOn = times[key].filter((v,i) => v>0 && s[key][i]);
    const timesOff = times[pair].filter((v,i) => v>0 && !s[pair][i]);
    assert.equal(timesOn.length,200);
    assert.equal(timesOff.length,200);
    for (const [i,on] of timesOn.entries()) {
      assert.ok(Math.abs(on-timesOff[i]-200e-9) < 0.21e-9);
      // Strictly preceding grid point, before the channel can clamp Vds.
      if(i>=180) {
        const v = s['V_C'+k][Math.ceil(on/model.simulation.dt-1e-7)-1];
        assert.ok(v < 0 && v > -2, 'MQ'+k+' before turn-on: '+v);
      }
    }
  }
});
