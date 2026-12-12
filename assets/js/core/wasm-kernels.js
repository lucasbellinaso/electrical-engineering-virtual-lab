/**
 * Kernels numéricos opcionais em WebAssembly, com o JavaScript como referência e fallback (docs/WASM-KERNELS.md).
 *
 * `initKernels()` é assíncrona e deve ser chamada uma vez (por exemplo no início de um Worker). Até lá, ou se o módulo
 * não puder ser usado (sem WebAssembly, CSP sem 'wasm-unsafe-eval' na thread principal, arquivo ausente ou de outra
 * versão), `activeKernels()` devolve null e os consumidores usam o próprio JavaScript. Os kernels reproduzem a mesma
 * ordem de operações do JavaScript: o resultado é idêntico bit a bit, qualquer que seja o motor.
 * @module core/wasm-kernels
 */

/** Campos u32 do cabeçalho do laço de Newton, na ordem de `Hdr` em native/kernels/src/newton.rs. */
const NEWTON_FIELDS = ['n', 'nodes', 'nnz', 'ndio', 'max_newton', 'base', 'cv', 'vals', 'rhs', 'const_base', 'x', 'vs', 'vsn', 'dio_i', 'dio_f', 'scal',
  'm_loaded', 'm_col_perm', 'm_perm', 'm_a_col_ptr', 'm_scatter', 'm_l_col_ptr', 'm_l_rows', 'm_l_values', 'm_u_col_ptr', 'm_u_rows', 'm_u_values',
  'm_nat_pos', 'm_prefix', 'm_zero_ptr', 'm_zero_rows', 'm_x', 'm_y', 'm_b', 'nsw', 'sw_i', 'sw_f', 'cap_f', 'dq', 'nfet', 'fet_i', 'fet_f', 'fs', 'fsn', 'nfc', 'fc_i', 'fc_f', 'nbjt', 'bjt_i', 'bjt_f', 'bs', 'bsn', 'nq', 'iter', 'resume', 'n_iters', 'n_fact'];
/** Parâmetros f64 por diodo, na ordem esperada por `nt_run` (F_* em newton.rs). */
export const DIODE_FIELDS = ['Is', 'n', 'isr', 'nr', 'Vt', 'gmin', 'bv', 'ibv', 'nbv', 'vf', 'ron', 'vz', 'vcrit', 'vcritRev', 'nVtLimit', 'nBVtLimit'];

/** Versão da interface esperada (`kernels_abi()` do módulo). */
export const KERNELS_ABI = 1;
const MODULE_URL = new URL('../../wasm/eevl-kernels.wasm', import.meta.url);

let active = null;
let status = Object.freeze({ engine: 'js', reason: 'not initialized' });

const usage = { newtonSessions: 0, newtonSteps: 0, newtonBailouts: 0, newtonSyncs: 0 };
/** Contadores de uso dos kernels do laço de Newton desde o carregamento do módulo (diagnóstico e testes). */
export const kernelsUsage = () => ({ ...usage });

/** Motor em uso: `{engine: 'wasm'|'js', reason?}`. */
export const kernelsStatus = () => status;
/** Kernels WebAssembly ativos, ou null (use o JavaScript). */
export const activeKernels = () => active;

/**
 * Carrega o módulo. `mode`: 'auto' (padrão: WebAssembly se possível, senão JavaScript), 'js' (força o JavaScript)
 * ou 'wasm' (exige o WebAssembly: lança se não puder usar). `bytes` dispensa o `fetch` (Node, testes).
 * Nunca lança em 'auto'. @returns {Promise<{engine:string, reason?:string}>}
 */
export async function initKernels({ mode = 'auto', bytes = null } = {}) {
  if (mode !== 'auto' && mode !== 'js' && mode !== 'wasm') throw new RangeError(`initKernels: modo inválido '${mode}'`);
  active = null;
  if (mode === 'js') { status = Object.freeze({ engine: 'js', reason: 'forced' }); return status; }
  try {
    if (typeof WebAssembly !== 'object' || typeof WebAssembly.instantiate !== 'function') throw new Error('WebAssembly unavailable');
    const src = bytes ?? await (await fetch(MODULE_URL)).arrayBuffer();
    const { instance } = await WebAssembly.instantiate(src, { env: { pow: Math.pow } });
    active = wrap(instance.exports);
    status = Object.freeze({ engine: 'wasm' });
  } catch (e) {
    active = null;
    status = Object.freeze({ engine: 'js', reason: String(e?.message ?? e) });
    if (mode === 'wasm') throw e;
  }
  return status;
}

/** Volta ao JavaScript (testes e comparação). */
export function useJavaScriptKernels() { active = null; status = Object.freeze({ engine: 'js', reason: 'forced' }); }

function wrap(ex) {
  for (const name of ['memory', 'kernels_abi', 'kernels_alloc', 'kernels_free', 'ss_matvec', 'mm_real', 'gj_solve', 'sp_refactor', 'sp_solve', 'nt_run', 'nt_hdr_words', 'nt_exp', 'nt_log', 'nt_tanh', 'nt_expm1', 'nt_pow']) {
    if (!(name in ex)) throw new Error(`WebAssembly kernels: export '${name}' ausente`);
  }
  const abi = ex.kernels_abi();
  if (abi !== KERNELS_ABI) throw new Error(`WebAssembly kernels: interface ${abi}, esperada ${KERNELS_ABI}`);
  // Vista da memória linear, refeita quando a memória cresce (o ArrayBuffer anterior fica desanexado).
  let buf = null, heap = null;
  const mem = () => { if (ex.memory.buffer !== buf) { buf = ex.memory.buffer; heap = new Float64Array(buf); } return heap; };
  // Matrizes constantes (Ad, Bd do cache de topologias) copiadas uma vez para a memória linear; liberadas quando o
  // Float64Array do JavaScript é coletado. Requisito: o consumidor nunca altera o array depois de usá-lo aqui.
  const mirrors = new WeakMap();
  const registry = typeof FinalizationRegistry === 'function' ? new FinalizationRegistry(({ p, n }) => ex.kernels_free(p, n)) : null;
  const scratch = registry && new FinalizationRegistry((list) => { for (const [p, n] of list) ex.kernels_free(p, n); });
  const ptrOf = (a) => {
    let p = mirrors.get(a);
    if (p === undefined) {
      p = ex.kernels_alloc(a.length);
      mem().set(a, p / 8);
      mirrors.set(a, p);
      if (registry) registry.register(a, { p, n: a.length });
    }
    return p;
  };
  // Área de trabalho reutilizada pelos solvers (cresce quando preciso; em f64).
  let work = 0, workLen = 0;
  const workArea = (len) => {
    if (len > workLen) {
      if (workLen) ex.kernels_free(work, workLen);
      workLen = Math.max(len, workLen * 2);
      work = ex.kernels_alloc(workLen);
    }
    return work;
  };
  const handles = registry && new FinalizationRegistry((h) => { if (h.len) ex.kernels_free(h.ptr, h.len); });
  // Área própria do produto de matrizes (cresce quando preciso).
  let mmPtr = 0, mmLen = 0;
  return Object.freeze({
    /**
     * Produto real out = A·B (A m×p, B p×n, column-major, Float64Array de pelo menos m·p, p·n e m·n elementos) em
     * WebAssembly, na mesma ordem de laços e de somas de `mtimes` (script/runtime/ops.js): idêntico bit a bit.
     */
    matmulReal(A, B, m, p, n, out) {
      const na = m * p, nb = p * n, no = m * n, need = na + nb + no;
      if (need > mmLen) {
        if (mmLen) ex.kernels_free(mmPtr, mmLen);
        mmLen = Math.max(need, mmLen * 2);
        mmPtr = ex.kernels_alloc(mmLen);
      }
      const heap = mem(), base = mmPtr / 8;
      heap.set(na === A.length ? A : A.subarray(0, na), base);
      heap.set(nb === B.length ? B : B.subarray(0, nb), base + na);
      ex.mm_real(m, p, n, mmPtr, mmPtr + na * 8, mmPtr + (na + nb) * 8);
      out.set(heap.subarray(base + na + nb, base + need));
    },
    /**
     * Espelho de uma LU esparsa Gilbert–Peierls (spice-ts) para refatorar com os mesmos pivôs e resolver em WebAssembly
     * (core/sparse.js). `load(s, colPtr)` copia a estrutura e os fatores de um GilbertPeierlsSolver recém-fatorado;
     * `refactor(values)` devolve false quando os pivôs não valem mais (o chamador refaz a fatoração completa em
     * JavaScript e chama `load` de novo); `solve(b, out)` escreve a solução em `out` e devolve -1, ou a coluna original
     * do pivô em que ela estourou. Resultados idênticos bit a bit aos do JavaScript.
     */
    sparseLU() {
      const h = { ptr: 0, len: 0 };   // um bloco da memória linear com todos os arrays
      let L = null;                   // deslocamentos (em bytes) e tamanhos da última carga
      const self = {
        load(s, aColPtr) {
          const n = s.n, nnzA = aColPtr[n], nnzL = s.lColPtr[n], nnzU = s.uColPtr[n], nz = s.zeroPtr[n];
          const ints = [['colPerm', n], ['perm', n], ['aColPtr', n + 1], ['scatter', nnzA], ['lColPtr', n + 1], ['lRows', nnzL],
            ['uColPtr', n + 1], ['uRows', nnzU], ['natPos', n], ['prefix', n], ['zeroPtr', n + 1], ['zeroRows', nz]];
          const dbls = [['aValues', nnzA], ['lValues', nnzL], ['uValues', nnzU], ['x', n], ['y', n], ['b', n]];
          let slots = 0;
          const at = {};
          for (const [k, len] of dbls) { at[k] = slots * 8; slots += len; }
          let bytes = slots * 8;
          for (const [k, len] of ints) { at[k] = bytes; bytes += 4 * len; }
          const need = Math.ceil(bytes / 8) || 1;
          if (need > h.len) { if (h.len) ex.kernels_free(h.ptr, h.len); h.len = 0; h.ptr = ex.kernels_alloc(need); h.len = need; }
          for (const k in at) at[k] += h.ptr;
          const buf = ex.memory.buffer;
          const put32 = (k, src, len) => new Int32Array(buf, at[k], len).set(src.subarray(0, len));
          put32('colPerm', s.colPerm, n); put32('perm', s.perm, n); put32('aColPtr', aColPtr, n + 1); put32('scatter', s.scatterPos, nnzA);
          put32('lColPtr', s.lColPtr, n + 1); put32('lRows', s.lRows, nnzL); put32('uColPtr', s.uColPtr, n + 1); put32('uRows', s.uRows, nnzU);
          put32('natPos', s.natPos, n); put32('prefix', s.pivotPrefix, n); put32('zeroPtr', s.zeroPtr, n + 1); put32('zeroRows', s.zeroRows, nz);
          new Float64Array(buf, at.lValues, nnzL).set(s.lValues.subarray(0, nnzL));
          new Float64Array(buf, at.uValues, nnzU).set(s.uValues.subarray(0, nnzU));
          L = { n, nnzA, at, threshold: s.pivotThreshold };
        },
        refactor(values) {
          const { n, nnzA, at, threshold } = L;
          mem().set(values.subarray ? values.subarray(0, nnzA) : values, at.aValues / 8);
          return ex.sp_refactor(n, at.colPerm, at.aColPtr, at.aValues, at.scatter, at.lColPtr, at.lRows, at.lValues, at.uColPtr,
            at.uRows, at.uValues, at.natPos, at.prefix, at.zeroPtr, at.zeroRows, at.x, threshold) === 1;
        },
        /** Ponteiros (bytes) e tamanhos do espelho carregado, para o laço de Newton do WebAssembly (`spiceNewton`). */
        table() { return L && { n: L.n, nnzA: L.nnzA, threshold: L.threshold, at: L.at }; },
        dispose() { if (h.len) { ex.kernels_free(h.ptr, h.len); h.len = 0; } L = null; },
        solve(b, out) {
          const { n, at } = L;
          let hp = mem();
          const ob = at.b / 8;
          for (let i = 0; i < n; i++) hp[ob + i] = b[i];
          const col = ex.sp_solve(n, at.perm, at.colPerm, at.lColPtr, at.lRows, at.lValues, at.uColPtr, at.uRows, at.uValues, at.y, at.b);
          hp = mem();
          for (let i = 0; i < n; i++) out[i] = hp[ob + i];
          return col;
        },
      };
      if (handles) handles.register(self, h);
      return self;
    },
    /**
     * Laço de Newton do transiente SPICE para circuitos com elementos lineares e diodos (fase 5a; ver `nt_run` em
     * native/kernels/src/newton.rs). `cfg`: {n, nodes, nnz, maxNewton, base, cv (valores de A em CSC), diodes: [{p, n, pp, nn, pn, np,
     * simple, f: 16 parâmetros em DIODE_FIELDS}], vntol, abstol, reltol, mirror (de `sparseLU()`), sync(values) (fatoração
     * completa do vendor em JavaScript; recarrega o espelho; lança como o vendor)}. Devolve a sessão; `step()` roda um
     * passo e `dispose()` libera a memória. Resultados idênticos bit a bit aos do JavaScript.
     */
    /** exp/log do núcleo Rust (réplicas do V8), para o teste verificar se coincidem com Math.exp/Math.log deste motor. */
    probeExpLog: (x) => [ex.nt_exp(x), ex.nt_log(x), ex.nt_tanh(x), ex.nt_expm1(x)],
    spiceNewton(cfg) {
      if (ex.nt_hdr_words() !== NEWTON_FIELDS.length) throw new Error('WebAssembly kernels: cabeçalho do laço de Newton incompatível');
      const { n, nnz } = cfg, nd = cfg.diodes.length;
      const ns = (cfg.switches ?? []).length;
      const nf = (cfg.fets ?? []).length, nfc = (cfg.fetCaps ?? []).length, nb = (cfg.bjts ?? []).length, nq = cfg.nq ?? nd + nfc;
      const f64Parts = [['swF', 12 * ns], ['capF', 10 * nd], ['dq', nq], ['bjtF', 39 * nb], ['bs', 2 * nb], ['bsn', 2 * nb], ['fetF', 5 * nf], ['fs', 2 * nf], ['fsn', 2 * nf], ['fcF', nfc], ['base', nnz], ['cv', nnz], ['vals', nnz], ['rhs', n], ['constBase', n], ['x', n], ['vs', nd], ['vsn', nd], ['dioF', 16 * nd], ['scal', 5]];
      const i32Parts = [['bjtI', 26 * nb], ['fetI', 9 * nf], ['fcI', 6 * nfc], ['swI', 12 * ns], ['dioI', 7 * nd], ['hdr', NEWTON_FIELDS.length]];
      let slots = 0;
      const off = {};
      for (const [k, len] of f64Parts) { off[k] = slots * 8; slots += len; }
      let bytes = slots * 8;
      for (const [k, len] of i32Parts) { off[k] = bytes; bytes += 4 * len; }
      const need = Math.ceil(bytes / 8) || 1;
      const ptr = ex.kernels_alloc(need);
      for (const k in off) off[k] += ptr;
      const f64v = (k, len) => new Float64Array(ex.memory.buffer, off[k], len);
      const hdrv = () => new Uint32Array(ex.memory.buffer, off.hdr, NEWTON_FIELDS.length);
      f64v('base', nnz).set(cfg.base);
      f64v('cv', nnz).set(cfg.cv);
      const di = new Int32Array(ex.memory.buffer, off.dioI, 7 * nd), df = f64v('dioF', 16 * nd);
      cfg.diodes.forEach((d, k) => { di.set([d.p, d.n, d.pp, d.nn, d.pn, d.np, d.simple ? 1 : 0], 7 * k); df.set(d.f, 16 * k); });
      const swI = new Int32Array(ex.memory.buffer, off.swI, 12 * ns), swF = f64v('swF', 12 * ns);
      (cfg.switches ?? []).forEach((w, k) => { swI.set(w.i, 12 * k); swF.set(w.f, 12 * k); });
      const capF = f64v('capF', 10 * nd);
      cfg.diodes.forEach((d, k) => { if (d.cap) capF.set(d.cap, 10 * k); });
      const fetI = new Int32Array(ex.memory.buffer, off.fetI, 9 * nf), fetF = f64v('fetF', 5 * nf);
      (cfg.fets ?? []).forEach((m, k) => { fetI.set(m.i, 9 * k); fetF.set(m.f, 5 * k); });
      const fcI = new Int32Array(ex.memory.buffer, off.fcI, 6 * nfc), fcF = f64v('fcF', nfc);
      (cfg.fetCaps ?? []).forEach((c, k) => { fcI.set(c.i, 6 * k); fcF[k] = c.c; });
      const bjtI = new Int32Array(ex.memory.buffer, off.bjtI, 26 * nb), bjtF = f64v('bjtF', 39 * nb);
      (cfg.bjts ?? []).forEach((q, k) => { bjtI.set(q.i, 26 * k); bjtF.set(q.f, 39 * k); });
      const H = {};
      NEWTON_FIELDS.forEach((name, i) => { H[name] = i; });
      {
        const hv = hdrv();
        hv[H.n] = n; hv[H.nodes] = cfg.nodes; hv[H.nnz] = nnz; hv[H.ndio] = nd; hv[H.max_newton] = cfg.maxNewton;
        for (const k of ['base', 'cv', 'vals', 'rhs', 'x', 'vs', 'vsn', 'scal']) hv[H[k]] = off[k];
        hv[H.nbjt] = nb; hv[H.bjt_i] = off.bjtI; hv[H.bjt_f] = off.bjtF; hv[H.bs] = off.bs; hv[H.bsn] = off.bsn; hv[H.nq] = nq; hv[H.nfet] = nf; hv[H.fet_i] = off.fetI; hv[H.fet_f] = off.fetF; hv[H.fs] = off.fs; hv[H.fsn] = off.fsn; hv[H.nfc] = nfc; hv[H.fc_i] = off.fcI; hv[H.fc_f] = off.fcF; hv[H.cap_f] = off.capF; hv[H.dq] = off.dq; hv[H.nsw] = ns; hv[H.sw_i] = off.swI; hv[H.sw_f] = off.swF; hv[H.const_base] = off.constBase; hv[H.dio_i] = off.dioI; hv[H.dio_f] = off.dioF;
      }
      const loadMirror = () => {
        const t = cfg.mirror.table();
        if (!t || t.n !== n || t.nnzA !== nnz) throw new Error('WebAssembly kernels: espelho da LU incompatível');
        const hv = hdrv(), a = t.at;
        const map = { m_col_perm: 'colPerm', m_perm: 'perm', m_a_col_ptr: 'aColPtr', m_scatter: 'scatter', m_l_col_ptr: 'lColPtr', m_l_rows: 'lRows',
          m_l_values: 'lValues', m_u_col_ptr: 'uColPtr', m_u_rows: 'uRows', m_u_values: 'uValues', m_nat_pos: 'natPos', m_prefix: 'prefix',
          m_zero_ptr: 'zeroPtr', m_zero_rows: 'zeroRows', m_x: 'x', m_y: 'y', m_b: 'b' };
        for (const k in map) hv[H[k]] = a[map[k]];
        hv[H.m_loaded] = 1;
        f64v('scal', 5)[4] = t.threshold;
      };
      let disposed = false;
      usage.newtonSessions++;
      return {
        /**
         * Um passo de Newton. `x` estado no início do passo (Float64Array), `Cx`, `b` (do início), `bNew` (do fim), `Gx`, `fnl`
         * os vetores do estado e `alpha`, `trap` como em newtonStep. Devolve {status, x?, error?, iterations, factorizations} com
         * status 'converged' | 'newton' (sem convergência em maxNewton iterações) | 'sync-error' (a fatoração completa
         * lançou `error`) | 'bailout' (refazer o passo em JavaScript, que reproduz erros e casos raros).
         */
        step({ x, Cx, b, bNew, Gx, fnl, alpha, trap, q }) {
          if (disposed) throw new Error('WebAssembly kernels: sessão encerrada');
          const cb = f64v('constBase', n);
          for (let i = 0; i < n; i++) cb[i] = bNew[i] + alpha * Cx[i];
          if (trap) for (let i = 0; i < n; i++) cb[i] += b[i] - Gx[i] - fnl[i];
          f64v('x', n).set(x);
          if (nq > 0) { const dq = f64v('dq', nq); for (let k = 0; k < nq; k++) dq[k] = q ? q[k] : 0; }
          const sc = f64v('scal', 5);
          sc[0] = alpha; sc[1] = cfg.vntol; sc[2] = cfg.abstol; sc[3] = cfg.reltol;
          let hv = hdrv();
          hv[H.iter] = 0; hv[H.resume] = 0; hv[H.n_iters] = 0; hv[H.n_fact] = 0;
          const result = (status, extra) => { hv = hdrv(); return { status, iterations: hv[H.n_iters], factorizations: hv[H.n_fact], ...extra }; };
          usage.newtonSteps++;
          for (;;) {
            const code = ex.nt_run(off.hdr);
            if (code === 0) { const out = new Float64Array(n); out.set(f64v('x', n)); return result('converged', { x: out }); }
            if (code === 1) return result('newton');
            if (code === 3) { usage.newtonBailouts++; return result('bailout'); }
            usage.newtonSyncs++;
            // 2: pivôs inválidos (ou primeira iteração): fatoração completa do vendor sobre os valores montados
            try { cfg.sync(f64v('vals', nnz)); } catch (error) { return result('sync-error', { error }); }
            try { loadMirror(); } catch { return result('bailout'); }
            hdrv()[H.resume] = 1;
          }
        },
        dispose() { if (!disposed) { disposed = true; ex.kernels_free(ptr, need); } },
      };
    },
    /**
     * Resolve A X = B por Gauss–Jordan com pivotamento parcial, igual a `kmsolve` de core/matrix.js (resultado
     * idêntico bit a bit). A n×n e B n×m como arrays de linhas, já validados. Devolve X (arrays de linhas) ou null se
     * algum pivô tem módulo ≤ tol (o chamador lança o erro de matriz singular).
     */
    gaussJordan(A, B, tol) {
      const n = A.length, m = B[0].length, w = n + m;
      const nm = n * w, offLen = (n + 1) >> 1;   // `off` (u32) ocupa n/2 f64
      const pM = workArea(nm + offLen + n * m), pOff = pM + nm * 8, pX = pOff + offLen * 8;
      let h = mem();
      for (let i = 0, o = pM / 8; i < n; i++, o += w) {
        const a = A[i], b = B[i];
        for (let j = 0; j < n; j++) h[o + j] = a[j];
        for (let j = 0; j < m; j++) h[o + n + j] = b[j];
      }
      if (ex.gj_solve(n, m, pM, pOff, pX, tol) !== 0) return null;
      h = mem();
      const X = new Array(n);
      for (let i = 0, o = pX / 8; i < n; i++, o += m) {
        const row = new Array(m);
        for (let j = 0; j < m; j++) row[j] = h[o + j];
        X[i] = row;
      }
      return X;
    },
    /**
     * Passo do espaço de estados para um sistema nx×nu (mesma conta de fastsim/network.js). Devolve
     * `(Ad, Bd, x, u, xn) => void`, com Ad nx×nx e Bd nx×(nu+1) por linhas, constantes (Float64Array).
     */
    stateSpace(nx, nu) {
      const px = ex.kernels_alloc(nx), pu = ex.kernels_alloc(nu), pxn = ex.kernels_alloc(nx);
      const ox = px / 8, ou = pu / 8, oxn = pxn / 8;
      const fn = (Ad, Bd, x, u, xn) => {
        const pa = ptrOf(Ad), pb = ptrOf(Bd);
        let h = mem();
        for (let i = 0; i < nx; i++) h[ox + i] = x[i];
        for (let j = 0; j < nu; j++) h[ou + j] = u[j];
        ex.ss_matvec(nx, nu, pa, pb, px, pu, pxn);
        h = mem();
        for (let i = 0; i < nx; i++) xn[i] = h[oxn + i];
      };
      if (scratch) scratch.register(fn, [[px, nx], [pu, nu], [pxn, nx]]);   // vetores de trabalho liberados com a função
      return fn;
    },
  });
}
