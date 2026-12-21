import { test } from 'node:test';
import assert from 'node:assert/strict';
import { solveLoadFlow } from '../assets/js/power-systems/load-flow.js';
const z = (re,im=0)=>({re,im});
const near = (a,b,t=1e-8)=>assert.ok(Math.abs(a-b)<=t,`${a} != ${b}`);
const methods=['newton-raphson','gauss-seidel'];
const slack={id:'a',type:'slack',voltage:z(1)};
const branch={id:'L',from:'a',to:'b',z:z(0.1,0.2)};
const pq={id:'b',type:'pq',p:-0.475,q:0.05};
for(const method of methods){
  test(method+': analytical two-bus PQ and terminal power balance',()=>{
    const n={buses:[slack,pq],branches:[branch]};
    const orig=structuredClone(n), r=solveLoadFlow(n,{method});
    assert.ok(r.converged,r.reason); near(r.buses[1].voltage.re,0.95); near(r.buses[1].voltage.im,-0.1);
    near(r.buses[0].power.re,0.5);near(r.buses[0].power.im,0);
    near(r.branches[0].loss.re,0.025);near(r.branches[0].loss.im,0.05);
    assert.ok(r.residual<=1e-9);assert.deepEqual(n,orig);
  });
  test(method+': PV magnitude, active injection and Q limit',()=>{
    const b={id:'b',type:'pv',p:0.5,vm:1.05};
    const l={...branch,z:z(0,0.2)};
    const r=solveLoadFlow({buses:[slack,b],branches:[l]},{method});
    assert.ok(r.converged,r.reason); near(r.buses[1].voltage.im,0.1);
    const re=Math.sqrt(1.05**2-0.1**2);
    near(r.buses[1].voltage.re,re);near(r.buses[1].power.im,(1.05**2-re)/0.2);
    const limited=solveLoadFlow({buses:[slack,{...b,qMax:0.1}],branches:[l]},{method});
    assert.ok(limited.converged,limited.reason);
    assert.deepEqual(limited.limits,[{id:'b',bound:'max',q:0.1}]);
    assert.equal(limited.buses[1].type,'pq');
    near(limited.buses[1].voltage.re,(1+Math.sqrt(1.04))/2);
    near(limited.buses[1].voltage.im,0.1);near(limited.buses[1].power.im,0.1);
    const low=solveLoadFlow({buses:[slack,{...b,vm:0.95,qMin:0}],branches:[l]},{method});
    assert.ok(low.converged,low.reason);assert.equal(low.limits[0].bound,'min');
    near(low.buses[1].power.im,0);
  });
}
test('three-bus mixed PQ/PV with independent specified rectangular solution',()=>{
  // Pure reactances: Iij=(Vi-Vj)/(jX), Pij=(ti*rj-ri*tj)/X,
  // Qij=(ri^2+ti^2-ri*rj-ti*tj)/X.
  const r=0.96,t=-0.08,u=1.01,v=0.04;
  const p2=t/0.2+(t*u-r*v)/0.4, q2=(r*r+t*t-r)/0.2+(r*r+t*t-r*u-t*v)/0.4;
  const p3=v/0.3+(v*r-u*t)/0.4;
  const n={buses:[slack,{id:'b',type:'pq',p:p2,q:q2},{id:'c',type:'pv',p:p3,vm:Math.hypot(u,v)}],
    branches:[{...branch,z:z(0,0.2)},{id:'M',from:'a',to:'c',z:z(0,0.3)},{id:'N',from:'b',to:'c',z:z(0,0.4)}]};
  for(const method of methods){
    const f=solveLoadFlow(n,{method});assert.ok(f.converged,f.reason);
    near(f.buses[1].voltage.re,r);near(f.buses[1].voltage.im,t);
    near(f.buses[2].voltage.re,u);near(f.buses[2].voltage.im,v);
  }
});
test('islands, invalid limits, and nonconvergence are explicit',()=>{
  assert.throws(()=>solveLoadFlow({buses:[slack,pq],branches:[]}),/slack bus/);
  assert.throws(()=>solveLoadFlow({buses:[slack,{...slack,id:'b'}],branches:[branch]}),/slack bus/);
  assert.throws(()=>solveLoadFlow({buses:[slack,{id:'b',type:'pv',p:1,vm:1,qMin:1,qMax:0}],branches:[branch]}),/Q limits/);
  const n={buses:[slack,{...pq,p:-100}],branches:[branch]};
  for(const method of methods) {
    const r=solveLoadFlow(n,{method,maxIter:1});assert.equal(r.converged,false);assert.ok(r.residual>1e-9);
  }
  assert.ok(solveLoadFlow({buses:[slack,{...slack,id:'b'}],branches:[]}).converged);
});

test('ZIP impedance and general mixture converge to analytical known voltages',()=>{
  const vm=Math.hypot(0.95,-0.1), p=[0.2,0.3,0.5], q=[0.1,0.5,0.4];
  const zip={p,q};
  const factor=a=>a[0]*vm*vm+a[1]*vm+a[2];
  const b={...pq,p:pq.p/factor(p),q:pq.q/factor(q),zip};
  for(const method of methods){
    const f=solveLoadFlow({buses:[slack,b],branches:[branch]},{method});
    assert.ok(f.converged,f.reason);near(f.buses[1].voltage.re,0.95);near(f.buses[1].voltage.im,-0.1);
  }
  assert.throws(()=>solveLoadFlow({buses:[slack,{...b,zip:{p:[1,1,0],q}}],branches:[branch]}),/ZIP/);
});
