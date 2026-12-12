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
  for (const name of ['memory', 'kernels_abi', 'kernels_alloc', 'kernels_free', 'ss_matvec']) {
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
  return Object.freeze({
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
