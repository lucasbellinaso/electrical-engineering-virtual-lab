// Guarda a última pasta aberta de um aplicativo: o FileSystemDirectoryHandle é clonável (structured clone) e vai para um
// IndexedDB próprio do navegador (nada sai da máquina). Sem DOM; recebe o `indexedDB`. O handle guardado não dá acesso por si só:
// ao recarregar é preciso queryPermission/requestPermission (folder-core.js: restoreAction) e, sem permissão, um gesto do usuário.
const STORE = 'handles';
const KEY = 'last';

export function createFolderStore(indexedDB, name = 'eevl-project-folder') {
  if (!indexedDB) throw new Error('IndexedDB unavailable');
  let opening;
  function database() {
    if (!opening) {
      opening = new Promise((resolve, reject) => {
        const req = indexedDB.open(name, 1);
        req.onupgradeneeded = () => req.result.createObjectStore(STORE);
        req.onerror = () => reject(req.error ?? new Error('IndexedDB open failed'));
        req.onblocked = () => reject(new Error('IndexedDB blocked'));
        req.onsuccess = () => { const db = req.result; db.onversionchange = () => db.close(); resolve(db); };
      }).catch((e) => { opening = null; throw e; });
    }
    return opening;
  }
  async function op(mode, action) {
    const db = await database();
    return new Promise((resolve, reject) => {
      const tx = db.transaction(STORE, mode);
      const req = action(tx.objectStore(STORE));
      tx.oncomplete = () => resolve(req.result);
      tx.onabort = () => reject(tx.error ?? req.error ?? new Error('IndexedDB transaction aborted'));
      tx.onerror = () => {};
    });
  }
  return {
    /** O handle guardado ou undefined. */
    load: () => op('readonly', (s) => s.get(KEY)),
    /** Substitui o guardado. Lança DataCloneError se o valor não é clonável. */
    save: (handle) => op('readwrite', (s) => s.put(handle, KEY)),
    clear: () => op('readwrite', (s) => s.delete(KEY)),
  };
}
