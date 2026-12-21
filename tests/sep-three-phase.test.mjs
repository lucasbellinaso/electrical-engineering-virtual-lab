import {test} from 'node:test';
import assert from 'node:assert/strict';
import {transformPhasor,transformPhaseMatrix,threePhasePower,faultShunt,solveThreePhaseNetwork} from '../assets/js/power-systems/three-phase.js';
import {solvePhasorNetwork} from '../assets/js/power-systems/phasor-network.js';
import * as c from '../assets/js/core/complex.js';
const z=(re=0,im=0)=>({re,im});
const zero=()=>z();
const diag=(a,b=a,d=a)=>[[a,zero(),zero()],[zero(),b,zero()],[zero(),zero(),d]];
const near=(a,b,t=1e-10)=>assert.ok(Math.abs(a-b)<=t,`${a} != ${b}`);
const cx=(a,b,t)=>{near(a.re,b.re,t);near(a.im,b.im,t);};
const vec=(a,b)=>a.forEach((v,i)=>cx(v,b[i]));
const abc=transformPhasor([z(),z(1),z()],'012','abc');
const buses=[{id:'s'},{id:'b'}];
test('Fortescue order, inverse, full matrix similarity and power invariance',()=>{
  cx(abc[0],z(1));cx(abc[1],z(-0.5,-Math.sqrt(3)/2));cx(abc[2],z(-0.5,Math.sqrt(3)/2));
  const v=[z(1,0.2),z(-0.3,0.1),z(0.2,-0.6)],i=[z(0.2,-0.1),z(0.3),z(0.5,-0.3)];
  const vs=transformPhasor(v,'abc','012'),is=transformPhasor(i,'abc','012');
  vec(transformPhasor(vs,'012','abc'),v);
  cx(threePhasePower(v,i,'abc'),threePhasePower(vs,is,'012'));
  const m=diag(z(1),z(2),z(3)),s=transformPhaseMatrix(m,'abc','012');
  assert.ok(c.abs(s[0][1])>0.1);
  const back=transformPhaseMatrix(s,'012','abc');back.forEach((row,k)=>vec(row,m[k]));
});
test('balanced network ABC/012 reproduces scalar positive-sequence solution',()=>{
  const zz=z(0.1,0.2),sh=z(0,0.04),tap=z(0.9,0.1),load=z(-0.4,-0.1);
  const line={id:'L',from:'s',to:'b',z:zz,yShunt:sh,tap};
  const scalar=solvePhasorNetwork({buses,branches:[line]},{voltages:new Map([['s',z(1)]]),injections:new Map([['b',load]])});
  const phases=solveThreePhaseNetwork({buses,branches:[{...line,z:diag(zz),yShunt:diag(sh),tap:diag(tap)}],representation:'012'},
    {voltages:new Map([['s',[z(),z(1),z()]]]),injections:new Map([['b',[z(),load,z()]]])});
  vec(phases.buses[1].voltage,[z(),scalar.buses[1].voltage,z()]);
  cx(phases.branches[0].loss,scalar.branches[0].loss);
});
test('line-ground analytical voltage divider in ABC and equivalent coupled 012',()=>{
  const Z=diag(z(0,0.2)),f=faultShunt({phases:[0],z:z(0.1),groundZ:z()});
  const n={buses:[buses[0],{...buses[1],shunt:f}],branches:[{id:'L',from:'s',to:'b',z:Z}]};
  const r=solveThreePhaseNetwork(n,{voltages:new Map([['s',abc]])});
  cx(r.buses[1].voltage[0],z(0.2,-0.4));cx(r.buses[1].voltage[1],abc[1]);cx(r.buses[1].voltage[2],abc[2]);
  const n2={representation:'012',buses:[buses[0],{...buses[1],shunt:transformPhaseMatrix(f,'abc','012')}],
    branches:[{...n.branches[0],z:transformPhaseMatrix(Z,'abc','012')}]};
  const s=solveThreePhaseNetwork(n2,{voltages:new Map([['s',transformPhasor(abc,'abc','012')]])});
  vec(transformPhasor(s.buses[1].voltage,'012','abc'),r.buses[1].voltage);
  vec(transformPhasor(s.branches[0].fromCurrent,'012','abc'),r.branches[0].fromCurrent);
  cx(s.buses[0].power,r.buses[0].power);near(s.residual,0);
});
test('LL floating common junction and LLG grounded junction',()=>{
  const ll=faultShunt({phases:[0,1],z:z(0.1)});
  cx(ll[0][0],z(5));cx(ll[0][1],z(-5));cx(ll[1][0],z(-5));cx(ll[2][2],z());
  const llg=faultShunt({phases:[0,1],z:z(0.1),groundZ:z(0.1)});
  // Each phase leg 10 S, ground 10 S; Kron correction 100/30.
  cx(llg[0][0],z(20/3));cx(llg[0][1],z(-10/3));
  const three=faultShunt({phases:[0,1,2],z:z(0.1),groundZ:z()});
  three.forEach((r,i)=>r.forEach((v,j)=>cx(v,z(i===j?10:0))));
  assert.throws(()=>faultShunt({phases:[0],z:z(1)}),/floating/);
  assert.throws(()=>faultShunt({phases:[0,0],z:z(1)}),/phases/);
});
test('asymmetric series matrix and complex sequence tap preserve ABC/012 and power balance',()=>{
  const Z=[[z(0.1,0.3),z(0,0.02),z(0,0.01)],[z(0,0.02),z(0.12,0.32),z(0,0.04)],[z(0,0.01),z(0,0.04),z(0.14,0.35)]];
  const tap012=diag(z(1),c.fromPolar(1.03,Math.PI/6),c.fromPolar(1.03,-Math.PI/6));
  const tap=transformPhaseMatrix(tap012,'012','abc');
  const f=faultShunt({phases:[1,2],z:z(0.2),groundZ:z(0.1)});
  const n={buses:[buses[0],{...buses[1],shunt:f}],branches:[{id:'x',from:'s',to:'b',z:Z,tap}]};
  const r=solveThreePhaseNetwork(n,{voltages:new Map([['s',abc]])});
  const s=solveThreePhaseNetwork({representation:'012',buses:[buses[0],{...buses[1],shunt:transformPhaseMatrix(f,'abc','012')}],
    branches:[{...n.branches[0],z:transformPhaseMatrix(Z,'abc','012'),tap:tap012}]},
    {voltages:new Map([['s',transformPhasor(abc,'abc','012')]])});
  vec(transformPhasor(s.buses[1].voltage,'012','abc'),r.buses[1].voltage);
  cx(s.branches[0].loss,r.branches[0].loss);cx(r.buses[0].power,r.branches[0].fromPower);
  cx(r.buses[1].power,z());
  const shuntCurrent=f.map(row=>row.reduce((sum,y,k)=>c.add(sum,c.mul(y,r.buses[1].voltage[k])),z()));
  cx(c.add(r.branches[0].loss,threePhasePower(r.buses[1].voltage,shuntCurrent)),r.buses[0].power);
});
test('invalid matrices and island diagnostics',()=>{
  assert.throws(()=>solveThreePhaseNetwork({buses,branches:[]},{voltages:new Map([['s',abc]])}),/Island/);
  assert.throws(()=>solveThreePhaseNetwork({buses,branches:[{id:'L',from:'s',to:'b',z:[[z(1)]]}]},{voltages:new Map([['s',abc]])}),/matrix/);
});
