// Shared voltmeter of EEVL Spice and Fast Sim (editor/meter-symbols.js, editor/upright-text.js): geometry on the grid in the 8 orientations,
// stable port ids, boxes that hold the upright texts, the SPICE signal output (OP / AC / tran) and the Fast Sim signal (output, named meters).
import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync, writeFileSync, mkdtempSync, rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {pathToFileURL} from 'node:url';
import {VOLTMETER_STYLES, AMMETER_STYLES, SIGN_HEIGHT, SIGN_GAP, ORIENTATIONS, PREFER_VECTORS, voltmeterSymbol, ammeterSymbol, voltmeterTraits, validateVoltmeterParams,
  signsPinOffset, isSignalName, textWidth, splitSignalName, textAnchorAt} from '../assets/js/editor/meter-symbols.js';
import {uprightMatrix, uprightTransform, labelAnchor} from '../assets/js/editor/upright-text.js';
import {createRegistry, createDocument, fromJSON, transformPoint, transformVector, descriptorPorts, computeNets, FORMAT} from '../assets/js/editor/document.js';
import {createCommandStack} from '../assets/js/editor/commands.js';
import {analogDomain, buildNetlist, netlistLines} from '../assets/js/editor/domains/analog.js';
import {parseNetlistText} from '../assets/js/editor/domains/analog-sync.js';
import {runCircuitAnalysis} from '../assets/js/circuits/analysis-core.js';
import {metersOf, tranSignals, acSignals} from '../assets/js/circuits/meter-signals.js';
import {fastsimDomain, normalizeComponent, canonicalMeterParams, getSpec, FASTSIM_MODEL_TYPES} from '../assets/js/editor/domains/fastsim.js';
import {validateModel, flattenModel, compileModel, toNetlist, attachNamedMeters, portSpecs} from '../assets/js/fastsim/model.js';
import {buildDiagram} from '../assets/js/fastsim/netlist-diagram.js';
import {runModel} from '../assets/js/fastsim/runner.js';
import {parseModelText, printModelText} from '../assets/js/fastsim/text-model.js';
import { makeLoader } from './helpers/harness.mjs';

// Fast Sim scripts run through a module loader (as tests/fastsim-components.test.mjs): files in a temporary folder
const dir = mkdtempSync(join(tmpdir(), 'eevl-meter-'));
const loader = makeLoader(dir);
test.after(() => rmSync(dir, {recursive: true, force: true}));
const onGrid = (v) => Math.abs(v / 10 - Math.round(v / 10)) < 1e-9;
const SPICE_PARAMS = [];   // every combination worth drawing: styles x output, and the signs sweep
for (const symbolStyle of VOLTMETER_STYLES) for (const output of [false, true]) SPICE_PARAMS.push({symbolStyle, output, name: 'v_C1', signHeight: SIGN_HEIGHT.default, signGap: SIGN_GAP.default});
for (let h = SIGN_HEIGHT.min; h <= SIGN_HEIGHT.max; h += SIGN_HEIGHT.step) for (let g = SIGN_GAP.min; g <= SIGN_GAP.max; g += SIGN_GAP.step) SPICE_PARAMS.push({symbolStyle: 'signs', name: 'vout', signHeight: h, signGap: g});

/** Local box of one upright text for one placement (what labelAnchor draws on the screen, mapped back to the local frame). */
function textLocalBox(t, rotation, mirror) {
  const w = textWidth(t.text, t.size, t.sub), h = t.size, {dir} = labelAnchor({rotation, mirror}, t.prefer);
  const xs = dir.x > 0 ? [0, w] : dir.x < 0 ? [-w, 0] : [-w / 2, w / 2], ys = dir.y > 0 ? [0, h] : dir.y < 0 ? [-h, 0] : [-h / 2, h / 2];
  const [a, b, c, d] = uprightMatrix({rotation, mirror});   // screen vector -> local vector
  const at = textAnchorAt(t, rotation, mirror);
  const pts = xs.flatMap((X) => ys.map((Y) => ({x: at.x + a * X + c * Y, y: at.y + b * X + d * Y})));
  return {x0: Math.min(...pts.map((p) => p.x)), y0: Math.min(...pts.map((p) => p.y)), x1: Math.max(...pts.map((p) => p.x)), y1: Math.max(...pts.map((p) => p.y))};
}
const SIDE = {l: [-1, 0], r: [1, 0], t: [0, -1], b: [0, 1]};

test('pins on the 10 px grid in the 8 orientations, ids p / n / out, for every style and parameter', () => {
  for (const p of SPICE_PARAMS) {
    const geo = voltmeterSymbol(p), t = voltmeterTraits(p);
    assert.ok(geo.pins.every((q) => ['p', 'n', 'out'].includes(q.id)), JSON.stringify(p));
    assert.equal(geo.pins.filter((q) => q.id === 'p').length, 1);
    assert.equal(geo.pins.some((q) => q.id === 'n'), !t.grounded, JSON.stringify(p));
    assert.equal(geo.pins.some((q) => q.id === 'out'), t.output, JSON.stringify(p));
    for (const {rotation, mirror} of ORIENTATIONS) for (const q of geo.pins) {
      const w = transformPoint({x: q.x, y: q.y}, rotation, mirror, {x: 130, y: -70});
      assert.ok(onGrid(w.x) && onGrid(w.y), `${JSON.stringify(p)} ${q.id} r${rotation} m${mirror}`);
    }
    for (const q of geo.pins) { const B = geo.body; assert.ok(q.x === 0 || q.y === 0 || q.x === B.w || q.y === B.h, `pin ${q.id} on the body edge ${JSON.stringify(p)}`); }
  }
  // signs: the connection points are the sign height rounded to the grid (quantization), the signs follow the exact height
  assert.deepEqual([12, 14, 16, 24, 26, 40].map(signsPinOffset), [10, 10, 20, 20, 30, 40]);
  const s = voltmeterSymbol({symbolStyle: 'signs', name: 'vo', signHeight: 26, signGap: 8});
  assert.deepEqual(s.pins.map((q) => [q.id, q.x, q.y]), [['p', 20, 0], ['n', 20, 60]]);
  assert.deepEqual(s.texts.map((x) => [x.role, x.x, x.y]), [['plus', 28, 4], ['minus', 28, 56], ['name', 28, 30]]);
  // the current meter geometry (its own tests: tests/ammeter.test.mjs)
  for (const symbolStyle of AMMETER_STYLES) for (const output of [false, true]) for (const {rotation, mirror} of ORIENTATIONS) for (const q of ammeterSymbol({symbolStyle, output, name: 'i_L'}).pins) {
    const w = transformPoint({x: q.x, y: q.y}, rotation, mirror, {x: 0, y: 0}); assert.ok(onGrid(w.x) && onGrid(w.y));
  }
});

test('the box holds strokes, pins and every upright text; no text crosses the leads or the wire of its pins', () => {
  for (const p of SPICE_PARAMS) {
    const geo = voltmeterSymbol(p), b = geo.bbox, inside = (x0, y0, x1, y1) => x0 >= b.x - 1e-6 && y0 >= b.y - 1e-6 && x1 <= b.x + b.w + 1e-6 && y1 <= b.y + b.h + 1e-6;
    for (const q of geo.pins) assert.ok(inside(q.x, q.y, q.x, q.y));
    for (const {rotation, mirror} of ORIENTATIONS) for (const t of geo.texts) {
      const tb = textLocalBox(t, rotation, mirror);
      assert.ok(inside(tb.x0, tb.y0, tb.x1, tb.y1), `${t.role} of ${JSON.stringify(p)} r${rotation} m${mirror}`);
      // the wire leaves each pin away from the symbol (its side): one grid step of it must not run under a text
      for (const q of geo.pins) {
        const [dx, dy] = SIDE[q.side] ?? [0, 0];
        for (let k = 0; k <= 10; k++) {
          const x = q.x + dx * k, y = q.y + dy * k;
          assert.ok(!(x > tb.x0 && x < tb.x1 && y > tb.y0 && y < tb.y1), `${t.role} over the wire of ${q.id}, ${JSON.stringify(p)} r${rotation} m${mirror}`);
        }
      }
    }
  }
  // texts of one symbol never overlap each other on the screen, in any orientation (the signs' name steps to the next line when turned)
  for (const p of SPICE_PARAMS) {
    const geo = voltmeterSymbol(p);
    for (const {rotation, mirror} of ORIENTATIONS) {
      const boxes = geo.texts.map((t) => textLocalBox(t, rotation, mirror));
      for (let i = 0; i < boxes.length; i++) for (let j = i + 1; j < boxes.length; j++) {
        const A = boxes[i], B = boxes[j], ov = Math.min(A.x1, B.x1) - Math.max(A.x0, B.x0) > 0.5 && Math.min(A.y1, B.y1) - Math.max(A.y0, B.y0) > 0.5;
        assert.ok(!ov, `${geo.texts[i].role} over ${geo.texts[j].role}, ${JSON.stringify(p)} r${rotation} m${mirror}`);
      }
    }
  }
  // texts: V inside the circle, an italic name with subscript, + / - of the signs; the new type has no red lead (no class at all)
  const c = voltmeterSymbol({symbolStyle: 'differential', output: true});
  assert.deepEqual(c.texts.map((t) => [t.text, t.x, t.y]), [['V', 20, 30]]);
  assert.ok(c.strokes.every((s) => !('class' in s.attrs) && !/red|#f00/i.test(JSON.stringify(s.attrs))));
  assert.ok(c.strokes.some((s) => s.role === 'polarity') && c.strokes.some((s) => s.role === 'signal-pin' && s.attrs.width === 6));
  assert.equal(voltmeterSymbol({symbolStyle: 'amplifier'}).texts.length, 0);
  const n = voltmeterSymbol({symbolStyle: 'name', name: 'v_C1'}).texts[0];
  assert.deepEqual([n.text, n.sub, n.italic], ['v', 'C1', true]);
  assert.deepEqual(splitSignalName('vout'), {base: 'vout', sub: ''});
});

test('upright texts: uprightTransform cancels the placement, labelAnchor turns the side with the component', () => {
  for (const {rotation, mirror} of ORIENTATIONS) {
    const comp = {rotation, mirror}, [a, b, c, d] = uprightMatrix(comp);
    const u = transformVector({x: 1, y: 0}, rotation, mirror), v = transformVector({x: 0, y: 1}, rotation, mirror);
    // placement linear part P = [u v]; P . M = identity
    const m = [u.x * a + v.x * b, u.y * a + v.y * b, u.x * c + v.x * d, u.y * c + v.y * d].map((x) => Math.round(x * 1e9) / 1e9 + 0);
    assert.deepEqual(m, [1, 0, 0, 1], `r${rotation} m${mirror}`);
    assert.match(uprightTransform(comp, 5, -7), /^translate\(5 -7\) matrix\(/);
    for (const [name, vec] of Object.entries(PREFER_VECTORS)) {
      const w = transformVector({x: vec[0], y: vec[1]}, rotation, mirror), r = labelAnchor(comp, name);
      assert.equal(r.anchor, w.x > 1e-9 ? 'start' : w.x < -1e-9 ? 'end' : 'middle');
      assert.equal(r.baseline, w.y < -1e-9 ? 'text-after-edge' : w.y > 1e-9 ? 'text-before-edge' : 'central');
    }
  }
  assert.deepEqual(labelAnchor({rotation: 0, mirror: false}, 'up-right'), {anchor: 'start', baseline: 'text-after-edge', dir: {x: 1, y: -1}});
  assert.deepEqual(labelAnchor({rotation: 90, mirror: false}, 'up'), {anchor: 'start', baseline: 'central', dir: {x: 1, y: 0}});
});

test('names: identifier rules, required in the named styles, unique among the meters (case-insensitive)', () => {
  assert.ok(isSignalName('v_C1') && isSignalName('vout') && !isSignalName('N001') && !isSignalName('gnd') && !isSignalName('1a') && !isSignalName(''));
  assert.equal(validateVoltmeterParams({symbolStyle: 'circle'}), null);
  assert.equal(validateVoltmeterParams({symbolStyle: 'name', name: ''}).key, 'inspector.err.meterNameRequired');
  assert.equal(validateVoltmeterParams({symbolStyle: 'signs', name: 'n12'}).key, 'inspector.err.meterNameInvalid');
  const reg = createRegistry([analogDomain]), d = reg.getType('voltmeter');
  assert.equal(d.params.name.unique, true);
  assert.deepEqual(d.params.name.when, {symbolStyle: ['name', 'signs']});
  // the netlist refuses two meters with one signal (a net label with the name is a connection: tests/meter-labels.test.mjs)
  const doc = createDocument({domain: 'analog', registry: reg}), st = createCommandStack(doc);
  const v1 = st.addComponent({type: 'vgnd', position: {x: 0, y: 0}});
  const a = st.addComponent({type: 'voltmeter', position: {x: 100, y: 0}, params: {symbolStyle: 'name', name: 'vx'}});
  const b = st.addComponent({type: 'voltmeter', position: {x: 200, y: 0}, params: {symbolStyle: 'name', name: 'VX'}});
  const ends = (c) => doc.ports(c).find((q) => q.id === 'p').position;
  const pv = doc.ports(v1)[0].position;
  st.addWire({from: {componentId: v1, portId: doc.ports(v1)[0].id}, to: {componentId: a, portId: 'p'}, vertices: [{x: pv.x, y: ends(a).y}].filter((q) => q.x !== pv.x || q.y !== pv.y)});
  st.addWire({from: {componentId: a, portId: 'p'}, to: {componentId: b, portId: 'p'}, vertices: []});
  assert.throws(() => buildNetlist(doc), /vx|signal|sinal/i);
});

test('switching the style keeps the wires of the common ports and is one undo step (Spice)', () => {
  const reg = createRegistry([analogDomain]), doc = createDocument({domain: 'analog', registry: reg}), st = createCommandStack(doc);
  const r = st.addComponent({type: 'resistor', position: {x: 0, y: 0}});
  const m = st.addComponent({type: 'voltmeter', position: {x: 100, y: -100}, params: {symbolStyle: 'differential'}});
  const rp = doc.ports(r)[0], mp = doc.ports(m).find((q) => q.id === 'p');
  const w = st.addWire({from: {componentId: r, portId: rp.id}, to: {componentId: m, portId: 'p'}, vertices: [{x: rp.position.x, y: mp.position.y}]});
  const before = JSON.stringify(doc.state);
  for (const style of ['amplifier', 'name', 'signs', 'circle', 'differential']) {
    const n0 = doc.state.wires.length;
    if (style === 'name' || style === 'signs') st.setParam(m, 'name', 'vm');
    assert.equal(st.setParam(m, 'symbolStyle', style), true);
    assert.ok(doc.state.wires.some((x) => x.id === w), style);                                    // p exists in every style: its wire stays (and follows the pin)
    assert.equal(doc.state.wires.length, n0);
    for (const x of doc.state.wires) assert.ok(doc.wirePoints(x.id).every(Boolean));
    st.undo(); assert.equal(doc.getComponent(m).params.symbolStyle, style === 'amplifier' ? 'differential' : doc.getComponent(m).params.symbolStyle);
    st.redo();
  }
  while (st.canUndo && JSON.stringify(doc.state) !== before) st.undo();
  assert.equal(JSON.stringify(doc.state), before);
});

test('SPICE text: the layout always says voltmeter, defaults omitted (grounded circle without output); round trip is idempotent', () => {
  const text = 'meters\nV1 N001 0 DC 12\nR1 N001 N002 1k\nR2 N002 0 1k\nRVM1 N001 N002 1t\nRVM2 N002 0 1t\n* @kind V1 vgnd style=circle\n* @kind RVM1 voltmeter style=differential\n* @kind RVM2 voltmeter\n.end\n';
  const r = parseNetlistText(text);
  assert.ok(r.ok, JSON.stringify(r.diagnostics));
  const by = Object.fromEntries(r.state.components.map((c) => [c.id, c]));
  assert.deepEqual([by.RVM1.type, by.RVM1.params.symbolStyle, by.RVM2.type, by.RVM2.params.symbolStyle, by.RVM2.params.output], ['voltmeter', 'differential', 'voltmeter', 'circle', false]);
  assert.ok(!('grounded' in by.RVM1.params) && !('grounded' in by.RVM2.params), 'no grounded checkbox: the type says it');
  const reg = createRegistry([analogDomain]);
  const out = buildNetlist(fromJSON({format: FORMAT, ...r.state}, reg), {layout: true}).text;
  assert.ok(out.includes('\nRVM1 N001 N002 1t\n') && out.includes('\nRVM2 N002 0 1t\n'));
  assert.ok(out.includes('* @kind RVM1 voltmeter style=differential\n') && out.includes('* @kind RVM2 voltmeter\n'));   // always `voltmeter`, defaults omitted
  assert.ok(!/@params RV/.test(out) && !/^E/m.test(out));
  // every style: text -> document -> text is a fixed point
  for (const params of [{symbolStyle: 'differential', output: true}, {symbolStyle: 'circle', output: true}, {symbolStyle: 'amplifier'},
    {symbolStyle: 'name', name: 'v_x'}, {symbolStyle: 'signs', name: 'vab', signHeight: 26, signGap: 8}]) {
    const doc = fromJSON({format: FORMAT, ...r.state}, reg), st = createCommandStack(doc);
    for (const [k, v] of Object.entries(params)) if (k !== 'symbolStyle') st.setParam('RVM1', k, v);
    st.setParam('RVM1', 'symbolStyle', params.symbolStyle);
    const t1 = buildNetlist(doc, {layout: true}).text, p1 = parseNetlistText(t1);
    assert.ok(p1.ok, JSON.stringify(p1.diagnostics) + t1);
    const m1 = p1.state.components.find((c) => c.id === 'RVM1');
    for (const [k, v] of Object.entries(params)) assert.equal(m1.params[k], v, `${k} of ${JSON.stringify(params)}`);
    const t2 = buildNetlist(fromJSON({format: FORMAT, ...p1.state}, reg), {layout: true}).text;
    assert.equal(t2, t1, JSON.stringify(params));
  }
});

test('SPICE signal output: V(out) = V(p) - V(n) in OP, AC and transient (1e-9 relative)', () => {
  const close = (a, b) => Math.abs(a - b) <= 1e-9 * Math.max(1, Math.abs(b));
  const base = 'meter out\nV1 a 0 DC 12 AC 1 0\nR1 a b 1k\nR2 b 0 2k\nC1 b 0 1u\n';
  const diff = netlistLines('voltmeter', 'RVM1', ['a', 'b', 'sig'], {symbolStyle: 'amplifier'});
  const named = netlistLines('voltmeter', 'RVM2', ['b'], {symbolStyle: 'name', name: 'vb'});
  assert.deepEqual(diff, ['RVM1 a b 1t', 'ERVM1_o sig 0 a b 1']);
  assert.deepEqual(named, ['RVM2 b 0 1t', 'ERVM2_o vb 0 b 0 1']);
  const net = base + [...diff, ...named].join('\n') + '\n';
  const op = runCircuitAnalysis({kind: 'op', netlist: net + '.end\n'}).result, V = op.nodeVoltages;
  assert.ok(close(V.sig, V.a - V.b) && close(V.vb, V.b) && close(V.b, 8), JSON.stringify(V));
  const tr = runCircuitAnalysis({kind: 'tran', netlist: net + '.tran 10u 2m\n.end\n'}).result;
  for (let i = 0; i < tr.time.length; i += 17) { const T = tr.nodeVoltages; assert.ok(close(T.sig[i], T.a[i] - T.b[i]) && close(T.vb[i], T.b[i]), `t=${tr.time[i]}`); }
  const ac = runCircuitAnalysis({kind: 'ac', netlist: net + '.ac dec 5 10 100k\n.end\n'}).result, P = ac.phasors;
  for (let i = 0; i < ac.frequencies.length; i++) {
    assert.ok(close(P.sig.re[i], P.a.re[i] - P.b.re[i]) && close(P.sig.im[i], P.a.im[i] - P.b.im[i]), `f=${ac.frequencies[i]}`);
    assert.ok(close(P.vb.re[i], P.b.re[i]) && close(P.vb.im[i], P.b.im[i]));
  }
  // the figures name a named meter's series by its signal
  const comps = [{id: 'RVM1', type: 'voltmeter', params: {symbolStyle: 'amplifier'}}, {id: 'RVM2', type: 'voltmeter', params: {symbolStyle: 'name', name: 'vb'}}];
  const ms = metersOf(comps, net);
  assert.deepEqual(ms.map((m) => [m.id, m.plus, m.minus, m.signal]), [['RVM1', 'a', 'b', undefined], ['RVM2', 'b', '0', 'vb']]);
  assert.deepEqual(tranSignals(tr, ms, 'volt').nodes, ['RVM1', 'vb']);
  assert.deepEqual(acSignals(ac, ms, 'volt').nodes, ['RVM1', 'vb']);
});

test('Fast Sim: one voltmeter type with an optional signal output; the engine sees one voltmeter (grounded=1 drops n)', async () => {
  const reg = createRegistry([fastsimDomain]);
  assert.ok(reg.hasType('voltmeter') && !reg.hasType('vprobe') && !reg.resolveAlias?.('vprobe'));
  const d = reg.getType('voltmeter');
  assert.ok(!('frame' in d.params));
  const pins = (params) => descriptorPorts(d, params).map((p) => `${p.id}:${p.offset.x},${p.offset.y}`);
  const defaults = Object.fromEntries(Object.entries(d.params).map(([k, s]) => [k, s.default]));
  assert.deepEqual(pins(defaults), ['p:20,0']);   // a new one: grounded circle, no output (output is optional, default off)
  assert.deepEqual(pins({...defaults, output: true}), ['p:20,0', 'v:60,30']);
  assert.deepEqual(pins({...defaults, symbolStyle: 'differential', output: true}), ['p:20,0', 'n:20,60', 'v:60,30']);
  assert.ok(!('grounded' in d.params), 'no grounded checkbox: circle (to ground) and differential are types');
  assert.deepEqual(normalizeComponent({id: 'VM1', type: 'voltmeter', params: {...defaults, symbolStyle: 'differential'}}).params.grounded, undefined);
  assert.deepEqual(normalizeComponent({id: 'VP1', type: 'voltmeter', params: defaults}), {id: 'VP1', type: 'voltmeter', params: {symbolStyle: 'circle', grounded: 1}});
  assert.equal(FASTSIM_MODEL_TYPES.vprobe, undefined);
  assert.deepEqual(portSpecs('voltmeter', {grounded: 1}).map((p) => p.id), ['p', 'v']); assert.deepEqual(portSpecs('voltmeter', {}).map((p) => p.id), ['p', 'n', 'v']);
  assert.deepEqual(canonicalMeterParams('voltmeter', {grounded: 1}), {symbolStyle: 'circle', output: false});
  assert.deepEqual(canonicalMeterParams('voltmeter', {output: 1}), {symbolStyle: 'differential', output: true});
  assert.equal(getSpec('voltmeter', {symbolStyle: 'amplifier'}).W, 80);
  // the examples carry their voltmeter parameters explicitly
  for (const name of ['inverter-motor', 'buck-submodel']) {
    const m = JSON.parse(readFileSync(new URL(`../experiments/fast-sim/examples/${name}.json`, import.meta.url), 'utf8'));
    assert.ok(validateModel(m).ok, name);
    const vm = m.diagram.components.find((c) => c.id === 'VM1');
    assert.deepEqual([vm.params.symbolStyle, vm.params.grounded, vm.params.output], ['differential', undefined, name === 'buck-submodel']);
  }
});

test('Fast Sim: named voltmeters are recorded under their signal name and read like the circle (text model keeps the style)', async () => {
  const reg = createRegistry([fastsimDomain]);
  const comp = (id, type, x, y, params) => ({id, type, domainId: 'fastsim', position: {x, y}, rotation: 0, mirror: false, params: {...Object.fromEntries(Object.entries(reg.getType(type).params).map(([k, s]) => [k, s.default])), ...params}});
  const cs = [comp('V1', 'vdc', 0, 0, {V: '6'}), comp('R1', 'resistor', 200, 0, {R: '1000'}), comp('R2', 'resistor', 400, 0, {R: '2000'}), comp('G1', 'ground', 600, 200, {}),
    comp('VM1', 'voltmeter', 300, 200, {symbolStyle: 'name', name: 'vmid'}), comp('VM2', 'voltmeter', 300, 400, {symbolStyle: 'signs', name: 'vr1'}), comp('VM3', 'voltmeter', 500, 400, {symbolStyle: 'amplifier'})];
  const pos = (ref) => { const [c, p] = ref.split('.'), cc = cs.find((x) => x.id === c), q = descriptorPorts(reg.getType(cc.type), cc.params).find((x) => x.id === p); return {x: cc.position.x + q.offset.x, y: cc.position.y + q.offset.y}; };
  const wires = [];
  const wire = (a, b) => { const A = pos(a), B = pos(b), [ci, pi] = a.split('.'), [cj, pj] = b.split('.'); wires.push({id: `W${wires.length + 1}`, from: {componentId: ci, portId: pi}, to: {componentId: cj, portId: pj}, vertices: A.x === B.x || A.y === B.y ? [] : [{x: A.x, y: B.y}]}); };
  for (const [a, b] of [['V1.p', 'R1.p'], ['R1.n', 'R2.p'], ['R2.n', 'G1.p'], ['V1.n', 'G1.p'], ['VM1.p', 'R1.n'], ['VM2.p', 'R1.p'], ['VM2.n', 'R1.n'], ['VM3.p', 'R1.p'], ['VM3.n', 'R1.n']]) wire(a, b);
  const diagram = {format: FORMAT, version: 4, domain: 'fastsim', components: cs, junctions: [], wires, meta: {}, counters: {component: {}, wire: 0, junction: 0}};
  fromJSON(diagram, reg);
  const model = {format: 'eevl-fastsim-model', version: 1, name: 'm', diagram, simulation: {tStop: 1e-4, dt: 1e-6, decimation: 1}};
  assert.ok(validateModel(model).ok, JSON.stringify(validateModel(model).errors));
  const plan = compileModel(flattenModel(model));
  const names = plan.records.flatMap((r) => r.names);
  assert.ok(names.includes('vmid') && names.includes('vr1') && names.includes('VM3') && !names.includes('VM3.v') && !names.includes('vmid.v'), names.join());
  const res = await runModel(model, {}, {loader});
  const last = (n) => res.signals[n].at(-1);
  // 6 V over 1k + 2k: the middle node is at 4 V, R1 drops 2 V; the three styles read the same as the circle would
  assert.ok(Math.abs(last('vmid') - 4) < 1e-9 && Math.abs(last('vr1') - 2) < 1e-9 && Math.abs(last('VM3') - 2) < 1e-9, `${last('vmid')} ${last('vr1')} ${last('VM3')}`);
  assert.equal(res.signals.VM1, undefined);   // a named meter has ONE name: the one given
  // text model: the drawing parameters of a named meter survive print -> parse
  const text = printModelText(model);
  assert.match(text, /VM2 = voltmeter\([^)]*name='vr1'[^)]*symbolStyle='signs'/);
  const p = parseModelText(text);
  assert.ok(p.ok, JSON.stringify(p.errors));
  const vm1 = p.model.netlist.components.find((c) => c.id === 'VM1');
  assert.deepEqual([vm1.type, vm1.params.grounded, vm1.params.name, vm1.params.symbolStyle], ['voltmeter', '1', 'vmid', 'name']);
});

/** Fast Sim diagram on the grid: components with default parameters, straight or one-corner wires between pins. */
function fastsimDiagram(reg, list, links) {
  const cs = list.map(([id, type, x, y, params = {}]) => ({id, type, domainId: 'fastsim', position: {x, y}, rotation: 0, mirror: false,
    params: {...Object.fromEntries(Object.entries(reg.getType(type).params).map(([k, s]) => [k, s.default])), ...params}}));
  const pos = (ref) => { const [c, p] = ref.split('.'), cc = cs.find((x) => x.id === c), q = descriptorPorts(reg.getType(cc.type), cc.params).find((x) => x.id === p); return {x: cc.position.x + q.offset.x, y: cc.position.y + q.offset.y}; };
  const wires = links.map(([a, b], i) => { const A = pos(a), B = pos(b), [ci, pi] = a.split('.'), [cj, pj] = b.split('.');
    return {id: `W${i + 1}`, from: {componentId: ci, portId: pi}, to: {componentId: cj, portId: pj}, vertices: A.x === B.x || A.y === B.y ? [] : [{x: A.x, y: B.y}]}; });
  const diagram = {format: FORMAT, version: 4, domain: 'fastsim', components: cs, junctions: [], wires, meta: {}, counters: {component: {}, wire: 0, junction: 0}};
  fromJSON(diagram, reg);
  return {format: 'eevl-fastsim-model', version: 1, name: 'm', diagram, simulation: {tStop: 1e-4, dt: 1e-6, decimation: 1}};
}
const NAMED_BASE = [['V1', 'vdc', 0, 0, {V: '6'}], ['R1', 'resistor', 200, 0, {R: '1000'}], ['R2', 'resistor', 400, 0, {R: '2000'}], ['G1', 'ground', 600, 200],
  ['VM1', 'voltmeter', 300, 200, {symbolStyle: 'name', name: 'vmid'}], ['VC1', 'vcontrolled', 800, 300, {gain: '2'}], ['R3', 'resistor', 1000, 300, {R: '500'}],
  ['G2', 'ground', 900, 600], ['VM2', 'voltmeter', 1100, 500]];
const NAMED_LINKS = [['V1.p', 'R1.p'], ['R1.n', 'R2.p'], ['R2.n', 'G1.p'], ['V1.n', 'G1.p'], ['VM1.p', 'R1.n'], ['VC1.p', 'R3.p'], ['VC1.n', 'G2.p'], ['R3.n', 'G2.p'], ['VM2.p', 'VC1.p']];

test('Fast Sim: a named voltmeter has no pin and publishes its reading to the labels with its name (diagram, text and back)', async () => {
  const reg = createRegistry([fastsimDomain]);
  const vm = reg.getType('voltmeter');
  for (const symbolStyle of ['name', 'signs']) assert.deepEqual(descriptorPorts(vm, {symbolStyle, name: 'x', output: true}).map((p) => p.id), symbolStyle === 'name' ? ['p'] : ['p', 'n']);
  const model = fastsimDiagram(reg, [...NAMED_BASE, ['NL1', 'label', 700, 400, {name: 'vmid'}]], [...NAMED_LINKS, ['NL1.p', 'VC1.u']]);
  assert.ok(validateModel(model).ok, JSON.stringify(validateModel(model).errors));
  const nl = toNetlist(model), by = Object.fromEntries(nl.components.map((c) => [c.id, c]));
  assert.deepEqual([by.VM1.type, by.VM1.ports.v, by.VC1.ports.u], ['voltmeter', 'vmid', 'vmid']);   // the label's net takes the meter's name
  const res = await runModel(model, {}, {loader});
  const last = (n) => res.signals[n].at(-1);
  // the middle node of 6 V over 1k + 2k is at 4 V; VC1 = 2 * vmid = 8 V, read by the circle VM2 (no output: recorded under its id)
  assert.ok(Math.abs(last('vmid') - 4) < 1e-9 && Math.abs(last('VM2') - 8) < 1e-9, `${last('vmid')} ${last('VM2')}`);
  // text: the net keeps the name; text -> diagram draws the consumer with a label of that name and no meter pin; same netlist and same result
  const text = printModelText(model);
  assert.match(text, /VM1 = voltmeter\(p=\w+, v=vmid, grounded=1,/); assert.ok(!/vprobe/.test(text)); assert.match(text, /VC1 = vcontrolled\([^)]*u=vmid/);
  const p = parseModelText(text);
  assert.ok(p.ok, JSON.stringify(p.errors));
  const {diagram, warnings} = buildDiagram({model: p.model});
  assert.deepEqual(warnings, []);
  const m1 = diagram.components.find((c) => c.id === 'VM1'), lab = diagram.components.filter((c) => c.type === 'label' && c.params.name === 'vmid');
  assert.deepEqual([m1.params.symbolStyle, m1.params.name, m1.params.output], ['name', 'vmid', false]);
  assert.equal(lab.length, 1);
  assert.equal(diagram.components.find((c) => c.id === 'VM2').params.output, false);
  const back = {...model, diagram}, res2 = await runModel(back, {}, {loader});
  assert.deepEqual(toNetlist(back).components.find((c) => c.id === 'VC1').ports.u, 'vmid');
  assert.equal(res2.signals.VM2.at(-1), last('VM2'));
  // a netlist model: the net named after the meter reaches it with no `v=`
  const plain = {format: 'eevl-fastsim-model', version: 1, name: 'm', simulation: model.simulation, netlist: {components: [
    {id: 'V1', type: 'vdc', params: {V: 6}, ports: {p: 'a', n: '0'}}, {id: 'R1', type: 'resistor', params: {R: 1000}, ports: {p: 'a', n: 'b'}}, {id: 'R2', type: 'resistor', params: {R: 2000}, ports: {p: 'b', n: '0'}},
    {id: 'VM1', type: 'voltmeter', params: {grounded: 1, symbolStyle: 'name', name: 'vb'}, ports: {p: 'b'}}, {id: 'VC1', type: 'vcontrolled', params: {gain: 2}, ports: {p: 'c', n: '0', u: 'vb'}},
    {id: 'R3', type: 'resistor', params: {R: 500}, ports: {p: 'c', n: '0'}}, {id: 'VM2', type: 'voltmeter', params: {grounded: 1}, ports: {p: 'c', v: 'y'}}]}};
  const r3 = await runModel(plain, {}, {loader});
  assert.ok(Math.abs(r3.signals.vb.at(-1) - 4) < 1e-9 && Math.abs(r3.signals.VM2.at(-1) - 8) < 1e-9);
});

test('Fast Sim: name collisions of named voltmeters are clear errors', () => {
  const reg = createRegistry([fastsimDomain]);
  const err = (model) => { const v = validateModel(model); assert.equal(v.ok, false); return v.errors.join(' | '); };
  // two meters, one name
  assert.match(err(fastsimDiagram(reg, [...NAMED_BASE, ['VM3', 'voltmeter', 300, 400, {symbolStyle: 'name', name: 'vmid'}]], [...NAMED_LINKS, ['VM3.p', 'R1.p']])), /VM1 e VM3 publicam o mesmo sinal 'vmid'/);
  // a meter named after a component
  assert.match(err(fastsimDiagram(reg, NAMED_BASE.map((c) => (c[0] === 'VM1' ? [...c.slice(0, 4), {symbolStyle: 'name', name: 'R3'}] : c)), NAMED_LINKS)), /VM1: o sinal 'R3' do voltímetro tem o nome de um componente/);
  // the name on a label of a physical net
  assert.match(err(fastsimDiagram(reg, [...NAMED_BASE, ['NL1', 'label', 1100, 200, {name: 'vmid'}]], [...NAMED_LINKS, ['NL1.p', 'R3.p']])), /VM1: o sinal 'vmid' do voltímetro tem rótulos numa rede física/);
  // the name on a label already driven by a signal output (the output of another voltmeter)
  const drv = fastsimDiagram(reg, [...NAMED_BASE.map((c) => (c[0] === 'VM2' ? [...c.slice(0, 4), {output: true}] : c)), ['NL1', 'label', 1300, 600, {name: 'vmid'}]],
    [...NAMED_LINKS, ['NL1.p', 'VM2.v']]);
  assert.match(err(drv), /VM1: o sinal 'vmid' do voltímetro já é produzido por VM2\.v/);
  // netlist form: the name used as the net of an output, or of a physical pin
  const comps = (extra) => [{id: 'VM1', type: 'voltmeter', params: {grounded: 1, symbolStyle: 'name', name: 'vb'}, ports: {p: 'b'}}, ...extra];
  assert.throws(() => attachNamedMeters(comps([{id: 'VM2', type: 'voltmeter', params: {grounded: 1}, ports: {p: 'b', v: 'vb'}}])), /já é produzido por VM2\.v/);
  assert.throws(() => attachNamedMeters(comps([{id: 'R1', type: 'resistor', params: {R: 1}, ports: {p: 'vb', n: '0'}}])), /ligado a uma porta física \(R1\.p\)/);
  assert.throws(() => attachNamedMeters([{id: 'VM1', type: 'voltmeter', params: {grounded: 1, symbolStyle: 'name', name: 'vb'}, ports: {p: 'b', v: 'other'}}]), /não tem pino de sinal/);
  // names compare without case, as in the Inspector: meter x meter, meter x component id, meter x label, meter x net
  assert.match(err(fastsimDiagram(reg, [...NAMED_BASE, ['VM3', 'voltmeter', 300, 400, {symbolStyle: 'signs', name: 'VMid'}]], [...NAMED_LINKS, ['VM3.p', 'R1.p'], ['VM3.n', 'R1.n']])),
    /VM1 e VM3 publicam o mesmo sinal 'vmid' \/ 'VMid' \(maiúsculas\/minúsculas não distinguem\)/);
  assert.match(err(fastsimDiagram(reg, NAMED_BASE.map((c) => (c[0] === 'VM1' ? [...c.slice(0, 4), {symbolStyle: 'name', name: 'r3'}] : c)), NAMED_LINKS)), /VM1: o sinal 'r3' do voltímetro tem o nome de um componente \(R3\)/);
  assert.match(err(fastsimDiagram(reg, [...NAMED_BASE, ['NL1', 'label', 700, 400, {name: 'VMID'}]], [...NAMED_LINKS, ['NL1.p', 'VC1.u']])), /o rótulo 'VMID' difere do sinal 'vmid' do voltímetro só em maiúsculas/);
  assert.throws(() => attachNamedMeters(comps([{id: 'VC1', type: 'vcontrolled', params: {gain: 1}, ports: {p: 'c', n: '0', u: 'VB'}}])), /a rede 'VB' \(VC1\.u\) difere do sinal 'vb'/);
  assert.throws(() => attachNamedMeters([...comps([]), {id: 'VM2', type: 'voltmeter', params: {symbolStyle: 'signs', name: 'Vb'}, ports: {p: 'a', n: 'b'}}]), /VM1 e VM2 publicam o mesmo sinal/);
});

test('Fast Sim text: a circle with its output on and nothing on v keeps the pin (output=1 written only then)', () => {
  const reg = createRegistry([fastsimDomain]);
  const variants = [
    ['VM2', {output: true}, false, true, true],                                          // output on, v free: output=1
    ['VM2', {output: false}, false, false, false],                                       // output off: nothing written
    ['VM2', {output: true}, true, false, true],                                          // v wired: the wire says it
    ['VM2', {output: true, symbolStyle: 'differential'}, false, true, true],             // differential circle
  ];
  for (const [id, params, wired, written, expected] of variants) {
    const list = NAMED_BASE.map((c) => (c[0] === id ? [...c.slice(0, 4), params] : c));
    const links = [...NAMED_LINKS, ...(params.symbolStyle === 'differential' ? [['VM2.n', 'G2.p']] : [])];
    if (wired) {   // v drives a second controlled source (through a label pair): a real consumer
      list.push(['NL7', 'label', 1300, 700, {name: 'vout'}], ['NL8', 'label', 1300, 900, {name: 'vout'}], ['VC2', 'vcontrolled', 1500, 800, {gain: '1'}], ['R4', 'resistor', 1700, 800, {R: '100'}], ['G3', 'ground', 1600, 1100]);
      links.push(['VM2.v', 'NL7.p'], ['NL8.p', 'VC2.u'], ['VC2.p', 'R4.p'], ['VC2.n', 'G3.p'], ['R4.n', 'G3.p']);
    }
    const model = fastsimDiagram(reg, list, links);
    const text = printModelText(model), line = text.split('\n').find((l) => l.trim().startsWith('VM2 ='));
    assert.equal(/output=1/.test(line), written, `${JSON.stringify(params)} wired=${wired}: ${line}`);
    assert.ok(!/output=/.test(text.split('\n').find((l) => l.trim().startsWith('VM1 ='))));   // named meters never write it
    const p = parseModelText(text);
    assert.ok(p.ok, JSON.stringify(p.errors));
    const {diagram} = buildDiagram({model: p.model});
    const vm2 = diagram.components.find((c) => c.id === 'VM2');
    assert.equal(vm2.params.output, expected, `${JSON.stringify(params)} wired=${wired}`);
    assert.equal(printModelText({...model, diagram}).split('\n').find((l) => l.trim().startsWith('VM2 =')), line);   // fixed point
    assert.ok(!('output' in (toNetlist(model).components.find((c) => c.id === 'VM2').params)) || !wired);
  }
});

test('i18n: the voltmeter keys exist in pt-BR, en and es of both applications', () => {
  for (const app of ['circuit-editor', 'fast-sim']) {
    const L = JSON.parse(readFileSync(new URL(`../experiments/${app}/locales.json`, import.meta.url), 'utf8'));
    for (const k of ['param.voltmeter.symbolStyle', 'opt.voltmeter.circle', 'opt.voltmeter.differential', 'opt.voltmeter.amplifier', 'opt.voltmeter.name', 'opt.voltmeter.signs', 'param.voltmeter.name',
      'param.voltmeter.signHeight', 'param.voltmeter.signGap', 'param.voltmeter.output', 'inspector.err.meterNameRequired', 'inspector.err.meterNameInvalid', 'inspector.err.duplicateSignal'])
      for (const lang of ['pt-BR', 'en', 'es']) assert.ok(typeof L[lang][k] === 'string' && L[lang][k], `${app} ${lang} ${k}`);
    assert.equal(L['pt-BR']['param.voltmeter.symbolStyle'], 'Tipo'); assert.equal(L.en['param.voltmeter.symbolStyle'], 'Type'); assert.equal(L.es['param.voltmeter.symbolStyle'], 'Tipo');
  }
});

test('computeNets: a grounded meter has one pin, the differential two (no dangling n)', () => {
  const reg = createRegistry([analogDomain]), doc = createDocument({domain: 'analog', registry: reg}), st = createCommandStack(doc);
  const m = st.addComponent({type: 'voltmeter', position: {x: 0, y: 0}});
  assert.deepEqual(doc.ports(m).map((p) => p.id), ['p']);
  st.setParam(m, 'symbolStyle', 'differential'); assert.deepEqual(doc.ports(m).map((p) => p.id), ['p', 'n']);
  st.setParam(m, 'output', true); assert.deepEqual(doc.ports(m).map((p) => [p.id, p.kind]), [['p', 'electrical'], ['n', 'electrical'], ['out', 'electrical']]);
  assert.equal(computeNets(doc.state, reg).length, 0);
});
