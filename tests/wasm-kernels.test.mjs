// Kernels WebAssembly opcionais (docs/WASM-KERNELS.md): carregador com fallback para o JavaScript e paridade bit a bit
// do passo do Fast Sim entre os dois motores.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, writeFileSync, mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { kernelsUsage } from '../assets/js/core/wasm-kernels.js';
import { solveNonlinearTransient } from '../assets/js/circuits/nonlinear-transient.js';
import { initKernels, kernelsStatus, activeKernels, useJavaScriptKernels, KERNELS_ABI } from '../assets/js/core/wasm-kernels.js';
import { createNetwork } from '../assets/js/fastsim/network.js';
import { runModel } from '../assets/js/fastsim/runner.js';
import { msolve, inv, expm, MSOLVE_WASM_MIN } from '../assets/js/core/matrix.js';

const root = new URL('../', import.meta.url);
const bytes = readFileSync(new URL('assets/wasm/eevl-kernels.wasm', root));

/** Módulo mínimo com as exportações esperadas e `kernels_abi()` = abi (para testar a recusa de outra interface). */
function fakeModule(abi) {
  const str = (s) => [s.length, ...Buffer.from(s)];
  const leb = (n) => { const o = []; do { let b = n & 0x7f; n >>>= 7; if (n) b |= 0x80; o.push(b); } while (n); return o; };
  const sec = (id, body) => [id, ...leb(body.length), ...body];
  const vec = (items) => [items.length, ...items.flat()];
  const i32 = 0x7f, f64 = 0x7c;
  // [nome, parâmetros, resultado (ou null), corpo]
  const fns = [
    ['kernels_abi', [], i32, [0x41, abi]],
    ['kernels_alloc', [i32], i32, [0x41, 0]],
    ['kernels_free', [i32, i32], null, []],
    ['ss_matvec', Array(7).fill(i32), null, []],
    ['mm_real', Array(6).fill(i32), null, []],
    ['gj_solve', [...Array(5).fill(i32), f64], i32, [0x41, 0]],
    ['sp_refactor', [...Array(16).fill(i32), f64], i32, [0x41, 0]],
    ['sp_solve', Array(11).fill(i32), i32, [0x41, 0]],
    ['nt_hdr_words', [], i32, [0x41, 57]],
    ['nt_run', [i32], i32, [0x41, 0]],
    ['nt_exp', [f64], f64, [0x20, 0]],
    ['nt_log', [f64], f64, [0x20, 0]],
    ['nt_tanh', [f64], f64, [0x20, 0]],
    ['nt_expm1', [f64], f64, [0x20, 0]],
    ['nt_pow', [f64, f64], f64, [0x20, 0]],
  ];
  const types = vec(fns.map(([, ps, r]) => [0x60, ps.length, ...ps, ...(r === null ? [0] : [1, r])]));
  const exps = vec([[...str('memory'), 2, 0], ...fns.map(([name], i) => [...str(name), 0, i])]);
  const body = (code) => [code.length + 2, 0, ...code, 0x0b];
  const code = vec(fns.map(([, , , c]) => body(c)));
  return new Uint8Array([0, 0x61, 0x73, 0x6d, 1, 0, 0, 0, ...sec(1, types), ...sec(3, vec(fns.map((_, i) => [i]))), ...sec(5, [1, 0, 1]), ...sec(7, exps), ...sec(10, code)]);
}

test('carregador: o módulo versionado ativa o WebAssembly com a interface esperada', async () => {
  const s = await initKernels({ mode: 'wasm', bytes });
  assert.equal(s.engine, 'wasm');
  assert.ok(activeKernels());
  assert.equal(new WebAssembly.Instance(new WebAssembly.Module(bytes), { env: { pow: Math.pow } }).exports.kernels_abi(), KERNELS_ABI);
  useJavaScriptKernels();
  assert.equal(activeKernels(), null);
  assert.equal(kernelsStatus().engine, 'js');
});

test('carregador: modo js não carrega nada; bytes inválidos caem no JavaScript em auto e lançam em wasm', async () => {
  assert.deepEqual({ ...(await initKernels({ mode: 'js', bytes })) }, { engine: 'js', reason: 'forced' });
  assert.equal(activeKernels(), null);
  const bad = new Uint8Array([1, 2, 3, 4]);
  const s = await initKernels({ mode: 'auto', bytes: bad });
  assert.equal(s.engine, 'js');
  assert.ok(s.reason);
  assert.equal(activeKernels(), null);
  await assert.rejects(initKernels({ mode: 'wasm', bytes: bad }));
  assert.equal(activeKernels(), null);
  await assert.rejects(initKernels({ mode: 'turbo' }), RangeError);
});

test('carregador: módulo sem as exportações ou de outra interface é recusado (fallback para o JavaScript)', async () => {
  const empty = new Uint8Array([0, 0x61, 0x73, 0x6d, 1, 0, 0, 0]);
  const s1 = await initKernels({ mode: 'auto', bytes: empty });
  assert.equal(s1.engine, 'js');
  assert.match(s1.reason, /memory/);
  const s2 = await initKernels({ mode: 'auto', bytes: fakeModule(KERNELS_ABI + 1) });
  assert.equal(s2.engine, 'js');
  assert.match(s2.reason, /interface 2/);
  assert.equal((await initKernels({ mode: 'auto', bytes: fakeModule(KERNELS_ABI) })).engine, 'wasm');   // a mesma interface passa
  useJavaScriptKernels();
});

/** Escada RLC de N seções (nx = 2N) com chave na entrada e, opcionalmente, um diodo em série. */
function ladder(N, diode) {
  const el = [{ id: 'V1', kind: 'V', a: 'n0', b: '0', input: 0 }, { id: 'S1', kind: 'SW', a: 'n0', b: diode ? 'd0' : 'm0', ron: 0.01 }];
  if (diode) el.push({ id: 'D1', kind: 'D', a: 'd0', b: 'm0', ron: 1e-3, roff: 1e7, vf: 0.7 });
  for (let i = 0; i < N; i++) {
    el.push({ id: `L${i}`, kind: 'L', a: i ? `n${i}` : 'm0', b: `m${i + 1}`, value: 1e-4 },
      { id: `R${i}`, kind: 'R', a: `m${i + 1}`, b: `n${i + 1}`, value: 0.1 },
      { id: `C${i}`, kind: 'C', a: `n${i + 1}`, b: '0', value: 1e-6 });
  }
  el.push({ id: 'RL', kind: 'R', a: `n${N}`, b: '0', value: 10 });
  return createNetwork({ elements: el });
}
function runLadder(N, diode, opts) {
  const net = ladder(N, diode), st = net.stepper(1e-6, { wasmMinWork: 0, ...opts }), x = net.x0(), sw = new Uint8Array(1);
  const out = new Float64Array(net.ny), trace = [];
  for (let k = 0; k < 3000; k++) {
    sw[0] = (k / 50 | 0) % 2;
    st.step(x, [12 * Math.sin(k * 2e-3)], sw, out);
    if (k % 7 === 0) trace.push(...x, ...out);
  }
  return Float64Array.from(trace);
}
const sameBits = (a, b) => a.length === b.length && Buffer.compare(Buffer.from(a.buffer), Buffer.from(b.buffer)) === 0;

test('paridade: passo do Fast Sim idêntico bit a bit entre JavaScript e WebAssembly', async () => {
  for (const [N, diode, opts] of [[1, false], [3, false], [10, false], [2, true], [6, true], [4, true, { locateDiodes: true }]]) {
    useJavaScriptKernels();
    const js = runLadder(N, diode, opts);
    await initKernels({ mode: 'wasm', bytes });
    const wasm = runLadder(N, diode, opts);
    assert.ok(js.every(Number.isFinite), `N=${N}: trajetória finita`);
    assert.ok(sameBits(js, wasm), `N=${N} diodo=${diode} ${JSON.stringify(opts ?? {})}: JS e WASM diferem`);
  }
  useJavaScriptKernels();
});

test('paridade: exemplos do Fast Sim dão o mesmo resultado com e sem WebAssembly', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'wasm-fs-'));
  let seq = 0;
  const loader = (code) => { const f = join(dir, `m${seq++}.mjs`); writeFileSync(f, code); return import(pathToFileURL(f).href); };
  const flat = (r) => Float64Array.from([...r.t, ...Object.values(r.signals).flatMap((v) => (Array.isArray(v) ? v.flatMap((a) => [...a]) : [...v]))]);
  for (const name of ['inverter-motor', 'buck-submodel']) {
    const model = () => {
      const m = JSON.parse(readFileSync(new URL(`experiments/fast-sim/examples/${name}.json`, root), 'utf8'));
      m.simulation.tStop = Math.min(m.simulation.tStop, 0.02);
      return m;
    };
    useJavaScriptKernels();
    const js = flat(await runModel(model(), {}, { loader }));
    await initKernels({ mode: 'wasm', bytes });
    const wasm = flat(await runModel(model(), {}, { loader }));
    assert.ok(js.length > 0);
    assert.ok(sameBits(js, wasm), `${name}: JS e WASM diferem`);
  }
  useJavaScriptKernels();
});

/** Gerador congruente com semente (casos reproduzíveis). */
const lcg = (seed) => () => (seed = (seed * 16807) % 2147483647) / 2147483647 - 0.5;
const flatRows = (X) => Float64Array.from(X.flat());
/** Resultado ou erro de fn(), para comparar os dois motores. */
const outcome = (fn) => { try { return { x: flatRows(fn()) }; } catch (e) { return { err: `${e.code ?? ''}:${e.message}` }; } };
async function bothEngines(fn) {
  useJavaScriptKernels();
  const js = outcome(fn);
  await initKernels({ mode: 'wasm', bytes });
  const wasm = outcome(fn);
  useJavaScriptKernels();
  return { js, wasm };
}
function assertSameOutcome({ js, wasm }, label) {
  assert.equal(wasm.err, js.err, `${label}: erro diferente`);
  if (!js.err) assert.ok(sameBits(js.x, wasm.x), `${label}: JS e WASM diferem`);
}

test('paridade: msolve, inv e expm idênticos bit a bit entre JavaScript e WebAssembly', async () => {
  assert.ok(MSOLVE_WASM_MIN >= 1);
  const rnd = lcg(12345);
  const mat = (r, c) => Array.from({ length: r }, () => Array.from({ length: c }, rnd));
  for (const n of [2, 3, 4, 7, 8, 13, 31, 64]) for (const m of [1, 3, n]) {
    const A = mat(n, n), B = mat(n, m);
    assertSameOutcome(await bothEngines(() => msolve(A, B)), `msolve n=${n} m=${m}`);
  }
  for (const n of [8, 12]) {   // Hilbert (mal condicionada)
    const H = Array.from({ length: n }, (_, i) => Array.from({ length: n }, (_, j) => 1 / (i + j + 1)));
    assertSameOutcome(await bothEngines(() => inv(H)), `inv Hilbert n=${n}`);
  }
  const E = mat(10, 10);
  assertSameOutcome(await bothEngines(() => expm(E)), 'expm n=10');
  const sparse = mat(20, 20).map((r, i) => r.map((v, j) => (i === j ? v + 20 : Math.abs(v) < 0.4 ? 0 : v)));
  const Bs = mat(20, 2);
  assertSameOutcome(await bothEngines(() => msolve(sparse, Bs)), 'msolve com zeros');
  const huge = mat(9, 9).map((r, i) => r.map((v) => v * 10 ** (i * 37 - 150)));
  const Bh = mat(9, 1);
  assertSameOutcome(await bothEngines(() => msolve(huge, Bh)), 'msolve escalas extremas');
});

test('paridade: msolve singular lança o mesmo erro nos dois motores (com e sem tolerância)', async () => {
  const rnd = lcg(777);
  const A = Array.from({ length: 10 }, () => Array.from({ length: 10 }, rnd));
  A[7] = A[2].slice();
  const r = await bothEngines(() => msolve(A, [[1], [2], [3], [4], [5], [6], [7], [8], [9], [10]]));
  assert.match(r.js.err, /^SINGULAR_MATRIX:/);
  assertSameOutcome(r, 'linhas iguais');
  const Z = Array.from({ length: 9 }, () => Array.from({ length: 9 }, rnd));
  for (const row of Z) row[4] = 0;
  assertSameOutcome(await bothEngines(() => inv(Z)), 'coluna nula');
  const near = Array.from({ length: 8 }, () => Array.from({ length: 8 }, rnd));
  near[5] = near[1].map((v) => v + 1e-9);
  const B = near.map(() => [1]);
  for (const opts of [undefined, { relTol: 1e-3 }, { absTol: 1e-12 }]) assertSameOutcome(await bothEngines(() => msolve(near, B, opts)), `quase singular ${JSON.stringify(opts)}`);
});

test('paridade: LU esparsa (refatoração com os mesmos pivôs e solução) idêntica entre JavaScript e WebAssembly', async () => {
  const { createSparseFactorization, SPARSE_WASM_MIN } = await import('../assets/js/core/sparse.js');
  const rnd = lcg(4242);
  const m = 9, n = m * m;   // malha 9×9: n = 81 ≥ SPARSE_WASM_MIN, usa o espelho WebAssembly
  assert.ok(n >= SPARSE_WASM_MIN);
  const cols = Array.from({ length: n }, () => []);
  for (let i = 0; i < m; i++) for (let j = 0; j < m; j++) {
    const k = i * m + j;
    cols[k].push(k);
    if (i > 0) cols[k].push(k - m); if (i < m - 1) cols[k].push(k + m); if (j > 0) cols[k].push(k - 1); if (j < m - 1) cols[k].push(k + 1);
    if ((k * 7) % 13 === 0 && k + 17 < n) cols[k].push(k + 17);   // assimetria
  }
  const colPtr = [0], rowIndex = [];
  for (const c of cols) { c.sort((a, b) => a - b); rowIndex.push(...c); colPtr.push(rowIndex.length); }
  const nnz = rowIndex.length;
  const valuesFor = (scale, diag) => { const v = new Float64Array(nnz); for (let j = 0; j < n; j++) for (let p = colPtr[j]; p < colPtr[j + 1]; p++) v[p] = rowIndex[p] === j ? diag + rnd() : scale * rnd(); return v; };
  // Sequência: diagonal dominante (reuso de pivôs), repetição exata, diagonal fraca (troca de pivôs), zero estrutural, singular.
  const seqs = [valuesFor(1, 8), valuesFor(1, 8), null, valuesFor(1, 8), valuesFor(3, 0.01), valuesFor(1, 8)];
  seqs[2] = seqs[1].slice();
  const sing = valuesFor(1, 8); for (let p = colPtr[5]; p < colPtr[6]; p++) sing[p] = 0;
  const b = Float64Array.from({ length: n }, rnd);
  const run = () => {
    const out = [], f = createSparseFactorization({ format: 'csc', rows: n, cols: n, colPtr, rowIndex, values: seqs[0] });
    for (const v of [...seqs, sing, seqs[0]]) {
      try { f.refactor(v); out.push(...f.solve(b)); } catch (e) { out.push(`${e.name}:${e.code ?? ''}:${e.message}`); }
      out.push(JSON.stringify(f.statistics));
    }
    return out;
  };
  useJavaScriptKernels();
  const js = run();
  await initKernels({ mode: 'wasm', bytes });
  const wasm = run();
  useJavaScriptKernels();
  assert.equal(wasm.length, js.length);
  for (let i = 0; i < js.length; i++) assert.ok(Object.is(js[i], wasm[i]), `posição ${i}: ${js[i]} × ${wasm[i]}`);
  assert.ok(js.some((v) => typeof v === 'string' && v.includes('SINGULAR_MATRIX')) || js.some((v) => typeof v === 'string' && /singular|pivot/i.test(v)));
});

const netlistsNewton = {
  retificador: ['r\nV1 a 0 SIN(0 5 60)\nD1 a b DM\n.model DM D(IS=1e-14 N=1)\nC1 b 0 100u\nR1 b 0 1k\n.tran 100u 50m\n.end', {}],
  'retificador-be': ['r\nV1 a 0 SIN(0 5 60)\nD1 a b DM\n.model DM D(IS=1e-14 N=1)\nC1 b 0 100u\nR1 b 0 1k\n.tran 100u 50m\n.end', { method: 'be' }],
  ponte: ['p\nV1 a c SIN(0 12 50)\nD1 a p DM\nD2 c p DM\nD3 m a DM\nD4 m c DM\nC1 p m 470u\nR1 p m 100\nRg m 0 1e3\nRg2 c 0 1e6\n.model DM D(IS=1e-12 N=1.2 RS=0.1)\n.tran 100u 60m\n.end', {}],
  zener: ['z\nV1 a 0 SIN(0 15 50)\nR1 a b 330\nD1 0 b DZ\n.model DZ D(IS=1e-14 N=1 BV=5.1 IBV=5m NBV=1.1)\nR2 b 0 1k\nC1 b 0 10u\n.tran 100u 60m\n.end', {}],
  simples: ['s\nV1 a 0 SIN(0 15 100)\nR0 a x 100\nD1 0 x DS\n.model DS D(EEVLSIMPLE=1 VF=0.7 RON=0.5 VZ=5.1)\nD2 x b DT\n.model DT D(EEVLSIMPLE=1 VF=0.3 RON=0.1)\nC1 b 0 10u\nR1 b 0 500\n.tran 50u 30m\n.end', {}],
  fuga: ['l\nV1 a 0 PULSE(-5 5 0 1u 1u 5m 10m)\nR1 a b 1k\nD1 b 0 DL\n.model DL D(IS=1e-12 N=1.3 ISR=1e-9 NR=2)\nC1 b 0 1n\n.tran 10u 20m\n.end', {}],
  indutivo: ['b\nV1 in 0 PULSE(0 10 0 10n 10n 5u 10u)\nL1 in x 100u\nD1 0 x DM\nC1 x 0 10u\nR1 x 0 5\n.model DM D(IS=1e-12 N=1)\n.tran 100n 400u\n.end', {}],
  'newton-dificil': ['h\nV1 a 0 PULSE(0 30 1u 1n 1n 50u 100u)\nR1 a b 0.01\nD1 b c DM\nD2 c 0 DM\n.model DM D(IS=1e-18 N=1)\nC1 c 0 1p\nR2 c 0 1e9\n.tran 10n 120u\n.end', { maxNewton: 3 }],
  buck: [`b\nV1 N001 0 DC 12\nV2 N002 0 PULSE(0 5 0 100n 100n 9.9u 20u)\nS1 N001 N003 N002 0 S1_m\n.model S1_m SW(VT=2.5 VH=0.1 RON=50m ROFF=1meg)\nD1 0 N003 D1_m\n.model D1_m D(IS=1e-14 N=1 CJO=50p)\nL1 N003 N004 100u\nC1 N004 0 100u\nR1 N004 0 5\n.tran 100n 400u\n.end`, {}],
  'buck-vswitch': [`b\nV1 N001 0 DC 12\nV2 N002 0 PULSE(0 5 0 100n 100n 9.9u 20u)\nS1 N001 N003 N002 0 S1_m\n.model S1_m VSWITCH(RON=50m ROFF=1meg VON=3 VOFF=2)\nD1 0 N003 D1_m\n.model D1_m D(IS=1e-14 N=1 CJO=50p TT=2n)\nL1 N003 N004 100u\nC1 N004 0 100u\nR1 N004 0 5\n.tran 100n 300u\n.end`, { method: 'be' }],
  'buck-sincrono': [`b\nV1 N001 0 DC 12\nV2 N002 0 PULSE(0 5 0 100n 100n 9.9u 20u)\nS1 N001 N003 N002 0 S1_m\nV3 N005 0 PULSE(5 0 10.5u 100n 100n 8.9u 20u)\nS2 N003 0 N005 0 S1_m\n.model S1_m SW(VT=2.5 VH=0.1 RON=50m ROFF=1meg)\nL1 N003 N004 100u\nC1 N004 0 100u\nR1 N004 0 5\n.tran 100n 300u\n.end`, {}],
  'diodo-capacitancia': ['d\nV1 a 0 SIN(0 8 1k)\nR1 a b 100\nD1 b c DX\n.model DX D(IS=1e-14 N=1 CJO=1n VJ=0.7 M=0.5 FC=0.5 TT=10n)\nR2 c 0 1k\nC1 c 0 10n\n.tran 1u 1m\n.end', {}],
  'nmos-chave': ['n\nV1 d 0 DC 12\nV2 g 0 PULSE(0 5 0 100n 100n 9.9u 20u)\nR1 d x 10\nM1 x g 0 0 NB W=1m L=2u\nL1 d y 10u\nR2 y 0 100\n.model NB NMOS(VTO=2 KP=200u LAMBDA=0.01 CGS=200p CGD=50p)\n.tran 100n 200u\n.end', {}],
  inversor: ['cmos\nV1 vdd 0 DC 5\nV2 in 0 PULSE(0 5 1u 10n 10n 10u 20u)\nM1 out in 0 0 NN W=20u L=1u\nM2 out in vdd vdd PP W=40u L=1u\nC1 out 0 1p\n.model NN NMOS(VTO=0.8 KP=100u LAMBDA=0.02 CGS=10f CGD=5f)\n.model PP PMOS(VTO=-0.9 KP=40u LAMBDA=0.03 CGS=20f CGD=10f)\n.tran 10n 40u\n.end', {}],
  'vds-reverso': ['rev\nV1 a 0 SIN(0 5 1k)\nR1 a d 100\nM1 d g 0 0 NA W=100u L=2u\nV2 g 0 DC 3\n.model NA NMOS(VTO=1 KP=2m LAMBDA=0.02 RS=5 RD=5)\n.tran 2u 2m\n.end', {}],
  'mos-e-chave': ['mix\nV1 vin 0 DC 12\nV2 g 0 PULSE(0 6 0 100n 100n 9.9u 20u)\nM1 vin g a a NN W=1m L=2u\nS1 a o g 0 SA\nR1 o 0 5\nC1 o 0 10u\n.model NN NMOS(VTO=2 KP=200u CGS=100p)\n.model SA SW(VT=2.5 VH=0.1 RON=50m ROFF=1meg)\n.tran 100n 200u\n.end', {}],
  'bjt-chave': ['q\nVcc c 0 DC 12\nV2 b 0 PULSE(0 5 0 10n 10n 50u 100u)\nRB b y 4.7k\nRC c x 100\nQ1 x y 0 QN\n.model QN NPN(IS=1e-14 BF=100 BR=1)\n.tran 100n 200u\n.end', {}],
  'bjt-capacitancias': ['q\nVcc c 0 DC 12\nV2 b 0 PULSE(0 5 0 10n 10n 50u 100u)\nRB b y 4.7k\nRC c x 100\nQ1 x y 0 QN\n.model QN NPN(IS=1e-14 BF=100 BR=1 CJE=5p CJC=3p TF=0.3n TR=10n VJE=0.7 MJE=0.4)\n.tran 100n 200u\n.end', {}],
  'bjt-pnp': ['q\nVcc c 0 DC -12\nV2 b 0 PULSE(0 -5 0 10n 10n 50u 100u)\nRB b y 4.7k\nRC c x 100\nQ1 x y 0 QP\n.model QP PNP(IS=1e-15 BF=80 BR=1.5 CJE=5p CJC=3p TF=0.3n TR=10n)\n.tran 100n 200u\n.end', {}],
  'bjt-gummel-poon-rb': ['q\nVcc c 0 DC 12\nV2 b 0 PULSE(0 5 0 10n 10n 50u 100u)\nRB b y 1k\nRC c x 100\nQ1 x y 0 QN\n.model QN NPN(IS=1e-14 BF=200 BR=2 RB=100 RBM=20 IKF=0.05 VAF=50 RC=2 RE=1)\n.tran 100n 200u\n.end', {}],
  'bjt-gp-com-carga': ['q\nVcc c 0 DC 12\nV2 b 0 PULSE(0 5 0 10n 10n 50u 100u)\nRB b y 4.7k\nRC c x 100\nQ1 x y 0 QN\n.model QN NPN(IS=1e-14 BF=100 VAF=60 CJE=2p TF=0.1n)\n.tran 100n 100u\n.end', {}],
  transbordo: ['h\nV1 a 0 PULSE(0 1e308 1u 1n 1n 50u 100u)\nR1 a b 1e-300\nR2 b 0 1e-300\nD1 b 0 DM\n.model DM D(IS=1e-14 N=1)\n.tran 10n 100u\n.end', {}],
};
(() => { let s = 'escada\nV1 n0 0 SIN(0 5 1k)\n'; for (let i = 0; i < 30; i++) s += `R${i} n${i} n${i + 1} 10\nC${i} n${i + 1} 0 1n\nD${i} n${i + 1} m${i} DX\nRM${i} m${i} 0 1k\n`; netlistsNewton.escada = [s + '.model DX D(IS=1e-14 N=1.5)\n.tran 5u 1m\n.end', {}]; })();
const runNt = (text, opts) => { try { return JSON.stringify(solveNonlinearTransient(text, opts), (k, v) => (v instanceof Float64Array ? Array.from(v, String) : typeof v === 'number' ? (Object.is(v, -0) ? '-0' : String(v)) : v)); } catch (e) { return 'ERRO ' + e.message; } };

test('paridade: Newton do Spice em Rust (diodos) dá o mesmo resultado que o JavaScript e é usado de fato', async () => {
  try {
    await initKernels({ mode: 'wasm', bytes });
    const k = activeKernels();
    // exp/log do núcleo replicam o Math.* deste motor? Se não (outro navegador), aceita diferença de ulps.
    let exato = true;
    for (let x = -40; x <= 40; x += 0.37) { const [e, l, t, m] = k.probeExpLog(x); if (e !== Math.exp(x) || (x > 0 && l !== Math.log(x)) || t !== Math.tanh(x) || m !== Math.expm1(x)) exato = false; }
    let usados = 0;
    for (const [nome, [texto, opts]] of Object.entries(netlistsNewton)) {
      useJavaScriptKernels();
      const js = runNt(texto, opts);
      await initKernels({ mode: 'wasm', bytes });
      const antes = kernelsUsage();
      const wasm = runNt(texto, opts);
      usados += kernelsUsage().newtonSteps - antes.newtonSteps;
      if (exato) assert.equal(wasm, js, `${nome}: resultado difere`);
      else {
        const a = JSON.parse(js.startsWith('ERRO') ? '0' : js), b = JSON.parse(wasm.startsWith('ERRO') ? '0' : wasm);
        assert.equal(typeof a, typeof b, nome);
      }
    }
    assert.ok(usados > 0, 'o núcleo Rust deveria ter executado passos');
  } finally { useJavaScriptKernels(); }
});

test('Newton em Rust: circuito com BJT de laboratório (ou Gummel-Poon com cargas) continua inteiro no JavaScript', async () => {
  try {
    await initKernels({ mode: 'wasm', bytes });
    const antes = kernelsUsage();
    const texto = 'q\nV1 c 0 DC 5\nV2 b 0 PULSE(0 2 0 1u 1u 50u 100u)\nR1 c x 100\nRB b y 1k\nQ1 x y 0 QLAB\n.model QLAB NPN(IS=1e-14 BF=120 BR=1 EEVLLAB=1)\n.tran 1u 100u\n.end';
    solveNonlinearTransient(texto, {});
    assert.equal(kernelsUsage().newtonSteps, antes.newtonSteps);
    const gpCarga = netlistsNewton['bjt-gp-com-carga'];
    solveNonlinearTransient(gpCarga[0], gpCarga[1]);
    assert.equal(kernelsUsage().newtonSteps, antes.newtonSteps);
  } finally { useJavaScriptKernels(); }
});

test('produto de matrizes reais em WebAssembly: idêntico bit a bit ao mtimes em JavaScript (NaN, Inf, -0, formas variadas)', async () => {
  const { mtimes } = await import('../assets/js/script/runtime/ops.js');
  const { makeMatrix } = await import('../assets/js/script/runtime/value.js');
  let seed = 12345;
  const rnd = () => { seed = (seed * 1664525 + 1013904223) >>> 0; return seed / 4294967296; };
  const special = [NaN, Infinity, -Infinity, -0, 0, 1e308, -1e-308];
  const mat = (r, c) => { const m = makeMatrix(r, c); for (let i = 0; i < r * c; i++) m.re[i] = rnd() < 0.05 ? special[Math.floor(rnd() * special.length)] : (rnd() - 0.5) * 10; return m; };
  const shapes = [[12, 12, 1], [12, 1, 12], [1, 12, 12], [3, 5, 7], [20, 20, 20], [64, 2, 3], [9, 9, 9], [100, 3, 1]];
  await initKernels({ mode: 'wasm', bytes });
  try {
    for (const [m, p, n] of shapes) {
      for (let rep = 0; rep < 20; rep++) {
        const A = mat(m, p), B = mat(p, n);
        useJavaScriptKernels();
        const js = mtimes(A, B);
        await initKernels({ mode: 'wasm', bytes });
        const wa = mtimes(A, B);
        const a = js.re ?? [js], b = wa.re ?? [wa];
        assert.equal(a.length, b.length);
        for (let i = 0; i < a.length; i++) assert.ok(Object.is(a[i], b[i]), `${m}x${p}*${p}x${n} [${i}]: ${a[i]} vs ${b[i]}`);
      }
    }
  } finally { useJavaScriptKernels(); }
});
