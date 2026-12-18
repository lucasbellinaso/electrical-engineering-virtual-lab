// Bloco pll (PLL, sincronismo com a rede) do Fast Sim: SRF-PLL e DSOGI-PLL, trifásica e monofásica, travamento, ajuste do PI, limite de frequência, desequilíbrio, harmônicas e pinos.
import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { runModel } from '../assets/js/fastsim/runner.js';
import { pllOutputs, pllInputPin } from '../assets/js/fastsim/measure-pins.js';
import { C, makeLoader, nearAbs } from './helpers/harness.mjs';

const dir = mkdtempSync(join(tmpdir(), 'eevl-fspll-'));
const loader = makeLoader(dir);
test.after(() => rmSync(dir, { recursive: true, force: true }));

async function run(comps, tStop = 1) {
  return runModel({ format: 'eevl-fastsim-model', version: 1, name: 't', netlist: { components: comps }, simulation: { tStop, dt: 1e-5, decimation: 10 } }, {}, { loader });
}
// Fase de uma fonte senoidal; com h5 > 0 soma a 5ª harmônica (sequência negativa: b em +120°, c em −120°).
const fase = (node, f, amp, ph, h5, ph5) => (!h5
  ? [C(`S_${node}`, 'sine', { y: node }, { amp, f, phase: ph, offset: 0 })]
  : [C(`S_${node}`, 'sine', { y: `${node}1` }, { amp, f, phase: ph, offset: 0 }), C(`H_${node}`, 'sine', { y: `${node}5` }, { amp: h5, f: 5 * f, phase: ph5, offset: 0 }),
    C(`A_${node}`, 'sum', { u1: `${node}1`, u2: `${node}5`, y: node }, { signs: '++' })]);
// Tensões trifásicas: a em 0°, b em −120°, c em +120° (amplitudes em `amps`), mux no pino abc.
const trifasico = (f, [A, B, Cc] = [100, 100, 100], h5 = 0) => [
  ...fase('a', f, A, 0, h5, 0), ...fase('b', f, B, -120, h5, 120), ...fase('c', f, Cc, 120, h5, -120),
  C('MX', 'mux', { u1: 'a', u2: 'b', u3: 'c', y: 'abc' }, { n: 3 }),
];
// Fonte monofásica de 100 V de pico no nó u.
const monofasico = (f) => [C('SU', 'sine', { y: 'u' }, { amp: 100, f, phase: 0, offset: 0 })];
const sinal = (name) => C(`P_${name}`, 'probe', { u: name }, { name });
// Bloco pll: entrada no pino abc ou u (ligada ao nó `net`), saídas em `outs` (com show_<saída> ligado).
const pll = (fases, outs, params = {}, net = pllInputPin({ fases })) => {
  const pin = pllInputPin({ fases }), ports = { [pin]: net }, show = {};
  for (const o of outs) { ports[o] = o; show[`show_${o}`] = true; }
  return C('PLL', 'pll', ports, { fases, f1: 60, ...show, ...params });
};
const simula = (src, fases, outs, params = {}, tStop = 1) => run([...src, pll(fases, outs, params), ...outs.map(sinal)], tStop);
// Índice da primeira amostra em tq ou depois (a última se tq passar do fim).
const idx = (t, tq) => { let i = 0; while (i < t.length - 1 && t[i] < tq - 1e-12) i++; return i; };
// Erro angular entre a saída theta e a referência independente θ = ωt − π/2 (fase a = sen(ωt)), em rad, em [−π, π].
const erroTheta = (r, f, tq) => { const i = idx(r.t, tq); const d = r.signals.theta[i] - (2 * Math.PI * f * r.t[i] - Math.PI / 2); return Math.abs(Math.atan2(Math.sin(d), Math.cos(d))); };
const ultimo = (r, name) => r.signals[name][r.signals[name].length - 1];

test('1) pllOutputs: padrão, todas as saídas e pino de entrada por fases', () => {
  assert.deepEqual(pllOutputs({}), ['theta', 'f']);
  assert.deepEqual(pllOutputs({}, true), ['theta', 'w', 'f', 'vd', 'vq', 'amp', 'locked']);
  assert.deepEqual(pllOutputs({ show_amp: true, show_f: false }), ['theta', 'amp']);
  assert.equal(pllInputPin({ fases: '1' }), 'u');
  assert.equal(pllInputPin({ fases: '3' }), 'abc');
  assert.equal(pllInputPin({}), 'abc');
});

test('2) SRF trifásico trava em 62 Hz (f1 = 60), theta com referência independente', async () => {
  const r = await simula(trifasico(62), '3', ['theta', 'f', 'locked'], { method: 'srf' });
  nearAbs(ultimo(r, 'f'), 62, 1e-3, 'f final');
  assert.equal(ultimo(r, 'locked'), 1, 'travado no fim');
  assert.ok(erroTheta(r, 62, 1) < 1e-3, `erro de theta ${erroTheta(r, 62, 1)} rad`);
});

const casos = [
  ['DSOGI trifásico', '3', 'dsogi', trifasico(62), {}],
  ['SRF monofásico, quadratura SOGI', '1', 'srf', monofasico(62), { quadratura: 'sogi' }],
  ['SRF monofásico, quadratura atraso', '1', 'srf', monofasico(62), { quadratura: 'delay' }],
  ['DSOGI monofásico (SOGI-PLL)', '1', 'dsogi', monofasico(62), {}],
];
for (const [nome, fases, method, src, extra] of casos) {
  test(`3) ${nome} trava em 62 Hz e theta segue a referência`, async () => {
    const r = await simula(src, fases, ['theta', 'f', 'locked'], { method, ...extra });
    nearAbs(ultimo(r, 'f'), 62, 1e-3, 'f final');
    assert.equal(ultimo(r, 'locked'), 1, 'travado no fim');
    assert.ok(erroTheta(r, 62, 1) < 1e-3, `erro de theta ${erroTheta(r, 62, 1)} rad`);
  });
}

test('4) pi fnzeta e pi kpti com os mesmos ganhos dão a mesma trajetória de f', async () => {
  // fnzeta: Kp = 2ζωn, Ki = ωn². kpti: Kp = 2ζωn e Ti = Kp/Ki = 2ζ/ωn, logo Ki = Kp/Ti = ωn².
  const wn = 2 * Math.PI * 20, z = 0.707;
  const a = await simula(trifasico(62), '3', ['f'], { pi: 'fnzeta', fnat: 20, zeta: z }, 0.5);
  const b = await simula(trifasico(62), '3', ['f'], { pi: 'kpti', Kp: 2 * z * wn, Ti: 2 * z / wn }, 0.5);
  assert.equal(a.signals.f.length, b.signals.f.length);
  let maxd = 0;
  for (let i = 0; i < a.signals.f.length; i++) maxd = Math.max(maxd, Math.abs(a.signals.f[i] - b.signals.f[i]));
  assert.ok(maxd < 1e-9, `diferença máxima ${maxd} Hz`);
});

test('5) theta0 = 0.5 rad em fonte travada de 60 Hz converge à referência em 0,3 s', async () => {
  const r = await simula(trifasico(60), '3', ['theta'], { theta0: 0.5 }, 0.6);
  const err = erroTheta(r, 60, 0.3);
  assert.ok(err < 1e-3, `erro de theta em 0,3 s: ${err} rad`);
});

test('6a) f0 = 55 Hz em fonte de 60 Hz converge a 60 Hz (1e-3 Hz) em 0,5 s', async () => {
  const r = await simula(trifasico(60), '3', ['f'], { f0: 55 }, 0.5);
  nearAbs(ultimo(r, 'f'), 60, 1e-3, 'f final');
});

test('6b) range = 5 % com fonte de 70 Hz: f nunca sai de [57, 63] Hz', async () => {
  const r = await simula(trifasico(70), '3', ['f'], { range: 5 }, 1);
  const mx = Math.max(...r.signals.f), mn = Math.min(...r.signals.f);
  assert.ok(mx <= 63 + 1e-9, `f máxima ${mx} Hz`);
  assert.ok(mn >= 57 - 1e-9, `f mínima ${mn} Hz`);
});

test('7) desequilíbrio (fase c = 70): DSOGI dá amplitude de sequência positiva 90 e f certa; SRF tem f média certa', async () => {
  const d = await simula(trifasico(60, [100, 100, 70]), '3', ['f', 'amp'], { method: 'dsogi' }, 1);
  nearAbs(ultimo(d, 'amp'), 90, 0.005 * 90, 'amp DSOGI');
  nearAbs(ultimo(d, 'f'), 60, 0.01, 'f DSOGI');
  const s = await simula(trifasico(60, [100, 100, 70]), '3', ['f'], { method: 'srf' }, 1);
  const i0 = idx(s.t, 0.5), fs = s.signals.f.slice(i0);
  const media = fs.reduce((p, x) => p + x, 0) / fs.length;
  nearAbs(media, 60, 0.05, 'média de f do SRF');
});

test('8) scaling = power multiplica amp por √1,5 em relação a amplitude', async () => {
  const amp = await simula(trifasico(60), '3', ['amp'], { scaling: 'amplitude' }, 0.5);
  const pot = await simula(trifasico(60), '3', ['amp'], { scaling: 'power' }, 0.5);
  const razao = ultimo(pot, 'amp') / ultimo(amp, 'amp');
  assert.ok(Math.abs(razao / Math.sqrt(1.5) - 1) < 1e-6, `razão ${razao}`);
});

test('9) fases = 3 alimentada por sinal escalar dá erro de largura', async () => {
  await assert.rejects(run([...monofasico(60), pll('3', ['f'], {}, 'u')], 0.1), /largura/);
});

test('10) 5ª harmônica de 20 % (sequência negativa): o DSOGI filtra (ganho do SOGI em 5ω ≈ 0,28), então a ondulação de f fica abaixo da do SRF, mas não é nula', async () => {
  const pp = async (method) => {
    const r = await simula(trifasico(60, [100, 100, 100], 20), '3', ['f'], { method }, 1);
    const fs = r.signals.f.slice(idx(r.t, 0.6));
    return Math.max(...fs) - Math.min(...fs);
  };
  const srf = await pp('srf'), dsogi = await pp('dsogi');
  assert.ok(dsogi < 0.5 * srf, `DSOGI ${dsogi} Hz contra SRF ${srf} Hz`);
  assert.ok(dsogi < 2, `ondulação do DSOGI ${dsogi} Hz`);
});
