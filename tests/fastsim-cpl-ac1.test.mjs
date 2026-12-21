// Carga/gerador de potência constante monofásico (`cpl_ac1`; docs/FASTSIM-PLANO-MELHORIAS.md, Item 3, seções 3.8 e 3.8.1): corrente i = Ip·cosθ + Iq·sinθ, quatro quadrantes,
// três origens da amplitude (interna de meio ciclo, pino `amp`, nominal), frequência externa, saturação e erro angular.
import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { runModel } from '../assets/js/fastsim/runner.js';
import { cplAc1Current, cplAc1Inputs, AmpWindow, effectiveFrequency } from '../assets/js/fastsim/cpl-ac.js';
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
  assert.equal(s.cat, 'machines'); assert.equal(getSpec('cpl_ac1_core', {}).cat, 'variant');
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
