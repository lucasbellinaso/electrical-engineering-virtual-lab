import test from 'node:test';
import assert from 'node:assert/strict';
import {loadVariant} from '../scripts/validation/fastsim-diode-refinement/optimized.mjs';
import {run,fixture} from '../scripts/validation/fastsim-diode-refinement/cases.mjs';
import {createNetwork as currentNetwork} from '../assets/js/fastsim/network.js';
const {createNetwork}=await loadVariant();
const roots={off:Math.log1p(.02*2.01/11)*1e-3/2.01,on:-Math.log1p(-1/(10/(1+10/1e9)))*1e-6/(.1+1e-9)};
for(const kind of ['on','off']) test(`research ${kind}: convergence and simultaneous diodes`,()=>{
  for(const dt of [4e-6,1e-6]) for(const divisions of [64,4096]) {
    const r=run(createNetwork,{kind,dt,divisions,count:3});
    assert.equal(r.events.length,1);
    assert.ok(Math.abs(r.events[0].time-roots[kind])<1e-13);
    assert.deepEqual(r.events[0].new,Array(3).fill(kind==='on'?1:0));
    assert.ok(r.rows.every(x=>x.end>x.start));
  }
});
test('research preserves distinct events and rejects exhausted trials',()=>{
  for(const kind of ['on','off']) assert.equal(run(createNetwork,{kind,count:3,stagger:true}).events.length,3);
  const net=createNetwork(fixture('off')),x=net.x0(),old=x.slice(),u=[-10],st=net.stepper(4e-6,{locateDiodes:true,refineMaxIter:1});
  st.diodeStates[0]=1;
  let hooks=0;st.setSubStepHook(()=>hooks++);
  assert.throws(()=>st.step(x,u,[]),{code:'DIODE_REFINEMENT_FAILED'});
  assert.deepEqual(x,old);assert.deepEqual(u,[-10]);assert.equal(st.diodeStates[0],1);assert.equal(hooks,0);
});
test('research crossing at step boundary or starting at zero terminates',()=>{
  for(const factor of [1,1-1e-12,1+1e-12]) {
    const r=run(createNetwork,{kind:'off',dt:roots.off*factor});
    assert.equal(r.events.length,1);assert.ok(Math.abs(r.events[0].time-roots.off)<1e-13);
  }
  const net=createNetwork(fixture('off')),x=net.x0(),st=net.stepper(1e-6,{locateDiodes:true});
  x[0]=0;st.diodeStates[0]=1;st.step(x,[-10],[]);
  assert.equal(st.diodeStates[0],0);assert.ok(x.every(Number.isFinite));
});
test('research groups opposite transitions and a commanded boundary',()=>{
  const off=fixture('off'),on=fixture('on');
  const rate=(.1+1e-9)/1e-6,eq=10/(1+10/1e9);
  for(const e of on.elements) {
    e.id+='x';if(e.a!=='0')e.a+='x';if(e.b!=='0')e.b+='x';
    if(e.input!==undefined)e.input=1;
    if(e.kind==='C')e.v0=eq+(1-eq)*Math.exp(rate*roots.off);
  }
  const net=createNetwork({elements:[...off.elements,...on.elements,{id:'S',kind:'SW',a:'sx',b:'0',ron:1e3,roff:1e9}]}),x=net.x0();
  const st=net.stepper(4e-6,{locateDiodes:true,tauQuant:1/4096});st.diodeStates[0]=1;
  st.stepEvents(x,[-10,10],[0],[{tau:roots.off,source:true},{tau:4e-6,switchIndex:0,newState:1}]);
  assert.deepEqual(Array.from(st.diodeStates),[0,1]);assert.ok(x.every(Number.isFinite));
});
test('preserved limitation: an unsplit full source cycle hides internal turn-on',()=>{
  const net=createNetwork({elements:[{id:'V',kind:'V',a:'s',b:'0',input:0},{id:'R',kind:'R',a:'s',b:'d',value:10},{id:'D',kind:'D',a:'d',b:'0',ron:.01,roff:1e9,vf:1}]}),st=net.stepper(1e-6,{locateDiodes:true}),u=[0];
  let on=false;st.setSubStepHook(()=>{on ||= !!st.diodeStates[0];});
  st.stepEvents(net.x0(),u,[],[],undefined,t=>{u[0]=2*Math.sin(2*Math.PI*t/1e-6);});
  // Source exceeds Vf internally; endpoint-only screening cannot find it.
  assert.equal(on,false);
});
test('research leaves linear and inactive-diode steps bitwise identical',()=>{
  for(const diode of [false,true]) {
    const spec=fixture('on');if(!diode)spec.elements=spec.elements.filter(e=>e.kind!=='D');
    const nets=[currentNetwork(spec),createNetwork(spec)],states=nets.map(n=>n.x0());
    const steppers=nets.map(n=>n.stepper(1e-6,{locateDiodes:true}));
    for(let k=0;k<100;k++) {
      steppers.forEach((st,i)=>st.step(states[i],[-10],[]));
      assert.deepEqual(states[0],states[1]);
    }
  }
});
