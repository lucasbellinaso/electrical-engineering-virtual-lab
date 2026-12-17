import {readFileSync,writeFileSync,mkdtempSync,cpSync,symlinkSync,rmSync,readdirSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {resolve,join} from 'node:path';
import {pathToFileURL} from 'node:url';
import {runModel as original} from '../../../assets/js/fastsim/runner.js';
const base=resolve('assets/js'), temp=mkdtempSync(join(tmpdir(),'eevl-diagnosis-'));
const loader=s=>import('data:text/javascript;base64,'+Buffer.from(s).toString('base64'));
const template=JSON.parse(readFileSync('experiments/fast-sim/examples/inverter-motor.json','utf8'));
template.scripts.post='';
function model(dt,roff){
 const m=structuredClone(template);
 Object.assign(m.simulation,{tStop:1,dt:dt*1e-6,decimation:100/dt,mechDecimation:10/dt,thermalDecimation:1000/dt,physicalCoupling:'predictive',switchingEvents:true,autoEventQuant:false,eventQuant:1/256,diodeLocalization:'precise',analysisPeriod:1e-4});
 for(const q of m.diagram.components) if(q.params) for(const key of ['Roff','R_off']) if(key in q.params) q.params[key]=String(roff);
 return m;
}
async function run(fn,dt,roff){
 try {await fn(model(dt,roff),{},{loader});return {success:true};}
 catch(e){return {message:e.message,code:e.code,time:e.time,offset:e.offset,bracket:e.bracket,diagnostic:e.diagnostic};}
}
try {
 cpSync(join(base,'fastsim'),join(temp,'fastsim'),{recursive:true});
 for(const name of readdirSync(base).filter(n=>n!=='fastsim')) symlinkSync(join(base,name),join(temp,name),'dir');
 const p=join(temp,'fastsim/network.js');
 let s=readFileSync(p,'utf8');
 const replace=(a,b)=>{if(!s.includes(a))throw Error('Trecho de instrumentação ausente');s=s.replace(a,b);};
 replace('let converged = false, probe = NaN;', 'let converged = false, probe = NaN, trace = [], reason = "iteration-limit";');
 replace('if ((b-a)*dt/nq <= timeTol && gb <= magTol) { converged = true; break; }','if ((b-a)*dt/nq <= timeTol && gb <= magTol) { converged = true; break; }');
 replace('if (!(q > a && q < b)) break;', 'if (!(q > a && q < b)) { reason = "no-representable-interior"; break; }');
 replace('const g = evalAt(q, d, on, threshold);','const g = evalAt(q, d, on, threshold);\n            trace.push({it,q,g,a,b,ga,gb,width:(b-a)*dt/nq}); if(trace.length>8) trace.shift();');
 replace('error.code = \'DIODE_REFINEMENT_FAILED\';','error.diagnostic = {reason, timeTol, magTol, maxIter, on, threshold, width:(b-a)*dt/nq, trace};\n            error.code = \'DIODE_REFINEMENT_FAILED\';');
 writeFileSync(p,s);
 const {runModel}=await import(pathToFileURL(join(temp,'fastsim/runner.js')));
 const results=[];
 for(const [dt,roff] of [[10,1e7],[5,1e8],[5,1e7],[5,1e9],[2,1e7],[2,1e8],[2,1e9]]){
  const baseline=await run(original,dt,roff);
  const instrumented=await run(runModel,dt,roff);
  results.push({dtUs:dt,roff,baseline,instrumented});
  console.log(dt,baseline.message,instrumented.message,instrumented.diagnostic?.reason);
 }
 writeFileSync('scripts/validation/fastsim-diode-merged/diagnosis.json',JSON.stringify(results,null,2)+'\n');
} finally {rmSync(temp,{recursive:true,force:true});}
