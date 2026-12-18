// Hardens a compiled black-box controller module with Binaryen's own passes (no C source is read
// here, only the compiled .wasm): https://github.com/WebAssembly/binaryen, Apache-2.0, no runtime
// dependencies of its own. See this directory's README.md for the license audit and, importantly,
// for what this does and does not protect against: it removes names and local structure a reader
// would use, it does not encrypt or hide the algorithm from someone willing to disassemble it.
import binaryen from 'binaryen';

export const OBFUSCATION_LEVELS = Object.freeze(['none', 'strip']);

// `strip`/`strip-producers`/`strip-target-features`: drop the custom sections that carry function,
// local and producer names. `dce`/`vacuum`: remove dead code, so a reader has less to sift through.
// `reorder-functions`/`reorder-locals`/`merge-locals`: change the order and grouping a human would
// read top to bottom, without changing behavior.
const STRIP_PASSES = Object.freeze([
  'strip', 'strip-producers', 'strip-target-features',
  'dce', 'vacuum',
  'reorder-functions', 'reorder-locals', 'merge-locals',
]);

/**
 * Runs the Binaryen pass set for `level` over a compiled .wasm module and returns the resulting
 * bytes. `level`: 'none' (returns `wasmBytes` unchanged) or 'strip' (default elsewhere; the only
 * hardening level this first version offers — see README.md's roadmap for control-flow flattening
 * and constant encoding, left for a later iteration).
 *
 * Throws if the module fails Binaryen's own validation before or after the passes run: that is a
 * bug in this pipeline or an incompatible module, not an error in the user's C.
 */
export function obfuscate(wasmBytes, level = 'strip') {
  if (!OBFUSCATION_LEVELS.includes(level)) throw new RangeError(`obfuscate: unknown level '${level}' (expected ${OBFUSCATION_LEVELS.join(' | ')})`);
  if (level === 'none') return wasmBytes;
  const mod = binaryen.readBinary(wasmBytes);
  try {
    if (!mod.validate()) throw new Error('obfuscate: compiled module failed to validate before obfuscation');
    mod.runPasses([...STRIP_PASSES]);
    if (!mod.validate()) throw new Error('obfuscate: module failed to validate after obfuscation');
    return mod.emitBinary();
  } finally {
    mod.dispose();
  }
}
