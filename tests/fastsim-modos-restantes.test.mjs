// Modos que nenhum teste simulava (docs/validation/COBERTURA-MODOS.md), lote final, pelo caminho completo do motor (modelo → compilação → simulação), contra soluções escritas aqui, à parte do
// motor. Os componentes são escritos como o editor e o catálogo (docs/evlm/catalog.json) os escrevem, com os nomes de tipo e de parâmetro literais:
// - `dfilter` passa-baixas (kind = lpf) de 1ª e 2ª ordem no domínio discreto: o projeto com prewarp na frequência de corte é refeito aqui à mão (bilinear com s = K·(z − 1)/(z + 1),
//   K = ωc/tan(ωc·Ts/2)) e a recursão roda no teste; em regime, na frequência de corte, o ganho e a fase são os do H(jω) contínuo da tabela de filtros; `hold` = true congela o estado e segura a saída;
// - `dintegrator` com layout reset, reset-pause, wrap-pause e ext-limits: a recursão y[k] = x[k] (+ b0·u[k] fora do passo seguinte a um comando), x[k+1] = y[k] + b1·u[k], com os comandos por nível
//   lidos na amostra k valendo a partir de k + 1, escrita a partir de docs/FAST-SIM.md ("Integrador: reset e pausa");
// - `breaker_dc` com control time e signal (e os conjuntos de condutores PN, PR e PMN): fechado, Ron em paralelo com o vazamento Ileak/Vc; aberto, o vazamento abaixo de Vc e o grampo
//   (|v| − Vc)/Rc acima dele, em CC, contra a MNA e um ponto de operação não linear resolvido por bisseção;
// - `fault_dc` com faultType pg, ng, pn, png (PN), pg e pr (PR, conductors = PR) e pm (PMN): caminhos Rf até o nó da falta e Rg até a terra, fechados em t_on, contra a MNA em CC;
// - `line_dc` com lineModel = pi: células π (ramo série R + L acoplado por Lm, C/2N nas pontas e C/N entre células até o pino g, o retorno sem capacitância), fasores em regime contra a MNA;
// - `capacitor3ph` com role = series: um capacitor por fase de a/b/c a a2/b2/c2, transitório RC com v0 e rser e fasores em regime;
// - `switch_nc` com poleControl = vector: um comando por polo na porta g, cada polo Ron/Roff pelo seu comando, contra a MNA em CC;
// - `transformer3ph` com grounding3 = solid (neutro do terciário na terra) e com clock 0 a 11 (grupo vetorial): o secundário atrasa h·30° do primário em sequência positiva e adianta h·30° em
//   sequência negativa, com a relação de módulos da ligação (1, √3 ou 1/√3 vezes n2/n1), por fasores calculados à mão.
// Cada bloco mede o erro real e a tolerância fica de 5 a 15 vezes acima dele (nos integradores discretos o desvio medido é 0 e a tolerância, 1e-13), com a origem do erro anotada; um controle
// negativo (um parâmetro perturbado) mostra que a comparação distingue.
import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { runModel } from '../assets/js/fastsim/runner.js';
import { C, makeLoader } from './helpers/harness.mjs';

const dir = mkdtempSync(join(tmpdir(), 'eevl-modos-rest-')), loader = makeLoader(dir);
test.after(() => rmSync(dir, { recursive: true, force: true }));
const model = (components, sim = {}) => ({ format: 'eevl-fastsim-model', version: 1, name: 't', netlist: { components }, simulation: { decimation: 1, ...sim } });
const run = (components, sim) => runModel(model(components, sim), {}, { loader });
const probe = (n) => C('P_' + n, 'probe', { u: n }, { name: n });
const sig = (r, name) => { const s = r.signals[name]; assert.ok(s, `sinal ${name} ausente (há: ${Object.keys(r.signals).join(', ')})`); return s; };
/** Instantes de um sinal: os sinais discretos são gravados nos instantes de amostragem (r.times), os demais em r.t. */
const tOf = (r, name) => Array.from(r.times?.[name] ?? r.t);
/** Maior desvio absoluto entre o sinal e `want(t, i)` nas amostras; `label` para a mensagem. */
const worstAbs = (r, name, want) => { const s = sig(r, name), t = tOf(r, name); assert.equal(t.length, s.length); let w = 0; for (let i = 0; i < t.length; i++) w = Math.max(w, Math.abs(s[i] - want(t[i], i))); return w; };
const within = (got, tol, label) => assert.ok(got <= tol, `${label}: desvio ${got} > ${tol}`);

// --- dfilter passa-baixas (domínio discreto, prewarp) ---------------------------------------------------------------------
/** Coeficientes do LPF projetado à mão: bilinear com prewarp em ωc, s = K·(1 − z⁻¹)/(1 + z⁻¹), K = ωc/tan(ωc·Ts/2). Devolve {b, a} normalizados por a0. */
function lpfPrewarp(order, fc, Ts, zeta = 0.707) {
  const w = 2 * Math.PI * fc, K = w / Math.tan(w * Ts / 2);
  if (order === 1) { const a0 = K + w; return { b: [w / a0, w / a0], a: [1, (w - K) / a0] }; }
  // ωc²(1 + z⁻¹)² / (K²(1 − z⁻¹)² + 2ζωcK(1 − z⁻²) + ωc²(1 + z⁻¹)²)
  const a0 = K * K + 2 * zeta * w * K + w * w;
  return { b: [w * w / a0, 2 * w * w / a0, w * w / a0], a: [1, (2 * w * w - 2 * K * K) / a0, (K * K - 2 * zeta * w * K + w * w) / a0] };
}
/** Recursão direta y[k] = Σ b_i u[k−i] − Σ a_i y[k−i] sobre as amostras em que o filtro roda (`runs[k]`); fora delas, y segura e o estado não anda. */
function iir({ b, a }, u, runs = u.map(() => true)) {
  const y = [], uh = [], yh = []; let last = 0;
  for (let k = 0; k < u.length; k++) {
    if (!runs[k]) { y.push(last); continue; }
    uh.unshift(u[k]);
    let v = 0; for (let i = 0; i < b.length; i++) v += b[i] * (uh[i] ?? 0); for (let i = 1; i < a.length; i++) v -= a[i] * (yh[i - 1] ?? 0);
    yh.unshift(v); last = v; y.push(v);
  }
  return y;
}
/** Amplitude e fase (em relação a sen ωt) por mínimos quadrados nos últimos `periods` períodos. */
function sineFit(t, y, om, periods) {
  const T0 = 2 * Math.PI / om; let ss = 0, sc = 0, cc = 0, ys = 0, yc = 0;
  for (let i = 0; i < t.length; i++) {
    if (t[i] < t[t.length - 1] - periods * T0 + 1e-12) continue;
    const s = Math.sin(om * t[i]), c = Math.cos(om * t[i]); ss += s * s; sc += s * c; cc += c * c; ys += y[i] * s; yc += y[i] * c;
  }
  const det = ss * cc - sc * sc, a = (ys * cc - yc * sc) / det, b = (yc * ss - ys * sc) / det;
  return { amp: Math.hypot(a, b), phase: Math.atan2(b, a) };
}

test('dfilter kind = lpf, order 1 e 2 (discreto, prewarp em fc): amostra a amostra contra a recursão projetada à mão, 5e-14; em regime, em fc, o ganho e a fase do H(jω) contínuo', async () => {
  const Ts = 2e-4, fc = 300, om = 2 * Math.PI * fc, zeta = 0.4;
  // dt = Ts/4: o filtro roda só nos instantes n·Ts, onde a saída discreta é gravada (r.times); o seno tem frequência fc, fora da grade de amostras (1/(fc·Ts) = 16,7 amostras por período)
  const cases = [
    { order: '1', want: { amp: Math.SQRT1_2, phase: -Math.PI / 4 } },                // ωc/(s + ωc) em ωc: 1/√2 ∠ −45°
    { order: '2', want: { amp: 1 / (2 * zeta), phase: -Math.PI / 2 } },              // ωc²/(s² + 2ζωc s + ωc²) em ωc: 1/(2ζ) ∠ −90°
  ];
  for (const { order, want } of cases) {
    const label = `dfilter lpf order ${order}`;
    const r = await run([C('U', 'sine', { y: 'u' }, { amp: 1, f: fc }), C('F', 'dfilter', { u: 'u', y: 'y' }, { kind: 'lpf', order, fc, zeta, Ts }), probe('y')], { tStop: 0.12, dt: Ts / 4 });
    const tk = tOf(r, 'y'), us = tk.map((t) => Math.sin(om * t)), ys = iir(lpfPrewarp(Number(order), fc, Ts, zeta), us);
    tk.forEach((t, k) => assert.ok(Math.abs(t - k * Ts) < 1e-12, `${label}: amostra ${k} em ${t}`));
    // a forma transposta II do motor e a forma direta daqui arredondam diferente: medido 2e-16 (1ª ordem) e 4,7e-15 (2ª ordem), tolerância 5e-14
    within(worstAbs(r, 'y', (t, i) => ys[i]), 5e-14, `${label} amostra a amostra`);
    // regime: mínimos quadrados nos últimos 20 períodos das amostras
    const got = sineFit(tk, Array.from(sig(r, 'y')), om, 20);
    // o transitório (polos em |z| ≈ 0,85 na 2ª ordem com ζ = 0,4) cai a ~1e-17 antes dos 20 últimos períodos; o erro é o arredondamento do ajuste: medido 6,7e-16 no ganho e
    // 4,4e-16 rad na fase, tolerância 5e-15
    within(Math.abs(got.amp - want.amp), 5e-15, `${label} ganho em fc (${got.amp} vs ${want.amp})`);
    within(Math.abs(got.phase - want.phase), 5e-15, `${label} fase em fc (${got.phase} vs ${want.phase})`);
    // controle negativo: o projeto sem prewarp (Tustin puro, K = 2/Ts) dá outro ganho em fc, muito além da tolerância
    const tust = ((o) => { const w = om, K = 2 / Ts; if (o === 1) { const a0 = K + w; return { b: [w / a0, w / a0], a: [1, (w - K) / a0] }; } const a0 = K * K + 2 * zeta * w * K + w * w; return { b: [w * w / a0, 2 * w * w / a0, w * w / a0], a: [1, (2 * w * w - 2 * K * K) / a0, (K * K - 2 * zeta * w * K + w * w) / a0] }; })(Number(order));
    const yt = iir(tust, us);
    assert.ok(worstAbs(r, 'y', (t, i) => yt[i]) > 1e-3, `${label}: controle negativo (sem prewarp)`);
  }
});

test('dfilter lpf com hold = true: a pausa lida na amostra k congela o estado e segura a saída a partir de k + 1; ao soltar, retoma de onde parou (2ª ordem, contra a recursão com amostras puladas)', async () => {
  const Ts = 1e-4, fc = 200, zeta = 0.6, t1 = 2.05e-3, t2 = 4.55e-3;
  // entrada: degrau de 1 em 0 mais um seno, para o estado mudar sempre; pausa em (t1, t2), por nível (valor 2, ≠ 0)
  const parts = (hold) => [C('U0', 'constant', { y: 'u0' }, { value: 1 }), C('U1', 'sine', { y: 'u1' }, { amp: 0.5, f: 900 }), C('SU', 'sum', { u1: 'u0', u2: 'u1', y: 'u' }, { signs: '++' }),
    C('H1', 'step', { y: 'h1' }, { t0: t1, before: 0, after: 2 }), C('H2', 'step', { y: 'h2' }, { t0: t2, before: 0, after: 2 }), C('HS', 'sum', { u1: 'h1', u2: 'h2', y: 'h' }, { signs: '+-' }),
    C('F', 'dfilter', { u: 'u', y: 'y', ...(hold ? { h: 'h' } : {}) }, { kind: 'lpf', order: '2', fc, zeta, Ts, hold }), probe('y'), probe('h')];
  const r = await run(parts(true), { tStop: 8e-3, dt: Ts });
  const u = Array.from(r.t).map((t) => 1 + 0.5 * Math.sin(2 * Math.PI * 900 * t)), h = Array.from(r.t).map((t) => (t > t1 && t < t2 ? 2 : 0));
  assert.deepEqual(Array.from(sig(r, 'h')), h, 'comando de pausa como escrito');
  // a amostra k roda se a pausa estava solta na amostra k − 1
  const runs = h.map((_, k) => k === 0 || h[k - 1] === 0), coef = lpfPrewarp(2, fc, Ts, zeta), want = iir(coef, u, runs);
  // forma transposta II contra forma direta: medido 3,5e-14 (saída ~1,5), tolerância 3e-13
  within(worstAbs(r, 'y', (t, i) => want[i]), 3e-13, 'hold: amostra a amostra');
  // durante a pausa a saída é constante (segurada), e a primeira amostra depois dela já anda
  const y = sig(r, 'y'), k1 = r.t.findIndex((t) => t > t1), k2 = r.t.findIndex((t) => t > t2);
  for (let k = k1 + 1; k <= k2; k++) assert.equal(y[k], y[k1], `saída segurada em t=${r.t[k]}`);
  assert.notEqual(y[k2 + 1], y[k2], 'retoma na amostra seguinte à soltura');
  // controle negativo: sem pausa (a recursão que roda sempre) o resultado se afasta muito
  const free = iir(coef, u);
  assert.ok(worstAbs(r, 'y', (t, i) => free[i]) > 1e-2, 'controle negativo (sem pausa)');
  // e hold = false sem o pino h segue a recursão livre
  within(worstAbs(await run(parts(false), { tStop: 8e-3, dt: Ts }), 'y', (t, i) => free[i]), 3e-13, 'hold = false');
});

// --- dintegrator: reset, pausa, volta e limites externos ----------------------------------------------------------------
/**
 * Integrador discreto escrito a partir de docs/FAST-SIM.md: H(z) = (b0·z + b1)/(z − 1) por regra (forward: b0 = 0, b1 = ki; backward: b0 = ki, b1 = 0; trapezoidal: b0 = b1 = ki/2), amostra k:
 * y[k] = lim(x[k] + b0·u[k]), ou lim(x[k]) se houve comando na amostra k − 1 ("o passo seguinte ao comando tem saída = estado"); x[k+1] = x0 se reset[k], y[k] se pausa[k], senão y[k] + b1·u[k].
 * lim: saturação em [lo, hi] (com lo > hi, o superior vence) ou a volta em [lo, hi) no wrap-pause.
 */
function dint({ rule = 'forward', ki = 1, x0 = 0 }, u, { reset = [], pause = [], lo = () => -Infinity, hi = () => Infinity, wrap = false } = {}) {
  const [b0, b1] = { forward: [0, ki], backward: [ki, 0], trapezoidal: [ki / 2, ki / 2] }[rule];
  const lim = (v, k) => { const L = lo(k), H = hi(k); if (wrap) return L + (((v - L) % (H - L)) + (H - L)) % (H - L); const w = v < L ? L : v; return w > H ? H : w; };
  const y = []; let x = x0, flag = false;
  for (let k = 0; k < u.length; k++) {
    const v = lim(flag ? x : x + b0 * u[k], k); y.push(v);
    flag = !!(reset[k] || pause[k]);
    x = reset[k] ? x0 : pause[k] ? v : v + b1 * u[k];
  }
  return y;
}
/** Pulso por nível entre ta e tb (instantes no meio de amostras, para não depender do arredondamento da borda): dois degraus somados. */
const pulse = (id, net, ta, tb, level = 1) => [C(id + 'a', 'step', { y: id + 'a' }, { t0: ta, before: 0, after: level }), C(id + 'b', 'step', { y: id + 'b' }, { t0: tb, before: 0, after: level }),
  C(id, 'sum', { u1: id + 'a', u2: id + 'b', y: net }, { signs: '+-' })];
const pulseAt = (t, spans, level = 1) => (spans.some(([a, b]) => t > a && t < b) ? level : 0);

test('dintegrator layout = reset e reset-pause (forward, backward, trapezoidal): o reset recoloca x0 e o mantém enquanto ativo, a pausa segura, o reset vence a pausa, os limites saturam; amostra a amostra, 1e-13', async () => {
  const Ts = 1e-4, dt = Ts, ki = 0.5, x0 = 0.3, R = [[1.05e-3, 1.55e-3], [3.05e-3, 3.45e-3]], H = [[2.05e-3, 3.25e-3]];
  for (const layout of ['reset', 'reset-pause']) for (const imethod of ['forward', 'backward', 'trapezoidal']) {
    const label = `dintegrator ${layout} ${imethod}`, pausing = layout === 'reset-pause', lower = -0.6, upper = 2.5;
    // entrada: seno com offset, para integrar para os dois lados e encostar no limite superior
    const r = await run([C('U', 'sine', { y: 'u' }, { amp: 2, f: 700, offset: 0.9 }), ...pulse('RS', 'r', ...R[0]), ...pulse('RT', 'r2', ...R[1]), C('RR', 'sum', { u1: 'r', u2: 'r2', y: 'rr' }, { signs: '++' }),
      ...(pausing ? pulse('HS', 'h', ...H[0], 3) : []),
      C('I', 'dintegrator', { u: 'u', r: 'rr', ...(pausing ? { h: 'h' } : {}), y: 'y' }, { layout, ki, x0, lower, upper, Ts, imethod }), probe('y')], { tStop: 5e-3, dt });
    const u = Array.from(r.t).map((t) => 0.9 + 2 * Math.sin(2 * Math.PI * 700 * t)), reset = Array.from(r.t).map((t) => pulseAt(t, R)), pause = Array.from(r.t).map((t) => (pausing ? pulseAt(t, H) : 0));
    const want = dint({ rule: imethod, ki, x0 }, u, { reset, pause, lo: () => lower, hi: () => upper });
    // as mesmas somas na mesma ordem: medido 0 (bit a bit); tolerância 1e-13, a folga de uma ordem de soma diferente em 50 amostras
    within(worstAbs(r, 'y', (t, i) => want[i]), 1e-13, label);
    // a saturação superior e o reset foram exercitados
    assert.ok(want.some((v) => v === upper), `${label}: encosta no limite superior`);
    const y = sig(r, 'y'), kr = r.t.findIndex((t) => t > R[0][0]);
    assert.equal(y[kr + 1], x0, `${label}: x0 na amostra seguinte ao reset`);
    // controle negativo: o mesmo sem o reset (ou, no reset-pause, sem a pausa)
    const alt = dint({ rule: imethod, ki, x0 }, u, pausing ? { reset, lo: () => lower, hi: () => upper } : { lo: () => lower, hi: () => upper });
    assert.ok(worstAbs(r, 'y', (t, i) => alt[i]) > 1e-2, `${label}: controle negativo`);
  }
});

test('dintegrator layout = wrap-pause: a saída dá a volta em [lower, upper) mantendo o excesso, a pausa segura; sem limites finitos, a volta é [−π, π) (amostra a amostra, 1e-13)', async () => {
  const Ts = 2e-4, dt = 1e-4, ki = 0.05, H = [[3.15e-3, 4.45e-3]];
  for (const [lower, upper, L, U] of [[0, 2 * Math.PI, 0, 2 * Math.PI], ['-inf', 'inf', -Math.PI, Math.PI], [-1, 1, -1, 1]]) {
    const label = `dintegrator wrap-pause [${lower}, ${upper})`;
    // velocidade positiva e negativa: a volta acontece pelos dois lados; Ts = 2·dt: o integrador roda e é gravado nos instantes n·Ts
    const r = await run([C('U', 'sine', { y: 'u' }, { amp: 80, f: 90, offset: 30 }), ...pulse('HS', 'h', ...H[0]), C('I', 'dintegrator', { u: 'u', h: 'h', y: 'y' }, { layout: 'wrap-pause', ki, lower, upper, Ts, x0: 0.2 }), probe('y')],
      { tStop: 0.02, dt });
    const tk = tOf(r, 'y');
    tk.forEach((t, j) => assert.ok(Math.abs(t - j * Ts) < 1e-12, `${label}: amostra ${j} em ${t}`));
    const u = tk.map((t) => 30 + 80 * Math.sin(2 * Math.PI * 90 * t)), pause = tk.map((t) => pulseAt(t, H));
    const want = dint({ ki, x0: 0.2 }, u, { pause, lo: () => L, hi: () => U, wrap: true });
    // o módulo (v − L) % (U − L) arredonda em ~1e-15 da faixa se feito em outra ordem; medido 0 (bit a bit), tolerância 1e-13
    within(worstAbs(r, 'y', (t, i) => want[i]), 1e-13, label);
    const y = sig(r, 'y');
    assert.ok(y.every((v) => v >= L && v < U), `${label}: fora de [L, U)`);
    // houve volta (salto de quase uma faixa entre amostras vizinhas) nos dois sentidos
    const jumps = want.slice(1).map((v, j) => v - want[j]);
    assert.ok(jumps.some((d) => d < -(U - L) / 2) && jumps.some((d) => d > (U - L) / 2), `${label}: volta nos dois sentidos`);
    // controle negativo: sem a pausa
    const alt = dint({ ki, x0: 0.2 }, u, { lo: () => L, hi: () => U, wrap: true });
    assert.ok(worstAbs(r, 'y', (t, i) => alt[i]) > 1e-2, `${label}: controle negativo (sem pausa)`);
  }
});

test('dintegrator layout = ext-limits: lo e hi lidos na mesma amostra saturam saída e estado (anti-windup com limites variáveis); com lo > hi o superior vence (amostra a amostra, 1e-13)', async () => {
  const Ts = 1e-4, ki = 0.3;
  for (const imethod of ['forward', 'trapezoidal']) {
    const label = `dintegrator ext-limits ${imethod}`;
    // hi: seno em torno de 1; lo: rampa de −2 subindo 400/s, que passa de hi perto do fim (lo > hi: vale hi)
    const r = await run([C('U', 'sine', { y: 'u' }, { amp: 3, f: 350, offset: 1 }), C('HI', 'sine', { y: 'hi' }, { amp: 0.4, f: 120, offset: 1 }),
      C('LR', 'ramp', { y: 'lr' }, { slope: 400 }), C('LO', 'constant', { y: 'lc' }, { value: -2 }), C('LS', 'sum', { u1: 'lr', u2: 'lc', y: 'lo' }, { signs: '++' }),
      C('I', 'dintegrator', { u: 'u', lo: 'lo', hi: 'hi', y: 'y' }, { layout: 'ext-limits', ki, Ts, imethod, x0: 0.1 }), probe('y')], { tStop: 0.01, dt: Ts });
    const t = Array.from(r.t), u = t.map((x) => 1 + 3 * Math.sin(2 * Math.PI * 350 * x)), hi = (k) => 1 + 0.4 * Math.sin(2 * Math.PI * 120 * t[k]), lo = (k) => -2 + 400 * t[k];
    const want = dint({ rule: imethod, ki, x0: 0.1 }, u, { lo, hi });
    // medido 0 (bit a bit), tolerância 1e-13
    within(worstAbs(r, 'y', (x, i) => want[i]), 1e-13, label);
    assert.ok(want.some((v, k) => v === hi(k) && lo(k) < hi(k)) && want.some((v, k) => v === lo(k) && lo(k) < hi(k)), `${label}: os dois limites agem`);
    assert.ok(want.some((v, k) => lo(k) > hi(k) && v === hi(k)), `${label}: lo > hi, vale hi`);
    // controle negativo: limites lidos uma amostra atrasados (o caso sem passagem direta) dão outro resultado
    const late = dint({ rule: imethod, ki, x0: 0.1 }, u, { lo: (k) => (k ? lo(k - 1) : -Infinity), hi: (k) => (k ? hi(k - 1) : Infinity) });
    assert.ok(worstAbs(r, 'y', (x, i) => late[i]) > 1e-3, `${label}: controle negativo (limites atrasados)`);
  }
});

// --- circuitos: números complexos e MNA escrita à parte (a de tests/fastsim-modos-fases.test.mjs, com ramos acoplados) --------------------------
const cx = (re, im = 0) => ({ re, im });
const add = (a, b) => cx(a.re + b.re, a.im + b.im), sub = (a, b) => cx(a.re - b.re, a.im - b.im), neg = (a) => cx(-a.re, -a.im);
const mul = (a, b) => cx(a.re * b.re - a.im * b.im, a.re * b.im + a.im * b.re);
const div = (a, b) => { const d = b.re * b.re + b.im * b.im; return cx((a.re * b.re + a.im * b.im) / d, (a.im * b.re - a.re * b.im) / d); };
const abs = (a) => Math.hypot(a.re, a.im), polar = (m, deg) => cx(m * Math.cos(deg * Math.PI / 180), m * Math.sin(deg * Math.PI / 180));
const G = (R) => cx(1 / R);
/** Eliminação de Gauss com pivô parcial, em complexos; `b` pode ser um vetor ou uma matriz (várias colunas). */
function solveDense(A, b) {
  const n = A.length, cols = Array.isArray(b[0]) ? b[0].length : 1, M = A.map((row, i) => [...row, ...(cols > 1 || Array.isArray(b[0]) ? b[i] : [b[i]])]);
  for (let k = 0; k < n; k++) {
    let p = k; for (let i = k + 1; i < n; i++) if (abs(M[i][k]) > abs(M[p][k])) p = i;
    if (!(abs(M[p][k]) > 0)) throw new Error('oráculo: rede singular');
    [M[k], M[p]] = [M[p], M[k]];
    for (let i = k + 1; i < n; i++) { const f = div(M[i][k], M[k][k]); for (let j = k; j < n + cols; j++) M[i][j] = sub(M[i][j], mul(f, M[k][j])); }
  }
  const x = Array.from({ length: n }, () => Array(cols));
  for (let c = 0; c < cols; c++) for (let i = n - 1; i >= 0; i--) { let s = M[i][n + c]; for (let j = i + 1; j < n; j++) s = sub(s, mul(M[i][j], x[j][c])); x[i][c] = div(s, M[i][i]); }
  return Array.isArray(b[0]) ? x : x.map((r) => r[0]);
}
const inverse = (Z) => solveDense(Z, Z.map((_, i) => Z.map((__, j) => cx(i === j ? 1 : 0))));
/**
 * MNA de uma rede passiva. `Y`: [a, b, y] (admitância y entre a e b); `S`: [a, E, y] (fonte E em série com 1/y, da terra ao nó a); `K`: ramos acoplados {ends: [[a, b], ...], Z} (matriz de
 * impedâncias n×n: v_ak − v_bk = Σ Z_kj·i_j); `X`: transformador ideal, lista de enrolamentos [p, q, n] ((v_p − v_q)/n igual em todos, Σ n·i = 0). Nó '0' = terra. Devolve v(nó).
 */
function mna({ Y = [], S = [], K = [], X = [] }) {
  const nodes = new Map(), idx = (n) => { if (n === '0') return -1; if (!nodes.has(n)) nodes.set(n, nodes.size); return nodes.get(n); };
  Y.forEach(([a, b]) => { idx(a); idx(b); }); S.forEach(([a]) => idx(a)); K.forEach(({ ends }) => ends.forEach(([a, b]) => { idx(a); idx(b); })); X.forEach((w) => w.forEach(([p, q]) => { idx(p); idx(q); }));
  const nv = nodes.size, N = nv + X.reduce((s, w) => s + w.length - 1, 0), A = Array.from({ length: N }, () => Array.from({ length: N }, () => cx(0))), b = Array.from({ length: N }, () => cx(0));
  const put = (i, j, v) => { if (i >= 0 && j >= 0) A[i][j] = add(A[i][j], v); };
  for (const [p, q, y] of Y) { const i = idx(p), j = idx(q); put(i, i, y); put(j, j, y); put(i, j, neg(y)); put(j, i, neg(y)); }
  for (const [p, E, y] of S) { const i = idx(p); put(i, i, y); b[i] = add(b[i], mul(E, y)); }
  // ramo acoplado: i_k = Σ Yb_kj·(v_aj − v_bj), Yb = Z⁻¹; a corrente i_k entra em a_k e sai em b_k
  for (const { ends, Z } of K) {
    const Yb = inverse(Z);
    ends.forEach(([ak, bk], k) => ends.forEach(([aj, bj], j) => { const y = Yb[k][j]; put(idx(ak), idx(aj), y); put(idx(ak), idx(bj), neg(y)); put(idx(bk), idx(aj), neg(y)); put(idx(bk), idx(bj), y); }));
  }
  let k = nv;
  for (const w of X) {
    const [p1, q1, n1] = w[0], i1 = idx(p1), j1 = idx(q1);
    for (const [p, q, n] of w.slice(1)) {
      const r = cx(n / n1), i = idx(p), j = idx(q);
      put(i, k, cx(1)); put(j, k, cx(-1)); put(i1, k, neg(r)); put(j1, k, r);
      put(k, i, cx(1)); put(k, j, cx(-1)); put(k, i1, neg(r)); put(k, j1, r);
      k++;
    }
  }
  const x = solveDense(A, b);
  return (n) => { if (n === '0') return cx(0); if (!nodes.has(n)) throw new Error(`oráculo: nó ${n} fora da rede`); return x[nodes.get(n)]; };
}
/**
 * Alimentação por condutor k: fonte E_k → amperímetro Ik → Rs_k → nó xk, com carga RL_k de xk à terra e voltímetro Vk em xk (CC: d.E; CA: d.Vpk·d.amp[k] ∠ d.ph[k], frequência d.f).
 * Devolve as peças, as fontes e cargas do oráculo e a leitura dos sinais a partir das tensões do oráculo.
 */
function feed(keys, d) {
  const ac = d.f !== undefined, E = (k) => (ac ? polar(d.Vpk * (d.amp?.[k] ?? 1), d.ph[k]) : cx(d.E[k]));
  const parts = keys.flatMap((k) => [ac ? C('E' + k, 'vsine', { p: 's' + k, n: '0' }, { Vpk: d.Vpk * (d.amp?.[k] ?? 1), f: d.f, phase: d.ph[k] }) : C('E' + k, 'vdc', { p: 's' + k, n: '0' }, { V: d.E[k] }),
    C('I' + k, 'ammeter', { p: 's' + k, n: 'm' + k, i: 'i' + k }, {}), C('RS' + k, 'resistor', { p: 'm' + k, n: 'x' + k }, { R: d.Rs[k] }), C('RL' + k, 'resistor', { p: 'x' + k, n: '0' }, { R: d.RL[k] }),
    C('V' + k, 'voltmeter', { p: 'x' + k, v: 'v' + k }, { grounded: 1 })]);
  const S = keys.map((k) => ['x' + k, E(k), G(d.Rs[k])]), Y = keys.map((k) => ['x' + k, '0', G(d.RL[k])]);
  const read = (v) => Object.fromEntries(keys.flatMap((k) => [['V' + k, v('x' + k)], ['I' + k, div(sub(E(k), v('x' + k)), cx(d.Rs[k]))]]));
  return { parts, S, Y, read, E };
}
/** Cargas de saída: resistor de `net`+k à terra e voltímetro `meter`+k. */
function loads(keys, R, net = 'y', meter = 'W') {
  return { parts: keys.flatMap((k) => [C('RO' + net + k, 'resistor', { p: net + k, n: '0' }, { R: R[k] }), C(meter + k, 'voltmeter', { p: net + k, v: meter + k }, { grounded: 1 })]),
    Y: keys.map((k) => [net + k, '0', G(R[k])]), read: (v) => Object.fromEntries(keys.map((k) => [meter + k, v(net + k)])) };
}
/** CC: maior desvio relativo (a max(1, |esperado|)) entre cada amostra em [t0, t1] dos sinais de `want` e o esperado; falha acima de `tol` (tol = Infinity: só mede). */
function checkDC(r, want, tol, label, [t0, t1] = [-Infinity, Infinity]) {
  let worst = 0, n = 0;
  for (const [name, z] of Object.entries(want)) {
    const s = sig(r, name), exp = z.re ?? z;
    for (let i = 0; i < r.t.length; i++) {
      if (r.t[i] < t0 - 1e-12 || r.t[i] > t1 + 1e-12) continue;
      const e = Math.abs(s[i] - exp) / Math.max(1, Math.abs(exp)); worst = Math.max(worst, e); n++;
      assert.ok(e <= tol, `${label} ${name}(t=${r.t[i]}): ${s[i]} != ${exp} (tol ${tol})`);
    }
  }
  assert.ok(n > 0, `${label}: nenhuma amostra conferida`);
  return worst;
}
const gapDC = (r, want, span) => checkDC(r, want, Infinity, 'controle', span);
/** Fasor (y = Im{Y·e^{jωt}}, referência seno) por mínimos quadrados nos últimos `periods` períodos completos. */
function fit(t, y, f, periods = 5) {
  const W = 2 * Math.PI * f, T0 = 1 / f; let ss = 0, sc = 0, cc = 0, ys = 0, yc = 0;
  for (let i = 0; i < t.length; i++) {
    if (t[i] < t[t.length - 1] - periods * T0 + 1e-12) continue;
    const s = Math.sin(W * t[i]), c = Math.cos(W * t[i]); ss += s * s; sc += s * c; cc += c * c; ys += y[i] * s; yc += y[i] * c;
  }
  const det = ss * cc - sc * sc; return cx((ys * cc - yc * sc) / det, (yc * ss - ys * sc) / det);
}
/** CA em regime: |fasor ajustado − fasor do oráculo| / escala, escala = maior módulo entre os esperados do mesmo tipo (correntes começam com I); falha acima de `tol`. */
function checkAC(r, want, f, tol, label) {
  const scale = (name) => Math.max(...Object.entries(want).filter(([n]) => (n[0] === 'I') === (name[0] === 'I')).map(([, z]) => abs(z)));
  let worst = 0;
  for (const [name, z] of Object.entries(want)) {
    const got = fit(r.t, sig(r, name), f), e = abs(sub(got, z)) / scale(name); worst = Math.max(worst, e);
    assert.ok(e <= tol, `${label} ${name}: |${got.re}+j${got.im} − (${z.re}+j${z.im})| / escala = ${e} (tol ${tol})`);
  }
  return worst;
}
const gapAC = (r, want, f) => checkAC(r, want, f, Infinity, 'controle');
// Janelas de tempo dos circuitos chaveados: o comando muda em T_ON (no meio de um passo); confere-se até um passo antes e de dois passos depois em diante.
const T_ON = 1.05e-3, SW_SIM = { tStop: 2.5e-3, dt: 1e-4 }, BEFORE = [0, T_ON - 1e-4], AFTER = [T_ON + 2e-4, Infinity];

// --- breaker_dc ---------------------------------------------------------------------------------------------------------
// Polo k do disjuntor entre xk (lado da fonte) e yk (carga RO de yk à terra). Fechado: Ron em paralelo com o vazamento do para-raios (Ileak/Vc); aberto, abaixo de Vc: só o vazamento, v·Ileak/Vc;
// aberto, acima de Vc: o grampo soma (|v| − Vc)/Rc (docs: comentário de breakerDcBank e tests/sep-dc-breaker.test.mjs). Valores escritos, não os padrões.
const BRK = { Ron: 0.02, Vc: 100, Rc: 0.5, Ileak: 2e-3 }, RO = { p: 4, n: 6, m: 5, r: 3 };
const poleG = (open) => (open ? cx(BRK.Ileak / BRK.Vc) : cx(1 / BRK.Ron + BRK.Ileak / BRK.Vc));
const DCB = { Rs: { p: 2, n: 2.5, m: 1, r: 1.5 }, RL: { p: 20, n: 25, m: 15, r: 30 } };
/** Peças do circuito do disjuntor com o conjunto `set` e as tensões E por condutor; `params` do disjuntor. */
function breakerCircuit(set, E, params, extra = []) {
  const keys = [...set.toLowerCase()], f = feed(keys, { ...DCB, E }), out = loads(keys, RO);
  const ports = Object.fromEntries(keys.flatMap((k) => [[k, 'x' + k], [k + '2', 'y' + k]]));
  const parts = [...f.parts, ...out.parts, C('DJ', 'breaker_dc', { ...ports, ...(params.control === 'signal' ? { cmd: 'cmd' } : {}) }, { conductors: set, ...BRK, ...params }), ...extra];
  const oracle = (open, g = poleG) => { const v = mna({ S: f.S, Y: [...f.Y, ...out.Y, ...keys.map((k) => ['x' + k, 'y' + k, g(open)])] }); return { ...f.read(v), ...out.read(v) }; };
  return { keys, parts, oracle, f };
}
/** Polo aberto acima de Vc, por condutor: Thévenin da fonte em xk (Eth, Rth) em série com o polo e RO; i = Ileak·v/Vc + (|v| − Vc)⁺·sinal(v)/Rc; resolve v por bisseção. */
function clampPoint(k, Ek) {
  const Eth = Ek * DCB.RL[k] / (DCB.Rs[k] + DCB.RL[k]), Rth = DCB.Rs[k] * DCB.RL[k] / (DCB.Rs[k] + DCB.RL[k]), R = Rth + RO[k];
  const ip = (v) => BRK.Ileak * v / BRK.Vc + Math.sign(v) * Math.max(0, Math.abs(v) - BRK.Vc) / BRK.Rc;
  let lo = Math.min(0, Eth), hi = Math.max(0, Eth);
  for (let it = 0; it < 200; it++) { const v = (lo + hi) / 2, res = Eth - R * ip(v) - v; if ((res > 0) === (Eth > 0)) { if (Eth > 0) lo = v; else hi = v; } else if (Eth > 0) hi = v; else lo = v; }
  const v = (lo + hi) / 2, i = ip(v);
  return { v, i, W: RO[k] * i, V: Eth - Rth * i };   // W: tensão na carga; V: tensão em xk (do Thévenin: Eth − Rth·i)
}

test('breaker_dc control = time (PN, PR, PMN): fechado, Ron ∥ vazamento; aberto em t_open, só o vazamento Ileak/Vc abaixo de Vc (MNA em CC); acima de Vc, o grampo Vc + Rc·i (ponto de operação por bisseção)', async () => {
  const E = { p: 60, n: -45, m: 8, r: -12 };
  for (const set of ['PN', 'PR', 'PMN']) {
    const label = `breaker_dc ${set} time`, { parts, oracle, keys } = breakerCircuit(set, E, { control: 'time', t_open: T_ON });
    const r = await run(parts, SW_SIM);
    // fechado: no motor o vazamento fechado perde a parcela da chave aberta (Ileak/(1000·Vc), 1e-3 do vazamento), ~4e-10 da condutância do polo, que tem queda pequena: medido 1,4e-12
    // (relativo a max(1, |esperado|)), tolerância 1e-11; aberto: exato no modelo escrito, medido 4e-15, tolerância 3e-14
    checkDC(r, oracle(false), 1e-11, label + ' fechado', BEFORE);
    checkDC(r, oracle(true), 3e-14, label + ' aberto', AFTER);
    // todas as tensões de polo abaixo de Vc (regime linear do para-raios)
    for (const k of keys) assert.ok(Math.abs(sig(r, 'V' + k).at(-1) - sig(r, 'W' + k).at(-1)) < BRK.Vc, `${label}: polo ${k} abaixo de Vc`);
    // controle negativo: Ileak + 1 % no aberto
    assert.ok(gapDC(r, oracle(true, (o) => (o ? cx(1.01 * BRK.Ileak / BRK.Vc) : poleG(false))), AFTER) > 1e-6, `${label}: controle negativo (Ileak + 1 %)`);
  }
  // acima de Vc (PN): com a fonte de 150 V o polo aberto veria ~136 V; o grampo segura ~Vc + Rc·i (~103 V)
  const Eh = { p: 150, n: -140 }, { parts } = breakerCircuit('PN', Eh, { control: 'time', t_open: T_ON }), r = await run(parts, SW_SIM);
  for (const k of ['p', 'n']) {
    const q = clampPoint(k, Eh[k]);
    assert.ok(Math.abs(q.v) > BRK.Vc + 1, `polo ${k}: ${q.v} acima de Vc`);
    // o diodo do grampo conduz com 1 µΩ além de Rc e o diodo bloqueado do outro sentido troca ~Ileak/(1000·Vc) de condutância: desvio ~2e-6 relativo na corrente do grampo, medido 1,6e-7
    // (relativo a max(1, |esperado|)) nas tensões; tolerância 1e-6
    checkDC(r, { ['W' + k]: q.W, ['V' + k]: q.V }, 1e-6, `breaker_dc grampo ${k}`, AFTER);
    // controle negativo: só com o vazamento (sem o grampo) a corrente seria ~Eth·Ileak/Vc e a carga ficaria em milivolts
    assert.ok(Math.abs(sig(r, 'W' + k).at(-1) - RO[k] * (Eh[k] * DCB.RL[k] / (DCB.Rs[k] + DCB.RL[k])) * BRK.Ileak / BRK.Vc) > 1, `grampo ${k}: controle negativo`);
  }
});

test('breaker_dc control = signal: o polo fecha com o comando em cmd > 0,5 e abre abaixo, religa quando o comando volta (0,7 → 0,3 → 0,7), contra a MNA em CC', async () => {
  const E = { p: 60, n: -45 }, t2 = 1.85e-3;
  // comando: 0,7 até T_ON, 0,3 até t2, 0,7 depois (degraus somados)
  const cmd = [C('K1', 'step', { y: 'k1' }, { t0: T_ON, before: 0.7, after: 0.3 }), C('K2', 'step', { y: 'k2' }, { t0: t2, before: 0, after: 0.4 }), C('KS', 'sum', { u1: 'k1', u2: 'k2', y: 'cmd' }, { signs: '++' })];
  const { parts, oracle } = breakerCircuit('PN', E, { control: 'signal' }, cmd), r = await run(parts, { tStop: 3e-3, dt: 1e-4 });
  // medido 1,4e-12 (fechado) e 4e-15 (aberto), tolerâncias 1e-11 e 3e-14, como no control = time
  checkDC(r, oracle(false), 1e-11, 'breaker_dc signal fechado', BEFORE);
  checkDC(r, oracle(true), 3e-14, 'breaker_dc signal aberto', [T_ON + 2e-4, t2 - 1e-4]);
  checkDC(r, oracle(false), 1e-11, 'breaker_dc signal religado', [t2 + 2e-4, Infinity]);
  // o comando é obrigatório com control = signal; t_open não vale: o mesmo circuito com t_open cedo e comando sempre 1 fica fechado
  await assert.rejects(run(breakerCircuit('PN', E, { control: 'signal' }).parts.map((c) => (c.id === 'DJ' ? { ...c, ports: { p: 'xp', n: 'xn', p2: 'yp', n2: 'yn' } } : c)), SW_SIM), /cmd: porta não conectada/);
  const always = await run(breakerCircuit('PN', E, { control: 'signal', t_open: 1e-4 }, [C('K', 'constant', { y: 'cmd' }, { value: 1 })]).parts, SW_SIM);
  checkDC(always, oracle(false), 1e-11, 'breaker_dc signal com t_open ignorado');
  assert.ok(gapDC(r, oracle(false), [T_ON + 2e-4, t2 - 1e-4]) > 1e-2, 'controle negativo: aberto ≠ fechado');
});

// --- fault_dc -----------------------------------------------------------------------------------------------------------
// Cada condutor do tipo de falta vai por Rf até o nó da falta, fechado a partir de t_on; nos tipos com terra (pg, ng, png) o nó vai por Rg ao pino g. Antes de t_on cada caminho é a chave aberta,
// uma fuga de 1 GΩ (a "falta extinta tem 1 GΩ" de tests/sep-switch-poles.test.mjs), que entra no oráculo de antes.
const ROFF = 1e9, DCF = { E: { p: 100, n: -90, m: 5, r: -8 }, Rs: { p: 2, n: 2.5, m: 1, r: 1.5 }, RL: { p: 20, n: 25, m: 15, r: 30 } };

test('fault_dc com faultType pg, ng, pn, png (PN), pg e pr (conductors = PR) e pm (PMN): caminhos Rf e Rg fechados em t_on contra a MNA em CC; sem terra, nenhuma corrente em g', async () => {
  const Rf = 0.5, Rg = 0.8;
  // [conjunto, tipo, condutores em falta, com terra]
  const cases = [['PN', 'pg', 'p', true], ['PN', 'ng', 'n', true], ['PN', 'pn', 'pn', false], ['PN', 'png', 'pn', true], ['PR', 'pg', 'p', true], ['PR', 'pr', 'pr', false], ['PMN', 'pm', 'pm', false]];
  for (const [set, faultType, who, grounded] of cases) {
    const label = `fault_dc ${set} ${faultType}`, keys = [...set.toLowerCase()], f = feed(keys, DCF);
    const r = await run([...f.parts, C('F', 'fault_dc', { ...Object.fromEntries(keys.map((k) => [k, 'x' + k])), g: 'fg' }, { conductors: set, faultType, Rf, Rg, t_on: T_ON }),
      C('IG', 'ammeter', { p: 'fg', n: '0', i: 'ig' }, {})], SW_SIM);
    const oracle = (Rfx, Rgx = Rg) => { const v = mna({ S: f.S, Y: [...f.Y, ...[...who].map((k) => ['x' + k, 'NF', G(Rfx)]), ...(grounded ? [['NF', '0', G(Rgx)]] : [])] }), want = f.read(v); want.IG = grounded ? v('NF').re / Rgx : 0; return want; };
    // rede resistiva: a MNA é exata; medido 3e-15 (relativo a max(1, |esperado|)), tolerância 2e-14
    checkDC(r, oracle(ROFF), 2e-14, label + ' antes', BEFORE);
    checkDC(r, oracle(Rf), 2e-14, label + ' depois', AFTER);
    // os condutores fora da falta só alimentam a carga local
    for (const k of keys.filter((x) => !who.includes(x))) assert.ok(Math.abs(sig(r, 'I' + k).at(-1) - DCF.E[k] / (DCF.Rs[k] + DCF.RL[k])) <= 2e-14, `${label}: ${k} fora da falta`);
    assert.ok(gapDC(r, oracle(1.01 * Rf), AFTER) > 1e-5, `${label}: controle negativo (Rf + 1 %)`);
    if (grounded) assert.ok(gapDC(r, oracle(Rf, 1.01 * Rg), AFTER) > 1e-5, `${label}: controle negativo (Rg + 1 %)`);
  }
  // pm exige o condutor metálico: no conjunto PN é erro de modelo
  const f = feed(['p', 'n'], DCF);
  await assert.rejects(run([...f.parts, C('F', 'fault_dc', { p: 'xp', n: 'xn', g: '0' }, { conductors: 'PN', faultType: 'pm' })], SW_SIM), /envolve condutores que o conjunto PN não tem/);
  await assert.rejects(run([...f.parts, C('F', 'fault_dc', { p: 'xp', n: 'xn', g: '0' }, { conductors: 'PN', faultType: 'pr' })], SW_SIM), /envolve condutores que o conjunto PN não tem/);
});

// --- line_dc (π) ----------------------------------------------------------------------------------------------------------
// Fasores em regime: a linha liga x_k (alimentação) a y_k (carga RO); as capacitâncias vão ao pino g, que volta à terra por um amperímetro. Com tau > 0, a regularização documentada
// (docs/FAST-SIM.md e dcLineElements: rpar = Lkk/tau em paralelo com cada indutor, rser = tau/Ckk em série com cada capacitor) entra no oráculo; com tau = 0, elementos ideais.
test('line_dc com lineModel = pi (PN em 1 célula com tau = 0; PMN em 3 células com tau = 1e-8; Lm ≠ 0): fasores de tensão e corrente e a corrente no pino g contra a MNA das células π; o retorno sem capacitância', async () => {
  const F = 200, W = 2 * Math.PI * F, P = { len: 100, R: 0.05, L: 1e-3, Lm: 3e-4, C: 1e-7, Rr: 0.08, Lr: 1.2e-3 };
  const AC = { Vpk: 100, f: F, amp: { p: 1, n: 0.8, m: 0.2 }, ph: { p: 0, n: 150, m: -40 }, Rs: { p: 10, n: 12, m: 8 }, RL: { p: 200, n: 150, m: 300 } }, ROL = { p: 50, n: 60, m: 40 };
  for (const [set, sections, tau] of [['PN', 1, 0], ['PMN', 3, 1e-8]]) {
    const label = `line_dc ${set} pi ${sections} célula(s) tau=${tau}`, keys = [...set.toLowerCase()], f = feed(keys, AC), out = loads(keys, ROL);
    const ports = Object.fromEntries(keys.flatMap((k) => [[k, 'x' + k], [k + '2', 'y' + k]]));
    const r = await run([...f.parts, ...out.parts, C('LD', 'line_dc', { ...ports, g: 'gl' }, { conductors: set, lineModel: 'pi', sections, tau, ...P }), C('IG', 'ammeter', { p: 'gl', n: '0', i: 'ig' }, {})],
      { tStop: 0.15, dt: 2.5e-6 });
    const oracle = (Cx = P.C, tr = tau) => {
      // por célula: ramo série (R/N, L/N, Lm/N entre condutores), C/2N nas pontas e C/N entre células, só nos polos p e n
      const pole = (k) => k === 'p' || k === 'n', N = sections, at = (s, k) => (s === 0 ? 'x' + k : s === N ? 'y' + k : `c${s}${k}`), Lk = (k) => (pole(k) ? P.L : P.Lr) * P.len / N;
      const Z = keys.map((k, i) => keys.map((q, j) => cx(i === j ? (pole(k) ? P.R : P.Rr) * P.len / N : 0, W * (i === j ? Lk(k) : P.Lm * P.len / N))));
      const K = [], rpar = [], caps = [];
      for (let s = 0; s < N; s++) { K.push({ ends: keys.map((k) => [at(s, k), at(s + 1, k)]), Z }); if (tr > 0) for (const k of keys) rpar.push([at(s, k), at(s + 1, k), G(Lk(k) / tr)]); }
      for (let s = 0; s <= N; s++) for (const k of keys.filter(pole)) {
        const Cv = Cx * P.len / (s === 0 || s === N ? 2 * N : N), y = div(cx(1), add(cx(tr / Cv), div(cx(1), cx(0, W * Cv))));
        caps.push([at(s, k), '0', y]);
      }
      const v = mna({ S: f.S, Y: [...f.Y, ...out.Y, ...caps, ...rpar], K }), want = { ...f.read(v), ...out.read(v) };
      want.IG = caps.reduce((acc, [a, , y]) => add(acc, mul(v(a), y)), cx(0));
      return want;
    };
    // regime após 0,15 s (30 períodos; o modo menos amortecido cai abaixo de 1e-13). O erro restante vem da discretização da fonte entre amostras e cai com dt⁴ (medido 3,3e-6, 5,4e-9 e
    // 2,1e-11 da escala com dt = 50, 10 e 2,5 µs no PN; 4,9e-11 no PMN de 3 células); com 2000 amostras por período, tolerância 3e-10
    checkAC(r, oracle(), F, 3e-10, label);
    assert.ok(gapAC(r, oracle(1.01 * P.C), F) > 1e-4, `${label}: controle negativo (C + 1 %)`);
    // com tau > 0, o oráculo sem a regularização já fica fora da tolerância (o efeito é ~2πf·tau = 1,3e-5): a regularização do motor é a documentada
    if (tau > 0) assert.ok(gapAC(r, oracle(P.C, 0), F) > 1e-7, `${label}: controle negativo (sem rpar e rser)`);
  }
});

// --- capacitor3ph em série -------------------------------------------------------------------------------------------------
test('capacitor3ph com role = series: um capacitor por fase de a/b/c a a2/b2/c2; transitório RC com v0 e rser em forma fechada (CC) e fasores em regime (CA) contra a MNA', async () => {
  const Cap = 50e-6, rser = 0.5, v0 = 3, keys = ['a', 'b', 'c'], ROS = { a: 4, b: 6, c: 5 };
  const bank = C('B', 'capacitor3ph', { a: 'xa', b: 'xb', c: 'xc', a2: 'ya', b2: 'yb', c2: 'yc' }, { role: 'series', C: Cap, rser, v0 });
  // CC: Thévenin da fonte em xk (Eth, Rth), o capacitor (carga inicial v0, de xk para yk) e RO: i(t) = (Eth − v0)/Rt·e^(−t/(Rt·C)), Rt = Rth + rser + RO; yk = RO·i
  const D = { E: { a: 10, b: -4, c: 7 }, Rs: { a: 2, b: 3, c: 1.5 }, RL: { a: 20, b: 30, c: 25 } }, f = feed(keys, D), out = loads(keys, ROS);
  const r = await run([...f.parts, ...out.parts, bank], { tStop: 3e-3, dt: 1e-5 });
  const closed = (k, t, Cx = Cap) => { const Eth = D.E[k] * D.RL[k] / (D.Rs[k] + D.RL[k]), Rth = D.Rs[k] * D.RL[k] / (D.Rs[k] + D.RL[k]), Rt = Rth + rser + ROS[k]; return ROS[k] * (Eth - v0) / Rt * Math.exp(-t / (Rt * Cx)); };
  // a exponencial da matriz é exata em CC: medido 1e-14 (absoluto, tensões de alguns volts), tolerância 1e-13
  for (const k of keys) within(worstAbs(r, 'W' + k, (t) => closed(k, t)), 1e-13, `capacitor3ph série CC ${k}`);
  for (const k of keys) assert.ok(worstAbs(r, 'W' + k, (t) => closed(k, t, 1.01 * Cap)) > 1e-4, `controle negativo CC ${k} (C + 1 %)`);
  // CA: 50 Hz, fontes desequilibradas; o ramo série é rser + 1/(jωC) por fase
  const F = 50, W = 2 * Math.PI * F, A = { Vpk: 100, f: F, amp: { a: 1, b: 0.9, c: 1.1 }, ph: { a: 0, b: -120, c: 120 }, Rs: { a: 10, b: 12, c: 8 }, RL: { a: 50, b: 40, c: 60 } }, fa = feed(keys, A);
  const ra = await run([...fa.parts, ...out.parts, bank], { tStop: 0.2, dt: 1e-5 });
  const oracle = (Cx) => { const yb = div(cx(1), add(cx(rser), div(cx(1), cx(0, W * Cx)))), v = mna({ S: fa.S, Y: [...fa.Y, ...out.Y, ...keys.map((k) => ['x' + k, 'y' + k, yb])] }); return { ...fa.read(v), ...out.read(v) }; };
  // τ ≤ 0,55 ms: em 0,2 s o transitório sumiu; medido 2e-12 da escala, tolerância 2e-11
  checkAC(ra, oracle(Cap), F, 2e-11, 'capacitor3ph série CA');
  assert.ok(gapAC(ra, oracle(1.01 * Cap), F) > 1e-4, 'controle negativo CA (C + 1 %)');
  // em série não há ligação nem neutro: o pino n não existe
  await assert.rejects(run([...f.parts, ...out.parts, { ...bank, ports: { ...bank.ports, n: '0' } }], { tStop: 1e-4, dt: 1e-5 }), /porta desconhecida 'n'/);
});

// --- switch_nc com comando vetorial ----------------------------------------------------------------------------------------
test('switch_nc com poleControl = vector (2 e 3 polos): cada polo segue o seu elemento do comando em g (NF: fechado em 0, Ron; aberto em 1, Roff), contra a MNA em CC', async () => {
  const SW = { Ron: 0.05, Roff: 2e4 }, ROS = { a: 4, b: 6, c: 5 }, D = { E: { a: 10, b: -4, c: 7 }, Rs: { a: 2, b: 3, c: 1.5 }, RL: { a: 20, b: 30, c: 25 } };
  const PIN = { a: ['p', 'n'], b: ['p2', 'n2'], c: ['p3', 'n3'] }, tb = 1.75e-3, sim = { tStop: 3e-3, dt: 1e-4 };
  for (const poles of ['2', '3']) {
    const keys = poles === '2' ? ['a', 'b'] : ['a', 'b', 'c'], label = `switch_nc vector ${poles} polos`, f = feed(keys, D), out = loads(keys, ROS);
    // comando do polo 1 sobe em T_ON, o do polo 2 em tb; o do polo 3 fica em 0 (fechado)
    const cmd = [C('CA', 'step', { y: 'ca' }, { t0: T_ON, before: 0, after: 1 }), C('CB', 'step', { y: 'cb' }, { t0: tb, before: 0, after: 1 }), ...(poles === '3' ? [C('CC', 'constant', { y: 'cc' }, { value: 0 })] : []),
      C('MX', 'mux', { u1: 'ca', u2: 'cb', ...(poles === '3' ? { u3: 'cc' } : {}), y: 'g' }, { n: Number(poles) })];
    const ports = Object.fromEntries(keys.flatMap((k) => [[PIN[k][0], 'x' + k], [PIN[k][1], 'y' + k]]));
    const r = await run([...f.parts, ...out.parts, ...cmd, C('S', 'switch_nc', { ...ports, g: 'g' }, { poles, poleControl: 'vector', ...SW })], sim);
    const oracle = (open, Ron = SW.Ron) => { const v = mna({ S: f.S, Y: [...f.Y, ...out.Y, ...keys.map((k) => ['x' + k, 'y' + k, G(open.includes(k) ? SW.Roff : Ron)])] }); return { ...f.read(v), ...out.read(v) }; };
    // MNA exata: medido 7,9e-15 (relativo a max(1, |esperado|)), tolerância 5e-14
    checkDC(r, oracle([]), 5e-14, label + ' todos fechados', BEFORE);
    checkDC(r, oracle(['a']), 5e-14, label + ' polo 1 aberto', [T_ON + 2e-4, tb - 1e-4]);
    checkDC(r, oracle(['a', 'b']), 5e-14, label + ' polos 1 e 2 abertos', [tb + 2e-4, Infinity]);
    // controle negativo: o comando comum (todos os polos pelo primeiro elemento) abriria todos em T_ON
    assert.ok(gapDC(r, oracle(keys), [T_ON + 2e-4, tb - 1e-4]) > 1e-2, `${label}: controle negativo (todos abertos)`);
    assert.ok(gapDC(r, oracle([], 1.01 * SW.Ron), BEFORE) > 1e-6, `${label}: controle negativo (Ron + 1 %)`);
  }
});

// --- transformer3ph: neutro do terciário aterrado e grupo vetorial ---------------------------------------------------------
// Nível ideal (relação n1:n2:n3 por unidade, sem perdas nem magnetização): vale em CC, e a MNA com transformadores ideais é exata.
test('transformer3ph com três enrolamentos e grounding3 = solid: o neutro do terciário em Y vai à terra sem o pino tn; MNA com transformadores ideais em CC; difere do neutro flutuante', async () => {
  const D = { E: { a: 10, b: -4, c: 7 }, Rs: { a: 2, b: 3, c: 1.5 }, RL: { a: 20, b: 30, c: 25 } }, keys = ['a', 'b', 'c'], f = feed(keys, D);
  const sec = loads(keys, { a: 4, b: 6, c: 5 }), RT = { a: 3, b: 5, c: 8 }, ter = loads(keys, RT, 't', 'U'), N1 = 3, n2 = 1.5, n3 = 1;
  // o pino tn fica sem ligação: com grounding3 = solid o neutro é a terra; com pin (padrão), sem ligação, é um nó flutuante
  const T = (grounding3) => C('T', 'transformer3ph', { A: 'xa', B: 'xb', C: 'xc', a: 'ya', b: 'yb', c: 'yc', t1: 'ta', t2: 'tb', t3: 'tc' },
    { windings: '3', level: 'ideal', conn1: 'Y', grounding1: 'solid', conn2: 'Y', grounding2: 'solid', conn3: 'Y', grounding3, n1: N1, n2, n3 });
  const oracle = (tn, n3x = n3) => { const v = mna({ S: f.S, Y: [...f.Y, ...sec.Y, ...ter.Y], X: keys.map((k) => [['x' + k, '0', N1], ['y' + k, '0', n2], ['t' + k, tn, n3x]]) }); return { ...f.read(v), ...sec.read(v), ...ter.read(v) }; };
  const r = await run([...f.parts, ...sec.parts, ...ter.parts, T('solid')], { tStop: 3e-4, dt: 1e-4 });
  // medido 5,8e-16 (relativo a max(1, |esperado|)), tolerância 5e-15
  checkDC(r, oracle('0'), 5e-15, 'grounding3 solid');
  // cargas desiguais no terciário: com o neutro aterrado elas não somam zero (há corrente de neutro)
  const sum = keys.reduce((s, k) => s + sig(r, 'U' + k)[0] / RT[k], 0); assert.ok(Math.abs(sum) > 1e-2, `Σ i terciário = ${sum}`);
  // controles negativos: o neutro flutuante (grounding3 = pin sem ligação) e n3 + 1 %
  assert.ok(gapDC(r, oracle('TN')) > 1e-2, 'solid ≠ neutro flutuante');
  assert.ok(gapDC(r, oracle('0', 1.01 * n3)) > 1e-5, 'controle negativo (n3 + 1 %)');
  checkDC(await run([...f.parts, ...sec.parts, ...ter.parts, T('pin')], { tStop: 3e-4, dt: 1e-4 }), oracle('TN'), 5e-15, 'grounding3 pin sem ligação (flutuante)');
});

test('transformer3ph com clock 0 a 11 (Y–Y e Δ–Δ pares, Y–Δ e Δ–Y ímpares, ideal): o secundário atrasa h·30° em sequência positiva e adianta h·30° em sequência negativa, módulo 1, √3 ou 1/√3 vezes n2/n1', async () => {
  const F = 50, Vpk = 100, n1 = 2, n2 = 1, keys = ['a', 'b', 'c'], SHIFT = { a: 0, b: -120, c: 120 };
  // Δ–Δ sem impedância série é recusado pelo motor (a corrente que circula nos triângulos fica indeterminada): ali o nível equivalente com r1 = r2 = 1 µΩ, sem magnetização nem perdas no
  // núcleo, e a carga de 10 kΩ, de modo que a queda em r fica em ~2e-11 da tensão. Em Y–Δ o neutro do primário fica aberto: com ele na terra e fontes ideais, o triângulo de enrolamentos
  // ideais é um laço de tensões impostas (a corrente de sequência zero que circula nele fica indeterminada, e o motor acusa rede singular)
  // relação de módulos das tensões de fase (à terra) com carga equilibrada em Y aterrada no secundário: Y–Y e Δ–Δ n2/n1; Y–Δ (n2/n1)/√3; Δ–Y √3·n2/n1
  const ratio = { YY: 1, DD: 1, YD: 1 / Math.sqrt(3), DY: Math.sqrt(3) };
  const pairs = [['Y', 'Y', [0, 2, 4, 6, 8, 10]], ['D', 'D', [0, 2, 4, 6, 8, 10]], ['Y', 'D', [1, 3, 5, 7, 9, 11]], ['D', 'Y', [1, 3, 5, 7, 9, 11]]];
  for (const [conn1, conn2, hours] of pairs) for (const h of hours) for (const seq of [1, -1]) {
    const label = `transformer3ph ${conn1}${conn2} clock ${h} seq ${seq > 0 ? '+' : '−'}`;
    // fontes ideais nos terminais do primário (sequência positiva: a 0°, b −120°, c +120°; negativa: b e c trocados)
    const src = keys.map((k) => C('E' + k, 'vsine', { p: 'x' + k, n: '0' }, { Vpk, f: F, phase: seq * SHIFT[k] }));
    const dd = conn1 === 'D' && conn2 === 'D', RO = dd ? 1e4 : 7, meters = keys.map((k) => C('V' + k, 'voltmeter', { p: 'x' + k, v: 'v' + k }, { grounded: 1 })), out = loads(keys, { a: RO, b: RO, c: RO });
    const T = C('T', 'transformer3ph', { A: 'xa', B: 'xb', C: 'xc', a: 'ya', b: 'yb', c: 'yc' },
      { level: dd ? 'equivalent' : 'ideal', ...(dd ? { r1: 1e-6, r2: 1e-6, lm: 0, rpar: 0 } : {}), conn1, conn2, ...(conn1 === 'Y' ? { grounding1: conn2 === 'D' ? 'open' : 'solid' } : {}), ...(conn2 === 'Y' ? { grounding2: 'solid' } : {}), clock: String(h), n1, n2 });
    const r = await run([...src, ...meters, ...out.parts, T], { tStop: 0.06, dt: 1e-4 });
    // fasores esperados: W_k = m·e^(−j·seq·h·30°)·V_k
    const m = ratio[conn1 + conn2] * n2 / n1, want = (hh) => Object.fromEntries(keys.flatMap((k) => [['V' + k, polar(Vpk, seq * SHIFT[k])], ['W' + k, polar(m * Vpk, seq * SHIFT[k] - seq * hh * 30)]]));
    // rede algébrica (transformadores ideais, fontes ideais): o ajuste de 3 períodos só arredonda, medido 1,6e-15 da escala, tolerância 1e-14; Δ–Δ: a queda em r1 e r2, medido 2,1e-11,
    // tolerância 1e-10
    checkAC(r, want(h), F, dd ? 1e-10 : 1e-14, label);
    // controle negativo: o relógio vizinho do mesmo par (60° a mais) desloca W_k de |1 − e^(j60°)|·m·Vpk = m·Vpk, ≥ 0,14 da escala (Vpk)
    assert.ok(gapAC(r, want(h + 2), F) > 0.1, `${label}: controle negativo (relógio h + 2)`);
  }
});
