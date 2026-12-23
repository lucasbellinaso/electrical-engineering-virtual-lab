// Runs many models at the same time, one module Worker each (assets/js/fastsim/sim-worker.js), at most `limit` at once. No DOM and no texts: the page gives the
// messages and receives what each one answers. What comes back looks like one Worker to the page: `terminate()` and `postMessage()` (pause, resume) reach them all.

/** How many Workers at once: the cores of the machine, up to 8, and fewer when the browser says there is little memory. */
export function workerLimit({hardwareConcurrency = 2, deviceMemory = 8} = {}) {
  return Math.max(1, Math.min(hardwareConcurrency || 2, 8, deviceMemory <= 2 ? 2 : deviceMemory <= 4 ? 4 : 8));
}

/**
 * `jobs`: [{scenario, message}]. onResult(scenario, msg), onError(scenario, {message, ...}), onLog(scenario, text), onProgress({done, fraction}).
 * -> {finished: Promise (all answered, or terminate()), terminate(), postMessage(msg)}
 */
export function runScenarios(jobs, {makeWorker, limit = 2, onResult, onError, onLog = () => {}, onProgress = () => {}}) {
  const waiting = [...jobs.entries()], active = new Map(), part = jobs.map(() => 0);
  let done = 0, stopped = false, paused = false, finish;
  const finished = new Promise((resolve) => { finish = resolve; });
  const report = () => onProgress({done, fraction: part.reduce((a, b) => a + b, 0) / Math.max(1, jobs.length)});
  function next() {
    if (stopped) return;
    if (done === jobs.length) { finish(); return; }
    while (active.size < limit && waiting.length) start(...waiting.shift());
  }
  function start(i, {scenario, message}) {
    let w;
    /** Once for each job: its Worker goes, the answer is handed over, and the next one starts. */
    const end = (answer) => { if (stopped || active.get(i) !== w) return; active.delete(i); w?.terminate(); part[i] = 1; done++; try { answer(); } catch (e) { onError(scenario, {message: String(e?.message ?? e)}); } report(); next(); };
    try { w = makeWorker(); } catch (e) { active.set(i, w); end(() => onError(scenario, {message: String(e?.message ?? e)})); return; }
    active.set(i, w);
    w.onerror = (e) => { e.preventDefault?.(); end(() => onError(scenario, {message: e.message || e.filename || '?'})); };
    w.onmessageerror = () => end(() => onError(scenario, {message: 'message error'}));
    w.onmessage = ({data = {}}) => {
      if (stopped || active.get(i) !== w) return;
      if (data.type === 'progress') { part[i] = Math.min(1, data.fraction ?? 0); report(); }
      else if (data.type === 'log') onLog(scenario, String(data.text ?? ''));
      else if (data.type === 'error') end(() => onError(scenario, data));
      else if (data.type === 'result') end(() => onResult(scenario, data));
    };
    w.postMessage(message);
    if (paused) w.postMessage({type: 'pause'});
  }
  queueMicrotask(next);
  return {
    finished,
    terminate() { if (stopped) return; stopped = true; for (const w of active.values()) w?.terminate(); active.clear(); finish(); },
    postMessage(msg) { if (msg?.type === 'pause') paused = true; else if (msg?.type === 'resume') paused = false; for (const w of active.values()) w.postMessage(msg); },
  };
}
