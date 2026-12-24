// The page of papers to simulate: data/papers.json against the models, the search and the filters (docs/ARTIGOS.md).
import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {buildPapers, modelPart, papersJson} from '../scripts/build-papers.mjs';
import {doiUrl, filterPapers, modelPath, venueLine} from '../assets/js/papers-core.js';
import {EXAMPLES} from '../experiments/fast-sim/examples.js';

const text = (path) => readFileSync(new URL(`../${path}`, import.meta.url), 'utf8'), read = (path) => JSON.parse(text(path));
const {papers} = read('data/papers.json'), categories = read('data/categories.json'), LANGS = ['en', 'es', 'pt-BR'];

test('what comes from the models is up to date', () => assert.equal(text('data/papers.json'), papersJson(buildPapers()), 'run node scripts/build-papers.mjs'));

test('each paper is complete, in the three languages, and its model is a reference example that opens protected', () => {
  const topics = new Set(categories.map((c) => c.id)), references = read('data/reference-examples.json').examples;
  assert.equal(new Set(papers.map((p) => p.id)).size, papers.length);
  for (const p of papers) {
    assert.ok(EXAMPLES.some((e) => e.id === p.example), `${p.id}: example`); assert.ok(references[p.example], `${p.id}: reference`);
    assert.ok(p.topics.length && p.topics.every((id) => topics.has(id)), `${p.id}: topics`);
    assert.ok(['open', 'closed'].includes(p.access) && ['full', 'partial'].includes(p.reproduces), p.id); assert.match(p.added, /^\d{4}-\d\d-\d\d$/); assert.match(p.model.doi, /^10\.\d{4,9}\/\S+$/);
    for (const field of ['summary', 'keywords', ...(p.reproduces === 'partial' || p.differences ? ['differences'] : [])]) { assert.deepEqual(Object.keys(p[field]).sort(), LANGS, `${p.id}: ${field}`); assert.ok(Object.values(p[field]).every((v) => v.length)); }
  }
});

test('a model without the publication or without a scenario of a figure is refused, saying what is missing', () => {
  const body = '  netlist\n    G = ground(p=gnd)\n    V1 = vdc(p=a, n=gnd, V=10)\n    R1 = resistor(p=a, n=gnd, R=10)\n  end\n  simulation = transient(tStop=1e-3, dt=1e-5)\nend\n';
  assert.throws(() => modelPart(`evlm 1\nmodel m\n${body}`, 'm'), /m: missing publication: title, publication: year.*doi, publication: authors, scenario with shows/);
  const work = "  publication = paper(authors='Ana Souza; Bia Lima', title='PLL', year=2027, venue='Revista', doi='10.1234/abc')\n", scenario = "  scenarios\n    a = scenario(tStop=2e-3, shows=['Fig. 10', 'Fig. 2'])\n    b = scenario(tStop=1e-3, shows=['Fig. 2'])\n  end\n";
  const m = modelPart(`evlm 1\nmodel m\n${work}${scenario}${body}`);
  assert.deepEqual([m.authors, m.shows, m.year], [['Ana Souza', 'Bia Lima'], ['Fig. 2', 'Fig. 10'], '2027']); assert.match(m.citation, /SOUZA, Ana; LIMA, Bia\. PLL/);
});

const paper = (id, more, model) => ({id, example: id, topics: ['control-systems'], access: 'open', added: '2026-01-01', keywords: {}, summary: {}, ...more, model: {title: id, authors: ['Ana Conceição'], venue: 'Revista', year: '2020', doi: '10.1/x', shows: ['Fig. 1'], ...model}});
const list = [paper('b', {}, {year: '2024'}), paper('a', {access: 'closed', added: '2026-02-01', keywords: {'pt-BR': ['inversor'], en: ['inverter']}}, {doi: '10.2/yy'}), paper('c', {topics: ['power-systems']}, {year: '2022'})];
const ids = (options) => filterPapers(list, {categories, ...options}).map((p) => p.id).join('');

test('the search finds title, author, DOI and subject, without accents, in any language and order', () => {
  assert.equal(ids({query: 'CONCEICAO ana', sort: 'title'}), 'abc'); assert.equal(ids({query: 'inverter'}), 'a'); assert.equal(ids({query: 'inversor revista'}), 'a');
  assert.equal(ids({query: 'https://doi.org/10.2/yy'}), 'a'); assert.equal(ids({query: 'Sistemas Elétricos de Potência'}), 'c'); assert.equal(ids({query: 'inverter 2024'}), ''); assert.equal(ids({query: '  '}), 'abc');
});
test('the filters add up and the list is ordered', () => {
  assert.equal(ids({topic: 'power-systems'}), 'c'); assert.equal(ids({openOnly: true, sort: 'year'}), 'bc'); assert.equal(ids({topic: 'control-systems', openOnly: true}), 'b'); assert.equal(ids({sort: 'year'}), 'bca');
  assert.deepEqual(list.map((p) => p.id), ['b', 'a', 'c'], 'the list itself is not changed');
});
test('links and the line of the journal', () => {
  assert.equal(doiUrl('10.1109/OJIA.2026.3687471'), 'https://doi.org/10.1109/OJIA.2026.3687471'); assert.equal(doiUrl('10.1/a#b?c/d<1>'), 'https://doi.org/10.1/a%23b%3Fc/d%3C1%3E'); assert.equal(modelPath({example: 'pv-boost-mrac'}), 'experiments/fast-sim/index.html?example=pv-boost-mrac');
  assert.equal(venueLine({venue: 'Revista', volume: '7', pages: '1-2', year: '2026'}), 'Revista, vol. 7, pp. 1-2, 2026'); assert.equal(venueLine({venue: 'Revista', year: '2026'}), 'Revista, 2026');
});
