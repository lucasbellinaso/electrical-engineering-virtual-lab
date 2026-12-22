// Citação: formatos ABNT/APA/BibTeX (assets/js/citation.js), dados (data/citation.json) e CITATION.md em dia.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { execFileSync } from 'node:child_process';
import { buildCitation, findCitationEntry, splitName, citedWorks } from '../assets/js/citation.js';
import { parsePeople } from '../assets/js/contributors.js';

const read = async (p) => JSON.parse(await readFile(new URL(`../${p}`, import.meta.url), 'utf8'));
const catalog = await read('data/simulators.json'), citation = await read('data/citation.json');
const people = parsePeople(await read('data/people.json')).map((p) => p.name);
const pt = (t) => (typeof t === 'string' ? t : t['pt-BR']);
const day = new Date(2026, 11, 19, 12);

test('nomes: último termo é o sobrenome', () => {
  assert.deepEqual(splitName('Lucas Vizzotto Bellinaso'), { given: 'Lucas Vizzotto', family: 'Bellinaso' });
  assert.deepEqual(splitName('Platão'), { given: '', family: 'Platão' });
});

test('aplicativo com registro próprio: sem "In:", DOI quando houver', () => {
  const e = findCitationEntry('simulators/control-systems/mrac-design/index.html', catalog, citation, pt);
  const c = buildCitation(e, citation, day);
  assert.equal(c.own, true);
  assert.match(c.abnt, /^TAMBARA, Rodrigo Varella\. MRAC Design.*\. \[S\. l\.\]: EEVL, \d{4}\. Disponível em: https:\/\/.*mrac-design\/index\.html\. Acesso em: 19 dez\. 2026\.$/);
  assert.doesNotMatch(c.abnt, /In: /);
  assert.match(c.apa, /^Tambara, R\. V\. \(\d{4}\)\. MRAC Design.* \[Computer software\]\. EEVL\. https:/);
  assert.match(c.bibtex, /^@software\{tambara\d{4}mracdesign,\n {2}author = \{Tambara, Rodrigo Varella\},/);
  const withDoi = buildCitation(e, { ...citation, units: { ...citation.units, 'mrac-design': { doi: '10.5281/zenodo.123' } } }, day);
  assert.match(withDoi.abnt, /DOI: 10\.5281\/zenodo\.123\./);
  assert.match(withDoi.apa, /https:\/\/doi\.org\/10\.5281\/zenodo\.123$/);
  assert.match(withDoi.bibtex, /doi = \{10\.5281\/zenodo\.123\}/);
});

test('aplicativo da plataforma: "In: EEVL", DOI geral, várias pessoas e versões internas omitidas', () => {
  const app = catalog.find((s) => s.status === 'available' && !citation.units[s.id] && /^original-/.test(s.version));
  const e = findCitationEntry(app.path, catalog, citation, pt);
  assert.equal(e.version, undefined);
  const c = buildCitation({ ...e, authors: ['Ana Maria Souza', 'João Silva', 'Carla Dias'] }, { ...citation, platform: { ...citation.platform, doi: '10.5281/zenodo.9' } }, day);
  assert.match(c.abnt, /^SOUZA, Ana Maria; SILVA, João; DIAS, Carla\. .* In: EEVL – Electrical Engineering Virtual Lab\./);
  assert.match(c.apa, /^Souza, A\. M\., Silva, J\., & Dias, C\. \(/);
  assert.match(c.bibtex, /author = \{Souza, Ana Maria and Silva, João and Dias, Carla\}/);
  assert.match(c.bibtex, /note = \{Part of EEVL/);
  assert.match(c.abnt, /DOI: 10\.5281\/zenodo\.9\./);
});

test('dados: unidades existem, autores cadastrados, CITATION.cff e CITATION.md em dia', async () => {
  for (const [id, u] of Object.entries(citation.units)) {
    const app = catalog.find((s) => s.id === id);
    assert.ok(app || (u.path && u.title && u.authors?.length), `unidade ${id} sem aplicativo no catálogo nem dados próprios`);
    for (const n of app ? app.authors : u.authors) assert.ok(people.includes(n), `${n} (${id}) fora de data/people.json`);
  }
  for (const n of citation.platform.authors) assert.ok(people.includes(n), n);
  const cff = await readFile(new URL('../CITATION.cff', import.meta.url), 'utf8');
  assert.match(cff, /^cff-version: 1\.2\.0$/m);
  assert.match(cff, /^title: "EEVL – Electrical Engineering Virtual Lab"$/m);
  execFileSync(process.execPath, [new URL('../scripts/build-citation.mjs', import.meta.url).pathname, '--check']);
});

test('trabalhos dos componentes: DOI lido da citação, sem repetir, BibTeX como nota; sem trabalhos, lista vazia', () => {
  assert.deepEqual(citedWorks([{ component: 'a', references: [] }, { component: 'b' }]), []);
  const w = citedWorks([
    { component: 'pll_k', references: ['SILVA, J. PLL & filtro. 2020. DOI: 10.1234/EX.(1).2.'] },
    { component: 'pll_k', references: ['SILVA, J. PLL & filtro. 2020. DOI: 10.1234/EX.(1).2.'] },
    { component: 'pll_2', references: ['Silva, J. (2020). PLL. https://doi.org/10.1234/ex.(1).2', 'LIMA, A. Tese sem DOI. 2019.'] },
  ]);
  assert.deepEqual(w.map((x) => [x.doi, x.components]), [['10.1234/EX.(1).2', ['pll_k', 'pll_2']], ['', ['pll_2']]]);
  // o DOI pode terminar em parêntese; a pontuação da frase e o parêntese aberto antes dele não fazem parte
  for (const [text, doi] of [['DOI: 10.1234/EX.(1).', '10.1234/EX.(1)'], ['(DOI: 10.1234/EX.(1)).', '10.1234/EX.(1)'], ['(10.1234/abc)', '10.1234/abc'], ['10.1016/0370-2693(94)90001-9;', '10.1016/0370-2693(94)90001-9'],
    ['[10.1002/(SICI)1097-0258(1998)17:8<857::AID>3.0.CO;2-E]', '10.1002/(SICI)1097-0258(1998)17:8<857::AID>3.0.CO;2-E'], ['https://doi.org/10.1234/a[1],', '10.1234/a[1]'], ['<https://doi.org/10.1234/x>.', '10.1234/x'], ['sem doi 10.12/x', '']]) {
    const [x] = citedWorks([{ component: 'c', references: [text] }]);
    assert.equal(x.doi, doi, text); assert.equal(x.bibtex.includes(`doi = {${doi}}`), !!doi, text);
  }
  const one = citedWorks([{ component: 'a', references: ['SILVA. DOI: 10.1234/EX.(1).'] }, { component: 'b', references: ['Silva (https://doi.org/10.1234/EX.(1))'] }]);
  assert.deepEqual(one.map((x) => [x.doi, x.components]), [['10.1234/EX.(1)', ['a', 'b']]]); assert.match(one[0].bibtex, /\n  doi = \{10\.1234\/EX\.\(1\)\},\n  url = \{https:\/\/doi\.org\/10\.1234\/EX\.\(1\)\}/);
  assert.match(w[0].bibtex, /^@misc\{eevlcomponent1,\n  note = \{SILVA, J\. PLL \\& filtro.*\},\n  doi = \{10\.1234\/EX\.\(1\)\.2\}/);
  assert.doesNotMatch(w[1].bibtex, /doi/);
});

test('README: o pedido de citação traz o DOI e o endereço da plataforma', async () => {
  const text = await readFile(new URL('../README.md', import.meta.url), 'utf8'), section = text.split('## Como citar')[1].split('\n### ')[0];
  assert.match(section, /pedido, e não uma condição da licença MIT/);
  assert.ok(section.includes(`DOI: ${citation.platform.doi}. Disponível em: ${citation.platform.siteUrl}. Acesso em:`));
  assert.ok(section.includes(`doi    = {${citation.platform.doi}}`));
});
