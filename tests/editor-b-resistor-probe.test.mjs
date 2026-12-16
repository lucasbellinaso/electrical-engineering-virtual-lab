import test from 'node:test';
import assert from 'node:assert/strict';
import {createRegistry,createDocument,fromJSON,FORMAT} from '../assets/js/editor/document.js';
import {createCommandStack} from '../assets/js/editor/commands.js';
import {analogDomain,buildNetlist} from '../assets/js/editor/domains/analog.js';
import {applyNetlistText,parseNetlistText} from '../assets/js/editor/domains/analog-sync.js';
import {runCircuitAnalysis} from '../assets/js/circuits/analysis-core.js';

const near=(a,b,t=1e-8)=>assert.ok(Math.abs(a-b)<t,`${a} != ${b}`);
const net=`B resistor probe
V1 in 0 DC 2 AC 1
R1 in 0 1k
B1 out 0 V=1k*V(in)*I(R1)
R2 out 0 1k
.ac lin 2 1k 2k
.end
`;
function open(text=net){
  const registry=createRegistry([analogDomain]),doc=createDocument({domain:'analog',registry}),stack=createCommandStack(doc);
  const result=applyNetlistText(stack,text,{keepNodeNames:true});
  assert.ok(result.ok,JSON.stringify(result.diagnostics));
  assert.ok(result.diagnostics.some(d=>d.code==='behavioral-b-resistor-approximation'));
  return {registry,doc,stack};
}

test('B resistor probe preserves current and quasi-static AC through graph and serialization',()=>{
  const {doc,registry}=open(), rebuilt=buildNetlist(doc,{layout:true}).text;
  assert.match(rebuilt,/EEVL_IR\s*\(/i);
  const op=runCircuitAnalysis({kind:'op',netlist:rebuilt}).result;
  near(op.nodeVoltages.out,4);
  const ac=runCircuitAnalysis({kind:'ac',netlist:rebuilt}).result;
  near(ac.phasors.out.re[0],2);near(ac.phasors.out.im[0],0);
  const tran=runCircuitAnalysis({kind:'tran',netlist:rebuilt.replace('.end','.tran 1u 20u\n.end')}).result;
  assert.ok(tran.converged);near(tran.nodeVoltages.out.at(-1),4);
  const parsed=parseNetlistText(rebuilt);assert.ok(parsed.ok,JSON.stringify(parsed.diagnostics));
  assert.ok(parsed.diagnostics.some(d=>d.code==='behavioral-b-resistor-approximation'),JSON.stringify(parsed.diagnostics));
  const reopened=fromJSON({format:FORMAT,...parsed.state},registry);
  assert.equal(buildNetlist(reopened,{layout:true}).text,rebuilt);
  const again=runCircuitAnalysis({kind:'op',netlist:rebuilt});
  assert.ok(again.diagnostics.some(d=>d.code==='behavioral-b-resistor-approximation'));
});

test('B resistor probe follows resistor value when the editor netlist is stepped',()=>{
  const stepped=net.replace('.end','.step R1 list 1k 2k\n.end');
  const {doc}=open(stepped),rebuilt=buildNetlist(doc,{layout:true}).text;
  const result=runCircuitAnalysis({kind:'op',netlist:rebuilt});
  assert.equal(result.steps.runs.length,2);
  near(result.steps.runs[0].result.nodeVoltages.out,4);
  near(result.steps.runs[1].result.nodeVoltages.out,2);
});

test('B resistor probe keeps its dependency when resistor is edited, removed or renamed',()=>{
  const {doc,stack}=open();
  assert.equal(doc.getComponent('R1').params.measureI,true);
  assert.equal(doc.getComponent('H_eevl_bprobe_1').params.signal,'I(R1)');
  stack.setParam('R1','value',2000);near(runCircuitAnalysis({kind:'op',netlist:buildNetlist(doc).text}).result.nodeVoltages.out,2);
  stack.setParam('R1','measureI',false);assert.throws(()=>buildNetlist(doc),{code:'invalid-control'});
  stack.undo();assert.doesNotThrow(()=>buildNetlist(doc));
  stack.renameComponent('R1','R3');assert.throws(()=>buildNetlist(doc),{code:'invalid-control'});
  stack.undo();assert.doesNotThrow(()=>buildNetlist(doc));
  stack.removeComponent('R1');assert.throws(()=>buildNetlist(doc),{code:'invalid-control'});
  stack.undo();assert.doesNotThrow(()=>buildNetlist(doc));
  stack.redo();assert.throws(()=>buildNetlist(doc),{code:'invalid-control'});
});

test('B resistor probe refuses collisions with editor measurement card or node',()=>{
  for(const extra of ['VIP_R1 other 0 DC 1','R3 ip_R1 0 1k']){
    const result=parseNetlistText(net.replace('.end',`${extra}\n.end`));
    assert.equal(result.ok,false);
    assert.ok(result.diagnostics.some(d=>d.code==='resistor-probe-collision'),JSON.stringify(result.diagnostics));
  }
});
