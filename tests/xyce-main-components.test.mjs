import test from 'node:test';
import assert from 'node:assert/strict';
import {loadXyceCases,compareXyceRows} from '../scripts/benchmarks/xyce-suite.mjs';

const cases=await loadXyceCases('main-components');
const byId=new Map(cases.map(c=>[c.id,c]));

test('main Xyce suite contains the recently merged component examples',()=>{
  assert.deepEqual(cases.map(c=>c.id),['transformer-transient','switch-off','switch-on','subckt-divider','bjt-common-emitter-bias','bjt-common-emitter-transient','bjt-common-emitter-transient-capacitive']);
});

test('transformer transient has finite output and preserves the analytic turns ratio',()=>{
  const c=byId.get('transformer-transient'),out=c.runEEVL(),check=c.validate(out);
  assert.equal(check.valid,true);assert.equal(check.metrics.points,501);assert.ok(Math.abs(check.metrics.secondaryToPrimaryPeakRatio-2)<0.05);
  assert.ok(out.residual===null||Number.isFinite(out.residual));
});

test('switch steady states match independent resistor calculations and Xyce model mapping',()=>{
  const off=byId.get('switch-off'),on=byId.get('switch-on');
  assert.equal(off.validate(off.runEEVL()).valid,true);assert.equal(on.validate(on.runEEVL()).valid,true);
  assert.match(off.xyceNetlist,/VSWITCH\(RON=1 ROFF=1e6 VON=2\.6 VOFF=2\.4\)/);
  assert.match(off.eevlNetlist,/SW\(VT=2\.5 VH=0\.1 RON=1 ROFF=1e6\)/);
});

test('editor expands the divider subcircuit while Xyce receives hierarchy',()=>{
  const c=byId.get('subckt-divider'),out=c.runEEVL();
  assert.doesNotMatch(c.eevlNetlist,/\.subckt|\bX1\b/i);assert.match(c.xyceNetlist,/\.subckt div/i);assert.match(c.xyceNetlist,/X1 in out div/i);
  assert.equal(c.validate(out).valid,true);assert.ok(Math.abs(out.rows[0].values[0]-10/3)<1e-9);
});

test('BJT fixed-bias amplifier DC matches the independent load-line root',()=>{
  const c=byId.get('bjt-common-emitter-bias'),out=c.runEEVL();
  assert.equal(c.validate(out).valid,true);assert.ok(out.rows[0].values.every(Number.isFinite));
  assert.match(c.xyceNetlist,/LEVEL=1[\s\S]*TNOM=/);assert.equal(compareXyceRows(c,out,out).maximumDifference,0);
});

test('BJT common-emitter transient compares equivalent Ebers–Moll transport with zero intrinsic charge',()=>{
  const c=byId.get('bjt-common-emitter-transient'),out=c.runEEVL();
  assert.equal(c.validate(out).valid,true);assert.equal(c.commonRows(out).length,501);
  assert.match(c.eevlNetlist,/\.model QN NPN\(IS=1e-16 BF=50 BR=1 CJE=0 CJC=0 TF=0 TR=0\)/);
  assert.doesNotMatch(c.eevlNetlist,/LEVEL=|VAF=|IKF=/i);
  assert.match(c.xyceNetlist,/VAF=1e99 VAR=1e99 IKF=0 IKR=0/);
  assert.match(c.xyceNetlist,/CJE=0 CJC=0 CJS=0 TF=0 TR=0 TNOM=/);
  assert.ok(out.converged&&Math.abs(out.rows.at(-1).x-5e-3)<1e-12);
});

test('BJT common-emitter transient activates junction and diffusion charges',()=>{
  const c=byId.get('bjt-common-emitter-transient-capacitive'),out=c.runEEVL();
  assert.equal(c.validate(out).valid,true);assert.equal(c.commonRows(out).length,501);
  assert.match(c.eevlNetlist,/CJE=2p CJC=1p TF=0\.1n TR=5n/);
  assert.match(c.xyceNetlist,/CJE=2p CJC=1p CJS=0 TF=0\.1n TR=5n TNOM=/);
  assert.ok(out.converged&&Math.abs(out.rows.at(-1).x-5e-3)<1e-12);
});

test('Xyce component suite rejects malformed, incomplete, and nonfinite output',()=>{
  const c=byId.get('switch-on');
  assert.deepEqual(c.parseXyceCSV('V(B),I(V1)\n4.995004995004995,-0.004995004995004995').rows[0].values,[4.995004995004995,-0.004995004995004995]);
  assert.throws(()=>c.parseXyceCSV('V(B)\n1'),/Missing Xyce columns/);
  assert.throws(()=>c.parseXyceCSV('V(B),I(V1)\n1,NaN'),/Nonfinite Xyce output/);
});
