// Curto-circuito a partir da Região SEP desenhada (docs/SEP-SHORT-CIRCUIT.md). Referências independentes: fórmulas de componentes simétricas, as correntes de `faultCurrents` (grid-equivalent.js) e o
// mesmo desenho em EMT, depois que a componente contínua se extingue.
import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync, rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {resolveComponents, runModel} from '../assets/js/fastsim/runner.js';
import {solveRegionFlow} from '../assets/js/fastsim/sep-flow.js';
import {faultLevels, linearLoad} from '../assets/js/fastsim/sep-short-circuit.js';
import {nodalThevenin, solveNodalFlow} from '../assets/js/power-systems/nodal-flow.js';
import {zipCurrent} from '../assets/js/power-systems/three-phase-flow.js';
import * as c from '../assets/js/core/complex.js';
import {faultCurrents, gridImpedances} from '../assets/js/editor/grid-equivalent.js';
import {checkRegionSettings, compatibility, normalizeRegion} from '../assets/js/editor/regions.js';
import {sepRegionDescriptor} from '../assets/js/editor/region-component.js';
import {C, makeLoader, nearAbs as near} from './helpers/harness.mjs';

const dir = mkdtempSync(join(tmpdir(), 'eevl-short-')), loader = makeLoader(dir);
test.after(() => rmSync(dir, {recursive: true, force: true}));
const W = 2 * Math.PI * 60, S3 = Math.sqrt(3), PH = ['a', 'b', 'c'], DEG = 180 / Math.PI;
const abc = (net, suffix = '') => Object.fromEntries(PH.map((k) => [k + suffix, net + k])), upper = (net) => ({A: net + 'a', B: net + 'b', C: net + 'c'});
const model = (parts, extra = {}) => ({format: 'eevl-fastsim-model', version: 1, name: 't', netlist: {components: parts}, ...extra});
const study = async (parts, o = {}) => {
  const n = normalizeRegion({id: 'SEP1', rect: {x: 0, y: 0, w: 800, h: 400}, members: parts.map((p) => p.id), Sbase: 10e6, representation: 'abc', mode: 'steady', analysis: 'short-circuit', ...o});
  return solveRegionFlow(await resolveComponents(model(parts), {}, {loader}), n.region);
};
const codes = (r) => r.diagnostics.map((d) => d.code), bus = (r, pin) => r.buses.find((b) => b.pins.includes(pin)), el = (r, id) => r.elements.find((e) => e.id === id);
const level = (r, pin) => r.levels.find((l) => l.bus === bus(r, pin).id), wrap = (d) => ((d + 540) % 360 + 360) % 360 - 180;
const balance = (r) => { const t = r.totals, S = Math.hypot(t.source.P, t.source.Q) || 1, f = t.fault ?? {P: 0, Q: 0}, g = t.ground ?? {P: 0, Q: 0}; for (const k of ['P', 'Q']) near((t.source[k] - t.load[k] - t.loss[k] - f[k] - g[k]) / S, 0, 1e-7, k); };

const GRID = {Vn: 13800, Scc: 200e6, xr: 10, z0z1: 2}, LINE = {lineModel: 'series', len: 5, R1: 0.12, L1: 1e-3, R0: 0.35, L0: 3e-3};
const grid = (id, net, p = {}, n = '0') => C(id, 'equivalent_grid', {...abc(net), ...(n ? {n} : {})}, {...GRID, ...p});
const line = (id, a, b, p = {}) => C(id, 'line', {...abc(a), ...abc(b, '2'), ...(p.lineModel === 'pi' ? {g: '0'} : {})}, {...LINE, ...p});
const fault = (id, net, faultType, p = {}) => C(id, 'fault', {...abc(net), n: '0'}, {faultType, Rf: 1e-3, Rg: 0, t_on: 0.05, ...p});
const TH = C('TH', 'constant', {y: 'th'}, {}), load = (id, net, p = {}, n) => C(id, 'cpl_ac3', {...abc(net), theta: 'th', ...(n ? {n} : {})}, {pqmode: 'pq', P: 3e6, Q: 1e6, Imax: 1e5, Vmin: 100, ...p});
const ZW1 = 69000 ** 2 / (10e6 / 3), ZW2 = (13800 / S3) ** 2 / (10e6 / 3);
const TR = {conn1: 'D', conn2: 'Y', n1: 69000, n2: 13800 / S3, r1: 0.0025 * ZW1, ll1: 0.03 * ZW1 / W, r2: 0.0025 * ZW2, ll2: 0.03 * ZW2 / W, lm: 50 * ZW1 / W};

test('barra da rede equivalente: níveis iguais aos das fórmulas de sequência e aos de faultCurrents', async () => {
  const r = await study([grid('EQ', 's')]); assert.ok(r.ok); assert.deepEqual(codes(r), ['flow-no-fault']);
  const l = level(r, 'EQ.a'), f = faultCurrents(gridImpedances({...GRID, fn: 60, xr0: 10}), 13800), Z1 = l.Z1, Z0 = l.Z0, E = 13800 / S3;
  near(l.Scc / 200e6, 1, 1e-9); near(l.three / f.three, 1, 1e-9); near(l.single / f.lineGround, 1, 1e-9); near(l.pair / f.lineLine, 1, 1e-9);
  near(Z1.im / Z1.re, 10, 1e-6); near(c.abs(Z0) / c.abs(Z1), 2, 1e-9);
  // bifásica com terra, por sequência: I1 = E/(Z1 + Z2∥Z0)
  const I1 = c.div(c.make(E), c.add(Z1, c.div(c.mul(Z1, Z0), c.add(Z1, Z0)))), V1 = c.sub(c.make(E), c.mul(I1, Z1)), I2 = c.scale(c.div(V1, Z1), -1), I0 = c.scale(c.div(V1, Z0), -1), a = c.fromPolar(1, 2 * Math.PI / 3), a2 = c.mul(a, a);
  const Ib = c.add(I0, c.add(c.mul(a2, I1), c.mul(a, I2))), Ic = c.add(I0, c.add(c.mul(a, I1), c.mul(a2, I2)));
  near(l.pairGround / Math.max(c.abs(Ib), c.abs(Ic)), 1, 1e-9);
});

test('falta franca desenhada no fim do alimentador: corrente igual ao nível da barra, para cada tipo', async () => {
  const net = [C('EQ', 'equivalent_grid', {...abc('g'), n: '0'}, {Vn: 69000, Scc: 1e9, xr: 10}), C('T', 'transformer3ph', {...upper('g'), ...abc('s'), n: '0'}, TR), line('L', 's', 'x', {lineModel: 'pi', C1: 3e-7, C0: 2e-7, sections: 3}), load('CP', 'x'), C('R1', 'resistor', {p: 'xa', n: '0'}, {R: 300}), TH];
  for (const [types, key] of [[['abc'], 'three'], [['ag', 'bg', 'cg'], 'single'], [['ab', 'bc', 'ca'], 'pair'], [['abg', 'bcg', 'cag'], 'pairGround']]) {
    const top = [];
    for (const type of types) {
      const r = await study([...net, fault('F', 'x', type, {Rf: 1e-6})]); assert.ok(r.ok, JSON.stringify(r.diagnostics)); assert.deepEqual(r.diagnostics, []); balance(r);
      const f = r.faults[0], involved = [...type.replace('g', '')]; assert.equal(f.type, type);
      PH.forEach((k, j) => (involved.includes(k) ? near(bus(r, 'F.a').phases[j].V * (key === 'pair' || key === 'three' ? 0 : 1), 0, 0.05) : near(f.phases[j].I, 0, 1e-3)));
      if (!type.includes('g')) near(f.ground.I, 0, 1e-3);
      top.push(Math.max(...f.phases.map((x) => x.I))); near(top.at(-1) / level(r, 'F.a')[key], 1, top.length === 1 && types.length === 1 ? 1e-5 : 2e-2);
      if (type === types.at(-1)) near(Math.max(...top) / level(r, 'F.a')[key], 1, 1e-5, key);
    }
  }
});

test('ABC e 012: a mesma solução; na falta fase-terra as três correntes de sequência são iguais', async () => {
  const parts = [grid('EQ', 's'), line('L', 's', 'x'), fault('F', 'x', 'ag', {Rf: 0.5, Rg: 1, Lf: 1e-3, Lg: 2e-3})], r = await study(parts), s = await study(parts, {representation: '012'});
  assert.deepEqual(r.faults, s.faults); assert.deepEqual(r.levels, s.levels); const f = r.faults[0];
  for (const k of [0, 2]) { near(f.sequence[k].I, f.sequence[1].I, 1e-6); near(wrap(f.sequence[k].angle - f.sequence[1].angle), 0, 1e-6); } near(f.ground.I, 3 * f.sequence[0].I, 1e-6); near(f.phases[0].I, f.ground.I, 1e-6);
  // I0 = E / (2·Z1 + Z0 + 3·Zf), Thévenin da própria barra
  const l = level(r, 'F.a'), z = c.add(c.add(c.scale(l.Z1, 2), l.Z0), c.scale(c.make(1.5, W * 3e-3), 3)); near(f.sequence[1].I / (13800 / S3 / c.abs(z)), 1, 1e-9);
  near(el(r, 'F').power.P, 1.5 * f.phases[0].I ** 2, 1e-3 * el(r, 'F').power.P); near(bus(r, 'F.a').prefault.phases[0].V, 13800 / S3, 1e-3);
});

test('rede isolada: a falta fase-terra não tem corrente e desloca o neutro', async () => {
  const r = await study([grid('EQ', 's', {}, null), fault('F', 's', 'ag')]); assert.ok(r.ok, JSON.stringify(r.diagnostics));
  const l = level(r, 'EQ.a'), b = bus(r, 'EQ.a'); assert.equal(l.floating, true); assert.equal(l.single, 0); assert.equal(l.Z0, null); near(l.pairGround, l.pair, 1e-9); near(l.pair / l.three, S3 / 2, 1e-9);
  near(r.faults[0].phases[0].I, 0, 1e-3); near(b.phases[0].V, 0, 1e-2); near(b.phases[1].V, 13800, 0.1); near(b.phases[2].V, 13800, 0.1);
});

test('carga vira impedância na tensão pré-falta; geração de potência constante mantém a corrente', async () => {
  const at = async (p) => { const r = await study([grid('EQ', 's'), line('L', 's', 'x'), load('CP', 'x', p), TH, fault('F', 'x', 'abcg', {Rf: 2})]); assert.ok(r.ok); return r; };
  const r = await at({}), b = bus(r, 'F.a'), k = b.phases[0].V / b.prefault.phases[0].V, t = el(r, 'CP').terminals[0]; assert.ok(k < 0.8);
  near(t.P / (3e6 * k * k), 1, 1e-6); near(t.Q / (1e6 * k * k), 1, 1e-6);
  const g = await at({pdir: 'gen', Q: 0}), v = bus(g, 'F.a'), i = el(g, 'CP').terminals[0].phases[0].I; near(i / (1e6 / v.prefault.phases[0].V), 1, 1e-6);
});

// ---- o mesmo desenho em EMT ----
const phasor = (x, dt) => { const N = Math.round(1 / 60 / dt); let re = 0, im = 0; for (let j = x.length - N; j < x.length; j++) { re += x[j] * Math.sin(W * j * dt); im += x[j] * Math.cos(W * j * dt); } return {re: Math.SQRT2 * re / N, im: Math.SQRT2 * im / N}; };
async function compare(parts, flt, points, {tol = 3e-3, deg = 0.2, tStop = 0.5, dt = 1e-5} = {}) {
  const r = await study([...parts, flt]); assert.ok(r.ok, JSON.stringify(r.diagnostics)); balance(r);
  const at = Object.fromEntries(PH.map((k) => [k, `m${k}`]));   // amperímetros em série com a falta
  const meters = [...PH.flatMap((k) => [C(`AM${k}`, 'ammeter', {p: flt.ports[k], n: at[k], i: `i${k}`}), C(`PI${k}`, 'probe', {u: `i${k}`}, {name: `i${k}`})]),
    ...points.flatMap(([net]) => PH.flatMap((k) => [C(`VM${net}${k}`, 'voltmeter', {p: net + k, n: '0', v: `v${net}${k}`}), C(`PR${net}${k}`, 'probe', {u: `v${net}${k}`}, {name: `v${net}${k}`})]))];
  const {signals} = await runModel(model([...parts, {...flt, ports: {...flt.ports, ...at}}, ...meters], {simulation: {decimation: 1, tStop, dt}}), {}, {loader});
  const f = r.faults[0], Imax = Math.max(...f.phases.map((x) => x.I));
  const check = (e, q, base, what) => { const d = Math.hypot(e.re - q.X * Math.cos(q.angle / DEG), e.im - q.X * Math.sin(q.angle / DEG)) / base; assert.ok(d < tol, `${what}: erro fasorial ${d}`); };
  PH.forEach((k, j) => check(phasor(signals[`i${k}`], dt), {X: f.phases[j].I, angle: f.phases[j].angle}, Imax, `corrente ${k}`));
  for (const [net, pin] of points) { const b = bus(r, pin); PH.forEach((k, j) => check(phasor(signals[`v${net}${k}`], dt), {X: b.phases[j].V, angle: b.phases[j].angle}, b.Vnom / S3, `tensão ${net}${k}`)); }
  return r;
}
const feeder = (tr = {}, ports = {n: '0'}) => [C('EQ', 'equivalent_grid', {...abc('g'), n: '0'}, {Vn: 69000, Scc: 1e9, xr: 10}), C('T', 'transformer3ph', {...upper('g'), ...abc('s'), ...ports}, {...TR, ...tr}), line('L', 's', 'x'), C('RL', 'resistor3ph', abc('x'), {R: 60, connection: 'Y'})];
const POINTS = [['g', 'EQ.a'], ['s', 'T.a'], ['x', 'L.a2']];
for (const type of ['ag', 'bc', 'cag', 'abc']) test(`EMT: falta ${type} depois de um transformador Δ–Y`, async () => { await compare(feeder(), fault('F', 'x', type, {Rf: 0.05, Rg: 0.2}), POINTS); });
test('EMT: neutro aterrado por resistor, relógio 5, falta com indutância', async () => { await compare([...feeder({clock: '5'}, {n: 'nn'}), C('RN', 'resistor', {p: 'nn', n: '0'}, {R: 4})], fault('F', 's', 'bg', {Rf: 0.1, Rg: 0.1, Lf: 1e-3, Lg: 5e-4}), POINTS); });
test('EMT: núcleo acoplado Y–Y e linha π não transposta', async () => {
  const Rm = [[0.25, 0.09, 0.08], [0.09, 0.26, 0.09], [0.08, 0.09, 0.25]], Lm = [[2.2e-3, 1.0e-3, 0.8e-3], [1.0e-3, 2.1e-3, 1.0e-3], [0.8e-3, 1.0e-3, 2.2e-3]], Cm = [[1e-8, -2e-9, -1e-9], [-2e-9, 1.1e-8, -2e-9], [-1e-9, -2e-9, 1e-8]];
  await compare([C('EQ', 'equivalent_grid', {...abc('g'), n: '0'}, {Vn: 69000, Scc: 1e9, xr: 10}), C('T', 'transformer3ph', {...upper('g'), ...abc('s'), N: '0', n: '0'}, {...TR, conn1: 'Y', n1: 69000 / S3, r1: TR.r1 / 3, ll1: TR.ll1 / 3, lm: TR.lm / 3, lm0: TR.lm / 60}),
    C('L', 'line', {...abc('s'), ...abc('x', '2'), g: '0'}, {lineModel: 'pi', input: 'matrix', len: 8, Rm, Lm, Cm, sections: 2}), C('RL', 'resistor3ph', abc('x'), {R: 60, connection: 'Y'})], fault('F', 'x', 'abg', {Rf: 0.1, Rg: 0.3}), POINTS);
});

test('carga só reativa vira admitância em qualquer ângulo, também capacitiva, e a corrente cai com a tensão', async () => {
  const vn = 13800 / S3, v = c.make(-3804.346736437203, -6607.952816792777);
  for (const Q of [1e5, -1e5]) for (const at of [v, c.make(vn), c.fromPolar(0.9 * vn, 2)]) {
    const p = {t: [c.make(1), c.make(-1)], u: [c.make(1), c.make(-1)], m: 1, P: 0, Q, vn, zip: null}, l = linearLoad({id: 'C', nodes: ['a', null], parts: [p]}, [{v: at, ...zipCurrent(p, at, 'C', 0)}]);
    near(l.Y[0][0].im / (-Q / c.abs(at) ** 2), 1, 1e-12); near(l.Y[0][0].re, 0, 1e-15); assert.ok(l.J.every((j) => c.abs(j) === 0));
  }
  for (const Q of [1e6, -1e6]) for (const phase of [0, 37, 120]) {
    const r = await study([grid('EQ', 's', {phase}), line('L', 's', 'x'), load('CP', 'x', {perphase: true, conn: 'Y', Pa: 0, Pb: 0, Pc: 0, Qa: Q, Qb: Q, Qc: Q}, '0'), TH, fault('F', 'x', 'abcg', {Rf: 2})]); assert.ok(r.ok);
    const b = bus(r, 'F.a'), k = b.phases[0].V / b.prefault.phases[0].V, t = el(r, 'CP').terminals[0]; assert.ok(k < 0.8); t.phases.forEach((f) => near(f.Q / (Q * k * k), 1, 1e-6)); near(t.phases[1].I / t.phases[0].I, 1, 1e-6);
  }
});

test('geração e carga nula não são caminho para a terra na rede isolada; uma impedância é', async () => {
  const gen = (p = {}) => load('GD', 's', {perphase: true, conn: 'Y', Pa: -1e5, Pb: -1e5, Pc: -1e5, Qa: 0, Qb: 0, Qc: 0, ...p}, '0'), none = load('C0', 's', {perphase: true, conn: 'Y', Pa: 0, Pb: 0, Pc: 0, Qa: 0, Qb: 0, Qc: 0}, '0');
  const alone = level(await study([grid('EQ', 's', {}, null)]), 'EQ.a');
  for (const extra of [gen(), none]) {
    const r = await study([grid('EQ', 's', {}, null), extra, TH, fault('F', 's', 'ag')]); assert.ok(r.ok, JSON.stringify(r.diagnostics)); const l = level(r, 'EQ.a');
    assert.deepEqual([l.floating, l.Z0, l.single], [true, null, 0]); near(l.Z1.im / alone.Z1.im, 1, 1e-9); near(r.faults[0].phases[0].I, 0, 0.01);
  }
  const real = await study([grid('EQ', 's', {}, null), gen(), C('RG', 'resistor3ph', {...abc('s'), n: '0'}, {R: 500, connection: 'Yg'}), TH, fault('F', 's', 'ag')]); assert.ok(real.ok); const l = level(real, 'EQ.a');
  assert.equal(l.floating, false); assert.ok(l.single > 10); near(real.faults[0].phases[0].I / l.single, 1, 1e-3);
  // corrente sem retorno num grupo isolado: não há solução, e nada é escondido na referência artificial
  const push = (Sbase, currents, inner = null) => ({Sbase, nodes: PH.map((id) => ({id, V: inner ? Math.abs(inner[0]) : 100})), elements: [{id: 'Z', nodes: ['a', 'b', 'c'], Y: PH.map((_, i) => PH.map((_q, j) => c.make(i === j ? 2 : -1))), links: [[0, 1, 2]], ...(inner ? {J: inner.map((x) => c.make(x))} : {})}, ...currents.map((I, k) => ({id: 'J' + k, nodes: [PH[k]], Y: [[c.make()]], J: [c.make(I)], links: []}))]});
  for (const Sbase of [1, 1e3, 1e8, 1e9, 1e12]) for (const trios of [[PH], []]) {
    for (const I of [[1], [1, -0.99], [1e-6], [1e5]]) assert.equal(solveNodalFlow(push(Sbase, I), {trios}).singular, true, `${I} com Sbase ${Sbase}`);
    const ok = solveNodalFlow(push(Sbase, [1, -1]), {trios}); assert.equal(ok.converged, true); near(ok.currents.get('Z')[0].re, 1, 1e-9); near(ok.currents.get('Z')[1].re, -1, 1e-9); near(ok.currents.get('Z')[2].re, 0, 1e-9);
    // uma fonte interna grande e equilibrada não esconde a corrente sem retorno
    for (const big of [1e3, 1e5, 1e7]) { const inner = [big, -big, 0]; assert.equal(solveNodalFlow(push(Sbase, [1], inner), {trios}).singular, true); assert.equal(solveNodalFlow(push(Sbase, [], inner), {trios}).converged, true); const back = solveNodalFlow(push(Sbase, [1, 0, -1], inner), {trios}); assert.equal(back.converged, true); near(back.currents.get('Z')[0].re, 1, 1e-6); near(back.currents.get('Z')[2].re, -1, 1e-6); }
  }
});

test('a potência-base não muda nenhum valor físico', async () => {
  const parts = [C('EQ', 'equivalent_grid', {...abc('g'), n: '0'}, {Vn: 69000, Scc: 1e9, xr: 10}), C('T', 'transformer3ph', {...upper('g'), ...abc('s'), n: '0'}, {conn1: 'D', conn2: 'Y', n1: 69000, n2: 13800 / S3, level: 'ideal'}), line('L', 's', 'x'), C('R1', 'resistor', {p: 'xa', n: '0'}, {R: 300}), fault('F', 'x', 'bcg', {Rf: 0.1})];
  const ref = await study(parts);
  for (const Sbase of [500, 1e5, 1e9, 1e12]) {
    const r = await study(parts, {Sbase}); assert.ok(r.ok, JSON.stringify(r.diagnostics));
    r.levels.forEach((l, k) => { assert.equal(l.ideal, false); for (const q of ['three', 'single', 'pair', 'pairGround', 'Scc']) near(l[q] / ref.levels[k][q], 1, 1e-6, `${q} com Sbase ${Sbase}`); });
    near(r.faults[0].ground.I / ref.faults[0].ground.I, 1, 1e-6); near(bus(r, 'F.a').phases[0].V / bus(ref, 'F.a').phases[0].V, 1, 1e-6);
    const one = level(await study([grid('EQ', 's')], {Sbase}), 'EQ.a'); assert.equal(one.ideal, false); near(one.Scc / 200e6, 1, 1e-9);
  }
});

test('fonte ideal: ∞ na barra dela e atrás de elementos ideais; fase-terra conforme o neutro', async () => {
  const src = {flowBus: 'slack'}, ideal = {conn1: 'D', conn2: 'Y', n1: 13800, n2: 380 / S3, level: 'ideal'}, T = (ports, p = {}) => C('T', 'transformer3ph', {...upper('s'), ...abc('w'), ...ports}, {...ideal, ...p});
  for (const Sbase of [500, 10e6, 1e9]) {
    const at = async (parts, pin) => level(await study(parts, {Sbase}), pin), INF = [Infinity, Infinity, Infinity];
    let l = await at([grid('EQ', 's', src), T({n: '0'})], 'T.a'); assert.deepEqual([l.ideal, l.three, l.pair, l.pairGround, l.single], [true, ...INF, Infinity]);
    l = await at([grid('EQ', 's', src, null)], 'EQ.a'); assert.deepEqual([l.ideal, l.three, l.pair, l.pairGround, l.single], [true, ...INF, 0]);
    l = await at([grid('EQ', 's', src), T({n: 'nn'}), C('RN', 'resistor', {p: 'nn', n: '0'}, {R: 2})], 'T.a'); assert.equal(l.ideal, true); near(l.single / (380 / S3 / 2), 1, 1e-4); assert.equal(l.three, Infinity);
    l = await at([grid('EQ', 's', src), T({n: '0'}, {level: 'equivalent', r1: 0, ll1: 0, r2: 1e-3, ll2: 1e-5, lm: 100})], 'T.a'); assert.equal(l.ideal, false); near(l.three / (380 / S3 / Math.hypot(1e-3, W * 1e-5)), 1, 1e-4);
  }
});

test('só uma impedância nula é ideal: impedância pequena dá nível finito, e a falta na fonte ideal isolada não depende da base', async () => {
  const src = {flowBus: 'slack'}, E = 13800 / S3;
  for (const Sbase of [500, 10e6, 1e9]) {
    for (const [type, Rf] of [['abc', 0.01], ['abc', 1e-4], ['bc', 0.01]]) {
      const r = await study([grid('EQ', 's', src, null), fault('F', 's', type, {Rf})], {Sbase}); assert.ok(r.ok, JSON.stringify(r.diagnostics)); near(r.faults[0].phases[1].I / (type === 'abc' ? E / Rf : 13800 / (2 * Rf)), 1, 1e-5, `${type} Rf ${Rf} Sbase ${Sbase}`);
    }
    for (const n of ['0', null]) for (const R of [1e-2, 1e-4, 1e-6]) {
      const r = await study([grid('EQ', 's', src, n), C('RS', 'resistor3ph', {...abc('s'), ...abc('x', '2')}, {role: 'series', R}), load('CP', 'x', {P: 1e6, Q: 0}), TH, fault('F', 'x', 'abc', {Rf: 1})], {Sbase}), l = level(r, 'CP.a');
      assert.ok(r.ok, JSON.stringify(r.diagnostics)); assert.equal(l.ideal, false); near(l.three / (E / R), 1, 1e-3, `R ${R} neutro ${n} Sbase ${Sbase}`); assert.equal(level(r, 'EQ.a').ideal, true); near(r.faults[0].phases[0].I / (E / (1 + R)), 1, 1e-4); near(el(r, 'CP').terminals[0].P / 1e6, 1 / (1 + R) ** 2, 1e-3);
    }
  }
});

test('impedância na linha: pequena dá nível finito e nula é o próprio fio, também com transformador ideal e em qualquer base', async () => {
  const E = 13800 / S3, tr = C('T', 'transformer3ph', {...upper('s'), ...abc('w')}, {conn1: 'D', conn2: 'Y', grounding2: 'solid', n1: 13800, n2: 380 / S3, level: 'ideal'}), wire = (a, b, p) => C('LI', 'line', {...abc(a), ...abc(b, '2')}, {lineModel: 'impedance', fX: 60, ...p});
  for (const Sbase of [500, 10e6, 1e9]) {
    for (const R of [1e-2, 1e-4, 1e-6]) {
      const r = await study([grid('EQ', 's', {flowBus: 'slack'}), wire('s', 'x', {R1t: R}), load('CP', 'x', {P: 1e6, Q: 0}), TH], {Sbase}), l = level(r, 'CP.a'); assert.ok(r.ok, JSON.stringify(r.diagnostics)); assert.equal(l.ideal, false); near(l.three / (E / R), 1, 1e-3, `R ${R} Sbase ${Sbase}`);
      const t = level(await study([grid('EQ', 's'), tr, wire('w', 'x', {R1t: R * 1e-2}), load('CP', 'x', {P: 1e5, Q: 0}), TH], {Sbase}), 'CP.a'), z = R * 1e-2, Zs = 13800 ** 2 / 200e6 * (380 / 13800) ** 2, th = Math.atan(10); near(t.three / (380 / S3 / Math.hypot(z + Zs * Math.cos(th), Zs * Math.sin(th))), 1, 1e-4);
    }
    const a = await study([grid('EQ', 's'), wire('s', 'x', {}), load('CP', 'x'), TH, fault('F', 'x', 'ag')], {Sbase}), b = await study([grid('EQ', 's'), load('CP', 's'), TH, fault('F', 's', 'ag')], {Sbase}); assert.ok(a.ok, JSON.stringify(a.diagnostics)); near(a.faults[0].phases[0].I / b.faults[0].phases[0].I, 1, 1e-9);
  }
});

test('duas faltas desenhadas são aplicadas ao mesmo tempo', async () => {
  const parts = [grid('EQ', 's'), line('L', 's', 'x')], r = await study([...parts, fault('F1', 's', 'ag', {Rf: 1}), fault('F2', 'x', 'bg', {Rf: 1})]);
  assert.ok(r.ok); balance(r); assert.deepEqual(r.faults.map((f) => f.id), ['F1', 'F2']); assert.ok(r.faults[0].phases[0].I > 1e3 && r.faults[1].phases[1].I > 1e3);
  near(el(r, 'EQ').terminals[0].phases[0].I / r.faults[0].phases[0].I, 1, 0.05);
});

test('barra de fonte ideal, falta sem energia e diagnósticos', async () => {
  const slack = await study([grid('EQ', 's', {flowBus: 'slack'}), line('L', 's', 'x')]); assert.equal(level(slack, 'EQ.a').ideal, true); assert.equal(level(slack, 'L.a2').ideal, false);
  const dead = await study([grid('EQ', 's'), C('RX', 'resistor3ph', abc('y'), {R: 5, connection: 'Y'}), fault('F', 'y', 'abc')]); assert.ok(dead.ok); assert.deepEqual(codes(dead).sort(), ['flow-no-fault', 'flow-no-reference']); assert.deepEqual(dead.faults, []);
  for (const [p, code] of [[{control: 'vector'}, 'flow-fault-vector'], [{Rf: 0}, 'flow-parameter'], [{Rg: -1}, 'flow-parameter']]) { const r = await study([grid('EQ', 's'), {...fault('F', 's', 'ag', p), ...(p.control ? {ports: {...abc('s'), n: '0', cmd: 'th'}} : {})}, TH]); assert.equal(r.ok, false); assert.deepEqual(codes(r), [code]); }
  assert.deepEqual(codes(await study([grid('EQ', 's')], {representation: 'positive'})), ['region-fault-needs-abc-012']);
  const flow = await study([grid('EQ', 's'), fault('F', 's', 'ag')], {analysis: 'power-flow'}); assert.deepEqual(codes(flow), ['flow-fault-ignored']); assert.equal(flow.faults, undefined); assert.equal(el(flow, 'F'), undefined);
});

test('configuração da região: curto-circuito disponível em ABC e 012; escolher a análise troca a representação', () => {
  const region = (representation) => ({id: 'A', mode: 'steady', representation, analysis: 'short-circuit', fNom: 60, Sbase: 1e6, Vbase: null});
  for (const rep of ['abc', '012']) assert.deepEqual(checkRegionSettings(region(rep)), []);
  for (const rep of ['positive', 'single']) assert.deepEqual(checkRegionSettings(region(rep)).map((d) => d.code), ['region-fault-needs-abc-012']);
  assert.deepEqual(sepRegionDescriptor.derive({mode: 'steady', representation: 'positive', analysis: 'short-circuit'}, 'analysis'), {set: {representation: 'abc'}});
  assert.deepEqual(sepRegionDescriptor.derive({mode: 'steady', representation: '012', analysis: 'short-circuit'}, 'analysis'), {});
  for (const type of ['fault', 'cpl_ac3']) assert.equal(compatibility(type, region('abc')).ok, true);
});

test('nodalThevenin: divisor conhecido, nó de tensão fixa e grupo sem referência', () => {
  const y = (a, b, z) => { const g = c.div(c.make(1), z), m = c.scale(g, -1); return {id: a + b, nodes: [a, b === '0' ? null : b], Y: [[g, m], [m, g]], links: [[0, 1]]}; };
  const nodes = ['s', 'p', 'u', 'w'].map((id) => ({id, V: 100})), net = {Sbase: 1e3, nodes, fixed: new Map([['s', c.make(100)]]), elements: [y('s', 'p', c.make(0, 2)), y('p', '0', c.make(3)), y('u', 'w', c.make(5))]};
  const [s, p, f] = nodalThevenin(net, [['s'], ['p'], ['u', 'w']]); assert.deepEqual([c.abs(s.Z[0][0]), s.floating, p.floating, f.floating], [0, false, false, true]);
  const z = c.div(c.make(0, 6), c.make(3, 2)); near(p.Z[0][0].re, z.re, 1e-12); near(p.Z[0][0].im, z.im, 1e-12);
  near(c.sub(c.add(f.Z[0][0], f.Z[1][1]), c.add(f.Z[0][1], f.Z[1][0])).re, 5, 1e-12);
  const Z = PH.map((_, i) => PH.map((_q, j) => c.make(0, i === j ? 2 : 1))), v = PH.map((_, k) => c.fromPolar(10, -2 * Math.PI * k / 3)), l = faultLevels(v, Z); near(l.three, 10, 1e-12); near(l.single, 5, 1e-12); near(l.pair, 10 * S3 / 2, 1e-12);
});
