/** F4: three independent gate pairs. Analytic triangular carrier, not a power-stage or diode test. */
import assert from 'node:assert/strict';
import {runModel} from '../../../assets/js/fastsim/runner.js';
const C=(id,type,ports,params={})=>({id,type,ports,params});
const channels=[{m:-.5,label:'a'},{m:0,label:'b'},{m:.5,label:'c'}];
const ports={m:'ma',m2:'mb',m3:'mc',g:'ga',gn:'gna',g2:'gb',g2n:'gnb',g3:'gc',g3n:'gnc'};
const T=100e-6,dead=1e-6, requestedStop=999e-6;
// Acceptance fixed before execution: each gate transition ≤ half the event quantization grid
// from the analytic edge; dead time error ≤ one grid quantum; no concurrent ON interval.
function reference(m,side,stop){
 const rise=T*(m+1)/4, fall=T-rise;
 let edges=[{t:0,v:side==='H'?1:0}];
 for(let cycle=0;cycle*T<stop;cycle++){
  let base=cycle*T;
  const seq=side==='H'?[{t:base+rise,v:0},{t:base+fall+dead,v:1}]:[{t:base+rise+dead,v:1},{t:base+fall,v:0}];
  edges.push(...seq.filter(x=>x.t<stop-1e-13));
 }
 return edges;
}
async function run(dt,divisions,arms,simultaneous=false){
 const selected=channels.slice(0,arms).map(x=>({...x,m:simultaneous?0:x.m}));const p={m:'ma',g:'ga',gn:'gna'};
 if(arms===3)Object.assign(p,ports);
 const comp=[C('V','vdc',{p:'bus',n:'0'},{V:10}),...selected.map(({m,label})=>C('M'+label,'constant',{y:'m'+label},{value:m})),C('PWM','pwm',p,{n:arms,carrier:'triangle',f:1/T,min:-1,max:1,phase:0,deadTime:dead})];
 for(const {label} of selected)for(const side of ['H','L']){const id=side+label;comp.push(C(id,'switch',{p:'bus',n:'o'+id,g:(side==='H'?'g':'gn')+label},{Ron:.01,Roff:1e9,analysisSwitch:true}),C('R'+id,'resistor',{p:'o'+id,n:'0'},{R:10}));}
 const sim={tStop:requestedStop,dt,decimation:1,switchingEvents:true,autoEventQuant:false,eventQuant:1/divisions};
 const m={format:'eevl-fastsim-model',version:1,name:'gatecheck',netlist:{components:comp},simulation:sim};
 const loader=code=>import('data:text/javascript;base64,'+Buffer.from(code).toString('base64'));
 const r=await runModel(m,{}, {loader});const stop=r.t.at(-1),quant=dt/divisions;
 assert.equal(r.stats.switchingEvents,true);assert.equal(r.stats.eventDivisions,divisions);assert.ok(r.stats.events>0);
 let worstEdge=0,worstDelay=0,minDead=Infinity,transitions=0;
 for(const {m,label} of selected){
  const observed={};
  for(const side of ['H','L']){
   const key='analysis_'+side+label+'_switch';const times=r.times[key], values=r.signals[key];assert.ok(times&&values,key);
   const e=reference(m,side,stop);assert.equal(times.length,e.length,`${key}: count`);
   observed[side]=e.map((x,i)=>{const diff=Math.abs(times[i]-x.t);worstEdge=Math.max(worstEdge,diff);assert.equal(values[i],x.v,`${key} state ${i}`);assert.ok(diff<=quant/2+1e-12,`${key} t=${times[i]} ref=${x.t} diff=${diff}`);return {t:times[i],v:values[i]};});
   transitions+=times.length-1;
  }
  const merged=[...observed.H.map(e=>({...e,side:'H'})),...observed.L.map(e=>({...e,side:'L'}))].sort((a,b)=>a.t-b.t||a.v-b.v);
  let h=0,l=0,lastOff=null;
  for(const e of merged){if(e.side==='H')h=e.v;else l=e.v;assert.ok(!(h&&l),`${label}: simultaneous ON at ${e.t}`);
   if(e.t===0)continue;
   if(e.v===0)lastOff=e.t;
   else {assert.notEqual(lastOff,null,`${label}: ON without preceding OFF`);const delta=e.t-lastOff;minDead=Math.min(minDead,delta);worstDelay=Math.max(worstDelay,Math.abs(delta-dead));assert.ok(Math.abs(delta-dead)<=quant+1e-12,`${label}: deadtime ${delta}`);lastOff=null;}
  }
 }
 return {arms,simultaneous,dt,divisions,stop,quant,transitions,internalEvents:r.stats.events,worstEdge,worstDelay,minDead};
}
for(const [dt,div,arms,simultaneous] of [[37e-6,64,1,false],[37e-6,256,1,false],[37e-6,64,3,false],[37e-6,256,3,false],[10e-6,256,3,false],[37e-6,256,3,true]])console.log(JSON.stringify(await run(dt,div,arms,simultaneous)));
