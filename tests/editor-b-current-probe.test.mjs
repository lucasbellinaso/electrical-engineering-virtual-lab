import test from 'node:test';
import assert from 'node:assert/strict';
import {createRegistry, createDocument, fromJSON, FORMAT} from '../assets/js/editor/document.js';
import {createCommandStack} from '../assets/js/editor/commands.js';
import {analogDomain, buildNetlist} from '../assets/js/editor/domains/analog.js';
import {applyNetlistText, parseNetlistText} from '../assets/js/editor/domains/analog-sync.js';
import {runCircuitAnalysis} from '../assets/js/circuits/analysis-core.js';

const circuit=`B current probe
V1 in 0 DC 1 AC 1 90
R1 in 0 1k
B1 out 0 V=1000*I(V1)
R2 out 0 1k
.ac lin 2 1k 2k
.end
`;
function open(text=circuit){
  const registry=createRegistry([analogDomain]),doc=createDocument({domain:'analog',registry}),stack=createCommandStack(doc);
  const r=applyNetlistText(stack,text,{keepNodeNames:true});assert.ok(r.ok,JSON.stringify(r.diagnostics));
  return {registry,doc,stack};
}
const near=(a,b,t=1e-8)=>assert.ok(Math.abs(a-b)<t,`${a} != ${b}`);

test('B probe survives graph, serialization, reopening and OP/AC/transient',()=>{
  const {doc,registry}=open(), text=buildNetlist(doc,{layout:true}).text;
  assert.match(text,/^H_eevl_bprobe_1 \S+ 0 VIP_V1 1$/im);
  assert.match(text,/^VIP_V1 /im);
  const parsed=parseNetlistText(text);assert.ok(parsed.ok,JSON.stringify(parsed.diagnostics));
  const reopened=fromJSON({format:FORMAT,...parsed.state},registry);
  assert.equal(buildNetlist(reopened,{layout:true}).text,text);
  const op=runCircuitAnalysis({kind:'op',netlist:text}).result;near(op.nodeVoltages.out,-1);
  const ac=runCircuitAnalysis({kind:'ac',netlist:text}).result;near(ac.phasors.out.re[0],0);near(ac.phasors.out.im[0],-1);
  const tran=runCircuitAnalysis({kind:'tran',netlist:text.replace('.end','.tran 1u 20u\n.end')}).result;
  assert.ok(tran.converged);near(tran.nodeVoltages.out.at(-1),-1);
});

test('B probe dependency cannot silently disappear on edit, rename or deletion',()=>{
  const {doc,stack}=open();
  stack.setParam('V1','measureI',false);
  assert.throws(()=>buildNetlist(doc),{code:'invalid-control'});
  stack.undo();assert.doesNotThrow(()=>buildNetlist(doc));
  stack.renameComponent('V1','V2');assert.throws(()=>buildNetlist(doc),{code:'invalid-control'});
  stack.undo();assert.doesNotThrow(()=>buildNetlist(doc));
  stack.removeComponent('V1');assert.throws(()=>buildNetlist(doc),{code:'invalid-control'});
  stack.undo();assert.doesNotThrow(()=>buildNetlist(doc));
  stack.redo();assert.throws(()=>buildNetlist(doc),{code:'invalid-control'});
});

test('B probes from independent subcircuit instances keep their own measured source',()=>{
  const text=`nested probes
V1 a 0 DC 1
V2 b 0 DC -2
X1 a out1 cell
X2 b out2 cell
.subckt cell p o
Vs p mid 0
R1 mid 0 1k
B1 o 0 V=1k*I(Vs)
R2 o 0 1k
.ends
.end
`;
  const {doc}=open(text), net=buildNetlist(doc).text;
  const op=runCircuitAnalysis({kind:'op',netlist:net}).result;
  near(op.nodeVoltages.out1,1);near(op.nodeVoltages.out2,-2);
  const r=parseNetlistText(buildNetlist(doc,{layout:true}).text);assert.ok(r.ok,JSON.stringify(r.diagnostics));
});
