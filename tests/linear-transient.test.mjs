import test from 'node:test';
import assert from 'node:assert/strict';
import {solveLinearTransient,parseTransientNetlist,evalWaveform,waveformBreakpoints} from '../assets/js/circuits/linear-transient.js';
import {parseLinearNetlist,solveLinearDC} from '../assets/js/circuits/linear-netlist.js';
import {ode45} from '../assets/js/core/ode.js';
import {linspace} from '../assets/js/core/numeric.js';

const TIGHT={reltol:1e-9,vntol:1e-14,abstol:1e-15,trtol:1};
const maxErr=(r,node,ref)=>{let e=0;r.time.forEach((t,i)=>{e=Math.max(e,Math.abs(r.nodeVoltages[node][i]-ref(t)));});return e;};
const rc=(extra='')=>`rc\nV1 in 0 DC 1\nR1 in out 1k\nC1 out 0 1u IC=0\n${extra}\n.end`;
const tau=1e-3;

test('ideal zero-volt inductor current probe cannot collapse tight RL timesteps',()=>{
  for(const probed of [false,true]){
    const text=`probe regression\nV1 a 0 PWL(0 0 0.0001 1 0.002 1)\nR1 a b 10\n${probed?'VIP_L1 b ip_L1 DC 0\nL1 ip_L1 0 0.001':'L1 b 0 0.001'}\n.tran 0.00001 0.002 0 0.000001\n.end`;
    const result=solveLinearTransient(text,{...TIGHT,abstol:1e-14});
    assert.equal(result.converged,true,`${probed}: ${result.reason} at ${result.time.at(-1)}`);
    assert.equal(result.time.at(-1),0.002);
    for(let k=0;k<result.time.length;k++){
      const t=result.time[k],ramp=1e-4;
      const exact=t<=ramp?0.1*(t/ramp-1+Math.exp(-t/ramp)):0.1*(1-(1-Math.exp(-1))*Math.exp(-(t-ramp)/ramp));
      assert.ok(Math.abs(result.branchCurrents.L1[k]-exact)<1e-8,'inductor current matches affine-ramp solution');
      if(probed)assert.ok(Math.abs(result.branchCurrents.VIP_L1[k]-result.branchCurrents.L1[k])<1e-12);
    }
  }
});

test('RC step: adaptive trapezoidal matches 1-exp(-t/RC)',()=>{
  const r=solveLinearTransient(rc(`.tran ${tau} ${10*tau} UIC`),TIGHT);
  assert.ok(r.converged,r.reason);assert.equal(r.reason,'converged');
  assert.equal(r.time[0],0);assert.equal(r.time.at(-1),10*tau);
  assert.ok(maxErr(r,'out',t=>1-Math.exp(-t/tau))<=5e-7);
  assert.ok(maxErr(r,'in',()=>1)<=1e-12);
  assert.ok(r.stats.accepted>10&&r.stats.factorizations<r.stats.accepted);   // matrix reused when h repeats
  assert.deepEqual(r.nodes,['in','out']);assert.equal(r.initial,'uic');
});
test('order of accuracy on fixed steps: BE ~ O(h), trapezoidal ~ O(h^2)',()=>{
  const err=(method,k)=>{
    const r=solveLinearTransient(rc(`.tran ${tau/k} ${5*tau} UIC`),{method,fixedStep:true});
    assert.ok(r.converged);assert.equal(r.stats.rejected,0);
    return maxErr(r,'out',t=>1-Math.exp(-t/tau));
  };
  const be=[16,32,64,128].map(k=>err('be',k)),tr=[16,32,64,128].map(k=>err('trap',k));
  for(let i=1;i<4;i++){
    assert.ok(be[i-1]/be[i]>1.7&&be[i-1]/be[i]<2.3,`BE ratio ${be[i-1]/be[i]}`);
    assert.ok(tr[i-1]/tr[i]>3.4&&tr[i-1]/tr[i]<4.6,`trap ratio ${tr[i-1]/tr[i]}`);
  }
  assert.ok(tr[3]<be[3]/10);
});
test('RL step: i(t)=(V/R)(1-exp(-tR/L))',()=>{
  const R=10,L=1e-3,r=solveLinearTransient(`rl\nV1 in 0 DC 1\nR1 in n ${R}\nL1 n 0 ${L} IC=0\n.tran 1e-4 2e-3 UIC\n.end`,TIGHT);
  assert.ok(r.converged,r.reason);
  let e=0;r.time.forEach((t,i)=>{e=Math.max(e,Math.abs(r.branchCurrents.L1[i]-(1/R)*(1-Math.exp(-t*R/L))));});
  assert.ok(e<=1e-8,`err ${e}`);
  assert.ok(Math.abs(r.branchCurrents.V1.at(-1)+r.branchCurrents.L1.at(-1))<1e-9);   // source current = -iL (MNA sign)
});
test('underdamped series RLC step vs closed form',()=>{
  const R=10,L=1e-3,C=1e-6,a=R/(2*L),w=Math.sqrt(1/(L*C)-a*a);
  const r=solveLinearTransient(`rlc\nV1 in 0 DC 1\nR1 in a ${R}\nL1 a out ${L} IC=0\nC1 out 0 ${C} IC=0\n.tran 1e-5 1e-3 UIC\n.end`,TIGHT);
  assert.ok(r.converged,r.reason);
  const e=maxErr(r,'out',t=>1-Math.exp(-a*t)*(Math.cos(w*t)+a/w*Math.sin(w*t)));
  assert.ok(e<=2e-6,`err ${e}`);
  assert.ok(Math.max(...r.nodeVoltages.out)>1.5);   // actual overshoot present (underdamped)
});
test('LC tank: trapezoidal energy does not grow; frequency is correct',()=>{
  const L=1e-3,C=1e-6,w=1/Math.sqrt(L*C),T=2*Math.PI/w,h=T/200;
  const r=solveLinearTransient(`lc\nC1 a 0 ${C} IC=1\nL1 a 0 ${L} IC=0\n.tran ${h} ${20*T} UIC\n.end`,{method:'trap',fixedStep:true});
  assert.ok(r.converged);
  const E=r.time.map((t,i)=>0.5*C*r.nodeVoltages.a[i]**2+0.5*L*r.branchCurrents.L1[i]**2),E0=E[0];
  assert.ok(Math.max(...E)<=E0*(1+1e-12),'energy grew');
  assert.ok(E.at(-1)>=E0*(1-1e-3),'energy lost beyond the one backward-Euler start step');
  // after the start step, energy is conserved to rounding
  for(let i=2;i<E.length;i++)assert.ok(Math.abs(E[i]/E[1]-1)<1e-9);
  const be=solveLinearTransient(`lc\nC1 a 0 ${C} IC=1\nL1 a 0 ${L} IC=0\n.tran ${h} ${20*T} UIC\n.end`,{method:'be',fixedStep:true});
  assert.ok(0.5*C*be.nodeVoltages.a.at(-1)**2<0.5*C*0.5);   // BE damps strongly
});
test('RC driven by SIN: transient + steady state analytic',()=>{
  const f=1000,wt=2*Math.PI*f*tau,A=2,r=solveLinearTransient(`rc\nV1 in 0 SIN(0 ${A} ${f})\nR1 in out 1k\nC1 out 0 1u\n.tran 5e-5 5e-3\n.end`,TIGHT);
  assert.ok(r.converged,r.reason);assert.equal(r.initial,'dc-op');
  const ref=t=>A/(1+wt*wt)*(Math.sin(2*Math.PI*f*t)-wt*Math.cos(2*Math.PI*f*t))+A*wt/(1+wt*wt)*Math.exp(-t/tau);
  assert.ok(maxErr(r,'out',ref)<=2e-6);
  assert.ok(maxErr(r,'in',t=>A*Math.sin(2*Math.PI*f*t))<=1e-12);
});
test('PULSE: corners are landed on exactly and source node follows the waveform',()=>{
  const r=solveLinearTransient(`p\nV1 in 0 PULSE(0 1 0.25 0.125 0.125 0.5 2)\nR1 in out 1\nC1 out 0 0.1\n.tran 0.1 6\n.end`,{...TIGHT,reltol:1e-6});
  assert.ok(r.converged,r.reason);
  const expected=[];for(let k=0;k<3;k++)for(const o of [0.25,0.375,0.875,1])expected.push(k*2+o);
  assert.deepEqual(r.breakpoints,expected.filter(t=>t<=6));
  for(const b of r.breakpoints)assert.ok(r.time.includes(b),`missing ${b}`);
  assert.equal(r.stats.restarts,r.breakpoints.length);
  const w=parseTransientNetlist(`p\nV1 in 0 PULSE(0 1 0.25 0.125 0.125 0.5 2)\nR1 in out 1\n.tran 0.1 6\n`).sources[0].wave;
  r.time.forEach((t,i)=>assert.ok(Math.abs(r.nodeVoltages.in[i]-evalWaveform(w,t))<=1e-12));
  for(let i=1;i<r.time.length;i++)assert.ok(r.time[i]>r.time[i-1]);
});
test('PULSE default rules and waveform evaluation',()=>{
  const p=parseTransientNetlist('t\nV1 a 0 PULSE(0 5)\nR1 a 0 1\n.tran 1e-3 1\n').sources[0].wave;
  assert.deepEqual([p.td,p.tr,p.tf,p.pw,p.per],[0,1e-3,1e-3,1,1]);
  assert.equal(evalWaveform(p,0),0);assert.equal(evalWaveform(p,0.5e-3),2.5);assert.equal(evalWaveform(p,0.5),5);
  const z=parseTransientNetlist('t\nV1 a 0 PULSE(0 5 0 0 0 1 2)\nR1 a 0 1\n.tran 1e-3 4\n').sources[0].wave;
  assert.equal(z.tr,1e-3);   // zero edge time -> tstep
  const s={kind:'SIN',vo:1,va:2,freq:10,td:0.1,theta:0,phase:90};
  assert.equal(evalWaveform(s,0.05),1);assert.ok(Math.abs(evalWaveform(s,0.1+1e-12)-3)<1e-9);
  const d=parseTransientNetlist('t\nV1 a 0 SIN(1 2)\nR1 a 0 1\n.tran 1e-3 0.5\n');
  assert.equal(d.sources[0].wave.freq,1/0.5);
  assert.equal(parseTransientNetlist('t\nI1 a 0 DC 2 SIN(0 1 5)\nR1 a 0 1\n.tran 1e-3 1\n').sources[0].dc,2);
});
test('PWL source: exact corners, clamped ends',()=>{
  const r=solveLinearTransient('w\nV1 in 0 PWL(0 0, 1e-3 1, 2e-3 1, 3e-3 -1)\nR1 in out 1k\nC1 out 0 1n\n.tran 2.5e-4 5e-3\n.end',TIGHT);
  assert.ok(r.converged,r.reason);
  assert.deepEqual(r.breakpoints,[1e-3,2e-3,3e-3]);
  for(const b of r.breakpoints)assert.ok(r.time.includes(b));
  const w={kind:'PWL',t:[0,1e-3,2e-3,3e-3],v:[0,1,1,-1]};
  r.time.forEach((t,i)=>assert.ok(Math.abs(r.nodeVoltages.in[i]-evalWaveform(w,t))<=1e-12));
  assert.equal(evalWaveform(w,10),-1);assert.equal(evalWaveform(w,2.5e-3),0);
  const late=parseTransientNetlist('t\nV1 a 0 PWL(1 3 2 4)\nR1 a 0 1\n.tran 0.1 3\n').sources[0].wave;
  assert.equal(evalWaveform(late,0),3);   // held before the first point
});
test('UIC versus DC operating-point start',()=>{
  const net=ic=>`u\nV1 in 0 DC 5\nR1 in out 1k\nC1 out 0 1u ${ic}\n.tran 1e-4 5e-3`;
  const dc=solveLinearTransient(net('IC=0'));   // IC ignored without UIC
  assert.equal(dc.initial,'dc-op');assert.ok(dc.nodeVoltages.out.every(v=>Math.abs(v-5)<1e-9));
  const u0=solveLinearTransient(net('IC=0')+' UIC'),u2=solveLinearTransient(net('IC=2')+' UIC',TIGHT),u=solveLinearTransient(net('')+' UIC');
  assert.equal(u0.nodeVoltages.out[0],0);assert.ok(Math.abs(u2.nodeVoltages.out[0]-2)<1e-12);assert.equal(u.nodeVoltages.out[0],0);
  assert.ok(maxErr(u2,'out',t=>5-3*Math.exp(-t/tau))<1e-5);
  // DC start with an inductor (short) and a capacitor (open): R divider
  const d=solveLinearTransient('d\nV1 in 0 DC 6\nR1 in a 1k\nL1 a b 1m\nR2 b 0 2k\nC1 b 0 1n\n.tran 1e-6 1e-5');
  assert.ok(Math.abs(d.nodeVoltages.b[0]-4)<1e-9&&Math.abs(d.branchCurrents.L1[0]-2e-3)<1e-12);
});
test('RLC step against the independent core ode45 on the state-space form',()=>{
  const R=20,L=1e-3,C=1e-6,tf=5e-4;
  const r=solveLinearTransient(`rlc\nV1 in 0 DC 1\nR1 in a ${R}\nL1 a out ${L}\nC1 out 0 ${C}\n.tran 5e-6 ${tf} UIC\n.end`,TIGHT);
  const o=ode45((t,y)=>[(1-R*y[0]-y[1])/L,y[0]/C],[0,tf],[0,0],{RelTol:1e-11,AbsTol:1e-14});
  assert.ok(r.converged);
  // dense ode45 samples at the transient grid by cubic interpolation of a fine refinement
  const tt=linspace(0,tf,201);let k=0,e=0;
  for(const t of tt){
    const i=r.time.findIndex(x=>Math.abs(x-t)<1e-15);if(i<0)continue;
    while(k<o.t.length-2&&o.t[k+1]<t)k++;
    const f=(t-o.t[k])/(o.t[k+1]-o.t[k]),ref=o.y[k][1]+(o.y[k+1][1]-o.y[k][1])*f;
    e=Math.max(e,Math.abs(r.nodeVoltages.out[i]-ref));
  }
  assert.ok(e<5e-3);   // ode45 sample interpolation is linear here; tight check below at ode45 nodes
  let e2=0;for(let j=0;j<o.t.length;j++){const t=o.t[j],i=r.time.findIndex(x=>Math.abs(x-t)<1e-15);if(i>=0)e2=Math.max(e2,Math.abs(r.nodeVoltages.out[i]-o.y[j][1]));}
  assert.ok(e2<2e-6,`coincident points ${e2}`);
  assert.ok(Math.abs(r.branchCurrents.L1.at(-1)-o.y.at(-1)[0])<1e-5);
});
test('tstart/tmax and hmax limit the output and the step',()=>{
  const r=solveLinearTransient(rc('.tran 1e-4 5e-3 2e-3 2e-4 UIC'));
  assert.ok(r.converged);assert.ok(Math.abs(r.time[0]-2e-3)<1e-15);assert.equal(r.time.at(-1),5e-3);
  for(let i=1;i<r.time.length;i++)assert.ok(r.time[i]-r.time[i-1]<=2e-4*(1+1e-9));
  assert.ok(maxErr(r,'out',t=>1-Math.exp(-t/tau))<2e-4);
});
test('parser: continuation, comments, micro sign, backward compatibility',()=>{
  const p=parseTransientNetlist('t\nV1 a 0 PULSE(0 1 0\n+ 1u 1u 1m 2m) ; trailing\nR1 a b 1k\nC1 b 0 1µ\n+ IC=0.5\n.tran 1u 1m UIC ; c\n.end');
  assert.equal(p.tran.uic,true);assert.equal(p.ics.C1.value,0.5);
  assert.equal(p.sources[0].wave.per,2e-3);
  assert.doesNotThrow(()=>parseLinearNetlist(p.linearText));
  assert.throws(()=>parseLinearNetlist('t\nV1 a 0 PULSE(0 1)\nR1 a 0 1'),e=>e.lineNumber===2);
  assert.throws(()=>parseLinearNetlist('t\nR1 a 0 1\n.tran 1 2'),e=>e.lineNumber===3);
  assert.throws(()=>solveLinearDC('t\nV1 a 0 DC 1\nC1 a 0 1 IC=1'),e=>e.lineNumber===3);
  assert.equal(solveLinearDC('t\nV1 a 0 DC 1\nR1 a 0 2').nodes[1].voltage,1);
  const o=solveLinearTransient('t\nV1 a 0 DC 1\nR1 a b 1\nC1 b 0 1\n.end',{tran:{tstep:0.1,tstop:1}});   // programmatic .tran
  assert.ok(o.converged&&o.time.at(-1)===1);
});
test('invalid cards fail explicitly with line numbers',()=>{
  const base=(card,extra='')=>`t\nV1 a 0 DC 1\nR1 a b 1k\nC1 b 0 1u\n${card}\n${extra}`;
  const bad=[
    ['.tran',5],['.tran 1u',5],['.tran 1u 0',5],['.tran -1u 1m',5],['.tran 1u 1m 2m',5],['.tran 1u 1m x',5],['.tran 1u 1m 0 1 2 3',5],['.tran 1u 1m -1',5],['.tran 1u 1m 0 -1',5],
  ];
  for(const [card,line] of bad)assert.throws(()=>solveLinearTransient(base(card)),e=>e.lineNumber===line&&/PARSE_ERROR|NETLIST/.test(e.code),card);
  assert.throws(()=>solveLinearTransient(base('.tran 1u 1m','.tran 1u 2m')),e=>e.lineNumber===6&&/Duplicate/.test(e.message));
  assert.throws(()=>solveLinearTransient(base('.op')),e=>/Missing \.tran/.test(e.message));
  assert.throws(()=>solveLinearTransient('t\nV1 a 0 DC 1\nR1 a 0 1\n.end\n.tran 1 2'),e=>e.lineNumber===5);
  const src=(s,line=2)=>assert.throws(()=>parseTransientNetlist(`t\n${s}\nR1 a 0 1\n.tran 1u 1m`),e=>e.lineNumber===line,s);
  for(const s of ['V1 a 0 PULSE(0)','V1 a 0 PULSE(0 1 0 0 0 0 0 0)','V1 a 0 PULSE(0 1 -1 0 0 0 1)','V1 a 0 PULSE(0 1 0 1m 1m 1m 2m)','V1 a 0 PULSE(0 1 0 0 0 1 -1)',
    'V1 a 0 SIN(0)','V1 a 0 SIN(0 1 -5)','V1 a 0 SIN(0 1 5 -1)','V1 a 0 SIN(0 1 5 0 -1)','V1 a 0 PWL(0 1 2)','V1 a 0 PWL(0 1 0 2)','V1 a 0 PWL(1 1 0.5 2)','V1 a 0 PWL(-1 1)',
    'V1 a 0 PULSE 0 1','V1 a 0 PULSE(0 x)','V1 a 0 AC 1 SIN(0 1 5)','V1 a 0 SIN(0 1 5) PULSE(0 1)','C2 a 0 1u IC=x','C2 a 0 1u IC=1 IC=2','C2 a 0 1u TC=1','R2 a 0 1 IC=1','C2 a 0 1u 5'])src(s);
  assert.throws(()=>parseTransientNetlist('t\nR1 a 0 1\nD1 a 0 d\n.tran 1u 1m'),e=>e.lineNumber===3);
  assert.throws(()=>solveLinearTransient(base('.tran 1u 1m'),{method:'rk4'}),RangeError);
  assert.throws(()=>solveLinearTransient(base('.tran 1u 1m'),{reltol:0}),RangeError);
});
test('maxSteps guard returns converged:false with a reason and partial data',()=>{
  const r=solveLinearTransient(rc(`.tran ${tau/100} ${10*tau} UIC`),{maxSteps:20});
  assert.equal(r.converged,false);assert.equal(r.reason,'max-steps');
  assert.ok(r.time.length>1&&r.time.length<=21&&r.time.at(-1)<10*tau);
  const many=solveLinearTransient('t\nV1 a 0 PULSE(0 1 0 1n 1n 1n 4n)\nR1 a 0 1\n.tran 1u 1m',{maxSteps:1000});
  assert.equal(many.converged,false);assert.equal(many.reason,'max-steps');   // too many breakpoints
  const tiny=solveLinearTransient(rc('.tran 1m 1 UIC'),{maxSteps:50});
  assert.equal(tiny.reason,'max-steps');
});
test('structurally singular circuits throw explicit errors',()=>{
  assert.throws(()=>solveLinearTransient('t\nV1 a 0 DC 1\nV2 a 0 DC 2\nC1 a 0 1u\n.tran 1u 1m UIC'),e=>e.code==='SINGULAR_MATRIX');
  assert.throws(()=>solveLinearTransient('t\nV1 a 0 DC 1\nC1 a b 1u\nC2 b 0 1u\n.tran 1u 1m'),e=>e.code==='SINGULAR_MATRIX');   // no DC path for b without UIC
});
test('stiff 100-section RC ladder pulse completes and settles',()=>{
  let net='ladder\nV1 n0 0 PULSE(0 1 0 1u 1u 1 2)\n';
  for(let i=1;i<=100;i++)net+=`R${i} n${i-1} n${i} 1k\nC${i} n${i} 0 1n\n`;
  const r=solveLinearTransient(net+'.tran 1e-3 5e-2');
  assert.ok(r.converged,r.reason);assert.ok(Math.abs(r.nodeVoltages.n100.at(-1)-1)<1e-3);
  assert.ok(r.nodeVoltages.n100.every(v=>v>-1e-3&&v<1.05));
});
