import test from 'node:test';
import assert from 'node:assert/strict';
import {expandNetlistText} from '../assets/js/circuits/netlist-expand.js';
import {runCircuitAnalysis} from '../assets/js/circuits/analysis-core.js';
import {translateNetlist} from '../assets/js/circuits/netlist-dialect.js';
const near=(actual,expected,tol=1e-8)=>assert.ok(Math.abs(actual-expected)<=tol,`${actual} != ${expected}`);
const errors=r=>r.diagnostics.filter(x=>x.severity==='error').map(x=>x.code);

test('B resistor current has SPICE orientation, private instance scope and shared probes',()=>{
 const text=`I(R)\nV1 in 0 1\nX1 in a cell r=1k\nX2 in b cell r=2k\n.subckt cell p q r=1k\nR1 p 0 {r}\nB1 q 0 V=1k*(I(R1)+I(R1))\nR2 q 0 1k\n.ends\n.end\n`;
 const expanded=expandNetlistText(text);assert.deepEqual(errors(expanded),[]);
 assert.equal((expanded.text.match(/^V_eevl_rprobe_/gim)??[]).length,2);
 assert.equal((expanded.text.match(/^H_eevl_bprobe_/gim)??[]).length,2);
 const run=runCircuitAnalysis({kind:'op',netlist:text});near(run.result.nodeVoltages.a,2);near(run.result.nodeVoltages.b,1);
 assert.ok(run.diagnostics.some(d=>d.code==='behavioral-b-resistor-approximation'));
 const reversed=text.replace('R1 p 0 {r}','R1 0 p {r}');near(runCircuitAnalysis({kind:'op',netlist:reversed}).result.nodeVoltages.a,-2);
});

test('AC freezes only resistor-current contribution, retaining direct voltage derivative',()=>{
 const text='mixed\nV1 in 0 DC 2 AC 1\nR1 in 0 1k\nB1 out 0 V=1k*V(in)*I(R1)\nR2 out 0 1k\n.ac lin 1 1k 1k\n.end\n';
 const {result}=runCircuitAnalysis({kind:'ac',netlist:text});near(result.operatingPoint.nodeVoltages.out,4);near(result.phasors.out.re[0],2);near(result.phasors.out.im[0],0);
});

test('resistor current follows transient and instantaneous feedback approximation',()=>{
 const net='feedback\nV1 in 0 DC 1\nR1 in out 1k\nB1 out 0 V=500*I(R1)\nR2 out 0 1k\n.end\n';
 const r=runCircuitAnalysis({kind:'op',netlist:net});near(r.result.nodeVoltages.out,1/3);assert.ok(r.diagnostics.some(d=>d.code==='behavioral-b-resistor-approximation'));
 const transient=net.replace('V1 in 0 DC 1','V1 in 0 PULSE(0 1 0 1u 1u 1m 2m)').replace('.end','.tran 10u 0.5m\n.end');
 near(runCircuitAnalysis({kind:'tran',netlist:transient}).result.nodeVoltages.out.at(-1),1/3,1e-5);
});

test('.step element or parameter recomputes resistor-current probe without stale gain',()=>{
 for(const step of ['.step R1 list 1k 2k','.step param r list 1k 2k']){
  const text=`steps\n.param r=1k\nV1 in 0 1\nR1 in 0 {r}\nB1 out 0 V=1k*I(R1)\nR2 out 0 1k\n${step}\n.end\n`;
  const r=runCircuitAnalysis({kind:'op',netlist:text});near(r.steps.runs[0].result.nodeVoltages.out,1);near(r.steps.runs[1].result.nodeVoltages.out,0.5);
  for(const x of r.steps.runs)assert.ok(x.diagnostics.some(d=>d.code==='behavioral-b-resistor-approximation'));
 }
});

test('resistor probes reject ambiguous, missing and modeled resistors and avoid generated names',()=>{
 for(const source of ['R1 a 0 mod\n.model mod R(R=1k)','R1 a 0 1k TC=0','R1 a 0 1k\nr1 a 0 1k','']){
  const r=expandNetlistText(`bad\n${source}\nB1 out 0 V=I(R1)\n.end\n`);assert.ok(errors(r).includes('behavioral-b-current'),JSON.stringify(r.diagnostics));
 }
 const r=expandNetlistText('names\nV1 a 0 1\nR1 a 0 1k\nR2 __eevl_rnode_1 0 1k\nB1 out 0 V=I(R1)\n.end\n');
 assert.deepEqual(errors(r),[]);assert.match(r.text,/V_eevl_rprobe_2/);
 const out=translateNetlist(r.text,'ltspice');assert.equal(out.ok,false);assert.ok(out.diagnostics.some(d=>d.severity==='error'));
});

test('E/G VALUE current probes preserve polarity and instance scope',()=>{
  const net=`EG probes\nX1 a b cell gain=1\nX2 c d cell gain=2\n.subckt cell outv outi gain=1\nV1 p 0 1\nR1 p 0 1k\nE1 outv 0 VALUE {-1000*gain*I(V1)}\nG1 0 outi VALUE={gain*I(R1)}\nR2 outv 0 1k\nR3 outi 0 1k\n.ends\n.end\n`;
  const r=runCircuitAnalysis({kind:'op',netlist:net});
  for(const [node,value] of [['a',1],['b',1],['c',2],['d',2]])near(r.result.nodeVoltages[node],value);
  assert.ok(r.diagnostics.some(d=>d.code==='behavioral-b-resistor-approximation'));
  const unknown=expandNetlistText('invalid\nE1 out 0 VALUE={I(D1)}\n.end\n');
  assert.ok(unknown.diagnostics.some(d=>d.code==='behavioral-b-current'&&d.severity==='error'));
});
