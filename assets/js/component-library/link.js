/**
 * Baixar um `.evlib` de um link (docs/EVLIB.md, seção 2). As origens, os limites e a conferência são os de remote-file.js, comuns a todo arquivo
 * aberto por link; aqui os motivos viram LibraryError. O texto baixado passa pelo mesmo resumo e pela mesma confirmação de um arquivo.
 *
 *   parseLink(text)                  -> {url, sha256, name}; lança LibraryError 'linkBad' ou 'linkOrigin'
 *   await fetchLibrary(text, {...})  -> {text, name}; lança LibraryError com o motivo
 * @module component-library/link
 */
import { LIBRARY_LIMITS } from './format.js';
import { LibraryError } from './catalog.js';
import { LinkError, LINK_ORIGINS, parseLink as parseAny, fetchLinkedText } from '../remote-file.js';

export { LINK_ORIGINS };
const asLibraryError = (e) => (e instanceof LinkError ? new LibraryError(e.kind, e.params) : e);

export function parseLink(text) { try { return parseAny(text); } catch (e) { throw asLibraryError(e); } }
export async function fetchLibrary(link, options = {}) {
  try { const { text, name } = await fetchLinkedText(link, { ...options, max: LIBRARY_LIMITS.bytes }); return { text, name }; } catch (e) { throw asLibraryError(e); }
}
