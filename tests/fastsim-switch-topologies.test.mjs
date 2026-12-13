// Switch contacts: normally open, normally closed and changeover (common p, NO output n, NC output q).
import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync, rmSync, writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {pathToFileURL} from 'node:url';
import {FASTSIM_CATEGORIES, fastsimDomain} from '../assets/js/editor/domains/fastsim.js';
import {runModel} from '../assets/js/fastsim/runner.js';

const dir = mkdtempSync(join(tmpdir(), 'eevl-fssw-'));
let seq = 0;
const loader = (code) => { const file = join(dir, `m${seq++}.mjs`); writeFileSync(file, code); return import(pathToFileURL(file).href); };
test.after(() => rmSync(dir, {recursive: true, force: true}));
const C = (id, type, ports, params = {}) => ({id, type, ports, params});
const run = (components, sim = {}) => runModel({format: 'eevl-fastsim-model', version: 1, netlist: {components}, simulation: {tStop: 4e-3, dt: 1e-5, decimation: 1, ...sim}}, {}, {loader});
const R = {Ron: '1e-3', Roff: '1e9'};
/** 10 V through the switch into 10 ohm; the command is a 1 kHz pulse, 50 % duty. */
const source = [C('V', 'vdc', {p: 'a', n: '0'}, {V: '10'}), C('K', 'pulse', {y: 'g'}, {timing: 'freq', v1: '0', v2: '1', td: '0', f: '1000', duty: '0.5'})];
const load = (node, k) => [C(`R${k}`, 'resistor', {p: node, n: '0'}, {R: '10'}), C(`M${k}`, 'voltmeter', {p: node, n: '0', v: `v${k}`}), C(`P${k}`, 'probe', {u: `v${k}`}, {name: `v${k}`})];
const at = (res, name, t) => res.signals[name][res.t.findIndex((x) => x >= t - 1e-9)];
const on = (v, m) => assert.ok(Math.abs(v - 10) < 0.01, `${m}: ${v}`), off = (v, m) => assert.ok(Math.abs(v) < 0.01, `${m}: ${v}`);

test('one switch in the palette; the other contacts are its topologies', () => {
  const types = FASTSIM_CATEGORIES.flatMap((c) => c.types);
  assert.ok(types.includes('switch') && !types.includes('switch_nc') && !types.includes('switch_spdt'));
  assert.deepEqual(fastsimDomain.types.switch.variants.options.map((o) => o.type), ['switch', 'switch_nc', 'switch_spdt']);
});

test('normally closed is the opposite of normally open; the changeover feeds one output at a time', async () => {
  for (const switchingEvents of [false, true]) {
    const res = await run([...source,
      C('A', 'switch', {p: 'a', n: 'x', g: 'g'}, R), ...load('x', 'x'),
      C('B', 'switch_nc', {p: 'a', n: 'y', g: 'g'}, R), ...load('y', 'y'),
      C('S', 'switch_spdt', {p: 'a', n: 'no', q: 'nc', g: 'g'}, R), ...load('no', 'no'), ...load('nc', 'nc'),
    ], {switchingEvents});
    for (const t of [1.25e-3, 2.25e-3]) { on(at(res, 'vx', t), 'NO closed'); off(at(res, 'vy', t), 'NC open'); on(at(res, 'vno', t), 'spdt NO'); off(at(res, 'vnc', t), 'spdt NC open'); }
    for (const t of [1.75e-3, 2.75e-3]) { off(at(res, 'vx', t), 'NO open'); on(at(res, 'vy', t), 'NC closed'); off(at(res, 'vno', t), 'spdt NO open'); on(at(res, 'vnc', t), 'spdt NC'); }
  }
});

test('tdOn > tdOff: both contacts of the changeover stay open for the difference on each transition', async () => {
  const res = await run([...source, C('S', 'switch_spdt', {p: 'a', n: 'no', q: 'nc', g: 'g'}, {...R, tdOn: '1e-4', tdOff: '0'}), ...load('no', 'no'), ...load('nc', 'nc')]);
  for (const t of [1.05e-3, 1.55e-3]) { off(at(res, 'vno', t), `dead time NO ${t}`); off(at(res, 'vnc', t), `dead time NC ${t}`); }
  on(at(res, 'vno', 1.3e-3), 'NO'); on(at(res, 'vnc', 1.8e-3), 'NC');
});

test('an output of the changeover may be left open, not both', async () => {
  const res = await run([...source, C('S', 'switch_spdt', {p: 'a', q: 'nc', g: 'g'}, R), ...load('nc', 'nc')]);
  off(at(res, 'vnc', 1.25e-3), 'open'); on(at(res, 'vnc', 1.75e-3), 'closed');
  await assert.rejects(async () => run([...source, C('S', 'switch_spdt', {p: 'a', g: 'g'}, R)]), /porta não conectada/);
});

test('command written beside the changeover (no pin)', async () => {
  const res = await run([...source, C('S', 'switch_spdt', {p: 'a', n: 'no', q: 'nc'}, {...R, symbolStyle: 'name', signal: 'g'}), ...load('no', 'no'), ...load('nc', 'nc')]);
  on(at(res, 'vno', 1.25e-3), 'NO'); off(at(res, 'vnc', 1.25e-3), 'NC'); on(at(res, 'vnc', 1.75e-3), 'NC closed');
});

test('poles: one command works all of them; a spare pole may stay open', async () => {
  for (const [type, t1, t2] of [['switch', 'on', 'off'], ['switch_nc', 'off', 'on']]) {
    const res = await run([...source, C('S', type, {p: 'a', n: 'x', p2: 'a', n2: 'y', p4: 'a', n4: 'z', g: 'g'}, {...R, poles: '4'}), ...load('x', 'x'), ...load('y', 'y'), ...load('z', 'z')]);
    const check = {on, off};
    for (const v of ['vx', 'vy', 'vz']) { check[t1](at(res, v, 1.25e-3), `${type} ${v} command 1`); check[t2](at(res, v, 1.75e-3), `${type} ${v} command 0`); }
  }
  await assert.rejects(async () => run([...source, C('S', 'switch', {g: 'g'}, {...R, poles: '3'})]), /porta não conectada/);
});

test('poles give the pins; changing the contacts keeps the wires by pin', async () => {
  const {createCommandStack} = await import('../assets/js/editor/commands.js');
  const {createDocument, createRegistry, descriptorPorts} = await import('../assets/js/editor/document.js');
  const registry = createRegistry([fastsimDomain]);
  const ids = (c) => descriptorPorts(registry.getType(c.type), c.params).map((p) => p.id);
  const stack = createCommandStack(createDocument({registry}));
  const sw = stack.addComponent({type: 'switch', position: {x: 0, y: 0}, params: {poles: '2'}});
  const id = typeof sw === 'string' ? sw : stack.state.components[0].id;
  assert.deepEqual(ids(stack.state.components[0]), ['p', 'n', 'g', 'p2', 'n2']);
  const r = stack.addComponent({type: 'resistor', position: {x: 120, y: 40}});
  const rid = typeof r === 'string' ? r : stack.state.components[1].id;
  stack.addWire({from: {componentId: id, portId: 'n2'}, to: {componentId: rid, portId: 'p'}});
  stack.convertComponentType(id, 'switch_nc');
  assert.equal(stack.state.wires[0].from.portId, 'n2');
  stack.convertComponentType(id, 'switch_spdt');   // one pole only: the wire of the second pole goes, it does not jump to the NC output
  assert.equal(stack.state.wires.length, 0);
});
