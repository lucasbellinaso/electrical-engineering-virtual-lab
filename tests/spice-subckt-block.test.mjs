// "Subcircuito SPICE" block of EEVL Spice (assets/js/editor/domains/analog-subckt-block.js): pins and sides, the X card + `.include`,
// the text -> diagram -> text round trip (the instance stays ONE block, not flattened), the fallback to an ordinary expanded
// instance, and the simulation of a divider subcircuit taken from a library file against the hand calculation.
import test from 'node:test';
import assert from 'node:assert/strict';
import {createRegistry, createDocument, fromJSON, FORMAT} from '../assets/js/editor/document.js';
import {createCommandStack} from '../assets/js/editor/commands.js';
import {analogDomain, buildNetlist} from '../assets/js/editor/domains/analog.js';
import {parseNetlistText} from '../assets/js/editor/domains/analog-sync.js';
import {parsePins, pinsText, defaultPins, normalizeSparams, subcktBlockPortsOf, subcktBlockLines, checkSubcktBlockParams, matchSubcktBlockInstance}
  from '../assets/js/editor/domains/analog-subckt-block.js';
import {runCircuitAnalysis} from '../assets/js/circuits/analysis-core.js';

const reg = createRegistry([analogDomain]);
const P = (componentId, portId) => ({componentId, portId});
const docOf = (state) => fromJSON({format: FORMAT, ...state}, reg);
const LIB = '.subckt divider in out gnd params: k=0.5\nR1 in out {1k*(1-k)}\nR2 out gnd {1k*k}\n.ends divider\n';

test('pins: parsing, errors, default sides, ports on the 10 px grid in pin order', () => {
  assert.deepEqual(parsePins('in:l,out:r,gnd:b').pins, [{name: 'in', side: 'l'}, {name: 'out', side: 'r'}, {name: 'gnd', side: 'b'}]);
  assert.deepEqual(parsePins('a b:r').pins, [{name: 'a', side: 'l'}, {name: 'b', side: 'r'}]);
  for (const bad of ['', 'a:x', 'a:l,a:r', 'a:b,b:b', 'a b!:l']) assert.ok(parsePins(bad).error, bad);
  assert.equal(pinsText(defaultPins(['IN+', 'OUT', 'GND', 'VCC'])), 'IN+:l,OUT:r,GND:b,VCC:l');
  assert.equal(pinsText(defaultPins(['gnd', 'vss'])), 'gnd:b,vss:l');   // one bottom pin only
  const ports = subcktBlockPortsOf({pins: 'in:l,out:r,gnd:b,en:l'});
  assert.deepEqual(ports.map((p) => [p.id, p.label, p.side]), [['p1', 'in', 'l'], ['p2', 'out', 'r'], ['p3', 'gnd', 'b'], ['p4', 'en', 'l']]);
  for (const p of ports) assert.ok(p.offset.x % 10 === 0 && p.offset.y % 10 === 0, JSON.stringify(p));
  assert.equal(normalizeSparams(' k=0.3   m=2 '), 'k=0.3 m=2');
  assert.equal(normalizeSparams('k'), null);
  assert.equal(checkSubcktBlockParams({subckt: 'bad name', pins: 'a:l'})?.param, 'subckt');
  assert.equal(checkSubcktBlockParams({subckt: 'D1', pins: 'a:l', libraryFile: 'x"y'})?.param, 'libraryFile');
  assert.equal(checkSubcktBlockParams({subckt: 'D1', pins: 'a:l', sparams: 'k'})?.param, 'sparams');
  assert.equal(checkSubcktBlockParams({subckt: 'divider', pins: 'in:l,out:r', sparams: 'k=0.3'}), null);
});

test('netlist card: X card with the pin nodes, the subcircuit and its parameters; `.include` of the library file', () => {
  const params = {subckt: 'divider', pins: 'in:l,out:r,gnd:b', libraryFile: 'parts.lib', sparams: 'k=0.25'};
  assert.deepEqual(subcktBlockLines('X1', ['a', 'b', '0'], params), ['X1 a b 0 divider k=0.25', '.include "parts.lib"']);
  assert.deepEqual(subcktBlockLines('X1', ['a', 'b', '0'], {subckt: 'divider', pins: 'in:l,out:r,gnd:b'}), ['X1 a b 0 divider']);
  assert.throws(() => subcktBlockLines('X1', ['a', 'b'], params), TypeError);
  assert.deepEqual(matchSubcktBlockInstance(params, ['X1', 'a', 'b', '0', 'divider', 'k=0.1']).nodes, ['a', 'b', '0']);
  assert.ok(matchSubcktBlockInstance(params, ['X1', 'a', 'b', 'other']).reason);
  assert.ok(matchSubcktBlockInstance(params, ['X1', 'a', 'b', '0', 'zzz']).reason);
});

test('round trip: the block is written with `* @block` and read back as ONE component (not flattened), identical text', () => {
  const doc = createDocument({domain: 'analog', registry: reg}), cs = createCommandStack(doc);
  const params = {subckt: 'divider', pins: 'in:l,out:r,gnd:b', libraryFile: 'parts.lib', sparams: 'k=0.25'};
  const x = cs.addComponent({type: 'spice_subckt', position: {x: 300, y: 200}, params});
  const v = cs.addComponent({type: 'vsource', position: {x: 100, y: 200}, params: {dc: 10}});
  const g = cs.addComponent({type: 'ground', position: {x: 200, y: 500}});
  cs.addWire({from: P(v, 'plus'), to: P(x, 'p1')}); cs.addWire({from: P(v, 'minus'), to: P(g, 'gnd')}); cs.addWire({from: P(x, 'p3'), to: P(g, 'gnd')});
  const t1 = buildNetlist(doc, {layout: true}).text;
  assert.match(t1, /^X1 \S+ \S+ 0 divider k=0\.25$/m);
  assert.match(t1, /^\.include "parts\.lib"$/m);
  assert.match(t1, /^\* @block X1 spice_subckt subckt=divider pins=in:l,out:r,gnd:b libraryFile=parts\.lib sparams=k%3D0\.25$/m);
  const r = parseNetlistText(t1, {registry: reg, files: {'parts.lib': LIB}});
  assert.ok(r.ok, JSON.stringify(r.diagnostics));
  const blocks = r.state.components.filter((c) => c.type === 'spice_subckt');
  assert.equal(blocks.length, 1);
  assert.equal(r.state.components.some((c) => c.type === 'resistor'), false, 'the subcircuit is not flattened');
  assert.deepEqual({...blocks[0].params}, {subckt: 'divider', pins: 'in:l,out:r,gnd:b', libraryFile: 'parts.lib', sparams: 'k=0.25', definition: '', origin: ''});
  assert.equal(buildNetlist(docOf(r.state), {layout: true}).text, t1);
});

test('without `* @block` (or when the card disagrees with it) the instance is an ordinary expanded subcircuit', () => {
  const text = ['t', '.include "parts.lib"', 'V1 in 0 DC 10', 'X1 in out 0 divider k=0.25', 'RL out 0 1meg', '.op', '.end', ''].join('\n');
  const r = parseNetlistText(text, {registry: reg, files: {'parts.lib': LIB}});
  assert.ok(r.ok, JSON.stringify(r.diagnostics));
  assert.equal(r.state.components.some((c) => c.type === 'spice_subckt'), false);
  assert.ok(r.state.components.filter((c) => c.type === 'resistor').length >= 3, 'expanded into the resistors of the subcircuit');
  const bad = parseNetlistText(text.replace('X1 in out 0', 'X1 in out 0 0').replace('.op', '* @block X1 spice_subckt subckt=divider pins=in:l,out:r,gnd:b\n.op'), {registry: reg, files: {'parts.lib': LIB}});
  assert.ok(bad.diagnostics.some((d) => d.code === 'block-mismatch'), JSON.stringify(bad.diagnostics));
});

test('simulation: a divider subcircuit from a library file gives Vin·k at the output', () => {
  const doc = createDocument({domain: 'analog', registry: reg}), cs = createCommandStack(doc);
  const x = cs.addComponent({type: 'spice_subckt', position: {x: 300, y: 200}, params: {subckt: 'divider', pins: 'in:l,out:r,gnd:b', libraryFile: 'parts.lib', sparams: 'k=0.25'}});
  const v = cs.addComponent({type: 'vsource', position: {x: 100, y: 200}, params: {dc: 10}});
  const rl = cs.addComponent({type: 'resistor', position: {x: 600, y: 200}, params: {value: 1e9}});
  const g = cs.addComponent({type: 'ground', position: {x: 200, y: 500}});
  cs.addWire({from: P(v, 'plus'), to: P(x, 'p1')}); cs.addWire({from: P(v, 'minus'), to: P(g, 'gnd')}); cs.addWire({from: P(x, 'p3'), to: P(g, 'gnd')});
  cs.addWire({from: P(x, 'p2'), to: P(rl, 'a')}); cs.addWire({from: P(rl, 'b'), to: P(g, 'gnd')});
  const net = buildNetlist(doc, {analysis: {kind: 'op'}}).text;
  const out = /^X1 (\S+) (\S+) /m.exec(net)[2];
  const r = runCircuitAnalysis({kind: 'op', netlist: net, files: {'parts.lib': LIB}});
  assert.ok(r.result, r.error?.message);
  const v1 = r.result.nodeVoltages[out.toLowerCase()];
  assert.ok(Math.abs(v1 - 2.5) < 1e-3, `V(out)=${v1}`);
});

test('folder dialog: insertSubcircuitBlockText writes the include, the X card and the @block line; the text reads back as one block', async () => {
  const {insertSubcircuitBlockText, scanSubcircuits} = await import('../experiments/circuit-editor/folder-core.js');
  const sub = scanSubcircuits(LIB)[0];
  const {text, instance} = insertSubcircuitBlockText('t\nV1 a 0 DC 1\n.end\n', sub, 'lib/parts.lib');
  assert.equal(instance, 'X1');
  assert.match(text, /^\.include "parts\.lib"$/m);
  assert.match(text, /^X1 N001 N002 N003 divider$/m);
  assert.match(text, /^\* @block X1 spice_subckt subckt=divider pins=in:l,out:r,gnd:b libraryFile=parts\.lib$/m);
  const r = parseNetlistText(text, {registry: reg, files: {'parts.lib': LIB}, keepNodeNames: true});
  assert.ok(r.ok, JSON.stringify(r.diagnostics));
  assert.equal(r.state.components.filter((c) => c.type === 'spice_subckt').length, 1);
  assert.equal(insertSubcircuitBlockText(text, sub, 'parts.lib').instance, 'X2');
  assert.equal((insertSubcircuitBlockText(text, sub, 'parts.lib').text.match(/\.include/g) ?? []).length, 1, 'the include is written once');
});
