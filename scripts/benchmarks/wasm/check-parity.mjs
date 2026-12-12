// Conferência numérica: JS (js/kernels.mjs) vs WASM vs WASM-SIMD. Só leitura dos arquivos de origem.
import { readFileSync } from 'node:fs';
import { ssRun, denseLuSolve, gridTransient } from './kernels.mjs';

const DIST = new URL('./dist/', import.meta.url);
const loadEx = async (p) => (await WebAssembly.instantiate(readFileSync(p), {})).instance.exports;
const wa = await loadEx(new URL("eevl_kernels.wasm", DIST));
const wsd = await loadEx(new URL("eevl_kernels_simd.wasm", DIST));
const VARIANTS = [['WASM', wa], ['WASM-SIMD', wsd]];

// Vistas frescas sobre a memória linear (a memória pode crescer após alloc).
const F64 = (ex, p, n) => new Float64Array(ex.memory.buffer, p, n);
const U32 = (ex, p, n) => new Uint32Array(ex.memory.buffer, p, n);

// ---------- utilidades ----------
function rng(seed) { let s = seed >>> 0; return () => ((s = (s * 1664525 + 1013904223) >>> 0) / 4294967296); }
const f64buf = new Float64Array(1), i64buf = new BigInt64Array(f64buf.buffer);
function ordKey(x) { f64buf[0] = x; const b = i64buf[0]; return b < 0n ? -(b & 0x7fffffffffffffffn) : b; }
// Compara candidato `a` contra referência `b`: erro relativo (max|a-b| / max|b|) e maior diferença em ULPs.
function cmp(a, b) {
  let maxAbs = 0, scale = 0, maxUlp = 0, nan = 0;
  for (let i = 0; i < b.length; i++) {
    const x = a[i], y = b[i];
    if (Number.isNaN(x) || Number.isNaN(y)) { nan++; continue; }
    maxAbs = Math.max(maxAbs, Math.abs(x - y));
    scale = Math.max(scale, Math.abs(y));
    if (x !== y) { const d = ordKey(x) - ordKey(y); const u = Number(d < 0n ? -d : d); if (u > maxUlp) maxUlp = u; }
  }
  return { relErr: maxAbs / Math.max(scale, 1e-300), maxUlp, nan, maxAbs };
}
const acc = () => ({ relErr: 0, maxUlp: 0, nan: 0, maxAbs: 0 });
const upd = (A, r) => { A.relErr = Math.max(A.relErr, r.relErr); A.maxUlp = Math.max(A.maxUlp, r.maxUlp); A.nan += r.nan; A.maxAbs = Math.max(A.maxAbs, r.maxAbs); return A; };
const rows = [];   // resumo final
const fails = [];  // comparações JS vs WASM acima de 1e-12
const fmt = (x) => (typeof x === 'number' ? x.toExponential(3) : String(x));

// ---------- 1) ss_run ----------
function ssInput(nx, nu, ntopo, nsteps, seed) {
  const r = rng(nx * 7919 + nsteps + seed * 1000003);
  const Ad = new Float64Array(ntopo * nx * nx), Bd = new Float64Array(ntopo * nx * (nu + 1));
  for (let t = 0; t < ntopo; t++) for (let i = 0; i < nx; i++) {
    for (let j = 0; j < nx; j++) Ad[t * nx * nx + i * nx + j] = (i === j ? 0.95 : 0) + (r() - 0.5) * 0.04 / nx;
    for (let j = 0; j <= nu; j++) Bd[t * nx * (nu + 1) + i * (nu + 1) + j] = (r() - 0.5) * 0.01;
  }
  const u = new Float64Array(nu * nsteps);
  for (let k = 0; k < nsteps; k++) for (let j = 0; j < nu; j++) u[k * nu + j] = Math.sin(1e-3 * k + j);
  const topo = new Uint32Array(nsteps);
  for (let k = 0; k < nsteps; k++) topo[k] = ((k / 7) | 0) % ntopo;
  return { nx, nu, ntopo, nsteps, Ad, Bd, u, topo, x0: new Float64Array(nx).fill(0.1) };
}

{
  const NSTEPS = 20000, NU = 3, NT = 8;
  const NX = [2, 4, 12, 40, 64], SEEDS = [1, 2, 3, 4, 5];
  for (const nx of NX) {
    const res = { JS_vs: {}, };
    const A = Object.fromEntries(VARIANTS.map(([n]) => [n, { rec: acc(), x: acc() }]));
    for (const seed of SEEDS) {
      const I = ssInput(nx, NU, NT, NSTEPS, seed);
      const xj = I.x0.slice(), recJ = new Float64Array(NSTEPS);
      ssRun(nx, NU, NT, I.Ad, I.Bd, xj, I.u, I.topo, NSTEPS, recJ);
      for (const [name, ex] of VARIANTS) {
        const pA = ex.alloc_f64(I.Ad.length), pB = ex.alloc_f64(I.Bd.length), px = ex.alloc_f64(nx);
        const pu = ex.alloc_f64(I.u.length), pt = ex.alloc_u32(NSTEPS), pr = ex.alloc_f64(NSTEPS);
        F64(ex, pA, I.Ad.length).set(I.Ad); F64(ex, pB, I.Bd.length).set(I.Bd); F64(ex, px, nx).set(I.x0);
        F64(ex, pu, I.u.length).set(I.u); U32(ex, pt, NSTEPS).set(I.topo);
        ex.ss_run(nx, NU, NT, pA, pB, px, pu, pt, NSTEPS, pr);
        const rec = F64(ex, pr, NSTEPS).slice(), x = F64(ex, px, nx).slice();
        upd(A[name].rec, cmp(rec, recJ));
        upd(A[name].x, cmp(x, xj));
        if (cmp(rec, recJ).relErr > 1e-12) fails.push(`ss_run nx=${nx} seed=${seed} ${name}`);
      }
    }
    for (const [name] of VARIANTS) rows.push({ caso: `ss_run nx=${nx} (JS vs ${name}, 5 sementes)`, relErr: A[name].rec.relErr, ulp: A[name].rec.maxUlp, extra: `x_final relErr=${fmt(A[name].x.relErr)} ulp=${A[name].x.maxUlp}` });
  }
}

// ---------- 2) dense_lu_solve ----------
function luInput(n, seed) {
  const r = rng(n * 104729 + seed * 7919), A = new Float64Array(n * n), b = new Float64Array(n);
  for (let i = 0; i < n; i++) {
    let s = 0;
    for (let j = 0; j < n; j++) { const v = r() - 0.5; A[i * n + j] = v; s += Math.abs(v); }
    A[i * n + i] += s * 0.5 * (r() < 0.5 ? -1 : 1);
    b[i] = r();
  }
  return { n, A, b };
}
// Resíduo relativo ||A x - b||_inf / (||A||_inf ||x||_inf), com A e b ORIGINAIS.
function residual(n, A, b, x) {
  let rinf = 0, anorm = 0, xinf = 0;
  for (let i = 0; i < n; i++) {
    let s = 0, rs = 0;
    for (let j = 0; j < n; j++) { s += A[i * n + j] * x[j]; rs += Math.abs(A[i * n + j]); }
    rinf = Math.max(rinf, Math.abs(s - b[i])); anorm = Math.max(anorm, rs);
  }
  for (let i = 0; i < n; i++) xinf = Math.max(xinf, Math.abs(x[i]));
  return rinf / (anorm * xinf);
}
{
  for (const n of [3, 10, 50, 200]) {
    const SEEDS = [1, 2, 3, 4, 5];
    const A = Object.fromEntries(VARIANTS.map(([nm]) => [nm, { x: acc(), res: 0, rc: 0 }]));
    let resJS = 0;
    for (const seed of SEEDS) {
      const I = luInput(n, seed);
      const aJ = I.A.slice(), bJ = I.b.slice(), piv = new Int32Array(n);
      const rcJ = denseLuSolve(n, aJ, bJ, piv);
      resJS = Math.max(resJS, residual(n, I.A, I.b, bJ));
      for (const [name, ex] of VARIANTS) {
        const pa = ex.alloc_f64(n * n), pb = ex.alloc_f64(n), pp = ex.alloc_u32(n);
        F64(ex, pa, n * n).set(I.A); F64(ex, pb, n).set(I.b);
        const rc = ex.dense_lu_solve(n, pa, pb, pp);
        const x = F64(ex, pb, n).slice();
        upd(A[name].x, cmp(x, bJ));
        A[name].res = Math.max(A[name].res, residual(n, I.A, I.b, x));
        if (rc !== rcJ) A[name].rc++;
        if (cmp(x, bJ).relErr > 1e-12) fails.push(`LU n=${n} seed=${seed} ${name}`);
      }
    }
    rows.push({ caso: `LU n=${n}, JS: resíduo máx=${fmt(resJS)}`, relErr: A['WASM'].x.relErr, ulp: A['WASM'].x.maxUlp, extra: `WASM: resíduo máx=${fmt(A['WASM'].res)}, rc divergente=${A['WASM'].rc}` });
    rows.push({ caso: `LU n=${n} (JS vs WASM-SIMD)`, relErr: A['WASM-SIMD'].x.relErr, ulp: A['WASM-SIMD'].x.maxUlp, extra: `SIMD: resíduo máx=${fmt(A['WASM-SIMD'].res)}, rc divergente=${A['WASM-SIMD'].rc}` });
  }
}

// ---------- 3) grid_transient ----------
{
  const NSTEPS = 100, h = 1e-6, r = 100, c = 1e-9, freq = 10e3;
  for (const K of [3, 7, 17]) for (const amp of [1, 5, 20]) {
    const n = K * K;
    const xJ = new Float64Array(n), recJ = new Float64Array(NSTEPS);
    const itJ = gridTransient(K, h, NSTEPS, r, c, amp, freq, xJ, recJ);
    const parts = [];
    for (const [name, ex] of VARIANTS) {
      const px = ex.alloc_f64(n), pr = ex.alloc_f64(NSTEPS);
      const it = ex.grid_transient(K, h, NSTEPS, r, c, amp, freq, px, pr);
      const rec = F64(ex, pr, NSTEPS).slice(), x = F64(ex, px, n).slice();
      const cr = cmp(rec, recJ), cx = cmp(x, xJ);
      if (cr.relErr > 1e-12) fails.push(`grid K=${K} amp=${amp} ${name}`);
      rows.push({ caso: `grid K=${K} amp=${amp} (JS vs ${name})`, relErr: cr.relErr, ulp: cr.maxUlp, extra: `x_final relErr=${fmt(cx.relErr)} ulp=${cx.maxUlp}; Newton JS=${itJ} ${name}=${it} ${it === itJ ? 'igual' : 'DIFERENTE'}` });
    }
  }
}

// ---------- 4) verificação independente, K=1 ----------
function indep(nsteps, h, R, C, amp, f) {
  const VT = 0.025852, IS = 1e-14, g = 1 / R;
  const rec = new Float64Array(nsteps);
  let v = 0, iters = 0, maxIt = 0, notConv = 0;
  for (let s = 0; s < nsteps; s++) {
    const t = (s + 1) * h, vs = amp * Math.sin(2 * Math.PI * f * t), vold = v;
    let x = vold, k;
    for (k = 0; k < 100; k++) {
      iters++;
      const e = Math.exp(x / VT);
      const id = IS * (e - 1) + 1e-12 * x;           // corrente do diodo
      const gd = IS / VT * e + 1e-12;                // condutância dI/dV
      const F = g * (x - vs) + (C / h) * (x - vold) + id;   // KCL do nó, Backward Euler
      const J = g + C / h + gd;
      const dx = -F / J;
      x += dx;
      if (Math.abs(dx) < 1e-9) { k++; break; }
    }
    if (k === 100) notConv++;
    maxIt = Math.max(maxIt, k);
    v = x; rec[s] = v;
  }
  return { rec, iters, maxIt, notConv };
}
{
  const NSTEPS = 200, h = 1e-6, R = 100, C = 1e-9, amp = 5, f = 10e3;
  const ind = indep(NSTEPS, h, R, C, amp, f);
  const recJS = new Float64Array(NSTEPS), xJS = new Float64Array(1);
  const itJS = gridTransient(1, h, NSTEPS, R, C, amp, f, xJS, recJS);
  const out = { independente: { iters: ind.iters, maxIterPasso: ind.maxIt, naoConvergiu: ind.notConv, amostraFinal: ind.rec[NSTEPS - 1] }, jsKernel: { iters: itJS } };
  console.log('\n[4] verificação independente K=1 (indep vs JS kernel):', cmp(recJS, ind.rec));
  for (const [name, ex] of VARIANTS) {
    const px = ex.alloc_f64(1), pr = ex.alloc_f64(NSTEPS);
    const it = ex.grid_transient(1, h, NSTEPS, R, C, amp, f, px, pr);
    const rec = F64(ex, pr, NSTEPS).slice();
    const cr = cmp(rec, ind.rec);
    console.log(`[4] indep vs ${name}:`, { relErr: cr.relErr, maxUlp: cr.maxUlp, maxAbs: cr.maxAbs, iters: it, iterIndep: ind.iters });
    out[name] = { relErr: cr.relErr, iters: it };
  }
  out.jsKernelVsIndep = cmp(recJS, ind.rec).relErr;
  console.log('[4] indep:', out.independente, 'JS kernel iters:', itJS);
  rows.push({ caso: 'K=1 independente vs WASM', relErr: out.WASM.relErr, ulp: '-', extra: `iters WASM=${out.WASM.iters}, indep=${ind.iters}` });
  rows.push({ caso: 'K=1 independente vs WASM-SIMD', relErr: out['WASM-SIMD'].relErr, ulp: '-', extra: `iters WASM-SIMD=${out['WASM-SIMD'].iters}` });
  rows.push({ caso: 'K=1 independente vs JS kernel', relErr: out.jsKernelVsIndep, ulp: '-', extra: `iters JS=${itJS}` });
}

// ---------- saída ----------
console.log('\n=== RESUMO (erro relativo = max|a-b|/max|ref|; ULP = maior diferença) ===');
for (const r of rows) console.log(`${r.caso.padEnd(58)} relErr=${fmt(r.relErr)}  ulp=${r.ulp}  ${r.extra}`);
console.log(`\nComparações JS vs WASM acima de 1e-12 relativo: ${fails.length ? fails.join('; ') : 'nenhuma'}`);
