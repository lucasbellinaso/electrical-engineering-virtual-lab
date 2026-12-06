import test from 'node:test';
import assert from 'node:assert/strict';
import { validateTarget, renameStrategy, folderNameOf, shouldRefresh, REFRESH_MIN_MS, copyName } from '../experiments/script-studio/folder-core.js';

test('validateTarget: regras do files-core, extensão herdada e colisão sem diferenciar caixa', () => {
  const taken = ['a.evls', 'B.m', 'c.txt'];
  assert.deepEqual(validateTarget('novo.evls', 'a.evls', taken), { ok: true, name: 'novo.evls' });
  assert.deepEqual(validateTarget('  novo  ', 'a.m', taken), { ok: true, name: 'novo.m' }); // herda a extensão
  assert.deepEqual(validateTarget('novo', 'a.evlm', taken), { ok: true, name: 'novo.evlm' });
  assert.equal(validateTarget('', 'a.evls', taken).error, 'empty');
  assert.equal(validateTarget('a/b.evls', 'a.evls', taken).error, 'chars');
  assert.equal(validateTarget('.oculto.evls', 'a.evls', taken).error, 'dots');
  assert.equal(validateTarget('x'.repeat(90), 'a.evls', taken).error, 'tooLong');
  assert.equal(validateTarget('b.M', 'a.evls', taken).error, 'exists');
  assert.equal(validateTarget('B.m', 'a.evls', taken).error, 'exists');
  assert.equal(validateTarget('a.evls', 'a.evls', taken).error, 'same');
  assert.deepEqual(validateTarget('A.EVLS', 'a.evls', taken), { ok: true, name: 'A.EVLS' }); // só a caixa: permitido
  assert.deepEqual(validateTarget('c', 'a.evls', new Set(taken)), { ok: true, name: 'c.evls' }); // c.txt ≠ c.evls
});

test('renameStrategy: move quando existe, senão cópia', () => {
  assert.equal(renameStrategy({ move() {} }), 'move');
  assert.equal(renameStrategy({}), 'copy');
  assert.equal(renameStrategy(null), 'copy');
  assert.equal(renameStrategy({}, 'a.evls', 'A.evls'), 'unsupported'); // só a caixa, sem move
  assert.equal(renameStrategy({ move() {} }, 'a.evls', 'A.evls'), 'move');
  assert.equal(renameStrategy({}, 'a.evls', 'b.evls'), 'copy');
});

test('folderNameOf: só arquivo diretamente na pasta', () => {
  assert.equal(folderNameOf(['a.evls']), 'a.evls');
  assert.equal(folderNameOf(['sub', 'a.evls']), null);
  assert.equal(folderNameOf(null), null);
  assert.equal(folderNameOf([]), null);
});

test('shouldRefresh: limita a uma vez a cada 2 s e não com seletor aberto', () => {
  assert.equal(REFRESH_MIN_MS, 2000);
  assert.equal(shouldRefresh({ hasDir: false, busy: false, now: 5000, last: 0 }), false);
  assert.equal(shouldRefresh({ hasDir: true, busy: true, now: 5000, last: 0 }), false);
  assert.equal(shouldRefresh({ hasDir: true, busy: false, now: 5000, last: 4000 }), false);
  assert.equal(shouldRefresh({ hasDir: true, busy: false, now: 6000, last: 4000 }), true);
  assert.equal(shouldRefresh({ hasDir: true, busy: false, now: 1, last: 0 }), true);
});

test('copyName: "<nome> - cópia.<ext>", numerada se existir, sem sobrescrever e sem empilhar sufixos', () => {
  assert.equal(copyName('a.evls', ['a.evls']), 'a - cópia.evls');
  assert.equal(copyName('a.evls', ['a.evls', 'a - cópia.evls']), 'a - cópia 2.evls');
  assert.equal(copyName('a.evls', ['a.evls', 'a - cópia.evls', 'a - cópia 2.evls']), 'a - cópia 3.evls');
  assert.equal(copyName('a - cópia.evls', ['a.evls', 'a - cópia.evls']), 'a - cópia 2.evls'); // cópia de cópia
  assert.equal(copyName('a - cópia 2.evls', ['a.evls', 'a - cópia 2.evls']), 'a - cópia.evls'); // primeiro número livre
  assert.equal(copyName('A.M', ['a - CÓPIA.m']), 'A - cópia 2.M'); // caixa ignorada na colisão; mantém a extensão
  assert.equal(copyName('a.m', ['a - copy.m'], 'copy'), 'a - copy 2.m');
  assert.equal(copyName('semext', []), 'semext - cópia');
});
test('copyName: respeita 80 caracteres', () => {
  const n = copyName(`${'x'.repeat(76)}.evls`, []);
  assert.equal(n.length, 80);
  assert.ok(n.endsWith(' - cópia.evls'));
  const n2 = copyName(n, [n]);
  assert.ok(n2.length <= 80 && n2.endsWith(' - cópia 2.evls') && n2 !== n);
});

import { folderView, isDirHandle, restoreAction, canRelink } from '../experiments/script-studio/folder-core.js';
import { createFolderStore } from '../experiments/script-studio/folder-store.js';

test('folderView: sem File System Access a coluna some; sem pasta pede Abrir; com guardada pede Reabrir; com pasta mostra o nome', () => {
  assert.equal(folderView({ canPick: false }).hidden, true);
  assert.deepEqual(folderView({ canPick: true }), { hidden: false, titleKey: 'folderTitle', showRefresh: false, primary: 'pick', showOther: false, headPick: 'pick' });
  assert.deepEqual(folderView({ canPick: true, savedName: 'proj' }), { hidden: false, titleKey: 'folderTitle', showRefresh: false, primary: 'reopen', showOther: true, headPick: 'reopen' });
  const open = folderView({ canPick: true, dirName: 'proj', savedName: 'proj' });
  assert.equal(open.titleKey, 'folderTitleNamed');
  assert.equal(open.showRefresh, true);
  assert.equal(open.primary, 'none');
  assert.equal(open.headPick, 'pick');
});

test('isDirHandle e restoreAction', () => {
  const ok = { kind: 'directory', name: 'p', entries() {}, queryPermission() {}, requestPermission() {} };
  assert.equal(isDirHandle(ok), true);
  assert.equal(isDirHandle({ ...ok, kind: 'file' }), false);
  assert.equal(isDirHandle({ kind: 'directory', name: 'p', map: new Map() }), false); // clone sem métodos
  assert.equal(isDirHandle(null), false);
  assert.equal(restoreAction('granted'), 'open');
  for (const s of ['prompt', 'denied', undefined]) assert.equal(restoreAction(s), 'ask');
});

test('canRelink: só aba sem vínculo, sem alterações e com o texto idêntico ao do disco', () => {
  const tab = { text: 'a = 1;\n', savedText: 'a = 1;\n', rt: {} };
  assert.equal(canRelink(tab, 'a = 1;\n'), true);
  assert.equal(canRelink(tab, 'a = 2;\n'), false);
  assert.equal(canRelink({ ...tab, savedText: 'x' }, 'a = 1;\n'), false); // modificada
  assert.equal(canRelink({ ...tab, savedText: null }, 'a = 1;\n'), false); // nunca salva
  assert.equal(canRelink({ ...tab, rt: { handle: {} } }, 'a = 1;\n'), false); // já ligada
  assert.equal(canRelink(tab, undefined), false);
  assert.equal(canRelink(null, ''), false);
});

// IndexedDB mínimo (um object store, get/put/delete, transações que completam em microtarefas) para testar o folder-store.
function fakeIndexedDB() {
  const data = new Map();
  const db = { onversionchange: null, transaction() {
    const tx = { oncomplete: null, onabort: null, onerror: null, error: null, objectStore() {
      const req = (fn) => { const r = { result: undefined, error: null }; queueMicrotask(() => { r.result = fn(); queueMicrotask(() => tx.oncomplete && tx.oncomplete()); }); return r; };
      return { get: (k) => req(() => data.get(k)), put: (v, k) => req(() => { data.set(k, v); return k; }), delete: (k) => req(() => { data.delete(k); }) };
    } };
    return tx;
  }, createObjectStore() {} };
  return { data, open() { const r = { result: db, onupgradeneeded: null, onsuccess: null, onerror: null, onblocked: null }; queueMicrotask(() => { r.onupgradeneeded && r.onupgradeneeded(); r.onsuccess && r.onsuccess(); }); return r; } };
}

test('folder-store: guarda, lê, substitui e apaga o handle da pasta; sem IndexedDB lança', async () => {
  const idb = fakeIndexedDB();
  const st = createFolderStore(idb, 'x');
  assert.equal(await st.load(), undefined);
  const h1 = { kind: 'directory', name: 'um' };
  const h2 = { kind: 'directory', name: 'dois' };
  await st.save(h1);
  assert.equal(await st.load(), h1);
  await st.save(h2); // abrir outra pasta substitui a guardada
  assert.equal((await st.load()).name, 'dois');
  assert.equal(idb.data.size, 1);
  await st.clear();
  assert.equal(await st.load(), undefined);
  assert.throws(() => createFolderStore(null), /IndexedDB/);
});
