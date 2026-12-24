// Gera experiments/fast-sim/examples/ieee30-gd-faltas.evlm (docs/SEP-IEEE30.md). O texto sai do gerador com a disposição das barras; ao abrir no FastSim, os fios são roteados
// pelo editor, e aqui o texto é lido, roteado e impresso de novo para gravar as vias.
// Uso: node scripts/build-ieee30-example.mjs [--check]   (--check só confere se o arquivo gravado é o que o gerador produz)
import {readFileSync, writeFileSync} from 'node:fs';
import {createEvlmDocument} from '../assets/js/evlm/edit.js';
import {printEvlmModel} from '../assets/js/evlm/fastsim-print.js';
import {exampleText} from './lib/ieee30-example.mjs';

const file = new URL('../experiments/fast-sim/examples/ieee30-gd-faltas.evlm', import.meta.url);
const {view} = createEvlmDocument(exampleText());
const bad = [...view.problems.syntax, ...view.problems.validation, ...view.problems.engine];
if (bad.length) { console.error(bad.map((p) => `${p.code} ${p.message}`).join('\n')); process.exit(1); }
const out = printEvlmModel(view.model), text = typeof out === 'string' ? out : out.text;
if (process.argv.includes('--check')) {
  if (readFileSync(file, 'utf8') !== text) { console.error('ieee30-gd-faltas.evlm está diferente do que o gerador produz'); process.exit(1); }
  console.log('ieee30-gd-faltas.evlm confere com o gerador');
} else { writeFileSync(file, text); console.log(`gravado ${file.pathname} (${text.length} bytes)`); }
