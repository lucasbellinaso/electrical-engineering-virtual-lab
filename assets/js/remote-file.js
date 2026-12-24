/**
 * Ler um arquivo de texto de um link público (bibliotecas `.evlib`, docs/EVLIB.md, seção 2; modelos `.evlm`, docs/FAST-SIM.md, "Abrir por link").
 * Só três origens, as mesmas do `connect-src` das páginas que usam este módulo; só quando o usuário pede; sem credenciais nem referência. Quem
 * chama confere o conteúdo: aqui não se sabe o que o arquivo é.
 *
 *   parseLink(text)                        -> {url, sha256, name}; lança LinkError 'linkBad' ou 'linkOrigin'
 *   await fetchLinkedText(text, {max, ...}) -> {text, name, url, sha256}; lança LinkError com o motivo
 *   linkSource(url)                        -> 'dono/repositório', para mostrar de quem é
 *   linkRevision(url)                      -> {fixed, ref}: se o endereço aponta um commit (não muda) ou um ramo ou tag (pode mudar)
 *   shareLink(page, url, {sha256, param})  -> o endereço da página que abre o arquivo, com o link codificado
 *   pageLink(page, param)                  -> o link pedido no endereço da página, ou null; lança 'linkUncoded' se o resumo ficou fora dele
 *   besideLink(url, path)                  -> o endereço de um arquivo pelo caminho dele no mesmo repositório e na mesma revisão, ou null
 *   besideFixed(url)                       -> se os vizinhos também não mudam: só com um commit no endereço, e nunca num Gist
 *   linkPath(url)                          -> o caminho do arquivo dentro do repositório (`pasta/modelo.evlm`)
 * @module remote-file
 */
import { sha256Text } from './evlm/sha256.js';

/** `kind` diz o motivo e `params` completa a mensagem: linkBad, linkOrigin, linkMissing, linkHttp, linkHash, linkTimeout, linkNetwork, linkUncoded, tooBig. */
export class LinkError extends Error { constructor(kind, params = {}) { super(kind); this.kind = kind; this.params = params; } }
export const LINK_MAX_BYTES = 2 * 1048576;
export const LINK_ORIGINS = Object.freeze(['https://raw.githubusercontent.com', 'https://gist.githubusercontent.com', 'https://cdn.jsdelivr.net']);
const HOSTS = LINK_ORIGINS.map((o) => o.slice(8)).join(', ');

/** Aceita também o endereço da página do arquivo no GitHub e a de um Gist, que viram o do conteúdo. `#sha256=<hash>` fixa o conteúdo. */
export function parseLink(text) {
  let u;
  try { u = new URL(String(text).trim()); } catch { throw new LinkError('linkBad'); }
  if (u.protocol !== 'https:' || u.username || u.password || u.port) throw new LinkError('linkBad');
  // quem escreveu algo como um sha quis fixar o conteúdo: se não dá para ler, recusa em vez de baixar sem conferir
  const pin = /^#sha256=([0-9a-f]{64})$/i.exec(u.hash);
  if (/sha/i.test(u.hash) && !pin) throw new LinkError('linkBad');
  u.hash = '';
  const blob = u.hostname === 'github.com' && /^\/([^/]+)\/([^/]+)\/(?:blob|raw)\/(.+)$/.exec(u.pathname);
  if (blob) u = new URL(`https://raw.githubusercontent.com/${blob[1]}/${blob[2]}/${blob[3]}`);
  const gist = u.hostname === 'gist.github.com' && /^\/([^/]+)\/([0-9a-f]+)\/?$/.exec(u.pathname);
  if (gist) u = new URL(`https://gist.githubusercontent.com/${gist[1]}/${gist[2]}/raw`);
  if (!LINK_ORIGINS.includes(u.origin)) throw new LinkError('linkOrigin', { hosts: HOSTS });
  let name = u.pathname.split('/').pop();
  try { name = decodeURIComponent(name); } catch { /* como veio */ }
  return { url: u.href, sha256: pin ? pin[1].toLowerCase() : '', name: name || u.hostname };
}

/** O corpo em pedaços, com corte no limite: um arquivo enorme não chega inteiro à memória. */
async function readLimited(response, max, stop) {
  const tooBig = () => { stop(); return new LinkError('tooBig', { mb: max / 1048576 }); };
  if (Number(response.headers.get('content-length')) > max) throw tooBig();
  const parts = [], reader = response.body.getReader();
  for (let size = 0; ;) {
    const { done, value } = await reader.read();
    if (done) break;
    size += value.length;
    if (size > max) throw tooBig();
    parts.push(value);
  }
  return new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(await new Blob(parts).arrayBuffer());
}

/** Baixa o texto de um link aceito. `max`: o limite em bytes. */
export async function fetchLinkedText(link, { fetch = globalThis.fetch, timeout = 10000, max = LINK_MAX_BYTES } = {}) {
  const { url, sha256, name } = parseLink(link), abort = new AbortController();
  let late = false;
  const timer = setTimeout(() => { late = true; abort.abort(); }, timeout);
  try {
    const r = await fetch(url, { signal: abort.signal, mode: 'cors', credentials: 'omit', referrerPolicy: 'no-referrer', cache: 'no-store', redirect: 'follow' });
    if (r.url && !LINK_ORIGINS.includes(new URL(r.url).origin)) { abort.abort(); throw new LinkError('linkOrigin', { hosts: HOSTS }); }
    if (!r.ok) throw new LinkError(r.status === 404 ? 'linkMissing' : 'linkHttp', { status: r.status });
    const text = await readLimited(r, max, () => abort.abort());
    if (sha256 && sha256Text(text) !== sha256) throw new LinkError('linkHash');
    return { text, name, url, sha256 };
  } catch (e) {
    if (e instanceof LinkError) throw e;
    throw new LinkError(late ? 'linkTimeout' : 'linkNetwork');
  } finally { clearTimeout(timer); }
}

/** De quem é o arquivo, curto para mostrar: `dono/repositório` no GitHub, `dono` num Gist, senão o site. */
export function linkSource(url) {
  const u = new URL(url), p = u.pathname.split('/').filter(Boolean);
  if (u.hostname === 'raw.githubusercontent.com') return p.slice(0, 2).join('/');
  if (u.hostname === 'gist.githubusercontent.com') return p[0] ?? u.hostname;
  if (u.hostname === 'cdn.jsdelivr.net' && p[0] === 'gh') return `${p[1]}/${(p[2] ?? '').split('@')[0]}`;
  return u.hostname;
}

/** Um commit (40 dígitos hexadecimais) não muda; um ramo, uma tag, uma versão do jsDelivr ou um Gist sem revisão podem mudar. `ref`: o nome, ou ''. */
export function linkRevision(url) {
  const u = new URL(url), p = u.pathname.split('/').filter(Boolean).map((x) => { try { return decodeURIComponent(x); } catch { return x; } });
  const ref = u.hostname === 'raw.githubusercontent.com' ? (p[2] === 'refs' ? p[4] : p[2]) : u.hostname === 'cdn.jsdelivr.net' ? /@(.+)$/.exec(p[2] ?? '')?.[1] : p[3];
  return { fixed: /^[0-9a-f]{40}$/i.test(ref ?? ''), ref: ref ?? '' };
}
/** O endereço de `page` (sem a consulta e o # dela) que abre o arquivo; com `sha256`, só abre se o conteúdo for aquele. */
export function shareLink(page, url, { sha256 = '', param = 'model' } = {}) {
  const u = new URL('./', page);
  u.search = ''; u.hash = '';
  u.searchParams.set(param, sha256 ? `${url}#sha256=${sha256}` : url);
  return u.href;
}

/**
 * O link que veio no endereço da página (`?model=<link codificado>`). Sem codificar, o navegador corta o link no `#`: o resumo iria para o
 * endereço da página e o arquivo abriria sem ser conferido, então isso é um erro.
 */
export function pageLink(page, param = 'model') {
  const u = new URL(page), link = u.searchParams.get(param)?.trim();
  if (!link) return null;
  if (/sha-?256/i.test(u.hash)) throw new LinkError('linkUncoded');
  return link;
}

/** Onde começa o repositório no endereço: [quantas partes do caminho são do dono, repositório e revisão, as partes todas]. */
function repositoryOf(url) {
  const u = new URL(url), p = u.pathname.split('/').slice(1);
  if (u.hostname === 'raw.githubusercontent.com') return [p[2] === 'refs' ? 5 : 3, p];
  if (u.hostname === 'cdn.jsdelivr.net') return [p[0] === 'npm' ? (p[1]?.startsWith('@') ? 3 : 2) : 3, p];
  return [p.length - 1, p];   // Gist: não tem pastas
}
export function linkPath(url) { const [n, p] = repositoryOf(url); return p.slice(n).map((x) => { try { return decodeURIComponent(x); } catch { return x; } }).join('/'); }
/**
 * O vizinho de um arquivo aberto por link: `path` é o caminho a partir da raiz do repositório, já normalizado (evlm/files.js, joinPath). Sempre o mesmo repositório e a
 * mesma revisão: com um commit no link, as dependências também não mudam. Num Gist a revisão do endereço é de um arquivo só, e o vizinho é o atual.
 */
export function besideLink(url, path) {
  const parts = String(path).split('/'); if (!parts.length || parts.some((x) => !x || x === '.' || x === '..' || x.includes('\\'))) return null;
  const u = new URL(url), [n, p] = repositoryOf(url), gist = u.hostname === 'gist.githubusercontent.com';
  if (gist && (p[2] !== 'raw' || parts.length > 1)) return null;
  u.pathname = '/' + [...p.slice(0, gist ? 3 : n), ...parts.map(encodeURIComponent)].join('/'); u.hash = ''; u.search = '';
  return u.href;
}
/** Se o que está ao lado de um link também não muda. O `sha256` do link confere só o arquivo principal, e a revisão de um Gist é de um arquivo só. */
export const besideFixed = (url) => linkRevision(url).fixed && new URL(url).hostname !== 'gist.githubusercontent.com';
