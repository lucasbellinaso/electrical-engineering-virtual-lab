// Conteúdo da ajuda do Script Studio em en e es (tradução automática, NÃO revisada): estrutura alinhada ao original,
// nenhum nome de função, opção ou código alterado, aviso visível e saídas dos exemplos por idioma.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { names, lookup } from '../assets/js/script/runtime/registry.js';
import { HELP_FORMS } from '../assets/js/script/runtime/help-forms.js';
import { HELP_I18N, HELP_TRANSLATED, helpLang, isMachineTranslated, loadHelpLang } from '../experiments/script-studio/help-content/i18n/index.js';
import { SECTIONS, localizedSections, allExamples } from '../experiments/script-studio/help-content/index.js';
import { helpEntry, allEntries, formatHelpText, searchText } from '../experiments/script-studio/help-core.js';
import { buildOutputs, buildOutputsDiff } from '../scripts/build-help-outputs.mjs';

// O conteúdo en/es é carregado sob demanda (import dinâmico): estes testes precisam dele já carregado.
await Promise.all(['en', 'es'].map(loadHelpLang));

const dir = new URL('../experiments/script-studio/', import.meta.url);
const read = (f) => readFileSync(new URL(f, dir), 'utf8');
const LANGS = ['en', 'es'];
const PT_MARK = /[ãõç]| não | deve /;
// Citações de exemplo dentro do texto que a tradução pode adaptar (código das formas e dos exemplos não muda).
const QUOTE_OK = { text: ['"texto"'] };
const SAME_OK = { es: new Set(['numel', 'exp', 'realmin']) };

// Chamadas de função (nome seguido de "("), trechos entre aspas e entre crases: o que não pode mudar com a tradução.
const calls = (s) => [...String(s).matchAll(/\b[A-Za-z_]\w*\(/g)].map((m) => m[0]);
const spans = (s) => [...String(s).replace(/`help (name|nombre)`/g, '`help nome`').replace(/`a:(step|paso):b`/g, '`a:passo:b`').replace(/`@(name|nombre)`/g, '`@nome`').matchAll(/`[^`]+`/g)].map((m) => m[0]).sort();

test('idiomas traduzidos: só en e es, com avisos de tradução automática', () => {
  assert.deepEqual([...HELP_TRANSLATED], LANGS);
  assert.equal(helpLang('en-GB'), 'en');
  assert.equal(helpLang('es-AR'), 'es');
  assert.equal(helpLang('pt-BR'), 'pt-BR');
  assert.equal(isMachineTranslated('en'), true);
  assert.equal(isMachineTranslated('pt-BR'), false);
});

for (const lang of LANGS) {
  test(`doc do registro em ${lang}: toda função tem tradução, sem restos de pt-BR, e as chamadas citadas não mudam`, () => {
    const { docs } = HELP_I18N[lang];
    assert.deepEqual(Object.keys(docs).sort(), [...names()].sort());
    for (const n of names()) {
      const pt = lookup(n).doc;
      const t = docs[n];
      assert.ok(typeof t === 'string' && t.length > 2, `${lang}/${n}`);
      if (!SAME_OK[lang]?.has(n) && pt.split(/\s+/).length > 3) assert.notEqual(t, pt, `${lang}/${n} igual ao pt-BR`);
      assert.doesNotMatch(t, PT_MARK, `${lang}/${n} parece pt-BR: ${t}`);
      for (const c of calls(pt)) assert.ok(t.includes(c), `${lang}/${n}: chamada ${c} sumiu: ${t}`);
      for (const q of pt.match(/'[A-Za-z]\w*'|"[A-Za-z]\w*"/g) || []) if (!(QUOTE_OK[n] || []).includes(q)) assert.ok(t.includes(q), `${lang}/${n}: opção ${q} sumiu`);
    }
  });

  test(`formas de uso em ${lang}: mesma quantidade por função, texto traduzido e chamadas preservadas`, () => {
    const { forms } = HELP_I18N[lang];
    assert.deepEqual(Object.keys(forms).sort(), Object.keys(HELP_FORMS).sort());
    for (const [n, h] of Object.entries(HELP_FORMS)) {
      assert.equal(forms[n].length, h.forms.length, `${lang}/${n}: número de formas`);
      h.forms.forEach((f, i) => {
        const t = forms[n][i];
        assert.ok(typeof t === 'string' && t.length > 1, `${lang}/${n}[${i}]`);
        assert.doesNotMatch(t, PT_MARK, `${lang}/${n}[${i}] parece pt-BR: ${t}`);
        for (const c of calls(f.text)) assert.ok(t.includes(c), `${lang}/${n}[${i}]: chamada ${c} sumiu: ${t}`);
      });
    }
  });

  test(`helpEntry/formatHelpText em ${lang}: texto traduzido, código da forma intacto, busca no idioma`, () => {
    const pt = helpEntry('sqrt');
    const e = helpEntry('sqrt', lang);
    assert.notEqual(e.doc, pt.doc);
    assert.deepEqual(e.forms.map((f) => f.call), pt.forms.map((f) => f.call));
    assert.deepEqual(e.related, pt.related);
    assert.equal(e.cat, pt.cat);
    assert.equal(helpEntry('realsqrt', lang).name, 'sqrt');
    const text = formatHelpText(e, {});
    assert.ok(text.includes(e.doc) && text.includes(e.forms[0].text));
    assert.ok(searchText(e).includes(e.doc.slice(0, 8).toLowerCase().normalize('NFD').replace(/\p{M}/gu, '')));
    assert.equal(allEntries(lang).length, allEntries('pt-BR').length);
    // idioma desconhecido ou pt: o original
    assert.equal(helpEntry('sqrt', 'fr').doc, pt.doc);
    assert.equal(helpEntry('sqrt').doc, pt.doc);
  });

  test(`A linguagem e tutoriais em ${lang}: tópicos e blocos alinhados; crases e código idênticos ao original`, () => {
    const loc = localizedSections(lang);
    assert.equal(loc.length, SECTIONS.length);
    for (const [si, sec] of SECTIONS.entries()) {
      const L = loc[si];
      const tx = HELP_I18N[lang].sections[sec.id];
      assert.ok(tx.title && tx.title !== sec.title, `${lang}/${sec.id} título`);
      assert.deepEqual(Object.keys(tx.topics), sec.topics.map((t) => t.id), `${lang}/${sec.id}: tópicos`);
      for (const [ti, topic] of sec.topics.entries()) {
        const T = L.topics[ti];
        const tt = tx.topics[topic.id];
        assert.ok(tt.title && (lang === 'es' || tt.title !== topic.title), `${lang}/${topic.id} título`);
        assert.equal(tt.blocks.length, topic.blocks.length, `${lang}/${topic.id}: número de blocos`);
        topic.blocks.forEach((b, i) => {
          const t = T.blocks[i];
          assert.equal(t.k, b.k);
          if (b.k === 'code') { assert.equal(tt.blocks[i], null, `${topic.id}[${i}] bloco de código não se traduz`); assert.deepEqual(t, b); return; }
          if (b.k === 'p') { assert.equal(spans(t.t).join('|'), spans(b.t).join('|'), `${topic.id}[${i}] trechos de código`); assert.notEqual(t.t, b.t); assert.doesNotMatch(t.t, PT_MARK, `${lang}/${topic.id}[${i}]: ${t.t}`); }
          if (b.k === 'ul') {
            assert.equal(t.items.length, b.items.length);
            b.items.forEach((x, j) => { assert.equal(spans(t.items[j]).join('|'), spans(x).join('|'), `${topic.id} item ${j}`); assert.doesNotMatch(t.items[j], PT_MARK, `${lang}/${topic.id} item ${j}: ${t.items[j]}`); });
          }
          if (b.k === 'table') {
            assert.equal(t.head.length, b.head.length);
            assert.equal(t.rows.length, b.rows.length);
            b.rows.forEach((r, j) => {
              assert.equal(t.rows[j].length, r.length);
              r.forEach((c, k) => assert.equal(spans(t.rows[j][k]).join('|'), spans(c).join('|'), `${topic.id} tabela ${j}/${k}`));
            });
          }
        });
      }
    }
    // o código dos exemplos é o mesmo em todos os idiomas
    const codes = (secs) => secs.flatMap((s) => s.topics.flatMap((t) => t.blocks.filter((b) => b.k === 'code').map((b) => `${b.id}:${b.code}`)));
    assert.deepEqual(codes(loc), codes(SECTIONS));
    assert.equal(allExamples().length, codes(loc).length);
  });

  test(`saídas dos exemplos em ${lang}: outputs.${lang}.json está atualizado e só difere do pt-BR em mensagens e textos fixos`, async () => {
    const base = JSON.parse(read('help-content/outputs.json'));
    const stored = JSON.parse(read(`help-content/outputs.${lang}.json`));
    const fresh = await buildOutputsDiff(lang, base);
    assert.deepEqual(stored, fresh, `rode node scripts/build-help-outputs.mjs`);
    assert.ok(Object.keys(stored).length > 5);
    for (const [id, o] of Object.entries(stored)) {
      // textos fixos da exibição (por exemplo "Continuous-time transfer function") e mensagens de erro mudam; códigos e linhas não
      assert.equal(o.error?.code ?? null, base[id].error?.code ?? null, id);
      assert.equal(o.error?.line ?? null, base[id].error?.line ?? null, id);
      if (o.error) assert.notEqual(o.error.message, base[id].error.message, id);
      else assert.notEqual(o.out, base[id].out, id);
    }
  });
}

test('pt-BR: outputs.json continua sendo o do runtime em pt-BR', async () => {
  assert.deepEqual(JSON.parse(read('help-content/outputs.json')), await buildOutputs('pt-BR'));
});

test('aviso "Tradução automática, não revisada" na página de ajuda, na Command Window e na dica do editor', () => {
  const loc = JSON.parse(read('locales.json'));
  assert.equal(loc['pt-BR'].helpMachineNote, 'Tradução automática, não revisada');
  assert.match(loc.en.helpMachineNote, /^Machine translation, not reviewed/);
  assert.match(loc.es.helpMachineNote, /^Traducción automática, no revisada/);
  for (const l of ['en', 'es']) assert.match(loc[l].helpNotice, /(not reviewed|no revisada)/);
  for (const f of ['app.js', 'editor.js']) assert.match(read(f), /lang !== 'pt-BR'.*helpMachineNote/);
  assert.match(read('help.js'), /notice\.hidden = lang === 'pt-BR'/);
  assert.doesNotMatch(read('locales.json'), /helpPtOnly/);
});
