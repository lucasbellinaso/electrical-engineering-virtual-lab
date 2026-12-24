// What a script says of itself in its first comments (assets/js/script-header.js), and its citation.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readHeader, writeHeader } from '../assets/js/script-header.js';
import { workCitations } from '../assets/js/citation.js';
import { compileScript } from '../assets/js/script/exec/function-module.js';

const HEAD = `% @title Comparação entre dois controladores
% @author Ana Souza; institution=UFSM, Santa Maria; orcid=0000-0002-1825-0097
% @author João Silva
% @version 1.2.0
% @license CC-BY-4.0
% @publication title=A; b e c; year=2027; venue=Revista; doi=10.1234/abc; url=https://x.org/?a=1;b=2
% @reference SOUZA, A. Outro. 2020. DOI: 10.1234/x.
% @tested eevl=1.0.0; date=2026-12-23
% @file dados/a b.csv sha256=${'a'.repeat(64)}
% @file f.m
`, CODE = "% uma nota\nrng(1);\nx = 1; % @title não é\n% @author Ninguém\n";
const DATA = { title: 'Comparação entre dois controladores', work: { version: '1.2.0', license: 'CC-BY-4.0', publication: { title: 'A; b e c', year: '2027', venue: 'Revista', doi: '10.1234/abc', url: 'https://x.org/?a=1;b=2' },
  authors: [{ name: 'Ana Souza', institution: 'UFSM, Santa Maria', orcid: '0000-0002-1825-0097' }, 'João Silva'] } };

test('the authors of the paper keep their `;`, and the volume and pages come along', () => {
  const p = readHeader('% @publication authors=Ana Souza; João Silva; title=A; year=2027; volume=7; pages=1-9\n').work.publication; assert.deepEqual(p, { authors: 'Ana Souza; João Silva', title: 'A', year: '2027', volume: '7', pages: '1-9' });
  assert.deepEqual(readHeader(writeHeader('x = 1;', { title: '', work: { publication: p } })).work.publication, p);
});

test('read: only the comments before the code, and a ; inside a value stays', () => {
  assert.deepEqual(readHeader(HEAD + CODE), { ...DATA, references: ['SOUZA, A. Outro. 2020. DOI: 10.1234/x.'], tested: { version: '1.0.0', date: '2026-12-23' }, files: [{ path: 'dados/a b.csv', sha256: 'a'.repeat(64) }, { path: 'f.m', sha256: '' }] });
  assert.deepEqual(readHeader(HEAD.replace(/\n/g, '\r\n') + CODE), readHeader(HEAD + CODE)); assert.deepEqual(readHeader('\uFEFF\n  %% @title T\n%@author A\nx=1;').title, 'T');
  const none = { title: '', work: null, references: [], tested: null, files: [] };
  for (const t of ['', 'x = 1;\n% @title T', '%{\n@title T\n%}\n% @title T', '% @title', '% @author ; orcid=1', '% @outro x', '% @publication nada']) assert.deepEqual(readHeader(t), none, JSON.stringify(t));
});

test('write: what was written is read the same, only those lines change, and the code still runs the same', () => {
  for (const start of [CODE, 'x = 1;\n', '', HEAD + CODE, '% nota\n\n% @reference R\nx = 1;']) {
    const out = writeHeader(start, DATA), back = readHeader(out); assert.deepEqual([back.title, back.work], [DATA.title, DATA.work], start); assert.equal(writeHeader(out, DATA), out, 'twice is the same');
    assert.deepEqual(back.references, readHeader(start).references);
  }
  assert.equal(writeHeader('x = 1;\n', { title: 'T', work: null }), '% @title T\n\nx = 1;\n'); assert.equal(writeHeader('% @title T\n% nota\nx = 1;\n', { title: '', work: null }), '% nota\nx = 1;\n');
  assert.equal(writeHeader(`% nota\r\n% @version 1\r\nx = 1;\r\n`, { title: '', work: { version: '2' } }), '% nota\r\n% @version 2\r\nx = 1;\r\n');
  assert.ok(writeHeader(CODE, { title: 'a\nx = 2;', work: null }).startsWith('% @title a x = 2;\n'), 'a value never leaves its comment');
  assert.equal(compileScript(writeHeader(CODE, DATA), { name: 't' }).ok, true);
});

test('its citation says script, not model', () => {
  const c = workCitations({ kind: 'script', title: 'T', work: { authors: ['Ana Souza'] }, date: '2026-12-23' }, new Date(2027, 0, 2)).model;
  assert.equal(c.abnt, 'SOUZA, Ana. T. Script para o EEVL Scripts, 2026.'); assert.match(c.apa, /\[EEVL Scripts code\]/); assert.match(c.bibtex, /note = \{EEVL Scripts code\}/);
});
