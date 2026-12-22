/**
 * Baixar um `.evlib` de um link (docs/EVLIB.md, seção 2). Só três origens, as mesmas do `connect-src` das páginas do FastSim e do EEVL Spice; só
 * quando o usuário pede; sem credenciais nem referência. O texto baixado passa pelo mesmo resumo e pela mesma confirmação de um arquivo.
 *
 *   parseLink(text)                  -> {url, sha256, name}; lança LibraryError 'linkBad' ou 'linkOrigin'
 *   await fetchLibrary(text, {...})  -> {text, name}; lança LibraryError com o motivo
 * @module component-library/link
 */
import { LIBRARY_LIMITS } from './format.js';
import { LibraryError } from './catalog.js';
import { sha256Text } from '../evlm/sha256.js';

export const LINK_ORIGINS = Object.freeze(['https://raw.githubusercontent.com', 'https://gist.githubusercontent.com', 'https://cdn.jsdelivr.net']);
const HOSTS = LINK_ORIGINS.map((o) => o.slice(8)).join(', ');

/** Aceita também o endereço da página do arquivo no GitHub e a de um Gist, que viram o do conteúdo. `#sha256=<hash>` fixa o conteúdo. */
export function parseLink(text) {
  let u;
  try { u = new URL(String(text).trim()); } catch { throw new LibraryError('linkBad'); }
  if (u.protocol !== 'https:' || u.username || u.password || u.port) throw new LibraryError('linkBad');
  // quem escreveu algo como um sha quis fixar o conteúdo: se não dá para ler, recusa em vez de baixar sem conferir
  const pin = /^#sha256=([0-9a-f]{64})$/i.exec(u.hash);
  if (/sha/i.test(u.hash) && !pin) throw new LibraryError('linkBad');
  u.hash = '';
  const blob = u.hostname === 'github.com' && /^\/([^/]+)\/([^/]+)\/(?:blob|raw)\/(.+)$/.exec(u.pathname);
  if (blob) u = new URL(`https://raw.githubusercontent.com/${blob[1]}/${blob[2]}/${blob[3]}`);
  const gist = u.hostname === 'gist.github.com' && /^\/([^/]+)\/([0-9a-f]+)\/?$/.exec(u.pathname);
  if (gist) u = new URL(`https://gist.githubusercontent.com/${gist[1]}/${gist[2]}/raw`);
  if (!LINK_ORIGINS.includes(u.origin)) throw new LibraryError('linkOrigin', { hosts: HOSTS });
  let name = u.pathname.split('/').pop();
  try { name = decodeURIComponent(name); } catch { /* como veio */ }
  return { url: u.href, sha256: pin ? pin[1].toLowerCase() : '', name: name || u.hostname };
}

/** O corpo em pedaços, com corte no limite: um arquivo enorme não chega inteiro à memória. */
async function readLimited(response, max, stop) {
  const tooBig = () => { stop(); return new LibraryError('tooBig', { mb: max / 1048576 }); };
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

export async function fetchLibrary(link, { fetch = globalThis.fetch, timeout = 10000 } = {}) {
  const { url, sha256, name } = parseLink(link), abort = new AbortController();
  let late = false;
  const timer = setTimeout(() => { late = true; abort.abort(); }, timeout);
  try {
    const r = await fetch(url, { signal: abort.signal, mode: 'cors', credentials: 'omit', referrerPolicy: 'no-referrer', cache: 'no-store', redirect: 'follow' });
    if (r.url && !LINK_ORIGINS.includes(new URL(r.url).origin)) { abort.abort(); throw new LibraryError('linkOrigin', { hosts: HOSTS }); }
    if (!r.ok) throw new LibraryError(r.status === 404 ? 'linkMissing' : 'linkHttp', { status: r.status });
    const text = await readLimited(r, LIBRARY_LIMITS.bytes, () => abort.abort());
    if (sha256 && sha256Text(text) !== sha256) throw new LibraryError('linkHash');
    return { text, name };
  } catch (e) {
    if (e instanceof LibraryError) throw e;
    throw new LibraryError(late ? 'linkTimeout' : 'linkNetwork');
  } finally { clearTimeout(timer); }
}
