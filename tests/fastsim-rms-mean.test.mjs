// Bloco rms_mean (valor eficaz / média) do fastsim comparado com a referência windowMeasures (core/spectrum.js).
// Métodos: window (janelas de 200 ms sem sobreposição), fullcycle (média móvel de um ciclo), halfcycle (meio ciclo) e lowpass (filtro 1ª/2ª ordem).
import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { runModel } from '../assets/js/fastsim/runner.js';
import { windowMeasures } from '../assets/js/core/spectrum.js';
import { C, makeLoader } from './helpers/harness.mjs';

const dir = mkdtempSync(join(tmpdir(), 'eevl-fsrms-'));
const loader = makeLoader(dir);
test.after(() => rmSync(dir, { recursive: true, force: true }));

const DT = 1e-5;
const A = 10;                       // amplitude de pico do seno de entrada
const RMS_TRUE = A / Math.SQRT2;    // eficaz de um seno puro sem DC

// Roda o modelo: seno -> rms_mean -> sondas 'u' (entrada), 'r' (rms) e 'm' (média). Devolve o tempo e os sinais gravados.
async function runRms(params, { f = 60, offset = 0, tStop = 0.5, dt = DT, amp = A } = {}) {
  const model = {
    format: 'eevl-fastsim-model', version: 1, name: 't',
    netlist: {
      components: [
        C('S', 'sine', { y: 'u' }, { amp, f, phase: 0, offset }),
        C('M', 'rms_mean', { u: 'u', rms: 'r', mean: 'm' }, params),
        C('PU', 'probe', { u: 'u' }, { name: 'u' }),
        C('PR', 'probe', { u: 'r' }, { name: 'r' }),
        C('PM', 'probe', { u: 'm' }, { name: 'm' }),
      ],
    },
    simulation: { tStop, dt, decimation: 1 },
  };
  const r = await runModel(model, {}, { loader });
  // sinais amostrados (rms_mean com Ts) são gravados nos instantes de amostra, com o vetor de tempo próprio em `times`
  const tOf = (k) => Array.from(r.times?.[k] ?? r.t);
  return { t: Array.from(r.t), u: Array.from(r.signals.u), r: Array.from(r.signals.r), m: Array.from(r.signals.m), tr: tOf('r'), tm: tOf('m') };
}

// Valor segurado no instante `tq`: última amostra com t <= tq.
const at = (t, y, tq) => { let i = t.length - 1; while (i > 0 && t[i] > tq + 1e-12) i--; return y[i]; };
const relErr = (a, b) => Math.abs(a - b) / Math.abs(b);

test('window: após 0,2 s e 0,4 s o valor segurado é igual a windowMeasures em [0; 0,2] e [0,2; 0,4] s (erro relativo < 1e-6)', async () => {
  const { t, u, r, m } = await runRms({ method: 'window' }, { offset: 2 });   // seno 60 Hz com DC 2 (sem harmônicos)
  const ref1 = windowMeasures(t, u, { tstart: 0, tend: 0.2 });
  const ref2 = windowMeasures(t, u, { tstart: 0.2, tend: 0.4 });
  const tq1 = 0.2 + 3 * DT, tq2 = 0.4 + 3 * DT;   // alguns passos após a fronteira (a saída reflete o passo anterior)
  assert.ok(relErr(at(t, r, tq1), ref1.rms) < 1e-6, `rms [0,0.2]: ${at(t, r, tq1)} vs ${ref1.rms}`);
  assert.ok(relErr(at(t, m, tq1), ref1.mean) < 1e-6, `mean [0,0.2]: ${at(t, m, tq1)} vs ${ref1.mean}`);
  assert.ok(relErr(at(t, r, tq2), ref2.rms) < 1e-6, `rms [0.2,0.4]: ${at(t, r, tq2)} vs ${ref2.rms}`);
  assert.ok(relErr(at(t, m, tq2), ref2.mean) < 1e-6, `mean [0.2,0.4]: ${at(t, m, tq2)} vs ${ref2.mean}`);
});

test('fullcycle: no fim da simulação o valor eficaz e a média batem com windowMeasures no último ciclo de 1/60 s (erro relativo < 1e-3)', async () => {
  const { t, u, r, m } = await runRms({ method: 'fullcycle', f1: 60 }, { offset: 2 });
  const T = 1 / 60, n = t.length - 1;
  // a saída do último passo reflete as amostras até o passo anterior: a janela termina em t[n-1]
  const ref = windowMeasures(t, u, { tstart: t[n - 1] - T, tend: t[n - 1] });
  assert.ok(relErr(r[n], ref.rms) < 1e-3, `rms: ${r[n]} vs ${ref.rms}`);
  assert.ok(relErr(m[n], ref.mean) < 1e-3, `mean: ${m[n]} vs ${ref.mean}`);
});

test('halfcycle: seno puro sem DC dá eficaz A/√2 (erro relativo < 1e-3) após o transitório', async () => {
  const { t, r } = await runRms({ method: 'halfcycle', f1: 60 });
  for (let i = 0; i < t.length; i++) if (t[i] >= 0.1) {
    assert.ok(relErr(r[i], RMS_TRUE) < 1e-3, `t=${t[i]}: ${r[i]} vs ${RMS_TRUE}`);
  }
});

test('halfcycle com DC 2: o eficaz difere do verdadeiro em mais de 1% (limitação documentada do método)', async () => {
  const { t, r } = await runRms({ method: 'halfcycle', f1: 60 }, { offset: 2 });
  const trueRms = Math.sqrt(RMS_TRUE * RMS_TRUE + 2 * 2);   // √(A²/2 + DC²)
  let worst = 0;
  for (let i = 0; i < t.length; i++) if (t[i] >= 0.1) worst = Math.max(worst, Math.abs(r[i] / trueRms - 1));
  // meia janela com DC: o eficaz oscila com a fase (de ~5,3 a ~8,9 para A=10 e DC=2); o erro máximo passa de 1%
  assert.ok(worst > 0.01, `erro máximo ${worst} não passa de 1%`);
});

test('lowpass (tau 0,02 s): converge para A/√2 em 2% após o transitório (média em [0,3; 0,5] s)', async () => {
  const { t, r } = await runRms({ method: 'lowpass', tau: 0.02 });
  let s = 0, k = 0;
  for (let i = 0; i < t.length; i++) if (t[i] >= 0.3) { s += r[i]; k++; }
  const avg = s / k;   // média sobre ~2,5 ciclos de 60 Hz: cancela o ripple de 120 Hz
  assert.ok(relErr(avg, RMS_TRUE) < 0.02, `média do eficaz ${avg} vs ${RMS_TRUE}`);
});

test('lowpass (tau 0,02 s): ponto a ponto o ripple de 120 Hz fica dentro de 4% (1ª ordem: ~3,3%)', async () => {
  const { t, r } = await runRms({ method: 'lowpass', tau: 0.02 });
  for (let i = 0; i < t.length; i++) if (t[i] >= 0.3) {
    assert.ok(relErr(r[i], RMS_TRUE) < 0.04, `t=${t[i]}: ${r[i]} vs ${RMS_TRUE}`);
  }
});

test('window com f1 = 50 e 60 Hz: 200 ms de janela (10 e 12 ciclos); o valor só muda nos múltiplos de 0,2 s', async () => {
  for (const f1 of [50, 60]) {
    const { t, r } = await runRms({ method: 'window', f1, window: 0 }, { f: f1, tStop: 0.7 });
    let changes = 0;
    for (let i = 1; i < t.length; i++) {
      if (t[i] < 0.2 || r[i] === r[i - 1]) continue;       // antes de 0,2 s a primeira janela mostra o valor parcial
      changes++;
      const k = Math.round(t[i] / 0.2);
      // a mudança aparece uma amostra depois da fronteira k·0,2 s
      assert.ok(Math.abs(t[i] - k * 0.2) <= 3 * DT, `f1=${f1}: mudança em t=${t[i]} fora dos múltiplos de 0,2 s`);
    }
    assert.ok(changes >= 2, `f1=${f1}: esperava ao menos 2 atualizações da janela, houve ${changes}`);
  }
});

test('simulação mais curta que a janela de 0,2 s com method window não lança erro', async () => {
  const { r, t } = await runRms({ method: 'window' }, { tStop: 0.15 });
  assert.ok(r.length === t.length && r.length > 0);
  assert.ok(r.every((v) => Number.isFinite(v)));   // mostra o valor parcial, sem NaN
});

// Período de amostragem do buffer circular (fullcycle / halfcycle): com Ts > 0 o bloco amostra u a cada Ts e guarda N = T/Ts amostras (média móvel discreta,
// como num DSP: mean = Σu/N, rms = √(Σu²/N)); a saída fica segura entre amostras. Ts = 0 (padrão) mantém a integração a cada passo.
test('fullcycle com Ts: amostra a cada Ts, N = T/Ts amostras, saída segura entre amostras e igual à soma discreta das últimas N amostras', async () => {
  const Ts = 1 / (60 * 32);   // 32 amostras por ciclo
  const dt = Ts / 4;
  const { t, r, m, tr, tm } = await runRms({ method: 'fullcycle', f1: 60, domain: 'discrete', Ts }, { offset: 2, tStop: 0.1, dt });
  assert.ok(r.length < t.length / 2, `gravado na taxa de Ts: ${r.length} de ${t.length}`);
  // referência independente: amostras do seno nos instantes k·Ts, média e eficaz das 32 últimas antes de cada instante
  const N = 32, ks = Math.floor((t[t.length - 1] - 1e-12) / Ts) - 1;   // último instante de amostra cujo valor já aparece na saída
  const samp = Array.from({ length: N }, (_, j) => 2 + A * Math.sin(2 * Math.PI * 60 * (ks - j) * Ts));
  const mean = samp.reduce((a, b) => a + b, 0) / N, rms = Math.sqrt(samp.reduce((a, b) => a + b * b, 0) / N);
  const tq = (ks + 1) * Ts + dt / 2;
  assert.ok(relErr(at(tm, m, tq), mean) < 1e-9, `mean ${at(tm, m, tq)} vs ${mean}`);
  assert.ok(relErr(at(tr, r, tq), rms) < 1e-9, `rms ${at(tr, r, tq)} vs ${rms}`);
  assert.ok(relErr(rms, Math.sqrt(4 + A * A / 2)) < 1e-9);   // 32 amostras por ciclo inteiro: exato para seno + DC
  // gravado só nos instantes de amostra (a saída fica segura entre eles): passo de tempo Ts
  for (let i = 2; i < tr.length; i++) assert.ok(Math.abs(tr[i] - tr[i - 1] - Ts) < 1e-9, `passo ${tr[i] - tr[i - 1]}`);
});

test('Ts do rms_mean: no texto do modelo, em todos os métodos (buffer circular com média de N amostras), e Ts que não divide o ciclo gera aviso', async () => {
  const { parseModelText } = await import('../assets/js/fastsim/text-model.js');
  const { getSpec } = await import('../assets/js/editor/domains/fastsim.js');
  const p = parseModelText("model t\nnetlist\n  S = sine(y=u, amp=1, f=60)\n  M = rms_mean(u=u, rms=r, method='halfcycle', domain='discrete', Ts=1e-4)\nend\nend\n", { lang: 'en' });
  assert.ok(p.ok, JSON.stringify(p.errors));
  assert.deepEqual(getSpec('rms_mean').params.Ts.when, { domain: ['discrete'] });   // todos os métodos; Ts só no domínio discreto (fastsim-inherit-ts.test.mjs)
  assert.equal(getSpec('rms_mean').params.Ts.default, '1e-4');
  assert.equal(getSpec('rms_mean').params.domain.default, 'continuous');
  const { sampleRate } = await import('../assets/js/fastsim/blocks.js');
  assert.deepEqual(sampleRate('rms_mean', { method: 'fullcycle', Ts: 1e-3 }), { Ts: 1e-3, offset: 0 });
  assert.deepEqual(sampleRate('rms_mean', { method: 'window', Ts: 1e-3 }), { Ts: 1e-3, offset: 0 });
  assert.equal(sampleRate('rms_mean', { method: 'fullcycle' }), null);
  const warns = [];
  await runModel({ format: 'eevl-fastsim-model', version: 1, name: 't', netlist: { components: [C('S', 'sine', { y: 'u' }, { amp: 1, f: 60 }), C('M', 'rms_mean', { u: 'u', rms: 'r' }, { method: 'fullcycle', f1: 60, domain: 'discrete', Ts: 1e-3 }), C('P', 'probe', { u: 'r' }, { name: 'r' })] },
    simulation: { tStop: 0.05, dt: 1e-4 } }, {}, { loader, onLog: (s) => warns.push(s) });
  assert.ok(warns.some((w) => /não é múltiplo inteiro de Ts/.test(w)), warns.join(' | '));
});
