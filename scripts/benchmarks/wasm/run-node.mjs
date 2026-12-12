// Driver Node: adiciona as rotinas atuais do repositório como referência (msolve, diodeEval, LU esparsa).
import { readFileSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import { pathToFileURL, fileURLToPath } from 'node:url';
import { join } from 'node:path';
import { runAll, loadWasm } from './bench.mjs';
const R = fileURLToPath(new URL('../../../', import.meta.url));
const imp = (p) => import(pathToFileURL(join(R, p)).href);
const { benchmark, markdownReport } = await imp('scripts/benchmarks/runner.mjs');
const { msolve } = await imp('assets/js/core/matrix.js');
const { diodeEval } = await imp('assets/js/circuits/diode-model.js');
const W = fileURLToPath(new URL('./dist/', import.meta.url));
const wasm = await loadWasm(readFileSync(join(W, 'eevl_kernels.wasm')));
const wasmSimd = await loadWasm(readFileSync(join(W, 'eevl_kernels_simd.wasm')));
console.log(`módulo: ${wasm.bytes} B; compile ${wasm.compileMs.toFixed(2)} ms; instantiate ${wasm.instantiateMs.toFixed(2)} ms`);
const quick = process.argv.includes('--quick');
const environment = { runtime: 'node ' + process.version, v8: process.versions.v8, cpu: os.cpus()[0]?.model, cores: os.cpus().length, arch: os.arch() };
const extraCases = [
  { kind: 'dense', make: (I) => ({ id: 'repo-msolve', run: () => { const A = Array.from({ length: I.n }, (_, i) => Array.from(I.A.subarray(i * I.n, (i + 1) * I.n))), B = Array.from(I.b, (v) => [v]); let X; for (let r = 0; r < I.reps; r++) X = msolve(A, B); return Float64Array.from(X, (r) => r[0]); } }) },
  { kind: 'standalone', spec: (() => {
    // diodeEval do repositório (objeto de parâmetros, validação, objeto de retorno) vs versão enxuta em JS
    const N = quick ? 1e5 : 1e6, P = { Is: 1e-14, n: 1, Vt: 0.025852 }, vs = Float64Array.from({ length: 1000 }, (_, i) => -1 + 1.8 * i / 999);
    const VT = 0.025852, IS = 1e-14;
    return { id: `avaliação de diodo ×${N}`, makeInput: () => vs, validate: (o) => ({ valid: Number.isFinite(o), metrics: {} }), candidates: [
      { id: 'repo-diodeEval', run: (v) => { let s = 0; for (let k = 0; k < N; k++) { const r = diodeEval(v[k % 1000], P); s += r.i + r.g; } return s; } },
      { id: 'js-enxuto', run: (v) => { let s = 0; for (let k = 0; k < N; k++) { const x = v[k % 1000] / VT, e = Math.exp(Math.min(x, 40)); s += IS * (e - 1) + 1e-12 * v[k % 1000] + IS * e / VT + 1e-12; } return s; } },
    ] };
  })() },
];
const reps = await runAll({ benchmark, markdownReport, wasm, wasmSimd, environment, quick, extraCases });
writeFileSync(process.argv.find((a) => a.endsWith('.json')) ?? 'artifacts/wasm-node.json', JSON.stringify({ load: { bytes: wasm.bytes, compileMs: wasm.compileMs, instantiateMs: wasm.instantiateMs }, environment, reports: reps }, null, 1));
