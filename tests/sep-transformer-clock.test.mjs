// Etapa C2: número de relógio, tap e dados de placa do transformador trifásico, verificados por simulação EMT (não pelo símbolo).
import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync, rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {createFastSimRegistry} from '../assets/js/fastsim/submodel.js';
import {runModel} from '../assets/js/fastsim/runner.js';
import {leadOf, legacyClock, clockPlan, reachableClocks} from '../assets/js/fastsim/clock.js';
import {deriveNameplate} from '../assets/js/editor/transformer-nameplate.js';
import {C, makeLoader} from './helpers/harness.mjs';
import {diagramOf} from './helpers/diagram-builder.mjs';

const reg = createFastSimRegistry();
const dir = mkdtempSync(join(tmpdir(), 'eevl-c2-'));
const loader = makeLoader(dir);
test.after(() => rmSync(dir, {recursive: true, force: true}));
const PAIRS = [['Y', 'Y'], ['D', 'D'], ['D', 'Y'], ['Y', 'D']];

test('o legado é a solução do seu próprio relógio: Dyn11, Yd1, Yy0, Dd0', () => {
  assert.deepEqual(PAIRS.map(([a, b]) => legacyClock(a, b)), [0, 0, 11, 1]);
  for (const [a, b] of PAIRS) assert.deepEqual(clockPlan(a, b, legacyClock(a, b)), {flip1: 0, flip2: 0, rot: 0, pol: 0});
});
test('relógios alcançáveis: pares em Y–Y e Δ–Δ; ímpares em Y–Δ e Δ–Y; fora da faixa é nulo', () => {
  assert.deepEqual(reachableClocks('Y', 'Y'), [0, 2, 4, 6, 8, 10]);
  assert.deepEqual(reachableClocks('D', 'D'), [0, 2, 4, 6, 8, 10]);
  assert.deepEqual(reachableClocks('D', 'Y'), [1, 3, 5, 7, 9, 11]);
  assert.deepEqual(reachableClocks('Y', 'D'), [1, 3, 5, 7, 9, 11]);
  assert.equal(clockPlan('Y', 'Y', 1), null); assert.equal(clockPlan('Y', 'Y', 12), null); assert.equal(clockPlan('Y', 'Y', -1), null);
  assert.equal(leadOf({conn1: 'Y', conn2: 'Y', pol: 1}), 180);
});

const SIM = {tStop: 0.2, dt: 5e-5, decimation: 1};
function plant({conn1, conn2, clock = 'auto', tap = '1', Vpk = 311, n2 = '1', load = '1e6', extra = {}}) {
  const P = [C('V', 'vsine3p', {a: 'Sa', an: '0', b: 'Sb', bn: '0', c: 'Sc', cn: '0'}, {Vpk: String(Vpk), f: '60'})];
  P.push(C('T', 'transformer3ph', {A: 'Sa', B: 'Sb', C: 'Sc', a: 'xa', b: 'xb', c: 'xc', ...(conn1 === 'Y' ? {N: 'N1'} : {}), ...(conn2 === 'Y' ? {n: 'N2'} : {})},
    {conn1, conn2, clock, tap, n1: '1', n2, r1: '0.01', r2: '0.01', ll1: '1e-4', ll2: '1e-4', lm: '5', ...extra}));
  if (conn1 === 'Y') P.push(C('Rn1', 'resistor', {p: 'N1', n: '0'}, {R: '1e-3'}));
  if (conn2 === 'Y') P.push(C('Rn2', 'resistor', {p: 'N2', n: '0'}, {R: '1e-3'}));
  if (conn1 === 'D') P.push(...['a', 'b', 'c'].map((k) => C(`Rp${k}`, 'resistor', {p: `S${k}`, n: '0'}, {R: '1e9'})));
  for (const k of ['a', 'b', 'c']) P.push(C(`R${k}`, 'resistor', {p: `x${k}`, n: '0'}, {R: load}), C(`VP${k}`, 'voltmeter', {p: `S${k}`, v: `p${k}`}, {output: true}), C(`VS${k}`, 'voltmeter', {p: `x${k}`, v: `s${k}`}, {output: true}));
  for (const sg of ['pa', 'sa', 'sb', 'sc']) P.push(C(`PR_${sg}`, 'probe', {u: sg}, {name: sg}));
  return P;
}
const dft = (t, y, f, t0, t1) => { let re = 0, im = 0, n = 0; for (let k = 0; k < t.length; k++) if (t[k] >= t0 && t[k] < t1) { re += y[k] * Math.cos(2 * Math.PI * f * t[k]); im -= y[k] * Math.sin(2 * Math.PI * f * t[k]); n++; } return {re: 2 * re / n, im: 2 * im / n}; };
const run = (parts) => runModel({format: 'eevl-fastsim-model', version: 1, diagram: diagramOf(reg, parts), simulation: SIM}, {}, {loader});
const wrap = (d) => ((d + 540) % 360) - 180;

for (const [c1, c2] of PAIRS) for (const h of reachableClocks(c1, c2)) {
  test(`${c1}${c2} relógio ${h}: a tensão do secundário atrasa ${h * 30}° do primário (simulação EMT)`, async () => {
    const r = await run(plant({conn1: c1, conn2: c2, clock: String(h)}));
    const a = dft(r.t, r.signals.pa, 60, 0.1, 0.1 + 6 / 60), b = dft(r.t, r.signals.sa, 60, 0.1, 0.1 + 6 / 60);
    const lead = Math.atan2(b.im, b.re) * 180 / Math.PI - Math.atan2(a.im, a.re) * 180 / Math.PI;
    // entre Δ e Y a relação de tensão de fase é √3 ou 1/√3: só o ângulo importa aqui
    assert.ok(Math.abs(wrap(lead - (-30 * h))) < 0.6, `${c1}${c2} h=${h}: avanço medido ${wrap(lead).toFixed(2)}° esperado ${wrap(-30 * h)}°`);
  });
}

test('relógio impossível para a ligação é erro explícito', async () => {
  await assert.rejects(() => run(plant({conn1: 'Y', conn2: 'Y', clock: '1'})), /relógio 1 não existe na ligação Y–Y/);
});
test('clock automático é idêntico ao legado (nenhuma mudança nos arquivos antigos)', async () => {
  const a = await run(plant({conn1: 'D', conn2: 'Y', clock: 'auto'})), b = await run(plant({conn1: 'D', conn2: 'Y', clock: '11'}));
  for (const n of ['pa', 'sa', 'sb', 'sc']) for (let k = 0; k < a.signals[n].length; k++) assert.ok(Math.abs(a.signals[n][k] - b.signals[n][k]) <= 1e-12 * 400 + 1e-9 * Math.abs(a.signals[n][k]), `${n}[${k}]`);
});
test('tap multiplica a relação do enrolamento 2 (resíduo em pu, sem mexer na base)', async () => {
  const amp = async (tap) => { const r = await run(plant({conn1: 'Y', conn2: 'Y', tap})); const z = dft(r.t, r.signals.sa, 60, 0.1, 0.1 + 6 / 60); return Math.hypot(z.re, z.im); };
  const a1 = await amp('1'), a2 = await amp('1.05'), a3 = await amp('0.95');
  assert.ok(Math.abs(a2 / a1 - 1.05) < 2e-3, `${a2 / a1}`);
  assert.ok(Math.abs(a3 / a1 - 0.95) < 2e-3, `${a3 / a1}`);
});

test('dados de placa: relação, impedâncias de base e correntes nominais (conferência analítica)', () => {
  const r = deriveNameplate({Snom: 1e6, Vn1: 13800, Vn2: 400, conn1: 'D', conn2: 'Y', zpu: 0.06, xr: 10, i0pu: 0.01, p0pu: 0.002});
  assert.equal(r.ok, true);
  const w = 2 * Math.PI * 60;
  assert.ok(Math.abs(r.params.n2 - (400 / Math.sqrt(3)) / 13800) < 1e-12);
  assert.ok(Math.abs(r.derived.Zb1 - 3 * 13800 ** 2 / 1e6) < 1e-9);
  assert.ok(Math.abs(r.derived.Zb2 - 400 ** 2 / 1e6) < 1e-12);
  const th = Math.atan(10);
  assert.ok(Math.abs(r.params.r1 - 0.5 * 0.06 * Math.cos(th) * r.derived.Zb1) < 1e-9);
  assert.ok(Math.abs(r.params.ll2 - 0.5 * 0.06 * Math.sin(th) * r.derived.Zb2 / w) < 1e-12);
  assert.ok(Math.abs(r.params.lm - r.derived.Zb1 / (w * 0.01)) < 1e-6);
  assert.ok(Math.abs(r.params.rpar - r.derived.Zb1 / 0.002) < 1e-6);
  assert.ok(Math.abs(r.derived.Inom1 - 1e6 / (Math.sqrt(3) * 13800)) < 1e-9);
  assert.equal(r.origin.source, 'nameplate');
  for (const bad of [{Snom: 0}, {Vn1: -1}, {conn1: 'Z'}, {split: 2}, {zpu: 0}]) { const q = deriveNameplate({Snom: 1e6, Vn1: 1, Vn2: 1, zpu: 0.05, ...bad}); assert.equal(q.ok, false); }
});

test('dados de placa: valores não finitos são recusados com o campo certo (Infinity, 1e309, NaN, texto), inclusive i0pu, p0pu e xr', () => {
  const base = {Snom: 1e6, Vn1: 13800, Vn2: 380, zpu: 0.05};
  for (const [field, value] of [['f', Infinity], ['Vn1', Infinity], ['Vn2', '1e309'], ['Snom', NaN], ['zpu', Infinity], ['i0pu', Infinity], ['i0pu', '1e309'], ['p0pu', NaN], ['p0pu', -1], ['xr', Infinity], ['split', Infinity], ['f', 'abc'], ['Snom', true]]) {
    const r = deriveNameplate({...base, [field]: value});
    assert.deepEqual([r.ok, r.field], [false, field], `${field}=${String(value)}`);
  }
  // finitos que estouram na conversão não passam com ok:true
  const o = deriveNameplate({...base, Vn1: 1e300, Vn2: 1e300, Snom: 1e-300});
  assert.equal(o.ok, false);
  assert.equal(o.code, 'nameplate-overflow');
  // um caso normal continua válido, e todos os parâmetros derivados são finitos
  const ok = deriveNameplate({...base, i0pu: 0.01, p0pu: 0.002});
  assert.equal(ok.ok, true);
  assert.ok(Object.values(ok.params).every(Number.isFinite));
});

test('dados de placa na simulação: tensão a vazio na relação nominal (±1%)', async () => {
  const pl = deriveNameplate({Snom: 1e6, Vn1: 13800, Vn2: 400, conn1: 'D', conn2: 'Y', zpu: 0.06, xr: 10, i0pu: 0.01});
  const prm = {...Object.fromEntries(Object.entries(pl.params).map(([k, v]) => [k, String(v)]))};
  const Vpk = 13800 * Math.SQRT2 / Math.sqrt(3);
  const open = await run(plant({conn1: 'D', conn2: 'Y', Vpk, ...{extra: prm, n2: prm.n2}}));
  const Vs = dft(open.t, open.signals.sa, 60, 0.1, 0.1 + 6 / 60);
  const expected = 400 * Math.SQRT2 / Math.sqrt(3);
  assert.ok(Math.abs(Math.hypot(Vs.re, Vs.im) / expected - 1) < 0.01, `${Math.hypot(Vs.re, Vs.im)} vs ${expected}`);
});
