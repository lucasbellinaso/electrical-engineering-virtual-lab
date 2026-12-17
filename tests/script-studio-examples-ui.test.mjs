import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { planOpenExample, exampleView, exampleMenuItems } from '../experiments/scripts/examples-core.js';
import { EXAMPLES, exampleSource } from '../experiments/scripts/examples.js';
import { LIMITS } from '../experiments/scripts/files-core.js';

const LANGS = ['pt-BR', 'en', 'es'];
const ex = { id: 'x', file: 'exemplo_x.evls', title: { 'pt-BR': 'T', en: 'Te' }, summary: { 'pt-BR': 'R', en: 'Re' }, source: { 'pt-BR': 'a=1;\n', en: 'a=1; % en\n' } };
const tab = (id, name, text = '', savedText = text) => ({ id, name, text, savedText });

test('contrato de examples.js: ids, arquivos, 3 idiomas e exampleSource com queda para pt-BR', () => {
  assert.ok(Object.isFrozen(EXAMPLES) && EXAMPLES.length >= 1);
  for (const e of EXAMPLES) {
    assert.match(e.file, /^exemplo_\w+\.evls$/);
    for (const f of ['title', 'summary', 'source']) for (const l of LANGS) assert.ok(typeof e[f][l] === 'string' && e[f][l].length, `${e.id}.${f}.${l}`);
    for (const l of LANGS) assert.equal(exampleSource(e.id, l), e.source[l]);
    assert.equal(exampleSource(e.id, 'fr'), e.source['pt-BR']);
  }
  assert.equal(exampleSource('nao-existe', 'en'), '');
});

test('exampleView cai para pt-BR', () => {
  assert.equal(exampleView(ex, 'en').title, 'Te');
  assert.equal(exampleView(ex, 'es').title, 'T');
  assert.equal(exampleView(ex, 'es').source, 'a=1;\n');
});

test('abrir: sem aba com o nome → aba nova com o nome do arquivo e o texto no idioma', () => {
  assert.deepEqual(planOpenExample([tab(1, 'a.evls')], ex, 'en'), { action: 'open', name: 'exemplo_x.evls', text: 'a=1; % en\n' });
});

test('aba existente com esse nome e sem alterações: só ativa (sem diferenciar maiúsculas)', () => {
  assert.deepEqual(planOpenExample([tab(1, 'a.evls'), tab(7, 'Exemplo_X.evls', 'q')], ex, 'pt-BR'), { action: 'activate', id: 7 });
});

test('aba existente com alterações: cria nome único', () => {
  const tabs = [tab(1, 'exemplo_x.evls', 'novo', 'velho'), tab(2, 'exemplo_x-2.evls', 'n', 'v')];
  const p = planOpenExample(tabs, ex, 'pt-BR');
  assert.equal(p.action, 'open');
  assert.equal(p.name, 'exemplo_x-3.evls');
});

test('limite de abas: recusa com a mensagem existente, mas ainda ativa a aba igual quando há', () => {
  const full = Array.from({ length: LIMITS.maxTabs }, (_, i) => tab(i + 1, `f${i}.evls`));
  assert.deepEqual(planOpenExample(full, ex, 'pt-BR'), { action: 'full', max: LIMITS.maxTabs });
  full[3] = tab(4, 'exemplo_x.evls', 'a');
  assert.deepEqual(planOpenExample(full, ex, 'pt-BR'), { action: 'activate', id: 4 });
  full[3] = tab(4, 'exemplo_x.evls', 'b', 'a');
  assert.deepEqual(planOpenExample(full, ex, 'pt-BR'), { action: 'full', max: LIMITS.maxTabs });
});

test('itens do menu: título, resumo em segunda linha e dica', () => {
  const [it] = exampleMenuItems([ex], 'en');
  assert.equal(it.label, 'Te');
  assert.equal(it.detail, 'Re');
  assert.match(it.tip, /Re.*exemplo_x\.evls/);
  assert.equal(it.exampleId, 'x');
});

test('locales: chaves ex* existem nos 3 idiomas', async () => {
  const loc = JSON.parse(await readFile(new URL('../experiments/scripts/locales.json', import.meta.url), 'utf8'));
  for (const l of LANGS) for (const k of ['exMenu', 'exMenuTip', 'exMenuFile', 'exMenuLabel', 'exOpened', 'exActivated']) assert.ok(loc[l][k], `${l}/${k}`);
});

test('link de exemplo preserva arquivo homônimo e reconhece o original em outro idioma', () => {
  const select = text => planOpenExample([tab(1, ex.file, text)], ex, 'en', LIMITS.maxTabs, {matchSource:true});
  assert.deepEqual(select('meu script'), {action:'open', name:'exemplo_x-2.evls', text:ex.source.en});
  assert.deepEqual(select(ex.source['pt-BR']), {action:'activate', id:1});
});
