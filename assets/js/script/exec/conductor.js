// EEVL Scripts · fase 3 · condutor do modo de depuração (lógica pura).
//
// Consome o gerador `main(rt, env, io)` emitido pelo tradutor (docs/SCRIPT-STUDIO.md, seções 4, 5 e 9).
// O gerador dá `yield <linha>` antes de cada instrução. O condutor:
//   - acompanha a linha atual e conta instruções;
//   - implementa pausa, passo e continuar (e um conjunto de pontos de parada, para a UI futura);
//   - agrupa a saída em lotes (a cada ~50 ms ou acima de 200 itens) e a envia por `post(mensagem)`
//     com `seq` crescente;
//   - constrói o objeto `io` do contrato (display, publish, write, format, clc, clearVars...);
//   - converte exceções na mensagem `error` e termina sempre com `snapshot` + `done`.
// Sem APIs de Worker nem de DOM: roda em Node nos testes. O relógio e a devolução de controle ao
// laço de eventos são injetáveis, para testes determinísticos.

import { parforError, readPlan } from './parfor-data.js';
import { parforFiles, encodeModelInputs } from './parfor-evlm.js';
import { readProjectTextFile } from '../runtime/io.js';
import { formatValue } from '../runtime/format.js';
import { isStruct, deepElementCount, MAX_SNAPSHOT_DEPTH } from '../runtime/struct.js';
import { isTable } from '../runtime/table.js';
import { resolveBreakpoints } from './debug.js';
import { createFileSession } from './files-session.js';
import { localizeError, localizeWarning } from '../messages/index.js';

export const FORMATS = Object.freeze(['short', 'long', 'shortEng', 'longEng']);
export const MAX_FULL_ELEMENTS = 1e6; // acima disso o workspace recebe só um resumo (seção 4)
export const MAX_OUT_ITEMS = 200;
/** Texto máximo de console por execução (seção 4): acima disso a saída é descartada com um aviso, para que
 *  um laço com disp de textos longos não congele a página (o Stop continua respondendo). */
export const MAX_RUN_OUTPUT = 4 * 1024 * 1024;
/** Elementos máximos guardados no snapshot (≈ 200 MB de double): variáveis acima ficam de fora (`skipped`). */
export const MAX_SNAPSHOT_ELEMENTS = 2.5e7;
const OUTPUT_TRUNCATED = {
  'pt-BR': '[saída truncada: limite de texto por execução atingido]',
  en: '[output truncated: per-run text limit reached]',
  es: '[salida truncada: se alcanzó el límite de texto por ejecución]',
};
export const FLUSH_MS = 50;
export const SLICE_MS = 10;
export const FILES_FLUSH_MS = 250; // intervalo mínimo entre envios parciais `files-out`

// ---- valores ---------------------------------------------------------------------------------

const isMatrix = (v) => v !== null && typeof v === 'object' && v.type === 'matrix';

function elementCount(v) {
  if (isTable(v) || v?.type === 'cell') return deepElementCount(v, MAX_SNAPSHOT_ELEMENTS, MAX_SNAPSHOT_DEPTH);
  if (isMatrix(v)) return v.rows * v.cols;
  if (typeof v === 'string') return v.length;
  // basta saber se passa do maior limite; uma estrutura mais funda que MAX_SNAPSHOT_DEPTH conta como acima dele (Infinity)
  if (isStruct(v)) return deepElementCount(v, MAX_SNAPSHOT_ELEMENTS, MAX_SNAPSHOT_DEPTH);
  return 1;
}

function classOfValue(v) {
  if (typeof v === 'number' || (isMatrix(v) && !v.logical)) return 'double';
  if (typeof v === 'boolean' || (isMatrix(v) && v.logical)) return 'logical';
  if (typeof v === 'string') return 'char';
  if (v && v.type === 'sys') return 'sys';
  if (v && v.type === 'function') return 'function';
  if (isStruct(v)) return 'struct';
  if (isTable(v) || v?.type === 'cell') return v.type;
  return 'unknown';
}

/**
 * Cópia estruturalmente clonável de um valor (matrizes copiadas; valores opacos viram `null`). Uma estrutura com mais de
 * MAX_SNAPSHOT_DEPTH níveis também vira `null` (fica de fora, como um valor opaco): a recursão daqui, e a do postMessage, ficam limitadas.
 */
export function snapshotValue(v, copy = true, depth = 0) {
  if (isTable(v)) {
    if (depth >= MAX_SNAPSHOT_DEPTH) return null;
    const columns = v.columns.map((c) => snapshotValue(c, copy, depth + 1));
    if (columns.some((c) => c === null)) return null;
    return { type: 'table', rows: v.rows, cols: v.cols, names: v.names.slice(), columns, ...(v.descriptions ? { descriptions: v.descriptions.slice() } : {}), ...(v.timetable ? { timetable: true } : {}) };
  }
  if (v?.type === 'cell') {
    if (depth >= MAX_SNAPSHOT_DEPTH) return null;
    // posição a posição, como os campos de uma estrutura: uma função dentro deixa a célula toda de fora
    const items = [];
    for (const x of v.items) {
      const c = snapshotValue(x, copy, depth + 1);
      if (c === null && x !== null) return null;
      items.push(c);
    }
    return { type: 'cell', rows: v.rows, cols: v.cols, items };
  }
  if (isStruct(v)) {
    if (depth >= MAX_SNAPSHOT_DEPTH) return null;
    // campo a campo: uma estrutura com um valor opaco (função) fica toda de fora, como uma variável que é função
    const elems = [];
    for (const m of v.elems) {
      const e = new Map();
      for (const [f, x] of m) {
        const c = snapshotValue(x, copy, depth + 1);
        if (c === null && x !== null) return null;
        e.set(f, c);
      }
      elems.push(e);
    }
    return { type: 'struct', rows: v.rows, cols: v.cols, fields: [...v.fields], elems };
  }
  if (isMatrix(v)) {
    return copy ? { ...v, re: v.re.slice(), im: v.im ? v.im.slice() : null } : { ...v };
  }
  if (v === null || typeof v !== 'object') return typeof v === 'function' ? null : v;
  try { return structuredClone(v); } catch { return null; } // p.ex. função com closure
}

/** Resumo de um valor grande: {size, class, complex, min, max, first}. */
export function summarizeValue(v) {
  const size = isMatrix(v) || isStruct(v) || isTable(v) || v?.type === 'cell' ? [v.rows, v.cols] : typeof v === 'string' ? (v.length ? [1, v.length] : [0, 0]) : [1, 1];
  const out = { size, class: classOfValue(v), complex: isMatrix(v) && v.im !== null, min: null, max: null, first: [] };
  if (isMatrix(v)) {
    const { re, im } = v;
    let min = Infinity;
    let max = -Infinity;
    for (let i = 0; i < re.length; i++) {
      const x = im ? Math.hypot(re[i], im[i]) : re[i];
      if (x < min) min = x;
      if (x > max) max = x;
    }
    out.min = min === Infinity ? null : min;
    out.max = max === -Infinity ? null : max;
    out.first = Array.from(re.subarray(0, 10));
  } else if (typeof v === 'string') {
    out.first = [v.slice(0, 50)];
  } else if (out.class === 'function') {
    out.text = typeof v.text === 'string' ? v.text : '@';
  } else if (out.class === 'struct') {
    out.fields = v.fields.slice(0, 50);
  } else if (isTable(v)) {
    // o esquema de uma tabela grande (o visualizador do Workspace mostra nomes e tipos, sem os valores)
    out.names = v.names.slice(0, 200);
    out.types = v.columns.slice(0, 200).map((c) => (c?.type === 'cell' ? 'cell' : c?.type === 'struct' ? 'struct' : (c?.logical || typeof c === 'boolean') ? 'logical' : c?.im ? 'complex' : 'double'));
    if (v.descriptions) out.descriptions = v.descriptions.slice(0, 200);
  }
  return out;
}

/** Entrada de `ws` para uma variável: valor completo (cópia) ou resumo (acima de 1e6 elementos). */
export function wsEntry(name, value, decl) {
  // `decl`: registro de declaração; só `int` é informado à UI (coluna de tipo e exibição sem notação científica).
  const extra = decl && decl.typeName === 'int' ? { decl: 'int' } : {};
  if (elementCount(value) > MAX_FULL_ELEMENTS) return { name, value: null, summary: summarizeValue(value), ...extra };
  const copy = snapshotValue(value);
  // valor opaco (função, com closures): não é clonável; a UI recebe só o resumo (`class`, `text`)
  if (copy === null && value !== null) return { name, value: null, summary: summarizeValue(value) };
  return { name, value: copy, summary: null, ...extra };
}

// ---- erros -----------------------------------------------------------------------------------

/** Converte qualquer exceção na forma `{code, params, message, line, func}` da mensagem `error`. */
export function errorToMessage(e, fallbackLine = null, lang = 'pt-BR') {
  const known = e && typeof e === 'object' && typeof e.code === 'string';
  let line = null;
  if (e && typeof e === 'object') {
    if (Number.isFinite(e.line)) line = e.line;
    else if (e.loc && Number.isFinite(e.loc.line)) line = e.loc.line;
  }
  if (line === null) line = fallbackLine;
  if (known) {
    return {
      code: e.code,
      params: e.params && typeof e.params === 'object' ? e.params : {},
      message: localizeError(e.code, e.params, lang, String(e.message)),
      line,
      func: e.func ?? null,
    };
  }
  const detail = e && e.message !== undefined ? String(e.message) : String(e);
  return {
    code: 'internalError',
    params: { detail },
    message: localizeError('internalError', { detail }, lang, `Erro interno: ${detail}`),
    line,
    func: null,
  };
}

// ---- remetente com seq -----------------------------------------------------------------------

/** `send(msg)` acrescenta `seq` crescente; `counter` pode ser compartilhado (um por Worker). */
export function makeSender(post, counter = { n: 0 }) {
  return (msg) => { counter.n += 1; post({ ...msg, seq: counter.n }); };
}

/** Prefixo traduzido dos avisos (`warning`) no console. */
export const WARNING_PREFIX = Object.freeze({ 'pt-BR': 'Aviso: ', en: 'Warning: ', es: 'Advertencia: ' });
export const warningPrefix = (lang) => WARNING_PREFIX[lang] ?? WARNING_PREFIX['pt-BR'];

const defaultYield = () => new Promise((resolve) => setTimeout(resolve, 0));

// ---- condutor --------------------------------------------------------------------------------

export class Conductor {
  /**
   * @param {object} o
   * @param {(m:object)=>void} o.post recebe cada mensagem Worker -> página (já com `seq`)
   * @param {{n:number}} [o.counter] contador de `seq` compartilhado
   * @param {object} o.env workspace do script (Object.create(null)), persiste entre execuções
   * @param {object} o.decls tabela de declarações, persiste com `env`
   * @param {string} [o.format] formato numérico da sessão
   * @param {string} [o.lang] idioma da saída
   * @param {()=>number} [o.now] relógio em ms
   * @param {()=>Promise} [o.yieldFn] devolve o controle ao laço de eventos (injetável)
   * @param {number} [o.sliceMs] trabalho contínuo máximo entre devoluções de controle
   * @param {number} [o.checkEvery] a cada quantas instruções consulta o relógio
   * @param {number} [o.flushMs] intervalo máximo entre lotes
   * @param {number} [o.maxItems] itens de saída por lote
   */
  constructor(o) {
    this.send = makeSender(o.post, o.counter);
    this.env = o.env;
    this.decls = o.decls;
    this.format = o.format || 'short';
    this.lang = o.lang || 'pt-BR';
    this.now = o.now || (() => performance.now());
    this.yieldFn = o.yieldFn || defaultYield;
    this.sliceMs = o.sliceMs ?? SLICE_MS;
    this.checkEvery = o.checkEvery ?? 64;
    this.flushMs = o.flushMs ?? FLUSH_MS;
    this.maxItems = o.maxItems ?? MAX_OUT_ITEMS;
    this.requested = []; // breakpoints pedidos pela página (linhas)
    this.breakpoints = new Set(); // linhas executáveis já ajustadas; ao receber o yield de uma delas, pausa antes de executá-la
    this.execLines = null; // linhas executáveis do módulo em execução (ajuste dos breakpoints)
    this.frames = []; // pilha de chamadas: [{name, kind, line, names, getter}], o script primeiro
    this.scriptName = 'script';
    this.selected = 0; // quadro selecionado na pausa (0 = o mais interno)
    this.stepMode = null; // {kind: 'into' | 'over' | 'out', depth} do passo em andamento
    this.errObj = null;
    this.errFrames = [];
    this.statements = 0;
    this.line = null;
    this.state = 'idle'; // 'idle' | 'running' | 'paused'
    this.pauseReq = false;
    this.stepReq = false;
    this.wake = null;
    this.outItems = [];
    this.outBytes = 0; // texto enviado nesta execução (limite MAX_RUN_OUTPUT)
    this.maxRunOutput = o.maxRunOutput ?? MAX_RUN_OUTPUT;
    this.pending = new Map(); // nome -> entrada de ws (coalescência por lote)
    this.sentLine = null;
    this.lastFlush = 0;
    this.timeFlush = false; // modo rápido: a saída é descarregada por tempo (a cada flushMs), não por instrução
    this.rt = o.rt || null; // runtime (módulo ou objeto congelado); sem ele o condutor não instala canais
    this.parfor = o.parfor || (() => Promise.reject(parforError('parfor execution is unavailable')));
    this.evlm = o.evlm || null; // simulate/validate: pedido à página (runtime-worker.js -> exec/evlm-host.js)
    this.fileCfg = o.files || null; // sessão de arquivos da execução ({files, folder, problems}); ver runtime/files.js
    this.fileSess = null; // sessão de arquivos da execução em curso (files-session.js)
    this.filesSentAt = -Infinity; // instante do último `files-out` (envio parcial limitado por tempo)
    this.io = this.#makeIo();
  }

  /**
   * Instala os canais do runtime no começo de CADA execução: saída, avisos (com prefixo traduzido),
   * estado de avisos zerado e ganchos de sessão (format/lang/clc/clear/who). Tolera runtime sem
   * `setSession` (antes da integração).
   */
  installRuntime(rt = this.rt) {
    if (!rt) return;
    const self = this;
    if (typeof rt.setOutputSink === 'function') rt.setOutputSink((text) => self.io.write(text));
    if (typeof rt.setWarningSink === 'function') {
      rt.setWarningSink((w) => self.io.writeWarning(`${warningPrefix(self.lang)}${w && w.message !== undefined ? localizeWarning(w.identifier, w.params, w.message, self.lang) : ''}`));
    }
    if (typeof rt.resetWarningState === 'function') rt.resetWarningState();
    if (typeof rt.setActiveIo === 'function') rt.setActiveIo(self.io);
    if (typeof rt.resetFigureExportLimits === 'function') rt.resetFigureExportLimits();
    if (typeof rt.setFigureHook === 'function') rt.setFigureHook(() => { if (self.timeFlush) self.#tickFlush(); });
    // Arquivos da execução: ganchos readTextFile/writeTextFile da sessão (as funções de dados do runtime só chamam estes).
    self.fileSess = createFileSession(self.fileCfg || {}, { onWrite: () => self.#tickFiles() });
    if (typeof rt.setSession === 'function') {
      rt.setSession({
        ...(self.fileSess.validFileName ? { validFileName: self.fileSess.validFileName } : {}),
        readTextFile: (name) => self.fileSess.readTextFile(name),
        writeTextFile: (name, text) => self.fileSess.writeTextFile(name, text),
        format: () => self.format,
        setFormat: (f) => self.io.setFormat(f),
        lang: () => self.lang,
        clc: () => self.io.clc(),
        clearVars: (names) => self.io.clearVars(names),
        variableNames: () => Object.keys(self.env),
      });
    }
  }

  /**
   * Arquivos escritos pelo script (`writeTextFile`): `files-out {files: {nome: texto}}` com o que mudou desde o último envio. Sai
   * no máximo a cada FILES_FLUSH_MS enquanto o script roda (um Stop encerra o Worker e perderia o que ficou só na memória) e
   * sempre antes do `snapshot`/`done` (`#sendFiles`).
   */
  #tickFiles() {
    const t = this.now();
    if (t - this.filesSentAt >= FILES_FLUSH_MS) this.#sendFiles();
  }

  #sendFiles() {
    const w = this.fileSess ? this.fileSess.take() : null;
    this.filesSentAt = this.now();
    if (w) this.send({ type: 'files-out', files: w });
  }

  // -- io do contrato --

  #makeIo() {
    const self = this;
    return {
      // simulate no parfor (exec/parfor-evlm.js): os descritores de component() seguem como dados, e os .evlm citados, lidos aqui
      parfor: async (text, bounds, inputs, outputs, ...rest) => {
        const files = parforFiles(readPlan(text), inputs, readProjectTextFile);
        const args = [text, bounds, encodeModelInputs(inputs), outputs, ...rest];
        if (files) { while (args.length < 5) args.push(undefined); args.push(files); }
        return self.parfor(...args);
      },
      ...(self.evlm ? { evlm: (req) => self.evlm(req) } : {}),
      env: self.env,
      decls: self.decls,
      get format() { return self.format; },
      get lang() { return self.lang; },
      write(text) {
        if (self.outBytes > self.maxRunOutput) return; // já truncada: descarta
        let s = String(text);
        if (!s.endsWith('\n')) s += '\n';
        self.outBytes += s.length;
        if (self.outBytes > self.maxRunOutput) {
          const room = Math.max(0, s.length - (self.outBytes - self.maxRunOutput));
          s = `${s.slice(0, room)}${room && !s.slice(0, room).endsWith('\n') ? '\n' : ''}${OUTPUT_TRUNCATED[self.lang] || OUTPUT_TRUNCATED.en}\n`;
        }
        self.outItems.push(s);
        if (self.outItems.length > self.maxItems) self.flush();
        else if (self.timeFlush) self.#tickFlush();
      },
      /** Aviso: sai como mensagem `out` própria (`kind: 'warning'`), para a UI dar estilo. */
      writeWarning(text) {
        const s = String(text);
        self.flush();
        self.send({ type: 'out', text: s.endsWith('\n') ? s : `${s}\n`, kind: 'warning' });
      },
      display(name, value) {
        const d = self.decls[name];
        self.io.write(formatValue(value, { name, format: self.format, lang: self.lang, asInt: !!d && d.typeName === 'int' }));
        self.io.publish(name, value);
      },
      publish(name, value) {
        self.pending.delete(name); // a última publicação vale e ocupa a última posição
        self.pending.set(name, wsEntry(name, value, self.decls[name]));
        if (self.timeFlush) self.#tickFlush();
      },
      setFormat(f) {
        if (!FORMATS.includes(f)) return false;
        self.format = f;
        self.send({ type: 'format', format: f });
        return true;
      },
      clc() {
        self.outItems.length = 0; // o que ainda não foi enviado seria apagado de qualquer modo
        self.send({ type: 'clc' });
      },
      // Depuração (rt.enterFrame/leaveFrame/atLine): pilha de chamadas e pilha do erro.
      enterFrame(name, names, getter) { self.frames.push({ name, kind: 'function', line: null, names, getter }); },
      leaveFrame() { if (self.frames.length > 1) self.frames.pop(); },
      unwind(err, func, line) {
        if (self.errObj !== err) { self.errObj = err; self.errFrames = []; }
        self.errFrames.push({ name: func ?? self.scriptName, kind: func ? 'function' : 'script', line });
      },
      clearVars(names) {
        const all = names === null || names === undefined;
        if (all && self.rt && typeof self.rt.persistReset === 'function') self.rt.persistReset(self.io);
        const list = all ? Object.keys(self.env) : [...names];
        for (const n of list) {
          delete self.env[n];
          delete self.decls[n];
          self.pending.delete(n);
        }
        self.send({ type: 'cleared', names: list, all });
      },
    };
  }

  /** Modo rápido: descarrega o lote se já passou `flushMs` desde o último envio. */
  #tickFlush() {
    if (this.now() - this.lastFlush >= this.flushMs) this.flush();
  }

  // -- mensagens da página --

  /**
   * 'pause' | 'step' | 'continue'. `step` aceita `{mode: 'into' | 'over' | 'out'}` (padrão 'into': a próxima
   * instrução, entrando em funções do usuário). Parado: retoma no modo pedido; em execução: `step` pausa.
   */
  handle(type, opts = {}) {
    if (type === 'pause') {
      if (this.state === 'running') this.pauseReq = true;
    } else if (type === 'step') {
      if (this.state === 'paused') {
        const mode = ['into', 'over', 'out'].includes(opts && opts.mode) ? opts.mode : 'into';
        this.stepMode = { kind: mode, depth: this.frames.length };
        this.state = 'running';
        this.#wake();
      } else if (this.state === 'running') this.pauseReq = true;
    } else if (type === 'continue') {
      this.pauseReq = false;
      this.stepMode = null;
      if (this.state === 'paused') { this.state = 'running'; this.#wake(); }
    }
  }

  /**
   * Define os breakpoints (linhas pedidas; substitui o conjunto) e ajusta cada um à próxima linha executável.
   * Pode ser chamado a qualquer momento. Em execução ou parado, responde `breakpoints {breakpoints: [{line, resolved}]}`.
   */
  setBreakpoints(lines) {
    this.requested = [...(lines || [])];
    return this.#applyBreakpoints(this.state !== 'idle');
  }

  #applyBreakpoints(report) {
    const res = resolveBreakpoints(this.execLines, this.requested);
    this.breakpoints = new Set(res.filter((r) => r.resolved !== null).map((r) => r.resolved));
    if (report) this.send({ type: 'breakpoints', breakpoints: res });
    return res;
  }

  /** Quadros da pilha, o mais interno primeiro: [{index, name, kind, line}]. */
  stackFrames() {
    return this.frames.map((f, i) => ({ index: this.frames.length - 1 - i, name: f.name, kind: f.kind, line: f.line })).reverse();
  }

  /** Variáveis do quadro `index` (0 = mais interno), formatadas e limitadas como as do workspace (`wsEntry`). */
  frameVars(index) {
    const f = this.frames[this.frames.length - 1 - index];
    if (!f) return [];
    if (f.kind === 'script') return Object.keys(this.env).map((k) => wsEntry(k, this.env[k], this.decls[k]));
    const vals = f.getter();
    const out = [];
    f.names.forEach((n, i) => { if (vals[i] !== undefined) out.push(wsEntry(n, vals[i])); });
    return out;
  }

  /** Página -> condutor, só parado: escolhe o quadro e responde `frame {selected, line, vars}`. */
  selectFrame(index) {
    if (this.state !== 'paused') return false;
    const i = Math.trunc(Number(index));
    if (!(i >= 0 && i < this.frames.length)) return false;
    this.selected = i;
    this.send({ type: 'frame', selected: i, line: this.frames[this.frames.length - 1 - i].line, vars: this.frameVars(i) });
    return true;
  }

  #wake() { const w = this.wake; this.wake = null; if (w) w(); }

  // -- envio em lotes --

  /** Envia saída e variáveis pendentes e a linha atual (se mudou). Ordem: out, ws, fig, line. */
  flush() {
    if (this.outItems.length) {
      const text = this.outItems.join('');
      this.outItems.length = 0;
      this.send({ type: 'out', text });
    }
    if (this.pending.size) {
      const vars = [...this.pending.values()];
      this.pending.clear();
      this.send({ type: 'ws', vars });
    }
    const notation = this.rt?.notationState?.();
    if (notation) {
      const signature = JSON.stringify(notation);
      if (signature !== this.notationSignature) {
        this.notationSignature = signature;
        if (notation.mode !== 'auto' || notation.names.length || this.notationSent) {
          this.notationSent = true;
          this.send({ type: 'notation', notation });
        }
      }
    }
    const fig = this.rt && typeof this.rt.takeFigureOps === 'function' ? this.rt.takeFigureOps() : null;
    if (fig) this.send({ type: 'fig', ops: fig.ops, current: fig.current });
    const exports = this.rt?.takeFigureExports?.();
    if (exports?.length) this.send({ type: 'fig-export', requests: exports });
    if (this.line !== null && this.line !== this.sentLine) {
      this.sentLine = this.line;
      this.send({ type: 'line', line: this.line });
    }
    this.lastFlush = this.now();
  }

  // -- execução --

  #step(gen) {
    const error=this.resumeError, value=this.resumeValue, rejected=this.resumeRejected;
    this.resumeError=null;this.resumeValue=undefined;this.resumeRejected=false;
    const r = rejected ? gen.throw(error) : gen.next(value);
    if (!r.done && r.value && typeof r.value.then === 'function') { this.pendingAwait = r.value; return false; }
    if (r.done) return true;
    if (typeof r.value === 'number') {
      this.line = r.value;
      const top = this.frames[this.frames.length - 1];
      if (top) top.line = r.value;
    }
    this.statements += 1;
    return false;
  }

  /**
   * Motivo da pausa depois de um yield (ou null). Passos e breakpoints contam por INSTRUÇÃO (cada yield), não por
   * linha: duas instruções na mesma linha (`a = 1; b = 2`) são dois passos e um breakpoint nela para nas duas.
   */
  #pauseReason() {
    const depth = this.frames.length;
    if (this.pauseReq) return 'pause';
    if (this.breakpoints.size && this.breakpoints.has(this.line)) return 'breakpoint';
    const s = this.stepMode;
    if (s && (s.kind === 'into' || (s.kind === 'over' && depth <= s.depth) || (s.kind === 'out' && depth < s.depth))) return 'step';
    return null;
  }

  /** Pausa: envia `paused` (linha, motivo, pilha e variáveis do quadro 0) e espera `step`/`continue`. */
  async #pausedLoop(reason) {
    this.flush();
    this.pauseReq = false;
    this.stepMode = null;
    this.selected = 0;
    this.state = 'paused';
    this.send({ type: 'paused', line: this.line, reason, frames: this.stackFrames(), selected: 0, vars: this.frameVars(0) });
    while (this.state === 'paused') await new Promise((resolve) => { this.wake = resolve; });
  }

  /**
   * Executa o gerador até o fim ou erro. Nunca rejeita: erros viram `error`.
   * Ao final: saída pendente, [error], snapshot e done.
   * `opts.executableLines`: linhas com instrução (ajuste dos breakpoints); `opts.name`: nome do script na pilha.
   */
  async run(gen, opts = {}) {
    this.pendingAwait=null;this.resumeError=null;this.resumeValue=undefined;this.resumeRejected=false;
    const t0 = this.now();
    this.lastFlush = t0;
    this.statements = 0;
    this.line = null;
    this.sentLine = null;
    this.state = 'running';
    this.pauseReq = !!opts.pauseAtStart; // pausa pedida antes de o condutor existir
    this.stepReq = false;
    this.outBytes = 0;
    this.scriptName = opts.name || 'script';
    this.frames = [{ name: this.scriptName, kind: 'script', line: null, names: null, getter: null }];
    this.stepMode = null;
    this.errObj = null;
    this.errFrames = [];
    this.execLines = opts.executableLines || null;
    if (this.requested.length) this.#applyBreakpoints(true);
    let failed = false;
    this.installRuntime();
    try {
      let finished = false;
      while (!finished) {
        const s0 = this.now();
        let n = 0;
        for (;;) {
          if (this.#step(gen)) { finished = true; break; }
          if (this.pendingAwait) {
            try { this.resumeValue = await this.pendingAwait; } catch (error) { this.resumeError = error; this.resumeRejected=true; }
            this.pendingAwait = null;
            continue;
          }
          const reason = this.#pauseReason();
          if (reason) {
            await this.#pausedLoop(reason);
            break; // retomou: nova fatia
          }
          if (this.outItems.length > this.maxItems) this.flush();
          if (++n % this.checkEvery === 0) {
            const t = this.now();
            if (t - this.lastFlush >= this.flushMs) this.flush();
            if (t - s0 >= this.sliceMs) break;
          }
        }
        if (finished) break;
        if (this.now() - this.lastFlush >= this.flushMs) this.flush();
        await this.yieldFn(); // deixa chegar pause/step/continue
      }
    } catch (e) {
      failed = true;
      this.flush();
      const em = errorToMessage(e, this.line, this.lang);
      if (this.errObj === e && this.errFrames.length) em.stack = this.errFrames; // pilha do erro, o quadro mais interno primeiro
      this.send({ type: 'error', error: em });
    }
    this.frames = [];
    this.state = 'idle';
    this.flush();
    this.#sendFiles();
    this.send({ type: 'snapshot', ...this.snapshot() });
    this.send({ type: 'done', stats: { ms: this.now() - t0, statements: this.statements, ok: !failed } });
  }

  /**
   * Modo rápido (docs/SCRIPT-STUDIO.md, seção 4): executa `callMain()` (que chama o `main(rt, env, io)`
   * síncrono do módulo emitido) de uma vez, sem fatias, pausa nem passo. A saída e as variáveis publicadas
   * saem em lotes por tempo (postMessage de um Worker ocupado continua sendo entregue). No fim: out, ws,
   * [error] e done; sem `snapshot` (o workspace do modo rápido não volta à sessão de depuração).
   */
  runFast(callMain) {
    const t0 = this.now();
    this.lastFlush = t0;
    this.statements = 0;
    this.line = null;
    this.sentLine = null;
    this.state = 'running';
    this.outBytes = 0;
    this.timeFlush = true;
    const finish = (error, failed=false) => {
      this.timeFlush = false; this.state = 'idle'; this.flush(); this.#sendFiles();
      if (failed) this.send({ type: 'error', error: errorToMessage(error, null, this.lang) });
      this.send({ type: 'done', stats: { ms: this.now() - t0, statements: 0, ok: !failed } });
    };
    try {
      this.installRuntime();
      const result = callMain();
      if (result && typeof result.then === 'function') return result.then(() => finish(), error=>finish(error,true));
    } catch (error) { finish(error,true); return; }
    finish();
  }

  /** `{env, decls}` clonáveis; valores opacos (funções) ficam de fora e seus nomes em `skipped`. */
  snapshot() {
    // Sem protótipo: uma variável chamada __proto__ é uma chave comum (com {} ela trocaria o protótipo e sumiria).
    const env = Object.create(null);
    const decls = Object.create(null);
    const skipped = [];
    let total = 0;
    for (const k of Object.keys(this.env)) {
      const v = this.env[k];
      const n = elementCount(v);
      if (total + n > MAX_SNAPSHOT_ELEMENTS) { skipped.push(k); continue; } // grande demais para guardar
      total += n;
      const s = snapshotValue(v, false); // postMessage copia
      if (s === null && v !== null) skipped.push(k);
      else env[k] = s;
    }
    for (const k of Object.keys(this.decls)) if (k in env) decls[k] = { ...this.decls[k], size: this.decls[k].size ? [...this.decls[k].size] : null };
    return { env, decls, skipped, ...(this.rt?.notationState ? { notation: this.rt.notationState() } : {}) };
  }
}
