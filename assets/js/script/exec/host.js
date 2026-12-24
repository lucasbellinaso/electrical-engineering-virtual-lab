// EEVL Scripts · fase 3 · API da thread principal para o Worker de execução.
//
//   const s = createSession({ workerUrl?, onMessage, onLongRun?, onNotice? });
//   s.run(source, { format, lang, folder?, files?, fileProblems? }); s.run(source, { mode: 'fast', format, lang }); s.stop(); s.pause(); s.step(); s.cont(); s.setFormat(f); s.dispose();
//
// - O Worker nasce de um Blob mínimo que só importa runtime-worker.js por URL absoluta: assim ele
//   herda a CSP da página (docs/SCRIPT-STUDIO.md, seção 3; fase 0).
// - Stop = terminate(), novo Worker e `restore` do último snapshot do workspace. A UI recebe
//   `{type:'stopped'}` (no lugar do `done` que o Worker não chegará a enviar).
// - Fast Run (`mode: 'fast'`): um Worker NOVO por execução (mesmo Blob bootstrap), com workspace vazio; o
//   Worker de depuração e o seu workspace não são tocados. Stop encerra o Worker rápido (sem restore) e a
//   UI recebe `stopped`. O `snapshot`/`format` do Worker rápido não entram na sessão de depuração.
// - Arquivos (docs/SCRIPT-EXECUTION.md, "Arquivos da pasta"): `run` aceita `folder` (nome da pasta aberta ou null), `files`
//   ({nome: texto} lidos pela página) e `fileProblems` ({nome: {code, params}}), repassados na mensagem `run`; o Worker responde com
//   `files-out {files: {nome: texto}}` (parciais e antes do `done`), entregue à UI sem alteração.
// - `onLongRun(seconds)` é chamado uma vez quando a execução passa de 10 s (seção 4).
// - Console: no máximo 10 000 linhas; as mais antigas são descartadas. Cada mensagem `out` recebe
//   `dropped` (total de linhas descartadas desde o último clc) e, se > 0, `notice` (texto traduzido).

import { createParforExecutor } from './parfor-executor.js';
import { createEvlmHost, transferList } from './evlm-host.js';
import { hostMessage } from '../messages/index.js';

export const MAX_CONSOLE_LINES = 10000;
export const LONG_RUN_SECONDS = 10;

export const TRUNCATION_NOTICES = Object.freeze({
  'pt-BR': (n) => `... saída anterior truncada (${n} linhas removidas) ...`,
  en: (n) => `... earlier output truncated (${n} lines removed) ...`,
  es: (n) => `... salida anterior truncada (${n} líneas eliminadas) ...`,
});

function noticeLang(lang) {
  if (TRUNCATION_NOTICES[lang]) return lang;
  const base = String(lang || '').slice(0, 2).toLowerCase();
  if (base === 'pt') return 'pt-BR';
  if (base === 'es') return 'es';
  return 'en';
}

export function truncationNotice(lang, dropped) {
  return TRUNCATION_NOTICES[noticeLang(lang)](dropped);
}

// Mensagens internas do protocolo que a UI não precisa receber.
const INTERNAL = new Set(['ready', 'pong', 'restored']);

/**
 * @param {object} o
 * @param {string} [o.workerUrl] URL de runtime-worker.js (padrão: ao lado deste arquivo)
 * @param {(m:object)=>void} o.onMessage mensagens Worker -> UI (e `stopped`)
 * @param {(seconds:number)=>void} [o.onLongRun]
 * @param {(url:string)=>Worker} [o.createWorker] injeção para testes
 * @param {Function} [o.setTimer] injeção de setTimeout (testes)
 * @param {Function} [o.clearTimer] injeção de clearTimeout (testes)
 */
export function createSession({ workerUrl, onMessage, onLongRun, createWorker, setTimer, clearTimer } = {}) {
  const emit = typeof onMessage === 'function' ? onMessage : () => {};
  const setT = setTimer || ((fn, ms) => setTimeout(fn, ms));
  const clearT = clearTimer || ((id) => clearTimeout(id));
  const base = typeof location !== 'undefined' ? location.href : undefined;
  const absUrl = workerUrl ? new URL(workerUrl, base).href : new URL('./runtime-worker.js', import.meta.url).href;

  let worker = null;
  let blobUrl = null;
  let ready = false;
  let queue = [];
  let generation = 0;
  let disposed = false;
  let running = false;
  let longTimer = null;
  let snapshot = null; // último {env, decls} recebido
  let format = 'short';
  let lang = 'pt-BR';
  let breakpointLines = []; // breakpoints pedidos (reenviados depois de um Stop, que recria o Worker)
  let fast = null; // {worker, blobUrl, gen} do Fast Run em curso
  let fastGen = 0;
  // Espelho das figuras que a página mostra (ops `fig` do Worker de depuração e do rápido): recria-as num Worker novo (Stop).
  const figMirror = { specs: new Map(), current: 0 };
  let lines = []; // console (últimas MAX_CONSOLE_LINES linhas)
  let dropped = 0;

  function mirrorFig(m) {
    for (const op of m.ops || []) {
      if (op.op === 'reset') figMirror.specs.clear();
      else if (op.op === 'close') figMirror.specs.delete(op.id);
      else if (op.op === 'set' && op.spec) figMirror.specs.set(op.id, op.spec);
    }
    if (Number.isInteger(m.current)) figMirror.current = m.current;
    if (!figMirror.specs.has(figMirror.current)) figMirror.current = figMirror.specs.size ? Math.max(...figMirror.specs.keys()) : 0;
  }
  /** `figures` para a mensagem `restore` (só quando há figuras; senão o Worker novo já nasce sem elas). */
  const figState = () => (figMirror.specs.size ? { figures: { list: [...figMirror.specs.values()], current: figMirror.current } } : {});

  /** Campos de arquivo da mensagem `run` (só os informados; `folder` vai sempre que `files` ou `folder` forem dados). */
  function fileFields(opts) {
    const f = {};
    if (opts.files !== undefined || opts.folder !== undefined) f.folder = typeof opts.folder === 'string' ? opts.folder : null;
    if (opts.files !== undefined) f.files = opts.files;
    if (Array.isArray(opts.sourceBreakpoints)) f.sourceBreakpoints = opts.sourceBreakpoints;
    if (opts.fileProblems !== undefined) f.fileProblems = opts.fileProblems;
    if (opts.virtualFiles !== undefined) { f.virtual = true; f.virtualFiles = opts.virtualFiles; }
    return f;
  }

  function clearLong() { if (longTimer !== null) { clearT(longTimer); longTimer = null; } }

  function revoke() {
    if (blobUrl) { try { URL.revokeObjectURL(blobUrl); } catch { /* ignora */ } blobUrl = null; }
  }

  let parallel = null;
  function cancelParallel() { parallel?.dispose(); parallel = null; cancelEvlm(); }

  // simulate/validate (evlm-host.js): a página compila e simula; Stop e dispose encerram o Worker de simulação
  let evlmHost = null;
  function cancelEvlm() { evlmHost?.dispose(); evlmHost = null; }
  function evlmRequest(source, message) {
    const h = evlmHost ??= createEvlmHost(createWorker ? { createSimWorker: (url) => createWorker(url.href ?? String(url)) } : {});
    const alive = () => !disposed && evlmHost === h && (source === worker || source === fast?.worker);
    h.handle(message).then((result) => {
      if (alive()) source.postMessage({ type: 'evlm-result', id: message.id, result }, transferList(result));
    }, (error) => {
      if (alive()) source.postMessage({ type: 'evlm-result', id: message.id, error: String(error?.message ?? error) });
    });
  }
  function parallelRequest(source, message) {
    if (!parallel) parallel = createParforExecutor({ createWorker: () => {
      if (createWorker) return createWorker(absUrl);
      const url=URL.createObjectURL(new Blob([`import ${JSON.stringify(absUrl)};`],{type:'text/javascript'}));
      const child=new Worker(url,{type:'module'});
      const release=()=>URL.revokeObjectURL(url);
      child.addEventListener('message',release,{once:true}); child.addEventListener('error',release,{once:true});
      const terminate=child.terminate.bind(child); child.terminate=()=>{release();terminate();};
      return child;
    }});
    parallel.run(message).then(values=>{
      if(!disposed&&(source===worker||source===fast?.worker))source.postMessage({type:'parfor-result',id:message.id,values},[values.buffer]);
    },error=>{
      if(!disposed&&(source===worker||source===fast?.worker))source.postMessage({type:'parfor-result',id:message.id,error:{code:error.code?.startsWith('parfor')?error.code:'parforFailed',params:error.params||{detail:error.message},message:error.message,line:error.line}});
    });
  }

  function post(m) {
    if (disposed || !worker) return;
    if (!ready) queue.push(m); else worker.postMessage(m);
  }

  function absorbOut(m) {
    const text = String(m.text ?? '');
    const incoming = text.split('\n');
    if (incoming[incoming.length - 1] === '') incoming.pop();
    let shown = text;
    if (incoming.length > MAX_CONSOLE_LINES) { // um único lote maior que o limite
      dropped += incoming.length - MAX_CONSOLE_LINES;
      incoming.splice(0, incoming.length - MAX_CONSOLE_LINES);
      shown = `${incoming.join('\n')}\n`;
    }
    lines.push(...incoming);
    if (lines.length > MAX_CONSOLE_LINES) {
      const drop = lines.length - MAX_CONSOLE_LINES;
      lines.splice(0, drop);
      dropped += drop;
    }
    const out = { ...m, text: shown, dropped };
    if (dropped > 0) out.notice = truncationNotice(lang, dropped);
    return out;
  }

  function handleWorkerMessage(gen, m) {
    if (gen !== generation || disposed || !m) return;
    if (m.type === 'parfor') { parallelRequest(worker, m); return; }
    if (m.type === 'evlm') { evlmRequest(worker, m); return; }
    if (m.type === 'ready') {
      ready = true;
      const q = queue; queue = [];
      for (const x of q) worker.postMessage(x);
      revoke();
    }
    if (m.type === 'fig') mirrorFig(m);
    if (m.type === 'snapshot') snapshot = { env: m.env, decls: m.decls, ...(m.notation !== undefined ? { notation: m.notation } : {}) };
    else if (m.type === 'format') format = m.format;
    else if (m.type === 'clc') { lines = []; dropped = 0; }
    if (m.type === 'done') { running = false; clearLong(); }
    if (INTERNAL.has(m.type)) return;
    emit(m.type === 'out' ? absorbOut(m) : m);
  }

  function handleWorkerError(gen, ev) {
    if (gen !== generation || disposed) return;
    const detail = (ev && (ev.message || ev.type)) || 'erro ao carregar o Worker';
    running = false;
    clearLong();
    emit({
      type: 'error',
      error: { code: 'workerFailed', params: { detail: String(detail) }, message: hostMessage('workerFailed', { detail: String(detail) }, lang), line: null, func: null },
    });
    emit({ type: 'done', stats: { ms: 0, statements: 0, ok: false } });
  }

  // ---- Fast Run ----
  function killFast() {
    cancelParallel();
    if (!fast) return;
    const f = fast;
    fast = null;
    f.worker.onmessage = null;
    f.worker.onerror = null;
    f.worker.onmessageerror = null;
    f.worker.terminate();
    if (f.blobUrl) { try { URL.revokeObjectURL(f.blobUrl); } catch { /* ignora */ } }
  }

  function handleFastMessage(f, m) {
    if (fast !== f || disposed || !m) return;
    if (m.type === 'parfor') { parallelRequest(f.worker, m); return; }
    if (m.type === 'evlm') { evlmRequest(f.worker, m); return; }
    if (m.type === 'ready') {
      f.ready = true;
      for (const x of f.queue) f.worker.postMessage(x);
      f.queue = [];
      if (f.blobUrl) { try { URL.revokeObjectURL(f.blobUrl); } catch { /* ignora */ } f.blobUrl = null; }
    }
    if (m.type === 'fig') mirrorFig(m);
    if (m.type === 'format') { format = m.format; post({ type: 'setFormat', format }); } // só o formato numérico vale na sessão de depuração
    else if (m.type === 'clc') { lines = []; dropped = 0; }
    if (INTERNAL.has(m.type) || m.type === 'snapshot') return;
    if (m.type === 'done') { running = false; clearLong(); }
    emit(m.type === 'out' ? absorbOut(m) : m);
    if (m.type === 'done') killFast(); // o Worker rápido vive uma execução só
  }

  function handleFastError(f, ev) {
    if (fast !== f || disposed) return;
    const detail = (ev && (ev.message || ev.type)) || 'erro ao carregar o Worker';
    running = false;
    clearLong();
    killFast();
    emit({
      type: 'error',
      error: { code: 'workerFailed', params: { detail: String(detail) }, message: hostMessage('workerFailed', { detail: String(detail) }, lang), line: null, func: null },
    });
    emit({ type: 'done', stats: { ms: 0, statements: 0, ok: false } });
  }

  function startFast(m) {
    killFast();
    fastGen += 1;
    const f = { worker: null, blobUrl: null, ready: false, queue: [m], gen: fastGen };
    if (createWorker) {
      f.worker = createWorker(absUrl);
    } else {
      f.blobUrl = URL.createObjectURL(new Blob([`import ${JSON.stringify(absUrl)};`], { type: 'text/javascript' }));
      f.worker = new Worker(f.blobUrl, { type: 'module' });
    }
    fast = f;
    f.worker.onmessage = (ev) => handleFastMessage(f, ev.data);
    f.worker.onerror = (ev) => { if (ev && ev.preventDefault) ev.preventDefault(); handleFastError(f, ev); };
    f.worker.onmessageerror = (ev) => handleFastError(f, ev);
  }

  function start() {
    generation += 1;
    const gen = generation;
    ready = false;
    queue = [];
    if (createWorker) {
      worker = createWorker(absUrl);
    } else {
      blobUrl = URL.createObjectURL(new Blob([`import ${JSON.stringify(absUrl)};`], { type: 'text/javascript' }));
      worker = new Worker(blobUrl, { type: 'module' });
    }
    worker.onmessage = (ev) => handleWorkerMessage(gen, ev.data);
    worker.onerror = (ev) => { if (ev && ev.preventDefault) ev.preventDefault(); handleWorkerError(gen, ev); };
    worker.onmessageerror = (ev) => handleWorkerError(gen, ev);
  }

  function kill() {
    cancelParallel();
    if (worker) {
      worker.onmessage = null;
      worker.onerror = null;
      worker.onmessageerror = null;
      worker.terminate();
      worker = null;
    }
    revoke();
    clearLong();
  }

  start();

  return {
    /** Inicia uma execução. Ignorada (devolve false) se já houver uma em curso. */
    run(source, opts = {}) {
      if (disposed || running) return false;
      if (opts.format) format = opts.format;
      if (opts.lang) lang = opts.lang;
      running = true;
      clearLong();
      if (onLongRun) longTimer = setT(() => { longTimer = null; if (running) onLongRun(LONG_RUN_SECONDS); }, LONG_RUN_SECONDS * 1000);
      // kind: 'script' (Run do editor: as declarações recomeçam) ou 'command' (linha de comando: mantém).
      if (opts.mode === 'fast') { startFast({ type: 'run', mode: 'fast', source: String(source), format, lang, ...fileFields(opts) }); return true; }
      // Depuração: `kind` 'section' ({line} ou {index}) e 'selection' ({from, to}, deslocamentos no texto) rodam o trecho
      // no workspace atual; os breakpoints do host vão junto (o Fast Run os ignora).
      const kind = ['command', 'section', 'selection'].includes(opts.kind) ? opts.kind : 'script';
      const msg = { type: 'run', source: String(source), format, lang, kind, breakpoints: [...breakpointLines], ...fileFields(opts) };
      if (opts.name) msg.name = String(opts.name);
      for (const k of ['line', 'index', 'from', 'to']) if (opts[k] !== undefined) msg[k] = opts[k];
      post(msg);
      return true;
    },
    /** Stop: encerra o Worker, cria outro e restaura o último snapshot. */
    stop() {
      if (disposed) return;
      const wasRunning = running;
      running = false;
      if (fast) { // Fast Run: só o Worker rápido morre; a sessão de depuração continua intacta
        killFast();
        clearLong();
        if (wasRunning) emit({ type: 'stopped' });
        return;
      }
      kill();
      start();
      post({ type: 'restore', snapshot: snapshot ? { ...snapshot, format } : { env: {}, decls: {}, format }, ...figState() });
      if (breakpointLines.length) post({ type: 'breakpoints', lines: [...breakpointLines] });
      if (wasRunning) emit({ type: 'stopped' });
    },
    /** Reenvia o último snapshot ao Worker de depuração (a UI recebe `ws {replace}`): usado depois de um Fast Run. */
    restoreWorkspace() { post({ type: 'restore', snapshot: snapshot ? { ...snapshot, format } : { env: {}, decls: {}, format }, ...figState() }); },
    /** O Workspace guardado ({env, decls}) depois da última execução ou comando da sessão de depuração, ou null. */
    getSnapshot() { return snapshot; },
    /** Começa daqui: o Workspace passa a ser `next` (um getSnapshot, também de outra sessão); as figuras não mudam. */
    load(next) { if (disposed || running) return false; snapshot = next; this.restoreWorkspace(); return true; },
    /**
     * Fechar figuras pela aba (close(n) no runtime): ids numéricos ou 'all'. Recusado (false) durante uma execução.
     * Atualiza o espelho e avisa o Worker de depuração, que apaga as figuras sem ecoar ops à página.
     */
    closeFigures(ids) {
      if (disposed || running) return false;
      const list = ids === 'all' ? [...figMirror.specs.keys()] : (Array.isArray(ids) ? ids : []).filter(Number.isInteger);
      for (const id of list) figMirror.specs.delete(id);
      if (!figMirror.specs.has(figMirror.current)) figMirror.current = figMirror.specs.size ? Math.max(...figMirror.specs.keys()) : 0;
      post({ type: 'figures', action: 'close', ids: list });
      return true;
    },
    /** Desfazer do fechamento: devolve a figura ao runtime se nada roda e o número está livre (false caso contrário). */
    restoreFigure(spec) {
      if (disposed || running || !spec || !Number.isInteger(spec.id) || figMirror.specs.has(spec.id)) return false;
      figMirror.specs.set(spec.id, spec); figMirror.current = spec.id;
      post({ type: 'figures', action: 'restore', spec });
      return true;
    },
    /** Figuras que o host acredita estarem abertas (ids em ordem), para testes e diagnóstico. */
    figureIds() { return [...figMirror.specs.keys()].sort((a, b) => a - b); },
    pause() { post({ type: 'pause' }); },
    /** Passo; `mode`: 'into' (padrão), 'over' ou 'out'. */
    step(mode) { post(mode ? { type: 'step', mode } : { type: 'step' }); },
    stepInto() { post({ type: 'step', mode: 'into' }); },
    stepOver() { post({ type: 'step', mode: 'over' }); },
    stepOut() { post({ type: 'step', mode: 'out' }); },
    cont() { post({ type: 'continue' }); },
    /** Escolhe o quadro da pilha (0 = mais interno); a resposta é `frame {selected, line, vars}`. */
    selectFrame(index) { post({ type: 'selectFrame', index }); },
    runSection(source, opts = {}) { return this.run(source, { ...opts, kind: 'section' }); },
    runSelection(source, opts = {}) { return this.run(source, { ...opts, kind: 'selection' }); },
    /** Define os breakpoints (substitui o conjunto); a resposta é `breakpoints {breakpoints: [{line, resolved}]}`. */
    setBreakpoints(linesList, sourceBreakpoints) { breakpointLines = [...linesList]; post({ type: 'breakpoints', lines: [...breakpointLines], ...(Array.isArray(sourceBreakpoints)?{sourceBreakpoints}:{}) }); },
    setFormat(f) { format = f; post({ type: 'setFormat', format: f }); },
    /** Console atual (últimas 10 000 linhas) e linhas descartadas. */
    getConsole() { return { lines: lines.slice(), dropped, notice: dropped > 0 ? truncationNotice(lang, dropped) : null }; },
    isRunning() { return running; },
    isFastRunning() { return fast !== null; },
    /** Mensagem arbitrária ao Worker (testes e diagnóstico). */
    postRaw(m) { post(m); },
    dispose() {
      if (disposed) return;
      disposed = true;
      running = false;
      killFast();
      kill();
      queue = [];
    },
  };
}
