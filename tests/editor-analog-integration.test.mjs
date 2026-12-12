import test from 'node:test';
import assert from 'node:assert/strict';
import {createRegistry, createDocument, fromJSON, validateDomainPackage} from '../assets/js/editor/document.js';
import {createCommandStack} from '../assets/js/editor/commands.js';
import {analogDomain, buildNetlist} from '../assets/js/editor/domains/analog.js';
import {solveNonlinearDC} from '../assets/js/circuits/nonlinear-dc.js';
import {solveLinearAC} from '../assets/js/circuits/linear-ac.js';

const Is = 1e-14, TIGHT = {reltol: 1e-12, vntol: 1e-13, abstol: 1e-15, gmin: 0, maxIter: 200};
// Independent Lambert W (same reference as tests/nonlinear-dc.test.mjs).
function lambertWExp(L) {
  if (L < -700) return Math.exp(L);
  if (L < 1) { let x = Math.exp(L), w = x < 1 ? x : Math.log(1 + x); for (let k = 0; k < 100; k++) { const e = Math.exp(w), f = w * e - x, d = e * (w + 1) - (w + 2) * f / (2 * w + 2); w -= f / d; } return w; }
  let w = L - Math.log(L); for (let k = 0; k < 100; k++) w -= (w + Math.log(w) - L) / (1 + 1 / w); return w;
}
const series = (Vs, R, n = 1) => { const a = n * 0.025852, w = lambertWExp(Math.log(Is * R / a) + (Vs + Is * R) / a), I = a / R * w - Is; return {I, Va: Vs - I * R}; };

const P = (componentId, portId) => ({componentId, portId});
const setup = () => {
  const registry = createRegistry([analogDomain]);
  const doc = createDocument({domain: 'analog', registry});
  return {registry, doc, cs: createCommandStack(doc)};
};
test('engineering UI values serialize to SPICE mega and milli suffixes',()=>{
  const {doc,cs}=setup();
  cs.addComponent({type:'resistor',position:{x:0,y:0},params:{value:1e6}});
  cs.addComponent({type:'resistor',position:{x:100,y:0},params:{value:1e-3}});
  const text=buildNetlist(doc).text;
  assert.match(text,/\b1meg\b/i);assert.match(text,/\b1m\b/i);
});
function diodeCircuit(cs) {
  const v = cs.addComponent({type: 'vsource', position: {x: 0, y: 0}, params: {dc: 5}});
  const r = cs.addComponent({type: 'resistor', position: {x: 100, y: 0}, params: {value: 1000}});
  const d = cs.addComponent({type: 'diode', position: {x: 200, y: 0}});
  const g = cs.addComponent({type: 'ground', position: {x: 100, y: 100}});
  assert.deepEqual([v, r, d, g], ['V1', 'R1', 'D1', 'GND1']);
  cs.addWire({from: P('V1', 'plus'), to: P('R1', 'a')});
  cs.addWire({from: P('R1', 'b'), to: P('D1', 'anode')});
  cs.addWire({from: P('D1', 'cathode'), to: P('GND1', 'gnd')});
  cs.addWire({from: P('V1', 'minus'), to: P('GND1', 'gnd')});
}
const nodeOf = (text, doc, c, p) => {
  const m = new RegExp(`^${c} (.*)$`, 'm').exec(text)[1].split(' '); // card nodes follow port order
  return m[doc.registry.getType(doc.getComponent(c).type).ports.findIndex((q) => q.id === p)];
};

test('analog package satisfies the document contract; visual-only types are registered but flagged', () => {
  const v = validateDomainPackage(analogDomain);
  assert.equal(Object.keys(v.types).length, analogDomain.descriptors.length);
  const reg = createRegistry([analogDomain]);
  assert.equal(reg.getType('led').status, 'visual-only');
  assert.equal(reg.getType('led').hiddenByDefault, true);
  assert.equal(reg.getType('resistor').status, 'ready');
  assert.ok(reg.typeNames().includes('led'));
  assert.ok(!reg.typeNames({includeHidden: false}).includes('led'));
  assert.deepEqual(reg.typeNames({includeHidden: false}), ['ground', 'resistor', 'capacitor', 'inductor', 'cinductor', 'vsource', 'isource', 'diode', 'opamp_no_power', 'n_channel_e_mosfet_transistor', 'p_channel_e_mosfet_transistor', 'igbt', 'npn_bipolar_transistor', 'pnp_bipolar_transistor', 'vgnd', 'voltmeter', 'ammeter', 'vcontrolled', 'icontrolled', 'transformer', 'switch', 'netlabel', 'math_gain', 'math_sum', 'math_product', 'math_divide', 'math_min', 'math_max', 'math_function', 'math_limiter', 'math_table', 'math_integrator', 'math_derivative', 'math_transfer_function', 'math_delay', 'logic_comparator', 'logic_and', 'logic_nand', 'logic_or', 'logic_nor', 'logic_xor', 'logic_xnor', 'logic_not', 'behavioral_source', 'logic_latch', 'logic_flipflop', 'power_controller', 'spice_subckt']);
});

test('diode circuit built through commands, undo/redo, solved against Lambert-W', () => {
  const {doc, cs} = setup();
  diodeCircuit(cs);
  const base = JSON.stringify(doc.toJSON());
  cs.moveComponents('D1', 20, 10);
  cs.setParam('R1', 'value', 4700);
  assert.equal(doc.getComponent('R1').params.value, 4700);
  cs.undo(); cs.undo();
  assert.equal(JSON.stringify(doc.toJSON()), base);
  cs.redo(); cs.redo();
  assert.deepEqual(doc.getComponent('D1').position, {x: 220, y: 10});
  assert.equal(doc.getComponent('R1').params.value, 4700);
  cs.undo();                                              // param change undone: R1 back to 1k, D1 stays moved
  assert.equal(doc.getComponent('R1').params.value, 1000);
  assert.deepEqual(doc.getComponent('D1').position, {x: 220, y: 10});
  const {text, diagnostics} = buildNetlist(doc);
  assert.deepEqual(diagnostics, []);
  assert.deepEqual(text.split('\n'), ['EEVL analog netlist', 'V1 N001 0 DC 5', 'R1 N001 N002 1k', 'D1 N002 0 D1_m', '.model D1_m D(IS=10f N=1)', '.end', '']);
  const r = solveNonlinearDC(text, TIGHT), ref = series(5, 1000, 1);
  assert.ok(r.converged);
  const va = r.nodeVoltages[nodeOf(text, doc, 'D1', 'anode').toLowerCase()];
  assert.ok(Math.abs(va - ref.Va) <= 1e-9 * Math.abs(ref.Va), `${va} vs ${ref.Va}`);
  assert.ok(Math.abs(r.diodes[0].i - ref.I) <= 1e-9 * ref.I);
});

test('RC low-pass with AC source is -3.0103 dB at 1/(2*pi*R*C)', () => {
  const {doc, cs} = setup();
  cs.addComponent({type: 'vsource', position: {x: 0, y: 0}, params: {mode: 'ac', dc: 0, acMag: 1}});
  cs.addComponent({type: 'resistor', position: {x: 100, y: 0}, params: {value: 1000}});
  cs.addComponent({type: 'capacitor', position: {x: 200, y: 0}, params: {value: 1e-6}});
  cs.addComponent({type: 'ground', position: {x: 300, y: 0}});
  cs.addWire({from: P('V1', 'plus'), to: P('R1', 'a')});
  cs.addWire({from: P('R1', 'b'), to: P('C1', 'a')});
  cs.addWire({from: P('C1', 'b'), to: P('GND1', 'gnd')});
  cs.addWire({from: P('V1', 'minus'), to: P('GND1', 'gnd')});
  const {text} = buildNetlist(doc);
  const fc = 1 / (2 * Math.PI * 1000 * 1e-6);
  const res = solveLinearAC(text, {frequencies: [fc]});
  const out = nodeOf(text, doc, 'C1', 'a').toLowerCase();
  const exact = 20 * Math.log10(Math.SQRT1_2);
  assert.ok(Math.abs(res.magnitudeDb[out][0] - exact) <= 1e-9 * Math.abs(exact));
  assert.ok(Math.abs(res.magnitudeDb[out][0] + 3.0103) < 1e-4);
});

test('visual-only component makes buildNetlist throw an explicit error naming it', () => {
  const {doc, cs} = setup();
  diodeCircuit(cs);
  const id = cs.addComponent({type: 'led', position: {x: 300, y: 0}});
  assert.throws(() => buildNetlist(doc), (e) => e.code === 'unsupported-component' && e.component === id && e.message.includes(id));
  cs.removeComponent(id);
  assert.doesNotThrow(() => buildNetlist(doc));
});

test('JSON round-trip reproduces the identical netlist; ground-less nets stay deterministic', () => {
  const {registry, doc, cs} = setup();
  diodeCircuit(cs);
  cs.addComponent({type: 'resistor'});                   // R2, floating ports
  const a = buildNetlist(doc);
  assert.ok(a.diagnostics.some((d) => d.code === 'floating-port' && d.component === 'R2'));
  const doc2 = fromJSON(JSON.stringify(doc.toJSON()), registry);
  assert.deepEqual(buildNetlist(doc2), a);
  assert.equal(analogDomain.serialize(doc2), a.text);
});
