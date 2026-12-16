import test from 'node:test';
import assert from 'node:assert/strict';
import {createRegistry,createDocument,fromJSON,FORMAT} from '../assets/js/editor/document.js';
import {createCommandStack} from '../assets/js/editor/commands.js';
import {analogDomain,buildNetlist} from '../assets/js/editor/domains/analog.js';
import {applyNetlistText,parseNetlistText} from '../assets/js/editor/domains/analog-sync.js';
import {runCircuitAnalysis} from '../assets/js/circuits/analysis-core.js';
import {blockGlyph,BEHAVIORAL_CURRENT_TYPE} from '../assets/js/editor/domains/analog-blocks.js';
const near=(a,b,t=1e-8)=>assert.ok(Math.abs(a-b)<t,`${a} != ${b}`);
function open(text){const registry=createRegistry([analogDomain]),doc=createDocument({domain:'analog',registry}),stack=createCommandStack(doc);const r=applyNetlistText(stack,text,{keepNodeNames:true});assert.ok(r.ok,JSON.stringify(r.diagnostics));return {registry,doc,stack};}
function op(text){return runCircuitAnalysis({kind:'op',netlist:text}).result.nodeVoltages;}
test('current B in editor preserves floating terminals, Rpar/Cpar and AC through graph roundtrip',()=>{
 const text=`current B\nV1 in 0 DC 1 AC 1\nV2 ref 0 DC 1\nB1 out ref I=1m*V(in) Rpar=2k Cpar=1u\nR1 out ref 2k\n.ac lin 2 100 200\n.end\n`;
 const {doc,registry}=open(text),component=doc.getComponent('G_eevl_B1');
 assert.equal(component.type,BEHAVIORAL_CURRENT_TYPE);assert.equal(blockGlyph(component.type,component.params),'i=f(v)');
 const rebuilt=buildNetlist(doc,{layout:true}).text;
 assert.match(rebuilt,/^G_eevl_B1 out ref VALUE=\{1m\*V\(in\)\}$/im);
 assert.match(rebuilt,/^R_eevl_B1 out ref 2k$/im);assert.match(rebuilt,/^C_eevl_B1 out ref 1u$/im);
 const original=op(text),converted=op(rebuilt);near(original.out,0);near(converted.out,original.out);near(converted.ref,1);
 const a=runCircuitAnalysis({kind:'ac',netlist:text}).result,b=runCircuitAnalysis({kind:'ac',netlist:rebuilt}).result;
 for(let i=0;i<2;i++){near(b.phasors.out.re[i],a.phasors.out.re[i]);near(b.phasors.out.im[i],a.phasors.out.im[i]);}
 const r=parseNetlistText(rebuilt);assert.ok(r.ok,JSON.stringify(r.diagnostics));assert.equal(buildNetlist(fromJSON({format:FORMAT,...r.state},registry),{layout:true}).text,rebuilt);
});
test('current B keeps I(V) sense sign and change of source polarity',()=>{
 const make=reverse=>`sense\nV1 in 0 1\nVs ${reverse?'mid in':'in mid'} 0\nR1 mid 0 1k\nB1 out 0 I=I(Vs)\nR2 out 0 1k\n.end\n`;
 for(const [reverse,want] of [[false,-1],[true,1]]){const text=make(reverse),{doc}=open(text),net=buildNetlist(doc).text;near(op(text).out,want);near(op(net).out,want);assert.match(net,/G_eevl_B1/);}
});
test('G current source metadata cannot be interpreted as voltage block',()=>{
 const r=parseNetlistText('mismatch\nV1 a 0 1\nG1 out 0 VALUE={v(a)}\nR1 out 0 1k\n* @block G1 math_gain gainK=1\n.end\n');
 assert.ok(r.ok,JSON.stringify(r.diagnostics));assert.equal(r.state.components.find(c=>c.id==='G1').type,BEHAVIORAL_CURRENT_TYPE);assert.ok(r.diagnostics.some(d=>d.code==='block-mismatch'));
});

test('editing current expression keeps type and restores it on undo and redo',()=>{
 const {doc,stack}=open('edit\nV1 in 0 1\nB1 out 0 I=1m*V(in)\nR1 out 0 1k\n.end\n');
 const id='G_eevl_B1';near(op(buildNetlist(doc).text).out,-1);
 stack.setParam(id,'expr','2m*v(in1)');near(op(buildNetlist(doc).text).out,-2);
 stack.undo();near(op(buildNetlist(doc).text).out,-1);
 stack.redo();near(op(buildNetlist(doc).text).out,-2);
});
