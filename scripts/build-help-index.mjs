// Gera assets/js/script/runtime/registry-index.js: o índice mínimo do Function Registry que a ajuda usa
// (nome, aliases, doc, example, minIn, maxIn, maxOut). A página de ajuda importa só esse índice, e não o
// registro, que puxa o runtime inteiro (dezenas de módulos). Ferramenta de desenvolvimento (Node); o site não
// depende dela.
// Uso: node scripts/build-help-index.mjs            grava o arquivo
//      node scripts/build-help-index.mjs --check    sai com código 1 se o arquivo em disco estiver desatualizado
// tests/script-help-index.test.mjs confere que o índice gerado é igual ao registro.
import { readFileSync, writeFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
import { names, lookup } from '../assets/js/script/runtime/registry.js';

export const INDEX_PATH = new URL('../assets/js/script/runtime/registry-index.js', import.meta.url);

// JSON não representa Infinity (maxIn e maxOut de 52 funções); trocamos por marcadores e os devolvemos como literais.
const MARKERS = new Map([[Infinity, '__INF__'], [-Infinity, '__NINF__'], [Number.NaN, '__NAN__']]);
const LITERALS = { __INF__: 'Infinity', __NINF__: '-Infinity', __NAN__: 'NaN' };

/** Campos do contrato de uma entrada, na ordem do arquivo; undefined vira null. */
function indexEntry(name) {
  const e = lookup(name);
  const v = (x) => (x === undefined ? null : x);
  return {
    name: e.name,
    aliases: [...(e.aliases || [])],
    doc: v(e.doc),
    example: v(e.example),
    minIn: v(e.minIn),
    maxIn: v(e.maxIn),
    maxOut: v(e.maxOut),
  };
}

/**
 * Monta o texto do arquivo gerado. Determinístico: ordem do registro, indentação fixa, UTF-8, quebra de linha final.
 * Devolve também a contagem de nomes e de aliases para o relatório.
 */
export function buildHelpIndex() {
  const mainNames = names();
  const entries = {};
  const alias = {};
  for (const n of mainNames) {
    const entry = indexEntry(n);
    entries[n] = entry;
    for (const a of entry.aliases) alias[a] = n;
  }
  const data = { names: mainNames, entries, alias };
  const json = JSON.stringify(data, (key, value) => {
    if (value === undefined) return null;
    if (typeof value === 'number' && MARKERS.has(value)) return MARKERS.get(value);
    return value;
  }, 2).replace(/"(__INF__|__NINF__|__NAN__)"/g, (m, k) => LITERALS[k]);
  const source = `// GERADO por scripts/build-help-index.mjs — não edite à mão.
// Índice do Function Registry para a página de ajuda (help-core.js): nomes, aliases e campos de documentação.
// Módulo ES sem imports, para que help.html não carregue o runtime. Regenerar: node scripts/build-help-index.mjs
export const REGISTRY_INDEX = Object.freeze(${json});

/** Entrada de ajuda de um nome principal ou alias, ou null. Mesmo resultado de lookup() do registro nos campos do índice. */
export function indexLookup(name) {
  if (Object.prototype.hasOwnProperty.call(REGISTRY_INDEX.entries, name)) return REGISTRY_INDEX.entries[name];
  if (Object.prototype.hasOwnProperty.call(REGISTRY_INDEX.alias, name)) return REGISTRY_INDEX.entries[REGISTRY_INDEX.alias[name]];
  return null;
}

/** Nomes principais, na mesma ordem de names() do registro. */
export function indexNames() {
  return REGISTRY_INDEX.names;
}
`;
  return { source, names: mainNames.length, aliases: Object.keys(alias).length };
}

function main() {
  const { source, names: nameCount, aliases } = buildHelpIndex();
  if (process.argv.includes('--check')) {
    let disk = null;
    try { disk = readFileSync(INDEX_PATH, 'utf8').replace(/\r\n/g, '\n'); } catch { disk = null; }
    if (disk !== source) {
      console.error('registry-index.js está desatualizado (ou ausente). Rode: node scripts/build-help-index.mjs');
      process.exitCode = 1;
    } else {
      console.log('registry-index.js está atualizado.');
    }
    return;
  }
  writeFileSync(INDEX_PATH, source, 'utf8');
  console.log(`registry-index.js gravado: ${nameCount} nomes, ${aliases} aliases, ${(Buffer.byteLength(source) / 1024).toFixed(1)} KB.`);
}

if (import.meta.url === pathToFileURL(process.argv[1]).href) main();
