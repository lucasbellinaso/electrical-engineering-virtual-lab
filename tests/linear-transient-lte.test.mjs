import test from 'node:test';
import assert from 'node:assert/strict';
import {solveLinearTransient} from '../assets/js/circuits/linear-transient.js';

// RC response to A sin(w t), with vC(0)=0. Derived directly from
// tau*vC' + vC = A sin(w*t), not from another time integrator.
const rcSine=(t,A,tau,w)=>A/(1+(w*tau)**2)*(Math.sin(w*t)-w*tau*Math.cos(w*t)+w*tau*Math.exp(-t/tau));
const at=(r,t)=>{
  const k=r.time.findIndex(x=>Math.abs(x-t)<1e-13);
  assert.ok(k>=0,`missing output point ${t}`);return k;
};

test('raw storage LTE controls capacitor current when an ideal source prescribes its voltage',()=>{
  const w=2*Math.PI*1000,C=1e-6;
  const r=solveLinearTransient(`Prescribed capacitor voltage
V1 a 0 SIN(0 1 1000)
C1 a 0 ${C}
.tran 1e-4 0.001 0 5e-5
.end`,{method:'trap',reltol:1e-9,vntol:1e-14,abstol:1e-14,trtol:1});
  assert.equal(r.converged,true,r.reason);
  let maximum=0;
  r.time.forEach((t,k)=>{if(t>=2e-4)maximum=Math.max(maximum,Math.abs(r.branchCurrents.V1[k]+C*w*Math.cos(w*t)));});
  assert.ok(maximum<1e-6,`capacitor source-current error ${maximum} A`);
});

test('LTE controls floating-capacitor voltage independently of changing common mode',()=>{
  const dt=5e-5,stop=0.004,A=1e-3,tau=1e-3,w=2*Math.PI*1000;
  const make=cm=>`Floating capacitor under common mode
Vcm cm 0 ${cm}
Vin drive cm SIN(0 ${A} 1000)
R1 drive out 1000
C1 out cm 1e-6
.tran ${dt} ${stop} 0 ${dt}
.end`;
  const options={method:'trap',reltol:1e-8,vntol:1e-13,abstol:1e-14,trtol:1};
  const grounded=solveLinearTransient(make('DC 0'),options);
  const floating=solveLinearTransient(make('SIN(20 5 250)'),options);
  for(const r of [grounded,floating]){
    assert.equal(r.converged,true,r.reason);assert.equal(r.time.at(-1),stop);
    let maximum=0;
    r.time.forEach((t,k)=>maximum=Math.max(maximum,Math.abs(r.nodeVoltages.out[k]-r.nodeVoltages.cm[k]-rcSine(t,A,tau,w))));
    assert.ok(maximum<2e-8,`differential capacitor error ${maximum} V`);
  }
  for(let i=0;i<=Math.round(stop/dt);i++){
    const t=i*dt,g=at(grounded,t),f=at(floating,t);
    assert.ok(Math.abs(floating.nodeVoltages.cm[f]-(20+5*Math.sin(2*Math.PI*250*t)))<1e-10);
    const vg=grounded.nodeVoltages.out[g]-grounded.nodeVoltages.cm[g],vf=floating.nodeVoltages.out[f]-floating.nodeVoltages.cm[f];
    assert.ok(Math.abs(vg-vf)<2e-8,`common mode changed capacitor response at ${t}`);
  }
});

test('projected LTE retains accuracy at an algebraic output with gain 100000',()=>{
  const A=1e-6,gain=100000,tau=1e-3,w=2*Math.PI*1000,stop=0.004;
  const r=solveLinearTransient(`RC with algebraic high-gain observation
Vin drive 0 SIN(0 ${A} 1000)
R1 drive state 1000
C1 state 0 1e-6
E1 out 0 state 0 ${gain}
Rload out 0 1000
.tran 5e-5 ${stop} 0 5e-5
.end`,{method:'trap',reltol:1e-7,vntol:1e-11,abstol:1e-14,trtol:1});
  assert.equal(r.converged,true,r.reason);assert.equal(r.time.at(-1),stop);
  let maximumOutput=0,maximumConstraint=0;
  r.time.forEach((t,k)=>{
    maximumOutput=Math.max(maximumOutput,Math.abs(r.nodeVoltages.out[k]-gain*rcSine(t,A,tau,w)));
    maximumConstraint=Math.max(maximumConstraint,Math.abs(r.nodeVoltages.out[k]-gain*r.nodeVoltages.state[k]));
  });
  // The input-state absolute tolerance alone permits 1e-6 V at this output.
  // A 2e-7 V bound requires retaining the output constraint in LTE control.
  assert.ok(maximumOutput<2e-7,`amplified analytic error ${maximumOutput} V`);
  assert.ok(maximumConstraint<1e-11,`VCVS constraint residual ${maximumConstraint} V`);
});
