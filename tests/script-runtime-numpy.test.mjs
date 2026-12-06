// Verificação cruzada do runtime do Script Studio contra referências independentes.
// As referências são geradas por scripts/build-numpy-refs.py (mpmath com 30 dígitos para as
// funções elementares, numpy para as de array) e ficam em tests/script-studio/numpy/refs.json.
//
// Tolerâncias: números finitos com erro relativo <= 1e-13 em relação a max(1, |esperado|) (escala
// absoluta perto de zero); casos com `tol: 0` (inteiros, lógicos, índices, eps, arredondamento e
// rem) exigem igualdade exata. Formas (linhas e colunas), tipo lógico e presença de parte imaginária
// são sempre exatos. NaN casa com NaN; Inf casa com o mesmo sinal. Com `szero`, o zero com sinal
// tem que coincidir (Object.is). Casos com `skip` ficam registrados com o motivo.

// Casos com `inv` (fatorações, autovetores, raízes, resíduos) não comparam entradas: verificam propriedades
// da saída (A*V = V*D, U*S*V' = A, Q*R = A, multiconjuntos de raízes e polos, reconstrução de resíduos).
// Ver runInvariant. As tolerâncias de cada caso estão em `tol` e no gerador.

import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { callFunction, makeMatrix, canon, ScriptError } from '../assets/js/script/runtime/runtime.js';

const refs = JSON.parse(readFileSync(new URL('./script-studio/numpy/refs.json', import.meta.url), 'utf8'));

const dn = (x) => {
  if (typeof x !== 'string') return x;
  switch (x) {
    case 'Inf': return Infinity;
    case '-Inf': return -Infinity;
    case 'NaN': return NaN;
    case '-0': return -0;
    default: throw new Error(`valor codificado desconhecido: ${x}`);
  }
};

function decodeArg(a) {
  if (a.text !== undefined) return a.text;
  const re = Float64Array.from(a.re, dn);
  const im = a.im === null ? null : Float64Array.from(a.im, dn);
  return canon(makeMatrix(a.rows, a.cols, re, im, a.logical));
}

function normalize(v) {
  if (typeof v === 'string') return { text: v };
  if (typeof v === 'number') return { rows: 1, cols: 1, re: [v], im: null, logical: false };
  if (typeof v === 'boolean') return { rows: 1, cols: 1, re: [v ? 1 : 0], im: null, logical: true };
  return {
    rows: v.rows, cols: v.cols, re: Array.from(v.re),
    im: v.im ? Array.from(v.im) : null, logical: !!v.logical,
  };
}

function compareNum(where, e, g, tol, szero) {
  if (Number.isNaN(e)) return assert.ok(Number.isNaN(g), `${where}: esperado NaN, veio ${g}`);
  if (!Number.isFinite(e)) return assert.ok(g === e, `${where}: esperado ${e}, veio ${g}`);
  if (szero && e === 0) return assert.ok(Object.is(g, e), `${where}: zero com sinal ${Object.is(e, -0) ? '-0' : '+0'}, veio ${Object.is(g, -0) ? '-0' : g}`);
  if (tol === 0) return assert.ok(g === e, `${where}: esperado ${e}, veio ${g}`);
  const bound = tol * Math.max(1, Math.abs(e));
  assert.ok(Math.abs(g - e) <= bound, `${where}: esperado ${e}, veio ${g} (erro ${Math.abs(g - e)} > ${bound})`);
}

function compareValue(label, exp, got, tol, szero) {
  if (exp.text !== undefined || got.text !== undefined) {
    return assert.equal(got.text, exp.text, `${label}: texto`);
  }
  assert.equal(got.rows, exp.rows, `${label}: linhas`);
  assert.equal(got.cols, exp.cols, `${label}: colunas`);
  assert.equal(got.logical, exp.logical, `${label}: tipo lógico`);
  assert.equal(got.im === null, exp.im === null, `${label}: presença de parte imaginária`);
  const n = exp.rows * exp.cols;
  assert.equal(got.re.length, n, `${label}: tamanho de re`);
  for (let k = 0; k < n; k++) compareNum(`${label} re[${k}]`, dn(exp.re[k]), got.re[k], tol, szero);
  if (exp.im !== null) {
    for (let k = 0; k < n; k++) compareNum(`${label} im[${k}]`, dn(exp.im[k]), got.im[k], tol, szero);
  }
}

// ---- invariantes: fatorações, autovetores, raízes e resíduos têm sinal/ordem não únicos, então
// ---- verificam-se propriedades a partir da saída (campo `inv` do JSON; `tol` é o mesmo da comparação).
const FAC = 10; // fator sobre `tol` para propriedades de fatorações (erro de arredondamento acumulado)
const cz = (re, im = 0) => ({ re, im });
const cadd = (a, b) => cz(a.re + b.re, a.im + b.im);
const csub = (a, b) => cz(a.re - b.re, a.im - b.im);
const cmul = (a, b) => cz(a.re * b.re - a.im * b.im, a.re * b.im + a.im * b.re);
const cdiv = (a, b) => {
  const d = b.re * b.re + b.im * b.im;
  return cz((a.re * b.re + a.im * b.im) / d, (a.im * b.re - a.re * b.im) / d);
};
const cabs = (a) => Math.hypot(a.re, a.im);
const fmtz = (z) => `${z.re}${z.im >= 0 ? '+' : ''}${z.im}i`;
const mat = (r, c, f) => ({ r, c, a: Array.from({ length: r }, (_, i) => Array.from({ length: c }, (_, j) => f(i, j))) });
const toCM = (M) => mat(M.rows, M.cols, (i, j) => { const k = j * M.rows + i; return cz(M.re[k], M.im ? M.im[k] : 0); });
const rawMat = (a) => ({ rows: a.rows, cols: a.cols, re: Array.from(a.re, dn), im: a.im === null ? null : Array.from(a.im, dn) });
const mmul = (A, B) => {
  assert.equal(A.c, B.r, 'dimensões incompatíveis na verificação');
  return mat(A.r, B.c, (i, j) => { let s = cz(0, 0); for (let k = 0; k < A.c; k++) s = cadd(s, cmul(A.a[i][k], B.a[k][j])); return s; });
};
const ctr = (A) => mat(A.c, A.r, (i, j) => { const z = A.a[j][i]; return cz(z.re, -z.im); });
const eyeM = (n) => mat(n, n, (i, j) => cz(i === j ? 1 : 0, 0));
const subM = (A, B) => mat(A.r, A.c, (i, j) => csub(A.a[i][j], B.a[i][j]));
const maxAbsM = (A) => { let m = 0; for (const row of A.a) for (const z of row) m = Math.max(m, cabs(z)); return m; };
const froM = (A) => { let s = 0; for (const row of A.a) for (const z of row) s += z.re * z.re + z.im * z.im; return Math.sqrt(s); };
const polyC = (cs, s) => cs.reduce((y, a) => cadd(cmul(y, s), a), cz(0, 0));

function expectClose(label, E, G, bound) {
  assert.equal(G.r, E.r, `${label}: linhas`);
  assert.equal(G.c, E.c, `${label}: colunas`);
  const err = maxAbsM(subM(E, G));
  assert.ok(err <= bound, `${label}: erro ${err} > limite ${bound}`);
}

function expectUpper(label, R, bound) {
  for (let i = 0; i < R.r; i++) for (let j = 0; j < Math.min(i, R.c); j++) {
    assert.ok(cabs(R.a[i][j]) <= bound, `${label}: abaixo da diagonal em (${i + 1},${j + 1}) = ${fmtz(R.a[i][j])}`);
  }
}

function expectPermutation(label, P) {
  assert.equal(P.r, P.c, `${label}: P quadrada`);
  for (let i = 0; i < P.r; i++) {
    const rowOnes = P.a[i].filter((z) => z.re === 1 && z.im === 0).length;
    const rowOthers = P.a[i].filter((z) => !(z.re === 1 && z.im === 0) && !(z.re === 0 && z.im === 0)).length;
    assert.ok(rowOnes === 1 && rowOthers === 0, `${label}: linha ${i + 1} não é de permutação`);
  }
}

// casa multiconjuntos (sem ordem) pelo par de menor erro relativo primeiro
function expectMultiset(label, exp, got, tol) {
  assert.equal(got.length, exp.length, `${label}: quantidade de valores (veio ${got.length}, esperado ${exp.length})`);
  const pairs = [];
  exp.forEach((e, i) => got.forEach((g, j) => pairs.push([cabs(csub(e, g)) / Math.max(1, cabs(e)), i, j])));
  pairs.sort((x, y) => x[0] - y[0]);
  const ue = new Set();
  const ug = new Set();
  for (const [d, i, j] of pairs) {
    if (ue.has(i) || ug.has(j)) continue;
    assert.ok(d <= tol, `${label}: valor esperado ${fmtz(exp[i])} sem correspondente (erro relativo ${d})`);
    ue.add(i);
    ug.add(j);
  }
}

const colOf = (A) => A.a.map((row) => row[0]);
const listOf = (pairs) => pairs.map(([re, im]) => cz(re, im));

function runInvariant(c, outs) {
  const inv = c.inv;
  const tol = c.tol;
  const A = () => toCM(rawMat(c.args[0]));
  const sA = () => Math.max(1, froM(A()));
  switch (inv.kind) {
    case 'svd': {
      const [U, S, V] = outs.map(toCM);
      const Am = A();
      if (inv.dims) assert.deepEqual([U.r, U.c, V.r, V.c], inv.dims, 'dimensões de U e V');
      assert.equal(S.r, U.c, 'S: linhas = colunas de U');
      assert.equal(S.c, V.c, 'S: colunas = colunas de V');
      expectClose('U*S*V\' = A', mmul(mmul(U, S), ctr(V)), Am, FAC * tol * sA());
      expectClose("U'*U = I", mmul(ctr(U), U), eyeM(U.c), FAC * tol);
      expectClose("V'*V = I", mmul(ctr(V), V), eyeM(V.c), FAC * tol);
      const k = Math.min(S.r, S.c);
      assert.equal(inv.sv.length, k, 'quantidade de valores singulares');
      for (let i = 0; i < S.r; i++) for (let j = 0; j < S.c; j++) {
        if (i !== j) assert.ok(cabs(S.a[i][j]) <= FAC * tol * sA(), `S fora da diagonal em (${i + 1},${j + 1})`);
      }
      for (let i = 0; i < k; i++) {
        const err = Math.abs(cabs(S.a[i][i]) - inv.sv[i]);
        assert.ok(err <= FAC * tol * Math.max(1, inv.sv[i]), `sigma(${i + 1}): ${cabs(S.a[i][i])} vs ${inv.sv[i]}`);
      }
      break;
    }
    case 'eig': {
      const [V, D] = outs.map(toCM);
      const Am = A();
      assert.equal(D.r, D.c, 'D quadrada');
      for (let i = 0; i < D.r; i++) for (let j = 0; j < D.c; j++) {
        if (i !== j) assert.ok(cabs(D.a[i][j]) <= FAC * tol * sA(), `D fora da diagonal em (${i + 1},${j + 1})`);
      }
      expectMultiset('autovalores (diag de D)', listOf(inv.ev), D.a.map((row, i) => row[i]), tol);
      expectClose('A*V = V*D', mmul(Am, V), mmul(V, D), FAC * tol * sA() * Math.max(1, froM(V)));
      for (let j = 0; j < V.c; j++) {
        let n2 = 0;
        for (let i = 0; i < V.r; i++) n2 += cabs(V.a[i][j]) ** 2;
        assert.ok(Math.abs(Math.sqrt(n2) - 1) <= FAC * tol, `coluna ${j + 1} de V nao unitaria: ${Math.sqrt(n2)}`);
      }
      break;
    }
    case 'multiset': {
      expectMultiset('valores', listOf(inv.ev), colOf(toCM(outs[0])), tol);
      break;
    }
    case 'qr': {
      const [Q, R] = outs.map(toCM);
      const Am = A();
      if (inv.dims) assert.deepEqual([Q.r, Q.c, R.r, R.c], inv.dims, 'dimensões de Q e R');
      expectClose('Q*R = A', mmul(Q, R), Am, FAC * tol * sA());
      expectClose("Q'*Q = I", mmul(ctr(Q), Q), eyeM(Q.c), FAC * tol);
      expectUpper('R triangular superior', R, FAC * tol * sA());
      break;
    }
    case 'gram': {
      const [R] = outs.map(toCM);
      const Am = A();
      expectClose("R'*R = A'*A", mmul(ctr(R), R), mmul(ctr(Am), Am), FAC * tol * sA() * sA());
      expectUpper('R triangular superior', R, FAC * tol * sA());
      break;
    }
    case 'qrp': {
      const [Q, R, P] = outs.map(toCM);
      const Am = A();
      expectPermutation('P', P);
      expectClose('Q*R = A*P', mmul(Q, R), mmul(Am, P), FAC * tol * sA());
      expectClose("Q'*Q = I", mmul(ctr(Q), Q), eyeM(Q.c), FAC * tol);
      expectUpper('R triangular superior', R, FAC * tol * sA());
      for (let i = 0; i + 1 < Math.min(R.r, R.c); i++) {
        assert.ok(cabs(R.a[i][i]) + FAC * tol * sA() >= cabs(R.a[i + 1][i + 1]),
          `|R(${i + 1},${i + 1})| < |R(${i + 2},${i + 2})| (pivoteamento nao decrescente)`);
      }
      break;
    }
    case 'lu': {
      const [L, U] = outs.map(toCM);
      const Am = A();
      expectClose('L*U = A', mmul(L, U), Am, FAC * tol * sA());
      expectUpper('U triangular superior', U, FAC * tol * sA());
      break;
    }
    case 'null': {
      const N = toCM(outs[0]);
      const Am = A();
      assert.equal(N.r, Am.c, 'linhas de N = colunas de A');
      assert.equal(N.c, inv.nul, 'nulidade');
      expectClose('A*N = 0', mmul(Am, N), mat(Am.r, N.c, () => cz(0, 0)), FAC * tol * sA() * Math.max(1, froM(N)));
      expectClose("N'*N = I", mmul(ctr(N), N), eyeM(N.c), FAC * tol);
      break;
    }
    case 'orth': {
      const Q = toCM(outs[0]);
      const Am = A();
      assert.equal(Q.r, Am.r, 'linhas de Q = linhas de A');
      assert.equal(Q.c, inv.r, 'posto');
      expectClose("Q'*Q = I", mmul(ctr(Q), Q), eyeM(Q.c), FAC * tol);
      expectClose('(I - QQ\') A = 0', mmul(subM(eyeM(Q.r), mmul(Q, ctr(Q))), Am), mat(Am.r, Am.c, () => cz(0, 0)),
        FAC * tol * sA());
      break;
    }
    case 'residue': {
      const [Rm, Pm, Km] = outs.map(toCM);
      const r = colOf(Rm);
      const p = colOf(Pm);
      const k = Km.r === 0 || Km.c === 0 ? [] : Km.a[0].map((z) => cz(z.re, z.im));
      expectMultiset('polos', listOf(inv.poles), p, tol);
      const b = inv.b.map((v) => cz(v));
      const a = inv.a.map((v) => cz(v));
      for (const sp of listOf(inv.pts)) {
        let model = cz(0, 0);
        let scale = 0;
        p.forEach((pi, i) => {
          let j = 1;
          for (let q = 0; q < i; q++) if (p[q].re === pi.re && p[q].im === pi.im) j++;
          let d = cz(1, 0);
          const w = csub(sp, pi);
          for (let t = 0; t < j; t++) d = cmul(d, w);
          const term = cdiv(r[i], d);
          scale += cabs(term);
          model = cadd(model, term);
        });
        model = cadd(model, polyC(k, sp));
        const target = cdiv(polyC(b, sp), polyC(a, sp));
        const err = cabs(csub(model, target));
        assert.ok(err <= tol * Math.max(1, cabs(target), scale), `residuos em s=${fmtz(sp)}: erro ${err}`);
      }
      break;
    }
    default:
      throw new Error(`invariante desconhecida: ${inv.kind}`);
  }
}

function runCase(c) {
  const args = c.args.map(decodeArg);
  if (c.throw !== undefined) {
    let caught = null;
    try {
      callFunction(c.fn, args, c.nargout);
    } catch (e) {
      caught = e;
    }
    assert.ok(caught instanceof ScriptError, `esperava ScriptError (${c.throw}), veio ${caught}`);
    if (c.throw !== '*') assert.equal(caught.code, c.throw);
    return;
  }
  const outs = callFunction(c.fn, args, c.nargout);
  if (c.inv) {
    assert.equal(outs.length, c.nargout, 'número de saídas');
    runInvariant(c, outs.map(normalize));
    return;
  }
  assert.equal(outs.length, c.out.length, 'número de saídas');
  outs.forEach((v, i) => compareValue(`saída ${i + 1}`, c.out[i], normalize(v), c.tol, !!c.szero));
}

for (const c of refs.casos) {
  test(c.id, { skip: c.skip ?? false }, () => runCase(c));
}

test('cobertura: cada função do escopo tem ao menos um caso', () => {
  const ids = new Set(refs.casos.map((c) => c.fn));
  const wanted = [
    'tan', 'asin', 'acos', 'atan', 'atan2', 'sinh', 'cosh', 'tanh', 'asinh', 'acosh', 'atanh',
    'log10', 'log2', 'floor', 'ceil', 'fix', 'sign', 'rem', 'hypot', 'nthroot',
    'complexasin', 'complexacos', 'complexacosh', 'complexatanh', 'complexlog10', 'complexlog2',
    'fliplr', 'flipud', 'circshift', 'tril', 'triu', 'find', 'any', 'all', 'nnz', 'sort',
    'cumsum', 'cumprod', 'dot', 'cross', 'eps', 'isnan', 'isinf', 'isfinite', 'isequal', 'ismember',
    'det', 'inv', 'pinv', 'rank', 'trace', 'norm', 'cond', 'lu', 'qr', 'chol', 'svd', 'eig', 'expm', 'logm',
    'sqrtm', 'null', 'orth', 'kron', 'diag', 'reshape',
    'roots', 'poly', 'polyval', 'polyfit', 'polyder', 'polyint', 'conv', 'deconv', 'residue', 'fft', 'ifft',
    'fftshift', 'ifftshift', 'filter', 'unwrap', 'hamming', 'hann', 'blackman', 'std', 'var', 'median', 'mode',
    'trapz', 'cumtrapz', 'diff', 'interp1', 'logspace', 'meshgrid',
  ];
  const missing = wanted.filter((f) => !ids.has(f));
  assert.deepEqual(missing, []);
});
