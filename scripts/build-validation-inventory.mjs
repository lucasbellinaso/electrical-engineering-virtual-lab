// Gera docs/validation/INVENTARIO.md a partir de docs/validation/inventario/*.json (não editar o Markdown à mão).
// Uso: node scripts/build-validation-inventory.mjs [--check]   (--check falha se o arquivo estiver desatualizado ou o inventário tiver erros)
import { readFile, writeFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { join } from 'node:path';
import { OUTPUT, loadInventory, renderInventory, validateInventory } from './lib/validation-inventory.mjs';

const root = fileURLToPath(new URL('../', import.meta.url));
const fronts = await loadInventory(root);
const errors = await validateInventory(root, fronts);
if (errors.length) {
  console.error(`Inventário com ${errors.length} erro(s):\n- ${errors.join('\n- ')}`);
  process.exit(1);
}
const md = await renderInventory(root, fronts);
const out = join(root, OUTPUT);
if (process.argv.includes('--check')) {
  const cur = await readFile(out, 'utf8').catch(() => '');
  if (cur !== md) { console.error(`${OUTPUT} desatualizado: rode node scripts/build-validation-inventory.mjs`); process.exit(1); }
  console.log(`${OUTPUT} em dia.`);
} else {
  await writeFile(out, md);
  console.log(`${OUTPUT} gerado (${fronts.reduce((n, f) => n + f.entradas.length, 0)} casos).`);
}
