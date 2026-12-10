import test from 'node:test';
import assert from 'node:assert/strict';
import {controlledSourceSymbol, gainLead, parseControlSignal, validateControlledParams} from '../assets/js/editor/controlled-source-symbols.js';
import {createRegistry, createDocument, fromJSON, FORMAT} from '../assets/js/editor/document.js';
import {createCommandStack} from '../assets/js/editor/commands.js';
import {analogDomain, buildNetlist, controlSignalChoices} from '../assets/js/editor/domains/analog.js';
import {parseNetlistText} from '../assets/js/editor/domains/analog-sync.js';
import {runCircuitAnalysis} from '../assets/js/circuits/analysis-core.js';

const TYPES = ['vcontrolled', 'icontrolled'];
const near = (a, b, tol = 1e-9) => Math.abs(a - b) <= tol * Math.max(1, Math.abs(b));

test('shared symbol: two styles, pins on the 10 px grid, the u pin only in the pin style', () => {
  for (const type of TYPES) {
    const pin = controlledSourceSymbol(type, {symbolStyle: 'pin'}), name = controlledSourceSymbol(type, {symbolStyle: 'name', signal: 'vin'});
    assert.deepEqual(pin.pins.map((p) => p.id), ['p', 'n', 'u']);
    assert.deepEqual(name.pins.map((p) => p.id), ['p', 'n']);
    for (const p of [...pin.pins, ...name.pins]) assert.ok(p.x % 10 === 0 && p.y % 10 === 0, `${type}.${p.id}`);
    // the signal goes outside, above the diamond (y < 6, its top vertex); inside stay + and - (voltage) or the open arrow (current)
    const sig = name.texts.find((t) => t.role === 'name');
    assert.ok(sig && sig.text === 'vin' && sig.y < 6 && sig.prefer === 'up' && !sig.lead, 'the signal outside, no gain shown for 1');
    for (const geo of [pin, name]) {
      if (type === 'vcontrolled') assert.deepEqual(geo.texts.filter((t) => t.role === 'plus' || t.role === 'minus').map((t) => [t.text, t.x, t.y]), [['+', 23, 20], ['−', 37, 20]]);
      else { const a = geo.strokes.find((s) => s.attrs['data-part'] === 'arrow').attrs; assert.ok(a.fill === 'none' && !/Z/i.test(a.d), 'open arrow'); }
    }
  }
  // the gain before the signal when it is not 1, separated by a space only (no dot, * or x); subscript of i_L2; I(X) upright
  const g = controlledSourceSymbol('icontrolled', {symbolStyle: 'name', signal: 'i_L2', gain: 2.5}).texts.find((t) => t.role === 'name');
  assert.deepEqual([g.lead, g.text, g.sub, g.italic], ['2.5', 'i', 'L2', true]);
  // no k / m / M: large and small gains as mantissa·10 with a superscript exponent
  const big = controlledSourceSymbol('vcontrolled', {symbolStyle: 'name', signal: 'I(R2)', gain: 5000}).texts.find((t) => t.role === 'name');
  assert.deepEqual([big.lead, big.leadExp, big.text], ['5·10', '3', 'I(R2)']);
  assert.deepEqual([1000, 0.002, -3, 0.05, 1.5e6, -1e-4].map((g) => { const r = gainLead(g); return r.lead + (r.exp ? '^' + r.exp : ''); }), ['10^3', '2·10^−3', '−3', '0.05', '1.5·10^6', '−10^−4']);
  assert.equal(gainLead(1), null);
  assert.equal(controlledSourceSymbol('vcontrolled', {symbolStyle: 'name', signal: 'I(R2)', gain: 1000}).texts.find((t) => t.role === 'name').italic, false);
  // the editor places it in the 8 orientations with every pin still on the grid
  const registry = createRegistry([analogDomain]);
  for (const type of TYPES) for (const symbolStyle of ['pin', 'name']) for (const rotation of [0, 90, 180, 270]) for (const mirror of [false, true]) {
    const doc = createDocument({domain: 'analog', registry}), st = createCommandStack(doc);
    const id = st.addComponent({type, position: {x: 120, y: -60}, rotation, mirror, params: {symbolStyle, signal: 'vin'}});
    for (const p of doc.ports(id)) assert.ok(p.position.x % 10 === 0 && p.position.y % 10 === 0, `${type} ${symbolStyle} r${rotation} m${mirror} ${p.id}`);
  }
});

test('control signal: a signal name, I(X) or V(X); anything else is refused', () => {
  assert.deepEqual(parseControlSignal('vin'), {kind: 'signal', name: 'vin'});
  assert.deepEqual(parseControlSignal('I(R1)'), {kind: 'current', component: 'R1'});
  assert.deepEqual(parseControlSignal('v(c2)'), {kind: 'voltage', component: 'c2'});
  for (const bad of ['', '2x', 'I()', 'I(R1', 'a b', 'I(R1)+1']) assert.equal(parseControlSignal(bad), null, bad);
  assert.equal(validateControlledParams({symbolStyle: 'name', signal: ''}).key, 'inspector.err.controlSignalRequired');
  assert.equal(validateControlledParams({symbolStyle: 'name', signal: 'a b'}).key, 'inspector.err.controlSignalInvalid');
  assert.equal(validateControlledParams({symbolStyle: 'name', signal: 'I(R1)'}, {measures: false}).key, 'inspector.err.controlSignalName');
  assert.equal(validateControlledParams({symbolStyle: 'pin'}), null);
});

// V1 2 V -> R1 1k -> ammeter `ia` -> ground; R2 2k (current measured) and named voltmeter `vin` on N001
function circuit(sources) {
  const registry = createRegistry([analogDomain]), doc = createDocument({domain: 'analog', registry}), st = createCommandStack(doc);
  const pos = (c, id) => doc.ports(c).find((q) => q.id === id).position;
  const wire = (A, pa, B, pb) => { const P = pos(A, pa), Q = pos(B, pb); st.addWire({from: {componentId: A, portId: pa}, to: {componentId: B, portId: pb}, vertices: P.x === Q.x || P.y === Q.y ? [] : [{x: P.x, y: Q.y}]}); };
  const v1 = st.addComponent({type: 'vgnd', position: {x: 0, y: 0}, params: {mode: 'ac', dc: 2, acMag: 1}});
  const r1 = st.addComponent({type: 'resistor', position: {x: 100, y: 30}});
  const am = st.addComponent({type: 'ammeter', position: {x: 200, y: 20}, params: {symbolStyle: 'arrow', name: 'ia'}});
  const g = st.addComponent({type: 'ground', position: {x: 300, y: 100}});
  wire(v1, doc.ports(v1)[0].id, r1, 'a'); wire(r1, 'b', am, 'p'); wire(am, 'n', g, 'gnd');
  const r2 = st.addComponent({type: 'resistor', position: {x: 100, y: 200}, params: {value: 2000, measureI: true, measureV: true}});
  wire(v1, doc.ports(v1)[0].id, r2, 'a'); wire(r2, 'b', g, 'gnd');
  const vm = st.addComponent({type: 'voltmeter', position: {x: 0, y: 300}, params: {symbolStyle: 'name', name: 'vin'}});
  wire(vm, doc.ports(vm)[0].id, r2, 'a');
  const out = [];
  sources.forEach(([type, signal, gain], k) => {
    const y = 500 + 200 * k, s = st.addComponent({type, position: {x: 500, y}, params: {symbolStyle: 'name', signal, gain}});
    const rl = st.addComponent({type: 'resistor', position: {x: 600, y: y + 100}}), gl = st.addComponent({type: 'ground', position: {x: 700, y: y + 150}});
    wire(s, 'p', rl, 'a'); wire(rl, 'b', gl, 'gnd'); wire(s, 'n', gl, 'gnd');
    out.push(s);
  });
  return {doc, registry, ids: out};
}
// control value of each signal: vin = 2 V, ia = 2 mA, I(R2) = 1 mA, V(R2) = 2 V
const CTRL = {vin: 2, ia: 2e-3, 'I(R2)': 1e-3, 'V(R2)': 2};
const CASES = [['vcontrolled', 'vin', 5, 'E'], ['vcontrolled', 'ia', 100, 'H'], ['vcontrolled', 'I(R2)', 1e3, 'H'], ['vcontrolled', 'V(R2)', 3, 'E'],
  ['icontrolled', 'vin', 2e-3, 'G'], ['icontrolled', 'ia', 4, 'F'], ['icontrolled', 'I(R2)', 2, 'F'], ['icontrolled', 'V(R2)', 1e-3, 'G']];

test('diagram -> netlist: E/G for voltages, F/H straight on the ammeter or the measured current; OP, AC and transient give gain x control', () => {
  for (const [type, signal, gain, letter] of CASES) {
    const {doc} = circuit([[type, signal, gain]]), text = buildNetlist(doc).text;
    const card = text.split('\n').slice(1).find((l) => /^[EGFH]\S*\s/.test(l) && !/_o\s/.test(l.split(' ')[0] + ' '));
    assert.equal(card[0], letter, `${signal}: ${card}`);
    // the load is 1k from p to ground; icontrolled pushes gain*ctrl from p to n inside: p sits at -gain*ctrl*1k
    const want = type === 'vcontrolled' ? gain * CTRL[signal] : -gain * CTRL[signal] * 1e3;
    const node = card.split(/\s+/)[1].toLowerCase(), body = text.replace(/\.end\s*$/, '');
    assert.ok(near(runCircuitAnalysis({kind: 'op', netlist: text}).result.nodeVoltages[node], want), `OP ${signal}`);
    const acText = text.replace(/\.end\s*$/, '.ac dec 2 10 1k\n.end\n');
    const ac = runCircuitAnalysis({kind: 'ac', netlist: acText}).result;   // AC 1 on the 2 V source: every control is half of its DC value
    for (let i = 0; i < ac.frequencies.length; i++) assert.ok(near(ac.phasors[node].re[i], want / 2) && near(ac.phasors[node].im[i], 0), `AC ${signal}`);
    const tr = runCircuitAnalysis({kind: 'tran', netlist: body + '.tran 1u 20u\n.end\n'}).result;
    assert.ok(tr.nodeVoltages[node].every((v) => near(v, want)), `tran ${signal}`);
  }
});

test('the generated text comes back as the same diagram (fixed point) and keeps the written signals', () => {
  const {doc, registry} = circuit(CASES.map(([t, s, g]) => [t, s, g]));
  const text = buildNetlist(doc, {layout: true}).text, r = parseNetlistText(text);
  assert.ok(r.ok, JSON.stringify(r.diagnostics));
  const ctl = r.state.components.filter((c) => TYPES.includes(c.type));
  assert.deepEqual(ctl.map((c) => [c.type, c.params.symbolStyle, c.params.signal]), CASES.map(([t, s]) => [t, 'name', s]));
  assert.equal(buildNetlist(fromJSON({format: FORMAT, ...r.state}, registry), {layout: true}).text, text);
  assert.deepEqual(controlSignalChoices(r.state), ['I(R2)', 'ia', 'V(R2)', 'vin']);
});

test('errors: unknown signal, current of a component without measurement, an F on a plain source', () => {
  const code = (sources) => { try { buildNetlist(circuit(sources).doc); return null; } catch (e) { return e.code; } };
  assert.equal(code([['vcontrolled', 'nope', 1]]), 'unknown-signal');
  assert.equal(code([['vcontrolled', 'I(R1)', 1]]), 'invalid-control');   // R1 has no current measurement
  const r = parseNetlistText('t\nV1 a 0 DC 1\nR1 a 0 1k\nF1 b 0 V1 2\nR2 b 0 1k\n.end\n');
  assert.equal(r.diagnostics.find((d) => d.severity === 'error')?.code, 'unsupported-control');
});

test('plain SPICE: a grounded E/G control becomes the u pin; F/H on a named ammeter become the written signal', () => {
  const r = parseNetlistText('t\nV1 N001 0 DC 2\nR1 N001 N002 1k\nVAM1 N002 0 DC 0\nHVAM1_o ia 0 VAM1 1\nG1 0 N003 N001 0 1m\nR3 N003 0 1k\nF1 0 N004 VAM1 3\nR4 N004 0 1k\n* @kind VAM1 ammeter style=arrow name=ia\n.end\n');
  assert.ok(r.ok, JSON.stringify(r.diagnostics));
  const by = Object.fromEntries(r.state.components.map((c) => [c.id, c]));
  assert.equal(by.G1.type, 'icontrolled'); assert.equal(by.G1.params.symbolStyle ?? 'pin', 'pin'); assert.equal(by.G1.params.gain, 1e-3);
  assert.equal(by.F1.type, 'icontrolled'); assert.equal(by.F1.params.symbolStyle, 'name'); assert.equal(by.F1.params.signal, 'ia'); assert.equal(by.F1.params.gain, 3);
});
