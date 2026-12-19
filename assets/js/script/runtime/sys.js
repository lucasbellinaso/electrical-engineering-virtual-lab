// Tipo sistema (sys) do EEVL Scripts: representação, conversões e aritmética de sistemas lineares.
// Módulo ESM puro, sem DOM. Referência: docs/SCRIPT-STUDIO.md seção 7.2; adaptadores sobre o core
// (core/models.js, core/analysis.js, core/control.js).
//
// Representação (imutável, congelada em profundidade):
//   { type: 'sys', kind: 'tf' | 'zpk' | 'ss', Ts, nin, nout, core }
//   Ts    período de amostragem: 0 = contínuo, > 0 = discreto;
//   core  o objeto do core, exatamente nas formas de models.js:
//           tf  {num, den, dt?}      (SISO, coeficientes em ordem decrescente)
//           zpk {z, p, k, dt?}       (SISO, z e p em pares [re, im])
//           ss  {A, B, C, D, dt?}    (SISO ou MIMO; D sempre matriz p×m; sem estados: A = B = C = [])
//   `dt` só existe no core quando > 0.
//   `classOf` (value.js) já devolve 'sys' para {type:'sys'}. Operações nunca alteram os argumentos.
//
// Regras de combinação (seção 7.2): a forma do resultado é a de maior prioridade entre os operandos,
// ss > zpk > tf. Um número (ou matriz real) combina com qualquer Ts e assume o dele. Dois sistemas
// com Ts diferentes são erro (sysTsMismatch).
//
// Divergências em relação ao MATLAB (Control System Toolbox) e decisões:
//  1. TF e ZPK são só SISO; ss é SISO ou MIMO. TF MIMO fica para depois.
//  2. Tempo discreto só com Ts > 0. O Ts não especificado (-1) não existe: tf('z') sem Ts é erro.
//     A variável de exibição é sempre 's' (contínuo) ou 'z' (discreto); 'p', 'q' e 'z^-1' não existem.
//  3. tf e zpk impróprios (grau do numerador > grau do denominador) são aceitos (s = tf('s') é
//     impróprio), mas não têm realização em espaço de estados: ss(G), step, c2d etc. dão sysImproper.
//  4. Nenhuma operação cancela polos e zeros sozinha (como o MATLAB em tf); use minreal.
//  5. Os campos num e den (e z, p) são vetores, não células (células estão fora da v1).
//  6. Propriedades (sysProperty) fazem a conversão de forma quando preciso: G.num funciona em
//     qualquer sistema SISO, G.A em qualquer sistema próprio. O MATLAB exige a forma certa.
//  7. Operadores elemento a elemento (.*  ./  .\  .^) com sistema são erro (use * / \ ^). O MATLAB
//     os define para sistemas; aqui a regra evita confundir com a aritmética de matrizes.
//  8. sys == sys compara forma, Ts e dados exatamente (não compara equivalência); sys == número é
//     falso, e não erro.
//  9. G^n exige n inteiro escalar; n < 0 exige sistema inversível (D inversível em ss; numerador
//     não nulo em tf/zpk). G^0 é o ganho estático 1 (ou a identidade, em ss MIMO quadrado).
// 10. Atraso (etapa 1, só SISO): campo opcional `delay` fora do core, em segundos (contínuo) ou em número
//     inteiro de amostras (discreto). InputDelay, OutputDelay e IODelay se somam num único atraso de
//     entrada (equivalentes em SISO); as propriedades OutputDelay e IODelay leem 0. Série soma atrasos;
//     paralelo exige atrasos iguais; feedback e inversa com atraso contínuo dão erro (atrasos internos ficam
//     para a etapa 2: use pade). Em tempo discreto, feedback e paralelo com atrasos diferentes incorporam o
//     atraso à parte racional (z^{−d}, exato), como o MATLAB. O core (models.js) não guarda atraso; as funções que o consideram recebem
//     `inputDelay` (ver core/timeresp.js, core/analysis.js margin e core/discretization.js).

import { fail, ScriptError } from './errors.js';
import {
  makeMatrix, canon, isMatrix, toMatrix, classOf,
} from './value.js';
import { tf as cTf, ss as cSs, zpk as cZpk, negate as cNegate } from '../../core/models.js';
import {
  tf2ss, ss2tf, series as cSeries, parallel as cParallel, feedback as cFeedback,
} from '../../core/control.js';
import { tf2zpk, zpk2tf, minreal as cMinreal } from '../../core/analysis.js';
import { ptrim } from '../../core/polynomial.js';
import * as LFT from '../../core/delay-lft.js';
import { inv as mInv, msolve } from '../../core/matrix.js';

const RANK = { tf: 1, zpk: 2, ss: 3 };
const KINDS = [null, 'tf', 'zpk', 'ss'];

export const isSys = (v) => v !== null && typeof v === 'object' && v.type === 'sys' && typeof v.kind === 'string' && v.core !== undefined;

// ---- utilidades ---------------------------------------------------------------------------------

function deepFreeze(o) {
  if (o && typeof o === 'object' && !Object.isFrozen(o)) {
    Object.freeze(o);
    for (const k of Object.keys(o)) deepFreeze(o[k]);
  }
  return o;
}

/** Executa f; erros do core (TypeError/RangeError) viram badArgument com a mensagem do core. */
export function guard(name, f) {
  try {
    return f();
  } catch (e) {
    if (e instanceof ScriptError) throw e;
    if (e instanceof TypeError || e instanceof RangeError) return fail('badArgument', { name, detail: e.message });
    throw e;
  }
}

const withDt = (obj, Ts) => (Ts > 0 ? { ...obj, dt: Ts } : obj);
const dimStr = (s) => `${s.nout}×${s.nin}`;

// ---- construção ---------------------------------------------------------------------------------

function wrap(kind, core) {
  let nin = 1;
  let nout = 1;
  if (kind === 'ss') { nout = core.D.length; nin = core.D.length ? core.D[0].length : 0; }
  return deepFreeze({ type: 'sys', kind, Ts: core.dt || 0, nin, nout, core });
}

// ---- atraso (divergência 10) --------------------------------------------------------------------

/** Atraso do sistema: segundos (contínuo) ou amostras (discreto); 0 sem atraso. */
export const delayOf = (s) => s.delay || 0;
/** Atraso em segundos (discreto: amostras·Ts). */
export const delaySeconds = (s) => (s.Ts > 0 ? delayOf(s) * s.Ts : delayOf(s));

/** Cópia de s com o atraso d (0 remove). Valida d conforme o domínio. */
export function withDelay(s, d, name = 'tf') {
  if (!(typeof d === 'number' && Number.isFinite(d) && d >= 0) || (s.Ts > 0 && !Number.isInteger(d))) {
    return fail('sysDelayInvalid', { name, discrete: s.Ts > 0 });
  }
  if (d > 0 && !isSISO(s)) fail('sysDelayNotSupported', { name, mimo: true });
  const { delay, ...rest } = s;
  return deepFreeze(d > 0 ? { ...rest, delay: d } : rest);
}

const stripDelay = (s) => (s.delay ? withDelay(s, 0) : s);

/** Discreto: incorpora o atraso de d amostras à parte racional (z^{−d}, exato), na mesma forma. */
function absorbDiscrete(s) {
  const d = delayOf(s);
  if (!(s.Ts > 0) || !d) return s;
  const zd = wrap('tf', cTf([1], [1, ...new Array(d).fill(0)], s.Ts));
  return seriesSame(stripDelay(s), asKind(zd, s.kind));
}

/** Erro padrão para funções e operações que ainda não aceitam atraso (de entrada ou interno). */
export function noDelay(s, name) {
  if (delayOf(s) > 0 || s.internal) fail('sysDelayNotSupported', { name });
  return s;
}

// ---- atrasos internos (etapa 2, SISO contínuo; core/delay-lft.js) -------------------------------
// Série, paralelo com atrasos diferentes e realimentação de sistemas contínuos com atraso produzem um sistema
// ss com o campo `internal` (LFT com os canais de atraso). core guarda só a parte racional G11 (atrasos internos
// tratados como zero não são o sistema!): por isso tfCore/zpkCore/ssCore recusam esses sistemas e cada função
// que os aceita usa `internal` explicitamente.

export const hasInternal = (s) => Boolean(s && s.internal);

/** Recusa sistema com atrasos internos (sysDelayNotSupported com internal: true). */
export function noInternal(s, name) {
  if (s.internal) fail('sysDelayNotSupported', { name, internal: true });
  return s;
}

/** LFT de um sistema SISO contínuo (com atraso de entrada, interno ou nenhum). Impróprio: sysImproper. */
export function lftOf(s, name = 'feedback') {
  if (s.internal) return s.internal;
  needSISO(s, name);
  const c = ssCore(stripDelay(s), name);
  return LFT.fromIODelay({ A: c.A, B: c.B, C: c.C.length ? c.C : [[]], D: c.D[0][0] }, delayOf(s));
}

/** Sistema a partir de um LFT: sem atrasos vira ss racional; com atrasos, ss com `internal`. */
export function fromLFT(L, name = 'feedback') {
  if (!L.tau.length) return makeSS(L.A, L.B1.map((v) => [v]), [L.C1], [[L.D11]], 0, name);
  const base = makeSS(L.A, L.B1.map((v) => [v]), [L.C1], [[L.D11]], 0, name);
  return deepFreeze({ ...base, internal: L });
}

const needsLFT = (a, b) => !(a.Ts > 0) && (a.internal || b.internal);

export const makeTF = (num, den, Ts = 0, name = 'tf') => guard(name, () => wrap('tf', cTf(num, den, Ts)));
export const makeZPK = (z, p, k, Ts = 0, name = 'zpk') => guard(name, () => wrap('zpk', cZpk(z, p, k, Ts)));

/** ss: n = 0 aceita A, B, C vazios. D: matriz p×m (linhas). */
export function makeSS(A, B, C, D, Ts = 0, name = 'ss') {
  return guard(name, () => {
    if (A.length === 0) return wrap('ss', cSs([], [], [], D, Ts));
    return wrap('ss', cSs(A, B, C, D, Ts));
  });
}

export const isSISO = (s) => s.nin === 1 && s.nout === 1;

export function needSISO(s, name) {
  if (!isSISO(s)) fail('sysSISORequired', { name });
}

export function isStatic(s) {
  const c = s.core;
  if (s.kind === 'tf') return c.num.length === 1 && c.den.length === 1;
  if (s.kind === 'zpk') return c.z.length === 0 && c.p.length === 0;
  return c.A.length === 0;
}

// ---- conversões de forma (a partir do core) -----------------------------------------------------

/** Núcleo TF {num, den, dt?} de um sistema SISO (qualquer forma). */
export function tfCore(s, name = 'tf') {
  needSISO(s, name);
  noInternal(s, name);
  const c = s.core;
  if (s.kind === 'tf') return c;
  if (s.kind === 'zpk') return withDt(guard(name, () => zpk2tf(c.z, c.p, c.k)), s.Ts);
  if (c.A.length === 0) return withDt({ num: ptrim([c.D[0][0]]), den: [1] }, s.Ts);
  return withDt(guard(name, () => ss2tf(c.A, c.B, c.C, c.D[0][0])), s.Ts);
}

/** Núcleo ZPK {z, p, k, dt?} de um sistema SISO. */
export function zpkCore(s, name = 'zpk') {
  needSISO(s, name);
  noInternal(s, name);
  if (s.kind === 'zpk') return s.core;
  const t = tfCore(s, name);
  return withDt(guard(name, () => tf2zpk(t.num, t.den)), s.Ts);
}

/** Núcleo SS {A, B, C, D, dt?}; tf e zpk impróprios dão sysImproper. */
export function ssCore(s, name = 'ss') {
  noInternal(s, name);
  if (s.kind === 'ss') return s.core;
  const t = tfCore(s, name);
  if (t.num.length > t.den.length) fail('sysImproper', { name });
  if (t.den.length === 1) return withDt({ A: [], B: [], C: [], D: [[t.num[0] / t.den[0]]] }, s.Ts);
  const r = guard(name, () => tf2ss(t.num, t.den));
  return withDt({ A: r.A, B: r.B, C: r.C, D: [[r.D]] }, s.Ts);
}

/** Converte um sistema para a forma pedida ('tf' | 'zpk' | 'ss'). */
export function asKind(s, kind, name = kind) {
  if (s.kind === kind) return s;
  const d = delayOf(s);
  let r;
  if (kind === 'tf') r = guard(name, () => wrap('tf', cTf(tfCore(s, name).num, tfCore(s, name).den, s.Ts)));
  else if (kind === 'zpk') {
    const z = zpkCore(s, name);
    r = guard(name, () => wrap('zpk', cZpk(z.z, z.p, z.k, s.Ts)));
  } else {
    const c = ssCore(s, name);
    r = makeSS(c.A, c.B, c.C, c.D, s.Ts, name);
  }
  return d ? withDelay(r, d, name) : r;
}

// ---- ganhos (números e matrizes reais) -----------------------------------------------------------

function realRows(m) {
  const rows = [];
  for (let i = 0; i < m.rows; i++) {
    const r = [];
    for (let j = 0; j < m.cols; j++) r.push(m.re[j * m.rows + i]);
    rows.push(r);
  }
  return rows;
}

/** Operando de operador: sistema ou ganho real {rows, r, c}. */
function operand(v, sym) {
  if (isSys(v)) return { sys: v };
  const c = classOf(v);
  if (c === 'double' || c === 'logical') {
    const m = toMatrix(v);
    if (m.im) return fail('sysComplexGain', { op: sym });
    return { gain: { rows: realRows(m), r: m.rows, c: m.cols } };
  }
  return fail('typeError', { op: sym, type: c === 'char' ? 'um texto' : 'este valor' });
}

const isScalarGain = (g) => g.r === 1 && g.c === 1;

function gainSys(g, kind, Ts) {
  if (kind === 'tf') return guard('tf', () => wrap('tf', cTf([g.rows[0][0]], [1], Ts)));
  if (kind === 'zpk') return guard('zpk', () => wrap('zpk', cZpk([], [], g.rows[0][0], Ts)));
  return makeSS([], [], [], g.rows, Ts);
}

// ---- álgebra de matrizes com dimensões explícitas (aceita dimensões nulas) ----------------------

const Z = (r, c) => Array.from({ length: r }, () => new Array(c).fill(0));

function mm(X, Y, r, k, c) {
  const out = Z(r, c);
  for (let i = 0; i < r; i++) for (let l = 0; l < k; l++) { const x = X[i][l]; for (let j = 0; j < c; j++) out[i][j] += x * Y[l][j]; }
  return out;
}

const madd = (X, Y, r, c, s = 1) => X.map((row, i) => row.map((v, j) => v + s * Y[i][j]));
const mscal = (X, s) => X.map((row) => row.map((v) => (v === 0 ? 0 : s * v)));
const ident = (n) => Array.from({ length: n }, (_, i) => Array.from({ length: n }, (__, j) => (i === j ? 1 : 0)));

/** Monta uma matriz por blocos; blocks[i][j] pode ser null (zeros). rd/cd: linhas/colunas de cada bloco. */
function assemble(blocks, rd, cd) {
  const R = rd.reduce((a, b) => a + b, 0);
  const C = cd.reduce((a, b) => a + b, 0);
  const out = Z(R, C);
  let r0 = 0;
  blocks.forEach((row, bi) => {
    let c0 = 0;
    row.forEach((blk, bj) => {
      if (blk) for (let i = 0; i < rd[bi]; i++) for (let j = 0; j < cd[bj]; j++) out[r0 + i][c0 + j] = blk[i][j];
      c0 += cd[bj];
    });
    r0 += rd[bi];
  });
  return out;
}

function dimsSS(c) {
  const n = c.A.length;
  const p = c.D.length;
  const m = p ? c.D[0].length : 0;
  return { n, m, p };
}

function inverseMatrix(M, errCode) {
  try {
    return mInv(M);
  } catch (e) {
    if (e && e.code === 'SINGULAR_MATRIX') return fail(errCode);
    throw e;
  }
}

// ---- operações por forma ------------------------------------------------------------------------

function dimCheck(op, a, b, ok) {
  if (!ok) fail('sysDimMismatch', { op, a: dimStr(a), b: dimStr(b) });
}

function seriesSS(f, s) { // f primeiro, s depois: s*f
  const F = dimsSS(f.core);
  const S = dimsSS(s.core);
  const { A: A1, B: B1, C: C1, D: D1 } = f.core;
  const { A: A2, B: B2, C: C2, D: D2 } = s.core;
  const A = assemble([[A1, null], [mm(B2, C1, S.n, S.m, F.n), A2]], [F.n, S.n], [F.n, S.n]);
  const B = assemble([[B1], [mm(B2, D1, S.n, S.m, F.m)]], [F.n, S.n], [F.m]);
  const C = assemble([[mm(D2, C1, S.p, S.m, F.n), C2]], [S.p], [F.n, S.n]);
  const D = mm(D2, D1, S.p, S.m, F.m);
  return makeSS(A, B, C, D, f.Ts);
}

function parallelSS(a, b) {
  const X = dimsSS(a.core);
  const Y = dimsSS(b.core);
  const A = assemble([[a.core.A, null], [null, b.core.A]], [X.n, Y.n], [X.n, Y.n]);
  const B = assemble([[a.core.B], [b.core.B]], [X.n, Y.n], [X.m]);
  const C = assemble([[a.core.C, b.core.C]], [X.p], [X.n, Y.n]);
  return makeSS(A, B, C, madd(a.core.D, b.core.D, X.p, X.m), a.Ts);
}

function feedbackSS(G, H, sign) {
  const g = dimsSS(G.core);
  const h = dimsSS(H.core);
  const { A: A1, B: B1, C: C1, D: D1 } = G.core;
  const { A: A2, B: B2, C: C2, D: D2 } = H.core;
  const s = sign;
  const M = madd(ident(g.m), mm(D2, D1, h.p, h.m, g.m), g.m, g.m, -s); // I - s D2 D1
  const Eb = inverseMatrix(M, 'sysIllPosed');
  const T1 = mm(Eb, mscal(mm(D2, C1, h.p, g.p, g.n), s), g.m, g.m, g.n);
  const T2 = mm(Eb, mscal(C2, s), g.m, g.m, h.n);
  const D1T1 = mm(D1, T1, g.p, g.m, g.n);
  const D1T2 = mm(D1, T2, g.p, g.m, h.n);
  const A = assemble([
    [madd(A1, mm(B1, T1, g.n, g.m, g.n), g.n, g.n), mm(B1, T2, g.n, g.m, h.n)],
    [mm(B2, madd(C1, D1T1, g.p, g.n), h.n, g.p, g.n), madd(A2, mm(B2, D1T2, h.n, g.p, h.n), h.n, h.n)],
  ], [g.n, h.n], [g.n, h.n]);
  const B = assemble([[mm(B1, Eb, g.n, g.m, g.m)], [mm(B2, mm(D1, Eb, g.p, g.m, g.m), h.n, g.p, g.m)]], [g.n, h.n], [g.m]);
  const C = assemble([[madd(C1, D1T1, g.p, g.n), D1T2]], [g.p], [g.n, h.n]);
  return makeSS(A, B, C, mm(D1, Eb, g.p, g.m, g.m), G.Ts);
}

function inverseSS(s) {
  const { n, m, p } = dimsSS(s.core);
  if (m !== p) fail('sysNotInvertible');
  const { A, B, C, D } = s.core;
  const Di = inverseMatrix(D, 'sysNotInvertible');
  const BDi = mm(B, Di, n, m, m);
  return makeSS(madd(A, mm(BDi, C, n, m, n), n, n, -1), BDi, mscal(mm(Di, C, m, m, n), -1), Di, s.Ts);
}

// ---- operações sobre sistemas de mesma forma e mesmo Ts -----------------------------------------

function seriesSame(f, s) {
  if (f.kind === 'tf') {
    const a = f.core;
    const b = s.core;
    const r = cSeries(a.num, a.den, b.num, b.den);
    return makeTF(r.num, r.den, f.Ts);
  }
  if (f.kind === 'zpk') {
    return makeZPK(f.core.z.concat(s.core.z), f.core.p.concat(s.core.p), f.core.k * s.core.k, f.Ts);
  }
  return seriesSS(f, s);
}

/** s*f: f primeiro, s depois. Exige saídas de f = entradas de s. Atrasos se somam (SISO). */
export function seriesSys(f, s, sym = '*') {
  dimCheck(sym, s, f, s.nin === f.nout);
  if (needsLFT(f, s)) return guard(sym, () => fromLFT(LFT.series(lftOf(f, sym), lftOf(s, sym)), sym));
  const d = delayOf(f) + delayOf(s);
  const r = seriesSame(stripDelay(f), stripDelay(s));
  return d ? withDelay(r, d, sym) : r;
}

function parallelSame(a, b) {
  if (a.kind === 'tf') {
    const r = cParallel(a.core.num, a.core.den, b.core.num, b.core.den);
    return makeTF(r.num, r.den, a.Ts);
  }
  if (a.kind === 'zpk') {
    const ta = tfCore(a);
    const tb = tfCore(b);
    const r = cParallel(ta.num, ta.den, tb.num, tb.den);
    const z = tf2zpk(r.num, r.den);
    return makeZPK(z.z, z.p, z.k, a.Ts);
  }
  return parallelSS(a, b);
}

export function parallelSys(a, b, sym = '+') {
  dimCheck(sym, a, b, a.nin === b.nin && a.nout === b.nout);
  if (delayOf(a) !== delayOf(b) && a.Ts > 0) return parallelSame(absorbDiscrete(a), absorbDiscrete(b));
  const d = delayOf(a);
  if (needsLFT(a, b) || d !== delayOf(b)) return guard(sym, () => fromLFT(LFT.parallel(lftOf(a, sym), lftOf(b, sym)), sym));
  const r = parallelSame(stripDelay(a), stripDelay(b));
  return d ? withDelay(r, d, sym) : r;
}

export const negateSys = (s) => { if (s.internal) return fromLFT(LFT.negate(s.internal), '-'); const r = wrap(s.kind, cNegate(s.core)); return delayOf(s) ? withDelay(r, delayOf(s), '-') : r; };

export function invSys(s) {
  noDelay(s, 'inv');   // a inversa de um atraso não é causal
  if (s.kind === 'tf') {
    const { num, den } = s.core;
    if (num.length === 1 && num[0] === 0) fail('sysNotInvertible');
    return makeTF(den, num, s.Ts);
  }
  if (s.kind === 'zpk') {
    if (s.core.k === 0) fail('sysNotInvertible');
    return makeZPK(s.core.p, s.core.z, 1 / s.core.k, s.Ts);
  }
  return inverseSS(s);
}

/** feedback(G, H, sign): sign = -1 (padrão) realimentação negativa, +1 positiva. G e H de mesma forma e Ts. */
export function feedbackSame(G, H, sign) {
  dimCheck('feedback', G, H, G.nout === H.nin && G.nin === H.nout);
  if ((delayOf(G) || delayOf(H)) && G.Ts > 0) return feedbackSame(absorbDiscrete(G), absorbDiscrete(H), sign);
  if (delayOf(G) || delayOf(H) || G.internal || H.internal) {
    return guard('feedback', () => fromLFT(LFT.feedback(lftOf(G, 'feedback'), lftOf(H, 'feedback'), sign), 'feedback'));
  }
  if (G.kind === 'ss') return feedbackSS(G, H, sign);
  const tg = tfCore(G);
  const th = tfCore(H);
  const r = guard('feedback', () => cFeedback(tg.num, tg.den, th.num, th.den, sign));
  if (G.kind === 'tf') return makeTF(r.num, r.den, G.Ts);
  const z = tf2zpk(r.num, r.den);
  return makeZPK(z.z, z.p, z.k, G.Ts);
}

/** feedback(a, b, sign) com operandos sistema ou ganho (ao menos um sistema). */
export function feedbackSys(a, b, sign) {
  const [x, y] = pairUp(a, b, 'feedback');
  return feedbackSame(x, y, sign);
}

export function powerSys(s, n) {
  if (n === 0) {
    if (s.nin !== s.nout) fail('sysDimMismatch', { op: '^', a: dimStr(s), b: dimStr(s) });
    return gainSys({ rows: ident(s.nin), r: s.nin, c: s.nin }, s.nin === 1 ? s.kind : 'ss', s.Ts);
  }
  if (s.nin !== s.nout) fail('sysDimMismatch', { op: '^', a: dimStr(s), b: dimStr(s) });
  if (s.internal) {
    if (n < 0) invSys(s);   // erro: a inversa de um atraso não é causal
    let r = s;
    for (let i = 1; i < n; i++) r = seriesSys(r, s, '^');
    return r;
  }
  let base = n < 0 ? invSys(s) : stripDelay(s);
  let k = Math.abs(n);
  let result = null;
  while (k > 0) {
    if (k & 1) result = result ? seriesSame(result, base) : base;
    k = Math.floor(k / 2);
    if (k > 0) base = seriesSame(base, base);
  }
  return delayOf(s) ? withDelay(result, delayOf(s) * n, '^') : result;
}

/** minreal: cancela polos e zeros em tf/zpk e, em ss SISO, passa por tf e volta (realização mínima). */
export function minrealSys(s, tol) {
  needSISO(s, 'minreal');
  noInternal(s, 'minreal');
  const t = tfCore(s, 'minreal');
  const r = guard('minreal', () => (tol === undefined ? cMinreal(t) : cMinreal(t, tol)));
  let out;
  if (s.kind === 'tf') out = makeTF(r.num, r.den, s.Ts, 'minreal');
  else if (s.kind === 'zpk') {
    const z = guard('minreal', () => tf2zpk(r.num, r.den));
    out = makeZPK(z.z, z.p, z.k, s.Ts, 'minreal');
  } else out = asKind(makeTF(r.num, r.den, s.Ts, 'minreal'), 'ss', 'minreal');
  return delayOf(s) ? withDelay(out, delayOf(s), 'minreal') : out;
}

// ---- operadores ---------------------------------------------------------------------------------

const SYMBOL = {
  plus: '+', minus: '-', times: '.*', rdivide: './', ldivide: '.\\', power: '.^', mtimes: '*', mrdivide: '/',
  mldivide: '\\', mpower: '^', uminus: '-', uplus: '+', eq: '==', ne: '~=',
};

/** Prepara dois operandos (ao menos um sistema): mesma forma, mesmo Ts. */
function pairUp(a, b, sym) {
  const A = operand(a, sym);
  const B = operand(b, sym);
  if (A.sys && B.sys && A.sys.Ts !== B.sys.Ts) fail('sysTsMismatch', { a: A.sys.Ts, b: B.sys.Ts });
  const Ts = (A.sys || B.sys).Ts;
  let rank = Math.max(A.sys ? RANK[A.sys.kind] : 1, B.sys ? RANK[B.sys.kind] : 1);
  if ((A.gain && !isScalarGain(A.gain)) || (B.gain && !isScalarGain(B.gain))) rank = 3;
  const kind = KINDS[rank];
  const mk = (X) => (X.sys ? asKind(X.sys, kind, sym) : gainSys(X.gain, kind, Ts));
  return [mk(A), mk(B)];
}

/** Despacho dos operadores do runtime quando um operando é sys. */
export function sysOp(op, a, b) {
  const sym = SYMBOL[op] || op;
  switch (op) {
    case 'uplus': return a;
    case 'uminus': return negateSys(a);
    case 'plus': { const [x, y] = pairUp(a, b, sym); return parallelSys(x, y, sym); }
    case 'minus': { const [x, y] = pairUp(a, b, sym); return parallelSys(x, negateSys(y), sym); }
    case 'mtimes': { const [x, y] = pairUp(a, b, sym); return seriesSys(y, x, sym); }
    case 'mrdivide': { const [x, y] = pairUp(a, b, sym); return seriesSys(invSys(y), x, sym); }
    case 'mldivide': { const [x, y] = pairUp(a, b, sym); return seriesSys(y, invSys(x), sym); }
    case 'mpower': {
      if (!isSys(a)) return fail('sysOpUndefined', { op: sym, hint: 'a base da potência deve ser o sistema (G^n)' });
      const c = classOf(b);
      const m = c === 'double' || c === 'logical' ? toMatrix(b) : null;
      if (!m || m.im || m.rows * m.cols !== 1 || !Number.isInteger(m.re[0])) return fail('sysPowerExponent');
      return powerSys(a, m.re[0]);
    }
    case 'eq': case 'ne': {
      const same = isSys(a) && isSys(b) && a.kind === b.kind && a.Ts === b.Ts && delayOf(a) === delayOf(b) && JSON.stringify(a.core) === JSON.stringify(b.core)
        && JSON.stringify(a.internal || null) === JSON.stringify(b.internal || null);
      return op === 'eq' ? same : !same;
    }
    case 'times': case 'rdivide': case 'ldivide': case 'power':
      return fail('sysOpUndefined', { op: sym, hint: `use '${{ times: '*', rdivide: '/', ldivide: '\\', power: '^' }[op]}' para sistemas` });
    default:
      return fail('sysOpUndefined', { op: sym, hint: '' });
  }
}

// ---- propriedades (G.num, G.A, ...) -------------------------------------------------------------

export const PROPERTIES = ['num', 'den', 'z', 'p', 'k', 'A', 'B', 'C', 'D', 'Ts', 'nin', 'nout', 'InputDelay', 'OutputDelay', 'IODelay', 'InternalDelay'];

export function rowsToValue(rows, r, c) {
  const m = makeMatrix(r, c);
  for (let i = 0; i < r; i++) for (let j = 0; j < c; j++) m.re[j * r + i] = rows[i][j];
  return canon(m);
}

export function vectorToValue(arr, col = false) {
  return canon(makeMatrix(col ? arr.length : 1, col ? 1 : arr.length, Float64Array.from(arr)));
}

/** Coluna complexa a partir de pares [re, im] (0×1 se vazio). */
export function pairsToValue(pairs) {
  const n = pairs.length;
  const m = makeMatrix(n, 1, Float64Array.from(pairs, (z) => z[0]), Float64Array.from(pairs, (z) => z[1]));
  return canon(m);
}

/** Valor da propriedade `name` de um sistema (só leitura). Desconhecida: sysNoProperty. */
export function sysProperty(s, name) {
  switch (name) {
    case 'Ts': return s.Ts;
    case 'nin': return s.nin;
    case 'nout': return s.nout;
    case 'InputDelay': return delayOf(s);
    case 'InternalDelay': return vectorToValue(s.internal ? s.internal.tau : [], true);
    case 'OutputDelay': case 'IODelay': return 0;   // somados em InputDelay (divergência 10)
    case 'num': return vectorToValue(tfCore(s, 'num').num);
    case 'den': return vectorToValue(tfCore(s, 'den').den);
    case 'z': return pairsToValue(zpkCore(s, 'z').z);
    case 'p': return pairsToValue(zpkCore(s, 'p').p);
    case 'k': return zpkCore(s, 'k').k;
    case 'A': case 'B': case 'C': case 'D': {
      const c = ssCore(s, name);
      const { n, m, p } = dimsSS(c);
      const dims = { A: [n, n], B: [n, m], C: [p, n], D: [p, m] }[name];
      return rowsToValue(c[name], dims[0], dims[1]);
    }
    default: return fail('sysNoProperty', { name });
  }
}

// ---- exp(-T*s) e pade --------------------------------------------------------------------------

/**
 * exp(sys): só o atraso puro exp(-T*s), com sys = -T·s contínuo (T ≥ 0). Devolve o ganho 1 com atraso T
 * (forma tf, ou a forma de sys quando zpk ou ss).
 */
export function expSys(s) {
  if (s.Ts > 0 || !isSISO(s) || delayOf(s)) return fail('sysExpDelay');
  const t = tfCore(s, 'exp');
  const num = ptrim(t.num);
  const den = ptrim(t.den);
  if (den.length !== 1 || num.length > 2 || (num.length === 2 && num[1] !== 0)) return fail('sysExpDelay');
  const T = num.length === 2 ? -num[0] / den[0] : 0;
  if (num.length === 1 && num[0] !== 0) return fail('sysExpDelay');
  if (!(T >= 0)) return fail('sysExpDelay');
  const g = makeTF([1], [1], 0, 'exp');
  return T > 0 ? withDelay(g, T, 'exp') : g;
}
