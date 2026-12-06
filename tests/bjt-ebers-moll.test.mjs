import test from 'node:test';
import assert from 'node:assert/strict';
import {bjtEval,bjtVcrit,validateBjtParams,BJT_DEFAULTS} from '../assets/js/circuits/bjt-model.js';
import {parseNetlist} from '../assets/js/circuits/nonlinear-netlist.js';
import {solveNonlinearDC} from '../assets/js/circuits/nonlinear-dc.js';

const rel=(a,b)=>Math.abs(a-b)/Math.max(Math.abs(b),1e-18);
const Vt=0.025852,IS=1e-14,BF=100,BR=2;
const Q={type:'npn',is:IS,bf:BF,br:BR,gmin:0};
const TIGHT={reltol:1e-12,vntol:1e-12,abstol:1e-18,gmin:0};   // default reltol 1e-3 stops Newton early (SPICE-like); analytic checks need a tight solve
const solve=(t,o={})=>solveNonlinearDC(t,{...TIGHT,...o});
const MODEL=`.model qn NPN(IS=${IS} BF=${BF} BR=${BR})`;

test('Ebers-Moll equations: forward-active gain, reverse gain, cutoff',()=>{
  const f=bjtEval(0.65,-5,Q);
  assert.ok(rel(f.ic/f.ib,BF)<1e-6,'ic/ib = BF');
  assert.equal(f.region,'forward-active');
  assert.ok(rel(f.ie,-(f.ic+f.ib))<1e-12);
  const r=bjtEval(-5,0.65,Q);                       // reverse-active: emitter and collector swap roles
  assert.equal(r.region,'reverse-active');
  assert.ok(rel(r.ic/r.ib,-(1+BR))<1e-3,'reverse: ib = Ir/BR, ic = -Ir(1+1/BR) -> ic/ib = -(1+BR)');
  const c=bjtEval(0,0,Q);assert.deepEqual([c.ic,c.ib,c.ie,c.region],[0,0,0,'cutoff']);
  assert.equal(bjtEval(0.65,0.65,Q).region,'saturation');
});
test('Jacobian equals the numerical derivatives; PNP is the mirror device',()=>{
  const P={...Q,type:'pnp',gmin:1e-12};
  for(const [vbe,vbc] of [[0.6,-3],[0.7,0.6],[-3,0.6],[0.3,0.2]]){
    for(const par of [{...Q,gmin:1e-12}]){
      const h=1e-7,e=bjtEval(vbe,vbc,par),near=(a,b)=>Math.abs(a-b)<=1e-4*Math.abs(b)+1e-10;
      const d=(f)=>(f(vbe+h,vbc)-f(vbe-h,vbc))/(2*h),dc=(f)=>(f(vbe,vbc+h)-f(vbe,vbc-h))/(2*h);
      const ic=(a,b)=>bjtEval(a,b,par).ic,ib=(a,b)=>bjtEval(a,b,par).ib;
      assert.ok(near(e.dIcDvbe,d(ic))&&near(e.dIbDvbe,d(ib)),'dvbe');
      assert.ok(near(e.dIcDvbc,dc(ic))&&near(e.dIbDvbc,dc(ib)),'dvbc');
      const p=bjtEval(-vbe,-vbc,P);
      assert.ok(rel(p.ic,-e.ic)<1e-12&&rel(p.ib,-e.ib)<1e-12&&rel(p.dIcDvbe,e.dIcDvbe)<1e-12);
    }
  }
});
test('parameter validation and step-limit constant',()=>{
  assert.throws(()=>validateBjtParams({type:'x',is:1,bf:1,br:1}),RangeError);
  assert.throws(()=>validateBjtParams({type:'npn',is:0,bf:1,br:1}),RangeError);
  assert.throws(()=>validateBjtParams({type:'npn',is:1,bf:-1,br:1}),RangeError);
  assert.throws(()=>bjtEval(NaN,0,Q),RangeError);
  assert.ok(bjtVcrit(1e-14)>0.5&&bjtVcrit(1e-14)<0.8);
  assert.deepEqual([BJT_DEFAULTS.is,BJT_DEFAULTS.bf,BJT_DEFAULTS.br],[1e-16,100,1]);
});

/** textbook bisection for the base-emitter voltage of a fixed-bias stage: Ib = (Vcc - vbe)/RB = (Is/BF)(exp(vbe/Vt)-1) - Is/BR (Ir = -Is) */
function fixedBiasVbe(vcc,rb){let lo=0,hi=1;for(let i=0;i<200;i++){const m=(lo+hi)/2;((vcc-m)/rb>(IS/BF)*(Math.exp(m/Vt)-1)-IS/BR)?lo=m:hi=m;}return (lo+hi)/2;}

test('fixed-bias common emitter: Ic = BF Ib, Vce = Vcc - Rc Ic (forward-active)',()=>{
  const vcc=10,rb=930e3,rc=2e3,vbe=fixedBiasVbe(vcc,rb),ib=(vcc-vbe)/rb;
  const r=solve(`ce\nV1 vcc 0 DC ${vcc}\nRB vcc b ${rb}\nRC vcc c ${rc}\nQ1 c b 0 qn\n${MODEL}\n.end`);
  assert.ok(r.converged);
  const q=r.bjts[0];
  assert.ok(Math.abs(r.nodeVoltages.b-vbe)<1e-7,`vbe ${r.nodeVoltages.b} vs ${vbe}`);
  assert.ok(rel(q.ib,ib)<1e-5&&rel(q.ic,BF*ib)<1e-4,`ic ${q.ic} vs ${BF*ib}`);
  assert.ok(Math.abs(r.nodeVoltages.c-(vcc-rc*q.ic))<1e-8);
  assert.equal(q.region,'forward-active');
  assert.ok(Math.abs(q.ie+q.ic+q.ib)<1e-15);
  assert.ok(r.maxKclResidual<1e-9&&Math.abs(r.powerBalanceError)<1e-9,`kcl ${r.maxKclResidual} pbal ${r.powerBalanceError}`);
});
test('saturation: terminal voltages satisfy the inverted Ebers-Moll equations',()=>{
  const r=solve(`sat\nV1 vcc 0 DC 5\nRB vcc b 10k\nRC vcc c 1k\nQ1 c b 0 qn\n${MODEL}\n.end`);
  const q=r.bjts[0];
  assert.equal(q.region,'saturation');assert.ok(q.ic/q.ib<BF&&q.vce<0.3&&q.vce>0);
  // invert: ib = If/BF + Ir/BR, ic = If - Ir (1 + 1/BR)  ->  solve for If, Ir, then the junction voltages
  const det=(1/BF)*(-(1+1/BR))-(1/BR)*1,If=(q.ib*(-(1+1/BR))-(1/BR)*q.ic)/det,Ir=((1/BF)*q.ic-q.ib)/det;
  const vbe=Vt*Math.log(If/IS+1),vbc=Vt*Math.log(Ir/IS+1);
  assert.ok(Math.abs(q.vbe-vbe)<1e-9&&Math.abs(q.vbc-vbc)<1e-9,`${q.vbe}/${vbe} ${q.vbc}/${vbc}`);
  assert.ok(Math.abs(q.vce-(vbe-vbc))<1e-9);
});
test('PNP high-side switch is the exact mirror of the NPN circuit (negated voltages and currents)',()=>{
  const n=solve(`n\nV1 vcc 0 DC 10\nRB vcc b 930k\nRC vcc c 2k\nQ1 c b 0 qn\n${MODEL}\n.end`);
  const p=solve(`p\nV1 vcc 0 DC -10\nRB vcc b 930k\nRC vcc c 2k\nQ1 c b 0 qp\n.model qp PNP(IS=${IS} BF=${BF} BR=${BR})\n.end`);
  assert.ok(n.converged&&p.converged);
  for(const k of ['b','c'])assert.ok(Math.abs(p.nodeVoltages[k]+n.nodeVoltages[k])<1e-9,k);
  assert.ok(rel(p.bjts[0].ic,-n.bjts[0].ic)<1e-9&&rel(p.bjts[0].ib,-n.bjts[0].ib)<1e-9);
});
test('two-transistor current mirror: Iout = Iref / (1 + 2/BF)',()=>{
  const r=solve(`mirror\nV1 vcc 0 DC 10\nR1 vcc b 9.3k\nV2 vo 0 DC 5\nQ1 b b 0 qn\nQ2 vo b 0 qn\n${MODEL}\n.end`);
  assert.ok(r.converged);
  const iref=(10-r.nodeVoltages.b)/9.3e3,iout=r.bjts.find(x=>x.name==='Q2').ic;
  assert.ok(rel(iout,iref/(1+2/BF))<2e-3,`${iout} vs ${iref/(1+2/BF)}`);
});
test('emitter follower and an op-point that needs the damping (large hard drive)',()=>{
  const r=solve(`ef\nV1 vcc 0 DC 12\nVB b 0 DC 5\nQ1 vcc b e qn\nRE e 0 1k\n${MODEL}\n.end`);
  assert.ok(r.converged);
  const q=r.bjts[0];assert.ok(Math.abs(q.vbe-0.68)<0.05);
  assert.ok(Math.abs(r.nodeVoltages.e-(5-q.vbe))<1e-9);
  assert.ok(rel(q.ie,-r.nodeVoltages.e/1e3)<1e-6);
  const big=solve(`hard\nV1 vcc 0 DC 100\nRB vcc b 1\nQ1 c b 0 qn\nRC vcc c 1\n${MODEL}\n.end`,{gminStepping:true,sourceStepping:true});
  assert.ok(big.converged,big.reason);
});

test('netlist: Q cards, NPN/PNP models and explicit errors',()=>{
  const n=parseNetlist(`t\nV1 a 0 1\nR1 a b 1k\nQ1 c b 0 qn\nR2 c a 1k\n${MODEL}\n.end`);
  assert.deepEqual(n.bjts.map(q=>[q.name,q.collector,q.base,q.emitter,q.type,q.is,q.bf,q.br]),[['Q1','c','b','0','npn',IS,BF,BR]]);
  assert.equal(n.components.length,3);
  const d=parseNetlist('t\nV1 a 0 1\nR1 a b 1k\nQ1 a b 0 m\n.model m PNP()\n.end').bjts[0];
  assert.deepEqual([d.type,d.is,d.bf,d.br],['pnp',1e-16,100,1]);
  const code=(t)=>{try{parseNetlist(t);return 'ok';}catch(e){return e.code;}};
  assert.equal(code('t\nQ1 a b 0 nope\n.end'),'PARSE_ERROR');
  assert.equal(code('t\nV1 a 0 1\nQ1 a b 0 s qn 1\n'+MODEL+'\n.end'),'NETLIST_UNSUPPORTED');
  assert.equal(code('t\nV1 a 0 1\nQ1 a b 0 qn\n.model qn NPN(IRB=1)\n.end'),'NETLIST_UNSUPPORTED');
  assert.equal(code('t\nV1 a 0 1\nQ1 a b 0 qn\n.model qn NPN(BF=-1)\n.end'),'PARSE_ERROR');
  assert.equal(code('t\nV1 a 0 1\nD1 a b qn\n'+MODEL+'\n.end'),'PARSE_ERROR');
  assert.equal(code('t\nV1 a 0 1\nR__Q1_be a b 1\n.end'),'NETLIST_RESERVED_NAME');
});
