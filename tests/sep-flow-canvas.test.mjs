// Etapa D (docs/SEP-FLOW-CANVAS.md): fluxo de potência a partir da Região SEP desenhada. Referências independentes: solução analítica de duas barras e o mesmo circuito em EMT (fasor do último ciclo).
import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync, rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {resolveComponents, runModel} from '../assets/js/fastsim/runner.js';
import {cascadePi, regionFlowNetwork} from '../assets/js/fastsim/sep-flow-network.js';
import {solveRegionFlow} from '../assets/js/fastsim/sep-flow.js';
import {normalizeRegion} from '../assets/js/editor/regions.js';
import {createDocument, createRegistry} from '../assets/js/editor/document.js';
import {createCommandStack} from '../assets/js/editor/commands.js';
import {fastsimDomain} from '../assets/js/editor/domains/fastsim.js';
import {flowLabelPlan, flowSignature, flowTables, formatFlowAngle, formatFlowPower, formatFlowVoltage} from '../assets/js/editor/region-flow-model.js';
import {C, makeLoader, nearAbs as near} from './helpers/harness.mjs';

const dir = mkdtempSync(join(tmpdir(), 'eevl-flow-')), loader = makeLoader(dir);
test.after(() => rmSync(dir, {recursive: true, force: true}));
const W = 2 * Math.PI * 60, S3 = Math.sqrt(3), PH = ['a', 'b', 'c'];
const abc = (net, suffix = '') => Object.fromEntries(PH.map((k) => [k + suffix, net + k]));
const upper = (net) => ({A: net + 'a', B: net + 'b', C: net + 'c'});
const model = (parts, extra = {}) => ({format: 'eevl-fastsim-model', version: 1, name: 't', netlist: {components: parts}, ...extra});
const regionOf = (parts, o = {}) => { const r = normalizeRegion({id: 'SEP1', rect: {x: 0, y: 0, w: 800, h: 400}, members: parts.map((p) => p.id), Sbase: 10e6, ...o}); assert.deepEqual(r.diagnostics, []); return r.region; };
const flow = async (parts, o = {}, extra = {}) => solveRegionFlow(await resolveComponents(model(parts, extra), {}, {loader}), regionOf(o.members ? parts.filter((p) => o.members.includes(p.id)) : parts, o.region));
const codes = (r) => r.diagnostics.map((d) => d.code);
const bus = (r, pin) => r.buses.find((b) => b.pins.includes(pin)), el = (r, id) => r.elements.find((e) => e.id === id);

const GRID = {Vn: 69000, Scc: 1e9, xr: 10}, LINE = {lineModel: 'series', len: 5, R1: 0.12, L1: 1e-3, R0: 0.35, L0: 3e-3};
const LOAD = {pqmode: 'pq', P: 4e6, Q: 1.5e6, Imax: 1e4, Vmin: 100};

test('duas barras: solução analítica da carga de potência constante atrás de Rs + jXs', async () => {
  const r = await flow([C('EQ', 'equivalent_grid', {...abc('s'), n: '0'}, {Vn: 13800, Scc: 100e6, xr: 5}), C('CP', 'cpl_ac3', {...abc('s'), theta: 'th'}, LOAD), C('TH', 'constant', {y: 'th'}, {})]);
  assert.ok(r.ok, JSON.stringify(r.diagnostics)); assert.deepEqual(r.diagnostics, []);
  // |V|⁴ + (2(RP + XQ) − E²)|V|² + |Z|²|S|² = 0 (raiz alta)
  const Z = 13800 ** 2 / 100e6, R = Z / Math.sqrt(26), X = 5 * R, b = 2 * (R * LOAD.P + X * LOAD.Q) - 13800 ** 2, V2 = (-b + Math.sqrt(b * b - 4 * Z * Z * (LOAD.P ** 2 + LOAD.Q ** 2))) / 2;
  const B = bus(r, 'CP.a'); near(B.V, Math.sqrt(V2), 1e-4);
  near(B.angle, Math.atan2(-(X * LOAD.P - R * LOAD.Q), V2 + R * LOAD.P + X * LOAD.Q) * 180 / Math.PI, 1e-7);
  const g = el(r, 'EQ').terminals[0], l = el(r, 'CP').terminals[0];
  near(g.P, -LOAD.P, 1e-2); near(g.Q, -LOAD.Q, 1e-2); near(l.P, LOAD.P, 1e-2); near(l.I, Math.hypot(LOAD.P, LOAD.Q) / (S3 * B.V), 1e-6);
});

// ---- o mesmo desenho em EMT ----
const phasor = (x, dt) => { const N = Math.round(1 / 60 / dt); let re = 0, im = 0; for (let j = x.length - N; j < x.length; j++) { re += x[j] * Math.sin(W * j * dt); im += x[j] * Math.cos(W * j * dt); } return {re: Math.SQRT2 * re / N, im: Math.SQRT2 * im / N}; };
async function emt(parts, points, sim) {
  const meters = points.flatMap(([name, net]) => [C(`VM${name}`, 'voltmeter', {p: `${net}a`, n: '0', v: `v${name}`}), C(`PR${name}`, 'probe', {u: `v${name}`}, {name: `v${name}`})]);
  const {signals} = await runModel(model([...parts, ...meters], {simulation: {decimation: 1, ...sim}}), {}, {loader});
  return Object.fromEntries(points.map(([name]) => [name, phasor(signals[`v${name}`], sim.dt)]));
}
const ZW1 = 69000 ** 2 / (10e6 / 3), ZW2 = (13800 / S3) ** 2 / (10e6 / 3);
const TR = {conn1: 'D', conn2: 'Y', n1: 69000, n2: 13800 / S3, r1: 0.0025 * ZW1, ll1: 0.03 * ZW1 / W, r2: 0.0025 * ZW2, ll2: 0.03 * ZW2 / W, lm: 50 * ZW1 / W};
const feeder = (tr = {}, line = {}) => [C('EQ', 'equivalent_grid', {...abc('g'), n: '0'}, GRID), C('T', 'transformer3ph', {...upper('g'), ...abc('s'), n: '0'}, {...TR, ...tr}),
  C('L', 'line', {...abc('s'), ...abc('x', '2'), ...(line.lineModel === 'pi' ? {g: '0'} : {})}, {...LINE, ...line}), C('RL', 'resistor3ph', abc('x'), {input: 'power', Pn: 5e6, Vn: 13800, connection: 'Y'}),
  C('XL', 'inductor3ph', abc('x'), {input: 'power', Qn: 2e6, Vn: 13800, fnom: 60, connection: 'D', rpar: 1e8}), C('CB', 'capacitor3ph', abc('x'), {C: 5e-6, rser: 1, connection: 'Yg'}, {})].map((p) => (p.id === 'CB' ? {...p, ports: {...p.ports, n: '0'}} : p));
for (const [name, tr, line] of [['Δ–Y com linha série', {}, {}], ['relógio 5 e tap', {clock: '5', tap: 1.05}, {}], ['Y–Y e linha π em 3 trechos', {conn1: 'Y', n1: 69000 / S3, r1: 0.0025 * ZW1 / 3, ll1: 0.03 * ZW1 / 3 / W, lm: 50 * ZW1 / 3 / W}, {lineModel: 'pi', len: 12, C1: 3e-7, C0: 2e-7, sections: 3}]]) {
  test(`alimentador ${name}: módulo e ângulo iguais aos do EMT`, async () => {
    const parts = feeder(tr, line), all = tr.conn1 === 'Y' ? parts.map((p) => (p.id === 'T' ? {...p, ports: {...p.ports, N: '0'}} : p)) : parts, r = await flow(all);
    assert.ok(r.ok, JSON.stringify(r.diagnostics)); assert.deepEqual(codes(r), []);
    const v = await emt(all, [['g', 'g'], ['s', 's'], ['x', 'x']], {tStop: 0.5, dt: 2e-5});
    for (const [k, pin] of [['g', 'EQ.a'], ['s', 'T.a'], ['x', 'RL.a']]) {
      const B = bus(r, pin), E = Math.hypot(v[k].re, v[k].im) * S3, ang = Math.atan2(v[k].im, v[k].re) * 180 / Math.PI;
      near(E / B.V, 1, 2e-3, `|V| ${k}`); near(((ang - B.angle + 540) % 360) - 180, 0, 0.15, `ângulo ${k}: ${ang} e ${B.angle}`);
    }
    const t = r.totals; near(t.source.P - t.load.P - t.loss.P, 0, 1e-2); near(t.source.Q - t.load.Q - t.loss.Q, 0, 1e-2); assert.ok(t.loss.P > 0);
  });
}

// ---- fontes que fixam a tensão da barra, laços e elementos ----
const grid = (id, net, p = {}) => C(id, 'equivalent_grid', {...abc(net), n: '0'}, {...GRID, Vn: 13800, Scc: 200e6, ...p});
const load = (id, net, p = {}) => [C(id, 'cpl_ac3', {...abc(net), theta: `th${id}`}, {...LOAD, ...p}), C(`K${id}`, 'constant', {y: `th${id}`}, {})];
const line = (id, a, b, p = {}) => C(id, 'line', {...abc(a), ...abc(b, '2')}, {...LINE, ...p});
const balance = (r) => { const t = r.totals; near(t.source.P - t.load.P - t.loss.P, 0, 1e-1); near(t.source.Q - t.load.Q - t.loss.Q, 0, 1e-1); };

test('rede como barra PV: P e tensão pedidos, limite de Q ativo e carga na mesma barra fora do limite', async () => {
  const parts = (p) => [grid('EQ', 's'), line('L', 's', 'x'), grid('G', 'x', {flowBus: 'pv', Vset: 1.01, Pg: 2e6, ...p}), ...load('CP', 'x')];
  const free = await flow(parts({})); assert.ok(free.ok, JSON.stringify(free.diagnostics)); balance(free);
  near(bus(free, 'G.a').V, 1.01 * 13800, 1e-3); near(el(free, 'G').terminals[0].P, -2e6, 1);
  const q = -el(free, 'G').terminals[0].Q; assert.ok(q > 1e6);
  const tight = await flow(parts({Qmin: -1e6, Qmax: 1e6})); assert.ok(tight.ok); balance(tight);
  near(-el(tight, 'G').terminals[0].Q, 1e6, 1); assert.ok(bus(tight, 'G.a').V < 1.01 * 13800);
  assert.deepEqual(tight.limits.map((l) => [l.element, l.bound]), [['G', 'max']]); assert.ok(codes(tight).includes('flow-q-limit'));
  const loose = await flow(parts({Qmin: -1.1 * q, Qmax: 1.1 * q})); assert.deepEqual(loose.limits, []); near(bus(loose, 'G.a').V, bus(free, 'G.a').V, 1e-3);
});

test('duas fontes na mesma ilha: a potência circula com a diferença de ângulo; V fixa em duas fontes na mesma barra é recusada', async () => {
  const r = await flow([grid('E1', 's', {flowBus: 'slack'}), line('L', 's', 'x'), grid('E2', 'x', {flowBus: 'slack', phase: -2})]);
  assert.ok(r.ok, JSON.stringify(r.diagnostics)); assert.equal(r.islands.length, 1); balance(r);
  // P = (V²/|Z|²)(R(1 − cos δ) + X sen δ)
  const R = 0.6, X = W * 5e-3, d = 2 * Math.PI / 180, P = 13800 ** 2 / (R * R + X * X) * (R * (1 - Math.cos(d)) + X * Math.sin(d));
  near(-el(r, 'E1').terminals[0].P / P, 1, 1e-8); near(bus(r, 'E2.a').angle, -2, 1e-9);
  assert.ok(codes(await flow([grid('E1', 's', {flowBus: 'slack'}), grid('E2', 's', {flowBus: 'pv'})])).includes('flow-two-sources'));
});

test('transformadores em paralelo com taps diferentes: corrente de circulação pela diferença de relação', async () => {
  const tr = (id, tap) => C(id, 'transformer3ph', {...upper('g'), ...abc('s'), n: '0'}, {...TR, tap, lm: 1e6});
  const r = await flow([C('EQ', 'equivalent_grid', {...abc('g'), n: '0'}, {...GRID, flowBus: 'slack'}), tr('T1', 1), tr('T2', 1.02)]);
  assert.ok(r.ok, JSON.stringify(r.diagnostics)); balance(r);
  const s1 = el(r, 'T1').terminals[1], s2 = el(r, 'T2').terminals[1]; near((s1.P + s2.P) / s1.P, 0, 1e-3); near((s1.Q + s2.Q) / s1.Q, 0, 1e-3);
  // malha: ΔE = E·0,02 sobre a soma das impedâncias vistas do secundário
  const z = Math.hypot(0.0025, 0.03) * 2 * (13800 ** 2) / 10e6, I = 0.02 * 13800 / S3 / (2 * z); near(s1.I / I, 1, 0.03);
});

test('transformador de três enrolamentos: cada lado na sua tensão e balanço fechado', async () => {
  const ZW3 = 4160 ** 2 / (10e6 / 3);
  const T = C('T', 'transformer3ph', {...upper('g'), ...abc('s'), n: '0', t1: 'ta', t2: 'tb', t3: 'tc'}, {...TR, windings: '3', conn3: 'D', n3: 4160, r3: 0.0025 * ZW3, ll3: 0.03 * ZW3 / W});
  const r = await flow([C('EQ', 'equivalent_grid', {...abc('g'), n: '0'}, GRID), T, ...load('CS', 's'), ...load('CT', 't', {P: 1e6, Q: 2e5})]);
  assert.ok(r.ok, JSON.stringify(r.diagnostics)); balance(r); assert.equal(el(r, 'T').terminals.length, 3);
  assert.ok(Math.abs(bus(r, 'CT.a').V / 4160 - 1) < 0.05); near(Math.abs(bus(r, 'CS.a').angle - bus(r, 'CT.a').angle), 30, 1.5);
  near(-el(r, 'T').terminals[2].P, 1e6, 1);
});

test('banco em série e carga ZIP de impedância constante valem como um divisor de tensão', async () => {
  const V0 = 13800 * Math.SQRT2 / S3, P = 4e6;
  const r = await flow([grid('EQ', 's', {flowBus: 'slack'}), C('XS', 'inductor3ph', {...abc('s'), ...abc('x', '2')}, {role: 'series', L: 10e-3, rser: 0, rpar: 0}),
    ...load('CP', 'x', {P, Q: 0, loadModel: 'zip', V0, zp: 1, ip: 0, zq: 1, iq: 0})]);
  assert.ok(r.ok, JSON.stringify(r.diagnostics)); balance(r);
  const R = 13800 ** 2 / P, X = W * 10e-3, V = 13800 * R / Math.hypot(R, X); near(bus(r, 'CP.a').V / V, 1, 1e-7); near(el(r, 'CP').terminals[0].P / (V * V / R), 1, 1e-7);
});

test('ilha sem fonte sai do cálculo com aviso; sem nenhuma fonte, erro', async () => {
  const r = await flow([grid('EQ', 's'), ...load('CP', 's'), ...load('CQ', 'z')]);
  assert.ok(r.ok); assert.ok(codes(r).includes('flow-no-reference')); assert.equal(bus(r, 'CQ.a').live, false); assert.equal(bus(r, 'CQ.a').V, null); assert.equal(el(r, 'CQ').terminals[0].P, null);
  const none = await flow(load('CP', 's')); assert.equal(none.ok, false); assert.deepEqual(codes(none), ['flow-no-source']); assert.deepEqual(none.buses, []);
});

test('sem solução não há valores', async () => {
  const r = await flow([grid('EQ', 's'), ...load('CP', 's', {P: 5e9, Q: 0})]);
  assert.equal(r.ok, false); assert.ok(codes(r).includes('flow-not-converged')); assert.deepEqual([r.buses, r.elements, r.totals], [[], [], null]);
});

test('diagnósticos do que o fluxo não representa', async () => {
  const has = async (code, parts, o) => { const r = await flow(parts, o); assert.ok(codes(r).includes(code), `${code}: ${codes(r)}`); return r; };
  const base = [grid('EQ', 's'), ...load('CP', 's')];
  await has('flow-empty', [C('K', 'constant', {y: 'k'}, {})]);
  await has('flow-frequency', [grid('EQ', 's', {f: 50}), ...load('CP', 's')]);
  await has('flow-phase-order', [grid('EQ', 's'), C('R1', 'resistor3ph', {a: 'sb', b: 'sa', c: 'sc'}, {R: 10})]);
  await has('flow-phase-short', [grid('EQ', 's'), C('R1', 'resistor3ph', {a: 'sa', b: 'sa', c: 'sc'}, {R: 10})]);
  await has('flow-phase-grounded', [grid('EQ', 's'), C('R1', 'resistor3ph', {a: '0', b: 'sb', c: 'sc'}, {R: 10})]);
  await has('flow-unsupported', [...base, C('R1', 'resistor', {p: 'sa', n: '0'}, {R: 100})]);
  await has('flow-boundary', [...base, C('R1', 'resistor3ph', abc('s'), {R: 100})], {members: ['EQ', 'CP']});
  await has('flow-parameter', [grid('EQ', 's', {flowBus: 'pv', Qmin: 2e6, Qmax: 1e6}), ...load('CP', 's')]);
  await has('flow-load-limit', [grid('EQ', 's'), ...load('CP', 's', {Imax: 10})]);
  const un = await has('flow-unbalanced-load', [grid('EQ', 's'), ...load('CP', 's', {perphase: true, Pa: 1e6, Pb: 2e6, Pc: 3e6, Qa: 0, Qb: 0, Qc: 0})]); near(el(un, 'CP').terminals[0].P, 6e6, 1);
  await has('flow-voltage-range', [grid('EQ', 's', {Scc: 30e6}), ...load('CP', 's', {P: 3e6, Q: 7e6})]);
});

test('ABC e 012 ainda não são resolvidos a partir do desenho', async () => {
  const comps = await resolveComponents(model([grid('EQ', 's')]), {}, {loader});
  for (const representation of ['abc', '012']) assert.deepEqual(regionFlowNetwork(comps, {...regionOf([{id: 'EQ'}]), representation}).diagnostics.map((d) => d.code), ['flow-representation']);
});

test('cascadePi: n células valem o π de uma linha longa quando n cresce', () => {
  const z = {re: 1, im: 5}, y = {re: 0, im: 0.02}, n = 400, r = cascadePi([[{re: z.re / n, im: z.im / n}]], [[{re: 0, im: y.im / n}]], n);
  // Z' = Zc senh(γ), com γ = √(zy): série zy = (−0,1 + 0,02j)
  const w = {re: -0.1, im: 0.02}, mul = (a, b) => ({re: a.re * b.re - a.im * b.im, im: a.re * b.im + a.im * b.re}); let term = {re: 1, im: 0}, sum = {re: 1, im: 0};
  for (let k = 1; k < 12; k++) { term = mul(term, w); term = {re: term.re / (2 * k * (2 * k + 1)), im: term.im / (2 * k * (2 * k + 1))}; sum = {re: sum.re + term.re, im: sum.im + term.im}; }
  const Z = mul(z, sum); near(r.z[0][0].re, Z.re, 1e-5); near(r.z[0][0].im, Z.im, 1e-5);
});

test('parâmetro opcional apagado (Slim da carga) não impede a simulação temporal', async () => {
  const {signals} = await runModel(model([grid('EQ', 's'), C('PLL', 'constant', {y: 'th'}, {}), C('CP', 'cpl_ac3', {...abc('s'), theta: 'th'}, {...LOAD, Slim: ''}), C('VM', 'voltmeter', {p: 'sa', n: '0', v: 'v'}), C('PR', 'probe', {u: 'v'}, {name: 'v'})], {simulation: {tStop: 1e-3, dt: 2e-5}}), {}, {loader});
  assert.ok(signals.v.every(Number.isFinite));
});

// ---- interface: textos, rótulos e validade do resultado ----
test('formatos: unidades da região, pu, sinal e zero numérico', () => {
  assert.equal(formatFlowVoltage(13800, 'kV'), '13.8 kV'); assert.equal(formatFlowVoltage(13662, 'pu', 13800), '0.990 pu'); assert.equal(formatFlowVoltage(380, 'V'), '380 V');
  assert.equal(formatFlowAngle(-0.01), '0.0°'); assert.equal(formatFlowAngle(-28.44), '−28.4°');
  assert.deepEqual(formatFlowPower({P: 4e6, Q: -1.5e6}, 'MVA', 10e6), {P: '4 MW', Q: '−1.5 Mvar'}); assert.deepEqual(formatFlowPower({P: 1e-3, Q: 5e6}, 'pu', 10e6), {P: '0 pu', Q: '0.5 pu'});
});

test('assinatura: muda com a rede e com a região; não com unidade, visibilidade ou desenho', () => {
  const r = regionOf([{id: 'EQ'}]), net = {components: [grid('EQ', 's')]}, s = flowSignature(r, net), change = (p) => flowSignature(r, {components: [{...net.components[0], params: {...net.components[0].params, ...p}}]});
  assert.equal(flowSignature({...r, units: {power: 'kVA'}, showFlow: {enabled: false}, rect: {x: 9, y: 9, w: 500, h: 300}}, net), s); assert.equal(change({view: 'uni'}), s);
  assert.notEqual(change({Scc: 1}), s); assert.notEqual(flowSignature({...r, Sbase: 1e6}, net), s); assert.notEqual(flowSignature(r, net, {constants: {k: 1}}), s);
});

test('rótulos: respeitam a visibilidade e não se sobrepõem', async () => {
  const parts = [grid('EQ', 's'), line('L', 's', 'x'), ...load('CP', 'x')], r = await flow(parts), registry = createRegistry([fastsimDomain]);
  const doc = createDocument({domain: 'fastsim', registry}), stack = createCommandStack(doc); parts.forEach((p, k) => stack.addComponent({id: p.id, type: p.type, params: Object.fromEntries(Object.entries(p.params ?? {}).map(([k, v]) => [k, typeof v === 'number' ? String(v) : v])), position: {x: 200 * k, y: 100}}));
  const {state} = doc;
  const region = {...regionOf(parts), units: {voltage: 'kV', power: 'MVA'}}, plan = (showFlow) => flowLabelPlan({...region, showFlow}, r, {state, registry, names: new Map()});
  const all = plan({enabled: true, buses: true, branches: true});
  assert.equal(all.filter((l) => l.kind === 'bus').length, 2); assert.equal(all.filter((l) => l.kind === 'branch').length, 4);
  for (const [i, a] of all.entries()) for (const b of all.slice(i + 1)) assert.ok(a.x + a.w <= b.x + 2 || b.x + b.w <= a.x + 2 || a.y + a.h <= b.y + 2 || b.y + b.h <= a.y + 2, `${a.key} e ${b.key}`);
  assert.ok(plan({enabled: true, buses: true, branches: false}).every((l) => l.kind === 'bus')); assert.deepEqual(plan({enabled: false, buses: true, branches: true}), []);
  const t = flowTables(region, r); assert.deepEqual(t.units, {P: 'MW', Q: 'Mvar', I: 'A'}); assert.equal(t.terminals.find((x) => x.element === 'CP').P, '4');
});
