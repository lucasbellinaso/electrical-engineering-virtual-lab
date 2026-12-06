// One bounded FIFO lane. The caller owns Worker URLs, messages and domain data.
export function createWorkerTaskManager({ createWorker, encode = (payload, id) => ({ id, payload }),
  decode, maxQueue = 2, timeoutMs = 30000 } = {}) {
  if (typeof createWorker !== 'function' || typeof encode !== 'function' || typeof decode !== 'function' ||
      !Number.isSafeInteger(maxQueue) || maxQueue < 0 || !Number.isFinite(timeoutMs) || timeoutMs <= 0) {
    throw new TypeError('Invalid Worker task configuration');
  }
  const queue = [];
  let active = null, sequence = 0, disposed = false;
  const failure = (code, message) => Object.assign(new Error(message), { code });
  const aborted = () => new DOMException('Worker task cancelled', 'AbortError');
  function finish(task, error, result) {
    if (task.done) return;
    task.done = true;
    clearTimeout(task.timer);
    task.signal?.removeEventListener('abort', task.abort);
    if (task.worker) {
      task.worker.removeEventListener('message', task.message);
      task.worker.removeEventListener('error', task.error);
      task.worker.removeEventListener('messageerror', task.messageError);
      task.worker.terminate();
    }
    if (active === task) active = null;
    else { const index = queue.indexOf(task); if (index >= 0) queue.splice(index, 1); }
    error ? task.reject(error) : task.resolve(result);
    // A terminal callback can submit/cancel tasks; keep FIFO ordering in all cases.
    queueMicrotask(pump);
  }
  function pump() {
    if (disposed || active || !queue.length) return;
    const task = active = queue.shift();
    try {
      task.worker = createWorker();
      if (!task.worker || ['addEventListener', 'removeEventListener', 'postMessage', 'terminate'].some(key => typeof task.worker[key] !== 'function')) {
        task.worker = null;
        throw new TypeError('Worker factory returned an invalid Worker');
      }
      task.message = event => {
        if (task.done || active !== task) return;
        try {
          const value = decode(event.data, task.id);
          if (value === null || value === undefined) return;
          if (value.type === 'result') finish(task, null, value.result);
          else if (value.type === 'error') finish(task, value.error instanceof Error ? value.error : failure('worker', 'Worker task failed'));
          else if (value.type === 'progress') task.onProgress?.(value.progress);
          else throw failure('protocol', 'Unknown Worker response');
        } catch (error) { finish(task, error instanceof Error ? error : failure('worker', 'Worker callback failed')); }
      };
      task.error = () => finish(task, failure('worker', 'Worker execution failed'));
      task.messageError = () => finish(task, failure('message', 'Worker message could not be decoded'));
      task.worker.addEventListener('message', task.message);
      task.worker.addEventListener('error', task.error);
      task.worker.addEventListener('messageerror', task.messageError);
      task.timer = setTimeout(() => finish(task, failure('timeout', 'Worker task timed out')), timeoutMs);
      task.worker.postMessage(encode(task.payload, task.id), task.transfer);
    } catch (error) { finish(task, error instanceof Error ? error : failure('worker', 'Worker callback failed')); }
  }
  function cancelAll() {
    // Remove waiting tasks before finishing the active task can start another.
    const tasks = [...queue, ...(active ? [active] : [])];
    for (const task of tasks) finish(task, aborted());
  }
  return {
    submit(payload, { signal, transfer = [], onProgress } = {}) {
      if (disposed) return Promise.reject(failure('disposed', 'Worker task manager disposed'));
      if (signal?.aborted) return Promise.reject(aborted());
      if ((active || queue.length) && queue.length >= maxQueue) return Promise.reject(failure('queue-full', 'Worker task queue full'));
      return new Promise((resolve, reject) => {
        const task = { id: ++sequence, payload, signal, transfer, onProgress, resolve, reject, done: false };
        task.abort = () => finish(task, aborted());
        signal?.addEventListener('abort', task.abort, { once: true });
        queue.push(task); pump();
      });
    },
    cancelAll,
    snapshot: () => ({ running: active ? 1 : 0, queued: queue.length, disposed }),
    dispose() { if (disposed) return; disposed = true; cancelAll(); },
  };
}
