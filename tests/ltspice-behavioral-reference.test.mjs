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
  assert.throws(()=>runCircuitAnalysis({kind:'ac',netlist:resistor}));
  t.diagnostic(`OP LT=${lo['v(out)']},${lo['v(out2)']} EEVL=${eo.out},${eo.out2}; AC LT=${la[0]['v(out)'].re}, j${la[0]['v(out2)'].im}; I(R) AC LT=${lr[0]['v(out)'].re}; transient LT=${lt['v(out)']}`);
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
