import assert from 'node:assert/strict';
import test from 'node:test';
import { blankLecture } from '../assets/js/lecture/editor-state.js';
import { validateLecture } from '../assets/js/lecture/document.js';
import { findLecture, replaceLecture } from '../assets/js/lecture/find.js';

function lesson() {
  const document = blankLecture('pt-BR', 'Aula', 'Tensão e corrente');
  document.slides[0].objects.push({ id: 'texto', content: { tag: 'div', attrs: { 'data-role': 'text' }, children: [
    { tag: 'p', attrs: {}, children: ['A ten', { tag: 'strong', attrs: {}, children: ['são'] }, ' de saída: tensão.'] },
    { tag: 'ul', attrs: {}, children: [{ tag: 'li', attrs: {}, children: [{ tag: 'code', attrs: { 'data-math': 'inline' }, children: ['tensao'] }, ' Tensão'] }] },
  ] } });
  return document;
}

test('finds across formats, lines and case, and leaves equations out', () => {
  assert.deepEqual(findLecture(lesson(), 'tensão').map(({ object, field, nth }) => [object, field, nth]),
    [[null, 'title', 0], ['texto', 'object', 0], ['texto', 'object', 1], ['texto', 'object', 2]]);
  assert.equal(findLecture(lesson(), 'tensão', { matchCase: true }).length, 2);
  assert.equal(findLecture(lesson(), 'tensao').length, 0);
  assert.equal(findLecture(lesson(), 'saída: tensão. Tensão').length, 0);
  assert.equal(findLecture(lesson(), '.').length, 1);
});

test('replaces all or one, keeping the format of the start', () => {
  const all = lesson();
  assert.equal(replaceLecture(all, 'tensão', 'voltagem', {}), 4);
  validateLecture(all);
  assert.equal(all.slides[0].title, 'voltagem e corrente');
  const [line] = all.slides[0].objects.at(-1).content.children;
  assert.deepEqual(line.children, ['A voltagem', ' de saída: voltagem.']);
  const one = lesson();
  assert.equal(replaceLecture(one, 'são', 'SÃO', { matchCase: true }, 1), 1);
  assert.deepEqual(one.slides[0].objects.at(-1).content.children[0].children[1].children, ['SÃO']);
  const inside = lesson();
  replaceLecture(inside, 'nsã', '-', {}, 1);
  assert.deepEqual(inside.slides[0].objects.at(-1).content.children[0].children.slice(0, 2), ['A te-', { tag: 'strong', attrs: {}, children: ['o'] }]);
});
