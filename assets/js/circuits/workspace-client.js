// Page side of workspace-worker.js: `runInitScript(init, expressions)` -> Promise of the worker answer ({ok, values, variables, output} | {ok:false, message}).
// One short-lived Worker per call (killed after the answer or after `timeoutMs`), so a script in an endless loop never freezes the editor.
const WORKER_URL = new URL('./workspace-worker.js', import.meta.url);

function callWorker(payload, label, {timeoutMs = 10000, createWorker = (u) => new Worker(u, {type: 'module'})} = {}) {
  return new Promise((resolve) => {
    let worker;
    const done = (r) => { clearTimeout(timer); try { worker?.terminate(); } catch { /* already gone */ } resolve(r); };
    const timer = setTimeout(() => done({ok: false, message: `${label}: stopped after ${timeoutMs / 1000} s (endless loop?)`}), timeoutMs);
    try {
      worker = createWorker(WORKER_URL);
      worker.onmessage = (e) => done(e.data);
      worker.onerror = (e) => done({ok: false, message: String(e?.message ?? 'worker error')});
      worker.postMessage({id: 1, ...payload});
    } catch (e) { done({ok: false, message: String(e?.message ?? e)}); }
  });
}

export const runInitScript = (init, expressions = {}, opts) => callWorker({init, expressions}, 'init', opts);
/** The final script over the signals of the last simulation ({identifier: Float64Array}); answers also with `figureOps` for the Figures panel. */
export const runFinalScript = (init, final, signals = {}, opts) => callWorker({init, final, signals}, 'final', opts);
