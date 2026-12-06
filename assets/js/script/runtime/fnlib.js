// Utilitários compartilhados pelos módulos de funções do Function Registry (registry.js e fn-*.js).
// Módulo ESM puro. Ver o comentário inicial de registry.js para o formato das entradas.

import { fail, ScriptError } from './errors.js';
import { makeMatrix, canon, isMatrix, toMatrix, toRealScalar, classOf, describe } from './value.js';
import { exp as coreExp, sqrt as coreSqrt } from '../../core/complex.js';

// ---- utilidades --------------------------------------------------------------------------------

/** Matriz numérica (double/lógico/texto) a partir do argumento; senão typeError. Não copia matrizes. */
export function numeric(v, fname) {
  const c = classOf(v);
  if (c === 'double' || c === 'logical' || c === 'char') return toMatrix(v);
  return fail('typeError', { op: fname, type: describe(v) });
}

export const build = (rows, cols, re, im = null) => canon(makeMatrix(rows, cols, re, im));
export const bad = (name, detail) => fail('badArgument', { name, detail });

/**
 * Executa uma rotina do core e converte os erros dela que não são ScriptError (TypeError/RangeError de validação ou de
 * overflow, como "A[0][0] deve ser finito" com valores perto do limite do double) em `badArgument`. O core não muda.
 */
export function guardCore(name, f) {
  try {
    return f();
  } catch (e) {
    if (e instanceof ScriptError || !(e instanceof RangeError || e instanceof TypeError)) throw e;
    return bad(name, `o cálculo não pôde ser feito com estes valores (provável overflow perto do limite do double): ${e.message}`);
  }
}

export function dimValue(x, fname) {
  if (!Number.isInteger(x)) return bad(fname, 'as dimensões devem ser inteiros (NaN, Inf e frações não são aceitos).');
  return x < 0 ? 0 : x;
}

/** Interpreta (), (n), (m,n), ([m n]) e (m,n,1,...) como [linhas, colunas]; mais de 2 dimensões é erro. */
export function parseDims(args, fname) {
  const checkArg = (v) => {
    if (typeof v === 'string') return bad(fname, 'argumentos de tipo ("like", "int32", ...) ainda não são suportados.');
    return v;
  };
  if (args.length === 0) return [1, 1];
  if (args.length === 1) {
    const a = checkArg(args[0]);
    if (isMatrix(a) && a.rows * a.cols !== 1) {
      if (a.im || !(a.rows === 1 || a.cols === 1 || a.rows * a.cols === 0)) return bad(fname, 'o vetor de dimensões deve ser um vetor real.');
      const n = a.re.length;
      if (n === 0) return [0, 0];
      const d = Array.from(a.re, (x) => dimValue(x, fname));
      for (let k = 2; k < n; k++) if (d[k] !== 1) fail('tooManyDims');
      return [d[0], d[1]];
    }
    const n = dimValue(toRealScalar(a, 'dimensão'), fname);
    return [n, n];
  }
  const d = args.map((a) => dimValue(toRealScalar(checkArg(a), 'dimensão'), fname));
  for (let k = 2; k < d.length; k++) if (d[k] !== 1) fail('tooManyDims');
  return [d[0], d[1]];
}

/** Argumento `dim`: inteiro positivo escalar real. */
export function dimArg(v, fname) {
  const d = toRealScalar(v, 'dim');
  if (!Number.isInteger(d) || d < 1) return bad(fname, 'dim deve ser um inteiro positivo.');
  return d;
}

export const defaultDim = (M) => (M.rows !== 1 ? 1 : M.cols !== 1 ? 2 : 1);

export const isEmptyArg = (v) => isMatrix(v) && v.rows === 0 && v.cols === 0;


// ---- núcleos complexos e funções elemento a elemento ------------------------------------------

export const EPS = 2.220446049250313e-16;
const o = { re: 0, im: 0 }; // saída reutilizável dos núcleos complexos (nunca vaza para fora deste módulo)

export function csqrt(a, b, out) {
  if (Number.isFinite(a) && Number.isFinite(b) && Math.max(Math.abs(a), Math.abs(b)) > 1e300) {
    // Perto do limite do double, |z| estoura: reescala por 4^k (exato) e desfaz no fim.
    csqrt(a / 4, b / 4, out);
    out.re *= 2; out.im *= 2;
    return;
  }
  if (Number.isFinite(a) && Number.isFinite(b)) {
    const z = coreSqrt({ re: a, im: b });
    out.re = z.re;
    out.im = a < 0 && Object.is(b, -0) && z.im > 0 ? -z.im : z.im;
  } else if (b === Infinity || b === -Infinity) {
    out.re = Infinity; out.im = b;
  } else if (Number.isNaN(a) || Number.isNaN(b)) {
    out.re = NaN; out.im = NaN;
  } else if (a === Infinity) {
    out.re = Infinity; out.im = b < 0 || Object.is(b, -0) ? -0 : 0;
  } else { // a = -Inf
    out.re = 0; out.im = b < 0 || Object.is(b, -0) ? -Infinity : Infinity;
  }
}

export function cexp(a, b, out) {
  if (Number.isFinite(a) && Number.isFinite(b)) {
    const z = coreExp({ re: a, im: b });
    out.re = z.re; out.im = z.im;
  } else {
    const m = Math.exp(a);
    if (b === 0) { out.re = m; out.im = b; } else if (Number.isFinite(b)) { out.re = m * Math.cos(b); out.im = m * Math.sin(b); } else { out.re = NaN; out.im = NaN; }
  }
}

export function clog(a, b, out) {
  const h = Math.hypot(a, b);
  if (h > 0.7 && h < 1.4) {
    // Perto de |z| = 1, log|z| = ½·log1p((x−1)(x+1) + y²), com x a maior componente: evita o cancelamento
    // de log(hypot) (log(1 + 1e-9i) tem parte real 5e-19, não 0).
    const x = Math.max(Math.abs(a), Math.abs(b)), y = Math.min(Math.abs(a), Math.abs(b));
    out.re = 0.5 * Math.log1p((x - 1) * (x + 1) + y * y);
  } else out.re = Math.log(h);
  out.im = Math.atan2(b, a);
}

export function csin(a, b, out) {
  out.re = Math.sin(a) * Math.cosh(b);
  out.im = Math.cos(a) * Math.sinh(b);
}

export function ccos(a, b, out) {
  out.re = Math.cos(a) * Math.cosh(b);
  out.im = -Math.sin(a) * Math.sinh(b);
}

export const roundHalfAway = (x) => (x < 0 ? -Math.round(-x) : Math.round(x));

/**
 * Aplica uma função elemento a elemento.
 * spec.real(x, idx) → número (idx: índice linear 1-based, 0 para escalar), entrada real;
 * spec.cplx(a, b, out) → escreve out.re/out.im; spec.cplxReal(a, b) → número (complexo → real);
 * spec.forceComplex: saída sempre complexa (complexsqrt, complexlog).
 */
export function unary(fname, v, spec) {
  if (typeof v === 'number' && !spec.forceComplex) return spec.real(v, 0);
  const M = numeric(v, fname);
  const n = M.rows * M.cols;
  if (M.im && spec.cplxReal) {
    const re = new Float64Array(n);
    for (let k = 0; k < n; k++) re[k] = spec.cplxReal(M.re[k], M.im[k]);
    return build(M.rows, M.cols, re);
  }
  if (M.im || spec.forceComplex) {
    const re = new Float64Array(n);
    const im = new Float64Array(n);
    for (let k = 0; k < n; k++) {
      spec.cplx(M.re[k], M.im ? M.im[k] : 0, o);
      re[k] = o.re; im[k] = o.im;
    }
    return build(M.rows, M.cols, re, im);
  }
  const re = new Float64Array(n);
  const idxOf = n === 1 ? () => 0 : (k) => k + 1;
  for (let k = 0; k < n; k++) re[k] = spec.real(M.re[k], idxOf(k));
  return build(M.rows, M.cols, re);
}

export const domain = (what, suggestion) => (x, idx) => fail('domainError', { what, index: idx, value: x, suggestion });

// ---- broadcasting de dois argumentos -----------------------------------------------------------

export function zip(A, B, fname, complexOut, kernel) {
  const dim = (a, b) => (a === b ? a : a === 1 ? b : b === 1 ? a : -1);
  const rows = dim(A.rows, B.rows);
  const cols = dim(A.cols, B.cols);
  if (rows < 0 || cols < 0) fail('dimMismatch', { op: fname, r1: A.rows, c1: A.cols, r2: B.rows, c2: B.cols });
  const out = makeMatrix(rows, cols, null, complexOut ? true : null);
  let k = 0;
  for (let j = 0; j < cols; j++) {
    const ja = A.cols === 1 ? 0 : j * A.rows;
    const jb = B.cols === 1 ? 0 : j * B.rows;
    for (let i = 0; i < rows; i++, k++) {
      const ka = ja + (A.rows === 1 ? 0 : i);
      const kb = jb + (B.rows === 1 ? 0 : i);
      kernel(ka, kb, k, out);
    }
  }
  return canon(out);
}

// ---- entradas do registro ---------------------------------------------------------------------

export const ENTRY_DEFAULTS = {
  aliases: [], minIn: 1, maxIn: 1, maxOut: 1, retClass: 'alwaysReal', onComplex: 'sameAsInput',
  retKind: 'double', pure: true,
};

const freezeOutputs = (outs) => (outs ? Object.freeze(outs.map((o) => (o ? Object.freeze({ ...OUTPUT_DEFAULTS, ...o }) : null))) : null);
const OUTPUT_DEFAULTS = { retClass: 'alwaysReal', onComplex: 'sameAsInput', retKind: 'double' };

export const entry = (e) => Object.freeze({
  ...ENTRY_DEFAULTS, ...e, aliases: Object.freeze([...(e.aliases || [])]), outputs: freezeOutputs(e.outputs),
});
