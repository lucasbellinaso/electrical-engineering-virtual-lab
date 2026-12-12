// Page side of workspace-worker.js: `runInitScript(init, expressions)` -> Promise of the worker answer ({ok, values, variables, output} | {ok:false, message}).
// One short-lived Worker per call (killed after the answer or after `timeoutMs`), so a script in an endless loop never freezes the editor.
const WORKER_URL = new URL('./workspace-worker.js', import.meta.url);

export function runInitScript(init, expressions = {}, {timeoutMs = 10000, createWorker = (u) => new Worker(u, {type: 'module'})} = {}) {
  return new Promise((resolve) => {
    let worker;
    const done = (r) => { clearTimeout(timer); try { worker?.terminate(); } catch { /* already gone */ } resolve(r); };
    const timer = setTimeout(() => done({ok: false, message: `init: stopped after ${timeoutMs / 1000} s (endless loop?)`}), timeoutMs);
    try {
      worker = createWorker(WORKER_URL);
      worker.onmessage = (e) => done(e.data);
      worker.onerror = (e) => done({ok: false, message: String(e?.message ?? 'worker error')});
      worker.postMessage({id: 1, init, expressions});
    } catch (e) { done({ok: false, message: String(e?.message ?? e)}); }
  });
}
