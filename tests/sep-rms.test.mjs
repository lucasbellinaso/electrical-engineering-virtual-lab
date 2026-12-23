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
test('trapezoidal (Tustin) method: equilibrium, exact event hits and agreement with ode45',()=>{
  const events=[{time:0.021,type:'shunt',id:'gen',value:z(5)},{time:0.075,type:'shunt',id:'gen',value:z(0)}];
  const ref=simulateRms(network,{...opts,tStop:0.5,events,maxStep:0.002,relTol:1e-9,absTol:1e-11});
  const tr=simulateRms(network,{...opts,tStop:0.5,events,method:'trapezoidal',step:0.001});
  const coarse=simulateRms(network,{...opts,tStop:0.5,events,method:'trapezoidal',step:0.004});
  const err=r=>Math.abs(r.samples.at(-1).machines[0].delta-ref.samples.at(-1).machines[0].delta);
  assert.ok(tr.stats.newtonIterations>0&&tr.stats.nfailed===0);
  assert.ok(err(tr)<1e-4,`delta error ${err(tr)}`);
  assert.ok(err(coarse)>err(tr),'second-order convergence in step');
  assert.ok(err(coarse)/err(tr)>8,'ratio '+err(coarse)/err(tr)); // 4x step -> ~16x error
  for(const e of events){
    const l=tr.samples.find(s=>s.time===e.time&&s.side==='before'),r=tr.samples.find(s=>s.time===e.time&&s.side==='after');
    assert.ok(l&&r);near(l.machines[0].delta,r.machines[0].delta);
  }
  const eq=simulateRms(network,{...opts,method:'trapezoidal',step:0.01});
  for(const s of eq.samples){near(s.machines[0].speed,0);near(s.machines[0].pe,0.5);}
  assert.throws(()=>simulateRms(network,{...opts,method:'tustin'}),/Invalid RMS method/);
});

// ---- controladores (AVR, regulador de velocidade, personalizado) ----
const dynMachines=[{id:'G',bus:'gen',x:0.25,H:3,rating:0.5,D:0.5,Tdo:5}];
const fault=[{time:0.1,type:'shunt',id:'gen',value:z(3)},{time:0.25,type:'shunt',id:'gen',value:z(0)}];
const ctlOpts={machines:dynMachines,tStop:1.5,events:fault,maxStep:0.005,relTol:1e-9,absTol:1e-11};
const avr={id:'avr',type:'avr',machine:'G',Ka:50,Ta:0.05,efdMax:2.5};
const gov={id:'gov',type:'governor',machine:'G',R:0.05,Tg:0.5};
test('controllers at equilibrium: no transient with AVR, governor and custom block',()=>{
  const custom={id:'c',type:'custom',machine:'G',init:()=>[0],derive:(t,x,g)=>({dx:[-x[0]+g.speed]})};
  for(const method of ['ode45','trapezoidal']){
    const r=simulateRms(network,{machines:dynMachines,tStop:0.5,method,step:0.01,controllers:[avr,gov,custom]});
    assert.ok(r.initialResidual<1e-8);
    for(const s of r.samples){near(s.machines[0].speed,0);near(s.machines[0].emf,r.samples[0].machines[0].emf);
      near(s.machines[0].pmMech,0.5);near(s.controllers[2].states[0],0);}
  }
});
test('AVR raises the internal emf during the fault and governor responds to speed; ode45 and Tustin agree',()=>{
  const ctl=[avr,gov];
  const ref=simulateRms(network,{...ctlOpts,controllers:ctl});
  const tu=simulateRms(network,{...ctlOpts,controllers:ctl,method:'trapezoidal',step:0.001});
  const tu2=simulateRms(network,{...ctlOpts,controllers:ctl,method:'trapezoidal',step:0.002});
  const e=r=>Math.abs(r.samples.at(-1).machines[0].delta-ref.samples.at(-1).machines[0].delta);
  assert.ok(e(tu2)/e(tu)>3,'second order with controllers: '+e(tu2)/e(tu));
  const noAvr=simulateRms(network,{...ctlOpts,controllers:[gov]});
  const at=(r,t)=>r.samples.find(s=>Math.abs(s.time-t)<1e-9&&s.side!=='before')??r.samples.find(s=>s.time>=t);
  assert.ok(Math.max(...ref.samples.map(s=>s.machines[0].emf))>ref.samples[0].machines[0].emf+1e-3,'emf rises');
  assert.ok(Math.max(...ref.samples.map(s=>Math.abs(s.machines[0].pmMech-ref.samples[0].machines[0].pmMech)))>1e-3,'governor moves Pm');
  assert.ok(Math.abs(noAvr.samples.at(-1).machines[0].emf-noAvr.samples[0].machines[0].emf)<1e-12,'no AVR: constant emf');
  for(const q of ['delta','speed','emf','pmMech'])
    near(ref.samples.at(-1).machines[0][q],tu.samples.at(-1).machines[0][q],q==='delta'?1e-3:1e-4);
  assert.ok(ref.samples.at(-1).controllers.length===2);
});
test('controller validation',()=>{
  const bad=c=>()=>simulateRms(network,{machines:machines,tStop:0.1,controllers:c});
  assert.throws(bad([{id:'a',type:'avr',machine:'G',Ka:10}]),/Tdo/);
  assert.throws(()=>simulateRms(network,{machines:dynMachines,tStop:0.1,controllers:[avr,{...avr,id:'b'}]}),/already has/);
  assert.throws(()=>simulateRms(network,{machines:dynMachines,tStop:0.1,controllers:[{id:'x',type:'gov',machine:'G'}]}),/Unknown RMS controller/);
  assert.throws(()=>simulateRms(network,{machines:dynMachines,tStop:0.1,controllers:[{id:'x',type:'governor',machine:'Z',R:0.05}]}),/machine not found/);
});
test('trapezoidal: simultaneous events at 0 and at tStop, both sides recorded',()=>{
  const events=[{time:0,type:'mechanicalPower',id:'G',value:0.55},{time:0,type:'shunt',id:'gen',value:z(1)},
    {time:0.2,type:'mechanicalPower',id:'G',value:0.5},{time:0.2,type:'shunt',id:'gen',value:z(0)}];
  const r=simulateRms(network,{...opts,method:'trapezoidal',step:0.01,events});
  for(const t of [0,0.2]){
    const b=r.samples.find(s=>s.time===t&&s.side==='before'),a=r.samples.find(s=>s.time===t&&s.side==='after');
    assert.ok(b&&a);near(b.machines[0].delta,a.machines[0].delta);near(b.machines[0].speed,a.machines[0].speed);
  }
  assert.equal(r.samples.at(-1).time,0.2);
});
