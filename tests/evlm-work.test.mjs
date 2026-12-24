// Who made a model, its version, license and paper (assets/js/evlm/work.js): the lines of the text, the .evlib, the window and the Cite button.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createEvlmDocument } from '../assets/js/evlm/edit.js';
import { applyDiagram } from '../assets/js/evlm/fastsim-sync.js';
import { printEvlmModel } from '../assets/js/evlm/fastsim-print.js';
import { classifyChange } from '../assets/js/evlm/compile-fastsim.js';
import { validateEvlm } from '../assets/js/evlm/validate.js';
import { doiOf, orcidOf, personFromLine, personLine, workLines } from '../assets/js/evlm/work.js';
import { componentInfo, parseLibrary, printLibrary, withDetails } from '../assets/js/component-library/format.js';
import { workCitations } from '../assets/js/citation.js';
import { workFromFields } from '../assets/js/ui/work-dialog.js';

const BODY = "  netlist\n    G = ground(p=gnd)\n    V1 = vdc(p=a, n=gnd, V=10)\n    R1 = resistor(p=a, n=gnd, R=10)   % carga\n  end\nend\n";
const LINES = "  authors = [person('Ana Souza', institution='UFSM', orcid='0000-0002-1825-0097'), 'João D''Ávila']\n  version = '1.2.0'\n  license = 'CC-BY-4.0'\n  publication = paper(title='Um título', year=2027, venue='Revista', doi='10.1234/abc', repository='https://github.com/ana/repo')\n";
const TEXT = `evlm 1\nmodel m\n${LINES}${BODY}`, PLAIN = `evlm 1\nmodel m\n${BODY}`;
const WORK = { authors: [{ name: 'Ana Souza', institution: 'UFSM', orcid: '0000-0002-1825-0097' }, "João D'Ávila"], version: '1.2.0', license: 'CC-BY-4.0',
  publication: { title: 'Um título', year: '2027', venue: 'Revista', doi: '10.1234/abc', repository: 'https://github.com/ana/repo' } };
const kinds = (text) => validateEvlm(text).issues.filter((p) => p.severity === 'error').map((p) => [p.code, p.line]);

test('the lines are read, written back the same, and change nothing of what runs', () => {
  const doc = createEvlmDocument(TEXT), plain = createEvlmDocument(PLAIN);
  assert.deepEqual(doc.view.model.work, WORK); assert.equal(doc.view.model.version, 1, 'the version of the format is another thing');
  const out = printEvlmModel(doc.view.model).text, flat = (t) => t.replace(/,\s*\)/g, ')').replace(/\(\s+/g, '(').replace(/\s+/g, ' ');
  for (const l of LINES.trim().split('\n')) assert.ok(flat(out).includes(l.trim()), l);
  assert.deepEqual(createEvlmDocument(out).view.model.work, WORK);
  assert.equal(plain.view.model.work, undefined); assert.ok(!/authors|publication/.test(printEvlmModel(plain.view.model).text));
  assert.equal(classifyChange(plain.view.ir, doc.view.ir).kind, 'graphic');
});

test('edited in the page: only those lines of the text change, and an empty one leaves', () => {
  const doc = createEvlmDocument(PLAIN), put = (work) => { const m = structuredClone(doc.view.model); if (work) m.work = work; else delete m.work; applyDiagram(doc, m, doc.view.viewRevision); };
  put(WORK); assert.deepEqual(doc.view.model.work, WORK); assert.match(doc.text, /% carga/); assert.deepEqual(doc.view.problems.validation, []);
  put({ ...WORK, version: '1.3.0', license: undefined }); assert.match(doc.text, /version = '1\.3\.0'/); assert.ok(!doc.text.includes('license'));
  put(null); assert.equal(doc.view.model.work, undefined); assert.ok(!/authors|version|publication/.test(doc.text)); assert.match(doc.text, /% carga/);
});

test('a line of another form is refused where it is, in every model of the file', () => {
  const at = (line) => kinds(`evlm 1\nmodel m\n${line}\n${BODY}`);
  for (const ok of ["authors = ['A']", 'authors = []', "publication = paper(doi='10.1/x', year='2027')"]) assert.deepEqual(at(ok), [], ok);
  for (const bad of ["authors = 'A'", 'authors = [person(1)]', 'authors = [Ana]', 'version = 1.0', 'license = MIT', "publication = 'x'", "publication = paper('x')", "publication = paper(title=x)", "authors = [person('A', orcid=1)]"]) assert.deepEqual(at(bad), [['E102', 3]], bad);
  for (const arg of ["publication = paper(titulo='x')", "authors = [person('A', email='a@b.c')]"]) assert.deepEqual(at(arg), [['E104', 3]], arg);
  assert.deepEqual(kinds(`evlm 1\nmodel m\nmodel s\nauthors = 1\nend\n${BODY}`), [['E102', 4]]);
});

test('ORCID, DOI and one person per line', () => {
  assert.deepEqual(['0000-0002-1825-0097', 'https://orcid.org/0000-0002-1694-233X', '0000000218250097', '0000-0002-1825-0098', 'x'].map(orcidOf), ['0000-0002-1825-0097', '0000-0002-1694-233X', '0000-0002-1825-0097', '', '']);
  assert.deepEqual(['10.1234/abc', 'https://doi.org/10.1234/abc', 'doi: 10.1234/abc', 'abc', '10.1234/a b'].map(doiOf), ['10.1234/abc', '10.1234/abc', '10.1234/abc', '', '']);
  for (const p of WORK.authors) assert.deepEqual(personFromLine(personLine(p)), p);
  assert.deepEqual(personFromLine(' Ana ; 0000-0002-1825-0097; UFSM '), WORK.authors[0].name && { name: 'Ana', institution: 'UFSM', orcid: '0000-0002-1825-0097' });
  assert.equal(personFromLine(' ; '), null); assert.equal(workLines({ authors: [''], publication: {} }).publication, '');
});

test('the window: what is typed is what is written, and a wrong form says which field', () => {
  const v = { title: ' T ', authors: 'Ana Souza; UFSM; 0000-0002-1825-0097\n\nJoão D\'Ávila', version: '1.2.0', license: 'CC-BY-4.0', paperTitle: 'Um título', year: '2027', venue: 'Revista', doi: 'https://doi.org/10.1234/abc', url: '', repository: 'https://github.com/ana/repo' };
  assert.deepEqual(workFromFields(v), { ok: true, title: 'T', work: WORK });
  const empty = Object.fromEntries(Object.keys(v).map((k) => [k, ' '])); assert.deepEqual(workFromFields(empty), { ok: true, title: '', work: null });
  for (const [field, value] of [['authors', 'Ana; 0000-0002-1825-0098'], ['year', '27'], ['doi', 'abc'], ['url', 'exemplo.com'], ['repository', 'javascript:alert(1)']]) assert.equal(workFromFields({ ...v, [field]: value }).field, field);
});

test('a library accepts person(...) beside plain names, and keeps both', () => {
  const lib = (a) => `evlib 1\nlibrary l\n  id = 'a.b'\n  version = '1.0.0'\n  authors = ${a}\n\n  model c\n    authors = ['Ana']\n    tested = eevl(version='1.0.0')\n    \`\`\`spice\n    R1 a b 1\n    \`\`\`\n  end\nend\n`;
  const { library } = parseLibrary(lib("[person('Ana Souza', institution='UFSM', orcid='0000-0002-1825-0097'), 'João D''Ávila']"));
  assert.deepEqual(library.authors, WORK.authors); assert.deepEqual(parseLibrary(printLibrary(library)).library, library);
  assert.equal(withDetails(library, { authors: library.authors.map(personLine) }), library, 'saved without a change: the same library');
  assert.deepEqual(componentInfo(library.components[0].text).simulators, ['spice'], 'who made it is not a model for FastSim');
  assert.equal(parseLibrary(lib('[1]')).errors[0].key, 'metaList');
});

test('Cite: the paper as its author wrote it, the model with its address, and no DOI twice', () => {
  const now = new Date(2027, 2, 5), names = ['Ana Maria Souza', 'João Silva'], work = { authors: names, version: '1.2.0', publication: { authors: 'Ana Maria Souza; João Silva', title: 'PLL & filtro', year: '2027', venue: 'Revista', doi: '10.1234/abc' } };
  const r = workCitations({ title: 'Modelo', work, references: ['Outro. 2001.', 'SOUZA. PLL. v. 7. DOI: 10.1234/ABC.'], date: '2026-12-23', url: 'https://x.org/m' }, now);
  assert.equal(r.paper.text, 'SOUZA. PLL. v. 7. DOI: 10.1234/ABC.'); assert.deepEqual(r.references, ['Outro. 2001.']);
  assert.equal(r.paper.abnt, 'SOUZA, Ana Maria; SILVA, João. PLL & filtro. Revista, 2027. DOI: 10.1234/abc. Disponível em: https://doi.org/10.1234/abc. Acesso em: 5 mar. 2027.');
  assert.equal(r.paper.apa, 'Souza, A. M., & Silva, J. (2027). PLL & filtro. Revista. https://doi.org/10.1234/abc');
  assert.match(r.paper.bibtex, /^@article\{souza2027,\n {2}author = \{Souza, Ana Maria and Silva, João\},\n {2}title = \{PLL \\& filtro\},\n {2}journal = \{Revista\},\n {2}year = \{2027\},\n {2}doi = \{10\.1234\/abc\},\n {2}url = \{https:\/\/doi\.org\/10\.1234\/abc\}\n\}$/);
  assert.equal(r.model.abnt, 'SOUZA, Ana Maria; SILVA, João. Modelo. Versão 1.2.0. Modelo de simulação para o EEVL, 2026. Disponível em: https://x.org/m. Acesso em: 5 mar. 2027.');
  assert.equal(r.model.apa, 'Souza, A. M., & Silva, J. (2026). Modelo (Version 1.2.0) [Simulation model for EEVL]. https://x.org/m');
  const none = workCitations({ title: 'M', work: null, references: ['A'] }, now); assert.deepEqual(none, { paper: null, model: null, references: ['A'] });
  const bare = workCitations({ title: 'M', work: { publication: { title: 'Só o título.' } } }, now); assert.equal(bare.paper.abnt, 'Só o título.'); assert.equal(bare.model, null);
});

test('who made the model is not taken for who wrote the paper', () => {
  const now = new Date(2027, 2, 5), publication = { title: 'PLL', year: '2027', venue: 'Revista', volume: '7', number: '2', pages: '547-562', doi: '10.1234/abc' }, of = (p) => workCitations({ title: 'Reprodução', work: { authors: ['Bia Lima'], publication: p } }, now);
  const other = of({ authors: 'Ana Souza; João Silva', ...publication }), unknown = of(publication);
  assert.match(other.paper.abnt, /^SOUZA, Ana; SILVA, João\. PLL\. Revista, v\. 7, n\. 2, p\. 547-562, 2027\. DOI/); assert.match(other.paper.apa, /^Souza, A\., & Silva, J\. \(2027\)\. PLL\. Revista, 7\(2\), 547-562\. https/);
  assert.match(other.paper.bibtex, /^@article\{souza2027,\n {2}author = \{Souza, Ana and Silva, João\}/); assert.match(other.paper.bibtex, /volume = \{7\},\n {2}number = \{2\},\n {2}pages = \{547--562\}/);
  assert.match(unknown.paper.abnt, /^PLL\. Revista/); assert.match(unknown.paper.apa, /^PLL\. \(2027\)\. Revista/); assert.doesNotMatch(unknown.paper.bibtex, /author =/);
  for (const c of [other, unknown]) { assert.doesNotMatch(JSON.stringify(c.paper), /Lima/i); assert.match(c.model.abnt, /^LIMA, Bia\./); assert.match(c.model.bibtex, /author = \{Lima, Bia\}/); }
});

test('the example of the paper names its five authors and the paper once', () => {
  const m = createEvlmDocument(readFileSync(new URL('../experiments/fast-sim/examples/pv-boost-mrac.evlm', import.meta.url), 'utf8')).view.model;
  assert.equal(m.work.authors.length, 5); const c = workCitations({ title: 'x', work: { ...m.work, authors: m.work.authors.map((a) => a.name) }, references: m.references });
  assert.equal(c.paper.text, m.references[0]); assert.match(c.paper.bibtex, /author = \{Lima, Andrei C\. and .*Michels, Leandro\}[\s\S]*volume = \{7\}[\s\S]*pages = \{547--562\}/); assert.deepEqual(c.references, []);
});
