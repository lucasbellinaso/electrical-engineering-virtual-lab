// Índice da ajuda (assets/js/script/runtime/registry-index.js, gerado por scripts/build-help-index.mjs): confere que
// o arquivo em disco é o gerado agora e que indexLookup/indexNames dão o mesmo que o Function Registry nos campos
// que a ajuda usa (nome, aliases, doc, example, minIn, maxIn, maxOut).
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { names, lookup } from '../assets/js/script/runtime/registry.js';
import { indexLookup, indexNames, REGISTRY_INDEX } from '../assets/js/script/runtime/registry-index.js';
import { buildHelpIndex, INDEX_PATH } from '../scripts/build-help-index.mjs';

const fields = (e) => ({
  name: e.name,
  aliases: [...(e.aliases || [])],
  doc: e.doc ?? null,
  example: e.example ?? null,
  minIn: e.minIn ?? null,
  maxIn: e.maxIn ?? null,
  maxOut: e.maxOut ?? null,
});

test('registry-index.js em disco é igual ao gerado agora (rode node scripts/build-help-index.mjs)', () => {
  const { source } = buildHelpIndex();
  const disk = readFileSync(INDEX_PATH, 'utf8').replace(/\r\n/g, '\n');
  assert.equal(disk, source, 'registry-index.js desatualizado: rode node scripts/build-help-index.mjs');
});

test('registry-index.js é módulo sem imports, com o cabeçalho de geração', () => {
  const text = readFileSync(INDEX_PATH, 'utf8').replace(/\r\n/g, '\n');
  assert.ok(text.startsWith('// GERADO por scripts/build-help-index.mjs'));
  assert.doesNotMatch(text, /^\s*import\b/m);
  assert.doesNotMatch(text, /\brequire\(/);
});

test('indexNames segue names() do registro, na mesma ordem', () => {
  assert.deepEqual(indexNames(), names());
});

test('indexLookup equivale a lookup do registro para todo nome e alias (campos do contrato)', () => {
  const allNames = [...names(), ...names().flatMap((n) => lookup(n).aliases)];
  assert.ok(allNames.length > 300);
  for (const n of allNames) {
    const fromRegistry = fields(lookup(n));
    const fromIndex = indexLookup(n);
    assert.ok(fromIndex, `sem entrada no índice: ${n}`);
    assert.deepEqual(fields(fromIndex), fromRegistry, `diferente para ${n}`);
  }
});

test('indexLookup: nome desconhecido e nomes herdados do Object dão null', () => {
  for (const n of ['nao_existe', 'constructor', 'toString', '__proto__', 'hasOwnProperty', '']) {
    assert.equal(indexLookup(n), null, n);
  }
});

test('maxIn e maxOut infinitos continuam Infinity no índice', () => {
  const inf = names().filter((n) => lookup(n).maxIn === Infinity);
  assert.ok(inf.length > 0);
  for (const n of inf) assert.equal(REGISTRY_INDEX.entries[n].maxIn, Infinity, n);
});

test('cada alias aponta para o nome principal dele', () => {
  for (const n of names()) {
    for (const a of lookup(n).aliases) assert.equal(REGISTRY_INDEX.alias[a], n);
  }
  assert.equal(Object.keys(REGISTRY_INDEX.alias).length, names().flatMap((n) => lookup(n).aliases).length);
});
