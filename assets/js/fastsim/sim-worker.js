// Worker de módulo do simulador rápido (docs/FAST-SIM.md). Recebe {type:'run', model, params}; responde
// {type:'progress', fraction} | {type:'log', text} | {type:'result', t, signals, figures, stats, output} | {type:'error', message}.
import { runModel } from './runner.js';

let lastProgress = 0;
self.onmessage = async (ev) => {
  const msg = ev.data ?? {};
  if (msg.type !== 'run') return;
  try {
    const r = await runModel(msg.model, msg.params ?? {}, {
      onProgress: (f) => { const t = Date.now(); if (t - lastProgress >= 50 || f >= 1) { lastProgress = t; self.postMessage({ type: 'progress', fraction: f }); } },
      onLog: (text) => self.postMessage({ type: 'log', text }),
    });
    self.postMessage({ type: 'result', t: r.t, signals: r.signals, figures: r.figures, stats: r.stats, output: r.output });
  } catch (e) {
    self.postMessage({ type: 'error', message: String(e?.message ?? e) });
  }
};
