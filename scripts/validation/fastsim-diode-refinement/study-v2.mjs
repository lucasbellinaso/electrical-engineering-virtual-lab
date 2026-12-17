import {writeFileSync} from 'node:fs';
import {createNetwork} from '../../../assets/js/fastsim/network.js';
import {loadVariant} from './optimized.mjs';
import {run} from './cases.mjs';
const refined=(await loadVariant()).createNetwork;
const results=[];
for(const kind of ['off','on']) for(const dt of [4e-6,2e-6,1e-6,.5e-6])
for(const divisions of [64,256,4096]) for(const timeTol of [1e-10,1e-12,1e-14])
for(const magScale of [1,100]) for(const [variant,create] of [['current',createNetwork],['bracket',refined]]) {
  const config={kind,dt,divisions,timeTol,magScale,steps:Math.ceil(8e-6/dt)};
  try { const r=run(create,config); results.push({variant,...config,events:r.events,outputs:r.outputs,stats:r.stats}); }
  catch(error) { results.push({variant,...config,error:error.message,bracket:error.bracket}); }
}
for(const config of [{kind:'off',count:3},{kind:'on',count:3},{kind:'off',count:3,stagger:true},{kind:'on',count:3,stagger:true},{kind:'on',source:true}])
for(const [variant,create] of [['current',createNetwork],['bracket',refined]]) {
  try {results.push({variant,...config,...run(create,config)});}
  catch(error) {results.push({variant,...config,error:error.message,bracket:error.bracket});}
}
writeFileSync(process.argv[2]??'/tmp/diode-refinement.json',JSON.stringify({node:process.version,results},null,2));
console.log({runs:results.length,failures:results.filter(r=>r.error).length});
