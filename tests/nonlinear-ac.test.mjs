import test from 'node:test';
import assert from 'node:assert/strict';
import {solveSmallSignalAC,linearizeNetlist} from '../assets/js/circuits/nonlinear-ac.js';
import {depletion,validateJunctionCap} from '../assets/js/circuits/device-charge.js';
import {parseNetlist} from '../assets/js/circuits/nonlinear-netlist.js';

const rel=(a,b)=>Math.abs(a-b)/Math.max(Math.abs(b),1e-30);
const OP={reltol:1e-12,vntol:1e-12,abstol:1e-18,gmin:0};
const Vt=0.025852;
const at=(r,node,k=0)=>({mag:r.magnitude[node][k],ph:r.phaseDeg[node][k],re:r.phasors[node].re[k],im:r.phasors[node].im[k]});

test('behavioral E/G AC: linearised at the operating point (details and refusals in tests/behavioral-ac.test.mjs)',()=>{
  const text='behavioral ac\nV1 in 0 DC 1 AC 1\nR1 out 0 1k\nG1 out 0 VALUE={1m*V(in)}\n.ac lin 1 1k 1k\n.end';
  const r=solveSmallSignalAC(text);
  assert.ok(Math.abs(r.phasors.out.re[0]+1)<1e-12&&r.phasors.out.im[0]===0);   // 1 mA/V from out to 0 through 1 kΩ: v(out) = -1
  assert.ok(linearizeNetlist(text).text.includes('G__ss_G1_b0 out 0 in 0 0.001'));
});

test('depletion charge: capacitance continuity at the knee, q is the integral of c, zero bias values',()=>{
  const j={cj0:2e-12,vj:0.8,m:0.4};
  assert.deepEqual([depletion(0,j).q,depletion(0,j).c],[0,2e-12]);
  const knee=0.5*0.8,a=depletion(knee-1e-9,j),b=depletion(knee+1e-9,j);
  assert.ok(rel(a.c,b.c)<1e-7&&rel(a.q,b.q)<1e-7);
  for(const v of [-5,-1,0.2,0.39,0.41,0.7,1.5]){const h=1e-6,num=(depletion(v+h,j).q-depletion(v-h,j).q)/(2*h);assert.ok(rel(num,depletion(v,j).c)<1e-6,`c=dq/dv @${v}`);}
  assert.deepEqual(depletion(0.3,{cj0:0}),{q:0,c:0});
  assert.throws(()=>validateJunctionCap({cj0:-1}),RangeError);assert.throws(()=>validateJunctionCap({vj:0}),RangeError);assert.throws(()=>validateJunctionCap({m:1}),RangeError);
  const fc=0.3,vj=0.8,k=fc*vj,left=depletion(k-1e-9,{...j,fc}),right=depletion(k+1e-9,{...j,fc});
  assert.ok(rel(left.c,right.c)<1e-7&&rel(left.q,right.q)<1e-7);
  const custom={...j,fc};for(const v of [-1,0.1,k-0.02,k+0.02,0.7]){const h=1e-7,num=(depletion(v+h,custom).q-depletion(v-h,custom).q)/(2*h);assert.ok(rel(num,depletion(v,custom).c)<1e-6,`custom FC dQ/dV @${v}`);}
});

test('MOSFET common source: AC gain = -gm/(gds + 1/RD) from the analytic saturation bias, phase 180 degrees',()=>{
  const beta=1e-3,lam=0.02,vov=1,rd=4e3,vdd=5;
  // Id = beta/2 vov^2 (1 + lam vds), vds = vdd - rd Id  ->  linear in Id
  const id=(beta/2*vov*vov*(1+lam*vdd))/(1+beta/2*vov*vov*lam*rd),vds=vdd-rd*id;
  const gm=beta*vov*(1+lam*vds),gds=beta/2*vov*vov*lam;
  const r=solveSmallSignalAC(`cs\nV1 vdd 0 DC ${vdd}\nV2 g 0 DC 2 AC 1\nR1 vdd d ${rd}\nM1 d g 0 0 mn W=20u L=2u\n.model mn NMOS(VTO=1 KP=100u LAMBDA=${lam})\n.ac dec 2 1 100\n.end`,{op:OP});
  const want=gm/(gds+1/rd),y=at(r,'d');
  assert.ok(rel(y.mag,want)<1e-6,`${y.mag} vs ${want}`);
  assert.ok(Math.abs(Math.abs(y.ph)-180)<1e-6);
  assert.ok(rel(r.smallSignal[0].gm,gm)<1e-6&&rel(r.smallSignal[0].gds,gds)<1e-6);
  assert.ok(Math.abs(r.operatingPoint.nodeVoltages.d-(vdd-rd*id))<1e-9);
});
test('MOSFET model RS/RD AC stamp matches explicit resistors around the intrinsic device',()=>{
  const model=`NMOS(VTO=1 KP=1m LAMBDA=0.02 CGS=2p CGD=1p`;
  const internal=`mos_rs\nVDD vdd 0 DC 5\nVG g 0 DC 2 AC 1\nRLOAD vdd d 1k\nM1 d g 0 0 mn\n.model mn ${model} RS=10 RD=20)\n.ac dec 3 1k 100k\n.end`;
  const external=`mos_rs\nVDD vdd 0 DC 5\nVG g 0 DC 2 AC 1\nRLOAD vdd d 1k\nRDS d di 20\nRSS si 0 10\nM1 di g si 0 mn\n.model mn ${model})\n.ac dec 3 1k 100k\n.end`;
  const a=solveSmallSignalAC(internal,{frequencies:[1e3,1e4,1e5]}),b=solveSmallSignalAC(external,{frequencies:[1e3,1e4,1e5]});
  for(let i=0;i<3;i++)assert.ok(rel(a.magnitude.d[i],b.magnitude.d[i])<1e-8,`f index ${i}`);
});
test('MOSFET with a source resistance and CGS: single pole at 1/(2 pi Rs Cgs) (-3 dB)',()=>{
  const rs=10e3,cgs=2e-12,fc=1/(2*Math.PI*rs*cgs);
  const r=solveSmallSignalAC(`pole\nV1 vdd 0 DC 5\nVs in 0 DC 0 AC 1\nRS in g ${rs}\nVb gb 0 DC 2\nRB gb g 1G\nR1 vdd d 4k\nM1 d g 0 0 mn W=20u L=2u\n.model mn NMOS(VTO=1 KP=100u CGS=${cgs})\n.ac lin 1 ${fc} ${fc}\n.end`,{op:OP,sweep:{sweep:'lin',points:1,fstart:1,fstop:1}});
  const lo=at(r,'d',0).mag,r2=solveSmallSignalAC(`pole\nV1 vdd 0 DC 5\nVs in 0 DC 0 AC 1\nRS in g ${rs}\nVb gb 0 DC 2\nRB gb g 1G\nR1 vdd d 4k\nM1 d g 0 0 mn W=20u L=2u\n.model mn NMOS(VTO=1 KP=100u CGS=${cgs})\n.end`,{op:OP,frequencies:[fc]});
  assert.ok(rel(at(r2,'d').mag,lo/Math.SQRT2)<1e-3,`${at(r2,'d').mag} vs ${lo/Math.SQRT2}`);
});

test('BJT common emitter: gain = -gm RC (RB||rpi)/(RS + RB||rpi) with gm = Ic/Vt',()=>{
  const vcc=10,rb=930e3,rc=2e3,rs=1e3;
  const text=`ce\nV1 vcc 0 DC ${vcc}\nVin in 0 DC 0 AC 1\nC1 in x 1\nRS x b ${rs}\nRB vcc b ${rb}\nRC vcc c ${rc}\nQ1 c b 0 qn\n.model qn NPN(IS=1e-14 BF=100 BR=2)\n.ac dec 1 1k 10k\n.end`;
  const r=solveSmallSignalAC(text,{op:OP});
  const q=r.operatingPoint.bjts[0],gm=q.ic/Vt,rpi=100/gm,rin=1/(1/rb+1/rpi);
  const want=gm*rc*rin/(rs+rin),y=at(r,'c');
  assert.ok(rel(y.mag,want)<2e-3,`${y.mag} vs ${want}`);
  assert.ok(Math.abs(Math.abs(y.ph)-180)<0.2);
  assert.ok(rel(r.smallSignal[0].gm,gm)<1e-3);
});
test('BJT with CJE and transit time TF: input capacitance Cpi = CJE(vbe) + TF gm lowers the gain at high frequency',()=>{
  const base=(extra)=>`ce\nV1 vcc 0 DC 10\nVin in 0 DC 0 AC 1\nC1 in x 1\nRS x b 1k\nRB vcc b 930k\nRC vcc c 2k\nQ1 c b 0 qn\n.model qn NPN(IS=1e-14 BF=100${extra})\n.ac dec 1 1k 10k\n.end`;
  const a=solveSmallSignalAC(base(''),{op:OP,frequencies:[1e3,1e8]}),b=solveSmallSignalAC(base(' TF=1n CJE=2p'),{op:OP,frequencies:[1e3,1e8]});
  assert.ok(rel(a.magnitude.c[0],b.magnitude.c[0])<1e-3,'low frequency unchanged');
  assert.ok(b.magnitude.c[1]<0.5*a.magnitude.c[1],'capacitances reduce the high-frequency gain');
  const s=b.smallSignal[0],dep=depletion(b.operatingPoint.bjts[0].vbe,{cj0:2e-12,vj:0.75,m:0.33}).c;
  assert.ok(rel(s.cbe,dep+1e-9*s.gm)<1e-6,`cbe ${s.cbe}`);
});
test('diode: small-signal resistance rd = n Vt / Id divides the source; TT adds a diffusion capacitance',()=>{
  const text=(tt)=>`d\nV1 a 0 DC 5 AC 1\nR1 a b 4.3k\nD1 b 0 dm\n.model dm D(IS=1e-14 TT=${tt})\n.ac dec 1 1k 10k\n.end`;
  const r=solveSmallSignalAC(text(0),{op:OP,frequencies:[1e3]}),d=r.operatingPoint.diodes[0],rd=Vt/d.i;
  assert.ok(rel(at(r,'b').mag,rd/(4.3e3+rd))<1e-6,`${at(r,'b').mag} vs ${rd/(4.3e3+rd)}`);
  assert.ok(rel(r.smallSignal[0].g,1/rd)<1e-6);
  const r2=solveSmallSignalAC(text('1u'),{op:OP,frequencies:[1e3,1e9]}),s=r2.smallSignal[0];
  assert.ok(s.c>0&&rel(s.c,1e-6*s.g)<1e-3,'diffusion capacitance = TT g');
  assert.ok(r2.magnitude.b[1]<r2.magnitude.b[0]);
  // single pole of the RC formed by R1 || rd and C: |H| = |H0| / sqrt(1 + (f/fc)^2), fc = 1/(2 pi (R1||rd) C)
  const fc=1/(2*Math.PI*(1/(1/4.3e3+s.g))*s.c),r3=solveSmallSignalAC(text('1u'),{op:OP,frequencies:[1e3,fc]});
  assert.ok(rel(r3.magnitude.b[1],r3.magnitude.b[0]/Math.SQRT2)<2e-3,`${r3.magnitude.b[1]}`);
});
test('diode RS AC stamp matches an explicit terminal series resistor while charge stays at the junction',()=>{
  const rs=17,source=(model,external)=>`d_rs\nV1 src 0 DC 0.8 AC 1\nRdrive src a 1k\n${external?`Rint a junction ${rs}`:''}\nD1 ${external?'junction':'a'} 0 dm\n.model dm D(IS=1e-14 CJO=2p VJ=0.8 FC=0.3 TT=0.4n RS=${model})\n.ac dec 1 1k 1k\n.end`;
  const internal=solveSmallSignalAC(source(rs,false),{op:OP,frequencies:[1e3]}),external=solveSmallSignalAC(source(0,true),{op:OP,frequencies:[1e3]});
  assert.ok(rel(internal.magnitude.a[0],external.magnitude.a[0])<1e-8);
  assert.ok(rel(internal.smallSignal[0].g,external.smallSignal[0].g)<1e-8);
  assert.ok(rel(internal.smallSignal[0].c,external.smallSignal[0].c)<1e-8);
  assert.ok(Math.abs(internal.operatingPoint.diodes[0].v-external.operatingPoint.diodes[0].v)<1e-10);
});
test('op-amp (VCVS) with feedback and a nonlinear stage in the same netlist; linear circuits take the unchanged path',()=>{
  const r=solveSmallSignalAC(`amp\nVin in 0 DC 0 AC 1\nE1 out 0 p n 1e6\nR1 in n 1k\nR2 n out 9k\nVp p 0 DC 0\n.ac dec 1 10 100\n.end`);
  assert.ok(Math.abs(r.magnitude.out[0]-9)<1e-3,String(r.magnitude.out[0])); // closed-loop gain -R2/R1 = -9, |.| = 9
  assert.equal(r.operatingPoint,undefined);
  assert.equal(linearizeNetlist('lin\nV1 a 0 1\nR1 a 0 1k\n.end'),null);
});
test('errors: non-converged operating point, no AC source, parse',()=>{
  assert.throws(()=>solveSmallSignalAC('x\nV1 a 0 DC 1\nD1 a b dm\nR1 b 0 1k\n.model dm D(IS=1e-14)\n.ac dec 1 1 10\n.end'),e=>e.code==='AC_NO_SOURCE');
  assert.throws(()=>parseNetlist('x\nV1 a 0 1\nD1 a 0 dm\n.model dm D(CJO=-1p)\n.end'),e=>e.code==='PARSE_ERROR');
  assert.throws(()=>parseNetlist('x\nV1 a 0 1\nD1 a 0 dm\n.model dm D(M=1)\n.end'),e=>e.code==='PARSE_ERROR');
  assert.throws(()=>parseNetlist('x\nV1 a 0 1\nR1 a b 1\nM1 b a 0 0 mn\n.model mn NMOS(CGS=-1p)\n.end'),e=>e.code==='PARSE_ERROR');
});
