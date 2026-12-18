// Worker that loads Binaryen (a URL chosen by the page, fixed to one version) and hardens a compiled
// .wasm with the shared `harden.js`. Runs in a Worker so the page CSP needs no `wasm-unsafe-eval`:
// Binaryen instantiates its own embedded Wasm here, like the WCC compiler worker does.
import { harden } from './harden.js';
let binaryen = null, loadedFrom = null;
self.onmessage = async ({data}) => {
  try {
    if (!binaryen || loadedFrom !== data.binaryenUrl) {
      const module = await import(data.binaryenUrl);
      binaryen = await (module.default ?? module);
      loadedFrom = data.binaryenUrl;
    }
    const wasm = harden(binaryen, new Uint8Array(data.wasm), data.level);
    self.postMessage({id: data.id, type: 'result', result: {wasm}}, [wasm.buffer]);
  } catch (error) { self.postMessage({id: data.id, type: 'error', message: String(error?.message || error)}); }
};
