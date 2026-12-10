// Blocos dinâmicos do EEVL Spice (Integrator, Derivative filtrado, Transfer Function): cartão E … LAPLACE, `* @block`,
// ida e volta texto ↔ diagrama, Inspector, símbolos, locales, simulação (op/AC/transiente) e equivalência com o bloco `tf`
// do Fast Sim para o mesmo H(s) (mesma banda do derivador).
import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync, writeFileSync, mkdtempSync, rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {pathToFileURL} from 'node:url';
import {createRegistry, createDocument, fromJSON, FORMAT} from '../assets/js/editor/document.js';
import {createCommandStack} from '../assets/js/editor/commands.js';
import {analogDomain, buildNetlist, getDescriptor, validateParams} from '../assets/js/editor/domains/analog.js';
import {parseNetlistText} from '../assets/js/editor/domains/analog-sync.js';
import {BLOCK_TYPES, blockCard, blockExtraLines, blockPorts, blockTransfer, blockTransferText, checkBlockParams, inferLaplaceBlock, matchLaplaceBlock, parseCoefficientText, DERIVATIVE_DEFAULT_FF, blockValueText}
  from '../assets/js/editor/domains/analog-blocks.js';
import {blockSymbol, BLOCK_SHAPES} from '../assets/js/editor/block-symbols.js';
import {runCircuitAnalysis} from '../assets/js/circuits/analysis-core.js';
import {parseLaplaceRational, parseLaplaceTransform} from '../assets/js/circuits/laplace-source.js';
import {runModel} from '../assets/js/fastsim/runner.js';
import {blockGlyph, transferNameOf, TRANSFER_NAME_DEFAULT} from '../assets/js/editor/domains/analog-blocks.js';

const reg = createRegistry([analogDomain]);
const P = (componentId, portId) => ({componentId, portId});
const DYN = ['math_integrator', 'math_derivative', 'math_transfer_function'];
const W = 2 * Math.PI * 1e5;   // default ff = 100 kHz
function importText(text) {
  const r = parseNetlistText(text, {registry: reg});
  assert.ok(r.ok, JSON.stringify(r.diagnostics));
  return {doc: fromJSON({format: FORMAT, ...r.state}, reg), diagnostics: r.diagnostics};
}
const cardOf = (doc, id) => buildNetlist(doc).text.split('\n').find((l) => l.startsWith(id + ' '));

test('dynamic block types: Math functions category, one input, LAPLACE card, AC listed among the analyses', () => {
  assert.deepEqual(BLOCK_TYPES.filter((t) => t.dynamic).map((t) => [t.id, t.shape, t.category]), [
    ['math_integrator', 'integrator', 'math'], ['math_derivative', 'derivative', 'math'], ['math_transfer_function', 'transfer', 'math'],
    ['math_delay', 'delay', 'math']]);   // Delay: tests/editor-delay-block.test.mjs
  for (const id of DYN) {
    assert.deepEqual(blockPorts(id).map((p) => p.id), ['out', 'in1']);
    assert.deepEqual([...getDescriptor(id).solver.analyses], ['dc', 'ac', 'tran']);
    assert.equal(getDescriptor(id).netlist.letter, 'E');
  }
  assert.equal(getDescriptor('math_gain').solver.analyses.includes('ac'), true);   // static blocks: AC linearised at the operating point
  assert.equal(DERIVATIVE_DEFAULT_FF, 1e5);
  assert.deepEqual(Object.keys(getDescriptor('math_integrator').parameterSchema), ['y0']);
  assert.deepEqual([getDescriptor('math_integrator').parameterSchema.y0.unit, getDescriptor('math_integrator').parameterSchema.y0.default], ['V', 0]);
  assert.deepEqual(Object.keys(getDescriptor('math_derivative').parameterSchema), ['ff']);
  assert.equal(getDescriptor('math_derivative').parameterSchema.ff.unit, 'Hz');
  assert.deepEqual(Object.keys(getDescriptor('math_transfer_function').parameterSchema), ['name', 'num', 'den']);
  // cards: integrator 1/s; derivative ALWAYS filtered, s/(1+s/(2π ff)); TF from the coefficient lists
  assert.equal(blockCard('math_integrator', 'E1', ['o', 'i'], {}), 'E1 o 0 LAPLACE {v(i)} = {1/s}');
  assert.equal(blockCard('math_derivative', 'E2', ['o', 'i'], {ff: 1e3}), `E2 o 0 LAPLACE {v(i)} = {s/(1+s/${2 * Math.PI * 1e3})}`);
  assert.equal(blockCard('math_transfer_function', 'E3', ['o', 'i'], {num: '2 -3', den: '1 0.5 -4 1meg'}), 'E3 o 0 LAPLACE {v(i)} = {(2*s-3)/(s^3+0.5*s^2-4*s+1000000)}');
  assert.deepEqual(blockTransfer('math_derivative', {ff: 1e3}), {num: [1, 0], den: [1 / (2 * Math.PI * 1e3), 1]});
  assert.equal(blockTransferText('math_transfer_function', {num: '0 1', den: '-1 0 0'}), '(1)/(-s^2)');
  assert.deepEqual(parseCoefficientText('1, 2.5;1k'), [1, 2.5, 1000]);
  assert.equal(parseCoefficientText('1 x'), null);
  assert.equal(blockValueText({type: 'math_derivative', params: {ff: 1e4}}, String), 'ff=10000Hz');
});

test('Inspector rules: positive ff, coefficient lists, proper H(s), order at most 8', () => {
  assert.equal(checkBlockParams('math_integrator', {}), null);
  assert.equal(checkBlockParams('math_derivative', {ff: 1e4}), null);
  assert.equal(checkBlockParams('math_derivative', {ff: 0}).key, 'block.err.ff');
  assert.equal(checkBlockParams('math_derivative', {ff: -5}).key, 'block.err.ff');
  assert.equal(checkBlockParams('math_transfer_function', {num: '1', den: '1 1'}), null);
  assert.equal(checkBlockParams('math_transfer_function', {num: '1 a', den: '1 1'}).key, 'block.err.coefficients');
  assert.equal(checkBlockParams('math_transfer_function', {num: '1 0 0', den: '1 1'}).key, 'block.err.improper');
  assert.equal(checkBlockParams('math_transfer_function', {num: '1', den: '1 1 1 1 1 1 1 1 1'}), null);   // order 8
  assert.equal(checkBlockParams('math_transfer_function', {num: '1', den: '1 1 1 1 1 1 1 1 1 1'}).key, 'block.err.coefficients');   // 10 numbers
  assert.equal(checkBlockParams('math_transfer_function', {num: '1', den: '0 0'}).key, 'block.err.compile');
  assert.equal(validateParams('math_derivative', {ff: -1}).ok, false);
  assert.equal(validateParams('math_transfer_function', {num: '1 2 3', den: '1 1'}).ok, false);
});

test('shared symbols 1/s, d/dt and H(s); locales in pt-BR, en and es with the same keys', () => {
  for (const [shape, texts] of [['integrator', ['1', 's']], ['derivative', ['d/dt']], ['transfer', ['H(s)']]]) {
    assert.ok(BLOCK_SHAPES.includes(shape));
    const {elements, bbox} = blockSymbol(shape, {inputs: 1});
    assert.deepEqual(elements.filter((e) => e.tag === 'text').map((e) => e.text), texts, shape);
    assert.equal(bbox.w, 60);
  }
  const L = JSON.parse(readFileSync(new URL('../experiments/circuit-editor/locales.json', import.meta.url), 'utf8'));
  const keys = [...DYN.map((id) => 'type.' + id), 'param.ff', 'param.num', 'param.den', 'block.err.ff', 'block.err.coefficients', 'block.err.improper', 'block.err.order'];
  for (const lang of ['pt-BR', 'en', 'es']) for (const k of keys) assert.equal(typeof L[lang][k], 'string', `${lang} ${k}`);
  assert.deepEqual(Object.keys(L['pt-BR']).sort(), Object.keys(L.en).sort());
  assert.deepEqual(Object.keys(L.es).sort(), Object.keys(L.en).sort());
  assert.match(L['pt-BR']['param.ff'], /Hz/);
});

const TEXT = ['lap', 'V1 a 0 DC 1 AC 1', 'R1 a 0 1k',
  'E1 o1 0 LAPLACE {v(a)} = {1/s}', '* @block E1 math_integrator',
  `E2 o2 0 LAPLACE {v(a)} = {s/(1+s/${W})}`, '* @block E2 math_derivative ff=100000',
  'E3 o3 0 LAPLACE {v(a)} = {(2)/(s^2+3*s+2)}', '* @block E3 math_transfer_function num=2 den=1,3,2',
  'R2 o1 0 1k', 'R3 o2 0 1k', 'R4 o3 0 1k', '.end', ''].join('\n');

test('text -> diagram -> text: recognised with @block, idempotent round trip, parameters kept', () => {
  const {doc, diagnostics} = importText(TEXT);
  assert.deepEqual(diagnostics.filter((d) => d.severity !== 'info'), []);
  assert.deepEqual(['E1', 'E2', 'E3'].map((id) => doc.getComponent(id).type), DYN);
  assert.deepEqual(doc.getComponent('E2').params, {ff: 100000});
  assert.deepEqual(doc.getComponent('E3').params, {name: 'G', num: '2', den: '1 3 2'});   // name: the default is filled in, not written
  const t1 = buildNetlist(doc, {layout: true}).text;
  assert.match(t1, /^\* @block E3 math_transfer_function num=2 den=1,3,2$/m);
  assert.match(t1, /^E1 \S+ 0 LAPLACE \{v\(\S+\)\} = \{1\/s\}$/m);
  const again = importText(t1).doc;
  assert.equal(buildNetlist(again, {layout: true}).text, t1);
  assert.deepEqual(again.state.components.map((c) => [c.id, c.type, c.params]), doc.state.components.map((c) => [c.id, c.type, c.params]));
});

test('LAPLACE card that no block can represent: reported with the reason, not drawn, never guessed', () => {
  const cases = [
    ['lap\nV1 a 0 1\nV2 b 0 1\nE1 o 0 LAPLACE {v(a,b)} = {1/s}\n* @block E1 math_integrator\nR1 o 0 1\n.end\n', /single-ended/],
    ['lap\nV1 a 0 1\nV2 b 0 1\nE1 o 0 LAPLACE {v(a,b)} = {1/(s+1)}\nR1 o 0 1\n.end\n', /single-ended/],
    ['lap\nV1 a 0 1\nE1 o 1 LAPLACE {v(a)} = {1/s}\n* @block E1 math_integrator\nR1 o 0 1\nR2 1 0 1\n.end\n', /referred to ground/],
    ['lap\nV1 a 0 1\nE1 o b LAPLACE {v(a)} = {1/(s+1)}\nR1 o 0 1\nR2 b 0 1\n.end\n', /referred to ground/],
  ];
  for (const [text, re] of cases) {
    const r = parseNetlistText(text, {registry: reg});
    assert.equal(r.ok, false, text);
    const d = r.diagnostics.find((x) => x.code === 'unsupported-laplace');
    assert.ok(d && re.test(d.message), `${text}: ${JSON.stringify(r.diagnostics)}`);
    assert.equal(r.diagnostics.some((x) => x.code === 'orphan-layout'), false);
  }
  const bad = parseNetlistText('lap\nV1 a 0 1\nE1 o 0 LAPLACE {v(a)} = {s^2/(s+1)}\nR1 o 0 1\n.end\n', {registry: reg});
  assert.ok(bad.diagnostics.some((x) => x.code === 'laplace-improper'));
  assert.equal(matchLaplaceBlock('math_integrator', {}, 'E1 o 0 LAPLACE {V( a )} = { 1 / S }').inputs[0], 'a');
});

test('simulation of the drawn blocks: H(0), AC at the derivative bandwidth, integrator transient with UIC', () => {
  const {doc} = importText(TEXT);
  const text = buildNetlist(doc).text;
  const node = (id) => cardOf(doc, id).split(' ')[1].toLowerCase();
  // operating point: the open-loop integrator has no DC solution -> explicit diagnostic, never a number
  assert.throws(() => runCircuitAnalysis({kind: 'op', netlist: text}), (e) => e.code === 'LAPLACE_DC_SINGULAR' && e.sources.includes('E1'));
  const noInt = text.split('\n').filter((l) => !/^E1 |^R2 /.test(l)).join('\n');
  const op = runCircuitAnalysis({kind: 'op', netlist: noInt}).result.nodeVoltages;
  assert.ok(Math.abs(op[node('E2')]) < 1e-12 && Math.abs(op[node('E3')] - 1) < 1e-12);
  const ac = runCircuitAnalysis({kind: 'ac', netlist: text.replace(/\.end\n$/, '.ac lin 1 100k 100k\n.end\n')}).result;
  assert.ok(Math.abs(ac.magnitude[node('E2')][0] - W / Math.SQRT2) < 1e-9 * W && Math.abs(ac.phaseDeg[node('E2')][0] - 45) < 1e-9);
  assert.ok(Math.abs(ac.magnitude[node('E1')][0] - 1 / W) < 1e-15);
  const tr = runCircuitAnalysis({kind: 'tran', netlist: text.replace(/\.end\n$/, '.tran 10u 1m UIC\n.end\n')}).result;
  assert.equal(tr.converged, true);
  tr.time.forEach((t, i) => assert.ok(Math.abs(tr.nodeVoltages[node('E1')][i] - t) < 1e-12));
});

test('blocks drawn with commands produce the LAPLACE card and simulate', () => {
  const doc = createDocument({domain: 'analog', registry: reg}), cs = createCommandStack(doc);
  const v = cs.addComponent({type: 'vgnd', position: {x: 0, y: 0}, params: {dc: 2}});
  const tf = cs.addComponent({type: 'math_transfer_function', position: {x: 100, y: 0}, params: {num: '3', den: '1 1'}});
  const r = cs.addComponent({type: 'resistor', position: {x: 200, y: 0}}), g = cs.addComponent({type: 'ground', position: {x: 300, y: 50}});
  cs.addWire({from: P(v, 'p'), to: P(tf, 'in1')});
  cs.addWire({from: P(tf, 'out'), to: P(r, 'a')});
  cs.addWire({from: P(r, 'b'), to: P(g, 'gnd')});
  const card = cardOf(doc, tf);
  assert.match(card, /^\S+ \S+ 0 LAPLACE \{v\(\S+\)\} = \{\(3\)\/\(s\+1\)\}$/);
  const out = card.split(' ')[1].toLowerCase();
  near(runCircuitAnalysis({kind: 'op', netlist: buildNetlist(doc).text}).result.nodeVoltages[out], 6);
  cs.setParam(tf, 'den', '1 2');
  near(runCircuitAnalysis({kind: 'op', netlist: buildNetlist(doc).text}).result.nodeVoltages[out], 3);
});
function near(a, b, tol = 1e-9) { assert.ok(Math.abs(a - b) <= tol * Math.max(1, Math.abs(b)), `${a} != ${b}`); }

test('Fast Sim equivalents: the same H(s) in the `tf` block (derivative with the same ff) and the `integrator` block', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'eevl-lapfs-'));
  let seq = 0;
  const loader = (code) => { const f = join(dir, `m${seq++}.mjs`); writeFileSync(f, code); return import(pathToFileURL(f).href); };
  try {
    const ff = 1e3, wf = 2 * Math.PI * ff, {num, den} = blockTransfer('math_derivative', {ff});
    const C = (id, type, ports, params = {}) => ({id, type, ports, params});
    const model = (comps, dt) => ({format: 'eevl-fastsim-model', version: 1, name: 't', netlist: {components: comps}, simulation: {tStop: 3e-3, dt, decimation: 1}});
    const fs = await runModel(model([C('R', 'ramp', {y: 'u'}, {slope: 1, t0: 0}), C('F', 'tf', {u: 'u', y: 'y'}, {num: `[${num.join(' ')}]`, den: `[${den.join(' ')}]`}),
      C('I', 'integrator', {u: 'u', y: 'z'}, {}), C('P', 'probe', {u: 'y'}, {name: 'y'}), C('Q', 'probe', {u: 'z'}, {name: 'z'})], 1e-6), {}, {loader});
    const sp = runCircuitAnalysis({kind: 'tran', netlist: `t\nV1 a 0 PWL(0 0 3m 3m)\nR1 a 0 1k\n${blockCard('math_derivative', 'E1', ['o', 'a'], {ff})}\nR2 o 0 1k\n${blockCard('math_integrator', 'E2', ['q', 'a'], {})}\nR3 q 0 1k\n.tran 1u 3m UIC\n.end\n`, options: {reltol: 1e-6}}).result;
    const at = (t, y, x) => { let i = t.findIndex((v) => v >= x); if (i <= 0) return y[Math.max(i, 0)]; const f = (x - t[i - 1]) / (t[i] - t[i - 1]); return y[i - 1] + f * (y[i] - y[i - 1]); };
    let eD = 0, eI = 0, eDs = 0;
    for (const x of [2e-4, 5e-4, 1e-3, 2e-3, 2.9e-3]) {
      const yf = at(fs.t, fs.signals.y, x), ys = at(sp.time, sp.nodeVoltages.o, x), ref = 1 - Math.exp(-wf * x);
      eD = Math.max(eD, Math.abs(yf - ref)); eDs = Math.max(eDs, Math.abs(ys - ref));
      eI = Math.max(eI, Math.abs(at(fs.t, fs.signals.z, x) - x * x / 2), Math.abs(at(sp.time, sp.nodeVoltages.q, x) - x * x / 2));
    }
    // Fast Sim discretizes tf by ZOH (first order in dt for a ramp): about wf·dt/2 ≈ 3e-3 here; the Spice block uses the trapezoidal rule
    assert.ok(eD < 5e-3 && eDs < 1e-5 && eI < 1e-8, `derivative: Fast Sim ${eD}, Spice ${eDs}; integrator ${eI}`);
  } finally { rmSync(dir, {recursive: true, force: true}); }
});

test('LAPLACE card without @block: imported as Transfer Function (exact 1/s and derivative texts as their blocks)', () => {
  const ff = 2 * Math.PI * 1e3;
  const text = ['lap', 'V1 a 0 DC 1 AC 1', 'R1 a 0 1k',
    'E1 o1 0 LAPLACE {v(a)} = {1/(1+s/1k)}',          // first-order low-pass: TF num=1 den=0.001 1 (as written)
    'E2 o2 0 LAPLACE {V(a,0)} = {1 / S}',             // exactly 1/s: Integrator
    `E3 o3 0 LAPLACE {v(a)} = {s/(1+s/${W})}`,        // exactly the Derivative text (ff = 100 kHz)
    'E4 o4 0 LAPLACE {v(a)} = {2*pi*1k/(s+2*pi*1k)}', // parameters and pi folded into the coefficients
    'E5 o5 0 LAPLACE {v(a)} = {s/(s^2)}',             // exact common factor s cancelled (as rationalTF does)
    'E6 o6 0 LAPLACE {v(a)} = {3}',                   // order 0
    `E7 o7 0 LAPLACE {v(a)} = {${ff}/(s+${ff})}`,
    'R2 o1 0 1k', 'R3 o2 0 1k', 'R4 o3 0 1k', 'R5 o4 0 1k', 'R6 o5 0 1k', 'R7 o6 0 1k', 'R8 o7 0 1k',
    '.ac dec 4 10 1meg', '.end', ''].join('\n');
  const r = parseNetlistText(text, {registry: reg});
  assert.ok(r.ok, JSON.stringify(r.diagnostics));
  assert.deepEqual(r.diagnostics.filter((d) => d.severity !== 'info'), []);
  const doc = fromJSON({format: FORMAT, ...r.state}, reg);
  assert.deepEqual(['E1', 'E2', 'E3', 'E4', 'E5', 'E6', 'E7'].map((id) => [doc.getComponent(id).type, doc.getComponent(id).params]), [
    ['math_transfer_function', {name: 'G', num: '1', den: '0.001 1'}], ['math_integrator', {y0: 0}], ['math_derivative', {ff: 1e5}],
    ['math_transfer_function', {name: 'G', num: String(2 * Math.PI * 1e3), den: `1 ${2 * Math.PI * 1e3}`}],
    ['math_transfer_function', {name: 'G', num: '1', den: '1 0'}], ['math_transfer_function', {name: 'G', num: '3', den: '1'}],
    ['math_transfer_function', {name: 'G', num: String(ff), den: `1 ${ff}`}]]);
  // the input node is the sensed one; the output referred to ground
  const t1 = buildNetlist(doc, {layout: true}).text;
  assert.match(t1, /^\* @block E1 math_transfer_function num=1 den=0\.001,1$/m);
  assert.match(t1, /^E1 \S+ 0 LAPLACE \{v\(\S+\)\} = \{\(1\)\/\(0\.001\*s\+1\)\}$/m);
  // idempotent: text -> diagram -> text -> diagram -> text
  const again = importText(t1).doc;
  assert.equal(buildNetlist(again, {layout: true}).text, t1);
  assert.deepEqual(again.state.components.map((c) => [c.id, c.type, c.params]), doc.state.components.map((c) => [c.id, c.type, c.params]));
  // the rewritten H(s) is the same rational model (bit for bit), so the regenerated netlist simulates the same
  for (const id of ['E1', 'E4', 'E5', 'E6', 'E7']) {
    const before = text.split('\n').find((l) => l.startsWith(id + ' ')), after = t1.split('\n').find((l) => l.startsWith(id + ' '));
    const h = (l) => parseLaplaceTransform(/=\s*\{(.*)\}$/.exec(l)[1]);
    assert.deepEqual([...h(after).num, ...h(after).den], [...h(before).num, ...h(before).den], id);
  }
  const ac0 = runCircuitAnalysis({kind: 'ac', netlist: text}).result, ac1 = runCircuitAnalysis({kind: "ac", netlist: t1}).result;
  const n0 = ['o1', 'o2', 'o3', 'o4', 'o5', 'o6', 'o7'], n1 = ['E1', 'E2', 'E3', 'E4', 'E5', 'E6', 'E7'].map((id) => cardOf(doc, id).split(' ')[1].toLowerCase());
  assert.deepEqual(ac1.frequencies, ac0.frequencies);
  const key = Object.keys(ac0).find((k) => /phasor|nodeVoltage|nodes/i.test(k) && ac0[k] && typeof ac0[k] === 'object' && 'o1' in ac0[k]);
  assert.ok(key, Object.keys(ac0).join(','));
  n0.forEach((n, i) => assert.deepEqual(ac1[key][n1[i]], ac0[key][n], n));
});

test('inferLaplaceBlock: exact texts only; Transfer Function otherwise; reasons for what no block represents', () => {
  assert.equal(inferLaplaceBlock('E1 o 0 LAPLACE {v(a)} = {1/s}').type, 'math_integrator');
  assert.equal(inferLaplaceBlock('E1 o 0 LAPLACE {v(a)} = {2/s}').type, 'math_transfer_function');
  assert.equal(inferLaplaceBlock('E1 o 0 LAPLACE {v(a)} = {(1)/(s)}').type, 'math_transfer_function');
  // the block's own text form with ωf = 6283 rad/s: Derivative with ff = 6283/(2π) Hz, as the block writes it back exactly
  assert.deepEqual(inferLaplaceBlock('E1 o 0 LAPLACE {v(a)} = {s/(1+s/6283)}').params, {ff: 6283 / (2 * Math.PI)});
  assert.equal(inferLaplaceBlock('E1 o 0 LAPLACE {v(a)} = {s/(s/6283+1)}').type, 'math_transfer_function');
  assert.equal(inferLaplaceBlock('E1 o 0 LAPLACE {v(a)} = {2*s/(1+s/6283)}').type, 'math_transfer_function');
  assert.deepEqual(inferLaplaceBlock(`E1 o 0 LAPLACE {v(a)} = {${blockTransferText('math_derivative', {ff: 1e3})}}`).params, {ff: 1e3});
  // ff below the Inspector range -> Transfer Function; 1/1e-9 = 999999999.9999999 does not survive the SPICE number reader,
  // so the normalized model (D monic, the same rational TF the simulation uses) is kept
  assert.deepEqual(inferLaplaceBlock('E1 o 0 LAPLACE {v(a)} = {s/(1+s/1e-9)}').params, {num: '1e-9 0', den: '1 1e-9'});
  assert.deepEqual(inferLaplaceBlock('E1 o 0 LAPLACE {V(In)} = {1/(s+1)}').spelling, ['In']);
  assert.match(inferLaplaceBlock('E1 o 0 LAPLACE {v(a,b)} = {1/(s+1)}').reason, /single-ended/);
  assert.match(inferLaplaceBlock('E1 o 0 LAPLACE {v(a)} = {s^2/(s+1)}').reason, /impr[oó]pri/i);
  assert.match(inferLaplaceBlock('E1 o 0 LAPLACE {v(a)} = {1/(s+1)^9}').reason, /ordem|order/i);
  assert.ok(inferLaplaceBlock('E1 o 0 LAPLACE {v(a)} = {exp(s)}').reason);
  assert.ok(inferLaplaceBlock('E1 o 0 LAPLACE {v(a)} = {v(b)/(s+1)}').reason);
  assert.ok(inferLaplaceBlock('E1 o 0 LAPLACE {v(a)} = {temp/(s+1)}').reason);
  assert.deepEqual(parseLaplaceRational('1/(1+s/1k)'), {num: [1], den: [0.001, 1], tf: parseLaplaceTransform('1/(1+s/1k)')});
  // invalid H(s) in the importer: still the card's parse error (never drawn, never dropped)
  for (const [h, code] of [['s^2/(s+1)', 'laplace-improper'], ['1/(s+1)^9', 'laplace-order'], ['exp(s)', 'laplace-transform'], ['temp/(s+1)', 'laplace-transform']]) {
    const r = parseNetlistText(`lap\nV1 a 0 1\nE1 o 0 LAPLACE {v(a)} = {${h}}\nR1 o 0 1\n.end\n`, {registry: reg});
    assert.equal(r.ok, false);
    assert.ok(r.diagnostics.some((x) => x.code === code), `${h}: ${JSON.stringify(r.diagnostics)}`);
  }
});

test('LAPLACE card with a @block line that does not match: warning, imported from its H(s) as written', () => {
  const cases = [
    ['lap\nV1 a 0 1\nE1 o 0 LAPLACE {v(a)} = {2/s}\n* @block E1 math_integrator\nR1 o 0 1\n.end\n', 'math_transfer_function', /differs/],
    ['lap\nV1 a 0 1\nE1 o 0 LAPLACE {v(a,0)} = {s/(1+s/6283)}\n* @block E1 math_derivative ff=1000\nR1 o 0 1\n.end\n', 'math_derivative', /differs/],
    ['lap\nV1 a 0 1\nE1 o 0 LAPLACE {v(a)} = {(1)/(s+2)}\n* @block E1 math_transfer_function num=1 den=1,3\nR1 o 0 1\n.end\n', 'math_transfer_function', /differs/],
    ['lap\nV1 a 0 1\nE1 o 0 LAPLACE {v(a)} = {1/s}\n* @block E1 math_gain gainK=1\nR1 o 0 1\n.end\n', 'math_integrator', /not an Integrator/],
  ];
  for (const [text, type, re] of cases) {
    const r = parseNetlistText(text, {registry: reg});
    assert.ok(r.ok, `${text}: ${JSON.stringify(r.diagnostics)}`);
    const d = r.diagnostics.find((x) => x.code === 'block-mismatch');
    assert.ok(d && re.test(d.message), `${text}: ${JSON.stringify(r.diagnostics)}`);
    assert.equal(r.state.components.find((c) => c.id === 'E1').type, type);
  }
});

/* ---------------- Transfer Function name (presentation only) ---------------- */
const TF_NAME_CASES = [['G_1', 'G_1'], ['H', 'H'], ['F', 'F'], ['C', 'C'], ['G_1(s)', 'G_1'], ['H (s)', 'H'], ['ABCDEFGHIJKL', 'ABCDEFGHIJKL'], ['A9_z', 'A9_z']];
const TF_NAME_INVALID = ['', '   ', '(s)', '1G', '_G', 'G 1', 'G-1', 'ABCDEFGHIJKLM', 'G(s)(s)', 'G(S)', 'G(s'];

test('Transfer Function name: default G; valid names kept; a trailing (s) removed; invalid names refused', () => {
  const tf = getDescriptor('math_transfer_function');
  assert.equal(tf.parameterSchema.name.default, TRANSFER_NAME_DEFAULT);
  assert.equal(TRANSFER_NAME_DEFAULT, 'G');
  assert.equal(transferNameOf(undefined), 'G');
  for (const [typed, kept] of TF_NAME_CASES) assert.equal(transferNameOf(typed), kept, typed);
  for (const bad of TF_NAME_INVALID) assert.equal(transferNameOf(bad), null, JSON.stringify(bad));
  // Inspector rules: the refusal is a translated key; a suffixed name is accepted, then stored without it (derive)
  for (const bad of ['', '2G', 'G 1', 'ABCDEFGHIJKLM']) {
    assert.equal(checkBlockParams('math_transfer_function', {name: bad, num: '1', den: '1 1'}).key, 'block.err.name', bad);
    assert.equal(validateParams('math_transfer_function', {name: bad, num: '1', den: '1 1'}).ok, false, bad);
  }
  assert.equal(checkBlockParams('math_transfer_function', {name: 'G_1(s)', num: '1', den: '1 1'}), null);
  assert.equal(validateParams('math_transfer_function', {name: 'G_1(s)', num: '1', den: '1 1'}).ok, true);
  assert.deepEqual(tf.derive({name: 'G_1(s)', num: '1', den: '1 1'}, 'name'), {set: {name: 'G_1'}});
  assert.deepEqual(tf.derive({name: 'H', num: '1', den: '1 1'}, 'name'), {});
  assert.deepEqual(tf.derive({name: 'G_1(s)', num: '1', den: '1 1'}, 'num'), {});
});

test('Transfer Function name through the commands: setParam keeps the name without (s); invalid names throw', () => {
  const doc = createDocument({domain: 'analog', registry: reg}), cs = createCommandStack(doc);
  const tf = cs.addComponent({type: 'math_transfer_function', position: {x: 0, y: 0}, params: {num: '3', den: '1 1'}});
  assert.equal(doc.getComponent(tf).params.name, 'G');   // default filled in
  cs.setParam(tf, 'name', 'H(s)');
  assert.equal(doc.getComponent(tf).params.name, 'H');
  cs.setParam(tf, 'name', 'G_1');
  assert.equal(doc.getComponent(tf).params.name, 'G_1');
  assert.throws(() => cs.setParam(tf, 'name', '1x'));
  assert.throws(() => cs.setParam(tf, 'name', ''));
  assert.equal(doc.getComponent(tf).params.name, 'G_1');
});

test('Transfer Function name: symbol draws <name>(s) in italic, size fits the 60 px body; H(s) unchanged', () => {
  assert.equal(blockGlyph('math_transfer_function', {name: 'G_1'}), 'G_1(s)');
  assert.equal(blockGlyph('math_transfer_function', {name: 'F(s)'}), 'F(s)');
  assert.equal(blockGlyph('math_transfer_function', {}), 'G(s)');
  assert.equal(blockGlyph('math_gain', {}), null);
  const sized = (glyph) => blockSymbol('transfer', {inputs: 1, glyph}).elements.find((e) => e.tag === 'text');
  assert.deepEqual(sized(null), {tag: 'text', text: 'H(s)', x: 30, y: 0, size: 12, italic: true});
  for (const g of ['G(s)', 'G_1(s)', 'ABCDEFGHIJKL(s)']) {
    const t = sized(g);
    assert.equal(t.text, g);
    assert.equal(t.italic, true);
    assert.ok(t.size >= 6 && t.size <= 12, `${g}: ${t.size}`);
    assert.ok(t.size * 0.6 * g.length <= 52 + 1e-9 || t.size === 6, `${g}: ${t.size}`);
  }
  assert.equal(sized('ABCDEFGHIJKL(s)').size, 6);
});

test('Transfer Function name is presentation only: card, netlist and simulation do not change', () => {
  const doc = createDocument({domain: 'analog', registry: reg}), cs = createCommandStack(doc);
  const v = cs.addComponent({type: 'vgnd', position: {x: 0, y: 0}, params: {dc: 2}});
  const tf = cs.addComponent({type: 'math_transfer_function', position: {x: 100, y: 0}, params: {num: '3', den: '1 1'}});
  const r = cs.addComponent({type: 'resistor', position: {x: 200, y: 0}}), g = cs.addComponent({type: 'ground', position: {x: 300, y: 50}});
  cs.addWire({from: P(v, 'p'), to: P(tf, 'in1')});
  cs.addWire({from: P(tf, 'out'), to: P(r, 'a')});
  cs.addWire({from: P(r, 'b'), to: P(g, 'gnd')});
  const card0 = cardOf(doc, tf), plain0 = buildNetlist(doc).text, layout0 = buildNetlist(doc, {layout: true}).text;
  const out = card0.split(' ')[1].toLowerCase();
  const v0 = runCircuitAnalysis({kind: 'op', netlist: plain0}).result.nodeVoltages[out];
  cs.setParam(tf, 'name', 'G_1(s)');
  assert.equal(cardOf(doc, tf), card0);
  assert.equal(buildNetlist(doc).text, plain0);
  assert.equal(runCircuitAnalysis({kind: 'op', netlist: buildNetlist(doc).text}).result.nodeVoltages[out], v0);
  // only the @block comment differs: it now carries name=G_1 (the default is not written)
  const layout1 = buildNetlist(doc, {layout: true}).text;
  assert.equal(layout1.replace(/name=G_1 /, ''), layout0);
  assert.match(layout1, /^\* @block \S+ math_transfer_function name=G_1 num=3 den=1,1$/m);
});

test('Transfer Function name in the text: default not written; G_1 round trip is idempotent and keeps the card', () => {
  const head = ['lap', 'V1 a 0 DC 1 AC 1', 'R1 a 0 1k', 'E3 o3 0 LAPLACE {v(a)} = {(2)/(s^2+3*s+2)}'];
  const tail = ['R4 o3 0 1k', '.end', ''];
  const plain = [...head, '* @block E3 math_transfer_function num=2 den=1,3,2', ...tail].join('\n');
  const named = [...head, '* @block E3 math_transfer_function name=G_1 num=2 den=1,3,2', ...tail].join('\n');
  const explicitDefault = [...head, '* @block E3 math_transfer_function name=G num=2 den=1,3,2', ...tail].join('\n');
  const a = importText(plain), b = importText(named), c = importText(explicitDefault);
  assert.equal(a.doc.getComponent('E3').params.name, 'G');
  assert.equal(b.doc.getComponent('E3').params.name, 'G_1');
  assert.deepEqual(b.diagnostics.filter((d) => d.severity !== 'info'), []);
  assert.equal(buildNetlist(a.doc, {layout: true}).text, buildNetlist(c.doc, {layout: true}).text);   // G is not written
  const t1 = buildNetlist(b.doc, {layout: true}).text;
  assert.match(t1, /^\* @block E3 math_transfer_function name=G_1 num=2 den=1,3,2$/m);
  assert.equal(buildNetlist(b.doc).text, buildNetlist(a.doc).text);   // the card: same H(s), same netlist without layout
  const again = importText(t1);
  assert.deepEqual(again.diagnostics.filter((d) => d.severity !== 'info'), []);
  assert.equal(again.doc.getComponent('E3').params.name, 'G_1');
  assert.equal(buildNetlist(again.doc, {layout: true}).text, t1);
});

test('Transfer Function name: a LAPLACE card without @block gets the default name', () => {
  const r = parseNetlistText(['lap', 'V1 a 0 1', 'E1 o 0 LAPLACE {v(a)} = {2/(s+4)}', 'R1 o 0 1', '.end', ''].join('\n'), {registry: reg});
  assert.ok(r.ok, JSON.stringify(r.diagnostics));
  const c = r.state.components.find((x) => x.id === 'E1');
  assert.equal(c.type, 'math_transfer_function');
  assert.equal(c.params.name, 'G');
});

test('Transfer Function name: locales in pt-BR, en and es (block.err.name, param.name) with the same keys', () => {
  const L = JSON.parse(readFileSync(new URL('../experiments/circuit-editor/locales.json', import.meta.url), 'utf8'));
  for (const lang of ['pt-BR', 'en', 'es']) {
    assert.equal(typeof L[lang]['block.err.name'], 'string', lang);
    assert.equal(typeof L[lang]['param.name'], 'string', lang);
  }
  assert.deepEqual(Object.keys(L['pt-BR']).sort(), Object.keys(L.en).sort());
  assert.deepEqual(Object.keys(L.es).sort(), Object.keys(L.en).sort());
});

/* ---------------- Integrator: initial output y0 ---------------- */
const Y0_TEXT = (y0line, block) => ['lap', 'V1 a 0 SIN(0 1 1k 0 0 0)', 'R1 a 0 1k', 'E1 o 0 LAPLACE {v(a)} = {1/s}', 'R2 o 0 1k',
  ...(y0line ? [y0line] : []), '.tran 10u 3m UIC', block, '.end', ''].join('\n');

test('Integrator y0: Inspector rule, `.ic` on the state node, `* @block` only when y0 ≠ 0, value label, locales', () => {
  assert.equal(checkBlockParams('math_integrator', {y0: 0.5}), null);
  assert.equal(checkBlockParams('math_integrator', {y0: '-2m'}), null);
  assert.equal(checkBlockParams('math_integrator', {y0: 'abc'}).key, 'block.err.y0');
  assert.equal(validateParams('math_integrator', {y0: 2e9}).ok, false);
  assert.equal(validateParams('math_integrator', {}).ok, true);
  // for 1/s the realization output is exactly the state (ω0 = 1, C = [1]): x1 = y0
  assert.deepEqual(blockExtraLines('math_integrator', 'E7', {y0: -0.25}), ['.ic V(__eevl_lap_e7_x1)=-0.25']);
  assert.deepEqual(blockExtraLines('math_integrator', 'E7', {y0: 0}), []);
  assert.deepEqual(blockExtraLines('math_integrator', 'E7', {}), []);
  assert.deepEqual(blockExtraLines('math_derivative', 'E7', {ff: 1e3}), []);
  assert.equal(blockValueText({type: 'math_integrator', params: {y0: 0.5}}, String), 'y0=0.5V');
  assert.equal(blockValueText({type: 'math_integrator', params: {y0: 0}}, String), '');
  const L = JSON.parse(readFileSync(new URL('../experiments/circuit-editor/locales.json', import.meta.url), 'utf8'));
  for (const lang of ['pt-BR', 'en', 'es']) for (const k of ['param.y0', 'block.err.y0']) assert.equal(typeof L[lang][k], 'string', `${lang} ${k}`);
  assert.match(L.en['param.y0'], /\bV\b/);
});

test('Integrator y0: text -> diagram -> text idempotent; y0 = 0 keeps the old netlist byte for byte; mismatch reported', () => {
  const {doc, diagnostics} = importText(Y0_TEXT('.ic V(__eevl_lap_e1_x1)=0.5', '* @block E1 math_integrator y0=0.5'));
  assert.deepEqual(diagnostics.filter((d) => d.severity !== 'info'), []);
  assert.deepEqual(doc.getComponent('E1').params, {y0: 0.5});
  assert.equal(doc.state.meta.analysis.directives, undefined);   // the block's own .ic is absorbed, not kept twice
  const t1 = buildNetlist(doc, {layout: true}).text;
  assert.equal(t1.match(/^\.ic /gm).length, 1);
  assert.match(t1, /^\.ic V\(__eevl_lap_e1_x1\)=0\.5$/m);
  assert.match(t1, /^\* @block E1 math_integrator y0=0\.5$/m);
  assert.equal(buildNetlist(importText(t1).doc, {layout: true}).text, t1);
  // y0 = 0 (and documents written before y0 existed): no .ic and a bare @block, exactly as before
  const old = importText(Y0_TEXT(null, '* @block E1 math_integrator'));
  assert.deepEqual(old.doc.getComponent('E1').params, {y0: 0});
  const t0 = buildNetlist(old.doc, {layout: true}).text;
  assert.doesNotMatch(t0, /^\.ic /m);
  assert.match(t0, /^\* @block E1 math_integrator$/m);
  // @block says y0 but the .ic line is missing: the text simulates with no initial state -> y0 = 0 with a warning
  const miss = importText(Y0_TEXT(null, '* @block E1 math_integrator y0=0.5'));
  assert.ok(miss.diagnostics.some((d) => d.code === 'block-mismatch' && /y0/.test(d.message)));
  assert.deepEqual(miss.doc.getComponent('E1').params, {y0: 0});
  // a non-zero hand-written .ic on the state node IS the block's y0 (with or without y0 in @block, and without @block at all)
  const hand = importText(Y0_TEXT('.ic V(__eevl_lap_e1_x1)=0.5', '* @block E1 math_integrator'));
  assert.deepEqual(hand.doc.getComponent('E1').params, {y0: 0.5});
  assert.equal(hand.doc.state.meta.analysis.directives, undefined);
  const th = buildNetlist(hand.doc, {layout: true}).text;
  assert.match(th, /^\.ic V\(__eevl_lap_e1_x1\)=0\.5$/m);
  assert.match(th, /^\* @block E1 math_integrator y0=0\.5$/m);
  assert.equal(buildNetlist(importText(th).doc, {layout: true}).text, th);   // idempotent from the second pass on
  const bare = importText(Y0_TEXT('.ic V(__eevl_lap_e1_x1)=500m', null).replace('\n\n', '\n'));
  assert.deepEqual(bare.doc.getComponent('E1').params, {y0: 0.5});
  // the text wins over a different y0 in @block (warning)
  const win = importText(Y0_TEXT('.ic V(__eevl_lap_e1_x1)=0.5', '* @block E1 math_integrator y0=0.25'));
  assert.deepEqual(win.doc.getComponent('E1').params, {y0: 0.5});
  assert.ok(win.diagnostics.some((d) => d.code === 'block-mismatch' && /text wins/.test(d.message)));
  // only that entry is adopted: other nodes of the same .ic line stay a directive
  const multi = importText(Y0_TEXT('.ic V(o)=0.1 V(__eevl_lap_e1_x1)=0.5', '* @block E1 math_integrator'));
  assert.deepEqual(multi.doc.getComponent('E1').params, {y0: 0.5});
  assert.deepEqual(multi.doc.state.meta.analysis.directives, ['.ic V(o)=0.1']);
  // y0 = 0 is not adopted: the .ic ...=0 stays a directive (it also holds the t = 0 operating point of the open-loop integrator)
  const zero = importText(Y0_TEXT('.ic V(__eevl_lap_e1_x1)=0', '* @block E1 math_integrator'));
  assert.deepEqual(zero.doc.getComponent('E1').params, {y0: 0});
  assert.deepEqual(zero.doc.state.meta.analysis.directives, ['.ic V(__eevl_lap_e1_x1)=0']);
});

test('Integrator y0 drawn with commands: y(t) = y0 + ∫u with and without UIC (EEVL transient against the closed form)', () => {
  const doc = createDocument({domain: 'analog', registry: reg}), cs = createCommandStack(doc);
  const v = cs.addComponent({type: 'vgnd', position: {x: 0, y: 0}, params: {dc: 2}});
  const it = cs.addComponent({type: 'math_integrator', position: {x: 100, y: 0}, params: {y0: -0.75}});
  const r = cs.addComponent({type: 'resistor', position: {x: 200, y: 0}}), g = cs.addComponent({type: 'ground', position: {x: 300, y: 50}});
  cs.addWire({from: P(v, 'p'), to: P(it, 'in1')});
  cs.addWire({from: P(it, 'out'), to: P(r, 'a')});
  cs.addWire({from: P(r, 'b'), to: P(g, 'gnd')});
  const text = buildNetlist(doc).text, out = cardOf(doc, it).split(' ')[1].toLowerCase();
  assert.match(text, new RegExp(`^\\.ic V\\(__eevl_lap_${it.toLowerCase()}_x1\\)=-0\\.75$`, 'm'));
  for (const tran of ['.tran 0.1m 1m UIC', '.tran 0.1m 1m']) {
    const res = runCircuitAnalysis({kind: 'tran', netlist: text.replace(/\.end\n$/, `${tran}\n.end\n`)}).result;
    assert.equal(res.initial, /UIC/.test(tran) ? 'uic' : 'dc-op');
    res.time.forEach((t, i) => assert.ok(Math.abs(res.nodeVoltages[out][i] - (-0.75 + 2 * t)) < 1e-12, `${tran} t=${t}`));
  }
  // the operating point itself is still undefined in open loop (y0 is a transient initial condition, not a DC value)
  assert.throws(() => runCircuitAnalysis({kind: 'op', netlist: text}), (e) => e.code === 'LAPLACE_DC_SINGULAR');
  cs.setParam(it, 'y0', 0);
  assert.doesNotMatch(buildNetlist(doc).text, /^\.ic /m);
});

test('Fast Sim equivalent of y0: the `integrator` block with x0 = y0 (sine input, same closed form)', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'eevl-lapy0-'));
  let seq = 0;
  const loader = (code) => { const f = join(dir, `m${seq++}.mjs`); writeFileSync(f, code); return import(pathToFileURL(f).href); };
  try {
    const y0 = 0.3, w = 2 * Math.PI * 1e3, ref = (t) => y0 + (1 - Math.cos(w * t)) / w;
    const C = (id, type, ports, params = {}) => ({id, type, ports, params});
    const fs = await runModel({format: 'eevl-fastsim-model', version: 1, name: 't', netlist: {components: [
      C('S', 'sine', {y: 'u'}, {amp: 1, f: 1e3}), C('I', 'integrator', {u: 'u', y: 'z'}, {x0: y0}), C('Q', 'probe', {u: 'z'}, {name: 'z'})]},
    simulation: {tStop: 3e-3, dt: 1e-6, decimation: 1}}, {}, {loader});
    const sp = runCircuitAnalysis({kind: 'tran', netlist: `t\nV1 a 0 SIN(0 1 1k)\nR1 a 0 1k\n${blockCard('math_integrator', 'E2', ['q', 'a'], {y0})}\n${blockExtraLines('math_integrator', 'E2', {y0}).join('\n')}\nR3 q 0 1k\n.tran 1u 3m UIC\n.end\n`, options: {reltol: 1e-6}}).result;
    const at = (t, y, x) => { let i = t.findIndex((v) => v >= x); if (i <= 0) return y[Math.max(i, 0)]; const f = (x - t[i - 1]) / (t[i] - t[i - 1]); return y[i - 1] + f * (y[i] - y[i - 1]); };
    let eF = 0, eS = 0;
    for (const x of [0, 2e-4, 5e-4, 1e-3, 2e-3, 2.9e-3]) { eF = Math.max(eF, Math.abs(at(fs.t, fs.signals.z, x) - ref(x))); eS = Math.max(eS, Math.abs(at(sp.time, sp.nodeVoltages.q, x) - ref(x))); }
    assert.ok(eF < 1e-6 && eS < 1e-6, `Fast Sim ${eF}, Spice ${eS}`);
  } finally { rmSync(dir, {recursive: true, force: true}); }
});
