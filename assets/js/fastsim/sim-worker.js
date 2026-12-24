// Worker de módulo do simulador rápido (docs/FAST-SIM.md). Recebe {type:'run', model, params} (ou {type:'script', role: 'init'|'post', model, params, result}: só aquele script, resposta {type:'scriptResult', output, figures, workspace}); responde
// Com `msg.live = {names, chunkMs?}` (modo ao vivo) envia também {type:'chunk', t, signals, times, final} (times: instantes das amostras novas de cada sinal discreto) a cada ~100 ms (só os sinais escolhidos; sem
// nomes válidos, probes e depois os primeiros sinais escalares gravados) e {type:'live', names} antes. Respostas: {type:'progress', fraction} | {type:'log', text} | {type:'result', t, signals, times, rates, figures, stats, output, workspace} (times/rates: sinais discretos, só as amostras) | {type:'error', message}.
import { changesByRun, resolveComponents, runModel, runReaderScript, runScriptRole, scriptHostOf } from './runner.js';
import { withReferenceFigures } from './reference-figures.js';
import { summarizeVars, workspaceRows } from './workspace-summary.js';
import { initKernels } from '../core/wasm-kernels.js';

let lastProgress = 0;
let paused = false;   // {type:'pause'} / {type:'resume'} reach the Worker between slices of the run (the engine yields, see simulateSteps)
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
// Kernels WebAssembly opcionais (docs/WASM-KERNELS.md): carregados uma vez por motor pedido; `msg.engine` = 'auto' (padrão) | 'js' | 'wasm'.
// Em 'auto' qualquer falha cai no JavaScript; o motor em uso vai para o log.
let kernelsReady = null, kernelsMode = null, loggedStatus = null;
const ensureKernels = (mode = 'auto') => {
  if (mode !== kernelsMode) { kernelsMode = mode; kernelsReady = initKernels({ mode }); }
  return kernelsReady;
};
const engineLog = (s) => `kernels: ${s.engine}${s.reason && s.reason !== 'forced' ? ` (${s.reason})` : ''}`;
self.onmessage = async (ev) => {
  const msg = ev.data ?? {};
  if (msg.type === 'pause') { paused = true; self.postMessage({ type: 'paused' }); return; }
  if (msg.type === 'resume') { paused = false; self.postMessage({ type: 'resumed' }); return; }
  if (msg.type === 'sweep') {   // DC / AC analyses: many runs of the same model (assets/js/fastsim/analysis.js)
    try {
      await ensureKernels(msg.engine);
      const { runDcSweep, runAcSweep } = await import('./analysis.js');
      const run = (m, p, extra) => runModel(m, { ...(msg.params ?? {}), ...p }, { ...extra });
      const hooks = { run, onProgress: (f) => self.postMessage({ type: 'progress', fraction: f }), onLog: (text) => self.postMessage({ type: 'log', text }) };
      const r = msg.kind === 'dc' ? await runDcSweep(msg.model, msg.spec, hooks) : await runAcSweep(msg.model, msg.spec, hooks);
      self.postMessage({ type: 'sweepResult', kind: msg.kind, result: r });
    } catch (e) { self.postMessage({ type: 'error', code: e?.code, regions: e?.regions, message: String(e?.message ?? e) }); }
    return;
  }
  if (msg.type === 'reader') {   // the analysis of who reads the model ({model, params, code, result, scenario}) -> {type:'readerResult', output, figureOps, files, rows, changed, error}
    try {
      await ensureKernels(msg.engine);
      const { vars, changed, ...r } = await runReaderScript(msg.model, msg.code, msg.params ?? {}, { result: msg.result, scenario: msg.scenario ?? '' });
      self.postMessage({ type: 'readerResult', ...r, rows: summarizeVars(vars), changed: summarizeVars(changed) });
    } catch (e) { self.postMessage({ type: 'error', message: String(e?.message ?? e) }); }
    return;
  }
  if (msg.type === 'script') {   // ▶ of the init / post tab: only that script ({role, model, params, result: {t, signals, times} for post}) -> {type:'scriptResult', workspace, output, figures}
    try {
      await ensureKernels(msg.engine);
      const lines = [];
      const r = await runScriptRole(msg.model, msg.role === 'post' ? 'post' : 'init', msg.params ?? {}, { onLog: (text) => lines.push(String(text)), result: msg.result ?? null, scenario: msg.scenario ?? '' });
      self.postMessage({ type: 'scriptResult', role: msg.role, output: lines, figures: r.figures, files: r.files, workspace: workspaceRows({ initVars: r.initVars, postVars: r.postVars, instances: r.instances, constants: msg.model.constants, parameters: msg.model.parameters }) });
    } catch (e) { self.postMessage({ type: 'error', code: e?.code, regions: e?.regions, message: String(e?.message ?? e) }); }
    return;
  }
  if (msg.type === 'flow') {   // operating point of drawn SEP regions (algebraic power flow, sep-flow.js): {model, params, regions} -> {type:'flowResult', results}, one per region
    try {
      await ensureKernels(msg.engine);
      const { solveRegionFlow } = await import('./sep-flow.js');
      const comps = await resolveComponents(msg.model, msg.params ?? {}, { onLog: (text) => self.postMessage({ type: 'log', text }) });
      self.postMessage({ type: 'flowResult', results: msg.regions.map((r) => solveRegionFlow(comps, r)) });
    } catch (e) { self.postMessage({ type: 'error', code: e?.code, regions: e?.regions, message: String(e?.message ?? e) }); }
    return;
  }
  if (msg.type === 'rms') {   // RMS dynamics of drawn SEP regions (sep-rms.js): {model, params, regions, options} -> {type:'rmsResult', results}, one per region
    try {
      await ensureKernels(msg.engine);
      const { solveRegionRms, claimOrphanControls } = await import('./sep-rms.js');
      const comps = await resolveComponents(msg.model, msg.params ?? {}, { onLog: (text) => self.postMessage({ type: 'log', text }) });
      const scriptHost = await scriptHostOf(msg.model, msg.params ?? {});   // blocos script do controle (scripts.functions)
      self.postMessage({ type: 'rmsResult', results: claimOrphanControls(msg.regions.map((r) => solveRegionRms(comps, r, {
        ...(msg.options ?? {}), scriptHost,   // várias regiões no modelo: cada uma lê só os seus membros e os controles ligados às suas máquinas
        multi: msg.regions.length > 1, otherMembers: msg.regions.filter((o) => o !== r).flatMap((o) => o.members ?? []),
      }))) });
    } catch (e) { self.postMessage({ type: 'error', code: e?.code, regions: e?.regions, message: String(e?.message ?? e) }); }
    return;
  }
  if (msg.type !== 'run') return;
  paused = false;
  try {
    const ks = await ensureKernels(msg.engine);
    if (ks !== loggedStatus) { loggedStatus = ks; self.postMessage({ type: 'log', text: engineLog(ks) }); }
    const live = msg.live ? msg.live : null;
    let wall0 = Date.now();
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
      for (const v of Object.values(c.times ?? {})) add(v);
      self.postMessage({ type: 'chunk', t: c.t, signals: c.signals, times: c.times ?? {}, final: c.final }, tr);
    };
    const r = await runModel(msg.model, msg.params ?? {}, {
      scenario: msg.scenario ?? '', keepResult: true,
      ...(live ? { onChunk: sendChunk, chunkSignals: pickNames, chunkMs: live.chunkMs ?? 100 } : {}),
      continuous: !!msg.continuous, yieldMs: 30,
      onYield: async ({t}) => {   // lets pause / resume messages in; `realtime` paces the simulated time to the wall clock
        const p0 = Date.now();
        while (paused) await sleep(40);
        wall0 += Date.now() - p0;
        if (msg.realtime) { const ahead = t / (msg.speed || 1) * 1000 - (Date.now() - wall0); if (ahead > 2) await sleep(Math.min(ahead, 100)); else await sleep(0); } else await sleep(0);
      },
      onProgress: (f) => { const t = Date.now(); if (t - lastProgress >= 50 || f >= 1) { lastProgress = t; self.postMessage({ type: 'progress', fraction: f }); } },
      onLog: (text) => self.postMessage({ type: 'log', text }),
    });
    const seen = new Set();   // buffers transferidos (sem cópia); sinais compartilhados entre nomes entram uma vez
    const add = (a) => { if (a instanceof Float64Array && a.buffer.byteLength && !seen.has(a.buffer)) seen.add(a.buffer); };
    add(r.t);
    for (const v of Object.values(r.signals)) { if (Array.isArray(v)) v.forEach(add); else add(v); }
    for (const v of Object.values(r.times ?? {})) add(v);
    self.postMessage({ type: 'result', t: r.t, signals: r.signals, times: r.times, rates: r.rates, figures: withReferenceFigures(r), ...(changesByRun(msg.model) ? { scriptVars: { init: r.initVars, post: r.postVars } } : {}), stats: r.stats, output: r.output, sigInfo: r.sigInfo, checks: r.checks, files: r.files, ...(r.postError ? { postError: r.postError } : {}), workspace: workspaceRows({ initVars: r.initVars ?? r.vars, postVars: r.postVars, instances: r.instances, constants: msg.model.constants, parameters: msg.model.parameters }) }, [...seen]);
  } catch (e) {
    self.postMessage({ type: 'error', code: e?.code, regions: e?.regions, message: String(e?.message ?? e) });
  }
};
