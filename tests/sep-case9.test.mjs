import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {solveLoadFlow} from '../assets/js/power-systems/load-flow.js';
const data=JSON.parse(readFileSync(new URL('./fixtures/sep-case9.json',import.meta.url),'utf8'));
const z=(re,im=0)=>({re,im});
const buses=data.p.map((p,i)=>i===0?{id:String(i+1),type:'slack',voltage:z(1)}:i<3?
  {id:String(i+1),type:'pv',p,vm:1,qMin:-3,qMax:3}:{id:String(i+1),type:'pq',p,q:data.q[i]});
const branches=data.branches.map(([f,t,r,x,b],i)=>({id:String(i),from:String(f),to:String(t),z:z(r,x),yShunt:z(0,b)}));
for(const method of ['newton-raphson','gauss-seidel'])test(method+' case9 against independently assembled SciPy polar solution',()=>{
  const result=solveLoadFlow({buses,branches},{method,tolerance:1e-10,maxIter:4000});
  assert.ok(result.converged,result.reason);assert.ok(result.residual<=1e-10);
  let err=0;
  result.buses.forEach((b,i)=>{
    err=Math.max(err,Math.hypot(b.voltage.re-data.voltage[i][0],b.voltage.im-data.voltage[i][1]),
      Math.hypot(b.power.re-data.power[i][0],b.power.im-data.power[i][1]));
  });
  assert.ok(err<1e-8,'maximum complex error '+err);
});
