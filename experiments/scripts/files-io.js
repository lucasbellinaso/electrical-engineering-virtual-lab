// Arquivos da pasta do computador para o script (EEVL Scripts): leitura antes da execução e gravação depois. Módulo ESM sem
// dependência de DOM (o File System Access entra por `dirHandle`; o download por uma função injetada), testado em Node com pastas
// simuladas (tests/script-files-host.test.mjs). Contrato com o runtime: docs/SCRIPT-EXECUTION.md, "Arquivos da pasta".
import { executableStem, protectedFunctionName } from '../../assets/js/script/translate/protected-names.js';
import { writeDirectoryFile, downloadFile, indexProjectDirectory } from '../../assets/js/project-directory.js?v=1.1.183';
import { scanFileNames, mayUseFiles } from '../../assets/js/script/translate/files.js';
import { isValidOutputPath, isValidProjectPath } from '../../assets/js/script/runtime/io.js';
import { FILE_LIMITS, isValidFileName, utf8Length } from '../../assets/js/script/exec/files-session.js';
import { collectFilesAsync, fileRefs } from '../../assets/js/evlm/files.js';
import { readHeader } from '../../assets/js/script-header.js';
import { sha256Text } from '../../assets/js/evlm/sha256.js';

export { mayUseFiles as needsFiles, isValidFileName };
const LINK_FILES = 32;   // quantos arquivos vizinhos um link pode pedir
export const LIMIT_MB = FILE_LIMITS.maxFileBytes / 1048576;

// Extensões que nunca são enviadas quando o nome não é literal (binários comuns; o texto delimitado pode ter qualquer outra).
const BINARY = new Set(['pdf', 'png', 'jpg', 'jpeg', 'gif', 'webp', 'bmp', 'ico', 'svgz', 'zip', 'gz', 'tgz', '7z', 'rar', 'tar', 'xz', 'bz2',
  'xlsx', 'xls', 'xlsm', 'xlsb', 'ods', 'docx', 'doc', 'pptx', 'ppt', 'odt', 'exe', 'dll', 'so', 'dylib', 'bin', 'mat', 'mp3', 'mp4', 'wav', 'avi',
  'mov', 'mkv', 'flac', 'ogg', 'woff', 'woff2', 'ttf', 'otf', 'class', 'jar', 'iso', 'dmg', 'sqlite', 'db']);
const isBinaryName = (name) => { const i = name.lastIndexOf('.'); return i > 0 && BINARY.has(name.slice(i + 1).toLowerCase()); };
const MB = (n) => Math.ceil(n / 1048576);
const stripBom = (t) => (t.charCodeAt(0) === 0xFEFF ? t.slice(1) : t);

/**
 * Lê da pasta aberta o que a execução pode pedir. `knownVariables`: nomes do workspace (para o escaneamento do texto).
 * Devolve {folder, files, fileProblems, all, sentCount, sentBytes}:
 *   - sem pasta (`dirHandle` null): {folder: null, files: {}} (o runtime dará "nenhuma pasta aberta" quando o script pedir arquivo);
 *   - nomes literais, também em subpastas (`dados/a.csv`): só esses arquivos; os ausentes simplesmente faltam (erro quando o script chamar readmatrix);
 *   - nome não literal (`all`): todos os arquivos da pasta que não têm extensão binária, os da raiz antes dos das subpastas, até 20 MB no total (o resto vira
 *     `fileProblems` com fileNotSent);
 *   - arquivo maior que 20 MB ou ilegível: `fileProblems[nome]` (fileTooLarge / fileReadError).
 */
export async function prepareRunFiles({ source, dirHandle, knownVariables = [], beside = null }) {
  const out = { folder: dirHandle ? dirHandle.name : null, files: {}, fileProblems: undefined, all: false, sentCount: 0, sentBytes: 0 };
  if (beside) return besideLinkFiles(out, source, beside, knownVariables);
  if (!dirHandle) return out;
  const scan = scanFileNames(source, { knownVariables });
  const problems = {};
  const put = (name, text) => { out.files[name] = text; out.sentCount++; out.sentBytes += text.length; };
  const readFile = async (name, handle) => {
    try {
      const f = await handle.getFile();
      if (f.size > FILE_LIMITS.maxFileBytes) { problems[name] = { code: 'fileTooLarge', params: { mb: MB(f.size), limit: LIMIT_MB } }; return 0; }
      put(name, stripBom(await f.text()));
      return f.size;
    } catch { problems[name] = { code: 'fileReadError', params: {} }; return 0; }
  };
  const index = await indexProjectDirectory(dirHandle,{symbolOf:executableStem,isReserved:protectedFunctionName});
  if (!scan.dynamic) {
    for (const name of scan.read) {
      if (!isValidProjectPath(name) || name in out.files) continue; // nome inválido: o runtime dá badFileName ao ser chamado
      let h;
      try { const parts = name.split('/'), leaf = parts.pop(); let d = dirHandle; for (const p of parts) d = await d.getDirectoryHandle(p); h = await d.getFileHandle(leaf); } catch (e) {
        if (!e || (e.name !== 'NotFoundError' && e.name !== 'TypeMismatchError')) problems[name] = { code: 'fileReadError', params: {} };
        continue; // ausente: sem erro agora
      }
      await readFile(name, h);
    }
  } else {
    out.all = true;
    let budget = FILE_LIMITS.maxTotalBytes;
    const depth = (p) => p.split('/').length;
    const entries = index.entries.filter((e) => e.kind === 'file' && isValidProjectPath(e.path) && !isBinaryName(e.name)).map((e) => [e.path, e.handle])
      .sort((a, b) => depth(a[0]) - depth(b[0]) || (a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : 0));
    for (const [name, h] of entries) {
      let size;
      try { size = (await h.getFile()).size; } catch { problems[name] = { code: 'fileReadError', params: {} }; continue; }
      if (size > FILE_LIMITS.maxFileBytes) { problems[name] = { code: 'fileTooLarge', params: { mb: MB(size), limit: LIMIT_MB } }; continue; }
      if (size > budget) { problems[name] = { code: 'fileNotSent', params: { limit: LIMIT_MB } }; continue; }
      budget -= await readFile(name, h);
    }
  }
  let codeBudget = FILE_LIMITS.maxTotalBytes - out.sentBytes;
  for (const group of index.bySymbol.values()) {
    for (const entry of group) {
      const name=entry.path;
      if (index.conflicts.get(name)?.kind==='reserved') continue;
      // Preserve duplicate names even when a file cannot be read: the linker must reject ambiguity.
      if(group.length>1){out.files[name]='';continue;}
      if(Object.hasOwn(out.files,name))continue;
      try {
        const f=await entry.handle.getFile();
        if(f.size>codeBudget||f.size>FILE_LIMITS.maxFileBytes)continue;
        codeBudget-=await readFile(name,entry.handle);
      } catch { problems[name]={code:'fileReadError',params:{}}; }
    }
  }
  // os .evlm que os modelos pedem com component('x.evlm'), lidos pelo caminho (subpastas e ../ dentro da pasta), separados da busca de
  // funções: um nome com hífen ou espaço, igual a uma função reservada ou repetido em outra subpasta não importa, porque o caminho é dado.
  // Só as dependências de verdade (fileRefs: nada de comentário nem de texto) são lidas, com os limites de quantidade, profundidade e
  // tamanho; o que um limite deixa de fora vai como problema do arquivo, e o validador o diz como limite, não como arquivo ausente.
  const sizes = new Map();
  const readAt = async (path) => {
    const parts = path.split('/');
    let d = dirHandle;
    try {
      for (const part of parts.slice(0, -1)) d = await d.getDirectoryHandle(part);
      const f = await (await d.getFileHandle(parts[parts.length - 1])).getFile();
      if (f.size > FILE_LIMITS.maxFileBytes) { sizes.set(path, f.size); return { error: 'fileTooLarge' }; }
      return stripBom(await f.text());
    } catch { return null; }
  };
  const evlmRoots = Object.keys(out.files).filter((n) => /\.evlm$/i.test(n) && out.files[n] && !n.includes('/'));
  const jobs = [...evlmRoots.map((n) => [out.files[n], n]), ...(fileRefs(source).length ? [[source, '']] : [])];
  for (const [text, from] of jobs) {
    const got = await collectFilesAsync(text, { path: from, read: readAt });
    for (const [p, t] of Object.entries(got.files)) if (!out.files[p]) put(p, t);
    for (const [p, why] of Object.entries(got.skipped)) if (why === 'size') problems[p] = { code: 'fileTooLarge', params: { mb: MB(sizes.get(p) ?? 0), limit: LIMIT_MB } };
  }
  if (Object.keys(problems).length) out.fileProblems = problems;
  return out;
}

/** O nome de cada arquivo ao baixar, sem pastas: `saida/b.csv` vira `saida__b.csv`, com ` (2)` quando outro já tem esse nome (maiúsculas não distinguem). Quem não tem pasta fica com o seu. */
export function downloadNames(paths) {
  const out = new Map(), used = new Set();
  for (const p of [...paths].sort((a, b) => a.includes('/') - b.includes('/'))) {
    const flat = p.replaceAll('/', '__'), dot = flat.lastIndexOf('.') > 0 ? flat.lastIndexOf('.') : flat.length; let n = flat;
    for (let k = 2; used.has(n.toLowerCase()); k++) n = `${flat.slice(0, dot)} (${k})${flat.slice(dot)}`;
    used.add(n.toLowerCase()); out.set(p, n);
  }
  return out;
}
/**
 * O mesmo para um script aberto por link, sem pasta: `beside(caminho) -> {text} | {error}` lê o vizinho no mesmo repositório e na mesma revisão. Um link não lista uma pasta, então
 * vão os arquivos que o texto nomeia: os de readmatrix e parecidos, os `component('x.evlm')`, e os das linhas `% @file` (nome calculado e funções em outro `.m`), que também podem
 * trazer o sha256. `unchecked`: tudo o que foi pedido, direto ou por uma função ou modelo ao lado, sem sha256 no script. `caminho` é a partir do arquivo aberto, e nada sai dessa pasta, como na pasta do computador.
 */
async function besideLinkFiles(out, source, beside, knownVariables) {
  out.folder = beside.folder;
  const declared = new Map(readHeader(source).files.map((f) => [f.path, f.sha256])), problems = {}, seen = new Map();
  const get = async (path) => {
    if (!isValidProjectPath(path)) return null;
    if (!seen.has(path)) seen.set(path, (async () => {
      if (seen.size >= LINK_FILES) { problems[path] = { code: 'fileLinkLimit', params: { limit: LINK_FILES } }; return null; }
      const r = await beside.read(path);
      if (r.error) { if (r.error === 'tooBig') problems[path] = { code: 'fileTooLarge', params: { mb: r.mb, limit: r.mb } }; else if (r.error !== 'linkMissing') problems[path] = { code: 'fileReadError', params: {} }; return null; }
      if (declared.get(path) && sha256Text(r.text) !== declared.get(path)) { problems[path] = { code: 'fileHash', params: {} }; return null; }
      return stripBom(r.text);
    })());
    return seen.get(path);
  };
  const put = (name, text) => { if (typeof text === 'string' && !Object.hasOwn(out.files, name)) { out.files[name] = text; out.sentCount++; out.sentBytes += text.length; } };
  const names = [...new Set([...declared.keys(), ...scanFileNames(source, { knownVariables }).read])];
  await Promise.all(names.map(async (n) => put(n, await get(n))));
  // o que uma função em outro arquivo lê também conta, e os modelos trazem os deles
  for (const n of names.filter((x) => /\.(m|evls)$/i.test(x) && out.files[x])) for (const m of scanFileNames(out.files[n]).read) put(m, await get(m));
  for (const [text, from] of [[source, ''], ...Object.entries(out.files).filter(([n]) => /\.evlm$/i.test(n)).map(([n, t]) => [t, n])]) for (const [p, t] of Object.entries((await collectFilesAsync(text, { path: from, read: get })).files)) put(p, t);
  out.unchecked = [...seen.keys()].filter((p) => !declared.get(p));
  if (Object.keys(problems).length) out.fileProblems = problems;
  return out;
}

/**
 * Grava o que o script escreveu (mensagens `files-out`). Com pasta: createWritable na pasta aberta (uma subpasta que falta é criada), uma escrita por vez, o último
 * texto de cada nome vence; sem pasta: guarda e baixa tudo em `finish()`. `download(nome, texto)` é injetado pela página.
 * `finish()` devolve {mode: 'folder' | 'download', names: [...gravados], errors: [nome...]} depois de esperar as gravações.
 */
export function createFileWriter({ dirHandle = null, download = null } = {}) {
  const latest = new Map(); // nome -> texto ainda não gravado (ou, sem pasta, tudo)
  const names = new Set();
  const errors = [];
  let chain = Promise.resolve();
  let pumping = false;
  const accept = (name, text) => {
    if (!isValidProjectPath(name) || typeof text !== 'string' || utf8Length(text) > FILE_LIMITS.maxFileBytes) { if (!errors.includes(name)) errors.push(String(name)); return false; }
    return true;
  };
  async function writeOne(name, text) {
    await writeDirectoryFile(dirHandle,name,text);
  }
  async function pump() {
    if (pumping) return;
    pumping = true;
    try {
      while (latest.size) {
        const [name, text] = latest.entries().next().value;
        latest.delete(name);
        try { await writeOne(name, text); names.add(name); } catch { if (!errors.includes(name)) errors.push(name); }
      }
    } finally { pumping = false; }
  }
  return {
    /** Recebe `{nome: texto}` de um `files-out`. */
    add(files) {
      if (!files || typeof files !== 'object') return;
      for (const name of Object.keys(files)) {
        if (!accept(name, files[name])) continue;
        latest.delete(name); // o último vence e vai para o fim da fila
        latest.set(name, files[name]);
        names.add(name);
      }
      if (dirHandle) { chain = chain.then(pump); }
    },
    addBinary(name, blob) {
      if (!isValidOutputPath(name) || !(blob instanceof Blob) || blob.size > FILE_LIMITS.maxFileBytes) {if(!errors.includes(name))errors.push(String(name));return;}
      latest.delete(name);latest.set(name,blob);names.add(name);
      if(dirHandle)chain=chain.then(pump);
    },
    async finish() {
      if (dirHandle) { await chain; await pump(); }
      else if (download) {
        const as = downloadNames([...latest.keys()]);
        for (const [name, text] of latest) { try { download(as.get(name), text); } catch { if (!errors.includes(name)) errors.push(name); } }
        latest.clear();
      }
      const ok = [...names].filter((n) => !errors.includes(n));
      return { mode: dirHandle ? 'folder' : 'download', names: ok, errors: [...errors] };
    },
    hasPending() { return latest.size > 0 || pumping; },
  };
}

/** Baixa um texto UTF-8 como arquivo (sem pasta aberta). Precisa do DOM. */
export const downloadText = downloadFile;
