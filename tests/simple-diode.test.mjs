import test from 'node:test';
import assert from 'node:assert/strict';
import {diodeEval} from '../assets/js/circuits/diode-model.js';
import {solveNonlinearDC} from '../assets/js/circuits/nonlinear-dc.js';
import {parseNetlist} from '../assets/js/circuits/nonlinear-netlist.js';
import {createRegistry,createDocument,fromJSON,FORMAT} from '../assets/js/editor/document.js';
import {createCommandStack} from '../assets/js/editor/commands.js';
import {analogDomain,buildNetlist} from '../assets/js/editor/domains/analog.js';
import {parseNetlistText} from '../assets/js/editor/domains/analog-sync.js';
import {solveNonlinearTransient} from '../assets/js/circuits/nonlinear-transient.js';
import {solveSmallSignalAC} from '../assets/js/circuits/nonlinear-ac.js';

test('piecewise diode current and differential conductance', () => {
  const par={diodeModel:'simple',vf:0.7,ron:2,gmin:1e-12};
  assert.ok(Math.abs(diodeEval(1.1,par).i-0.2)<1e-10);
  assert.ok(Math.abs(diodeEval(1.1,par).g-0.5)<1e-10);
  assert.ok(Math.abs(diodeEval(-1,par).i)<1e-10);
});

test('simple diode and previous SPICE parameters survive netlist round trip', () => {
  const registry=createRegistry([analogDomain]),doc=createDocument({domain:'analog',registry}),stack=createCommandStack(doc);
  stack.addComponent({type:'diode',position:{x:0,y:0},params:{modelLevel:'simple-diode',vf:0.4,ron:3,is:2e-13,n:1.3}});
  const netlist=buildNetlist(doc,{layout:true}).text;
  assert.match(netlist,/EEVLSIMPLE=1 VF=400m RON=3/);
  const graph=parseNetlistText(netlist);
  assert.equal(graph.ok,true,JSON.stringify(graph.diagnostics));
  const reopened=fromJSON({format:FORMAT,...graph.state},registry),d=reopened.getComponent('D1');
  assert.equal(d.params.modelLevel,'simple-diode');
  assert.equal(d.params.vf,0.4);assert.equal(d.params.ron,3);
  assert.equal(d.params.is,2e-13);assert.equal(d.params.n,1.3);
  createCommandStack(reopened).setParam('D1','modelLevel','spice-diode');
  assert.match(buildNetlist(reopened).text,/IS=200f N=1\.3/);
  const spiceGraph=parseNetlistText(buildNetlist(reopened,{layout:true}).text);
  assert.equal(spiceGraph.ok,true,JSON.stringify(spiceGraph.diagnostics));
  const spiceDiode=spiceGraph.state.components.find(c=>c.id==='D1');
  assert.equal(spiceDiode.params.vf,0.4);assert.equal(spiceDiode.params.ron,3);
});

test('piecewise diode switches during a rectifier transient', () => {
  const text='rect\nV1 in 0 SIN(0 5 1k)\nD1 in out dm\nR1 out 0 1k\nC1 out 0 1u\n.model dm D(EEVLSIMPLE=1 VF=0.7 RON=1)\n.tran 10u 2m\n.end';
  const result=solveNonlinearTransient(text);
  assert.ok(result.converged,result.reason);
  assert.ok(Math.max(...result.nodeVoltages.out)>4.2);
});

test('piecewise diode operating point matches series circuit', () => {
  const text='test\nV1 in 0 DC 5\nR1 in out 100\nD1 out 0 dm\n.model dm D(EEVLSIMPLE=1 VF=0.7 RON=2)\n.end';
  const parsed=parseNetlist(text);
  assert.equal(parsed.diodes[0].diodeModel,'simple');
  const result=solveNonlinearDC(text);
  assert.ok(result.converged);
  assert.ok(Math.abs(result.diodes[0].i-(5-0.7)/102)<1e-8);
  const reverse=solveNonlinearDC(text.replace('DC 5','DC -5'));
  assert.ok(reverse.converged);
  assert.ok(Math.abs(reverse.diodes[0].i)<1e-9);
  const area=solveNonlinearDC(text.replace('D1 out 0 dm','D1 out 0 dm 2'));
  assert.ok(area.converged);
  assert.ok(Math.abs(area.diodes[0].i-(5-0.7)/101)<1e-8);
});

test('simple diode linearization and transient agree with its conducting resistance', () => {
  const prefix='test\nV1 in 0 DC 5 AC 1\nR1 in out 100\nD1 out 0 dm\n.model dm D(EEVLSIMPLE=1 VF=0.7 RON=2)\n';
  const ac=solveSmallSignalAC(prefix+'.ac lin 1 1k 1k\n.end');
  assert.ok(Math.abs(ac.magnitude.out[0]-2/102)<1e-8);
  const tran=solveNonlinearTransient(prefix+'.tran 1u 10u\n.end');
  assert.ok(tran.converged,tran.reason);
  assert.ok(Math.abs(tran.nodeVoltages.out.at(-1)-(0.7+2*(5-0.7)/102))<1e-7);
});
