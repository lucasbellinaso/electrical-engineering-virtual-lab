/**
 * As bibliotecas instaladas neste navegador (docs/EVLIB.md): um banco IndexedDB próprio, o mesmo para todos os aplicativos da origem.
 * Cada registro é `{id, text, enabled, order}`, com o `.evlib` como texto. Sem IndexedDB (navegação privada restrita), fica só na memória
 * da página e `persistent` é falso, para a página avisar.
 * @module component-library/store
 */
const DB = 'eevl-component-libraries', STORE = 'libraries', CHANNEL = 'eevl-component-libraries';

function memoryBackend() {
  const map = new Map();
  return { persistent: false, open: async () => {}, all: async () => [...map.values()].map((r) => ({ ...r })), change: async (id, fn) => { const next = fn(map.has(id) ? { ...map.get(id) } : null); if (next === undefined) return; if (next === null) map.delete(id); else map.set(id, { ...next, id }); } };
}
function idbBackend(idb) {
  let opening;
  const open = () => (opening ??= new Promise((resolve, reject) => {
    const r = idb.open(DB, 1);
    r.onupgradeneeded = () => r.result.createObjectStore(STORE, { keyPath: 'id' });
    r.onsuccess = () => { r.result.onversionchange = () => { r.result.close(); opening = undefined; }; resolve(r.result); };
    r.onerror = () => { opening = undefined; reject(r.error); }; r.onblocked = () => { opening = undefined; reject(new Error('IndexedDB blocked')); };
  }));
  return {
    persistent: true, open,
    async all() {
      const db = await open();
      return new Promise((resolve, reject) => { const r = db.transaction(STORE).objectStore(STORE).getAll(); r.onsuccess = () => resolve(r.result); r.onerror = () => reject(r.error); });
    },
    // ler e gravar na mesma transação: duas abas que mudam a mesma biblioteca não apagam a mudança uma da outra
    async change(id, fn) {
      const db = await open();
      return new Promise((resolve, reject) => {
        const tx = db.transaction(STORE, 'readwrite'), s = tx.objectStore(STORE), r = s.get(id);
        let thrown = null;
        r.onsuccess = () => {
          try { const next = fn(r.result ?? null); if (next === null) s.delete(id); else if (next !== undefined) s.put({ ...next, id }); }
          catch (e) { thrown = e; tx.abort(); }
        };
        tx.oncomplete = () => resolve(); tx.onabort = () => reject(thrown ?? tx.error); tx.onerror = () => { /* onabort answers */ };
      });
    },
  };
}
/**
 * `createLibraryStore({indexedDB, BroadcastChannel})` -> `{list, change(id, fn), subscribe(fn), persistent}`. `fn(record|null)` devolve o
 * registro novo, null para apagar ou undefined para não mexer; se lança, nada muda. `subscribe` avisa das mudanças, também as de outra aba.
 */
export function createLibraryStore({ indexedDB = globalThis.indexedDB, BroadcastChannel = globalThis.BroadcastChannel, storage = globalThis.navigator?.storage } = {}) {
  let backend = indexedDB ? idbBackend(indexedDB) : memoryBackend();
  const listeners = new Set(), tell = () => { for (const f of listeners) f(); };
  let channel = null;
  try { channel = BroadcastChannel ? new BroadcastChannel(CHANNEL) : null; } catch { /* sem aviso entre abas */ }
  if (channel) channel.onmessage = tell;
  // o banco é aberto uma vez, antes da primeira operação, seja ela qual for: se não abre, tudo segue na memória. Depois de aberto, um erro
  // de leitura ou de gravação chega a quem pediu: trocar de lugar nessa hora diria que está guardado o que não está
  let start = null;
  const ready = () => (start ??= backend.open().catch((e) => { console.warn('libraries: IndexedDB', e); backend = memoryBackend(); }));
  // depois da primeira gravação da página, pede ao navegador que não apague estes dados por falta de espaço (o Firefox pergunta à pessoa; os
  // outros decidem sozinhos). É só um pedido: recusado ou sem suporte, tudo funciona igual. Limpar os dados do site continua apagando
  let asked = false;
  const keep = async () => { if (asked || !backend.persistent) return; asked = true; try { if (!(await storage?.persisted?.())) await storage?.persist?.(); } catch (e) { console.warn('libraries: persist', e); } };
  const byOrder = (a, b) => (a.order ?? 0) - (b.order ?? 0) || (a.id < b.id ? -1 : 1);
  return {
    get persistent() { return backend.persistent; },
    async list() { await ready(); return (await backend.all()).sort(byOrder); },
    async change(id, fn) { await ready(); await backend.change(id, fn); channel?.postMessage('changed'); tell(); keep(); },
    subscribe(fn) { listeners.add(fn); return () => listeners.delete(fn); },
    close() { channel?.close(); },
  };
}
