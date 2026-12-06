// Conteúdo da ajuda (A linguagem e Tutoriais): todo exemplo é executado com o tradutor e o runtime reais, nos dois
// modos, e a saída mostrada na página (help-content/outputs.json) é conferida contra a gerada agora: nada de saída
// inventada. Se este teste falhar por saída diferente, rode `node scripts/build-help-outputs.mjs` e revise o texto.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { SECTIONS, allExamples } from '../experiments/script-studio/help-content/index.js';
import { runScript, showValue } from './helpers/run-script.mjs';
import { buildOutputs } from '../scripts/build-help-outputs.mjs';

const stored = JSON.parse(readFileSync(new URL('../experiments/script-studio/help-content/outputs.json', import.meta.url), 'utf8'));
const examples = allExamples();

test('ids de seções, tópicos e exemplos são únicos; blocos bem formados', () => {
  const ids = new Set();
  const add = (id) => { assert.ok(/^[a-z][a-z0-9-]*$/.test(id), `id inválido: ${id}`); assert.ok(!ids.has(id), `id repetido: ${id}`); ids.add(id); };
  for (const sec of SECTIONS) {
    add(sec.id);
    for (const topic of sec.topics) {
      add(topic.id);
      assert.ok(topic.title && topic.blocks.length);
      for (const b of topic.blocks) {
        assert.ok(['p', 'ul', 'table', 'code'].includes(b.k), `bloco desconhecido ${b.k}`);
        const texts = b.k === 'p' ? [b.t] : b.k === 'ul' ? b.items : b.k === 'table' ? b.rows.flat() : [];
        for (const t of texts) assert.equal((t.match(/`/g) || []).length % 2, 0, `crases desbalanceadas: ${t}`);
        if (b.k === 'table') for (const r of b.rows) assert.equal(r.length, b.head.length, `linha de tabela com colunas erradas: ${r[0]}`);
        if (b.k === 'code') add(b.id);
      }
    }
  }
  assert.ok(examples.length >= 25);
});

test('outputs.json está atualizado: cada exemplo mostra a saída gerada pelo runtime', async () => {
  const fresh = await buildOutputs();
  assert.deepEqual(Object.keys(stored).sort(), Object.keys(fresh).sort(), 'exemplos sem saída gravada (rode scripts/build-help-outputs.mjs)');
  assert.deepEqual(stored, fresh);
});

test('exemplos terminam como declarado (sem erro, ou com o código de erro esperado)', () => {
  for (const ex of examples) {
    const o = stored[ex.id];
    if (ex.error) assert.equal(o.error?.code, ex.error, `${ex.id}: esperava erro ${ex.error}`);
    else assert.equal(o.error, null, `${ex.id}: erro inesperado ${JSON.stringify(o.error)}`);
  }
});

test('exemplos dão o mesmo resultado nos dois modos (Run e Fast Run)', async () => {
  for (const ex of examples) {
    const dbg = await runScript(ex.code, { mode: 'debug' });
    const fast = await runScript(ex.code, { mode: 'fast' });
    assert.equal(fast.error?.code ?? null, dbg.error?.code ?? null, `${ex.id}: erro diferente`);
    assert.equal(fast.error?.line ?? null, dbg.error?.line ?? null, `${ex.id}: linha do erro diferente`);
    if (ex.error) continue;
    assert.deepEqual(Object.keys(fast.env).sort(), Object.keys(dbg.env).sort(), `${ex.id}: variáveis diferentes`);
    for (const k of Object.keys(dbg.env)) assert.equal(showValue(fast.env[k]), showValue(dbg.env[k]), `${ex.id}: ${k} diferente`);
    // Sem exibição implícita no modo rápido: exemplos que só usam saída explícita têm o mesmo texto.
    assert.equal(fast.text === dbg.text, ex.mode !== 'debug', `${ex.id}: ${ex.mode === 'debug' ? 'marcado mode debug, mas a saída é igual nos dois modos' : 'a saída difere no Fast Run (exibição implícita): marque mode: \'debug\''}`);
  }
});

test('afirmações da ajuda sobre `help` em scripts: erro de comando e função não definida', async () => {
  // `help sin` é sintaxe de comando = `help('sin')`: lida como chamada, que não existe dentro de um script.
  const cmd = (await runScript('help sin')).error;
  assert.equal(cmd.code, 'undefinedFunction');
  assert.match(cmd.message, /sintaxe de comando/);
  assert.equal((await runScript('help("sin")')).error.code, 'undefinedFunction');
});
