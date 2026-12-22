/** Three-phase RMS ABC/012 matrix network, canonical system pu.
 * See docs/SEP-THREE-PHASE.md for conventions and limits. */
import * as c from '../core/complex.js';
import { czeros, ceye, cinv, cmmul, cadd, cscale, chermitian } from '../core/cmatrix.js';
import { requireReferenceIslands, solveFixedVoltages, multiplyComplexVector as matvec } from './nodal-linear.js';
const z=()=>c.make();
const a=c.fromPolar(1,2*Math.PI/3), a2=c.mul(a,a), one=c.make(1);
const A=[[one,one,one],[one,a2,a],[one,a,a2]];
const B=cscale(chermitian(A),1/3);
function rep(r){if(r!=='abc'&&r!=='012')throw new RangeError('Expected abc or 012');}
function vector(v,name){
  if(!Array.isArray(v)||v.length!==3||v.some(x=>!x||!Number.isFinite(x.re)||!Number.isFinite(x.im)))
    throw new TypeError('Invalid three-phase vector: '+name);
  return v;
}
function matrix(m,name){
  if(!Array.isArray(m)||m.length!==3)throw new TypeError('Invalid three-phase matrix: '+name);
  m.forEach(row=>vector(row,name));return m;
}
export function transformPhasor(v,from,to){
  rep(from);rep(to);vector(v,'phasor');
  if(from===to)return v.map(x=>c.make(x.re,x.im));
  return cmmul(from==='abc'?B:A,v.map(x=>[x])).map(row=>row[0]);
}
/** Full similarity transformation preserves off-diagonal coupling. */
export function transformPhaseMatrix(m,from,to){
  rep(from);rep(to);matrix(m,'phase matrix');
  if(from===to)return m.map(row=>row.map(x=>c.make(x.re,x.im)));
  return cmmul(cmmul(from==='abc'?B:A,m),from==='abc'?A:B);
}
export function threePhasePower(v,i,representation='abc'){
  rep(representation);vector(v,'voltage');vector(i,'current');
  const total=v.reduce((s,x,k)=>c.add(s,c.mul(x,c.conj(i[k]))),z());
  return c.scale(total,representation==='abc'?1/3:1);
}
/** Fault shunt in ABC. Selected phases each connect via nonzero z to a
 * common fault junction; groundZ=null is floating, zero is ideal ground.
 * A phase-to-phase fault has total phase-phase impedance 2*z. */
export function faultShunt({phases,z:impedance,groundZ=null}){
  if(!Array.isArray(phases)||!phases.length||new Set(phases).size!==phases.length||
    phases.some(k=>!Number.isInteger(k)||k<0||k>2))throw new RangeError('Invalid fault phases');
  const y=c.div(one,impedance);
  const m=czeros(3,3);
  const grounded=groundZ!==null&&c.abs(groundZ)===0;
  const yg=groundZ===null||grounded?z():c.div(one,groundZ);
  const correction=grounded?z():c.div(c.mul(y,y),c.add(c.scale(y,phases.length),yg));
  if(phases.length===1&&groundZ===null)throw new RangeError('Single-phase floating fault has no path');
  for(const i of phases)for(const j of phases)m[i][j]=c.sub(i===j?y:z(),correction);
  return m;
}
/** General invertible complex tap matrix T on from side: internal voltage T^-1 Vf.
 * For a lossless ideal tap, terminal current is (T^-1)^H i_internal. */
export function threePhaseBranchStamp({z:Z,yShunt=czeros(3,3),tap=ceye(3)}){
  const y=cinv(matrix(Z,'series impedance')), half=cscale(matrix(yShunt,'shunt'),0.5);
  const ti=cinv(matrix(tap,'tap')), th=chermitian(ti), yy=cadd(y,half);
  return {ff:cmmul(cmmul(th,yy),ti),ft:cscale(cmmul(th,y),-1),
    tf:cscale(cmmul(y,ti),-1),tt:yy};
}
function addBlock(Y,i,j,m){
  for(let p=0;p<3;p++)for(let q=0;q<3;q++)Y[3*i+p][3*j+q]=c.add(Y[3*i+p][3*j+q],m[p][q]);
}
function vadd(a,b){return a.map((x,k)=>c.add(x,b[k]));}
function key(x){
  if(typeof x!=='string'||!x.length)throw new TypeError('Invalid identifier');
  return x;
}
/** Nodal admittance matrix (three rows per bus, in bus order) and the stamps of the active branches. */
export function buildThreePhaseYbus({buses,branches}){
  if(!Array.isArray(buses)||!buses.length||!Array.isArray(branches))throw new TypeError('Invalid three-phase network');
  const ids=buses.map(b=>key(b.id)),index=new Map(ids.map((id,i)=>[id,i]));
  if(index.size!==ids.length)throw new RangeError('Duplicate bus');
  const n=ids.length,Y=czeros(3*n,3*n),stamps=[],seen=new Set();
  buses.forEach((b,i)=>addBlock(Y,i,i,matrix(b.shunt??czeros(3,3),'bus shunt')));
  for(const b of branches){
    const id=key(b.id),f=index.get(b.from),t=index.get(b.to);
    if(seen.has(id)||f===undefined||t===undefined||f===t)throw new RangeError('Invalid branch: '+id);
    seen.add(id);
    if(b.enabled!==undefined&&typeof b.enabled!=='boolean')throw new TypeError('Invalid enabled: '+id);
    const s=threePhaseBranchStamp(b);
    if(b.enabled===false)continue;
    addBlock(Y,f,f,s.ff);addBlock(Y,f,t,s.ft);addBlock(Y,t,f,s.tf);addBlock(Y,t,t,s.tt);
    stamps.push({id,f,t,...s});
  }
  return {Y,ids,index,stamps};
}
/** Solve a linear network in ABC or 012. All 3x3 parameters and all
 * vectors must use the declared representation, including fault shunts. */
export function solveThreePhaseNetwork({buses,branches,representation='abc'},{
    voltages,injections=new Map(),solverOptions}={}){
  rep(representation);
  if(!(voltages instanceof Map)||!(injections instanceof Map))throw new TypeError('Invalid three-phase network');
  const {Y,ids,index,stamps}=buildThreePhaseYbus({buses,branches});
  for(const id of [...voltages.keys(),...injections.keys()])if(!index.has(id))throw new RangeError('Unknown bus: '+id);
  const voltage=[],I=[],fixedBuses=[];
  ids.forEach((id,i)=>{
    let vv=voltages.has(id)?vector(voltages.get(id),id):null;
    const ii=injections.has(id)?vector(injections.get(id),id):[z(),z(),z()];
    if(vv)fixedBuses.push(i);
    for(let j=0;j<3;j++){voltage.push(vv?vv[j]:null);I.push(ii[j]);}
  });
  requireReferenceIslands(ids,stamps,fixedBuses);
  const { V,net,residual }=solveFixedVoltages(Y,voltage,I,solverOptions);
  const at=(v,i)=>v.slice(3*i,3*i+3);
  return {representation,residual,buses:ids.map((id,i)=>({
    id,voltage:at(V,i),netInjection:at(net,i),power:threePhasePower(at(V,i),at(net,i),representation),
    referenceInjection:voltages.has(id)?at(net,i).map((x,k)=>c.sub(x,I[3*i+k])):null
  })),branches:stamps.map(({id,f,t,ff,ft,tf,tt})=>{
    const vf=at(V,f),vt=at(V,t);
    const fromCurrent=vadd(matvec(ff,vf),matvec(ft,vt)),toCurrent=vadd(matvec(tf,vf),matvec(tt,vt));
    const fromPower=threePhasePower(vf,fromCurrent,representation),toPower=threePhasePower(vt,toCurrent,representation);
    return {id,fromCurrent,toCurrent,fromPower,toPower,loss:c.add(fromPower,toPower)};
  })};
}
