import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {readFolder, writeFolder} from '../experiments/ai-connection/folder-files.js';
import {createVirtualFiles} from '../assets/js/virtual-files.js';
import {runRequest} from '../experiments/ai-connection/runner.js';

// Minimal in-memory FileSystemDirectoryHandle (the browser provides the real one).
function dir(name, items = {}) {
  const map = new Map(Object.entries(items));
  return {kind: 'directory', name,
    async *entries() { for (const [n, v] of map) yield [n, v]; },
    async getDirectoryHandle(n, {create} = {}) { let v = map.get(n); if (!v && create) { v = dir(n); map.set(n, v); } if (!v || v.kind !== 'directory') throw new Error('not found'); return v; },
    async getFileHandle(n, {create} = {}) { let v = map.get(n); if (!v && create) { v = file(n, new Uint8Array()); map.set(n, v); } if (!v || v.kind !== 'file') throw new Error('not found'); return v; },
    map};
}
function file(name, bytes) {
  const f = {kind: 'file', name, bytes, async getFile() { return {async arrayBuffer() { return f.bytes.buffer.slice(f.bytes.byteOffset, f.bytes.byteOffset + f.bytes.byteLength); }}; },
    async createWritable() { let data = new Uint8Array(); return {async write(d) { data = typeof d === 'string' ? new TextEncoder().encode(d) : Uint8Array.from(d); }, async close() { f.bytes = data; }, async abort() {}}; }};
  return f;
}
const enc = s => new TextEncoder().encode(s);

test('readFolder loads files recursively, skips hidden/tool folders and reports them', async () => {
  const root = dir('proj', {'sinal.csv': file('sinal.csv', enc('t,x\n0,1\n')), 'dados': dir('dados', {'b.txt': file('b.txt', enc('b'))}), '.git': dir('.git', {'config': file('config', enc('x'))}), 'node_modules': dir('node_modules')});
  const {store, read, skipped} = await readFolder(root);
  assert.deepEqual(read.sort(), ['dados/b.txt', 'sinal.csv']);
  assert.equal(store.readText('sinal.csv'), 't,x\n0,1\n'); assert.equal(store.read('sinal.csv').mime, 'text/csv');
  assert.deepEqual(skipped.sort(), ['.git/', 'node_modules/']);
});

test('readFolder limits depth and entries, and lists files the store rejects', async () => {
  const deep = dir('e', {'deep.txt': file('deep.txt', enc('x'))});
  const root = dir('p', {a: dir('a', {b: dir('b', {c: dir('c', {d: dir('d', {e: deep})})})}), 'bad name.': file('bad name.', enc('x')), ok: file('ok', enc('1'))});
  const r = await readFolder(root);
  assert.ok(r.skipped.includes('a/b/c/d/e/') && !r.read.includes('a/b/c/d/e/deep.txt') && r.read.includes('ok') && r.skipped.includes('bad name.'));
  await assert.rejects(readFolder(root, {maxEntries: 2}), /too many entries/);
});

test('writeFolder writes outputs (also into subfolders) and overwrites a same-named file', async () => {
  const root = dir('proj', {'saida.csv': file('saida.csv', enc('old'))});
  const out = createVirtualFiles(); out.write('saida.csv', enc('new')); out.write('figs/a.svg', enc('<svg/>'));
  const written = await writeFolder(root, out);
  assert.deepEqual(written.map(w => w.filename).sort(), ['figs/a.svg', 'saida.csv']);
  assert.equal(new TextDecoder().decode(root.map.get('saida.csv').bytes), 'new');
  assert.equal(new TextDecoder().decode(root.map.get('figs').map.get('a.svg').bytes), '<svg/>');
});

test('any file type goes through the folder: binary bytes survive reading and writing unchanged', async () => {
  const bytes = Uint8Array.from({length: 256}, (_, i) => i);
  const root = dir('proj', {'img.png': file('img.png', bytes), 'dados.mat': file('dados.mat', Uint8Array.from([0, 255, 128]))});
  const {store, read} = await readFolder(root);
  assert.deepEqual(read.sort(), ['dados.mat', 'img.png']);
  assert.deepEqual([...store.read('img.png').bytes], [...bytes]); assert.equal(store.read('img.png').mime, 'image/png');
  const out = createVirtualFiles(); out.write('copia/img.png', bytes); out.write('x.bin', Uint8Array.from([0, 255, 128]));
  await writeFolder(root, out);
  assert.deepEqual([...root.map.get('copia').map.get('img.png').bytes], [...bytes]); assert.deepEqual([...root.map.get('x.bin').bytes], [0, 255, 128]);
});

test('folder requests fail clearly without a chosen folder and reject a non-boolean flag', async () => {
  const none = await runRequest({tool: 'script-studio.run', input: {code: 'disp(1)', folder: true}});
  assert.equal(none.ok, false); assert.match(none.error, /No project folder selected/);
  const bad = await runRequest({tool: 'script-studio.run', input: {code: 'disp(1)', folder: 'yes'}}, {folder: dir('p')});
  assert.equal(bad.ok, false); assert.match(bad.error, /Invalid folder/);
});

test('catalog, page and locales describe the folder route', async () => {
  const cat = JSON.parse(await readFile(new URL('../experiments/ai-connection/tools.json', import.meta.url), 'utf8'));
  assert.match(cat.tools[0].input.folder, /project folder/);
  const html = await readFile(new URL('../experiments/ai-connection/index.html', import.meta.url), 'utf8');
  for (const id of ['pick-folder', 'forget-folder', 'folder-status', 'copy-example-folder']) assert.ok(html.includes(`id="${id}"`), id);
  const loc = JSON.parse(await readFile(new URL('../experiments/ai-connection/locales.json', import.meta.url), 'utf8'));
  for (const l of ['en', 'pt-BR', 'es']) { assert.match(loc[l].testPromptFolder, /input\.folder/); assert.match(loc[l].testPromptFolder, /readmatrix/); assert.doesNotMatch(loc[l].testPromptFolder, /```/); assert.ok(loc[l].folderReady.includes('{name}')); }
});
