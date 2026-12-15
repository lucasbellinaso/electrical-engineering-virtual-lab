import test from 'node:test';
import assert from 'node:assert/strict';
import {folderEntryOps, folderEntryMenu, folderActionText} from '../assets/js/ui/folder-actions.js';
import {listDirectory} from '../assets/js/project-directory.js';

// Pasta em memória com a parte da File System Access API que o módulo usa.
function dir(name, files = {}) {
  const kids = new Map(Object.entries(files));
  const d = {kind: 'directory', name, kids,
    async *entries() { for (const [n, v] of kids) yield [n, v]; },
    async removeEntry(n) { if (!kids.delete(n)) throw new Error('missing'); },
    async getFileHandle(n) { if (!kids.has(n)) kids.set(n, file(n, '')); return kids.get(n); },
    async getDirectoryHandle(n) { return kids.get(n); }};
  return d;
}
function file(name, text) {
  const f = {kind: 'file', name, text, async getFile() { return new Blob([f.text]); },
    async createWritable() { return {async write(v) { f.text = typeof v === 'string' ? v : await v.text(); }, async close() {}}; }};
  f.move = async (to) => { f.name = to; };
  return f;
}
const entryOf = async (root, name) => (await listDirectory(root)).find((e) => e.name === name);

test('renomear mantém a extensão e avisa o painel', async () => {
  const root = dir('r', {'a.json': file('a.json', '{}')}), seen = [], msgs = [];
  const e = await entryOf(root, 'a.json');
  const ops = folderEntryOps(e, {lang: 'pt-BR', prompt: () => 'b', accepted: (n) => n.endsWith('.json'), extension: '.json', onRenamed: (x, to) => seen.push(to), say: (t, err) => msgs.push([t, err])});
  assert.equal(await ops.rename(), true);
  assert.deepEqual(seen, ['b.json']);
  assert.match(msgs[0][0], /renomeado para b\.json/);
});

test('renomear rejeita nome inválido e extensão que o app não abre', async () => {
  const root = dir('r', {'a.json': file('a.json', '{}')}), msgs = [];
  const e = await entryOf(root, 'a.json');
  assert.equal(await folderEntryOps(e, {prompt: () => 'x/y', say: (t, err) => msgs.push(err)}).rename(), false);
  assert.equal(await folderEntryOps(e, {prompt: () => 'x.exe', accepted: (n) => n.endsWith('.json'), extension: '.json', say: (t, err) => msgs.push(err)}).rename(), false);
  assert.equal(await folderEntryOps(e, {prompt: () => null}).rename(), false);
  assert.deepEqual(msgs, [true, true]);
});

test('duplicar cria "<nome> - cópia" no idioma e não duplica pastas', async () => {
  const root = dir('r', {'a.json': file('a.json', 'abc'), sub: dir('sub')}), msgs = [];
  const ops = folderEntryOps(await entryOf(root, 'a.json'), {lang: 'es', say: (t) => msgs.push(t)});
  assert.equal(await ops.duplicate(), true);
  assert.ok(root.kids.has('a - copia.json')); assert.match(msgs[0], /creado/);
  assert.equal(await folderEntryOps(await entryOf(root, 'sub'), {}).duplicate(), false);
});

test('excluir pede confirmação; recusar não apaga', async () => {
  const root = dir('r', {'a.json': file('a.json', '')}), gone = [];
  const e = await entryOf(root, 'a.json');
  assert.equal(await folderEntryOps(e, {confirm: () => false}).remove(), false);
  assert.ok(root.kids.has('a.json'));
  assert.equal(await folderEntryOps(e, {confirm: () => true, onDeleted: (x) => gone.push(x.name)}).remove(), true);
  assert.equal(root.kids.has('a.json'), false); assert.deepEqual(gone, ['a.json']);
});

test('menu: arquivo tem Duplicar, pasta não; textos nos três idiomas', async () => {
  const root = dir('r', {'a.json': file('a.json', ''), sub: dir('sub')});
  assert.deepEqual(folderEntryMenu(await entryOf(root, 'a.json'), {}).map((i) => i.id), ['download', 'rename', 'duplicate', 'delete']);
  assert.deepEqual(folderEntryMenu(await entryOf(root, 'a.json'), {open() {}}).map((i) => i.id), ['open', 'download', 'rename', 'duplicate', 'delete']);
  assert.deepEqual(folderEntryMenu(await entryOf(root, 'sub'), {}).map((i) => i.id), ['rename', 'delete']);
  for (const lang of ['pt-BR', 'en', 'es', 'fr']) assert.notEqual(folderActionText(lang, 'deleted', {name: 'x'}), 'deleted');
});
