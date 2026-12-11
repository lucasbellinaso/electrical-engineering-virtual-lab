import test from 'node:test';
import assert from 'node:assert/strict';
import {solveNonlinearTransient} from '../assets/js/circuits/nonlinear-transient.js';
import {solveSmallSignalAC} from '../assets/js/circuits/nonlinear-ac.js';
import {solveLinearTransient} from '../assets/js/circuits/linear-transient.js';

const rel=(a,b)=>Math.abs(a-b)/Math.max(Math.abs(b),1e-30);
const sample=(r,node,t)=>{ // linear interpolation of a node voltage at time t
  const T=r.time,V=r.nodeVoltages[node];let lo=0,hi=T.length-1;while(hi-lo>1){const m=(lo+hi)>>1;if(T[m]<=t)lo=m;else hi=m;}
  return V[lo]+(V[hi]-V[lo])*(t-T[lo])/(T[hi]-T[lo]);
};

test('diode + RC: after the source steps to 0 the reverse-biased diode lets the capacitor decay as exp(-t/RC)',()=>{
  const R=1e3,Cc=1e-6,t0=1e-3+1e-6;
  const r=solveNonlinearTransient(`dec\nV1 in 0 PULSE(5 0 1m 1u 1u 1 2)\nD1 in out dm\nR1 out 0 ${R}\nC1 out 0 ${Cc}\n.model dm D(IS=1e-14)\n.tran 5u 5m\n.end`,{reltol:1e-4,hmax:20e-6});
  assert.ok(r.converged,r.reason);
  const v0=sample(r,'out',t0),vA=sample(r,'out',3e-3),vB=sample(r,'out',4e-3);
  assert.ok(v0>4&&v0<4.6,`initial ${v0}`);
  assert.ok(rel(vA,v0*Math.exp(-(3e-3-t0)/(R*Cc)))<2e-3,`${vA} vs ${v0*Math.exp(-(3e-3-t0)/(R*Cc))}`);
  assert.ok(rel(vB,vA*Math.exp(-1e-3/(R*Cc)))<3e-3);
  assert.equal(r.initial,'dc-op');
});
test('LTspice VP metadata is accepted for DC and rejected where soft recovery physics is not implemented',()=>{
  const deck=`vp\nV1 in 0 PULSE(0 1 1u 10n 10n 2u 4u)\nR1 in out 1k\nD1 out 0 dm\n.model dm D(IS=1e-14 TT=5n VP=.5 VPK=30 IAVE=.1 MFG=Diotec TYPE=Schottky)\n.tran 20n 4u\n.end`;
  assert.throws(()=>solveNonlinearTransient(deck),e=>e.code==='NETLIST_UNSUPPORTED'&&/soft reverse recovery/.test(e.message));
  assert.throws(()=>solveSmallSignalAC(deck.replace('PULSE(0 1 1u 10n 10n 2u 4u)','1').replace('.tran 20n 4u','.ac dec 5 1k 10Meg')),e=>e.code==='NETLIST_UNSUPPORTED'&&/soft reverse recovery/.test(e.message));
});

test('behavioral G transient source integrates through the capacitor history',()=>{
  const r=solveNonlinearTransient(`behavioral G transient
V1 ctrl 0 PULSE(0 1 0.1u 1n 1n 10u 20u)
G1 out 0 VALUE={1m*V(ctrl)}
R1 out 0 1k
C1 out 0 1n
.tran 10n 5u
.end`,{fixedStep:true,hmax:10e-9,reltol:1e-5});
  assert.ok(r.converged,r.reason);
  assert.ok(Math.abs(r.nodeVoltages.out.at(-1)+1)<0.03,`final ${r.nodeVoltages.out.at(-1)}`);
});
test('half-wave rectifier: peak = Vp - Vd (Vd from the diode equation), time vector and stats are sane',()=>{
  const r=solveNonlinearTransient('rect\nV1 in 0 SIN(0 5 1k)\nD1 in out dm\nR1 out 0 10k\nC1 out 0 10u\n.model dm D(IS=1e-14)\n.tran 10u 5m\n.end');
  assert.ok(r.converged);
  const peak=Math.max(...r.nodeVoltages.out.slice(r.time.findIndex(t=>t>4e-3)));
  assert.ok(peak>4.2&&peak<4.4,`${peak}`);   // 5 V - ~0.65 V at ~0.5 mA
  assert.ok(r.time.every((t,i)=>i===0||t>r.time[i-1])&&Math.abs(r.time.at(-1)-5e-3)<1e-12);
  assert.ok(r.stats.newtonIterations>=r.stats.accepted);
});
test('diode RS transient equals an explicit resistor for both integration methods',()=>{
  const model=(rs,explicit)=>`rs_tran\nV1 src 0 PULSE(0 1 100n 10n 10n 500n 1u)\nRdrive src anode 100\n${explicit?'Rseries anode junction 17':''}\nD1 ${explicit?'junction':'anode'} 0 dm\nC1 0 out 100p\nRload anode out 1k\n.model dm D(IS=1e-14 RS=${rs} CJO=20p VJ=0.8 FC=0.25 TT=0.5n)\n.tran 2n 2u uic\n.end`;
  for(const method of ['trap','be']){
    const internal=solveNonlinearTransient(model(17,false),{method,hmax:5e-9}),external=solveNonlinearTransient(model(0,true),{method,hmax:5e-9});
    assert.ok(internal.converged&&external.converged,`${method}: ${internal.reason}/${external.reason}`);
    // The intrinsic junction node is outside the truncation-error test and the explicit one is not, so the two runs take
    // slightly different steps: the first-order BE results differ by its truncation error (8 µV on 0.44 V here).
    const tol=method==='trap'?1e-6:2e-5;
    for(const t of [0.2e-6,0.5e-6,1e-6,1.8e-6])assert.ok(Math.abs(sample(internal,'out',t)-sample(external,'out',t))<tol,`${method} at ${t}`);
  }
});
test('diode RS of tens of mΩ: the step control ignores the ps junction node, and the result matches an explicit resistor',()=>{
  // Bridge rectifier on a floating 600 Hz source (rectifier diodes: RS 40 mΩ, CJO 30 pF, so RS·CJ = 1.2 ps). The intrinsic
  // junction node is left out of the truncation-error test; an explicit series resistor makes it an ordinary node that is.
  const deck=explicit=>{const d=(n,a,k)=>explicit?`R${n} ${a} j${n} 0.04\nD${n} j${n} ${k} db`:`D${n} ${a} ${k} db`;
    return `bridge\nV1 p n SIN(0 167 600)\nRcm n 0 100Meg\n${d(5,'p','r')}\n${d(6,'0','n')}\n${d(7,'0','p')}\n${d(8,'n','r')}\nC1 r 0 10u\nRl r 0 2k\n.model db D(IS=90p N=1.4 CJO=30p TT=5u RS=${explicit?0:0.04})\n.tran 20u 20m\n.end`;};
  const internal=solveNonlinearTransient(deck(false)),explicit=solveNonlinearTransient(deck(true));
  assert.ok(internal.converged&&explicit.converged,`${internal.reason}/${explicit.reason}`);
  assert.ok(internal.stats.accepted*10<explicit.stats.accepted,`${internal.stats.accepted} steps vs ${explicit.stats.accepted}`);
  for(const t of [0.4e-3,2e-3,5.1e-3,12.3e-3,19.9e-3])assert.ok(Math.abs(sample(internal,'r',t)-sample(explicit,'r',t))<0.05,`at ${t}: ${sample(internal,'r',t)} vs ${sample(explicit,'r',t)}`);
});

test('MOSFET gate: the gate only sees CGS, so a step through RS charges it as Vf (1 - exp(-t/(RS CGS)))',()=>{
  const rs=10e3,cgs=10e-12,tau=rs*cgs;
  const r=solveNonlinearTransient(`g\nV1 vdd 0 DC 5\nVin in 0 PULSE(0 2 0 1p 1p 1 2)\nRS in g ${rs}\nRD vdd d 4k\nM1 d g 0 0 mn W=20u L=2u\n.model mn NMOS(VTO=1 KP=100u CGS=${cgs})\n.tran 1n 1u uic\n.end`,{reltol:1e-5,hmax:2e-9});
  assert.ok(r.converged,r.reason);
  for(const t of [0.5*tau,tau,2*tau,4*tau])assert.ok(Math.abs(sample(r,'g',t)-2*(1-Math.exp(-t/tau)))<4e-3,`t=${t}: ${sample(r,'g',t)} vs ${2*(1-Math.exp(-t/tau))}`);
});
test('MOSFET model RS/RD transient matches explicit resistors around the intrinsic device',()=>{
  const net=(series)=>`mos_series\nVDD vdd 0 DC 5\nVG g 0 PULSE(0 2 20n 2n 2n 100n 250n)\nRLOAD vdd d 1k\nCLOAD d 0 20p\n${series?'RDS d di 20\nRSS si 0 10\nM1 di g si 0 mn':'M1 d g 0 0 mn'}\n.model mn NMOS(VTO=1 KP=1m LAMBDA=0.02 CGS=2p CGD=1p${series?'':' RS=10 RD=20'})\n.tran 1n 300n uic\n.end`;
  const a=solveNonlinearTransient(net(false),{hmax:2e-9}),b=solveNonlinearTransient(net(true),{hmax:2e-9});
  assert.ok(a.converged&&b.converged,`${a.reason}/${b.reason}`);
  for(const t of [40e-9,80e-9,150e-9,280e-9])assert.ok(Math.abs(sample(a,'d',t)-sample(b,'d',t))<1e-7,`at ${t}`);
});
test('MOSFET common-source step response: the drain follows the gate through the square law (before/after op points)',()=>{
  const r=solveNonlinearTransient('cs\nV1 vdd 0 DC 5\nVin g 0 PULSE(0 3 10n 1n 1n 1 2)\nRD vdd d 2k\nM1 d g 0 0 mn W=20u L=2u\n.model mn NMOS(VTO=1 KP=100u CGS=1f CGD=1f)\n.tran 1n 200n\n.end');
  assert.ok(r.converged,r.reason);
  assert.ok(Math.abs(sample(r,'d',5e-9)-5)<1e-6,'off before the edge');
  // final state: triode solution of 1m (2 vov vds - vds^2)/2 ... vov = 2: id = 1m (2 v - v^2/2), (5 - v)/2k = id -> v^2 - 6 v + 5 ... solved numerically below
  let lo=0,hi=5;for(let i=0;i<100;i++){const v=(lo+hi)/2;((5-v)/2e3>1e-3*(2*v-v*v/2))?lo=v:hi=v;}
  assert.ok(Math.abs(r.nodeVoltages.d.at(-1)-(lo+hi)/2)<1e-4,`${r.nodeVoltages.d.at(-1)} vs ${(lo+hi)/2}`);
});
test('constant sources keep the DC operating point (BJT, MOSFET and diode with all capacitances, trap and be)',()=>{
  const net=`hold\nV1 vcc 0 DC 10\nRB vcc b 930k\nRC vcc c 2k\nQ1 c b 0 qn\nR2 vcc d 5k\nM1 d g 0 0 mn W=20u L=2u\nVg g 0 DC 2\nR3 vcc a 3k\nD1 a 0 dm\n.model qn NPN(IS=1e-14 BF=100 CJE=2p CJC=1p TF=0.2n TR=5n)\n.model mn NMOS(VTO=1 KP=100u LAMBDA=0.02 CGS=3f CGD=1f)\n.model dm D(IS=1e-14 CJO=1p TT=1n)\n.tran 1u 50u\n.end`;
  for(const method of ['trap','be']){
    const r=solveNonlinearTransient(net,{method});
    assert.ok(r.converged,r.reason);
    for(const n of ['b','c','d','a'])assert.ok(Math.abs(r.nodeVoltages[n].at(-1)-r.nodeVoltages[n][0])<1e-7,`${method} ${n}`);
  }
});

/** peak-to-peak amplitude of a node over the last `cycles` periods of a steady sine */
function steadyAmplitude(r,node,f,cycles=2){
  const T=1/f,t1=r.time.at(-1),t0=t1-cycles*T;let lo=Infinity,hi=-Infinity;
  for(let k=0;k<=400;k++){const v=sample(r,node,t0+(t1-t0)*k/400);lo=Math.min(lo,v);hi=Math.max(hi,v);}
  return (hi-lo)/2;
}
test('cross-check: small-signal AC magnitude equals the steady transient amplitude (MOSFET, BJT with capacitances)',()=>{
  const cases=[
    {name:'mos',f:20e6,net:(src)=>`mos\nV1 vdd 0 DC 5\nVin in 0 ${src}\nVb gb 0 DC 2\nC1 in x 1\nRS x g 2k\nRG gb g 1G\nRD vdd d 4k\nM1 d g 0 0 mn W=20u L=2u\n.model mn NMOS(VTO=1 KP=100u LAMBDA=0.02 CGS=0.5p CGD=0.1p)\n`,out:'d'},
    {name:'bjt',f:5e6,net:(src)=>`bjt\nV1 vcc 0 DC 10\nVin in 0 ${src}\nC1 in x 1\nRS x b 1k\nRB vcc b 930k\nRC vcc c 2k\nQ1 c b 0 qn\n.model qn NPN(IS=1e-14 BF=100 BR=2 CJE=2p CJC=1p TF=0.1n)\n`,out:'c'}
  ];
  for(const c of cases){
    const A=1e-3,ac=solveSmallSignalAC(c.net('DC 0 AC 1')+`.ac lin 1 ${c.f} ${c.f}\n.end`,{frequencies:[c.f]});
    const T=1/c.f,cycles=60,tr=solveNonlinearTransient(c.net(`SIN(0 ${A} ${c.f})`)+`.tran ${T/50} ${cycles*T}\n.end`,{reltol:1e-5,vntol:1e-10,hmax:T/60});
    assert.ok(tr.converged,`${c.name} ${tr.reason}`);
    const amp=steadyAmplitude(tr,c.out,c.f,3),want=A*ac.magnitude[c.out][0];
    assert.ok(rel(amp,want)<0.03,`${c.name}: transient ${amp} vs ac ${want}`);
  }
});

test('linear circuits take the unchanged linear path; errors are explicit',()=>{
  const net='rc\nV1 in 0 PULSE(0 1 0 1u 1u 1 2)\nR1 in out 1k\nC1 out 0 1u\n.tran 10u 3m\n.end';
  const a=solveNonlinearTransient(net),b=solveLinearTransient(net);
  assert.deepEqual(Array.from(a.nodeVoltages.out),Array.from(b.nodeVoltages.out));
  assert.throws(()=>solveNonlinearTransient('x\nV1 a 0 DC 1\nD1 a b dm\nR1 b 0 1k\n.model dm D(IS=1e-14)\n.end'),e=>/tran/i.test(e.message));
  assert.throws(()=>solveNonlinearTransient('x\nV1 a 0 DC 1\nR1 a b 1k\n.tran 1u 1m\n.end',{maxNewton:1}),RangeError);
  assert.throws(()=>solveNonlinearTransient(42),TypeError);
});

test('CMOS inverter with load capacitance: output swings rail to rail, monotonic fall after the input edge, delay > 0',()=>{
  const net='inv\nV1 vdd 0 DC 3\nVin in 0 PULSE(0 3 2n 0.2n 0.2n 1 2)\nMp out in vdd vdd mp W=40u L=2u\nMn out in 0 0 mn W=20u L=2u\nCL out 0 100f\n.model mn NMOS(VTO=0.7 KP=100u CGS=2f CGD=1f)\n.model mp PMOS(VTO=-0.7 KP=50u CGS=4f CGD=2f)\n.tran 0.05n 40n\n.end';
  const r=solveNonlinearTransient(net,{reltol:1e-4});
  assert.ok(r.converged,r.reason);
  assert.ok(Math.abs(r.nodeVoltages.out[0]-3)<1e-3,'high before the edge');
  assert.ok(Math.abs(r.nodeVoltages.out.at(-1))<1e-3,'low after');
  let prev=Infinity,mono=true;for(let i=0;i<r.time.length;i++)if(r.time[i]>3e-9){if(r.nodeVoltages.out[i]>prev+0.02)mono=false;prev=r.nodeVoltages.out[i];}
  assert.ok(mono,'no oscillation');
  const t50=r.time.find((t,i)=>t>2e-9&&r.nodeVoltages.out[i]<1.5);assert.ok(t50>2.1e-9&&t50<20e-9,`t50 ${t50}`);
});
test('analysis-core dispatches ac and tran through the nonlinear solvers',async()=>{
  const {runCircuitAnalysis}=await import('../assets/js/circuits/analysis-core.js');
  const ac=runCircuitAnalysis({kind:'ac',netlist:'cs\nV1 vdd 0 DC 5\nV2 g 0 DC 2 AC 1\nR1 vdd d 4k\nM1 d g 0 0 mn W=20u L=2u\n.model mn NMOS(VTO=1 KP=100u)\n.ac dec 2 1k 10k\n.end'});
  assert.ok(ac.result.smallSignal&&ac.result.operatingPoint);
  const tr=runCircuitAnalysis({kind:'tran',netlist:'r\nV1 a 0 DC 1\nD1 a b dm\nR1 b 0 1k\n.model dm D(IS=1e-14)\n.tran 1u 10u\n.end'});
  assert.equal(tr.result.devices.diodes,1);
});
