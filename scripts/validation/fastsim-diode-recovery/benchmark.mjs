// Compare two checkouts in the same Node process. Run from repository root.
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { readFileSync } from 'node:fs';
import assert from 'node:assert/strict';
import os from 'node:os';

const template = JSON.parse(readFileSync('experiments/fast-sim/examples/inverter-motor.json'));
template.scripts.post = '';
for (const q of template.diagram.components) if (q.type === 'igbt') q.params.Roff = '1e9';
Object.assign(template.simulation, {tStop:0.1, dt:1e-6, decimation:100, mechDecimation:10,
  thermalDecimation:1000, physicalCoupling:'predictive', switchingEvents:true,
  autoEventQuant:false, eventQuant:1/256, diodeLocalization:'precise', analysisPeriod:0});
const loader = s => import('data:text/javascript;base64,'+Buffer.from(s).toString('base64'));
const variants = [];
for (const dir of [process.argv[2], '.']) {
  const load = name => import(pathToFileURL(resolve(dir, 'assets/js/fastsim', name+'.js')));
  const {createNetwork} = await load('network'), {runModel} = await load('runner');
  const net = createNetwork({elements:[
    {kind:'V', id:'V', a:'s', b:'0', input:0},
    {kind:'R', id:'R', a:'s', b:'r', value:2},
    {kind:'L', id:'L', a:'r', b:'d', value:1e-3},
    {kind:'D', id:'D', a:'d', b:'0', ron:0.01, roff:1e9, vf:1}
  ]});
  variants.push({
    quiet() {
      const st = net.stepper(1e-6, {locateDiodes:true, preciseDiodes:true, tauQuant:1/256});
      const x = net.x0(), u = [-10];
      for (let j=0; j<200000; j++) st.step(x,u,[]);
      return [x[0], st.stats().diodeSplits, st.stats().recoverySplits];
    },
    async foc() {
      const r = await runModel(structuredClone(template), {}, {loader});
      return [r.signals.SPS1.at(-1), r.stats.events, r.stats.diodeSplits, r.stats.recoverySplits];
    }
  });
}
console.log(process.version, os.cpus()[0].model);
for (const name of ['quiet','foc']) {
  const times = [[],[]];
  let expected;
  for (let round=0; round<12; round++) for (const i of (round%2 ? [1,0] : [0,1])) {
    const start = performance.now();
    const result = await variants[i][name]();
    const ms = performance.now()-start;
    expected ??= result;
    assert.deepEqual(result, expected);
    if (round>=2) times[i].push(ms);
  }
  console.log(name, expected, times.map(values => {
    values.sort((a,b)=>a-b);
    return {median:(values[4]+values[5])/2, p95:values[9], values};
  }));
}
