import {readFileSync,writeFileSync,renameSync} from 'node:fs';
import {performance} from 'node:perf_hooks';
import os from 'node:os';
import {runModel} from '../../../assets/js/fastsim/runner.js';

const template=JSON.parse(readFileSync('experiments/fast-sim/examples/inverter-motor.json','utf8'));
template.scripts.post='';
const loader=s=>import('data:text/javascript;base64,'+Buffer.from(s).toString('base64'));
const modes=['off','fast','precise'];
const finiteSample=x=>typeof x==='number'?Number.isFinite(x):(Array.isArray(x)||ArrayBuffer.isView(x))&&Array.from(x).every(finiteSample);
const dest='scripts/validation/fastsim-diode-merged/benchmark.json';
const report={environment:{node:process.version,platform:process.platform,arch:process.arch,cpu:os.cpus()[0]?.model,parallelism:os.availableParallelism(),sharedCPU:true,gc:!!global.gc},configuration:{duration:1,dt:1e-6,mechanicalUs:10,thermalUs:1000,recordUs:100,voltage:600,roff:'1e9',coupling:'predictive',switchingEvents:true,eventQuant:1/256,analysisPeriod:0,warmups:1,repetitions:3,scope:'runModel including compilation and recording'},runs:[],summary:{}};
function save(){writeFileSync(dest+'.tmp',JSON.stringify(report));renameSync(dest+'.tmp',dest);}
for(let round=0;round<4;round++){
 const order=round%2?[...modes].reverse():modes;
 for(const mode of order){
  const row={round,phase:round?'measured':'warmup',mode};
  try{
   const m=structuredClone(template);
   for(const c of m.diagram.components)if(c.type==='igbt')c.params.Roff='1e9';
   Object.assign(m.simulation,{tStop:1,dt:1e-6,decimation:100,mechDecimation:10,thermalDecimation:1000,physicalCoupling:'predictive',switchingEvents:true,autoEventQuant:false,eventQuant:1/256,diodeLocalization:mode,analysisPeriod:0});
   if(global.gc)global.gc();
   const start=performance.now();
   const out=await runModel(m,{}, {loader});
   row.ms=performance.now()-start;
   row.stats=out.stats;
   row.samples=out.t.length;
   row.finite=Array.from(out.t).every(Number.isFinite)&&Object.values(out.signals).every(a=>Array.from(a).every(finiteSample));
   row.finalSpeed=out.signals.SPS1?.at(-1);
   row.finalTorque=out.signals['M1.Te']?.at(-1);
   if(!row.finite||row.samples!==10001||!out.stats.switchingEvents||out.stats.eventDivisions!==256||!Number.isFinite(row.finalSpeed)||!Number.isFinite(row.finalTorque))throw Error('Invalid simulation output');
  }catch(e){row.error=String(e);row.stack=e.stack;}
  report.runs.push(row);save();console.log(JSON.stringify({round,mode,ms:row.ms,error:row.error,events:row.stats?.events,diodeSplits:row.stats?.diodeSplits}));
 }
}
for(const mode of modes){
 const rows=report.runs.filter(r=>r.mode===mode&&r.phase==='measured'&&!r.error);
 const ms=rows.map(r=>r.ms).sort((a,b)=>a-b);
 report.summary[mode]={successful:rows.length,medianMs:ms.length===3?ms[1]:null,minMs:ms[0]??null,maxMs:ms.at(-1)??null,events:rows.map(r=>r.stats.events),diodeSplits:rows.map(r=>r.stats.diodeSplits)};
}
save();console.log(JSON.stringify(report.summary));
if(report.runs.some(r=>r.error))process.exitCode=1;
