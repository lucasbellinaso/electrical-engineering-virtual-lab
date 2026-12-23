import assert from 'node:assert/strict';
import { test } from 'node:test';
import { serializeLecture, validateLecture } from '../assets/js/lecture/document.js';
import { blankLecture } from '../assets/js/lecture/editor-state.js';
import { inlineToMarkdown, lectureTextBox, markdownToInline, toggleLectureMark } from '../assets/js/lecture/text.js';
import { boxToMarkdown, lectureLineBounds, setBoxMarkdown } from '../assets/js/lecture/text-box.js';
import {
  closeTypedDollar, closeTypedLiteral, insertRichMath, setRichMath, deleteRichEdge, deleteRichRange, indentRichLines, inlineOfUnits, insertRichText, lectureUnits, openRichNode, richLinesOf,
  richMarksAt, richPlainText, richWordAt, setRichLines, setRichType, splitRichLine, startTypedList, toggleRichList, toggleRichMark, unitsOfInline, insertRichBreak,
} from '../assets/js/lecture/rich-text.js';

const node = (tag, children, attrs = {}) => ({ tag, attrs, children });
const lesson = content => {
  const data = blankLecture('pt-BR', 'Aula', 'Início');
  data.slides[0].objects.push({ id: 'texto', content });
  return data;
};
/** A single text, as a cell. */
const paragraph = (source, start = 0, end = start) => ({
  lines: richLinesOf(node('td', markdownToInline(source))), start: { line: 0, offset: start }, end: { line: 0, offset: end },
});
const boxOf = source => { const content = lectureTextBox([]); setBoxMarkdown(content, source); return content; };
const list = (source, line, offset, last = line, to = offset) => ({
  lines: richLinesOf(boxOf(source)), start: { line, offset }, end: { line: last, offset: to },
});
const written = state => {
  const content = state.lines[0].type ? lectureTextBox([]) : node('td', []);
  setRichLines(content, state.lines);
  return content;
};
const markdown = state => inlineToMarkdown(written(state).children);
const listed = state => boxToMarkdown(written(state)).replaceAll('\n', '|');

test('Lecture: sublinhado e tachado no Markdown, no arquivo e junto das outras marcas', () => {
  for (const [source, children] of [
    ['++a++ e ~~b~~', [node('u', ['a']), ' e ', node('s', ['b'])]],
    ['~~x~2~~~', [node('s', ['x', node('sub', ['2'])])]],
    ['~a~ ~~b~~ c~d~', [node('sub', ['a']), ' ', node('s', ['b']), ' c', node('sub', ['d'])]],
    ['++**a** *b*++', [node('u', [node('strong', ['a']), ' ', node('em', ['b'])])]],
    ['**a**\\|*b*', [node('strong', ['a']), node('em', ['b'])]],
    ['*\\|**a** b*', [node('em', [node('strong', ['a']), ' b'])]],
    ['$x$\\|2', [node('code', ['x'], { 'data-math': 'inline' }), '2']],
    ['~a~~b~', [node('sub', ['a']), node('sub', ['b'])]],
  ]) {
    assert.deepEqual(markdownToInline(source), children, source);
    assert.equal(inlineToMarkdown(children), source);
  }
  for (const text of ['C++ e C++', 'i++', 'a + b', '~/lab', '1 ++ 2 ++ 3']) assert.deepEqual(markdownToInline(text), [text]);
  assert.equal(inlineToMarkdown(['C++17 e C++20']), 'C\\+\\+17 e C\\+\\+20');
  assert.match(serializeLecture(lesson(boxOf('++a++ ~~b~~'))), /<u>a<\/u> <s>b<\/s>/);
});

test('Lecture: a marca do painel ignora o espaço selecionado com a palavra e também desfaz', () => {
  const run = (value, start, end, tag, options) => {
    const next = toggleLectureMark(value, start, end, tag, options);
    return [next.value, next.value.slice(next.start, next.end)];
  };
  // A double click on Windows selects "ganho ".
  assert.deepEqual(run('o ganho total', 2, 8, 'em'), ['o *ganho* total', 'ganho']);
  assert.deepEqual(run('o ganho total', 2, 8, 'strong'), ['o **ganho** total', 'ganho']);
  // The second time removes it, instead of turning *ganho* into **ganho**.
  assert.deepEqual(run('o *ganho* total', 3, 8, 'em'), ['o ganho total', 'ganho']);
  assert.deepEqual(run('o *ganho* total', 2, 9, 'em'), ['o ganho total', 'ganho']);
  assert.deepEqual(run('**a**', 2, 3, 'em'), ['***a***', 'a']);
  assert.deepEqual(run('**a**', 0, 5, 'em'), ['***a***', '**a**']);
  assert.deepEqual(run('***a***', 3, 4, 'em'), ['**a**', 'a']);
  assert.deepEqual(run('***a***', 3, 4, 'strong'), ['*a*', 'a']);
  assert.deepEqual(run('~~a~~', 2, 3, 'sub'), ['~~~a~~~', 'a']);
  assert.deepEqual(run('- a\n  - b', 0, 9, 'em', { bounds: lectureLineBounds }), ['- *a*\n  - *b*', 'a*\n  - *b']);
  assert.deepEqual(run('- *a*\n  - *b*', 0, 13, 'em', { bounds: lectureLineBounds }), ['- a\n  - b', 'a\n  - b']);
  assert.deepEqual(run('\\- a\n### b', 0, 10, 'em', { bounds: lectureLineBounds }), ['\\- *a*\n### *b*', 'a*\n### *b']);
  assert.deepEqual(run('', 0, 0, 'u', { word: 'texto' }), ['++texto++', 'texto']);
});

test('Lecture: marcas na seleção, em qualquer combinação, com ida e volta', () => {
  assert.equal(markdown(toggleRichMark(paragraph('o ganho total', 2, 8), 'em')), 'o *ganho* total');
  assert.equal(markdown(toggleRichMark(paragraph('o *ganho* total', 2, 8), 'em')), 'o ganho total');
  assert.equal(markdown(toggleRichMark(paragraph('**ab**c', 1, 3), 'em')), '**a*b****c*');
  assert.equal(markdown(toggleRichMark(paragraph('um [guia NFS](https://a.example) ok', 0, 7), 'strong')), '**um** [**guia** NFS](https://a.example) ok');
  assert.equal(markdown(toggleRichMark(paragraph('x $a$ `b`', 0, 5), 's')), '~~x $a$ `b`~~');
  assert.equal(markdown(toggleRichMark(paragraph('x~2~', 1, 2), 'sup')), 'x^2^');
  assert.deepEqual(richMarksAt(paragraph('**ab** c', 0, 3)), ['strong']);
  assert.deepEqual(richMarksAt(paragraph('**ab** c', 2)), ['strong']);
  assert.deepEqual(richMarksAt(paragraph('[a](https://a.example)', 1)), []);
});

test('Lecture: qualquer texto formatado gera uma aula válida e volta igual', () => {
  let seed = 11;
  const next = limit => { seed = (seed * 48271) % 2147483647; return seed % limit; };
  const pieces = [...'ab ç*~+$`[]\\R1', 'x', node('br', []), node('code', ['x^2'], { 'data-math': 'inline' }), node('code', ['cd ..'])];
  const marks = ['strong', 'em', 'u', 's', 'a:https://a.example/b'];
  for (let round = 0; round < 6000; round++) {
    let current = [];
    const units = Array.from({ length: 1 + next(14) }, () => {
      if (!next(3)) current = marks.filter(() => !next(3));
      const piece = pieces[next(pieces.length)];
      return typeof piece === 'string' ? { text: piece, marks: current } : { node: piece, marks: current };
    });
    const children = inlineOfUnits(units);
    validateLecture(lesson(lectureTextBox([node('p', children)])));
    // The same text and the same nodes, in the same order. Built again, they do not change.
    const plain = list => list.map(unit => unit.text ?? unit.node.tag).join('');
    assert.equal(plain(unitsOfInline(children)), plain(units));
    assert.deepEqual(inlineOfUnits(unitsOfInline(children)), children);
    const source = inlineToMarkdown(children);
    assert.notEqual(source, null, JSON.stringify(children));
    assert.deepEqual(inlineOfUnits(unitsOfInline(markdownToInline(source))), children);
  }
});

test('Lecture: Enter, níveis e exclusão nas linhas de uma caixa', () => {
  for (const [state, expected] of [
    [splitRichLine(list('- ab\n  - c', 0, 1)), '- a|- b|  - c'],
    [splitRichLine(list('intro\nab', 1, 1)), 'intro|a|b'],
    [splitRichLine(list('### ab', 0, 2)), '### ab|'],
    [splitRichLine(list('### ab', 0, 1)), '### a|### b'],
    // Out of the list: one level up, and then a paragraph.
    [splitRichLine(list('- a\n  - ', 1, 0)), '- a|- '],
    [splitRichLine(list('- a\n- \n- b', 1, 0)), '- a||- b'],
    [insertRichBreak(list('- ab', 0, 1)), '- a\\|b'],
    [indentRichLines(list('- a\n- b\n- c', 1, 0, 2, 1), 1), '- a|  - b|  - c'],
    [indentRichLines(list('- a', 0, 0), 1), '- a'],
    [indentRichLines(list('texto\n- a', 1, 0), 1), 'texto|- a'],
    [indentRichLines(list('- a\ntexto', 1, 0), 1), '- a|texto'],
    [indentRichLines(list('- a\n  - b\n    - c\n    - d', 1, 0), -1), '- a|- b|  - c|  - d'],
    // An item takes the type of the list that it joins.
    [indentRichLines(list('- a\n  1. b\n- c', 2, 0), 1), '- a|  1. b|  2. c'],
    [indentRichLines(list('- a\n  1. b', 1, 0), -1), '- a|- b'],
    // The buttons change only the chosen lines.
    [toggleRichList(list('intro\nb\nc', 1, 0), 'ul'), 'intro|- b|c'],
    [toggleRichList(list('intro\nb\nc\nd', 1, 0, 3, 0), 'ol'), 'intro|1. b|2. c|d'],
    [toggleRichList(list('- a\n  - b\n- c', 0, 0), 'ol'), '1. a|  - b|- c'],
    [toggleRichList(list('- a\n  - b\n  - c', 0, 0), 'ul'), 'a|- b|- c'],
    [toggleRichList(list('a\n- b', 0, 0, 1, 1), 'ul'), '- a|- b'],
    [setRichType(list('- a\nb', 0, 0, 1, 1), 'h3'), '### a|### b'],
    // Backspace takes the marker first, and then joins the lines.
    [deleteRichEdge(list('- a\n  - b', 1, 0), -1), '- a|b'],
    [deleteRichEdge(list('- a\nb', 1, 0), -1), '- ab'],
    [deleteRichEdge(list('- a', 0, 0), -1), 'a'],
    [deleteRichEdge(list('\n- b', 1, 0), -1), '|b'],
    [deleteRichEdge(list('\n### b', 1, 0), -1), '### b'],
    [deleteRichEdge(list('- a\n- b', 0, 1), 1), '- ab'],
    [deleteRichEdge(list('\n- b', 0, 0), 1), '- b'],
    [deleteRichRange(list('- ab\n  - x\n    - cd\nfim', 0, 1, 2, 1)), '- ad|fim'],
    [insertRichText(list('- a', 0, 1), 'x\r\ny\tz\0\n'), '- ax|- y z'],
    [insertRichText(list('- a', 0, 1), 'x\n\ny'), '- ax|- y'],
    [insertRichText(list('a', 0, 1), '\n\ny'), 'a||y'],
  ]) assert.equal(listed(state), expected);
  assert.equal(deleteRichEdge(list('- ab', 0, 1), -1), null);
  assert.equal(markdown(insertRichText(paragraph('a', 1), '<b>x</b>\ny')), 'a<b>x</b>\ny');
  for (const source of ['Intro\n- a\n  1. b\n    - c\n  - d\n- e\n\nfim', '1. a\n  - b\n- c']) {
    const content = boxOf(source);
    const copy = structuredClone(content);
    setRichLines(copy, richLinesOf(content));
    assert.deepEqual(copy, content);
  }
  // A paragraph inside an item has another structure: it stays in the side panel.
  assert.equal(richLinesOf(lectureTextBox([node('ul', [node('li', [node('p', ['a'])])])])), null);
});

test('Lecture: "- " e "1. " digitados no início de um parágrafo começam uma lista', () => {
  for (const [text, expected] of [['\\- ', '- '], ['\\* resto', '- resto'], ['\\1. ', '1. '], ['\\1) x', '1. x']]) {
    const offset = /^\S+ /.exec(text)[0].length - 1;
    assert.equal(listed(startTypedList(list(text, 0, offset))), expected, text);
  }
  for (const [text, offset] of [['\\2. ', 3], ['a - ', 4], ['- \\- ', 2], ['-5 ', 3], ['### \\- ', 2]]) assert.equal(startTypedList(list(text, 0, offset)), null, text);
  assert.equal(startTypedList(paragraph('- ', 2)), null, 'Uma célula não tem listas');
});

test('Lecture: equação e código digitados, abertos como texto e copiados', () => {
  const typed = text => closeTypedLiteral(paragraph(text.replaceAll(/[$`*]/g, '\\$&'), text.length));
  assert.equal(markdown(typed('ganho $x^2$')), 'ganho $x^2$');
  assert.deepEqual(written(typed('use `ls -l`')).children, ['use ', node('code', ['ls -l'])]);
  assert.equal(typed('R$5 ou R$'), null);
  for (const text of ['R$ 10 e R$', 'US$10 e US$', '$ x$', '$x $', 'a$x$', '$$', '$$x$', '$$ x$$']) assert.equal(typed(text), null, text);
  assert.equal(markdown(typed('soma $$\\sum x$$')), 'soma $$\\sum x$$');
  assert.deepEqual(written(typed('custa $5, ganho $x$')).children, ['custa $5, ganho ', node('code', ['x'], { 'data-math': 'inline' })]);
  // "\\$" is a dollar, and it stays out of the equation that comes after it.
  const units = lectureUnits('são \\$');
  const dollar = closeTypedDollar({ ...paragraph(''), lines: [{ depth: 0, type: null, units }], start: { line: 0, offset: 6 }, end: { line: 0, offset: 6 } });
  assert.equal(dollar.lines[0].units.map(({ text }) => text).join(''), 'são $');
  const after = { ...dollar, lines: [{ ...dollar.lines[0], units: [...dollar.lines[0].units, ...lectureUnits('x$')] }], start: { line: 0, offset: 7 }, end: { line: 0, offset: 7 } };
  assert.equal(closeTypedLiteral(after), null);
  assert.equal(closeTypedDollar(paragraph('5 \\$', 3)), null);
  // "$x\$" stays as text, and the next dollar closes the equation with the \$ in its LaTeX.
  const append = (state, more) => {
    const all = [...state.lines[0].units, ...lectureUnits(more)];
    return { ...state, lines: [{ ...state.lines[0], units: all }], start: { line: 0, offset: all.length }, end: { line: 0, offset: all.length } };
  };
  const kept = closeTypedDollar(append({ lines: [{ depth: 0, type: null, units: [] }] }, '$x\\$'));
  assert.equal(kept.lines[0].units.map(({ text }) => text).join(''), '$x$');
  assert.equal(closeTypedLiteral(kept), null);
  assert.deepEqual(written(closeTypedLiteral(append(kept, '$'))).children, [node('code', ['x\\$'], { 'data-math': 'inline' })]);
  assert.deepEqual(written(typed('$$x$$')).children, [node('code', ['x'], { 'data-math': 'display' })]);
  // The button: the selected text becomes the LaTeX. Without LaTeX nothing is left.
  const inserted = insertRichMath(paragraph('o ganho A_v é', 8, 11));
  assert.deepEqual([markdown(inserted), inserted.start.offset], ['o ganho $A_v$ é', 8]);
  assert.equal(markdown(setRichMath(inserted, inserted.start, 'A_i', 'display', true)), 'o ganho $$A_i$$ é');
  assert.equal(markdown(setRichMath(inserted, inserted.start, ' ', 'inline', true)), 'o ganho  é');
  assert.equal(inlineToMarkdown(['x', node('code', ['y'], { 'data-math': 'inline' })]), 'x\\|$y$');
  const opened = openRichNode(paragraph('a $x$ b'), { line: 0, offset: 2 });
  assert.deepEqual([opened.start.offset, opened.end.offset], [3, 4]);
  assert.equal(markdown(opened), 'a $x$ b');
  const raw = lectureUnits('y^2', [], { raw: opened.lines[0].units[2].raw });
  const changed = { ...opened, lines: [{ ...opened.lines[0], units: opened.lines[0].units.toSpliced(3, 1, ...raw) }] };
  assert.deepEqual(written(changed).children, ['a ', node('code', ['y^2'], { 'data-math': 'inline' }), ' b']);
  assert.equal(richPlainText(paragraph('a **b** $x$', 0, 5)), 'a b $x$');
  assert.deepEqual(richWordAt(paragraph('o ação total'), { line: 0, offset: 4 }).end, { line: 0, offset: 6 });
});

test('Lecture: seleção só da quebra entre itens não tem marcas e junta os itens', () => {
  for (const [source, text, expected] of [['- A\n- B', 'X', 'AXB'], ['- \n- ', 'X', 'X']]) {
    const lines = richLinesOf(boxOf(source));
    const state = { lines, start: { line: 0, offset: lines[0].units.length }, end: { line: 1, offset: 0 } };
    assert.deepEqual(richMarksAt(state), []);
    assert.deepEqual(toggleRichMark(state, 'strong').lines, lines);
    const next = insertRichText(state, text, richMarksAt(state));
    assert.equal(next.lines.length, 1);
    assert.equal(next.lines[0].units.map(unit => unit.text ?? unit.char).join(''), expected);
  }
});
