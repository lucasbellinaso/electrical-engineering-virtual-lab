import assert from 'node:assert/strict';
import { test } from 'node:test';
import { blankLecture, createLectureEditor, lectureNodeAt, lectureTextPaths, nextLectureId } from '../assets/js/lecture/editor-state.js';

const blank = () => blankLecture('pt-BR', 'Fundamentos de Sistemas Distribuídos', 'Mapa');
const title = value => model => { model.title = value; };

test('Lecture L2: edição de texto agrupada, desfazer/refazer e revisão salva', () => {
  const editor = createLectureEditor(blank());
  editor.change(title('A'), 'title');
  editor.change(title('Aula'), 'title');
  editor.endGroup();
  editor.change(title('Aula 1'), 'title');
  editor.markSaved();
  assert.equal(editor.dirty, false);
  editor.undo();
  assert.equal(editor.model.title, 'Aula');
  assert.equal(editor.dirty, true);
  editor.undo();
  assert.equal(editor.model.title, blank().title);
  editor.redo();
  editor.redo();
  assert.equal(editor.dirty, false);
  editor.undo();
  editor.change(title('Outra aula'));
  assert.equal(editor.canRedo, false);
});

test('Lecture L2: rejeição não altera a revisão, os IDs ou o histórico', () => {
  const editor = createLectureEditor(blank());
  editor.change(model => model.slides.push({ id: nextLectureId(model, 'slide'), title: 'Outro slide', objects: [] }));
  const version = editor.revision;
  assert.throws(() => editor.change(model => { model.slides[1].id = 'slide-1'; }), { code: 'duplicate-id' });
  assert.equal(editor.revision, version);
  assert.equal(editor.model.slides[1].id, 'slide-2');
  const mutableCopy = editor.model;
  mutableCopy.title = 'Descarte';
  assert.equal(editor.model.title, blank().title);
  editor.open(blank());
  assert.equal(editor.canUndo, false);
  assert.equal(editor.dirty, false);
});

test('Lecture L2: edição de segmento preserva marcação e conteúdo adjacente', () => {
  const content = { tag: 'p', attrs: {}, children: [
    { tag: 'strong', attrs: {}, children: ['Evento:'] }, ' atualização ',
    { tag: 'code', attrs: {}, children: ['perdida'] },
  ] };
  assert.deepEqual(lectureTextPaths(content), [
    { path: [0, 0], value: 'Evento:' }, { path: [1], value: ' atualização ' }, { path: [2, 0], value: 'perdida' },
  ]);
  lectureNodeAt(content, [2]).children[0] = 'recuperada';
  assert.deepEqual(content.children[0], { tag: 'strong', attrs: {}, children: ['Evento:'] });
  assert.equal(content.children[2].tag, 'code');
});
