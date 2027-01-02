// Regulador de tensão por degraus (docs/SEP-VOLTAGE-REGULATOR.md): relé, fluxo de potência, curto-circuito e simulação no tempo.
import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync, readFileSync, rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import * as c from '../assets/js/core/complex.js';
import {resolveComponents, runModel} from '../assets/js/fastsim/runner.js';
import {solveRegionFlow} from '../assets/js/fastsim/sep-flow.js';
import {portSpecs} from '../assets/js/fastsim/model.js';
import {createFastSimRegistry} from '../assets/js/fastsim/submodel.js';
import {regulatorParams, tapControl} from '../assets/js/fastsim/voltage-regulator.js';
import {portsOf} from '../assets/js/editor/document.js';
import {groupsOf} from '../assets/js/editor/port-profile.js';
import {normalizeRegion} from '../assets/js/editor/regions.js';
import {C, makeLoader, nearAbs as near} from './helpers/harness.mjs';

const dir = mkdtempSync(join(tmpdir(), 'eevl-regulator-')), loader = makeLoader(dir);
test.after(() => rmSync(dir, {recursive: true, force: true}));
const S3 = Math.sqrt(3), VN = 13800, W = 2 * Math.PI * 60, STEP = 0.1 / 16;
const pick = (set, net, s = '') => Object.fromEntries([...set.toLowerCase()].map((k) => [k + s, net + k])), model = (parts, extra = {}) => ({format: 'eevl-fastsim-model', version: 1, name: 't', netlist: {components: parts}, ...extra});
const flow = async (parts, o = {}) => {
  const n = normalizeRegion({id: 'S', rect: {x: 0, y: 0, w: 800, h: 400}, members: parts.map((p) => p.id), Sbase: 1e6, representation: 'abc', mode: 'steady', analysis: 'power-flow', ...o}); assert.deepEqual(n.diagnostics, []);
  return solveRegionFlow(await resolveComponents(model(parts), {}, {loader}), n.region);
};
const ok = (r) => { assert.ok(r.ok, JSON.stringify(r.diagnostics)); const t = r.totals, S = Math.hypot(t.source.P, t.source.Q); for (const k of ['P', 'Q']) near((t.source[k] - t.load[k] - t.loss[k] - (t.ground?.[k] ?? 0) - (t.fault?.[k] ?? 0)) / S, 0, r.method === 'sweep' ? 1e-6 : 1e-7, 'balanço'); return r; };
const bus = (r, pin) => r.buses.find((b) => b.pins.includes(pin)), el = (r, id) => r.elements.find((e) => e.id === id), taps = (r, id = 'RV') => el(r, id).regulator.taps;
const source = (Vll = VN) => C('EQ', 'vsine3', {...pick('ABC', 'g'), n: '0'}, {Vll}), rv = (p = {}, set = 'ABC', from = 'g', to = 'r', id = 'RV', n = '0') => C(id, 'voltage_regulator', {...pick(set, from), ...pick(set, to, '2'), ...(p.grounding === 'solid' ? {} : {n})}, {phases: set, ...p});
const line = (set, from, to, p = {}, id = 'L') => C(id, 'line', {...pick(set, from), ...pick(set, to, '2')}, {phases: set, lineModel: 'series', len: 10, R1: 0.3, L1: 1.1e-3, R0: 0.6, L0: 3e-3, ...p});
const Zload = (set, net, R, id = 'RL') => C(id, 'resistor3ph', {...pick(set, net), n: '0'}, {phases: set, connection: 'Yg', R});
const load = (set, net, S, p = {}) => C('CP', 'cpl_ac3', {...pick(set, net), n: '0'}, {phases: set, conn: 'Y', angle: 'int', pqmode: 'pq', perphase: 1, Pa: S[0], Pb: S[1], Pc: S[2], Qa: S[0] / 3, Qb: S[1] / 3, Qc: S[2] / 3, Vn: VN, Imax: 1e5, Vmin: 10, ...p});
const SWEEP = {solver: {method: 'sweep'}}, FIXED = {control: 'fixed'};

test('pinos: motor, desenho por fase e unifilar concordam', () => {
  const reg = createFastSimRegistry();
  for (const phases of ['ABC', 'AC', 'B']) for (const grounding of ['pin', 'solid']) {
    const p = {phases, grounding}, at = (view) => portsOf(reg, {id: 'X', type: 'voltage_regulator', params: {...Object.fromEntries(Object.entries(reg.getType('voltage_regulator').params).map(([k, s]) => [k, s.default])), ...p, view}, position: {x: 0, y: 0}, rotation: 0, mirror: false}).map((q) => q.id).sort();
    const physical = portSpecs('voltage_regulator', p).map((q) => q.id).sort(), sides = groupsOf('voltage_regulator', {...p, view: 'uni'});
    assert.deepEqual(at('conv'), physical); assert.deepEqual(sides.flatMap((s) => [...s.pins, ...(s.neutral?.pins ?? [])]).sort(), physical); assert.deepEqual(at('uni'), sides.flatMap((s) => [s.group, ...(s.neutral ? [s.neutral.id] : [])]).sort());
  }
});

test('relé: retardos, banda, fim de curso, uma ordem por fase ou conjunta e parâmetros recusados', () => {
  const p = regulatorParams({delay1: 30, delay2: 5, band: 2}), k = tapControl(p);
  assert.equal(k.step(0, [0.98, 1, 1.05]), false); assert.equal(k.next(), 30); assert.equal(k.step(29.9, [0.98, 1, 1.05]), false);
  assert.equal(k.step(30, [0.98, 1, 1.05]), true); assert.deepEqual(k.taps, [1, 0, -1]); assert.equal(k.next(), 35);
  assert.equal(k.step(34, [0.995, 1, 1.04]), false); assert.equal(k.step(35, [0.98, 1, 1.04]), true); assert.deepEqual(k.taps, [1, 0, -2]);   // a fase a voltou à banda: a contagem dela recomeça em T1
  assert.equal(k.step(40, [1, 1, 1]), false); assert.equal(k.next(), Infinity);
  const g = tapControl(regulatorParams({delay1: 0, gang: 'gang', tapA: 16})); g.step(0, [0.5, 1, 1]); assert.deepEqual([g.taps, g.limited(), g.next()], [[16, 16, 16], [0, 1, 2], Infinity]);
  for (const [q, param] of [[{band: 0.5}, 'band'], [{tapA: 17}, 'tapA'], [{tapB: 0.5}, 'tapB'], [{steps: 0}, 'steps'], [{range: 100}, 'range'], [{Vn: 0}, 'Vn'], [{delay1: -1}, 'delay1']]) assert.throws(() => regulatorParams(q), (e) => e.diag.param === param);
  assert.equal(regulatorParams({control: 'fixed', band: 0.1}).auto, false);   // a banda só importa no automático
});

test('posições fixas: relação 1 + tap·0,625 % por fase, potência conservada, correntes na relação inversa e impedância série', async () => {
  for (const o of [{}, SWEEP, {representation: '012'}]) {
    const r = ok(await flow([source(), rv({...FIXED, tapA: 8, tapB: -5, tapC: 0}), Zload('ABC', 'r', 100)], o));
    [8, -5, 0].forEach((t, k) => { const a = 1 + t * STEP, [i, q] = el(r, 'RV').terminals.map((x) => x.phases[k]); near(bus(r, 'RV.a2').phases[k].V / (a * VN / S3), 1, 1e-5); near(i.I / q.I, a, 1e-5); near(i.P / -q.P, 1, 1e-6); });
    assert.deepEqual(taps(r), [8, -5, 0]);
  }
  // com Rs e Ls a tensão na carga é a do divisor
  const Z = c.make(100.5, W * 5e-3), r = ok(await flow([source(), rv({...FIXED, tapA: 16, tapB: 16, tapC: 16, Rs: 0.5, Ls: 5e-3}), Zload('ABC', 'r', 100)])); near(bus(r, 'RV.a2').phases[0].V / (1.1 * VN / S3 * 100 / c.abs(Z)), 1, 1e-9);
  const pos = ok(await flow([source(), rv({...FIXED, tapA: 16, tapB: 16, tapC: 16, Rs: 0.5, Ls: 5e-3}), Zload('ABC', 'r', 100)], {representation: 'positive'})); near(pos.buses.find((b) => b.pins.includes('RV.a2')).V / (1.1 * VN * 100 / c.abs(Z)), 1, 1e-9);
  near(bus(pos, 'RV.a2').Vnom, VN, 1e-6);   // o tap não muda a tensão nominal da barra
  const uneven = await flow([source(), rv({...FIXED, tapA: 4, tapB: -4}), Zload('ABC', 'r', 100)], {representation: 'positive'}); assert.deepEqual(uneven.diagnostics.map((d) => d.code), ['flow-regulator-taps']); near(bus(uneven, 'RV.a2').V / VN, 1, 1e-6);
});

test('automático: primeira posição dentro da banda, por fase; conjunto, limite e retardos', async () => {
  const S = [4e5, 1.5e5, 6e5], parts = (p) => [source(13500), line('ABC', 'g', 'x'), rv(p, 'ABC', 'x', 'r'), load('ABC', 'r', S)];
  for (const o of [{}, SWEEP]) {
    const r = ok(await flow(parts({}), o)), t = taps(r), half = 0.00835; assert.equal(r.tapOperations > 0, true);
    for (const k of [0, 1, 2]) {
      const u = bus(r, 'RV.a2').phases[k].V / (VN / S3); near(u, el(r, 'RV').regulator.u[k], 1e-9); assert.ok(Math.abs(u - 1) <= half, `${k}: ${u}`); assert.ok(t[k] > 0);
      // uma posição antes ainda estava fora da banda
      const before = ok(await flow(parts({...FIXED, tapA: t[0], tapB: t[1], tapC: t[2], ['tap' + 'ABC'[k]]: t[k] - 1}), o)); assert.ok(bus(before, 'RV.a2').phases[k].V / (VN / S3) < 1 - half);
    }
    assert.ok(new Set(t).size > 1);
  }
  const gang = ok(await flow(parts({gang: 'gang'}))); assert.equal(new Set(taps(gang)).size, 1); near(el(gang, 'RV').regulator.u[0], 1, 0.00835);
  const pos = await flow([source(13500), line('ABC', 'g', 'x'), rv({}, 'ABC', 'x', 'r'), C('CP', 'cpl_ac3', {...pick('ABC', 'r'), n: '0'}, {conn: 'Y', angle: 'int', P: 2.4e6, Q: 8e5, Vn: VN, Imax: 1e5, Vmin: 10})], {representation: 'positive'}); ok(pos); near(bus(pos, 'RV.a2').V / VN, 1, 0.00835);
  const low = await flow([source(12000), rv(), Zload('ABC', 'r', 200)]); ok(low); assert.deepEqual(taps(low), [16, 16, 16]); assert.deepEqual(low.diagnostics.filter((d) => d.code === 'flow-regulator-limit').map((d) => [d.component, d.param]), [['RV', 'A, B, C']]);
});

test('exemplo do menu: abre sem avisos, e o fluxo e o tempo chegam às mesmas posições', async () => {
  const {createEvlmDocument} = await import('../assets/js/evlm/edit.js'), {regionsOfState} = await import('../assets/js/editor/region-component.js'), {EXAMPLES} = await import('../experiments/fast-sim/examples.js');
  assert.ok(EXAMPLES.some((e) => e.id === 'voltage-regulator' && e.format === 'text'));
  const {view} = createEvlmDocument(readFileSync(new URL('../experiments/fast-sim/examples/voltage-regulator.evlm', import.meta.url), 'utf8')); assert.deepEqual(view.problems, {syntax: [], validation: [], engine: []});
  const r = ok(solveRegionFlow(await resolveComponents(view.model, {}, {loader}), regionsOfState(view.model.diagram).regions[0])); assert.deepEqual([r.diagnostics, taps(r, 'RV1')], [[], [9, 5, 14]]);
  // varredura e relés escritos à parte, em Python, com os mesmos dados
  [0.9927820, 0.9946637, 0.9923406].forEach((u, k) => near(el(r, 'RV1').regulator.u[k], u, 1e-6)); [[7650.22, 7790.28, 7456.29], [8080.55, 8033.72, 8108.71], [7942.95, 7947.18, 7853.25]].forEach((V, j) => V.forEach((v, k) => near(bus(r, ['LN1.a2', 'RV1.a2', 'LN2.a2'][j]).phases[k].V, v, 0.02)));
  const {signals} = await runModel(view.model, {}, {loader}); assert.deepEqual(['A', 'B', 'C'].map((k) => signals[`RV1.tap${k}`].at(-1)), taps(r, 'RV1'));
});

test('compensação de queda: com R e X da linha, a tensão regulada é a do fim dela', async () => {
  const L = {len: 8, R1: 0.4, L1: 1e-3, R0: 0.4, L0: 1e-3}, parts = (p) => [source(), rv(p), line('ABC', 'r', 'x', L), load('ABC', 'x', [7e5, 7e5, 7e5])];
  const r = ok(await flow(parts({Rldc: 3.2, Xldc: W * 8e-3}))); for (const k of [0, 1, 2]) { near(bus(r, 'L.a2').phases[k].V / (VN / S3), el(r, 'RV').regulator.u[k], 1e-9); near(bus(r, 'L.a2').phases[k].V / (VN / S3), 1, 0.00835); }
  const pos = ok(await flow([source(), rv({Rldc: 3.2, Xldc: W * 8e-3}), line('ABC', 'r', 'x', L), C('CP', 'cpl_ac3', {...pick('ABC', 'x'), n: '0'}, {conn: 'Y', angle: 'int', P: 2.1e6, Q: 7e5, Vn: VN, Imax: 1e5, Vmin: 10})], {representation: 'positive'})); near(bus(pos, 'L.a2').V / VN, el(pos, 'RV').regulator.u[0], 1e-9);
  assert.deepEqual(taps(pos), taps(r)); assert.deepEqual(taps(ok(await flow(parts({})))), [0, 0, 0]);
});

test('dois em série: o de menor retardo age primeiro, e o ramal monofásico tem o seu', async () => {
  const chain = (T1, T1b) => [source(13000), rv({delay1: T1}, 'ABC', 'g', 'r'), line('ABC', 'r', 'x'), rv({delay1: T1b}, 'ABC', 'x', 'y', 'R2'), Zload('ABC', 'y', 150)];
  const up = ok(await flow(chain(30, 300))), down = ok(await flow(chain(300, 30))); assert.ok(taps(up)[0] > 0 && taps(up, 'R2')[0] < taps(down, 'R2')[0], JSON.stringify([taps(up), taps(up, 'R2'), taps(down), taps(down, 'R2')]));
  const lat = ok(await flow([source(13000), C('DF', 'phase_tap', {...pick('ABC', 'g'), b2: 'tb'}, {phases: 'B'}), rv({grounding: 'solid'}, 'B', 't', 'r'), line('B', 'r', 'x'), Zload('B', 'x', 200)])), t = taps(lat); assert.equal(t[0], null); assert.ok(t[1] > 0); near(el(lat, 'RV').regulator.u[1], 1, 0.00835);
});

test('curto-circuito: parte das posições da pré-falta e o relé não age', async () => {
  const base = [source(13000), rv(), line('ABC', 'r', 'x'), Zload('ABC', 'x', 400)], F = C('F', 'fault', {...pick('ABC', 'x'), n: '0'}, {faultType: 'abc', Rf: 1e-3});
  const pre = ok(await flow(base)), r = await flow([...base, F], {analysis: 'short-circuit'}); ok(r); assert.deepEqual(taps(r), taps(pre)); near(bus(r, 'L.a2').prefault.phases[0].V / bus(pre, 'L.a2').phases[0].V, 1, 1e-9);
  const a = 1 + taps(pre)[0] * STEP, z = c.make(3.001, W * 1.1e-2); near(r.faults[0].phases[0].I / (a * 13000 / S3 / c.abs(z)), 1, 1e-4);
});

test('no tempo: chega às posições e tensões do fluxo, no zero da corrente, e uma posição fixa dá o mesmo que o fluxo', async () => {
  const run = async (parts, tStop, dt = 5e-5) => { const meters = ['a', 'b', 'c'].flatMap((k) => [C('V' + k, 'voltmeter', {p: 'x' + k, n: '0', v: 's' + k}), C('P' + k, 'probe', {u: 's' + k}, {name: 'v' + k})]); return runModel(model([...parts, ...meters], {simulation: {decimation: 1, tStop, dt}}), {}, {loader}); };
  const rms = ({t, signals}, k) => { const n = Math.round(3 / 60 / (t[1] - t[0])); return Math.sqrt(signals[k].slice(-n).reduce((s, x) => s + x * x, 0) / n); };
  const load3 = [C('Ra', 'resistor', {p: 'xa', n: '0'}, {R: 90}), C('Rb', 'resistor', {p: 'xb', n: '0'}, {R: 200}), C('Rc', 'resistor', {p: 'xc', n: '0'}, {R: 60})];
  for (const lineModel of ['series', 'pi']) {
    const parts = (p) => [source(13300), rv({Rldc: 1, Xldc: 2, delay1: 0.1, delay2: 0.05, ...p}), line('ABC', 'r', 'x', {lineModel, grounding: 'solid'}), ...load3];
    const r = ok(await flow(parts({}))), out = await run(parts({}), 1.2);
    for (const [k, p] of ['A', 'B', 'C'].entries()) { const s = out.signals[`RV.tap${p}`]; assert.equal(s.at(-1), taps(r)[k], p); assert.equal(s[0], 0); assert.ok(s.every((x, j) => !j || Math.abs(x - s[j - 1]) <= 1)); near(rms(out, 'v' + 'abc'[k]) / bus(r, 'L.a2').phases[k].V, 1, 2e-3); }
    assert.ok(Math.max(...taps(r)) > 1); assert.ok(Math.max(...out.signals.va.map(Math.abs)) < 1.05 * Math.SQRT2 * VN / S3, `pico ${Math.max(...out.signals.va.map(Math.abs))}`);
    const fixed = [source(13300), rv({...FIXED, tapA: 5, tapB: -3, tapC: 16, Rs: 0.2, Ls: 1e-3}), line('ABC', 'r', 'x', {lineModel, grounding: 'solid'}), ...load3], f = ok(await flow(fixed)), o = await run(fixed, 0.2); for (const [k, q] of ['a', 'b', 'c'].entries()) near(rms(o, 'v' + q) / bus(f, 'L.a2').phases[k].V, 1, 1e-3);
  }
});

test('no tempo: conjunto com cargas desequilibradas e dois em série com o mesmo retardo param onde o fluxo para; cada troca sai no zero da corrente', async () => {
  const relay = {delay1: 0.1, delay2: 0.05}, series = (set, net) => ['Ra', 'Rb', 'Rc'].map((id, k) => C(id, 'resistor', {p: net + 'abc'[k], n: '0'}, {R: set[k]}));
  const sense = (id, from, to) => ['a', 'b', 'c'].flatMap((k) => [C(id + k, 'ammeter', {p: from + k, n: to + k, i: id + 's' + k}), C(id + 'P' + k, 'probe', {u: id + 's' + k}, {name: 'i' + id + k})]);
  const run = async (parts, tStop) => runModel(model(parts, {simulation: {decimation: 1, tStop, dt: 5e-5}}), {}, {loader});
  const cases = [
    {ids: ['RV'], flow: [source(13000), rv({...relay, gang: 'gang'}), line('ABC', 'r', 'x'), ...series([90, 200, 60], 'x')], time: [source(13000), rv({...relay, gang: 'gang'}), ...sense('I', 'r', 'm'), line('ABC', 'm', 'x'), ...series([90, 200, 60], 'x')], meter: {RV: 'I'}},
    {ids: ['RV', 'R2'], flow: [source(13000), rv(relay), line('ABC', 'r', 'x'), rv(relay, 'ABC', 'x', 'y', 'R2'), ...series([90, 200, 60], 'y')], time: [source(13000), rv(relay), ...sense('I', 'r', 'm'), line('ABC', 'm', 'x'), rv(relay, 'ABC', 'x', 'y', 'R2'), ...sense('J', 'y', 'z'), ...series([90, 200, 60], 'z')], meter: {RV: 'I', R2: 'J'}},
  ];
  for (const q of cases) {
    const r = ok(await flow(q.flow)), {signals} = await run(q.time, 1.5);
    for (const id of q.ids) for (const [k, P] of ['A', 'B', 'C'].entries()) {
      const s = signals[`${id}.tap${P}`], i = signals[`i${q.meter[id]}${'abc'[k]}`], peak = Math.max(...i.slice(-400).map(Math.abs)), at = Array.from(s).flatMap((x, j) => (j && x !== s[j - 1] ? [j] : []));
      assert.equal(s.at(-1), taps(r, id)[k], `${id} ${P} ${JSON.stringify([taps(r, id), ['A', 'B', 'C'].map((x) => signals[`${id}.tap${x}`].at(-1))])}`); assert.ok(at.length > 0 || id === 'R2');
      for (const j of at) assert.ok(Math.min(Math.abs(i[j]), Math.abs(i[j - 1])) < 0.03 * peak, `${id} ${P} ${j}: ${i[j] / peak}`);   // um passo de 50 µs anda 0,019 do pico
    }
  }
});

test('no tempo: os sinais de posição gravam a posição escrita já em t = 0, que a rede já usa (fixo e automático)', async () => {
  for (const control of ['fixed', 'auto']) {
    const r = await runModel({format: 'eevl-fastsim-model', version: 1, name: 't', netlist: {components: [
      C('VA', 'vdc', {p: 'sa', n: '0'}, {V: 10}), C('RS', 'resistor', {p: 'sa', n: 'xa'}, {R: 2}),
      C('RV', 'voltage_regulator', {a: 'xa', a2: 'ya', n: '0'}, {phases: 'A', control, tapA: 8}), C('RL', 'resistor', {p: 'ya', n: '0'}, {R: 5})]},
    simulation: {tStop: 3e-4, dt: 1e-4, decimation: 1}}, {}, {loader});
    assert.deepEqual(Array.from(r.signals['RV.tapA']), [8, 8, 8, 8], control);
  }
});
