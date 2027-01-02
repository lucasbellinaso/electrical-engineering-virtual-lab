// Modos que nenhum teste simulava (docs/validation/COBERTURA-MODOS.md), lote de sinais e fontes, contra valores escritos aqui a
// partir das definições de docs/FAST-SIM.md, pelo caminho completo do motor (modelo → compilação → simulação):
// - abc2ab e abc2dq: escala de potência, componente zero, eixo de referência q e eixo q atrasado, contra as projeções;
// - compare com <=, datatype real e complex, timer com estado inicial 1 (TON e TOF, contínuo e discreto);
// - dfilter passa-altas e passa-faixa (polos complexos e reais) no domínio discreto, que é projetado com prewarp na frequência
//   característica: a resposta em regime nessa frequência tem de ser a do filtro contínuo H(jω) da tabela de filtros;
// - fontes senoidais com beforeStart = offset (isine, isine3p, vsine2p, vsine3p) e nlss com o método de Euler.
import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { runModel } from '../assets/js/fastsim/runner.js';
import { C, makeLoader } from './helpers/harness.mjs';

const dir = mkdtempSync(join(tmpdir(), 'eevl-modos-sin-')), loader = makeLoader(dir);
test.after(() => rmSync(dir, { recursive: true, force: true }));
const model = (components, sim, extra = {}) => ({ format: 'eevl-fastsim-model', version: 1, name: 't', netlist: { components }, simulation: { decimation: 1, ...sim }, ...extra });
const run = (components, sim, extra) => runModel(model(components, sim, extra), {}, { loader });
const probe = (n) => C('P_' + n, 'probe', { u: n }, { name: n });
const close = (got, exp, tol, msg) => assert.ok(Math.abs(got - exp) <= tol * Math.max(1, Math.abs(exp)), `${msg}: ${got} != ${exp}`);

// --- Clarke e Park diretas ------------------------------------------------------------------------------------------
const f = 50, w = 2 * Math.PI * f, PH = [0, 2 * Math.PI / 3, -2 * Math.PI / 3];
// abc desequilibrado com componente zero: três senos diferentes com offset
const ABC = [{ amp: 3, phase: 0, offset: 0.2 }, { amp: 2, phase: -115, offset: -0.1 }, { amp: 1.5, phase: 57, offset: 0.4 }];
const abcSrc = () => [...ABC.map((p, k) => C('S' + k, 'sine', { y: 'x' + k }, { ...p, f })), C('MX', 'mux', { u1: 'x0', u2: 'x1', u3: 'x2', y: 'abc' }, { n: 3 })];
const xs = (t) => ABC.map((p) => p.offset + p.amp * Math.sin(w * t + p.phase * Math.PI / 180));
const kf = (scaling) => (scaling === 'power' ? Math.sqrt(2 / 3) : 2 / 3);       // direta: componente = kf·Σ x·cos(eixo − fase)
const kz = (scaling) => (scaling === 'power' ? 1 / Math.sqrt(3) : 1 / 3);       // componente zero = kz·Σ x
const project = (x, axis, scaling) => kf(scaling) * x.reduce((s, v, k) => s + v * Math.cos(axis - PH[k]), 0);

test('abc2ab: escala de potência e componente zero contra a projeção (α na fase a, β 90° adiante), 1e-9', async () => {
  for (const scaling of ['amplitude', 'power']) for (const zeroseq of ['no', 'yes']) {
    const r = await run([...abcSrc(), C('T', 'abc2ab', { abc: 'abc', ab: 'ab' }, { scaling, zeroseq }), probe('ab')], { tStop: 0.02, dt: 1e-4 });
    for (let i = 0; i < r.t.length; i++) {
      const x = xs(r.t[i]);
      close(r.signals.ab[0][i], project(x, 0, scaling), 1e-9, `${scaling}/${zeroseq} α`);
      close(r.signals.ab[1][i], project(x, Math.PI / 2, scaling), 1e-9, `${scaling}/${zeroseq} β`);
      if (zeroseq === 'yes') close(r.signals.ab[2][i], kz(scaling) * x.reduce((a, b) => a + b, 0), 1e-9, `${scaling} zero`);
      else assert.equal(r.signals.ab.length, 2);
    }
  }
});

test('abc2dq: escala, componente zero, eixo de referência e sentido do eixo q nas 16 combinações, θ = ωt + 0,4, 1e-9', async () => {
  const axes = (th, { refaxis, qaxis }) => { const s = qaxis === 'lag' ? -Math.PI / 2 : Math.PI / 2, d = refaxis === 'q' ? th - s : th; return [d, d + s]; };
  for (const scaling of ['amplitude', 'power']) for (const zeroseq of ['no', 'yes']) for (const refaxis of ['d', 'q']) for (const qaxis of ['lead', 'lag']) {
    const p = { scaling, zeroseq, refaxis, qaxis };
    const r = await run([...abcSrc(), C('TH', 'ramp', { y: 'th' }, { slope: w }), C('OF', 'constant', { y: 'o' }, { value: 0.4 }), C('SU', 'sum', { u1: 'th', u2: 'o', y: 'tt' }, { signs: '++' }),
      C('T', 'abc2dq', { abc: 'abc', theta: 'tt', dq: 'dq' }, p), probe('dq'), probe('tt')], { tStop: 0.02, dt: 1e-4 });
    for (let i = 0; i < r.t.length; i++) {
      const x = xs(r.t[i]), [ad, aq] = axes(r.signals.tt[i], p);
      close(r.signals.dq[0][i], project(x, ad, scaling), 1e-9, `${JSON.stringify(p)} d`);
      close(r.signals.dq[1][i], project(x, aq, scaling), 1e-9, `${JSON.stringify(p)} q`);
      if (zeroseq === 'yes') close(r.signals.dq[2][i], kz(scaling) * x.reduce((a, b) => a + b, 0), 1e-9, `${JSON.stringify(p)} zero`);
    }
  }
});

// --- lógica e tipos ------------------------------------------------------------------------------------------------------
test('compare <=: verdadeiro em a < b e em a = b, falso em a > b; datatype real devolve 1/0 e complex põe a parte imaginária em 0', async () => {
  for (const [a, b, want] of [[0.4, 0.5, 1], [0.5, 0.5, 1], [0.6, 0.5, 0], [-3, -3, 1], [-2.9, -3, 0]]) {
    const r = await run([C('A', 'constant', { y: 'a' }, { value: a }), C('B', 'constant', { y: 'b' }, { value: b }), C('K', 'compare', { a: 'a', b: 'b', y: 'c' }, { op: '<=' }),
      C('D', 'datatype', { u: 'c', y: 'r' }, { to: 'real' }), C('Z', 'datatype', { u: 'a', y: 'z' }, { to: 'complex' }), probe('r'), probe('z')], { tStop: 3e-4, dt: 1e-4 });
    for (let i = 0; i < r.t.length; i++) {
      assert.equal(r.signals.r[i], want, `${a} <= ${b}`);
      assert.equal(r.signals['z.re'][i], a);
      assert.equal(r.signals['z.im'][i], 0);
    }
  }
});

test('timer com estado inicial 1: TOF com comando falso fica em 1 por T e cai; TON com comando verdadeiro já começa em 1 e cai na descida (contínuo e discreto)', async () => {
  const T = 1e-3, dt = 1e-4;
  for (const domain of ['continuous', 'discrete']) {
    const r = await run([C('Z', 'constant', { y: 'z' }, { value: 0 }), C('TF', 'timer', { u: 'z', y: 'yf' }, { mode: 'tof', domain, T, Ts: dt, y0: '1' }),
      C('S', 'step', { y: 's' }, { t0: 5.5e-4, before: 1, after: 0 }), C('TN', 'timer', { u: 's', y: 'yn' }, { mode: 'ton', domain, T, Ts: dt, y0: '1' }), probe('yf'), probe('yn')], { tStop: 2e-3, dt });
    for (let i = 0; i < r.t.length; i++) {
      const t = r.t[i];
      assert.equal(r.signals.yf[i], t < T - 1e-12 ? 1 : 0, `${domain} TOF t=${t}`);
      // a descida do degrau em 0,55 ms é vista no passo/tick seguinte da grade de 0,1 ms
      assert.equal(r.signals.yn[i], t < 6e-4 - 1e-12 ? 1 : 0, `${domain} TON t=${t}`);
    }
  }
});

// --- filtros discretos com prewarp ------------------------------------------------------------------------------------
/** Amplitude e fase (em relação a sen ωt) por mínimos quadrados nos últimos `periods` períodos completos. */
function fit(t, y, om, periods, T0) {
  let ss = 0, sc = 0, cc = 0, ys = 0, yc = 0, n = 0;
  for (let i = 0; i < t.length; i++) {
    if (t[i] < t[t.length - 1] - periods * T0 + 1e-12) continue;
    const s = Math.sin(om * t[i]), c = Math.cos(om * t[i]);
    ss += s * s; sc += s * c; cc += c * c; ys += y[i] * s; yc += y[i] * c; n++;
  }
  const det = ss * cc - sc * sc, a = (ys * cc - yc * sc) / det, b = (yc * ss - ys * sc) / det;   // y ≈ a·sen + b·cos
  return { amp: Math.hypot(a, b), phase: Math.atan2(b, a) };
}

test('dfilter discreto (prewarp): na frequência característica o ganho e a fase são os do H(jω) contínuo (HPF 1ª ordem, BPF de polos complexos e reais)', async () => {
  const Ts = 1e-4;
  const cases = [
    { p: { kind: 'hpf', order: 1, fc: 250 }, fch: 250, amp: Math.SQRT1_2, phase: Math.PI / 4 },           // s/(s+ωc) em ωc: 1/√2 ∠ 45°
    { p: { kind: 'bpf', pole: 'complex', f0: 250, zetaB: 0.3 }, fch: 250, amp: 1, phase: 0 },                // ganho 1 em f0
    { p: { kind: 'bpf', pole: 'real', f1: 125, f2: 500 }, fch: 250, amp: 1, phase: 0 },                      // f0 = √(f1·f2), ganho 1 no pico
  ];
  for (const { p, fch, amp, phase } of cases) {
    const om = 2 * Math.PI * fch, T0 = 1 / fch;
    const r = await run([C('U', 'sine', { y: 'u' }, { amp: 1, f: fch }), C('F', 'dfilter', { u: 'u', y: 'y' }, { ...p, Ts }), probe('y')], { tStop: 0.4, dt: Ts });
    const got = fit(r.t, r.signals.y, om, 20, T0);
    close(got.amp, amp, 1e-6, `${JSON.stringify(p)} ganho`);
    assert.ok(Math.abs(got.phase - phase) < 1e-6, `${JSON.stringify(p)} fase ${got.phase} != ${phase}`);
  }
});

// --- fontes com beforeStart = offset ------------------------------------------------------------------------------------
test('fontes senoidais com beforeStart = offset: antes do início só o offset; do início em diante offset + A·sen(2πf(t − t0) + φ − k·desvio)', async () => {
  const A = 2, off = 0.5, ph = 30, t0 = 1e-3, dt = 1e-4, sin = (t, k, shift) => off + A * Math.sin(w * (t - t0) + (ph - k * shift) * Math.PI / 180);
  const p = { f, phase: ph, offset: off, startTime: t0, beforeStart: 'offset' };
  const check = (r, names, shift, sign = 1) => names.forEach((n, k) => {
    for (let i = 0; i < r.t.length; i++) close(sign * r.signals[n][i], r.t[i] < t0 - 1e-12 ? off : sin(r.t[i], k, shift), 1e-12, `${n} t=${r.t[i]}`);
  });
  // isine injeta em n a corrente que sai de p: com p na terra e 1 Ω de n à terra, a tensão é a corrente
  let r = await run([C('I', 'isine', { p: '0', n: 'a' }, { Ipk: A, ...p }), C('R', 'resistor', { p: 'a', n: '0' }, { R: 1 }), C('V', 'voltmeter', { p: 'a', v: 'va' }, { grounded: 1 })], { tStop: 3e-3, dt });
  check(r, ['V'], 0);
  r = await run([C('I', 'isine3p', Object.fromEntries(['a', 'b', 'c'].flatMap((k) => [[k + 'n', k], [k, '0']])), { Ipk: A, ...p }),
    ...['a', 'b', 'c'].flatMap((k) => [C('R' + k, 'resistor', { p: k, n: '0' }, { R: 1 }), C('V' + k, 'voltmeter', { p: k, v: 'v' + k }, { grounded: 1 })])], { tStop: 3e-3, dt });
  check(r, ['Va', 'Vb', 'Vc'], 120);
  r = await run([C('S', 'vsine3p', { a: 'a', an: '0', b: 'b', bn: '0', c: 'c', cn: '0' }, { Vpk: A, ...p }),
    ...['a', 'b', 'c'].flatMap((k) => [C('R' + k, 'resistor', { p: k, n: '0' }, { R: 1 }), C('V' + k, 'voltmeter', { p: k, v: 'v' + k }, { grounded: 1 })])], { tStop: 3e-3, dt });
  check(r, ['Va', 'Vb', 'Vc'], 120);
  r = await run([C('S', 'vsine2p', { a: 'a', an: '0', b: 'b', bn: '0' }, { Vpk: A, shift: 90, ...p }),
    ...['a', 'b'].flatMap((k) => [C('R' + k, 'resistor', { p: k, n: '0' }, { R: 1 }), C('V' + k, 'voltmeter', { p: k, v: 'v' + k }, { grounded: 1 })])], { tStop: 3e-3, dt });
  check(r, ['Va', 'Vb'], 90);
});

// --- nlss com Euler ---------------------------------------------------------------------------------------------------
test('nlss com method = euler: ẋ = −a·x dá exatamente x_k = x0·(1 − a·dt)^k (1ª ordem explícita), 1e-12', async () => {
  const fns = 'function dx = f(x, u, t)\n  dx = -20*x;\nend\nfunction y = g(x, u, t)\n  y = x;\nend\n', dt = 1e-3;
  const r = await run([C('U', 'constant', { y: 'u' }, { value: 0 }), C('N', 'nlss', { u1: 'u', y1: 'y' }, { nin: 1, nout: 1, x0: '1', fn: 'f', gn: 'g', method: 'euler' }), probe('y')],
    { tStop: 0.2, dt }, { scripts: { init: '', functions: fns, post: '' } });
  for (let i = 0; i < r.t.length; i++) close(r.signals.y[i], (1 - 20 * dt) ** Math.round(r.t[i] / dt), 1e-12, `t=${r.t[i]}`);
});
