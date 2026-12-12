// Math functions and Logic blocks of EEVL Spice: shared symbols, descriptors with input counts, the `E VALUE` card,
// the `* @block` layout line (text <-> diagram round trip) and operating points against hand calculations.
import test from 'node:test';
import assert from 'node:assert/strict';
import {createRegistry, createDocument, fromJSON, FORMAT, transformPoint} from '../assets/js/editor/document.js';
import {createCommandStack} from '../assets/js/editor/commands.js';
import {analogDomain, buildNetlist, getDescriptor, validateParams, SNAP_GRID} from '../assets/js/editor/domains/analog.js';
import {parseNetlistText} from '../assets/js/editor/domains/analog-sync.js';
import {BLOCK_TYPES, BEHAVIORAL_SOURCE_TYPE, blockPorts, blockLocalBox, checkBlockParams, deriveBlockParams, matchBlockExpression, genericFromExpression, parseTableText} from '../assets/js/editor/domains/analog-blocks.js';
import {blockSymbol, blockHasArrows, blockInputOffsets, blockInputPins, effectiveBlockStyle, BLOCK_SHAPES, BLOCK_SYMBOL_STYLES, SUM_CIRCLE_MAX_INPUTS} from '../assets/js/editor/block-symbols.js';
import {voltageReferences, renameVoltageNodes} from '../assets/js/circuits/behavioral-expression.js';
import {runCircuitAnalysis} from '../assets/js/circuits/analysis-core.js';

const reg = createRegistry([analogDomain]);
const P = (componentId, portId) => ({componentId, portId});
const near = (a, b, tol = 1e-9) => assert.ok(Math.abs(a - b) <= tol * Math.max(1, Math.abs(b)), `${a} != ${b}`);
const docOf = (state) => fromJSON({format: FORMAT, ...state}, reg);
function importText(text) {
  const r = parseNetlistText(text, {registry: reg});
  assert.ok(r.ok, JSON.stringify(r.diagnostics));
  return {doc: docOf(r.state), diagnostics: r.diagnostics};
}
/** Operating point of a document: node voltages (lower-case names) of the netlist the editor simulates. */
function op(doc, extra = '') {
  const text = buildNetlist(doc, {analysis: 'op'}).text.replace(/\.end\n$/, `${extra}${extra ? '\n' : ''}.op\n.end\n`);
  const {result} = runCircuitAnalysis({kind: 'op', netlist: text});
  assert.ok(result.converged !== false);
  return result.nodeVoltages;
}
/** Voltage at the output pin of block `id` of a document (through its node in the netlist). */
function outOf(doc, id, volts) {
  const card = buildNetlist(doc).text.split('\n').find((l) => l.startsWith(id + ' '));
  return volts[card.split(' ')[1].toLowerCase()];
}

test('voltage references follow the parser lexing; renaming keeps every other character and validates', () => {
  const src = 'if(V(a,B)>2v(x),limit(v( n1 ),-1,1e3),v(0)+abc_v(q)*0)';
  assert.deepEqual(voltageReferences(src).map(({a, b}) => [a.node, b?.node ?? null]), [['a', 'b'], ['n1', null], ['0', null]]);
  assert.equal(renameVoltageNodes('V(a,B) + 2*v( a )', (n) => (n === 'a' ? 'in1' : 'in2')), 'V(in1,in2) + 2*v( in1 )');
  assert.throws(() => renameVoltageNodes('v(a)+', (n) => n), SyntaxError);
  assert.throws(() => renameVoltageNodes('v(a)', () => 'bad node'), RangeError);
});

test('shared block symbols: every pin on the 10 px grid, output and centre fixed for any input count', () => {
  for (const n of [1, 2, 3, 4, 7, 16]) {
    const ys = blockInputOffsets(n);
    assert.equal(ys.length, n);
    assert.ok(ys.every((y) => y % SNAP_GRID === 0), String(n));
    assert.equal(ys[0] + ys.at(-1), 0);
  }
  for (const s of BLOCK_SHAPES) {
    const {elements, bbox} = blockSymbol(s, {inputs: s === 'not' || s === 'gain' ? 1 : 3, signs: '+-+'});
    assert.ok(elements.length >= 2 && bbox.w === 60, s);
    assert.ok(elements.every((e) => (e.tag === 'text' ? typeof e.text === 'string' : ['path', 'circle'].includes(e.tag))), s);
  }
  assert.ok(blockSymbol('nand').elements.some((e) => e.tag === 'circle'), 'inversion bubble');
  assert.ok(!blockSymbol('and').elements.some((e) => e.tag === 'circle'));
  assert.equal(blockSymbol('xor').elements.filter((e) => e.tag === 'path').length, blockSymbol('or').elements.filter((e) => e.tag === 'path').length + 1, 'extra XOR curve');
  assert.deepEqual(blockSymbol('divide', {inputs: 2, labels: ['N', 'D']}).elements.filter((e) => e.tag === 'text').map((e) => e.text), ['÷', 'N', 'D']);
  assert.throws(() => blockSymbol('no_such_shape'), RangeError);
});

test('block descriptors: palette categories, stable ids, ports from the parameters, pins on the grid in every placement', () => {
  assert.deepEqual(BLOCK_TYPES.filter((t) => t.category === 'math').map((t) => t.id), ['math_gain', 'math_sum', 'math_product', 'math_divide', 'math_min', 'math_max', 'math_function', 'math_limiter', 'math_table', 'math_integrator', 'math_derivative', 'math_transfer_function', 'math_delay']);
  assert.deepEqual(BLOCK_TYPES.filter((t) => t.category === 'logic').map((t) => t.id), ['logic_comparator', 'logic_and', 'logic_nand', 'logic_or', 'logic_nor', 'logic_xor', 'logic_xnor', 'logic_not']);
  assert.equal(reg.getType(BEHAVIORAL_SOURCE_TYPE).hiddenByDefault, false);
  assert.deepEqual(blockPorts('math_divide').map((p) => [p.id, p.label]), [['out', 'out'], ['n', 'N'], ['d', 'D']]);
  assert.deepEqual(blockPorts('logic_comparator').map((p) => [p.id, p.label]), [['out', 'out'], ['inp', '+'], ['inn', '-']]);
  assert.deepEqual(blockPorts('math_max', {inputs: 4}).map((p) => p.id), ['out', 'in1', 'in2', 'in3', 'in4']);
  assert.deepEqual(blockPorts('math_function', {fn: 'atan2'}).map((p) => p.id), ['out', 'in1', 'in2']);
  assert.deepEqual(blockPorts('logic_not').map((p) => p.id), ['out', 'in1']);
  assert.deepEqual(blockPorts(BEHAVIORAL_SOURCE_TYPE, {inputs: 2}).map((p) => p.id), ['out', 'ref', 'in1', 'in2']);
  for (const t of [...BLOCK_TYPES.map((b) => b.id), BEHAVIORAL_SOURCE_TYPE]) {
    const d = reg.getType(t);
    assert.equal(d.dynamicPorts, true, t);
    assert.ok(['math', 'logic'].includes(d.category), t);
    const styles = d.params.symbolStyle?.options ?? [undefined];
    for (const params of [{}, {inputs: 3}, {inputs: 5}]) for (const symbolStyle of styles) {
      let ports; try { ports = d.portsFor({...Object.fromEntries(Object.entries(d.params).map(([k, s]) => [k, s.default])), ...(d.params.inputs ? params : {}), ...(symbolStyle ? {symbolStyle} : {})}); } catch { continue; }
      for (const rot of [0, 90, 180, 270]) for (const mirror of [false, true]) for (const p of ports) {
        const q = transformPoint(p.offset, rot, mirror, {x: 0, y: 0}, d.pivot);
        assert.ok(q.x % SNAP_GRID === 0 && q.y % SNAP_GRID === 0, `${t}.${p.id} ${rot} ${mirror}`);
      }
    }
  }
  // Latch and Flip-flop (analog-sequential.js): every kind, edge, PRE / CLR and Q̄ setting keeps every pin on the grid
  for (const [t, kinds] of [['logic_latch', ['sr', 'd']], ['logic_flipflop', ['d', 'jk', 't']]]) {
    const d = reg.getType(t);
    assert.equal(d.dynamicPorts, true, t); assert.equal(d.category, 'logic', t);
    for (const kind of kinds) for (const qn of [true, false]) for (const preset of t === 'logic_flipflop' ? [false, true] : [false]) for (const clear of t === 'logic_flipflop' ? [false, true] : [false]) for (const edge of t === 'logic_flipflop' ? ['rising', 'falling'] : [undefined]) {
      const ports = d.portsFor({kind, qn, ...(t === 'logic_flipflop' ? {preset, clear, edge} : {})});
      for (const rot of [0, 90, 180, 270]) for (const mirror of [false, true]) for (const p of ports) {
        const q = transformPoint(p.offset, rot, mirror, {x: 0, y: 0}, d.pivot);
        assert.ok(q.x % SNAP_GRID === 0 && q.y % SNAP_GRID === 0, `${t} ${kind} ${p.id} ${rot} ${mirror}`);
      }
    }
  }
});

test('changing the number of inputs keeps the wires of the pins that stay, drops the others, one undo step', () => {
  const doc = createDocument({domain: 'analog', registry: reg}), cs = createCommandStack(doc);
  const e = cs.addComponent({type: 'logic_and', position: {x: 200, y: 100}, params: {inputs: 3}});
  const r1 = cs.addComponent({type: 'resistor', position: {x: 60, y: 60}}), r3 = cs.addComponent({type: 'resistor', position: {x: 60, y: 160}});
  cs.addWire({from: P(r1, 'b'), to: P(e, 'in1')});
  cs.addWire({from: P(r3, 'b'), to: P(e, 'in3')});
  const before = JSON.stringify(doc.toJSON());
  cs.setParam(e, 'inputs', 2);
  assert.deepEqual(doc.ports(e).map((p) => p.id), ['out', 'in1', 'in2']);
  assert.equal(doc.state.wires.length, 1);
  cs.undo();
  assert.equal(JSON.stringify(doc.toJSON()), before);
  // Sum keeps one sign per input (descriptor.derive)
  const s = cs.addComponent({type: 'math_sum', position: {x: 400, y: 100}, params: {inputs: 2, signs: '+-'}});
  cs.setParam(s, 'inputs', 4);
  assert.equal(doc.getComponent(s).params.signs, '+-++');
});

test('cross-field rules: translated keys for the Inspector, the same rules in validateParams', () => {
  assert.equal(checkBlockParams('math_sum', {inputs: 3, signs: '+-'}).key, 'block.err.signs');
  assert.equal(checkBlockParams('math_limiter', {lo: 1, hi: 1}).key, 'block.err.limits');
  assert.equal(checkBlockParams('math_table', {xy: '0 0 0 1'}).key, 'block.err.table');
  assert.equal(checkBlockParams(BEHAVIORAL_SOURCE_TYPE, {inputs: 2, expr: 'v(in1)'}).key, 'block.err.exprInputs');
  assert.equal(checkBlockParams(BEHAVIORAL_SOURCE_TYPE, {inputs: 1, expr: 'v(in1)+'}).key, 'block.err.expr');
  assert.equal(checkBlockParams('logic_or', {inputs: 2, high: 5, low: 0, vth: '2.5'}), null);
  assert.equal(checkBlockParams('math_divide', {zeroPolicy: 'clamp', eps: 1e-6}), null);
  assert.equal(validateParams('math_limiter', {lo: 2, hi: -2}).ok, false);
  assert.equal(validateParams('math_sum', {inputs: 2.5, signs: '++'}).ok, false);
  assert.deepEqual(parseTableText('-1 -2, 0 0, 1m 3'), [[-1, -2], [0, 0], [1e-3, 3]]);
  assert.equal(parseTableText('1 0 0 1'), null);
});

const LEVELS = 'V1 a 0 DC 2\nV2 b 0 DC -0.5\nV3 c 0 DC 0.25\nV4 h 0 DC 1\nV5 l 0 DC 0\nR1 a 0 1k\nR2 b 0 1k\nR3 c 0 1k\nR4 h 0 1k\nR5 l 0 1k';
// One card per block, with the @block line the editor writes; the expressions are exactly those of compileBlock.
const BLOCKS = [
  ['E1 o1 0 VALUE={2.5*v(a)}', 'math_gain gainK=2.5', 5],
  ['E2 o2 0 VALUE={v(a)-v(b)+v(c)}', 'math_sum inputs=3 signs=+-+', 2.75],
  ['E3 o3 0 VALUE={v(a)/v(b)}', 'math_divide zeroPolicy=error', -4],
  ['E4 o4 0 VALUE={limit(v(a),(-1),1.5)}', 'math_limiter lo=-1 hi=1.5', 1.5],
  ['E5 o5 0 VALUE={if(v(a,b)>0,1,0)}', 'logic_comparator high=1 low=0 threshold=0', 1],
  ['E6 o6 0 VALUE={if((v(h)>0.5)&(v(l)>0.5),1,0)}', 'logic_and inputs=2 high=1 low=0', 0],
  ['E7 o7 0 VALUE={if((v(h)>0.5)|(v(l)>0.5),1,0)}', 'logic_or inputs=2 high=1 low=0', 1],
  ['E8 o8 0 VALUE={if((((v(h)>0.5))!=(v(l)>0.5)),1,0)}', 'logic_xor inputs=2 high=1 low=0', 1],
  ['E9 o9 0 VALUE={sin(v(a))}', 'math_function fn=sin', Math.sin(2)],
  ['E10 o10 0 VALUE={sqrt(v(a))}', 'math_function fn=sqrt', Math.SQRT2],
  ['E11 o11 0 VALUE={if((v(a))>(v(c)),(v(a)),(v(c)))}', 'math_max inputs=2', 2],
  ['E12 o12 0 VALUE={TABLE(v(c),0,0,1,4)}', 'math_table xy=0,0,1,4', 1],
  ['E13 o13 0 VALUE={if(v(h)>2.5,0,5)}', 'logic_not high=5 low=0 vth=2.5', 5],
  ['E14 o14 0 VALUE={v(a)*v(b)*v(c)}', 'math_product inputs=3', -0.25],
];

test('blocks from text: recognised with @block, round trip idempotent, operating point equals the hand calculation', () => {
  const text = ['blocks', LEVELS, ...BLOCKS.map((b) => b[0]), ...BLOCKS.map((b) => `* @block ${b[0].split(' ')[0]} ${b[1]}`), '.end', ''].join('\n');
  const {doc, diagnostics} = importText(text);
  assert.deepEqual(diagnostics.filter((d) => d.code.startsWith('block') || d.code === 'orphan-layout'), []);
  for (const [card, meta] of BLOCKS) assert.equal(doc.getComponent(card.split(' ')[0]).type, meta.split(' ')[0]);
  assert.deepEqual(doc.getComponent('E2').params, {inputs: 3, signs: '+-+', symbolStyle: 'box'});   // netlists without the style: default symbol
  assert.deepEqual(doc.getComponent('E13').params, {high: 5, low: 0, vth: '2.5', vs: 0});   // vs (added later): 0 = the hard step
  // diagram -> text -> diagram -> text: identical text, identical components
  const t1 = buildNetlist(doc, {layout: true}).text;
  assert.match(t1, /^\* @block E2 math_sum inputs=3 signs=\+-\+$/m);
  const again = importText(t1).doc, t2 = buildNetlist(again, {layout: true}).text;
  assert.equal(t2, t1);
  assert.deepEqual(again.state.components.map((c) => [c.id, c.type, c.params]), doc.state.components.map((c) => [c.id, c.type, c.params]));
  // sqrt (undefined derivative) and N/D (division by zero) fail at the all-zero start of Newton: the source nodes are seeded
  // with .nodeset (engine limitation, see docs/VISUAL-EDITOR.md)
  const nodeOfCard = (id) => buildNetlist(doc).text.split('\n').find((l) => l.startsWith(id + ' ')).split(' ')[1];
  const v = op(doc, `.nodeset v(${nodeOfCard('V1')})=2 v(${nodeOfCard('V2')})=-0.5`);
  for (const [card, , want] of BLOCKS) near(outOf(doc, card.split(' ')[0], v), want, 1e-9);
});

test('blocks drawn with commands: netlist, inputs in port order, simulation', () => {
  const doc = createDocument({domain: 'analog', registry: reg}), cs = createCommandStack(doc);
  const v1 = cs.addComponent({type: 'vgnd', position: {x: 0, y: 0}, params: {dc: 3}});
  const v2 = cs.addComponent({type: 'vgnd', position: {x: 0, y: 100}, params: {dc: 1}});
  const div = cs.addComponent({type: 'math_divide', position: {x: 100, y: 50}});
  const sum = cs.addComponent({type: 'math_sum', position: {x: 200, y: 50}, params: {inputs: 2, signs: '-+'}});
  const r = cs.addComponent({type: 'resistor', position: {x: 300, y: 50}}), g = cs.addComponent({type: 'ground', position: {x: 400, y: 100}});
  cs.addWire({from: P(v1, 'p'), to: P(div, 'n')});
  cs.addWire({from: P(v2, 'p'), to: P(div, 'd')});
  cs.addWire({from: P(div, 'out'), to: P(sum, 'in1')});
  cs.addWire({from: P(v1, 'p'), to: P(sum, 'in2')});
  cs.addWire({from: P(sum, 'out'), to: P(r, 'a')});
  cs.addWire({from: P(r, 'b'), to: P(g, 'gnd')});
  const text = buildNetlist(doc).text;
  assert.match(text, new RegExp(`^${div} (\\S+) 0 VALUE=\\{v\\(\\S+\\)/v\\(\\S+\\)\\}$`, 'm'));
  const dNode = buildNetlist(doc).text.split('\n').find((l) => l.startsWith(div + ' ')).match(/\/v\((\S+?)\)/)[1];
  const v = op(doc, `.nodeset v(${dNode})=1`);   // N/D: the all-zero Newton start would divide by zero
  near(outOf(doc, div, v), 3);
  near(outOf(doc, sum, v), -3 + 3);
  // the layout text reopens the same drawing
  const t1 = buildNetlist(doc, {layout: true}).text, back = importText(t1).doc;
  assert.equal(buildNetlist(back, {layout: true}).text, t1);
  assert.deepEqual(back.state.wires, doc.state.wires);
});

test('a hand-edited expression or a card without @block stays simulable as a generic behavioral source', () => {
  const text = ['edited', LEVELS,
    'E1 o1 0 VALUE={3*v(a)}', '* @block E1 math_gain gainK=2.5',          // edited by hand: no longer the Gain of the metadata
    'E2 o2 0 VALUE={V(b)*V(a)+V(B)+1}',                                     // no metadata at all
    'E3 o3 c VALUE={2*v(a)}', '* @block E3 math_gain gainK=2',              // a block output is referred to ground
    '* @block E9 math_gain gainK=1',                                        // no such card
    '.end', ''].join('\n');
  const {doc, diagnostics} = importText(text);
  const codes = diagnostics.map((d) => d.code);
  assert.equal(codes.filter((c) => c === 'block-mismatch').length, 2);
  assert.ok(codes.includes('orphan-layout'));
  assert.deepEqual([doc.getComponent('E1').type, doc.getComponent('E2').type, doc.getComponent('E3').type], [BEHAVIORAL_SOURCE_TYPE, BEHAVIORAL_SOURCE_TYPE, BEHAVIORAL_SOURCE_TYPE]);
  assert.deepEqual(doc.getComponent('E2').params, {inputs: 2, expr: 'V(in1)*V(in2)+V(in1)+1'});
  const t1 = buildNetlist(doc, {layout: true}).text;
  assert.match(t1, /^E1 \S+ 0 VALUE=\{3\*[vV]\(\S+\)\}$/m);
  assert.equal(buildNetlist(importText(t1).doc, {layout: true}).text, t1);
  const v = op(doc);
  near(outOf(doc, 'E1', v), 6);
  near(outOf(doc, 'E2', v), -0.5 * 2 - 0.5 + 1);
  const e3 = buildNetlist(doc).text.split('\n').find((l) => l.startsWith('E3 ')).split(' ');
  near(v[e3[1].toLowerCase()] - v[e3[2].toLowerCase()], 4);
});

test('recognition aligns repeated and grounded inputs; behavioral current sources are reported, not dropped', () => {
  assert.deepEqual(matchBlockExpression('math_sum', {inputs: 2, signs: '++'}, 'v(x) + v(X)').inputs, ['x', 'x']);
  assert.deepEqual(matchBlockExpression('math_min', {inputs: 3}, 'if((if((v(a))<(v(0)),(v(a)),(v(0))))<(v(c)),(if((v(a))<(v(0)),(v(a)),(v(0)))),(v(c)))').inputs, ['a', '0', 'c']);
  assert.ok(matchBlockExpression('math_min', {inputs: 2}, 'if((v(a))<(v(b)),(v(b)),(v(a)))').reason);
  assert.deepEqual(genericFromExpression('v(p,0)*V(q)').params, {inputs: 2, expr: 'v(in1,0)*V(in2)'});
  const r = parseNetlistText('g\nV1 a 0 DC 1\nR1 a 0 1k\nG1 0 a VALUE={v(a)}\n.end\n', {registry: reg});
  assert.equal(r.ok, false);
  assert.ok(r.diagnostics.some((d) => d.code === 'unsupported-behavioral-current'));
});

test('a block runs in the transient analysis through the same E VALUE card', () => {
  const {doc} = importText('tran\nV1 a 0 SIN(0 1 1k)\nR1 a 0 1k\nE1 o 0 VALUE={limit(v(a),(-0.5),0.5)}\nR2 o 0 1k\n* @block E1 math_limiter lo=-0.5 hi=0.5\n.tran 10u 1m\n.end\n');
  assert.equal(doc.getComponent('E1').type, 'math_limiter');
  const {result} = runCircuitAnalysis({kind: 'tran', netlist: buildNetlist(doc).text.replace(/\n\.end\s*$/i, '\n.tran 10u 1m\n.end\n')});
  const out = buildNetlist(doc).text.split('\n').find((l) => l.startsWith('E1 ')).split(' ')[1].toLowerCase();
  const a = buildNetlist(doc).text.split('\n').find((l) => l.startsWith('V1 ')).split(' ')[1].toLowerCase();
  const series = (n) => result.nodeVoltages?.[n] ?? result.signals?.[`v(${n})`] ?? result.voltages?.[n];
  const vo = series(out), va = series(a);
  assert.ok(Array.isArray(vo) || ArrayBuffer.isView(vo), Object.keys(result).join());
  for (let i = 0; i < vo.length; i++) near(vo[i], Math.max(-0.5, Math.min(0.5, va[i])), 1e-9);
  assert.ok(Math.max(...vo) > 0.49);
  assert.equal(getDescriptor('math_limiter').solver.analyses.includes('ac'), true);   // small-signal AC: tests/behavioral-ac.test.mjs
});

/* ---------------- graphic variants (symbolStyle) of Gain and Sum ---------------- */
test('symbol variants: Gain triangle | square, Sum box | circle (no Σ, arrows, signs, at most 3 inputs), bbox and pins', () => {
  assert.deepEqual(BLOCK_SYMBOL_STYLES, {gain: ['triangle', 'square'], sum: ['box', 'circle', 'circle-tb', 'circle3']});
  const texts = (sym) => sym.elements.filter((e) => e.tag === 'text').map((e) => e.text);
  // Gain: the square keeps the frame, the K and the pins of the triangle
  const tri = blockSymbol('gain'), sq = blockSymbol('gain', {style: 'square'});
  assert.deepEqual(tri, blockSymbol('gain', {style: 'triangle'}));
  assert.deepEqual(tri, blockSymbol('gain', {style: 'no-such-style'}), 'unknown style: default drawing');
  assert.ok(sq.elements.some((e) => e.attrs?.d === 'M10 -20H50V20H10Z'));
  assert.deepEqual(texts(sq), ['K']);
  assert.deepEqual(sq.bbox, tri.bbox);
  assert.deepEqual(blockPorts('math_gain', {symbolStyle: 'square'}), blockPorts('math_gain', {symbolStyle: 'triangle'}));
  // Sum box: Σ and one sign per input, as before
  assert.deepEqual(texts(blockSymbol('sum', {inputs: 2, signs: '+-'})), ['Σ', '+', '−']);
  for (const [n, signs, want, pins, bbox] of [
    [2, '+-', ['+', '−'], [[0, 0, 'l'], [30, 30, 'b']], {x: 0, y: -20, w: 60, h: 50}],
    [3, '-+-', ['−', '+', '−'], [[0, 0, 'l'], [30, 30, 'b'], [30, -30, 't']], {x: 0, y: -30, w: 60, h: 60}]]) {
    const c = blockSymbol('sum', {inputs: n, signs, style: 'circle'});
    assert.deepEqual(texts(c), want, 'signs beside the arrows, no Σ');
    assert.ok(!texts(c).includes('Σ'));
    assert.equal(c.elements.filter((e) => e.tag === 'circle').length, 1);
    assert.equal(c.elements.filter((e) => e.tag === 'path' && /^M-?[\d.]+ -?[\d.]+L-?[\d.]+ -?[\d.]+L-?[\d.]+ -?[\d.]+$/.test(e.attrs.d)).length, n, 'one open arrowhead per input, none on the output');
    assert.deepEqual(c.bbox, bbox);
    assert.deepEqual(blockInputPins('sum', n, 'circle').map((p) => [p.x, p.y, p.side]), pins);
    assert.deepEqual(blockPorts('math_sum', {inputs: n, signs, symbolStyle: 'circle'}).map((p) => [p.id, p.offset.x, p.offset.y, p.side]),
      [['out', 60, 0, 'r'], ...pins.map((p, i) => ['in' + (i + 1), ...p])]);
    assert.deepEqual(blockLocalBox('math_sum', {inputs: n, signs, symbolStyle: 'circle'}), bbox);
    // every element inside the bbox (arrowheads touch the circle of radius 12 centred on (30, 0))
    for (const e of c.elements.filter((x) => x.tag === 'text')) assert.ok(e.y >= bbox.y && e.y <= bbox.y + bbox.h && e.x >= 0 && e.x <= 60);
  }
  // the four layouts: circle (2: left + below), circle-tb (2: above + below), circle3 (3: left, below, above), box (4 or more)
  assert.deepEqual(blockInputPins('sum', 2, 'circle-tb').map((p) => [p.x, p.y, p.side]), [[30, -30, 't'], [30, 30, 'b']]);
  assert.deepEqual(blockSymbol('sum', {inputs: 2, signs: '+-', style: 'circle-tb'}).bbox, {x: 0, y: -30, w: 60, h: 60});
  assert.deepEqual(blockInputPins('sum', 3, 'circle3').map((p) => [p.x, p.y, p.side]), [[0, 0, 'l'], [30, 30, 'b'], [30, -30, 't']]);
  assert.deepEqual(blockInputPins('sum', 3, 'circle'), blockInputPins('sum', 3, 'circle3'), 'older files: circle with 3 inputs is the 3-input layout');
  assert.equal(effectiveBlockStyle('sum', 'circle3', 2), 'circle');
  assert.equal(effectiveBlockStyle('sum', 'circle-tb', 3), 'circle3');
  assert.equal(effectiveBlockStyle('sum', 'circle-tb', 2), 'circle-tb');
  assert.equal(effectiveBlockStyle('sum', 'box', 2), 'box', 'the box keeps any count');
  // 4+ inputs: never a circle (the editor refuses it; a hand-edited file is drawn as the box)
  assert.equal(effectiveBlockStyle('sum', 'circle', SUM_CIRCLE_MAX_INPUTS + 1), 'box');
  assert.deepEqual(blockSymbol('sum', {inputs: 4, signs: '++++', style: 'circle'}), blockSymbol('sum', {inputs: 4, signs: '++++'}));
  assert.deepEqual(blockPorts('math_sum', {inputs: 4, signs: '++++', symbolStyle: 'circle'}), blockPorts('math_sum', {inputs: 4, signs: '++++'}));
  assert.equal(effectiveBlockStyle('product', 'circle', 2), null, 'shapes without variants');
});

test('symbol variants: cross-field rule (circle <= 3 inputs), linked fields, translated keys', () => {
  assert.equal(checkBlockParams('math_sum', {inputs: 3, signs: '+-+', symbolStyle: 'circle'}), null);
  assert.equal(checkBlockParams('math_sum', {inputs: 3, signs: '+-+', symbolStyle: 'circle3'}), null);
  assert.equal(checkBlockParams('math_sum', {inputs: 2, signs: '+-', symbolStyle: 'circle-tb'}), null);
  assert.equal(checkBlockParams('math_sum', {inputs: 3, signs: '+-+', symbolStyle: 'circle-tb'}).key, 'block.err.circleInputs');
  assert.equal(checkBlockParams('math_sum', {inputs: 2, signs: '+-', symbolStyle: 'circle3'}).key, 'block.err.circleInputs');
  const e = checkBlockParams('math_sum', {inputs: 4, signs: '+-++', symbolStyle: 'circle'});
  assert.deepEqual([e.param, e.key, e.args], ['symbolStyle', 'block.err.circleInputs', {max: 3, n: 4}]);
  assert.equal(validateParams('math_sum', {inputs: 4, signs: '++++', symbolStyle: 'circle'}).ok, false);
  assert.equal(validateParams('math_gain', {gainK: 2, symbolStyle: 'square'}).ok, true);
  assert.equal(validateParams('math_gain', {gainK: 2, symbolStyle: 'circle'}).ok, false);
  // the layout defines the count: choosing a layout sets the inputs (the box takes at least 4); changing the count picks the layout of that count
  assert.deepEqual(deriveBlockParams('math_sum', {inputs: 4, signs: '++-+', symbolStyle: 'circle'}, 'symbolStyle'), {set: {inputs: 2, signs: '++'}});
  assert.deepEqual(deriveBlockParams('math_sum', {inputs: 2, signs: '+-', symbolStyle: 'circle3'}, 'symbolStyle'), {set: {inputs: 3, signs: '+-+'}});
  assert.deepEqual(deriveBlockParams('math_sum', {inputs: 3, signs: '+-+', symbolStyle: 'box'}, 'symbolStyle'), {set: {inputs: 4, signs: '+-++'}});
  assert.deepEqual(deriveBlockParams('math_sum', {inputs: 4, signs: '+-', symbolStyle: 'circle'}, 'inputs'), {set: {signs: '+-++', symbolStyle: 'box'}});
  assert.deepEqual(deriveBlockParams('math_sum', {inputs: 2, signs: '+-+-', symbolStyle: 'circle'}, 'signs'), {set: {inputs: 4, symbolStyle: 'box'}});
  assert.deepEqual(deriveBlockParams('math_sum', {inputs: 3, signs: '+-', symbolStyle: 'circle'}, 'inputs'), {set: {signs: '+-+', symbolStyle: 'circle3'}});
  assert.deepEqual(deriveBlockParams('math_sum', {inputs: 2, signs: '+-+', symbolStyle: 'circle3'}, 'inputs'), {set: {signs: '+-', symbolStyle: 'circle'}});
  assert.deepEqual(deriveBlockParams('math_sum', {inputs: 2, signs: '+-', symbolStyle: 'circle-tb'}, 'inputs'), {set: {signs: '+-', symbolStyle: 'circle-tb'}});
  const doc = createDocument({domain: 'analog', registry: reg}), cs = createCommandStack(doc);
  const s = cs.addComponent({type: 'math_sum', position: {x: 100, y: 100}, params: {inputs: 4, signs: '++-+'}});
  // choosing a layout sets the count (4 inputs -> circle: 2 inputs) and the count picks the layout (-> 3 inputs: circle3, -> 5: box)
  cs.setParam(s, 'symbolStyle', 'circle');
  assert.deepEqual(doc.getComponent(s).params, {inputs: 2, signs: '++', symbolStyle: 'circle'});
  cs.setParam(s, 'inputs', 3);
  assert.deepEqual(doc.getComponent(s).params, {inputs: 3, signs: '+++', symbolStyle: 'circle3'});
  cs.setParam(s, 'inputs', 5);
  assert.deepEqual(doc.getComponent(s).params, {inputs: 5, signs: '+++++', symbolStyle: 'box'});
  cs.undo();
  assert.deepEqual(doc.getComponent(s).params, {inputs: 3, signs: '+++', symbolStyle: 'circle3'}, 'one undo step');
});

test('symbol variants: wires stay on the same ports (ids) when the style changes, one undo step; netlist unchanged', () => {
  const doc = createDocument({domain: 'analog', registry: reg}), cs = createCommandStack(doc);
  const v = [0, 1, 2].map((i) => cs.addComponent({type: 'vgnd', position: {x: 0, y: 40 + 80 * i}, params: {dc: i + 1}}));
  const sum = cs.addComponent({type: 'math_sum', position: {x: 200, y: 120}, params: {inputs: 3, signs: '+-+'}});
  const gain = cs.addComponent({type: 'math_gain', position: {x: 340, y: 120}, params: {gainK: 2}});
  const r = cs.addComponent({type: 'resistor', position: {x: 460, y: 110}}), g = cs.addComponent({type: 'ground', position: {x: 560, y: 160}});
  v.forEach((id, i) => cs.addWire({from: P(id, 'p'), to: P(sum, 'in' + (i + 1))}));
  cs.addWire({from: P(sum, 'out'), to: P(gain, 'in1')});
  cs.addWire({from: P(gain, 'out'), to: P(r, 'a')});
  cs.addWire({from: P(r, 'b'), to: P(g, 'gnd')});
  const card = (id) => buildNetlist(doc).text.split('\n').find((l) => l.startsWith(id + ' '));
  const cards = [card(sum), card(gain)], nets = JSON.stringify(buildNetlist(doc).text.split('\n').filter((l) => !l.startsWith('*')));
  const before = JSON.stringify(doc.toJSON());
  const ends = () => doc.state.wires.map((w) => [w.from.componentId, w.from.portId, w.to.componentId, w.to.portId].join('.')).sort();
  const endsBefore = ends();
  cs.transaction('style', (t) => { t.setParam(sum, 'symbolStyle', 'circle3'); t.setParam(gain, 'symbolStyle', 'square'); });
  assert.deepEqual(ends(), endsBefore, 'same wires on the same port ids');
  // every wire is re-routed to its (moved) port: orthogonal segments from port to port through its vertices
  const at = (end) => doc.ports(end.componentId).find((x) => x.id === end.portId).position;
  assert.deepEqual(at(P(sum, 'in2')), {x: 230, y: 150});
  assert.deepEqual(at(P(sum, 'in3')), {x: 230, y: 90});
  for (const w of doc.state.wires) {
    const pts = [at(w.from), ...(w.vertices ?? []), at(w.to)];
    for (let i = 1; i < pts.length; i++) assert.ok(pts[i].x === pts[i - 1].x || pts[i].y === pts[i - 1].y, `${w.id} segment ${i}`);
  }
  assert.deepEqual([card(sum), card(gain)], cards, 'the E VALUE cards do not change');
  assert.equal(JSON.stringify(buildNetlist(doc).text.split('\n').filter((l) => !l.startsWith('*'))), nets, 'same netlist for the solver');
  const v0 = op(doc);
  near(outOf(doc, gain, v0), 2 * (1 - 2 + 3));
  cs.undo();
  assert.equal(JSON.stringify(doc.toJSON()), before, 'one undo step');
});

test('symbol variants: stored in `* @params` (not in the card nor `* @block`), round trip idempotent, old netlists keep the default', () => {
  const base = ['styles', 'V1 a 0 DC 1', 'V2 b 0 DC 2', 'R1 a 0 1k', 'R2 b 0 1k', 'E1 o1 0 VALUE={2*v(a)}', 'E2 o2 0 VALUE={v(a)-v(b)}', 'R3 o1 0 1k', 'R4 o2 0 1k',
    '* @block E1 math_gain gainK=2', '* @block E2 math_sum inputs=2 signs=+-'];
  const old = importText([...base, '.end', ''].join('\n')).doc;
  assert.equal(old.getComponent('E1').params.symbolStyle, 'triangle');
  assert.equal(old.getComponent('E2').params.symbolStyle, 'box');
  const t0 = buildNetlist(old, {layout: true}).text;
  assert.doesNotMatch(t0, /symbolStyle/, 'default style: nothing written');
  const {doc, diagnostics} = importText([...base, '* @params E1 symbolStyle=square', '* @params E2 symbolStyle=circle', '.end', ''].join('\n'));
  assert.deepEqual(diagnostics.filter((d) => d.severity !== 'info' && d.code !== 'auto-layout'), []);
  assert.equal(doc.getComponent('E1').params.symbolStyle, 'square');
  assert.equal(doc.getComponent('E2').params.symbolStyle, 'circle');
  const t1 = buildNetlist(doc, {layout: true}).text;
  assert.match(t1, /^\* @block E1 math_gain gainK=2$/m);
  assert.match(t1, /^\* @block E2 math_sum inputs=2 signs=\+-$/m);
  assert.match(t1, /^\* @params E1 symbolStyle=square$/m);
  assert.match(t1, /^\* @params E2 symbolStyle=circle$/m);
  const strip = (t) => t.split('\n').filter((l) => !l.startsWith('* @params')).join('\n');
  const cardsOf = (t) => t.split('\n').filter((l) => /^E\d/.test(l));
  assert.deepEqual(cardsOf(t1), cardsOf(t0));
  assert.equal(buildNetlist(doc).text, buildNetlist(old).text, 'simulation netlist identical');
  const again = importText(t1).doc, t2 = buildNetlist(again, {layout: true}).text;
  assert.equal(t2, t1, 'text -> diagram -> text idempotent');
  assert.equal(strip(t1).includes('symbolStyle'), false);
  // a circle with 4 inputs in a hand-edited file: warning, drawn with the default symbol (no invalid state)
  const r = parseNetlistText(['bad', 'V1 a 0 DC 1', 'R1 a 0 1k', 'E2 o 0 VALUE={v(a)+v(a)+v(a)+v(a)}', 'R2 o 0 1k', '* @block E2 math_sum inputs=4 signs=++++', '* @params E2 symbolStyle=circle', '.end', ''].join('\n'), {registry: reg});
  assert.ok(r.ok);
  assert.ok(r.diagnostics.some((d) => d.code === 'bad-layout' && /at most 3 inputs/.test(d.message)));
  assert.equal(docOf(r.state).getComponent('E2').params.symbolStyle, 'box');
});

test('signal direction: OPEN arrowheads on every input only (no output arrow); none on NOT and the logic gates', () => {
  const heads = (sym) => sym.elements.filter((e) => e.tag === 'path' && /^M-?[\d.]+ -?[\d.]+L-?[\d.]+ -?[\d.]+L-?[\d.]+ -?[\d.]+$/.test(e.attrs.d)).map((e) => e.attrs.d);
  const directional = ['not', 'and', 'nand', 'or', 'nor', 'xor', 'xnor'];
  for (const shape of BLOCK_SHAPES) for (const n of [1, 2, 3, 5]) for (const style of BLOCK_SYMBOL_STYLES[shape] ?? [null]) {
    if (String(style).startsWith('circle') && n > 3) continue;
    const sym = blockSymbol(shape, {inputs: n, signs: '+-+-+', style, labels: shape === 'divide' ? ['N', 'D'] : null});
    const want = directional.includes(shape) ? 0 : n;   // the gain triangle and the comparator have input arrowheads too
    assert.equal(heads(sym).length, want, `${shape} ${style} ${n}`);
    assert.equal(blockHasArrows(shape, style, n), want > 0, `${shape} ${style}`);
    assert.ok(sym.elements.every((e) => e.attrs?.fill !== 'currentColor'), `${shape}: no filled arrowhead`);
    if (!want || String(style).startsWith('circle')) continue;
    // input heads: tip on the body (x = 10) at each pin height; nothing at the output
    const ys = blockInputOffsets(n);
    assert.deepEqual(heads(sym), ys.map((y) => `M4 ${y - 3.5}L10 ${y}L4 ${y + 3.5}`));
    // no collision with the labels: texts (signs, N/D, glyphs) stay at x >= 14, away from the input heads (x 4..10)
    for (const t of sym.elements.filter((e) => e.tag === 'text')) assert.ok(t.x >= 14 && !(t.x > 48 && Math.abs(t.y) < 8), `${shape} text ${t.text} at ${t.x},${t.y}`);
  }
  assert.equal(blockHasArrows('gain', 'square'), true);
  assert.equal(blockHasArrows('gain'), true, 'the triangle gets the input arrowhead too');
  assert.equal(blockHasArrows('comparator'), true); assert.equal(blockHasArrows('not'), false); assert.equal(blockHasArrows('and'), false);
});
