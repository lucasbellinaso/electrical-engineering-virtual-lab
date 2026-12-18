// Compiles a black-box Fast Sim controller's C sources to a raw (unobfuscated) .wasm module.
//
// Reuses the project's own WCC compiler as-is: the same pinned, provenance-checked binary and
// sysroot that `assets/js/c-compiler/` already loads in the browser (see
// `docs/C-COMPILER.md` and `assets/vendor/wcc/README.md`), and the same compilation core
// (`assets/js/c-compiler/compile-core.js`), just invoked from Node instead of a Worker. No part of
// the compiler changes; only where it runs does.
//
// This tool is deliberately outside `assets/` and `experiments/fast-sim/`: the Fast Sim page never
// imports it, and a manufacturer's C source never has to leave their machine to reach the site.
import { readFileSync } from 'node:fs';
import { compileWithWcc } from '../../../assets/js/c-compiler/compile-core.js';

const WCC_DIR = new URL('../../../assets/vendor/wcc/1/', import.meta.url);

let cachedResources = null;
function loadWccResources() {
  if (!cachedResources) {
    const wasmBytes = readFileSync(new URL('cc.wasm', WCC_DIR));
    const sysroot = JSON.parse(readFileSync(new URL('sysroot.json', WCC_DIR), 'utf8'));
    cachedResources = { wasmBytes, sysroot };
  }
  return cachedResources;
}

/**
 * Compiles a black-box controller project to a raw .wasm module.
 *
 * `files`: map of relative `.c`/`.h` paths to source text (same shape `createCCompiler().compile`
 * takes in the browser). `entryPoints`: exported function names; for the Fast Sim black-box
 * controller contract this is `['__eevl_inputs', '__eevl_outputs', '__eevl_step']` (see
 * `assets/js/fastsim/simple-c.js:simpleCExports` and `README.md` in this directory).
 *
 * Throws with the compiler's stderr on a failed compile. Returns the compiled module as bytes
 * (`Uint8Array`); it is not obfuscated yet — see `obfuscate.mjs`.
 */
export async function compileBlackBox({ files, entryPoints }) {
  if (!entryPoints?.length) throw new Error('compileBlackBox: entryPoints is required (the contract\'s exported function names)');
  const { wasmBytes, sysroot } = loadWccResources();
  const result = await compileWithWcc({ files, entryPoints, noMain: true }, { wasmBytes, sysroot });
  if (result.exitCode !== 0 || !result.wasm) {
    throw new Error(`compileBlackBox: WCC compilation failed (exit ${result.exitCode}):\n${result.stderr || result.stdout}`);
  }
  return result.wasm;
}
