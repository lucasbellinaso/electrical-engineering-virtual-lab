import test from 'node:test';
import assert from 'node:assert/strict';
import {createRegistry,createDocument,fromJSON,FORMAT} from '../assets/js/editor/document.js';
import {createCommandStack} from '../assets/js/editor/commands.js';
import {analogDomain,buildNetlist} from '../assets/js/editor/domains/analog.js';
import {applyNetlistText,parseNetlistText} from '../assets/js/editor/domains/analog-sync.js';
import {runCircuitAnalysis} from '../assets/js/circuits/analysis-core.js';
import {isInternalNode} from '../assets/js/circuits/internal-nodes.js';

const near=(a,b,t=1e-8)=>assert.ok(Math.abs(a-b)<t,`${a} != ${b}`);
const net=`controlled DDT
V1 drive 0 DC 0 AC 1
Rin drive in 1k
G1 out 0 VALUE {1u*ddt(V(in))}
R1 out 0 1k
.ac lin 2 100 200
.end
`;

test('controlled DDT preserves AC and transient across editor graph and serialization',()=>{
  const registry=createRegistry([analogDomain]),doc=createDocument({domain:'analog',registry}),stack=createCommandStack(doc);
  const opened=applyNetlistText(stack,net,{keepNodeNames:true});assert.ok(opened.ok,JSON.stringify(opened.diagnostics));
  const cap=doc.getComponent('C_eevl_ddt_1'),source=doc.getComponent('F_eevl_ddt_1');
  assert.equal(cap.params.measureI,true);assert.equal(source.params.signal,'I(C_eevl_ddt_1)');
  const rebuilt=buildNetlist(doc,{layout:true}).text,ac=runCircuitAnalysis({kind:'ac',netlist:rebuilt}).result;
  const op=runCircuitAnalysis({kind:'op',netlist:rebuilt}).result;assert.ok(Object.keys(op.nodeVoltages).some(n=>/^ip_c_eevl_ddt_/i.test(n)&&isInternalNode(n)));
  near(ac.phasors.out.re[0],0);near(ac.phasors.out.im[0],-2*Math.PI*100*0.001);
  const tran=rebuilt.replace(/V1 (\S+) (\S+) DC 0 AC 1/i,'V1 $1 $2 PWL(0 0 1m 1 2m 1)').replace('.end','.tran 5u 0.5m 0 5u\n.end');
  const tr=runCircuitAnalysis({kind:'tran',netlist:tran}).result;assert.ok(tr.converged);near(tr.nodeVoltages.out.at(-1),-1,1e-5);
  const uic=tran.replace('.tran 5u 0.5m 0 5u','.tran 5u 0.5m 0 5u uic');assert.throws(()=>runCircuitAnalysis({kind:'tran',netlist:uic}),e=>e.code==='DDT_CONTROLLED_UIC_UNSUPPORTED');
  assert.throws(()=>runCircuitAnalysis({kind:'tran',netlist:uic.replace(' uic\n',' uic ; comment\n')}),e=>e.code==='DDT_CONTROLLED_UIC_UNSUPPORTED');
  const parsed=parseNetlistText(rebuilt);assert.ok(parsed.ok,JSON.stringify(parsed.diagnostics));
  const reopened=fromJSON({format:FORMAT,...parsed.state},registry);assert.equal(buildNetlist(reopened,{layout:true}).text,rebuilt);
  stack.setParam('C_eevl_ddt_1','measureI',false);assert.throws(()=>buildNetlist(doc),{code:'invalid-control'});
  stack.undo();assert.doesNotThrow(()=>buildNetlist(doc));
});

test('controlled DDT in distinct instances survives editor import',()=>{
  const text=`scoped DDT\nV1 in 0 DC 0 AC 1\nX1 in a cell cap=1u\nX2 in b cell cap=2u\n.subckt cell control out cap=1n\nG1 out 0 VALUE {cap*ddt(V(control))}\nR1 out 0 1k\n.ends\n.ac lin 2 100 200\n.end\n`;
  const registry=createRegistry([analogDomain]),doc=createDocument({domain:'analog',registry}),stack=createCommandStack(doc);
  const opened=applyNetlistText(stack,text,{keepNodeNames:true});assert.ok(opened.ok,JSON.stringify(opened.diagnostics));
  const rebuilt=buildNetlist(doc,{layout:true}).text,ac=runCircuitAnalysis({kind:'ac',netlist:rebuilt}).result;
  near(ac.phasors.a.im[0],-2*Math.PI*100*0.001);near(ac.phasors.b.im[0],-2*Math.PI*100*0.002);
});
