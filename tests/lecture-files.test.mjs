import assert from 'node:assert/strict';
import test from 'node:test';
import { isLectureSimulation, lectureCodeOfText, lectureFileBytes, lectureFileKind, lectureFileProblem, lectureTableOfText, refreshLectureContent } from '../assets/js/lecture/files.js';
import { serializeLecture, validateLecture } from '../assets/js/lecture/document.js';
import { addLectureCopies } from '../assets/js/lecture/objects.js';

const hash = 'a'.repeat(64);
const file = { from: 'folder', path: 'Aula 1/dados.csv', hash };
const texts = table => table.children.flatMap(section => section.children.map(row => row.children.map(cell => cell.children.join(''))));
const lesson = object => ({ version: 1, lang: 'pt-BR', title: 'A', slides: [{ id: 'slide-1', title: 'S', objects: [object] }] });

test('the name of a file says what it becomes on the slide', () => {
  assert.deepEqual(['a.PNG', 'b.evlm', 'c.CIR', 'd.csv', 'e.m', 'f.pdf', 'g'].map(lectureFileKind), ['image', 'fastsim', 'spice', 'table', 'code', null, null]);
  assert.deepEqual(['a.png', 'b.json', 'c.asc'].map(isLectureSimulation), [false, true, true]);
});

test('a delimited text becomes a table with its fields as written', () => {
  assert.deepEqual(texts(lectureTableOfText('\uFEFFt;v\r\n0,10;"a;b"\r\n1\r\n')), [['t', 'v'], ['0,10', 'a;b'], ['1', '']]);
  assert.deepEqual(texts(lectureTableOfText('nome,valor médio\nR um,2')), [['nome', 'valor médio'], ['R um', '2']]);
  assert.deepEqual(texts(lectureTableOfText('tensão média\n1,5')), [['tensão média'], ['1,5']]);
  assert.throws(() => lectureTableOfText(' \n'), { code: 'file-empty' });
  assert.throws(() => lectureTableOfText('1,2\n'.repeat(31)), { code: 'file-table-size' });
  assert.throws(() => lectureTableOfText('1,'.repeat(12)), { code: 'file-table-size' });
  assert.throws(() => lectureTableOfText('1,2\n'.repeat(300000)), { code: 'file-table-size' }, 'A large file is refused without an error of the machine');
});

test('a code keeps its lines and has a limit', () => {
  assert.equal(lectureCodeOfText('\uFEFFa = 1;\r\n  b = 2;\n\n').children[0].children[0], 'a = 1;\n  b = 2;');
  assert.throws(() => lectureCodeOfText('x'.repeat(20001)), { code: 'file-code-size' });
});

test('an update keeps what was chosen in the editor', () => {
  const image = { tag: 'img', attrs: { src: 'data:old', alt: 'Onda', 'data-crop': 'box' }, children: [] };
  assert.deepEqual(refreshLectureContent(image, { tag: 'img', attrs: { src: 'data:new', alt: '' }, children: [] }).attrs, { src: 'data:new', alt: 'Onda', 'data-crop': 'box' });
  const before = lectureTableOfText('a,b\n1,2');
  before.attrs = { 'data-borders': 'rules', 'data-columns': '70 30' };
  before.children[1].children[0].children[1].attrs['data-fill'] = 'accent';
  const same = refreshLectureContent(before, lectureTableOfText('a,b\n3,4\n5,6'));
  assert.deepEqual(same.attrs, { 'data-borders': 'rules', 'data-columns': '70 30' });
  assert.deepEqual(texts(same), [['a', 'b'], ['3', '4'], ['5', '6']]);
  assert.deepEqual(same.children[1].children.map(row => row.children[1].attrs['data-fill']), ['accent', 'accent'], 'A new row has the look of the first one');
  assert.deepEqual(refreshLectureContent(before, lectureTableOfText('a,b,c\n1,2,3')).attrs, { 'data-borders': 'rules' }, 'The widths are of the old columns');
  // Joined cells: the grid is not the one of the file.
  before.children[1].children[0].children.pop();
  assert.doesNotThrow(() => validateLecture(lesson({ id: 't', content: refreshLectureContent(before, lectureTableOfText('a,b\n1,2')), file })));
});

test('the link is checked, written and copied with its object', () => {
  const object = { id: 'tabela-1', content: lectureTableOfText('a,b\n1,2'), file };
  assert.match(serializeLecture(lesson(object)), new RegExp(`<table data-file="Aula 1/dados.csv" data-file-from="folder" data-file-hash="${hash}" id="tabela-1">`));
  for (const wrong of [{ ...file, path: '../x.csv' }, { ...file, path: 'x.csv' }, { ...file, hash: 'x' }, { ...file, from: 'web' }, { from: 'folder', path: 'a/b' }, null]) {
    assert.ok(lectureFileProblem(wrong));
    assert.throws(() => validateLecture(lesson({ ...object, file: wrong })), { code: 'invalid-file' });
  }
  assert.equal(lectureFileProblem({ from: 'fast-sim', path: 'planta.evlm', hash }), null);
  assert.throws(() => validateLecture(lesson({ id: 'x', content: { tag: 'blockquote', attrs: {}, children: [{ tag: 'p', attrs: {}, children: ['x'] }] }, file })), { code: 'invalid-file' });
  const model = lesson(object);
  const [id] = addLectureCopies(model, 'slide-1', [object]);
  assert.deepEqual(model.slides[0].objects.find(item => item.id === id).file, file);
});

test('the hash of a circuit also covers the files that it reads', () => {
  const main = new TextEncoder().encode('RC').buffer;
  const bytes = files => [...lectureFileBytes(main, files)].join();
  assert.equal(bytes({}), [...new Uint8Array(main)].join());
  assert.notEqual(bytes({ 'a.lib': '1' }), bytes({ 'a.lib': '2' }));
  assert.notEqual(bytes({ 'a.lib': '1' }), bytes({ 'b.lib': '1' }));
  assert.equal(bytes({ 'a.lib': '1', 'b.lib': '2' }), bytes({ 'b.lib': '2', 'a.lib': '1' }));
});
