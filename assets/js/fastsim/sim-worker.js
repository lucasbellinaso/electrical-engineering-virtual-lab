// Worker de módulo do simulador rápido (docs/FAST-SIM.md). Recebe {type:'run', model, params}; responde
// Com `msg.live = {names, chunkMs?}` (modo ao vivo) envia também {type:'chunk', t, signals, final} a cada ~100 ms (só os sinais escolhidos; sem
// nomes válidos, probes e depois os primeiros sinais escalares gravados) e {type:'live', names} antes. Respostas: {type:'progress', fraction} | {type:'log', text} | {type:'result', t, signals, figures, stats, output, workspace} | {type:'error', message}.
import { runModel } from './runner.js';
import { summarizeVars } from './workspace-summary.js';

let lastProgress = 0;
self.onmessage = async (ev) => {
  const msg = ev.data ?? {};
  if (msg.type !== 'run') return;
  try {
    const live = msg.live ? msg.live : null;
    const pickNames = (rec) => {
      const ok = (live.names ?? []).filter((n) => rec.includes(n));
      const plain = rec.filter((n) => !n.includes('.')), names = ok.length ? ok : (plain.length ? plain : rec).slice(0, 4);
      self.postMessage({ type: 'live', names });
      return names;
    };
    const sendChunk = (c) => {
      const seen = new Set(), tr = [];
      const add = (a) => { if (a.buffer.byteLength && !seen.has(a.buffer)) { seen.add(a.buffer); tr.push(a.buffer); } };
      add(c.t);
      for (const v of Object.values(c.signals)) { if (Array.isArray(v)) v.forEach(add); else add(v); }
      self.postMessage({ type: 'chunk', t: c.t, signals: c.signals, final: c.final }, tr);
    };
    const r = await runModel(msg.model, msg.params ?? {}, {
      ...(live ? { onChunk: sendChunk, chunkSignals: pickNames, chunkMs: live.chunkMs ?? 100 } : {}),
      onProgress: (f) => { const t = Date.now(); if (t - lastProgress >= 50 || f >= 1) { lastProgress = t; self.postMessage({ type: 'progress', fraction: f }); } },
      onLog: (text) => self.postMessage({ type: 'log', text }),
    });
    const seen = new Set();   // buffers transferidos (sem cópia); sinais compartilhados entre nomes entram uma vez
    const add = (a) => { if (a instanceof Float64Array && a.buffer.byteLength && !seen.has(a.buffer)) seen.add(a.buffer); };
    add(r.t);
    for (const v of Object.values(r.signals)) { if (Array.isArray(v)) v.forEach(add); else add(v); }
    self.postMessage({ type: 'result', t: r.t, signals: r.signals, figures: r.figures, stats: r.stats, output: r.output, sigInfo: r.sigInfo, workspace: summarizeVars(r.initVars ?? r.vars) }, [...seen]);
  } catch (e) {
    self.postMessage({ type: 'error', message: String(e?.message ?? e) });
  }
};
