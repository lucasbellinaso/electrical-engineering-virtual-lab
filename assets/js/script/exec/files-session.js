// Sessão de arquivos de uma execução do EEVL Scripts (lado do host/Worker; docs/SCRIPT-EXECUTION.md, "Arquivos da pasta").
// Módulo ESM puro, sem DOM. O condutor cria uma sessão por execução a partir da configuração que a página manda em `run`
// ({files, folder, problems}) e a entrega ao runtime pelos ganchos `readTextFile(nome)` / `writeTextFile(nome, texto)` de
// `setSession`; as funções de dados (readmatrix, writematrix...) só chamam esses ganchos (runtime/io.js):
//   - `files`: {caminho: texto} que a página leu da pasta aberta (`dados/a.csv` numa subpasta); `folder`: nome da pasta ou null (sem pasta);
//   - `problems`: {nome: {code, params}} para arquivos que a página não entregou (grande demais, ilegível, não enviado): o erro
//     só aparece quando o script pede esse arquivo;
//   - `writeTextFile` acumula em memória (o último vence) e atualiza `files`: uma leitura posterior no mesmo script vê o escrito;
//   - `take()` devolve (e esquece) o que foi escrito desde a última chamada; o condutor o envia à página em `files-out`.
// O nome é validado só pelo runtime (io.js) antes de chamar os ganchos. Também exporta o que a página reutiliza: validação de nome e limites.
import { createVirtualFiles, validateFilePath, FILE_LIMITS as VIRTUAL_LIMITS } from '../../virtual-files.js';
import { fail } from '../runtime/errors.js';
import { isValidFileName, isValidProjectPath } from '../runtime/io.js';

export const FILE_LIMITS = Object.freeze({
  maxFileBytes: 20 * 1024 * 1024, // por arquivo, lido ou escrito
  maxTotalBytes: 20 * 1024 * 1024, // total enviado pela página quando o nome do arquivo não é literal
  maxWrittenFiles: 100, // arquivos diferentes gravados por uma execução
});

// Validação de nome: UMA só, em runtime/io.js (isValidFileName); o runtime a aplica antes de chamar os ganchos abaixo.
export { isValidFileName };

/** Tamanho em bytes UTF-8 de um texto. */
export function utf8Length(text) {
  if (typeof TextEncoder === 'function') return new TextEncoder().encode(text).length;
  return unescape(encodeURIComponent(text)).length; // reserva (sem TextEncoder)
}

const has = (o, k) => !!o && Object.prototype.hasOwnProperty.call(o, k);

/**
 * @param {{files?: object, folder?: string|null, problems?: object|null}} cfg configuração enviada pela página
 * @param {{onWrite?: (nome: string) => void}} [opts]
 */
export function createFileSession(cfg = {}, { onWrite = null } = {}) {
  if (cfg.virtual === true) return createVirtualFileSession(cfg, { onWrite });
  const files = Object.create(null);
  if (cfg.files) for (const k of Object.keys(cfg.files)) files[k] = cfg.files[k];
  const problems = cfg.problems || null;
  const noFolder = typeof cfg.folder !== 'string';
  const written = new Map(); // nome -> texto (tudo o que foi escrito)
  let dirty = new Set(); // nomes escritos desde o último take()
  return {
    validFileName: isValidProjectPath,   // subpastas sim; `..`, caminho absoluto e `\` não
    /** Gancho `readTextFile` do runtime: texto (o nome já foi validado pelo runtime), ou erro fileTooLarge / fileReadError / fileNotSent / fileNotFound. */
    readTextFile(name) {
      if (has(files, name)) return String(files[name]);
      if (has(problems, name)) fail(problems[name].code, { name, ...(problems[name].params || {}) });
      return fail('fileNotFound', { name, noFolder });
    },
    /** Gancho `writeTextFile` do runtime: em memória, o último vence; a leitura seguinte vê o escrito. */
    writeTextFile(name, text) {
      const t = String(text);
      const bytes = utf8Length(t);
      if (bytes > FILE_LIMITS.maxFileBytes) fail('fileTooLarge', { name, mb: Math.ceil(bytes / 1048576), limit: FILE_LIMITS.maxFileBytes / 1048576 });
      if (!written.has(name) && written.size >= FILE_LIMITS.maxWrittenFiles) fail('tooManyFiles', { limit: FILE_LIMITS.maxWrittenFiles });
      written.set(name, t);
      dirty.add(name);
      files[name] = t;
      if (problems) delete problems[name];
      if (onWrite) onWrite(name);
    },
    /** {nome: texto} do que foi escrito desde a última chamada (e esquece), ou null se nada. */
    take() {
      if (!dirty.size) return null;
      const out = Object.create(null);
      for (const n of dirty) out[n] = written.get(n);
      dirty = new Set();
      return out;
    },
    writtenNames() { return [...written.keys()]; },
  };
}

/** Explicit virtual mode. Host passes validated structured-clone records, not a host path. */
function createVirtualFileSession(cfg,{onWrite}) {
  const inputs=createVirtualFiles(), outputs=createVirtualFiles();
  if(!Array.isArray(cfg.virtualFiles))throw new TypeError('Invalid virtual file input');
  for(const record of cfg.virtualFiles)inputs.write(record.filename,record.bytes,{mime:record.mime});
  let dirty=new Set();
  const valid=name=>{try{validateFilePath(name);return true;}catch{return false;}};
  const check=name=>{if(!valid(name))fail('badFileName',{name});};
  return {
    validFileName:valid,
    readTextFile(name){
      check(name);
      const store=outputs.has(name)?outputs:inputs;
      if(!store.has(name))return fail('fileNotFound',{name,noFolder:false});
      try{return store.readText(name);}catch{return fail('fileReadError',{name});}
    },
    writeTextFile(name,text){
      check(name);const t=String(text),bytes=utf8Length(t);
      if(bytes>VIRTUAL_LIMITS.maxFileBytes)return fail('fileTooLarge',{name,mb:Math.ceil(bytes/1048576),limit:VIRTUAL_LIMITS.maxFileBytes/1048576});
      if(!outputs.has(name)&&outputs.count>=VIRTUAL_LIMITS.maxFiles)return fail('tooManyFiles',{limit:VIRTUAL_LIMITS.maxFiles});
      if(outputs.totalBytes-(outputs.has(name)?outputs.read(name).bytes.length:0)+bytes>VIRTUAL_LIMITS.maxTotalBytes)return fail('fileTooLarge',{name,mb:Math.ceil((outputs.totalBytes+bytes)/1048576),limit:VIRTUAL_LIMITS.maxTotalBytes/1048576});
      try{outputs.write(name,t,{overwrite:true});}catch{return fail('badFileName',{name});}
      dirty.add(name);if(onWrite)onWrite(name);
    },
    take(){
      if(!dirty.size)return null;
      const out=Object.create(null);for(const name of dirty)out[name]=outputs.readText(name);
      dirty=new Set();return out;
    },
    writtenNames(){return outputs.list().map(f=>f.filename);},
  };
}
