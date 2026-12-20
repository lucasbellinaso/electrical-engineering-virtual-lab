/**
 * Arquivos .evlm da pasta aberta que um modelo pede com `component('x.evlm')` (docs/evlm/PROPOSTA-MODELOS-SUBSTITUIVEIS.md, seção 7):
 * caminhos relativos ao arquivo que os escreve, nada fora da pasta, e a pré-passagem que reúne os textos antes de compilar. Não depende de
 * nenhum outro módulo, para o Worker do EEVL Scripts poder fazer a pré-passagem sem carregar o leitor, o compilador nem o catálogo.
 *
 *   joinPath(pasta, relativo)           -> caminho normalizado na pasta aberta, ou null (fora dela, absoluto, com esquema)
 *   dirOf(caminho), splitFileRef(ref)   -> a pasta de um caminho; {path, sub} de 'x.evlm#sub'
 *   collectFiles(texto, {path, values, read}) -> {files: {caminho: texto}, missing: [caminho]}
 * @module evlm/files
 */

/** Um texto que aponta um arquivo: termina em `.evlm`, com `#submodelo` opcional. */
export const FILE_REF = /\.evlm(#[^#]*)?$/i;
const plainObject = (v) => v !== null && typeof v === 'object' && !Array.isArray(v) && Object.getPrototypeOf(v) === Object.prototype;
/** Limites da leitura de arquivos: quantos arquivos um modelo pode puxar e quão fundo vai a cadeia de arquivos. */
export const FILE_LIMITS = Object.freeze({ files: 32, depth: 8, chars: 2_000_000 });

/** A pasta de um caminho (`conv/buck.evlm` -> `conv`). */
export const dirOf = (path) => (String(path ?? '').includes('/') ? String(path).slice(0, String(path).lastIndexOf('/')) : '');
/**
 * Um caminho relativo à pasta de quem o escreve, já normalizado (`conv` + `../cargas/rl.evlm` -> `cargas/rl.evlm`), ou null quando sai da
 * pasta aberta, é absoluto ou tem esquema (`/x`, `C:`, `https:`): nada fora da pasta é lido.
 */
export function joinPath(dir, rel) {
  const r = String(rel ?? '');
  if (!r || r.startsWith('/') || r.startsWith('\\') || /^[A-Za-z][A-Za-z0-9+.-]*:/.test(r) || r.includes('\\')) return null;
  const out = [];
  for (const part of [...(dir ? String(dir).split('/') : []), ...r.split('/')]) {
    if (part === '' || part === '.') continue;
    if (part === '..') { if (!out.length) return null; out.pop(); continue; }
    out.push(part);
  }
  return out.length ? out.join('/') : null;
}
/** `'cargas/rl.evlm#rl'` -> {path: 'cargas/rl.evlm', sub: 'rl'}. */
export const splitFileRef = (ref) => { const i = String(ref).indexOf('#'); return i < 0 ? { path: String(ref), sub: null } : { path: String(ref).slice(0, i), sub: String(ref).slice(i + 1) || null }; };

/**
 * Os arquivos .evlm que um texto (e os valores dados de fora) pedem, em largura, com `read(caminho) -> texto | null`, que lê da pasta
 * aberta: a pré-passagem que o EEVL Scripts faz antes do pedido, para o compilador (síncrono) receber o mapa pronto. Cada caminho é
 * relativo ao arquivo que o escreve. Devolve {files: {caminho: texto}, missing: [caminho]}; no máximo FILE_LIMITS.files arquivos.
 */
export function collectFiles(text, { path = '', values = {}, read }) {
  const files = {}, missing = [], queue = [];
  const want = (ref, from, depth) => {
    const { path: rel } = splitFileRef(ref), p = joinPath(dirOf(from), rel);
    if (!p || p in files || missing.includes(p) || queue.some((q) => q.path === p) || depth > FILE_LIMITS.depth) return;
    queue.push({ path: p, depth });
  };
  // a pré-passagem não usa o leitor: procura component('....evlm') no texto (um que esteja num comentário só faz ler um arquivo a mais;
  // quem decide o que vale é o compilador, com a árvore). Assim o Worker do EEVL Scripts não carrega o leitor do .evlm.
  const scan = (src, from, depth) => {
    for (const m of String(src).matchAll(/\bcomponent\s*\(\s*(['"])((?:(?!\1)[^\n])*?\.evlm(?:#[^'"\n]*)?)\1/gi)) want(m[2].trim(), from, depth + 1);
  };
  scan(text, path, 0);
  for (const v of Object.values(values ?? {})) {
    if (plainObject(v) && typeof v.ref === 'string' && (v.source === 'file' || (v.source === undefined && FILE_REF.test(v.ref)))) want(v.ref, path, 1);
  }
  while (queue.length && Object.keys(files).length < FILE_LIMITS.files) {
    const q = queue.shift();
    let t = null;
    try { t = read(q.path); } catch { t = null; }
    if (typeof t !== 'string' || t.length > FILE_LIMITS.chars) { missing.push(q.path); continue; }
    files[q.path] = t;
    scan(t, q.path, q.depth);
  }
  return { files, missing };
}

