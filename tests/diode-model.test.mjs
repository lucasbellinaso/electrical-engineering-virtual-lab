import test from 'node:test';
import assert from 'node:assert/strict';
import {diodeEval,junctionVcrit,limitJunction,DIODE_MAX_EXPONENT} from '../assets/js/circuits/diode-model.js';
import {numjac} from '../assets/js/core/solvers.js';
const nVt=0.025852,vcrit=junctionVcrit(1e-14,1,0.025852);
test('Shockley evaluation, reverse saturation and parameter validation',()=>{
  const z=diodeEval(0,{gmin:0});assert.equal(z.i,0);assert.ok(Math.abs(z.g-1e-14/nVt)<1e-27);
  assert.ok(Math.abs(diodeEval(-5,{gmin:0}).i+1e-14)<1e-26);
  const e=diodeEval(0.6,{});assert.ok(Math.abs(e.i-(1e-14*(Math.exp(0.6/nVt)-1)+1e-12*0.6))<1e-12*e.i*1e-6);
  for(const bad of [{Is:0},{Is:-1},{n:0},{Vt:NaN},{Is:Infinity},{gmin:-1}])assert.throws(()=>diodeEval(0.5,bad),RangeError);
  assert.throws(()=>diodeEval(NaN),RangeError);assert.throws(()=>junctionVcrit(0,1,0.0258),RangeError);
  assert.ok(Math.abs(vcrit-nVt*Math.log(nVt/(Math.SQRT2*1e-14)))<1e-15);
});
test('PSPICE reverse breakdown ideality NBV controls Zener slope and analytic conductance',()=>{
  const p={Is:1e-14,n:1,Vt:0.025852,bv:5,ibv:1e-3,nbv:2,gmin:0};
  const knee=diodeEval(-5,p);assert.ok(Math.abs(knee.i+1e-3)<2e-14);
  const v=-5.4,h=1e-7,a=diodeEval(v-h,p),b=diodeEval(v+h,p),mid=diodeEval(v,p);
  assert.ok(Math.abs((b.i-a.i)/(2*h)-mid.g)<1e-7*mid.g);
  assert.ok(diodeEval(-5.4,{...p,nbv:2}).i>diodeEval(-5.4,{...p,nbv:1}).i);
  assert.throws(()=>diodeEval(-5,{...p,nbv:0}),RangeError);
});
test('exponent clamp: finite and C1-continuous with linear continuation',()=>{
  const vx=DIODE_MAX_EXPONENT*nVt,h=1e-9;
  const a=diodeEval(vx-h,{gmin:0}),b=diodeEval(vx+h,{gmin:0});
  assert.ok(Math.abs(b.i-a.i)/a.i<1e-6);assert.ok(Math.abs(b.g-a.g)/a.g<1e-6);
  for(const v of [10,1e3,1e100]){const r=diodeEval(v);assert.ok(Number.isFinite(r.i)&&Number.isFinite(r.g));}
  assert.equal(diodeEval(-1e6,{gmin:0}).i,-1e-14);
});
test('analytic g matches core numjac (forward and central) and central difference',()=>{
  for(const v of [-1,-0.2,0,0.3,0.55,0.7,1.5,3]){
    const p={Is:1e-12,n:1.7,gmin:1e-12},g=diodeEval(v,p).g;
    const f=x=>[diodeEval(x[0],p).i];
    for(const diffType of ['forward','central'])assert.ok(Math.abs(numjac(f,[v],{diffType})[0][0]-g)<=1e-5*g+1e-14,`${v} ${diffType}`);
    const h=1e-6;assert.ok(Math.abs((f([v+h])[0]-f([v-h])[0])/(2*h)-g)<=1e-6*g+1e-14);
  }
});
test('limiter: identity for small steps, monotone, finite, compressive',()=>{
  assert.deepEqual(limitJunction(0.61,0.6,nVt,vcrit),{v:0.61,limited:false});
  assert.deepEqual(limitJunction(-50,0.2,nVt,vcrit),{v:-50,limited:false});
  assert.deepEqual(limitJunction(0.3,0,nVt,vcrit),{v:0.3,limited:false});// below vcrit: identity
  for(const old of [0,0.4,0.7,2]){
    let prev=-Infinity;
    for(let v=-5;v<=200;v+=0.0137){const r=limitJunction(v,old,nVt,vcrit);assert.ok(r.v>=prev,`non-monotone old=${old} v=${v}`);assert.ok(Number.isFinite(r.v));prev=r.v;}
  }
  const big=limitJunction(100,0.7,nVt,vcrit);assert.ok(big.limited&&big.v<2&&big.v>0.7);
  for(const v of [1e300,-1e300,Number.MAX_VALUE])assert.ok(Number.isFinite(limitJunction(v,0.7,nVt,vcrit).v));
  assert.throws(()=>limitJunction(NaN,0,nVt,vcrit),RangeError);assert.throws(()=>limitJunction(1,Infinity,nVt,vcrit),RangeError);
});
