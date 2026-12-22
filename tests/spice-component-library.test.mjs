// Spice models inside `.evlib` libraries (docs/EVLIB.md, section 4; assets/js/circuits/component-library.js): reading and refusing a component,
// the copy that travels in the netlist, names, provenance, the two models of one component, and components made from the folder or the circuit.
import test from 'node:test';
import assert from 'node:assert/strict';
import {createRegistry, createDocument, fromJSON, FORMAT} from '../assets/js/editor/document.js';
import {createCommandStack} from '../assets/js/editor/commands.js';
import {analogDomain, buildNetlist} from '../assets/js/editor/domains/analog.js';
import {parseNetlistText} from '../assets/js/editor/domains/analog-sync.js';
import {runCircuitAnalysis} from '../assets/js/circuits/analysis-core.js';
import {readSpiceComponent, placeSpiceComponent, updateSpiceComponent, componentFromSubckt, componentFromCircuit, originOf} from '../assets/js/circuits/component-library.js';
import {newLibrary, putComponent, describeComponent, withTexts, renameComponent, printLibrary, parseLibrary} from '../assets/js/component-library/format.js';
import {readComponent} from '../assets/js/fastsim/component-library.js';

const reg = createRegistry([analogDomain]);
const comp = (name, body) => `model ${name}\n  \`\`\`spice\n${body.split('\n').map((l) => '  ' + l).join('\n')}\n  \`\`\`\nend`;
const DIV = comp('divisor', '* a comment\n.subckt anything in out gnd params: k=0.5\nR1 in out {1k*(1-k)}\nR2 out gnd\n+ {1k*k}\n.ends');
const FAST = 'model divisor\n  ports\n    p = electrical()\n    n = electrical()\n  end\n  netlist\n    R1 = resistor(p=p, n=n, R=2)\n  end\nend';
/** 10 V into a block with pins in, out, gnd; V(out) with a 1 GOhm load. */
function vout(params, edit = (t) => t) {
  const doc = createDocument({domain: 'analog', registry: reg}), cs = createCommandStack(doc), P = (componentId, portId) => ({componentId, portId});
  const x = cs.addComponent({type: 'spice_subckt', position: {x: 300, y: 200}, params}), v = cs.addComponent({type: 'vsource', position: {x: 100, y: 200}, params: {dc: 10}});
  const r = cs.addComponent({type: 'resistor', position: {x: 600, y: 200}, params: {value: 1e9}}), g = cs.addComponent({type: 'ground', position: {x: 200, y: 500}});
  for (const [a, b] of [[P(v, 'plus'), P(x, 'p1')], [P(v, 'minus'), P(g, 'gnd')], [P(x, 'p3'), P(g, 'gnd')], [P(x, 'p2'), P(r, 'a')], [P(r, 'b'), P(g, 'gnd')]]) cs.addWire({from: a, to: b});
  const text = edit(buildNetlist(doc, {layout: true}).text), back = parseNetlistText(text, {registry: reg});
  assert.ok(back.ok, JSON.stringify(back.diagnostics));
  const run = runCircuitAnalysis({kind: 'op', netlist: text});
  assert.ok(run.result, run.error?.message);
  return {v: run.result.nodeVoltages[/^X1 \S+ (\S+) /m.exec(text)[1].toLowerCase()], text, state: back.state};
}

test('a component is one .subckt, named after the model; anything of the circuit is refused', () => {
  const r = readSpiceComponent(DIV);
  assert.equal(r.ok, true, JSON.stringify(r.problems));
  assert.deepEqual([r.name, r.pins, r.sparams], ['divisor', 'in:l,out:r,gnd:b', 'k=0.5']);
  assert.match(r.definition, /^\.subckt divisor in out gnd params: k=0\.5\nR1 .*\nR2 out gnd \{1k\*k\}\n\.ends divisor$/);
  assert.equal(readSpiceComponent(DIV.replace('* a comment', '* @pins in:r,out:l,gnd:l')).pins, 'in:r,out:l,gnd:l');
  assert.equal(readSpiceComponent(DIV.replace('* a comment', '* @pins x:r,out:l,gnd:l')).pins, 'in:l,out:r,gnd:b', 'pins of another subcircuit are ignored');
  const kind = (body) => { const p = readSpiceComponent(comp('a', body)); assert.equal(p.ok, false, body); return p.problems[0].kind ?? 'message'; };
  for (const d of ['.include "x.lib"', '.lib "x"', '.tran 1u 1m', '.control', '.end', '.option reltol=1']) assert.equal(kind(`.subckt a p n\n${d}\nR1 p n 1\n.ends`), 'spiceDirective', d);
  assert.equal(kind('R1 p n 1'), 'oneSubckt');
  assert.equal(kind('.subckt a p n\nR1 p n 1\n.ends\n.subckt b p n\nR1 p n 1\n.ends'), 'oneSubckt');
  assert.equal(kind('.subckt a p n\nR1 p n 1'), 'oneSubckt');
  assert.equal(kind('.subckt a\nR1 1 0 1\n.ends'), 'subcktNoPins');
  assert.equal(kind(`.subckt a ${Array.from({length: 33}, (_, i) => 'n' + i).join(' ')}\nR1 n1 n2 1\n.ends`), 'subcktPins');
  assert.equal(kind('.subckt a p n\nX1 p n nothing\n.ends'), 'message', 'a subcircuit that is not inside');
  assert.equal(kind('.subckt a p n\nR1 p n {missing}\n.ends'), 'message');
  assert.equal(readSpiceComponent(FAST).problems[0].kind, 'noSpice');
  assert.equal(readSpiceComponent(DIV.replace(/\nend$/, '\n  ```spice\n  .subckt b p n\n  .ends\n  ```\nend')).problems[0].kind, 'manySpice');
});

test('the block carries its definition: netlist, simulation and the way back, with the provenance', () => {
  const origin = {library: 'user.minha', title: "Minha 'bib' \u00e7 =", version: '1.2.0', component: 'divisor', sha256: 'x'};
  const p = placeSpiceComponent(readSpiceComponent(DIV), {origin});
  const r = vout({...p, sparams: 'k=0.25'});
  assert.ok(Math.abs(r.v - 2.5) < 1e-3, `V(out)=${r.v}`);
  assert.doesNotMatch(r.text, /\.include/);
  assert.equal(r.text.match(/^\.subckt divisor /gm).length, 1);
  const back = r.state.components.filter((c) => c.type === 'spice_subckt');
  assert.equal(back.length, 1);
  assert.equal(back[0].params.definition, p.definition);
  assert.deepEqual(originOf(back[0].params), origin);
  assert.equal(buildNetlist(fromJSON({format: FORMAT, ...r.state}, reg), {layout: true}).text, r.text, 'identical text');
  const edited = vout({...p, sparams: 'k=0.25'}, (t) => t.replace('R2 out gnd {1k*k}', 'R2 out gnd {3k*k}'));   // the definition is edited in the netlist
  assert.ok(Math.abs(edited.v - 5) < 1e-3, `V(out)=${edited.v}`);
  assert.match(edited.state.components.find((c) => c.type === 'spice_subckt').params.definition, /3k\*k/);
  assert.equal(originOf({origin: '{bad'}), null);
});

test('documents saved before the definition existed still open', () => {
  const doc = createDocument({domain: 'analog', registry: reg}), cs = createCommandStack(doc);
  cs.addComponent({type: 'spice_subckt', position: {x: 0, y: 0}, params: {subckt: 'd', pins: 'a:l,b:r', libraryFile: 'p.lib'}});
  const old = JSON.parse(JSON.stringify(doc.toJSON())); for (const c of old.components) { delete c.params.definition; delete c.params.origin; }
  assert.equal(fromJSON(old, reg).state.components[0].params.definition, '');
});

test('placing: the same definition is reused; another one with the same name gets its own', () => {
  const r = readSpiceComponent(DIV), other = readSpiceComponent(DIV.replace('k=0.5', 'k=0.4'));
  const a = placeSpiceComponent(r), b = placeSpiceComponent(r, {blocks: [a]}), c = placeSpiceComponent(other, {blocks: [a, b]});
  assert.deepEqual([a.subckt, b.subckt, c.subckt], ['divisor', 'divisor', 'divisor_2']);
  assert.match(c.definition, /^\.subckt divisor_2 [\s\S]*\.ends divisor_2$/);
  assert.equal(placeSpiceComponent(other, {blocks: [a, c]}).subckt, 'divisor_2', 'the second copy of the renamed one');
  assert.equal(placeSpiceComponent(r, {taken: ['DIVISOR', 'divisor_2']}).subckt, 'divisor_3');
  assert.equal(placeSpiceComponent(r, {blocks: [{subckt: 'divisor', libraryFile: 'x.lib'}]}).subckt, 'divisor_2', 'a subcircuit of a folder file');
});

test('one component, two simulators: writing one model keeps the other', () => {
  const both = (lib) => { const c = lib.components[0]; return [c.simulators, readSpiceComponent(c.text).ok, readComponent(c.text).ok]; };
  let lib = putComponent(newLibrary('x'), DIV);
  assert.deepEqual(both(lib), [['spice'], true, false]);
  lib = putComponent(lib, FAST, {replace: true});
  assert.deepEqual(both(lib), [['fastsim', 'spice'], true, true]);
  lib = putComponent(lib, DIV.replace('k=0.5', 'k=0.7'), {replace: true});
  assert.deepEqual(both(lib), [['fastsim', 'spice'], true, true]);
  assert.equal(readSpiceComponent(lib.components[0].text).sparams, 'k=0.7');
  const again = parseLibrary(printLibrary(lib));
  assert.equal(again.ok, true, JSON.stringify(again.errors)); assert.deepEqual(again.library.components, lib.components);
  assert.equal(readSpiceComponent(renameComponent(lib, 'divisor', {name: 'novo', title: {en: 'New'}}).components[0].text).name, 'novo');
});

test('updating a copy: name in the circuit, sides and values stay; new pins come after; a pin that moved or left refuses', () => {
  const read = (t) => { const r = readSpiceComponent(t); assert.ok(r.ok, JSON.stringify(r.problems)); return r; }, origin = {library: 'user.x', component: 'divisor', version: '1.1.0', sha256: 'y'};
  const old = {...placeSpiceComponent(read(DIV), {taken: ['divisor']}), pins: 'in:r,out:l,gnd:b', sparams: 'k=0.25'};
  const next = read(comp('divisor', '.subckt d in out gnd en params: k=0.5 r=2k\nR1 in out {r*(1-k)}\nR2 out gnd {r*k}\nR3 en gnd 1meg\n.ends'));
  const {params} = updateSpiceComponent(old, next, origin);
  assert.equal(params.pins, 'in:r,out:l,gnd:b,en:l'); assert.equal(params.sparams, 'k=0.25 r=2k'); assert.deepEqual(originOf(params), origin);
  assert.match(params.definition, /^\.subckt divisor_2 in out gnd en[\s\S]*\.ends divisor_2$/);
  assert.ok(Math.abs(vout({...old, ...params, pins: 'in:l,out:r,gnd:b,en:l'}).v - 2.5) < 1e-3);
  for (const [ports, missing] of [['in out', ['gnd']], ['out in gnd', ['in', 'out']], ['in saida gnd', ['out']]]) assert.deepEqual(updateSpiceComponent(old, read(comp('divisor', `.subckt d ${ports}\nR1 ${ports.split(' ').slice(0, 2).join(' ')} 1\n.ends`)), origin), {missing});
});

const WORK = "SILVA, J. Um 'PLL' de exemplo. Revista X, 2020. DOI: 10.1234/ex.2020.1.";
test('the description of a component: any language, kept when a model is written again, no effect on which simulators it has', () => {
  const about = {'pt-BR': "Divisor d'\u00e1gua", en: 'Divider'}, words = (l) => l.components[0].description;
  for (const start of [DIV, FAST, DIV.replace('model divisor\n', "model divisor\n  title = text(en='D')\n")]) {
    let lib = putComponent(newLibrary('x'), start);
    const sims = lib.components[0].simulators, title = lib.components[0].title;
    lib = describeComponent(lib, 'divisor', {description: about, references: [` ${WORK}\t`, '', WORK]});
    assert.deepEqual(words(lib), about); assert.deepEqual(lib.components[0].references, [WORK], 'trimmed, once'); assert.equal(lib.version, '1.1.1');
    const again = parseLibrary(printLibrary(lib));
    assert.equal(again.ok, true, JSON.stringify(again.errors)); assert.deepEqual(again.library.components, lib.components);
    assert.deepEqual([again.library.components[0].simulators, again.library.components[0].title], [sims, title]);
    assert.deepEqual(words(putComponent(lib, start, {replace: true})), about, 'the same simulator writes it again');
    for (const next of [start, start === FAST ? DIV : FAST]) assert.deepEqual(putComponent(lib, next, {replace: true}).components[0].references, [WORK], 'the citation stays too');
    assert.deepEqual(putComponent(lib, withTexts(start, {references: ['Other']}), {replace: true}).components[0].references, ['Other']);
    assert.deepEqual(words(putComponent(lib, start === FAST ? DIV : FAST, {replace: true})), about, 'the other simulator adds its model');
    assert.deepEqual(words(putComponent(lib, withTexts(start, {description: {en: 'New'}}), {replace: true})), {en: 'New'}, 'a model with its own description');
    assert.equal(describeComponent(lib, 'divisor', {description: {}, references: []}).components[0].text, start, 'emptied: the block is as it was');
  }
});

test('a component made from a folder file takes what it uses, and only that', () => {
  const source = '* lib\n.param rx=5\n.func dbl(x) {2*x}\n.model DX D(IS=1e-14)\n.model UNUSED D(IS=1)\n.subckt inner a b\nD1 a b DX\nR9 a b {rx*100}\n.ends\n.subckt nope a b\nR1 a b 1\n.ends\n.subckt outer in out gnd k=0.5\nX1 in out inner\nR1 out gnd {dbl(k)}\n.ends outer\n';
  const text = componentFromSubckt({name: 'peca', title: {'pt-BR': 'Pe\u00e7a'}, source, subckt: 'OUTER', pins: 'in:l,out:l,gnd:b'}), r = readSpiceComponent(text);
  assert.equal(r.ok, true, JSON.stringify(r.problems)); assert.equal(r.pins, 'in:l,out:l,gnd:b');
  assert.match(r.definition, /\.subckt inner a b[\s\S]*\.model DX[\s\S]*\.ends/); assert.doesNotMatch(r.definition, /UNUSED|nope/);
  assert.equal(readSpiceComponent(componentFromSubckt({name: 'p2', source: source.replace(/\.model DX.*\n/, ''), subckt: 'outer', files: {'m.lib': '.model DX D(IS=1e-15)'}})).ok, true, 'a model of another file');
  assert.throws(() => componentFromSubckt({name: 'x', source, subckt: 'zzz'}), {kind: 'missingSubckt'});
  assert.throws(() => componentFromSubckt({name: 'x', source: '.subckt a p n\nX1 p n b\n.ends\n.subckt b p n\nX1 p n a\n.ends', subckt: 'a'}), {kind: 'cycle'});
});

test('a component made from the circuit: the labels are the pins and the analyses stay out', () => {
  const netlist = 'title\nR1 vin saida 3k\nR2 saida ref 1k\n.include "x.lib"\n.op\n.tran 1u 1m\n.meas tran m max v(saida)\n.end\n';
  const pins = [{node: 'vin', side: 'l'}, {node: 'saida', side: 'r'}, {node: 'ref', side: 'l'}];
  const r = readSpiceComponent(componentFromCircuit({name: 'div4', netlist, pins}));
  assert.equal(r.ok, true, JSON.stringify(r.problems)); assert.equal(r.pins, 'vin:l,saida:r,ref:l');
  assert.ok(Math.abs(vout(placeSpiceComponent(r)).v - 2.5) < 1e-3);
  assert.throws(() => componentFromCircuit({name: 'a', netlist, pins: []}), {kind: 'noLabels'});
  assert.throws(() => componentFromCircuit({name: 'a', netlist: 't\n.op\n.end\n', pins}), {kind: 'emptyCircuit'});
});
