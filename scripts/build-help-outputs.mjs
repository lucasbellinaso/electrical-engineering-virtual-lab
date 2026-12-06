// Gera experiments/script-studio/help-content/outputs.json: a saída (texto do console no modo de depuração, como
// no botão Run) e o erro de cada exemplo da ajuda, produzidos pelo tradutor, pelo condutor e pelo runtime reais.
// Ferramenta de desenvolvimento (Node); o site não depende dela. tests/script-help-content.test.mjs confere que o
// arquivo está atualizado: depois de mudar um exemplo, rode `node scripts/build-help-outputs.mjs`.
// outputs.en.json e outputs.es.json guardam só o que difere do pt-BR (mensagens de erro no idioma da página).
import { writeFileSync } from 'node:fs';
import { allExamples } from '../experiments/script-studio/help-content/index.js';
import { runScript } from '../tests/helpers/run-script.mjs';

export async function buildOutputs(lang = 'pt-BR') {
  const out = {};
  for (const ex of allExamples()) {
    const r = await runScript(ex.code, { mode: 'debug', lang });
    out[ex.id] = { out: r.text, error: r.error ? { code: r.error.code, message: r.error.message, line: r.error.line } : null };
  }
  return out;
}

/** Só as entradas de `lang` que diferem do pt-BR (mensagens de erro e textos fixos traduzidos); o resto vem de outputs.json. */
export async function buildOutputsDiff(lang, base) {
  const full = await buildOutputs(lang);
  const diff = {};
  for (const [id, o] of Object.entries(full)) if (JSON.stringify(o) !== JSON.stringify(base[id])) diff[id] = o;
  return diff;
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const data = await buildOutputs();
  const dir = '../experiments/script-studio/help-content/';
  writeFileSync(new URL(`${dir}outputs.json`, import.meta.url), `${JSON.stringify(data, null, 1)}\n`, 'utf8');
  console.log(`${Object.keys(data).length} exemplos gravados`);
  // A saída em en e es difere do pt-BR nas mensagens de erro (o código dos exemplos é o mesmo).
  for (const lang of ['en', 'es']) {
    const diff = await buildOutputsDiff(lang, data);
    writeFileSync(new URL(`${dir}outputs.${lang}.json`, import.meta.url), `${JSON.stringify(diff, null, 1)}\n`, 'utf8');
    console.log(`${Object.keys(diff).length} saídas de ${lang} gravadas`);
  }
}
