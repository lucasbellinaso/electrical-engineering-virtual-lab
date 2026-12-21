import {test} from 'node:test';
import assert from 'node:assert/strict';
import {compileSepRegion,runSepRegion} from '../assets/js/fastsim/sep-region.js';
import {solveLoadFlow} from '../assets/js/power-systems/load-flow.js';
const z=(re=0,im=0)=>({re,im});
const q=(value,unit='pu',base)=>({value,unit,...(base?{base}:{})});
const near=(a,b,t=1e-8)=>assert.ok(Math.abs(a-b)<=t,`${a} != ${b}`);
const settings={id:'sep',mode:'flow',representation:'positive',fNom:60,Sbase:100e6};
const r={...settings,buses:[{id:'h',Vbase:230e3,type:'slack',voltage:q(z(230e3),'Vline')},
  {id:'m',type:'pq',p:q(0,'W'),q:q(0,'var')},{id:'l',type:'pq',p:q(-10e6,'W'),q:q(-2e6,'var')}],
  branches:[{id:'T1',kind:'transformer',from:'h',to:'m',VnomFrom:230e3,VnomTo:69e3,z:q(z(0,0.08),'pu',{S:50e6,V:69e3})},
    {id:'T2',kind:'transformer',from:'m',to:'l',VnomFrom:69e3,VnomTo:13.8e3,z:q(z(0,0.19044),'ohm')}]};
test('region bases propagate via nominal transformer topology, equipment and SI conversion',()=>{
  const before=structuredClone(r),a=compileSepRegion(r);
  near(a.metadata.buses.find(b=>b.id==='l').V,13.8e3);
  near(a.network.branches[0].z.im,0.16);near(a.network.branches[1].z.im,0.1);
  near(a.network.buses[2].p,-0.1);near(a.network.buses[2].q,-0.02);
  const flow=runSepRegion(r).result,ref=solveLoadFlow(a.network);
  assert.ok(flow.converged);near(flow.buses[2].voltage.re,ref.buses[2].voltage.re);
  assert.deepEqual(before,r);
});
test('zone discovery retains nominal open line and rejects conflicts and missing anchors',()=>{
  const model={...r,buses:[...r.buses,{id:'l2',type:'pq',p:q(0),q:q(0)}],branches:[...r.branches,
    {id:'line',kind:'line',from:'l',to:'l2',enabled:false,z:q(z(0.1))}]};
  const c=compileSepRegion(model);
  assert.equal(c.metadata.buses.find(b=>b.id==='l').zone,c.metadata.buses.find(b=>b.id==='l2').zone);
  assert.throws(()=>compileSepRegion({...model,buses:model.buses.map(b=>b.id==='l2'?{...b,Vbase:1}:b)}),/Conflicting/);
  assert.throws(()=>compileSepRegion({...r,buses:r.buses.map(({Vbase,...b})=>b)}),/Missing voltage base/);
});
test('same region data can dispatch linear and flow using separate bus specifications',()=>{
  const n={...settings,buses:[{id:'s',Vbase:1e3,linear:{voltage:q(z(1))},flow:{type:'slack',voltage:q(z(1))}},
    {id:'b',linear:{injection:q(z(-0.5))},flow:{type:'pq',p:q(-0.475),q:q(0.05)}}],
    branches:[{id:'L',kind:'line',from:'s',to:'b',z:q(z(0.1,0.2))}]};
  const l=runSepRegion({...n,mode:'linear'}).result,f=runSepRegion(n).result;
  assert.ok(f.converged);near(f.buses[1].voltage.re,l.buses[1].voltage.re);near(f.buses[1].voltage.im,l.buses[1].voltage.im);
});
test('ABC linear dispatch and explicit unsupported representation checks',()=>{
  const d=z(0.1),diag=[[d,z(),z()],[z(),d,z()],[z(),z(),d]];
  const n={...settings,mode:'linear',representation:'abc',buses:[{id:'s',Vbase:1e3,voltage:q([z(1),z(-0.5,-Math.sqrt(3)/2),z(-0.5,Math.sqrt(3)/2)])},{id:'b'}],
    branches:[{id:'L',kind:'line',from:'s',to:'b',z:q(diag)}]};
  const a=runSepRegion(n).result;near(a.buses[1].voltage[0].re,1);
  assert.throws(()=>compileSepRegion({...n,mode:'rms'}),/positive sequence/);
  assert.throws(()=>compileSepRegion({...n,mode:'emt'}),/EMT/);
});
test('RMS dispatch uses region frequency and initial flow',()=>{
  const n={...settings,mode:'rms',fNom:50,buses:[{id:'s',Vbase:1e3,type:'slack',voltage:q(z(1))},
    {id:'g',type:'pv',p:q(0.5),vm:q(1)}],branches:[{id:'L',kind:'line',from:'s',to:'g',z:q(z(0,0.2))}]};
  const a=runSepRegion(n,{machines:[{id:'G',bus:'g',x:0.2,H:2,rating:1}],tStop:0.03});
  assert.ok(a.result.initialResidual<1e-7);near(a.result.samples.at(-1).machines[0].frequency,50);
});
