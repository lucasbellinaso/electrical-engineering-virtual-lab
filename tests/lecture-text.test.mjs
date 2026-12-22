import assert from 'node:assert/strict';
import { test } from 'node:test';
import { serializeLecture, validateLecture } from '../assets/js/lecture/document.js';
import { blankLecture } from '../assets/js/lecture/editor-state.js';
import { lectureEquations } from '../assets/js/lecture/math.js';
import { buildLecturePage } from '../assets/js/lecture/page.js';
import {
  convertLectureText, inlineToMarkdown, lectureTextFields, markdownToInline, setLectureTextField,
} from '../assets/js/lecture/text.js';

const node = (tag, children, attrs = {}) => ({ tag, attrs, children });
const math = (latex, mode = 'inline') => node('code', [latex], { 'data-math': mode });
const lesson = content => {
  const data = blankLecture('pt-BR', 'Aula', 'Início');
  data.slides[0].objects.push({ id: 'texto', content });
  return data;
};

test('Lecture L4: marcas de texto com ida e volta', () => {
  for (const [source, children] of [
    ['**a** e *b*', [node('strong', ['a']), ' e ', node('em', ['b'])]],
    ['*a **b** c*', [node('em', ['a ', node('strong', ['b']), ' c'])]],
    ['H~2~O, x^2^', ['H', node('sub', ['2']), 'O, x', node('sup', ['2'])]],
    ['use `a * b * c`', ['use ', node('code', ['a * b * c'])]],
    ['$\\tau = RC$\n$$\\frac{a}{b}$$', [math('\\tau = RC'), node('br', []), math('\\frac{a}{b}', 'display')]],
    ['**ganho $2*3*4$**', [node('strong', ['ganho ', math('2*3*4')])]],
    ['[guia *NFS*](https://a.example/b_(c))', [node('a', ['guia ', node('em', ['NFS'])], { href: 'https://a.example/b_(c)' })]],
    ['[medição](#medicao)', [node('a', ['medição'], { href: '#medicao' })]],
  ]) {
    assert.deepEqual(markdownToInline(source), children, source);
    assert.equal(inlineToMarkdown(children), source);
  }
});

test('Lecture L4: sinais comuns continuam sendo texto', () => {
  for (const text of ['R$ 5 e R$ 10', 'R$5 e R$10', '2 * 3 * 4', '**aberto', '~/lab e ~/cache', 'a [b] (c)', 'C:\\pasta', '$', '']) {
    assert.deepEqual(markdownToInline(text), text ? [text] : [], text);
    assert.equal(inlineToMarkdown(text ? [text] : []), text);
  }
  assert.equal(inlineToMarkdown(['*a* e `b`']), '\\*a\\* e \\`b\\`');
  assert.deepEqual(markdownToInline('\\*a\\* e \\`b\\`'), ['*a* e `b`']);
  assert.equal(inlineToMarkdown(['quebra\n    do HTML']), 'quebra do HTML');
});

test('Lecture L4: HTML e endereços perigosos não viram marcação', () => {
  const source = '<img src=x onerror=alert(1)> [a](javascript:alert(1)) [b](data:text/html,x) <script>x</script>';
  const children = markdownToInline(source);
  assert.deepEqual(children, [source]);
  const html = serializeLecture(lesson(node('p', children)));
  assert.doesNotMatch(html, /<img|<script|<a /);
  assert.match(html, /&lt;script&gt;/);
});

test('Lecture L4: qualquer texto digitado gera uma aula válida e estável', () => {
  // Deterministic generator: the same cases on every run.
  let seed = 7;
  const next = limit => { seed = (seed * 48271) % 2147483647; return seed % limit; };
  const parts = ['*', '**', '`', '$', '$$', '~', '^', '[', '](https://a.b)', '](#', ')', '\\', '\n', ' ', 'a', '1', '<b>', 'ç'];
  for (let round = 0; round < 4000; round++) {
    const source = Array.from({ length: 1 + next(12) }, () => parts[next(parts.length)]).join('');
    const children = markdownToInline(source);
    // The only possible refusal is a link to an id that the lesson does not have.
    try { validateLecture(lesson(node('p', children))); } catch (error) { assert.equal(error.code, 'broken-reference', source); }
    const written = inlineToMarkdown(children);
    if (written !== null) assert.equal(inlineToMarkdown(markdownToInline(written)), written, JSON.stringify(source));
  }
});

test('Lecture L4: campos preservam o que não editam', () => {
  const list = node('ul', [node('li', ['um']), node('li', [node('strong', ['dois'])])]);
  const [field] = lectureTextFields(list);
  assert.deepEqual(field, { path: [], kind: 'list', value: 'um\n**dois**' });
  setLectureTextField(list, field, 'um\n**dois**\n$x$');
  assert.deepEqual(list.children[2], node('li', [math('x')]));
  const nested = node('ul', [node('li', ['a', node('ul', [node('li', ['b'])])])]);
  assert.deepEqual(lectureTextFields(nested).map(({ kind, value }) => [kind, value]), [['segment', 'a'], ['list', 'b']]);
  const code = node('pre', [node('code', ['a\n  **b**\n'])]);
  assert.deepEqual(lectureTextFields(code), [{ path: [0], kind: 'code', value: 'a\n  **b**\n' }]);
  // Nodes outside of the subset are edited in pieces, without loss.
  const odd = node('p', [node('strong', [node('strong', ['a'])]), ' b']);
  assert.equal(inlineToMarkdown(odd.children), null);
  assert.deepEqual(lectureTextFields(odd).map(({ kind }) => kind), ['segment', 'segment']);
});

test('Lecture L4: troca de tipo entre parágrafo, subtítulo e lista', () => {
  const paragraph = node('p', markdownToInline('um\n**dois**'));
  const list = convertLectureText(paragraph, 'ol');
  assert.deepEqual(list, node('ol', [node('li', ['um']), node('li', [node('strong', ['dois'])])]));
  assert.deepEqual(convertLectureText(convertLectureText(list, 'ul'), 'p'), paragraph);
  assert.equal(convertLectureText(node('ul', [node('li', [node('ul', [node('li', ['a'])])])]), 'p'), null);
});

test('Lecture L4: desenhos ficam fora do conteúdo e não se repetem', () => {
  const data = lesson(node('p', [math('x'), ' ', math('x'), ' ', math('x', 'display'), math(' ')]));
  assert.deepEqual(lectureEquations(data), [{ latex: 'x', mode: 'inline' }, { latex: 'x', mode: 'display' }]);
  const html = buildLecturePage(data, { equations: [{ svg: '<svg data-math="inline"/>' }, { error: 'erro' }] });
  const main = text => /<main[\s\S]*<\/main>/.exec(text)[0];
  assert.equal(main(html), main(serializeLecture(data)));
  assert.match(html, /<\/main>\n<template data-eevl-lecture-math>\n<svg data-math="inline"\/>\n<\/template>\n<script/);
  assert.doesNotMatch(buildLecturePage(data), /<template/);
});
