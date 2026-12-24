// Neutro de cada estrela do transformador (aterrado, isolado ou no pino) no fluxo ABC/012 e no curto-circuito da Região SEP: contra o mesmo desenho em EMT e contra o neutro ligado por fora no pino.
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

// ---- o mesmo desenho em EMT ----
const phasor = (x, dt) => { const N = Math.round(1 / 60 / dt); let re = 0, im = 0; for (let j = x.length - N; j < x.length; j++) { re += x[j] * Math.sin(W * j * dt); im += x[j] * Math.cos(W * j * dt); } return {re: Math.SQRT2 * re / N, im: Math.SQRT2 * im / N}; };
async function compare(parts, flt, points, {tol = 3e-3, deg = 0.2, tStop = 0.5, dt = 1e-5} = {}) {
  const r = await study([...parts, flt]); assert.ok(r.ok, JSON.stringify(r.diagnostics)); balance(r);
  const at = Object.fromEntries(PH.map((k) => [k, `m${k}`]));   // amperímetros em série com a falta
  const meters = [...PH.flatMap((k) => [C(`AM${k}`, 'ammeter', {p: flt.ports[k], n: at[k], i: `i${k}`}), C(`PI${k}`, 'probe', {u: `i${k}`}, {name: `i${k}`})]),
    ...points.flatMap(([net]) => PH.flatMap((k) => [C(`VM${net}${k}`, 'voltmeter', {p: net + k, n: '0', v: `v${net}${k}`}), C(`PR${net}${k}`, 'probe', {u: `v${net}${k}`}, {name: `v${net}${k}`})]))];
  const {signals} = await runModel(model([...parts, {...flt, ports: {...flt.ports, ...at}}, ...meters], {simulation: {decimation: 1, tStop, dt}}), {}, {loader});
  const f = r.faults[0], Imax = Math.max(...f.phases.map((x) => x.I), level(r, 'F.a').three / 10);   // numa rede isolada a corrente fase-terra é nula: a escala do erro é a do nível trifásico
  const check = (e, q, base, what) => { const d = Math.hypot(e.re - q.X * Math.cos(q.angle / DEG), e.im - q.X * Math.sin(q.angle / DEG)) / base; assert.ok(d < tol, `${what}: erro fasorial ${d}`); };
  PH.forEach((k, j) => check(phasor(signals[`i${k}`], dt), {X: f.phases[j].I, angle: f.phases[j].angle}, Imax, `corrente ${k}`));
  for (const [net, pin] of points) { const b = bus(r, pin); PH.forEach((k, j) => check(phasor(signals[`v${net}${k}`], dt), {X: b.phases[j].V, angle: b.phases[j].angle}, b.Vnom / S3, `tensão ${net}${k}`)); }
  return r;
}
const feeder = (tr = {}, ports = {n: '0'}) => [C('EQ', 'equivalent_grid', {...abc('g'), n: '0'}, {Vn: 69000, Scc: 1e9, xr: 10}), C('T', 'transformer3ph', {...upper('g'), ...abc('s'), ...ports}, {...TR, ...tr}), line('L', 's', 'x'), C('RL', 'resistor3ph', abc('x'), {R: 60, connection: 'Y'})];
const POINTS = [['g', 'EQ.a'], ['s', 'T.a'], ['x', 'L.a2']];

const YY = {conn1: 'Y', n1: 69000 / S3, r1: TR.r1 / 3, ll1: TR.ll1 / 3, lm: TR.lm / 3, lm0: TR.lm / 60};
const pinned = (g1, g2) => ({...(g1 === 'solid' ? {N: '0'} : {}), ...(g2 === 'solid' ? {n: '0'} : {})});
for (const lead of ['D', 'Y']) for (const g1 of lead === 'D' ? [null] : ['solid', 'open']) for (const g2 of ['solid', 'open']) {
  const base = lead === 'D' ? {} : YY, name = `${lead}${g1 ?? ''}–Y${g2}`;
  test(`${name}: EMT e o neutro no pino`, async () => {
    const F = fault('F', 'x', 'ag', {Rf: 0.05, Rg: 0.2}), params = {...base, ...(g1 ? {grounding1: g1} : {}), grounding2: g2};
    for (const analysis of ['short-circuit', 'load-flow']) for (const representation of ['abc', '012']) {
      const a = await study([...feeder(params, {}), F], {analysis, representation}), b = await study([...feeder(base, pinned(g1, g2)), F], {analysis, representation});
      assert.ok(a.ok, JSON.stringify(a.diagnostics)); assert.deepEqual(codes(a), codes(b)); a.buses.forEach((x, i) => x.phases.forEach((p, k) => near(p.V, b.buses[i].phases[k].V, 1e-4)));
      if (analysis === 'short-circuit') { PH.forEach((_, k) => near(a.faults[0].phases[k].I, b.faults[0].phases[k].I, 1e-4)); const l = level(a, 'F.a'); assert.equal(l.floating, g2 === 'open'); if (g2 === 'open') { assert.equal(l.Z0, null); assert.equal(l.single, 0); } else assert.ok(l.single > 0); }
      else { const s = await study([...feeder(params, {}), F], {analysis, representation, solver: {method: 'sweep'}}); assert.ok(s.ok, JSON.stringify(s.diagnostics)); s.buses.forEach((x, i) => x.phases.forEach((p, k) => near(p.V, a.buses[i].phases[k].V, 0.1))); }
    }
    await compare(feeder(params, {}), F, POINTS);
  });
}
test('três enrolamentos: a estrela isolada tira a sequência zero só do seu lado', async () => {
  const p = {...YY, windings: '3', conn3: 'D', n3: 13800, r3: 3 * TR.r2, ll3: 3 * TR.ll2}, parts = (g1, g2) => [...feeder({...p, grounding1: g1, grounding2: g2}, {t1: 'ta', t2: 'tb', t3: 'tc'}), ...PH.map((k) => C('RT' + k, 'resistor', {p: 't' + k, n: '0'}, {R: 500}))];
  const Z0 = {};
  for (const [g1, g2] of [['solid', 'solid'], ['open', 'solid'], ['solid', 'open']]) { const r = await compare(parts(g1, g2), fault('F', 'x', 'ag', {Rf: 0.05, Rg: 0.2}), POINTS); Z0[g1 + g2] = level(r, 'F.a').Z0; }
  assert.equal(Z0.solidopen, null); assert.ok(c.abs(Z0.opensolid) > c.abs(Z0.solidsolid));   // com o primário isolado, a sequência zero só fecha pelo terciário em Δ
});
