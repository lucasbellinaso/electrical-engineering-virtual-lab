// Viscous friction topologies (bearing on the shaft / damper between two shafts) and the value carried between model levels of R, L and C.
import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync, rmSync, writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {pathToFileURL} from 'node:url';
import {FASTSIM_CATEGORIES, fastsimDomain} from '../assets/js/editor/domains/fastsim.js';
import {runModel} from '../assets/js/fastsim/runner.js';

const dir = mkdtempSync(join(tmpdir(), 'eevl-fsfl-'));
let seq = 0;
const loader = (code) => { const file = join(dir, `m${seq++}.mjs`); writeFileSync(file, code); return import(pathToFileURL(file).href); };
test.after(() => rmSync(dir, {recursive: true, force: true}));
const C = (id, type, ports, params = {}) => ({id, type, ports, params});
const run = (components, dt = 1e-3, tStop = 1) => runModel({format: 'eevl-fastsim-model', version: 1, netlist: {components}, simulation: {tStop, dt, decimation: 1, mechDecimation: 1}}, {}, {loader});
const near = (a, b, m) => assert.ok(Math.abs(a - b) < 5e-3 * Math.max(1e-3, Math.abs(b)), `${m}: ${a} != ${b}`);
const last = (res, name) => res.signals[name].at(-1);
const drive = [C('K', 'constant', {y: 'u'}, {value: '2'}), C('T', 'shaft_torque', {p: 'a', u: 'u'})];
const meter = (node) => [C('S', 'speed_meter', {p: node, w: 'w'}), C('P', 'probe', {u: 'w'}, {name: 'w'})];

test('the palette lists the bearing; the damper between two shafts is its other topology', () => {
  const cat = FASTSIM_CATEGORIES.find((c) => c.id === 'mechanical').types;
  assert.ok(cat.includes('bearing') && !cat.includes('friction'));
  assert.deepEqual(fastsimDomain.types.bearing.variants.options.map((o) => o.type), ['bearing', 'friction']);
});

test('bearing: the shaft goes through and the friction is to ground; either side may be left open', async () => {
  // J = 2 behind the bearing, B = 2, T = 2: w = 1 - e^-t
  for (const ports of [{p: 'a', n: 'b'}, {p: 'a'}]) {
    const res = await run([...drive, C('F', 'bearing', ports, {B: '2'}), C('J', 'inertia', {p: ports.n ?? 'a'}, {J: '2'}), ...meter(ports.n ?? 'a')]);
    near(last(res, 'w'), 1 - Math.exp(-1), `speed with ${Object.keys(ports)}`);
  }
});

test('friction keeps its meaning: between two shafts, open side grounded', async () => {
  const res = await run([...drive, C('F', 'friction', {p: 'a'}, {B: '2'}), C('J', 'inertia', {p: 'a'}, {J: '2'}), ...meter('a')]);
  near(last(res, 'w'), 1 - Math.exp(-1), 'speed');
});

const levelOf = (type, id) => fastsimDomain.types[type].levels.find((l) => l.id === id);

test('the value goes to the nonlinear level and comes back while the curve is not edited', () => {
  for (const [linear, nl, id, key] of [['resistor', 'nl_resistor', 'nonlinear', 'R'], ['inductor', 'sat_inductor', 'saturable', 'L'], ['capacitor', 'nl_capacitor', 'nonlinear', 'C']]) {
    for (const value of ['47', '2.2e-6', 'Rx * 2']) {
      const up = levelOf(linear, id).carry(linear, {[key]: value});
      assert.deepEqual(levelOf(nl, 'linear').carry(nl, up), {[key]: value}, `${linear} ${value}`);
    }
  }
  assert.deepEqual(levelOf('nl_resistor', 'linear').carry('nl_resistor', {mode: 'table', v: '[-1 0 1]', i: '[-1 0 2]'}), {});
  assert.deepEqual(levelOf('nl_resistor', 'linear').carry('nl_resistor', {mode: 'fn', v: '[-1 0 1]', i: '[-1/47 0 1/47]'}), {});
});

test('the carried curve simulates as the linear element', async () => {
  const src = C('V', 'vdc', {p: 'a', n: '0'}, {V: '10'}), probe = [C('VM', 'voltmeter', {p: 'x', n: '0', v: 'v'}), C('P', 'probe', {u: 'v'}, {name: 'v'})];
  const out = async (part) => last(await run([src, ...part, ...probe], 1e-5, 2e-3), 'v');
  const rb = C('RB', 'resistor', {p: 'x', n: '0'}, {R: '47'});
  const lin = await out([C('R', 'resistor', {p: 'a', n: 'x'}, {R: '47'}), rb]);
  near(await out([C('R', 'nl_resistor', {p: 'a', n: 'x'}, {...levelOf('resistor', 'nonlinear').carry('resistor', {R: '47'}), n: '32', gmin: '0'}), rb]), lin, 'R');
  const rl = await out([C('L', 'inductor', {p: 'a', n: 'x'}, {L: '47e-3'}), rb]);
  near(await out([C('L', 'sat_inductor', {p: 'a', n: 'x'}, {...levelOf('inductor', 'saturable').carry('inductor', {L: '47e-3'}), Isat: '5', i0: '0'}), rb]), rl, 'L');
  const rs = C('RS', 'resistor', {p: 'a', n: 'x'}, {R: '1000'});
  const rc = await out([rs, C('C', 'capacitor', {p: 'x', n: '0'}, {C: '1e-6'})]);
  near(await out([rs, C('C', 'nl_capacitor', {p: 'x', n: '0'}, {...levelOf('capacitor', 'nonlinear').carry('capacitor', {C: '1e-6'}), n: '32', v0: '0'})]), rc, 'C');
});
