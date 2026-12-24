// Várias fontes comandadas na mesma barra (revisão da PR 796): a rede soma as injeções de Norton e as admitâncias, cada fonte parte da sua fração da injeção do fluxo
// e as medidas (corrente, potência) ficam por fonte. Conferência independente: lei das correntes na barra escrita no teste e equivalência com uma fonte única somada.
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {simulateRms} from '../assets/js/power-systems/rms-simulation.js';
const z = (re, im = 0) => ({re, im}), add = (a, b) => z(a.re + b.re, a.im + b.im), sub = (a, b) => z(a.re - b.re, a.im - b.im), mul = (a, b) => z(a.re * b.re - a.im * b.im, a.re * b.im + a.im * b.re);
const inv = (a) => { const d = a.re * a.re + a.im * a.im; return z(a.re / d, -a.im / d); };
const ZL1 = z(0.01, 0.1), ZL2 = z(0, 0.2);
const network = {buses: [{id: 'grid', type: 'slack', voltage: z(1)}, {id: 'gen', type: 'pv', p: 0.5, vm: 1.02}, {id: 'load', type: 'pq', p: 0.4, q: 0.1}],
  branches: [{id: 'l1', from: 'grid', to: 'load', z: ZL1}, {id: 'l2', from: 'load', to: 'gen', z: ZL2}]};
const machines = [{id: 'G', bus: 'gen', x: 0.25, H: 3, rating: 0.5, D: 0}];
const events = [{time: 0.05, type: 'shunt', id: 'gen', value: z(0.5)}, {time: 0.12, type: 'shunt', id: 'gen', value: z(0)}];
const run = (inverters) => simulateRms(network, {machines, inverters, events, tStop: 0.4, maxStep: 0.005});
const A = {id: 'A', bus: 'load', kind: 'current', y: z(0.02, -0.01), share: z(0.3, 0.1)}, B = {id: 'B', bus: 'load', kind: 'current', y: z(0.05, 0.03), share: z(0.7, -0.1)};
test('duas fontes na barra: lei das correntes por conta própria, e equivale a uma fonte com a soma', () => {
  const two = run([A, B]);
  for (const s of two.samples) {
    const bus = (id) => s.buses.find((b) => b.id === id).voltage, [a, b] = s.inverters.sort((p, q) => p.id.localeCompare(q.id));
    const out = add(mul(sub(bus('load'), bus('grid')), inv(ZL1)), mul(sub(bus('load'), bus('gen')), inv(ZL2)));   // corrente que sai da barra pelas linhas, calculada no teste
    const res = sub(add(a.I, b.I), out);   // a barra não tem outra carga: a corrente das fontes sai toda pelas linhas
    assert.ok(Math.hypot(res.re, res.im) < 1e-9, `lei das correntes na barra, t=${s.time}: resíduo ${res.re},${res.im}`);
    const Ia = sub(a.cmd, mul(A.y, bus('load')));
    assert.ok(Math.hypot(a.I.re - Ia.re, a.I.im - Ia.im) < 1e-12, 'I = cmd − y·V por fonte');
  }
  const f = two.samples[0], a0 = f.inverters.find((q) => q.id === 'A'), b0 = f.inverters.find((q) => q.id === 'B');
  const V0 = f.buses.find((b) => b.id === 'load').voltage, Itot = add(a0.I, b0.I), sA = mul(Itot, A.share);
  assert.ok(Math.hypot(a0.I.re - sA.re, a0.I.im - sA.im) < 1e-9, 'partida: A começa com sua fração da injeção');
  const one = run([{id: 'U', bus: 'load', kind: 'current', y: add(A.y, B.y)}]);
  assert.equal(one.samples.length, two.samples.length);
  one.samples.forEach((s, i) => {
    const v1 = s.buses.find((b) => b.id === 'load').voltage, v2 = two.samples[i].buses.find((b) => b.id === 'load').voltage;
    assert.ok(Math.hypot(v1.re - v2.re, v1.im - v2.im) < 1e-9, `tensão da barra igual à da fonte única, amostra ${i}`);
  });
  const mid = two.samples.find((s) => s.time >= 0.08), u = mid.inverters.find((q) => q.id === 'A'), w = mid.inverters.find((q) => q.id === 'B');
  assert.ok(Math.hypot(u.I.re - w.I.re, u.I.im - w.I.im) > 1e-6, 'cada fonte tem a própria corrente');
  void V0;
});
test('frações que não somam 1 na barra são recusadas; um medidor a mais e frações por padrão (1/n) são aceitos', () => {
  assert.throws(() => run([A, {...B, share: z(0.5)}]), /add to 1/);
  assert.throws(() => run([{...A, share: z(0.5)}]), /add to 1/);   // uma fonte só com fração diferente de 1 também quebraria a partida
  assert.doesNotThrow(() => run([{id: 'A', bus: 'load', kind: 'current'}, {id: 'V', bus: 'load', kind: 'voltage', z: z(0.01, 0.1)}, {id: 'M1', bus: 'load', kind: 'meter'}]));
});
