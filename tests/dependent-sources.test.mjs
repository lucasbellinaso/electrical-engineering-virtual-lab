import test from 'node:test';
import assert from 'node:assert/strict';
import {solveLinearDC,parseLinearNetlist} from '../assets/js/circuits/linear-netlist.js';
import {solveLinearAC} from '../assets/js/circuits/linear-ac.js';
import {solveLinearTransient} from '../assets/js/circuits/linear-transient.js';
import {solveNonlinearDC} from '../assets/js/circuits/nonlinear-dc.js';

const volt=(r,n)=>r.nodes.find(x=>x.name===n).voltage;
const near=(a,b,tol=1e-9,label='')=>assert.ok(Math.abs(a-b)<=tol*Math.max(1,Math.abs(b)),`${label} ${a} != ${b}`);
const checks=r=>{assert.ok(r.maxKclResidual<1e-9,'KCL '+r.maxKclResidual);assert.ok(r.maxVoltageConstraintResidual<1e-9,'constraint '+r.maxVoltageConstraintResidual);assert.ok(Math.abs(r.powerBalanceError)<1e-9,'power '+r.powerBalanceError);};

test('E (VCVS): V(out) = gain V(in); sources deliver the power the load absorbs',()=>{
  const r=solveLinearDC('vcvs\nV1 in 0 2\nR1 in 0 1k\nE1 out 0 in 0 3.5\nRL out 0 100\n.end\n');
  near(volt(r,'out'),7);checks(r);
  near(r.components.find(c=>c.name==='E1').current,-0.07);  // current is n+ -> n- INSIDE the source: the 70 mA the load draws enters the source at n-
});
test('G (VCCS): current gm V(c) from n+ to n- inside the source',()=>{
  // G pulls current out of "out" through the source: V(out) = -gm Vc RL
  const r=solveLinearDC('vccs\nV1 in 0 2\nR1 in 0 1k\nG1 out 0 in 0 2m\nRL out 0 1k\n.end\n');
  near(volt(r,'out'),-4);checks(r);
  near(r.components.find(c=>c.name==='G1').current,0.004);
});
test('F (CCCS): current gain I(Vsense); H (CCVS): V = r I(Vsense)',()=>{
  const f=solveLinearDC('cccs\nV1 in 0 5\nVs in a 0\nR1 a 0 1k\nF1 0 out Vs 10\nRL out 0 100\n.end\n');
  // I(Vs) flows in -> a = 5 mA; F drives 10 * 5 mA = 50 mA from node 0 into out through the source (n+ = 0, n- = out)
  near(volt(f,'out'),5);checks(f);
  const h=solveLinearDC('ccvs\nV1 in 0 5\nVs in a 0\nR1 a 0 1k\nH1 out 0 Vs 2k\nRL out 0 100\n.end\n');
  near(volt(h,'out'),10);checks(h);   // 2k * 5 mA
});
test('dependent source errors carry codes and line numbers',()=>{
  assert.throws(()=>parseLinearNetlist('t\nV1 a 0 1\nR1 a 0 1\nF1 a 0 Vx 2\n.end\n'),e=>e.code==='PARSE_ERROR'&&/vx/i.test(e.message)&&e.lineNumber===4);
  assert.throws(()=>parseLinearNetlist('t\nV1 a 0 1\nE1 b 0 a 0\n.end\n'),e=>e.code==='NETLIST_UNSUPPORTED'&&e.lineNumber===3);
  assert.throws(()=>parseLinearNetlist('t\nV1 a 0 1\nR1 a 0 1\nG1 b 0 a 0 abc\n.end\n'),e=>e.code==='PARSE_ERROR'&&e.lineNumber===4);
  assert.throws(()=>solveLinearDC('t\nV1 a 0 1\nE1 a 0 a 0 2\n.end\n'),e=>e.code==='SINGULAR_MATRIX');  // E in parallel with a V source: ideal-source loop
});
test('op-amp as a high-gain VCVS: inverting amplifier -Rf/Rin, follower, summer',()=>{
  const A=1e6;
  const inv=solveLinearDC(`inv\nV1 in 0 0.5\nRin in m 1k\nRf m out 10k\nE1 out 0 0 m ${A}\n.end\n`);
  near(volt(inv,'out'),-5,2e-5);checks(inv);
  const fol=solveLinearDC(`fol\nV1 in 0 1.25\nE1 out 0 in out ${A}\nRL out 0 1k\n.end\n`);
  near(volt(fol,'out'),1.25,2e-6);
  const sum=solveLinearDC(`sum\nV1 a 0 1\nV2 b 0 2\nR1 a m 10k\nR2 b m 10k\nRf m out 10k\nE1 out 0 0 m ${A}\n.end\n`);
  near(volt(sum,'out'),-3,2e-5);
});
test('AC: inverting integrator has |H| = 1/(w Rin C) and phase +90 deg (op-amp gain 1e6)',()=>{
  const net='int\nV1 in 0 DC 0 AC 1 0\nRin in m 1k\nC1 m out 1u\nE1 out 0 0 m 1e6\nRb m 0 1e9\n.ac dec 5 10 10k\n.end\n';
  const r=solveLinearAC(net);
  r.frequencies.forEach((f,k)=>{
    const w=2*Math.PI*f,mag=r.magnitude.out[k];near(mag,1/(w*1e3*1e-6),1e-4,'f='+f);
    near(r.phaseDeg.out[k]%360,90,1e-3,'phase');
  });
});
test('transient: inverting integrator ramps -V t/(Rin C) until the op-amp rails (no rails here)',()=>{
  const r=solveLinearTransient('ramp\nV1 in 0 PULSE(0 1 0 1n 1n 1 2)\nRin in m 10k\nC1 m out 1u\nE1 out 0 0 m 1e6\nRb m 0 1e9\n.tran 0.1m 5m\n.end\n');
  assert.ok(r.converged);
  const t=r.time,v=r.nodeVoltages.out;
  for(const T of [1e-3,3e-3,5e-3]){const i=t.findIndex(x=>x>=T-1e-12);near(v[i],-t[i]/(1e4*1e-6),2e-3,'t='+T);}
});
test('nonlinear DC accepts dependent sources and reports their currents',()=>{
  const r=solveNonlinearDC('mix\nV1 in 0 1\nR1 in out 1k\nD1 out 0 DM\nG1 0 out in 0 1m\n.model DM D(IS=1e-14 N=1)\n.end\n');
  assert.ok(r.converged);assert.ok(Number.isFinite(r.components.find(c=>c.name==='G1').current));
  assert.ok(r.maxKclResidual<1e-9);
});
