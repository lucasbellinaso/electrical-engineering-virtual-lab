import test from 'node:test';
import assert from 'node:assert/strict';
import {createRegistry, createDocument} from '../assets/js/editor/document.js';
import {createCommandStack} from '../assets/js/editor/commands.js';
import {analogDomain, buildNetlist, netlistLines, validateParams, waveShape, stepsToPoints, noiseToPoints, stepsFromPoints, periodicToPulse, periodicFromPulse} from '../assets/js/editor/domains/analog.js';
import {applyNetlistText} from '../assets/js/editor/domains/analog-sync.js';
import {analogSymbolRenderer} from '../assets/js/editor/domains/analog-view.js';
import {runCircuitAnalysis} from '../assets/js/circuits/analysis-core.js';

const pulse = (o) => ({mode: 'pulse', tr: 1e-6, tf: 1e-6, pw: 5e-4, per: 1e-3, ...o});

test('waveShape names the waveform of a source', () => {
  assert.equal(waveShape({mode: 'dc'}).shape, 'dc');
  assert.equal(waveShape({mode: 'sin'}).shape, 'sin');
  assert.equal(waveShape({mode: 'ac'}).shape, 'ac');                 // AC sweep has its own drawing
  assert.equal(waveShape({mode: 'square', va: 1}).shape, 'square'); assert.equal(waveShape({mode: 'triangle', va: 1}).shape, 'triangle');
  assert.deepEqual(waveShape({mode: 'sawtooth', va: -2}), {shape: 'sawtooth', falling: true});
  assert.equal(waveShape(pulse({})).shape, 'square');
  assert.equal(waveShape(pulse({pw: 1e-4})).shape, 'pulse');
  assert.equal(waveShape(pulse({tr: 5e-4, tf: 5e-4, pw: 0})).shape, 'triangle');
  assert.deepEqual(waveShape(pulse({tr: 1e-3, tf: 1e-9, pw: 0})), {shape: 'sawtooth', falling: false});
  assert.deepEqual(waveShape(pulse({tr: 1e-9, tf: 1e-3, pw: 0})), {shape: 'sawtooth', falling: true});
  assert.deepEqual(waveShape({mode: 'steps', v0: 0, steps: [[1, 1]]}), {shape: 'step', falling: false});
  assert.deepEqual(waveShape({mode: 'steps', v0: 3, steps: [[1, 2], [2, 0]]}), {shape: 'stairs', falling: true});
  assert.equal(waveShape({mode: 'pwl', points: [[0, 0], [1, 1]]}).shape, 'pwl');                        // a ramp is not a step
  assert.equal(waveShape({mode: 'pwl', points: [[0, 0], [1, 0], [1.1, 1], [2, 1]]}).shape, 'step');    // flat - ramp - flat
  assert.equal(waveShape({mode: 'pwl', points: [[0, 0], [1, 1], [2, 0]]}).shape, 'pwl');
});

test('steps: levels, times and transition time become a PWL card', () => {
  const p = {mode: 'steps', v0: 0, steps: [[1e-3, 1], [2e-3, 3], [4e-3, 0.5]], trans: 1e-4};
  assert.deepEqual(netlistLines('vsource', 'V1', ['a', '0'], p), ['V1 a 0 PWL(0 0 1m 0 1.1m 1 2m 1 2.1m 3 4m 3 4.1m 500m)']);
  assert.deepEqual(netlistLines('isource', 'I1', ['a', '0'], {mode: 'steps', v0: 1e-3, steps: [[0, 2e-3]], trans: 1e-6}), ['I1 a 0 PWL(0 1m 1u 2m)']);   // a step at t = 0 starts at once
  assert.equal(netlistLines('vsource', 'V1', ['a', '0'], p, {analysis: 'op'})?.[0] ?? 'V1 a 0 DC 0', 'V1 a 0 DC 0');
});
test('steps: each transition must end before the next one starts', () => {
  assert.ok(validateParams('vsource', {mode: 'steps', steps: [[1e-3, 1], [2e-3, 2]], trans: 1e-4}).ok);
  assert.equal(validateParams('vsource', {mode: 'steps', steps: [[1e-3, 1], [1.00005e-3, 2]], trans: 1e-4}).errors[0].code, 'order');
  assert.equal(validateParams('vsource', {mode: 'steps', steps: [[1e-3, 1]], trans: 0}).errors[0].code, 'range');
});
test('stepsFromPoints inverts stepsToPoints and refuses anything else', () => {
  const st = [[1e-3, 1], [2e-3, 3]], pts = stepsToPoints(0, st, 1e-4);
  assert.deepEqual(stepsFromPoints(pts, 1e-4), {v0: 0, steps: st});
  assert.equal(stepsFromPoints([[0, 0], [1e-3, 1]], 1e-4), null);
  assert.equal(stepsFromPoints(pts.slice(0, -1), 1e-4), null);
});

const registry = createRegistry([analogDomain]);
const SRC = 't\nV1 N001 0 PWL(0 0 1m 0 1.1m 1 2m 1 2.1m 3 4m 3 4.1m 500m)\nR1 N001 0 1k\n';
const open = (text) => { const doc = createDocument({domain: 'analog', registry}), cs = createCommandStack(doc); assert.ok(applyNetlistText(cs, text, {keepNodeNames: true}).ok); return doc; };

test('a staircase survives the text: @wave marks the PWL, hand edits fall back to plain PWL', () => {
  let doc = open(SRC + '* @wave V1 steps trans=100u\n.end\n');
  let v = doc.getComponent('V1');
  assert.equal(v.params.mode, 'steps'); assert.equal(v.params.v0, 0); assert.ok(Math.abs(v.params.trans - 1e-4) < 1e-18);
  assert.deepEqual(String(v.params.steps).split(' ').length, 6);
  const out = buildNetlist(doc, {layout: true}).text;
  assert.match(out, /\* @wave V1 steps trans=100u/);
  assert.match(out, /V1 N001 0 PWL\(0 0 1m 0 1\.1m 1 2m 1 2\.1m 3 4m 3 4\.1m 500m\)/);
  const again = open(out).getComponent('V1');
  assert.equal(again.params.mode, 'steps'); assert.equal(again.params.steps, v.params.steps);
  // the PWL no longer has the staircase shape -> plain PWL, no error
  doc = open(SRC.replace(' 2m 1', ' 2.05m 1') + '* @wave V1 steps trans=100u\n.end\n');
  assert.equal(doc.getComponent('V1').params.mode, 'pwl');
  assert.equal(parseWarn('t\nV1 a 0 DC 1\n* @wave V1 steps\n.end\n'), 'bad-layout');
});
import {parseNetlistText} from '../assets/js/editor/domains/analog-sync.js';
const parseWarn = (t) => parseNetlistText(t).diagnostics.find((d) => d.severity === 'warning')?.code;

test('a staircase drives the solver: the node follows the levels', () => {
  const net = 't\nV1 a 0 PWL(0 0 1m 0 1.1m 1 2m 1 2.1m 3 4m 3 4.1m 0.5)\nR1 a 0 1k\n.tran 0.1m 5m\n.end\n';
  const r = runCircuitAnalysis({kind: 'tran', netlist: net}).result, a = r.signals?.['v(a)'] ?? r.nodeVoltages?.a;
  assert.ok(a, 'node voltage series');
  const at = (t) => a[r.time.findIndex((x) => x >= t - 1e-12)];
  assert.ok(Math.abs(at(0.5e-3)) < 1e-6 && Math.abs(at(1.5e-3) - 1) < 1e-3 && Math.abs(at(3e-3) - 3) < 1e-3 && Math.abs(at(4.5e-3) - 0.5) < 1e-3);
});

// minimal SVG-like nodes: enough for analogSymbolRenderer
const fake = {createElementNS: (ns, tag) => { const n = {tag, attrs: {}, children: [], setAttribute(k, v) { this.attrs[k] = v; }, appendChild(c) { this.children.push(c); return c; }}; return n; }};
const find = (n, f, out = []) => { if (f(n)) out.push(n); for (const c of n.children ?? []) find(c, f, out); return out; };
const glyphOf = (type, params) => { const r = analogSymbolRenderer({id: 'X1', type, params: {...params}, rotation: 0, mirror: false, position: {x: 0, y: 0}}, {document: fake}); return find(r.node, (n) => n.attrs?.['data-wave'] !== undefined)[0]?.attrs['data-wave']; };

test('the symbol of a source shows its waveform inside the circle', () => {
  assert.equal(glyphOf('vsource', {mode: 'dc', dc: 5}), undefined);
  assert.equal(glyphOf('isource', {mode: 'dc', dc: 1e-3}), undefined);
  const shapes = new Set();
  for (const p of [{mode: 'sin'}, {mode: 'ac'}, {mode: 'square', va: 1}, {mode: 'triangle', va: 1}, {mode: 'sawtooth', va: 1}, pulse({}), pulse({pw: 1e-4}), pulse({tr: 5e-4, tf: 5e-4, pw: 0}), pulse({tr: 1e-3, tf: 1e-9, pw: 0}), {mode: 'steps', v0: 0, steps: [[1, 1]]}, {mode: 'steps', v0: 0, steps: [[1, 1], [3, 2]]}, {mode: 'pwl', points: [[0, 0], [1, 1], [2, 0]]}])
    for (const t of ['vsource', 'isource']) shapes.add(t + ':' + glyphOf(t, {...p}));
  assert.equal(shapes.size, 18, [...shapes].join(' '));
  assert.equal(glyphOf('vsource', {mode: 'steps', v0: 2, steps: [[1, 0]]}), 'step-falling');
});

test('square, triangular and sawtooth modes compile to a PULSE card', () => {
  const p = {vo: 1, va: 2, freq: 1e3, td: 0, duty: 0.5};
  assert.deepEqual(netlistLines('vsource', 'V1', ['a', '0'], {mode: 'triangle', ...p}), ['V1 a 0 PULSE(-1 3 0 500u 500u 0 1m)']);
  assert.deepEqual(netlistLines('vsource', 'V1', ['a', '0'], {mode: 'sawtooth', ...p}), ['V1 a 0 PULSE(-1 3 0 0.000999 1u 0 1m)']);
  assert.deepEqual(netlistLines('vsource', 'V1', ['a', '0'], {mode: 'square', ...p}), ['V1 a 0 PULSE(-1 3 0 1u 1u 499u 1m)']);
  assert.equal(validateParams('vsource', {mode: 'square', freq: 0}).errors[0].code, 'range');
  assert.equal(validateParams('vsource', {mode: 'square', duty: 1}).errors[0].code, 'range');
  for (const k of ['square', 'triangle', 'sawtooth']) assert.deepEqual(periodicFromPulse(k, periodicToPulse(k, p)), k === 'square' ? p : {vo: 1, va: 2, freq: 1e3, td: 0});
  assert.equal(periodicFromPulse('triangle', periodicToPulse('sawtooth', p)), null);
});
test('periodic modes survive the text through @wave; a hand-edited PULSE stays a PULSE', () => {
  for (const [mode, extra] of [['square', ' duty=250m'], ['triangle', ''], ['sawtooth', '']]) {
    const q = periodicToPulse(mode, {vo: 0, va: 1, freq: 2e3, td: 0, duty: 0.25}), card = `V1 N001 0 PULSE(${['v1', 'v2', 'td', 'tr', 'tf', 'pw', 'per'].map((k) => q[k]).join(' ')})`;
    const doc = open(`t\n${card}\nR1 N001 0 1k\n* @wave V1 ${mode}${extra}\n.end\n`), v = doc.getComponent('V1');
    assert.equal(v.params.mode, mode); assert.ok(Math.abs(v.params.freq - 2e3) < 1e-6);
    const out = buildNetlist(doc, {layout: true}).text, again = open(out).getComponent('V1');
    assert.equal(again.params.mode, mode); assert.equal(again.params.va, v.params.va);
    assert.equal(open(`t\nV1 N001 0 PULSE(0 1 0 1u 1u 100u 1m)\nR1 N001 0 1k\n* @wave V1 ${mode}${extra}\n.end\n`).getComponent('V1').params.mode, 'pulse');
  }
});
test('older documents without the new source parameters still open (schema defaults fill the gap)', async () => {
  const {fromJSON} = await import('../assets/js/editor/document.js');
  const old = {format: 'eevl-editor-document', version: 4, domain: 'analog', meta: {}, junctions: [], counters: {component: {V: 1}, wire: 0, junction: 0}, wires: [],
    components: [{id: 'V1', type: 'vsource', domainId: 'analog', position: {x: 0, y: 0}, rotation: 0, mirror: false,
      params: {mode: 'dc', dc: 5, acMag: 1, acPhase: 0, v1: 0, v2: 1, td: 0, tr: 1e-6, tf: 1e-6, pw: 5e-4, per: 1e-3, vo: 0, va: 1, freq: 1e3, theta: 0, phase: 0, points: '0 0 0.001 1'}}]};
  const v = fromJSON(JSON.stringify(old), registry).getComponent('V1');
  assert.equal(v.params.trans, 1e-6); assert.equal(v.params.duty, 0.5); assert.equal(v.params.v0, 0); assert.equal(v.params.steps, '1m 1 2m 2');
});

test('grounded source: DC keeps the small T / circle, any other mode is a full-size circle; the drawing stays upright when rotated', () => {
  const render = (params, rotation = 0, mirror = false) => analogSymbolRenderer({id: 'V1', type: 'vgnd', params: {style: 'tee', ...params}, rotation, mirror, position: {x: 0, y: 0}}, {document: fake});
  const dc = render({mode: 'dc', dc: 5});
  assert.equal(find(dc.node, (n) => n.attrs?.['data-wave'] !== undefined).length, 0);
  assert.equal(find(dc.node, (n) => n.tag === 'circle').length, 0);                       // style tee: no circle at all
  const sq = render({mode: 'square', va: 1});
  assert.equal(find(sq.node, (n) => n.tag === 'circle')[0].attrs.r, '15.2');               // same radius as the common source
  assert.ok(sq.bbox.w > dc.bbox.w && sq.bbox.h > dc.bbox.h);
  const tf = (rotation, mirror) => find(render({mode: 'sin'}, rotation, mirror).node, (n) => n.attrs?.['data-wave'] !== undefined)[0].attrs.transform;
  assert.equal(tf(0, false), 'translate(10 5) matrix(1 0 0 1 0 0)');
  assert.notEqual(tf(90, false), tf(0, false));                                            // inverse of the rotation: the drawing does not turn
  assert.notEqual(tf(0, true), tf(0, false));
  const common = (rotation) => find(analogSymbolRenderer({id: 'V2', type: 'vsource', params: {mode: 'sin'}, rotation, mirror: false, position: {x: 0, y: 0}}, {document: fake}).node, (n) => n.attrs?.['data-wave'] !== undefined)[0].attrs.transform;
  assert.notEqual(common(180), common(0));
});
test('a grounded source emits the card of the common source with the second terminal on ground', () => {
  assert.deepEqual(netlistLines('vgnd', 'V1', ['a'], {mode: 'triangle', vo: 0, va: 1, freq: 1e3, td: 0, style: 'tee'}), ['V1 a 0 PULSE(-1 1 0 500u 500u 0 1m)']);
});

test('noise: seeded gaussian samples become a PWL (with continuation lines), reproducible, solved and read back', () => {
  const p = {mode: 'noise', vo: 1, sigma: 0.5, ts: 1e-5, dur: 1e-2, seed: 7};
  assert.equal(waveShape(p).shape, 'noise');
  const a = noiseToPoints(p), b = noiseToPoints(p), c = noiseToPoints({...p, seed: 8});
  assert.equal(a.length, 1001); assert.deepEqual(a, b); assert.notDeepEqual(a, c);
  const mean = a.reduce((s, q) => s + q[1], 0) / a.length, sd = Math.sqrt(a.reduce((s, q) => s + (q[1] - mean) ** 2, 0) / a.length);
  assert.ok(Math.abs(mean - 1) < 0.1 && Math.abs(sd - 0.5) < 0.1, `mean ${mean} sd ${sd}`);
  assert.equal(validateParams('vsource', {mode: 'noise', dur: '1', ts: '1u'}).errors[0].code, 'range');   // more than 2000 samples
  const registry = createRegistry([analogDomain]), doc = createDocument({domain: 'analog', registry}), cs = createCommandStack(doc);
  const v = cs.addComponent({type: 'vsource', position: {x: 0, y: 0}, params: p}), r = cs.addComponent({type: 'resistor', position: {x: 100, y: 0}}), g = cs.addComponent({type: 'ground', position: {x: 0, y: 100}});
  cs.addWire({from: {componentId: v, portId: 'plus'}, to: {componentId: r, portId: 'a'}}); cs.addWire({from: {componentId: r, portId: 'b'}, to: {componentId: g, portId: 'gnd'}}); cs.addWire({from: {componentId: v, portId: 'minus'}, to: {componentId: g, portId: 'gnd'}});
  const text = buildNetlist(doc, {layout: true}).text;
  assert.match(text, /^\+ /m, 'long PWL continues on + lines'); assert.match(text, /^\* @wave V1 noise vo=1 sigma=500m ts=10u dur=10m seed=7$/m);
  const tr = runCircuitAnalysis({kind: 'tran', netlist: buildNetlist(doc).text.replace(/\n\.end\s*$/i, '\n.tran 10u 10m\n.end\n')}).result;
  const vs = tr.nodeVoltages.n001;
  assert.ok(vs.length > 100 && Math.max(...vs) - Math.min(...vs) > 0.5, 'the node follows the noise');
  const back = createDocument({domain: 'analog', registry}), cs2 = createCommandStack(back);
  assert.ok(applyNetlistText(cs2, text).ok);
  assert.deepEqual(back.state.components.find((x) => x.type === 'vsource').params.mode, 'noise');
  assert.equal(back.state.components.find((x) => x.type === 'vsource').params.seed, 7);
});

test('pwl: the drawing follows the real points', () => {
  const d = (points) => { const r = analogSymbolRenderer({id: 'X1', type: 'vsource', params: {mode: 'pwl', points}, rotation: 0, mirror: false, position: {x: 0, y: 0}}, {document: fake}); return find(find(r.node, (n) => n.attrs?.['data-wave'] !== undefined)[0], (n) => n.tag === 'path')[0].attrs.d; };
  assert.equal(d([[0, 0], [1, 1], [2, 0]]), 'M10,27L20,13L30,27');
  assert.equal(d([[0, 0], [1, 3], [3, 1]]), 'M10,27L16.7,13L30,22.3');
  assert.notEqual(d([[0, 0], [1, 1], [2, 0]]), d([[0, 0], [1, 0.5], [2, 1], [3, 0]]));
});

test('changing the mode of a source in the document redraws its icon (pairs are stored as text)', () => {
  const doc = createDocument({domain: 'analog', registry}), cs = createCommandStack(doc), id = cs.addComponent({type: 'vsource', position: {x: 0, y: 0}});
  const shape = () => { const c = doc.getComponent(id); return find(analogSymbolRenderer(c, {document: fake}).node, (n) => n.attrs?.['data-wave'] !== undefined)[0]?.attrs['data-wave']; };
  assert.equal(typeof doc.getComponent(id).params.points, 'string');
  const seen = []; for (const m of ['sin', 'pwl', 'pulse', 'steps', 'pwl', 'dc']) { cs.setParam(id, 'mode', m); seen.push(shape()); }
  assert.deepEqual(seen, ['sin', 'pwl', 'square', 'stairs', 'pwl', undefined]);
  cs.setParam(id, 'mode', 'pwl'); cs.setParam(id, 'points', '0 0 1m 0 1.1m 1 2m 1');
  assert.equal(shape(), 'step');
});

test('waveform icons of the sources: 7 icons (8 on the grounded source, T last), every stored mode reachable, same positions', async () => {
  const {SOURCE_MODE_GROUPS, VGND_MODE_GROUPS} = await import('../assets/js/editor/domains/analog.js');
  const ids = SOURCE_MODE_GROUPS.map((g) => g.id);
  assert.deepEqual(ids, ['dc', 'ac', 'points', 'noise', 'sin', 'square', 'triangle']);
  assert.deepEqual(VGND_MODE_GROUPS.slice(0, 7).map((g) => g.id), ids);            // the other sources' positions are kept
  assert.equal(VGND_MODE_GROUPS.length, 8); assert.equal(VGND_MODE_GROUPS[7].id, 'dc-tee'); assert.equal(VGND_MODE_GROUPS[7].style, 'tee');
  const reachable = new Set(SOURCE_MODE_GROUPS.flatMap((g) => g.modes));
  assert.deepEqual([...reachable].sort(), ['ac', 'dc', 'noise', 'pulse', 'pwl', 'sawtooth', 'sin', 'square', 'steps', 'triangle']);
  for (const g of SOURCE_MODE_GROUPS.filter((x) => x.modes.length > 1)) assert.deepEqual(Object.keys(g.sub).sort(), [...g.modes].sort());
  assert.ok(ids.length <= 8 && VGND_MODE_GROUPS.length <= 8);                       // fits the 2 x 4 grid
});
