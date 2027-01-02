// The speed meter reads the speed of the shaft at the instant of the sample, w[k] = ω(t_k), also when the rigid shaft carries two or more inertias
// (through its own links, a torque meter or gear pairs). Those inertias get a torsional compliance of one mechanical step (model.js, stiffShafts); the
// node of the shaft then leads the inertias by one step of acceleration, and the meter used to read that node: one mechanical step ahead.
import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync, rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {runModel} from '../assets/js/fastsim/runner.js';
import {createNetwork} from '../assets/js/fastsim/network.js';
import { C, makeLoader } from './helpers/harness.mjs';

const dir = mkdtempSync(join(tmpdir(), 'eevl-fsgt-'));
const loader = makeLoader(dir);
test.after(() => rmSync(dir, {recursive: true, force: true}));
const run = (components, mechDecimation = 1) => runModel({format: 'eevl-fastsim-model', version: 1, netlist: {components}, simulation: {tStop: 0.002, dt: 1e-3, decimation: 1, mechDecimation}}, {}, {loader});
const source = [C('K', 'constant', {y: 'u'}, {value: '2'}), C('T', 'shaft_torque', {p: 'a', u: 'u'})];
const meter = (type, net, sig) => [C(`S_${sig}`, type, {p: net, w: sig}), C(`P_${sig}`, 'probe', {u: sig}, {name: sig})];
const seq = (res, name) => Array.from(res.signals[name]);
const same = (got, want, what) => {
  assert.equal(got.length, want.length, `${what}: ${got}`);
  got.forEach((v, i) => assert.ok(Math.abs(v - want[i]) <= 1e-12 + 1e-9 * Math.abs(want[i]), `${what}[${i}] = ${v}, expected ${want[i]} (whole: ${got})`));
};

test('one gear stage: reflected J = 0.5 + 8/16 = 1, alpha_in = 2; speed_meter and speed_sensor read w(t_k) on both sides', async () => {
  for (const type of ['speed_meter', 'speed_sensor']) {
    const res = await run([
      ...source, C('J1', 'inertia', {p: 'a', p2: 'b'}, {J: '0.5'}), C('G', 'gearbox', {p: 'b', n: 'd'}, {ratio: '4'}), C('J2', 'inertia', {p: 'd'}, {J: '8'}),
      ...meter(type, 'a', 'wa'), ...meter(type, 'd', 'wd'),
    ]);
    same(res.t ?? Array.from(res.time ?? []), [0, 1e-3, 2e-3], 'time');
    same(seq(res, 'wa'), [0, 0.002, 0.004], `${type} on the input shaft`);
    same(seq(res, 'wd'), [0, 0.0005, 0.001], `${type} on the output shaft`);
  }
});

test('the torque meter in the geared shaft is unchanged: the torque that goes to the gear, 1 N.m from t = 0', async () => {
  const res = await run([
    ...source, C('J1', 'inertia', {p: 'a', p2: 'b'}, {J: '0.5'}), C('M', 'torque_meter', {p: 'b', n: 'c', T: 'tq'}),
    C('G', 'gearbox', {p: 'c', n: 'd'}, {ratio: '4'}), C('J2', 'inertia', {p: 'd'}, {J: '8'}),
    C('PT', 'probe', {u: 'tq'}, {name: 'tq'}), ...meter('speed_meter', 'a', 'wa'), ...meter('speed_meter', 'd', 'wd'),
  ]);
  same(seq(res, 'tq'), [1, 1, 1], 'torque');
  same(seq(res, 'wa'), [0, 0.002, 0.004], 'input speed'); same(seq(res, 'wd'), [0, 0.0005, 0.001], 'output speed');
});

test('without a gearbox: one inertia, and two inertias on the same shaft (through the wheel and through a torque meter)', async () => {
  const one = await run([...source, C('J', 'inertia', {p: 'a'}, {J: '1'}), ...meter('speed_meter', 'a', 'w')]);
  same(seq(one, 'w'), [0, 0.002, 0.004], 'one inertia');
  const wheel = await run([...source, C('J1', 'inertia', {p: 'a', p2: 'b'}, {J: '0.5'}), C('J2', 'inertia', {p: 'b'}, {J: '0.5'}), ...meter('speed_meter', 'a', 'wa'), ...meter('speed_sensor', 'b', 'wb')]);
  same(seq(wheel, 'wa'), [0, 0.002, 0.004], 'two inertias, first'); same(seq(wheel, 'wb'), [0, 0.002, 0.004], 'two inertias, second');
  const flange = await run([
    ...source, C('J1', 'inertia', {p: 'a', p2: 'b'}, {J: '0.5'}), C('M', 'torque_meter', {p: 'b', n: 'c', T: 'tq'}), C('J2', 'inertia', {p: 'c'}, {J: '0.5'}),
    C('PT', 'probe', {u: 'tq'}, {name: 'tq'}), ...meter('speed_meter', 'c', 'w'),
  ]);
  same(seq(flange, 'w'), [0, 0.002, 0.004], 'after the torque meter'); same(seq(flange, 'tq'), [1, 1, 1], 'torque meter');
});

test('two gear stages: J reflected = 0.5 + 1/2^2 + 4/4^2 = 1; each shaft reads w(t_k)', async () => {
  const res = await run([
    ...source, C('J1', 'inertia', {p: 'a', p2: 'b'}, {J: '0.5'}), C('G1', 'gearbox', {p: 'b', n: 'c'}, {ratio: '2'}),
    C('J2', 'inertia', {p: 'c', p2: 'e'}, {J: '1'}), C('G2', 'gearbox', {p: 'e', n: 'd'}, {ratio: '2'}), C('J3', 'inertia', {p: 'd'}, {J: '4'}),
    ...meter('speed_meter', 'a', 'wa'), ...meter('speed_meter', 'c', 'wc'), ...meter('speed_sensor', 'd', 'wd'),
  ]);
  same(seq(res, 'wa'), [0, 0.002, 0.004], 'input'); same(seq(res, 'wc'), [0, 0.001, 0.002], 'middle'); same(seq(res, 'wd'), [0, 0.0005, 0.001], 'output');
});

test('initial speed: consistent w0 is read at t = 0; the reading then follows the same acceleration', async () => {
  // w0 = 1 on the input, 0.25 on the output (ratio 4): the shaft starts at 1 rad/s and accelerates at 2 rad/s^2
  const res = await run([
    ...source, C('J1', 'inertia', {p: 'a', p2: 'b'}, {J: '0.5', w0: '1'}), C('G', 'gearbox', {p: 'b', n: 'd'}, {ratio: '4'}), C('J2', 'inertia', {p: 'd'}, {J: '8', w0: '0.25'}),
    ...meter('speed_meter', 'a', 'wa'), ...meter('speed_meter', 'd', 'wd'),
  ]);
  same(seq(res, 'wa'), [1, 1.002, 1.004], 'input'); same(seq(res, 'wd'), [0.25, 0.2505, 0.251], 'output');
});

test('the measurement w of the inertia and the probe on a mechanical wire read the same w(t_k) through the gear', async () => {
  const res = await runModel({format: 'eevl-fastsim-model', version: 1, netlist: {components: [
    ...source, C('J1', 'inertia', {p: 'a', p2: 'b'}, {J: '0.5', measure: 'w'}), C('G', 'gearbox', {p: 'b', n: 'd'}, {ratio: '4'}), C('J2', 'inertia', {p: 'd'}, {J: '8'}),
  ]}, probes: [{net: 'd', name: 'wd'}], simulation: {tStop: 0.002, dt: 1e-3, decimation: 1, mechDecimation: 1}}, {}, {loader});
  same(seq(res, 'W_J1'), [0, 0.002, 0.004], 'measure w of J1'); same(seq(res, 'wd'), [0, 0.0005, 0.001], 'wire probe on the output shaft');
});

test('network probe type state: the capacitor state without the drop in rser, and a linear combination; a non-state element is refused', () => {
  // current source 1 A into C = 1 F with rser = 0.5 Ohm: node = vC + 0.5·1
  const net = createNetwork({elements: [{id: 'I1', kind: 'I', a: '0', b: 'n', input: 0}, {id: 'C1', kind: 'C', a: 'n', b: '0', value: 1, v0: 2, rser: 0.5}, {id: 'R1', kind: 'R', a: 'n', b: '0', value: 1e9}],
    probes: [{id: 'node', type: 'v', a: 'n', b: '0'}, {id: 'vc', type: 'state', terms: [{element: 'C1', gain: 1}]}, {id: 'lin', type: 'state', terms: [{element: 'C1', gain: 3}]}]});
  const {C: Cm, D} = net.continuousModel(), row = (name) => [...Cm[net.outputIndex(name)], ...D[net.outputIndex(name)]];
  const at = (name) => row(name).reduce((v, g, k) => v + g * [2, 1, 1][k], 0);   // x = vC = 2, u = 1 A, constant column 1
  assert.ok(Math.abs(at('node') - 2.5) < 1e-6, `node ${at('node')}`); assert.ok(Math.abs(at('vc') - 2) < 1e-12); assert.ok(Math.abs(at('lin') - 6) < 1e-12);
  assert.throws(() => createNetwork({elements: [{id: 'R1', kind: 'R', a: 'n', b: '0', value: 1}], probes: [{id: 'x', type: 'state', terms: [{element: 'R1', gain: 1}]}]}), /não é capacitor nem indutor/);
});
