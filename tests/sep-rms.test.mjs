import {test} from 'node:test';
import assert from 'node:assert/strict';
import {simulateRms} from '../assets/js/power-systems/rms-simulation.js';
const z=(re,im=0)=>({re,im});
const near=(a,b,t=1e-8)=>assert.ok(Math.abs(a-b)<=t,`${a} != ${b}`);
const network={buses:[{id:'grid',type:'slack',voltage:z(1)}, {id:'gen',type:'pv',p:0.5,vm:1.02}],
  branches:[{id:'line',from:'grid',to:'gen',z:z(0,0.2)}]};
const machines=[{id:'G',bus:'gen',x:0.25,H:3,rating:0.5,D:0}];
const opts={machines,tStop:0.2,maxStep:0.01};
test('classical machine initialized at flow; equilibrium without perturbation',()=>{
  const orig=structuredClone(network),m=structuredClone(machines),r=simulateRms(network,opts);
  assert.ok(r.initialResidual<1e-8);const first=r.samples[0].machines[0];
  for(const s of r.samples){
    near(s.machines[0].delta,first.delta);near(s.machines[0].speed,0);near(s.machines[0].pe,0.5);
    near(Math.hypot(s.buses[1].voltage.re,s.buses[1].voltage.im),1.02);
  }
  assert.deepEqual(orig,network);assert.deepEqual(m,machines);
});
test('open line: exact isolated rotor acceleration, discontinuity and continuous states',()=>{
  const r=simulateRms(network,{...opts,events:[{time:0.05,type:'branch',id:'line',enabled:false}]});
  const pre=r.samples.find(s=>s.time===0.05&&s.side==='before'),post=r.samples.find(s=>s.time===0.05&&s.side==='after');
  assert.ok(pre&&post);near(pre.machines[0].delta,post.machines[0].delta);
  near(post.machines[0].speed,0);near(post.machines[0].pe,0);
  const f=r.samples.at(-1).machines[0],h=0.15,a=0.5/(2*3*0.5);
  near(f.speed,a*h);near(f.delta,post.machines[0].delta+Math.PI*60*a*h*h);
  near(f.frequency,60*(1+a*h));
});
test('fault shunt and clearing at exact event times; step refinement',()=>{
  const events=[{time:0.021,type:'shunt',id:'gen',value:z(5)},{time:0.075,type:'shunt',id:'gen',value:z(0)},
    {time:0.081,type:'mechanicalPower',id:'G',value:0.55}];
  const a=simulateRms(network,{...opts,events,maxStep:0.008});
  const b=simulateRms(network,{...opts,events,maxStep:0.002,relTol:1e-9,absTol:1e-11});
  const pre=a.samples.find(s=>s.time===0.021&&s.side==='before'),post=a.samples.find(s=>s.time===0.021&&s.side==='after');
  assert.ok(Math.hypot(post.buses[1].voltage.re,post.buses[1].voltage.im)<Math.hypot(pre.buses[1].voltage.re,pre.buses[1].voltage.im));
  for(const e of events){
    const l=a.samples.find(s=>s.time===e.time&&s.side==='before'),r=a.samples.find(s=>s.time===e.time&&s.side==='after');
    near(l.machines[0].delta,r.machines[0].delta);near(l.machines[0].speed,r.machines[0].speed);
  }
  near(a.samples.at(-1).machines[0].delta,b.samples.at(-1).machines[0].delta,1e-6);
  near(a.samples.at(-1).machines[0].speed,b.samples.at(-1).machines[0].speed,1e-7);
});
test('static PQ load converted to its operating-point admittance without initialization transient',()=>{
  const n={buses:[...network.buses,{id:'load',type:'pq',p:-0.2,q:-0.05}],
    branches:[...network.branches,{id:'feeder',from:'gen',to:'load',z:z(0.05,0.1)}]};
  const r=simulateRms(n,opts);assert.ok(r.initialResidual<1e-8);
  const s=r.samples.at(-1);near(s.machines[0].speed,0);
  near(s.buses[2].voltage.re,r.initialFlow.buses[2].voltage.re);
  near(s.buses[2].voltage.im,r.initialFlow.buses[2].voltage.im);
});
test('rejects unmodeled PV source and bad events',()=>{
  const n={buses:[...network.buses,{id:'another',type:'pv',p:0.1,vm:1}],branches:[...network.branches,
    {id:'other',from:'grid',to:'another',z:z(0,0.2)}]};
  assert.throws(()=>simulateRms(n,opts),/PV bus without RMS machine/);
  assert.throws(()=>simulateRms(network,{...opts,events:[{time:0.1,type:'branch',id:'bad',enabled:false}]}),/branch event/);
});
