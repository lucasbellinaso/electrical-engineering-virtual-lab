/** Sequential, warmed Node benchmark of the unmodified and research-only engine variants. */
import {readFileSync,writeFileSync,rmSync} from 'node:fs';
import {resolve} from 'node:path';import {pathToFileURL} from 'node:url';import {randomUUID} from 'node:crypto';
import {performance} from 'node:perf_hooks';import os from 'node:os';
import {makeEngineVariant} from './variant.mjs';
const n=Number(process.env.BENCH_REPETITIONS??5),warm=Number(process.env.BENCH_WARMUPS??2),stop=Number(process.env.BENCH_DURATION??1);
if(!Number.isInteger(n)||n<3||!Number.isInteger(warm)||warm<1||!Number.isFinite(stop)||stop<=0||stop>1||Math.abs(Math.round(stop/1e-4)*1e-4-stop)>1e-12)throw Error('invalid benchmark configuration');
const runner=resolve('assets/js/fastsim/runner.js'),source=readFileSync(runner,'utf8'),engine=readFileSync(runner.replace('runner.js','engine.js'),'utf8'),token=randomUUID(),paths=[],runs={};
const template=JSON.parse(readFileSync('experiments/fast-sim/examples/inverter-motor.json','utf8'));template.scripts.post='';
const loader=s=>import('data:text/javascript;base64,'+Buffer.from(s).toString('base64'));
const med=x=>{let a=[...x].sort((a,b)=>a-b);return a.length%2?a[(a.length-1)/2]:(a[a.length/2-1]+a[a.length/2])/2;};
try{
 for(const mode of ['held','extrapolate']){
  const ep=runner.replace('runner.js',`bench-engine-${token}-${mode}.js`),rp=runner.replace('runner.js',`bench-runner-${token}-${mode}.js`);paths.push(ep,rp);
  writeFileSync(ep,makeEngineVariant(engine,mode));
  if(!source.includes("'./engine.js'"))throw Error('runner engine import changed');
  writeFileSync(rp,source.replace("'./engine.js'",`'./${ep.split('/').at(-1)}'`));
  runs[mode]=(await import(pathToFileURL(rp))).runModel;
 }
 const cases=[];for(const mech of [10,5,1])for(const mode of ['held','extrapolate'])cases.push({mech,mode});
 const result=Object.fromEntries(cases.map(c=>[`${c.mode}-${c.mech}`,[]]));
 async function run(c,phase,round){
  const m=structuredClone(template);Object.assign(m.simulation,{tStop:stop,dt:1e-6,decimation:100,mechDecimation:c.mech,thermalDecimation:1000,physicalCoupling:'predictive',switchingEvents:true,autoEventQuant:false,eventQuant:1/256,analysisPeriod:0});
  if(global.gc)global.gc();const begin=performance.now();const out=await runs[c.mode](m,{}, {loader});const ms=performance.now()-begin;
  if(out.t.length!==Math.round(stop/1e-4)+1||!out.stats.switchingEvents||out.stats.eventDivisions!==256||!Number.isFinite(out.signals.SPS1.at(-1))||!Number.isFinite(out.signals['M1.Te'].at(-1)))throw Error('invalid benchmark result');
  if(phase==='measured')result[`${c.mode}-${c.mech}`].push(ms);
  console.log(JSON.stringify({phase,round,mode:c.mode,mechanical_us:c.mech,ms,steps:out.stats.steps,events:out.stats.events,diodeSplits:out.stats.diodeSplits,final_speed:out.signals.SPS1.at(-1)}));
 }
 for(let round=0;round<warm+n;round++){
  const phase=round<warm?'warmup':'measured';
  // Alternate first method and rotate mechanical settings to distribute ordering effects.
  const mechOrder=[[10,5,1],[5,1,10],[1,10,5]][round%3],modes=round%2?['extrapolate','held']:['held','extrapolate'];
  for(const mech of mechOrder)for(const mode of modes)await run({mech,mode},phase,round);
 }
 const summaries={};for(const mech of [10,5,1]){const h=result[`held-${mech}`],p=result[`extrapolate-${mech}`];summaries[mech]={held_ms:h,extrapolate_ms:p,held_median_ms:med(h),extrapolate_median_ms:med(p),ratio:med(p)/med(h)};}
 console.log(JSON.stringify({summary:summaries,environment:{node:process.version,platform:process.platform,arch:process.arch,cpu:os.cpus()[0]?.model,logical_cpus:os.availableParallelism(),warmup_runs_per_case:warm,measured_runs_per_case:n,stop_s:stop,electrical_step_us:1,record_interval_us:100,gc_between_runs:!!global.gc,scope:'runModel including model compilation, simulation and recording; postprocessing excluded'}},null,2));
}finally{for(const p of paths)rmSync(p,{force:true});}
