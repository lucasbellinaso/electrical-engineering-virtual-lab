// Comando externo da falta (revisão da PR 635): `control` = signal (cmd escalar) e vector (cmd = [A, B, C, terra]). O comando por degraus reproduz o modo temporizado; reaplicação, também antes do
// zero de corrente; eliminação individual por fase; falta evolutiva A–terra -> A–B–terra contra as correntes de regime do modo temporizado e as analíticas.
import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync, rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {createFastSimRegistry} from '../assets/js/fastsim/submodel.js';
import {faultBank} from '../assets/js/fastsim/model.js';
import {runModel} from '../assets/js/fastsim/runner.js';
import {componentPorts} from '../assets/js/editor/document.js';
import {gridImpedances} from '../assets/js/editor/grid-equivalent.js';
import {C, makeLoader} from './helpers/harness.mjs';
import {diagramOf} from './helpers/diagram-builder.mjs';

const reg = createFastSimRegistry(), dir = mkdtempSync(join(tmpdir(), 'eevl-fcmd-')), loader = makeLoader(dir);
test.after(() => rmSync(dir, {recursive: true, force: true}));
const DT = 2e-5, PER = 1 / 60, CYC = Math.round(PER / DT), g = gridImpedances({Vn: 13800, Scc: 250e6, xr: 8, fn: 60}), Vpk = 13800 * Math.SQRT2 / Math.sqrt(3), PH = ['a', 'b', 'c'];
const EVENTS = [{}, {switchingEvents: true}, {switchingEvents: true, diodeLocalization: 'precise'}];
/** Comando em patamares: [[t, valor], ...] como soma de degraus. */
const wave = (net, id, steps) => {
  const ch = steps.map(([t, v], k) => [t, v - (k ? steps[k - 1][1] : 0)]);
  return [...ch.map(([t, d], k) => C(`${id}${k}`, 'step', {y: `${net}_${k}`}, {t0: String(t), before: '0', after: String(d)})), C(`${id}S`, 'sum', {...Object.fromEntries(ch.map((_, k) => [`u${k + 1}`, `${net}_${k}`])), y: net}, {signs: '+'.repeat(ch.length)})];
};
const net = (fault, extra, uni = false) => [C('E', 'equivalent_grid', {a: 'sa', b: 'sb', c: 'sc', n: '0'}, {Vn: '13800', Scc: '250e6', xr: '8', f: '60'}), ...extra,
  ...(uni ? [C('SX', 'mux', {u1: 'ta', u2: 'tb', u3: 'tc', y: 'BF'}, {n: 3, as: 'bundle', conductors: 'ABC'}), C('F1', 'fault', {F: 'BF', Fn: '0', cmd: 'cmd'}, {...fault, view: 'uni'})]
    : [C('F1', 'fault', {a: 'ta', b: 'tb', c: 'tc', n: '0', ...(fault.control ? {cmd: 'cmd'} : {})}, fault)]),
  ...PH.flatMap((k) => [C('A' + k, 'ammeter', {p: 's' + k, n: 't' + k, i: 'i' + k}, {output: true}), C('V' + k, 'voltmeter', {p: 't' + k, v: 'v' + k}, {output: true}), C('R' + k, 'resistor', {p: 't' + k, n: '0'}, {R: '100'}), C('Pi' + k, 'probe', {u: 'i' + k}, {name: 'i' + k}), C('Pv' + k, 'probe', {u: 'v' + k}, {name: 'v' + k})])];
const run = async (parts, tStop, ev = {}) => (await runModel({format: 'eevl-fastsim-model', version: 1, diagram: diagramOf(reg, parts), simulation: {tStop, dt: DT, decimation: 1, ...ev}}, {}, {loader})).signals;
const vec = (waves) => [...waves.flatMap((w, k) => wave(`q${k}`, 'abcg'[k].toUpperCase() + 'W', w)), C('CV', 'mux', {u1: 'q0', u2: 'q1', u3: 'q2', u4: 'q3', y: 'cmd'}, {n: 4})];
const at = (a, t) => a[Math.round(t / DT)], peak = (a, t0, t1) => a.slice(Math.round(t0 / DT), Math.round(t1 / DT)).reduce((m, x) => Math.max(m, Math.abs(x)), 0);
const rms = (a, t1) => { const w = a.slice(Math.round(t1 / DT) - CYC, Math.round(t1 / DT)); return Math.sqrt(w.reduce((s, v) => s + v * v, 0) / w.length); };
const near = (a, b, rel, msg) => assert.ok(Math.abs(a - b) <= rel * Math.max(Math.abs(a), Math.abs(b)), `${msg}: ${a} vs ${b}`);
const same = (a, b, tol, t0 = 0) => { for (const n of ['ia', 'ib', 'ic', 'va', 'vb', 'vc']) { const top = n[0] === 'i' ? 2e4 : Vpk; for (let k = Math.round(t0 / DT); k < a[n].length; k++) assert.ok(Math.abs(a[n][k] - b[n][k]) <= tol * top, `${n}(${(k * DT).toFixed(5)}): ${a[n][k]} vs ${b[n][k]}`); } };
const LIMIT = 1.1 * Vpk;   // sem corte de corrente não há sobretensão além do transitório da própria rede

test('pino cmd só existe com comando externo; compilação e recusas', () => {
  const ids = (params) => componentPorts(reg, {type: 'fault', params}).map((p) => p.id);
  assert.equal(ids({}).includes('cmd'), false); assert.equal(ids({control: 'time'}).includes('cmd'), false);
  for (const control of ['signal', 'vector']) { assert.deepEqual(ids({control}), ['a', 'b', 'c', 'n', 'cmd']); assert.deepEqual(ids({control, view: 'uni'}), ['F', 'Fn', 'cmd']); }
  const bank = (params, ports = {}) => faultBank({id: 'F', type: 'fault', params, ports: {a: 'a', b: 'b', c: 'c', n: 'z', cmd: 'u', ...ports}}), count = (o, t) => o.filter((c) => c.type === t).length;
  assert.deepEqual([count(bank({control: 'signal', faultType: 'bcg'}), 'switch'), count(bank({control: 'vector'}), 'switch'), count(bank({control: 'vector'}), 'thyristor')], [2, 4, 8]);
  assert.throws(() => bank({control: 'x'}), /control inválido/);
  assert.throws(() => bank({control: 'signal'}, {cmd: undefined}), /F\.cmd: porta não conectada/);
  assert.throws(() => bank({control: 'vector', faultType: 'ab'}, {n: undefined}), /F\.n: porta não conectada \(o comando vetorial/);
  assert.throws(() => bank({control: 'vector', Rg: 0}), /Rg deve ser > 0/);
  assert.doesNotThrow(() => bank({control: 'signal', Rg: 0})); assert.doesNotThrow(() => bank({control: 'signal', faultType: 'ab'}, {n: undefined}));
});

for (const ev of EVENTS) test(`cmd escalar por degraus = modo temporizado, nos dois perfis (${JSON.stringify(ev)})`, async () => {
  for (const faultType of ['ag', 'bc', 'abcg']) {
    const p = {faultType, Rf: '0.02', Rg: '0.03'}, t = await run(net({...p, t_on: '0.03', t_off: '0.074'}, []), 0.12, ev);
    for (const uni of [false, true]) same(t, await run(net({...p, control: 'signal'}, wave('cmd', 'W', [[0.03, 1], [0.074, 0]]), uni), 0.12, ev), 2e-3);
  }
});

for (const ev of EVENTS) test(`reaplicação depois da eliminação e antes do zero de corrente (${JSON.stringify(ev)})`, async () => {
  const p = {control: 'signal', faultType: 'ag', Rf: '0.5', Rg: '0.03'}, on = await run(net(p, wave('cmd', 'W', [[0.03, 1]])), 0.2, ev);
  // abre em 0,0605 s e volta 1 ms depois, com a corrente ainda longe do zero: a falta não pode mudar (dois caminhos em paralelo dariam Rf/2)
  let t0 = 0.0605; while (Math.min(...on.ia.slice(Math.round(t0 / DT), Math.round((t0 + 2.5e-3) / DT)).map(Math.abs)) < 2e3) t0 += 5e-4;
  const blip = await run(net(p, wave('cmd', 'W', [[0.03, 1], [t0, 0], [t0 + 1e-3, 1]])), 0.12, ev);
  for (const k of PH) for (let n = 0; n < blip.ia.length; n++) assert.ok(Math.abs(blip['i' + k][n] - on['i' + k][n]) <= 5e-3 * 2e4, `i${k}(${n * DT}): ${blip['i' + k][n]} vs ${on['i' + k][n]}`);
  // no zero, o caminho passa dos SCRs para a chave: a tensão reaparece por poucas amostras, sem passar da nominal
  const gap = blip.va.map((v, n) => Math.abs(v - on.va[n])).filter((d) => d > 5e-3 * Vpk).length;
  assert.ok(gap <= 3, `${gap} amostras`); assert.ok(peak(blip.va, t0, 0.12) < Vpk);
  // elimina de fato e reaplica 40 ms depois
  const S = await run(net(p, wave('cmd', 'W', [[0.03, 1], [0.08, 0], [0.12, 1]])), 0.2, ev);
  near(peak(S.ia, 0.1, 0.119), Vpk / 100, 0.02, 'só a carga entre as faltas');
  near(rms(S.ia, 0.2), rms(on.ia, 0.2), 0.02, 'a segunda falta tem a mesma corrente');
  for (const k of PH) assert.ok(peak(S['v' + k], 0, 0.2) < LIMIT * 1.2, `v${k}`);
});

for (const ev of EVENTS) test(`vetorial: falta evolutiva A–terra → A–B–terra e eliminação individual por fase no zero (${JSON.stringify(ev)})`, async () => {
  const p = {Rf: '0.02', Rg: '0.03'}, V = {...p, control: 'vector', faultType: 'abc'};   // faultType não é lido
  const S = await run(net(V, vec([[[0.02, 1], [0.22, 0]], [[0.12, 1], [0.28, 0]], [[0.4, 0]], [[0.02, 1]]])), 0.34, ev);
  const ag = await run(net({...p, faultType: 'ag', t_on: '0.02'}, []), 0.12, ev), abg = await run(net({...p, faultType: 'abg', t_on: '0.02'}, []), 0.22, ev);
  near(rms(S.ia, 0.119), rms(ag.ia, 0.119), 2e-3, 'fase–terra'); near(rms(ag.ia, 0.119), Vpk / Math.SQRT2 / Math.hypot(g.self.R + 0.05, g.self.X), 0.03, 'analítica');
  for (const k of PH) near(rms(S['i' + k], 0.219), rms(abg['i' + k], 0.219), 0.02, `bifásica–terra i${k}`);
  // A sai em 0,22 s e conduz até o próprio zero; B segue em falta
  assert.ok(Math.abs(at(S.ia, 0.22 + 2 * DT) - at(S.ia, 0.22)) < 0.05 * peak(S.ia, 0.2, 0.22), 'a corrente de A não é cortada');
  near(peak(S.ia, 0.25, 0.28), Vpk / 100, 0.03, 'A eliminada'); assert.ok(rms(S.ib, 0.279) > 5e3, 'B continua em falta');
  near(peak(S.ib, 0.31, 0.34), Vpk / 100, 0.03, 'B eliminada');
  for (const k of PH) assert.ok(peak(S['v' + k], 0.2, 0.34) < LIMIT * 1.2, `v${k}: ${peak(S['v' + k], 0.2, 0.34)}`);
});

test('vetorial: um comando isolado não fecha circuito; [1 1 0 0] é a falta A–B; cmd com outro tamanho é recusado', async () => {
  const p = {Rf: '0.02', Rg: '0.03', control: 'vector'}, on = [[0.02, 1]], off = [[0.5, 0]], I0 = Vpk / 100;
  for (const cmd of [[on, off, off, off], [off, off, off, on]]) { const S = await run(net(p, vec(cmd)), 0.08); for (const k of PH) near(peak(S['i' + k], 0.04, 0.08), I0, 0.02, `i${k}`); }
  same(await run(net({Rf: '0.02', Rg: '0.03', faultType: 'ab', t_on: '0.02'}, []), 0.08), await run(net(p, vec([on, on, off, off])), 0.08), 2e-3);
  await assert.rejects(() => run(net(p, wave('cmd', 'W', on)), 0.01));
});
