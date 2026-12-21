// EEVL Scripts · fase 3 · Worker de execução (módulo).
//
// Criado pela página a partir de um Blob mínimo (`import "<URL absoluta deste arquivo>";`), o que
// faz o Worker herdar a CSP da página (docs/SCRIPT-STUDIO.md, seção 3). Fluxo:
//   1. importa runtime, tradutor e suporte e monta `rt` (congelado);
//   2. neutraliza capacidades (fetch, XHR, WebSocket, ...) e guarda postMessage numa closure privada;
//   3. mantém o workspace da sessão (env + decls) e o formato numérico entre execuções;
//   4. a cada `run`: traduz o texto (com `knownVariables`), carrega o módulo emitido por Blob URL
//      `import()` (único caminho de código dinâmico permitido) e entrega o gerador ao Conductor.

import { sourceLocation, mapSourceBreakpoints, resolveSourceBreakpoints } from '../../source-map.js';
import { prepareParfor, mergeParfor, parforError, PARFOR_LIMITS } from './parfor-data.js';
import { executeParforTask } from './parfor-task.js';
import { createIterationEvlm } from './parfor-simulate.js';
import * as runtime from '../runtime/runtime.js';
import * as translator from '../translate/translate.js';
import * as support from '../translate/support.js';
import { Conductor, makeSender, wsEntry } from './conductor.js';
import { prepareRun, resolveBreakpoints } from './debug.js';
import { localizeError } from '../messages/index.js';

import { virtualSourceFiles } from './virtual-file-adapter.js';
import { initKernels } from '../../core/wasm-kernels.js';
function externalSources(m){return m.virtual===true?virtualSourceFiles(m.virtualFiles):m.files;}

const rt = Object.freeze({ ...runtime, ...support });

// Closure privada: o código gerado perde o acesso a postMessage e a outros canais.
const rawPost = self.postMessage.bind(self);
const ChannelCtor = typeof MessageChannel === 'function' ? MessageChannel : null; // guardado antes da neutralização
const makeChannel = ChannelCtor ? () => new ChannelCtor() : null;
const createBlobUrl = URL.createObjectURL.bind(URL);
const revokeBlobUrl = URL.revokeObjectURL.bind(URL);
const loadModule = (url) => import(url); // `import()` do Blob URL: só o texto emitido pelo tradutor chega aqui

let parallelSequence = 0;
const parallelRequests = new Map();
async function requestParfor(text, bounds, inputs, outputs, workers = PARFOR_LIMITS.workers, evlm = undefined) {
  const { count, plan, widths } = prepareParfor(text, bounds, inputs, outputs, workers, evlm);
  if (!count) return outputs;
  const values = await new Promise((resolve, reject) => {
    const id = ++parallelSequence; parallelRequests.set(id, { resolve, reject });
    rawPost({ type: 'parfor', id, text, bounds, inputs, workers, widths, lang: session.lang, ...(evlm ? { evlm } : {}) });
  });
  return mergeParfor(outputs, bounds, values, plan);
}
// simulate/validate (translate/async.js): o pedido vai à página (exec/evlm-host.js), que responde `evlm-result`
let evlmSequence = 0;
const evlmRequests = new Map();
function requestEvlm({ op, text, values, files, path, lang }) {
  return new Promise((resolve, reject) => {
    const id = ++evlmSequence; evlmRequests.set(id, { resolve, reject });
    rawPost({ type: 'evlm', id, op, text, values, files, path, lang: lang || session.lang });
  });
}
let iterationEvlm = null;
async function iterationTask(message) {
  try {
    rt.setWarningSink(()=>{throw parforError('warnings unsupported in parallel iteration');});
    // simulate na iteração: o núcleo do .evlm e o simulador neste mesmo Worker (sem Worker aninhado), carregados uma vez
    iterationEvlm ??= createIterationEvlm();
    const values = await executeParforTask(message, rt, async code => {
      const url = createBlobUrl(new Blob([code], { type: 'text/javascript' }));
      try { return await loadModule(url); } finally { revokeBlobUrl(url); }
    }, { evlm: iterationEvlm });
    rawPost({ type: 'parfor-task-result', id: message.id, values }, [values.buffer]);
  } catch (error) {
    rawPost({ type: 'parfor-task-result', id: message.id, error: { code: error.code || 'parforFailed', params: error.params || {detail:String(error)}, message: error.message || 'iteration failed', line: error.line } });
  }
}

/** Substitui capacidades de rede/armazenamento/threads por versões que lançam erro. */
function neutralize() {
  const status = {};
  const off = (name) => function () { throw new Error(`capacidade desativada pelo runtime: ${name}`); };
  const offObject = (name) => new Proxy({}, { get() { throw new Error(`capacidade desativada pelo runtime: ${name}`); } });
  const plan = {
    fetch: off('fetch'),
    XMLHttpRequest: off('XMLHttpRequest'),
    WebSocket: off('WebSocket'),
    EventSource: off('EventSource'),
    importScripts: off('importScripts'),
    indexedDB: offObject('indexedDB'),
    caches: offObject('caches'),
    BroadcastChannel: off('BroadcastChannel'),
    Worker: off('Worker'),
    SharedWorker: off('SharedWorker'),
    postMessage: off('postMessage'),
    // Revisão de segurança da fase 3: outras capacidades alcançáveis num Worker.
    WebTransport: off('WebTransport'),
    WebSocketStream: off('WebSocketStream'),
    FileReaderSync: off('FileReaderSync'),
    WebAssembly: offObject('WebAssembly'),
    MessageChannel: off('MessageChannel'), // o condutor guardou a sua cópia antes (makeChannel)
  };
  for (const [name, value] of Object.entries(plan)) {
    try {
      Object.defineProperty(globalThis, name, { value, writable: false, configurable: false });
      status[name] = 'neutralizado';
    } catch {
      try { globalThis[name] = value; status[name] = 'neutralizado (atribuição)'; } catch (e2) { status[name] = `FALHOU: ${e2.name}`; }
    }
  }
  // navigator.storage (OPFS), navigator.locks e navigator.gpu
  for (const prop of ['storage', 'locks', 'gpu']) {
    try {
      if (typeof navigator !== 'undefined' && prop in navigator) {
        Object.defineProperty(navigator, prop, { value: offObject(`navigator.${prop}`), writable: false, configurable: false });
        status[`navigator.${prop}`] = 'neutralizado';
      }
    } catch (e) { status[`navigator.${prop}`] = `FALHOU: ${e.name}`; }
  }
  return status;
}

/**
 * Sessão de arquivos de uma execução (mensagem `run`): `files` {nome: texto} lidos da pasta pela página, `folder` (nome da pasta ou
 * null, sem pasta aberta) e `fileProblems` {nome: {code, params}} (arquivos que a página não entregou). Cópia com protótipo nulo
 * e só valores de texto: o runtime grava nela o que o script escreve.
 */
function fileConfig(m) {
  const files = Object.create(null);
  if (m.files && typeof m.files === 'object') for (const k of Object.keys(m.files)) if (typeof m.files[k] === 'string') files[k] = m.files[k];
  let problems = null;
  if (m.fileProblems && typeof m.fileProblems === 'object') {
    problems = Object.create(null);
    for (const k of Object.keys(m.fileProblems)) {
      const p = m.fileProblems[k];
      if (p && typeof p.code === 'string') problems[k] = { code: p.code, params: p.params && typeof p.params === 'object' ? p.params : {} };
    }
  }
  if (m.virtual === true) return { virtual: true, virtualFiles: m.virtualFiles };
  return { files, folder: typeof m.folder === 'string' ? m.folder : null, problems };
}

const neutralized = neutralize();
const counter = { n: 0 };
const send = makeSender(rawPost, counter);

// Devolução de controle ao laço de eventos sem o atraso mínimo de 4 ms dos temporizadores.
const yielder = (() => {
  if (!makeChannel) return () => new Promise((r) => setTimeout(r, 0));
  const ch = makeChannel();
  let resolver = null;
  ch.port1.onmessage = () => { const r = resolver; resolver = null; if (r) r(); };
  return () => new Promise((r) => { resolver = r; ch.port2.postMessage(0); });
})();

// ---- estado da sessão ----

const session = {
  env: Object.create(null),
  decls: Object.create(null),
  format: 'short',
  lang: 'pt-BR',
};
let conductor = null;
let activeSourceLines=null, activeExecutableLines=null, activeSourceBreakpoints=[];
function sourcePost(raw,lines){
  const mapped=x=>{const loc=sourceLocation(lines,x?.line);return loc?{...x,...loc}:x;};
  return msg=>{
    if(msg.type==='line'||msg.type==='paused'||msg.type==='frame')msg={...mapped(msg),...(msg.frames?{frames:msg.frames.map(mapped)}:{})};
    if(msg.type==='error')msg={...msg,error:{...mapped(msg.error),...(msg.error.stack?{stack:msg.error.stack.map(mapped)}:{})}};
    if(lines&&msg.type==='breakpoints'){
      msg={...msg,sourceBreakpoints:resolveSourceBreakpoints(lines,activeExecutableLines,[...breakpoints,...activeSourceBreakpoints]).map(({generated,...item})=>item)};
    }
    raw(msg);
  };
}
// Pausa pedida enquanto o Run ainda traduz/carrega (sem condutor): aplicada na primeira instrução.
let pendingPause = false;
let busy = false;
let breakpoints = []; // linhas pedidas pela página; valem para a próxima execução e para a em andamento
let lastExecLines = null; // linhas executáveis da última tradução (resposta a `breakpoints` com a sessão ociosa)

function restore(snapshot, figures) {
  rt.restoreNotation?.(snapshot?.notation);
  send({ type: 'notation', notation: rt.notationState?.() });
  if (figures && typeof rt.restoreFigures === 'function') rt.restoreFigures(figures.list, figures.current);
  session.env = Object.assign(Object.create(null), (snapshot && snapshot.env) || {});
  session.decls = Object.assign(Object.create(null), (snapshot && snapshot.decls) || {});
  if (snapshot && snapshot.format) session.format = snapshot.format;
  send({ type: 'restored', names: Object.keys(session.env) });
  // A interface substitui o painel do workspace pelo estado restaurado (o que a execução interrompida
  // publicou deixa de valer).
  send({ type: 'ws', replace: true, vars: Object.keys(session.env).map((n) => wsEntry(n, session.env[n], session.decls[n])) });
}

// ---- tradução ----

/** Normaliza o resultado do tradutor: {code} ou {errors}. Aceita string, {ok, code|js|text|source|module, errors}. */
function normalizeTranslation(res) {
  if (typeof res === 'string') return { code: res, executableLines: null };
  if (!res || typeof res !== 'object') return { errors: [{ code: 'internalError', params: { detail: 'tradutor sem resultado' } }] };
  const errors = res.errors && res.errors.length ? res.errors : res.ok === false && res.error ? [res.error] : null;
  if (errors) return { errors };
  const code = res.code ?? res.js ?? res.text ?? res.source ?? res.module;
  if (typeof code !== 'string') return { errors: [{ code: 'internalError', params: { detail: 'tradutor não devolveu código' } }] };
  return { code, executableLines: res.executableLines || null, sourceLines:res.sourceLines || null };
}

function errorMessageFrom(e, line = null) {
  const lang = session.lang;
  const known = e && typeof e.code === 'string';
  const ln = Number.isFinite(e && e.line) ? e.line : e && e.loc && Number.isFinite(e.loc.line) ? e.loc.line : line;
  if (known) return { code: e.code, params: e.params || {}, message: localizeError(e.code, e.params, lang, String(e.message ?? '')), line: ln, ...(e.loc?.file!==undefined?{file:e.loc.file}:{}), func: e.func ?? null };
  const detail = e && e.message !== undefined ? String(e.message) : String(e);
  return { code: 'internalError', params: { detail }, message: localizeError('internalError', { detail }, lang, `Erro interno: ${detail}`), line: ln, func: null };
}

function reportFailure(errors, t0, all) {
  send({ type: 'error', error: errorMessageFrom(errors[0]), ...(all && all.length > 1 ? { all: all.map((e) => errorMessageFrom(e)) } : {}) });
  send({ type: 'done', stats: { ms: performance.now() - t0, statements: 0, ok: false } });
}

async function doRun(m) {
  pendingPause = false;
  const t0 = performance.now();
  busy = true;
  try {
    if (m.format) session.format = m.format;
    if (m.lang) session.lang = m.lang;
    // Run do editor: as declarações recomeçam (editar `real A = zeros(2)` para `zeros(3)` e rodar de novo
    // não pode dar declSize); os valores do workspace continuam. Na linha de comando elas são mantidas.
    // Run Section / Run Selection (kind 'section' | 'selection') rodam no workspace atual: nada é recomeçado.
    const wholeScript = m.kind === undefined || m.kind === 'script';
    if (wholeScript) session.decls = Object.create(null);
    // Run do editor: o gerador aleatório recomeça na semente 0, como cada Fast Run (Worker novo) e como o
    // MATLAB ao abrir; assim `rand` dá a mesma sequência nos dois modos. A linha de comando continua a sequência.
    if (wholeScript && typeof rt.resetRandom === 'function') rt.resetRandom(0);
    // Run do editor: as figuras recomeçam. Run Section/Selection e a linha de comando continuam as da sessão.
    if (wholeScript && typeof rt.resetFigures === 'function') rt.resetFigures();
    const translate = translator.translate || translator.default;
    let tr;
    let source = String(m.source ?? '');
    if (m.kind === 'section' || m.kind === 'selection') {
      const prep = prepareRun(m);
      if (!prep.ok) { reportFailure([prep.error], t0); return; }
      source = prep.source;
    }
    try {
      if (typeof translate !== 'function') throw new Error('translate.js não exporta translate()');
      tr = normalizeTranslation(translate(source, { validate: true, mode: 'debug', knownVariables: [...new Set([...Object.keys(session.env), ...Object.keys(session.decls)])], lang: session.lang, externalFiles: externalSources(m) }));
    } catch (e) {
      reportFailure([e], t0);
      return;
    }
    if (tr.errors) { reportFailure(tr.errors, t0, tr.errors); return; }

    let mod;
    const url = createBlobUrl(new Blob([tr.code], { type: 'text/javascript' }));
    try {
      mod = await loadModule(url);
    } catch (e) {
      reportFailure([e], t0);
      return;
    } finally {
      revokeBlobUrl(url);
    }
    if (typeof mod.main !== 'function') { reportFailure([new Error('módulo gerado sem main()')], t0); return; }

    conductor = new Conductor({
      post: sourcePost(rawPost,tr.sourceLines),
      counter,
      env: session.env,
      decls: session.decls,
      format: session.format,
      lang: session.lang,
      yieldFn: yielder,
      rt,
      files: fileConfig(m),
      parfor: requestParfor,
      evlm: requestEvlm,
    });
    if (Array.isArray(m.breakpoints)) breakpoints = m.breakpoints;
    lastExecLines = tr.executableLines;
    activeSourceLines=tr.sourceLines;activeExecutableLines=tr.executableLines;
    activeSourceBreakpoints=Array.isArray(m.sourceBreakpoints)?m.sourceBreakpoints:[];
    conductor.requested = mapSourceBreakpoints(activeSourceLines,activeExecutableLines,[...breakpoints,...activeSourceBreakpoints]);
    let gen;
    try { gen = mod.main(rt, session.env, conductor.io); } catch (e) { reportFailure([e], t0); return; }
    const pauseAtStart = pendingPause;
    pendingPause = false;
    await conductor.run(gen, { executableLines: tr.executableLines, name: m.name, pauseAtStart });
    session.format = conductor.format;
  } finally {
    conductor = null;
    busy = false;
  }
}

/**
 * Fast Run (docs/SCRIPT-STUDIO.md, seção 4): este Worker é novo para a execução (criado pelo host), com
 * env/decls vazios. Traduz em modo 'fast', carrega o módulo e chama `main(rt, env, io)` de forma síncrona.
 * Termina com out, ws (só as variáveis publicadas), [error] e done. Não envia `snapshot`.
 */
async function doRunFast(m) {
  const t0 = performance.now();
  busy = true;
  try {
    if (m.format) session.format = m.format;
    if (m.lang) session.lang = m.lang;
    session.env = Object.create(null);
    session.decls = Object.create(null);
    if (typeof rt.resetFigures === 'function') rt.resetFigures();
    const translate = translator.translate || translator.default;
    let tr;
    try {
      if (typeof translate !== 'function') throw new Error('translate.js não exporta translate()');
      tr = normalizeTranslation(translate(String(m.source ?? ''), { validate: true, mode: 'fast', knownVariables: [], lang: session.lang, externalFiles: externalSources(m) }));
    } catch (e) {
      reportFailure([e], t0);
      return;
    }
    if (tr.errors) { reportFailure(tr.errors, t0, tr.errors); return; }
    let mod;
    const url = createBlobUrl(new Blob([tr.code], { type: 'text/javascript' }));
    try {
      mod = await loadModule(url);
    } catch (e) {
      reportFailure([e], t0);
      return;
    } finally {
      revokeBlobUrl(url);
    }
    if (typeof mod.main !== 'function') { reportFailure([new Error('módulo gerado sem main()')], t0); return; }
    conductor = new Conductor({
      post: sourcePost(rawPost,tr.sourceLines),
      counter,
      env: session.env,
      decls: session.decls,
      format: session.format,
      lang: session.lang,
      yieldFn: yielder,
      rt,
      files: fileConfig(m),
      parfor: requestParfor,
      evlm: requestEvlm,
    });
    await conductor.runFast(() => mod.main(rt, session.env, conductor.io));
  } finally {
    conductor = null;
    busy = false;
  }
}

self.onmessage = (ev) => {
  const m = ev.data;
  switch (m && m.type) {
    case 'parfor-task': if (!busy) { busy=true; iterationTask(m).finally(()=>{busy=false;}); } break;
    case 'parfor-result': { const request=parallelRequests.get(m.id); if(request){ parallelRequests.delete(m.id); m.error ? request.reject(Object.assign(new rt.ScriptError(m.error.code || 'parforFailed',m.error.params),m.error)) : request.resolve(m.values); } break; }
    case 'evlm-result': { const request = evlmRequests.get(m.id); if (request) { evlmRequests.delete(m.id); if (m.error) request.reject(new Error(m.error)); else request.resolve(m.result); } break; }
    case 'run': if (!busy) { if (m.mode === 'fast') doRunFast(m); else doRun(m); } break;
    case 'pause': case 'step': case 'continue':
      if (busy && m.type === 'pause' && (!conductor || conductor.state === 'idle')) pendingPause = true;
      else if (conductor) conductor.handle(m.type, m);
      break;
    case 'selectFrame': if (conductor) conductor.selectFrame(m.index); break;
    case 'breakpoints':
      breakpoints = Array.isArray(m.lines) ? m.lines : [];
      if(Array.isArray(m.sourceBreakpoints))activeSourceBreakpoints=m.sourceBreakpoints;
      if (conductor) conductor.setBreakpoints(mapSourceBreakpoints(activeSourceLines,activeExecutableLines,[...breakpoints,...activeSourceBreakpoints]));
      else send({ type: 'breakpoints', breakpoints: resolveBreakpoints(lastExecLines, breakpoints) });
      break;
    case 'setFormat':
      if (['short', 'long', 'shortEng', 'longEng'].includes(m.format)) {
        session.format = m.format;
        if (conductor) conductor.format = m.format;
      }
      break;
    case 'restore': restore(m.snapshot, m.figures); break;
    // Fechar/desfazer pela aba da página (só com a sessão ociosa): o runtime apaga ou devolve a figura sem ecoar op.
    case 'figures':
      if (busy) break;
      if (m.action === 'close') rt.dropFigures(m.ids);
      else if (m.action === 'restore') rt.adoptFigure(m.spec);
      break;
    case 'ping': send({ type: 'pong', id: m.id }); break;
    default: break;
  }
};

// Kernels WebAssembly opcionais (A\B e inv por core/matrix.js; docs/WASM-KERNELS.md). Carregam em segundo plano: até lá,
// e se falharem, roda o JavaScript, com o mesmo resultado bit a bit.
initKernels().catch(() => {});
send({ type: 'ready', neutralized });
