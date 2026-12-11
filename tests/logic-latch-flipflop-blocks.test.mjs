// Latch (SR, D) and Flip-flop (D, JK, T; rising / falling edge; PRE / CLR active low) blocks of the EEVL Spice Logic palette
// (assets/js/editor/domains/analog-sequential.js): ONE X instance of a generated .subckt of smooth gates (vs) with a lag1 Delay per stage
// (tpd), Q0 as a .nodeset inside the subcircuit. It is an ANALOG approximation (continuous voltages, first-order delays, Newton and the
// transient of the EEVL engine), not event-driven logic. Checked here: ports per kind and parameters, kind change with wires and one undo
// step, the generated netlist (one .subckt per parameter set, stable name, `* @block` without defaults), the text -> diagram -> text round
// trip (with and without `@block`, edited subcircuit, Q0), the transient of every kind against the hand count of gate delays (each stage
// adds tpd at its 50 % crossing; the tolerance 5 % of tpd covers the finite slopes of the lag1 edges seen by the next smooth gate, measured
// ≤ 3.1 %), Q̄ = complement of Q away from transitions, the AC at the operating point against a finite difference of operating points,
// the regression against the gate examples (identical instants), the hidden internal nodes and, optionally (NGSPICE=/path/ngspice), the
// same transients exported to ngspice-41.
import test from 'node:test';
import assert from 'node:assert/strict';
import {spawnSync} from 'node:child_process';
import {mkdtempSync, writeFileSync, readFileSync, rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {createRegistry, createDocument, fromJSON, FORMAT} from '../assets/js/editor/document.js';
import {createCommandStack} from '../assets/js/editor/commands.js';
import {analogDomain, buildNetlist, validateParams} from '../assets/js/editor/domains/analog.js';
import {parseNetlistText} from '../assets/js/editor/domains/analog-sync.js';
import {sequentialPortIds, sequentialPorts, sequentialLines, sequentialSubcktLines, sequentialSubcktName, sequentialBlockSymbol, checkSequentialParams, sequentialValueText, SEQUENTIAL_DEFAULTS}
  from '../assets/js/editor/domains/analog-sequential.js';
import {Q_BAR} from '../assets/js/editor/block-symbols.js';
import {runCircuitAnalysis} from '../assets/js/circuits/analysis-core.js';
import {expandNetlistText} from '../assets/js/circuits/netlist-expand.js';
import {isInternalNode, visibleNodes} from '../assets/js/circuits/internal-nodes.js';
import {translateNetlist} from '../assets/js/circuits/netlist-dialect.js';
import {EXAMPLES} from '../experiments/circuit-editor/examples.js';

const reg = createRegistry([analogDomain]);
const P = (componentId, portId) => ({componentId, portId});
const HI = 5, TPD = 1e-6, BASE = {high: HI, low: 0, vs: 0.1, tpd: TPD};
const tran = (netlist, options = {}) => runCircuitAnalysis({kind: 'tran', netlist, options}).result;
const crossings = (r, n, level = HI / 2) => {
  const y = r.nodeVoltages[n], out = [];
  for (let i = 1; i < y.length; i++) if ((y[i - 1] - level) * (y[i] - level) < 0) out.push({t: r.time[i - 1] + (level - y[i - 1]) * (r.time[i] - r.time[i - 1]) / (y[i] - y[i - 1]), up: y[i] > y[i - 1]});
  return out;
};
const at = (r, n, t) => r.nodeVoltages[n][r.time.findIndex((x) => x >= t)];
const near = (got, want, tol, what) => assert.ok(Math.abs(got - want) <= tol, `${what}: ${got} != ${want} ± ${tol}`);
/** Netlist of one block X1 (port nodes = port ids) driven by `sources`. */
function blockNetlist(type, params, sources, tstop) {
  const [x, sub] = sequentialLines(type, 'X1', sequentialPortIds(type, params), params);
  return ['block', ...sources, x, sub, `.tran 0.1u ${tstop}`, '.end', ''].join('\n');
}
/** Instants (µs from the edge, in units of tpd) and directions of the crossings of node n. */
const expectEdges = (r, n, list, tol = 0.05 * TPD) => {
  const c = crossings(r, n);
  assert.deepEqual(c.map((x) => x.up), list.map((x) => x[1]), `${n} directions: ${c.map((x) => (x.t * 1e6).toFixed(3)).join(' ')}`);
  list.forEach(([t, , what], i) => near(c[i].t, t, tol, what ?? `${n} #${i}`));
};
const CLK = 'VCLK clk 0 PULSE(0 5 20u 0.1u 0.1u 19.9u 40u)';   // rising edges (50 %) at 20.05 + 40k µs, falling at 40.05 + 40k µs
const DSEQ = 'VD d 0 PWL(0 0 30u 0 30.1u 5 110u 5 110.1u 0 135u 0 135.1u 5 145u 5 145.1u 0)';
const SRSEQ = ['VS s 0 PWL(0 0 10u 0 10.1u 5 20u 5 20.1u 0 60u 0 60.1u 5 70u 5 70.1u 0)', 'VR r 0 PWL(0 0 35u 0 35.1u 5 45u 5 45.1u 0 60u 0 60.1u 5 70u 5 70.1u 0)'];

/* ---------------- ports, symbol, parameters ---------------- */
test('ports per kind and parameters: stable ids, netlist order inputs, CLK, PRE, CLR, Q, Q̄', () => {
  assert.deepEqual(sequentialPortIds('logic_latch', {}), ['s', 'r', 'q', 'qn']);
  assert.deepEqual(sequentialPortIds('logic_latch', {kind: 'd'}), ['d', 'en', 'q', 'qn']);
  assert.deepEqual(sequentialPortIds('logic_latch', {kind: 'sr', qn: false}), ['s', 'r', 'q']);
  assert.deepEqual(sequentialPortIds('logic_flipflop', {}), ['d', 'clk', 'q', 'qn']);
  assert.deepEqual(sequentialPortIds('logic_flipflop', {kind: 'jk'}), ['j', 'clk', 'k', 'q', 'qn']);
  assert.deepEqual(sequentialPortIds('logic_flipflop', {kind: 't', preset: true, clear: true}), ['t', 'clk', 'pre', 'clr', 'q', 'qn']);
  assert.deepEqual(sequentialPortIds('logic_flipflop', {clear: true, qn: false}), ['d', 'clk', 'clr', 'q']);
  // labels and places: left column inputs, Q on the first row and Q̄ on the last one, PRE on top and CLR at the bottom
  const p = Object.fromEntries(sequentialPorts('logic_flipflop', {kind: 'jk', preset: true, clear: true}).map((x) => [x.id, x]));
  assert.deepEqual(Object.values(p).map((x) => x.label), ['J', 'CLK', 'K', 'PRE', 'CLR', 'Q', Q_BAR]);
  assert.deepEqual([p.j.offset, p.clk.offset, p.k.offset], [{x: 0, y: -20}, {x: 0, y: 0}, {x: 0, y: 20}]);
  assert.deepEqual([p.q.offset, p.qn.offset], [{x: 80, y: -20}, {x: 80, y: 20}]);
  assert.deepEqual([p.pre.offset, p.clr.offset], [{x: 40, y: -60}, {x: 40, y: 60}]);
  // hiding Q̄ does not move Q
  assert.deepEqual(sequentialPorts('logic_latch', {qn: false}).find((x) => x.id === 'q').offset, sequentialPorts('logic_latch', {}).find((x) => x.id === 'q').offset);
  // the registry contract: one palette item each, category Logic, ports from the parameters, prefix X
  for (const t of ['logic_latch', 'logic_flipflop']) {
    const d = reg.getType(t);
    assert.equal(d.category, 'logic'); assert.equal(d.prefix, 'X'); assert.equal(d.dynamicPorts, true);
    assert.deepEqual(d.pivot, {x: 40, y: 0});
  }
});

test('symbol: IEEE rectangle with arrows, edge triangle on CLK, bubbles on a falling CLK and on PRE / CLR, size grows with the ports', () => {
  const texts = (s) => s.elements.filter((e) => e.tag === 'text').map((e) => e.text);
  const circles = (s) => s.elements.filter((e) => e.tag === 'circle').map((e) => [e.attrs.cx, e.attrs.cy]);
  const sr = sequentialBlockSymbol('logic_latch', {});
  assert.deepEqual(texts(sr), ['S', 'R', 'Q', Q_BAR]);
  assert.deepEqual(sr.bbox, {x: 0, y: -30, w: 80, h: 60});
  assert.deepEqual(circles(sr), []);
  assert.equal(sr.elements.filter((e) => e.tag === 'path' && /^M-?[\d.]+ -?[\d.]+L-?[\d.]+ -?[\d.]+L-?[\d.]+ -?[\d.]+$/.test(e.attrs.d)).length, 2);   // two input arrowheads (open), none on the outputs
  assert.deepEqual(texts(sequentialBlockSymbol('logic_latch', {kind: 'd', qn: false})), ['D', 'EN', 'Q']);
  const ff = sequentialBlockSymbol('logic_flipflop', {});
  assert.deepEqual(texts(ff), ['D', 'CLK', 'Q', Q_BAR]);
  assert.ok(ff.elements.some((e) => e.tag === 'path' && e.attrs.d === 'M10 4L18 10L10 16'), 'edge triangle on CLK');
  assert.deepEqual(circles(ff), []);
  assert.deepEqual(circles(sequentialBlockSymbol('logic_flipflop', {edge: 'falling'})), [[6, 10]]);   // bubble on CLK
  const full = sequentialBlockSymbol('logic_flipflop', {kind: 'jk', preset: true, clear: true});
  assert.deepEqual(texts(full), ['J', 'CLK', 'K', 'Q', Q_BAR, 'PRE', 'CLR']);
  assert.deepEqual(circles(full), [[40, -54], [40, 54]]);   // between the pin (y = ∓60) and the body (y = ∓50)
  assert.deepEqual(full.bbox, {x: 0, y: -60, w: 80, h: 120});
  assert.equal(sequentialValueText({params: {tpd: 2e-9, edge: 'falling'}}, String), '↓ tpd=2e-9s');
});

test('Inspector rules: vs, tpd, levels and vth; validateParams uses them; defaults', () => {
  assert.equal(checkSequentialParams('logic_latch', {}), null);
  assert.equal(checkSequentialParams('logic_latch', {vs: 1e-15}).key, 'block.err.vs');
  assert.equal(checkSequentialParams('logic_latch', {vs: 0}), null);
  assert.equal(checkSequentialParams('logic_flipflop', {high: 0, low: 1}).key, 'block.err.seqLevels');
  assert.equal(checkSequentialParams('logic_flipflop', {vth: '1.5'}).key, 'block.err.seqVth');
  assert.equal(checkSequentialParams('logic_flipflop', {vth: '0.4'}), null);
  assert.equal(validateParams('logic_flipflop', {kind: 'jk', vth: '2'}).ok, false);
  assert.equal(validateParams('logic_flipflop', {kind: 'x'}).ok, false);
  assert.equal(validateParams('logic_latch', {tpd: 0}).ok, false);
  assert.deepEqual(SEQUENTIAL_DEFAULTS, {high: 1, low: 0, vs: 0.02, tpd: 1e-6});
});

/* ---------------- editing ---------------- */
test('changing kind / PRE / CLR / Q̄ keeps the wires of the ports that stay (CLK, Q, Q̄), drops the others, one undo step each', () => {
  const doc = createDocument({domain: 'analog', registry: reg}), cs = createCommandStack(doc);
  const x = cs.addComponent({type: 'logic_flipflop', position: {x: 300, y: 200}});
  const ids = Object.fromEntries(['d', 'clk', 'q', 'qn'].map((p, i) => [p, cs.addComponent({type: 'resistor', position: {x: p.startsWith('q') ? 500 : 100, y: 100 + 60 * i}})]));
  for (const p of ['d', 'clk']) cs.addWire({from: P(ids[p], 'b'), to: P(x, p)});
  for (const p of ['q', 'qn']) cs.addWire({from: P(x, p), to: P(ids[p], 'a')});
  const before = JSON.stringify(doc.toJSON()), ends = () => doc.state.wires.flatMap((w) => [w.from, w.to]).filter((e) => e.componentId === x).map((e) => e.portId).sort();
  cs.setParam(x, 'kind', 'jk');
  assert.deepEqual(doc.ports(x).map((p) => p.id), ['j', 'clk', 'k', 'q', 'qn']);
  assert.deepEqual(ends(), ['clk', 'q', 'qn']);
  cs.undo();
  assert.equal(JSON.stringify(doc.toJSON()), before);
  cs.setParam(x, 'qn', false);
  assert.deepEqual(ends(), ['clk', 'd', 'q']);
  cs.undo();
  cs.setParam(x, 'preset', true);
  assert.deepEqual(doc.ports(x).map((p) => p.id), ['d', 'clk', 'pre', 'q', 'qn']);
  assert.deepEqual(ends(), ['clk', 'd', 'q', 'qn']);
  cs.undo();
  assert.equal(JSON.stringify(doc.toJSON()), before);
  // the latch: SR -> D keeps Q and Q̄
  const l = cs.addComponent({type: 'logic_latch', position: {x: 300, y: 500}});
  const r = cs.addComponent({type: 'resistor', position: {x: 100, y: 500}}), o = cs.addComponent({type: 'resistor', position: {x: 500, y: 500}});
  cs.addWire({from: P(r, 'b'), to: P(l, 's')}); cs.addWire({from: P(l, 'q'), to: P(o, 'a')});
  cs.setParam(l, 'kind', 'd');
  assert.deepEqual(doc.state.wires.flatMap((w) => [w.from, w.to]).filter((e) => e.componentId === l).map((e) => e.portId), ['q']);
});

/* ---------------- netlist and round trip ---------------- */
const docOf = (state) => fromJSON({format: FORMAT, ...state}, reg);
function sample(params = {}, type = 'logic_latch', second = null) {
  const doc = createDocument({domain: 'analog', registry: reg}), cs = createCommandStack(doc);
  const x = cs.addComponent({type, position: {x: 300, y: 200}, params});
  const ins = sequentialPortIds(type, params).filter((p) => !p.startsWith('q'));
  const g = cs.addComponent({type: 'ground', position: {x: 40, y: 500}});
  ins.forEach((p, i) => {
    const v = cs.addComponent({type: 'vsource', position: {x: 40, y: 60 + 120 * i}, params: {mode: 'dc', dc: p === 'pre' || p === 'clr' ? HI : 0}});
    cs.addWire({from: P(v, 'plus'), to: P(x, p)}); cs.addWire({from: P(v, 'minus'), to: P(g, 'gnd')});
  });
  for (const p of sequentialPortIds(type, params).filter((p) => p.startsWith('q'))) { const rl = cs.addComponent({type: 'resistor', position: {x: 500, y: p === 'q' ? 100 : 300}}); cs.addWire({from: P(x, p), to: P(rl, 'a')}); cs.addWire({from: P(rl, 'b'), to: P(g, 'gnd')}); }
  if (second) cs.addComponent({type, position: {x: 300, y: 600}, params: second});
  return doc;
}
test('netlist: one X card per block, the generated .subckt written once per parameter set, stable name, `* @block` without defaults', () => {
  const name = sequentialSubcktName('logic_latch', {});
  assert.match(name, /^EEVL_SRLATCH_[0-9A-F]{8}$/);
  assert.equal(sequentialSubcktName('logic_latch', {kind: 'sr', high: 1, low: 0, vs: 0.02, tpd: 1e-6, q0: 'low', qn: true}), name);   // defaults spelled out: same name
  const names = new Set([{}, {q0: 'high'}, {qn: false}, {vs: 0}, {tpd: 2e-6}, {vth: '0.4'}, {kind: 'd'}].map((p) => sequentialSubcktName('logic_latch', p)));
  assert.equal(names.size, 7);
  for (const [k, tag] of [['d', 'DFF'], ['jk', 'JKFF'], ['t', 'TFF']]) assert.match(sequentialSubcktName('logic_flipflop', {kind: k}), new RegExp(`^EEVL_${tag}_`));
  assert.match(sequentialSubcktName('logic_latch', {kind: 'd'}), /^EEVL_DLATCH_/);
  // two identical blocks: two X cards, one definition; a different block: a second definition
  const same = buildNetlist(sample({}, 'logic_latch', {}), {layout: true}).text;
  assert.equal(same.match(/^X\d+ /gm).length, 2);
  assert.equal(same.match(/^\.subckt /gm).length, 1);
  const two = buildNetlist(sample({}, 'logic_latch', {q0: 'high'}), {layout: true}).text;
  assert.equal(two.match(/^\.subckt /gm).length, 2);
  assert.match(same, /^\* @block X1 logic_latch$/m);
  const ff = buildNetlist(sample({kind: 'jk', edge: 'falling', preset: true, q0: 'high', vs: 0.1, high: 5}, 'logic_flipflop'), {layout: true}).text;
  assert.match(ff, /^\* @block X1 logic_flipflop kind=jk edge=falling preset=true high=5 vs=0\.1 q0=high$/m);
  assert.match(ff, /^X1 N\d+ N\d+ N\d+ N\d+ N\d+ N\d+ EEVL_JKFF_[0-9A-F]{8}$/m);
  // the subcircuit: gate cards of the gate blocks, lag1 delays tpd/ln 2, the .nodeset of Q0 (and PRE guessed inactive)
  const lines = sequentialSubcktLines('logic_flipflop', {kind: 'd', preset: true, ...BASE, q0: 'high'});
  assert.equal(lines.filter((l) => /^E\d+ \S+ 0 VALUE=/.test(l)).length, 12);
  assert.equal(lines.filter((l) => /LAPLACE \{v\(\S+\)\} = \{\(1\)\/\(0\.0000014426950408889634\*s\+1\)\}$/.test(l)).length, 12);
  assert.equal(lines.at(-2), '.nodeset V(eevl_qm)=5 V(eevl_qmb)=0 V(eevl_qm_g)=5 V(eevl_qmb_g)=0 V(q)=5 V(qn)=0 V(eevl_q_g)=5 V(eevl_qn_g)=0 V(pre)=5');
});

test('round trip text -> diagram -> text is idempotent (every kind, q0, hidden Q̄, PRE / CLR); the subcircuit nodes stay out of the diagram', () => {
  for (const [type, params] of [['logic_latch', {}], ['logic_latch', {kind: 'd', q0: 'high', qn: false}], ['logic_flipflop', {}], ['logic_flipflop', {kind: 'jk', edge: 'falling'}],
    ['logic_flipflop', {kind: 't', preset: true, clear: true, vth: '0.4', tpd: 5e-9}]]) {
    const t1 = buildNetlist(sample(params, type), {layout: true}).text;
    const r = parseNetlistText(t1, {registry: reg});
    assert.ok(r.ok, JSON.stringify(r.diagnostics));
    assert.deepEqual(r.diagnostics.filter((d) => d.code !== 'title-looks-like-card'), [], type);
    const blocks = r.state.components.filter((c) => c.type === type);
    assert.equal(blocks.length, 1);
    assert.equal(r.state.components.filter((c) => c.type === 'behavioral_source' || c.type.startsWith('math_')).length, 0);
    const t2 = buildNetlist(docOf(r.state), {layout: true}).text;
    assert.equal(t2, t1, `${type} ${JSON.stringify(params)}`);
  }
});

test('import without `@block`, with an edited subcircuit or another Q0: never dropped, diagnostics, the text wins', () => {
  const t1 = buildNetlist(sample({...BASE}), {layout: true}).text;
  // no `@block`: an ordinary X instance, flattened into its cards (gates and Delay blocks), simulated as written
  const bare = parseNetlistText(t1.replace(/^\* @block .*\n/m, ''), {registry: reg});
  assert.ok(bare.ok, JSON.stringify(bare.diagnostics));
  assert.ok(bare.diagnostics.some((d) => d.code === 'subckt-flattened'));
  assert.equal(bare.state.components.filter((c) => c.type === 'logic_latch').length, 0);
  assert.equal(bare.state.components.filter((c) => c.type === 'logic_nor').length, 0);   // gate cards without their own `@block`: generic sources
  assert.equal(bare.state.components.filter((c) => c.type === 'behavioral_source').length, 2);
  assert.equal(bare.state.components.filter((c) => c.type === 'math_transfer_function').length, 2);   // lag1 cards read back from H(s)
  assert.ok((bare.state.meta.analysis.directives ?? []).some((d) => /^\.nodeset V\(/i.test(d)), 'the .nodeset of the flattened subcircuit is kept');
  // a card of the subcircuit edited by hand: block-mismatch, flattened
  const edited = parseNetlistText(t1.replace('/0.1))*(0.5', '/0.2))*(0.5'), {registry: reg});
  assert.ok(edited.ok);
  assert.ok(edited.diagnostics.some((d) => d.code === 'block-mismatch' && /differs from the one generated/.test(d.message)), JSON.stringify(edited.diagnostics));
  assert.equal(edited.state.components.filter((c) => c.type === 'logic_latch').length, 0);
  // `@block` and the instance disagree (another parameter): block-mismatch, flattened
  const other = parseNetlistText(t1.replace(/^(\* @block X1 logic_latch.*)$/m, '$1 tpd=0.000002'), {registry: reg});
  assert.ok(other.diagnostics.some((d) => d.code === 'block-mismatch' && /not the subcircuit generated/.test(d.message)));
  // Q0 of `@block` differs from the .nodeset of the definition: the text (what simulates) wins
  const q0 = parseNetlistText(t1.replace(/^(\* @block X1 logic_latch.*)$/m, '$1 q0=high'), {registry: reg});
  assert.ok(q0.ok);
  assert.ok(q0.diagnostics.some((d) => d.code === 'block-mismatch' && /the text wins/.test(d.message)));
  assert.equal(q0.state.components.find((c) => c.type === 'logic_latch').params.q0, 'low');
  // node count of the instance differs from the ports of the block
  const short = parseNetlistText(t1.replace(/^(X1 \S+ \S+ \S+) \S+ (EEVL_\S+)$/m, '$1 $2'), {registry: reg});
  assert.ok(short.diagnostics.some((d) => d.code === 'block-mismatch' && /ports/.test(d.message)));
});

test('.nodeset inside a .subckt: V(node)=value is mapped to the instance (ports to their nodes, internal nodes prefixed)', () => {
  const x = expandNetlistText('t\nV1 a 0 1\nX1 a b sub\n.subckt sub p q\nR1 p m 1k\nR2 m q 1k\n.nodeset V(m)=0.3 V(q)=0.7\n.ends\nR3 b 0 1k\n.end\n');
  assert.deepEqual(x.diagnostics.filter((d) => d.code !== 'subckt-flattened'), []);
  assert.match(x.text, /^\.nodeset V\(X1_m\)=0\.3 V\(b\)=0\.7$/m);
});

/* ---------------- transient behaviour ---------------- */
test('Latch SR: set, hold, reset, hold, S = R = 1 (both outputs low), Q0 by .nodeset; Q at 2·tpd, Q̄ at 1·tpd after the input', () => {
  const r = tran(blockNetlist('logic_latch', {...BASE}, SRSEQ, '100u'));
  assert.equal(r.converged, true);
  near(r.nodeVoltages.q[0], 0, 1e-6, 'q(0) = Q0 low'); near(r.nodeVoltages.qn[0], HI, 1e-6, 'qn(0)');
  expectEdges(r, 'q', [[10.05e-6 + 2 * TPD, true, 'Q rises after S'], [35.05e-6 + TPD, false, 'Q falls after R']]);
  expectEdges(r, 'qn', [[10.05e-6 + TPD, false], [35.05e-6 + 2 * TPD, true], [60.05e-6 + TPD, false, 'S = R = 1 pulls Q̄ low'], [70.05e-6 + 1.08 * TPD, true, 'release: Q̄ wins (measured 1.08·tpd)']], 0.02 * TPD);
  assert.ok(at(r, 'q', 68e-6) < 0.01 * HI && at(r, 'qn', 68e-6) < 0.01 * HI, 'S = R = 1: Q = Q̄ = low');
  for (const t of [5e-6, 30e-6, 50e-6, 99e-6]) near(at(r, 'q', t) + at(r, 'qn', t), HI, 1e-3 * HI, `Q̄ complements Q at ${t}`);
  // Q0 = high: the operating point starts set; R resets it
  const h = tran(blockNetlist('logic_latch', {...BASE, q0: 'high'}, ['VS s 0 0', 'VR r 0 PWL(0 0 35u 0 35.1u 5 45u 5 45.1u 0)'], '100u'));
  near(h.nodeVoltages.q[0], HI, 1e-6, 'q(0) = Q0 high');
  expectEdges(h, 'q', [[35.05e-6 + TPD, false]]);
  // the default parameters (1 V logic, vs = 0.02 V, tpd = 1 µs) and a hidden Q̄ switch at the same multiples of tpd
  const d = tran(blockNetlist('logic_latch', {qn: false}, ['VS s 0 PWL(0 0 10u 0 10.1u 1 20u 1 20.1u 0)', 'VR r 0 PWL(0 0 35u 0 35.1u 1 45u 1 45.1u 0)'], '60u'));
  const c = crossings(d, 'q', 0.5);
  assert.deepEqual(c.map((x) => x.up), [true, false]);
  near(c[0].t, 10.05e-6 + 2 * TPD, 0.05 * TPD, 'default Q rises'); near(c[1].t, 35.05e-6 + TPD, 0.05 * TPD, 'default Q falls');
  assert.equal('qn' in d.nodeVoltages, false);
});

test('Latch D: transparent while EN = 1 (Q follows D after 3·tpd), opaque while EN = 0', () => {
  const r = tran(blockNetlist('logic_latch', {...BASE, kind: 'd'}, ['VEN en 0 PWL(0 0 20u 0 20.1u 5 60u 5 60.1u 0)', 'VD d 0 PWL(0 0 30u 0 30.1u 5 40u 5 40.1u 0 50u 0 50.1u 5 80u 5 80.1u 0)'], '100u'));
  assert.equal(r.converged, true);
  expectEdges(r, 'q', [[30.05e-6 + 3 * TPD, true], [40.05e-6 + 3 * TPD, false], [50.05e-6 + 3 * TPD, true]]);
  near(at(r, 'q', 15e-6), 0, 1e-3, 'opaque before EN'); near(at(r, 'q', 99e-6), HI, 1e-3, 'holds 1 after EN falls; D falling at 80 µs ignored');
  near(at(r, 'qn', 99e-6), 0, 1e-3, 'Q̄');
});

test('Flip-flop D: captures D at CLK↑ (rising) or CLK↓ (falling, one more inverter stage), output stable in the rest of the period', () => {
  const r = tran(blockNetlist('logic_flipflop', {...BASE}, [CLK, DSEQ], '240u'));
  assert.equal(r.converged, true);
  // edges with D = 1 at 60 µs (slave AND, NOR Q̄, NOR Q: 3·tpd) and D = 0 at 180 µs (slave AND, NOR Q: 2·tpd); the pulse across 140 µs is captured as 1
  expectEdges(r, 'q', [[60.05e-6 + 3 * TPD, true], [180.05e-6 + 2 * TPD, false]]);
  for (const [t, want] of [[50e-6, 0], [90e-6, HI], [150e-6, HI], [170e-6, HI], [239e-6, 0]]) near(at(r, 'q', t), want, 1e-2, `Q(${t})`);
  const f = tran(blockNetlist('logic_flipflop', {...BASE, edge: 'falling'}, [CLK, DSEQ], '240u'));
  // falling edges at 40.05 (D = 1: NOT CLK, AND, NOR, NOR = 4·tpd) and 120.05 µs (D = 0: 3·tpd); at 160 µs D = 0 again (no change)
  expectEdges(f, 'q', [[40.05e-6 + 4 * TPD, true], [120.05e-6 + 3 * TPD, false]]);
  for (const t of [30e-6, 100e-6, 200e-6]) near(at(f, 'q', t) + at(f, 'qn', t), HI, 1e-2, `Q̄ complements Q at ${t}`);
});

test('Flip-flop JK: hold (0 0), set (1 0), reset (0 1), toggle (1 1) at each rising edge', () => {
  const r = tran(blockNetlist('logic_flipflop', {...BASE, kind: 'jk'}, [CLK, 'VJ j 0 PWL(0 0 70u 0 70.1u 5 110u 5 110.1u 0 150u 0 150.1u 5)', 'VK k 0 PWL(0 0 110u 0 110.1u 5)'], '320u'));
  assert.equal(r.converged, true);
  // edges 20, 60: J = K = 0 (hold 0); 100: J = 1, K = 0 (set); 140: J = 0, K = 1 (reset); 180, 220, 260, 300: J = K = 1 (toggle)
  expectEdges(r, 'q', [[100.05e-6 + 3 * TPD, true, 'set'], [140.05e-6 + 2 * TPD, false, 'reset'], ...[180, 220, 260, 300].map((t, i) => [t * 1e-6 + 0.05e-6 + (i % 2 ? 2 : 3) * TPD, i % 2 === 0, `toggle ${t}`])]);
});

test('Flip-flop T: T = 1 toggles at each edge, T = 0 holds (Q0 = high)', () => {
  const r = tran(blockNetlist('logic_flipflop', {...BASE, kind: 't', q0: 'high'}, [CLK, 'VT t 0 PWL(0 0 70u 0 70.1u 5 190u 5 190.1u 0)'], '280u'));
  near(r.nodeVoltages.q[0], HI, 1e-6, 'Q0 high');
  expectEdges(r, 'q', [[100.05e-6 + 2 * TPD, false], [140.05e-6 + 3 * TPD, true], [180.05e-6 + 2 * TPD, false]]);
  near(at(r, 'q', 279e-6), 0, 1e-3, 'holds after T = 0');
});

test('Flip-flop PRE / CLR (active low): asynchronous, Q in 4·tpd (PRE) / 3·tpd (CLR) whatever the clock; PRE = CLR = 0 forces both outputs HIGH (74x74 convention)', () => {
  const r = tran(blockNetlist('logic_flipflop', {...BASE, preset: true, clear: true}, [CLK, 'VD d 0 DC 0',
    'VP pre 0 PWL(0 5 30u 5 30.1u 0 35u 0 35.1u 5 120u 5 120.1u 0 133u 0 133.1u 5)', 'VC clr 0 PWL(0 5 50u 5 50.1u 0 55u 0 55.1u 5 125u 5 125.1u 0 133u 0 133.1u 5)'], '200u'));
  assert.equal(r.converged, true);
  near(r.nodeVoltages.q[0], 0, 1e-6, 'Q0 low with PRE / CLR inactive');
  // With both PRE and CLR present the output OR stage (the "both asserted" term) adds one tpd: PRE at 30.05 µs (clock high): NOT, NOR Q̄,
  // NOR Q, OR -> 4·tpd; CLR at 50.05 µs (clock low): NOT, NOR Q, OR -> 3·tpd; PRE at 120.05 µs, CLR joins at 125.05 µs (both asserted:
  // Q = Q̄ = high, Q does not move), both released at 133.05 µs (a race, measured: Q stays high), the edge at 140 µs captures D = 0
  const q = crossings(r, 'q');
  assert.deepEqual(q.map((c) => c.up), [true, false, true, false]);
  near(q[0].t, 30.05e-6 + 4 * TPD, 0.05 * TPD, 'PRE'); near(q[1].t, 50.05e-6 + 3 * TPD, 0.05 * TPD, 'CLR'); near(q[2].t, 120.05e-6 + 4 * TPD, 0.05 * TPD, 'PRE again');
  near(q[3].t, 140.05e-6 + 3 * TPD, 0.1 * TPD, 'clock edge captures D = 0');
  assert.ok(at(r, 'q', 132.9e-6) > 0.95 * HI && at(r, 'qn', 132.9e-6) > 0.95 * HI, `PRE = CLR = 0: both high (${at(r, 'q', 132.9e-6)}, ${at(r, 'qn', 132.9e-6)})`);
});

test('AC at the operating point (vs > 0): the .nodeset picks the state; the gain equals a finite difference of operating points', () => {
  for (const q0 of ['low', 'high']) {
    const [x, sub] = sequentialLines('logic_latch', 'X1', ['s', 'r', 'q', 'qn'], {...BASE, vs: 1, q0});
    const net = (s, card) => ['ac', `VS s 0 DC ${s}${card ?? ''}`, 'VR r 0 DC 0', x, sub, '.ac dec 2 1 1k', '.end', ''].join('\n');
    const ac = runCircuitAnalysis({kind: 'ac', netlist: net(0, ' AC 1')}).result;
    near(ac.operatingPoint.nodeVoltages.q, q0 === 'high' ? 4.930679306928232 : 0.03814554853796448, 1e-9, `op q (${q0})`);
    const h = 1e-6, op = (s) => runCircuitAnalysis({kind: 'op', netlist: net(s).replace('.ac dec 2 1 1k', '.op')}).result.nodeVoltages.q;
    const fd = (op(h) - op(-h)) / (2 * h);
    near(ac.magnitude.q[0], Math.abs(fd), 1e-5 * Math.abs(fd), `|dq/ds| at 1 Hz (${q0})`);   // 1 Hz << 1/(2π τ): the delays are transparent
    assert.ok(Math.abs(fd) > 1e-6);   // not a trivially saturated zero (measured −46 dB with Q0 low, −89 dB with Q0 high)
  }
});

/* ---------------- regression and presentation ---------------- */
test('regression: the block examples switch at exactly the instants of the gate examples (same gates, same delays, same .nodeset)', () => {
  const get = (id) => EXAMPLES.find((e) => e.id === id).text;
  for (const [gates, block, nodes] of [['logic-sr-latch', 'logic-latch-block', [['q', 'q'], ['qb', 'qn']]], ['logic-d-flipflop', 'logic-flipflop-block', [['q', 'q'], ['qm', 'x1_eevl_qm']]]]) {
    const a = tran(get(gates)), b = tran(get(block));
    for (const [na, nb] of nodes) {
      const ca = crossings(a, na), cb = crossings(b, nb);
      assert.deepEqual(cb.map((c) => c.up), ca.map((c) => c.up), `${block} ${nb}`);
      ca.forEach((c, i) => near(cb[i].t, c.t, 1e-12, `${block} ${nb} #${i}`));
    }
    const r = parseNetlistText(get(block), {registry: reg});
    assert.ok(r.ok); assert.deepEqual(r.diagnostics, []);
    assert.equal(r.state.components.filter((c) => c.type.startsWith('logic_')).length, 1);
  }
});

test('the internal nodes of the subcircuit are hidden from the result lists, Q and Q̄ stay', () => {
  const r = tran(blockNetlist('logic_flipflop', {...BASE}, [CLK, DSEQ], '50u'));
  const internal = r.nodes.filter(isInternalNode);
  assert.ok(internal.includes('x1_eevl_qm') && internal.includes('x1_eevl_q_g') && internal.some((n) => n.startsWith('__eevl_lap_e2_x1')), internal.join(' '));
  assert.deepEqual(visibleNodes(r.nodes).filter((n) => n !== '0').sort(), ['clk', 'd', 'q', 'qn']);
});

/* ---------------- optional: ngspice-41 ---------------- */
function findNgspice() {
  for (const bin of [process.env.NGSPICE, 'ngspice'].filter(Boolean)) {
    const r = spawnSync(bin, ['-v'], {encoding: 'utf8', timeout: 10000});
    if (!r.error && /ngspice/i.test(`${r.stdout}${r.stderr}`)) return bin;
  }
  return null;
}
test('optional: Latch SR, Latch D, Flip-flop D (both edges), JK, T and PRE / CLR exported to ngspice: same crossings within 2 % of tpd, same final states', (t) => {
  const ng = findNgspice();
  if (!ng) { t.skip('ngspice not found (set NGSPICE=/path/to/ngspice)'); return; }
  const dir = mkdtempSync(join(tmpdir(), 'eevl-ng-seq-'));
  const cases = [
    ['logic_latch', {}, SRSEQ, '100u'],
    ['logic_latch', {kind: 'd'}, ['VEN en 0 PWL(0 0 20u 0 20.1u 5 60u 5 60.1u 0)', 'VD d 0 PWL(0 0 30u 0 30.1u 5 40u 5 40.1u 0 50u 0 50.1u 5 80u 5 80.1u 0)'], '100u'],
    ['logic_flipflop', {}, [CLK, DSEQ], '240u'],
    ['logic_flipflop', {edge: 'falling'}, [CLK, DSEQ], '240u'],
    ['logic_flipflop', {kind: 'jk'}, [CLK, 'VJ j 0 PWL(0 0 70u 0 70.1u 5 110u 5 110.1u 0 150u 0 150.1u 5)', 'VK k 0 PWL(0 0 110u 0 110.1u 5)'], '320u'],
    ['logic_flipflop', {kind: 't', q0: 'high'}, [CLK, 'VT t 0 PWL(0 0 70u 0 70.1u 5 190u 5 190.1u 0)'], '280u'],
    ['logic_flipflop', {preset: true, clear: true}, [CLK, 'VD d 0 DC 0', 'VP pre 0 PWL(0 5 30u 5 30.1u 0 35u 0 35.1u 5 120u 5 120.1u 0 133u 0 133.1u 5)', 'VC clr 0 PWL(0 5 50u 5 50.1u 0 55u 0 55.1u 5 125u 5 125.1u 0 131u 0 131.1u 5)'], '200u'],
  ];
  try {
    for (const [type, extra, sources, tstop] of cases) {
      const params = {...BASE, ...extra}, net = blockNetlist(type, params, sources, tstop);
      const body = net.split('\n').filter((l) => !/^\.(tran|end)\b/.test(l));
      const tx = translateNetlist([...body, '.control', `tran 0.1u ${tstop}`, 'set numdgt=15', 'wrdata o.txt v(q) v(qn)', '.endc', '.end'].join('\n'), 'ngspice');
      assert.equal(tx.ok, true, JSON.stringify(tx.diagnostics));
      assert.ok(/^X1 /m.test(tx.text) && /^\.subckt EEVL_/m.test(tx.text) && /^\.nodeset /m.test(tx.text), 'the instance, the subcircuit and its .nodeset are kept');
      writeFileSync(join(dir, 'c.cir'), tx.text, 'utf8');
      const out = spawnSync(ng, ['-b', 'c.cir'], {cwd: dir, encoding: 'utf8', timeout: 120000});
      const rows = readFileSync(join(dir, 'o.txt'), 'utf8').trim().split('\n').map((l) => l.trim().split(/\s+/).map(Number));
      assert.ok(rows.length > 100, (out.stdout + out.stderr).slice(-800));
      const ngr = {time: rows.map((x) => x[0]), nodeVoltages: {q: rows.map((x) => x[1]), qn: rows.map((x) => x[3])}};
      const ev = tran(net);
      for (const n of ['q', 'qn']) {
        const a = crossings(ev, n), b = crossings(ngr, n);
        assert.deepEqual(b.map((c) => c.up), a.map((c) => c.up), `${type} ${JSON.stringify(extra)} ${n}`);
        // measured: at most 1.02 % of tpd, 1.68 % for the race after the S = R = 1 release (EEVL and ngspice integrate the same lag1 states with
        // different step control); the tolerance is 2 %
        a.forEach((c, i) => near(b[i].t, c.t, 0.02 * TPD, `${type} ${JSON.stringify(extra)} ${n} crossing ${i}`));
        if (process.env.EEVL_REPORT) console.log(type, JSON.stringify(extra), n, a.map((c, i) => ((b[i].t - c.t) / TPD).toFixed(4)).join(' '));
        near(ngr.nodeVoltages[n].at(-1), ev.nodeVoltages[n].at(-1), 1e-2, `${n} final`);
      }
      rmSync(join(dir, 'o.txt'));
    }
  } finally { rmSync(dir, {recursive: true, force: true}); }
});

test('locales: Latch / Flip-flop names, fields, options, errors and hints in pt-BR, en and es', () => {
  const loc = JSON.parse(readFileSync(new URL('../experiments/circuit-editor/locales.json', import.meta.url), 'utf8'));
  const keys = ['type.logic_latch', 'type.logic_flipflop', 'param.logic_latch.kind', 'param.logic_flipflop.kind', 'param.edge', 'param.preset', 'param.clear', 'param.tpd', 'param.q0', 'param.qn',
    'opt.kind.sr', 'opt.kind.d', 'opt.kind.jk', 'opt.kind.t', 'opt.edge.rising', 'opt.edge.falling', 'opt.q0.low', 'opt.q0.high', 'block.err.tpd', 'block.err.seqLevels', 'block.err.seqVth',
    'inspector.seqHint', ...['sr', 'd'].map((k) => `inspector.seqKind.logic_latch.${k}`), ...['d', 'jk', 't'].map((k) => `inspector.seqKind.logic_flipflop.${k}`), 'ex.logic-latch-block', 'ex.logic-flipflop-block'];
  for (const lang of ['pt-BR', 'en', 'es']) for (const k of keys) assert.ok(typeof loc[lang][k] === 'string' && loc[lang][k].length, `${lang} ${k}`);
  for (const lang of ['pt-BR', 'en', 'es']) { assert.equal(loc[lang]['type.logic_latch'], 'Latch'); assert.equal(loc[lang]['type.logic_flipflop'], 'Flip-flop'); }
});
