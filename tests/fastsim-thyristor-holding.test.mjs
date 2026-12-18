import test from 'node:test';
import assert from 'node:assert/strict';
import {createNetwork} from '../assets/js/fastsim/network.js';
import {fastsimDomain} from '../assets/js/editor/domains/fastsim.js';
import {compileModel} from '../assets/js/fastsim/model.js';

const modes = [{locateDiodes:false}, {locateDiodes:true}, {locateDiodes:true, preciseDiodes:true}];
const network = (p={}) => createNetwork({elements:[
  {id:'V',kind:'V',a:'s',b:'0',input:0},
  {id:'T',kind:'THY',a:'s',b:'a',ron:0.01,roff:p.roff ?? 1e5,vf:1,ih:0.01,initialOn:p.initialOn ?? false},
  {id:'R',kind:'R',a:'a',b:p.inductor?'b':'0',value:p.resistance ?? 10},
  ...(p.inductor?[{id:'L',kind:'L',a:'b',b:'0',value:0.01,i0:p.i0 ?? 0,rpar:1e9}]:[]),
]});
for (const options of modes) test(`SCR gate and holding current: ${JSON.stringify(options)}`,()=>{
  const net=network({inductor:true}), st=net.stepper(1e-6, options), x=net.x0();
  for(let k=0;k<50;k++) st.step(x,[2],[1]);
  assert.ok(x[0]>0 && x[0]<0.01); assert.equal(st.diodeStates[0],1);
  st.step(x,[2],[0]); assert.equal(st.diodeStates[0],0);
  const again=net.stepper(1e-6,options), x2=net.x0();
  for(let k=0;k<250;k++) again.step(x2,[2],[1]);
  assert.ok(x2[0]>0.01); again.step(x2,[2],[0]); assert.equal(again.diodeStates[0],1);
  const y=new Float64Array(net.ny);again.step(x2,[-10],[1],y);
  for(let k=0;k<500 && again.diodeStates[0];k++) again.step(x2,[-10],[1],y);
  assert.equal(again.diodeStates[0],0); assert.ok(Number.isFinite(x2[0]));
});
test('gate holds resistive load below Ih; releasing gate blocks it',()=>{
 const net=network({resistance:1000}),st=net.stepper(1e-6),x=net.x0();st.step(x,[2],[1]);assert.equal(st.diodeStates[0],1);st.step(x,[2],[0]);assert.equal(st.diodeStates[0],0);
});
test('initial state is restored for each stepper and is subject to consistency',()=>{
 for(const initialOn of [false,true]) {const net=network({initialOn}),st=net.stepper(1e-6),x=net.x0();assert.equal(st.diodeStates[0],+initialOn);st.step(x,[2],[0]);assert.equal(st.diodeStates[0],+initialOn);assert.equal(net.stepper(1e-6).diodeStates[0],+initialOn);}
 const net=network({initialOn:true,resistance:1000}),st=net.stepper(1e-6);st.step(net.x0(),[2],[0]);assert.equal(st.diodeStates[0],0);
});
test('default and selected initial state reach the network',()=>{
 assert.equal(fastsimDomain.types.thyristor.params.initialState.default,'off');
});

test('model compilation and text round trip preserve the initial state', async()=>{
 const {flattenModel}=await import('../assets/js/fastsim/model.js');
 const {printModelText,parseModelText}=await import('../assets/js/fastsim/text-model.js');
 const {C}=await import('./helpers/harness.mjs');
 for(const state of [undefined,'off','on']) {
  const m={format:'eevl-fastsim-model',version:1,name:'scr',netlist:{components:[
   C('V','vdc',{p:'s',n:'0'},{V:2}),C('G','constant',{y:'gate'},{value:0}),
   C('T','thyristor',{a:'s',k:'a',g:'gate'},state===undefined?{}:{initialState:state}),C('R','resistor',{p:'a',n:'0'},{R:10})]},simulation:{dt:1e-6,tStop:2e-6}};
  const flat=flattenModel(m), plan=compileModel(flat),st=plan.elec.net.stepper(1e-6);
  assert.equal(st.diodeStates[0],state==='on'?1:0);
  const parsed=parseModelText(printModelText(m));assert.equal(parsed.ok,true,JSON.stringify(parsed.errors));
  const comp=parsed.model.netlist.components.find(c=>c.id==='T');assert.equal(comp.params.initialState ?? 'off',state ?? 'off');
 }
});

test('twelve-pulse controlled example starts and runs with positive Ih',async()=>{
 const {readFileSync,mkdtempSync,rmSync}=await import('node:fs');const {tmpdir}=await import('node:os');const {join}=await import('node:path');
 const {runModel}=await import('../assets/js/fastsim/runner.js');const {makeLoader}=await import('./helpers/harness.mjs');
 const model=JSON.parse(readFileSync(new URL('../experiments/fast-sim/examples/rectifier-12-pulse-scr.json',import.meta.url),'utf8'));
 const scrs=model.diagram.components.filter(c=>c.type==='thyristor');assert.equal(scrs.length,12);
 for(const c of scrs) {assert.equal(c.params.Ih,'0.01');assert.equal(c.params.Roff,'1e9');}
 assert.match(model.diagram.components.find(c=>c.id==='Fire').params.cSource,/angle < 120/);
 model.scripts.post=''; const dir=mkdtempSync(join(tmpdir(),'scr-test-'));
 try {const result=await runModel(model,{}, {loader:makeLoader(dir)});assert.ok(result.signals.VM1.every(Number.isFinite));for(const [time,reference] of [[0.195,800],[0.295,400]]) {const i=result.t.findIndex(t=>t>=time);assert.ok(Math.abs(result.signals.VM1[i]-reference)<50);}}
 finally {rmSync(dir,{recursive:true,force:true});}
});

test('gate pulse ending within a step is applied at its boundary',()=>{
 for(const options of modes){const net=network({inductor:true,roff:1e9}),st=net.stepper(1e-6,options),x=net.x0();
 st.stepEvents(x,[2],[1],[{tau:0.5e-6,switchIndex:0,newState:0}]);
 assert.equal(st.diodeStates[0],0);assert.ok(x[0]>=0 && x[0]<0.01);}
});

test('while current falls below Ih an asserted gate keeps the SCR on until zero',()=>{
 for(const options of modes){
  const net=network({inductor:true,initialOn:true,i0:0.02}), hi=net.stepper(1e-6,options), lo=net.stepper(1e-6,options), xhi=net.x0(), xlo=net.x0();
  let found=false;
  for(let k=0;k<200;k++){
   hi.step(xhi,[-2],[1]);lo.step(xlo,[-2],[0]);
   if(xhi[0]>0 && xhi[0]<0.009) {assert.equal(hi.diodeStates[0],1);assert.equal(lo.diodeStates[0],0);found=true;break;}
  }
  assert.ok(found,'expected a positive current below Ih');
 }
});
test('initially conducting SCR blocks if initially reverse biased',()=>{
 const net=network({initialOn:true}),st=net.stepper(1e-6);st.step(net.x0(),[-2],[0]);assert.equal(st.diodeStates[0],0);
});

test('conducting SCR branch current preserves tiny current at a high resistance ratio',()=>{
 const R=1e11,V=1000,Ron=0.01,Vf=1;
 const net=createNetwork({elements:[{id:'V',kind:'V',a:'s',b:'0',input:0},{id:'R',kind:'R',a:'s',b:'a',value:R},{id:'T',kind:'THY',a:'a',b:'0',ron:Ron,roff:1e9,vf:Vf,ih:0.01}]});
 const st=net.stepper(1e-6),y=new Float64Array(net.ny);st.step(net.x0(),[V],[1],y);
 const actual=y[net.outputIndex('T.i')],expected=(V-Vf)/(R+Ron);
 assert.equal(st.diodeStates[0],1);assert.ok(Math.abs(actual-expected)<1e-12*expected,`${actual} vs ${expected}`);
});
