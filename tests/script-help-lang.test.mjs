// Carregamento sob demanda do conteúdo traduzido da ajuda (loadHelpLang): pt-BR não carrega nada, en/es uma vez só.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { HELP_I18N, loadHelpLang, isHelpLangLoaded } from '../experiments/script-studio/help-content/i18n/index.js';
import { helpEntry } from '../experiments/script-studio/help-core.js';
import { localizedSections, SECTIONS } from '../experiments/script-studio/help-content/index.js';

// Este arquivo roda em processo próprio: nada foi carregado antes do primeiro teste.
test('pt-BR e idiomas desconhecidos não carregam nada; helpEntry síncrono segue em pt-BR', async () => {
  assert.deepEqual(Object.keys(HELP_I18N), []);
  assert.equal(isHelpLangLoaded('pt-BR'), true);
  assert.equal(isHelpLangLoaded('en'), false);
  const pt = helpEntry('sqrt');
  assert.equal(helpEntry('sqrt', 'en').doc, pt.doc, 'antes de carregar, en cai no pt-BR');
  assert.equal(localizedSections('en'), SECTIONS);
  assert.equal(await loadHelpLang('pt-BR'), 'pt-BR');
  assert.equal(await loadHelpLang('fr'), 'pt-BR');
  assert.deepEqual(Object.keys(HELP_I18N), []);
});

test('loadHelpLang(en): carrega uma vez (promessa em cache), preenche HELP_I18N.en e só ele', async () => {
  const p1 = loadHelpLang('en-GB');
  const p2 = loadHelpLang('en');
  assert.equal(p1, p2, 'mesma promessa em chamadas simultâneas');
  assert.equal(await p1, 'en');
  assert.ok(HELP_I18N.en && !HELP_I18N.es);
  const before = HELP_I18N.en;
  await loadHelpLang('en');
  assert.equal(HELP_I18N.en, before, 'não recarrega');
  assert.equal(isHelpLangLoaded('en'), true);
  assert.notEqual(helpEntry('sqrt', 'en').doc, helpEntry('sqrt').doc);
  assert.notEqual(localizedSections('en'), SECTIONS);
  assert.equal(helpEntry('sqrt', 'es').doc, helpEntry('sqrt').doc, 'es ainda não carregado');
});

test('loadHelpLang(es) carrega o espanhol', async () => {
  await loadHelpLang('es');
  assert.ok(HELP_I18N.es);
  assert.notEqual(helpEntry('sqrt', 'es').doc, helpEntry('sqrt').doc);
});

test('nenhum módulo estático importa docs-/content- en/es (só import() dinâmico)', () => {
  const dir = new URL('../experiments/script-studio/', import.meta.url);
  for (const f of ['help-core.js', 'help.js', 'app.js', 'editor.js', 'editor-core.js', 'help-content/index.js', 'help-content/i18n/index.js']) {
    const src = readFileSync(new URL(f, dir), 'utf8');
    assert.ok(!/^\s*import[^(]*from\s+['"][^'"]*(docs|content)-(en|es)\.js['"]/m.test(src), `${f}: import estático do conteúdo traduzido`);
  }
});
