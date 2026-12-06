import test from 'node:test';
import assert from 'node:assert/strict';
import {createRegistry, createDocument} from '../assets/js/editor/document.js';
import {createCommandStack} from '../assets/js/editor/commands.js';
import {analogDomain, buildNetlist, validateParams, getDescriptor} from '../assets/js/editor/domains/analog.js';
import {applyNetlistText} from '../assets/js/editor/domains/analog-sync.js';
import {tranSignals, acSignals, meterValues} from '../assets/js/circuits/meter-signals.js';
import {runCircuitAnalysis} from '../assets/js/circuits/analysis-core.js';

const registry = createRegistry([analogDomain]);
const RC = 't\nV1 a 0 DC 5\nR1 a b 1k\nC1 b 0 1u\n.end\n';
const open = (text) => { const doc = createDocument({domain: 'analog', registry}), cs = createCommandStack(doc); assert.ok(applyNetlistText(cs, text, {keepNodeNames: true}).ok); return {doc, cs}; };

test('R, C, L carry the three measurement boxes; diode and sources the first two; the net label one; all off by default', () => {
  for (const t of ['resistor', 'capacitor', 'inductor']) for (const k of ['measureV', 'measureI', 'showPolarity']) assert.equal(getDescriptor(t).parameterSchema[k].default, false, t + k);
  for (const t of ['diode', 'vsource', 'isource']) { assert.equal(getDescriptor(t).parameterSchema.measureI.type, 'boolean'); assert.ok(!('showPolarity' in getDescriptor(t).parameterSchema)); }
  assert.equal(getDescriptor('netlabel').parameterSchema.measureV.default, false);
  assert.equal(validateParams('resistor', {measureV: 'yes'}).errors[0].code, 'invalid');
  assert.ok(validateParams('resistor', {measureV: true}).ok);
});
test('probes are not part of the plain netlist; with probes the current is read on a 0 V source in series', () => {
  const {doc, cs} = open(RC);
  cs.setParam('R1', 'measureV', true); cs.setParam('R1', 'measureI', true); cs.setParam('C1', 'measureV', true);
  assert.equal(buildNetlist(doc).text, buildNetlist(open(RC).doc).text);
  assert.equal(buildNetlist(doc).probes, undefined);
  const n = buildNetlist(doc, {probes: true});
  assert.match(n.text, /^R1 ip_R1 b 1k$/m); assert.match(n.text, /^VIP_R1 a ip_R1 DC 0$/m);
  assert.deepEqual(n.probes.map((p) => p.id), ['V(R1)', 'I(R1)', 'V(C1)']);
  assert.deepEqual(n.probes[0], {id: 'V(R1)', kind: 'volt', plus: 'a', minus: 'b', component: 'R1'});
});
test('a net label with Measure voltage gives V(<node>)', () => {
  const {doc, cs} = open(RC);
  const lbl = doc.state.components.find((c) => c.type === 'netlabel' && c.params.name === 'b');
  cs.setParam(lbl.id, 'measureV', true);
  assert.deepEqual(buildNetlist(doc, {probes: true}).probes.map((p) => [p.id, p.plus, p.minus]), [['V(b)', 'b', '0']]);
});
test('the flags are saved as `* @probe` and come back; a file without them opens with everything off', () => {
  const {doc, cs} = open(RC);
  cs.setParam('R1', 'measureI', true); cs.setParam('R1', 'showPolarity', true); cs.setParam('C1', 'measureV', true);
  const text = buildNetlist(doc, {layout: true}).text;
  assert.match(text, /^\* @probe R1 i p$/m); assert.match(text, /^\* @probe C1 v$/m);
  const back = open(text).doc;
  assert.deepEqual(['measureV', 'measureI', 'showPolarity'].map((k) => back.getComponent('R1').params[k]), [false, true, true]);
  assert.equal(back.getComponent('C1').params.measureV, true);
  assert.equal(open(RC).doc.getComponent('R1').params.measureI, false);
  assert.equal(buildNetlist(open(RC).doc, {layout: true}).text.includes('@probe'), false);
});
test('the probes read the right numbers in transient and AC (I = V/R through R1, V across C1)', () => {
  const {doc, cs} = open('t\nV1 a 0 PULSE(0 5 0 1u 1u 5m 10m)\nR1 a b 1k\nC1 b 0 1u\n.end\n');
  cs.setParam('R1', 'measureI', true); cs.setParam('R1', 'measureV', true); cs.setParam('C1', 'measureV', true);
  const n = buildNetlist(doc, {probes: true});
  const tran = runCircuitAnalysis({kind: 'tran', netlist: n.text.replace(/\n\.end\s*$/i, '\n.tran 10u 5m\n.end\n')}).result;
  const sig = tranSignals(tran, n.probes, 'amp'), volts = tranSignals(tran, n.probes, 'volt');
  assert.deepEqual(sig.nodes, ['I(R1)']); assert.deepEqual(volts.nodes, ['V(R1)', 'V(C1)']);
  const k = tran.time.findIndex((t) => t >= 2e-3), i = sig.nodeVoltages['I(R1)'][k], vr = volts.nodeVoltages['V(R1)'][k];
  assert.ok(Math.abs(i - vr / 1e3) < 1e-9, `${i} vs ${vr / 1e3}`); assert.ok(i > 0);                       // current enters the first terminal
  assert.ok(Math.abs(volts.nodeVoltages['V(R1)'][k] + volts.nodeVoltages['V(C1)'][k] - 5) < 1e-3);          // KVL
  const ac = runCircuitAnalysis({kind: 'ac', netlist: RC.replace('DC 5', 'DC 0 AC 1').replace(/\n\.end\n$/, '\n.ac dec 5 100 100k\n.end\n')}).result;
  const acs = acSignals(ac, n.probes, 'amp');
  assert.deepEqual(acs.nodes, ['I(R1)']); assert.ok(acs.magnitudeDb['I(R1)'].every(Number.isFinite));
  const op = runCircuitAnalysis({kind: 'op', netlist: buildNetlist(doc, {analysis: 'op', probes: true}).text}).result;
  assert.ok(Math.abs(meterValues(op, n.probes.filter((p) => p.kind === 'amp')).get('I(R1)')) < 1e-12);       // no DC current into the capacitor
});
