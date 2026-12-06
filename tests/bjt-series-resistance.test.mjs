import test from 'node:test';
import assert from 'node:assert/strict';
import {bjtBaseResistance,bjtEval,hasGummelPoon} from '../assets/js/circuits/bjt-model.js';
import {parseNetlist} from '../assets/js/circuits/nonlinear-netlist.js';
import {solveNonlinearDC} from '../assets/js/circuits/nonlinear-dc.js';
import {solveNonlinearTransient} from '../assets/js/circuits/nonlinear-transient.js';

const close=(a,b,tol=1e-6)=>assert.ok(Math.abs(a-b)<=tol*Math.max(1,Math.abs(a),Math.abs(b)),`${a} != ${b}`);
const model={type:'npn',is:1e-14,bf:100,br:2,vaf:50,var:20,ikf:1e-3,ikr:2e-3,rb:150,rbm:5,irb:0};
const deck=(params,analysis='')=>`series BJT
VCC vcc 0 DC 5
VB b 0 DC 0.75
RLOAD vcc c 1k
Q1 c b 0 qn
.model qn NPN(IS=1e-14 BF=100 BR=2 ${params})
${analysis}
.end`;

test('IRB=0 base resistance and analytic derivatives agree with central differences',()=>{
  const h=1e-6;
  for(const [vbe,vbc,p] of [[0.68,-1.2,model],[-0.68,1.2,{...model,type:'pnp'}]]){
    const r=bjtBaseResistance(vbe,vbc,p);
    close(r.dRdVbe,(bjtBaseResistance(vbe+h,vbc,p).r-bjtBaseResistance(vbe-h,vbc,p).r)/(2*h),1e-5);
    close(r.dRdVbc,(bjtBaseResistance(vbe,vbc+h,p).r-bjtBaseResistance(vbe,vbc-h,p).r)/(2*h),1e-5);
    assert.ok(r.r>model.rbm&&r.r<model.rb);
  }
  const vbe=0.68,vbc=-1.2;
  assert.deepEqual(bjtBaseResistance(vbe,vbc,{...model,rbm:model.rb}),{r:model.rb,dRdVbe:0,dRdVbc:0});
});

test('constant RB, RC and RE match explicit external resistors at the operating point',()=>{
  const embedded=solveNonlinearDC(deck('LEVEL=1 RB=100 RBM=100 RC=20 RE=10'));
  const explicit=solveNonlinearDC(`explicit series
VCC vcc 0 DC 5
VB b 0 DC 0.75
RLOAD vcc c 1k
RBASE b bi 100
RCOLL c ci 20
REMIT 0 ei 10
Q1 ci bi ei qn
.model qn NPN(LEVEL=1 IS=1e-14 BF=100 BR=2)
.end`);
  assert.ok(embedded.converged&&explicit.converged);
  for(const n of ['b','c','vcc'])close(embedded.nodeVoltages[n],explicit.nodeVoltages[n],1e-9);
  close(embedded.bjts[0].ic,explicit.bjts[0].ic,1e-9);
  assert.ok(embedded.maxKclResidual<1e-8);
});

test('dynamic RB satisfies the exact branch relation in DC and holds its transient bias',()=>{
  const params='LEVEL=1 VAF=50 VAR=20 IKF=1m IKR=2m RB=150 RBM=5 IRB=0 RC=20 RE=10';
  const text=deck(params),parsed=parseNetlist(text),op=solveNonlinearDC(parsed,{reltol:1e-9,vntol:1e-9,abstol:1e-14});
  assert.ok(op.converged,op.reason);
  const q=parsed.bjts[0],r=bjtBaseResistance(op.bjts[0].vbe,op.bjts[0].vbc,q),i=(op.nodeVoltages[q.externalBase.toLowerCase()]-op.nodeVoltages[q.base.toLowerCase()])/r.r;
  close(i,op.bjts[0].ib,1e-7);
  assert.ok(op.maxKclResidual<1e-8,`${op.maxKclResidual}`);
  const tr=solveNonlinearTransient(deck(params,'.tran 1u 5u'));
  assert.ok(tr.converged,tr.reason);
  const c=tr.nodeVoltages.c;close(c[0],op.nodeVoltages.c,1e-5);close(c.at(-1),op.nodeVoltages.c,1e-5);
});

test('finite IRB and invalid series values fail at the model card',()=>{
  assert.throws(()=>parseNetlist(deck('RB=100 IRB=1m')),{code:'NETLIST_UNSUPPORTED',lineNumber:6});
  assert.throws(()=>parseNetlist(deck('RB=100 RBM=200')),{code:'PARSE_ERROR',lineNumber:6});
  assert.throws(()=>parseNetlist(deck('RC=-1')),{code:'PARSE_ERROR',lineNumber:6});
});

test('non-default SPICE BJT fields select GP for parsed and direct models',()=>{
  const fields={NF:'1.02',NR:'0.99',NE:'1.1',NC:'0.98',ISE:'1f',ISC:'1f',RB:'1',RC:'1',RE:'1'};
  for(const [key,value] of Object.entries(fields)){
    const q=parseNetlist(deck(`${key}=${value}`)).bjts[0];
    assert.equal(q.bjtModel,'gummel-poon',key);
    const p={type:'npn',is:1e-14,bf:100,br:2,[key.toLowerCase()]:q[key.toLowerCase()]};
    assert.equal(hasGummelPoon(p),true,key);
    assert.throws(()=>bjtEval(0.6,-1,{...p,bjtModel:'ebers-moll'}),/Ebers-Moll.*Gummel-Poon/,key);
  }
  assert.equal(hasGummelPoon({type:'npn',is:1e-14,bf:100,br:2,nf:1,nr:1,ne:1,nc:1,ise:0,isc:0,rb:0,rc:0,re:0}),false);
});

test('temperature coefficients are retained at fixed Vt; unsupported charge/temperature effects are rejected',()=>{
  const defaults='XTB=0 EG=1.11 XTI=3 XCJC=1 FC=0.5 XTF=0 VTF=0 ITF=0';
  assert.equal(parseNetlist(deck(defaults)).bjts[0].fc,0.5);
  const temperatureFields=parseNetlist(deck('XTB=1.2 EG=1.1 XTI=2')).bjts[0];
  assert.ok(Math.abs(temperatureFields.xtb-1.2)<1e-14);
  assert.deepEqual([temperatureFields.eg,temperatureFields.xti],[1.1,2]);
  for(const [key,value] of Object.entries({XCJC:0.8,FC:0.4,XTF:1,VTF:1,ITF:1}))
    assert.throws(()=>parseNetlist(deck(defaults.replace(new RegExp(`${key}=[^ ]+`),`${key}=${value}`))),{code:'NETLIST_UNSUPPORTED',lineNumber:6},key);
  for(const [key,value] of Object.entries({EG:0,XTI:-1,XTB:'NaN'}))
    assert.throws(()=>parseNetlist(deck(`${key}=${value}`)),{code:'PARSE_ERROR',lineNumber:6},key);
});
