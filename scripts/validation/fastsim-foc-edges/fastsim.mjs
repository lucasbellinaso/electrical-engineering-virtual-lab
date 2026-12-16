import {readFileSync,writeFileSync,mkdtempSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join,resolve} from 'node:path';
import {pathToFileURL} from 'node:url';
const output=process.argv[2];if(!output)throw Error('output CSV required');
const runner=resolve('assets/js/fastsim/runner.js'),src=readFileSync(runner,'utf8'),marker='const plan = compileModel(flat, resolved, { scriptHost });';
if(!src.includes(marker))throw Error('runner instrumentation point changed');
const temporary=runner.replace('runner.js',`wave-observer-${process.pid}.js`), dir=mkdtempSync(join(tmpdir(),'eevl-wave-'));let seq=0;
const wanted=['AM1','AM2','AM3','VM1','SPS1'];
globalThis.waveRecords=plan=>{plan.records=plan.records.filter(x=>x.names.some(n=>wanted.includes(n)))};
try{
 writeFileSync(temporary,src.replace(marker,marker+'\n  globalThis.waveRecords(plan);'));
 const {runModel}=await import(pathToFileURL(temporary));
 const loader=s=>{const p=join(dir,`${seq++}.mjs`);writeFileSync(p,s);return import(pathToFileURL(p).href)};
 const m=JSON.parse(readFileSync('experiments/fast-sim/examples/inverter-motor.json','utf8'));m.scripts.post='';
 Object.assign(m.simulation,{tStop:0.602,dt:1e-6,decimation:1,mechDecimation:10,thermalDecimation:1000,physicalCoupling:'predictive',switchingEvents:true,autoEventQuant:false,eventQuant:1/256,analysisPeriod:0.0001});
 const r=await runModel(m,{}, {loader});
 if(r.t.length!==602001||!r.stats.switchingEvents||r.stats.eventDivisions!==256)throw Error('unexpected simulation configuration');
 const rows=['time,wm,ia,ib,ic,vab'];for(let i=600000;i<r.t.length;i++)rows.push([r.t[i],r.signals.SPS1[i],r.signals.AM1[i],r.signals.AM2[i],r.signals.AM3[i],r.signals.VM1[i]].join(','));
 writeFileSync(output,rows.join('\n'));let traces={};for(let q=1;q<=6;q++){let k=`analysis_Q${q}_switch`;if(!r.times[k])throw Error(`missing ${k}; ${Object.keys(r.times)}`);let time=Array.from(r.times[k]),state=Array.from(r.signals[k]);traces[`Q${q}`]={time,state};}writeFileSync(output+'.gates.json',JSON.stringify(traces));console.log(JSON.stringify({stats:r.stats,samples:rows.length-1}));
}finally{rmSync(temporary,{force:true});rmSync(dir,{recursive:true,force:true});delete globalThis.waveRecords;}
