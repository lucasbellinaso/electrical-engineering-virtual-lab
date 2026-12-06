import { createWorkerTaskManager } from '../../../assets/js/workers/task-manager.js?v=1.1.91';

// Preserve the circuit Worker protocol and numerical implementation.
export function createCircuitExecution(options = {}) {
  return createWorkerTaskManager({
    createWorker: () => new Worker(new URL('./worker.js', import.meta.url), { type: 'module' }),
    ...options,
    encode: (parameters, id) => ({ id, parameters }),
    decode(data, id) {
      if (!data || data.id !== id) return null;
      if (typeof data.error === 'string') return { type: 'error', error: Object.assign(new Error(data.error), { code: data.error }) };
      if (data.result && Array.isArray(data.result.samples)) return { type: 'result', result: data.result };
      throw Object.assign(new Error('Invalid circuit Worker response'), { code: 'worker' });
    },
  });
}
