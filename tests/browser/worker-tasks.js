import { createWorkerTaskManager } from '../../assets/js/workers/task-manager.js';
import { createCircuitExecution } from '../../simulators/electrical-circuits/shared/execution.js';
import { simulate, presets, characteristics } from '../../simulators/electrical-circuits/shared/model.js';

const results = [], assert = (ok, message) => { if (!ok) throw Error(message); };
const equal = (a, b) => JSON.stringify(a) === JSON.stringify(b);
async function check(name, callback) {
  try { await callback(); results.push({ name, passed: true }); }
  catch (error) { results.push({ name, passed: false, error: error.message }); }
}
await check('real Workers reproduce every sample of all four circuit presets', async () => {
  const tasks = createCircuitExecution();
  try { for (const p of Object.values(presets)) assert(equal(await tasks.submit(p), simulate(p)), p.topology); }
  finally { tasks.dispose(); }
});
await check('FIFO queue keeps independent parameters and results isolated', async () => {
  const tasks = createCircuitExecution();
  try {
    const values = await Promise.all([tasks.submit(presets.rc), tasks.submit(presets.rl), tasks.submit(presets.series)]);
    assert(values.every((result, i) => equal(result, simulate([presets.rc, presets.rl, presets.series][i]))), 'mixed results');
  } finally { tasks.dispose(); }
});
await check('abort terminates old work and the next real circuit run completes', async () => {
  const tasks = createCircuitExecution(), controller = new AbortController();
  try {
    const cancelled = tasks.submit(presets.series, { signal: controller.signal }).then(() => false, error => error.name === 'AbortError');
    controller.abort(); assert(await cancelled, 'not cancelled');
    assert(equal(await tasks.submit(presets.rc), simulate(presets.rc)), 'next task');
  } finally { tasks.dispose(); }
});
await check('model validation errors cross the unchanged circuit protocol', async () => {
  const tasks = createCircuitExecution();
  try { assert(await tasks.submit({ ...presets.rc, resistance: -1 }).then(() => false, error => error.code === 'parameters'), 'invalid parameters accepted'); }
  finally { tasks.dispose(); }
});
const fixture = options => createWorkerTaskManager({ createWorker: () => new Worker(new URL('./task-worker.js', import.meta.url), { type: 'module' }),
  decode: (data, id) => data.id === id ? data : null, ...options });
await check('progress is real protocol data and buffers transfer without copying the input', async () => {
  const tasks = fixture(), buffer = new ArrayBuffer(16), progress = [];
  try {
    assert(await tasks.submit({ mode: 'progress', buffer }, { transfer: [buffer], onProgress: value => progress.push(value) }) === 16, 'transferred buffer');
    assert(buffer.byteLength === 0 && progress.length === 1 && progress[0].completed === 1, 'transfer/progress');
  } finally { tasks.dispose(); }
});
await check('deadline aborts a nonresponsive Worker and releases the lane', async () => {
  const tasks = fixture({ timeoutMs: 1000 });
  try {
    assert(await tasks.submit({ mode: 'hang' }).then(() => false, error => error.code === 'timeout'), 'deadline');
    assert(await tasks.submit({ value: 7 }) === 7, 'recovery');
  } finally { tasks.dispose(); }
});
window.__workerChecks = results;
document.getElementById('results').textContent = JSON.stringify(results);

// Optional measurements use independent trajectories; RK4 steps are never split.
window.__workerBenchmark = async () => {
  const now = () => performance.now(), cases = [], tasks = createCircuitExecution();
  const heavy = { ...presets.series, duration: 79000 / characteristics(presets.series).rate / 60 * 1000 };
  try {
    for (const parameters of [...Object.values(presets), heavy]) {
      const directTimes = [], roundTrip = []; let expected, result;
      for (let repeat = 0; repeat < 3; repeat++) {
        let start = now(); expected = simulate(parameters); directTimes.push(now() - start);
        start = now(); result = await tasks.submit(parameters); roundTrip.push(now() - start);
        assert(equal(result, expected), 'benchmark numerical mismatch');
      }
      const median = values => values.sort((a, b) => a - b)[1];
      cases.push({ topology: parameters.topology, durationMs: parameters.duration, samples: result.samples.length,
        directMs: median(directTimes), workerRoundTripMs: median(roundTrip), approximateJSONBytes: new TextEncoder().encode(JSON.stringify(result)).byteLength });
    }
    const batch = Object.values(presets).map(p => ({ ...p, duration: 16000 / characteristics(p).rate / 60 * 1000 }));
    const batchMeasurements = [];
    for (const lanes of [1, 2]) {
      const elapsed = [];
      for (let repeat = 0; repeat < 3; repeat++) {
        const managers = Array.from({ length: lanes }, () => createCircuitExecution({ maxQueue: 4 }));
        try {
          const start = now();
          const values = await Promise.all(batch.map((p, i) => managers[i % lanes].submit(p)));
          elapsed.push(now() - start);
          assert(values.every((value, i) => equal(value, simulate(batch[i]))), 'independent batch mismatch');
        } finally { managers.forEach(manager => manager.dispose()); }
      }
      batchMeasurements.push({ independentJobs: batch.length, lanes, elapsedMs: elapsed.sort((a, b) => a - b)[1], repetitions: 3 });
    }
    return { userAgent: navigator.userAgent, hardwareConcurrency: navigator.hardwareConcurrency,
      repetitions: 3, cases, batch: batchMeasurements, parallelismInApplication: 1 };
  } finally { tasks.dispose(); }
};
