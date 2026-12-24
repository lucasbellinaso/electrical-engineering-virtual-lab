// Relés de proteção na RMS (docs/SEP-RMS-ANATEM.md): abertura de gerador por tensão e frequência, corte de carga por subfrequência.
import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync, rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {resolveComponents} from '../assets/js/fastsim/runner.js';
import {solveRegionRms} from '../assets/js/fastsim/sep-rms.js';
import {normalizeRegion} from '../assets/js/editor/regions.js';
import {C, makeLoader, nearAbs as near} from './helpers/harness.mjs';

const dir = mkdtempSync(join(tmpdir(), 'eevl-rmsrel-')), loader = makeLoader(dir);
test.after(() => rmSync(dir, {recursive: true, force: true}));
const PH = ['a', 'b', 'c'], abc = (net, s = '') => Object.fromEntries(PH.map((k) => [k + s, net + k]));
const model = (parts) => ({format: 'eevl-fastsim-model', version: 1, name: 't', netlist: {components: parts}});
const WF = {Rs: 0.01, Ls: 8e-3, Ld: 8e-3, Lq: 8e-3, Maf: 0.05, Rf: 2, Lf: 1, p: 2, J: 3000, B: 0, flowPm: -3e6, flowExc: 'voltage', flowV: 13800};
const LINE = {lineModel: 'series', len: 10, R1: 0.1, L1: 1.2e-3, R0: 0.3, L0: 3e-3};
const V0 = 13800 * Math.SQRT2 / Math.sqrt(3);
const base = (fault = {}, load = {}) => [C('EQ', 'equivalent_grid', {...abc('s'), n: '0'}, {Vn: 13800, Scc: 500e6, xr: 10}),
  C('L1', 'line', {...abc('s'), ...abc('x', '2')}, LINE), C('G', 'wfsm', {...abc('x'), shaft: 'sh', f: 'f', fn: '0'}, WF),
  C('L2', 'line', {...abc('x'), ...abc('l', '2')}, LINE),
  C('CP', 'cpl_ac3', {...abc('l'), theta: 'thCP'}, {pqmode: 'pq', P: 3.4e6, Q: 5e5, Imax: 1e5, Vmin: 100, loadModel: 'zip', V0, zp: 0, ip: 0, zq: 0, iq: 0, ...load}), C('KCP', 'constant', {y: 'thCP'}, {}),
  C('F', 'fault', abc('x'), {control: 'time', faultType: 'abcg', grounding: 'solid', Rf: 0.3, Rg: 0.01, t_on: 0.2, t_off: 0.9, ...fault})];
const MEMBERS = ['EQ', 'L1', 'G', 'L2', 'CP', 'F'];
const run = async (parts, o = {}, members = MEMBERS) => {
  const comps = await resolveComponents(model(parts), {}, {loader});
  const region = normalizeRegion({id: 'SEP1', rect: {x: 0, y: 0, w: 800, h: 400}, members, Sbase: 10e6, representation: 'positive', mode: 'rms', analysis: 'rms-dynamics'}).region;
  return solveRegionRms(comps, region, {tStop: 1.5, step: 0.002, ...o});
};
const at = (r, t) => r.time.findIndex((x, k) => x >= t && r.sides[k] !== 'before');

test('relé de subtensão abre o gerador depois do atraso; a potência elétrica cai a zero e o rotor acelera', async () => {
  const relays = [{id: 'U27', type: 'trip', machine: 'G', quantity: 'voltage', below: 0.5 * 13800, delay: 0.1}];
  for (const m of [{}, {method: 'ode45', maxStep: 0.002}]) {
    const r = await run(base(), {relays, ...m});
    assert.ok(r.ok, JSON.stringify(r.diagnostics));
    assert.equal(r.relays.length, 1);
    near(r.relays[0].time, 0.3, 0.012, 'dispara t_on + atraso, a menos de um passo de verificação');
    const i = at(r, 0.4), j = at(r, 1.4);
    near(r.signals['G.Pe'][j], 0, 1e-3 * 3e6, 'gerador aberto: Pe = 0');
    assert.ok(r.signals['G.speed'][j] > r.signals['G.speed'][i], 'sem carga elétrica o rotor acelera');
  }
  const none = await run(base(), {relays: [{...relays[0], below: 0.05 * 13800}]});   // a tensão não cai tanto: não dispara
  assert.ok(none.ok && none.relays.length === 0, JSON.stringify(none.relays));
});

test('relé de subfrequência corta a fração da carga de ZIP e de potência frozen; a frequência volta a subir', async () => {
  const isle = {events: [{time: 0.2, type: 'branch', id: 'L1', enabled: false}]}, noFault = {t_on: 9, t_off: 9.1};
  const relays = [{id: 'ERAC1', type: 'shed', loads: ['CP'], fraction: 0.3, below: 0.985 * 60, delay: 0.1}];
  for (const m of [{}, {method: 'ode45', maxStep: 0.002}]) {
    const r = await run(base(noFault), {...isle, relays, tStop: 4, ...m});
    assert.ok(r.ok, JSON.stringify(r.diagnostics));
    assert.equal(r.relays.length, 1, JSON.stringify(r.relays));
    const t = r.relays[0].time, i = at(r, t - 0.02), j = at(r, t + 0.02), P = r.signals['L.Pload'] ?? r.signals[Object.keys(r.signals).find((k) => k.endsWith('.Pload'))];
    const key = Object.keys(r.signals).find((k) => k.endsWith('.Pload'));
    near(r.signals[key][j] / r.signals[key][i], 0.7, 2e-3, 'carga de potência constante cai 30%');
    assert.ok(r.signals['G.f'].at(-1) > Math.min(...r.signals['G.f']) + 0.05, 'a frequência se recupera depois do corte');
    assert.ok(P, 'saída Pload');
  }
});

test('relé de subfrequência numa carga de potência constante congelada (admitância do ponto de operação) corta a fração da admitância', async () => {
  const isle = {events: [{time: 0.2, type: 'branch', id: 'L1', enabled: false}]}, parts = base({t_on: 9, t_off: 9.1}, {loadModel: 'constant-power'});
  const r = await run(parts, {...isle, tStop: 3, relays: [{id: 'ERAC1', type: 'shed', loads: ['CP'], fraction: 0.3, below: 0.995 * 60, delay: 0.1}]});
  assert.ok(r.ok && r.relays.length === 1, JSON.stringify([r.diagnostics, r.relays]));
  const t = r.relays[0].time, i = at(r, t - 0.02), j = at(r, t + 0.02), v = (k) => r.signals['l.V'] ?? r.signals[Object.keys(r.signals).find((q) => /\.V$/.test(q) && q.startsWith('l'))];
  // ilhada com a admitância fixa, a potência elétrica do gerador é V²·Re(Y): cai 30% por Y e muda com V²
  const pe = r.signals['G.Pe'], vt = r.signals['G.Vt'];
  const ratio = (pe[j] / vt[j] ** 2) / (pe[i] / vt[i] ** 2);
  near(ratio, 0.7, 0.03, 'a admitância vista pelo gerador cai cerca de 30% (a linha em série atenua um pouco)');
  assert.ok(v);
});

test('relés: dados inválidos são recusados com o motivo', async () => {
  for (const [bad, reason] of [[{type: 'trip', machine: 'X', quantity: 'voltage', below: 1}, /machine X/], [{type: 'trip', machine: 'G', quantity: 'power', below: 1}, /quantity/],
    [{type: 'shed', loads: ['ZZ'], fraction: 0.2, below: 59}, /loads/], [{type: 'shed', loads: ['CP'], fraction: 0, below: 59}, null], [{type: 'foo'}, /type/]]) {
    const r = await run(base(), {relays: [bad]});
    assert.ok(!r.ok, JSON.stringify(bad));
    if (reason) assert.ok(r.diagnostics.some((d) => d.code === 'rms-relay' && reason.test(d.reason)), JSON.stringify(r.diagnostics));
  }
});

test('a região guarda os relés em rms.relays e o solucionador os lê da região', async () => {
  const relays = [{id: 'U27', type: 'trip', machine: 'G', quantity: 'voltage', below: 6900, delay: 0.1}, 'lixo'];
  const n = normalizeRegion({id: 'SEP1', rect: {x: 0, y: 0, w: 800, h: 400}, members: MEMBERS, Sbase: 10e6, representation: 'positive', mode: 'rms', analysis: 'rms-dynamics', rms: {relays}});
  assert.deepEqual(n.region.rms.relays, [relays[0]]);
  const comps = await resolveComponents(model(base()), {}, {loader}), r = solveRegionRms(comps, n.region, {tStop: 1, step: 0.002});
  assert.ok(r.ok && r.relays.length === 1, JSON.stringify([r.diagnostics, r.relays]));
});
