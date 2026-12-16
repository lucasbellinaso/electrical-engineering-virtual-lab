import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';

// O editor não tem harness de DOM em npm test; a verificação em navegador (desktop e celular, Fast Sim e Spice) é manual.
// Estes testes fixam o contrato: as ferramentas do item recém-desenhado aparecem também com a ferramenta de desenho ativa.
const read = (f) => readFileSync(new URL(`../assets/js/editor/view/${f}`, import.meta.url), 'utf8');

test('hasSelection vale para item de desenho selecionado com ferramenta de desenho ou texto ativa', () => {
  const src = read('editor-view.js');
  const body = src.slice(src.indexOf('hasSelection() {'), src.indexOf('subscribeEditing(listener)'));
  assert.match(body, /tool === 'select'\) return selectedComponents\(\)\.length > 0/);
  assert.match(body, /tool === 'text' \|\| DRAWING_TOOLS\.has\(tool\)\) && selectedArtwork\(\)\.length > 0/);
});

test('as configurações do item não dependem da ferramenta de selecionar e mover', () => {
  const src = read('drawing-properties.js');
  assert.doesNotMatch(src, /getTool\?\.\(\) === 'select'/);
  assert.match(src, /const show = !!state\.selected && state\.kind !== 'image'/);
});

test('um toque fora, com a ferramenta de desenho ativa, limpa a seleção', () => {
  const src = read('editor-view.js');
  const body = src.slice(src.indexOf('function completeDrawing'), src.indexOf('// The ghost (and the placement)'));
  assert.equal((body.match(/clearSelection\(\); return;/g) ?? []).length, 2);
});
