/**
 * Kernels numéricos opcionais em WebAssembly, com o JavaScript como referência e fallback (docs/WASM-KERNELS.md).
 *
 * `initKernels()` é assíncrona e deve ser chamada uma vez (por exemplo no início de um Worker). Até lá, ou se o módulo
 * não puder ser usado (sem WebAssembly, CSP sem 'wasm-unsafe-eval' na thread principal, arquivo ausente ou de outra
 * versão), `activeKernels()` devolve null e os consumidores usam o próprio JavaScript. Os kernels reproduzem a mesma
 * ordem de operações do JavaScript: o resultado é idêntico bit a bit, qualquer que seja o motor.
 * @module core/wasm-kernels
 */

/** Versão da interface esperada (`kernels_abi()` do módulo). */
export const KERNELS_ABI = 1;
const MODULE_URL = new URL('../../wasm/eevl-kernels.wasm', import.meta.url);

let active = null;
let status = Object.freeze({ engine: 'js', reason: 'not initialized' });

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
    const { instance } = await WebAssembly.instantiate(src, {});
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
  for (const name of ['memory', 'kernels_abi', 'kernels_alloc', 'kernels_free', 'ss_matvec', 'gj_solve', 'sp_refactor', 'sp_solve']) {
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
  return Object.freeze({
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
