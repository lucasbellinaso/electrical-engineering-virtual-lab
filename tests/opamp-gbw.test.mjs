import test from 'node:test';
import assert from 'node:assert/strict';
import {solveLinearDC} from '../assets/js/circuits/linear-netlist.js';
import {solveLinearAC} from '../assets/js/circuits/linear-ac.js';
import {solveLinearTransient} from '../assets/js/circuits/linear-transient.js';
import {solveSmallSignalAC} from '../assets/js/circuits/nonlinear-ac.js';
import {solveNonlinearTransient} from '../assets/js/circuits/nonlinear-transient.js';
import {opampBode} from '../assets/js/circuits/opamp-gbw.js';
import {createRegistry,createDocument,fromJSON,FORMAT} from '../assets/js/editor/document.js';
import {createCommandStack} from '../assets/js/editor/commands.js';
import {analogDomain,buildNetlist} from '../assets/js/editor/domains/analog.js';
import {parseNetlistText} from '../assets/js/editor/domains/analog-sync.js';

test('one-pole op amp has the requested DC gain and pole', () => {
  const base='amp\nV1 in 0 DC 1 AC 1\nE1 out 0 in 0 100 GBW=100k\nR1 out 0 1k\n';
  const dc=solveLinearDC(base+'.end');
  assert.ok(Math.abs(dc.nodes.find(n=>n.name==='out').voltage-100)<1e-7);
  const ac=solveLinearAC(base+'.ac lin 1 1k 1k\n.end');
  assert.ok(Math.abs(ac.magnitude.out[0]-100/Math.SQRT2)<1e-7);
});

test('negative feedback increases bandwidth as expected', () => {
  const text='feedback\nV1 in 0 DC 0 AC 1\nE1 out 0 in fb 100 GBW=100k\nR1 out fb 9k\nR2 fb 0 1k\n.ac lin 1 11k 11k\n.end';
  const ac=solveLinearAC(text);
  const expected=(100/11)/Math.SQRT2;
  assert.ok(Math.abs(ac.magnitude.out[0]-expected)<1e-7);
});

test('internal amplifier nodes and components avoid user name collisions', () => {
  const text='collision\nV1 in 0 DC 1 AC 1\nE1 out 0 in 0 100 GBW=100k\nR__eevl_op_1 __eevl_op_1 0 1k\nR1 out 0 1k\n.ac lin 1 1k 1k\n.end';
  const ac=solveLinearAC(text);
  assert.ok(Math.abs(ac.magnitude.out[0]-100/Math.SQRT2)<1e-7);
  assert.ok(ac.nodes.includes('__eevl_op_1'));
});

test('op amp GBW and topology survive netlist conversion', () => {
  const registry=createRegistry([analogDomain]),doc=createDocument({domain:'analog',registry}),stack=createCommandStack(doc);
  stack.addComponent({type:'opamp_no_power',position:{x:0,y:0},params:{symbolStyle:'opamp-unmarked',modelLevel:'gbw-opamp',gain:100,gbw:1e5}});
  const text=buildNetlist(doc,{layout:true}).text;
  assert.match(text,/100 GBW=100k/);
  const graph=parseNetlistText(text);
  assert.equal(graph.ok,true,JSON.stringify(graph.diagnostics));
  assert.ok(!graph.diagnostics.some(d=>d.code==='bad-layout'),JSON.stringify(graph.diagnostics));
  const op=fromJSON({format:FORMAT,...graph.state},registry).getComponent('E1');
  assert.equal(op.params.modelLevel,'gbw-opamp');assert.equal(op.params.gbw,1e5);assert.equal(op.params.gain,100);
  assert.equal(op.params.symbolStyle,'opamp-unmarked');
  const edited=parseNetlistText(text.replace(/ GBW=100k/,''));
  assert.equal(edited.ok,true,JSON.stringify(edited.diagnostics));
  assert.equal(edited.state.components.find(c=>c.id==='E1').params.modelLevel,'gain-opamp');
});

test('one-pole amplifier works in a nonlinear circuit', () => {
  const net='amp\nV1 in 0 DC 1m AC 1\nE1 out 0 in 0 100 GBW=100k\nR1 out 0 1k\nD1 out 0 dm\n.model dm D(IS=1e-14)\n.ac lin 1 1k 1k\n.end';
  const result=solveSmallSignalAC(net);
  assert.ok(Math.abs(result.magnitude.out[0]-100/Math.SQRT2)<1e-7);
  const tran=solveNonlinearTransient(net.replace('.ac lin 1 1k 1k','.tran 1u 20u'));
  assert.ok(tran.converged,tran.reason);
  assert.ok(Math.abs(tran.nodeVoltages.out.at(-1)-0.1)<1e-7);
});

test('open-loop Bode matches the analytical pole', () => {
  const result=opampBode(100,100000),i=result.frequencies.findIndex(f=>f>=1000);
  assert.ok(Math.abs(result.magnitudeDb.gain[i]-(40-10*Math.log10(1+(result.frequencies[i]/1000)**2)))<1e-9);
  assert.ok(Math.abs(result.phaseDeg.gain[i]+Math.atan(result.frequencies[i]/1000)*180/Math.PI)<1e-9);
});

test('one-pole op amp transient follows the first-order response', () => {
  const net='amp\nV1 in 0 PULSE(0 1 1u 1n 1n 1 2)\nE1 out 0 in 0 100 GBW=100k\nR1 out 0 1k\n.tran 1u 1m\n.end';
  const result=solveLinearTransient(net,{hmax:1e-6});
  assert.ok(result.converged,result.reason);
  const k=result.time.findIndex(t=>t>=0.00016);
  assert.ok(Math.abs(result.nodeVoltages.out[k]-100*(1-Math.exp(-2*Math.PI*1000*(result.time[k]-1.0005e-6))))<1);
  assert.throws(()=>solveLinearTransient(net.replace('.tran 1u 1m','.tran 1u 1m uic')),e=>e.code==='NETLIST_UNSUPPORTED'&&/UIC/.test(e.message));
});
