// Cargas ZIP na dinâmica RMS (docs/SEP-RMS-CANVAS.md): a admitância segue a tensão da barra; abaixo de zipVmin·V0 tudo vira impedância constante.
import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync, rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {resolveComponents} from '../assets/js/fastsim/runner.js';
import {solveRegionRms} from '../assets/js/fastsim/sep-rms.js';
import {normalizeRegion} from '../assets/js/editor/regions.js';
import {C, makeLoader, nearAbs as near} from './helpers/harness.mjs';

const dir = mkdtempSync(join(tmpdir(), 'eevl-rmszip-')), loader = makeLoader(dir);
test.after(() => rmSync(dir, {recursive: true, force: true}));
const PH = ['a', 'b', 'c'], abc = (net, s = '') => Object.fromEntries(PH.map((k) => [k + s, net + k]));
const model = (parts) => ({format: 'eevl-fastsim-model', version: 1, name: 't', netlist: {components: parts}});
const WF = {Rs: 0.01, Ls: 8e-3, Ld: 8e-3, Lq: 8e-3, Maf: 0.05, Rf: 2, Lf: 1, p: 2, J: 3000, B: 0, flowPm: -3e6, flowExc: 'voltage', flowV: 13800};
const LINE = {lineModel: 'series', len: 10, R1: 0.1, L1: 1.2e-3, R0: 0.3, L0: 3e-3};
const V0 = 13800 * Math.SQRT2 / Math.sqrt(3);   // tensão de fase de pico (a que o parâmetro V0 da carga usa)
// grade em s; linha até x (gerador e falta) e outra até l (carga)
const base = [C('EQ', 'equivalent_grid', {...abc('s'), n: '0'}, {Vn: 13800, Scc: 500e6, xr: 10}), C('L1', 'line', {...abc('s'), ...abc('x', '2')}, LINE), C('L2', 'line', {...abc('x'), ...abc('l', '2')}, LINE),
  C('G', 'wfsm', {...abc('x'), shaft: 'sh', f: 'f', fn: '0'}, WF), C('F', 'fault', {...abc('x')}, {control: 'time', faultType: 'abcg', grounding: 'solid', Rf: 2, Rg: 0.01, t_on: 0.2, t_off: 0.3})];
const zipLoad = (p = {}) => [C('CP', 'cpl_ac3', {...abc('l'), theta: 'thCP'}, {pqmode: 'pq', P: 2e6, Q: 5e5, Imax: 1e5, Vmin: 100, ...p}), C('KCP', 'constant', {y: 'thCP'}, {})];
const MEM = ['EQ', 'L1', 'L2', 'G', 'F', 'CP'];
const run = async (parts, o = {}, members = MEM) => {
  const comps = await resolveComponents(model(parts), {}, {loader});
  const region = normalizeRegion({id: 'SEP1', rect: {x: 0, y: 0, w: 800, h: 400}, members, Sbase: 10e6, representation: 'positive', mode: 'rms', analysis: 'rms-dynamics'}).region;
  return solveRegionRms(comps, region, {tStop: 1, step: 0.002, ...o});
};
const ZIP = (zp, ip, zq, iq) => ({loadModel: 'zip', V0, zp, ip, zq, iq});

test('ZIP: a partida é o ponto do fluxo e a lei P(V), Q(V) vale em todo o percurso (inclusive abaixo de zipVmin)', async () => {
  const cfg = ZIP(0.3, 0.3, 0.5, 0.2), hard = base.map((c) => (c.id === 'F' ? {...c, params: {...c.params, Rf: 0.3}} : c)), r = await run([...hard, ...zipLoad(cfg)], {tStop: 0.6});
  assert.ok(r.ok, JSON.stringify(r.diagnostics));
  const bus = Object.keys(r.signals).find((k) => k.endsWith('.V') && k !== 'G.Vt' && r.signals[k.replace('.V', '.Pload')]);
  assert.ok(bus, Object.keys(r.signals).join(' '));
  const Vn = 13800, vmin = 0.7, P0 = 2e6, Q0 = 5e5;
  let low = 0;
  for (let k = 0; k < r.time.length; k++) {
    const u = r.signals[bus][k] / Vn, ue = Math.max(u, vmin), f = u < vmin ? (u / vmin) ** 2 : 1;
    if (u < vmin) low++;
    near(r.signals[bus.replace('.V', '.Pload')][k] / (f * P0 * (0.3 * ue * ue + 0.3 * ue + 0.4)), 1, 1e-6, `P(V) em ${r.time[k]} u=${u}`);
    near(r.signals[bus.replace('.V', '.Qload')][k] / (f * Q0 * (0.5 * ue * ue + 0.2 * ue + 0.3)), 1, 1e-6, `Q(V) em ${r.time[k]}`);
  }
  assert.ok(low > 0 && low < r.time.length, `a falta leva a tensão abaixo de zipVmin em ${low} amostras`);
  near(r.signals[bus.replace('.V', '.Pload')][0] / 2e6, (0.3 * (r.signals[bus][0] / Vn) ** 2 + 0.3 * (r.signals[bus][0] / Vn) + 0.4), 1e-6, 'partida: P no ponto do fluxo');
});

test('ZIP: potência constante deprime mais a tensão na recuperação que impedância constante', async () => {
  const z = await run([...base, ...zipLoad(ZIP(1, 0, 1, 0))], {tStop: 1}), cp = await run([...base, ...zipLoad(ZIP(0, 0, 0, 0))], {tStop: 1});
  assert.ok(z.ok && cp.ok, JSON.stringify([z.diagnostics, cp.diagnostics]));
  const bus = Object.keys(z.signals).find((k) => k.endsWith('.V') && k !== 'G.Vt' && z.signals[k.replace('.V', '.Pload')]), after = z.time.findIndex((t, k) => t > 0.31 && z.sides[k] === 'normal');
  // as duas partem do mesmo fluxo; depois de limpar a falta, a carga de potência constante puxa mais corrente com a tensão baixa
  const dip = (r) => Math.min(...r.signals[bus].filter((_, k) => r.time[k] > 0.31 && r.time[k] < 0.5)) / r.signals[bus][0];   // relativa à própria partida
  assert.ok(dip(cp) < dip(z), `P constante: ${dip(cp)} < Z constante: ${dip(z)}`); assert.ok(after > 0);
});

test('ZIP: Tustin e ode45 concordam; refinamento do passo converge', async () => {
  const cfg = ZIP(0.2, 0.3, 0.2, 0.3), parts = [...base, ...zipLoad(cfg)];
  const tu = await run(parts, {tStop: 1}), ref = await run(parts, {tStop: 1, method: 'ode45', maxStep: 0.002, relTol: 1e-9, absTol: 1e-11}), fine = await run(parts, {tStop: 1, step: 0.0005});
  assert.ok(tu.ok && ref.ok && fine.ok, JSON.stringify([tu.diagnostics, ref.diagnostics]));
  near(tu.signals['G.delta'].at(-1), ref.signals['G.delta'].at(-1), 5e-3, 'δ Tustin × ode45');
  near(fine.signals['G.delta'].at(-1), ref.signals['G.delta'].at(-1), 1e-3, 'δ passo fino');
});

test('ZIP: recusa com o motivo quando as cargas da mesma barra têm V0 diferentes', async () => {
  const two = [...zipLoad(ZIP(0.5, 0, 0.5, 0)), C('CQ', 'cpl_ac3', {...abc('l'), theta: 'thCQ'}, {pqmode: 'pq', P: 1e6, Q: 2e5, Imax: 1e5, Vmin: 100, ...ZIP(0.5, 0, 0.5, 0), V0: V0 * 1.05}), C('KCQ', 'constant', {y: 'thCQ'}, {})];
  const r = await run([...base, ...two], {}, [...MEM, 'CQ']);
  assert.ok(!r.ok && r.diagnostics.some((d) => d.code === 'rms-load-zip-v0'), JSON.stringify(r.diagnostics));
});

test('revisão da #763: cargas que se cancelam em V0 com partes ZIP são recusadas; mistura de sinais válida soma as leis', async () => {
  const two = (q2, p2) => [C('CA', 'cpl_ac3', {...abc('l'), theta: 'thCA'}, {pqmode: 'pq', P: 2e6, Q: 5e5, Imax: 1e5, Vmin: 100, ...ZIP(0, 0, 1, 0)}), C('KCA', 'constant', {y: 'thCA'}, {}),
    C('CB', 'cpl_ac3', {...abc('l'), theta: 'thCB'}, {pqmode: 'pq', P: p2, Q: q2, Imax: 1e5, Vmin: 100, ...ZIP(0, 0, 0, 0)}), C('KCB', 'constant', {y: 'thCB'}, {})];
  const M = [...MEM.filter((m) => m !== 'CP'), 'CA', 'CB'];
  for (const q2 of [-5e5, -4.99e5]) {   // exato e aproximado (a segunda parcela é potência constante, a primeira impedância constante)
    const r = await run([...base, ...two(q2, 1e6)], {tStop: 0.2}, M);
    assert.ok(!r.ok && r.diagnostics.some((d) => d.code === 'rms-load-zip-mix'), `Q2=${q2} ${JSON.stringify(r.diagnostics)}`);
  }
  // mistura de sinais cujos coeficientes ficam em [0, 1] é exata: Q = 5e5 (Z e P meio a meio) − 1e5 (P) = 4e5
  const ok = [C('CA', 'cpl_ac3', {...abc('l'), theta: 'thCA'}, {pqmode: 'pq', P: 2e6, Q: 5e5, Imax: 1e5, Vmin: 100, ...ZIP(0, 0, 0.5, 0)}), C('KCA', 'constant', {y: 'thCA'}, {}),
    C('CB', 'cpl_ac3', {...abc('l'), theta: 'thCB'}, {pqmode: 'pq', P: 0, Q: -1e5, Imax: 1e5, Vmin: 100, ...ZIP(0, 0, 0, 0)}), C('KCB', 'constant', {y: 'thCB'}, {})];
  const r = await run([...base, ...ok], {tStop: 0.6}, M);
  assert.ok(r.ok, JSON.stringify(r.diagnostics));
  const bus = Object.keys(r.signals).find((k) => k.endsWith('.V') && k !== 'G.Vt' && r.signals[k.replace('.V', '.Pload')]);
  for (let k = 0; k < r.time.length; k += 20) {
    const u = Math.max(r.signals[bus][k] / 13800, 0.7), f = r.signals[bus][k] / 13800 < 0.7 ? (r.signals[bus][k] / 13800 / 0.7) ** 2 : 1;
    near(r.signals[bus.replace('.V', '.Qload')][k] / (f * (5e5 * (0.5 * u * u + 0.5) - 1e5)), 1, 1e-6, 'Q = soma das leis');
  }
});

test('revisão da #763: partida abaixo do piso zipVmin é recusada; com o piso mais baixo o equilíbrio sem evento é plano nos dois métodos', async () => {
  const v0 = V0 / 0.6, pconst = ZIP(0, 0, 0, 0), noFault = base.map((c) => (c.id === 'F' ? {...c, params: {...c.params, t_on: 9, t_off: 9.1}} : c));
  const cfg = {...pconst, V0: v0}, bad = await run([...noFault, ...zipLoad(cfg)], {tStop: 0.3});
  assert.ok(!bad.ok && bad.diagnostics.some((d) => d.code === 'rms-failed' && /zipVmin/.test(d.reason)), JSON.stringify(bad.diagnostics));
  for (const m of [{}, {method: 'ode45', maxStep: 0.002}]) {
    const r = await run([...noFault, ...zipLoad(cfg)], {tStop: 0.5, zipVmin: 0.5, ...m});
    assert.ok(r.ok, JSON.stringify(r.diagnostics));
    const bus = Object.keys(r.signals).find((k) => k.endsWith('.V') && k !== 'G.Vt' && r.signals[k.replace('.V', '.Pload')]);
    for (const k of ['G.delta', bus, bus.replace('.V', '.Pload')]) for (const v of r.signals[k]) near(v, r.signals[k][0], 1e-6 * (1 + Math.abs(r.signals[k][0])), `${k} plano`);
  }
});
