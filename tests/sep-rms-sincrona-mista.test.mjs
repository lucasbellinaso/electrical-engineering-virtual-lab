// Duas máquinas de terceira ordem na mesma rede, uma saliente (Xq ≠ X′d) e outra não: sem NaN no equilíbrio nem na perturbação (revisão da PR 806).
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {simulateRms} from '../assets/js/power-systems/rms-simulation.js';
const z = (re, im = 0) => ({re, im});
const network = {buses: [{id: 'grid', type: 'slack', voltage: z(1)}, {id: 'g1', type: 'pv', p: 0.4, vm: 1.02}, {id: 'g2', type: 'pv', p: 0.3, vm: 1.01}],
  branches: [{id: 'l1', from: 'grid', to: 'g1', z: z(0, 0.2)}, {id: 'l2', from: 'grid', to: 'g2', z: z(0, 0.25)}, {id: 'l3', from: 'g1', to: 'g2', z: z(0, 0.3)}]};
const mk = (id, bus, Xq, rating) => ({id, bus, x: 0.25, Xd: 1.1, Xq, Tdo: 6, H: 3, rating, D: 0});
const machines = [mk('A', 'g1', 0.6, 0.4), mk('B', 'g2', 0.25, 0.3)];   // A saliente, B com Xq = X′d
const finite = (r) => r.samples.every((s) => s.machines.every((m) => Number.isFinite(m.delta) && Number.isFinite(m.pe)) && s.buses.every((b) => Number.isFinite(b.voltage.re)));
test('máquinas de terceira ordem, uma saliente e outra não: equilíbrio plano e falta sem NaN', () => {
  const eq = simulateRms(network, {machines, tStop: 0.3, maxStep: 0.01});
  assert.ok(finite(eq));
  const a0 = eq.samples[0].machines[0], a1 = eq.samples.at(-1).machines[0];
  assert.ok(Math.abs(a1.delta - a0.delta) < 1e-6 && Math.abs(a1.pe - 0.4) < 1e-6, 'equilíbrio sem perturbação');
  const f = simulateRms(network, {machines, tStop: 0.6, maxStep: 0.01, events: [{time: 0.1, type: 'shunt', id: 'g1', value: z(2)}, {time: 0.2, type: 'shunt', id: 'g1', value: z(0)}]});
  assert.ok(finite(f));
  assert.ok(Math.max(...f.samples.map((s) => Math.abs(s.machines[1].delta - f.samples[0].machines[1].delta))) > 1e-3, 'a perturbação mexe na máquina não saliente');
});
