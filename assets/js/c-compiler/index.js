import { createWorkerTaskManager } from '../workers/task-manager.js';
// A fresh worker per task makes cancellation and termination deterministic.
export function createCCompiler({timeoutMs = 30000} = {}) {
  const manager = createWorkerTaskManager({ timeoutMs,
    createWorker: () => new Worker(new URL('./compiler-worker.js', import.meta.url), {type:'module'}),
    decode: (data,id) => data?.id !== id ? null : data.type === 'result' ? {type:'result', result:data.result} :
      data.type === 'error' ? {type:'error', error:new Error(data.message)} : null });
  return {compile: (project, options) => manager.submit(project, options), dispose: manager.dispose};
}
