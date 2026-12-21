import { test } from 'node:test';
import assert from 'node:assert/strict';
import { threePhaseBase, impedanceBaseFactor, voltageBases } from '../assets/js/power-systems/per-unit.js';
import { branchAdmittance, buildYbus, solvePhasorNetwork } from '../assets/js/power-systems/phasor-network.js';
const z = (re, im = 0) => ({ re, im });
const near = (a, b, tol = 1e-12) => assert.ok(Math.abs(a - b) <= tol, `${a} != ${b}`);
const cx = (a, b, tol) => { near(a.re, b.re, tol); near(a.im, b.im, tol); };
const buses = [{ id: 'a' }, { id: 'b' }];
const line = { id: 'L', from: 'a', to: 'b', z: z(0.1, 0.2) };
const fixed = new Map([['a', z(1)]]);
test('three-phase bases and equipment impedance conversion', () => {
  const b = threePhaseBase(100e6, 230e3);
  near(b.Z, 529); near(b.I, 251.0218561694025, 1e-9);
  const bases = voltageBases(['A', 'B', 'C'], [{ from: 'A', to: 'B', ratio: 69/230 },
    { from: 'B', to: 'C', ratio: 13.8/69 }], [{ zone: 'C', V: 13.8e3 }]);
  near(bases.get('A'), 230e3, 1e-9); near(bases.get('B'), 69e3, 1e-9);
  near(threePhaseBase(100e6, bases.get('C')).Z, 1.9044);
  near(0.08 * impedanceBaseFactor({ S: 50e6, V: 69e3 }, { S: 100e6, V: 69e3 }), 0.16);
  assert.throws(() => threePhaseBase(0, 1)); assert.throws(() => threePhaseBase(1, Infinity));
});
test('voltage bases reject inconsistent cycles and unanchored zones', () => {
  const links = [{ from: 'a', to: 'b', ratio: 2 }, { from: 'b', to: 'c', ratio: 2 },
    { from: 'a', to: 'c', ratio: 5 }];
  assert.throws(() => voltageBases(['a','b','c'], links, [{ zone: 'a', V: 1 }]), /Conflicting/);
  assert.throws(() => voltageBases(['a','b'], [], [{ zone: 'a', V: 1 }]), /Missing/);
});
test('Ybus π line stamp and parallel branches', () => {
  const b = {...line, yShunt: z(0, 0.04)};
  const {Y} = buildYbus({buses, branches: [b, {...b, id: 'L2'}]});
  cx(Y[0][0], z(4, -7.96)); cx(Y[1][1], z(4, -7.96));
  cx(Y[0][1], z(-4, 8)); cx(Y[1][0], z(-4, 8));
});
test('two-bus current-injection solve, analytical voltage, KCL and power balance', () => {
  const r = solvePhasorNetwork({buses, branches: [line]}, {voltages: fixed, injections: new Map([['b', z(-0.5, 0.2)]])});
  cx(r.buses[1].voltage, z(0.91, -0.08));
  cx(r.buses[0].referenceInjection, z(0.5, -0.2));
  cx(r.branches[0].loss, z(0.029, 0.058));
  cx(z(r.buses[0].power.re + r.buses[1].power.re, r.buses[0].power.im + r.buses[1].power.im), r.branches[0].loss);
  near(r.residual, 0);
});
test('complex tap has correct no-load voltage and zero branch currents', () => {
  const a = z(0.9, 0.3), r = solvePhasorNetwork({buses, branches: [{...line, tap: a}]}, {voltages: fixed});
  cx(r.buses[1].voltage, z(1, -1/3));
  cx(r.branches[0].fromCurrent, z(0)); cx(r.branches[0].toCurrent, z(0));
  assert.throws(() => branchAdmittance({z: z(0)}));
  assert.throws(() => branchAdmittance({z: z(1), tap: z(0)}));
});
test('shunt load exact voltage divider and open line island diagnostic', () => {
  const r = solvePhasorNetwork({buses: [buses[0], {...buses[1], shunt: z(1)}], branches: [line]}, {voltages: fixed});
  cx(r.buses[1].voltage, z(1.1/1.25, -0.2/1.25));
  assert.throws(() => solvePhasorNetwork({buses, branches: [{...line, enabled:false}]}, {voltages: fixed}), /Island/);
  assert.throws(() => buildYbus({buses, branches: [{...line, to: 'x'}]}), /terminals/);
  assert.throws(() => solvePhasorNetwork({buses, branches:[line]}, {voltages: new Map([['x',z(1)]])}), /Unknown bus/);
});
test('multiple fixed-voltage islands and fixed injection accounting', () => {
  const r = solvePhasorNetwork({buses, branches: []}, {voltages: new Map([['a', z(1)], ['b', z(2)]]),
    injections: new Map([['a', z(0.2)]])});
  cx(r.buses[0].referenceInjection, z(-0.2)); cx(r.buses[1].voltage, z(2));
});
