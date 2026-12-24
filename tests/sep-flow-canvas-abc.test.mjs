// Etapa E (docs/SEP-FLOW-CANVAS.md): fluxo ABC e 012 a partir da Região SEP desenhada. Referências independentes: o fluxo de sequência positiva em caso equilibrado, o mesmo desenho em EMT
// (fasor do último ciclo de cada fase) e soluções analíticas.
import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync, rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {resolveComponents, runModel} from '../assets/js/fastsim/runner.js';
import {solveRegionFlow} from '../assets/js/fastsim/sep-flow.js';
import {normalizeRegion} from '../assets/js/editor/regions.js';
import {flowTables} from '../assets/js/editor/region-flow-model.js';
import {C, makeLoader, nearAbs as near} from './helpers/harness.mjs';

const dir = mkdtempSync(join(tmpdir(), 'eevl-flow-abc-')), loader = makeLoader(dir);
test.after(() => rmSync(dir, {recursive: true, force: true}));
const W = 2 * Math.PI * 60, S3 = Math.sqrt(3), PH = ['a', 'b', 'c'], DEG = 180 / Math.PI;
const abc = (net, suffix = '') => Object.fromEntries(PH.map((k) => [k + suffix, net + k])), upper = (net) => ({A: net + 'a', B: net + 'b', C: net + 'c'});
const model = (parts, extra = {}) => ({format: 'eevl-fastsim-model', version: 1, name: 't', netlist: {components: parts}, ...extra});
const flow = async (parts, representation = 'abc', members = parts.map((p) => p.id)) => {
  const n = normalizeRegion({id: 'SEP1', rect: {x: 0, y: 0, w: 800, h: 400}, members, Sbase: 10e6, representation, mode: 'steady', analysis: 'power-flow'}); assert.deepEqual(n.diagnostics, []);
  return solveRegionFlow(await resolveComponents(model(parts), {}, {loader}), n.region);
};
const codes = (r) => r.diagnostics.map((d) => d.code), bus = (r, pin) => r.buses.find((b) => b.pins.includes(pin)), el = (r, id) => r.elements.find((e) => e.id === id);
const wrap = (d) => ((d + 540) % 360 + 360) % 360 - 180;
const balance = (r) => { const t = r.totals, S = Math.hypot(t.source.P, t.source.Q) || 1, g = t.ground ?? {P: 0, Q: 0}; near((t.source.P - t.load.P - t.loss.P - g.P) / S, 0, 1e-7); near((t.source.Q - t.load.Q - t.loss.Q - g.Q) / S, 0, 1e-7); };

const GRID = {Vn: 69000, Scc: 1e9, xr: 10}, LINE = {lineModel: 'series', len: 5, R1: 0.12, L1: 1e-3, R0: 0.35, L0: 3e-3};
const grid = (id, net, p = {}, n = '0') => C(id, 'equivalent_grid', {...abc(net), ...(n ? {n} : {})}, {Vn: 13800, Scc: 200e6, xr: 10, ...p});
const line = (id, a, b, p = {}) => C(id, 'line', {...abc(a), ...abc(b, '2'), ...(p.lineModel === 'pi' ? {g: '0'} : {})}, {...LINE, ...p});
const TH = C('TH', 'constant', {y: 'th'}, {});   // o ângulo externo não entra no fluxo
const load = (id, net, p = {}, n) => C(id, 'cpl_ac3', {...abc(net), theta: 'th', ...(n ? {n} : {})}, {pqmode: 'pq', P: 3e6, Q: 1e6, Imax: 1e5, Vmin: 100, ...p});
const PER = {perphase: true, Pa: 0.6e6, Qa: 0.2e6, Pb: 1.2e6, Qb: 0.5e6, Pc: 1.5e6, Qc: 0.1e6};
const ZW1 = 69000 ** 2 / (10e6 / 3), ZW2 = (13800 / S3) ** 2 / (10e6 / 3);
const TR = {conn1: 'D', conn2: 'Y', n1: 69000, n2: 13800 / S3, r1: 0.0025 * ZW1, ll1: 0.03 * ZW1 / W, r2: 0.0025 * ZW2, ll2: 0.03 * ZW2 / W, lm: 50 * ZW1 / W};

test('caso equilibrado: ABC e 012 iguais à sequência positiva em barras, terminais e totais', async () => {
  const parts = [C('EQ', 'equivalent_grid', {...abc('g'), n: '0'}, GRID), C('T', 'transformer3ph', {...upper('g'), ...abc('s'), n: '0'}, {...TR, clock: '5', tap: 1.03}), line('L', 's', 'x', {lineModel: 'pi', C1: 3e-7, C0: 2e-7, sections: 3}),
    load('CP', 'x'), load('CY', 'x', {conn: 'Y', P: 1e6, Q: 2e5}, '0'), C('CB', 'capacitor3ph', abc('s'), {C: 5e-6, connection: 'D'}), C('RL', 'resistor3ph', abc('x'), {R: 400, connection: 'Y'}), TH];
  const p = await flow(parts, 'positive'); assert.ok(p.ok, JSON.stringify(p.diagnostics));
  for (const rep of ['abc', '012']) {
    const r = await flow(parts, rep); assert.ok(r.ok, JSON.stringify(r.diagnostics)); assert.deepEqual(r.diagnostics, []); balance(r);
    for (const b of r.buses) { const q = p.buses.find((x) => x.id === b.id); near(b.V / q.V, 1, 1e-7, b.id); near(wrap(b.angle - q.angle), 0, 1e-5); near(b.unbalance, 0, 1e-8); b.phases.forEach((f, k) => { near(f.V * S3 / q.V, 1, 1e-7); near(wrap(f.angle - q.angle + 120 * k), 0, 1e-5); }); }
    for (const e of r.elements) e.terminals.forEach((t, k) => { const q = el(p, e.id).terminals[k]; near(t.P, q.P, 5); near(t.Q, q.Q, 5); near(t.phases[1].I, q.I, 1e-3); near(t.sequence[1].P, q.P, 5); });
    for (const k of ['source', 'load', 'loss']) { near(r.totals[k].P, p.totals[k].P, 5); near(r.totals[k].Q, p.totals[k].Q, 5); }
  }
});

// ---- o mesmo desenho em EMT, fase a fase ----
const phasor = (x, dt) => { const N = Math.round(1 / 60 / dt); let re = 0, im = 0; for (let j = x.length - N; j < x.length; j++) { re += x[j] * Math.sin(W * j * dt); im += x[j] * Math.cos(W * j * dt); } return {re: Math.SQRT2 * re / N, im: Math.SQRT2 * im / N}; };
async function compare(parts, points, {tol = 2e-3, deg = 0.15, tStop = 0.4, dt = 1e-5, phase = 0, flowParts = parts} = {}) {
  const r = await flow(flowParts); assert.ok(r.ok, JSON.stringify(r.diagnostics)); balance(r);
  const meters = points.flatMap(([net]) => PH.flatMap((k) => [C(`VM${net}${k}`, 'voltmeter', {p: net + k, n: '0', v: `v${net}${k}`}), C(`PR${net}${k}`, 'probe', {u: `v${net}${k}`}, {name: `v${net}${k}`})]));
  const {signals} = await runModel(model([...parts, ...meters], {simulation: {decimation: 1, tStop, dt}}), {}, {loader});
  for (const [net, pin] of points) PH.forEach((k, j) => {
    const e = phasor(signals[`v${net}${k}`], dt), f = bus(r, pin).phases[j], V = Math.hypot(e.re, e.im);
    near(V / f.V, 1, tol, `|V| ${net}${k}: EMT ${V}, fluxo ${f.V}`); near(wrap(Math.atan2(e.im, e.re) * DEG - phase - f.angle), 0, deg, `ângulo ${net}${k}`);
  });
  return r;
}
const Rs = (id, net, R) => PH.filter((_, k) => R[k]).map((k, j) => C(`${id}${j}`, 'resistor', {p: net + k, n: '0'}, {R: R[PH.indexOf(k)]}));
const feeder = (tr, extra, ports = {n: '0'}) => [C('EQ', 'equivalent_grid', {...abc('g'), n: '0'}, GRID), C('T', 'transformer3ph', {...upper('g'), ...abc('s'), ...ports}, {...TR, ...tr}), line('L', 's', 'x'), ...extra];

test('EMT: Δ–Y com resistores monofásicos desiguais', async () => { const r = await compare(feeder({}, Rs('R', 'x', [60, 150, 0])), [['g', 'EQ.a'], ['s', 'T.a'], ['x', 'L.a2']]); assert.ok(bus(r, 'L.a2').unbalance > 0.005); });
test('EMT: relógio 5 e neutro aterrado por resistor', async () => {
  const r = await compare([...feeder({clock: '5'}, Rs('R', 'x', [60, 150, 400]), {n: 'nn'}), C('RN', 'resistor', {p: 'nn', n: '0'}, {R: 8})], [['s', 'T.a'], ['x', 'L.a2']]);
  const t = el(r, 'RN').terminals[0]; assert.ok(t.I > 10); near(t.P, 8 * t.I ** 2, 1e-3);
});
test('EMT: linha π não transposta (matrizes) com carga equilibrada desequilibra as tensões', async () => {
  const Rm = [[0.25, 0.09, 0.08], [0.09, 0.26, 0.09], [0.08, 0.09, 0.25]], Lm = [[2.2e-3, 1.0e-3, 0.8e-3], [1.0e-3, 2.1e-3, 1.0e-3], [0.8e-3, 1.0e-3, 2.2e-3]], Cm = [[1e-8, -2e-9, -1e-9], [-2e-9, 1.1e-8, -2e-9], [-1e-9, -2e-9, 1e-8]];
  const r = await compare([grid('EQ', 's'), C('L', 'line', {...abc('s'), ...abc('x', '2'), g: '0'}, {lineModel: 'pi', input: 'matrix', len: 15, Rm, Lm, Cm, sections: 2}), C('RL', 'resistor3ph', abc('x'), {R: 60, connection: 'Y'})], [['s', 'EQ.a'], ['x', 'RL.a']]);
  assert.ok(bus(r, 'RL.a').unbalance > 2e-3);
});
test('EMT: Y–Y com núcleo acoplado (lm0) e linha π em 2 trechos', async () => {
  await compare([C('EQ', 'equivalent_grid', {...abc('g'), n: '0'}, {...GRID, z0z1: 2}), C('T', 'transformer3ph', {...upper('g'), ...abc('s'), N: '0', n: '0'}, {...TR, conn1: 'Y', n1: 69000 / S3, r1: TR.r1 / 3, ll1: TR.ll1 / 3, lm: TR.lm / 3, lm0: TR.lm / 60}),
    line('L', 's', 'x', {lineModel: 'pi', len: 20, C1: 3e-7, C0: 1.5e-7, sections: 2}), ...Rs('R', 'x', [60, 150, 400])], [['g', 'EQ.a'], ['s', 'T.a'], ['x', 'L.a2']]);
});
test('EMT: terciário em Δ e carga entre duas fases', async () => {
  const ZW3 = 4160 ** 2 / (10e6 / 3);
  await compare([C('EQ', 'equivalent_grid', {...abc('g'), n: '0'}, GRID), C('T', 'transformer3ph', {...upper('g'), ...abc('s'), N: '0', n: '0', t1: 'ta', t2: 'tb', t3: 'tc'}, {...TR, windings: '3', conn1: 'Y', n1: 69000 / S3, r1: TR.r1 / 3, ll1: TR.ll1 / 3, lm: TR.lm / 3, conn3: 'D', n3: 4160, r3: 0.0025 * ZW3, ll3: 0.03 * ZW3 / W}),
    C('RT', 'resistor3ph', abc('t'), {R: 30, connection: 'Y'}), C('RG', 'resistor3ph', {...abc('t'), n: '0'}, {R: 1e6, connection: 'Yg'}), C('R1', 'resistor', {p: 'sa', n: 'sb'}, {R: 90})], [['g', 'EQ.a'], ['s', 'T.a']]);
});
for (const [name, p, n] of [['Y aterrada por fase', {...PER, conn: 'Y'}, '0'], ['Δ por fase', PER], ['Y com ZIP por fase', {...PER, conn: 'Y', loadModel: 'zip', V0: 13800 * Math.SQRT2 / S3, zp: 0.5, ip: 0.3, zq: 0.4, iq: 0.2}, '0']])
  test(`EMT: carga de potência constante em ${name}`, async () => {
    // no EMT os três ramos usam o mesmo θ (o da fase a) com ±120°: se a tensão do ramo está adiantada de δ, ele absorve S·e^{jδ}. O fluxo de comparação recebe essa potência; no ZIP, fica a tolerância.
    // O capacitor mantém a tensão da barra contínua: a carga é uma fonte de corrente atrás de indutores.
    const parts = (off, q = p) => [grid('EQ', 's', {phase: 90}), line('L', 's', 'x'), C('CX', 'capacitor3ph', {...abc('x'), n: '0'}, {C: 2e-5, connection: 'Yg'}), load('CP', 'x', q, n),
      C('TR', 'ramp', {y: 'wt'}, {slope: W, t0: 0}), C('TO', 'constant', {y: 'o'}, {value: off}), C('TS', 'sum', {u1: 'wt', u2: 'o', y: 'th'}, {signs: '++'})];
    const first = await flow(parts(0)), angle = bus(first, 'CP.a').angle / DEG, zip = !!p.loadModel;
    { const t = el(first, 'CP').terminals[0]; if (!zip) { near(t.P, 3.3e6, 1); near(t.Q, 0.8e6, 1); } }
    let q = {...p};
    if (!zip) for (let k = 0, r = first; k < 6; k++) {
      const v = bus(r, 'CP.a').phases.map((x) => [x.V * Math.cos(x.angle / DEG), x.V * Math.sin(x.angle / DEG)]);
      q = {...p, ...Object.fromEntries(['a', 'b', 'c'].flatMap((m, i) => {
        const w = n ? v[i] : v[i].map((x, c) => x - v[(i + 1) % 3][c]), d = (Math.atan2(w[1], w[0]) * DEG - angle * DEG + 120 * i - (n ? 0 : 30)) / DEG, [P, Q] = [p['P' + m], p['Q' + m]];
        return [['P' + m, P * Math.cos(d) - Q * Math.sin(d)], ['Q' + m, P * Math.sin(d) + Q * Math.cos(d)]];
      }))};
      r = await flow(parts(0, q));
    }
    await compare(parts(angle), [['s', 'EQ.a'], ['x', 'CP.a']], {tol: zip ? 6e-3 : 5e-4, deg: zip ? 0.2 : 0.05, phase: 90, tStop: 0.6, flowParts: parts(0, q)});
  });

test('neutros isolados: a rede flutuante tem solução, sem corrente de sequência zero', async () => {
  const r = await flow([grid('EQ', 's', {}, null), C('RL', 'resistor3ph', abc('s'), {R: 50, connection: 'Y'}), C('R1', 'resistor', {p: 'sa', n: 'sb'}, {R: 70})]);
  assert.ok(r.ok, JSON.stringify(r.diagnostics)); balance(r); near(bus(r, 'EQ.a').sequence[0].V, 0, 1e-6); near(el(r, 'EQ').terminals[0].sequence[0].I, 0, 1e-6);
});

test('fonte de tensão fixa com carga monofásica: corrente analítica só na fase a', async () => {
  const r = await flow([grid('EQ', 's', {flowBus: 'slack', phase: 30}), C('XL', 'inductor3ph', {...abc('s'), ...abc('x', '2')}, {role: 'series', L: 5e-3}), C('R1', 'resistor', {p: 'xa', n: '0'}, {R: 40})]);
  assert.ok(r.ok, JSON.stringify(r.diagnostics)); const I = 13800 / S3 / Math.hypot(40, W * 5e-3), t = el(r, 'EQ').terminals[0];
  near(t.phases[0].I, I, 1e-3); near(t.phases[1].I, 0, 1e-6); near(-t.P, 40 * I * I, 1); near(bus(r, 'EQ.a').phases[0].angle, 0, 1e-9); near(t.sequence[0].I, I / 3, 1e-3);
});

test('carga trifásica em dq (Δ sem carga por fase): corrente equilibrada e potência exata sob tensão desequilibrada', async () => {
  const r = await flow([grid('EQ', 's', {Scc: 60e6}), load('CP', 's', {Imax: 1e5}), C('R1', 'resistor', {p: 'sa', n: '0'}, {R: 30}), TH]);
  assert.ok(r.ok, JSON.stringify(r.diagnostics)); const t = el(r, 'CP').terminals[0]; assert.ok(bus(r, 'EQ.a').unbalance > 0.01);
  near(t.P, 3e6, 1); near(t.Q, 1e6, 1); near(t.sequence[2].I, 0, 1e-6); near(t.phases[0].I, t.phases[2].I, 1e-6);
});

test('tabelas: uma linha por fase em ABC e por sequência em 012, elemento monofásico só com o total', async () => {
  const parts = [grid('EQ', 's', {flowBus: 'slack'}), C('R1', 'resistor', {p: 'sa', n: '0'}, {R: 40})], units = {voltage: 'kV', power: 'MVA'};
  const t = flowTables({representation: 'abc', Sbase: 10e6, units}, await flow(parts)), s = flowTables({representation: '012', Sbase: 10e6, units}, await flow(parts, '012'));
  assert.ok(t.byPhase); assert.deepEqual(t.buses[0].rows.map((x) => [x.phase, x.V, x.pu]), [['a', '7.967 kV', '1.000 pu'], ['b', '7.967 kV', '1.000 pu'], ['c', '7.967 kV', '1.000 pu']]); assert.equal(t.buses[0].unbalance, '0 %');
  assert.deepEqual(t.terminals.find((x) => x.element === 'EQ').rows.map((x) => [x.phase, x.P, x.I]), [['a', '1.587', '199.2'], ['b', '0', '0'], ['c', '0', '0']]);
  const one = t.terminals.find((x) => x.element === 'R1'); assert.equal(one.rows, undefined); assert.deepEqual([one.P, one.I], ['1.587', '199.2']);
  assert.deepEqual(s.buses[0].rows.map((x) => [x.phase, x.V]), [['0', '0 kV'], ['1', '7.967 kV'], ['2', '0 kV']]);
});

test('diagnósticos próprios do circuito por fase', async () => {
  const pv = await flow([grid('EQ', 's'), line('L', 's', 'x'), grid('G', 'x', {flowBus: 'pv'})]); assert.equal(pv.ok, false); assert.deepEqual(codes(pv), ['flow-pv-abc']);
  const out = await flow([grid('EQ', 's', {}, 'nn'), C('RN', 'resistor', {p: 'nn', n: '0'}, {R: 1})], 'abc', ['EQ']); assert.deepEqual(codes(out), ['flow-boundary']);
  const two = await flow([grid('EQ', 's'), line('L', 's', 'x'), C('R1', 'resistor', {p: 'sa', n: 'xa'}, {R: 1})]); assert.ok(codes(two).includes('flow-unsupported'));
  const lim = await flow([grid('EQ', 's'), load('CP', 's', {...PER, conn: 'Y', Imax: 200}, '0'), TH]); assert.ok(lim.ok); assert.deepEqual(codes(lim), ['flow-load-limit']);
  const none = await flow([grid('EQ', 's'), load('CP', 's', {...PER, conn: 'Y', Pa: 5e9}, '0'), TH]); assert.equal(none.ok, false); assert.deepEqual([none.buses, none.totals], [[], null]);
});
