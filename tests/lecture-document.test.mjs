import assert from 'node:assert/strict';
import { test } from 'node:test';
import { LECTURE_VERSION, LectureFormatError, serializeLecture, validateLecture } from '../assets/js/lecture/document.js';

const node = (tag, children, attrs = {}) => ({ tag, attrs, children });
const box = (...children) => node('div', [node('p', children)], { 'data-role': 'text' });
const lesson = () => ({
  version: LECTURE_VERSION, lang: 'pt-BR', title: 'Circuitos & sinais', slides: [{
    id: 'inicio', title: 'Introdução', objects: [
      { id: 'texto', content: box('Entre A < B e C > D. ', node('a', ['Próximo'], { href: '#exemplo' })) },
      { id: 'figura', content: node('img', [], { src: 'figuras/curva.png', alt: 'Curva "A"' }) },
    ],
  }, {
    id: 'exemplo', title: 'Exemplo', objects: [
      { id: 'comando', content: node('pre', [node('code', ["printf 'a\\n'\n  cat > arquivo\n"])]) },
      { id: 'nota', content: node('aside', [node('p', ['Nota docente.'])], { 'data-role': 'speaker-note' }) },
    ],
  }],
});

const diagnostic = (fn, code) => assert.throws(fn, error =>
  error instanceof LectureFormatError && error.code === code && typeof error.path === 'string');

test('L1 serializa o modelo em HTML semântico com ordem estável de atributos', () => {
  const data = lesson();
  const original = structuredClone(data);
  assert.equal(validateLecture(data), data);
  const html = serializeLecture(data);
  assert.deepEqual(data, original);
  assert.match(html, /<main data-eevl-lecture-version="1" lang="pt-BR">\n  <h1>Circuitos &amp; sinais<\/h1>/);
  assert.match(html, /A &lt; B e C &gt; D/);
  assert.match(html, /<img alt="Curva &quot;A&quot;" id="figura" src="figuras\/curva.png">/);
  assert.match(html, /<aside data-role="speaker-note" id="nota" hidden>/);
  data.slides[0].objects[1].content.attrs = { alt: 'Curva "A"', src: 'figuras/curva.png' };
  assert.equal(serializeLecture(data), html);
  assert.doesNotMatch(html, /<script|data:application|"slides":/i);
});

test('L1 mantém quebras, recuos e caracteres literais de comandos', () => {
  assert.ok(serializeLecture(lesson()).includes("<pre id=\"comando\"><code>printf &#39;a\\n&#39;\n  cat &gt; arquivo\n</code></pre>"));
});

test('L1 grava autoria e geometria sem alterar a ordem semântica dos objetos', () => {
  const data = lesson();
  data.author = 'Autora & colaborador';
  data.slides[0].objects[0].layout = { x: -12.25, y: 5, width: 520, height: 90, layer: 2 };
  const html = serializeLecture(data);
  assert.match(html, /data-author="Autora &amp; colaborador"/);
  assert.match(html, /<div data-layout-height="90" data-layout-layer="2" data-layout-width="520" data-layout-x="-12.25" data-layout-y="5" data-role="text" id="texto">/);
  assert.ok(html.indexOf('id="texto"') < html.indexOf('id="figura"'));
  data.slides[0].objects[0].layout.width = 0;
  diagnostic(() => validateLecture(data), 'invalid-layout');
});

test('L1 recusa versões desconhecidas, IDs repetidos entre objetos e slides e referências quebradas', () => {
  const newer = lesson();
  newer.version = 2;
  diagnostic(() => validateLecture(newer), 'unsupported-version');
  const duplicate = lesson();
  duplicate.slides[0].objects[0].id = 'exemplo';
  diagnostic(() => validateLecture(duplicate), 'duplicate-id');
  const dangling = lesson();
  dangling.slides.pop();
  diagnostic(() => validateLecture(dangling), 'broken-reference');
});

test('L1 recusa marcação fora da convenção e aceita imagens raster incorporadas', () => {
  const data = lesson();
  const img = data.slides[0].objects[1].content;
  img.attrs.src = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+aP1sAAAAASUVORK5CYII=';
  assert.equal(validateLecture(data), data);
  img.attrs.src = '../figuras/curva.png';
  diagnostic(() => validateLecture(data), 'invalid-image');
  img.attrs.src = 'figuras/curva.png';
  img.attrs.style = 'width: 100px';
  diagnostic(() => validateLecture(data), 'unsupported-attribute');
  delete img.attrs.style;
  data.slides[1].objects[0].content.children = ['Comando fora de code'];
  diagnostic(() => validateLecture(data), 'invalid-code');
});

test('Lecture: uma caixa de texto mistura parágrafos, subtítulos e listas, e nenhum deles é um objeto sozinho', () => {
  const data = lesson();
  const [object] = data.slides[0].objects;
  data.slides[0].objects[0].content = node('div', [node('p', ['Intro']), node('ul', [node('li', ['a', node('ol', [node('li', ['b'])])])]),
    node('p', []), node('h3', ['Fim']), node('ol', [node('li', ['c'])])], { 'data-role': 'text' });
  assert.match(serializeLecture(data), /<div data-role="text" id="texto">\n      <p>Intro<\/p>\n      <ul>\n        <li>a<ol>[\s\S]*<p><\/p>\n      <h3>Fim<\/h3>\n      <ol>/);
  for (const [content, code] of [
    [node('p', ['a']), 'unsupported-element'], [node('ul', [node('li', ['a'])]), 'unsupported-element'], [node('ol', []), 'unsupported-element'], [node('h3', ['a']), 'unsupported-element'],
    [node('div', ['a'], { 'data-role': 'text' }), 'unexpected-text'], [node('div', [], { 'data-role': 'text' }), 'invalid-text'],
    [node('div', [node('p', [])], { 'data-role': 'texto' }), 'invalid-attributes'], [node('div', [node('p', [])], { 'data-role': 'text', 'data-shape': 'box' }), 'invalid-attributes'],
    [node('div', [node('p', [])]), 'invalid-shape'], [node('div', [node('img', [], { alt: '', src: 'a.png' })], { 'data-role': 'text' }), 'unsupported-element'],
    [node('aside', ['a'], { 'data-role': 'speaker-note' }), 'unexpected-text'],
  ]) {
    object.content = content;
    diagnostic(() => validateLecture(data), code);
  }
});
