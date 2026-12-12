import test from 'node:test';
import assert from 'node:assert/strict';
import {createRegistry, createDocument, fromJSON, FORMAT} from '../assets/js/editor/document.js';
import {createCommandStack} from '../assets/js/editor/commands.js';
import {analogDomain, buildNetlist, formatSpiceNumber, parseSpiceNumber} from '../assets/js/editor/domains/analog.js';
import {applyNetlistText} from '../assets/js/editor/domains/analog-sync.js';
import {solveNonlinearDC} from '../assets/js/circuits/nonlinear-dc.js';
import {parseNetlist as parseNetlistForSolve} from '../assets/js/circuits/nonlinear-netlist.js';
import {mulberry32} from '../assets/js/core/random.js';

const P = (componentId, portId) => ({componentId, portId});
const registry = createRegistry([analogDomain]);
const setup = () => { const doc = createDocument({domain: 'analog', registry}); return {doc, cs: createCommandStack(doc)}; };
const nice = (x) => parseSpiceNumber(formatSpiceNumber(x)); // fixed point of format o parse
const strip = (s) => ({...s, counters: null});
const withLayout = (doc) => buildNetlist(doc, {layout: true}).text;
const errors = (r) => r.diagnostics.filter((d) => d.severity === 'error');
/** node partition of the cards of a netlist text: Map(card id -> nodes) */
const cardNodes = (text) => new Map(text.split('\n').slice(1).filter((l) => /^[RCLVID]/i.test(l)).map((l) => { const t = l.split(/\s+/); return [t[0], t.slice(1, 3)]; }));
/** two netlists define the same connectivity up to node renaming */
function sameNets(a, b) {
  const A = cardNodes(a), B = cardNodes(b), map = new Map(), rev = new Map();
  assert.deepEqual([...A.keys()].sort(), [...B.keys()].sort());
  for (const [id, na] of A) na.forEach((n, i) => {
    const m = B.get(id)[i];
    if (n === '0' || m === '0') return assert.equal(n, m);
    assert.ok((map.get(n) ?? m) === m && (rev.get(m) ?? n) === n, `${id}: ${n} vs ${m}`);
    map.set(n, m); rev.set(m, n);
  });
}
function diodeDoc() {
  const {doc, cs} = setup();
  cs.addComponent({type: 'vsource', position: {x: 0, y: 0}, params: {dc: 5}});
  cs.addComponent({type: 'resistor', position: {x: 100, y: 0}, params: {value: 1000}});
  cs.addComponent({type: 'diode', position: {x: 200, y: 0}});
  cs.addComponent({type: 'ground', position: {x: 100, y: 100}});
  cs.addWire({from: P('V1', 'plus'), to: P('R1', 'a')});
  cs.addWire({from: P('R1', 'b'), to: P('D1', 'anode')});
  cs.addWire({from: P('D1', 'cathode'), to: P('GND1', 'gnd')});
  cs.addWire({from: P('V1', 'minus'), to: P('GND1', 'gnd')});
  return {doc, cs};
}

test('resistor symbol selection survives layout netlist and does not change the electrical circuit', () => {
  const {doc, cs} = diodeDoc();
  const before = buildNetlist(doc).text;
  cs.setParam('R1', 'symbolStyle', 'rectangle');
  assert.equal(buildNetlist(doc).text, before);
  const text = withLayout(doc);
  assert.match(text, /\* @params R1 symbolStyle=rectangle/);
  const parsed = analogDomain.parse(text);
  assert.deepEqual(errors(parsed), []);
  const restored = fromJSON({format: FORMAT, ...parsed.state}, registry);
  assert.equal(restored.getComponent('R1').params.symbolStyle, 'rectangle');
  assert.equal(restored.getComponent('R1').params.value, 1000);
  assert.equal(buildNetlist(restored).text, before);
  assert.equal(solveNonlinearDC(text).converged, true);
});

test('RLC and diode symbols do not alter cards, model parameters or connections', () => {
  for (const [type, styles] of [['resistor', ['zigzag', 'rectangle']], ['capacitor', ['parallel-plates', 'polarized']], ['inductor', ['air-core', 'iron-core']], ['diode', ['automatic-diode', 'standard-diode', 'schottky', 'zener', 'tvs']]]) {
    const {doc, cs} = diodeDoc();
    const id = type === 'resistor' ? 'R1' : type === 'diode' ? 'D1' : cs.addComponent({type, position: {x: 300, y: 0}});
    const electrical = buildNetlist(doc).text;
    const wires = JSON.stringify(doc.state.wires);
    const otherParams = {...doc.getComponent(id).params}; delete otherParams.symbolStyle;
    for (const style of styles) {
      cs.setParam(id, 'symbolStyle', style);
      assert.equal(buildNetlist(doc).text, electrical, `${type}: ${style}`);
      assert.equal(JSON.stringify(doc.state.wires), wires);
      const parsed = analogDomain.parse(withLayout(doc));
      assert.deepEqual(errors(parsed), []);
      const reopened = fromJSON({format: FORMAT, ...parsed.state}, registry).getComponent(id);
      assert.equal(reopened.params.symbolStyle, style);
      const params = {...reopened.params}; delete params.symbolStyle;
      assert.deepEqual(params, otherParams);
    }
  }
});

test('op-amp always shows + and −: no symbol without the marks; gain and layout netlist round trip', () => {
  const {doc,cs}=setup();
  assert.deepEqual(registry.getType('opamp_no_power').params.symbolStyle.options,['opamp-marked']);
  cs.addComponent({type:'opamp_no_power',position:{x:0,y:0},params:{gain:200}});
  const parsed=analogDomain.parse(withLayout(doc));
  assert.deepEqual(errors(parsed),[]);
  const reopened=fromJSON({format:FORMAT,...parsed.state},registry).getComponent('E1');
  assert.equal(reopened.params.symbolStyle,'opamp-marked');
  assert.equal(reopened.params.gain,200);
});

test('transistor circle is visual only and survives layout round trip', () => {
  for (const type of ['npn_bipolar_transistor','pnp_bipolar_transistor','n_channel_e_mosfet_transistor','p_channel_e_mosfet_transistor']) {
    const {doc,cs}=setup(), id=cs.addComponent({type,position:{x:0,y:0}}), before=buildNetlist(doc).text;
    cs.setParam(id,'symbolStyle','transistor-no-circle');
    assert.equal(buildNetlist(doc).text,before);
    const parsed=analogDomain.parse(withLayout(doc));
    assert.deepEqual(errors(parsed),[]);
    assert.equal(fromJSON({format:FORMAT,...parsed.state},registry).getComponent(id).params.symbolStyle,'transistor-no-circle');
  }
});

test('layout comments keep the netlist valid SPICE and are deterministic', () => {
  const {doc} = diodeDoc();
  const t = withLayout(doc);
  assert.equal(t, withLayout(doc));
  assert.ok(t.includes('* @pos R1 100 0 r0') && t.includes('* @ground GND1 100 100 r0') && /\* @wire W1 V1\.plus R1\.a /.test(t));
  assert.ok(t.trimEnd().endsWith('.end'));
  assert.equal(buildNetlist(doc).text, t.split('\n').filter((l) => !l.startsWith('* @')).join('\n'));
  assert.ok(solveNonlinearDC(t).converged);
});

let checked = 0;
test('round trip (property): parse(buildNetlist(D,{layout})) reproduces D and the text byte for byte', () => {
  const types = ['resistor', 'capacitor', 'inductor', 'vsource', 'isource', 'diode', 'ground', 'netlabel', 'vcontrolled', 'icontrolled', 'vcontrolled', 'icontrolled', 'ammeter'];
  const names = ['out', 'in', 'vcc', 'a', 'b', '0'];
  const vals = [1, 4.7, 10, 22, 100, 330, 1000, 4700, 2.2e-6, 1e-9, 0.5, 3.3];
  for (let seed = 1; seed <= 150   /* a controlled source with its control pin free or an unknown written signal is refused by buildNetlist: the seed is skipped */; seed++) {
    const rnd = mulberry32(seed), pick = (a) => a[Math.floor(rnd() * a.length)], int = (n) => Math.floor(rnd() * n);
    const {doc, cs} = setup();
    const n = 3 + int(8);
    for (let i = 0; i < n; i++) {
      const type = pick(types), params = {};
      if (type === 'resistor' || type === 'capacitor' || type === 'inductor') { params.value = nice(type === 'resistor' ? pick(vals) * 1000 : pick(vals) * 1e-3); if (type !== 'resistor' && rnd() < 0.4) params.ic = formatSpiceNumber(nice(pick(vals) / 10)); }
      if (type === 'vsource' || type === 'isource') {
        params.mode = pick(['dc', 'ac', 'pulse', 'sin', 'pwl']);
        params.dc = nice(pick(vals)); params.acMag = nice(pick(vals)); params.v1 = nice(pick(vals)); params.v2 = nice(pick(vals) + 1);
        params.per = nice(1e-3); params.pw = nice(2e-4); params.tr = nice(1e-6); params.tf = nice(1e-6); params.vo = nice(pick(vals)); params.va = nice(pick(vals)); params.freq = nice(pick(vals) * 100);
        if (rnd() < 0.5) params.points = '0 0 1m 2 2m 1';
      }
      if (type === 'netlabel') params.name = pick(names);
      if (type === 'vcontrolled' || type === 'icontrolled') {   // control pin u, or a written signal (a label name of this sheet, when it exists)
        params.gain = nice(pick(vals) - 5);
        if (rnd() < 0.4) { params.symbolStyle = 'name'; params.signal = pick(names.filter((x) => x !== '0')); }
      }
      if (type === 'diode' && rnd() < 0.4) { params.bv = nice(Math.min(pick(vals), 1000));   // BV <= 1000 V (schema)
        params.ibv = nice(pick(vals) * 1e-3); }
      const id = cs.addComponent({type, position: {x: 10 * int(30), y: 10 * int(20)}, rotation: pick([0, 90, 180, 270]), mirror: rnd() < 0.3, params});
      if (rnd() < 0.3 && type !== 'netlabel') cs.setDisplay(id, pick([{name: false}, {value: false}, {name: false, value: false}]));
    }
    const ports = doc.state.components.flatMap((c) => registry.getType(c.type).ports.map((p) => P(c.id, p.id)));
    for (let k = 0; k < n * 1.5; k++) {
      const a = pick(ports), b = pick(ports);
      try {
        if (rnd() < 0.2 && doc.state.wires.length) { const w = pick(doc.state.wires), pts = doc.wirePoints(w.id); const q = pts[0]; cs.addWire({from: pick(ports), to: {wireId: w.id, point: {x: q.x, y: q.y}}}); }
        else cs.addWire({from: a, to: b, vertices: rnd() < 0.5 ? [{x: 10 * int(30), y: 10 * int(20)}] : []});
      } catch { /* refused connection */ }
    }
    if (rnd() < 0.3) cs.begin(), cs.commit();
    let built;
    try { built = buildNetlist(doc, {layout: true}); } catch { continue; }
    if (built.diagnostics.some((d) => d.code === 'label-conflict')) continue;
    checked++;
    const r = analogDomain.parse(built.text);
    assert.deepEqual(errors(r), [], `seed ${seed}`);
    assert.deepEqual(strip(r.state), strip(JSON.parse(JSON.stringify(doc.state))), `seed ${seed}`);
    const doc2 = fromJSON({format: FORMAT, ...r.state}, registry);
    assert.equal(buildNetlist(doc2, {layout: true}).text, built.text, `seed ${seed}`);
  }
  assert.ok(checked >= 30, `only ${checked} seeds exercised`);
  console.log('property seeds checked:', checked);
});

test('meta title and analysis cards round trip', () => {
  const {doc} = diodeDoc();
  const st = JSON.parse(JSON.stringify(doc.state));
  st.meta = {title: 'My circuit', analysis: {op: true, ac: {sweep: 'dec', points: 10, fstart: 1, fstop: 1e6}, tran: {tstep: 1e-6, tstop: 1e-3, tstart: 0, tmax: 0, uic: true}}};
  const d = createDocument({domain: 'analog', registry, state: st});
  const t = withLayout(d);
  assert.ok(t.startsWith('My circuit\n') && t.includes('.op\n') && t.includes('.ac dec 10 1 1meg\n') && t.includes('.tran 1u 1m UIC\n'));
  const r = analogDomain.parse(t);
  assert.deepEqual(errors(r), []);
  assert.deepEqual(r.state.meta, st.meta);
  assert.equal(buildNetlist(createDocument({domain: 'analog', registry, state: r.state}), {layout: true}).text, t);
});

test('edit a value in the text: only that parameter changes, one undo restores', () => {
  const {doc, cs} = diodeDoc();
  const base = JSON.stringify(doc.state), t = withLayout(doc);
  const before = cs.undoDepth;
  const res = applyNetlistText(cs, t.replace('R1 N001 N002 1k', 'R1 N001 N002 2.2k'));
  assert.ok(res.ok && res.changed);
  assert.deepEqual(res.summary.changed, ['R1']);
  assert.equal(doc.getComponent('R1').params.value, 2200);
  const next = JSON.parse(JSON.stringify(doc.state)), old = JSON.parse(base);
  old.components.find((c) => c.id === 'R1').params.value = 2200;
  assert.deepEqual(next, old);
  assert.equal(cs.undoDepth, before + 1);
  cs.undo();
  assert.equal(JSON.stringify(doc.state), base);
  // the same text again is a no-op
  assert.equal(applyNetlistText(cs, t).changed, false);
  assert.equal(cs.undoDepth, before);
});

test('text without layout comments keeps positions, grounds and wires of the previous document', () => {
  const {doc, cs} = diodeDoc();
  const plain = buildNetlist(doc).text, base = JSON.stringify(doc.state);
  assert.equal(applyNetlistText(cs, plain).changed, false);
  assert.equal(JSON.stringify(doc.state), base);
  assert.ok(applyNetlistText(cs, plain.replace('DC 5', 'DC 9')).changed);
  assert.equal(doc.getComponent('V1').params.dc, 9);
  assert.equal(doc.state.wires.length, 4);
});

test('a new card without @pos is placed in free space and connected to its nodes', () => {
  const {doc, cs} = diodeDoc();
  const t = withLayout(doc).replace('D1 N002 0 D1_m', 'D1 N002 0 D1_m\nR2 N002 0 2k');
  const res = applyNetlistText(cs, t);
  assert.ok(res.ok, JSON.stringify(res.diagnostics));
  assert.ok(res.summary.added.includes('R2'));
  const out = buildNetlist(doc).text;
  sameNets(out, t);
  const boxes = doc.state.components.map((c) => { const p = doc.ports(c.id).map((q) => q.position); return {id: c.id, x0: Math.min(...p.map((q) => q.x)), x1: Math.max(...p.map((q) => q.x)), y0: Math.min(...p.map((q) => q.y)), y1: Math.max(...p.map((q) => q.y))}; });
  const r2 = doc.state.components.find((c) => c.id === 'R2'), pos = r2.position;
  assert.ok(!doc.state.components.some((c) => c.id !== 'R2' && c.position.x === pos.x && c.position.y === pos.y));
  const bb = boxes.find((b) => b.id === 'R2');
  for (const o of boxes) if (o.id !== 'R2') assert.ok(bb.x1 < o.x0 || o.x1 < bb.x0 || bb.y1 < o.y0 || o.y1 < bb.y0, `R2 overlaps ${o.id}`);
  cs.undo();
  assert.equal(doc.getComponent('R2'), null);
});

test('automatic placement is deterministic and a standalone text builds a connected document', () => {
  const t = 'T\nV1 in 0 DC 5\nR1 in out 1k\nR2 out 0 2k\nC1 out 0 1u\n.end\n';
  const a = analogDomain.parse(t), b = analogDomain.parse(t);
  assert.deepEqual(errors(a), []);
  assert.deepEqual(a, b);
  const doc = createDocument({domain: 'analog', registry, state: a.state});
  sameNets(buildNetlist(doc).text, t);
  const c = JSON.stringify(a.state.components.map((x) => x.position));
  assert.equal(new Set(a.state.components.map((x) => x.position.x + ',' + x.position.y)).size, a.state.components.length, c);
});

test('distant ports of one node are joined by net labels named after the node', () => {
  const {doc, cs} = diodeDoc();
  cs.moveComponents('D1', 60, 0);                       // keep geometry; now add a far-away resistor
  const t = withLayout(doc).replace('.end', 'R2 N002 0 1k\n* @pos R2 1200 600 r0\n.end');
  const r = analogDomain.parse(t);
  assert.deepEqual(errors(r), []);
  const d2 = createDocument({domain: 'analog', registry, state: r.state});
  assert.ok(d2.state.components.some((c) => c.type === 'netlabel' && c.params.name === 'N002'));
  sameNets(buildNetlist(d2).text, t);
});

test('removing a card removes the component and its dangling wires', () => {
  const {doc, cs} = diodeDoc();
  const t = withLayout(doc).split('\n').filter((l) => !/^R1 /.test(l) && !/^\* @pos R1/.test(l)).join('\n');
  const res = applyNetlistText(cs, t);
  assert.ok(res.ok, JSON.stringify(res.diagnostics));
  assert.deepEqual(res.summary.removed, ['R1']);
  assert.equal(doc.getComponent('R1'), null);
  assert.ok(doc.state.wires.every((w) => ![w.from, w.to].some((e) => e.componentId === 'R1')));
  assert.equal(doc.state.wires.length, 2);
  const out = buildNetlist(doc).text;
  assert.ok(!out.includes('R1'));
  sameNets(out, buildNetlist(createDocument({domain: 'analog', registry, state: analogDomain.parse(t).state})).text);
});

test('renaming a node in the text: connectivity follows (wires of the moved port are rebuilt)', () => {
  const {doc, cs} = diodeDoc();
  // D1 anode moves from the R1/D1 node to a new node shared with a new resistor R2
  const t = withLayout(doc).replace('D1 N002 0 D1_m', 'D1 X 0 D1_m').replace('V1 N001 0 DC 5', 'V1 N001 0 DC 5\nR2 N002 X 1k');
  const res = applyNetlistText(cs, t);
  assert.ok(res.ok, JSON.stringify(res.diagnostics));
  sameNets(buildNetlist(doc).text, t);
  assert.ok(res.summary.rebuilt.wiresDropped >= 1 && res.summary.rebuilt.wiresAdded >= 1);
});

test('renaming a component with the same type and nodes keeps position, display and wires; otherwise remove + add', () => {
  const {doc, cs} = diodeDoc();
  cs.setDisplay('R1', {value: false});
  const t = buildNetlist(doc).text.replace('R1 ', 'R9 ');
  const res = applyNetlistText(cs, t);
  assert.ok(res.ok);
  assert.deepEqual(res.summary.renamed, [['R1', 'R9']]);
  const r = doc.getComponent('R9');
  assert.deepEqual(r.position, {x: 100, y: 0});
  assert.deepEqual(r.display, {name: true, value: false});
  assert.equal(doc.state.wires.length, 4);
  const t2 = buildNetlist(doc).text.replace('R9 N001 N002 1k', 'R5 N001 0 2k');
  const res2 = applyNetlistText(cs, t2);
  assert.deepEqual(res2.summary.renamed, []);
  assert.ok(res2.summary.added.includes('R5'));
  assert.deepEqual(res2.summary.removed, ['R9']);
});

test('errors: the document is not changed and diagnostics carry line numbers', () => {
  const {doc, cs} = diodeDoc();
  const base = JSON.stringify(doc.state), depth = cs.undoDepth, t = withLayout(doc);
  const endLine = t.split('\n').indexOf('.end') + 1;
  const cases = [
    [t.replace('R1 N001 N002 1k', 'R1 N001 N002 1k!!'), 3, 'invalid-number'],
    [t.replace('.end', 'J1 a b c\n.end'), endLine, 'unsupported-card'],
    [t.replace('R1 N001 N002 1k', 'R1 N001 N002'), 3, 'syntax'],
    [t.replace('V1 N001 0 DC 5', 'V1 N001 0 DC 5\nR1 N001 0 5'), 4, 'duplicate-id'],
    [t.replace('.end', '.four 1k v(N001)\n.end'), endLine, 'unsupported-directive'],
    [t.replace('R1 N001 N002 1k', 'R1 N001 N002 0'), 3, 'param-range'],
    [t.replace('D1 N002 0 D1_m', 'D1 N002 0 nomodel'), 4, 'unknown-model']
  ];
  for (const [text, line, code] of cases) {
    const res = applyNetlistText(cs, text);
    assert.equal(res.ok, false, code);
    const d = res.diagnostics.find((x) => x.code === code);
    assert.ok(d && d.severity === 'error', code + JSON.stringify(res.diagnostics));
    assert.equal(d.line, line, code);
    assert.equal(JSON.stringify(doc.state), base);
    assert.equal(cs.undoDepth, depth);
  }
  // parse still returns the other components
  const r = analogDomain.parse(t.replace('R1 N001 N002 1k', 'R1 N001 N002 1k!!'));
  assert.equal(r.ok, false);
  assert.ok(r.state.components.some((c) => c.id === 'V1') && !r.state.components.some((c) => c.id === 'R1'));
});

test('.model change updates the diode parameters', () => {
  const {doc, cs} = diodeDoc();
  const res = applyNetlistText(cs, withLayout(doc).replace('D(IS=10f N=1)', 'D(IS=2p N=1.5)'));
  assert.ok(res.ok && res.changed);
  assert.deepEqual(res.summary.changed, ['D1']);
  assert.equal(doc.getComponent('D1').params.n, 1.5);
  assert.ok(Math.abs(doc.getComponent('D1').params.is - 2e-12) < 1e-26);
});

test('PULSE / SIN / PWL / AC parameters round trip through the text, inactive ones through @params', () => {
  const {doc, cs} = setup();
  cs.addComponent({type: 'vsource', position: {x: 0, y: 0}, params: {mode: 'pulse', dc: 2, v1: 0, v2: 5, td: nice(1e-4), tr: nice(1e-6), tf: nice(2e-6), pw: nice(3e-4), per: nice(1e-3)}});
  cs.addComponent({type: 'vsource', position: {x: 100, y: 0}, params: {mode: 'sin', vo: 1, va: 2, freq: nice(1e3), td: 0, theta: 10, phase: 30}});
  cs.addComponent({type: 'isource', position: {x: 200, y: 0}, params: {mode: 'pwl', points: '0 0 1m 2 3m 1'}});
  cs.addComponent({type: 'vsource', position: {x: 300, y: 0}, params: {mode: 'ac', dc: 1, acMag: 2, acPhase: 45}});
  const t = withLayout(doc);
  assert.ok(t.includes('PULSE(0 5 100u 1u 2u 300u 1m)') && t.includes('SIN(1 2 1k 0 10 30)') && t.includes('PWL(0 0 1m 2 3m 1)') && t.includes('DC 1 AC 2 45'));
  assert.ok(t.includes('* @params V1 dc=2'));
  const r = analogDomain.parse(t);
  assert.deepEqual(errors(r), []);
  assert.deepEqual(strip(r.state), strip(JSON.parse(JSON.stringify(doc.state))));
  // plain SPICE (no layout) is accepted too, with SPICE-style DC prefix before a waveform
  const r2 = analogDomain.parse('t\nV1 a 0 DC 3 SIN(0 1 1k)\nR1 a 0 1k\n.end\n');
  assert.deepEqual(errors(r2), []);
  assert.equal(r2.state.components.find((c) => c.id === 'V1').params.dc, 3);
});

test('labels and grounds round trip; a label ties distant wire clusters by name; the 0 node uses one ground per port', () => {
  const {doc, cs} = setup();
  cs.addComponent({type: 'vsource', position: {x: 0, y: 0}});
  cs.addComponent({type: 'resistor', position: {x: 400, y: 200}});
  cs.addComponent({type: 'netlabel', position: {x: 40, y: -20}, params: {name: 'sig'}});
  cs.addComponent({type: 'netlabel', position: {x: 380, y: 210}, params: {name: 'sig'}});
  cs.addWire({from: P('V1', 'plus'), to: P('LBL1', 'p')});
  cs.addWire({from: P('R1', 'a'), to: P('LBL2', 'p')});
  const t = withLayout(doc);
  assert.ok(t.includes('* @label LBL1 sig 40 -20 r0'));
  const r = analogDomain.parse(t);
  assert.deepEqual(errors(r), []);
  assert.deepEqual(strip(r.state), strip(JSON.parse(JSON.stringify(doc.state))));
  // node 0 from plain text: a ground symbol per port that needs it
  const g = analogDomain.parse('t\nV1 a 0 5\nR1 a 0 1k\n.end\n');
  assert.deepEqual(errors(g), []);
  assert.equal(g.state.components.filter((c) => c.type === 'ground').length, 2);
  sameNets(buildNetlist(createDocument({domain: 'analog', registry, state: g.state})).text, 't\nV1 a 0 5\nR1 a 0 1k\n.end\n');
});

test('operating point of the parsed document equals the OP of the text (solveNonlinearDC)', () => {
  const text = 'RC divider\nV1 in 0 DC 5\nR1 in mid 1k\nD1 mid out D1_m\nR2 out 0 2.2k\nI1 0 mid DC 1m\n.model D1_m D(IS=10f N=1)\n.end\n';
  const r = analogDomain.parse(text);
  assert.deepEqual(errors(r), []);
  const doc = createDocument({domain: 'analog', registry, state: r.state});
  const a = solveNonlinearDC(text), b = solveNonlinearDC(buildNetlist(doc, {analysis: 'op'}).text);
  assert.ok(a.converged && b.converged);
  const nets = (t) => cardNodes(t);
  const A = nets(text), B = nets(buildNetlist(doc).text);
  for (const id of ['R1', 'R2', 'V1']) {
    const na = A.get(id), nb = B.get(id);
    for (let i = 0; i < 2; i++) if (na[i] !== '0') assert.ok(Math.abs(a.nodeVoltages[na[i].toLowerCase()] - b.nodeVoltages[nb[i].toLowerCase()]) <= 1e-9 * Math.abs(a.nodeVoltages[na[i].toLowerCase()]) + 1e-12);
  }
});

test('stack.applyState validates, is one history entry and refuses invalid states', () => {
  const {doc, cs} = diodeDoc();
  const bad = {...JSON.parse(JSON.stringify(doc.state)), version: 99};
  assert.throws(() => cs.applyState(bad), (e) => e.code === 'unsupported-version');
  assert.equal(cs.applyState(doc.state), false);
});

/* ---------------- keepNodeNames ---------------- */
const DIVIDER = 'divider\nV1 in 0 DC 5\nR1 in out 1k\nR2 out 0 2k\n.end\n';
const labelNames = (doc) => doc.state.components.filter((c) => c.type === 'netlabel').map((c) => c.params.name).sort();
const noLayout = (t) => t.split('\n').filter((l) => !/^\*\s*@/.test(l)).join('\n');

test('keepNodeNames: user node names become net labels and survive regeneration; default drops them', () => {
  const plain = setup();
  assert.ok(applyNetlistText(plain.cs, DIVIDER).ok);
  assert.match(buildNetlist(plain.doc).text, /^V1 N001 0 DC 5$/m);
  assert.deepEqual(labelNames(plain.doc), []);

  const {doc, cs} = setup();
  const r = applyNetlistText(cs, DIVIDER, {keepNodeNames: true});
  assert.ok(r.ok, JSON.stringify(r.diagnostics));
  assert.deepEqual(labelNames(doc), ['in', 'out']);
  assert.equal(r.summary.rebuilt.labelsAdded, 2);
  const t = buildNetlist(doc).text;
  assert.match(t, /^V1 in 0 DC 5$/m); assert.match(t, /^R1 in out 1k$/m); assert.match(t, /^R2 out 0 2k$/m);
  // connectivity is the same as without labels and the solver agrees
  sameNets(t, DIVIDER);
  assert.ok(Math.abs(solveNonlinearDC(t).nodeVoltages.out - 10 / 3) < 1e-9);
  // regeneration: with and without layout comments, applying again is a no-op (no duplicated labels)
  const full = withLayout(doc), before = JSON.stringify(doc.state);
  for (const text of [full, noLayout(full), t]) {
    const again = applyNetlistText(cs, text, {keepNodeNames: true});
    assert.ok(again.ok && !again.changed, JSON.stringify(again.summary));
    assert.equal(JSON.stringify(doc.state), before);
  }
  // round trip of the layout text
  const copy = setup();
  assert.ok(applyNetlistText(copy.cs, full).ok);
  assert.equal(withLayout(copy.doc), full);
});

test('keepNodeNames: ground, automatic names and wired nodes need no label; labels never short different nodes', () => {
  const {doc, cs} = setup();
  const r = applyNetlistText(cs, 'x\nV1 N001 0 DC 1\nR1 n002 N001 1k\nR2 n002 0 1k\nC1 vc 0 1u\nR3 vc N001 10\n.end\n', {keepNodeNames: true});
  assert.ok(r.ok, JSON.stringify(r.diagnostics));
  assert.deepEqual(labelNames(doc), ['vc']);
  assert.ok(!buildNetlist(doc).diagnostics.some((d) => d.code === 'label-conflict'));
  sameNets(buildNetlist(doc).text, 'x\nV1 a 0 DC 1\nR1 b a 1k\nR2 b 0 1k\nC1 c 0 1u\nR3 c a 10\n.end\n');
});

test('keepNodeNames: renaming a node in the text renames its label (one undo restores)', () => {
  const {doc, cs} = setup();
  applyNetlistText(cs, DIVIDER, {keepNodeNames: true});
  const next = noLayout(withLayout(doc)).replaceAll('out', 'vout');
  const r = applyNetlistText(cs, next, {keepNodeNames: true});
  assert.ok(r.ok && r.changed);
  assert.deepEqual(labelNames(doc), ['in', 'vout']);
  assert.match(buildNetlist(doc).text, /^R2 vout 0 2k$/m);
  assert.equal(doc.state.components.filter((c) => c.type === 'netlabel').length, 2);
  cs.undo();
  assert.deepEqual(labelNames(doc), ['in', 'out']);
});

test('keepNodeNames: labels land on a free lead (never coincide with another port) in a crowded auto layout', () => {
  const {doc, cs} = setup();
  applyNetlistText(cs, 'x\nV1 in 0 DC 5\nR1 in a 1\nR2 a b 1\nR3 b out 1\nR4 out 0 1\n.end\n', {keepNodeNames: true});
  const t = buildNetlist(doc).text;
  assert.deepEqual(labelNames(doc), ['a', 'b', 'in', 'out']);
  sameNets(t, 'x\nV1 in 0 DC 5\nR1 in a 1\nR2 a b 1\nR3 b out 1\nR4 out 0 1\n.end\n');
});

test('op-amp (E) and MOSFET (M + .model NMOS/PMOS) cards: text -> graph -> text round trip and solved circuit', () => {
  const text = ['CS stage with PMOS load and op-amp', 'V1 vdd 0 DC 5', 'V2 g 0 DC 2', 'M1 d g 0 0 mn W=20u L=2u', 'M2 d d vdd vdd mp W=40u L=2u',
    'E1 out 0 d 0 10', 'R1 out 0 1k', '.model mn NMOS(VTO=1 KP=100u LAMBDA=0.01)', '.model mp PMOS(VTO=-1 KP=50u)', '.end'].join('\n');
  const {doc, cs} = setup();
  const r = applyNetlistText(cs, text);
  assert.equal(errors(r).length, 0, JSON.stringify(r.diagnostics));
  const types = Object.fromEntries(doc.state.components.map((c) => [c.id, c.type]));
  assert.equal(types.M1, 'n_channel_e_mosfet_transistor'); assert.equal(types.M2, 'p_channel_e_mosfet_transistor'); assert.equal(types.E1, 'opamp_no_power');
  assert.deepEqual(doc.getComponent('M1').params, {symbolStyle:'transistor-circle', modelLevel: 'mos-level1', labvt: 2, labk: 10/36000, w: 20e-6, l: 2e-6, vto: 1, kp: 100e-6, lambda: 0.01, cgs: 0, cgd: 0, cgs3: 1e-10, cgd3: 1e-11, cds3: 1e-11, tt: 1e-8, libraryFile: '', libraryModel: ''});
  assert.equal(doc.getComponent('E1').params.gain, 10);
  // graph -> text -> graph again keeps the parameters and the types
  const again = setup();
  const r2 = applyNetlistText(again.cs, withLayout(doc));
  assert.equal(errors(r2).length, 0, JSON.stringify(r2.diagnostics));
  for (const c of doc.state.components) { const o = again.doc.getComponent(c.id); assert.equal(o.type, c.type, c.id); assert.deepEqual(o.params, c.params, c.id); }
  // the generated netlist is accepted and solved by the native engine (gate fixed at 2 V, diode-connected PMOS load)
  const sol = solveNonlinearDC(parseNetlistForSolve(buildNetlist(doc).text));
  assert.ok(sol.converged);
  assert.ok(Math.abs(sol.nodeVoltages.n004 - 10 * sol.nodeVoltages.n003) < 1e-6); // N003 = drain node, N004 = op-amp output
  // diagnostics
  const bad = (t) => errors(applyNetlistText(setup().cs, t)).map((d) => d.code);
  assert.deepEqual(bad('t\nM1 d g s b mn\n.model mn NMOS(VTO=1)\n.end'), ['unsupported-mosfet-bulk']);
  assert.deepEqual(bad('t\nE1 out x inp inn\n.end'), ['syntax']);
  assert.deepEqual(bad('t\nM1 d g 0 0 nope\n.end'), ['unknown-model']);
  assert.deepEqual(bad('t\nM1 d g 0 0 mn AD=1p\n.model mn NMOS(VTO=1)\n.end'), ['unsupported-mosfet-param']);
  assert.equal(bad('t\nM1 d g 0 0 mn\n.model mn NMOS(VTO=1 GAMMA=0.4)\n.end').length, 0, 'unknown manufacturer parameters are ignored with a warning');
  const warn = (t) => applyNetlistText(setup().cs, t).diagnostics.filter((d) => d.severity === 'warning').map((d) => d.code);
  assert.ok(warn('t\nM1 d g 0 0 mn\n.model mn NMOS(VTO=1 GAMMA=0.4 LEVEL=3)\n.end').includes('ignored-model-param'));
  assert.ok(warn('t\nM1 d g 0 0 mn\n.model mn NMOS(VTO=1 LEVEL=3)\n.end').includes('model-level-approximated'));
  assert.equal(bad('t\nM1 d g 0 0 mn\n.model mn NMOS(VTO=1 W-1=2)\n.end')[0], 'unsupported-model-param');   // not even a parameter name
});

test('BJT (Q + .model NPN/PNP) cards: text -> graph -> text round trip, solved, and explicit diagnostics', () => {
  const text = ['CE stage', 'V1 vcc 0 DC 10', 'RB vcc b 930k', 'RC vcc c 2k', 'Q1 c b 0 qn', 'Q2 e c vcc qp', 'R2 e 0 1k',
    '.model qn NPN(IS=10f BF=120 BR=2)', '.model qp PNP(IS=20f)', '.end'].join('\n');
  const {doc, cs} = setup();
  const r = applyNetlistText(cs, text);
  assert.equal(errors(r).length, 0, JSON.stringify(r.diagnostics));
  assert.equal(doc.getComponent('Q1').type, 'npn_bipolar_transistor'); assert.equal(doc.getComponent('Q2').type, 'pnp_bipolar_transistor');
  const defaults = {symbolStyle:'transistor-circle', bjtModel: 'ebers-moll', labtemp:25, labva:80, labicbo:5e-9, vaf: 0, var: 0, ikf: 0, ikr: 0, cje: 0, vje: 0.75, mje: 0.33, cjc: 0, vjc: 0.75, mjc: 0.33, cjs: 0, vjs: 0.75, mjs: 0.33, tf: 0, tr: 0, libraryFile: '', libraryModel: ''};
  assert.deepEqual(doc.getComponent('Q1').params, {...defaults, is: 1e-14, bf: 120, br: 2});
  assert.deepEqual(doc.getComponent('Q2').params, {...defaults, is: parseSpiceNumber('20f'), bf: 100, br: 1}); // SPICE defaults for omitted parameters
  const again = setup();
  const r2 = applyNetlistText(again.cs, withLayout(doc));
  assert.equal(errors(r2).length, 0, JSON.stringify(r2.diagnostics));
  for (const c of doc.state.components) { const o = again.doc.getComponent(c.id); assert.equal(o.type, c.type, c.id); assert.deepEqual(o.params, c.params, c.id); }
  const sol = solveNonlinearDC(parseNetlistForSolve(buildNetlist(doc).text));
  assert.ok(sol.converged); assert.equal(sol.bjts.length, 2);
  assert.ok(Math.abs(sol.bjts[0].ic / sol.bjts[0].ib - 120) < 1);
  const bad = (t) => errors(applyNetlistText(setup().cs, t)).map((d) => d.code);
  assert.deepEqual(bad('t\nQ1 c b e s qn\n.model qn NPN()\n.end'), ['syntax']);
  assert.deepEqual(bad('t\nQ1 c b e nope\n.end'), ['unknown-model']);
  assert.deepEqual(bad('t\nQ1 c b e d1\n.model d1 D(IS=1f)\n.end'), ['wrong-model-kind']);
  assert.equal(bad('t\nQ1 c b e qn\n.model qn NPN(NF=1)\n.end').length, 0);   // manufacturer parameters the editor model lacks are ignored with a warning
  assert.ok(applyNetlistText(setup().cs, 't\nQ1 c b e qn\n.model qn NPN(IS=1f BF=80 NF=1 XTI=3)\n.end').diagnostics.some((d) => d.code === 'ignored-model-param' && /NF, XTI/.test(d.message)));
});

test('device capacitance model parameters: parsed from .model, emitted only when not default, and the solver accepts them', () => {
  const {doc, cs} = setup();
  const text = [
    'caps', 'V1 in 0 DC 5', 'R1 in a 1k', 'D1 a 0 d1', '.model d1 D(IS=1e-14 N=1 CJO=2p TT=5n)',
    'R2 in c 10k', 'Q1 d c 0 q1', '.model q1 NPN(IS=1e-14 BF=100 CJE=3p TF=0.4n)', 'R3 in d 1k',
    'M1 e in 0 0 m1 W=20u L=2u', '.model m1 NMOS(VTO=1 KP=100u CGS=4p CGD=1p)', 'R4 in e 1k', '.end', ''].join('\n');
  const r = applyNetlistText(cs, text);
  assert.equal(errors(r).length, 0, JSON.stringify(r.diagnostics));
  assert.equal(doc.getComponent('D1').params.cjo, 2e-12); assert.equal(doc.getComponent('D1').params.tt, 5e-9);
  assert.equal(doc.getComponent('Q1').params.cje, 3e-12); assert.equal(doc.getComponent('Q1').params.tf, 0.4e-9);
  assert.equal(doc.getComponent('M1').params.cgs, 4e-12); assert.equal(doc.getComponent('M1').params.cgd, 1e-12);
  const out = buildNetlist(doc).text;
  assert.match(out, /CJO=2p/); assert.match(out, /TT=5n/); assert.match(out, /CJE=3p/); assert.match(out, /TF=400p/); assert.match(out, /CGS=4p/); assert.match(out, /CGD=1p/);
  assert.doesNotMatch(out, /VJ=|VJE=|CJC=|TR=/, 'default values are not written');
  const bad = applyNetlistText(setup().cs, 'V1 a 0 DC 1\nD1 a 0 d1\n.model d1 D(CJO=-1p)\n.end\n');
  assert.ok(errors(bad).length > 0, 'negative CJO is rejected by the parameter range');
});
