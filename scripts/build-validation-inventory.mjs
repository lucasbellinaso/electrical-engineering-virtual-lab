// Gera docs/validation/INVENTARIO.md (de docs/validation/inventario/*.json) e docs/validation/COBERTURA-COMPONENTES.md
// (de docs/validation/cobertura-componentes.json) e docs/validation/COBERTURA-MODOS.md (de docs/validation/modos-exercitados.json,
// gerado por scripts/validation/mode-trace/run.mjs). Não editar os Markdown à mão.
// Uso: node scripts/build-validation-inventory.mjs [--check]   (--check falha se o arquivo estiver desatualizado ou o inventário tiver erros)
import { readFile, writeFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { join } from 'node:path';
import {
  COVERAGE_OUTPUT, MODES_OUTPUT, OUTPUT, loadCoverage, loadInventory, loadModes, renderCoverage, renderInventory, renderModes, validateCoverage,
  validateInventory, validateModes,
} from './lib/validation-inventory.mjs';

const root = fileURLToPath(new URL('../', import.meta.url));
const fronts = await loadInventory(root);
const cov = await loadCoverage(root);
const modes = await loadModes(root);
const errors = [...await validateInventory(root, fronts), ...await validateCoverage(root, cov, fronts), ...await validateModes(root, modes, cov)];
if (errors.length) {
  console.error(`Inventário com ${errors.length} erro(s):\n- ${errors.join('\n- ')}`);
  process.exit(1);
}
const outputs = [[OUTPUT, await renderInventory(root, fronts)], [COVERAGE_OUTPUT, renderCoverage(cov)], [MODES_OUTPUT, renderModes(cov, modes)]];
for (const [path, md] of outputs) {
  const out = join(root, path);
  if (process.argv.includes('--check')) {
    const cur = await readFile(out, 'utf8').catch(() => '');
    if (cur !== md) { console.error(`${path} desatualizado: rode node scripts/build-validation-inventory.mjs`); process.exitCode = 1; continue; }
    console.log(`${path} em dia.`);
  } else {
    await writeFile(out, md);
    console.log(`${path} gerado.`);
  }
}
