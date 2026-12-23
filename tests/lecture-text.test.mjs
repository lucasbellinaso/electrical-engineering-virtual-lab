import assert from 'node:assert/strict';
import { test } from 'node:test';
import { serializeLecture, validateLecture } from '../assets/js/lecture/document.js';
import { blankLecture } from '../assets/js/lecture/editor-state.js';
import { lectureEquations } from '../assets/js/lecture/math.js';
import { buildLecturePage } from '../assets/js/lecture/page.js';
import { inlineToMarkdown, lectureTextBox, markdownToInline } from '../assets/js/lecture/text.js';
import {
  boxToMarkdown, editBoxLines, lectureBoxType, lectureLoneEquation, lectureTextFields, setBoxMarkdown, setBoxType, setLectureTextField, toggleBoxList,
} from '../assets/js/lecture/text-box.js';

const node = (tag, children, attrs = {}) => ({ tag, attrs, children });
const math = (latex, mode = 'inline') => node('code', [latex], { 'data-math': mode });
const box = source => { const content = lectureTextBox([]); setBoxMarkdown(content, source); return content; };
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
  for (const text of ['R$ 5 e R$ 10', 'R$5 e R$10', 'R$ 10 e R$ 20', 'US$5 e US$', 'R$5 e R$', 'entre $10 e $20', '$ x$', '$x $', 'x$y$', '$5 $', '2 * 3 * 4', '**aberto', '~/lab e ~/cache', 'a [b] (c)', 'C:\\pasta', '$', '']) {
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
  const html = serializeLecture(lesson(lectureTextBox([node('p', children)])));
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
    try { validateLecture(lesson(lectureTextBox([node('p', children)]))); } catch (error) { assert.equal(error.code, 'broken-reference', source); }
    const written = inlineToMarkdown(children);
    if (written !== null) assert.equal(inlineToMarkdown(markdownToInline(written)), written, JSON.stringify(source));
  }
});

test('Lecture L4: campos preservam o que não editam', () => {
  const list = box('- um\n- **dois**');
  const [field] = lectureTextFields(list);
  assert.deepEqual(field, { path: [], kind: 'box', value: '- um\n- **dois**' });
  setLectureTextField(list, field, 'um\n- **dois**\n- $x$');
  assert.deepEqual(list.children, [node('p', ['um']), node('ul', [node('li', [node('strong', ['dois'])]), node('li', [math('x')])])]);
  // A paragraph inside an item does not fit in the lines: the pieces are edited apart.
  const blocks = lectureTextBox([node('ul', [node('li', [node('p', ['a'])]), node('li', ['b'])])]);
  assert.deepEqual(lectureTextFields(blocks).map(({ kind }) => kind), ['inline', 'inline']);
  // Two numbered lists in a row are not one list.
  const twice = lectureTextBox(['a', 'b'].map(text => node('ol', [node('li', [text])])));
  assert.equal(boxToMarkdown(twice), null);
  assert.deepEqual(lectureTextFields(twice).map(({ path }) => path), [[0, 0], [1, 0]]);
  const code = node('pre', [node('code', ['a\n  **b**\n'])]);
  assert.deepEqual(lectureTextFields(code), [{ path: [0], kind: 'code', value: 'a\n  **b**\n' }]);
  // Nodes outside of the subset are edited in pieces, without loss.
  const odd = node('td', [node('strong', [node('strong', ['a'])]), ' b']);
  assert.equal(inlineToMarkdown(odd.children), null);
  assert.deepEqual(lectureTextFields(odd).map(({ kind }) => kind), ['segment', 'segment']);
});

test('Lecture L4: desenhos ficam fora do conteúdo e não se repetem', () => {
  const data = lesson(lectureTextBox([node('p', [math('x'), ' ', math('x'), ' ', math('x', 'display'), math(' ')])]));
  assert.deepEqual(lectureEquations(data), [{ latex: 'x', mode: 'inline' }, { latex: 'x', mode: 'display' }]);
  const html = buildLecturePage(data, { equations: [{ svg: '<svg data-math="inline"/>' }, { error: 'erro' }] });
  const main = text => /<main[\s\S]*<\/main>/.exec(text)[0];
  assert.equal(main(html), main(serializeLecture(data)));
  assert.match(html, /<\/main>\n<template data-eevl-lecture-math>\n<svg data-math="inline"\/>\n<\/template>\n<script/);
  assert.doesNotMatch(buildLecturePage(data), /<template/);
});

test('Lecture: uma caixa mistura parágrafos, subtítulos e listas de vários níveis, com ida e volta', () => {
  for (const source of [
    'Introdução\n- a\n- **b**\n- c\nConclusão com $x$\n1. um\n2. dois',
    '- a\n  - b\n    - c\n- d', '1. a\n  1. b\n    1. c\n    2. d\n2. e', '1. a\n  - b\n    1. **c**\n  1. d\n2. $x$',
    '- a\n1. b\n2. c\n- d', '### Título\n\n- a\n\ntexto', '1. a\ntexto\n1. b', '- - não é sublista\n- ', '', '\n',
    'linha\\\nmesma linha\n- item\\\ncontinua', '$$\\begin{aligned}\na\n- b\n\\end{aligned}$$\n- c', '- $$a\n- b$$\n- c',
    '\\- a\n\\1. b\n\\### c\n\\\\- d\n#e\n-5\n1.5\n2023 a',
  ]) {
    const content = box(source);
    validateLecture(lesson(content));
    assert.equal(boxToMarkdown(content), source, JSON.stringify(content));
  }
  assert.deepEqual(box('\\- a\n-5').children, [node('p', ['- a']), node('p', ['-5'])]);
  assert.deepEqual(box('a\\\nb').children, [node('p', ['a', node('br', []), 'b'])]);
  assert.equal(boxToMarkdown(lectureTextBox([node('p', ['C:\\']), node('p', ['b'])])), 'C:\\\\\nb');
  assert.equal(boxToMarkdown(box('- a\n\t- b\n      1) c\n* d\n5. e')), '- a\n  - b\n    1. c\n- d\n1. e');
  // A paragraph closes the list: the next item is at the first level.
  assert.equal(boxToMarkdown(box('- a\n  - b\ntexto\n  - c')), '- a\n  - b\ntexto\n- c');
  const html = serializeLecture(lesson(box('Veja\n- a\n  - b')));
  assert.match(html, /<div data-role="text" id="texto">\s*<p>Veja<\/p>\s*<ul>\s*<li>a<ul>\s*<li>b<\/li>/);
});

test('Lecture: qualquer texto digitado no painel gera uma caixa válida e estável', () => {
  let seed = 5;
  const next = limit => { seed = (seed * 48271) % 2147483647; return seed % limit; };
  const parts = ['- ', '1. ', '### ', '  ', '\n', '\n', '\\', '\\\n', '$', '$$', '**', '*', '`', '-', '1.', '#', ' ', 'a', 'b', '7'];
  for (let round = 0; round < 6000; round++) {
    const source = Array.from({ length: 1 + next(14) }, () => parts[next(parts.length)]).join('');
    const content = box(source);
    validateLecture(lesson(content));
    const written = boxToMarkdown(content);
    if (written !== null) assert.deepEqual(box(written), content, JSON.stringify(source));
  }
});

test('Lecture: o tipo muda na caixa inteira e nas linhas escolhidas, sem perder níveis nem marcas', () => {
  const content = box('**a**\n- b\n  - $x$');
  assert.equal(lectureBoxType(content), null);
  assert.equal(toggleBoxList(content, 'ul'), true);
  assert.equal(boxToMarkdown(content), '- **a**\n- b\n  - $x$');
  toggleBoxList(content, 'ol');
  assert.equal(boxToMarkdown(content), '1. **a**\n2. b\n  1. $x$');
  assert.equal(lectureBoxType(content), 'ol');
  toggleBoxList(content, 'ol');
  assert.equal(boxToMarkdown(content), '**a**\nb\n$x$');
  setBoxType(content, 'h3');
  assert.equal(boxToMarkdown(content), '### **a**\n### b\n### $x$');
  assert.equal(toggleBoxList(node('pre', [node('code', ['a'])]), 'ul'), false);
  assert.deepEqual(lectureLoneEquation(box('$$x$$')), math('x', 'display'));
  for (const source of ['$x$ a', '- $x$', '$x$\n', '`x`']) assert.equal(lectureLoneEquation(box(source)), null, source);
});

test('Lecture: botões e teclas de lista nas linhas do painel', () => {
  // "|" is the caret; two of them, a selection.
  const run = (marked, action) => {
    const start = marked.indexOf('|');
    const value = marked.replaceAll('|', '');
    const end = marked.lastIndexOf('|') - (marked.lastIndexOf('|') === start ? 0 : 1);
    const next = editBoxLines(value, start, end, action);
    if (!next) return null;
    const text = `${next.value.slice(0, next.end)}|${next.value.slice(next.end)}`;
    return next.start === next.end ? text : `${text.slice(0, next.start)}|${text.slice(next.start)}`;
  };
  for (const [from, action, expected] of [
    ['intro\nu|m\ndois', 'ul', 'intro\n- u|m\ndois'], ['intro\n- u|m\ndois', 'ul', 'intro\nu|m\ndois'], ['intro\n- u|m\n- dois', 'ol', 'intro\n1. u|m\n- dois'],
    ['a\n|b\nc|\nd', 'ol', 'a\n|1. b\n2. c|\nd'], ['|a\n- b|', 'ul', '|- a\n- b|'], ['|a\n|b', 'ul', '|- a|\nb'], ['### t|', 'ul', '- t|'],
    ['- a\n- |b', 'indent', '- a\n  - |b'], ['- a\n  - b|', 'indent', '- a\n  - b|'], ['- a|', 'indent', '- a|'], ['- a\n  - b|', 'outdent', '- a\n- b|'],
    ['tex|to', 'indent', null], ['- |a\n  - b\n  - c', 'ul', '|a\n- b\n- c'],
    ['1. a|\n2. b', 'enter', '1. a\n2. |\n3. b'], ['1. a|b', 'enter', '1. a\n2. |b'], ['- a\n  - |', 'enter', '- a\n- |'], ['- a\n- |', 'enter', '- a\n|'],
    ['texto|', 'enter', null], ['-| a', 'enter', null], ['\\- a|', 'ul', '- - a|'], ['- - a|', 'ul', '\\- a|'],
  ]) assert.equal(run(from, action), expected, `${from} ${action}`);
});
