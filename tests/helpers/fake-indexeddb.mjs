// IndexedDB mínimo em memória (open/transaction/get/put/delete) para testar os armazenamentos locais sem navegador.
export function fakeIndexedDB() {
  const values = new Map();
  let fail = false;
  const db = { createObjectStore() {}, transaction() {
    const tx = { error: null, objectStore() { return {
      get(key) { return request(() => values.get(key)); },
      put(value, key) { return request(() => values.set(key, value)); },
      delete(key) { return request(() => values.delete(key)); },
    }; } };
    function request(action) { const req = {}; queueMicrotask(() => { if (fail) { tx.error = Error('quota'); tx.onabort(); } else { req.result = action(); tx.oncomplete(); } }); return req; }
    return tx;
  } };
  return { values, fail(v) { fail = v; }, open() { const req = { result: db }; queueMicrotask(() => { req.onupgradeneeded(); req.onsuccess(); }); return req; } };
}
