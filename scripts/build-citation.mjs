// Gera CITATION.md a partir de data/simulators.json, data/people.json e data/citation.json (não editar à mão).
// Uso: node scripts/build-citation.mjs [--check]   (--check falha se o arquivo estiver desatualizado)
import { readFile, writeFile } from 'node:fs/promises';
import { buildCitation, findCitationEntry } from '../assets/js/citation.js';
import { parsePeople, displayName } from '../assets/js/contributors.js';

const root = new URL('../', import.meta.url);
const read = async (p) => JSON.parse(await readFile(new URL(p, root), 'utf8'));
const [catalog, citation, peopleData] = await Promise.all([read('data/simulators.json'), read('data/citation.json'), read('data/people.json')]);
const people = parsePeople(peopleData);
const ptTitle = (t) => (typeof t === 'string' ? t : t?.['pt-BR'] || t?.en || '');
const fixed = new Date('2026-01-01T12:00:00');   // data fixa: o arquivo não muda a cada geração
const names = (list) => list.map((n) => displayName(n, people, (k) => (k === 'titleProfDr' ? 'Prof. Dr.' : k))).join(', ');
const p = citation.platform;

let md = `# Como citar o EEVL e seus aplicativos

<!-- Gerado por scripts/build-citation.mjs a partir de data/simulators.json, data/people.json e data/citation.json. Não edite à mão. -->

Cada aplicativo do EEVL também tem um botão **Citar** na barra superior, com a citação em ABNT, APA e BibTeX.

## Regra

- **Plataforma:** o EEVL (${p.title}) tem um registro de software próprio${p.doi ? ` (DOI ${p.doi})` : ' (DOI ainda não registrado)'}. O arquivo [CITATION.cff](CITATION.cff) descreve esse registro para o GitHub e o Zenodo.
- **Aplicativos maiores e autônomos** (lista abaixo) têm registro e DOI próprios. Cite o aplicativo, com os autores dele.
- **Demais aplicativos** são citados como parte da plataforma, com a autoria do aplicativo e o DOI do EEVL. **Se você usou só um aplicativo, cite os autores dele** (tabela abaixo), não apenas a plataforma.
- Componentes internos e bibliotecas (núcleo numérico, solvers, widgets) não têm DOI individual; cite a plataforma.
- Enquanto um DOI não estiver registrado, a citação usa o link do aplicativo.

## Aplicativos com registro próprio

| Aplicativo | Autoria | DOI |
|---|---|---|
`;
const ownRows = [];
for (const [id, u] of Object.entries(citation.units)) {
  const app = catalog.find((s) => s.id === id);
  const title = app ? ptTitle(app.title) : ptTitle(u.title);
  const authors = app ? app.authors : u.authors;
  ownRows.push(`| ${title} | ${names(authors)} | ${u.doi ? `[${u.doi}](https://doi.org/${u.doi})` : 'a registrar'} |`);
}
md += ownRows.join('\n') + '\n\n## Demais aplicativos (parte da plataforma)\n\n| Aplicativo | Autoria |\n|---|---|\n';
md += catalog.filter((s) => s.status === 'available' && !citation.units[s.id])
  .map((s) => `| ${ptTitle(s.title)} | ${names(s.authors || [])} |`).join('\n') + '\n';
const ex = catalog.find((s) => s.id === 'mrac-design') && findCitationEntry(catalog.find((s) => s.id === 'mrac-design').path, catalog, citation, ptTitle);
const ex2 = catalog.find((s) => s.status === 'available' && !citation.units[s.id]);
const ex2e = ex2 && findCitationEntry(ex2.path, catalog, citation, ptTitle);
md += `\n## Exemplos (ABNT)\n\nAplicativo com registro próprio:\n\n> ${ex ? buildCitation({ ...ex }, citation, fixed).abnt.replace(/ Acesso em: .*$/, ' Acesso em: dia mês ano.') : ''}\n\nAplicativo da plataforma:\n\n> ${ex2e ? buildCitation(ex2e, citation, fixed).abnt.replace(/ Acesso em: .*$/, ' Acesso em: dia mês ano.') : ''}\n`;
md += `\n## Pessoas\n\nNomes, títulos e instituições vêm de \`data/people.json\`. Em citações, os títulos acadêmicos não aparecem.\n`;

const out = new URL('CITATION.md', root);
if (process.argv.includes('--check')) {
  const cur = await readFile(out, 'utf8').catch(() => '');
  if (cur !== md) { console.error('CITATION.md desatualizado: rode node scripts/build-citation.mjs'); process.exit(1); }
  console.log('CITATION.md em dia.');
} else { await writeFile(out, md); console.log('CITATION.md gerado.'); }
