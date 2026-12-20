// Canais de saída do runtime do EEVL Scripts: texto do script (fprintf, toc sem saída) e avisos (warning).
// Módulo ESM puro. O executor (fase 3) instala os destinos com setOutputSink/setWarningSink e encaminha ao
// console; sem destino instalado, o texto fica num buffer interno (útil nos testes: takeOutput/takeWarnings).

import { fail } from './errors.js';

let outputSink = null;
let warningSink = null;
let session = null;
let outBuffer = '';
let warnBuffer = [];

/** Instala o destino do texto do script: fn(text). null volta ao buffer interno. */
export function setOutputSink(fn) { outputSink = typeof fn === 'function' ? fn : null; }

/** Instala o destino dos avisos: fn({identifier, message}). null volta ao buffer interno. */
export function setWarningSink(fn) { warningSink = typeof fn === 'function' ? fn : null; }

/** Destinos instalados (ou null): o parfor os guarda e devolve em volta de uma simulação na iteração (exec/parfor-task.js). */
export function getOutputSink() { return outputSink; }
export function getWarningSink() { return warningSink; }

/** Escreve texto (sem acrescentar quebra de linha). */
export function writeOutput(text) {
  if (outputSink) outputSink(text); else outBuffer += text;
}

/** Emite um aviso. */
export function emitWarning(message, identifier = '', params = null) {
  const w = params ? { identifier, message, params } : { identifier, message };
  if (warningSink) warningSink(w); else warnBuffer.push(w);
}

/** Devolve e limpa o texto acumulado no buffer interno. */
export function takeOutput() { const t = outBuffer; outBuffer = ''; return t; }

/** Devolve e limpa os avisos acumulados no buffer interno. */
export function takeWarnings() { const w = warnBuffer; warnBuffer = []; return w; }

/**
 * Instala os ganchos da sessão (ambiente do script): { format(), setFormat(f), lang(), clc(),
 * clearVars(nomesOuNull), variableNames() }. null remove (as funções de sessão dão `noEnvironment`).
 */
export function setSession(hooks) { session = hooks && typeof hooks === 'object' ? hooks : null; }

/** Ganchos da sessão instalados, ou null. */
export function getSession() { return session; }

// ---- arquivos da pasta aberta (readmatrix, writematrix, ...) -------------------------------------------------------
// Contrato com o host/Worker: o condutor (exec/files-session.js, createFileSession) instala em setSession os ganchos
// `readTextFile(nome)` / `writeTextFile(nome, texto)`; o runtime só valida o nome (isValidFileName, ÚNICA validação) e os
// chama. Limites, "problemas" de leitura (arquivo grande, ilegível, não enviado) e o que foi escrito (envio `files-out`
// à página) ficam todos na sessão do condutor: o runtime NÃO guarda lista de escritos.
// Sem ganchos instalados (testes em node, uso direto do runtime), setFileSession({ files, folder }) dá uma pasta em
// memória: leitura de `files`, escrita que atualiza `files` (leitura posterior vê o escrito); `folder: null` = sem pasta.
// Sem nenhum dos dois o estado é "pasta aberta, sem arquivos".

let fileState = { files: Object.create(null), folder: true };

/** Pasta em memória para uso sem condutor: files = { nome: texto }, folder = null se não há pasta aberta. */
export function setFileSession(opts = {}) {
  const files = Object.create(null);
  if (opts.files) for (const k of Object.keys(opts.files)) files[k] = opts.files[k];
  fileState = { files, folder: opts.folder === undefined ? true : opts.folder };
}

/** Volta ao estado inicial (pasta aberta, sem arquivos). */
export function resetFileSession() { setFileSession({}); }

/**
 * Nome de arquivo aceito (regra única, também usada pelo condutor e pela página): texto não vazio e não só espaços, diferente
 * de '.', sem '/', '\\', '..', ':' nem caracteres de controle.
 */
export function isValidFileName(name) {
  if (typeof name !== 'string' || name.trim() === '' || name === '.') return false;
  if (/[/\\:]/.test(name) || name.includes('..')) return false;
  for (let i = 0; i < name.length; i++) if (name.charCodeAt(i) < 32) return false;
  return true;
}

/** Safe relative output path; existing text I/O retains its root-only contract. */
export function isValidOutputPath(name) {
  return typeof name === 'string' && name.length <= 240 && name.split('/').every(p => isValidFileName(p) && p.trim() === p && !/[<>|" ?*]/.test(p.replace(/ /g, '')) && !p.endsWith('.'));
}

/** Nome válido ou erro `badFileName`. */
export function checkFileName(name) {
  if (!(typeof session?.validFileName === 'function' ? session.validFileName(name) : isValidFileName(name))) fail('badFileName', { name: typeof name === 'string' ? name : '' });
  return name;
}

/** Texto do arquivo (sem BOM), ou erro `fileNotFound` (params { name, noFolder }) e os do condutor. */
export function readTextFile(name) {
  checkFileName(name);
  let text;
  if (session && typeof session.readTextFile === 'function') text = session.readTextFile(name);
  else if (name in fileState.files) text = fileState.files[name];
  if (typeof text !== 'string') fail('fileNotFound', { name, noFolder: fileState.folder === null });
  return text.charCodeAt(0) === 0xFEFF ? text.slice(1) : text;
}

/**
 * Caminho de um arquivo dentro da pasta aberta, com subpastas (`Semicondutores/SiC/x.evlm`): cada parte é um nome válido
 * (isValidFileName) e não há `.` nem `..` (o caminho já vem normalizado, assets/js/evlm/files.js). Só para os .evlm que
 * component('...') pede; o resto da leitura e da escrita de texto continua só na raiz.
 */
export function isValidProjectPath(path) {
  return typeof path === 'string' && path.length <= 1024 && path.split('/').every((p) => p !== '.' && p !== '..' && isValidFileName(p));
}
/** Texto de um arquivo pelo caminho na pasta aberta (subpastas incluídas), pelos mesmos ganchos de readTextFile. */
export function readProjectTextFile(path) {
  if (!isValidProjectPath(path)) fail('badFileName', { name: typeof path === 'string' ? path : '' });
  let text;
  if (session && typeof session.readTextFile === 'function') text = session.readTextFile(path);
  else if (path in fileState.files) text = fileState.files[path];
  if (typeof text !== 'string') fail('fileNotFound', { name: path, noFolder: fileState.folder === null });
  return text.charCodeAt(0) === 0xFEFF ? text.slice(1) : text;
}

/** Grava pelo gancho da sessão (o último vence, a leitura seguinte vê o escrito) ou, sem ganchos, na pasta em memória. */
export function writeTextFile(name, text) {
  checkFileName(name);
  if (session && typeof session.writeTextFile === 'function') session.writeTextFile(name, text);
  else fileState.files[name] = String(text);
}
