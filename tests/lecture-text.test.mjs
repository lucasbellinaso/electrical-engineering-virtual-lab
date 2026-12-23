import assert from 'node:assert/strict';
import { test } from 'node:test';
import { serializeLecture, validateLecture } from '../assets/js/lecture/document.js';
import { blankLecture } from '../assets/js/lecture/editor-state.js';
import { lectureEquations } from '../assets/js/lecture/math.js';
import { buildLecturePage } from '../assets/js/lecture/page.js';
import {
  convertLectureText, editLectureListLines, inlineToMarkdown, lectureTextFields, markdownToInline, markdownToList,
  setLectureTextField,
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
  assert.deepEqual(field, { path: [], kind: 'list', value: '- um\n- **dois**' });
  setLectureTextField(list, field, 'um\n**dois**\n$x$');
  assert.deepEqual(list.children[2], node('li', [math('x')]));
  const nested = node('ul', [node('li', ['a', node('ul', [node('li', ['b'])])])]);
  assert.deepEqual(lectureTextFields(nested).map(({ kind, value }) => [kind, value]), [['list', '- a\n  - b']]);
  // A paragraph inside an item does not fit in one line: the pieces are edited apart.
  const blocks = node('ul', [node('li', [node('p', ['a'])]), node('li', ['b'])]);
  assert.deepEqual(lectureTextFields(blocks).map(({ kind }) => kind), ['inline', 'inline']);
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

test('Lecture: listas com três níveis, marcadores e números, com ida e volta', () => {
  for (const [source, tag] of [
    ['- a\n  - b\n    - c\n- d', 'ul'],
    ['1. a\n  1. b\n    1. c\n    2. d\n2. e', 'ol'],
    ['1. a\n  - b\n    1. **c**\n  1. d\n2. $x$', 'ol'],
    ['- - não é sublista\n- ', 'ul'],
  ]) {
    const list = markdownToList(source);
    assert.equal(list.tag, tag);
    validateLecture(lesson(list));
    assert.equal(lectureTextFields(list)[0].value, source);
  }
  const deep = markdownToList('- a\n\t- b\n      1) c\n* d');
  assert.equal(lectureTextFields(deep)[0].value, '- a\n  - b\n    1. c\n- d');
  // Lines without a marker follow the list they are in.
  assert.equal(lectureTextFields(markdownToList('um\n  dois', 'ol'))[0].value, '1. um\n  1. dois');
  const html = serializeLecture(lesson(markdownToList('- a\n  - b\n    - c')));
  assert.match(html, /<li>a<ul>[\s\S]*<li>b<ul>[\s\S]*<li>c<\/li>/);
});

test('Lecture: o marcador e o tipo mudam a lista inteira sem perder os níveis', () => {
  const list = markdownToList('- a\n  - b');
  const [field] = lectureTextFields(list);
  setLectureTextField(list, field, '1. a\n  1. b');
  assert.equal(list.tag, 'ol');
  assert.equal(lectureTextFields(convertLectureText(list, 'ul'))[0].value, '- a\n  - b');
  assert.equal(convertLectureText(list, 'p'), null);
});

test('Lecture: teclas de lista nas linhas selecionadas', () => {
  const run = (value, at, action, end = at) => editLectureListLines(value, at, end, action);
  assert.deepEqual(run('- a\n- b', 7, 'indent'), { value: '- a\n  - b', start: 9, end: 9 });
  // Never more than one level below the item above.
  assert.equal(run('- a\n  - b', 9, 'indent').value, '- a\n  - b');
  assert.equal(run('- a', 3, 'indent').value, '- a');
  assert.equal(run('- a\n  - b', 9, 'outdent').value, '- a\n- b');
  assert.equal(run('- a\n- b', 0, 'ol', 7).value, '1. a\n2. b');
  assert.deepEqual(run('1. a\n2. b', 4, 'enter'), { value: '1. a\n2. \n3. b', start: 8, end: 8 });
  assert.equal(run('- a\n  - ', 8, 'enter').value, '- a\n- ');
  // A line typed without marker keeps the level too.
  assert.equal(run('a\n  b', 5, 'enter').value, 'a\n  b\n  ');
  assert.equal(run('a\n  ', 4, 'enter').value, 'a\n');
  assert.equal(run('texto', 5, 'enter').value, 'texto\n');
  assert.equal(run('- a', 1, 'enter'), null);
});

test('Lecture: trocar o tipo num item do primeiro nível troca a lista, sem mexer nas sublistas', () => {
  for (const [from, action, expected] of [
    ['- A\n- B\n  - c', 'ol', '1. A\n2. B\n  - c'],
    ['1. A\n2. B\n  1. c', 'ul', '- A\n- B\n  1. c'],
  ]) {
    const { value } = editLectureListLines(from, from.indexOf('B') + 1, from.indexOf('B') + 1, action);
    assert.equal(value, expected);
    const list = markdownToList(value);
    assert.equal(list.tag, action);
    assert.equal(lectureTextFields(list)[0].value, expected);
    const html = serializeLecture(lesson(list));
    assert.match(html, new RegExp(`<${action} id="texto">`));
  }
});

test('Lecture: item promovido ao primeiro nível adota o marcador da lista', () => {
  for (const [from, at, action, expected, tag] of [
    ['- A\n  1. B', 10, 'outdent', '- A\n- B', 'ul'],
    ['1. A\n  - B', 10, 'outdent', '1. A\n2. B', 'ol'],
    ['- A\n  1. ', 9, 'enter', '- A\n- ', 'ul'],
    ['1. A\n  - ', 9, 'enter', '1. A\n2. ', 'ol'],
  ]) {
    const { value, start } = editLectureListLines(from, at, at, action);
    assert.equal(value, expected);
    assert.equal(start, expected.length);
    const list = markdownToList(value);
    assert.equal(list.tag, tag);
    assert.equal(list.children.length, 2);
    if (action === 'outdent') assert.equal(lectureTextFields(list)[0].value, expected);
    assert.match(serializeLecture(lesson(list)), new RegExp(`<${tag} id="texto">`));
  }
});
