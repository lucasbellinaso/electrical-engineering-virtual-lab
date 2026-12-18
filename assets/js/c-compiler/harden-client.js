import { createWorkerTaskManager } from '../workers/task-manager.js';
// One fresh Worker per hardening task (cancellation and termination stay deterministic). The caller
// passes the Binaryen module URL (a pinned version): see docs/C-COMPILER.md. The timeout is longer
// than the compiler's because the first task downloads and compiles Binaryen (~15 MB of JS).
export function createHardener({binaryenUrl, timeoutMs = 120000} = {}) {
  if (typeof binaryenUrl !== 'string' || !binaryenUrl) throw new TypeError('createHardener: binaryenUrl is required');
  const manager = createWorkerTaskManager({ timeoutMs,
    createWorker: () => new Worker(new URL('./harden-worker.js', import.meta.url), {type:'module'}),
    encode: (payload, id) => ({id, binaryenUrl, wasm: payload.wasm, level: payload.level}),
    decode: (data, id) => data?.id !== id ? null : data.type === 'result' ? {type:'result', result:data.result} :
      data.type === 'error' ? {type:'error', error:new Error(data.message)} : null });
  return {harden: (wasm, level = 'strip', options) => manager.submit({wasm, level}, options), dispose: manager.dispose};
}
