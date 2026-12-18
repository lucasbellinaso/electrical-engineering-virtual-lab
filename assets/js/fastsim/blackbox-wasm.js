// Black-box controller modules (.wasm without C source): structure check and step-by-step comparison.
// Shared by the C → Wasm page (it checks what it is about to hand over) and, later, by the Fast Sim block that imports such a
// module. The contract is the one of the Simple C Function (`simpleCExports` + `memory`, no imports); see simple-c.js.
// Both functions need the global `WebAssembly` and compile the bytes synchronously: call them from a Worker, never from the page.
import {simpleCExports} from './simple-c.js';

export const BLACKBOX_MAX_PORTS = 16;
const SECTION_START = 8;

/** Reads an unsigned LEB128; returns [value, nextOffset]. */
function leb(bytes, offset) {
  let value = 0, shift = 0;
  for (;;) {
    if (offset >= bytes.length || shift > 28) throw new RangeError('bad LEB128');
    const b = bytes[offset++]; value += (b & 0x7f) * 2 ** shift; shift += 7;
    if (!(b & 0x80)) return [value, offset];
  }
}
/** True when the binary has a start section (id 8): the module would run code at instantiation. */
function hasStartSection(bytes) {
  let at = 8;
  while (at < bytes.length) {
    const id = bytes[at++]; let size; [size, at] = leb(bytes, at);
    if (id === SECTION_START) return true;
    at += size;
  }
  return false;
}

/**
 * Checks a compiled module against the black-box contract.
 * Returns {ok, problems, exports, imports, size}; each problem is {code, name?} with code one of
 * 'invalid-module' | 'missing-export' | 'missing-memory' | 'has-imports' | 'has-start'.
 */
export function inspectBlackBoxModule(bytes) {
  bytes = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
  let module;
  try { module = new WebAssembly.Module(bytes); }
  catch (error) { return {ok: false, problems: [{code: 'invalid-module', message: String(error?.message ?? error)}], exports: [], imports: [], size: bytes.length}; }
  const exports = WebAssembly.Module.exports(module), imports = WebAssembly.Module.imports(module), problems = [];
  for (const name of simpleCExports) if (!exports.some(e => e.name === name && e.kind === 'function')) problems.push({code: 'missing-export', name});
  if (!exports.some(e => e.name === 'memory' && e.kind === 'memory')) problems.push({code: 'missing-memory'});
  if (imports.length) problems.push({code: 'has-imports', name: imports.map(i => `${i.module}.${i.name}`).join(', ')});
  try { if (hasStartSection(bytes)) problems.push({code: 'has-start'}); } catch { problems.push({code: 'invalid-module'}); }
  return {ok: problems.length === 0, problems, exports, imports, size: bytes.length};
}

async function instantiateController(bytes, nin, nout) {
  const {exports: e} = await WebAssembly.instantiate(await WebAssembly.compile(bytes), {});
  const inPtr = e.__eevl_inputs(), outPtr = e.__eevl_outputs(), size = e.memory.buffer.byteLength;
  for (const [ptr, n] of [[inPtr, nin], [outPtr, nout]]) {
    if (!Number.isInteger(ptr) || ptr % 4 !== 0 || ptr < 0 || ptr + 4 * n > size) throw new RangeError('bad-pointer');
  }
  return {e, inPtr: inPtr / 4, outPtr: outPtr / 4};
}

// Small deterministic PRNG (mulberry32), inputs in [-10, 10).
function prng(seed) {
  return () => {
    seed = (seed + 0x6D2B79F5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return (((t ^ (t >>> 14)) >>> 0) / 4294967296) * 20 - 10;
  };
}

/**
 * Runs two modules (typically the raw and the hardened one) for `steps` steps with the same pseudo-random inputs and compares
 * every output bit by bit. `nin`/`nout` (1–16) are the number of inputs and outputs the controller uses (the contract does not carry them).
 * Returns {same, steps, firstDifference: {step, output, a, b} | null}. Rejects with RangeError('bad-pointer') when a pointer leaves the memory.
 */
export async function compareBlackBoxModules(a, b, {nin, nout, steps = 500, seed = 12345} = {}) {
  for (const n of [nin, nout]) if (!Number.isInteger(n) || n < 1 || n > BLACKBOX_MAX_PORTS) throw new RangeError(`ports must be an integer in 1–${BLACKBOX_MAX_PORTS}`);
  const [A, B] = [await instantiateController(a, nin, nout), await instantiateController(b, nin, nout)];
  const rand = prng(seed);
  for (let step = 0; step < steps; step++) {
    const x = Float32Array.from({length: nin}, rand);
    for (const m of [A, B]) { new Float32Array(m.e.memory.buffer).set(x, m.inPtr); m.e.__eevl_step(); }
    const ya = new Uint32Array(A.e.memory.buffer, A.outPtr * 4, nout), yb = new Uint32Array(B.e.memory.buffer, B.outPtr * 4, nout);
    for (let k = 0; k < nout; k++) {
      if (ya[k] !== yb[k]) {
        const f = (u) => new Float32Array(new Uint32Array([u]).buffer)[0];
        return {same: false, steps: step + 1, firstDifference: {step, output: k, a: f(ya[k]), b: f(yb[k])}};
      }
    }
  }
  return {same: true, steps, firstDifference: null};
}
