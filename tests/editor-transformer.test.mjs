import test from 'node:test';
import assert from 'node:assert/strict';
import {runCircuitAnalysis} from '../assets/js/circuits/analysis-core.js';
import {parseLinearNetlist, assembleParsedLinearNetlist} from '../assets/js/circuits/linear-netlist.js';
import {getDescriptor, netlistLines, validateParams, defaultParams, buildNetlist, analogDomain, transformerNetwork, transformerLayout, TRANSFORMER_TYPES, transformerToLeakage, transformerToCoupled, transformerDerive} from '../assets/js/editor/domains/analog.js';
import {parseNetlistText, applyNetlistText} from '../assets/js/editor/domains/analog-sync.js';
import {createRegistry, createDocument} from '../assets/js/editor/document.js';
import {createCommandStack} from '../assets/js/editor/commands.js';

const SINE = (extra = '') => `t\nV1 p 0 SIN(0 1 1k)\nR0 p a 1\nL1 a 0 1\nL2 s 0 4\nK1 L1 L2 0.9999\nR2 s 0 1k\n${extra}.end\n`;

test('engine: K couples two inductors (M = k sqrt(L1 L2)): a 1:2 transformer doubles the voltage in transient and AC', () => {
  const tr = runCircuitAnalysis({kind: 'tran', netlist: SINE('.tran 10u 5m\n')}).result;
  assert.ok(tr.converged !== false);
  const peak = (v) => Math.max(...v.slice(Math.floor(v.length / 2)));
  assert.ok(Math.abs(peak(tr.nodeVoltages.s) / peak(tr.nodeVoltages.a) - 2) < 0.05, `ratio ${peak(tr.nodeVoltages.s) / peak(tr.nodeVoltages.a)}`);
  const ac = runCircuitAnalysis({kind: 'ac', netlist: 't\nV1 p 0 DC 0 AC 1\nR0 p a 1\nL1 a 0 1\nL2 s 0 4\nK1 L1 L2 0.9999\nR2 s 0 1k\n.ac dec 5 100 10k\n.end\n'}).result;
  const i = ac.frequencies.findIndex((f) => f >= 1000);
  const vs = ac.magnitude.s[i], va = ac.magnitude.a[i];
  assert.ok(Math.abs(vs / va - 2) < 0.05);
  // the stamp: off-diagonal C entries -M between the two branch rows
  const sys = assembleParsedLinearNetlist(parseLinearNetlist(SINE().replace('SIN(0 1 1k)', 'DC 1')));
  assert.ok(sys.C.values.some((v) => Math.abs(v + 2 * 0.9999) < 1e-9));
});
test('engine: K validation', () => {
  const bad = (k) => { try { parseLinearNetlist(`t\nV1 a 0 1\nL1 a b 1\nL2 b 0 1\n${k}\n.end\n`); return null; } catch (e) { return e.code; } };
  assert.equal(bad('K1 L1 L2 1.2'), 'PARSE_ERROR'); assert.equal(bad('K1 L1 L1 0.5'), 'PARSE_ERROR'); assert.equal(bad('K1 L1 L9 0.5'), 'PARSE_ERROR');
  assert.equal(bad('K1 L1 L2'), 'NETLIST_UNSUPPORTED'); assert.equal(bad('K1 L1 L2 0.5'), null);
});
test('descriptor: four pins, windings l1/l2 and k', () => {
  const d = getDescriptor('transformer');
  assert.deepEqual(d.ports.map((p) => p.id), ['p1', 'p2', 's1', 's2']);
  assert.deepEqual(defaultParams('transformer'), {mode: 'coupled', showDots: true, invert: false, core: 'bars', l1: 1e-2, l2: 1e-2, k: 0.99, mut: 9.9e-3, r1: 1e-3, r2: 1e-3, ll1: 1e-4, ll2: 1e-4, lm: 9.9e-3, n1: 1, n2: 1});
  assert.deepEqual(netlistLines('transformer', 'K1', ['a', 'b', 'c', 'd'], {l1: 1e-2, l2: 4e-2, k: 0.9}), ['K1 L1_K1 L2_K1 900m', 'L1_K1 a b 10m', 'L2_K1 c d 40m']);
  assert.equal(validateParams('transformer', {k: '1.1'}).ok, false);
});
test('editor text: the two inductors of a K become the transformer symbol; round trip through the document keeps it', () => {
  const r = parseNetlistText(SINE());
  assert.ok(r.ok, JSON.stringify(r.diagnostics));
  const t = r.state.components.find((c) => c.type === 'transformer');
  assert.deepEqual(t.params, {...defaultParams('transformer'), l1: 1, l2: 4, k: 0.9999, mut: 1.9998}); assert.equal(t.id, 'K1');
  assert.deepEqual(r.state.components.filter((c) => c.type === 'inductor'), []);
  const registry = createRegistry([analogDomain]), doc = createDocument({domain: 'analog', registry}), cs = createCommandStack(doc);
  assert.ok(applyNetlistText(cs, SINE()).ok);
  const text = buildNetlist(doc, {layout: true}).text;
  assert.match(text, /^K1 L1_K1 L2_K1 0\.9999$/m);
  const again = parseNetlistText(text);
  assert.ok(again.ok, JSON.stringify(again.diagnostics));
  assert.deepEqual(again.state.components.find((c) => c.type === 'transformer').params, {...defaultParams('transformer'), l1: 1, l2: 4, k: 0.9999, mut: 1.9998});
  const tran = runCircuitAnalysis({kind: 'tran', netlist: buildNetlist(doc).text.replace(/\n\.end\s*$/i, '\n.tran 10u 5m\n.end\n')}).result;
  assert.ok(Math.max(...tran.nodeVoltages[Object.keys(tran.nodeVoltages).at(-1)]) > 0.5);
});
test('editor text: couplings that cannot be drawn are reported', () => {
  const codes = (text) => parseNetlistText(text).diagnostics.filter((d) => d.severity === 'error').map((d) => d.code);
  assert.ok(codes('t\nV1 a 0 1\nL1 a b 1\nL2 b 0 1\nL3 b 0 1\nK1 L1 L2 0.5\nK2 L1 L3 0.5\n.end\n').includes('unsupported-coupling'));
  assert.ok(codes('t\nV1 a 0 1\nL1 a b 1\nL2 b 0 1 IC=1\nK1 L1 L2 0.5\n.end\n').includes('unsupported-coupling'));
  assert.ok(codes('t\nV1 a 0 1\nR1 a b 1\nK1 R1 R1 0.5\n.end\n').includes('unsupported-coupling'));
});


const LEAK = {mode: 'leakage', r1: 0.5, r2: 0.25, ll1: 1e-3, ll2: 2e-3, lm: 0.4, n1: 1, n2: 2};
test('leakage / magnetizing mode: equivalent coupled pair plus series resistances', () => {
  const net = transformerNetwork({...LEAK}, 2);   // n = 1/2: L1 = ll1 + lm, L2 = ll2 + lm (n2/n1)^2, M = lm n2 / n1
  assert.ok(Math.abs(net.coils[0].l - 0.401) < 1e-12 && Math.abs(net.coils[1].l - 1.602) < 1e-12);
  assert.ok(Math.abs(net.k(1, 2) - (0.8 / Math.sqrt(0.401 * 1.602))) < 1e-12);
  assert.equal(validateParams('transformer', LEAK).ok, true);
  assert.equal(validateParams('transformer', {...LEAK, lm: 0}).ok, false);
  assert.equal(validateParams('transformer', {mode: 'other'}).ok, false);
  const lines = netlistLines('transformer', 'K1', ['a', 'b', 'c', 'd'], LEAK);
  assert.equal(lines.length, 5); assert.match(lines[2], /^R1_K1 a K1_i1 500m$/); assert.match(lines[4], /^R2_K1 c K1_i2 250m$/);
  assert.match(lines[1], /^L1_K1 K1_i1 b /); assert.match(lines[3], /^L2_K1 K1_i2 d /);
  assert.equal(netlistLines('transformer', 'K1', ['a', 'b', 'c', 'd'], {...LEAK, r1: 0, r2: 0}).length, 3);
});
test('invert polarity (two windings): the secondary is wound the other way round', () => {
  assert.deepEqual(netlistLines('transformer', 'K1', ['a', 'b', 'c', 'd'], {invert: true, l1: 1, l2: 4, k: 0.5}), ['K1 L1_K1 L2_K1 500m', 'L1_K1 a b 1', 'L2_K1 d c 4']);
  const registry = createRegistry([analogDomain]), doc = createDocument({domain: 'analog', registry}), cs = createCommandStack(doc);
  cs.addComponent({type: 'transformer', position: {x: 100, y: 100}}); cs.setParam('K1', 'invert', true);
  const text = buildNetlist(doc, {layout: true}).text;
  assert.match(text, /^\* @xfmr K1 windings=2 invert=1$/m);
  const doc2 = createDocument({domain: 'analog', registry}), cs2 = createCommandStack(doc2);
  assert.ok(applyNetlistText(cs2, text).ok);
  assert.equal(doc2.getComponent('K1').params.invert, true);
  assert.equal(buildNetlist(doc2, {layout: true}).text, text);
});
test('leakage mode: the text round trip keeps the mode, a hand edit falls back to coupled with a warning', () => {
  const registry = createRegistry([analogDomain]), doc = createDocument({domain: 'analog', registry}), cs = createCommandStack(doc);
  cs.addComponent({type: 'transformer', position: {x: 100, y: 100}});
  for (const [k, v] of Object.entries({mode: 'leakage', lm: 1, n2: 2, ll1: 1e-5, ll2: 4e-5})) cs.setParam('K1', k, v);
  const text = buildNetlist(doc, {layout: true}).text;
  assert.match(text, /^\* @xfmr K1 windings=2 mode=leakage r1=1m r2=1m ll1=10u ll2=40u lm=1 n1=1 n2=2$/m);
  const doc2 = createDocument({domain: 'analog', registry}), cs2 = createCommandStack(doc2);
  assert.ok(applyNetlistText(cs2, text).ok);
  assert.deepEqual(doc2.state.components.map((c) => c.type), ['transformer']);   // R1_/R2_ and the two inductors were absorbed
  const a = doc2.getComponent('K1').params, b = doc.getComponent('K1').params;
  for (const k of Object.keys(b)) assert.ok(typeof b[k] !== 'number' ? a[k] === b[k] : Math.abs(a[k] - b[k]) <= 1e-12 * Math.max(Math.abs(b[k]), 1e-30), `${k}: ${a[k]} vs ${b[k]}`);
  const bad = parseNetlistText(text.replace(/^L1_K1 (\S+) (\S+) \S+$/m, 'L1_K1 $1 $2 2'));
  assert.ok(bad.diagnostics.some((d) => d.code === 'bad-layout' && /xfmr/.test(d.message)), JSON.stringify(bad.diagnostics));
  const kt = bad.state.components.find((c) => c.type === 'transformer');
  assert.ok(kt); assert.notEqual(kt.params.mode, 'leakage');
});
test('engine: the leakage model steps the voltage by n2/n1', () => {
  const net = transformerNetwork({...LEAK, ll1: 1e-5, ll2: 4e-5, lm: 1, r1: 1e-3, r2: 0}, 2), k = net.k(1, 2);
  const text = `t\nV1 p 0 SIN(0 1 1k)\nR0 p a 1m\nL1 a 0 ${net.coils[0].l}\nL2 s 0 ${net.coils[1].l}\nK1 L1 L2 ${k}\nR2 s 0 100k\n.tran 10u 5m\n.end\n`;
  const r = runCircuitAnalysis({kind: 'tran', netlist: text}).result;
  const peak = (v) => Math.max(...v.slice(Math.floor(v.length / 2)));
  assert.ok(Math.abs(peak(r.nodeVoltages.s) / peak(r.nodeVoltages.a) - 2) < 0.02, `${peak(r.nodeVoltages.s)}`);
});
test('windings: 2 to 6 sibling types, ports follow the left / right split, K cards per pair', () => {
  assert.deepEqual(Object.values(TRANSFORMER_TYPES), ['transformer', 'transformer3', 'transformer4', 'transformer5', 'transformer6']);
  for (const [N, ports] of [[3, 6], [4, 8], [5, 10], [6, 12]]) {
    assert.equal(getDescriptor(TRANSFORMER_TYPES[N]).ports.length, ports);
    assert.equal(getDescriptor(TRANSFORMER_TYPES[N]).hiddenByDefault, true);
  }
  assert.equal(transformerLayout(4).windings.filter((w) => w.left).length, 2);
  const nodes = Array.from({length: 12}, (_, i) => 'n' + i);
  const lines = netlistLines('transformer6', 'K1', nodes, {});
  assert.equal(lines.filter((l) => /^K1/.test(l)).length, 15); assert.equal(lines.filter((l) => /^L\d_K1/.test(l)).length, 6);
});
test('windings: a 3-winding transformer survives the text round trip (coupled and leakage)', () => {
  const registry = createRegistry([analogDomain]);
  for (const extra of [{}, {mode: 'leakage', n2: 2, n3: 3, lm: 0.2}]) {
    const doc = createDocument({domain: 'analog', registry}), cs = createCommandStack(doc);
    cs.addComponent({type: 'transformer3', position: {x: 100, y: 100}});
    for (const [k, v] of Object.entries(extra)) cs.setParam('K1', k, v);
    const text = buildNetlist(doc, {layout: true}).text;
    assert.match(text, /^\* @xfmr K1 windings=3/m);
    const doc2 = createDocument({domain: 'analog', registry}), cs2 = createCommandStack(doc2);
    const r = applyNetlistText(cs2, text); assert.ok(r.ok, JSON.stringify(r));
    assert.deepEqual(doc2.state.components.map((c) => c.type), ['transformer3']);
    assert.equal(buildNetlist(doc2, {layout: true}).text, text);
  }
  // hand edits that the symbol cannot represent are refused
  const err = parseNetlistText('t\nV1 a 0 DC 1\nK1 L1_K1 L2_K1 0.9\nK1_13 L1_K1 L3_K1 0.9\nK1_23 L2_K1 L3_K1 0.5\nL1_K1 a 0 1\nL2_K1 b 0 1\nL3_K1 c 0 1\n* @xfmr K1 windings=3\n.end\n');
  assert.ok(err.diagnostics.some((d) => d.code === 'unsupported-coupling'), JSON.stringify(err.diagnostics));
});
test('convertComponentType: another number of windings keeps the id, the common parameters and the wires of the ports that remain', () => {
  const registry = createRegistry([analogDomain]), doc = createDocument({domain: 'analog', registry}), cs = createCommandStack(doc);
  cs.addComponent({type: 'transformer', position: {x: 100, y: 100}}); cs.addComponent({type: 'resistor', position: {x: 300, y: 100}});
  cs.setParam('K1', 'l1', 5e-2); cs.addWire({from: {componentId: 'K1', portId: 's1'}, to: {componentId: 'R1', portId: 'a'}});
  cs.addWire({from: {componentId: 'K1', portId: 'p1'}, to: {componentId: 'R1', portId: 'b'}});
  cs.convertComponentType('K1', 'transformer3');
  const c = doc.getComponent('K1');
  assert.equal(c.type, 'transformer3'); assert.equal(c.params.l1, 5e-2); assert.equal(c.params.l3, 1e-2);
  assert.deepEqual(doc.state.wires.map((w) => w.from.portId).sort(), ['w1a', 'w2a']);
  cs.convertComponentType('K1', 'transformer');   // back to 2 windings: ports w1a/w2a become p1/s1, nothing is lost
  assert.deepEqual(doc.state.wires.map((w) => w.from.portId).sort(), ['p1', 's1']);
  cs.convertComponentType('K1', 'transformer3'); cs.addWire({from: {componentId: 'K1', portId: 'w3a'}, to: {componentId: 'R1', portId: 'a'}});
  cs.convertComponentType('K1', 'transformer');   // the wire on w3a disappears with the port
  assert.equal(doc.state.wires.length, 2);
  cs.undo(); assert.equal(doc.getComponent('K1').type, 'transformer3');
});

test('polarity dots: visible by default, an inner checkbox hides them, and the choice survives the text round trip', () => {
  const registry = createRegistry([analogDomain]);
  for (const type of ['transformer', 'transformer3']) {
    const doc = createDocument({domain: 'analog', registry}), cs = createCommandStack(doc);
    cs.addComponent({type, position: {x: 100, y: 100}});
    assert.equal(doc.getComponent('K1').params.showDots, true);
    assert.doesNotMatch(buildNetlist(doc, {layout: true}).text, /dots=0/);
    cs.setParam('K1', 'showDots', false);
    const text = buildNetlist(doc, {layout: true}).text;
    assert.match(text, /^\* @xfmr K1 windings=\d dots=0$/m);
    const doc2 = createDocument({domain: 'analog', registry}), cs2 = createCommandStack(doc2);
    assert.ok(applyNetlistText(cs2, text).ok);
    assert.equal(doc2.getComponent('K1').params.showDots, false); assert.equal(doc2.getComponent('K1').type, type);
    assert.equal(buildNetlist(doc2, {layout: true}).text, text);
  }
});

test('linked fields: k <-> M (mutual) in the coupled form, and the conversion between the two forms is lossless in both directions', () => {
  const v = {mode: 'coupled', l1: 0.01, l2: 0.04, l3: 0.09, k: 0.9, r1: 1e-3, r2: 2e-3, r3: 3e-3};
  assert.deepEqual(transformerDerive({...v, k: 0.5}, 'k', 2), {set: {mut: 0.01}});   // M = k sqrt(L1 L2) = 0.5 * 0.02
  assert.deepEqual(transformerDerive({...v, l2: 0.09}, 'l2', 2), {set: {mut: 0.027}});   // 0.9 * sqrt(0.01 * 0.09)
  assert.deepEqual(transformerDerive({...v, mut: 0.002}, 'mut', 2), {set: {k: 0.1}});
  assert.ok(transformerDerive({...v, mut: 0.03}, 'mut', 2).error, 'M > sqrt(L1 L2) would mean k > 1');
  assert.ok(transformerDerive({...v, mut: 1e-9}, 'mut', 2).error, 'k below its minimum');
  for (const N of [2, 3]) {
    const L = transformerToLeakage(v, N), back = transformerToCoupled({...v, ...L, mode: 'leakage'}, N);
    for (let j = 1; j <= N; j++) assert.ok(Math.abs(back['l' + j] - v['l' + j]) < 1e-9, `L${j} N=${N}`);
    assert.ok(Math.abs(back.k - v.k) < 1e-9 && Math.abs(back.mut - v.k * Math.sqrt(v.l1 * v.l2)) < 1e-9);
    assert.deepEqual(transformerNetwork({...v, ...L, mode: 'leakage'}, N).coils.map((c) => +c.l.toPrecision(9)), transformerNetwork(v, N).coils.map((c) => +c.l.toPrecision(9)));
  }
  assert.deepEqual(transformerDerive({...v, mode: 'leakage'}, 'mode', 2).set.n2, 2);
});
test('linked fields: setParam changes k and M (and the form switch) in one undo step; an impossible M is refused', () => {
  const registry = createRegistry([analogDomain]), doc = createDocument({domain: 'analog', registry}), cs = createCommandStack(doc);
  cs.transaction('add', (s) => s.addComponent({type: 'transformer', id: 'K1', position: {x: 100, y: 100}, params: {l1: 0.02, l2: 0.08, k: 0.9}}));
  const p = () => doc.getComponent('K1').params;
  cs.transaction('k', (s) => s.setParam('K1', 'k', 0.5));
  assert.equal(p().mut, 0.02);
  cs.transaction('m', (s) => s.setParam('K1', 'mut', 0.008));
  assert.equal(p().k, 0.2);
  assert.throws(() => cs.transaction('bad', (s) => s.setParam('K1', 'mut', 1)), /M /);
  cs.transaction('mode', (s) => s.setParam('K1', 'mode', 'leakage'));
  assert.ok(Math.abs(p().lm - 0.004) < 1e-12 && Math.abs(p().n2 - 2) < 1e-9 && Math.abs(p().ll1 - 0.016) < 1e-9);
  cs.transaction('back', (s) => s.setParam('K1', 'mode', 'coupled'));
  assert.ok(Math.abs(p().k - 0.2) < 1e-9 && Math.abs(p().l2 - 0.08) < 1e-9);
  cs.undo(); assert.equal(p().mode, 'leakage');
});

test('label slots: each winding\'s information beside it, k / Lm / turns ratios above the bars, the name below; they follow rotation and mirror', async () => {
  const {transformerLabelSlots} = await import('../assets/js/editor/domains/analog-view.js');
  const {layoutLabelSlots} = await import('../assets/js/editor/view/interaction.js');
  const {placementMatrix} = await import('../assets/js/editor/view/geometry.js');
  const comp = (type, params) => ({id: 'T1', type, params: {...defaultParams(type), ...params}});
  const disp = (o) => ({name: true, value: false, pos: 'auto', params: {}, ...o});
  let slots = transformerLabelSlots(comp('transformer', {k: 0.9, l1: 1e-2, l2: 4e-2}), disp({value: true, params: {r1: true, r2: true}}));
  const by = Object.fromEntries(slots.map((s) => [s.key, s]));
  assert.deepEqual(by.top.items, ['k=0.9']); assert.equal(by.top.side, 'top');
  assert.deepEqual(by.w1.items, ['L1=0.01 H', 'r1=0.001']); assert.equal(by.w1.side, 'left');
  assert.deepEqual(by.w2.items, ['L2=0.04 H', 'r2=0.001']); assert.equal(by.w2.side, 'right');
  assert.deepEqual(by.name.items, ['T1']);
  slots = transformerLabelSlots(comp('transformer', {mode: 'leakage', n2: 2}), disp({value: true, params: {n2: true}}));
  assert.deepEqual(slots.find((s) => s.key === 'top').items, ['Lm=0.0099 H', 'n2/n1=2']);   // 9.9m: default lm
  assert.deepEqual(transformerLabelSlots(comp('transformer', {}), disp({name: false})), [], 'nothing shown, no slot');
  // geometry: rotated 90 degrees the winding that was on the left is on the top of the symbol, the coupling text on the right side
  const flat = layoutLabelSlots(transformerLabelSlots(comp('transformer', {}), disp({value: true})), placementMatrix(0, false, {x: 100, y: 100}));
  const turned = layoutLabelSlots(transformerLabelSlots(comp('transformer', {}), disp({value: true})), placementMatrix(90, false, {x: 100, y: 100}));
  assert.deepEqual(flat.map((s) => s.side), ['top', 'left', 'right', 'bottom']);
  assert.notDeepEqual(turned.map((s) => s.side), flat.map((s) => s.side));
  const mirrored = layoutLabelSlots(transformerLabelSlots(comp('transformer', {}), disp({value: true})), placementMatrix(0, true, {x: 100, y: 100}));
  assert.deepEqual(mirrored.map((s) => s.side), ['top', 'right', 'left', 'bottom']);
});

test('choke core: the Z symbol is kept by the text (@xfmr core=z) and drawn upright after rotating / mirroring the symbol', async () => {
  const registry = createRegistry([analogDomain]), doc = createDocument({domain: 'analog', registry}), cs = createCommandStack(doc);
  cs.transaction('add', (s) => s.addComponent({type: 'transformer', id: 'K1', position: {x: 100, y: 100}, params: {core: 'z'}}));
  const text = buildNetlist(doc, {layout: true}).text;
  assert.match(text, /^\* @xfmr K1 windings=2 core=z$/m);
  const again = parseNetlistText(text);
  assert.ok(again.ok, JSON.stringify(again.diagnostics));
  assert.equal(again.state.components.find((c) => c.type === 'transformer').params.core, 'z');
  assert.doesNotMatch(buildNetlist(doc).text, /core/, 'the layout comment is not part of the plain netlist');
  assert.equal(validateParams('transformer', {core: 'x'}).ok, false);
  // the Z is a path from the top-left to the bottom-right corner, horizontal bars: after the placement matrix its two horizontal strokes stay horizontal
  const {analogSymbolRenderer} = await import('../assets/js/editor/domains/analog-view.js');
  const {placementMatrix} = await import('../assets/js/editor/view/geometry.js');
  const fake = (name) => ({createElementNS: (ns, tag) => ({tag, attrs: {}, children: [], setAttribute(k, v) { this.attrs[k] = v; }, appendChild(c) { this.children.push(c); return c; }, set textContent(v) { this.text = v; }})});
  for (const [rotation, mirror] of [[0, false], [90, false], [180, true], [270, false]]) {
    const out = analogSymbolRenderer({id: 'K1', type: 'transformer', rotation, mirror, position: {x: 0, y: 0}, params: {...defaultParams('transformer'), core: 'z'}}, {document: fake()});
    const z = out.node.children.find((c) => /^M[\d. -]+L/.test(c.attrs.d ?? ''));
    assert.ok(z, 'a Z path');
    const pts = z.attrs.d.match(/-?[\d.]+ -?[\d.]+/g).map((p) => p.split(' ').map(Number));
    const [a, b, c, d] = pts.map(([x, y]) => { const m = placementMatrix(rotation, mirror, {x: 0, y: 0}); return [m[0] * x + m[2] * y, m[1] * x + m[3] * y]; });
    assert.ok(Math.abs(a[1] - b[1]) < 1e-6 && Math.abs(c[1] - d[1]) < 1e-6 && b[0] - a[0] > 20 && d[0] - c[0] > 20, `upright Z at ${rotation}/${mirror}`);
    assert.ok(a[1] < c[1] && Math.abs(b[0] - c[0]) < 40);   // top bar above the bottom bar, diagonal from top-right to bottom-left
  }
});

test('coupled inductors: two independent windings linked by partner / k give two L cards and one K card, the link round-trips through the text', () => {
  const registry = createRegistry([analogDomain]), doc = createDocument({domain: 'analog', registry}), cs = createCommandStack(doc);
  const ids = cs.transaction('add', (s) => [
    s.addComponent({type: 'cinductor', position: {x: 100, y: 100}, params: {value: 2e-3}}),
    s.addComponent({type: 'cinductor', position: {x: 400, y: 260}, rotation: 90, mirror: true, params: {value: 8e-3, k: 0.8}}),
    s.addComponent({type: 'ground', position: {x: 100, y: 300}})]);
  const [a, b] = [ids?.[0] ?? 'L1', ids?.[1] ?? 'L2'];
  assert.deepEqual(doc.state.components.filter((c) => c.type === 'cinductor').map((c) => c.id), ['L1', 'L2']);
  assert.doesNotMatch(buildNetlist(doc).text, /^K/m, 'no partner, no K card');
  cs.transaction('link', (s) => { s.setParam('L1', 'partner', 'L2'); s.setParam('L1', 'k', 0.8); });
  const text = buildNetlist(doc, {layout: true}).text;
  assert.match(text, /^L1 \S+ \S+ 2m$/m); assert.match(text, /^L2 \S+ \S+ 8m$/m); assert.match(text, /^KL1_L2 L1 L2 800m$/m);
  assert.match(text, /^\* @kind L1 cinductor$/m); assert.match(text, /^\* @kind L2 cinductor$/m);
  // the partner may declare the same link as well: still one K card
  cs.transaction('both', (s) => s.setParam('L2', 'partner', 'L1'));
  assert.equal((buildNetlist(doc).text.match(/^K/gm) || []).length, 1);
  cs.transaction('one', (s) => s.setParam('L2', 'partner', ''));
  const again = parseNetlistText(text);
  assert.ok(again.ok, JSON.stringify(again.diagnostics));
  const l = again.state.components.filter((c) => c.type === 'cinductor');
  assert.deepEqual(l.map((c) => [c.id, c.params.partner ?? '', c.params.k ?? null]), [['L1', 'L2', 0.8], ['L2', '', 0.9]]);
  assert.ok(!again.state.components.some((c) => c.type === 'transformer'), 'not absorbed into a transformer symbol');
  assert.equal(l[1].rotation, 90); assert.equal(l[1].mirror, true);   // each one keeps its own rotation and mirror
  // the solver sees a transformer: a 2 mH : 8 mH pair with k=0.8 steps a 1 V source up by about 2 x 0.8
  const net = 'c\nV1 p 0 SIN(0 1 1k)\nR0 p a 1\nL1 a 0 2m\nL2 s 0 8m\nKL1_L2 L1 L2 800m\nR2 s 0 100k\n.tran 5u 3m\n.end\n';
  const tran = runCircuitAnalysis({kind: 'tran', netlist: net}).result;
  const peak = (v) => Math.max(...v.slice(Math.floor(v.length / 2)));
  assert.ok(peak(tran.nodeVoltages.s) / peak(tran.nodeVoltages.a) > 1.4);
});

test('split: a transformer becomes 2, 3 or 4 separate coupled inductors with the wires of its windings, in one undo step; mutual coupling by later partners', () => {
  const registry = createRegistry([analogDomain]), doc = createDocument({domain: 'analog', registry}), cs = createCommandStack(doc);
  cs.transaction('add', (s) => {
    s.addComponent({type: 'transformer', position: {x: 200, y: 200}, params: {l1: 2e-3, l2: 8e-3, k: 0.7}});
    s.addComponent({type: 'resistor', position: {x: 420, y: 200}}); s.addComponent({type: 'resistor', position: {x: 420, y: 320}});
    s.addWire({from: {componentId: 'K1', portId: 's1'}, to: {componentId: 'R1', portId: 'a'}});
    s.addWire({from: {componentId: 'K1', portId: 's2'}, to: {componentId: 'R2', portId: 'a'}});
  });
  const ids = cs.splitIntoSeparate('K1', 3);
  assert.deepEqual(ids, ['L1', 'L2', 'L3']);
  assert.ok(!doc.getComponent('K1'));
  assert.ok(doc.state.components.filter((c) => c.type === 'cinductor').every((c) => c.params.showFar === false), 'arcs to the non-adjacent inductors start hidden');
  assert.deepEqual(doc.state.components.filter((c) => c.type === 'cinductor').map((c) => [c.id, c.params.value, c.params.k, c.params.partner]),
    [['L1', 2e-3, 0.7, 'L2 L3'], ['L2', 8e-3, 0.7, 'L3'], ['L3', 2e-3, 0.7, '']]);   // winding 3 did not exist: first winding's inductance
  assert.deepEqual(doc.state.wires.map((w) => [w.from.componentId + '.' + w.from.portId, w.to.componentId + '.' + w.to.portId]), [['L2.a', 'R1.a'], ['L2.b', 'R2.a']]);
  const text = buildNetlist(doc).text;
  assert.deepEqual(text.match(/^K\S+ .*$/gm), ['KL1_L2 L1 L2 700m', 'KL1_L3 L1 L3 700m', 'KL2_L3 L2 L3 700m']);
  const again = parseNetlistText(buildNetlist(doc, {layout: true}).text);
  assert.ok(again.ok, JSON.stringify(again.diagnostics));
  assert.deepEqual(again.state.components.filter((c) => c.type === 'cinductor').map((c) => c.params.partner ?? ''), ['L2 L3', 'L3', '']);
  cs.undo();
  assert.ok(doc.getComponent('K1') && doc.state.wires.length === 2 && doc.getComponent('K1').type === 'transformer');
  assert.throws(() => cs.splitIntoSeparate('K1', 5), /separado/);
  assert.equal(cs.splitIntoSeparate('K1', 4).length, 4);
});

test('coupled inductors: display choices (dots, lines, Z) survive the text round trip', () => {
  const registry = createRegistry([analogDomain]), doc = createDocument({domain: 'analog', registry}), cs = createCommandStack(doc);
  cs.transaction('add', (s) => {
    s.addComponent({type: 'cinductor', position: {x: 100, y: 100}, rotation: 90, params: {partner: 'L2', linkStyle: 'z', showDots: false}});
    s.addComponent({type: 'cinductor', position: {x: 100, y: 200}, rotation: 90, mirror: true, params: {showLink: false, showFar: false}});
  });
  const text = buildNetlist(doc, {layout: true}).text;
  assert.match(text, /^\* @params L1 .*linkStyle=z/m); assert.match(text, /^\* @params L2 .*showLink=false/m);
  const again = parseNetlistText(text);
  assert.ok(again.ok, JSON.stringify(again.diagnostics));
  const [a, b] = again.state.components.filter((c) => c.type === 'cinductor');
  assert.deepEqual([a.params.linkStyle, a.params.showDots, a.params.partner, b.params.showLink, b.params.showFar, b.mirror], ['z', false, 'L2', false, false, true]);
});

test('choke: a winding moved alone only slides across its axis (parallel to the other); moved together, or with the plain line style, it is free', () => {
  const registry = createRegistry([analogDomain]), doc = createDocument({domain: 'analog', registry}), cs = createCommandStack(doc);
  cs.transaction('add', (s) => s.addComponent({type: 'transformer', position: {x: 200, y: 200}}));
  const [a, b] = cs.splitIntoSeparate('K1', 2, 'choke');
  const at = (id) => { const p = doc.getComponent(id).position; return [p.x, p.y]; };
  const [bx, by] = at(b);
  cs.moveComponents([b], 20, 30);   // windings lie horizontally: only the vertical part is kept
  assert.deepEqual(at(b), [bx, by + 30]);
  cs.moveComponents([b], 20, 0);
  assert.deepEqual(at(b), [bx, by + 30], 'a purely sideways drag does nothing');
  cs.moveComponents([a, b], 20, 10);
  assert.deepEqual([at(a)[0] - 200, at(b)[0] - bx], [20, 20]);   // both together: free
  cs.transaction('line', (s) => s.setParam(b, 'linkStyle', 'line'));
  const [cx] = at(b); cs.moveComponents([b], 10, 0);
  assert.equal(at(b)[0], cx + 10);
});

test('coupled group: linkedGroup finds the inductors tied by partners; joinSeparate gives back ONE transformer with the same numbers, wires on the right windings, one undo step', async () => {
  const {linkedGroup} = await import('../assets/js/editor/document.js');
  const registry = createRegistry([analogDomain]), doc = createDocument({domain: 'analog', registry}), cs = createCommandStack(doc);
  cs.transaction('add', (s) => {
    s.addComponent({type: 'transformer3', position: {x: 200, y: 200}, params: {l1: 1e-2, l2: 4e-2, l3: 9e-2, k: 0.8}});
    s.addComponent({type: 'resistor', position: {x: 420, y: 200}});
    s.addWire({from: {componentId: 'K1', portId: 'w2a'}, to: {componentId: 'R1', portId: 'a'}});
  });
  const ids = cs.splitIntoSeparate('K1', 3);
  assert.deepEqual(linkedGroup(doc.state, 'L2', registry), ids);
  assert.deepEqual(linkedGroup(doc.state, 'R1', registry), ['R1'], 'a component without a link is its own group');
  cs.setParam('L1', 'linkStyle', 'z');
  const before = doc.state.components.length;
  const nid = cs.joinSeparate('L3');
  assert.equal(doc.getComponent(nid).type, 'transformer3'); assert.equal(doc.state.components.length, before - 2);
  assert.deepEqual([1, 2, 3].map((j) => doc.getComponent(nid).params['l' + j]), [1e-2, 4e-2, 9e-2]); assert.equal(doc.getComponent(nid).params.k, 0.8);
  const w = doc.state.wires[0]; assert.ok([w.from, w.to].some((e) => e.componentId === nid && e.portId === 'w2a'), 'the wire stays on winding 2');
  cs.undo(); assert.equal(doc.state.components.filter((c) => c.type === 'cinductor').length, 3);
  assert.throws(() => cs.joinSeparate('R1'), /acoplado|link|group/i);
});

test('coupled group: the form of the group is the equivalent transformer; leakage <-> coupled both ways, joining keeps the form, a choke joins back with the Z core', () => {
  const g = getDescriptor('cinductor').link.group;
  const members = [{value: 1e-2, k: 0.9, form: 'coupled', showDots: true}, {value: 4e-2, k: 0.9, form: 'coupled', showDots: true}];
  const v = g.toVirtual(members);
  assert.equal(v.mode, 'coupled'); assert.ok(Math.abs(v.lm - 9e-3) < 1e-12 && Math.abs(v.ll1 - 1e-3) < 1e-12 && Math.abs(v.ll2 - 4e-3) < 1e-12 && Math.abs(v.n2 - 2) < 1e-9, JSON.stringify(v));
  const back = g.fromVirtual({...v, mode: 'leakage'}, 2);
  assert.ok(Math.abs(back[0].value - 1e-2) < 1e-12 && Math.abs(back[1].value - 4e-2) < 1e-12 && Math.abs(back[0].k - 0.9) < 1e-9 && back[0].form === 'leakage', JSON.stringify(back));
  const typed = g.fromVirtual({...v, mode: 'leakage', ll1: 2e-3}, 2);   // a leakage field typed: L1 = ll1 + lm
  assert.ok(Math.abs(typed[0].value - 11e-3) < 1e-12);
  const choke = g.toVirtual([{...members[0], linkStyle: 'z'}, {...members[1], linkStyle: 'z'}]); assert.equal(choke.core, 'z');
  assert.equal(g.toVirtual([...members, {...members[0]}]).invert, undefined, 'only the 2-winding transformer has invert / core');
});

test('coupled group: the form survives the text round trip and does not change the netlist (still L cards and K cards)', () => {
  const registry = createRegistry([analogDomain]), doc = createDocument({domain: 'analog', registry}), cs = createCommandStack(doc);
  cs.transaction('add', (s) => { s.addComponent({type: 'transformer', position: {x: 200, y: 200}, params: {mode: 'leakage'}}); });
  cs.splitIntoSeparate('K1', 2);
  assert.equal(doc.getComponent('L1').params.form, 'leakage');
  const text = buildNetlist(doc, {layout: true}).text;
  assert.match(text, /^KL1_L2 L1 L2 /m); assert.doesNotMatch(text, /^R/m, 'no series resistors for separate inductors');
  const doc2 = createDocument({domain: 'analog', registry}), cs2 = createCommandStack(doc2);
  assert.ok(applyNetlistText(cs2, text, {keepNodeNames: true}).ok);
  assert.equal(doc2.getComponent('L1').params.form, 'leakage');
});
