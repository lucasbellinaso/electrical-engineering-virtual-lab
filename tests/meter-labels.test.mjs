// EEVL Spice: named meters (voltmeter name / signs, ammeter arrow / named hall) act as automatic net labels: another component is drawn
// connected to the named node through a net label of the meter's name, the text names the node after the meter, and the import of a text
// whose cards use the named node recreates the labels. docs/SHARED-COMPONENTS.md section 3.4.
import test from 'node:test';
import assert from 'node:assert/strict';
import {createRegistry, createDocument, fromJSON, FORMAT} from '../assets/js/editor/document.js';
import {createCommandStack} from '../assets/js/editor/commands.js';
import {analogDomain, buildNetlist} from '../assets/js/editor/domains/analog.js';
import {parseNetlistText} from '../assets/js/editor/domains/analog-sync.js';
import {runCircuitAnalysis} from '../assets/js/circuits/analysis-core.js';

const close = (a, b) => Math.abs(a - b) <= 1e-9 * Math.max(1e-12, Math.abs(b));
const reg = createRegistry([analogDomain]);
function sheet() {
  const doc = createDocument({domain: 'analog', registry: reg}), st = createCommandStack(doc);
  const add = (type, x, y, params) => st.addComponent({type, position: {x, y}, ...(params ? {params} : {})});
  const pos = (c, id) => doc.ports(c).find((q) => q.id === id).position;
  const wire = (a, pa, b, pb) => { const P = pos(a, pa), Q = pos(b, pb); st.addWire({from: {componentId: a, portId: pa}, to: {componentId: b, portId: pb}, vertices: P.x === Q.x || P.y === Q.y ? [] : [{x: P.x, y: Q.y}]}); };
  const gnd = (c, p) => { const P = pos(c, p), g = add('ground', P.x - 10, P.y + 40); wire(c, p, g, 'gnd'); return g; };
  return {doc, st, add, wire, gnd};
}
/**
 * V1 (12 V, AC 1) -> R1 1k -> b -> R2 2k -> 0; VM1 named `vb` reads b; E1 = 2 * vb (through a label `vb`) into R3 1k.
 * V1 -> AM1 (arrow `iL`) -> R4 3k -> 0; E2 = 100 * iL (the ammeter's node, 1 V per A, through a label `iL`) into R5 1k: written HE2 straight on
 * the ammeter's 0 V source (controlled source of a current meter's signal, docs/METERS-CONTROLLED-SOURCES-HANDOFF.md decision 6).
 */
function circuit({vm = {symbolStyle: 'name', name: 'vb'}, am = {symbolStyle: 'arrow', name: 'iL'}, labelVb = 'vb', labelIl = 'iL'} = {}) {
  const s = sheet(), {add, wire, gnd} = s;
  const v1 = add('vgnd', 0, 0, {mode: 'ac', dc: 12, acMag: 1, acPhase: 0});
  const r1 = add('resistor', 100, -100), r2 = add('resistor', 300, 0, {value: 2000}), vm1 = add('voltmeter', 300, -300, vm);
  wire(v1, 'p', r1, 'a'); wire(r1, 'b', r2, 'a'); gnd(r2, 'b'); wire(vm1, 'p', r1, 'b'); if (vm.symbolStyle === 'signs') gnd(vm1, 'n');
  const e1 = add('vcontrolled', 600, -100, {gain: 2}), l1 = add('netlabel', 500, -140, {name: labelVb}), r3 = add('resistor', 750, -200);
  wire(l1, 'p', e1, 'u'); gnd(e1, 'n'); wire(e1, 'p', r3, 'a'); gnd(r3, 'b');
  const am1 = add('ammeter', 100, 300, am), r4 = add('resistor', 300, 310, {value: 3000});
  wire(v1, 'p', am1, 'p'); wire(am1, 'n', r4, 'a'); gnd(r4, 'b');
  const e2 = add('vcontrolled', 600, 400, {gain: 100}), l2 = add('netlabel', 500, 360, {name: labelIl}), r5 = add('resistor', 750, 300);
  wire(l2, 'p', e2, 'u'); gnd(e2, 'n'); wire(e2, 'p', r5, 'a'); gnd(r5, 'b');
  return {...s, ids: {v1, r1, r2, vm1, e1, r3, am1, r4, e2, r5}};
}
const lc = (s) => s.toLowerCase();
const nodeOfCard = (text, id, k) => text.split('\n').find((l) => l.startsWith(id + ' ')).split(/\s+/)[k].toLowerCase();

test('diagram -> netlist: a label with the meter name is the meter node; OP, AC and transient through the consumers (1e-9 relative), no warnings', () => {
  const {doc, st, ids} = circuit();
  const {text, diagnostics} = buildNetlist(doc);
  assert.deepEqual(diagnostics, []);
  assert.equal(nodeOfCard(text, ids.e1, 3), 'vb'); assert.equal(nodeOfCard(text, 'H' + ids.e2, 3), lc(ids.am1));   // iL is a current meter's output: H on its 0 V source
  assert.match(text, new RegExp(`^E${ids.vm1}_o vb 0 \\S+ 0 1$`, 'm')); assert.match(text, new RegExp(`^H${ids.am1}_o iL 0 ${ids.am1} 1$`, 'm'));
  const out1 = nodeOfCard(text, ids.e1, 1), out2 = nodeOfCard(text, 'H' + ids.e2, 1);
  const op = runCircuitAnalysis({kind: 'op', netlist: text}).result, V = op.nodeVoltages, I = op.branchCurrents;
  assert.ok(Math.abs(V.vb - 8) < 1e-6 && close(V[out1], 2 * V.vb), `${V.vb} ${V[out1]}`);
  assert.ok(close(I[ids.am1], 4e-3) && close(V.il, I[ids.am1]) && close(V[out2], 100 * I[ids.am1]), `${I[ids.am1]} ${V[out2]}`);
  const ac = runCircuitAnalysis({kind: 'ac', netlist: text.replace(/\.end\s*$/, '.ac dec 4 10 10k\n.end\n')}).result;
  for (let i = 0; i < ac.frequencies.length; i++) {
    const P = ac.phasors, B = ac.branchCurrents[ids.am1];
    assert.ok(close(P[out1].re[i], 2 * P.vb.re[i]) && close(P[out1].im[i], 2 * P.vb.im[i]));
    assert.ok(close(P[out2].re[i], 100 * B.re[i]) && close(P[out2].im[i], 100 * B.im[i]));
  }
  st.setParam(ids.v1, 'mode', 'sin');
  const sine = buildNetlist(doc).text, tr = runCircuitAnalysis({kind: 'tran', netlist: sine.replace(/\.end\s*$/, '.tran 20u 2m\n.end\n')}).result;
  const T = tr.nodeVoltages;
  for (let i = 0; i < tr.time.length; i += 5) {
    assert.ok(close(T[out1][i], 2 * T.vb[i]), `t=${tr.time[i]}`);
    assert.ok(close(T[out2][i], 100 * tr.branchCurrents[ids.am1][i]) && close(T.il[i], tr.branchCurrents[ids.am1][i]), `t=${tr.time[i]}`);
  }
  // a label that differs only in case is the same node (Spice labels and nodes ignore case); the node keeps the meter's spelling
  const c2 = circuit({labelVb: 'VB'}), t2 = buildNetlist(c2.doc);
  assert.deepEqual(t2.diagnostics, []); assert.equal(nodeOfCard(t2.text, c2.ids.e1, 3), 'vb');
  assert.match(t2.text, new RegExp(`^${c2.ids.e1} \\S+ 0 vb 0 2$`, 'm'));
});

test('diagram -> text -> diagram -> text is a fixed point with no diagnostics, labels kept', () => {
  for (const opts of [{}, {vm: {symbolStyle: 'signs', name: 'vb'}}, {am: {symbolStyle: 'hall', name: 'iL'}}]) {
    const {doc} = circuit(opts);
    const t1 = buildNetlist(doc, {layout: true, title: 'meters'});
    assert.deepEqual(t1.diagnostics, [], JSON.stringify(opts));
    const p1 = parseNetlistText(t1.text);
    assert.deepEqual(p1.diagnostics, [], JSON.stringify(opts));
    const t2 = buildNetlist(fromJSON({format: FORMAT, ...p1.state}, reg), {layout: true});
    assert.equal(t2.text, t1.text, JSON.stringify(opts)); assert.deepEqual(t2.diagnostics, []);
    assert.equal(p1.state.components.filter((c) => c.type === 'netlabel').length, 2);
  }
});

test('text -> diagram: cards on the named node get an automatic label with the meter name; same results; idempotent; no warnings', () => {
  // E1 and E2 (`* @kind`: controlled sources with the control pin, not op-amps) are controlled by the signals of the named meters; their pins
  // and R8 / R9 use the named nodes and get labels with the meter names
  const text = 't\nV1 a 0 DC 12\nR1 a b 1k\nRVM1 b 0 1t\nERVM1_o vb 0 b 0 1\nR2 b 0 2k\nE1 c 0 vb 0 2\nR3 c 0 1k\nVAM1 a d DC 0\nHVAM1_o iL 0 VAM1 1\nR4 d 0 3k\n'
    + 'E2 e 0 iL 0 100\nR5 e 0 1k\nR8 vb 0 1meg\nR9 iL 0 1meg\n* @kind RVM1 voltmeter style=name name=vb\n* @kind VAM1 ammeter style=arrow name=iL\n* @kind E1 vcontrolled\n* @kind E2 vcontrolled\n.end\n';
  const r = parseNetlistText(text);
  assert.ok(r.ok); assert.deepEqual(r.diagnostics, []);
  assert.deepEqual(r.state.components.filter((c) => c.type === 'netlabel').map((c) => c.params.name).sort(), ['iL', 'iL', 'vb', 'vb']);
  const by = Object.fromEntries(r.state.components.map((c) => [c.id, c]));
  assert.deepEqual([by.E1.type, by.E1.params.symbolStyle], ['vcontrolled', 'pin']);
  assert.deepEqual([by.E2.type, by.E2.params.symbolStyle], ['vcontrolled', 'pin']);
  const t1 = buildNetlist(fromJSON({format: FORMAT, ...r.state}, reg), {layout: true});
  assert.deepEqual(t1.diagnostics, []);
  assert.match(t1.text, /^HE2 \S+ 0 VAM1 100$/m);   // the signal of a current meter: H straight on the meter's 0 V source
  const a = runCircuitAnalysis({kind: 'op', netlist: text}).result, b = runCircuitAnalysis({kind: 'op', netlist: t1.text}).result;
  const out = (t, id) => t.split('\n').find((l) => l.startsWith(id + ' ')).split(/\s+/)[1].toLowerCase();
  for (const [x, y] of [['c', out(t1.text, 'E1')], ['e', out(t1.text, 'HE2')], ['vb', 'vb'], ['il', 'il']]) assert.ok(close(b.nodeVoltages[y], a.nodeVoltages[x]), x);
  assert.ok(close(a.nodeVoltages.c, 16) && close(a.nodeVoltages.e, 0.4));   // R8 and R9 hang on ideal sources: they load nothing;
  const p2 = parseNetlistText(t1.text);
  assert.deepEqual(p2.diagnostics, []);
  assert.equal(buildNetlist(fromJSON({format: FORMAT, ...p2.state}, reg), {layout: true}).text, t1.text);
});

test('collisions of a named meter are clear errors (names compared without case)', () => {
  const err = (fn) => { try { fn(); } catch (e) { return e.message; } assert.fail('no error'); };
  // two meters, one name (voltmeter x ammeter)
  assert.match(err(() => buildNetlist(circuit({am: {symbolStyle: 'arrow', name: 'VB'}, labelIl: 'VB'}).doc)), /o sinal "VB" ja e o nome do medidor/);
  // a name equal to a component id
  { const c = circuit(); c.st.setParam(c.ids.am1, 'name', 'r4'); assert.match(err(() => buildNetlist(c.doc)), /o sinal "r4" tem o nome do componente R\d/); }
  // the signal's net carrying a label of another name
  { const c = circuit(), {add, wire} = c, l = add('netlabel', 450, -40, {name: 'foo'}); wire(l, 'p', c.ids.e1, 'u');
    assert.match(err(() => buildNetlist(c.doc)), /o sinal "vb" do medidor esta numa rede com o rotulo "foo"/); }
  // a named Hall whose pin net has a label of another name
  { const c = circuit({am: {symbolStyle: 'hall', name: 'iL'}}), {add, wire} = c, r = add('resistor', 120, 500), l = add('netlabel', 80, 560, {name: 'foo'});
    wire(c.ids.am1, 'out', r, 'a'); wire(l, 'p', r, 'a'); c.gnd(r, 'b');
    assert.match(err(() => buildNetlist(c.doc)), /o sinal "iL" do medidor esta numa rede com o rotulo "foo"/); }
  // on ground
  { const c = circuit(), {add, wire, gnd} = c, l = add('netlabel', 900, -300, {name: 'vb'}); gnd(l, 'p');
    assert.match(err(() => buildNetlist(c.doc)), /o sinal "vb" do medidor esta ligado a terra/); }
  // on the meter's own measured pin
  { const c = circuit(), {add, wire} = c, l = add('netlabel', 200, -400, {name: 'vb'}); wire(l, 'p', c.ids.vm1, 'p');
    assert.match(err(() => buildNetlist(c.doc)), /o sinal "vb" do medidor esta ligado aos proprios terminais de medicao/); }
  // the Inspector rule: the name is `unique` in both meters (one space of names, compared across types)
  assert.ok(reg.getType('voltmeter').params.name.unique && reg.getType('ammeter').params.name.unique);
});
