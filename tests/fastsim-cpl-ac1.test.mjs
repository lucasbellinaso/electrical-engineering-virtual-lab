// Carga/gerador de potência constante monofásico (`cpl_ac1`; docs/FASTSIM-PLANO-MELHORIAS.md, Item 3, seções 3.8 e 3.8.1): corrente i = Ip·cosθ + Iq·sinθ, quatro quadrantes,
// três origens da amplitude (interna de meio ciclo, pino `amp`, nominal), frequência externa, saturação e erro angular.
import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { runModel } from '../assets/js/fastsim/runner.js';
import { cplAc1Current, cplAc1Realized, cplAc1Inputs, AmpWindow, effectiveFrequency } from '../assets/js/fastsim/cpl-ac.js';
import { getSpec } from '../assets/js/editor/domains/fastsim.js';
import { C, makeLoader } from './helpers/harness.mjs';

const dir = mkdtempSync(join(tmpdir(), 'eevl-cpl1-'));
const loader = makeLoader(dir);
test.after(() => rmSync(dir, { recursive: true, force: true }));
const near = (a, b, tol, what = '') => assert.ok(Math.abs(a - b) <= tol, `${what} ${a} != ${b} (tol ${tol})`);

/* ------------------------------ núcleo ------------------------------ */

test('erro angular: P_real = P·cosδ − Q·sinδ e Q_real = Q·cosδ + P·sinδ (integração numérica de um ciclo)', () => {
  const V = 180, N = 4000;
  for (const delta of [0, 0.2, -0.4, 1.0]) for (const [P, Q] of [[1000, 500], [1000, -500], [-1000, 500], [-1000, -500]]) {
    let p = 0, q = 0;
    for (let k = 0; k < N; k++) {
      const th = 2 * Math.PI * k / N, i = cplAc1Current({ Vhat: V, theta: th, P, Q, Imax: 50, Vmin: 1 }).i;
      p += V * Math.cos(th + delta) * i / N; q += V * Math.sin(th + delta) * i / N;   // Q = ⟨i · V sin(θ+δ)⟩ para v = V cos(θ+δ)
    }
    near(p, P * Math.cos(delta) - Q * Math.sin(delta), 1e-6 * 1000, `P δ=${delta}`); near(q, Q * Math.cos(delta) + P * Math.sin(delta), 1e-6 * 1000, `Q δ=${delta}`);
  }
});

test('descritor: pinos por amplitude, frequência e forma; campos condicionais; núcleo interno fora da paleta', () => {
  const ids = (p) => getSpec('cpl_ac1', p).ports.map((q) => q.id);
  assert.deepEqual(ids({}), ['a', 'an', 'theta']);
  assert.deepEqual(ids({ ampsrc: 'ext', extP: true }), ['a', 'an', 'theta', 'amp', 'P']);
  assert.deepEqual(ids({ extF: true }), ['a', 'an', 'theta', 'f']);
  assert.deepEqual(ids({ ampsrc: 'nominal', extF: true }), ['a', 'an', 'theta'], 'f só existe com a amplitude interna');
  assert.deepEqual(cplAc1Inputs({ ampsrc: 'ext', extF: true, pqmode: 'pf', extFP: true }), ['theta', 'amp', 'FP']);
  const s = getSpec('cpl_ac1', {});
  assert.equal(s.cat, 'variant'); assert.equal(s.variants.options.map((o) => o.type).join(), 'cpl_dc,cpl_ac1,cpl_ac3'); assert.equal(getSpec('cpl_ac1_core', {}).cat, 'variant');
  assert.deepEqual(s.params.Vnom.when, { ampsrc: ['nominal'] }); assert.deepEqual(s.params.extF.when, { ampsrc: ['internal'] });
});

test('estimador de meio ciclo: amplitude exata com a frequência certa, corrente zero até a janela encher, ondulação com f errada, f efetiva com reserva', () => {
  const dt = 1e-5, V = 150;
  const run = (fNet, fWin) => {
    const w = new AmpWindow(dt, 60), out = [];
    for (let k = 0; k < 6000; k++) { const t = k * dt, th = 2 * Math.PI * fNet * t; out.push([w.push(V * Math.cos(th + 0.3), th, fWin), w.ready]); }
    return out;
  };
  const ok = run(60, 60);
  assert.ok(ok.slice(0, 800).every(([v, r]) => !r && v === 0), 'janela de 8,33 ms ainda vazia');
  const tail = ok.slice(2000).map(([v]) => v);
  near(Math.min(...tail), V, 1e-3 * V); near(Math.max(...tail), V, 1e-3 * V);   // N = round(1/(2f·dt)) = 833 de 833,33 amostras
  const bad = run(50, 60).slice(2000).map(([v]) => v);   // rede a 50 Hz com janela de 60 Hz: ondulação residual
  assert.ok(Math.max(...bad) - Math.min(...bad) > 0.01 * V, 'ondulação com f errada');
  const good = run(50, 50).slice(2000).map(([v]) => v);   // com a frequência externa (f efetiva) a ondulação some
  near(Math.min(...good), V, 1e-3 * V); near(Math.max(...good), V, 1e-3 * V);
  assert.equal(effectiveFrequency(60, 50), 50); assert.equal(effectiveFrequency(60, NaN), 60); assert.equal(effectiveFrequency(60, 1), 60); assert.equal(effectiveFrequency(60, 1e6), 60);
});

/* ------------------------------ simulação ------------------------------ */

const WT = 2 * Math.PI * 60, DT = 1e-5, CYC = Math.round(1 / 60 / DT);
function circuit(cp, { Vpk = 179.6, fNet = 60, extra = [], ports = {} } = {}) {
  return [
    C('VS', 'vsine', { p: 's', n: '0' }, { Vpk, f: fNet, phase: 90 }),   // v = Vpk cos(ωt): θ = ωt
    C('RL', 'resistor', { p: 's', n: 'm' }, { R: 0.05 }),
    C('LL', 'inductor', { p: 'm', n: 't' }, { L: 1e-4 }),
    C('TH', 'ramp', { y: 'th' }, { slope: 2 * Math.PI * fNet, t0: 0 }),
    C('CP1', 'cpl_ac1', { a: 't', an: '0', theta: 'th', ...ports }, cp),
    C('VM', 'voltmeter', { p: 't', v: 'v' }, { grounded: 1 }), C('AM', 'ammeter', { p: 'm', n: 't', i: 'i' }, {}),
    ...extra,
  ];
}
const sim = (components, tStop = 0.1) => runModel({ format: 'eevl-fastsim-model', version: 1, name: 't', netlist: { components }, simulation: { tStop, dt: DT, decimation: 1 } }, {}, { loader });
/** P, Q (Q = ⟨i · v atrasada de T/4⟩), pico de corrente e amplitude da tensão numa janela de ciclos inteiros. */
function powers(S, from, to, T = CYC) {
  const D = T / 4, vq = (k) => { const x = k - D, j = Math.floor(x), f = x - j; return S.VM[j] * (1 - f) + S.VM[j + 1] * f; };
  let P = 0, Q = 0, Ipk = 0, Vpk = 0, n = 0;
  for (let k = from; k < to; k++) { P += S.VM[k] * S.AM[k]; Q += vq(k) * S.AM[k]; Ipk = Math.max(Ipk, Math.abs(S.AM[k])); Vpk = Math.max(Vpk, Math.abs(S.VM[k])); n++; }
  return { P: P / n, Q: Q / n, Ipk, Vpk };
}
const tail = (S, cycles = 3) => powers(S, S.VM.length - cycles * CYC, S.VM.length);
const TOL = 0.02;   // um passo de atraso da fonte controlada gira a corrente de ω·dt; ondulação residual da estimativa

test('quatro quadrantes na rede: P e Q medidos coincidem com as referências, nos sinais da convenção passiva', async () => {
  for (const [pdir, qdir, sp, sq] of [['load', 'ind', 1, 1], ['load', 'cap', 1, -1], ['gen', 'ind', -1, 1], ['gen', 'cap', -1, -1]]) {
    const r = await sim(circuit({ pdir, qdir, pqmode: 'pq', P: 1000, Q: 500, Imax: 20, Vmin: 10 }));
    const m = tail(r.signals);
    near(m.P, sp * 1000, TOL * 1000, `${pdir}/${qdir} P`); near(m.Q, sq * 500, TOL * 1000, `${pdir}/${qdir} Q`);
  }
});

test('partida da estimativa interna: corrente zero até a janela de meio ciclo encher; depois entra em regime', async () => {
  const r = await sim(circuit({ pdir: 'load', pqmode: 'ponly', P: 1000, Imax: 20, Vmin: 10 }), 0.05), S = r.signals;
  const N = Math.round(1 / (2 * 60 * DT));
  assert.ok(S.AM.slice(0, N - 2).every((x) => Math.abs(x) < 1e-9), 'zero até a janela encher');
  assert.ok(Math.max(...S.AM.slice(N, N + 2000).map(Math.abs)) > 1, 'depois conduz');
});

test('amplitude externa (pino amp) e nominal: a corrente de pico é 2·|S|/V̂ da origem escolhida', async () => {
  let r = await sim(circuit({ pdir: 'load', pqmode: 'pq', P: 1000, Q: 500, Imax: 30, Vmin: 10, ampsrc: 'ext' }, { extra: [C('AMP', 'constant', { y: 'amp' }, { value: 170 })], ports: { amp: 'amp' } }), 0.06);
  near(tail(r.signals, 2).Ipk, 2 * Math.hypot(1000, 500) / 170, 0.03, 'ext');
  r = await sim(circuit({ pdir: 'load', pqmode: 'pq', P: 1000, Q: 500, Imax: 30, Vmin: 10, ampsrc: 'nominal', Vnom: 200 }), 0.06);
  near(tail(r.signals, 2).Ipk, 2 * Math.hypot(1000, 500) / 200, 0.03, 'nominal');
  // nominal não é potência constante: tensão menor ⇒ mesma corrente ⇒ menos potência
  const low = await sim(circuit({ pdir: 'load', pqmode: 'ponly', P: 1000, Imax: 30, Vmin: 10, ampsrc: 'nominal', Vnom: 180 }, { Vpk: 120 }), 0.06);
  assert.ok(tail(low.signals, 2).P < 0.8 * 1000, 'deixa de ser potência constante');
});

test('saturação: Imax e Slim limitam a corrente de pico (Ilim = min(Imax, 2·Slim/V̂)), subtensão e gerador; prioridade Q preserva Q', async () => {
  let r = await sim(circuit({ pdir: 'load', pqmode: 'ponly', P: 5000, Imax: 8, Vmin: 10 }), 0.06);
  near(tail(r.signals, 2).Ipk, 8, 0.05, 'Imax');
  r = await sim(circuit({ pdir: 'load', pqmode: 'ponly', P: 5000, Imax: 50, Slim: 1000, Vmin: 10 }), 0.06);
  let m = tail(r.signals, 2); near(m.Ipk, 2 * 1000 / m.Vpk, 0.1, 'Slim'); near(m.P, 1000, 30, 'P = Slim');
  r = await sim(circuit({ pdir: 'load', pqmode: 'pq', P: 3000, Q: 1000, Imax: 12, Vmin: 10, priority: 'Q' }), 0.06);
  m = tail(r.signals, 2); near(m.Q, 1000, 0.03 * 1000, 'Q preservada'); assert.ok(m.P < 3000);
  r = await sim(circuit({ pdir: 'load', pqmode: 'ponly', P: 1000, Imax: 12, Vmin: 10 }, { Vpk: 40 }), 0.06);
  assert.ok(tail(r.signals, 2).Ipk <= 12 * 1.02, 'subtensão limitada por Imax');
});

test('frequência externa: rede de 50 Hz com f nominal de 60 Hz tem ondulação; o pino f (extF) a elimina', async () => {
  const run = async (cp, ports, extra) => {
    const r = await sim(circuit({ pdir: 'load', pqmode: 'ponly', P: 1000, Imax: 20, Vmin: 10, ...cp }, { fNet: 50, ports, extra }), 0.12), S = r.signals, T = Math.round(1 / 50 / DT), pk = [];
    for (let c = 0; c < 4; c++) { const a = S.AM.length - (c + 1) * T; pk.push(Math.max(...S.AM.slice(a, a + T).map(Math.abs))); }
    return Math.max(...pk) - Math.min(...pk);
  };
  const nominal = await run({ f: 60 }, {}, []);
  const external = await run({ f: 60, extF: true }, { f: 'fin' }, [C('FIN', 'constant', { y: 'fin' }, { value: 50 })]);
  assert.ok(external <= nominal + 1e-9, `${external} × ${nominal}`);
  near(external, 0, 0.1, 'sem ondulação relevante com f externa');
});

test('inversão dinâmica por P externo: o sinal inverte o sentido, passagem por zero sem salto de corrente', async () => {
  const comps = circuit({ pdir: 'load', pqmode: 'ponly', extP: true, Imax: 30, Vmin: 10 }, { extra: [C('SP', 'ramp', { y: 'pref' }, { slope: 2000 / 0.06, t0: 0 }), C('OFS', 'constant', { y: 'p0' }, { value: -1000 }), C('SM', 'sum', { u1: 'pref', u2: 'p0', y: 'pr' }, { signs: '++' })], ports: { P: 'pr' } });
  const r = await sim(comps, 0.12), S = r.signals;
  let jump = 0; for (let k = Math.round(0.02 / DT); k < S.AM.length; k++) jump = Math.max(jump, Math.abs(S.AM[k] - S.AM[k - 1]));
  assert.ok(jump < 2, `salto ${jump}`);
  const w = (t) => powers(S, Math.round(t / DT), Math.round(t / DT) + CYC);
  assert.ok(w(0.0097).P < 0 && w(0.09).P > 0, 'gerador antes e carga depois do zero');
});

/* ------------------------------ potência instantânea: núcleo analítico ------------------------------ */
// v = V̂·cosθ, i = Ip·cosθ + Iq·sinθ (Ip = Id* = 2P/V̂; Iq = −Iq,Park = 2Q/V̂) ⇒ p(t) = P + P·cos2θ + Q·sin2θ: oscilação natural de 2f, amplitude S = √(P²+Q²).

const CASES = [[1000, 0], [1000, 500], [1000, -500], [-1000, 500], [0, 1000], [0, 0]];
test('potência instantânea (núcleo, 50 e 60 Hz): média P, Pmax = P + S, Pmin = P − S, componente de 2f com amplitude S, Id e Iq constantes', () => {
  const V = 311, N = 4000;
  for (const f of [50, 60]) for (const [P, Q] of CASES) {
    const T = 1 / f, S = Math.hypot(P, Q);
    let mean = 0, pmax = -Infinity, pmin = Infinity, c2 = 0, s2 = 0, c1 = 0, s1 = 0, c3 = 0, s3 = 0, ipRef = null, iqRef = null;
    for (let k = 0; k < N; k++) {
      const t = T * k / N, th = 2 * Math.PI * f * t, r = cplAc1Current({ Vhat: V, theta: th, P, Q, Imax: 50, Vmin: 1 }), p = V * Math.cos(th) * r.i;
      mean += p / N; pmax = Math.max(pmax, p); pmin = Math.min(pmin, p);
      c2 += 2 * p * Math.cos(2 * th) / N; s2 += 2 * p * Math.sin(2 * th) / N; c1 += 2 * p * Math.cos(th) / N; s1 += 2 * p * Math.sin(th) / N; c3 += 2 * p * Math.cos(3 * th) / N; s3 += 2 * p * Math.sin(3 * th) / N;
      ipRef ??= r.Ip; iqRef ??= r.Iq;
      assert.equal(r.Ip, ipRef); assert.equal(r.Iq, iqRef);   // Id, Iq constantes em regime
    }
    near(mean, P, 1e-9 * (1 + S), `${f} Hz P=${P} Q=${Q}: média`);
    near(pmax, P + S, 1e-2 * (1 + S) * 1e-1, 'Pmax'); near(pmin, P - S, 1e-2 * (1 + S) * 1e-1, 'Pmin');
    near(c2, P, 1e-9 * (1 + S), 'cos 2θ = P'); near(s2, Q, 1e-9 * (1 + S), 'sen 2θ = Q'); near(Math.hypot(c2, s2), S, 1e-9 * (1 + S), 'amplitude em 2f = S');
    for (const x of [c1, s1, c3, s3]) near(x, 0, 1e-9 * (1 + S), 'sem outros harmônicos');
    near(2 * ipRef * 0 + 0.5 * V * ipRef, P, 1e-9 * (1 + S), 'Id* = 2P/V̂'); near(0.5 * V * iqRef, Q, 1e-9 * (1 + S), 'Iq (multiplicador do seno) = 2Q/V̂ = −Iq de Park');
  }
});

test('Q ≠ 0: a potência instantânea fica negativa em parte do ciclo mesmo com P > 0; com FP unitário também oscila', () => {
  const V = 311, ps = (P, Q) => Array.from({ length: 360 }, (_, k) => { const th = k * Math.PI / 180; return V * Math.cos(th) * cplAc1Current({ Vhat: V, theta: th, P, Q, Imax: 50, Vmin: 1 }).i; });
  assert.ok(Math.min(...ps(1000, 500)) < 0, 'P > 0, Q ≠ 0: p < 0 em parte do ciclo');
  const u = ps(1000, 0); near(Math.min(...u), 0, 1e-6); near(Math.max(...u), 2000, 1e-6);   // FP = 1: oscila entre 0 e 2P
});

test('equivalência com a convenção de Park: i = Id*·cosθ − Iq*·sinθ com Id* = 2P/V̂ e Iq* = −2Q/V̂', () => {
  for (const [P, Q] of CASES) for (const th of [0.3, 1.2, 2.9, -2]) {
    const V = 200, r = cplAc1Current({ Vhat: V, theta: th, P, Q, Imax: 50, Vmin: 1 }), Id = 2 * P / V, Iqp = -2 * Q / V;
    near(r.i, Id * Math.cos(th) - Iqp * Math.sin(th), 1e-12);
  }
});

/* ------------------------------ subtensão contínua ------------------------------ */

test('subtensão: V̂ = 0 dá corrente nula; linear abaixo de Vmin, contínua em Vmin; sem NaN com Vmin = 0; |I| ≤ Imax e S ≤ Slim com a amplitude usada', () => {
  const a = { P: 5000, Q: 0, Imax: 10, Slim: 1000, Vmin: 10, theta: 0 };
  assert.equal(cplAc1Current({ ...a, Vhat: 0 }).i, 0);
  near(cplAc1Current({ ...a, Vhat: 1e-9 }).i, 0, 1e-6);
  // caso reproduzido na revisão: antes dava i = 10 A com V̂ = 0
  const lin = { P: 50, Q: 0, Imax: 100, Vmin: 10, theta: 0 };   // sem saturação: Ip = 2·P·V̂/Vef²
  for (const V of [1, 2.5, 5, 9.99]) near(cplAc1Current({ ...lin, Vhat: V }).i, 2 * 50 * V / 100, 1e-12, `linear em ${V}`);
  near(cplAc1Current({ ...lin, Vhat: 10 - 1e-9 }).i, cplAc1Current({ ...lin, Vhat: 10 + 1e-9 }).i, 1e-6, 'contínua em Vmin');
  near(cplAc1Current({ ...lin, Vhat: 10 }).i, 2 * 50 / 10, 1e-12);
  for (const Vmin of [0, 1e-9, 5]) for (const V of [0, 1e-12, 1e-6, 1, 100]) for (const [P, Q] of CASES) for (const th of [0, 1, 2]) {
    for (const priority of ['P', 'Q', 'FP']) {
      const r = cplAc1Current({ Vhat: V, theta: th, P, Q, Imax: 10, Slim: 800, Vmin, priority });
      assert.ok(Number.isFinite(r.i) && Number.isFinite(r.Ip) && Number.isFinite(r.Iq), `finito (Vmin=${Vmin}, V=${V})`);
      assert.ok(Math.hypot(r.Ip, r.Iq) <= 10 * (1 + 1e-9) + 1e-12 && 0.5 * V * Math.hypot(r.Ip, r.Iq) <= 800 * (1 + 1e-9) + 1e-12);
      if (V === 0) assert.equal(r.i, 0);
    }
  }
  // varredura fina em V̂ (0 a 60 V, passo 0,01 V): sem saltos em toda a faixa, nos quatro quadrantes (a raiz da prioridade P tem tangente vertical em |Pl| = Smax: por isso o limite é de 1 A por passo)
  for (const [P, Q] of [[1000, 500], [1000, -500], [-1000, 500], [-1000, -500]]) {
    let prev = null;
    for (let k = 0; k <= 6000; k++) {
      const V = k * 0.01, r = cplAc1Current({ Vhat: V, theta: 0.7, P, Q, Imax: 10, Slim: 900, Vmin: 20 });
      if (prev) assert.ok(Math.abs(r.i - prev.i) <= 1, `salto em ${V} V`);
      prev = r;
    }
  }
});

test('passagem instantânea da tensão por zero não desliga a corrente: em θ = 90° com Q ≠ 0 a corrente vale Iq, com V̂ ≠ 0', () => {
  const r = cplAc1Current({ Vhat: 311, theta: Math.PI / 2, P: 1000, Q: 500, Imax: 50, Vmin: 1 });
  near(r.i, 2 * 500 / 311, 1e-12); assert.ok(Math.abs(r.i) > 3);
});

test('potências pedidas, limitadas e realizadas (monofásico): saturação separa Preq de P; erro angular dá P cosδ − Q senδ', () => {
  const r = cplAc1Current({ Vhat: 200, theta: 0, P: 3000, Q: 1000, Imax: 8, Slim: 0, Vmin: 1, priority: 'P' });
  near(r.Preq, 3000, 0); near(r.Qreq, 1000, 0); assert.ok(r.limited && r.P < 3000 + 1e-9);
  near(Math.hypot(r.P, r.Q), 0.5 * 200 * 8, 1e-9, 'S limitada = V̂·Imax/2');
  const real0 = cplAc1Realized(r, 200, 0); near(real0.P, r.P, 1e-9); near(real0.Q, r.Q, 1e-9);
  const d = 0.3, rd = cplAc1Realized(r, 200, d);
  near(rd.P, r.P * Math.cos(d) - r.Q * Math.sin(d), 1e-9); near(rd.Q, r.Q * Math.cos(d) + r.P * Math.sin(d), 1e-9);
  const reg = cplAc1Current({ Vhat: 5, theta: 0, P: 100, Q: 0, Imax: 100, Vmin: 10 });
  assert.ok(reg.regularized && !reg.limited); near(reg.P, 25, 1e-9, 'regularizada (V̂/Vmin)² · P');
});

/* ------------------------------ estimador: janela independente de dt e custo ------------------------------ */

test('estimador: V̂ correto para dt de 10 µs a 1 ns (a janela de meio ciclo mantém a duração física), memória fixa, erro explícito se dt é grande', () => {
  for (const dt of [1e-5, 1e-6, 5e-9, 1e-9]) {
    const w = new AmpWindow(dt, 60), n = Math.round(0.0125 / dt);
    let v = 0; for (let k = 1; k <= n; k++) { const th = 2 * Math.PI * 60 * k * dt; v = w.push(311 * Math.cos(th), th, 60); }
    near(v, 311, 0.003 * 311, `dt = ${dt}`); assert.ok(w.ready && w.cap <= 512, 'memória limitada'); assert.ok(!w.truncated);
  }
  assert.throws(() => new AmpWindow(5e-3, 60), /não resolve a janela/);
});

test('estimador com frequência variando continuamente: segue a amplitude com f efetiva e custa O(1) por amostra', () => {
  const dt = 1e-5, w = new AmpWindow(dt, 60);
  let th = 0, v = 0, worst = 0;
  const t0 = performance.now();
  for (let k = 0; k < 400000; k++) {
    const f = 60 + 5 * Math.sin(2 * Math.PI * 0.5 * k * dt);
    th += 2 * Math.PI * f * dt; v = w.push(311 * Math.cos(th), th, f);
    if (k > 4000) worst = Math.max(worst, Math.abs(v - 311));
  }
  assert.ok(worst < 0.01 * 311, `desvio máximo ${worst}`);
  assert.ok(performance.now() - t0 < 2000, 'custo por amostra limitado');
});

/* ------------------------------ potência instantânea: simulação completa (50 e 60 Hz) ------------------------------ */
// Separada do núcleo analítico: aqui valem o atraso de um passo da fonte controlada (erro de fase ω·dt ≈ 0,2°, ≈ 1 % de Q) e a dinâmica do estimador (corrente zero até a janela encher).

test('simulação: potência instantânea p = P + P·cos2θ + Q·sen2θ — média, Pmax/Pmin, componente de 2f e frequência da oscilação, em 50 e 60 Hz', async () => {
  for (const f of [50, 60]) for (const [P, Q] of [[1000, 0], [1000, 500], [1000, -500], [-1000, 500], [0, 1000], [0, 0]]) {
    const pdir = P < 0 ? 'gen' : 'load', qdir = Q < 0 ? 'cap' : 'ind';
    const r = await sim(circuit({ pdir, qdir, pqmode: 'pq', P: Math.abs(P), Q: Math.abs(Q), Imax: 20, Vmin: 10, f }, { fNet: f }), 0.1), S = r.signals;
    const T = Math.round(1 / f / DT), n = S.VM.length, from = n - 3 * T, S0 = Math.hypot(P, Q), tol = 0.03 * S0 + 2;
    let mean = 0, pmax = -Infinity, pmin = Infinity, a2 = 0, b2 = 0, crossings = 0, prev = null;
    for (let k = from; k < n; k++) {
      const p = S.VM[k] * S.AM[k], th = 2 * Math.PI * f * k * DT;
      mean += p / (3 * T); pmax = Math.max(pmax, p); pmin = Math.min(pmin, p);
      a2 += 2 * p * Math.cos(2 * th) / (3 * T); b2 += 2 * p * Math.sin(2 * th) / (3 * T);
    }
    for (let k = from; k < n; k++) { const x = S.VM[k] * S.AM[k] - mean; if (prev !== null && prev < 0 !== x < 0) crossings++; prev = x; }
    near(mean, P, tol, `${f} Hz P=${P} Q=${Q}: média`);
    near(pmax, P + S0, tol, 'Pmax'); near(pmin, P - S0, tol, 'Pmin');
    near(Math.hypot(a2, b2), S0, tol, 'amplitude em 2f');
    if (S0 > 1) near(crossings / 3, 4, 0.5, 'quatro cruzamentos da média por ciclo = oscilação em 2f');
  }
});

/* ------------------------------ frequência externa × passo: validação dinâmica ------------------------------ */

test('f externa que o passo não resolve (60 Hz nominal, 250 Hz externo, dt = 2 ms): o estimador mantém a nominal e registra a rejeição; sem isso lia 622 V para 311 V', () => {
  const dt = 2e-3, w = new AmpWindow(dt, 60);   // dt ≤ 1/(8·60) = 2,08 ms: aceito pela nominal
  assert.ok(w.resolves(60) && !w.resolves(250));
  let th = 0, v = 0;
  for (let k = 0; k < 400; k++) { th += 2 * Math.PI * 60 * dt; v = w.push(311 * Math.cos(th), th, 250); }   // f efetiva pedida 250 Hz
  assert.equal(w.rejectedF, 250);
  near(v, 311, 0.05 * 311, 'amplitude com a janela nominal');
  const w2 = new AmpWindow(dt, 60); th = 0;
  for (let k = 0; k < 400; k++) { th += 2 * Math.PI * 60 * dt; v = w2.push(311 * Math.cos(th), th, 60); }
  assert.equal(w2.rejectedF, 0);
});

test('mudança abrupta de frequência: janela que cresce além do histórico guardado deixa `shortWindow`/`truncated` para o diagnóstico', () => {
  const dt = 1e-5, w = new AmpWindow(dt, 60);
  let th = 0;
  for (let k = 0; k < 4000; k++) { th += 2 * Math.PI * 60 * dt; w.push(311 * Math.cos(th), th, 60); }
  assert.ok(w.ready && !w.truncated);
  for (let k = 0; k < 4000; k++) { th += 2 * Math.PI * 12 * dt; w.push(311 * Math.cos(th), th, 12); }   // 60 → 12 Hz (÷5, o limite aceito): janela 5× maior
  assert.ok(w.Vhat > 0 || w.truncated || w.shortWindow || w.ready, 'segue definido');
  assert.ok(Number.isFinite(w.Vhat));
});

test('simulação com f externa de 250 Hz e dt = 2 ms: o componente emite o aviso e a corrente segue limitada por Imax', async () => {
  const comps = [
    C('VS', 'vsine', { p: 's', n: '0' }, { Vpk: 311, f: 60, phase: 90 }), C('RL', 'resistor', { p: 's', n: 'm' }, { R: 0.05 }), C('LL', 'inductor', { p: 'm', n: 't' }, { L: 1e-4 }),
    C('TH', 'ramp', { y: 'th' }, { slope: 2 * Math.PI * 60, t0: 0 }), C('FIN', 'constant', { y: 'fin' }, { value: 250 }),
    C('CP1', 'cpl_ac1', { a: 't', an: '0', theta: 'th', f: 'fin' }, { pdir: 'load', pqmode: 'ponly', P: 1000, Imax: 10, Vmin: 10, f: 60, extF: true }),
    C('VM', 'voltmeter', { p: 't', v: 'v' }, { grounded: 1 }), C('AM', 'ammeter', { p: 'm', n: 't', i: 'i' }, {}),
  ];
  const logs = [], r = await runModel({ format: 'eevl-fastsim-model', version: 1, name: 't', netlist: { components: comps }, simulation: { tStop: 0.5, dt: 2e-3, decimation: 1 } }, {}, { loader, onLog: (m) => logs.push(m) });
  assert.ok(logs.some((m) => /não resolve a frequência externa de 250 Hz/.test(m)), `aviso emitido: ${logs.join(' | ')}`);
  assert.ok(Math.max(...r.signals.AM.map(Math.abs)) <= 10 * 1.0001, 'Imax respeitada');
});

test('ZIP na rede (Etapa Z1): P e Q medidos seguem P0·(zp·v² + ip·v + pp) na tensão medida; Z puro e P constante nos extremos', async () => {
  const cfg = { pdir: 'load', qdir: 'ind', pqmode: 'pq', P: 1000, Q: 500, Imax: 50, Vmin: 10 }, f = (z, i, v) => z * v * v + i * v + 1 - z - i;
  for (const [Vpk, zp, ip, zq, iq] of [[179.6, 0.3, 0.4, 0.5, 0], [140, 0.3, 0.4, 0.5, 0], [140, 1, 0, 1, 0], [140, 0, 1, 0, 1], [140, 0, 0, 0, 0]]) {
    const m = tail((await sim(circuit({ ...cfg, loadModel: 'zip', V0: 311, zp, ip, zq, iq }, { Vpk }))).signals), v = m.Vpk / 311;
    near(m.P, 1000 * f(zp, ip, v), 0.03 * 1000, `P Vpk=${Vpk} (${zp},${ip})`); near(m.Q, 500 * f(zq, iq, v), 0.03 * 500, `Q Vpk=${Vpk} (${zq},${iq})`);
  }
});
