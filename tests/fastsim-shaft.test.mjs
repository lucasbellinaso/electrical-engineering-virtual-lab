import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync, rmSync, writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {pathToFileURL} from 'node:url';
import {FASTSIM_CATEGORIES, fastsimDomain} from '../assets/js/editor/domains/fastsim.js';
import {runModel} from '../assets/js/fastsim/runner.js';

const dir = mkdtempSync(join(tmpdir(), 'eevl-fssh-'));
let seq = 0;
const loader = (code) => { const file = join(dir, `m${seq++}.mjs`); writeFileSync(file, code); return import(pathToFileURL(file).href); };
test.after(() => rmSync(dir, {recursive: true, force: true}));
const C = (id, type, ports, params = {}) => ({id, type, ports, params});
const run = (components) => runModel({format: 'eevl-fastsim-model', version: 1, netlist: {components}, simulation: {tStop: 1, dt: 1e-3, decimation: 1, mechDecimation: 1}}, {}, {loader});
const near = (a, b, m) => assert.ok(Math.abs(a - b) < 5e-3 * Math.max(1, Math.abs(b)), `${m}: ${a} != ${b}`);
const last = (res, name) => res.signals[name].at(-1);

test('palette: shaft components; the old torque source and sensor only open', () => {
  const cat = FASTSIM_CATEGORIES.find((c) => c.id === 'mechanical').types;
  for (const t of ['shaft_torque', 'torque_meter', 'gearbox', 'inertia', 'speed_meter']) assert.ok(cat.includes(t), t);
  for (const t of ['torque_source', 'torque_sensor', 'speed_sensor']) { assert.ok(!cat.includes(t), t); assert.ok(fastsimDomain.types[t], t); }
});

test('external torque accelerates the shaft; the shaft goes through the wheel and the torque meter', async () => {
  // T = 2 N.m on J1 = 0.5 and, after the meter, J2 = 1.5: w = 1 rad/s at t = 1 s; the meter reads the torque of J2 = 1.5 N.m
  const res = await run([
    C('K', 'constant', {y: 'u'}, {value: '2'}), C('T', 'shaft_torque', {p: 'a', u: 'u'}),
    C('J1', 'inertia', {p: 'a', p2: 'b'}, {J: '0.5'}), C('M', 'torque_meter', {p: 'b', n: 'c', T: 'tq'}), C('J2', 'inertia', {p: 'c'}, {J: '1.5'}),
    C('S', 'speed_meter', {p: 'c', w: 'w'}),
    C('P1', 'probe', {u: 'w'}, {name: 'w'}), C('P2', 'probe', {u: 'tq'}, {name: 'tq'}),
  ]);
  near(last(res, 'w'), 1, 'speed'); near(last(res, 'tq'), 1.5, 'torque');
});

test('gearbox: speed divided by N, torque multiplied; inverting pair changes the sign', async () => {
  for (const [invert, sign] of [['no', 1], ['yes', -1]]) {
    const res = await run([
      C('K', 'constant', {y: 'u'}, {value: '2'}), C('T', 'shaft_torque', {p: 'a', u: 'u'}),
      C('G', 'gearbox', {p: 'a', n: 'b'}, {ratio: '4', invert}), C('J', 'inertia', {p: 'b'}, {J: '2'}),
      C('S1', 'speed_sensor', {p: 'a', w: 'w1'}), C('S2', 'speed_sensor', {p: 'b', w: 'w2'}),
      C('P1', 'probe', {u: 'w1'}, {name: 'w1'}), C('P2', 'probe', {u: 'w2'}, {name: 'w2'}),
    ]);
    near(last(res, 'w2'), sign * 4, 'output speed'); near(last(res, 'w1'), 16, 'input speed');
  }
});

test('two inertias coupled by a gearbox and a torque meter: reflected inertia J1 + J2 / N^2', async () => {
  // J = 0.5 + 8 / 4^2 = 1, T = 2: w1 = 2 rad/s at t = 1 s, w2 = 0.5; the meter before the gear reads the torque that goes to J2 (1 N.m)
  const res = await run([
    C('K', 'constant', {y: 'u'}, {value: '2'}), C('T', 'shaft_torque', {p: 'a', u: 'u'}),
    C('J1', 'inertia', {p: 'a', p2: 'b'}, {J: '0.5'}), C('M', 'torque_meter', {p: 'b', n: 'c', T: 'tq'}),
    C('G', 'gearbox', {p: 'c', n: 'd'}, {ratio: '4'}), C('J2', 'inertia', {p: 'd'}, {J: '8'}),
    C('S', 'speed_sensor', {p: 'd', w: 'w'}), C('P1', 'probe', {u: 'w'}, {name: 'w'}), C('P2', 'probe', {u: 'tq'}, {name: 'tq'}),
  ]);
  near(last(res, 'w'), 0.5, 'speed'); near(last(res, 'tq'), 1, 'torque');
});

test('external torque: the shaft goes through it, and either side may be left open', async () => {
  // J = 2 on each side of the torque block, T = 2: alpha = 2 / (J total)
  for (const [ports, J] of [[{p: 'a'}, 2], [{p2: 'b'}, 2], [{p: 'a', p2: 'b'}, 4]]) {
    const side = ports.p ?? ports.p2;
    const res = await run([
      C('K', 'constant', {y: 'u'}, {value: '2'}), C('T', 'shaft_torque', {...ports, u: 'u'}),
      ...Object.values(ports).map((n, i) => C(`J${i}`, 'inertia', {p: n}, {J: '2'})),
      C('S', 'speed_meter', {p: side, w: 'w'}), C('P', 'probe', {u: 'w'}, {name: 'w'}),
    ]);
    near(last(res, 'w'), 2 / J, `speed with ${Object.keys(ports)}`);
  }
});

test('gearbox viscous friction, referred to the input shaft', async () => {
  // J = 8 / 4^2 = 0.5, B = 1, T = 2: w1 = 2 (1 - e^-2) at t = 1 s
  const res = await run([
    C('K', 'constant', {y: 'u'}, {value: '2'}), C('T', 'shaft_torque', {p: 'a', u: 'u'}),
    C('G', 'gearbox', {p: 'a', n: 'b'}, {ratio: '4', B: '1'}), C('J', 'inertia', {p: 'b'}, {J: '8'}),
    C('S', 'speed_meter', {p: 'a', w: 'w'}), C('P', 'probe', {u: 'w'}, {name: 'w'}),
  ]);
  near(last(res, 'w'), 2 * (1 - Math.exp(-2)), 'input speed');
});

test('planetary set: w_sun + rho w_ring = (1 + rho) w_carrier, ring held or free', async () => {
  // ring held, rho = 3: carrier = sun / 4; J = 16 on the carrier reflects as 1 on the sun: w_sun = 2 rad/s at t = 1 s
  const held = await run([
    C('K', 'constant', {y: 'u'}, {value: '2'}), C('T', 'shaft_torque', {p: 'a', u: 'u'}), C('G0', 'mech_ground', {p: 'r'}),
    C('G', 'gearbox', {p: 'a', n: 'b', q: 'r'}, {angle: 'planetary', rho: '3'}), C('J', 'inertia', {p: 'b'}, {J: '16'}),
    C('S', 'speed_meter', {p: 'a', w: 'w'}), C('P', 'probe', {u: 'w'}, {name: 'w'}),
  ]);
  near(last(held, 'w'), 2, 'sun speed');
  // differential (rho = 1) with an inertia on each of the three shafts: the constraint holds and the torques follow 1 : -2 : 1
  const free = await run([
    C('K', 'constant', {y: 'u'}, {value: '2'}), C('T', 'shaft_torque', {p: 'b', u: 'u'}),
    C('G', 'gearbox', {p: 'a', n: 'b', q: 'c'}, {angle: 'planetary', rho: '1'}),
    C('J1', 'inertia', {p: 'a'}, {J: '1'}), C('J2', 'inertia', {p: 'b'}, {J: '1'}), C('J3', 'inertia', {p: 'c'}, {J: '1'}),
    ...['a', 'b', 'c'].flatMap((n) => [C(`S${n}`, 'speed_meter', {p: n, w: `w${n}`}), C(`P${n}`, 'probe', {u: `w${n}`}, {name: `w${n}`})]),
  ]);
  near(last(free, 'wa') + last(free, 'wc'), 2 * last(free, 'wb'), 'constraint');
  near(last(free, 'wa'), last(free, 'wc'), 'equal side speeds');
  near(last(free, 'wb'), 2 / 3, 'carrier speed at 1 s: all three equal, alpha = 2/3');
});

test('three-shaft splitter: both outputs geared to the input', async () => {
  // w_n = w_p / 2, w_q = w_p / 4; J reflected = 4/4 + 16/16 = 2, T = 2: w_p = 1 rad/s at t = 1 s
  const res = await run([
    C('K', 'constant', {y: 'u'}, {value: '2'}), C('T', 'shaft_torque', {p: 'a', u: 'u'}),
    C('G', 'gearbox', {p: 'a', n: 'b', q: 'c'}, {angle: 'split', ratio: '2', ratio2: '4'}),
    C('J2', 'inertia', {p: 'b'}, {J: '4'}), C('J3', 'inertia', {p: 'c'}, {J: '16'}),
    ...['a', 'b', 'c'].flatMap((n) => [C(`S${n}`, 'speed_meter', {p: n, w: `w${n}`}), C(`P${n}`, 'probe', {u: `w${n}`}, {name: `w${n}`})]),
  ]);
  near(last(res, 'wa'), 1, 'input'); near(last(res, 'wb'), 0.5, 'first output'); near(last(res, 'wc'), 0.25, 'second output');
});
