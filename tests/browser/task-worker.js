// Fixed development fixture; no generated or user-provided code.
self.addEventListener('message', ({ data: { id, payload } }) => {
  if (payload.mode === 'hang') return;
  if (payload.mode === 'progress') self.postMessage({ id, type: 'progress', progress: { completed: 1, total: 2 } });
  self.postMessage({ id, type: 'result', result: payload.buffer?.byteLength ?? payload.value });
});
