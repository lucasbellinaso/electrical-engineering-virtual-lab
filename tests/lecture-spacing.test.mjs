import assert from 'node:assert/strict';
import { test } from 'node:test';
import { validateLecture } from '../assets/js/lecture/document.js';
import { blankLecture } from '../assets/js/lecture/editor-state.js';
import { buildLecturePage } from '../assets/js/lecture/page.js';

test('Lecture: espaço entre linhas e posição na altura, na caixa de texto e na forma', () => {
  const lesson = attrs => {
    const data = blankLecture('pt-BR', 'Aula', 'Início');
    const children = [{ tag: 'p', attrs: {}, children: ['a'] }];
    data.slides[0].objects.push({ id: 'caixa', content: { tag: 'div', attrs: { 'data-role': 'text', ...attrs }, children } });
    data.slides[0].objects.push({ id: 'forma', layout: { x: 10, y: 10, width: 200, height: 100, layer: 0 }, content: { tag: 'div', attrs: { 'data-shape': 'box', ...attrs }, children } });
    return data;
  };
  const data = lesson({ 'data-spacing': '1.5', 'data-valign': 'bottom' });
  validateLecture(data);
  const page = buildLecturePage(data);
  assert.equal(page.match(/<div [^>]*data-spacing="1\.5"/g).length >= 2, true);
  assert.throws(() => validateLecture(lesson({ 'data-spacing': '3' })));
  assert.throws(() => validateLecture(lesson({ 'data-valign': 'center' })));
});
