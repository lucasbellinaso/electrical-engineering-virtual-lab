import assert from 'node:assert/strict';
import { test } from 'node:test';
import { ARROW_END_STYLES, canvasDrawingDescriptor } from '../assets/js/editor/drawing.js';
import { LectureFormatError, serializeLecture, validateLecture } from '../assets/js/lecture/document.js';
import { blankLecture } from '../assets/js/lecture/editor-state.js';
import { buildLecturePage } from '../assets/js/lecture/page.js';
import {
  LECTURE_SHAPE_DEFAULTS, LECTURE_SHAPE_OPTIONS, lectureLineEnds, lectureLineLayout, lectureShapeProblem,
} from '../assets/js/lecture/shape.js';

const layout = { x: 10, y: 20, width: 200, height: 80, layer: 0 };
const lesson = (attrs, children = [], place = layout) => {
  const data = blankLecture('pt-BR', 'Aula', 'Início');
  data.slides[0].objects.push({ id: 'forma', content: { tag: 'div', attrs, children }, ...(place ? { layout: place } : {}) });
  return data;
};

test('Lecture L4: nomes e padrões das formas seguem os desenhos do Canvas', () => {
  const { params } = canvasDrawingDescriptor;
  assert.deepEqual(LECTURE_SHAPE_OPTIONS['arrow-end'], ARROW_END_STYLES);
  assert.deepEqual(LECTURE_SHAPE_OPTIONS['stroke-style'], params.strokeStyle.options);
  for (const [name, key] of [['stroke-width', 'strokeWidth'], ['corner-radius', 'cornerRadius'], ['opacity', 'opacity'],
    ['arrow-start', 'arrowStart'], ['arrow-end', 'arrowEnd'], ['fill', 'fill']]) {
    assert.equal(LECTURE_SHAPE_DEFAULTS[name], String(params[key].default), name);
  }
});

test('Lecture L4: forma em HTML semântico, com rótulo e posição', () => {
  const html = serializeLecture(lesson({ 'data-shape': 'box', 'data-fill': 'surface' }, ['Servidor ', { tag: 'strong', attrs: {}, children: ['NFS'] }]));
  assert.match(html, /<div data-fill="surface" data-layout-height="80" [^>]*data-shape="box" id="forma">Servidor <strong>NFS<\/strong><\/div>/);
});

test('Lecture L4: recusa formas fora do contrato', () => {
  for (const [attrs, name] of [
    [{}, 'data-shape'], [{ 'data-shape': 'star' }, 'data-shape'], [{ 'data-shape': 'box', 'data-stroke': 'red' }, 'data-stroke'],
    [{ 'data-shape': 'box', 'data-stroke': 'none' }, 'data-stroke'], [{ 'data-shape': 'box', 'data-fill': 'url(#a)' }, 'data-fill'],
    [{ 'data-shape': 'line', 'data-stroke-width': '0' }, 'data-stroke-width'], [{ 'data-shape': 'line', 'data-opacity': '1.5' }, 'data-opacity'],
    [{ 'data-shape': 'arrow', 'data-direction': 'diagonal' }, 'data-direction'], [{ 'data-shape': 'arrow', 'data-arrow-end': 'toString' }, 'data-arrow-end'],
  ]) {
    assert.equal(lectureShapeProblem(attrs)?.name, name);
    assert.throws(() => validateLecture(lesson(attrs)), error => error instanceof LectureFormatError && error.code === 'invalid-shape');
  }
  assert.throws(() => validateLecture(lesson({ 'data-shape': 'box', style: 'x' })), { code: 'unsupported-attribute' });
  assert.throws(() => validateLecture(lesson({ 'data-shape': 'box' }, [], null)), { code: 'invalid-layout' });
  assert.throws(() => validateLecture(lesson({ 'data-shape': 'box' }, [{ tag: 'img', attrs: { alt: '', src: 'a.png' }, children: [] }])), { code: 'unsupported-element' });
  // The text of a shape takes blocks, but not blocks mixed with loose text.
  assert.throws(() => validateLecture(lesson({ 'data-shape': 'box' }, [{ tag: 'p', attrs: {}, children: ['a'] }, 'solto'])), { code: 'invalid-text' });
});

test('Lecture L4: pontas da linha e caixa são equivalentes nas oito direções', () => {
  const from = { x: 100, y: 100 };
  for (const [dx, dy, direction] of [[40, 0, 'right'], [-40, 0, 'left'], [0, 30, 'down'], [0, -30, 'up'],
    [40, 30, 'right-down'], [40, -30, 'right-up'], [-40, 30, 'left-down'], [-40, -30, 'left-up']]) {
    const to = { x: from.x + dx, y: from.y + dy };
    const result = lectureLineLayout(from, to);
    assert.equal(result.direction, direction);
    assert.ok(LECTURE_SHAPE_OPTIONS.direction.includes(direction));
    assert.ok(result.box.width > 0 && result.box.height > 0);
    assert.deepEqual(lectureLineEnds(result.box, direction), [from, to]);
  }
  assert.equal(lectureLineLayout(from, { ...from }), null);
});

test('Lecture L4: o desenho incorporado é autocontido', () => {
  const [, script] = /<script[^>]*>([\s\S]*?)<\/script>/.exec(buildLecturePage(lesson({ 'data-shape': 'arrow' })));
  const source = script.slice(script.lastIndexOf(', {}, ') + 6, script.lastIndexOf(', function cropLectureImage'));
  const nodes = [];
  const make = tag => ({ tag, attributes: {}, style: { setProperty() {} }, setAttribute(name, value) { this.attributes[name] = value; }, append(...items) { nodes.push(...items); } });
  const element = {
    ownerDocument: { createElementNS: (_, tag) => make(tag) }, textContent: '', querySelector: () => null, prepend() {},
    getAttribute: name => ({ 'data-shape': 'arrow' })[name] ?? null,
  };
  new Function(`return ${source}`)()(element, 200, 16);
  assert.deepEqual(nodes.map(({ tag }) => tag), ['line', 'line', 'path']);
  const [, tip] = /L (\S+ \S+) L/.exec(nodes[2].attributes.d);
  assert.equal(tip, '200 8');
});

test('Lecture L4: imagem SVG entra só como imagem', () => {
  const data = blankLecture('pt-BR', 'Aula', 'Início');
  const image = src => ({ tag: 'img', attrs: { alt: '', src }, children: [] });
  data.slides[0].objects.push({ id: 'figura', content: image('data:image/svg+xml;base64,PHN2Zy8+') });
  validateLecture(data);
  data.slides[0].objects[0].content = image('figuras/circuito.svg');
  validateLecture(data);
  for (const src of ['data:image/svg+xml,<svg onload=alert(1)>', 'data:text/html;base64,PHN2Zy8+', 'https://a.example/b.svg', 'a.svg#x']) {
    data.slides[0].objects[0].content = image(src);
    assert.throws(() => validateLecture(data), { code: 'invalid-image' });
  }
});

test('Lecture L4: o texto da forma é uma caixa de texto, com parágrafos, listas e alinhamento', async () => {
  const { isLectureShapeBlocks } = await import('../assets/js/lecture/text.js');
  const { richLinesOf, setRichLines } = await import('../assets/js/lecture/rich-text.js');
  const node = (tag, children, attrs = {}) => ({ tag, attrs, children });
  const blocks = [node('p', ['Título'], { 'data-align': 'left' }), node('ul', [node('li', ['um']), node('li', ['dois'])])];
  const data = lesson({ 'data-shape': 'ellipse', 'data-fill': 'surface' }, blocks);
  assert.doesNotThrow(() => validateLecture(data));
  const html = serializeLecture(data);
  assert.match(html, /<div [^>]*data-shape="ellipse"[^>]*>\s*<p data-align="left">Título<\/p>\s*<ul>\s*<li>um<\/li>/);
  const [content] = [data.slides[0].objects.at(-1).content];
  assert.equal(isLectureShapeBlocks(content), true);
  const lines = richLinesOf(content);
  assert.deepEqual(lines.map(({ type, depth }) => [type, depth]), [['p', 0], ['ul', 0], ['ul', 0]]);
  // Alone and plain, the paragraph goes back to the text of the shape, as in the files that already exist.
  setRichLines(content, [{ depth: 0, type: 'p', units: [...'Servidor'].map(text => ({ text, marks: [] })) }]);
  assert.deepEqual(content.children, ['Servidor']);
  setRichLines(content, [{ depth: 0, type: 'p', align: 'right', units: [...'Servidor'].map(text => ({ text, marks: [] })) }]);
  assert.equal(content.children[0].tag, 'p');
  assert.equal(content.children[0].attrs['data-align'], 'right');
});
