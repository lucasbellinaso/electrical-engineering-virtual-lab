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

const rotate = (v,theta)=>z(v.re*Math.cos(theta)-v.im*Math.sin(theta),
  v.re*Math.sin(theta)+v.im*Math.cos(theta));
const cxNear=(a,b,t=1e-8)=>{near(a.re,b.re,t);near(a.im,b.im,t);};
const reviewBranch={id:'L',from:'a',to:'b',z:z(0.01,0.1)};
const reviewPQ={id:'b',type:'pq',p:-0.5,q:-0.2};
// With slack V=1, imag(Vb)=imag(z*conj(S))=-0.048. The real
// part follows r²-r+0.025+0.048²=0; both roots are mathematical solutions.
const realRoot=sign=>(1+sign*Math.sqrt(1-4*(0.025+0.048**2)))/2;
for(const method of methods){
  test(method+': review case preserves high-voltage root under global slack rotation',()=>{
    const expected=z(realRoot(1),-0.048);
    for(const theta of [0,Math.PI/4,Math.PI/2,Math.PI,-2*Math.PI/3]){
      const n={buses:[{...slack,voltage:rotate(z(1),theta)},reviewPQ],branches:[reviewBranch]};
      const r=solveLoadFlow(n,{method});
      assert.ok(r.converged,r.reason);
      cxNear(r.buses[1].voltage,rotate(expected,theta));
      near(Math.hypot(r.buses[1].voltage.re,r.buses[1].voltage.im),0.973091,1e-6);
      assert.deepEqual(r.warnings,[]);
      cxNear(r.buses[1].power,z(-0.5,-0.2));
    }
  });
  test(method+': independent island rotations with PQ ZIP and PV Q limit',()=>{
    const pqZip={...pq,zip:{p:[0.2,0.3,0.5],q:[0.3,0.2,0.5]}};
    const pv={id:'d',type:'pv',p:0.5,vm:1.05,qMax:0.1};
    const n={buses:[slack,pqZip,{id:'c',type:'slack',voltage:z(1)},pv],
      branches:[branch,{id:'M',from:'c',to:'d',z:z(0,0.2)}]};
    const ref=solveLoadFlow(n,{method});assert.ok(ref.converged,ref.reason);
    const angles=[Math.PI,Math.PI,-Math.PI/2,-Math.PI/2];
    const rotated={...n,buses:n.buses.map((b,i)=>b.type==='slack'?{...b,voltage:rotate(b.voltage,angles[i])}:b)};
    const r=solveLoadFlow(rotated,{method});assert.ok(r.converged,r.reason);
    r.buses.forEach((b,i)=>{cxNear(b.voltage,rotate(ref.buses[i].voltage,angles[i]));cxNear(b.power,ref.buses[i].power);});
    assert.deepEqual(r.limits,ref.limits);
  });
  test(method+': explicit PQ low-voltage initial is preserved and diagnosed without rejecting root',()=>{
    const theta=Math.PI,initial=rotate(z(realRoot(-1),-0.048),theta);
    const n={buses:[{...slack,voltage:rotate(z(1),theta)},{...reviewPQ,initial}],branches:[reviewBranch]};
    const r=solveLoadFlow(n,{method});
    assert.ok(r.converged,r.reason);
    cxNear(r.buses[1].voltage,initial);
    assert.equal(r.passes[0].iterations,0);
    assert.equal(r.warnings.length,1);
    const w=r.warnings[0];assert.equal(w.code,'LOW_VOLTAGE');assert.equal(w.id,'b');near(w.vm,0.055617,1e-6);near(w.threshold,0.8);
  });
  test(method+': explicit PV phasor is used as given, even off specified magnitude',()=>{
    const n={buses:[{...slack,voltage:z(-1)},{id:'b',type:'pv',p:0,vm:1,initial:z(-0.5)}],
      branches:[{...reviewBranch,z:z(0,0.2)}]};
    const r=solveLoadFlow(n,{method});
    near(r.passes[0].history[0],0.75);
    assert.ok(r.converged,r.reason);cxNear(r.buses[1].voltage,z(-1));
  });
}
test('loads of a bus: positive absorbs, own reference voltage, any bus type, outside the PV limits',()=>{
  const net=(b)=>({buses:[slack,b],branches:[branch]});
  const asInjection=solveLoadFlow(net(pq)), asLoads=solveLoadFlow(net({id:'b',type:'pq',p:0,q:0,loads:[{id:'x',p:0.4,q:0},{p:0.075,q:-0.05}]}));
  near(asLoads.buses[1].voltage.re,asInjection.buses[1].voltage.re);near(asLoads.buses[1].voltage.im,asInjection.buses[1].voltage.im);
  assert.deepEqual(asLoads.loads.map(l=>[l.id,l.bus]),[['x','b'],['b.load2','b']]);
  // constant impedance with v0: the admittance p/v0² to ground
  const zip={p:[1,0,0],q:[1,0,0]}, r=solveLoadFlow(net({id:'b',type:'pq',p:0,q:0,loads:[{id:'x',p:0.5,q:0.2,v0:1.1,zip}]})), y=z(0.5/1.21,-0.2/1.21);
  const s=solveLoadFlow({buses:[slack,{id:'b',type:'pq',p:0,q:0,shunt:y}],branches:[branch]});
  near(r.buses[1].voltage.re,s.buses[1].voltage.re);near(r.buses[1].voltage.im,s.buses[1].voltage.im);
  // the reactive limit is of the source: the load of the bus does not consume it
  const pv={id:'b',type:'pv',p:0.5,vm:1.0}, l={...branch,z:z(0,0.2)}, f=solveLoadFlow({buses:[slack,pv],branches:[l]}), q=f.buses[1].power.im;
  const w=solveLoadFlow({buses:[slack,{...pv,p:0.8,qMax:q+0.3+1e-6,loads:[{id:'x',p:0.3,q:0.3}]}],branches:[l]});
  assert.deepEqual(w.limits,[]);near(w.buses[1].voltage.im,f.buses[1].voltage.im);
  assert.equal(solveLoadFlow({buses:[slack,{...pv,p:0.8,qMax:q+0.2,loads:[{id:'x',p:0.3,q:0.3}]}],branches:[l]}).limits.length,1);
  assert.throws(()=>solveLoadFlow(net({...pq,loads:[{id:'x',p:1,q:0},{id:'x',p:1,q:0}]})),/Duplicate load/);
  assert.throws(()=>solveLoadFlow(net({...pq,loads:[{id:'x',p:1,q:0,v0:0}]})),/reference voltage/);
});
test('multipleReferences accepts two ideal sources in one island and still requires one',()=>{
  const n={buses:[slack,{id:'b',type:'slack',voltage:z(0.95,-0.1)}],branches:[branch]};
  assert.throws(()=>solveLoadFlow(n),/Exactly one/);
  const r=solveLoadFlow(n,{multipleReferences:true});assert.ok(r.converged);near(r.buses[0].power.re,0.5);near(r.buses[1].power.re,-0.475);
  assert.throws(()=>solveLoadFlow({buses:[pq],branches:[]},{multipleReferences:true}),/At least one/);
});
