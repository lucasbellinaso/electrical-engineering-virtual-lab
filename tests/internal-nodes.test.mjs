// Internal nodes of the LAPLACE realization: hidden in the presentation of results (internal-nodes.js), kept by the engine.
import test from 'node:test';
import assert from 'node:assert/strict';
import {LAPLACE_INTERNAL_NODE, isInternalNode, visibleNodes} from '../assets/js/circuits/internal-nodes.js';
import {expandLaplaceSources, LAPLACE_STATE_NODE} from '../assets/js/circuits/laplace-source.js';
import {acBodeSpec, tranWaveformSpec, MAX_DEFAULT_SIGNALS} from '../assets/js/circuits/analysis-figures.js';
import {runCircuitAnalysis} from '../assets/js/circuits/analysis-core.js';

const nodesOf = (text) => [...new Set(text.split('\n').filter((l) => /^[CGRE]/i.test(l)).flatMap((l) => l.split(/\s+/).slice(1, 5)))];

test('B current probe nodes are hidden only in presentation',()=>{
  const net='probe\nV1 a 0 1\nR1 a 0 1k\nB1 out 0 V=-1000*I(V1)\nR2 out 0 1k\n.end\n';
  const result=runCircuitAnalysis({kind:'op',netlist:net}).result;
  const internal=Object.keys(result.nodeVoltages).filter(n=>/^__eevl_bprobe_/i.test(n));
  assert.equal(internal.length,1);
  assert.equal(isInternalNode(internal[0]),true);
  assert.ok(!visibleNodes(Object.keys(result.nodeVoltages)).includes(internal[0]));
});

test('B resistor probe intermediate nodes are hidden only in presentation',()=>{
  const net='probe\nV1 a 0 1\nR1 a 0 1k\nB1 out 0 V=1000*I(R1)\nR2 out 0 1k\n.end\n';
  const nodes=Object.keys(runCircuitAnalysis({kind:'op',netlist:net}).result.nodeVoltages);
  const internal=nodes.filter(n=>/^__eevl_(?:bprobe|rnode)_/i.test(n));
  assert.equal(internal.length,2);
  for(const node of internal){assert.ok(isInternalNode(node));assert.ok(!visibleNodes(nodes).includes(node));}
});

test('the pattern matches every node the LAPLACE realization generates (states, summing node, collision suffix) and nothing else', () => {
  // (s+2)/(s^2+3s+2): two states and a summing node (C and D terms); a user token named like a state forces the suffix
  const x = expandLaplaceSources('t\nV1 a 0 1\nE1 o 0 LAPLACE {v(a)} = {(2*s+1)/(s^2+3*s+2)}\nR9 __eevl_lap_e1_x1 0 1\nR1 o 0 1\n.end\n');
  const generated = nodesOf(x.text).filter((n) => n.startsWith('__eevl_lap_'));
  assert.ok(generated.includes('__eevl_lap_e1_x1_1') && generated.includes('__eevl_lap_e1_x2') && generated.includes('__eevl_lap_e1_y'), generated.join(' '));
  for (const n of generated) if (n !== '__eevl_lap_e1_x1') assert.ok(isInternalNode(n), n);
  for (const n of ['a', 'o', '0', 'n001', '__eevl_op_1', '__eevl_d1_junction', 'eevl_lap_e1_x1', '__eevl_lap_', 'x1', 'out_y']) assert.equal(isInternalNode(n), false, n);
  assert.ok(LAPLACE_INTERNAL_NODE.test('__EEVL_LAP_E1_X3'));
  assert.equal(isInternalNode(undefined), false);
  assert.deepEqual(visibleNodes(['a', '__eevl_lap_e1_x1', 'o', '__eevl_lap_e1_y']), ['a', 'o']);
  assert.deepEqual(visibleNodes(undefined), []);
  // the DC-reference exemption of the state nodes also covers the collision suffix (it used to fail with SINGULAR_MATRIX)
  assert.ok(LAPLACE_STATE_NODE.test('__eevl_lap_e1_x1_1'));
  const op = runCircuitAnalysis({kind: 'op', netlist: 't\nV1 a 0 1\nE1 o 0 LAPLACE {v(a)} = {1/(s+1)}\nR9 __eevl_lap_e1_x1 0 1\nR1 o 0 1\n.end\n'}).result;
  assert.ok(Math.abs(op.nodeVoltages.o - 1) < 1e-12 && op.nodeVoltages.__eevl_lap_e1_x1 === 0);
});

test('the engine keeps the internal nodes; the default figure signals leave them out (an explicit request still draws them)', () => {
  const net = 't\nV1 a 0 DC 1 AC 1\nR1 a 0 1k\nE1 o 0 LAPLACE {v(a)} = {(2*s+1)/(s^2+3*s+2)}\nR2 o 0 1k\n';
  const op = runCircuitAnalysis({kind: 'op', netlist: net + '.end\n'}).result;
  assert.ok(Object.keys(op.nodeVoltages).some(isInternalNode), Object.keys(op.nodeVoltages).join(' '));
  assert.ok(Math.abs(op.nodeVoltages.o - 0.5) < 1e-12);
  const tr = runCircuitAnalysis({kind: 'tran', netlist: net + '.tran 1m 10m\n.end\n'}).result;
  assert.ok(tr.nodes.some(isInternalNode));
  const t = tranWaveformSpec(tr);
  assert.deepEqual(t.shown, visibleNodes(tr.nodes.filter((n) => n !== '0')).slice(0, MAX_DEFAULT_SIGNALS));
  assert.equal(t.shown.some(isInternalNode), false);
  assert.equal(t.hidden, 0);
  assert.deepEqual(tranWaveformSpec(tr, {signals: ['__eevl_lap_e1_x1']}).shown, ['__eevl_lap_e1_x1']);
  const ac = {frequencies: [1, 10], nodes: ['a', '__eevl_lap_e1_x1', 'o'], magnitudeDb: {a: [0, 0], o: [1, 2], __eevl_lap_e1_x1: [3, 4]}, phaseDeg: {a: [0, 0], o: [0, 0], __eevl_lap_e1_x1: [0, 0]}};
  assert.deepEqual(acBodeSpec(ac).shown, ['a', 'o']);
});

test('controlled DDT auxiliary nodes remain in results but are hidden in presentation',()=>{
  for(const net of [
    'controlled\nV1 in 0 1\nG1 out 0 VALUE {1u*ddt(V(in))}\nR1 out 0 1k\n.end\n',
    'controlled subckt\nV1 in 0 1\nX1 in out cell\n.subckt cell p q\nG1 q 0 VALUE {1u*ddt(V(p))}\nR1 q 0 1k\n.ends\n.end\n'
  ]){
    const nodes=Object.keys(runCircuitAnalysis({kind:'op',netlist:net}).result.nodeVoltages);
    const internal=nodes.filter(n=>/__eevl_ddt_\d+_[ab]$/i.test(n));assert.equal(internal.length,2,JSON.stringify(nodes));
    for(const n of internal){assert.ok(isInternalNode(n));assert.ok(!visibleNodes(nodes).includes(n));}
  }
});
