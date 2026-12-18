// Bloco harmonic_meter (medidor de harmônicas e THD, HM) do Fast Sim: vetores mag e fase, THD-F, THD total, TDD, hmax, f1 por pino e entrada elétrica.
import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { runModel } from '../assets/js/fastsim/runner.js';
import { harmonicSpectrum, thdTotalPercent, thdPercent } from '../assets/js/core/spectrum.js';
import { harmonicMeterOutputs, harmonicMeterHmax, harmonicMeterWidth } from '../assets/js/fastsim/measure-pins.js';
import { C, makeLoader } from './helpers/harness.mjs';

const dir = mkdtempSync(join(tmpdir(), 'eevl-fshm-'));
const loader = makeLoader(dir);
test.after(() => rmSync(dir, { recursive: true, force: true }));
const col = (r, name, k) => (Array.isArray(r.signals[name]) ? r.signals[name].map((x) => x[k]) : r.signals[name][k]);
const idxAt = (t, tq) => { let i = t.length - 1; while (i > 0 && t[i] > tq + 1e-12) i--; return i; };
const sum2 = (a, b) => C('SU', 'sum', { u1: a, u2: b, y: 'u' }, { signs: '++' });
// u = 100·sen(ωt) + 10·sen(3ωt + 30°) + 5·sen(5ωt − 20°) (+ DC opcional)
const harmonicSource = (f, extra = []) => [
  C('S1', 'sine', { y: 'a' }, { amp: 100, f, phase: 0, offset: 0 }), C('S3', 'sine', { y: 'b' }, { amp: 10, f: 3 * f, phase: 30, offset: 0 }),
  C('S5', 'sine', { y: 'c' }, { amp: 5, f: 5 * f, phase: -20, offset: 0 }), C('SU', 'sum', { u1: 'a', u2: 'b', u3: 'c', y: 'u' }, { signs: '+++' }), ...extra,
];
async function run(comps, { tStop = 0.45, dt = 1e-5, onLog } = {}) {
  return runModel({ format: 'eevl-fastsim-model', version: 1, name: 't', netlist: { components: comps }, simulation: { tStop, dt, decimation: 5 } }, {}, { loader, onLog });
}

test('saídas, larguras e hmax: padrão 50; lista 25, 33, 40, 50 ou personalizado', () => {
  assert.deepEqual(harmonicMeterOutputs({}), ['mag', 'fase', 'thd']);
  assert.deepEqual(harmonicMeterOutputs({ show_tdd: true, show_f1out: true }), ['mag', 'fase', 'thd', 'tdd', 'f1out']);
  assert.equal(harmonicMeterHmax({}), 50);
  for (const n of [25, 33, 40, 50]) assert.equal(harmonicMeterHmax({ hmaxList: String(n) }), n);
  assert.equal(harmonicMeterHmax({ hmaxList: 'custom', hmax: 17 }), 17);
  assert.equal(harmonicMeterWidth('mag', { hmaxList: '33' }), 34);
  assert.equal(harmonicMeterWidth('thd', {}), 1);
});

test('60 Hz, janela de 200 ms: mag (eficaz) e THD-F batem com a análise e com os valores analíticos (1e-5)', async () => {
  const r = await run([...harmonicSource(60), C('HM', 'harmonic_meter', { u: 'u' }, { input: 'signal', f1: 60, show_rms: true, show_rms1: true, show_f1out: true })]);
  const t = Array.from(r.t), k = idxAt(t, 0.2 + 1e-4);
  assert.equal(r.signals.HM_mag.length, 51, 'largura hmax + 1');
  const mag = (h) => col(r, 'HM_mag', k)[h] ?? r.signals.HM_mag[h][k];
  const rel = (a, b) => Math.abs(a - b) / b;
  // o motor amostra a senoide em passos de 10 µs e a FFT interpola linearmente: erro relativo de ~1e-5 no 3º e ~3e-5 no 5º
  assert.ok(rel(mag(1), 100 / Math.SQRT2) < 1e-4 && rel(mag(3), 10 / Math.SQRT2) < 1e-4 && rel(mag(5), 5 / Math.SQRT2) < 1e-4, `${mag(1)} ${mag(3)} ${mag(5)}`);
  assert.ok(Math.abs(mag(0)) < 1e-3 && Math.abs(mag(2)) < 1e-3 && Math.abs(mag(4)) < 1e-3, `DC e pares nulos: ${mag(0)} ${mag(2)} ${mag(4)}`);
  const thdRef = (100 * Math.hypot(10, 5)) / 100;
  assert.ok(Math.abs(r.signals.HM_thd[k] - thdRef) < 5e-3, `THD ${r.signals.HM_thd[k]} vs ${thdRef}`);
  assert.ok(rel(r.signals.HM_rms[k], Math.hypot(100, 10, 5) / Math.SQRT2) < 1e-4 && rel(r.signals.HM_rms1[k], 100 / Math.SQRT2) < 1e-4);
  assert.equal(r.signals.HM_f1out[k], 60);
  assert.equal(r.signals.HM_thd[idxAt(t, 0.19)], 0, 'antes da primeira janela as saídas valem 0');
});

test('mag e fase iguais a harmonicSpectrum sobre o mesmo sinal; fase relativa à fundamental (índice 1 = 0) e a escala de pico dá √2 vezes o eficaz', async () => {
  const comps = [...harmonicSource(60, [C('PU', 'probe', { u: 'u' }, { name: 'u' })]), C('HM', 'harmonic_meter', { u: 'u' }, { f1: 60 }), C('HP', 'harmonic_meter', { u: 'u' }, { f1: 60, scale: 'peak', show_mag: true, show_fase: false, show_thd: false })];
  const r = await run(comps);   // dois medidores no mesmo sinal (ids distintos)
  const t = Array.from(r.t), k = idxAt(t, 0.2 + 1e-4);
  const m1 = r.signals.HM_mag[1][k], p1 = r.signals.HP_mag[1][k];
  assert.ok(Math.abs(p1 / m1 - Math.SQRT2) < 1e-9, 'pico = √2 · eficaz');
  assert.equal(r.signals.HM_fase[1][k], 0, 'fase da fundamental é 0 por definição');
  assert.equal(r.signals.HM_fase[0][k], 0, 'fase do DC é 0');
  // fase do 3º e do 5º harmônico relativa à fundamental (sinais em seno: φ3 = +30°, φ5 = −20°, a convenção do núcleo)
  const refFull = harmonicSpectrum(Array.from({ length: 20001 }, (_, i) => i * 1e-5), Array.from({ length: 20001 }, (_, i) => 100 * Math.sin(2 * Math.PI * 60 * i * 1e-5) + 10 * Math.sin(2 * Math.PI * 180 * i * 1e-5 + Math.PI / 6) + 5 * Math.sin(2 * Math.PI * 300 * i * 1e-5 - Math.PI / 9)), 60, { hmax: 50, tend: 0.2 });
  assert.ok(Math.abs(r.signals.HM_fase[3][k] - refFull.fase[3]) < 1e-3 && Math.abs(r.signals.HM_fase[5][k] - refFull.fase[5]) < 1e-3, `${r.signals.HM_fase[3][k]} ${r.signals.HM_fase[5][k]} vs ${refFull.fase[3]} ${refFull.fase[5]}`);
});

test('a fase relativa não depende do início da janela: deslocar a fonte de um ciclo inteiro não muda a fase', async () => {
  const mk = (start) => [C('S1', 'sine', { y: 'a' }, { amp: 100, f: 60, phase: 0, offset: 0, startTime: start }), C('S3', 'sine', { y: 'b' }, { amp: 10, f: 180, phase: 45, offset: 0, startTime: start }),
    sum2('a', 'b'), C('HM', 'harmonic_meter', { u: 'u' }, { f1: 60 })].map((c) => (c.id === 'SU' ? { ...c, params: { signs: '++' } } : c));
  const a = await run(mk(0)), b = await run(mk(1 / 60));
  const ka = idxAt(Array.from(a.t), 0.2 + 1e-4), kb = idxAt(Array.from(b.t), 0.2 + 1e-4);
  assert.ok(Math.abs(a.signals.HM_fase[3][ka] - b.signals.HM_fase[3][kb]) < 0.05, `${a.signals.HM_fase[3][ka]} vs ${b.signals.HM_fase[3][kb]}`);
});

test('50 Hz: janela de 10 ciclos (200 ms); a primeira leitura aparece em 0,2 s', async () => {
  const r = await run([...harmonicSource(50), C('HM', 'harmonic_meter', { u: 'u' }, { f1: 50 })]);
  const t = Array.from(r.t);
  assert.ok(Math.abs(r.signals.HM_thd[idxAt(t, 0.2 + 1e-4)] - 100 * Math.hypot(10, 5) / 100) < 5e-3);
});

test('THD total: sinal com inter-harmônica (90 Hz na janela de 12 ciclos): THD-F não a vê, o total sim: √(THD-F² + (Xi/X1)²), e total ≥ THD-F', async () => {
  const base = [C('S1', 'sine', { y: 'a' }, { amp: 100, f: 60, phase: 0, offset: 0 }), C('S3', 'sine', { y: 'b' }, { amp: 10, f: 180, phase: 0, offset: 0 }),
    C('SI', 'sine', { y: 'c' }, { amp: 20, f: 90, phase: 0, offset: 0 }), C('SU', 'sum', { u1: 'a', u2: 'b', u3: 'c', y: 'u' }, { signs: '+++' })];
  const f = await run([...base, C('HM', 'harmonic_meter', { u: 'u' }, { f1: 60 })]), tt = await run([...base, C('HM', 'harmonic_meter', { u: 'u' }, { f1: 60, thdmethod: 'total' })]);
  const k = idxAt(Array.from(f.t), 0.2 + 1e-4);
  assert.ok(Math.abs(f.signals.HM_thd[k] - 10) < 5e-3, `THD-F ${f.signals.HM_thd[k]}`);
  const tot = Math.sqrt(10 * 10 + 20 * 20);
  assert.ok(Math.abs(tt.signals.HM_thd[k] - tot) < 1e-2, `THD total ${tt.signals.HM_thd[k]} vs ${tot}`);
  assert.ok(tt.signals.HM_thd[k] >= f.signals.HM_thd[k]);
  assert.ok(Math.abs(thdTotalPercent(Math.hypot(100, 10, 20) / Math.SQRT2, 100 / Math.SQRT2) - tot) < 1e-9);
  assert.ok(Number.isNaN(thdTotalPercent(1, 0)));
});

test('TDD = THD-F·I1/IL (IEEE 519), e sem IL a saída fica em 0 com aviso', async () => {
  const logs = [];
  const r = await run([...harmonicSource(60), C('HM', 'harmonic_meter', { u: 'u' }, { f1: 60, show_tdd: true, IL: 80 })]);
  const k = idxAt(Array.from(r.t), 0.2 + 1e-4);
  assert.ok(Math.abs(r.signals.HM_tdd[k] - (100 * Math.hypot(10, 5) / Math.SQRT2) / 80) < 2e-3, `${r.signals.HM_tdd[k]}`);
  const r0 = await run([...harmonicSource(60), C('HM', 'harmonic_meter', { u: 'u' }, { f1: 60, show_tdd: true })], { onLog: (l) => logs.push(String(l)) });
  assert.ok(r0.signals.HM_tdd.every((x) => x === 0));
  assert.ok(logs.some((l) => /TDD precisa de IL/.test(l)));
});

test('hmax da lista (25) e personalizado (17) definem a largura hmax + 1 e o THD só soma até hmax', async () => {
  const base = [C('S1', 'sine', { y: 'a' }, { amp: 100, f: 60, phase: 0, offset: 0 }), C('S3', 'sine', { y: 'b' }, { amp: 10, f: 180, phase: 0, offset: 0 }),
    C('S9', 'sine', { y: 'c' }, { amp: 10, f: 1500, phase: 0, offset: 0 }), C('SU', 'sum', { u1: 'a', u2: 'b', u3: 'c', y: 'u' }, { signs: '+++' })];   // 25º harmônico
  const a = await run([...base, C('HM', 'harmonic_meter', { u: 'u' }, { f1: 60, hmaxList: '25' })]);
  assert.equal(a.signals.HM_mag.length, 26);
  const k = idxAt(Array.from(a.t), 0.2 + 1e-4);
  assert.ok(Math.abs(a.signals.HM_thd[k] - 100 * Math.hypot(10, 10) / 100) < 2e-2, `${a.signals.HM_thd[k]}`);
  const c = await run([...base, C('HM', 'harmonic_meter', { u: 'u' }, { f1: 60, hmaxList: 'custom', hmax: 17 })]);
  assert.equal(c.signals.HM_mag.length, 18);
  assert.ok(Math.abs(c.signals.HM_thd[k] - 10) < 1e-2, `hmax 17 não vê o 25º: ${c.signals.HM_thd[k]}`);
});

test('f1 por pino (PLL): sinal de 50,5 Hz com f1 nominal 50: sem o pino há vazamento, com o pino o THD fecha', async () => {
  const src = [C('S1', 'sine', { y: 'a' }, { amp: 100, f: 50.5, phase: 0, offset: 0 }), C('S3', 'sine', { y: 'b' }, { amp: 10, f: 151.5, phase: 0, offset: 0 }), sum2('a', 'b')];
  const leak = await run([...src, C('HM', 'harmonic_meter', { u: 'u' }, { f1: 50 })], { tStop: 0.5 });
  const sync = await run([...src, C('F', 'constant', { y: 'fp' }, { value: 50.5 }), C('HM', 'harmonic_meter', { u: 'u', f1: 'fp' }, { f1: 50, f1pin: true, show_f1out: true })], { tStop: 0.5 });
  const t = Array.from(sync.t), k = idxAt(t, 0.2);
  assert.ok(Math.abs(sync.signals.HM_thd[k] - 10) < 1e-2, `THD com pino ${sync.signals.HM_thd[k]}`);
  assert.equal(sync.signals.HM_f1out[k], 50.5);
  assert.ok(Math.abs(leak.signals.HM_thd[idxAt(Array.from(leak.t), 0.2 + 1e-4)] - 10) > 0.1, 'sem o pino a fundamental vaza');
});

test('entrada elétrica: tensão em R de 10 Ω com 3º harmônico (pinos p e n), e corrente em série (amperímetro)', async () => {
  const comps = (input) => [C('V1', 'vsine', { p: 'a', n: '0' }, { Vpk: 100, f: 60, phase: 0, offset: 0 }), C('R', 'resistor', { p: 'a', n: 'b' }, { R: 10 }),
    C('V3', 'vsine', { p: 'b', n: '0' }, { Vpk: 10, f: 180, phase: 0, offset: 0 }),
    C('HM', 'harmonic_meter', input === 'voltage' ? { p: 'a', n: '0' } : { p: 'a', n: 'x' }, { input, f1: 60 }), ...(input === 'voltage' ? [] : [C('R2', 'resistor', { p: 'x', n: 'b' }, { R: 0.001 })])];
  const rv = await run(comps('voltage'));
  const k = idxAt(Array.from(rv.t), 0.2 + 1e-4);
  assert.ok(Math.abs(rv.signals.HM_mag[1][k] - 100 / Math.SQRT2) < 1e-3, `V1 ${rv.signals.HM_mag[1][k]}`);
  const ri = await run(comps('current'));
  assert.ok(ri.signals.HM_mag[1][k] > 0, 'corrente medida');
});

test('texto do modelo: harmonic_meter com f1pin e entrada elétrica; pino sem ligação é erro', async () => {
  const { parseModelText } = await import('../assets/js/fastsim/text-model.js');
  const p = parseModelText(`model t
netlist
  Vs = vsine(p=a, n=0, Vpk=311, f=60)
  R = resistor(p=a, n=0, R=10)
  HM1 = harmonic_meter(input='voltage', p=a, n=0, mag=m, thd=d, f1=60)
end
simulation tStop=0.3, dt=1e-5, decimation=5
end`, { lang: 'en' });
  assert.ok(p.ok, JSON.stringify(p.errors));
  const r = await run(p.model.netlist.components, { tStop: 0.3 });
  assert.ok(r.signals.HM_mag === undefined && r.signals.HM1_mag.length === 51);
  await assert.rejects(() => run([C('Vs', 'vsine', { p: 'a', n: '0' }, { Vpk: 1, f: 60, phase: 0, offset: 0 }), C('HM', 'harmonic_meter', { p: 'a' }, { input: 'voltage' })]), /n|conectad/);
});

test('thdPercent do núcleo continua igual (THD-F) e thdTotalPercent ≥ thdPercent', () => {
  assert.ok(Math.abs(thdPercent([100, 10, 0, 5]) - 100 * Math.hypot(10, 5) / 100) < 1e-12);
  assert.ok(thdTotalPercent(Math.hypot(100, 10, 5, 3) / Math.SQRT2, 100 / Math.SQRT2) >= thdPercent([100, 10, 0, 5]));
});
