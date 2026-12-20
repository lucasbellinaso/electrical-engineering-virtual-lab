/**
 * Arquivos .evlm da pasta aberta que um modelo pede com `component('x.evlm')` (docs/evlm/PROPOSTA-MODELOS-SUBSTITUIVEIS.md, seção 7):
 * caminhos relativos ao arquivo que os escreve, nada fora da pasta, e a pré-passagem que reúne os textos antes de compilar. Não depende de
 * nenhum outro módulo, para o Worker do EEVL Scripts poder fazer a pré-passagem sem carregar o leitor, o compilador nem o catálogo.
 *
 *   joinPath(pasta, relativo)           -> caminho normalizado na pasta aberta, ou null (fora dela, absoluto, com esquema)
 *   dirOf(caminho), splitFileRef(ref)   -> a pasta de um caminho; {path, sub} de 'x.evlm#sub'
 *   fileRefs(texto)                     -> as referências component('x.evlm') de verdade (fora de comentários e textos)
 *   collectFiles(texto, {path, values, read}), collectFilesAsync(...) -> {files, missing, skipped}
 *   withSkipped(resultado)              -> o mapa para o compilador, com {skipped: motivo} no lugar do que um limite deixou de fora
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
 * As referências `component('x.evlm')` de um texto .evlm (ou de um script do EEVL Scripts, que tem as mesmas regras de comentário e de
 * texto), com as regras léxicas do leitor (parser.js), sem montar a árvore: `%` e `#` comentam até o fim da linha fora de um texto; um
 * texto vai de ' a ' (ou de " a "), com a aspa dobrada como escape ('it''s'); uma cerca de três crases ou mais (código C ou EEVL Scripts
 * de um bloco) é pulada inteira enquanto não há parêntese aberto; ' colada a um nome é a transposta do EEVL Scripts. Só conta `component` seguido de `(` e de um texto que termina em
 * `.evlm` (com `#sub` opcional): a palavra component dentro de um texto ou de um comentário não conta.
 */
export function fileRefs(src) {
  const out = [], lines = String(src ?? '').replace(/\r\n?/g, '\n').split('\n');
  const toks = [];   // {t: 'word'|'str'|'(', v}
  let depth = 0;
  for (let li = 0; li < lines.length; li++) {
    const line = lines[li];
    const fence = depth === 0 && /^\s*(`{3,})/.exec(line);
    if (fence) {
      const close = new RegExp(`^\\s*\`{${fence[1].length},}\\s*$`);
      let end = li + 1;
      while (end < lines.length && !close.test(lines[end])) end++;
      li = end;
      toks.push({ t: 'other' });
      continue;
    }
    for (let i = 0; i < line.length;) {
      const c = line[i];
      if (c === ' ' || c === '\t') { i++; continue; }
      if (c === '%' || c === '#') break;
      // no EEVL Scripts, ' logo depois de um nome, número ou fecha-parêntese é a transposta (A'), não o começo de um texto
      if (c === "'" && i > 0 && /[\w)\]}.']/.test(line[i - 1])) { toks.push({ t: 'other' }); i++; continue; }
      if (c === "'" || c === '"') {
        let j = i + 1, v = '';
        while (j < line.length) {
          if (line[j] === c) { if (line[j + 1] === c) { v += c; j += 2; continue; } j++; break; }
          v += line[j++];
        }
        toks.push({ t: 'str', v }); i = j; continue;
      }
      const w = /^[A-Za-z_]\w*(\.[A-Za-z_]\w*)*/.exec(line.slice(i));
      if (w) { toks.push({ t: 'word', v: w[0] }); i += w[0].length; continue; }
      if (c === '(' || c === '[' || c === '{') depth++;
      else if (c === ')' || c === ']' || c === '}') depth = Math.max(0, depth - 1);
      toks.push({ t: c === '(' ? '(' : 'other' }); i++;
    }
  }
  for (let k = 0; k + 2 < toks.length; k++) {
    if (toks[k].t === 'word' && toks[k].v === 'component' && toks[k + 1].t === '(' && toks[k + 2].t === 'str' && FILE_REF.test(toks[k + 2].v.trim())) out.push(toks[k + 2].v.trim());
  }
  return out;
}

/**
 * A coleta em largura dos arquivos que um texto (e os valores dados de fora) pedem, cada caminho relativo ao arquivo que o escreve.
 * Respeita os limites (FILE_LIMITS: quantas leituras, lidas ou não, quão fundo, quão grande) e diz qual foi ultrapassado (`skipped`), separado do
 * arquivo que não existe (`missing`). Só as referências de verdade contam (fileRefs): uma comentada não gasta o limite.
 */
function collector(text, path, values) {
  const files = {}, missing = [], skipped = {}, queue = [];
  let attempts = 0;   // cada leitura tentada conta, lida ou não: 50 referências a arquivos que não existem não fazem 50 leituras
  const known = (p) => p in files || p in skipped || missing.includes(p) || queue.some((q) => q.path === p);
  const want = (ref, from, depth) => {
    const { path: rel } = splitFileRef(ref), p = joinPath(dirOf(from), rel);
    if (!p || known(p)) return;
    if (depth > FILE_LIMITS.depth) { skipped[p] = 'depth'; return; }
    queue.push({ path: p, depth });
  };
  const scan = (src, from, depth) => { for (const ref of fileRefs(src)) want(ref, from, depth + 1); };
  scan(text, path, 0);
  for (const v of Object.values(values ?? {})) {
    if (plainObject(v) && typeof v.ref === 'string' && (v.source === 'file' || (v.source === undefined && FILE_REF.test(v.ref)))) want(v.ref, path, 1);
  }
  return {
    next: () => {
      while (queue.length) {
        const q = queue.shift();
        if (attempts >= FILE_LIMITS.files) { skipped[q.path] = 'count'; continue; }
        attempts++;
        return q;
      }
      return null;
    },
    /** `t`: o texto, null (não existe) ou {error: 'fileTooLarge' | ...} (existe, mas não pôde ser lido). */
    take(q, t) {
      if (t && typeof t === 'object' && t.error === 'fileTooLarge') { skipped[q.path] = 'size'; return; }
      if (typeof t !== 'string') { missing.push(q.path); return; }
      if (t.length > FILE_LIMITS.chars) { skipped[q.path] = 'size'; return; }
      files[q.path] = t;
      scan(t, q.path, q.depth);
    },
    result: () => ({ files, missing, skipped }),
  };
}

/**
 * Os arquivos .evlm que um texto (e os valores dados de fora) pedem, com `read(caminho) -> texto | null | {error}`, que lê da pasta
 * aberta: a pré-passagem que o Worker do EEVL Scripts faz antes do pedido, para o compilador (síncrono) receber o mapa pronto.
 * Devolve {files: {caminho: texto}, missing: [caminho], skipped: {caminho: 'count' | 'depth' | 'size'}}.
 */
export function collectFiles(text, { path = '', values = {}, read }) {
  const c = collector(text, path, values);
  for (let q = c.next(); q; q = c.next()) {
    let t = null;
    try { t = read(q.path); } catch { t = null; }
    c.take(q, t);
  }
  return c.result();
}
/** O mesmo, com `read` assíncrono: a página do EEVL Scripts lê só as dependências na pasta do computador, subpastas incluídas. */
export async function collectFilesAsync(text, { path = '', values = {}, read }) {
  const c = collector(text, path, values);
  for (let q = c.next(); q; q = c.next()) {
    let t = null;
    try { t = await read(q.path); } catch { t = null; }
    c.take(q, t);
  }
  return c.result();
}

/** Os arquivos que não foram lidos por um limite, no formato que o compilador entende (`files[caminho] = {skipped: motivo}`). */
export const withSkipped = ({ files, skipped }) => ({ ...files, ...Object.fromEntries(Object.entries(skipped).map(([p, why]) => [p, { skipped: why }])) });
