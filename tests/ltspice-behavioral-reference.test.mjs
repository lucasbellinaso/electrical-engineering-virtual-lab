// Optional external reference: LTSPICE must name a locally installed LTspice.exe.
// The fixtures are original circuits; no LTspice model libraries are copied.
import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,readFileSync,rmSync,writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {spawnSync} from 'node:child_process';
import {runCircuitAnalysis} from '../assets/js/circuits/analysis-core.js';
import {translateNetlist} from '../assets/js/circuits/netlist-dialect.js';

const executable=process.env.LTSPICE;
const sleep=(ms)=>Atomics.wait(new Int32Array(new SharedArrayBuffer(4)),0,0,ms);

// LTspice Windows RAW: UTF-16LE header; real points use double for the
// independent variable followed by floats, complex points use pairs of doubles.
// Restrict the reader to the layouts actually produced by these fixtures.
function readRaw(bytes) {
  const marker=Buffer.from('Binary:\n','utf16le'), at=bytes.indexOf(marker);
  if(at<0)return null;
  const start=at+marker.length, header=bytes.subarray(0,start).toString('utf16le');
  const n=Number(/No\. Variables:\s*(\d+)/i.exec(header)?.[1]);
  const points=Number(/No\. Points:\s*(\d+)/i.exec(header)?.[1]);
  if(!n||!points)return null;
  const names=[...header.matchAll(/^\s*\d+\s+(\S+)\s+\S+\s*$/gm)].map(m=>m[1].toLowerCase());
  if(names.length!==n)throw new Error('Unexpected LTspice variable header');
  const complex=/^Flags:.*\bcomplex\b/im.test(header);
  const stride=complex?16*n:8+4*(n-1);
  if(bytes.length-start<stride*points)return null;
  if(bytes.length-start!==stride*points)throw new Error('Unexpected LTspice RAW layout');
  const rows=[];
  for(let i=0;i<points;i++){
    const off=start+i*stride, row={};
    names.forEach((name,j)=>{
      if(complex)row[name]={re:bytes.readDoubleLE(off+16*j),im:bytes.readDoubleLE(off+16*j+8)};
      else row[name]=j===0?bytes.readDoubleLE(off):bytes.readFloatLE(off+8+4*(j-1));
    });
    rows.push(row);
  }
  return rows;
}

function simulate(netlist) {
  const dir=mkdtempSync(join(tmpdir(),'eevl-ltspice-'));
  const net=join(dir,'circuit.net'),raw=join(dir,'circuit.raw');
  try {
    writeFileSync(net,netlist,'ascii');
    const child=spawnSync(executable,['-b',net],{encoding:'utf8',timeout:20000,windowsHide:true});
    if(child.error)throw child.error;
    if(child.status!==0)throw new Error(`LTspice returned ${child.status}: ${child.stderr}`);
    const deadline=Date.now()+20000;
    while(Date.now()<deadline){
      try { const result=readRaw(readFileSync(raw));if(result)return result; }
      catch(e){if(e.code!=='ENOENT')throw e;}
      sleep(100);
    }
    let log='';try{log=readFileSync(join(dir,'circuit.log'),'utf8');}catch{}
    throw new Error(`LTspice did not produce a complete RAW file: ${log}`);
  } finally { rmSync(dir,{recursive:true,force:true}); }
}
const near=(actual,expected,tol)=>assert.ok(Math.abs(actual-expected)<=tol,`${actual} vs ${expected}, tolerance ${tol}`);

test('LTspice reference: .func in LAPLACE with subcircuit parameter', {skip:!executable,timeout:90000},(t)=>{
  // LTspice uses its native Laplace card; EEVL uses its documented LAPLACE
  // form. The same function resolves w at the subcircuit instance.
  const circuit=(dialect,source,analysis)=>`LAPLACE function\nV1 in 0 ${source}\n.func lp(x) {1/(1+x/w)}\nX1 in out cell w=1k\n.subckt cell p q params: w=2k\n${dialect==='lt'?'E1 q 0 p 0 Laplace=lp(s)':'E1 q 0 LAPLACE {V(p)} = {lp(s)}'}\n.ends\nR1 out 0 1k\n${analysis}\n.end\n`;
  const opLt=simulate(circuit('lt','DC 1 AC 1','.op'))[0]['v(out)'];
  const opE=runCircuitAnalysis({kind:'op',netlist:circuit('eevl','DC 1 AC 1','.op')}).result.nodeVoltages.out;
  near(opLt,1,1e-6);near(opE,opLt,1e-6);
  const acLt=simulate(circuit('lt','DC 1 AC 1','.ac lin 2 100 200'));
  const acE=runCircuitAnalysis({kind:'ac',netlist:circuit('eevl','DC 1 AC 1','.ac lin 2 100 200')}).result;
  for(let i=0;i<acLt.length;i++){
    const w=2*Math.PI*(100+100*i)/1000, re=1/(1+w*w), im=-w/(1+w*w);
    near(acLt[i]['v(out)'].re,re,1e-6);near(acLt[i]['v(out)'].im,im,1e-6);
    near(acE.phasors.out.re[i],re,1e-6);near(acE.phasors.out.im[i],im,1e-6);
  }
  const source='PULSE(0 1 0 1n 1n 1 2)', analysis='.tran 10u 5m 0 10u';
  const trLt=simulate(circuit('lt',source,analysis)).at(-1);
  const trE=runCircuitAnalysis({kind:'tran',netlist:circuit('eevl',source,analysis)}).result;
  const analytic=1-Math.exp(-trLt.time*1000);
  near(trLt['v(out)'],analytic,2e-3);near(trE.nodeVoltages.out.at(-1),analytic,2e-3);
  t.diagnostic(`OP LT=${opLt} EEVL=${opE}; AC 200Hz LT=${acLt[1]['v(out)'].re}+j${acLt[1]['v(out)'].im}; tran LT=${trLt['v(out)']} EEVL=${trE.nodeVoltages.out.at(-1)} analytic=${analytic}`);
});

test('LTspice reference: .func dynamic scope, nesting and voltage arguments', {skip:!executable,timeout:90000},(t)=>{
  // Functions declared after their calls; global functions resolve k at the
  // call site, including two independently parameterized subcircuits.
  const common=`.param k=2
Btop top 0 V=compose(V(in))
X1 in out1 cell k=3
X2 in out2 cell k=5
.func globalf(x) {x*k}
.func compose(x) {globalf(x)+x}
.subckt cell p q params: k=1
B1 q 0 V=loc(V(p))
.func loc(x) {compose(x)+k}
.ends
`;
  const op=`function scope OP\nV1 in 0 DC 2 AC 1\n${common}.op\n.end\n`;
  const lo=simulate(op)[0],eo=runCircuitAnalysis({kind:'op',netlist:op}).result.nodeVoltages;
  for(const [name,want] of [['top',6],['out1',11],['out2',17]]){near(lo[`v(${name})`],want,1e-6);near(eo[name],want,1e-6);}
  const ac=op.replace('.op','.ac lin 2 1k 2k'),la=simulate(ac),ea=runCircuitAnalysis({kind:'ac',netlist:ac}).result;
  for(let i=0;i<la.length;i++)for(const [name,want] of [['top',3],['out1',4],['out2',6]]){
    near(la[i][`v(${name})`].re,want,1e-6);near(la[i][`v(${name})`].im,0,1e-6);
    near(ea.phasors[name].re[i],want,1e-6);near(ea.phasors[name].im[i],0,1e-6);
  }
  const tran=`function scope transient\nV1 in 0 PULSE(0 2 0 10u 10u 1 2)\n${common}.tran 1u 100u 0 1u\n.end\n`;
  const lt=simulate(tran).at(-1),et=runCircuitAnalysis({kind:'tran',netlist:tran}).result;
  for(const [name,want] of [['top',6],['out1',11],['out2',17]]){near(lt[`v(${name})`],want,1e-5);near(et.nodeVoltages[name].at(-1),want,1e-5);}
  t.diagnostic(`OP top/out1/out2=${lo['v(top)']}/${lo['v(out1)']}/${lo['v(out2)']}; AC gains=3/4/6; transient final=6/11/17 V`);
});

test('LTspice reference: B sources in OP, AC and transient', {skip:!executable,timeout:90000},(t)=>{
  const op=`B OP\nV1 in 0 2\nB1 out 0 V=2*V(in)\nR1 out 0 1k\n.op\n.end\n`;
  const ltOp=simulate(op)[0]['v(out)'];
  const eOp=runCircuitAnalysis({kind:'op',netlist:op}).result.nodeVoltages.out;
  near(ltOp,4,1e-6);near(eOp,ltOp,1e-6);

  const ac=`B AC\nV1 in 0 DC 2 AC 1\nX1 in out cell\n.subckt cell p q\nBv mid 0 V=V(p)*V(p)\nBi 0 q I=1m*V(mid)\nR1 q 0 1k\n.ends\n.ac lin 2 1k 2k\n.end\n`;
  const ltAc=simulate(ac),eAc=runCircuitAnalysis({kind:'ac',netlist:ac}).result;
  for(let i=0;i<ltAc.length;i++){
    near(ltAc[i]['v(out)'].re,4,1e-6);near(ltAc[i]['v(out)'].im,0,1e-6);
    near(eAc.magnitude.out[i],ltAc[i]['v(out)'].re,1e-6);
    near(eAc.phaseDeg.out[i],0,1e-6);
  }

  const tran=`B transient\nV1 in 0 1\nB1 0 out I=1m*V(in)\nR1 out 0 1k\nC1 out 0 1u\n.tran 10u 5m 0 10u uic\n.end\n`;
  const ltTran=simulate(tran),eTran=runCircuitAnalysis({kind:'tran',netlist:tran}).result;
  const last=ltTran.at(-1),expected=1-Math.exp(-last.time/1e-3);
  near(last['v(out)'],expected,5e-3);
  near(eTran.nodeVoltages.out.at(-1),last['v(out)'],5e-3);
  t.diagnostic(`OP LT=${ltOp} EEVL=${eOp}; AC LT=${ltAc[0]['v(out)'].re} EEVL=${eAc.magnitude.out[0]}; tran t=${last.time} LT=${last['v(out)']} EEVL=${eTran.nodeVoltages.out.at(-1)} analytic=${expected}`);
});

test('LTspice reference: B current source Rpar in OP, AC and transient', {skip:!executable,timeout:90000},(t)=>{
  // Each 2 kΩ resistor carries half the 1 mA; Rpar is not a series resistance.
  const cell='.subckt cell p q rp=2k\nB1 0 q I=1m*V(p) Rpar={rp}\nR1 q 0 2k\n.ends\n';
  const op=`Rpar OP\nV1 in 0 1\nX1 in out cell rp=2k\n${cell}.op\n.end\n`;
  const ltOp=simulate(op)[0]['v(out)'];
  near(ltOp,1,1e-6);
  const eOp=runCircuitAnalysis({kind:'op',netlist:op}).result.nodeVoltages.out;
  near(eOp,ltOp,1e-6);

  const ac=`Rpar AC\nV1 in 0 DC 1 AC 1\nX1 in out cell rp=2k\n${cell}.ac lin 2 1k 2k\n.end\n`;
  const ltAc=simulate(ac),eAc=runCircuitAnalysis({kind:'ac',netlist:ac}).result;
  for(let i=0;i<ltAc.length;i++){
    near(ltAc[i]['v(out)'].re,1,1e-6);near(ltAc[i]['v(out)'].im,0,1e-6);
    near(eAc.magnitude.out[i],ltAc[i]['v(out)'].re,1e-6);near(eAc.phaseDeg.out[i],0,1e-6);
  }

  const tran=`Rpar transient\nV1 in 0 1\nX1 in out cell rp=2k\n${cell}C1 out 0 1u\n.tran 10u 5m 0 10u uic\n.end\n`;
  const ltTran=simulate(tran),eTran=runCircuitAnalysis({kind:'tran',netlist:tran}).result;
  const last=ltTran.at(-1),expected=1-Math.exp(-last.time/1e-3);
  near(last['v(out)'],expected,5e-3);near(eTran.nodeVoltages.out.at(-1),last['v(out)'],5e-3);
  t.diagnostic(`Rpar OP LT=${ltOp} EEVL=${eOp}; AC LT=${ltAc[0]['v(out)'].re} EEVL=${eAc.magnitude.out[0]}; tran t=${last.time} LT=${last['v(out)']} EEVL=${eTran.nodeVoltages.out.at(-1)} analytic=${expected}`);
});

test('LTspice reference: B current source Cpar alone and with Rpar', {skip:!executable,timeout:90000},(t)=>{
  // The same 1 kΩ effective resistance and 1 µF capacitance give τ=1 ms in
  // both cases. The no-Cpar control must stay at the resistive value in AC.
  for(const [label,params,load] of [['Cpar','Cpar={cp}','1k'],['Rpar+Cpar','Cpar={cp} Rpar={rp}','2k']]){
    const cell=`.subckt cell p q cp=1u rp=2k\nB1 0 q I=1m*V(p) ${params}\nR1 q 0 ${load}\n.ends\n`;
    const ac=`${label} AC\nV1 in 0 DC 1 AC 1\nX1 in out cell cp=1u rp=2k\n${cell}.ac lin 2 100 200\n.end\n`;
    const control=ac.replace('Cpar={cp}','');
    const lt=simulate(ac),ltControl=simulate(control);
    for(let i=0;i<lt.length;i++){
      const f=100+100*i,w=2*Math.PI*f*1e-3,expected={re:1/(1+w*w),im:-w/(1+w*w)};
      near(lt[i]['v(out)'].re,expected.re,1e-6);near(lt[i]['v(out)'].im,expected.im,1e-6);
      near(ltControl[i]['v(out)'].re,1,1e-6);near(ltControl[i]['v(out)'].im,0,1e-6);
    }
    const eAc=runCircuitAnalysis({kind:'ac',netlist:ac}).result;
    for(let i=0;i<lt.length;i++){
      const phase=eAc.phaseDeg.out[i]*Math.PI/180,mag=eAc.magnitude.out[i];
      near(mag*Math.cos(phase),lt[i]['v(out)'].re,1e-6);
      near(mag*Math.sin(phase),lt[i]['v(out)'].im,1e-6);
    }
    const tran=`${label} transient\nV1 in 0 1\nX1 in out cell cp=1u rp=2k\n${cell}.tran 10u 5m 0 10u uic\n.end\n`;
    const ltTran=simulate(tran),eTran=runCircuitAnalysis({kind:'tran',netlist:tran}).result;
    const last=ltTran.at(-1),expected=1-Math.exp(-last.time/1e-3);
    near(last['v(out)'],expected,5e-3);near(eTran.nodeVoltages.out.at(-1),last['v(out)'],5e-3);
    t.diagnostic(`${label} AC 100Hz LT=${lt[0]['v(out)'].re}+j${lt[0]['v(out)'].im}; no-Cpar=${ltControl[0]['v(out)'].re}; tran LT=${last['v(out)']} EEVL=${eTran.nodeVoltages.out.at(-1)} analytic=${expected}`);
  }
});

test('LTspice reference: B current probe of independent voltage sources', {skip:!executable,timeout:90000},(t)=>{
  // Independent zero-volt sources sense the signed current from p towards the resistor.
  // Two independent subcircuit instances check that probe names do not leak across scopes.
  const cell='.subckt cell p q\nVsense p n 0\nR1 n 0 1k\nB1 q 0 V=1k*I(Vsense)\n.ends\n';
  const nodes=`X1 in out cell\nX2 in2 out2 cell\n${cell}`;
  const op=`B current OP\nV1 in 0 1\nV2 in2 0 -2\n${nodes}.op\n.end\n`;
  const lo=simulate(op)[0],eo=runCircuitAnalysis({kind:'op',netlist:op}).result.nodeVoltages;
  near(lo['v(out)'],1,1e-6);near(lo['v(out2)'],-2,1e-6);
  near(eo.out,lo['v(out)'],1e-6);near(eo.out2,lo['v(out2)'],1e-6);
  const ac=`B current AC\nV1 in 0 DC 1 AC 1\nV2 in2 0 DC -2 AC 0.5 90\n${nodes}.ac lin 2 1k 2k\n.end\n`;
  const la=simulate(ac),ea=runCircuitAnalysis({kind:'ac',netlist:ac}).result;
  for(let i=0;i<la.length;i++){
    near(la[i]['v(out)'].re,1,1e-6);near(la[i]['v(out)'].im,0,1e-6);
    near(la[i]['v(out2)'].re,0,1e-6);near(la[i]['v(out2)'].im,0.5,1e-6);
    for(const node of ['out','out2']){const phase=ea.phaseDeg[node][i]*Math.PI/180,mag=ea.magnitude[node][i];near(mag*Math.cos(phase),la[i][`v(${node})`].re,1e-6);near(mag*Math.sin(phase),la[i][`v(${node})`].im,1e-6);}
  }
  const tran=`B current transient\nV1 in 0 PULSE(0 1 0 10u 10u 1 2)\nV2 in2 0 -2\n${nodes}.tran 10u 1m 0 10u\n.end\n`;
  const lt=simulate(tran).at(-1),et=runCircuitAnalysis({kind:'tran',netlist:tran}).result.nodeVoltages;
  near(lt['v(out)'],1,1e-6);near(lt['v(out2)'],-2,1e-6);
  near(et.out.at(-1),lt['v(out)'],1e-5);near(et.out2.at(-1),lt['v(out2)'],1e-5);
  // A resistor current probe is deliberately different: LTspice sets its AC component to zero.
  const resistor='B resistor AC\nV1 in 0 DC 1 AC 1\nR1 in 0 1k\nB1 out 0 V=1k*I(R1)\n.ac lin 2 1k 2k\n.end\n';
  const lr=simulate(resistor);near(lr[0]['v(out)'].re,0,1e-12);near(lr[0]['v(out)'].im,0,1e-12);
  const er=runCircuitAnalysis({kind:'ac',netlist:resistor}).result;
  near(er.phasors.out.re[0],0,1e-12);near(er.phasors.out.im[0],0,1e-12);
  t.diagnostic(`OP LT=${lo['v(out)']},${lo['v(out2)']} EEVL=${eo.out},${eo.out2}; AC LT=${la[0]['v(out)'].re}, j${la[0]['v(out2)'].im}; I(R) AC LT=${lr[0]['v(out)'].re}; transient LT=${lt['v(out)']}`);
});

test('LTspice reference: B resistor-current probes, scope, AC and feedback', {skip:!executable,timeout:90000},(t)=>{
  // Current is positive from the resistor's first node to its second; the
  // reversed resistor and independent instances test signs and local scopes.
  const cell='.subckt cell p q qrev rp=1k\nR1 p 0 {rp}\nR2 0 p {rp}\nB1 q 0 V=1k*I(R1)\nB2 qrev 0 V=1k*I(R2)\n.ends\n';
  const nodes=`X1 in out rev cell rp=1k\nX2 in2 out2 rev2 cell rp=2k\n${cell}`;
  const op=`B resistor scope OP\nV1 in 0 1\nV2 in2 0 -2\n${nodes}.op\n.end\n`;
  const lo=simulate(op)[0],eo=runCircuitAnalysis({kind:'op',netlist:op}).result.nodeVoltages;
  for(const [name,want] of [['out',1],['rev',-1],['out2',-1],['rev2',1]]){near(lo[`v(${name})`],want,1e-6);near(eo[name],lo[`v(${name})`],1e-6);}
  const ac=`B resistor scope AC\nV1 in 0 DC 1 AC 1\nV2 in2 0 DC -2 AC 0.5 90\n${nodes}.ac lin 2 1k 2k\n.end\n`;
  const la=simulate(ac),ea=runCircuitAnalysis({kind:'ac',netlist:ac}).result;
  for(let i=0;i<la.length;i++)for(const name of ['out','rev','out2','rev2']){
    near(la[i][`v(${name})`].re,0,1e-12);near(la[i][`v(${name})`].im,0,1e-12);
    near(ea.phasors[name].re[i],0,1e-12);near(ea.phasors[name].im[i],0,1e-12);
  }
  // In v(in)*I(R1), only the AC derivative of I(R1) is zero. The explicit
  // voltage factor still has a nonzero derivative equal to the DC current.
  const mixed='B resistor mixed AC\nV1 in 0 DC 2 AC 1\nR1 in 0 1k\nB1 out 0 V=1k*V(in)*I(R1)\n.ac lin 2 1k 2k\n.end\n';
  const lm=simulate(mixed),em=runCircuitAnalysis({kind:'ac',netlist:mixed}).result;
  for(let i=0;i<lm.length;i++){near(lm[i]['v(out)'].re,2,1e-6);near(lm[i]['v(out)'].im,0,1e-6);near(em.phasors.out.re[i],2,1e-6);near(em.phasors.out.im[i],0,1e-6);}
  const tran='B resistor transient\nV1 in 0 PULSE(0 1 0 100u 100u 1 2)\nR1 in 0 1k\nB1 out 0 V=1k*I(R1)\n.tran 1u 200u 0 1u\n.end\n';
  const lt=simulate(tran),et=runCircuitAnalysis({kind:'tran',netlist:tran}).result;
  for(const row of lt)near(row['v(out)'],row['v(in)'],2e-5);
  for(let i=0;i<et.time.length;i++)near(et.nodeVoltages.out[i],et.nodeVoltages.in[i],2e-5);
  near(et.nodeVoltages.out.at(-1),lt.at(-1)['v(out)'],2e-5);
  // LTspice terminates its quasi-static iteration at a tolerance. The
  // comparison below does not claim equivalence of the iteration method.
  const feedback='B resistor feedback\nV1 in 0 1\nR1 in out 1k\nB1 out 0 V=500*I(R1)\n.op\n.end\n';
  const lf=simulate(feedback)[0]['v(out)'],ef=runCircuitAnalysis({kind:'op',netlist:feedback}).result.nodeVoltages.out;
  near(lf,1/3,3e-4);near(ef,1/3,3e-4);near(ef,lf,3e-4);
  const ft='B resistor feedback tran\nV1 in 0 PULSE(0 1 0 100u 100u 1 2)\nR1 in out 1k\nB1 out 0 V=500*I(R1)\n.tran 1u 200u 0 1u\n.end\n';
  const lft=simulate(ft),eft=runCircuitAnalysis({kind:'tran',netlist:ft}).result;
  for(const row of lft)near(row['v(out)'],row['v(in)']/3,4e-4);
  for(let i=0;i<eft.time.length;i++)near(eft.nodeVoltages.out[i],eft.nodeVoltages.in[i]/3,4e-4);
  near(eft.nodeVoltages.out.at(-1),lft.at(-1)['v(out)'],4e-4);
  t.diagnostic(`I(R) OP=${lo['v(out)']}, reverse=${lo['v(rev)']}, second=${lo['v(out2)']}; AC=0; mixed AC=${lm[0]['v(out)'].re}; transient LT=${lt.at(-1)['v(out)']} EEVL=${et.nodeVoltages.out.at(-1)}; feedback LT=${lf} EEVL=${ef}; feedback transient final LT=${lft.at(-1)['v(out)']} EEVL=${eft.nodeVoltages.out.at(-1)}`);
});

test('LTspice reference: exported G VALUE current polarity in OP, AC and transient', {skip:!executable,timeout:90000},(t)=>{
  // G current goes from out to ref. A positive current therefore pulls out
  // below the 1 V reference through the parallel 1 kΩ and 1 µF load.
  const circuit='V1 in 0 DC 2 AC 1\nVref ref 0 1\nG1 out ref VALUE={1m*V(in)}\nR1 out ref 1k\nC1 out ref 1u\n';
  const exported=(net)=>{const r=translateNetlist(net,'ltspice');assert.ok(r.ok,JSON.stringify(r.diagnostics));assert.match(r.text,/^B\S+\s+out\s+ref\s+I\s*=/im);return r.text;};
  const logic='G IF\nG1 a 0 VALUE={IF(0.25,1m,0)}\nG2 b 0 VALUE={IF(-0.25,2m,0)}\nR1 a 0 1k\nR2 b 0 1k\n.op\n.end\n';
  const translatedLogic=translateNetlist(logic,'ltspice');assert.ok(translatedLogic.ok,JSON.stringify(translatedLogic.diagnostics));
  const ltLogic=simulate(translatedLogic.text)[0],eevlLogic=runCircuitAnalysis({kind:'op',netlist:logic}).result.nodeVoltages;
  t.diagnostic(`IF(0.25) LT=${ltLogic['v(a)']} EEVL=${eevlLogic.a}; IF(-0.25) LT=${ltLogic['v(b)']} EEVL=${eevlLogic.b}`);
  near(ltLogic['v(a)'],-1,1e-6);near(ltLogic['v(b)'],-2,1e-6);
  near(eevlLogic.a,ltLogic['v(a)'],1e-6);near(eevlLogic.b,ltLogic['v(b)'],1e-6);
  const op=`G export OP\n${circuit}.op\n.end\n`;
  const lo=simulate(exported(op))[0],eo=runCircuitAnalysis({kind:'op',netlist:op}).result.nodeVoltages;
  near(lo['v(out)'],-1,1e-6);near(eo.out,-1,1e-6);near(eo.out,lo['v(out)'],1e-6);
  const ac=`G export AC\n${circuit}.ac lin 2 100 200\n.end\n`;
  const la=simulate(exported(ac)),ea=runCircuitAnalysis({kind:'ac',netlist:ac}).result;
  for(let i=0;i<la.length;i++){
    const w=2*Math.PI*(100+100*i)*1e-3;
    const expected={re:-1/(1+w*w),im:w/(1+w*w)};
    near(la[i]['v(out)'].re,expected.re,1e-6);near(la[i]['v(out)'].im,expected.im,1e-6);
    near(ea.phasors.out.re[i],la[i]['v(out)'].re,1e-6);near(ea.phasors.out.im[i],la[i]['v(out)'].im,1e-6);
  }
  const tran=`G export transient\n${circuit}.tran 10u 5m 0 10u uic\n.end\n`;
  const lt=simulate(exported(tran)).at(-1),et=runCircuitAnalysis({kind:'tran',netlist:tran}).result;
  const expected=1-2*(1-Math.exp(-lt.time/1e-3));
  near(lt['v(out)'],expected,5e-3);near(et.nodeVoltages.out.at(-1),lt['v(out)'],5e-3);
  t.diagnostic(`OP LT=${lo['v(out)']} EEVL=${eo.out}; AC 100Hz LT=${la[0]['v(out)'].re}+j${la[0]['v(out)'].im}; tran LT=${lt['v(out)']} EEVL=${et.nodeVoltages.out.at(-1)} analytic=${expected}`);
});

test('LTspice reference: behavioral IF truth threshold', {skip:!executable,timeout:90000},(t)=>{
  const values=[-1,0,0.25,0.5,0.5001,1];
  const deck=`IF threshold\n${values.map((v,i)=>`B${i} y${i} 0 V=if(${v},1,2)\nR${i} y${i} 0 1k`).join('\n')}\n.op\n.end\n`;
  const result=simulate(deck)[0];
  const eevl=runCircuitAnalysis({kind:'op',netlist:deck}).result.nodeVoltages;
  for(let i=0;i<values.length;i++){const expected=values[i]>=0.5?1:2;near(result[`v(y${i})`],expected,1e-9);near(eevl[`y${i}`],expected,1e-9);}
  t.diagnostic(JSON.stringify(values.map((v,i)=>[v,result[`v(y${i})`]])));
  for(const dc of [0.25,0.75]){
    const ac=`IF AC\nV1 in 0 DC ${dc} AC 1\n.func gain(x) {if(x,2*x,3*x)}\nB1 out 0 V=gain(V(in))\nR1 out 0 1k\n.ac lin 2 1k 2k\n.end\n`;
    const lt=simulate(ac)[0]['v(out)'],ev=runCircuitAnalysis({kind:'ac',netlist:ac}).result;
    const want=dc>=0.5?2:3;near(lt.re,want,1e-8);near(lt.im,0,1e-8);near(ev.magnitude.out[0],want,1e-8);
  }
  const tran=`IF transient\nV1 in 0 PULSE(0 1 0 1u 1u 1 2)\n.func gain(x) {if(x,2*x,3*x)}\nB1 out 0 V=gain(V(in))\nR1 out 0 1k\n.tran 1u 100u 0 1u\n.end\n`;
  const lt=simulate(tran).at(-1)['v(out)'],ev=runCircuitAnalysis({kind:'tran',netlist:tran}).result;
  assert.ok(ev.converged);near(lt,2,1e-5);near(ev.nodeVoltages.out.at(-1),lt,1e-5);
});

test('LTspice reference: exponential soft limits in OP, AC and transient', {skip:!executable,timeout:90000},(t)=>{
  const xs=[-2,-1,-0.75,-0.5,-0.25,0,0.25,0.5,0.75,1,2];
  const deck=`soft limits\n${xs.map((x,i)=>`Bu${i} u${i} 0 V=uplim(${x},0,1)\nRu${i} u${i} 0 1k\nBd${i} d${i} 0 V=dnlim(${x},0,1)\nRd${i} d${i} 0 1k`).join('\n')}\n.op\n.end\n`;
  const lt=simulate(deck)[0],ev=runCircuitAnalysis({kind:'op',netlist:deck}).result.nodeVoltages;
  for(let i=0;i<xs.length;i++)for(const name of ['u','d'])near(ev[`${name}${i}`],lt[`v(${name}${i})`],1e-6);
  for(const active of ['x','y','z']){
    const ac=`soft AC\nVx x 0 DC 0.25 AC ${+(active==='x')}\nVy y 0 DC 0 AC ${+(active==='y')}\nVz z 0 DC 1 AC ${+(active==='z')}\n.func f(a,b,c) {uplim(dnlim(a,b,c),b+1,c)}\nB1 out 0 V=f(V(x),V(y),V(z))\nR1 out 0 1k\n.ac lin 2 1k 2k\n.end\n`;
    const theirs=simulate(ac)[0]['v(out)'],ours=runCircuitAnalysis({kind:'ac',netlist:ac}).result;
    near(ours.magnitude.out[0],Math.hypot(theirs.re,theirs.im),1e-7);
    const phase=ours.phaseDeg.out[0]*Math.PI/180;near(ours.magnitude.out[0]*Math.cos(phase),theirs.re,1e-7);
  }
  const tran=`soft tran\nV1 in 0 PULSE(0 0.5 0 1u 1u 1 2)\nB1 out 0 V=dnlim(V(in),0,1)\nR1 out 0 1k\n.tran 1u 100u 0 1u\n.end\n`;
  const theirs=simulate(tran).at(-1)['v(out)'],ours=runCircuitAnalysis({kind:'tran',netlist:tran}).result;
  assert.ok(ours.converged);near(ours.nodeVoltages.out.at(-1),theirs,1e-6);
  t.diagnostic(`OP sampled ${2*xs.length} soft limits; AC varied x, y and width; transient final LT=${theirs}`);
});

test('LTspice reference: zero-width hard limits in OP and AC', {skip:!executable,timeout:90000},(t)=>{
  for(const dc of [-1,0,1]){
    const deck=`hard limit\nVx x 0 DC ${dc} AC 1\nBu u 0 V=uplim(V(x),0,0)\nBd d 0 V=dnlim(V(x),0,0)\nRu u 0 1k\nRd d 0 1k\n.op\n.end\n`;
    const lt=simulate(deck)[0],ev=runCircuitAnalysis({kind:'op',netlist:deck}).result.nodeVoltages;
    for(const n of ['u','d'])near(ev[n],lt[`v(${n})`],1e-9);
    const ac=deck.replace('.op','.ac lin 2 1k 2k'),la=simulate(ac)[0];
    if(dc===0){
      near(la['v(u)'].re,0,1e-9);near(la['v(d)'].re,0,1e-9);
      assert.throws(()=>runCircuitAnalysis({kind:'ac',netlist:ac}),e=>e.code==='AC_BEHAVIORAL_NONDIFFERENTIABLE');
    }else{
      const ea=runCircuitAnalysis({kind:'ac',netlist:ac}).result;
      for(const n of ['u','d'])near(ea.magnitude[n][0],la[`v(${n})`].re,1e-9);
    }
  }
  const tran=`hard limit transient\nVx x 0 PULSE(-1 1 0 1u 1u 1 2)\nBu u 0 V=uplim(V(x),0,0)\nBd d 0 V=dnlim(V(x),0,0)\nRu u 0 1k\nRd d 0 1k\n.tran 1u 100u 0 1u\n.end\n`;
  const lt=simulate(tran).at(-1),ev=runCircuitAnalysis({kind:'tran',netlist:tran}).result;
  assert.ok(ev.converged);for(const n of ['u','d'])near(ev.nodeVoltages[n].at(-1),lt[`v(${n})`],1e-8);
  t.diagnostic('At the hard-limit kink LTspice gives zero AC gain; EEVL reports non-differentiability.');
});

test('LTspice reference: TABLE with voltage-dependent ordinates', {skip:!executable,timeout:90000},(t)=>{
  const deck=`dynamic table\nVx x 0 DC 0.25 AC 1\nVy y 0 DC 2 AC 0\n.func curve(a,b) {table(a,0,b,1,2*b,2,3*b)}\nB1 out 0 V=curve(V(x),V(y))\nR1 out 0 1k\n.op\n.end\n`;
  const lt=simulate(deck)[0]['v(out)'],ev=runCircuitAnalysis({kind:'op',netlist:deck});
  near(lt,2.5,1e-8);near(ev.result.nodeVoltages.out,lt,1e-8);
  assert.ok(ev.diagnostics.some(d=>d.code==='behavioral-table-approximation'));
  for(const active of ['x','y']){
    const ac=deck.replace('DC 0.25 AC 1',`DC 0.25 AC ${+(active==='x')}`).replace('DC 2 AC 0',`DC 2 AC ${+(active==='y')}`).replace('.op','.ac lin 2 1k 2k');
    const la=simulate(ac)[0]['v(out)'],ea=runCircuitAnalysis({kind:'ac',netlist:ac}).result;
    near(ea.magnitude.out[0],Math.hypot(la.re,la.im),1e-8);near(la.re,active==='x'?2:0,1e-8);
  }
  const tran=deck.replace('Vy y 0 DC 2 AC 0','Vy y 0 PULSE(0 2 0 1u 1u 1 2)').replace('.op','.tran 1u 100u 0 1u');
  const ltTran=simulate(tran).at(-1)['v(out)'],eeTran=runCircuitAnalysis({kind:'tran',netlist:tran}).result;
  assert.ok(eeTran.converged);near(eeTran.nodeVoltages.out.at(-1),ltTran,1e-6);
  const feedback=`dynamic table feedback\nVx x 0 0.25\nB1 out 0 V=1+0.1*table(V(x),0,V(out),1,2*V(out))\nR1 out 0 1k\n.op\n.end\n`;
  const ltFb=simulate(feedback)[0]['v(out)'],eeFb=runCircuitAnalysis({kind:'op',netlist:feedback}).result.nodeVoltages.out;
  near(eeFb,1/0.875,1e-9);near(eeFb,ltFb,5e-5);
  const exportDeck=`TABLE export\nVx x 0 DC 0.25 AC 1\nVy y 0 DC 2 AC 0\nE1 out 0 VALUE={table(V(x),0,V(y),1,2*V(y),2,3*V(y))}\nR1 out 0 1k\n.op\n.end\n`;
  const translated=translateNetlist(exportDeck,'ltspice');assert.ok(translated.ok,JSON.stringify(translated.diagnostics));
  near(simulate(translated.text)[0]['v(out)'],2.5,1e-8);
  for(const active of ['x','y']){
    const ac=translated.text.replace('DC 0.25 AC 1',`DC 0.25 AC ${+(active==='x')}`).replace('DC 2 AC 0',`DC 2 AC ${+(active==='y')}`).replace('.op','.ac lin 2 1k 2k');
    const out=simulate(ac)[0]['v(out)'];near(out.re,active==='x'?2:0,1e-8);near(out.im,0,1e-8);
  }
  t.diagnostic(`OP LT=${lt} EEVL=${ev.result.nodeVoltages.out}; AC gains x=2, y=0; tran=${ltTran}; feedback LT=${ltFb}, EEVL=${eeFb}`);
});

test('LTspice reference: long .func TABLE with 61 dynamic pairs', {skip:!executable,timeout:90000},(t)=>{
  const pairs=Array.from({length:61},(_,i)=>`${i/2},${(i*1.23456789).toFixed(8)}*y`).join(',');
  const common=`.func curve(x,y) {table(x,${pairs})}\nB1 out 0 V=curve(V(x),V(y))\nR1 out 0 1k\n`;
  const op=`long table\nVx x 0 DC 12.25 AC 1\nVy y 0 DC 2 AC 0\n${common}.op\n.end\n`;
  const lt=simulate(op)[0]['v(out)'],ev=runCircuitAnalysis({kind:'op',netlist:op});
  near(lt,24.5*1.23456789*2,1e-5);near(ev.result.nodeVoltages.out,lt,1e-5);
  for(const active of ['x','y']){
    const ac=op.replace('DC 12.25 AC 1',`DC 12.25 AC ${+(active==='x')}`).replace('DC 2 AC 0',`DC 2 AC ${+(active==='y')}`).replace('.op','.ac lin 2 1k 2k');
    const la=simulate(ac)[0]['v(out)'],ea=runCircuitAnalysis({kind:'ac',netlist:ac}).result;
    near(ea.magnitude.out[0],Math.hypot(la.re,la.im),1e-7);near(la.re,active==='x'?2*1.23456789*2:0,1e-7);
  }
  const tran=op.replace('Vx x 0 DC 12.25 AC 1','Vx x 0 PULSE(0 12.25 0 1u 1u 1 2)').replace('.op','.tran 1u 100u 0 1u');
  const ltTran=simulate(tran).at(-1)['v(out)'],eeTran=runCircuitAnalysis({kind:'tran',netlist:tran}).result;
  assert.ok(eeTran.converged);near(eeTran.nodeVoltages.out.at(-1),ltTran,1e-5);
  t.diagnostic(`61 pairs; OP LT=${lt} EEVL=${ev.result.nodeVoltages.out}; transient LT=${ltTran}`);
});

test('LTspice reference: E/G VALUE without equals', {skip:!executable,timeout:90000},(t)=>{
  const deck=`VALUE syntax\nV1 in 0 DC 1 AC 1\nX1 in a b cell gain=2\nR1 a 0 1k\nR2 b 0 1k\n.subckt cell p o1 o2 gain=1\n.func f(x) {gain*x}\nE1 o1 0 VALUE {f(V(p))}\nG1 0 o2 VALUE {1m*f(V(p))}\n.ends\n.op\n.end\n`;
  const lt=simulate(deck)[0],ev=runCircuitAnalysis({kind:'op',netlist:deck}).result.nodeVoltages;
  for(const n of ['a','b']){near(lt[`v(${n})`],2,1e-8);near(ev[n],lt[`v(${n})`],1e-8);}
  const ac=deck.replace('.op','.ac lin 2 1k 2k'),la=simulate(ac)[0],ea=runCircuitAnalysis({kind:'ac',netlist:ac}).result;
  for(const n of ['a','b']){near(la[`v(${n})`].re,2,1e-8);near(ea.magnitude[n][0],2,1e-8);}
  const tran=deck.replace('V1 in 0 DC 1 AC 1','V1 in 0 PULSE(0 1 0 1u 1u 1 2)').replace('.op','.tran 1u 100u 0 1u');
  const ltr=simulate(tran).at(-1),etr=runCircuitAnalysis({kind:'tran',netlist:tran}).result;
  assert.ok(etr.converged);for(const n of ['a','b'])near(etr.nodeVoltages[n].at(-1),ltr[`v(${n})`],1e-6);
  const condition='VALUE if\nE1 out 0 VALUE {if(0.25,1,2)}\nG1 0 gout VALUE {1m*if(0.5,3,4)}\nR1 out 0 1k\nR2 gout 0 1k\n.op\n.end\n';
  const lc=simulate(condition)[0],ec=runCircuitAnalysis({kind:'op',netlist:condition}).result.nodeVoltages;
  near(lc['v(out)'],2,1e-8);near(ec.out,lc['v(out)'],1e-8);near(lc['v(gout)'],3,1e-8);near(ec.gout,lc['v(gout)'],1e-8);
  t.diagnostic(`E/G OP=2, AC gain=2, transient=2; LTspice IF(0.25)=${lc['v(out)']}, IF(0.5)=${lc['v(gout)']}`);
});

test('LTspice reference: E/G VALUE current probes', {skip:!executable,timeout:90000},(t)=>{
  const deck=`EG current probes\nV1 in 0 DC 2 AC 1\nR1 in 0 1k\nE1 a 0 VALUE {-1000*I(V1)}\nG1 0 b VALUE={-I(V1)}\nE2 c 0 VALUE {1000*I(R1)}\nG2 0 d VALUE={I(R1)}\nRa a 0 1k\nRb b 0 1k\nRc c 0 1k\nRd d 0 1k\n.op\n.end\n`;
  const lt=simulate(deck)[0],ev=runCircuitAnalysis({kind:'op',netlist:deck});
  for(const n of ['a','b','c','d']){near(lt[`v(${n})`],2,1e-6);near(ev.result.nodeVoltages[n],lt[`v(${n})`],1e-6);}
  assert.ok(ev.diagnostics.some(d=>d.code==='behavioral-b-resistor-approximation'));
  const ac=deck.replace('.op','.ac lin 2 1k 2k'),la=simulate(ac)[0],ea=runCircuitAnalysis({kind:'ac',netlist:ac}).result;
  for(const n of ['a','b','c','d']){const want=['a','b'].includes(n)?1:0;near(la[`v(${n})`].re,want,1e-8);near(ea.magnitude[n][0],want,1e-8);}
  const tran=deck.replace('V1 in 0 DC 2 AC 1','V1 in 0 PULSE(0 2 0 1u 1u 1 2)').replace('.op','.tran 1u 100u 0 1u');
  const ltr=simulate(tran).at(-1),etr=runCircuitAnalysis({kind:'tran',netlist:tran}).result;assert.ok(etr.converged);
  for(const n of ['a','b','c','d'])near(etr.nodeVoltages[n].at(-1),ltr[`v(${n})`],1e-6);
  t.diagnostic('E/G I(V) and I(R): OP=2 V; AC gains 1 and 0; transient final=2 V.');
});

test('LTspice reference: behavioral LOG is natural', {skip:!executable,timeout:90000},(t)=>{
 const deck='log behavior\nV1 in 0 DC 2 AC 1\nE1 out 0 VALUE {log(V(in))}\nR1 out 0 1k\n.op\n.end\n';
 const lt=simulate(deck)[0]['v(out)'],ev=runCircuitAnalysis({kind:'op',netlist:deck}).result.nodeVoltages.out;
 near(lt,Math.log(2),1e-7);near(ev,lt,1e-7);
 const ac=deck.replace('.op','.ac lin 2 1k 2k'),la=simulate(ac)[0]['v(out)'],ea=runCircuitAnalysis({kind:'ac',netlist:ac}).result;
 near(la.re,0.5,1e-9);near(ea.magnitude.out[0],0.5,1e-9);
 const tran=deck.replace('V1 in 0 DC 2 AC 1','V1 in 0 PULSE(1 2 0 1u 1u 1 2)').replace('.op','.tran 1u 100u 0 1u');
 const ltr=simulate(tran).at(-1)['v(out)'],etr=runCircuitAnalysis({kind:'tran',netlist:tran}).result;assert.ok(etr.converged);near(etr.nodeVoltages.out.at(-1),ltr,1e-7);
 t.diagnostic(`LOG(2): OP LT=${lt} EEVL=${ev}; AC gain=0.5; transient LT=${ltr}`);
});

test('LTspice reference: nested functions expanded above 16k', {skip:!executable,timeout:90000},(t)=>{
  const pairs=Array.from({length:61},(_,i)=>`${i/2},${(i*1.23456789).toFixed(8)}`).join(',');
  const repeated=Array.from({length:30},()=> 'curve(x)').join('+');
  const net=`large expression\n.func curve(x) {table(x,${pairs})}\n.func sum(x) {${repeated}}\nV1 in 0 DC 12.25 AC 1\nB1 out 0 V=sum(V(in))\nR1 out 0 1k\n.op\n.end\n`;
  const lt=simulate(net)[0]['v(out)'],ev=runCircuitAnalysis({kind:'op',netlist:net}).result.nodeVoltages.out;
  near(ev,30*24.5*1.23456789,1e-8);near(lt,ev,5e-4);
  const ac=net.replace('.op','.ac lin 2 1k 2k'),la=simulate(ac)[0]['v(out)'],ea=runCircuitAnalysis({kind:'ac',netlist:ac}).result;
  near(la.re,30*2*1.23456789,1e-6);near(ea.magnitude.out[0],la.re,1e-6);
  const tran=net.replace('V1 in 0 DC 12.25 AC 1','V1 in 0 PULSE(0 12.25 0 1u 1u 1 2)').replace('.op','.tran 1u 100u 0 1u');
  const ltr=simulate(tran).at(-1)['v(out)'],etr=runCircuitAnalysis({kind:'tran',netlist:tran}).result;assert.ok(etr.converged);near(etr.nodeVoltages.out.at(-1),ltr,5e-4);
  t.diagnostic(`large expression OP LT=${lt} EEVL=${ev}; AC=${la.re}; transient LT=${ltr}`);
});

test('LTspice reference: G VALUE Rpar and Cpar', {skip:!executable,timeout:90000},(t)=>{
 const deck=`G parallel\nV1 in 0 DC 1 AC 1\nX1 in out cell rp=1k cp=1u\nR1 out 0 1k\n.subckt cell p o rp=2k cp=2u\nG1 0 o VALUE {1m*V(p)} Cpar={cp} Rpar={rp}\n.ends\n.op\n.end\n`;
 const lt=simulate(deck)[0]['v(out)'],ev=runCircuitAnalysis({kind:'op',netlist:deck}).result.nodeVoltages.out;
 near(lt,0.5,1e-7);near(ev,lt,1e-7);
 const ac=deck.replace('.op','.ac lin 2 100 200'),la=simulate(ac)[0]['v(out)'],ea=runCircuitAnalysis({kind:'ac',netlist:ac}).result;
 near(ea.magnitude.out[0],Math.hypot(la.re,la.im),1e-7);near(la.re,2/(4+(2*Math.PI*100*0.001)**2),1e-7);
 const tran=deck.replace('V1 in 0 DC 1 AC 1','V1 in 0 PULSE(0 1 0 1u 1u 1 2)').replace('.op','.tran 2u 5m 0 2u');
 const ltr=simulate(tran).at(-1)['v(out)'],etr=runCircuitAnalysis({kind:'tran',netlist:tran}).result;assert.ok(etr.converged);near(etr.nodeVoltages.out.at(-1),ltr,5e-4);
 t.diagnostic(`G Rpar/Cpar OP LT=${lt} EEVL=${ev}; AC=${la.re}+j${la.im}; transient LT=${ltr}`);
});

test('LTspice reference: constant same-terminal DDT', {skip:!executable,timeout:90000},(t)=>{
 const deck='DDT capacitor\nV1 in 0 DC 1 AC 1\nR1 in out 1k\nG1 out 0 VALUE {1u*ddt(V(out))}\nR2 in outb 1k\nB1 outb 0 I=1u*ddt(V(outb))\n.op\n.end\n';
 const opLt=simulate(deck)[0],opEe=runCircuitAnalysis({kind:'op',netlist:deck}).result.nodeVoltages;for(const n of ['out','outb']){near(opLt[`v(${n})`],1,1e-7);near(opEe[n],opLt[`v(${n})`],1e-7);}const op=opLt['v(out)'],eo=opEe.out;
 const ac=deck.replace('.op','.ac lin 2 1000 2000'),acLt=simulate(ac)[0],ea=runCircuitAnalysis({kind:'ac',netlist:ac}).result,la=acLt['v(out)'];
 for(const n of ['out','outb'])near(ea.magnitude[n][0],Math.hypot(acLt[`v(${n})`].re,acLt[`v(${n})`].im),1e-8);near(la.re,1/(1+(2*Math.PI)**2),1e-8);
 const tran=deck.replace('V1 in 0 DC 1 AC 1','V1 in 0 PULSE(0 1 0 1n 1n 1 2)').replace('.op','.tran 10u 1m 0 10u');
 const trLt=simulate(tran).at(-1),lt=trLt['v(out)'],ev=runCircuitAnalysis({kind:'tran',netlist:tran}).result;assert.ok(ev.converged);for(const n of ['out','outb'])near(ev.nodeVoltages[n].at(-1),trLt[`v(${n})`],0.003);near(lt,1-Math.exp(-1),0.003);
 const uic=tran.replace('.tran 10u 1m 0 10u','.tran 10u 1m 0 10u uic');
 const uicLt=simulate(uic).at(-1),uicEe=runCircuitAnalysis({kind:'tran',netlist:uic}).result;assert.ok(uicEe.converged);
 for(const n of ['out','outb'])near(uicEe.nodeVoltages[n].at(-1),uicLt[`v(${n})`],0.003);
 t.diagnostic(`OP LT=${op} EEVL=${eo}; AC LT=${la.re}+j${la.im}; transient LT=${lt} EEVL=${ev.nodeVoltages.out.at(-1)}`);
});

test('LTspice reference: controlled constant DDT', {skip:!executable,timeout:90000},(t)=>{
 const deck='controlled DDT\nV1 drive 0 DC 0 AC 1\nRin drive in 1k\nG1 out 0 VALUE {1u*ddt(V(in))}\nR1 out 0 1k\nB1 outb 0 I=1u*ddt(V(in))\nRb outb 0 1k\n.op\n.end\n';
 const opLt=simulate(deck)[0],opEe=runCircuitAnalysis({kind:'op',netlist:deck}).result.nodeVoltages,lt=opLt['v(out)'];for(const n of ['out','outb']){near(opLt[`v(${n})`],0,1e-8);near(opEe[n],opLt[`v(${n})`],1e-8);}
 const ac=deck.replace('.op','.ac lin 2 100 200'),acLt=simulate(ac)[0],la=acLt['v(out)'],ea=runCircuitAnalysis({kind:'ac',netlist:ac}).result;
 near(la.re,0,1e-9);near(la.im,-2*Math.PI*100*0.001,1e-8);for(const n of ['out','outb']){near(ea.magnitude[n][0],Math.hypot(acLt[`v(${n})`].re,acLt[`v(${n})`].im),1e-8);near(ea.phaseDeg[n][0],-90,1e-8);}
 const tran=deck.replace('V1 drive 0 DC 0 AC 1','V1 drive 0 PWL(0 0 1m 1 2m 1)').replace('.op','.tran 5u 0.5m 0 5u');
 const trLt=simulate(tran).at(-1),ltr=trLt['v(out)'],etr=runCircuitAnalysis({kind:'tran',netlist:tran}).result;assert.ok(etr.converged);near(ltr,-1,1e-5);for(const n of ['out','outb'])near(etr.nodeVoltages[n].at(-1),trLt[`v(${n})`],1e-5);
 const uic=tran.replace('.tran 5u 0.5m 0 5u','.tran 5u 0.5m 0 5u uic');
 const lu=simulate(uic).at(-1)['v(out)'];near(lu,-1,1e-5);assert.throws(()=>runCircuitAnalysis({kind:'tran',netlist:uic}),e=>e.code==='DDT_CONTROLLED_UIC_UNSUPPORTED');
 const differential='differential DDT\nVa a 0 DC 0 AC 1\nVb b 0 DC 0 AC 0.25\nG1 out 0 VALUE {1u*ddt(V(a,b))}\nR1 out 0 1k\n.ac lin 2 100 200\n.end\n';
 const ld=simulate(differential)[0]['v(out)'],ed=runCircuitAnalysis({kind:'ac',netlist:differential}).result;
 near(ld.im,-0.75*2*Math.PI*100*0.001,1e-8);near(ed.magnitude.out[0],Math.hypot(ld.re,ld.im),1e-8);near(ed.phaseDeg.out[0],-90,1e-8);
 t.diagnostic(`controlled DDT OP=${lt}, AC=${la.re}+j${la.im}, transient LT=${ltr} EEVL=${etr.nodeVoltages.out.at(-1)}`);
});
