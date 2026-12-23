import assert from 'node:assert/strict';
import { test } from 'node:test';
import { bibtexNames, bibtexText, parseBibtex } from '../assets/js/bibtex.js';

test('BibTeX: chaves, aspas, macros, concatenação e parênteses', () => {
  const { entries, problems } = parseBibtex(`texto solto
@string{rev = "Revista"}
@comment{ @article{x, title={não}} }
@Article{chave:1, Title = {Um {CAPS} e "aspas"}, journal = rev # " de Teste", year = 2020, month = jan,}
@book(b2, title = "Dois {"} três", year = {1999})`);
  assert.deepEqual(problems, []);
  assert.deepEqual(entries, [
    { type: 'article', key: 'chave:1', fields: { title: 'Um {CAPS} e "aspas"', journal: 'Revista de Teste', year: '2020', month: 'jan' } },
    { type: 'book', key: 'b2', fields: { title: 'Dois {"} três', year: '1999' } },
  ]);
});

test('BibTeX: uma entrada com erro não impede as outras', () => {
  const { entries, problems } = parseBibtex('@article{a, title = {A}, year = {2000\n@article{b, title = {B} year = 2001}\n@misc{c, title = {C');
  assert.deepEqual(entries.map(({ key, fields }) => [key, fields.title]), [['a', 'A'], ['b', 'B']]);
  assert.equal(entries[1].fields.year, '2001');
  assert.deepEqual(problems, ['a', 'c']);
  for (const source of ['', '@', '@article', '@article{', '@article{,}', '@a{b,c}', '@{x}', '}{@@{{', '@x{y, __proto__ = {1}}', '@string{a']) parseBibtex(source);
  assert.equal({}.y, undefined);
});

test('BibTeX: acentos e comandos do TeX viram texto', () => {
  assert.equal(bibtexText(String.raw`Pot{\^e}ncia, a{\c c}{\~a}o, \'{\i}ndice, {\"u}ber, \v{S}, {\o}, A \& B, 10\%, 1--2, \emph{x} e \{y\}`), 'Potência, ação, índice, über, Š, ø, A & B, 10%, 1–2, x e {y}');
  assert.equal(bibtexText('<img src=x onerror=alert(1)>'), '<img src=x onerror=alert(1)>', 'HTML continua texto');
});

test('BibTeX: nomes de autores', () => {
  assert.deepEqual(bibtexNames('Silva, Ana Maria and João de Souza and {Grupo de Teste and Outros} and Costa, Jr, Rui and others'), [
    { given: 'Ana Maria', family: 'Silva' }, { given: 'João', family: 'de Souza' }, { name: 'Grupo de Teste and Outros' }, { given: 'Rui', family: 'Costa Jr' }, { others: true },
  ]);
});
