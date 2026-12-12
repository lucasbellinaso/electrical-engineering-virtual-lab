// Benchmark portátil (Node e navegador): JS vs WASM vs WASM+SIMD para os mesmos algoritmos.
// Usa o executor compartilhado do EEVL (scripts/benchmarks/runner.mjs), passado por parâmetro.
import { ssRun, denseLuSolve, gridTransient } from './kernels.mjs';

export async function loadWasm(bytes) {
  const t0 = performance.now();
  const mod = await WebAssembly.compile(bytes);
  const t1 = performance.now();
  const inst = await WebAssembly.instantiate(mod, {});
  const t2 = performance.now();
  return { ex: inst.exports, compileMs: t1 - t0, instantiateMs: t2 - t1, bytes: bytes.byteLength };
}
// Vistas sobre a memória linear (refeitas se a memória crescer).
const f64 = (ex, p, n) => new Float64Array(ex.memory.buffer, p, n);
const u32 = (ex, p, n) => new Uint32Array(ex.memory.buffer, p, n);

function rng(seed) { let s = seed >>> 0; return () => ((s = (s * 1664525 + 1013904223) >>> 0) / 4294967296); }
const relErr = (a, b) => { let m = 0, s = 0; for (let i = 0; i < a.length; i++) { m = Math.max(m, Math.abs(a[i] - b[i])); s = Math.max(s, Math.abs(b[i])); } return m / Math.max(s, 1e-300); };

// ---------- casos ----------
function ssInput(nx, nu, ntopo, nsteps) {
  const r = rng(nx * 7919 + nsteps);
  const Ad = new Float64Array(ntopo * nx * nx), Bd = new Float64Array(ntopo * nx * (nu + 1));
  for (let t = 0; t < ntopo; t++) for (let i = 0; i < nx; i++) {
    for (let j = 0; j < nx; j++) Ad[t * nx * nx + i * nx + j] = (i === j ? 0.95 : 0) + (r() - 0.5) * 0.04 / nx;
    for (let j = 0; j <= nu; j++) Bd[t * nx * (nu + 1) + i * (nu + 1) + j] = (r() - 0.5) * 0.01;
  }
  const u = new Float64Array(nu * nsteps); for (let k = 0; k < nsteps; k++) for (let j = 0; j < nu; j++) u[k * nu + j] = Math.sin(1e-3 * k + j);
  const topo = new Uint32Array(nsteps); for (let k = 0; k < nsteps; k++) topo[k] = ((k / 7) | 0) % ntopo;   // padrão tipo PWM
  return { nx, nu, ntopo, nsteps, Ad, Bd, u, topo, x0: new Float64Array(nx).fill(0.1) };
}
function ssWasm(w, I, perStep) {
  const { ex } = w, { nx, nu, ntopo, nsteps } = I;
  const pA = ex.alloc_f64(I.Ad.length), pB = ex.alloc_f64(I.Bd.length), px = ex.alloc_f64(nx), pxn = ex.alloc_f64(nx);
  const pu = ex.alloc_f64(I.u.length), pt = ex.alloc_u32(nsteps), pr = ex.alloc_f64(nsteps);
  return {
    run() {
      f64(ex, pA, I.Ad.length).set(I.Ad); f64(ex, pB, I.Bd.length).set(I.Bd); f64(ex, px, nx).set(I.x0);
      f64(ex, pu, I.u.length).set(I.u); u32(ex, pt, nsteps).set(I.topo);
      if (!perStep) { ex.ss_run(nx, nu, ntopo, pA, pB, px, pu, pt, nsteps, pr); return { rec: f64(ex, pr, nsteps).slice(), x: f64(ex, px, nx).slice() }; }
      // fronteira a cada passo: o laço fica em JS (como se os blocos continuassem em JS)
      const rec = new Float64Array(nsteps), X = f64(ex, px, nx), T = I.topo;
      for (let k = 0; k < nsteps; k++) { const t = T[k]; ex.ss_step(nx, nu, pA + 8 * t * nx * nx, pB + 8 * t * nx * (nu + 1), px, pxn, pu + 8 * k * nu); rec[k] = X[0]; }
      return { rec, x: X.slice() };
    },
  };
}
function luInput(n, reps) {
  const r = rng(n * 104729), A = new Float64Array(n * n), b = new Float64Array(n);
  for (let i = 0; i < n; i++) { let s = 0; for (let j = 0; j < n; j++) { const v = r() - 0.5; A[i * n + j] = v; s += Math.abs(v); } A[i * n + i] += s * 0.5 * (r() < 0.5 ? -1 : 1); b[i] = r(); }
  return { n, reps, A, b };
}
function gridInput(k, nsteps) { return { k, nsteps, h: 1e-6, r: 100, c: 1e-9, amp: 5, freq: 10e3 }; }

export async function runAll({ benchmark, markdownReport, wasm, wasmSimd, environment = {}, quick = false, extraCases = [], log = console.log }) {
  const S = (n) => (quick ? Math.max(1, Math.round(n / 10)) : n);
  const variants = (w, wS) => [['wasm', w], ['wasm-simd', wS]].filter(([, x]) => x);
  const reports = [];
  const go = async (spec) => { const rep = await benchmark(spec, { environment, warmups: 3, samples: quick ? 5 : 15 }); reports.push(rep); log(markdownReport(rep)); return rep; };

  // 1) espaço de estados chaveado
  for (const [nx, steps] of [[4, 400000], [12, 200000], [40, 40000]]) {
    const I = ssInput(nx, 3, 8, S(steps));
    const ref = (() => { const x = I.x0.slice(), rec = new Float64Array(I.nsteps); ssRun(nx, 3, 8, I.Ad, I.Bd, x, I.u, I.topo, I.nsteps, rec); return rec; })();
    const cands = [{ id: 'js', run: () => { const x = I.x0.slice(), rec = new Float64Array(I.nsteps); ssRun(nx, 3, 8, I.Ad, I.Bd, x, I.u, I.topo, I.nsteps, rec); return { rec, x }; } }];
    for (const [id, w] of variants(wasm, wasmSimd)) { const h = ssWasm(w, I, false); cands.push({ id: id + '-laço', run: h.run }); }
    { const h = ssWasm(wasm, I, true); cands.push({ id: 'wasm-chamada-por-passo', run: h.run }); }
    await go({ id: `estado-chaveado nx=${nx} passos=${I.nsteps}`, metadata: { nx, nu: 3, topologias: 8 }, makeInput: () => I, candidates: cands,
      validate: (o) => { const e = relErr(o.rec, ref); return { valid: e < 1e-12, metrics: { relErr: e } }; } });
  }

  // 2) LU densa
  for (const [n, reps] of [[10, 20000], [50, 1000], [200, 20]]) {
    const I = luInput(n, S(reps));
    const solveJS = () => { const a = new Float64Array(n * n), b = new Float64Array(n), piv = new Int32Array(n); for (let r = 0; r < I.reps; r++) { a.set(I.A); b.set(I.b); denseLuSolve(n, a, b, piv); } return b; };
    const ref = solveJS();
    const cands = [{ id: 'js', run: solveJS }];
    for (const [id, w] of variants(wasm, wasmSimd)) {
      const ex = w.ex, pa = ex.alloc_f64(n * n), pb = ex.alloc_f64(n), pp = ex.alloc_u32(n);
      cands.push({ id, run: () => { for (let r = 0; r < I.reps; r++) { f64(ex, pa, n * n).set(I.A); f64(ex, pb, n).set(I.b); ex.dense_lu_solve(n, pa, pb, pp); } return f64(ex, pb, n).slice(); } });
    }
    for (const c of extraCases.filter((e) => e.kind === 'dense')) cands.push(c.make(I));
    await go({ id: `LU densa n=${n} ×${I.reps}`, metadata: { n, reps: I.reps }, makeInput: () => I, candidates: cands,
      validate: (o) => { const e = relErr(o, ref); return { valid: e < 1e-9, metrics: { relErr: e } }; } });
  }

  // 3) mini motor SPICE (Newton + BE + LU em banda)
  for (const [k, steps] of [[7, 400], [17, 200], [32, 60]]) {
    const I = gridInput(k, S(steps)), n = k * k;
    const runJS = () => { const x = new Float64Array(n), rec = new Float64Array(I.nsteps); const it = gridTransient(k, I.h, I.nsteps, I.r, I.c, I.amp, I.freq, x, rec); return { rec, it }; };
    const ref = runJS();
    const cands = [{ id: 'js', run: runJS }];
    for (const [id, w] of variants(wasm, wasmSimd)) {
      const ex = w.ex, px = ex.alloc_f64(n), pr = ex.alloc_f64(I.nsteps);
      cands.push({ id, run: () => { f64(ex, px, n).fill(0); const it = ex.grid_transient(k, I.h, I.nsteps, I.r, I.c, I.amp, I.freq, px, pr); return { rec: f64(ex, pr, I.nsteps).slice(), it }; } });
    }
    await go({ id: `Newton+LU em banda, grade ${k}x${k} (${n} nós), ${I.nsteps} passos`, metadata: { nodes: n, newtonIter: ref.it }, makeInput: () => I, candidates: cands,
      validate: (o) => { const e = relErr(o.rec, ref.rec); return { valid: e < 1e-9 && o.it === ref.it, metrics: { relErr: e, iter: o.it } }; } });
  }
  for (const c of extraCases.filter((e) => e.kind === 'standalone')) await go(c.spec);
  return reports;
}
