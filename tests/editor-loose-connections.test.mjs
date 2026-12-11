// A wire that looks connected must be connected, and a node left without a DC path to ground must be reported, not simulated as ~1e9 V.
// commands.js joinFreeEnds; circuits/dc-path.js nodesWithoutDcPath; editor/domains/analog.js diagnostic `no-dc-path`.
import test from 'node:test';
import assert from 'node:assert/strict';
import {createRegistry, createDocument} from '../assets/js/editor/document.js';
import {createCommandStack} from '../assets/js/editor/commands.js';
import {analogDomain, buildNetlist} from '../assets/js/editor/domains/analog.js';
import {nodesWithoutDcPath} from '../assets/js/circuits/dc-path.js';
import {runCircuitAnalysis} from '../assets/js/circuits/analysis-core.js';

const P = (componentId, portId) => ({componentId, portId});
const setup = () => { const registry = createRegistry([analogDomain]); const doc = createDocument({domain: 'analog', registry}); return {doc, cs: createCommandStack(doc)}; };
/** I1 (1 mA) into R1 to a ground rail; R1's lower wire ends as a free point on the rail's interior (looks connected, is not). */
function railCircuit() {
  const {doc, cs} = setup();
  cs.addComponent({type: 'isource', position: {x: 0, y: 100}, params: {dc: 1e-3}});   // minus (20,100) top, plus (20,160) bottom
  cs.addComponent({type: 'resistor', position: {x: 200, y: 100}, rotation: 90});   // a (190,100), b (190,160)
  cs.addComponent({type: 'ground', position: {x: 10, y: 300}});                       // gnd (20,300)
  cs.addWire({from: P('I1', 'plus'), to: {point: {x: 300, y: 250}}, vertices: [{x: 20, y: 250}]});
  cs.addWire({from: P('GND1', 'gnd'), to: {point: {x: 20, y: 250}}});
  cs.addWire({from: P('I1', 'minus'), to: P('R1', 'a')});
  const loose = cs.addWire({from: P('R1', 'b'), to: {point: {x: 190, y: 250}}});
  return {doc, cs, loose};
}

test('nodesWithoutDcPath: resistors, sources and meters', () => {
  const broken = 't\nI1 0 N1 DC 1m\nR1 N1 N002 1k\nR2 N1 N002 1k\nRVM1 N1 0 1t\n.end';
  assert.deepEqual(nodesWithoutDcPath(broken, {ignore: ['rvm1']}), ['N1', 'N002'], 'the voltmeter does not count as a path');
  assert.deepEqual(nodesWithoutDcPath(broken), [], 'with the 1 TOhm counted the circuit looks connected');
  assert.deepEqual(nodesWithoutDcPath('t\nI1 0 N1 DC 1m\nR1 N1 0 1k\nC1 N1 N2 1u\nR2 N2 N3 1k\n.end'), ['N2', 'N3'], 'a capacitor is open at DC');
  assert.deepEqual(nodesWithoutDcPath('t\nV1 in 0 1\nE1 o 0 in 0 2\nG1 x 0 in 0 1m\n.end'), ['x'], 'E output conducts, G output does not');
  assert.deepEqual(nodesWithoutDcPath('* t\nV1 in 0 1\nX1 in out 0 amp\n.subckt amp a b c\nR1 a q 1\n.ends\n.end'), [], 'subcircuit pins count, its body is skipped');
  assert.deepEqual(nodesWithoutDcPath('t\nV1 a 0 1\nR1 a\n+ b 1k\n.end'), [], 'continuation lines are joined');
});

test('the broken circuit of the report: ~1e9 V without the diagnostic, reported with it', () => {
  // 1 mA into a node whose only path to ground is the voltmeter's 1 TOhm: 1e9 V plus GMIN noise (what the editor plotted)
  const r = runCircuitAnalysis({kind: 'op', netlist: 't\nI1 0 N1 DC 1m\nR1 N1 N002 1k\nR2 N1 N002 1k\nRVM1 N1 0 1t\n.end'});
  assert.ok(Math.abs(r.result.nodeVoltages.n1 - 1e9) / 1e9 < 1e-3);
  const {doc} = railCircuit();
  const d = buildNetlist(doc).diagnostics.find((x) => x.code === 'no-dc-path');
  assert.ok(d, 'no-dc-path diagnostic');
  assert.ok(d.nodes.length >= 1 && d.wires.length >= 1, JSON.stringify(d));
});

test('joinFreeEnds: a free end on another wire splits it at a junction (one undo entry); the netlist becomes right', () => {
  const {doc, cs, loose} = railCircuit();
  assert.equal(cs.joinFreeEnds([loose]), 1);
  assert.deepEqual(doc.connectionDots().map((x) => [x.kind, x.x, x.y]), [['junction', 190, 250]]);
  assert.ok(buildNetlist(doc).diagnostics.some((x) => x.code === 'no-dc-path'), 'the ground wire still only touches the rail at its bend');
  assert.equal(cs.joinFreeEnds(), 1, 'every wire: the ground wire ending on the bend of the rail');
  const {text, diagnostics} = buildNetlist(doc);
  assert.ok(!diagnostics.some((x) => x.code === 'no-dc-path'), text);
  assert.match(text, /^R1 (\S+) 0 1k$/m);
  cs.undo(); cs.undo();
  assert.ok(buildNetlist(doc).diagnostics.some((x) => x.code === 'no-dc-path'), 'undo restores the loose end');
});

test('joinFreeEnds leaves alone ends on ports, ends off any wire, and changes nothing when there is nothing to join', () => {
  const {doc, cs} = setup();
  cs.addComponent({type: 'resistor', position: {x: 0, y: 0}});
  const w = cs.addWire({from: P('R1', 'b'), to: {point: {x: 200, y: 10}}});
  const before = doc.state;
  assert.equal(cs.joinFreeEnds([w]), 0);
  assert.equal(doc.state, before);
});

test('the editor examples raise no no-dc-path diagnostic', async () => {
  const {EXAMPLES} = await import('../experiments/circuit-editor/examples.js');
  for (const ex of EXAMPLES) {
    const meters = [...ex.text.matchAll(/^(RVM\S*)/gim)].map((m) => m[1]);
    assert.deepEqual(nodesWithoutDcPath(ex.text, {ignore: meters}), [], ex.id);
  }
});
