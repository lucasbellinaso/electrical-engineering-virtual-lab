import {readFileSync,writeFileSync,renameSync} from 'node:fs';
import {performance} from 'node:perf_hooks';
import os from 'node:os';
import {runModel} from '../../../assets/js/fastsim/runner.js';
const worker=Number(process.argv[2]);
if(![0,1].includes(worker)) throw Error('worker 0 or 1 required');
const template=JSON.parse(readFileSync('experiments/fast-sim/examples/inverter-motor.json','utf8'));
template.scripts.post='';
const loader=s=>import('data:text/javascript;base64,'+Buffer.from(s).toString('base64'));
const cases=[];
for(const dt of [10,5,2,1,.5]) for(const roff of [1e7,1e8,1e9]) for(const mode of ['off','fast','precise']) cases.push({dt,roff,mode});
const output={worker,node:process.version,cpu:os.cpus()[0]?.model,results:[]};
const dest='scripts/validation/fastsim-diode-merged/matrix-final-'+worker+'.json';
function save(){writeFileSync(dest+'.tmp',JSON.stringify(output,null,2));renameSync(dest+'.tmp',dest);}
function model(c,stop){
 const m=structuredClone(template);
 Object.assign(m.simulation,{tStop:stop,dt:c.dt*1e-6,decimation:100/c.dt,mechDecimation:10/c.dt,thermalDecimation:1000/c.dt,physicalCoupling:'predictive',switchingEvents:true,autoEventQuant:false,eventQuant:1/256,diodeLocalization:c.mode,analysisPeriod:1e-4});
 for(const q of m.diagram.components) {
  if(q.params && 'Roff' in q.params) q.params.Roff=String(c.roff);
  if(q.params && 'R_off' in q.params) q.params.R_off=String(c.roff);
 }
 return m;
}
const mean=a=>{let s=0;for(const x of a)s+=x;return s/a.length};
const rms=a=>Math.sqrt(mean(Array.from(a,x=>x*x)));
await runModel(model(cases[worker],.002),{}, {loader});
for(let i=worker;i<cases.length;i+=2){
 const c=cases[i];
 try{
  const m=model(c,1),start=performance.now(),r=await runModel(m,{}, {loader}),ms=performance.now()-start;
  const a=r.signals;
  const get=k=>{if(!a[k]?.length)throw Error('missing '+k+' '+Object.keys(a).join(','));return a[k]};
  const last=k=>get(k).at(-1);
  const row={...c,wallMs:ms,phaseRms:['AM1','AM2','AM3'].map(k=>rms(get('analysis_'+k+'_rms'))),meanVab:mean(get('analysis_VM1_mean')),rmsPeriodMeanVab:rms(get('analysis_VM1_mean')),speedFinal:last('SPS1'),torqueFinal:last('M1.Te'),lossMeanW:mean(Array.from(get('Q1.Ploss'),(_,i)=>[1,2,3,4,5,6].reduce((s,q)=>s+get('Q'+q+'.Ploss')[i],0))),stats:r.stats};
  if(!row.phaseRms.every(Number.isFinite)||!Number.isFinite(row.meanVab))throw Error('nonfinite metrics');
  output.results.push(row);
 }catch(e){output.results.push({...c,error:String(e),stack:e.stack?.replaceAll('file://'+process.cwd()+'/', '')});}
 save();console.log(worker,i,JSON.stringify(output.results.at(-1)).slice(0,180));
}
