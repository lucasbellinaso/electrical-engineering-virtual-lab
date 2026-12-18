// Shared hardening of a compiled black-box controller (.wasm) with Binaryen's own passes.
// Used by the Node CLI (`tools/blackbox-wasm/`) and by the browser page (in a Worker); the caller
// supplies the already-loaded `binaryen` object, so this module has no import of its own and the
// same pass list and validation run in both places. No C source is read here, only compiled bytes.
//
// What it does and does not protect against (see tools/blackbox-wasm/README.md): it removes names
// and local structure a reader would use, it does not encrypt or hide the algorithm from someone
// willing to disassemble the module.
export const OBFUSCATION_LEVELS = Object.freeze(['none', 'strip']);

// `strip`/`strip-producers`/`strip-target-features`: drop the custom sections that carry function,
// local and producer names. `dce`/`vacuum`: remove dead code. `reorder-functions`/`reorder-locals`/
// `merge-locals`: change the order and grouping a human would read, without changing behavior.
export const STRIP_PASSES = Object.freeze([
  'strip', 'strip-producers', 'strip-target-features',
  'dce', 'vacuum',
  'reorder-functions', 'reorder-locals', 'merge-locals',
]);

/**
 * Runs the pass set for `level` over compiled .wasm bytes with the given `binaryen` object and
 * returns the resulting bytes. `level`: 'none' (returns `wasmBytes` unchanged) or 'strip'.
 * Throws if the module fails Binaryen's validation before or after the passes: a bug in this
 * pipeline or an incompatible module, not an error in the user's C.
 */
export function harden(binaryen, wasmBytes, level = 'strip') {
  if (!OBFUSCATION_LEVELS.includes(level)) throw new RangeError(`harden: unknown level '${level}' (expected ${OBFUSCATION_LEVELS.join(' | ')})`);
  if (level === 'none') return wasmBytes;
  if (typeof binaryen?.readBinary !== 'function') throw new TypeError('harden: a loaded binaryen object is required');
  const mod = binaryen.readBinary(wasmBytes);
  try {
    if (!mod.validate()) throw new Error('harden: compiled module failed to validate before hardening');
    mod.runPasses([...STRIP_PASSES]);
    if (!mod.validate()) throw new Error('harden: module failed to validate after hardening');
    return mod.emitBinary();
  } finally {
    mod.dispose();
  }
}
