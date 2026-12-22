// `cpl_ac3` em estrela com neutro (Etapa Z2, R4 do plano): três cargas monofásicas fase–neutro, P e Q totais divididos por 3 ou por fase (`perphase`), ZIP em cada fase.
import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { runModel } from '../assets/js/fastsim/runner.js';
import { getSpec } from '../assets/js/editor/domains/fastsim.js';
import { C, makeLoader } from './helpers/harness.mjs';

const dir = mkdtempSync(join(tmpdir(), 'eevl-cpl3y-')), loader = makeLoader(dir);
test.after(() => rmSync(dir, { recursive: true, force: true }));
const WT = 2 * Math.PI * 60, DT = 1e-5, CYC = Math.round(1 / 60 / DT), PH = ['a', 'b', 'c'];
const near = (a, b, tol, what = '') => assert.ok(Math.abs(a - b) <= tol, `${what} ${a} != ${b} (tol ${tol})`);
const circuit = (cp, { Vll = 380, ports = {} } = {}) => [
  C('VS', 'vsine3', { a: 'sa', b: 'sb', c: 'sc', n: '0' }, { Vll, f: 60, phase: 90 }),
  ...PH.map((k) => C('R' + k, 'resistor', { p: 's' + k, n: 'm' + k }, { R: 0.05 })),
  ...PH.map((k) => C('L' + k, 'inductor', { p: 'm' + k, n: 't' + k }, { L: 1e-4 })),
  C('TH', 'ramp', { y: 'th' }, { slope: WT, t0: 0 }),
  C('CP1', 'cpl_ac3', { a: 'ta', b: 'tb', c: 'tc', n: '0', theta: 'th', ...ports }, cp),
  ...PH.map((k) => C('VM' + k, 'voltmeter', { p: 't' + k, v: 'v' + k }, { grounded: 1 })),
  ...PH.map((k) => C('AM' + k, 'ammeter', { p: 'm' + k, n: 't' + k, i: 'i' + k }, {})),
];
const sim = (components, tStop = 0.12) => runModel({ format: 'eevl-fastsim-model', version: 1, name: 't', netlist: { components }, simulation: { tStop, dt: DT, decimation: 1 } }, {}, { loader });
/** P e Q de uma fase na janela final de 3 ciclos (Q com a tensão atrasada de T/4). */
function phasePQ(S, k) {
  const v = S['VM' + k], i = S['AM' + k], D = CYC / 4, n = v.length, from = n - 3 * CYC;
  let P = 0, Q = 0;
  for (let j = from; j < n; j++) { const x = j - D, a = Math.floor(x), f = x - a; P += v[j] * i[j]; Q += (v[a] * (1 - f) + v[a + 1] * f) * i[j]; }
  return { P: P / (n - from), Q: Q / (n - from) };
}
const TOL = 0.03;

test('descritor: conn = Y acrescenta o pino n; por fase só aparecem Pa..Qc', () => {
  const ids = (p) => getSpec('cpl_ac3', p).ports.map((q) => q.id);
  assert.deepEqual(ids({}), ['a', 'b', 'c', 'theta']);
  assert.deepEqual(ids({ conn: 'Y' }), ['a', 'b', 'c', 'n', 'theta']);
});

test('Y equilibrada: P e Q totais dividem-se por 3, uma fase cada', async () => {
  const S = (await sim(circuit({ conn: 'Y', pqmode: 'pq', P: 6000, Q: 2400, Imax: 30, Vmin: 10 }))).signals;
  for (const k of PH) { const m = phasePQ(S, k); near(m.P, 2000, TOL * 2000, `P${k}`); near(m.Q, 800, TOL * 800, `Q${k}`); }
});

test('Y desequilibrada: P e Q independentes por fase (perphase)', async () => {
  const w = { Pa: 3000, Pb: 1500, Pc: 500, Qa: 0, Qb: 900, Qc: 400 };
  const S = (await sim(circuit({ conn: 'Y', perphase: true, pqmode: 'pq', P: 1, Q: 1, Imax: 30, Vmin: 10, ...w }))).signals;
  for (const k of PH) { const m = phasePQ(S, k); near(m.P, w['P' + k], TOL * 3000, `P${k}`); near(m.Q, w['Q' + k], TOL * 900 + 5, `Q${k}`); }
});

test('Y com ZIP por fase: cada fase segue o polinômio da sua tensão (rede com uma fase afundada)', async () => {
  const cfg = { conn: 'Y', pqmode: 'pq', P: 6000, Q: 3000, Imax: 40, Vmin: 10, loadModel: 'zip', V0: 311, zp: 0.5, ip: 0.2, zq: 1, iq: 0 }, f = (z, i, v) => z * v * v + i * v + 1 - z - i;
  const S = (await sim(circuit(cfg, { Vll: 330 }))).signals;
  for (const k of PH) {
    const v = S['VM' + k], pk = Math.max(...Array.from(v.slice(v.length - 3 * CYC)).map(Math.abs)) / 311, m = phasePQ(S, k);
    near(m.P, 2000 * f(0.5, 0.2, pk), 0.04 * 2000, `P${k}`); near(m.Q, 1000 * f(1, 0, pk), 0.04 * 1000, `Q${k}`);
  }
});

test('o triângulo continua o padrão: sem n e com as três correntes em triângulo', () => {
  assert.equal(getSpec('cpl_ac3', {}).ports.some((q) => q.id === 'n'), false);
});

test('Y não tem controle externo: sem pinos P/Q/FP, campos ocultos e erro explícito (com ext ligado) em vez de potência fixa', async () => {
  const ids = (p) => getSpec('cpl_ac3', p).ports.map((q) => q.id);
  assert.deepEqual(ids({ conn: 'Y', extP: true, extQ: true }), ['a', 'b', 'c', 'n', 'theta'], 'Y: nenhum pino de referência externa');
  assert.deepEqual(ids({ extP: true }), ['a', 'b', 'c', 'theta', 'P'], 'triângulo: o pino P continua');
  const w = getSpec('cpl_ac3', {}).params;
  for (const k of ['extP', 'extQ', 'extFP']) assert.deepEqual(w[k].when.conn, ['delta'], `${k} só no triângulo`);
  for (const [k, ext] of [['P', 'extP'], ['Q', 'extQ']]) await assert.rejects(() => sim(circuit({ conn: 'Y', pqmode: 'pq', P: 3000, Q: 1000, Imax: 30, Vmin: 10, [ext]: true, ports: {} })), /não aceita controle externo/, `${k} externo recusado`);
  await assert.rejects(() => sim(circuit({ conn: 'Y', pqmode: 'pf', P: 3000, FP: 0.9, Imax: 30, Vmin: 10, extFP: true })), /extFP/, 'FP externo recusado');
  // a recusa só vale para o que a forma usa: em ponly um extQ esquecido não conta
  const S = (await sim(circuit({ conn: 'Y', pqmode: 'ponly', P: 3000, Imax: 30, Vmin: 10, extQ: true }))).signals;
  near(phasePQ(S, 'a').P, 1000, TOL * 1000, 'ponly com extQ esquecido');
});

test('campos por fase seguem a forma efetiva: P em pq/pf/ponly, Q em pq/qonly; Q por fase não vale em ponly nem P em qonly', async () => {
  const p = getSpec('cpl_ac3', {}).params;
  for (const k of ['Pa', 'Pb', 'Pc']) assert.deepEqual(p[k].when.pqmode, ['pq', 'pf', 'ponly']);
  for (const k of ['Qa', 'Qb', 'Qc']) assert.deepEqual(p[k].when.pqmode, ['pq', 'qonly']);
  const w = { Pa: 3000, Pb: 1500, Pc: 500, Qa: 900, Qb: 600, Qc: 300 };
  let S = (await sim(circuit({ conn: 'Y', perphase: true, pqmode: 'ponly', P: 1, Q: 1, Imax: 30, Vmin: 10, ...w }))).signals;
  for (const k of PH) { const m = phasePQ(S, k); near(m.P, w['P' + k], TOL * 3000, `ponly P${k}`); near(m.Q, 0, 0.03 * 3000, `ponly Q${k} = 0`); }
  S = (await sim(circuit({ conn: 'Y', perphase: true, pqmode: 'qonly', P: 1, Q: 1, Imax: 30, Vmin: 10, ...w }))).signals;
  for (const k of PH) { const m = phasePQ(S, k); near(m.Q, w['Q' + k], TOL * 900 + 5, `qonly Q${k}`); near(m.P, 0, 0.03 * 900 + 5, `qonly P${k} = 0`); }
  S = (await sim(circuit({ conn: 'Y', perphase: true, pqmode: 'pf', FP: 0.8, P: 1, Q: 1, Imax: 30, Vmin: 10, ...w }))).signals;
  for (const k of PH) { const m = phasePQ(S, k); near(m.P, w['P' + k], TOL * 3000, `pf P${k}`); near(m.Q, 0.75 * w['P' + k], TOL * 2250 + 5, `pf Q${k} = P·tan φ`); }
});

test('Y no perfil unifilar: S + neutro Sn, resposta idêntica à do convencional (uma fase desequilibrada)', async () => {
  const { componentPorts } = await import('../assets/js/editor/document.js');
  const { createFastSimRegistry } = await import('../assets/js/fastsim/submodel.js');
  const { diagramOf } = await import('./helpers/diagram-builder.mjs');
  const reg = createFastSimRegistry(), cp = Object.fromEntries(Object.entries({ conn: 'Y', perphase: true, pqmode: 'pq', Imax: 30, Vmin: 10, Pa: 3000, Pb: 1500, Pc: 500, Qa: 0, Qb: 900, Qc: 400, P: 1, Q: 1, Slim: 0 }).map(([k, v]) => [k, typeof v === 'number' ? String(v) : v]));
  assert.deepEqual(componentPorts(reg, { type: 'cpl_ac3', params: { conn: 'Y', view: 'uni' } }).map((p) => p.id).sort(), ['S', 'Sn', 'theta']);
  assert.deepEqual(componentPorts(reg, { type: 'cpl_ac3', params: { view: 'uni' } }).map((p) => p.id).sort(), ['S', 'theta'], 'em triângulo não há neutro');
  const base = (uni) => [
    C('VS', 'vsine3', { a: 'sa', b: 'sb', c: 'sc', n: '0' }, { Vll: '380', f: '60', phase: '90' }),
    ...PH.flatMap((k) => [C('R' + k, 'resistor', { p: 's' + k, n: 'm' + k }, { R: '0.05' }), C('AM' + k, 'ammeter', { p: 'm' + k, n: 't' + k, i: 'i' + k }, { output: true })]),
    C('TH', 'ramp', { y: 'th' }, { slope: String(WT), t0: '0' }),
    ...(uni ? [C('JM', 'mux', { u1: 'ta', u2: 'tb', u3: 'tc', y: 'BT' }, { n: 3, as: 'bundle', conductors: 'ABC' }), C('CP', 'cpl_ac3', { S: 'BT', Sn: '0', theta: 'th' }, { ...cp, view: 'uni' })]
      : [C('CP', 'cpl_ac3', { a: 'ta', b: 'tb', c: 'tc', n: '0', theta: 'th' }, cp)]),
    ...PH.map((k) => C('PR' + k, 'probe', { u: 'i' + k }, { name: 'i' + k })),
  ];
  const go = (d) => runModel({ format: 'eevl-fastsim-model', version: 1, diagram: d, simulation: { tStop: 0.08, dt: DT, decimation: 1 } }, {}, { loader });
  const a = await go(diagramOf(reg, base(false))), b = await go(diagramOf(reg, base(true)));
  const F = Math.max(...a.signals.ia.map(Math.abs));
  assert.ok(F > 1, `F=${F}`);
  for (const k of PH) for (let i = 0; i < a.signals['i' + k].length; i++) assert.ok(Math.abs(a.signals['i' + k][i] - b.signals['i' + k][i]) <= 1e-12 * F + 1e-9 * Math.abs(a.signals['i' + k][i]), `i${k}[${i}]`);
});
