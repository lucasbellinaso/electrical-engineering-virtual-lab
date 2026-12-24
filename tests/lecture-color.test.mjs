import assert from 'node:assert/strict';
import { test } from 'node:test';
import { validateLecture } from '../assets/js/lecture/document.js';
import { blankLecture } from '../assets/js/lecture/editor-state.js';
import { richLinesOf, setRichFont, setRichLines } from '../assets/js/lecture/rich-text.js';
import { inlineToMarkdown, markdownToInline } from '../assets/js/lecture/text.js';

test('Lecture: cor e marca-texto no campo de texto, ida e volta', () => {
  const source = 'um [dois]{color=red highlight=yellow} e [três]{size=24 color=accent} [quatro]{highlight=green}';
  assert.equal(inlineToMarkdown(markdownToInline(source)), source);
  for (const other of ['[a]{color=crimson}', '[a]{highlight=red}', '[a]{ color=red}', '[a]{color=red  highlight=yellow}', '[a]{}']) {
    assert.equal(markdownToInline(other).some(child => child.tag === 'span'), false, other);
  }
});

test('Lecture: a cor pode ser da caixa; o marca-texto fica sempre nos trechos', () => {
  const content = { tag: 'div', attrs: { 'data-role': 'text' }, children: [{ tag: 'p', attrs: {}, children: ['abc'] }] };
  const lines = richLinesOf(content);
  const all = { lines, box: {}, start: { line: 0, offset: 0 }, end: { line: 0, offset: 3 } };
  const colored = setRichFont(all, 'color', 'blue');
  assert.equal(colored.box.color, 'blue');
  const marked = setRichFont(all, 'highlight', 'yellow');
  assert.deepEqual(marked.box, {});
  setRichLines(content, marked.lines);
  assert.deepEqual(content.children[0].children, [{ tag: 'span', attrs: { 'data-highlight': 'yellow' }, children: ['abc'] }]);
  const lesson = attrs => {
    const data = blankLecture('pt-BR', 'Aula', 'Início');
    data.slides[0].objects.push({ id: 'caixa', content: { ...content, attrs: { 'data-role': 'text', ...attrs } } });
    return data;
  };
  validateLecture(lesson({ 'data-color': 'teal' }));
  assert.throws(() => validateLecture(lesson({ 'data-highlight': 'yellow' })));
  assert.throws(() => validateLecture(lesson({ 'data-color': '#123456' })));
});
