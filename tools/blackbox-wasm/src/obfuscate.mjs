// Hardens a compiled black-box controller module with Binaryen's own passes (no C source is read
// here, only the compiled .wasm): https://github.com/WebAssembly/binaryen, Apache-2.0, no runtime
// dependencies of its own. The pass list and validation live in the shared module
// `assets/js/c-compiler/harden.js` (also used by the browser page); this file only supplies the
// npm `binaryen` package. See this directory's README.md for the license audit and for what this
// does and does not protect against.
import binaryen from 'binaryen';
import { harden, OBFUSCATION_LEVELS } from '../../../assets/js/c-compiler/harden.js';

export { OBFUSCATION_LEVELS };

/** `level`: 'none' (returns `wasmBytes` unchanged) or 'strip' (default). */
export function obfuscate(wasmBytes, level = 'strip') {
  return harden(binaryen, wasmBytes, level);
}
