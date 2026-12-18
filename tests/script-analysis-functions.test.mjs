// Funções de análise de sinais do EEVL Scripts (assets/js/script/runtime/fn-analysis.js): fftplot, thd, rms,
// winstats e sigfreq. Executa scripts reais (translate + runtime + support, nos modos Run e Fast Run, como em
// script-figures.test.mjs) e chama callFunction do registro para conferir vetores. As referências são
// analíticas (senoides com amplitude e frequência conhecidas, fórmulas de rms), não a saída do próprio módulo.
import test from 'node:test';
import assert from 'node:assert/strict';
import { translate } from '../assets/js/script/translate/translate.js';
import * as runtime from '../assets/js/script/runtime/runtime.js';
import * as support from '../assets/js/script/translate/support.js';
import { takeOutput, takeWarnings } from '../assets/js/script/runtime/io.js';
import { callFunction } from '../assets/js/script/runtime/registry.js';
import { build } from '../assets/js/script/runtime/fnlib.js';

const rt = Object.freeze({ ...runtime, ...support });
const TWO_PI = 2 * Math.PI;

/** Executa o script no modo pedido e devolve {error, specs, out, warnings}. */
async function run(source, mode = 'debug') {
  runtime.resetFigures();
  const r = translate(source, { mode, validate: true });
  assert.ok(r.ok, JSON.stringify(r.errors));
  const mod = await import(`data:text/javascript,${encodeURIComponent(r.code)}`);
  const env = Object.create(null);
  const io = { env, decls: Object.create(null), write() {}, display() {}, publish() {}, format: 'short', lang: 'pt-BR' };
  let error = null;
  try {
    if (mode === 'debug') { const g = mod.main(rt, env, io); while (!g.next().done); } else mod.main(rt, env, io);
  } catch (e) { error = e; }
  const out = takeOutput();
  const warnings = takeWarnings();
  const specs = runtime.snapshotFigures();
  runtime.takeFigureOps();
  return { error, specs, out, warnings };
}

/** Roda nos dois modos e confere que a figura é a mesma (paridade Run × Fast Run). */
const both = async (src) => {
  const d = await run(src, 'debug');
  const f = await run(src, 'fast');
  assert.deepEqual(f.specs, d.specs, 'Run e Fast Run devem gerar a mesma figura');
  assert.equal(f.error && f.error.code, d.error && d.error.code);
  return d;
};

/** Valores reais de uma matriz (ou escalar) do registro como Array. */
const values = (v) => (typeof v === 'number' ? [v] : Array.from(v.re));

const row = (arr) => build(1, arr.length, Float64Array.from(arr));

/** Índice do maior elemento. */
const argmax = (a) => a.reduce((best, v, i) => (v > a[best] ? i : best), 0);

// Sinal de referência: N = 256 amostras a fs = 256 Hz (df = 1 Hz), senoide de 16 Hz (bin exato) com
// amplitude 2 e média 0,5. Com detrend (padrão) o pico é 2 e dc = 0,5. Tolerância 1e-9: só arredondamento.
const N = 256; const FS = 256;
const tRef = Array.from({ length: N }, (_, i) => i / FS);
const xRef = tRef.map((t) => 0.5 + 2 * Math.sin(TWO_PI * 16 * t));

// ---------------------------------------------------------------------------------------------
// fftplot
// ---------------------------------------------------------------------------------------------

test('fftplot [f,A,dc] = fftplot(t,x): pico em 16 Hz com amplitude 2 e DC 0,5', () => {
  const [f, A, dc] = callFunction('fftplot', [row(tRef), row(xRef)], 3);
  const fv = values(f); const Av = values(A);
  const k = argmax(Av);
  assert.equal(fv[k], 16);
  assert.ok(Math.abs(Av[k] - 2) < 1e-9, `pico ${Av[k]}`);
  assert.ok(Math.abs(values(dc)[0] - 0.5) < 1e-12, `dc ${values(dc)[0]}`);
  assert.ok(Av[0] < 1e-9, 'com detrend o DC não aparece em A(1)');
  assert.equal(fv.length, N / 2 + 1);
});

test('fftplot (x, fs) dá o mesmo resultado que (t, x)', () => {
  const a = callFunction('fftplot', [row(tRef), row(xRef)], 3);
  const b = callFunction('fftplot', [row(xRef), FS], 3);
  for (let i = 0; i < 3; i++) assert.deepEqual(values(b[i]), values(a[i]), `saída ${i + 1}`);
});

test("fftplot com 'window','hann': senoide em bin exato mantém o pico em 2 (ganho coerente)", () => {
  // Em bin exato, a Hann normalizada pelo ganho coerente sum(w)/N devolve a amplitude da senoide.
  // Tolerância 1e-9: o pico com janela é exato a menos de arredondamento.
  const [, A] = callFunction('fftplot', [row(tRef), row(xRef), 'window', 'hann'], 3);
  const Av = values(A);
  assert.ok(Math.abs(Av[16] - 2) < 1e-9, `pico ${Av[16]}`);
});

test("fftplot com 'fmax' corta a faixa em fmax", () => {
  const [f, A] = callFunction('fftplot', [row(tRef), row(xRef), 'fmax', 40], 3);
  const fv = values(f);
  assert.equal(fv.length, 41); // 0, 1, ..., 40 Hz
  assert.equal(fv[fv.length - 1], 40);
  assert.equal(values(A).length, 41);
});

test("fftplot com 'fmax' acima de fs/2 avisa (Analysis:fmax)", () => {
  callFunction('fftplot', [row(tRef), row(xRef), 'fmax', 500], 3);
  const w = takeWarnings();
  assert.ok(w.some((x) => x.identifier === 'Analysis:fmax'), JSON.stringify(w));
});

test("fftplot como instrução com 'scale','log': figura com xscale 'log' e sem o ponto f = 0", async () => {
  const src = 't = (0:255)/256; x = 0.5 + 2*sin(2*pi*16*t);\nfftplot(t, x, \'scale\', \'log\');';
  const { specs, error } = await both(src);
  assert.equal(error, null);
  assert.equal(specs.length, 1);
  const ax = specs[0].axes[0];
  assert.equal(ax.xscale, 'log');
  const tr = ax.traces[0];
  assert.ok(tr.x.every((v) => v > 0), 'a escala log não desenha f = 0');
  assert.equal(tr.x.length, N / 2); // bins 1..128
});

test('fftplot como instrução cria uma figura com uma série', async () => {
  const { specs, error } = await both('t = (0:255)/256; x = 2*sin(2*pi*16*t);\nfftplot(t, x);');
  assert.equal(error, null);
  assert.equal(specs.length, 1);
  assert.equal(specs[0].axes[0].traces.length, 1);
  assert.equal(specs[0].axes[0].xscale, 'linear');
});

test("fftplot com tempo não uniforme reamostra e emite aviso 'Analysis:resampled'", async () => {
  // Passo irregular (jitter de ±0,1 ms em torno de 1/256 s) gera o aviso e a figura é desenhada.
  const src = 'n = 0:255; t = n/256 + 0.0001*sin(n*1.3); x = sin(2*pi*16*t);\nfftplot(t, x);';
  const r = await run(src);
  assert.equal(r.error, null);
  assert.ok(r.warnings.some((w) => w.identifier === 'Analysis:resampled'), JSON.stringify(r.warnings));
});

// ---------------------------------------------------------------------------------------------
// thd
// ---------------------------------------------------------------------------------------------

// Sinal do caso de SP.harmonics: 50 Hz com A1 = 3 e 3º harmônico 0,3, sobre 4 períodos exatos
// (t = 0..0,08 s com 200 pontos por período). THD = 100·0,3/3 = 10 %.
const tH = Array.from({ length: 801 }, (_, i) => i / 10000);
const xH = tH.map((t) => 3 * Math.sin(TWO_PI * 50 * t) + 0.3 * Math.sin(TWO_PI * 150 * t));

test('thd(t,x,50,5) devolve 10 % para o sinal de 50 Hz com 3º harmônico de 10 %', () => {
  // Soma coerente sobre 4 períodos inteiros: erro só de arredondamento (tolerância 1e-9).
  const [p, A] = callFunction('thd', [row(tH), row(xH), 50, 5], 2);
  assert.ok(Math.abs(p - 10) < 1e-9, `THD ${p}`);
  const Av = values(A);
  assert.ok(Math.abs(Av[0] - 3) < 1e-9 && Math.abs(Av[2] - 0.3) < 1e-9);
});

test('thd como instrução escreve a tabela na saída e cria figura com série kind bar', async () => {
  const src = 't = (0:800)/10000; x = 3*sin(2*pi*50*t) + 0.3*sin(2*pi*150*t);\nthd(t, x, 50, 5);';
  const { specs, out, error } = await both(src);
  assert.equal(error, null);
  assert.match(out, /THD = 10\.0+ %/);
  assert.match(out, /frequency/);
  assert.equal(specs.length, 1);
  const tr = specs[0].axes[0].traces[0];
  assert.equal(tr.kind, 'bar');
  assert.deepEqual(tr.x, [1, 2, 3, 4, 5]);
});

// ---------------------------------------------------------------------------------------------
// rms
// ---------------------------------------------------------------------------------------------

test('rms([3 4]) = sqrt(12,5) = 3,5355...; rms de vetor coluna e linha', async () => {
  const r = await run('fprintf(\'%.12f\\n\', rms([3 4]));');
  assert.equal(r.error, null);
  assert.equal(r.out.trim(), (Math.sqrt(12.5)).toFixed(12));
  assert.ok(Math.abs(callFunction('rms', [row([3, 4])], 1)[0] - Math.sqrt(12.5)) < 1e-12);
});

test('rms de matriz: por coluna', async () => {
  // A = [1 2; 3 4]: colunas (1,3) e (2,4): rms = sqrt(5) e sqrt(10).
  const r = await run("A = [1 2; 3 4]; fprintf('%.12f\\n', rms(A));");
  assert.equal(r.error, null);
  const [c1, c2] = r.out.trim().split('\n').map(Number);
  assert.ok(Math.abs(c1 - Math.sqrt(5)) < 1e-12, `col1 ${c1}`);
  assert.ok(Math.abs(c2 - Math.sqrt(10)) < 1e-12, `col2 ${c2}`);
});

// ---------------------------------------------------------------------------------------------
// winstats
// ---------------------------------------------------------------------------------------------

test('winstats devolve [rms, média, pp, max, min, final] corretos para 1 + 2·sin com 4 períodos', async () => {
  // Grade de 200 kHz (0..0,08 s, 4 períodos de 50 Hz). Valores analíticos: rms = sqrt(1 + 2²/2) = sqrt(3),
  // média = 1, pp = 4, max = 3, min = -1, final = 1 (sin(8π) = 0). Tolerância 1e-5: integração trapezoidal
  // com 4000 pontos por período; o erro de cordas no rms é ~(2π/4000)²/12 ≈ 3e-7 relativo.
  const src = 't = (0:16000)/200000; x = 1 + 2*sin(2*pi*50*t);\n[r, m, pp, mx, mn, fin] = winstats(t, x);\nfprintf(\'%.10f %.10f %.10f %.10f %.10f %.10f\\n\', r, m, pp, mx, mn, fin);';
  const res = await run(src);
  assert.equal(res.error, null);
  const [r, m, pp, mx, mn, fin] = res.out.trim().split(/\s+/).map(Number);
  assert.ok(Math.abs(r - Math.sqrt(3)) < 1e-5, `rms ${r}`);
  assert.ok(Math.abs(m - 1) < 1e-5, `média ${m}`);
  assert.ok(Math.abs(pp - 4) < 1e-5, `pp ${pp}`);
  assert.ok(Math.abs(mx - 3) < 1e-6, `max ${mx}`);
  assert.ok(Math.abs(mn + 1) < 1e-6, `min ${mn}`);
  assert.ok(Math.abs(fin - 1) < 1e-6, `final ${fin}`);
});

// ---------------------------------------------------------------------------------------------
// sigfreq
// ---------------------------------------------------------------------------------------------

test('sigfreq acha 50 Hz em uma senoide amostrada', async () => {
  const src = 't = (0:999)/10000; x = sin(2*pi*50*t);\n[f, T] = sigfreq(t, x);\nfprintf(\'%.8f %.8f\\n\', f, T);';
  const r = await run(src);
  assert.equal(r.error, null);
  const [f, T] = r.out.trim().split(/\s+/).map(Number);
  // Cruzamentos interpolados linearmente em 10 kHz: erro medido ~1e-5 relativo; tolerância 1e-3.
  assert.ok(Math.abs(f - 50) / 50 < 1e-3, `f ${f}`);
  assert.ok(Math.abs(T - 1 / 50) / (1 / 50) < 1e-3, `T ${T}`);
  assert.equal(r.warnings.length, 0);
});

// ---------------------------------------------------------------------------------------------
// erros
// ---------------------------------------------------------------------------------------------

test('erros: opção desconhecida, opção repetida, scale inválido, número ímpar de opções, t não crescente', async () => {
  const cases = [
    "t = (0:7)/8; x = sin(t); fftplot(t, x, 'foo', 1);",
    "t = (0:7)/8; x = sin(t); fftplot(t, x, 'window', 'hann', 'window', 'hann');",
    "t = (0:7)/8; x = sin(t); fftplot(t, x, 'scale', 'db');",
    "t = (0:7)/8; x = sin(t); fftplot(t, x, 'window');",
    "fftplot([0 2 1 3], [1 2 3 4]);",
  ];
  for (const src of cases) {
    const r = await run(src);
    assert.ok(r.error, `esperava erro: ${src}`);
    assert.equal(r.error.code, 'badArgument', src);
  }
});

test('erro de script carrega o código badArgument também em thd e sigfreq', async () => {
  assert.equal((await run('thd([0 1 1], [1 2 3], 50, 3);')).error.code, 'badArgument');
  assert.equal((await run("sigfreq([0 1 2], [1 2 3], 'method', 'x');")).error.code, 'badArgument');
});

test('pq: P, Q, FP e cosphi distintos com corrente distorcida (última janela de 200 ms)', () => {
  const N = 20000; const t = []; const v = []; const i = [];
  for (let k = 0; k <= N; k++) { const tt = (k * 0.2) / N; t.push(tt); v.push(100 * Math.sin(2 * Math.PI * 60 * tt)); i.push(10 * Math.sin(2 * Math.PI * 60 * tt - Math.PI / 6) + 3 * Math.sin(2 * Math.PI * 180 * tt)); }
  const row = (a) => build(1, a.length, Float64Array.from(a));
  const out = callFunction('pq', [row(t), row(v), row(i), build(1, 1, Float64Array.of(60))], 5).map((m) => (typeof m === 'number' ? m : m.re[0]));
  const [P, Q, S, FP, cosphi] = out;
  assert.ok(Math.abs(P - 500 * Math.cos(Math.PI / 6)) < 1e-2);
  assert.ok(Math.abs(Q - 250) < 1e-2);
  assert.ok(Math.abs(cosphi - Math.cos(Math.PI / 6)) < 1e-6);
  assert.ok(Math.abs(S - (100 / Math.SQRT2) * Math.sqrt(100 + 9) / Math.SQRT2) < 1e-2);
  assert.ok(FP < cosphi - 0.01);
  assert.throws(() => callFunction('pq', [row(t), row(v), row(i), build(1, 1, Float64Array.of(60)), 'method', 'x'], 1));
});

// mag2db / db2mag
test('mag2db e db2mag: valores analíticos, vetores e inversa', async () => {
  const r = await run("fprintf('%.12f %.12f %.12f\\n', mag2db([1 10 100])); fprintf('%.12f %.12f %.12f\\n', db2mag([0 20 40])); fprintf('%.12f\\n', mag2db(db2mag(-7.5)));");
  assert.equal(r.error, null);
  const nums = r.out.split(/\s+/).filter(Boolean).map(Number);
  const ref = [0, 20, 40, 1, 10, 100, -7.5];
  ref.forEach((v, i) => assert.ok(Math.abs(nums[i] - v) < 1e-9, `${i}: ${nums[i]} vs ${v}`));
  assert.equal(callFunction('mag2db', [0], 1)[0], -Infinity);
  assert.ok(Math.abs(callFunction('db2mag', [-3], 1)[0] - Math.pow(10, -3 / 20)) < 1e-15);
});

test('mag2db de valor negativo é erro; o espectro do fftplot converte para dB', async () => {
  assert.throws(() => callFunction('mag2db', [-1], 1));
  const r = await run("t = (0:999)/1000; u = 2*sin(2*pi*50*t); [f, A] = fftplot(t, u); [m, k] = max(A); fprintf('%.6f %.6f\\n', f(k), mag2db(m));");
  assert.equal(r.error, null);
  const [f, d] = r.out.trim().split(/\s+/).map(Number);
  assert.ok(Math.abs(f - 50) < 1e-6);
  assert.ok(Math.abs(d - 20 * Math.log10(2)) < 1e-3);
});
