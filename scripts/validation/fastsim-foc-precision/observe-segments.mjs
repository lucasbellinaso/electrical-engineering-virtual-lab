import {readFileSync,writeFileSync,mkdtempSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join,resolve} from 'node:path';
import {pathToFileURL} from 'node:url';
import {randomUUID} from 'node:crypto';
import {makeEngineVariant} from '../fastsim-predictive-merged/variant.mjs';
const output=process.argv[2],stepUs=Number(process.argv[3]??1),mechUs=Number(process.argv[4]??10),mode=process.argv[5]??'held',window=Number(process.argv[6]??0.6);if(!output||![1,0.5,0.25].includes(stepUs)||![1,5,10].includes(mechUs)||mechUs/stepUs%1||!['held','extrapolate'].includes(mode)||![0.02,0.1,0.6,0.9].includes(window))throw Error('invalid test configuration');
const runner=resolve('assets/js/fastsim/runner.js'),src=readFileSync(runner,'utf8'),marker='const plan = compileModel(flat, resolved, { scriptHost });';
if(!src.includes(marker))throw Error('runner instrumentation point changed');
const token=randomUUID(),engine=runner.replace('runner.js','engine.js'), engtmp=runner.replace('runner.js',`engine-observer-${token}.js`), temporary=runner.replace('runner.js',`wave-observer-${token}.js`), dir=mkdtempSync(join(tmpdir(),'eevl-wave-'));let seq=0;
const extra=[];let runnerSource=src;
if(process.env.EVL_FINE_DIODE==='1'){
 const np=runner.replace('runner.js',`network-diagnostic-${token}.js`),mp=runner.replace('runner.js',`model-diagnostic-${token}.js`);extra.push(np,mp);
 let network=readFileSync(engine.replace('engine.js','network.js'),'utf8');
 const before='const q = sample ? Math.max(1, Math.ceil(f * mm)) : Math.max(splitQ, Math.round(f * mm / splitQ) * splitQ);';
 if(!network.includes(before))throw Error('diode localization anchor changed');
 network=network.replace(before,'const q = sample ? Math.max(1, Math.ceil(f * mm)) : Math.max(1, Math.round(f * mm));');
 writeFileSync(np,network);
 let model=readFileSync(engine.replace('engine.js','model.js'),'utf8');
 if(!model.includes("from './network.js'"))throw Error('model import changed');
 writeFileSync(mp,model.replace("from './network.js'",`from './${np.split('/').at(-1)}'`));
 if(!runnerSource.includes("from './model.js'"))throw Error('runner import changed');
 runnerSource=runnerSource.replace("from './model.js'",`from './${mp.split('/').at(-1)}'`);
}
const wanted=['AM1','AM2','AM3','VM1','SPS1','M1.Te'];
globalThis.waveRecords=plan=>{plan.records=plan.records.filter(x=>x.names.some(n=>wanted.includes(n)))};
try{
 let engineSource=makeEngineVariant(readFileSync(engine,'utf8'),mode);
 const hook='    if (integrateLoss) lossHook(h, y0, y1, switches);';
 if (!engineSource.includes(hook)) throw Error('hook not found');
 engineSource=engineSource.replace(hook, hook+"\n    if (c.t >= globalThis.waveWindow - 1e-12 && c.t < globalThis.waveWindow + 0.002) globalThis.captureSegment({start:c.t+offset,end:c.t+offset+h, v0:Array.from(y0),v1:Array.from(y1),switches:Array.from(switches),diodes:Array.from(st.e.diodeStates), diodeIds:E.net.diodeIds,sensors:E.sensors,records:plan.records,sourceSampler:!!sample});");
 const captureMarker='    evalSignals();\n    if (onChunk';
 if(!engineSource.includes(captureMarker))throw Error('engine instrumentation point changed');
 writeFileSync(engtmp,engineSource.replace(captureMarker,"    evalSignals();\n    if (Math.abs(c.t-globalThis.waveWindow)<1e-13) globalThis.waveState({time:c.t,names:E.net.stateNames,x:Array.from(xe),motors:motors.map(z=>({id:z.m.id,state:{...z.st}})),ym:Array.from(ym)});\n    if (onChunk"));
 const segments=[]; globalThis.captureSegment=s=>segments.push(s);
 globalThis.waveWindow=window;
 globalThis.waveState=snapshot=>writeFileSync(output+'.state.json',JSON.stringify(snapshot));
 writeFileSync(temporary,runnerSource.replace("'./engine.js'",`'./${engtmp.split('/').at(-1)}'`).replace(marker,marker+'\n  globalThis.waveRecords(plan);'));
 const {runModel}=await import(pathToFileURL(temporary));
 const loader=s=>{const p=join(dir,`${seq++}.mjs`);writeFileSync(p,s);return import(pathToFileURL(p).href)};
 const m=JSON.parse(readFileSync('experiments/fast-sim/examples/inverter-motor.json','utf8'));m.scripts.post='';
 if (process.env.EVL_ROFF) { const off=Number(process.env.EVL_ROFF); if (!(off>0 && Number.isFinite(off))) throw Error('invalid Roff'); for(const c of m.diagram.components) if(/^Q[1-6]$/.test(c.id)) c.params.Roff=String(off); }
 Object.assign(m.simulation,{tStop:window+0.002,dt:stepUs*1e-6,decimation:1/stepUs,mechDecimation:mechUs/stepUs,thermalDecimation:1000/stepUs,physicalCoupling:'predictive',switchingEvents:true,autoEventQuant:false,eventQuant:1/Number(process.env.EVL_DIVISIONS??256),analysisPeriod:0.0001});
 const r=await runModel(m,{}, {loader});
 if(r.t.length!==Math.round((window+0.002)*1e6)+1||!r.stats.switchingEvents||r.stats.eventDivisions!==Number(process.env.EVL_DIVISIONS??256))throw Error('unexpected simulation configuration');
 const rows=['time,wm,ia,ib,ic,vab,torque'];for(let i=Math.round(window*1e6);i<r.t.length;i++)rows.push([r.t[i],r.signals.SPS1[i],r.signals.AM1[i],r.signals.AM2[i],r.signals.AM3[i],r.signals.VM1[i],r.signals['M1.Te'][i]].join(','));
 writeFileSync(output,rows.join('\n'));writeFileSync(output+'.segments.json',JSON.stringify(segments));let traces={};for(let q=1;q<=6;q++){let k=`analysis_Q${q}_switch`;if(!r.times[k])throw Error(`missing ${k}; ${Object.keys(r.times)}`);let time=Array.from(r.times[k]),state=Array.from(r.signals[k]);traces[`Q${q}`]={time,state};}writeFileSync(output+'.gates.json',JSON.stringify(traces));console.log(JSON.stringify({stats:r.stats,samples:rows.length-1}));
}finally{for(const p of extra)rmSync(p,{force:true});rmSync(temporary,{force:true});rmSync(engtmp,{force:true});rmSync(dir,{recursive:true,force:true});delete globalThis.captureSegment;delete globalThis.waveRecords;delete globalThis.waveState;delete globalThis.waveWindow;}
