// Gera os dois exemplos irmãos EMT e RMS (docs/SEP-EMT-VS-RMS.md). Uso: node scripts/build-emt-rms-examples.mjs [--check]
import {readFileSync, writeFileSync} from 'node:fs';
import {createEvlmDocument} from '../assets/js/evlm/edit.js';
import {printEvlmModel} from '../assets/js/evlm/fastsim-print.js';
import {text} from './lib/emt-rms-example.mjs';
import {META} from './lib/emt-rms-meta.mjs';
let bad = false;
for (const emt of [true, false]) {
  const name = emt ? 'maquina-rede-falta-emt' : 'maquina-rede-falta-rms', file = new URL(`../experiments/fast-sim/examples/${name}.evlm`, import.meta.url);
  const {view} = createEvlmDocument(text(emt, META(emt)));
  const probs = [...view.problems.syntax, ...view.problems.validation, ...view.problems.engine];
  if (probs.length) { console.error(name, probs.map((p) => `${p.code} ${p.message}`).join('\n')); process.exit(1); }
  const out = printEvlmModel(view.model), t = typeof out === 'string' ? out : out.text;
  if (process.argv.includes('--check')) { if (readFileSync(file, 'utf8') !== t) { console.error(`${name}.evlm difere do gerador`); bad = true; } else console.log(`${name}.evlm confere`); }
  else { writeFileSync(file, t); console.log(`gravado ${name}.evlm (${t.length} bytes)`); }
}
if (bad) process.exit(1);
