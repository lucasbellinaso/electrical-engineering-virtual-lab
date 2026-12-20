import {readFileSync,writeFileSync,mkdtempSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join,resolve} from 'node:path';
import {pathToFileURL} from 'node:url';
import {randomUUID} from 'node:crypto';
const events=[];
for (const [stepUs,divisions] of [[1,256],[1,1024],[.5,256]]) for (const localization of ['fast','precise']) {
const window=.6,mechUs=10;
const runner=resolve('assets/js/fastsim/runner.js'),src=readFileSync(runner,'utf8'),marker='const plan = compileModel(flat, resolved, { scriptHost });';
if(!src.includes(marker))throw Error('runner instrumentation point changed');
const token=randomUUID(),engine=runner.replace('runner.js','engine.js'), engtmp=runner.replace('runner.js',`engine-observer-${token}.js`), temporary=runner.replace('runner.js',`wave-observer-${token}.js`), dir=mkdtempSync(join(tmpdir(),'eevl-wave-'));let seq=0;
const wanted=['AM1','AM2','AM3','VM1','SPS1','M1.Te'];
globalThis.waveRecords=plan=>{plan.records=plan.records.filter(x=>x.names.some(n=>wanted.includes(n)))};
try{
 const segments=[];
 const hook='    if (integrateLoss) lossHook(h, y0, y1, switches);';
 globalThis.observeBoundary=s=>segments.push(s);
 const engineSource=readFileSync(engine,'utf8').replace(hook,hook+
   "\n    if (c.t >= .60163 && c.t < .60177) globalThis.observeBoundary({start:c.t+offset,end:c.t+offset+h,v0:Array.from(y0),v1:Array.from(y1),sw:Array.from(switches),d:Array.from(st.e.diodeStates),ids:E.net.diodeIds,sensors:E.sensors,records:plan.records});");
 writeFileSync(engtmp,engineSource);
 writeFileSync(temporary,src.replace("'./engine.js'",`'./${engtmp.split('/').at(-1)}'`).replace(marker,marker+'\n  globalThis.waveRecords(plan);'));
 const {runModel}=await import(pathToFileURL(temporary));
 const loader=s=>{const p=join(dir,`${seq++}.mjs`);writeFileSync(p,s);return import(pathToFileURL(p).href)};
 const m=JSON.parse(readFileSync('experiments/fast-sim/examples/inverter-motor.json','utf8'));m.scripts.post='';
 for(const c of m.diagram.components) if(c.type==='igbt') c.params.Roff='1e9';
 Object.assign(m.simulation,{tStop:window+0.002,dt:stepUs*1e-6,decimation:1/stepUs,mechDecimation:mechUs/stepUs,thermalDecimation:1000/stepUs,physicalCoupling:'predictive',diodeLocalization:localization,switchingEvents:true,autoEventQuant:false,eventQuant:1/divisions,analysisPeriod:0.0001});
 const r=await runModel(m,{}, {loader});
 if(r.stats.diodeLocalization!==(localization))throw Error('incorrect diode localization');
 if(r.t.length!==Math.round((window+0.002)*1e6)+1||!r.stats.switchingEvents||r.stats.eventDivisions!==divisions)throw Error('unexpected simulation configuration');
 for(let i=1;i<segments.length;i++){
  const a=segments[i-1],b=segments[i];
  if(Math.abs(a.end-b.start)>2e-14 || a.sw.some((v,k)=>v!==b.sw[k]))continue;
  for(const id of ['Q1','Q2']){
   const j=a.ids.indexOf(id);
   if(!a.d[j]||b.d[j])continue;
   const out=name=>a.sensors.find(s=>s.sig===a.records.find(r=>r.names.includes(name)).sig).out;
   const pair=name=>[a.v1[out(name)],b.v0[out(name)]];
   events.push({stepUs,divisions,localization,id,time:a.end,gates:a.sw,ia:pair('AM1'),vab:pair('VM1')});
  }
 }
 delete globalThis.observeBoundary;
}finally{rmSync(temporary,{force:true});rmSync(engtmp,{force:true});rmSync(dir,{recursive:true,force:true});delete globalThis.waveRecords;delete globalThis.waveState;delete globalThis.waveWindow;}

}
if(events.length!==12)throw Error(JSON.stringify(events));
writeFileSync(new URL('./boundaries.json',import.meta.url),JSON.stringify(events,null,2)+'\n');
