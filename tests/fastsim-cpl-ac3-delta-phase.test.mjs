// `cpl_ac3` em triângulo por fase (Etapa Z2): três cargas monofásicas ab, bc e ca com P e Q próprios, ZIP em cada ramo; conferido contra a solução em fasores.
import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { runModel } from '../assets/js/fastsim/runner.js';
import { getSpec } from '../assets/js/editor/domains/fastsim.js';
import * as cx from '../assets/js/core/complex.js';
import { C, makeLoader } from './helpers/harness.mjs';

const dir = mkdtempSync(join(tmpdir(), 'eevl-cpl3d-')), loader = makeLoader(dir);
test.after(() => rmSync(dir, { recursive: true, force: true }));
const WT = 2 * Math.PI * 60, DT = 1e-5, PH = ['a', 'b', 'c'], N = Math.round(3 / 60 / DT);
const circuit = (cp, { Vll = 380, drop = [1, 1, 1] } = {}) => [
  ...PH.map((k, j) => C('V' + k, 'vsine', { p: 's' + k, n: '0' }, { Vpk: Vll * Math.sqrt(2 / 3) * drop[j], f: 60, phase: 90 - 120 * j })),
  ...PH.map((k) => C('R' + k, 'resistor', { p: 's' + k, n: 'm' + k }, { R: 0.05 })),
  C('TH', 'ramp', { y: 'th' }, { slope: WT, t0: 0 }),
  C('CP1', 'cpl_ac3', { a: 'ta', b: 'tb', c: 'tc', ...(cp.conn === 'Y' ? { n: '0' } : {}), theta: 'th' }, cp),
  ...PH.map((k) => C('VM' + k, 'voltmeter', { p: 't' + k, v: 'v' + k }, { grounded: 1 })),
  ...PH.map((k) => C('AM' + k, 'ammeter', { p: 'm' + k, n: 't' + k, i: 'i' + k }, {})),
];
const sim = async (components) => (await runModel({ format: 'eevl-fastsim-model', version: 1, name: 't', netlist: { components }, simulation: { tStop: 0.1, dt: DT, decimation: 1 } }, {}, { loader })).signals;
/** Fasor de pico da fundamental (referência cos ωt) nos 3 últimos ciclos. */
function phasor(x) {
  let re = 0, im = 0; const n = x.length;
  for (let j = n - N; j < n; j++) { re += x[j] * Math.cos(WT * j * DT); im -= x[j] * Math.sin(WT * j * DT); }
  return cx.make(2 * re / N, 2 * im / N);
}
/** Correntes de linha (fasores de pico) pedidas por três cargas em triângulo com as tensões medidas nos terminais: I = conj(2S/V) em cada ramo. */
function lineCurrents(S, load) {
  const V = PH.map((k) => phasor(S['VM' + k])), I = [0, 1, 2].map((j) => {
    const v = cx.sub(V[j], V[(j + 1) % 3]), [P, Q] = load(j, cx.abs(v));
    return cx.conj(cx.div(cx.make(2 * P, 2 * Q), v));
  });
  return [0, 1, 2].map((j) => cx.sub(I[j], I[(j + 2) % 3]));
}
const close = (S, expected, tol) => { const F = Math.max(...expected.map((x) => cx.abs(x))); PH.forEach((k, j) => { const e = cx.abs(cx.sub(phasor(S['AM' + k]), expected[j])); assert.ok(e <= tol * F, `i${k}: erro ${e} de ${F}`); }); };
const W = { Pa: 3000, Pb: 1500, Pc: 500, Qa: 0, Qb: 900, Qc: 400 }, KW = { pqmode: 'pq', P: 1, Q: 1, Imax: 60, Vmin: 10 };

test('triângulo por fase: sem neutro, sem controles externos; sem perphase nada muda', async () => {
  const ids = (p) => getSpec('cpl_ac3', p).ports.map((q) => q.id);
  assert.deepEqual(ids({ perphase: true }), ['a', 'b', 'c', 'theta']);
  assert.deepEqual(ids({ perphase: true, extP: true }), ['a', 'b', 'c', 'theta']);
  assert.deepEqual(ids({ extP: true }), ['a', 'b', 'c', 'theta', 'P']);
  await assert.rejects(() => sim(circuit({ ...KW, ...W, perphase: true, extP: true })), /triângulo por fase.*não aceita controle externo de P/);
});

test('P e Q próprios em ab, bc e ca: correntes de linha iguais às da solução em fasores, com soma nula', async () => {
  const S = await sim(circuit({ ...KW, ...W, perphase: true }));
  close(S, lineCurrents(S, (j) => [W['P' + PH[j]], W['Q' + PH[j]]]), 0.01);
  const n = S.AMa.length; for (let j = n - N; j < n; j += 97) assert.ok(Math.abs(S.AMa[j] + S.AMb[j] + S.AMc[j]) < 1e-6);
});

test('uma só carga entre a e b: a fase c fica sem corrente', async () => {
  const S = await sim(circuit({ ...KW, ...W, Pb: 0, Pc: 0, Qb: 0, Qc: 0, perphase: true }));
  assert.ok(cx.abs(phasor(S.AMc)) < 1e-6);
  assert.ok(cx.abs(cx.add(phasor(S.AMa), phasor(S.AMb))) < 1e-6);
});

test('ZIP por ramo: cada um segue a sua tensão de linha, com V0 de fase (rede com a fase a afundada)', async () => {
  const z = { loadModel: 'zip', V0: 310.27, zp: 0.5, ip: 0.2, zq: 1, iq: 0 };
  const S = await sim(circuit({ ...KW, ...W, ...z, perphase: true }, { drop: [0.9, 1, 1] }));
  const seen = [];
  const expected = lineCurrents(S, (j, vpk) => { const v = vpk / (Math.sqrt(3) * z.V0); seen.push(v); return [W['P' + PH[j]] * (0.5 * v * v + 0.2 * v + 0.3), W['Q' + PH[j]] * v * v]; });
  assert.ok(seen[0] < 0.96 && seen[1] > 0.99, `tensões ${seen}`);
  // o ângulo de cada ramo vem do θ externo: com a fase a em 0,9 as tensões ab e ca giram 1,7°, daí a tolerância maior
  close(S, expected, 0.04);
});

test('carga equilibrada: Y e triângulo por fase dão as mesmas correntes, também com ZIP, em saturação e abaixo de Vmin', async () => {
  const eq = { Pa: 2000, Pb: 2000, Pc: 2000, Qa: 800, Qb: 800, Qc: 800, perphase: true };
  for (const [what, extra] of [['normal', {}], ['ZIP', { loadModel: 'zip', V0: 330, zp: 0.4, ip: 0.3, zq: 0.6, iq: 0.1 }], ['Imax', { Imax: 8 }], ['Slim', { Slim: 4000 }], ['Vmin', { Vmin: 400 }]]) {
    const y = await sim(circuit({ ...KW, ...eq, ...extra, conn: 'Y' })), d = await sim(circuit({ ...KW, ...eq, ...extra }));
    for (const k of PH) { const a = phasor(y['AM' + k]), b = phasor(d['AM' + k]); assert.ok(cx.abs(cx.sub(a, b)) <= 0.002 * cx.abs(a), `${what} i${k}: ${cx.abs(a)} e ${cx.abs(b)}`); }
  }
});
