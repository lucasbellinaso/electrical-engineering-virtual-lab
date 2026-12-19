// EEVL · Passagem de código de um aplicativo para o EEVL Scripts (mesma origem), sem servidor.
//
// O aplicativo grava {name, text, source} no localStorage sob uma chave de uso único e abre
// experiments/scripts/index.html?import=<id>. O EEVL Scripts lê a entrada, apaga-a e abre o texto num arquivo novo,
// sem executar. Entradas expiram em 10 minutos (e são limpas na próxima gravação). O texto é só código-fonte do
// EEVL Scripts: passa pelo mesmo tradutor de AST que qualquer arquivo aberto pelo usuário (nada é executado aqui).
// Sem DOM: recebe o objeto de armazenamento (Storage ou equivalente com getItem/setItem/removeItem/key/length).

export const HANDOFF_PREFIX = 'eevl-scripts-handoff:';
export const HANDOFF_TTL_MS = 10 * 60 * 1000;
export const HANDOFF_MAX_CHARS = 2_000_000;
const ID_RE = /^[a-z0-9]{8,32}$/;

const randomId = () => Array.from({ length: 16 }, () => 'abcdefghijklmnopqrstuvwxyz0123456789'[Math.floor(Math.random() * 36)]).join('');

/** Nome de arquivo seguro para o EEVL Scripts: letras, dígitos e _, começando por letra, com extensão .m. */
export function handoffFileName(name) {
  let base = String(name || '').replace(/\.m$/i, '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^A-Za-z0-9_]+/g, '_').replace(/^_+|_+$/g, '');
  if (!/^[A-Za-z]/.test(base)) base = `codigo${base ? `_${base}` : ''}`;
  return `${base.slice(0, 60)}.m`;
}

function cleanup(storage, now) {
  const keys = [];
  for (let i = 0; i < storage.length; i++) { const k = storage.key(i); if (k && k.startsWith(HANDOFF_PREFIX)) keys.push(k); }
  for (const k of keys) {
    let ok = false;
    try { const e = JSON.parse(storage.getItem(k)); ok = e && Number.isFinite(e.created) && now - e.created <= HANDOFF_TTL_MS; } catch { /* inválida */ }
    if (!ok) storage.removeItem(k);
  }
}

/** Grava o código e devolve o id. Lança TypeError/RangeError com dados inválidos ou texto grande demais. */
export function putScriptsHandoff(storage, { name, text, source = '' }, now = Date.now(), id = randomId()) {
  if (typeof text !== 'string') throw new TypeError('text deve ser texto');
  if (text.length > HANDOFF_MAX_CHARS) throw new RangeError(`código grande demais (máximo ${HANDOFF_MAX_CHARS} caracteres)`);
  if (!ID_RE.test(id)) throw new TypeError('id inválido');
  cleanup(storage, now);
  storage.setItem(HANDOFF_PREFIX + id, JSON.stringify({ name: handoffFileName(name), text, source: String(source).slice(0, 100), created: now }));
  return id;
}

/**
 * Lê a entrada sem apagar (null se não existe, expirou ou é inválida; inválida ou expirada é apagada).
 * O EEVL Scripts lê, abre o arquivo, grava as abas e só então apaga (dropScriptsHandoff): um recarregamento
 * no meio do caminho (por exemplo, o service worker assumindo a página na primeira visita) não perde o código.
 */
export function peekScriptsHandoff(storage, id, now = Date.now()) {
  if (!ID_RE.test(String(id))) return null;
  const key = HANDOFF_PREFIX + id;
  let raw = null;
  try { raw = storage.getItem(key); } catch { return null; }
  if (raw === null) return null;
  const e = parseEntry(raw, now);
  if (!e) storage.removeItem(key);
  return e;
}
export function dropScriptsHandoff(storage, id) {
  if (ID_RE.test(String(id))) try { storage.removeItem(HANDOFF_PREFIX + id); } catch { /* sem armazenamento */ }
}
/** Lê e apaga a entrada; null se não existe, expirou ou é inválida. */
export function takeScriptsHandoff(storage, id, now = Date.now()) {
  const e = peekScriptsHandoff(storage, id, now);
  dropScriptsHandoff(storage, id);
  return e;
}
function parseEntry(raw, now) {
  try {
    const e = JSON.parse(raw);
    if (!e || typeof e.text !== 'string' || !Number.isFinite(e.created) || now - e.created > HANDOFF_TTL_MS || e.text.length > HANDOFF_MAX_CHARS) return null;
    return { name: handoffFileName(e.name), text: e.text, source: typeof e.source === 'string' ? e.source : '' };
  } catch { return null; }
}

/** id pedido na URL (?import=<id>), ou null. */
export function handoffIdFrom(href) {
  try { const id = new URL(href).searchParams.get('import'); return id && ID_RE.test(id) ? id : null; } catch { return null; }
}
