// Newton start of behavioral E/G sources whose expression is undefined at the all-zero start (SQRT, LN, ATAN2(0,0), division):
// staged automatic seed in solveNonlinearDC, shared by the DC sweep and by the t = 0 operating point of the transient.
// References are analytic; the solution is the one of the full equations at the usual (or tightened) tolerances.
import test from 'node:test';
import assert from 'node:assert/strict';
import {solveNonlinearDC} from '../assets/js/circuits/nonlinear-dc.js';
import {solveNonlinearTransient} from '../assets/js/circuits/nonlinear-transient.js';
import {solveDCSweep} from '../assets/js/circuits/dc-sweep.js';

const TIGHT={reltol:1e-12,vntol:1e-12,abstol:1e-15};
const near=(a,b,tol,msg)=>assert.ok(Math.abs(a-b)<=tol,`${msg??''} expected ${b}, got ${a}`);
const op=(text,o=TIGHT)=>solveNonlinearDC(text,o);
const seedPhases=r=>r.history.filter(h=>h.phase==='behavioral-seed').length;

test('SQRT of an independent source converges (y = sqrt(4) = 2), with the start diagnostic kept',()=>{
  const r=op('t\nV1 x 0 4\nE1 y 0 VALUE={sqrt(v(x))}\nR1 y 0 1k\n.end');
  assert.equal(r.converged,true);near(r.nodeVoltages.y,2,1e-12);
  assert.ok(seedPhases(r)>0,'the automatic seed was used');
  assert.equal(r.behavioralDomainErrors.length,1);
  assert.deepEqual({source:r.behavioralDomainErrors[0].source,lineNumber:r.behavioralDomainErrors[0].lineNumber,phase:r.behavioralDomainErrors[0].phase,voltages:r.behavioralDomainErrors[0].voltages},
    {source:'E1',lineNumber:3,phase:'newton',voltages:{x:0}});
  assert.match(r.behavioralDomainErrors[0].detail,/sqrt derivative is undefined at 0/);
  assert.ok(r.maxVoltageConstraintResidual<=1e-12&&r.maxKclResidual<=1e-12);
});

test('N/D with D from a source, and 1/V(d) with d only zero at 0 V (resistive divider)',()=>{
  const a=op('t\nV1 n 0 3\nV2 d 0 2\nE1 y 0 VALUE={v(n)/v(d)}\nR1 y 0 1k\n.end');
  assert.equal(a.converged,true);near(a.nodeVoltages.y,1.5,1e-12);
  const b=op('t\nV1 a 0 5\nR1 a d 1k\nR2 d 0 1k\nE1 y 0 VALUE={1/v(d)}\nR3 y 0 1k\n.end');
  assert.equal(b.converged,true);near(b.nodeVoltages.d,2.5,1e-12);near(b.nodeVoltages.y,0.4,1e-12);
});

test('LN / EXP, ATAN2 and a G source: analytic values',()=>{
  const r=op('t\nV1 x 0 2\nE1 y 0 VALUE={exp(0.5*ln(v(x)))}\nE2 z 0 VALUE={ln(v(x))}\nR1 y 0 1k\n.end');
  assert.equal(r.converged,true);near(r.nodeVoltages.y,Math.SQRT2,1e-12);near(r.nodeVoltages.z,Math.LN2,1e-12);
  const t=op('t\nV1 a 0 1\nV2 b 0 -1\nE1 y 0 VALUE={atan2(v(a),v(b))}\nR1 y 0 1k\n.end');   // ATAN2(0,0) is undefined at the zero start
  assert.equal(t.converged,true);near(t.nodeVoltages.y,3*Math.PI/4,1e-12);
  const g=op('t\nV1 x 0 9\nG1 0 y VALUE={1m*sqrt(v(x))}\nR1 y 0 1k\n.end');   // 1 mA/V^0.5 * 3 V^0.5 into 1 kOhm
  assert.equal(g.converged,true);near(g.nodeVoltages.y,3,1e-12);
});

test('chained sources are enabled in stages: sqrt(sqrt(16)) = 2',()=>{
  const r=op('t\nV1 x 0 16\nE1 y 0 VALUE={sqrt(v(x))}\nE2 z 0 VALUE={sqrt(v(y))}\nR1 z 0 1k\n.end');
  assert.equal(r.converged,true);near(r.nodeVoltages.y,4,1e-12);near(r.nodeVoltages.z,2,1e-12);
});

test('seed with a diode in the circuit: the diode bias solves first, the expression reads it',()=>{
  const r=op('t\nV1 a 0 5\nR1 a b 1k\nD1 b 0 dm\n.model dm D(IS=1e-14)\nE1 c 0 VALUE={sqrt(v(b))}\nR2 c 0 1k\n.end');
  assert.equal(r.converged,true);
  near(r.nodeVoltages.c,Math.sqrt(r.nodeVoltages.b),1e-12);
  // the diode is untouched by the expression (E is an ideal source), so its bias equals the plain diode circuit
  const plain=op('t\nV1 a 0 5\nR1 a b 1k\nD1 b 0 dm\n.model dm D(IS=1e-14)\n.end');
  near(r.nodeVoltages.b,plain.nodeVoltages.b,1e-10);
});

test('.nodeset keeps precedence: a valid nodeset converges without the automatic seed',()=>{
  const r=op('t\nV1 a 0 5\nR1 a d 1k\nR2 d 0 1k\nE1 y 0 VALUE={1/v(d)}\nR3 y 0 1k\n.end',{...TIGHT,nodeset:{d:2.5}});
  assert.equal(r.converged,true);near(r.nodeVoltages.y,0.4,1e-12);
  assert.equal(seedPhases(r),0);assert.equal(r.behavioralDomainErrors,undefined);
});

test('circuits that converge from zero are not routed through the seed',()=>{
  const r=op('bounded follower\nVin in 0 2.5\nE1 out 0 VALUE={LIMIT(100*(V(in)-V(out)),0,5)}\nR1 out 0 10k\n.end',{});
  assert.equal(r.converged,true);assert.equal(seedPhases(r),0);assert.equal(r.behavioralDomainErrors,undefined);
});

test('a permanently invalid domain still fails, with source, line, function and node voltage',()=>{
  const check=(text,re,voltages,line=3)=>assert.throws(()=>solveNonlinearDC(text),e=>{
    assert.equal(e.name,'RangeError');assert.equal(e.code,'BEHAVIORAL_DOMAIN');
    assert.equal(e.source,'E1');assert.equal(e.lineNumber,line);
    assert.match(e.message,re);assert.deepEqual(e.voltages,voltages);
    assert.ok(e.diagnostics.length>=1&&e.diagnostics[0].phase==='newton');
    return true;
  },text);
  // SQRT of -1 V: the seed reaches V(x) = -1 and reports it, and also the original 0 V diagnostic
  check('t\nV1 x 0 -1\nE1 y 0 VALUE={sqrt(v(x))}\nR1 y 0 1k\n.end',/sqrt argument must be >= 0 \(V\(x\)=-1\).*initial Newton start.*sqrt derivative is undefined at 0/,{x:-1});
  check('t\nV1 x 0 0\nE1 y 0 VALUE={1/v(x)}\nR1 y 0 1k\n.end',/Division by zero \(V\(x\)=0\)/,{x:0});
  check('t\nV1 x 0 -2\nE1 y 0 VALUE={ln(v(x))}\nR1 y 0 1k\n.end',/ln argument must be > 0 \(V\(x\)=-2\)/,{x:-2});
  check('t\nV1 a 0 0\nV2 b 0 0\nE1 y 0 VALUE={atan2(v(a),v(b))}\nR1 y 0 1k\n.end',/atan2\(0,0\) is undefined/,{a:0,b:0},4);
});

test('transient: the t = 0 operating point uses the same start (DC-OP and UIC), analytic RC response',()=>{
  // y = sqrt(V(x)) drives R-C (tau = 1 ms); x steps 4 -> 9 V at 1 ms, so y steps 2 -> 3 V
  const deck=uic=>`t\nV1 x 0 PULSE(4 9 1m 1u 1u 10m 20m)\nE1 y 0 VALUE={sqrt(v(x))}\nR1 y z 1k\nC1 z 0 1u${uic?' IC=0':''}\n.tran 10u 3m${uic?' UIC':''}\n.end`;
  const r=solveNonlinearTransient(deck(false));
  assert.equal(r.converged,true);assert.equal(r.initial,'dc-op');
  near(r.nodeVoltages.y[0],2,1e-9);near(r.nodeVoltages.z[0],2,1e-9);
  near(r.nodeVoltages.z.at(-1),3-Math.exp(-2),5e-3,'z(3 ms)');   // integration tolerance of the default step control
  const u=solveNonlinearTransient(deck(true));
  assert.equal(u.converged,true);assert.equal(u.initial,'uic');
  near(u.nodeVoltages.y[0],2,1e-9);near(u.nodeVoltages.z[0],0,1e-12);
  const z1=2*(1-Math.exp(-1));near(u.nodeVoltages.z.at(-1),3-(3-z1)*Math.exp(-2),5e-3,'z(3 ms) from IC=0');
});

test('DC sweep: every point starts with the same seed; y = sqrt(V1)/V2',()=>{
  const s=solveDCSweep('t\nV1 x 0 1\nV2 d 0 2\nE1 y 0 VALUE={sqrt(v(x))/v(d)}\nR1 y 0 1k\n.dc V1 1 9 2\n.end',{options:TIGHT});
  assert.equal(s.converged,true);assert.deepEqual(s.failed,[]);
  [1,3,5,7,9].forEach((v,k)=>near(s.nodeVoltages.y[k],Math.sqrt(v)/2,1e-12,`V1=${v}`));
  // a sweep through a point outside the domain still throws the diagnostic (contract unchanged)
  assert.throws(()=>solveDCSweep('t\nV1 x 0 1\nE1 y 0 VALUE={sqrt(v(x))}\nR1 y 0 1k\n.dc V1 -1 1 1\n.end'),{code:'BEHAVIORAL_DOMAIN'});
});
