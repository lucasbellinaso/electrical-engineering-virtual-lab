import {readFileSync,writeFileSync,mkdtempSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join,resolve} from 'node:path';
import {pathToFileURL} from 'node:url';
const output=process.argv[2],stepUs=Number(process.argv[3]??1),mechUs=Number(process.argv[4]??10);if(!output||![1,0.5].includes(stepUs)||![1,5,10].includes(mechUs)||mechUs/stepUs%1)throw Error('invalid electrical or mechanical step');
const runner=resolve('assets/js/fastsim/runner.js'),src=readFileSync(runner,'utf8'),marker='const plan = compileModel(flat, resolved, { scriptHost });';
if(!src.includes(marker))throw Error('runner instrumentation point changed');
const engine=runner.replace('runner.js','engine.js'), engtmp=runner.replace('runner.js',`engine-observer-${process.pid}.js`), temporary=runner.replace('runner.js',`wave-observer-${process.pid}.js`), dir=mkdtempSync(join(tmpdir(),'eevl-wave-'));let seq=0;
const wanted=['AM1','AM2','AM3','VM1','SPS1'];
globalThis.waveRecords=plan=>{plan.records=plan.records.filter(x=>x.names.some(n=>wanted.includes(n)))};
try{
 const engineSource=readFileSync(engine,'utf8'), captureMarker='    evalSignals();\n    if (onChunk';
 if(!engineSource.includes(captureMarker))throw Error('engine instrumentation point changed');
 writeFileSync(engtmp,engineSource.replace(captureMarker,"    evalSignals();\n    if (Math.abs(c.t-0.6)<1e-13) globalThis.waveState({time:c.t,names:E.net.stateNames,x:Array.from(xe),motors:motors.map(z=>({id:z.m.id,state:{...z.st}})),ym:Array.from(ym)});\n    if (onChunk"));
 globalThis.waveState=snapshot=>writeFileSync(output+'.state.json',JSON.stringify(snapshot));
 writeFileSync(temporary,src.replace("'./engine.js'",`'./${engtmp.split('/').at(-1)}'`).replace(marker,marker+'\n  globalThis.waveRecords(plan);'));
 const {runModel}=await import(pathToFileURL(temporary));
 const loader=s=>{const p=join(dir,`${seq++}.mjs`);writeFileSync(p,s);return import(pathToFileURL(p).href)};
 const m=JSON.parse(readFileSync('experiments/fast-sim/examples/inverter-motor.json','utf8'));m.scripts.post='';
 Object.assign(m.simulation,{tStop:0.602,dt:stepUs*1e-6,decimation:1/stepUs,mechDecimation:mechUs/stepUs,thermalDecimation:1000/stepUs,physicalCoupling:'predictive',switchingEvents:true,autoEventQuant:false,eventQuant:1/256,analysisPeriod:0.0001});
 const r=await runModel(m,{}, {loader});
 if(r.t.length!==602001||!r.stats.switchingEvents||r.stats.eventDivisions!==256)throw Error('unexpected simulation configuration');
 const rows=['time,wm,ia,ib,ic,vab'];for(let i=600000;i<r.t.length;i++)rows.push([r.t[i],r.signals.SPS1[i],r.signals.AM1[i],r.signals.AM2[i],r.signals.AM3[i],r.signals.VM1[i]].join(','));
 writeFileSync(output,rows.join('\n'));let traces={};for(let q=1;q<=6;q++){let k=`analysis_Q${q}_switch`;if(!r.times[k])throw Error(`missing ${k}; ${Object.keys(r.times)}`);let time=Array.from(r.times[k]),state=Array.from(r.signals[k]);traces[`Q${q}`]={time,state};}writeFileSync(output+'.gates.json',JSON.stringify(traces));console.log(JSON.stringify({stats:r.stats,samples:rows.length-1}));
}finally{rmSync(temporary,{force:true});rmSync(engtmp,{force:true});rmSync(dir,{recursive:true,force:true});delete globalThis.waveRecords;delete globalThis.waveState;}
