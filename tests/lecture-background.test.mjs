import assert from 'node:assert/strict';
import { test } from 'node:test';
import { lectureBackgroundImage, setLectureBackground } from '../assets/js/lecture/background.js';
import { serializeLecture, validateLecture } from '../assets/js/lecture/document.js';
import { nextLectureId } from '../assets/js/lecture/editor-state.js';
import { buildLecturePage } from '../assets/js/lecture/page.js';
import { LECTURE_THEMES, parseLectureTheme, resolveLectureTheme, serializeLectureTheme } from '../assets/js/lecture/theme.js';

const A = 'data:image/png;base64,QUFB';
const B = 'data:image/jpeg;base64,QkJC';
const lesson = (...themes) => ({
  version: 1, lang: 'pt-BR', title: 'Aula', slides: (themes.length ? themes : [null, null, null])
    .map((theme, index) => ({ id: `slide-${index + 1}`, title: 'Slide', objects: [], ...(theme ? { theme } : {}) })),
});
const shown = data => data.slides.map(slide => {
  const theme = resolveLectureTheme([data.theme, slide.theme]);
  return [theme.background, lectureBackgroundImage(data, theme)];
});
const apply = (data, choice, options) => { setLectureBackground(data, choice, options); validateLecture(data); return data; };

test('Lecture fundo: cor só em um slide ou em todos, inclusive nos que têm tema próprio', () => {
  const data = apply(lesson(null, { base: 'paper' }, { background: '#111111' }), { color: '#222222' }, { slideId: 'slide-1' });
  assert.deepEqual(shown(data).map(([color]) => color), ['#222222', LECTURE_THEMES.paper.background, '#111111']);
  apply(data, { color: '#fff6d6' });
  assert.deepEqual(shown(data), Array(3).fill(['#fff6d6', null]));
  assert.deepEqual([data.slides[1].theme.base, data.slides[2].theme], ['paper', undefined]);
});

test('Lecture fundo: a imagem entra uma vez no arquivo e sai quando ninguém a usa', () => {
  const data = apply(lesson(null, { base: 'board' }, null), { image: A });
  assert.deepEqual(shown(data).map(([, image]) => image), [A, A, A]);
  assert.equal(data.images.length, 1);
  assert.equal(serializeLecture(data).split(A).length, 2);
  assert.equal(buildLecturePage(data).split(A).length, 2);
  apply(data, { image: B }, { slideId: 'slide-3' });
  apply(data, { image: B }, { slideId: 'slide-1' });
  assert.deepEqual([shown(data).map(([, image]) => image), data.images.length], [[B, A, B], 2]);
  // A color on one slide hides the image of the lesson there.
  apply(data, { image: B });
  apply(data, { color: '#ffffff' }, { slideId: 'slide-1' });
  assert.deepEqual(shown(data).map(([, image]) => image), [null, B, B]);
  assert.equal(data.slides[0].theme.image, 'none');
  assert.deepEqual(data.images.map(({ src }) => src), [B]);
  assert.equal(nextLectureId(data, 'fundo') === data.images[0].id, false);
});

test('Lecture fundo: remover volta ao fundo do tema, em um slide ou em todos', () => {
  const data = apply(lesson(null, null), { image: A });
  apply(data, {}, { slideId: 'slide-1' });
  assert.deepEqual(shown(data), [['#ffffff', null], ['#ffffff', A]]);
  apply(data, { color: '#101010' });
  apply(data, {}, { slideId: 'slide-2' });
  assert.deepEqual(shown(data).map(([color]) => color), ['#101010', '#ffffff']);
  apply(data, {});
  assert.deepEqual(shown(data), [['#ffffff', null], ['#ffffff', null]]);
  assert.equal(data.images, undefined);
});

test('Lecture fundo: a primeira mudança registra o tema local de que ela depende', () => {
  const defaults = [{ base: 'eevl-dark' }, { accent: '#ff0000' }];
  assert.deepEqual(apply(lesson(), { image: A }, { defaults }).theme, { base: 'eevl-dark', accent: '#ff0000', image: 'fundo-1' });
  assert.equal(apply(lesson(), { color: '#000000' }, { defaults, slideId: 'slide-2' }).slides[1].theme.base, 'eevl-dark');
});

test('Lecture fundo: aulas antigas não mudam e entradas fora do contrato são recusadas', () => {
  assert.doesNotMatch(serializeLecture(lesson()), /<img|data-theme|data-role/);
  const html = serializeLecture(apply(lesson(), { image: A }));
  assert.match(html, /<main [^>]*data-theme-image="fundo-1">/);
  assert.match(html, /\n {2}<img alt="" data-role="background" hidden id="fundo-1" src="data:image\/png;base64,QUFB">\n<\/main>/);
  for (const src of ['javascript:alert(1)', 'https://exemplo.br/a.png', '../a.png', 'data:text/html;base64,QUFB', 'a.png");color:red', 'data:image/png;base64,QUFB") , url("x']) {
    assert.throws(() => validateLecture({ ...lesson(), images: [{ id: 'fundo-1', src }] }), { code: 'invalid-image' }, src);
  }
  validateLecture({ ...lesson(), theme: { image: 'fundo-1' }, images: [{ id: 'fundo-1', src: 'imagens/fundo.jpg' }] });
  assert.throws(() => validateLecture({ ...lesson(), theme: { image: 'url(x)' } }), { code: 'invalid-theme' });
  assert.throws(() => validateLecture({ ...lesson(), theme: { image: 'fundo-9' } }), { code: 'broken-reference' });
  assert.throws(() => validateLecture({ ...lesson(), theme: { image: 'slide-1' } }), { code: 'broken-reference' });
  assert.throws(() => validateLecture({ ...lesson(), images: [{ id: 'slide-1', src: A }] }), { code: 'duplicate-id' });
  assert.throws(() => validateLecture({ ...lesson(), images: [{ id: 'none', src: A }] }), { code: 'invalid-id' });
  // The image belongs to the lesson: it does not go to the theme file.
  const file = serializeLectureTheme('Curso', { base: 'paper', image: 'fundo-1' });
  assert.deepEqual(parseLectureTheme(file).theme, { base: 'paper' });
  assert.throws(() => parseLectureTheme(file.replace('"base": "paper"', '"image": "fundo-1"')), TypeError);
});
