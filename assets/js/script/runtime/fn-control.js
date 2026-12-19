// Function Registry do EEVL Scripts: tipo sistema (sys) e funções de controle sobre o core (models.js, analysis.js, control.js, timeresp.js, design.js, riccati.js).
// Módulo ESM puro. Formato das entradas e utilitários em fnlib.js; ver o comentário inicial de registry.js.
// A representação, as conversões e a aritmética de sistemas estão em sys.js (divergências 1 a 9 lá).
//
// Funções: tf, zpk, ss, tfdata, zpkdata, ssdata, series, parallel, feedback, minreal, pole, zero, dcgain,
// damp, evalfr, freqresp, bode, nyquist, nichols, pzmap, rlocus, margin, step, impulse, lsim, initial, stepinfo, c2d, c2dm, d2c, d2d, isstable, order,
// isct, isdt, ctrb, obsv, place, acker, lyap, dlyap, care, dare, lqr, dlqr, lqe, dlqe.
//
// Convenções gerais: vetores de saída são colunas (como o MATLAB), polinômios (num, den) são linhas;
// polos, zeros e autovalores são colunas complexas (a exibição omite a parte imaginária toda nula).
// Funções que devolvem sistemas declaram retKind 'sys' (o cabeçalho de registry.js deve listá-lo).
//
// Divergências em relação ao MATLAB (numeração própria deste módulo; as do tipo estão em sys.js):
//  10. Respostas MIMO: step e impulse só aceitam sistemas de uma entrada (várias saídas dão y N×p);
//      MATLAB devolve arrays 3-D. bode, margin, freqresp, evalfr e zero exigem SISO. initial exige ss.
//  11. step, impulse, lsim e initial devolvem [y, t, x] com colunas; x é o estado da realização
//      (para tf e zpk, a forma companheira controlável do core, não a do MATLAB). Sem gráfico.
//  12. step(sys, Tf) usa 501 pontos em [0, Tf] (contínuo) ou t = k·Ts até Tf (discreto). O vetor
//      automático (sem segundo argumento) é o do core: 501 pontos até 5τ (contínuo) ou até 5τ_d·Ts.
//      A resposta ao impulso contínuo ignora o termo D·δ(t) (como o core). Sistemas estáticos (sem
//      estados) usam t = 0:1 (501 pontos; discreto, 11 amostras).
//  13. stepinfo devolve uma linha numérica (o runtime ainda não tem struct) na ordem
//      [RiseTime SettlingTime SettlingMin SettlingMax Overshoot Undershoot Peak PeakTime], e cada valor
//      também sai separado em [rt, st, smin, smax, os, us, pk, pkt] = stepinfo(...). Sem opções de limiares
//      (fixos em 2 % e 10 %–90 %). stepinfo(sys) usa o valor final dcgain (se finito, não nulo e o
//      sistema for estável) ou a última amostra; stepinfo(y, t[, yfinal]) aceita uma resposta já calculada.
//  14. bode(sys) sem frequências escolhe 20 pontos por década (mais 33 em torno de cada par de polos/zeros contínuos com ζ < 0,1, para a fase não errar o desenrolar) entre uma década abaixo do menor e uma
//      acima do maior módulo de polo ou zero não nulo (discreto: de π/(1000·Ts) a π/Ts); a fase sai
//      em graus, desembrulhada, e a magnitude é absoluta (não dB), como no MATLAB. O argumento de
//      frequências é um vetor em rad/s (sem a forma {wmin, wmax}). freqresp devolve a resposta
//      complexa como coluna N×1 (o MATLAB devolve 1×1×N).
//  15. margin(sys) devolve [Gm, Pm, Wcg, Wcp] com Gm absoluto (não dB) e Pm em graus; sem cruzamento,
//      Gm ou Pm = Inf e a frequência = NaN. Só a forma margin(sys), sem plotar.
//  16. damp ordena por frequência natural crescente, como o MATLAB; em tempo discreto wn e zeta vêm
//      dos polos equivalentes s = log(z)/Ts e p devolve os polos em z.
//  21. nyquist, nichols, pzmap e rlocus calculam dados (SISO): sem argumentos de saída, como instrução, DESENHAM o gráfico
//      (plotsWithoutOutput, ver registry.js e figures-auto.js; o mesmo vale para bode, step, impulse, lsim, initial e margin). O MATLAB devolve re, im, mag e phase como
//      arrays 1×1×N para SISO; como o runtime só tem 2-D, aqui saem colunas N×1 (como bode e freqresp, divergência 14), e a
//      frequência padrão é a de bode. [re, im, w] = nyquist(sys[, w]) dá a resposta em ω > 0 (o ramo em -ω é (re, -im));
//      [mag, phase, w] = nichols(sys[, w]) dá exatamente os dados de bode (módulo absoluto, fase em graus desembrulhada);
//      [p, z] = pzmap(sys) dá os polos e os zeros (colunas complexas, como pole e zero; pzmap(sys) com uma saída dá só p).
//  22. [r, k] = rlocus(sys[, k]): raízes de den + K·num (1 + K·G = 0, realimentação negativa unitária) para cada ganho. r é
//      complexa com uma linha por ramo e uma coluna por ganho (r(:, j) = polos de malha fechada com k(j), como o MATLAB) e
//      k é linha. As raízes são associadas por proximidade entre ganhos consecutivos (continuidade dos ramos; a ordem dos
//      ramos pode diferir da do MATLAB). Sem k, a grade é a do EEVL Scripts (NÃO a adaptativa do MATLAB): k = 0 e 100 ganhos
//      em escala logarítmica de kref·10^-3 a kref·10^3, com kref = ρ^(n-m)·|d0/n0| (ρ = maior módulo de polo ou zero, n e
//      m os graus de den e num, d0 e n0 os coeficientes líderes); k explícito é qualquer vetor real finito. Sistema impróprio
//      é `badArgument`, e ganho que muda o grau de den + K·num (K = -d0/n0 em sistema bipróprio) também.
//  17. Conversões compartilhadas em core/discretization.js: zoh, tustin/bilinear, prewarp, matched SISO e Euler direto.
//      Prewarp exige Wc em rad/s abaixo de Nyquist; matched inverso usa logaritmo principal.
//  18. minreal em ss é SISO e passa por tf (a realização resultante é a companheira controlável, não
//      a do MATLAB); tol padrão √ε.
//  19. isstable: contínuo Re(p) < 0 e discreto |p| < 1, com tolerância relativa 1e-9 (polo "quase" sobre
//      o limite conta como instável). order é o grau do denominador (tf), o número de polos (zpk) ou
//      o número de estados (ss), sem cancelamentos.
//  20. tfdata, zpkdata e ssdata devolvem vetores e matrizes (não células); o argumento 'v' é aceito
//      e opcional. Cada saída extra devolve Ts.
//  21. place é SISO (vários entradas dão erro do core); lyap e dlyap limitam n ≤ 12 (core).
//      lqr, dlqr, care e dare devolvem [K, S, e] / [X, L, G]: K e G ganho, S e X solução de Riccati,
//      e/L autovalores de malha fechada (coluna complexa). R = I quando omitida em care e dare.
//      lqr(sys, Q, R[, N]) e dlqr(sys, ...) também aceitam o sistema (ss, ou tf/zpk próprio).
//  23. Atraso (etapa 1, SISO; representação em sys.js, divergência 10): tf/zpk/ss aceitam pares 'InputDelay',
//      'OutputDelay', 'IODelay' (somados) depois dos demais argumentos; exp(-T*s) e pade também. Exatos com
//      atraso: evalfr, freqresp, bode, nichols, nyquist e margin (fator e^{−jωτ}; discreto z^{−d}), step,
//      impulse, lsim e stepinfo (core/timeresp.js) e c2d/d2c/d2d (ZOH modificado para atraso fracionário;
//      demais métodos exigem atraso múltiplo de Ts). Ignoram o atraso, como o MATLAB: pole, zero, pzmap, damp,
//      dcgain, isstable, order, tfdata/zpkdata/ssdata e initial (atraso só de entrada). Dão erro com atraso:
//      inversa, rlocus e as funções de projeto (ctrb, obsv, lqr...). Etapa 2: feedback e paralelo com atrasos
//      diferentes (contínuo) geram atrasos internos (sys.internal, core/delay-lft.js): frequência e dcgain exatos,
//      step/impulse/lsim/stepinfo simulados com memória do atraso, pade(sys, N) racionaliza; pole, zero, margin,
//      conversões e projeto dão erro (ver SCRIPT-RUNTIME.md).

import { fail } from './errors.js';
import { entry } from './fnlib.js';
import {
  classOf, describe, toMatrix, fromRows, makeMatrix, canon, limits,
} from './value.js';
import * as S from './sys.js';
import { eigvals } from '../../core/eigen.js';
import { roots as pRoots, polyval } from '../../core/polynomial.js';
import { zero as cZero, damp as cDamp, freqresp as cFreqresp, bode as cBode, margin as cMargin, evalfr as cEvalfr, nyquist as cNyquist, rlocus as cRlocus, tf2zpk } from '../../core/analysis.js';
import { c2dModel, d2cModel, d2dModel } from '../../core/discretization.js';
import { step as cStep, impulse as cImpulse, lsim as cLsim, initial as cInitial, stepinfo as cStepinfo } from '../../core/timeresp.js';
import { ctrb as cCtrb, obsv as cObsv, place as cPlace, acker as cAcker, lyap as cLyap, dlyap as cDlyap } from '../../core/design.js';
import { care as cCare, dare as cDare, lqr as cLqr, dlqr as cDlqr, lqe as cLqe, dlqe as cDlqe } from '../../core/riccati.js';
import { logspace } from '../../core/numeric.js';
import { mmul, madd, mscale, msolve, eye } from '../../core/matrix.js';
import { pade as cPade } from '../../core/control.js';
import * as LFT from '../../core/delay-lft.js';

// ---- atrasos internos (etapa 2): resposta em frequência e no tempo pelo LFT (core/delay-lft.js) ------

/** [re[], im[]] de H(jω) exata para um sistema com atrasos internos. */
function internalFR(s, w, name) {
  const re = [], im = [];
  S.guard(name, () => w.forEach((wk) => { const v = LFT.evaluate(s.internal, { re: 0, im: wk }); re.push(v.re); im.push(v.im); }));
  return [re, im];
}

/** Fase em graus desembrulhada ao longo de w (a grade precisa ser densa o bastante perto de cada salto). */
function unwrapDeg(re, im) {
  const out = [];
  let prev = null;
  for (let k = 0; k < re.length; k++) {
    let ph = Math.atan2(im[k], re[k]) * R2D;
    if (prev !== null) ph -= 360 * Math.round((ph - prev) / 360);
    out.push(ph);
    prev = ph;
  }
  return out;
}

/** Grade padrão: autovalores de A do LFT e 1/τ de cada atraso; 50 pontos por década para acompanhar a fase dos atrasos. */
function internalOmega(s) {
  const L = s.internal;
  const m = [...(L.A.length ? eigvals(L.A) : []), ...L.tau.map((t) => [1 / t, 0])].map(mag).filter((x) => x > 0 && Number.isFinite(x));
  const lo = 10 ** (Math.floor(Math.log10(Math.min(...m))) - 1);
  const hi = 10 ** (Math.ceil(Math.log10(Math.max(...m))) + 1);
  const a = Math.log10(lo), b = Math.log10(hi);
  return logspace(a, b, Math.max(2, Math.round((b - a) * 50) + 1));
}

/** Instantes padrão: os do degrau da aproximação de Padé de ordem 3 (mesma heurística de step), passo uniforme. */
function internalTime(s, name) {
  const P = S.guard(name, () => LFT.pade(s.internal, 3));
  const r = S.guard(name, () => cStep({ A: P.A, B: P.B, C: P.C, D: P.D }));
  return r.t;
}

export const ENTRIES = [];

/** Argumentos de exemplo para o teste de fumaça do registro (tests/script-runtime-registry.test.mjs), por nome. */
export const SAMPLES = {};

// ---- conversão de argumentos --------------------------------------------------------------------

const bad = (name, detail) => fail('badArgument', { name, detail });

function needSys(v, name, which = '') {
  if (!S.isSys(v)) fail('sysExpected', { name, which });
  return v;
}

/** Matriz real (double/lógico) → {r, c, rows}. */
function realMat(v, name, what) {
  const c = classOf(v);
  if (c !== 'double' && c !== 'logical') return bad(name, `${what} deve ser uma matriz numérica real (recebido ${describe(v)}).`);
  const m = toMatrix(v);
  if (m.im) return bad(name, `${what} deve ser real.`);
  const rows = [];
  for (let i = 0; i < m.rows; i++) {
    const r = [];
    for (let j = 0; j < m.cols; j++) r.push(m.re[j * m.rows + i]);
    rows.push(r);
  }
  return { r: m.rows, c: m.cols, rows };
}

/** Vetor real (linha, coluna ou escalar; [] vira []). */
function realVec(v, name, what) {
  const m = realMat(v, name, what);
  if (m.r * m.c === 0) return [];
  if (m.r !== 1 && m.c !== 1) return bad(name, `${what} deve ser um vetor.`);
  return m.r === 1 ? m.rows[0] : m.rows.map((r) => r[0]);
}

function realScalar(v, name, what) {
  const a = realVec(v, name, what);
  if (a.length !== 1) return bad(name, `${what} deve ser um escalar real.`);
  return a[0];
}

/** Vetor de pares [re, im] a partir de número ou matriz (complexa ou não). */
function pairsVec(v, name, what) {
  const c = classOf(v);
  if (c !== 'double' && c !== 'logical') return bad(name, `${what} deve ser numérico.`);
  const m = toMatrix(v);
  if (m.rows * m.cols !== 0 && m.rows !== 1 && m.cols !== 1) return bad(name, `${what} deve ser um vetor.`);
  const n = m.rows * m.cols;
  return Array.from({ length: n }, (_, k) => [m.re[k], m.im ? m.im[k] : 0]);
}

/** Pares 'InputDelay'/'OutputDelay'/'IODelay', valor no fim dos argumentos (a partir de start). [posicionais, atraso | null]. */
const DELAY_KEYS = ['inputdelay', 'outputdelay', 'iodelay'];
function delayArgs(args, name, start = 1) {
  const i0 = args.findIndex((a, k) => k >= start && typeof a === 'string' && DELAY_KEYS.includes(a.toLowerCase()));
  if (i0 < 0) return [args, null];
  let d = 0;
  for (let i = i0; i < args.length; i += 2) {
    const key = args[i];
    if (typeof key !== 'string') bad(name, 'o nome de uma opção deve ser um texto.');
    if (!DELAY_KEYS.includes(key.toLowerCase())) bad(name, `opção '${key}' desconhecida (use ${"'InputDelay', 'OutputDelay' ou 'IODelay'"}).`);
    if (i + 1 >= args.length) bad(name, 'as opções devem ser pares nome-valor.');
    d += realScalar(args[i + 1], name, key);
  }
  return [args.slice(0, i0), d];
}
const applyDelay = (sys, d, name) => (d === null ? sys : S.withDelay(sys, d, name));

const col = (arr) => S.vectorToValue(arr, true);
const row = (arr) => S.vectorToValue(arr, false);
const mat = (rows, r, c) => S.rowsToValue(rows, r, c);
const dims = (M) => [M.length, M.length ? M[0].length : 0];
const matOf = (rows) => { const [r, c] = dims(rows); return mat(rows, r, c); };

// ---- construtores -------------------------------------------------------------------------------

function tfFn(argsIn) {
  const name = 'tf';
  const [args, d] = delayArgs(argsIn, name);
  return [applyDelay(tfBase(args)[0], d, name)];
}

function tfBase(args) {
  const name = 'tf';
  const a = args[0];
  if (args.length === 1) {
    if (S.isSys(a)) return [S.asKind(a, 'tf', name)];
    if (typeof a === 'string') {
      if (a === 's') return [S.makeTF([1, 0], [1], 0, name)];
      if (a === 'z') return fail('sysNeedsTs', { name });
      return bad(name, "o texto deve ser 's' ou 'z'.");
    }
    return [S.makeTF([realScalar(a, name, 'o ganho')], [1], 0, name)];
  }
  if (typeof a === 'string') {
    if (args.length !== 2 || a !== 'z') return bad(name, "use tf('s'), tf('z', Ts) ou tf(num, den[, Ts]).");
    const Ts = realScalar(args[1], name, 'Ts');
    if (!(Ts > 0)) return bad(name, 'Ts deve ser positivo.');
    return [S.makeTF([1, 0], [1], Ts, name)];
  }
  const Ts = args.length > 2 ? realScalar(args[2], name, 'Ts') : 0;
  return [S.makeTF(realVec(a, name, 'num'), realVec(args[1], name, 'den'), Ts, name)];
}

function zpkFn(argsIn) {
  const name = 'zpk';
  const [args, d] = delayArgs(argsIn, name);
  return [applyDelay(zpkBase(args)[0], d, name)];
}

function zpkBase(args) {
  const name = 'zpk';
  const a = args[0];
  if (args.length === 1) {
    if (S.isSys(a)) return [S.asKind(a, 'zpk', name)];
    if (typeof a === 'string') {
      if (a === 's') return [S.makeZPK([[0, 0]], [], 1, 0, name)];
      if (a === 'z') return fail('sysNeedsTs', { name });
      return bad(name, "o texto deve ser 's' ou 'z'.");
    }
    return [S.makeZPK([], [], realScalar(a, name, 'o ganho'), 0, name)];
  }
  if (args.length === 2) {
    if (typeof a !== 'string' || a !== 'z') return bad(name, "use zpk('s'), zpk('z', Ts) ou zpk(z, p, k[, Ts]).");
    const Ts = realScalar(args[1], name, 'Ts');
    if (!(Ts > 0)) return bad(name, 'Ts deve ser positivo.');
    return [S.makeZPK([[0, 0]], [], 1, Ts, name)];
  }
  const Ts = args.length > 3 ? realScalar(args[3], name, 'Ts') : 0;
  return [S.makeZPK(pairsVec(a, name, 'z'), pairsVec(args[1], name, 'p'), realScalar(args[2], name, 'k'), Ts, name)];
}

function ssFn(argsIn, name = 'ss') {
  const [args, d] = delayArgs(argsIn, name);
  return [applyDelay(ssBase(args, name)[0], d, name)];
}

function ssBase(args, name) {
  const a = args[0];
  if (args.length === 1) {
    if (S.isSys(a)) return [S.asKind(a, 'ss', name)];
    const D = realMat(a, name, 'D');
    return [S.makeSS([], [], [], D.rows, 0, name)];
  }
  if (args.length < 4) return bad(name, 'use ss(sys), ss(D) ou ss(A, B, C, D[, Ts]).');
  const A = realMat(a, name, 'A');
  const B = realMat(args[1], name, 'B');
  const C = realMat(args[2], name, 'C');
  let D = realMat(args[3], name, 'D');
  const Ts = args.length > 4 ? realScalar(args[4], name, 'Ts') : 0;
  if (A.r * A.c === 0) {
    if (B.r * B.c || C.r * C.c) return bad(name, 'sem estados (A vazia): B e C devem ser vazias.');
    return [S.makeSS([], [], [], D.rows, Ts, name)];
  }
  const p = C.r;
  const m = B.c;
  if (D.r * D.c === 0 || (D.r === 1 && D.c === 1 && D.rows[0][0] === 0 && (p !== 1 || m !== 1))) {
    D = { rows: Array.from({ length: p }, () => new Array(m).fill(0)) };
  }
  return [S.makeSS(A.rows, B.rows, C.rows, D.rows, Ts, name)];
}

ENTRIES.push(
  entry({
    name: 'tf', fn: tfFn, minIn: 1, maxIn: 9, retKind: 'sys', onComplex: 'n/a',
    doc: "Função de transferência: tf(num, den[, Ts]), tf('s'), tf('z', Ts) ou tf(sys), com 'InputDelay', T opcional (s; discreto: amostras). Impróprias são aceitas; só SISO.",
    example: 'G = tf(10, [1 2 10])',
  }),
  entry({
    name: 'zpk', fn: zpkFn, minIn: 1, maxIn: 10, retKind: 'sys', onComplex: 'n/a',
    doc: "Zeros, polos e ganho: zpk(z, p, k[, Ts]), zpk('s'), zpk('z', Ts) ou zpk(sys). Raízes complexas em pares conjugados.",
    example: 'G = zpk(-1, [-2 -3], 5)',
  }),
  entry({
    name: 'ss', fn: (a) => ssFn(a), minIn: 1, maxIn: 11, retKind: 'sys', onComplex: 'n/a',
    doc: 'Espaço de estados: ss(A, B, C, D[, Ts]), ss(D) (ganho estático) ou ss(sys). Aceita MIMO.',
    example: 'G = ss([0 1; -2 -3], [0; 1], [1 0], 0)',
  }),
);

// ---- dados --------------------------------------------------------------------------------------

function optionalV(args, i, name) {
  if (args.length > i && !(typeof args[i] === 'string' && args[i] === 'v')) bad(name, "o segundo argumento, se existir, deve ser 'v'.");
}

ENTRIES.push(
  entry({
    name: 'tfdata', fn: (a) => { optionalV(a, 1, 'tfdata'); const s = needSys(a[0], 'tfdata'); const t = S.tfCore(s, 'tfdata'); return [row(t.num), row(t.den), s.Ts]; },
    minIn: 1, maxIn: 2, maxOut: 3, onComplex: 'n/a',
    doc: "[num, den, Ts] = tfdata(sys, 'v'): coeficientes (linhas, ordem decrescente) e período de amostragem.", example: "[num, den] = tfdata(G, 'v')",
  }),
  entry({
    name: 'zpkdata', fn: (a) => { optionalV(a, 1, 'zpkdata'); const s = needSys(a[0], 'zpkdata'); const z = S.zpkCore(s, 'zpkdata'); return [S.pairsToValue(z.z), S.pairsToValue(z.p), z.k, s.Ts]; },
    minIn: 1, maxIn: 2, maxOut: 4, retClass: 'alwaysComplex', onComplex: 'n/a',
    outputs: [null, { retClass: 'alwaysComplex', onComplex: 'n/a' }], // z e p complexos; k e Ts reais
    doc: "[z, p, k, Ts] = zpkdata(sys, 'v'): zeros e polos (colunas complexas), ganho e período de amostragem.", example: "[z, p, k] = zpkdata(G, 'v')",
  }),
  entry({
    name: 'ssdata', fn: (a) => {
      const s = needSys(a[0], 'ssdata');
      const c = S.ssCore(s, 'ssdata');
      const n = c.A.length;
      const p = c.D.length;
      const m = p ? c.D[0].length : 0;
      return [mat(c.A, n, n), mat(c.B, n, m), mat(c.C, p, n), mat(c.D, p, m), s.Ts];
    },
    minIn: 1, maxIn: 1, maxOut: 5, onComplex: 'n/a',
    doc: '[A, B, C, D, Ts] = ssdata(sys): matrizes do espaço de estados (converte tf e zpk próprios).', example: '[A, B, C, D] = ssdata(G)',
  }),
);

// ---- interconexão -------------------------------------------------------------------------------

function feedbackFn(args) {
  if (!S.isSys(args[0]) && !S.isSys(args[1])) fail('sysExpected', { name: 'feedback', which: '' });
  let sign = -1;
  if (args.length > 2) {
    sign = realScalar(args[2], 'feedback', 'sign');
    if (sign !== 1 && sign !== -1) bad('feedback', 'sign deve ser -1 (negativa) ou +1 (positiva).');
  }
  return [S.feedbackSys(args[0], args[1], sign)];
}

ENTRIES.push(
  entry({
    name: 'series', fn: (a) => [S.sysOp('mtimes', needSys(a[1], 'series', 'sys2'), needSys(a[0], 'series', 'sys1'))],
    minIn: 2, maxIn: 2, retKind: 'sys', onComplex: 'n/a',
    doc: 'Ligação em série: series(sys1, sys2) é sys2*sys1 (a saída de sys1 alimenta sys2).', example: 'T = series(G, C)',
  }),
  entry({
    name: 'parallel', fn: (a) => [S.sysOp('plus', needSys(a[0], 'parallel', 'sys1'), needSys(a[1], 'parallel', 'sys2'))],
    minIn: 2, maxIn: 2, retKind: 'sys', onComplex: 'n/a',
    doc: 'Ligação em paralelo: parallel(sys1, sys2) é sys1+sys2.', example: 'T = parallel(G, H)',
  }),
  entry({
    name: 'feedback', fn: feedbackFn, minIn: 2, maxIn: 3, retKind: 'sys', onComplex: 'n/a',
    doc: 'Realimentação: feedback(G, H[, sign]); sign = -1 (padrão, negativa) ou +1. H pode ser um ganho.', example: 'T = feedback(C*G, 1)',
  }),
  entry({
    name: 'minreal', fn: (a) => [S.minrealSys(needSys(a[0], 'minreal'), a.length > 1 ? realScalar(a[1], 'minreal', 'tol') : undefined)],
    minIn: 1, maxIn: 2, retKind: 'sys', onComplex: 'n/a',
    doc: 'Cancela polos e zeros coincidentes (tolerância relativa √ε por padrão). SISO.', example: 'Gm = minreal((s+1)/((s+1)*(s+2)))',
  }),
);

// ---- polos, zeros e propriedades ----------------------------------------------------------------

function polePairs(s) {
  S.noInternal(s, 'pole');   // os polos de um sistema com atraso interno são infinitos (quase-polinômio)
  if (s.kind === 'ss') return s.core.A.length ? eigvals(s.core.A) : [];
  if (s.kind === 'zpk') return s.core.p.map((z) => [z[0], z[1]]);
  return pRoots(s.core.den);
}

function zeroPairs(s) {
  S.needSISO(s, 'zero');
  if (s.kind === 'zpk') return s.core.z.map((z) => [z[0], z[1]]);
  const t = S.tfCore(s, 'zero');
  return pRoots(t.num);
}

const mag = (z) => Math.hypot(z[0], z[1]);

function stableTol(s) {
  const tol = 1e-9;
  return polePairs(s).every((p) => (s.Ts > 0 ? mag(p) < 1 - tol : p[0] < -tol * (1 + mag(p))));
}

function dampFn(a) {
  const s = needSys(a[0], 'damp');
  const poles = polePairs(s);
  let wn;
  let zeta;
  if (poles.length === 0) {
    wn = [];
    zeta = [];
  } else {
    const d = S.guard('damp', () => cDamp(s.kind === 'ss' ? { A: s.core.A, B: s.core.B, C: s.core.C, D: s.core.D, dt: s.Ts || undefined } : s.core));
    wn = d.wn;
    zeta = d.zeta;
  }
  const idx = poles.map((_, i) => i).sort((i, j) => (wn[i] - wn[j]) || (i - j));
  return [col(idx.map((i) => wn[i])), col(idx.map((i) => zeta[i])), S.pairsToValue(idx.map((i) => poles[i]))];
}

function dcgainFn(a) {
  const s = needSys(a[0], 'dcgain');
  if (s.internal) return [S.guard('dcgain', () => LFT.dcgain(s.internal))];
  if (!S.isSISO(s) && s.kind === 'ss') {
    const { A, B, C, D } = s.core;
    const n = A.length;
    const p = D.length;
    const m = D[0].length;
    if (n === 0) return [mat(D, p, m)];
    const M = s.Ts > 0 ? madd(eye(n), A, -1) : mscale(A, -1);   // I - A  ou  -A
    let X;
    try { X = msolve(M, B); } catch (e) { return fail('singularMatrix'); }
    return [mat(madd(D, mmul(C, X)), p, m)];
  }
  const t = S.tfCore(s, 'dcgain');
  const x = s.Ts > 0 ? 1 : 0;
  const nv = polyval(t.num, x);
  const dv = polyval(t.den, x);
  const scale = t.den.reduce((acc, v) => acc + Math.abs(v), 0);
  if (Math.abs(dv) <= 1e-12 * Math.max(1, scale)) return [nv === 0 ? NaN : nv > 0 ? Infinity : -Infinity];
  return [nv / dv];
}

ENTRIES.push(
  entry({
    name: 'pole', fn: (a) => [S.pairsToValue(polePairs(needSys(a[0], 'pole')))], retClass: 'alwaysComplex', onComplex: 'n/a',
    doc: 'Polos do sistema (coluna complexa): raízes de den (tf), p (zpk) ou autovalores de A (ss).', example: 'p = pole(G)',
  }),
  entry({
    name: 'zero', fn: (a) => [S.pairsToValue(zeroPairs(needSys(a[0], 'zero')))], retClass: 'alwaysComplex', onComplex: 'n/a',
    doc: 'Zeros do sistema SISO (coluna complexa; vazia sem zeros).', example: 'z = zero(G)',
  }),
  entry({
    name: 'damp', fn: dampFn, maxOut: 3, retClass: 'alwaysReal', onComplex: 'n/a',
    outputs: [null, null, { retClass: 'alwaysComplex', onComplex: 'n/a' }], // wn e zeta reais; p complexo
    doc: '[wn, zeta, p] = damp(sys): frequência natural (rad/s), amortecimento e polos, em ordem crescente de wn.', example: '[wn, zeta, p] = damp(G)',
  }),
  entry({
    name: 'dcgain', fn: dcgainFn, onComplex: 'n/a',
    doc: 'Ganho em regime: G(0) (contínuo) ou G(1) (discreto); Inf com integrador. ss MIMO dá a matriz de ganhos.', example: 'k = dcgain(G)',
  }),
  entry({
    name: 'isstable', fn: (a) => [stableTol(needSys(a[0], 'isstable'))], retKind: 'logical', onComplex: 'n/a',
    doc: 'Verdadeiro se todos os polos estão no semiplano esquerdo (contínuo) ou dentro do círculo unitário (discreto).', example: 'isstable(G)',
  }),
  entry({
    name: 'order', fn: (a) => {
      const s = needSys(a[0], 'order');
      return [s.internal ? s.internal.A.length : s.kind === 'ss' ? s.core.A.length : s.kind === 'zpk' ? s.core.p.length : s.core.den.length - 1];
    },
    onComplex: 'n/a', doc: 'Ordem do sistema: grau do denominador (tf), número de polos (zpk) ou de estados (ss).', example: 'order(G)',
  }),
  entry({
    name: 'isct', fn: (a) => [needSys(a[0], 'isct').Ts === 0], retKind: 'logical', onComplex: 'n/a',
    doc: 'Verdadeiro se o sistema é de tempo contínuo.', example: 'isct(G)',
  }),
  entry({
    name: 'isdt', fn: (a) => [needSys(a[0], 'isdt').Ts > 0], retKind: 'logical', onComplex: 'n/a',
    doc: 'Verdadeiro se o sistema é de tempo discreto.', example: 'isdt(G)',
  }),
);

// ---- resposta em frequência ---------------------------------------------------------------------

const R2D = 180 / Math.PI;
/** Multiplica pares [re, im] por e^{−jωτ} (atraso em segundos; discreto: z^{−d} em z = e^{jωTs}). */
function delayRotate(s, w, re, im) {
  const tau = S.delaySeconds(s);
  if (!(tau > 0)) return [re, im];
  const r = [], i = [];
  w.forEach((wk, k) => { const c = Math.cos(wk * tau), sn = Math.sin(wk * tau); r.push(re[k] * c + im[k] * sn); i.push(im[k] * c - re[k] * sn); });
  return [r, i];
}

function defaultOmega(s) {
  const t = S.tfCore(s, 'bode');
  let lo;
  let hi;
  if (s.Ts > 0) {
    hi = Math.PI / s.Ts;
    lo = hi * 1e-3;
  } else {
    const tau = S.delaySeconds(s);
    const m = [...pRoots(t.num), ...pRoots(t.den), ...(tau > 0 ? [[1 / tau, 0]] : [])].map(mag).filter((x) => x > 0 && Number.isFinite(x));
    const mn = m.length ? Math.min(...m) : 1;
    const mx = m.length ? Math.max(...m) : 1;
    lo = 10 ** (Math.floor(Math.log10(mn)) - 1);
    hi = 10 ** (Math.ceil(Math.log10(mx)) + 1);
  }
  const a = Math.log10(lo);
  const b = Math.log10(hi);
  const grid = logspace(a, b, Math.max(2, Math.round((b - a) * 20) + 1));
  return s.Ts > 0 ? grid : refineResonances(t, grid, lo, hi);
}

/**
 * Pontos extras da grade automática em torno de polos e zeros contínuos pouco amortecidos (ζ < 0,1): a fase muda cerca de 180° numa
 * faixa de ~2·ζ·ωn, mais estreita que o passo de 20 pontos por década, e sem amostras ali o desenrolar da fase (unwrap) erra por 360°
 * (o MATLAB também refina a grade automática nas ressonâncias). 33 pontos em ωn·(1 + ζ·j/2), j = -16..16; sistemas bem amortecidos
 * mantêm a grade de 20 pontos por década (divergência 14).
 */
function refineResonances(t, grid, lo, hi) {
  const extra = [];
  for (const r of [...pRoots(t.num), ...pRoots(t.den)]) {
    const wn = mag(r);
    if (!(r[1] > 0) || !(wn > 0) || !Number.isFinite(wn)) continue;
    const z = Math.abs(r[0]) / wn;
    if (z >= 0.1) continue;
    for (let j = -16; j <= 16; j++) { const w = wn * (1 + (z * j) / 2); if (w >= lo && w <= hi) extra.push(w); }
  }
  if (!extra.length) return grid;
  const all = [...grid, ...extra].sort((p, q) => p - q);
  return all.filter((v, i) => i === 0 || v > all[i - 1] * (1 + 1e-12));
}

function freqVec(s, v, name) {
  const w = v === undefined ? (s.internal ? internalOmega(s) : defaultOmega(s)) : realVec(v, name, 'w');
  if (w.length === 0) bad(name, 'w não pode ser vazio.');
  return w;
}

/** Grade de ganhos padrão do rlocus (ver divergência 22): 0 e 100 pontos logarítmicos em torno de kref. */
function defaultGains(t) {
  const trim = (c) => { let i = 0; while (i < c.length - 1 && c[i] === 0) i++; return c.slice(i); };
  const n = trim(t.num);
  const d = trim(t.den);
  if (n.every((x) => x === 0)) return [0, 1];
  const rho = Math.max(0, ...[...pRoots(n), ...pRoots(d)].map(mag).filter(Number.isFinite));
  const r = rho > 0 ? rho : 1;
  const kref = (r ** Math.max(0, d.length - n.length)) * Math.abs(d[0] / n[0]);
  const lo = Math.log10(kref) - 3;
  return [0, ...logspace(lo, lo + 6, 100)];
}

function rlocusFn(args) {
  const s = S.noDelay(needSys(args[0], 'rlocus'), 'rlocus');
  S.needSISO(s, 'rlocus');
  const t = S.tfCore(s, 'rlocus');
  const ks = args.length > 1 ? realVec(args[1], 'rlocus', 'k') : defaultGains(t);
  if (ks.length === 0) bad('rlocus', 'k não pode ser vazio.');
  if (ks.some((x) => !Number.isFinite(x))) bad('rlocus', 'k não pode conter NaN nem Inf.');
  const r = S.guard('rlocus', () => cRlocus(t, ks));
  const nr = r.roots[0].length;
  const bad1 = r.roots.findIndex((c) => c.length !== nr);
  if (bad1 >= 0) bad('rlocus', `o grau de den + K·num muda com K = ${ks[bad1]} (coeficiente líder nulo); evite esse ganho.`);
  const nk = ks.length;
  if (nr * nk > limits.maxElements) fail('matrixTooLarge', { n: nr * nk, mb: Math.round((nr * nk * 8) / 1e6), limit: limits.maxElements });
  const re = new Float64Array(nr * nk);
  const im = new Float64Array(nr * nk);
  r.roots.forEach((roots, j) => roots.forEach((z, i) => { re[j * nr + i] = z[0]; im[j * nr + i] = z[1]; }));
  return [canon(makeMatrix(nr, nk, re, im)), canon(makeMatrix(1, nk, Float64Array.from(ks)))];
}

ENTRIES.push(
  entry({
    name: 'evalfr', fn: (a) => {
      const s = needSys(a[0], 'evalfr');
      S.needSISO(s, 'evalfr');
      const [pt] = pairsVec(a[1], 'evalfr', 's');
      if (!pt || pairsVec(a[1], 'evalfr', 's').length !== 1) bad('evalfr', 's deve ser um escalar.');
      if (s.internal) {
        const v = S.guard('evalfr', () => LFT.evaluate(s.internal, { re: pt[0], im: pt[1] }));
        return [toMatrix(a[1]).im !== null ? S.pairsToValue([[v.re, v.im]]) : v.re];
      }
      const t = S.tfCore(s, 'evalfr');
      let r = S.guard('evalfr', () => cEvalfr(t, pt));
      if (S.delayOf(s) > 0) {   // e^{−sτ} (contínuo) ou z^{−d} (discreto) no ponto dado
        const [a, b] = pt;
        let fr, fi;
        if (s.Ts > 0) { const d = S.delayOf(s), m = Math.hypot(a, b) ** -d, ang = -d * Math.atan2(b, a); fr = m * Math.cos(ang); fi = m * Math.sin(ang); }
        else { const tau = S.delayOf(s), m = Math.exp(-a * tau); fr = m * Math.cos(b * tau); fi = -m * Math.sin(b * tau); }
        r = [r[0] * fr - r[1] * fi, r[0] * fi + r[1] * fr];
      }
      const cx = toMatrix(a[1]).im !== null;
      return [cx ? S.pairsToValue([r]) : r[0]];
    },
    minIn: 2, maxIn: 2, retClass: 'realToReal', onComplex: 'sameAsInput',
    doc: 'Valor de G no ponto s (ou z, em discreto): evalfr(G, 1j). Real em real, complexo em complexo.', example: 'evalfr(G, 2)',
  }),
  entry({
    name: 'freqresp', fn: (a) => {
      const s = needSys(a[0], 'freqresp');
      S.needSISO(s, 'freqresp');
      const w = freqVec(s, a[1], 'freqresp');
      if (s.internal) { const [re, im] = internalFR(s, w, 'freqresp'); return [S.pairsToValue(re.map((x, i) => [x, im[i]]))]; }
      const r = S.guard('freqresp', () => cFreqresp(S.tfCore(s, 'freqresp'), w));
      const [re, im] = delayRotate(s, w, r.re, r.im);
      return [S.pairsToValue(re.map((x, i) => [x, im[i]]))];
    },
    minIn: 2, maxIn: 2, retClass: 'alwaysComplex', onComplex: 'n/a',
    doc: 'Resposta em frequência H(jω) (ou H(e^{jωTs})) em um vetor de frequências rad/s; coluna complexa.', example: 'H = freqresp(G, [1 10 100])',
  }),
  entry({
    name: 'bode', plotsWithoutOutput: '[mag, phase, w] = bode(G)', fn: (a) => {
      const s = needSys(a[0], 'bode');
      S.needSISO(s, 'bode');
      const w = freqVec(s, a[1], 'bode');
      if (s.internal) { const [re, im] = internalFR(s, w, 'bode'); return [col(re.map((x, i) => Math.hypot(x, im[i]))), col(unwrapDeg(re, im)), col(w)]; }
      const r = S.guard('bode', () => cBode(S.tfCore(s, 'bode'), w, { deg: true }));
      const tau = S.delaySeconds(s);   // fase do atraso somada analiticamente (sem desembrulhar)
      return [col(r.mag), col(tau > 0 ? r.phase.map((ph, k) => ph - w[k] * tau * R2D) : r.phase), col(w)];
    },
    minIn: 1, maxIn: 2, maxOut: 3, onComplex: 'n/a',
    doc: '[mag, fase, w] = bode(sys[, w]): módulo absoluto, fase em graus (desembrulhada) e frequências rad/s. Sem gráfico.', example: '[mag, fase, w] = bode(G)',
  }),
  entry({
    name: 'nyquist', fn: (a) => {
      const s = needSys(a[0], 'nyquist');
      S.needSISO(s, 'nyquist');
      const w = freqVec(s, a[1], 'nyquist');
      if (s.internal) { const [re, im] = internalFR(s, w, 'nyquist'); return [col(re), col(im), col(w)]; }
      const r = S.guard('nyquist', () => cNyquist(S.tfCore(s, 'nyquist'), w));
      const [re, im] = delayRotate(s, r.w, r.re, r.im);
      return [col(re), col(im), col(r.w)];
    },
    minIn: 1, maxIn: 2, maxOut: 3, onComplex: 'n/a', plotsWithoutOutput: '[re, im, w] = nyquist(G)',
    doc: '[re, im, w] = nyquist(sys[, w]): parte real e imaginária de G(jω) (ou G(e^{jωTs})) em ω > 0, em colunas, e as frequências rad/s. Sem gráfico (sem saídas dá erro até a fase 7).',
    example: '[re, im, w] = nyquist(G)',
  }),
  entry({
    name: 'nichols', fn: (a) => {
      const s = needSys(a[0], 'nichols');
      S.needSISO(s, 'nichols');
      const w = freqVec(s, a[1], 'nichols');
      if (s.internal) { const [re, im] = internalFR(s, w, 'nichols'); return [col(re.map((x, i) => Math.hypot(x, im[i]))), col(unwrapDeg(re, im)), col(w)]; }
      const r = S.guard('nichols', () => cBode(S.tfCore(s, 'nichols'), w, { deg: true }));
      const tau = S.delaySeconds(s);
      return [col(r.mag), col(tau > 0 ? r.phase.map((ph, k) => ph - w[k] * tau * R2D) : r.phase), col(w)];
    },
    minIn: 1, maxIn: 2, maxOut: 3, onComplex: 'n/a', plotsWithoutOutput: '[mag, phase, w] = nichols(G)',
    doc: '[mag, fase, w] = nichols(sys[, w]): módulo absoluto, fase em graus (desembrulhada) e frequências rad/s, como bode. Sem gráfico (sem saídas dá erro até a fase 7).',
    example: '[mag, fase, w] = nichols(G)',
  }),
  entry({
    name: 'pzmap', fn: (a) => {
      const s = needSys(a[0], 'pzmap');
      S.needSISO(s, 'pzmap');
      return [S.pairsToValue(polePairs(s)), S.pairsToValue(zeroPairs(s))];
    },
    minIn: 1, maxIn: 1, maxOut: 2, retClass: 'alwaysComplex', onComplex: 'n/a',
    outputs: [null, { retClass: 'alwaysComplex', onComplex: 'n/a' }], plotsWithoutOutput: '[p, z] = pzmap(G)',
    doc: '[p, z] = pzmap(sys): polos e zeros de um sistema SISO (colunas complexas, como pole e zero). Sem gráfico (sem saídas dá erro até a fase 7).',
    example: '[p, z] = pzmap(G)',
  }),
  entry({
    name: 'rlocus', fn: rlocusFn, minIn: 1, maxIn: 2, maxOut: 2, retClass: 'alwaysComplex', onComplex: 'n/a',
    outputs: [null, { retClass: 'alwaysReal', onComplex: 'n/a' }], plotsWithoutOutput: '[r, k] = rlocus(G)',
    doc: '[r, k] = rlocus(sys[, k]): lugar das raízes de 1 + K·G = 0; r(:, j) são os polos de malha fechada com o ganho k(j) (r complexa, um ramo por linha) e k é linha. Sem gráfico (sem saídas dá erro até a fase 7).',
    example: '[r, k] = rlocus(G, 0:0.5:10)',
  }),
  entry({
    name: 'margin', plotsWithoutOutput: '[Gm, Pm, Wcg, Wcp] = margin(L)', fn: (a) => {
      const s = needSys(a[0], 'margin');
      S.needSISO(s, 'margin');
      const d = S.delayOf(s);
      const m = S.guard('margin', () => cMargin(d > 0 ? { ...S.tfCore(s, 'margin'), inputDelay: d } : S.tfCore(s, 'margin')));
      return [m.gm, m.pm, m.wcg, m.wcp];
    },
    minIn: 1, maxIn: 1, maxOut: 4, onComplex: 'n/a',
    doc: '[Gm, Pm, Wcg, Wcp] = margin(L): margem de ganho (absoluta), de fase (graus) e as frequências de cruzamento (rad/s).', example: '[Gm, Pm, Wcg, Wcp] = margin(L)',
  }),
);

// ---- resposta temporal --------------------------------------------------------------------------

function staticTime(s, t) {
  if (t !== undefined) return t;
  if (s.Ts > 0) return Array.from({ length: 11 }, (_, k) => k * s.Ts);
  return Array.from({ length: 501 }, (_, k) => k / 500);
}

function timeArg(s, v, name) {
  if (v === undefined) return undefined;
  const w = realVec(v, name, 't');
  if (w.length === 1) {
    const Tf = w[0];
    if (!(Tf > 0)) return bad(name, 'Tfinal deve ser positivo.');
    if (s.Ts > 0) {
      const K = Math.floor(Tf / s.Ts + 1e-9);
      if (K < 1) return bad(name, 'Tfinal menor que o período de amostragem.');
      // O número de amostras vem do valor de Tfinal: confere o limite antes de alocar (Array.from lançaria RangeError).
      if (!(K + 1 <= limits.maxElements)) fail('matrixTooLarge', { n: K + 1, mb: Math.round(((K + 1) * 8) / 1e6), limit: limits.maxElements });
      return Array.from({ length: K + 1 }, (_, k) => k * s.Ts);
    }
    return Array.from({ length: 501 }, (_, k) => (Tf * k) / 500);
  }
  return w;
}

function out3(r, p, n) {
  const N = r.t.length;
  const yRows = p === 1 ? r.y.map((v) => [v]) : r.y;
  return [mat(yRows, N, p), col(r.t), mat(r.x || r.t.map(() => []), N, n)];
}

/** Núcleo de step/impulse/lsim/initial: roda o core, ou o caso estático (sem estados). */
function simulate(name, s, kind, t, extra) {
  if (s.internal) return simulateInternal(name, s, kind, t, extra);
  const c0 = S.ssCore(s, name);
  // Atraso de entrada (divergência 23): o core simula u(t − τ); initial não depende dele.
  const d = kind === 'initial' ? 0 : S.delayOf(s);
  const c = d > 0 ? { ...c0, inputDelay: d } : c0;
  const n = c.A.length;
  const p = c.D.length;
  if (n === 0 && d > 0) return simulate(name, staticAsState(s, name), kind, t, extra);
  if (n === 0) {
    if (kind === 'initial') bad(name, 'o sistema não tem estados.');
    const tv = staticTime(s, t);
    if (kind === 'lsim' && extra.uRows.length !== tv.length) {
      return bad(name, `u deve ter uma linha por instante de t (u tem ${extra.uRows.length}, t tem ${tv.length}).`);
    }
    const y = tv.map((_, k) => {
      if (kind === 'step') return c.D.map((r) => r[0]);
      if (kind === 'impulse') return c.D.map((r) => (s.Ts > 0 && k === 0 ? r[0] : 0));
      return c.D.map((r) => r.reduce((acc, d, j) => acc + d * extra.uRows[k][j], 0));
    });
    return out3({ t: tv, y: p === 1 ? y.map((r) => r[0]) : y }, p, 0);
  }
  const r = S.guard(name, () => {
    if (kind === 'step') return cStep(c, t);
    if (kind === 'impulse') return cImpulse(c, t);
    if (kind === 'initial') return cInitial(c, extra.x0, t);
    return cLsim(c, extra.u, t, extra.x0);
  });
  return out3(r, p, n);
}

/**
 * step/impulse/lsim de sistema com atrasos internos (core delay-lft.simulate): estado inicial nulo, t uniforme
 * começando em 0. Sem a saída x (o estado inclui a história dos atrasos).
 */
function simulateInternal(name, s, kind, t, extra) {
  if (kind === 'initial') S.noInternal(s, name);
  if (extra && extra.x0 && extra.x0 !== 0) bad(name, 'x0 não é aceito em sistemas com atrasos internos.');
  const tv = t === undefined ? internalTime(s, name) : t;
  if (tv.length < 2 || tv[0] !== 0) bad(name, 't deve começar em 0 e ter ao menos dois instantes.');
  const h = tv[1] - tv[0];
  if (!tv.every((x, k) => Math.abs(x - k * h) <= 1e-9 * Math.max(1, Math.abs(x)))) bad(name, 't deve ser uniforme.');
  if (kind === 'lsim' && extra.u.length !== tv.length) bad(name, `u deve ter uma linha por instante de t (u tem ${extra.u.length}, t tem ${tv.length}).`);
  const u = kind === 'lsim' ? extra.u : tv.map(() => 1);
  const r = S.guard(name, () => LFT.simulate(s.internal, u, tv, { impulse: kind === 'impulse' }));
  return out3({ t: r.t, y: r.y }, 1, 0);
}

/** Ganho estático com atraso: realização com um estado desacoplado (A = 0, B = 0, C = 0) para o core aplicar o atraso. */
function staticAsState(s, name) {
  const c = S.ssCore(s, name);
  const m = c.D[0].length;
  return S.withDelay(S.makeSS([[0]], [new Array(m).fill(0)], c.D.map(() => [0]), c.D, s.Ts, name), S.delayOf(s), name);
}

function respFn(kind) {
  return (a) => {
    const name = kind;
    const s = needSys(a[0], name);
    if (s.nin !== 1) fail('sysSISORequired', { name });
    return simulate(name, s, kind, timeArg(s, a[1], name));
  };
}

function lsimFn(a) {
  const s = needSys(a[0], 'lsim');
  const t = realVec(a[2], 'lsim', 't');
  const U = realMat(a[1], 'lsim', 'u');
  let u;
  if (s.nin === 1) {
    u = realVec(a[1], 'lsim', 'u');
  } else {
    if (U.c !== s.nin) bad('lsim', `u deve ter ${s.nin} colunas (uma por entrada).`);
    u = U.rows;
  }
  const uRows = s.nin === 1 ? u.map((x) => [x]) : u;
  let x0 = 0;
  if (a.length > 3) {
    const v = realVec(a[3], 'lsim', 'x0');
    x0 = v.length === 1 && v[0] === 0 ? 0 : v;
  }
  return simulate('lsim', s, 'lsim', t, { u, x0, uRows });
}

function initialFn(a) {
  const s = needSys(a[0], 'initial');
  if (s.kind !== 'ss') bad('initial', 'exige um sistema ss (use ss(G) para converter).');
  const x0 = realVec(a[1], 'initial', 'x0');
  return simulate('initial', s, 'initial', timeArg(s, a[2], 'initial'), { x0 });
}

function stepinfoFn(a, nargout) {
  const name = 'stepinfo';
  let y;
  let t;
  let yfinal;
  if (S.isSys(a[0])) {
    const s = a[0];
    S.needSISO(s, name);
    if (s.internal) {
      if (a.length > 1) bad(name, 'use stepinfo(sys) ou stepinfo(y, t[, yfinal]).');
      const r = S.guard(name, () => LFT.simulate(s.internal, internalTime(s, name).map(() => 1), internalTime(s, name)));
      const dc = S.guard(name, () => LFT.dcgain(s.internal));
      const ri = S.guard(name, () => cStepinfo(r.y, r.t, Number.isFinite(dc) && dc !== 0 ? dc : undefined));
      const v = [ri.riseTime, ri.settlingTime, ri.settlingMin, ri.settlingMax, ri.overshoot, ri.undershoot, ri.peak, ri.peakTime];
      return nargout > 1 ? v : [row(v)];
    }
    const c = S.ssCore(s, name);
    if (c.A.length === 0) bad(name, 'sistema estático não tem resposta transitória.');
    const r = S.guard(name, () => cStep(S.delayOf(s) > 0 ? { ...c, inputDelay: S.delayOf(s) } : c));
    y = r.y;
    t = r.t;
    const dc = dcgainFn([s])[0];
    if (stableTol(s) && Number.isFinite(dc) && dc !== 0) yfinal = dc;
    if (a.length > 1) bad(name, 'use stepinfo(sys) ou stepinfo(y, t[, yfinal]).');
  } else {
    if (a.length < 2) bad(name, 'use stepinfo(sys) ou stepinfo(y, t[, yfinal]).');
    y = realVec(a[0], name, 'y');
    t = realVec(a[1], name, 't');
    if (a.length > 2) yfinal = realScalar(a[2], name, 'yfinal');
  }
  const r = S.guard(name, () => cStepinfo(y, t, yfinal));
  const vals = [r.riseTime, r.settlingTime, r.settlingMin, r.settlingMax, r.overshoot, r.undershoot, r.peak, r.peakTime];
  return nargout > 1 ? vals : [row(vals)];
}

ENTRIES.push(
  entry({
    name: 'step', plotsWithoutOutput: '[y, t] = step(G)', fn: respFn('step'), minIn: 1, maxIn: 2, maxOut: 3, onComplex: 'n/a',
    doc: '[y, t, x] = step(sys[, t | Tfinal]): resposta ao degrau unitário (colunas), sem gráfico. Uma entrada.', example: '[y, t] = step(G)',
  }),
  entry({
    name: 'impulse', plotsWithoutOutput: '[y, t] = impulse(G)', fn: respFn('impulse'), minIn: 1, maxIn: 2, maxOut: 3, onComplex: 'n/a',
    doc: '[y, t, x] = impulse(sys[, t | Tfinal]): resposta ao impulso unitário (colunas), sem gráfico. Uma entrada.', example: '[y, t] = impulse(G)',
  }),
  entry({
    name: 'lsim', plotsWithoutOutput: '[y, t] = lsim(G, u, t)', fn: lsimFn, minIn: 3, maxIn: 4, maxOut: 3, onComplex: 'n/a',
    doc: '[y, t, x] = lsim(sys, u, t[, x0]): simulação com entrada arbitrária (t uniforme; entrada mantida entre amostras).', example: '[y, t] = lsim(G, u, t)',
  }),
  entry({
    name: 'initial', plotsWithoutOutput: '[y, t] = initial(Gss, x0)', fn: initialFn, minIn: 2, maxIn: 3, maxOut: 3, onComplex: 'n/a',
    doc: '[y, t, x] = initial(sys, x0[, t]): resposta livre à condição inicial x0 (sistema ss).', example: '[y, t] = initial(ss(G), [1; 0])',
  }),
  entry({
    name: 'stepinfo', fn: stepinfoFn, minIn: 1, maxIn: 3, maxOut: 8, onComplex: 'n/a',
    doc: 'Métricas do degrau, linha [RiseTime SettlingTime SettlingMin SettlingMax Overshoot Undershoot Peak PeakTime]; stepinfo(sys) ou stepinfo(y, t).', example: '[rt, st, ~, ~, os] = stepinfo(G)',
  }),
);

// ---- atraso: aproximação de Padé ----------------------------------------------------------------

/**
 * pade(T, N): [num, den] da aproximação de Padé de ordem N de e^{−sT} (core control.pade).
 * pade(sys, N): troca o atraso contínuo de sys pela aproximação (mesma forma; sem atraso, devolve sys).
 */
function padeFn(a, nargout) {
  const name = 'pade';
  const N = realScalar(a[1], name, 'N');
  if (!(Number.isInteger(N) && N >= 1 && N <= 20)) bad(name, 'N deve ser um inteiro entre 1 e 20.');
  if (S.isSys(a[0])) {
    const s = a[0];
    if (s.Ts > 0) fail('sysNotContinuous', { name });
    if (s.internal) { const P = S.guard(name, () => LFT.pade(s.internal, N)); return [S.makeSS(P.A, P.B, P.C, P.D, 0, name)]; }
    const tau = S.delayOf(s);
    if (!(tau > 0)) return [s];
    const p = S.guard(name, () => cPade(tau, N));
    const P = S.makeTF(p.num, p.den, 0, name);
    return [S.sysOp('mtimes', S.withDelay(s, 0, name), S.asKind(P, s.kind, name))];
  }
  const T = realScalar(a[0], name, 'T');
  if (!(T >= 0)) bad(name, 'T deve ser finito e não negativo.');
  const p = S.guard(name, () => cPade(T, N));
  return nargout > 1 ? [row(p.num), row(p.den)] : [row(p.num)];
}

ENTRIES.push(
  entry({
    name: 'pade', fn: padeFn, minIn: 2, maxIn: 2, maxOut: 2, onComplex: 'n/a',
    doc: '[num, den] = pade(T, N): aproximação de Padé de ordem N de e^(-sT); pade(sys, N) troca o atraso contínuo de sys pela aproximação.',
    example: 'Gp = pade(tf(1, [1 1], \'InputDelay\', 0.5), 4)',
  }),
);

// ---- discretização ------------------------------------------------------------------------------

function conversionArgs(method, frequency, T, name) {
  const m = method === undefined ? 'zoh' : method;
  if (!['zoh', 'tustin', 'bilinear', 'prewarp', 'matched', 'euler', 'impulse'].includes(m)) {
    bad(name, "método não suportado; use 'zoh', 'tustin', 'bilinear', 'prewarp', 'matched', 'euler' ou 'impulse'.");
  }
  if (!Number.isFinite(T)) bad(name, 'Ts deve ser finito.');
  if (!(T > 0)) bad(name, 'Ts deve ser positivo.');
  let w;
  if (m === 'prewarp') {
    if (frequency === undefined) bad(name, 'prewarp exige a frequência adicional Wc em rad/s.');
    w = realScalar(frequency, name, 'Wc');
    if (!(Number.isFinite(w) && w > 0 && w < Math.PI / T)) bad(name, 'Wc deve ser finito e satisfazer 0 < Wc < pi/Ts.');
  } else if (frequency !== undefined) bad(name, 'a frequência adicional só é aceita com prewarp.');
  return [m, w];
}

function convertedModel(s, r, T, name) {
  let out;
  if (s.kind === 'ss') out = S.makeSS(r.A, r.B, r.C, r.D, T, name);
  else {
    const d = S.makeTF(r.num, r.den, T, name);
    out = s.kind === 'tf' ? d : S.asKind(d, 'zpk', name);
  }
  return r.inputDelay > 0 ? S.withDelay(out, r.inputDelay, name) : out;
}

function modelCore(s, method, name) {
  if (method === 'matched') S.needSISO(s, name);
  // Preserva sysImproper no contrato do EEVL Scripts antes de chamar o core. O atraso vai como inputDelay.
  S.noInternal(s, name);
  const d = S.delayOf(s);
  if (s.kind === 'ss') return d > 0 ? { ...s.core, inputDelay: d } : s.core;
  const t = S.tfCore(s, name);
  if (t.num.length > t.den.length) fail('sysImproper', { name });
  return d > 0 ? { ...t, inputDelay: d } : t;
}

function c2dFn(a, name = 'c2d') {
  const s = needSys(a[0], name);
  if (s.Ts > 0) fail('sysNotContinuous', { name });
  const T = realScalar(a[1], name, 'Ts');
  const [m, w] = conversionArgs(a[2], a[3], T, name);
  const c = modelCore(s, m, name);
  if (m === 'impulse') {
    const direct = s.kind === 'ss' ? c.D.some(row => row.some(v => v !== 0)) : c.num.length === c.den.length && c.num[0] !== 0;
    if (direct) bad(name, 'Impulse exige sistema estritamente próprio (D = 0).');
  }
  const r = S.guard(name, () => c2dModel(c, T, m, w));
  return [convertedModel(s, r, T, name)];
}

/** Adaptador de coeficientes ou matrizes; toda a discretização continua em c2d. */
function c2dmFn(a, nargout) {
  const name = 'c2dm';
  const stateSpace = a.length >= 5 && typeof a[3] !== 'string';
  if (!stateSpace && a.length > 5) fail('tooManyInputs', { name, max: 5 });
  if (!stateSpace && nargout > 2) fail('tooManyOutputs', { name, max: 2 });
  const s = stateSpace ? ssFn(a.slice(0, 4), name)[0]
    : S.makeTF(realVec(a[0], name, 'num'), realVec(a[1], name, 'den'), 0, name);
  const k = stateSpace ? 4 : 2;
  const d = c2dFn([s, a[k], a[k + 1], a[k + 2]], name)[0];
  return stateSpace ? [matOf(d.core.A), matOf(d.core.B), matOf(d.core.C), matOf(d.core.D)]
    : [row(d.core.num), row(d.core.den)];
}

function d2cFn(a) {
  const name = 'd2c';
  const s = needSys(a[0], name);
  if (!(s.Ts > 0)) fail('sysNotDiscrete', { name });
  const [m, w] = conversionArgs(a[1], a[2], s.Ts, name);
  if (m === 'impulse') bad(name, 'Impulse só é suportado na conversão contínua para discreta.');
  const c = modelCore(s, m, name);
  const r = S.guard(name, () => d2cModel(c, m, w));
  return [convertedModel(s, r, 0, name)];
}

function d2dFn(a) {
  const name = 'd2d';
  const s = needSys(a[0], name);
  if (!(s.Ts > 0)) fail('sysNotDiscrete', { name });
  const T = realScalar(a[1], name, 'Ts');
  const [m, w] = conversionArgs(a[2], a[3], T, name);
  conversionArgs(m, w, s.Ts, name);
  if (m === 'impulse') bad(name, 'Impulse só é suportado na conversão contínua para discreta.');
  const c = modelCore(s, m, name);
  const r = S.guard(name, () => d2dModel(c, T, m, w));
  return [convertedModel(s, r, T, name)];
}

ENTRIES.push(
  entry({
    name: 'c2dm', fn: c2dmFn, minIn: 3, maxIn: 7, maxOut: 4, onComplex: 'n/a',
    doc: "[numd, dend] = c2dm(num, den, Ts[, método[, Wc]]) ou [Ad, Bd, Cd, Dd] = c2dm(A, B, C, D, Ts[, método[, Wc]]): mesmo cálculo de c2d, com saída em coeficientes (linhas) ou matrizes. Métodos 'zoh' (padrão), 'tustin', 'bilinear' (alias de Tustin), 'prewarp' (exige Wc em rad/s), 'matched' (SISO), 'euler' (direto, didático) e 'impulse' (sistema estritamente próprio). Ts positivo finito; sem sistemas impróprios.",
    example: "[num_z, den_z] = c2dm(10, [1 30], 0.01, 'tustin')",
  }),
  entry({
    name: 'c2d', fn: (a) => c2dFn(a), minIn: 2, maxIn: 4, retKind: 'sys', onComplex: 'n/a',
    doc: "c2d(sys, Ts[, método[, Wc]]): discretiza preservando TF/SS/ZPK. Métodos 'zoh' (padrão), 'tustin', 'bilinear' (alias de Tustin), 'prewarp' (exige Wc em rad/s), 'matched' (SISO), 'euler' (direto, didático) e 'impulse' (sistema estritamente próprio).", example: "Gd = c2d(G, 0.1, 'tustin')",
  }),
  entry({
    name: 'd2c', fn: d2cFn, minIn: 1, maxIn: 3, retKind: 'sys', onComplex: 'n/a',
    doc: "d2c(sys[, método[, Wc]]): converte discreto para contínuo. Métodos 'zoh' (padrão), 'tustin', 'bilinear' (alias de Tustin), 'prewarp' (exige Wc em rad/s), 'matched' (SISO, logaritmo principal) e 'euler' (inversa do Euler direto).", example: 'G = d2c(Gd)',
  }),
  entry({
    name: 'd2d', fn: d2dFn, minIn: 2, maxIn: 4, retKind: 'sys', onComplex: 'n/a',
    doc: "d2d(sys, Ts[, método[, Wc]]): muda o período de amostragem via d2c e c2d com o mesmo método. Métodos 'zoh' (padrão), 'tustin', 'bilinear' (alias de Tustin), 'prewarp' (Wc abaixo de Nyquist nos dois períodos), 'matched' (SISO) e 'euler' (didático).", example: "Gd2 = d2d(Gd, 0.05, 'tustin')",
  }),
);

// ---- projeto ------------------------------------------------------------------------------------

const mt = (v, name, what) => realMat(v, name, what).rows;

function ctrbObsv(fnName, core) {
  return (a) => {
    if (S.isSys(a[0])) {
      const c = S.ssCore(S.noDelay(a[0], fnName), fnName);
      if (c.A.length === 0) bad(fnName, 'o sistema não tem estados.');
      const r = S.guard(fnName, () => (fnName === 'ctrb' ? core(c.A, c.B) : core(c.A, c.C)));
      return [matOf(r)];
    }
    if (a.length < 2) bad(fnName, `use ${fnName}(A, ${fnName === 'ctrb' ? 'B' : 'C'}) ou ${fnName}(sys).`);
    const r = S.guard(fnName, () => core(mt(a[0], fnName, 'A'), mt(a[1], fnName, fnName === 'ctrb' ? 'B' : 'C')));
    return [matOf(r)];
  };
}

function placeFn(core, name) {
  return (a) => {
    const p = pairsVec(a[2], name, 'p');
    return [matOf(S.guard(name, () => core(mt(a[0], name, 'A'), mt(a[1], name, 'B'), p)))];
  };
}

const eigCol = (E) => S.pairsToValue(E);

/** care/dare: [X, L, G]. R = I se omitida. */
function areFn(core, name) {
  return (a) => {
    const A = mt(a[0], name, 'A');
    const B = mt(a[1], name, 'B');
    const Q = mt(a[2], name, 'Q');
    const R = a.length > 3 ? mt(a[3], name, 'R') : undefined;
    const r = S.guard(name, () => core(A, B, Q, R));
    return [matOf(r.X), eigCol(r.E), matOf(r.K)];
  };
}

/** lqr/dlqr: numérico (A, B, Q, R[, N]) ou sistema (sys, Q, R[, N]). Saídas [K, S, e]. */
function lqFn(name, continuous) {
  return (a) => {
    let A; let B; let rest;
    if (S.isSys(a[0])) {
      const s = S.noDelay(a[0], name);
      const c = S.ssCore(s, name);
      if (c.A.length === 0) bad(name, 'o sistema não tem estados.');
      if (continuous && s.Ts > 0) fail('sysNotContinuous', { name });
      if (!continuous && !(s.Ts > 0)) fail('sysNotDiscrete', { name });
      A = c.A; B = c.B; rest = a.slice(1);
    } else {
      A = mt(a[0], name, 'A'); B = mt(a[1], name, 'B'); rest = a.slice(2);
    }
    if (rest.length < 2) bad(name, 'faltam Q e R.');
    const Q = mt(rest[0], name, 'Q');
    const R = mt(rest[1], name, 'R');
    const N = rest.length > 2 ? mt(rest[2], name, 'N') : undefined;
    const r = S.guard(name, () => (continuous ? cLqr(A, B, Q, R, N) : cDlqr(A, B, Q, R, N)));
    return [matOf(r.K), matOf(r.S), eigCol(r.E)];
  };
}

function estFn(core, name) {
  return (a) => {
    const [A, G, C, QN, RN] = a.map((v, i) => mt(v, name, ['A', 'G', 'C', 'QN', 'RN'][i]));
    const r = S.guard(name, () => core(A, G, C, QN, RN));
    return [matOf(r.L), matOf(r.P), eigCol(r.E)];
  };
}

ENTRIES.push(
  entry({
    name: 'ctrb', fn: ctrbObsv('ctrb', cCtrb), minIn: 1, maxIn: 2, onComplex: 'n/a',
    doc: 'Matriz de controlabilidade [B AB ... A^(n-1)B]: ctrb(A, B) ou ctrb(sys).', example: 'Co = ctrb(A, B)',
  }),
  entry({
    name: 'obsv', fn: ctrbObsv('obsv', cObsv), minIn: 1, maxIn: 2, onComplex: 'n/a',
    doc: 'Matriz de observabilidade [C; CA; ...; CA^(n-1)]: obsv(A, C) ou obsv(sys).', example: 'Ob = obsv(A, C)',
  }),
  entry({
    name: 'place', fn: placeFn(cPlace, 'place'), minIn: 3, maxIn: 3, onComplex: 'n/a',
    doc: 'Alocação de polos (SISO): K = place(A, B, p), com A - B*K de polos p (conjugados em pares).', example: 'K = place(A, B, [-2 -3])',
  }),
  entry({
    name: 'acker', fn: placeFn(cAcker, 'acker'), minIn: 3, maxIn: 3, onComplex: 'n/a',
    doc: 'Alocação de polos por Ackermann (SISO): K = acker(A, B, p).', example: 'K = acker(A, B, [-2 -3])',
  }),
  entry({
    name: 'lyap', fn: (a) => [matOf(S.guard('lyap', () => cLyap(mt(a[0], 'lyap', 'A'), mt(a[1], 'lyap', 'Q'))))], minIn: 2, maxIn: 2, onComplex: 'n/a',
    doc: 'Equação de Lyapunov contínua: X = lyap(A, Q) resolve A*X + X*A\' + Q = 0 (n ≤ 12).', example: 'X = lyap(A, Q)',
  }),
  entry({
    name: 'dlyap', fn: (a) => [matOf(S.guard('dlyap', () => cDlyap(mt(a[0], 'dlyap', 'A'), mt(a[1], 'dlyap', 'Q'))))], minIn: 2, maxIn: 2, onComplex: 'n/a',
    doc: "Equação de Lyapunov discreta: X = dlyap(A, Q) resolve A*X*A' - X + Q = 0 (n ≤ 12).", example: 'X = dlyap(A, Q)',
  }),
  entry({
    name: 'care', fn: areFn(cCare, 'care'), minIn: 3, maxIn: 4, maxOut: 3, retClass: 'alwaysReal', onComplex: 'n/a',
    outputs: [null, { retClass: 'alwaysComplex', onComplex: 'n/a' }, null], // X e G reais; L (autovalores) complexo
    doc: '[X, L, G] = care(A, B, Q[, R]): Riccati contínua; L = autovalores de A - B*G (complexos), G = R⁻¹B\'X.', example: '[X, L, G] = care(A, B, Q, R)',
  }),
  entry({
    name: 'dare', fn: areFn(cDare, 'dare'), minIn: 3, maxIn: 4, maxOut: 3, retClass: 'alwaysReal', onComplex: 'n/a',
    outputs: [null, { retClass: 'alwaysComplex', onComplex: 'n/a' }, null], // X e G reais; L (autovalores) complexo
    doc: '[X, L, G] = dare(A, B, Q[, R]): Riccati discreta; L = autovalores de A - B*G (complexos).', example: '[X, L, G] = dare(A, B, Q, R)',
  }),
  entry({
    name: 'lqr', fn: lqFn('lqr', true), minIn: 3, maxIn: 5, maxOut: 3, retClass: 'alwaysReal', onComplex: 'n/a',
    outputs: [null, null, { retClass: 'alwaysComplex', onComplex: 'n/a' }], // K e S reais; e (autovalores) complexo
    doc: '[K, S, e] = lqr(A, B, Q, R[, N]) ou lqr(sys, Q, R[, N]): regulador LQ contínuo, u = -K*x; e = autovalores de A - B*K.', example: '[K, S, e] = lqr(A, B, Q, R)',
  }),
  entry({
    name: 'dlqr', fn: lqFn('dlqr', false), minIn: 3, maxIn: 5, maxOut: 3, retClass: 'alwaysReal', onComplex: 'n/a',
    outputs: [null, null, { retClass: 'alwaysComplex', onComplex: 'n/a' }], // K e S reais; e (autovalores) complexo
    doc: '[K, S, e] = dlqr(A, B, Q, R[, N]) ou dlqr(sys, Q, R[, N]): regulador LQ discreto.', example: '[K, S, e] = dlqr(A, B, Q, R)',
  }),
  entry({
    name: 'lqe', fn: estFn(cLqe, 'lqe'), minIn: 5, maxIn: 5, maxOut: 3, retClass: 'alwaysReal', onComplex: 'n/a',
    outputs: [null, null, { retClass: 'alwaysComplex', onComplex: 'n/a' }], // L e P reais; E (autovalores) complexo
    doc: '[L, P, E] = lqe(A, G, C, QN, RN): estimador de Kalman contínuo.', example: '[L, P, E] = lqe(A, G, C, QN, RN)',
  }),
  entry({
    name: 'dlqe', fn: estFn(cDlqe, 'dlqe'), minIn: 5, maxIn: 5, maxOut: 3, retClass: 'alwaysReal', onComplex: 'n/a',
    outputs: [null, null, { retClass: 'alwaysComplex', onComplex: 'n/a' }], // L e P reais; E (autovalores) complexo
    doc: '[L, P, E] = dlqe(A, G, C, QN, RN): estimador de Kalman discreto (previsor).', example: '[L, P, E] = dlqe(A, G, C, QN, RN)',
  }),
);

// ---- amostras para o teste de fumaça ------------------------------------------------------------

{
  const R = fromRows;
  const G = S.makeTF([1], [1, 1, 0]);
  const Gss = S.makeSS([[0, 1], [-2, -3]], [[0], [1]], [[1, 0]], [[0]]);
  const Gd = S.makeTF([0.1], [1, -0.9], 0.1);
  const A = R([[0, 1], [-2, -3]]);
  const B = R([[0], [1]]);
  const C = R([[1, 0]]);
  const I2 = R([[1, 0], [0, 1]]);
  const Ad = R([[0.5, 0.1], [0, 0.4]]);
  Object.assign(SAMPLES, {
    tf: [R([[1]]), R([[1, 1]])], zpk: [-1, -2, 3], ss: [A, B, C, 0],
    tfdata: [G], zpkdata: [G], ssdata: [Gss],
    series: [G, G], parallel: [G, G], feedback: [G, 1], minreal: [G],
    pole: [G], zero: [G], dcgain: [G], damp: [G], isstable: [G], order: [G], isct: [G], isdt: [Gd],
    evalfr: [G, 1], freqresp: [G, R([[1, 10]])], bode: [G], nyquist: [G], nichols: [G], pzmap: [G], rlocus: [G], margin: [G],
    step: [G], impulse: [G], lsim: [G, R([[1, 1, 1, 1]]), R([[0, 0.1, 0.2, 0.3]])], initial: [Gss, R([[1, 0]])],
    pade: [0.5, 3],
    stepinfo: [Gss], c2dm: [10, R([[1, 30]]), 0.01, 'tustin'], c2d: [G, 0.1], d2c: [Gd], d2d: [Gd, 0.05],
    ctrb: [A, B], obsv: [A, C], place: [A, B, R([[-2, -3]])], acker: [A, B, R([[-2, -3]])],
    lyap: [A, I2], dlyap: [Ad, I2],
    care: [A, B, I2, 1], dare: [Ad, B, I2, 1], lqr: [A, B, I2, 1], dlqr: [Ad, B, I2, 1],
    lqe: [A, I2, C, I2, 1], dlqe: [Ad, I2, C, I2, 1],
  });
}
