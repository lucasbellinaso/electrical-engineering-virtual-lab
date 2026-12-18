// Binaryen is fetched from a CDN at one pinned version (this page does not need to work offline; see docs/C-WASM-PAGE.md).
// Binaryen is Apache-2.0 (https://github.com/WebAssembly/binaryen). It loads inside a Worker; `import()` takes no SRI hash,
// so the pinned version in the URL is the integrity guarantee.
export const BINARYEN_URL = 'https://cdn.jsdelivr.net/npm/binaryen@132.0.0/index.js';
export const TEMPLATE_C = `/* Black-box controller. The Fast Sim writes the inputs, calls __eevl_step() once per sample and reads the outputs.
   float32 only; no imports; static variables keep the state between steps. */
static float in_[2], out_[1];
static float integ = 0.0f;

float *__eevl_inputs(void) { return in_; }
float *__eevl_outputs(void) { return out_; }

void __eevl_step(void) {
  float err = in_[0] - in_[1];
  integ += 0.35f * err;
  out_[0] = 1.7f * err + integ;
}
`;
