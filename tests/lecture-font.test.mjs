import assert from 'node:assert/strict';
import { test } from 'node:test';
import { serializeLecture, validateLecture } from '../assets/js/lecture/document.js';
import { LECTURE_FONT_SIZES, LECTURE_FONTS } from '../assets/js/lecture/font.js';
import { blankLecture } from '../assets/js/lecture/editor-state.js';
import { buildLecturePage } from '../assets/js/lecture/page.js';
import {
  lectureAlignOf, lectureFontOf, richFontAt, richLinesOf, setLectureAlign, setLectureFont, setRichAlign, setRichFont, setRichLines, splitRichLine, toggleRichMark,
} from '../assets/js/lecture/rich-text.js';
import { fontLectureSelection, inlineToMarkdown, lectureTextBox, markdownToInline } from '../assets/js/lecture/text.js';
import { boxToMarkdown, editBoxLines, lectureLineBounds, setBoxMarkdown } from '../assets/js/lecture/text-box.js';

const node = (tag, children, attrs = {}) => ({ tag, attrs, children });
const boxOf = source => { const content = lectureTextBox([]); setBoxMarkdown(content, source); return content; };
const lesson = content => {
  const data = blankLecture('pt-BR', 'Aula', 'Início');
  data.slides[0].objects.push({ id: 'texto', content });
  return data;
};
const state = (source, line, offset, last, to) => ({ box: {}, lines: richLinesOf(boxOf(source)), start: { line, offset }, end: { line: last, offset: to } });
const written = ({ lines }) => { const content = lectureTextBox([]); setRichLines(content, lines); return boxToMarkdown(content); };

test('Lecture fonte: ida e volta no Markdown, junto das outras marcas, e só com valores da lista', () => {
  for (const [source, children] of [
    ['a [b c]{font=georgia size=28} d', ['a ', node('span', ['b c'], { 'data-font': 'georgia', 'data-size': '28' }), ' d']],
    ['[**b**]{size=40}', [node('span', [node('strong', ['b'])], { 'data-size': '40' })]],
    ['[a [b]{size=12} $x$]{font=arial}', [node('span', ['a ', node('span', ['b'], { 'data-size': '12' }), ' ', node('code', ['x'], { 'data-math': 'inline' })], { 'data-font': 'arial' })]],
    ['[[guia]{font=mono}](https://a.example)', [node('a', [node('span', ['guia'], { 'data-font': 'mono' })], { href: 'https://a.example' })]],
  ]) {
    assert.deepEqual(markdownToInline(source), children);
    assert.equal(inlineToMarkdown(children), source);
  }
  for (const text of ['[a]{font=papyrus}', '[a]{size=13}', '[a]{}', '[a]{size=12 font=arial}', '[a]{font=arial }', '[a]{style=color:red}', '[]{size=12}']) {
    assert.deepEqual(markdownToInline(text), [text]);
  }
  assert.equal(inlineToMarkdown(['[a]{size=12}']), '\\[a\\]{size=12}');
});

test('Lecture fonte: o formato recusa valores e lugares fora da lista, e a página não tem estilo no conteúdo', () => {
  const content = boxOf('[a]{font=times-new-roman size=60}\n- b {align=center}');
  content.attrs['data-font'] = 'georgia';
  const data = lesson(content);
  data.slides[0].titleAttrs = { 'data-align': 'right', 'data-size': '54' };
  const html = serializeLecture(data);
  assert.match(html, /<h2 data-align="right" data-size="54">/);
  assert.match(html, /<div data-font="georgia" data-role="text" id="texto">\s*<p><span data-font="times-new-roman" data-size="60">a<\/span><\/p>\s*<ul>\s*<li data-align="center">b<\/li>/);
  const page = buildLecturePage(data);
  assert.doesNotMatch(/<main[\s\S]*<\/main>/.exec(page)[0], /style=/);
  for (const name of Object.keys(LECTURE_FONTS)) assert.ok(page.includes(`[data-font="${name}"] { font-family: `), name);
  for (const size of LECTURE_FONT_SIZES) assert.ok(page.includes(`[data-size="${size}"] { font-size: ${size}px`));
  for (const wrong of [
    node('div', [node('p', [])], { 'data-role': 'text', 'data-size': '13' }), node('div', [node('p', [])], { 'data-role': 'text', 'data-align': 'left' }),
    lectureTextBox([node('p', [], { 'data-align': 'start' })]), lectureTextBox([node('p', [], { 'data-font': 'arial' })]),
    lectureTextBox([node('p', [node('span', ['a'])])]), lectureTextBox([node('p', [node('span', ['a'], { 'data-font': 'Arial; color: red' })])]),
    lectureTextBox([node('p', [node('span', ['a'], { 'data-font': 'constructor' })])]), node('pre', [node('code', ['a'])], { 'data-font': 'arial' }),
  ]) assert.throws(() => validateLecture(lesson(wrong)), error => /invalid-style|unsupported-attribute|invalid-attributes/.test(error.code), JSON.stringify(wrong));
  for (const titleAttrs of [{}, { 'data-size': '1' }, { class: 'x' }]) assert.throws(() => validateLecture({ ...data, slides: [{ ...data.slides[0], titleAttrs }] }), { code: 'invalid-style' });
});

test('Lecture fonte: a seleção recebe a fonte, e a caixa inteira a guarda uma vez só', () => {
  const part = setRichFont(state('um dois\n- tres', 0, 3, 1, 2), 'size', '40');
  assert.equal(written(part), 'um [dois]{size=40}\n- [tr]{size=40}es');
  assert.deepEqual([richFontAt(part, 'size'), richFontAt({ ...part, start: { line: 0, offset: 0 } }, 'size'), richFontAt(part, 'font')], ['40', null, 'theme']);
  assert.equal(written(toggleRichMark(setRichFont(part, 'font', 'arial'), 'strong')), 'um [**dois**]{font=arial size=40}\n- [**tr**]{font=arial size=40}es');
  assert.equal(written(setRichFont(part, 'size', 'theme')), 'um dois\n- tres');
  const whole = setRichFont({ ...part, start: { line: 0, offset: 0 }, end: { line: 1, offset: 4 } }, 'size', '32');
  assert.deepEqual([written(whole), whole.box], ['um dois\n- tres', { size: '32' }]);
  // A part of it goes back to the theme: the rest keeps the size by itself.
  const back = setRichFont({ ...whole, start: { line: 0, offset: 0 }, end: { line: 0, offset: 2 } }, 'size', 'theme');
  assert.deepEqual([written(back), back.box.size], ['um [dois]{size=32}\n- [tres]{size=32}', null]);
  const content = boxOf('a [b]{font=arial size=12}');
  setLectureFont(content, 'size', '20');
  assert.deepEqual([boxToMarkdown(content), content.attrs['data-size'], lectureFontOf(content, 'size'), lectureFontOf(content, 'font')], ['a [b]{font=arial}', '20', '20', null]);
  setLectureFont(content, 'font', 'theme');
  assert.deepEqual(content.children, [node('p', ['a b'])]);
});

test('Lecture fonte: a seleção do painel recebe, muda e perde a fonte, linha por linha', () => {
  const run = (value, start, end, key, chosen) => {
    const next = fontLectureSelection(value, start, end, key, chosen, lectureLineBounds);
    return [next.value, next.value.slice(next.start, next.end)];
  };
  assert.deepEqual(run('o ganho total', 2, 8, 'size', '40'), ['o [ganho]{size=40} total', 'ganho']);
  assert.deepEqual(run('o [ganho]{size=40} total', 3, 8, 'font', 'arial'), ['o [ganho]{font=arial size=40} total', 'ganho']);
  assert.deepEqual(run('o [ganho]{size=40} total', 2, 18, 'size', 'theme'), ['o ganho total', 'ganho']);
  assert.deepEqual(run('- a\n1. b {align=right}\nc', 0, 24, 'size', '12')[0], '- [a]{size=12}\n1. [b]{size=12} {align=right}\n[c]{size=12}');
});

test('Lecture alinhamento: por linha, com herança nos subitens, no Markdown, em células e em formas', () => {
  for (const source of ['a {align=center}\n- b\n  - c {align=right}\n{align=justify}\n### t {align=left}', '- a {align=center}\n  - b {align=left}']) assert.equal(boxToMarkdown(boxOf(source)), source);
  // A subitem without a choice does not take the one of its item: the file says so.
  assert.equal(boxToMarkdown(boxOf('- a {align=center}\n  - b')), '- a {align=center}\n  - b {align=left}');
  const next = setRichAlign(state('a\n- b\n- c', 1, 0, 1, 1), 'right');
  assert.equal(written(next), 'a\n- b {align=right}\n- c');
  assert.equal(written(splitRichLine({ ...next, start: next.end })), 'a\n- b {align=right}\n- {align=right}\n- c');
  assert.deepEqual(setRichAlign({ ...state('a', 0, 0, 0, 0), lines: richLinesOf(node('td', ['a'])) }, 'center').box, { align: 'center' });
  const content = boxOf('a\n- b');
  assert.equal(lectureAlignOf(content), undefined);
  setLectureAlign(content, 'center');
  assert.deepEqual([boxToMarkdown(content), lectureAlignOf(content)], ['a {align=center}\n- b {align=center}', 'center']);
  const table = node('table', [node('caption', ['t']), node('tbody', [node('tr', [node('td', ['1']), node('td', ['2'])])])]);
  setLectureAlign(table, 'right');
  assert.deepEqual([table.children[1].children[0].children.map(({ attrs }) => attrs['data-align']), table.children[0].attrs], [['right', 'right'], {}]);
  validateLecture(lesson(table));
  assert.deepEqual(editBoxLines('- a {align=right}', 3, 3, 'enter'), { value: '- a {align=right}\n- {align=right}', start: 20, end: 20 });
  assert.equal(editBoxLines('a\n- b', 3, 3, 'center').value, 'a\n- b {align=center}');
});
