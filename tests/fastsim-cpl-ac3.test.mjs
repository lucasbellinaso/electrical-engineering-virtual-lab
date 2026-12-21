// Carga/gerador de potência constante trifásico (`cpl_ac3`; docs/FASTSIM-PLANO-MELHORIAS.md, Item 3, seções 3.4, 3.7 e 3.9): quatro quadrantes, formas pq/pf/ponly/qonly,
// referências externas e inversão dinâmica, erro angular, saturação no domínio das potências (prioridades P, Q e FP, Slim, Imax) contra as fórmulas do plano.
import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { runModel } from '../assets/js/fastsim/runner.js';
import { requestedPowers, saturatePowers, cplAc3Currents, cplAc3Inputs, deltaCurrents, effectivePriority, FP_MIN } from '../assets/js/fastsim/cpl-ac.js';
import { getSpec } from '../assets/js/editor/domains/fastsim.js';
import { C, makeLoader } from './helpers/harness.mjs';

const dir = mkdtempSync(join(tmpdir(), 'eevl-cpl3-'));
const loader = makeLoader(dir);
test.after(() => rmSync(dir, { recursive: true, force: true }));
const near = (a, b, tol, what = '') => assert.ok(Math.abs(a - b) <= tol, `${what} ${a} != ${b} (tol ${tol})`);

/* ------------------------------ núcleo: formas, saturação e correntes ------------------------------ */

test('potências solicitadas: pq, pf (sentido pelo qdir, contínuo em P = 0), ponly e qonly; sinal da entrada inverte o sentido', () => {
  const cfg = (pqmode, sigmaP = 1, sigmaQ = 1) => ({ pqmode, sigmaP, sigmaQ });
  assert.deepEqual(requestedPowers(cfg('pq', 1, 1), { P: 3000, Q: 1000 }), [3000, 1000]);
  assert.deepEqual(requestedPowers(cfg('pq', 1, -1), { P: 3000, Q: 1000 }), [3000, -1000]);   // RC
  assert.deepEqual(requestedPowers(cfg('pq', -1, 1), { P: 3000, Q: 1000 }), [-3000, 1000]);   // gerador que absorve reativo
  assert.deepEqual(requestedPowers(cfg('pq', -1, -1), { P: 3000, Q: 1000 }), [-3000, -1000]);
  assert.deepEqual(requestedPowers(cfg('pq', -1, 1), { P: -3000, Q: -1000 }), [3000, -1000], 'entrada negativa inverte o sentido configurado');
  const [P, Q] = requestedPowers(cfg('pf'), { P: 3000, FP: 0.8 });
  near(P, 3000, 1e-9); near(Q, 2250, 1e-9, 'tan φ = 0,75');
  near(requestedPowers(cfg('pf', 1, -1), { P: 3000, FP: 0.8 })[1], -2250, 1e-9, 'capacitivo');
  near(requestedPowers(cfg('pf', -1, 1), { P: 3000, FP: 0.8 })[1], 2250, 1e-9, 'qdir independe do sinal de P');
  assert.equal(requestedPowers(cfg('pf'), { P: 3000, FP: 1 })[1], 0, 'FP = 1 dá Q = 0');
  assert.equal(requestedPowers(cfg('pf'), { P: 0, FP: 0.5 })[1], 0, 'contínuo em P = 0');
  near(requestedPowers(cfg('pf'), { P: 100, FP: -0.8 })[1], -75, 1e-9, 'FP negativo inverte o reativo');
  const lim = requestedPowers(cfg('pf'), { P: 100, FP: 1e-6 })[1];
  near(lim, 100 * Math.sqrt(1 - FP_MIN ** 2) / FP_MIN, 1e-9, 'limite em FP_MIN');
  assert.deepEqual(requestedPowers(cfg('ponly'), { P: 500, Q: 99 }), [500, 0]);
  assert.deepEqual(requestedPowers(cfg('qonly'), { P: 500, Q: 99 }), [0, 99]);
});

test('saturação no domínio das potências: prioridade P, Q e FP, contínua, com Smax = 0 e sem corte dentro do disco', () => {
  assert.deepEqual(saturatePowers(1000, 500, 5000, 'P'), [1000, 500]);
  const [p, q] = saturatePowers(2500, 2000, 2799, 'P');
  near(p, 2500, 1e-9); near(q, Math.sqrt(2799 ** 2 - 2500 ** 2), 1e-9);
  const [p2, q2] = saturatePowers(2500, 2000, 2799, 'Q');
  near(q2, 2000, 1e-9); near(p2, Math.sqrt(2799 ** 2 - 2000 ** 2), 1e-9);
  const [p3, q3] = saturatePowers(2500, 2000, 2799, 'FP');
  near(Math.hypot(p3, q3), 2799, 1e-9); near(q3 / p3, 2000 / 2500, 1e-12, 'preserva o ângulo');
  assert.deepEqual(saturatePowers(-4000, 100, 3000, 'P'), [-3000, 0], 'P negativo (gerador) satura com o mesmo critério');
  assert.deepEqual(saturatePowers(10, 10, 0, 'P'), [0, 0]);
  // continuidade ao varrer P através do disco
  let prev = null;
  for (let P = -3500; P <= 3500; P += 5) { const [pl, ql] = saturatePowers(P, 1500, 2800, 'P'); if (prev) assert.ok(Math.abs(pl - prev[0]) <= 5.001 && Math.abs(ql - prev[1]) < 260, `salto em P=${P}`); prev = [pl, ql]; }
  assert.equal(effectivePriority('auto', 'pf'), 'FP'); assert.equal(effectivePriority('auto', 'pq'), 'P'); assert.equal(effectivePriority('Q', 'pf'), 'Q');
});

const lines = (V, ang) => {
  const k = 2 * Math.PI / 3, va = V * Math.cos(ang), vb = V * Math.cos(ang - k), vc = V * Math.cos(ang + k);
  return { vab: va - vb, vbc: vb - vc, va, vb, vc };
};
/** Potências reais (3/2 · (vd id + vq iq), 3/2 · (vq id − vd iq)) das correntes de linha, por Park das próprias grandezas. */
function realPowers(V, ang, I) {
  const { va, vb, vc } = lines(V, ang), p = (a, b, c) => (2 / 3) * (a * Math.cos(0) + b * Math.cos(-2 * Math.PI / 3) + c * Math.cos(2 * Math.PI / 3));
  void p;
  const P = va * I[0] + vb * I[1] + vc * I[2], Q = ((vb - vc) * I[0] + (vc - va) * I[1] + (va - vb) * I[2]) / Math.sqrt(3);
  return [P, Q];   // médias dependem do ângulo: usadas só com tensões e correntes senoidais, onde são constantes
}
const dqOf = (V, theta, ang) => { const L = lines(V, ang), a = (2 * L.va - L.vb - L.vc) / 3, b = (L.vb - L.vc) / Math.sqrt(3); return [a * Math.cos(theta) + b * Math.sin(theta), -a * Math.sin(theta) + b * Math.cos(theta)]; };

test('formulação exata: P e Q reais iguais aos pedidos, para qualquer erro de ângulo; alinhada: P − Q tan δ e Q + P tan δ', () => {
  const V = 311, out = new Float64Array(3);
  for (const delta of [0, 0.1, -0.3, 0.5]) for (const [P, Q] of [[3000, 1000], [3000, -1000], [-3000, 1000], [-3000, -1000]]) {
    const theta = 0.7, ang = theta + delta, args = { ...lines(V, ang), theta, P, Q, Imax: 100, Vmin: 1, priority: 'P' };
    cplAc3Currents({ ...args, pqform: 'exact' }, out);
    let [pr, qr] = realPowers(V, ang, out);
    near(pr, P, 1e-6, `exata δ=${delta}`); near(qr, Q, 1e-6);
    cplAc3Currents({ ...args, pqform: 'aligned' }, out);
    [pr, qr] = realPowers(V, ang, out);
    near(pr, P - Q * Math.tan(delta), 1e-6, `alinhada P δ=${delta}`); near(qr, Q + P * Math.tan(delta), 1e-6, `alinhada Q δ=${delta}`);
  }
});

test('exemplo do plano (V = 311 V, δ = 0,3, Imax = 6 A, P = 2500 W, Q = 2000 var): prioridade P deixa 2500 W e 1258,7 var com |I| = 6 A; recorte direto de id, iq não é prioridade', () => {
  const V = 311, delta = 0.3, theta = 0.4, ang = theta + delta, out = new Float64Array(3);
  const [vd, vq] = dqOf(V, theta, ang);
  near(vd, 297.1, 0.05); near(vq, 91.9, 0.05);
  const info = cplAc3Currents({ ...lines(V, ang), theta, P: 2500, Q: 2000, Imax: 6, Vmin: 1, pqform: 'exact', priority: 'P' }, out);
  near(info.Smax, 2799, 1); assert.ok(info.limited);
  near(info.P, 2500, 1e-9); near(info.Q, 1258.7, 0.1);
  near(Math.max(...[...out].map(Math.abs)) > 0 ? Math.hypot(...(() => { const a = (2 * out[0] - out[1] - out[2]) / 3, b = (out[1] - out[2]) / Math.sqrt(3); return [a, b]; })()) : 0, 6, 1e-9, '|I| = Imax');
  const [pr, qr] = realPowers(V, ang, out);
  near(pr, 2500, 1e-6); near(qr, 1258.7, 0.1);
  // recorte direto em id, iq (sem prioridade): |I| = 6 A, mas P e Q reais saem dos pedidos
  const k = 2 / (3 * (vd * vd + vq * vq)), id0 = k * (vd * 2500 + vq * 2000), iq0 = k * (vq * 2500 - vd * 2000);
  assert.ok(Math.hypot(id0, iq0) > 6);
  const id = Math.min(id0, 6), iq = Math.sign(iq0) * Math.min(Math.abs(iq0), Math.sqrt(36 - id * id));
  near(1.5 * (vd * id + vq * iq), 2674, 3, 'P do recorte direto'); near(1.5 * (vq * id - vd * iq), 827, 3, 'Q do recorte direto');
  const q = cplAc3Currents({ ...lines(V, ang), theta, P: 2500, Q: 2000, Imax: 6, Vmin: 1, pqform: 'exact', priority: 'Q' }, out);
  near(q.Q, 2000, 1e-9, 'prioridade Q preserva Q');
  const f = cplAc3Currents({ ...lines(V, ang), theta, P: 2500, Q: 2000, Imax: 6, Vmin: 1, pqform: 'exact', priority: 'FP' }, out);
  near(f.Q / f.P, 0.8, 1e-12, 'prioridade FP preserva o ângulo');
});

test('Slim independente de Imax: vale o menor; subtensão e tensão nula não dão corrente infinita', () => {
  const V = 311, out = new Float64Array(3), args = { ...lines(V, 0), theta: 0, P: 4000, Q: 0, Imax: 50, Vmin: 10, pqform: 'aligned', priority: 'P' };
  near(cplAc3Currents({ ...args, Slim: 1500 }, out).Smax, 1500, 1e-9, 'Slim < S_I');
  near(cplAc3Currents({ ...args, Slim: 1e9 }, out).Smax, 1.5 * V * 50, 1e-6, 'Slim > S_I');
  near(cplAc3Currents({ ...args }, out).P, 4000, 1e-9, 'sem Slim e longe do limite');
  cplAc3Currents({ ...args, ...lines(0, 0) }, out); assert.ok([...out].every((x) => Number.isFinite(x) && Math.abs(x) < 1e-9), 'tensão nula: corrente zero');
  cplAc3Currents({ ...args, ...lines(1, 0) }, out); assert.ok([...out].every((x) => Math.abs(x) <= 50 + 1e-9), 'subtensão: ≤ Imax');
});

test('correntes de linha somam zero e as fontes em triângulo reproduzem-nas', () => {
  const out = new Float64Array(3), d = new Float64Array(3);
  cplAc3Currents({ ...lines(311, 1.1), theta: 0.9, P: 2000, Q: -500, Imax: 50, Vmin: 5 }, out);
  near(out[0] + out[1] + out[2], 0, 1e-12);
  deltaCurrents(out, d);
  near(d[0] - d[2], out[0], 1e-12); near(d[1] - d[0], out[1], 1e-12); near(d[2] - d[1], out[2], 1e-12);
});

test('descritor: pinos por forma e caixas, campos condicionais e categoria machines; núcleo interno fora da paleta', () => {
  const ids = (p) => getSpec('cpl_ac3', p).ports.map((q) => q.id);
  assert.deepEqual(ids({}), ['a', 'b', 'c', 'theta']);
  assert.deepEqual(ids({ extP: true, extQ: true }), ['a', 'b', 'c', 'theta', 'P', 'Q']);
  assert.deepEqual(ids({ pqmode: 'pf', extP: true, extFP: true }), ['a', 'b', 'c', 'theta', 'P', 'FP']);
  assert.deepEqual(ids({ pqmode: 'ponly', extP: true, extQ: true }), ['a', 'b', 'c', 'theta', 'P']);
  assert.deepEqual(ids({ pqmode: 'qonly', extP: true, extQ: true }), ['a', 'b', 'c', 'theta', 'Q']);
  assert.deepEqual(cplAc3Inputs({ pqmode: 'pf', extFP: true }), ['theta', 'FP']);
  const s = getSpec('cpl_ac3', {});
  assert.equal(s.cat, 'machines'); assert.equal(getSpec('cpl_ac3_core', {}).cat, 'variant');
  assert.deepEqual(s.params.Q.when, { pqmode: ['pq', 'qonly'], extQ: [false] });
  assert.ok(getSpec('cpl_ac3', {}).ports.filter((q) => q.id === 'theta').every((q) => q.offset.x === 0), 'theta à esquerda');
});

/* ------------------------------ simulação: rede, quatro quadrantes, referências externas, saturação ------------------------------ */

const WT = 2 * Math.PI * 60, DT = 1e-5, CYC = Math.round(1 / 60 / DT);
function circuit(cp, extra = [], ports = {}) {
  return [
    C('VS', 'vsine3', { a: 'sa', b: 'sb', c: 'sc', n: '0' }, { Vll: 380, f: 60, phase: 90 }),   // v_a = Vpk cos(ωt): θ = ωt é o ângulo da rede
    ...['a', 'b', 'c'].map((k) => C('R' + k, 'resistor', { p: 's' + k, n: 'm' + k }, { R: 0.05 })),
    ...['a', 'b', 'c'].map((k) => C('L' + k, 'inductor', { p: 'm' + k, n: 't' + k }, { L: 1e-4 })),
    C('TH', 'ramp', { y: 'th' }, { slope: WT, t0: 0 }),
    C('CP1', 'cpl_ac3', { a: 'ta', b: 'tb', c: 'tc', theta: 'th', ...ports }, cp),
    ...['a', 'b', 'c'].map((k) => C('VM' + k, 'voltmeter', { p: 't' + k, v: 'v' + k }, { grounded: 1 })),
    ...['a', 'b', 'c'].map((k) => C('AM' + k, 'ammeter', { p: 'm' + k, n: 't' + k, i: 'i' + k }, {})),
    ...extra,
  ];
}
const sim = (components, tStop = 0.1) => runModel({ format: 'eevl-fastsim-model', version: 1, name: 't', netlist: { components }, simulation: { tStop, dt: DT, decimation: 1 } }, {}, { loader });
/** P e Q (média de janela) e pico de corrente a partir das tensões de terminal e correntes de linha. */
function powers(S, from, to) {
  let P = 0, Q = 0, Ipk = 0, n = 0;
  for (let k = from; k < to; k++) {
    const va = S.VMa[k], vb = S.VMb[k], vc = S.VMc[k], ia = S.AMa[k], ib = S.AMb[k], ic = S.AMc[k];
    P += va * ia + vb * ib + vc * ic; Q += ((vb - vc) * ia + (vc - va) * ib + (va - vb) * ic) / Math.sqrt(3);
    Ipk = Math.max(Ipk, Math.abs(ia), Math.abs(ib), Math.abs(ic)); n++;
  }
  return { P: P / n, Q: Q / n, Ipk };
}
const tail = (S) => powers(S, S.VMa.length - 3 * CYC, S.VMa.length);
// um passo de atraso da fonte controlada gira a corrente de ω·dt (≈ 0,2°): erro de Q de P·ω·dt (≈ 1 %)
const TOL = 0.015;

test('quatro quadrantes na rede: P e Q medidos coincidem com as referências, nos sinais da convenção passiva (formulação exata)', async () => {
  for (const [pdir, qdir, sp, sq] of [['load', 'ind', 1, 1], ['load', 'cap', 1, -1], ['gen', 'ind', -1, 1], ['gen', 'cap', -1, -1]]) {
    const r = await sim(circuit({ pdir, qdir, pqmode: 'pq', P: 3000, Q: 1000, Imax: 20, Vmin: 10, pqform: 'exact' }));
    const m = tail(r.signals);
    near(m.P, sp * 3000, TOL * 3000, `${pdir}/${qdir} P`); near(m.Q, sq * 1000, TOL * 3000, `${pdir}/${qdir} Q`);
  }
});

test('formulação alinhada na rede: o erro de ângulo da queda de tensão desloca P e Q como P − Q tan δ', async () => {
  const r = await sim(circuit({ pdir: 'load', qdir: 'ind', pqmode: 'pq', P: 6000, Q: 3000, Imax: 30, Vmin: 10, pqform: 'aligned' }));
  const S = r.signals, m = tail(S), n = S.VMa.length, k = n - 1;
  // δ = ângulo da tensão de terminal em relação a θ, medido em dq no fim da simulação (média de um ciclo)
  let vd = 0, vq = 0;
  for (let j = n - CYC; j < n; j++) { const th = WT * j * DT, a = (2 * S.VMa[j] - S.VMb[j] - S.VMc[j]) / 3, b = (S.VMb[j] - S.VMc[j]) / Math.sqrt(3); vd += a * Math.cos(th) + b * Math.sin(th); vq += -a * Math.sin(th) + b * Math.cos(th); }
  const tan = vq / vd; void k;
  near(m.P, 6000 - 3000 * tan, 0.02 * 6000, 'P'); near(m.Q, 3000 + 6000 * tan, 0.02 * 6000, 'Q');
});

test('forma pf: FP e sentido do reativo; ponly mede Q ≈ 0; qonly mede P ≈ 0', async () => {
  const run = (cp) => sim(circuit({ pqform: 'exact', Imax: 20, Vmin: 10, ...cp })).then((r) => tail(r.signals));
  let m = await run({ pqmode: 'pf', P: 3000, FP: 0.8, qdir: 'ind' }); near(m.P, 3000, TOL * 3000); near(m.Q, 2250, TOL * 3000, 'indutivo');
  m = await run({ pqmode: 'pf', P: 3000, FP: 0.8, qdir: 'cap' }); near(m.Q, -2250, TOL * 3000, 'capacitivo');
  m = await run({ pqmode: 'pf', P: 3000, FP: 1 }); near(m.Q, 0, 0.01 * 3000, 'FP = 1');
  m = await run({ pqmode: 'ponly', P: 3000 }); near(m.P, 3000, TOL * 3000); near(m.Q, 0, 0.01 * 3000, 'só P');
  m = await run({ pqmode: 'qonly', Q: 2000, qdir: 'cap' }); near(m.P, 0, 0.01 * 3000, 'só Q'); near(m.Q, -2000, 0.02 * 2000);
});

test('referências externas e inversão dinâmica: P entra pelo pino e o sinal inverte o sentido; passagem por zero sem salto de corrente', async () => {
  const comps = circuit({ pdir: 'load', pqmode: 'ponly', extP: true, Imax: 30, Vmin: 10, pqform: 'exact' }, [C('SP', 'ramp', { y: 'pref' }, { slope: 3000 / 0.04, t0: 0 }), C('OFS', 'constant', { y: 'p0' }, { value: -1500 })], { P: 'pr' });
  comps.push(C('SM', 'sum', { u1: 'pref', u2: 'p0', y: 'pr' }, { signs: '++' }));
  const r = await sim(comps, 0.08), S = r.signals;
  // P(t) = 3000/0.04 · t − 1500 : de −1500 W (gerador) a +1500 W em 40 ms, depois sobe a +4500 W (limitada por Imax)
  const win = (t0) => powers(S, Math.round(t0 / DT), Math.round(t0 / DT) + CYC);
  near(win(0.004).P, 75000 * 0.0127 - 1500, 160, 'P em ~12 ms'); assert.ok(win(0.004).P < 0, 'gerador');
  assert.ok(win(0.03).P > 0, 'carga depois de cruzar zero');
  let maxJump = 0; for (let k = Math.round(0.003 / DT); k < S.AMa.length; k++) maxJump = Math.max(maxJump, Math.abs(S.AMa[k] - S.AMa[k - 1]));
  assert.ok(maxJump < 3, `corrente contínua na inversão (maior salto ${maxJump} A)`);
});

test('saturação na rede: |i| ≤ Imax com prioridade P; Q é reduzido primeiro', async () => {
  const r = await sim(circuit({ pdir: 'load', pqmode: 'pq', P: 4000, Q: 6000, Imax: 12, Vmin: 10, pqform: 'exact', priority: 'P' }));
  const m = tail(r.signals);
  assert.ok(m.Ipk <= 12 * 1.03, `pico ${m.Ipk}`);
  near(m.P, 4000, 0.03 * 4000, 'P preservado'); assert.ok(m.Q < 6000 * 0.8 && m.Q > 0, `Q reduzido (${m.Q})`);
  near(Math.hypot(m.P, m.Q), 1.5 * Math.hypot(1, 0) * 12 * 310.2 * 0.98, 0.04 * 5500, 'no limite de potência aparente');
  const q = tail((await sim(circuit({ pdir: 'load', pqmode: 'pq', P: 6000, Q: 3000, Imax: 12, Vmin: 10, pqform: 'exact', priority: 'Q' }))).signals);
  assert.ok(q.Ipk <= 12 * 1.03); near(q.Q, 3000, 0.03 * 3000, 'prioridade Q'); assert.ok(q.P < 6000 * 0.85);
  const s = tail((await sim(circuit({ pdir: 'load', pqmode: 'pq', P: 6000, Q: 0, Imax: 30, Slim: 3000, Vmin: 10, pqform: 'exact' }))).signals);
  near(Math.hypot(s.P, s.Q), 3000, 0.03 * 3000, 'Slim limita a potência aparente');
});

test('validações: P ou Imax inválidos e porta sem ligação são erros do modelo', async () => {
  await assert.rejects(sim(circuit({ pdir: 'load', pqmode: 'pq', P: -1, Q: 0, Imax: 8, Vmin: 10 }), 1e-4), /P inválido/);
  await assert.rejects(sim(circuit({ pdir: 'load', pqmode: 'pq', P: 1, Q: 0, Imax: 0, Vmin: 10 }), 1e-4), /Imax inválido/);
  await assert.rejects(sim(circuit({ pdir: 'load', pqmode: 'pq', P: 1, Q: 0, Imax: 5, Vmin: 10 }).map((c) => (c.id === 'CP1' ? { ...c, ports: { a: 'ta', b: 'tb', c: 'tc' } } : c)), 1e-4), /theta/);
});
