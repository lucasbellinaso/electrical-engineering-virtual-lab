import assert from 'node:assert/strict';
import { test } from 'node:test';
import { LectureFormatError, serializeLecture, validateLecture } from '../assets/js/lecture/document.js';
import { nextLectureId } from '../assets/js/lecture/editor-state.js';
import { lectureIds, lectureNumbers, lectureReference, lectureSlideNumber } from '../assets/js/lecture/numbering.js';
import { isLecturePlaceholder } from '../assets/js/lecture/layouts.js';
import {
  addLectureSection, isReferencesSlide, moveLectureSection, removeLectureSlide, repairLectureEquations, setLectureNumbering, syncLectureReferences,
} from '../assets/js/lecture/numbering-edit.js';
import { addLectureCopies, adoptLectureContent, duplicateLectureSlide } from '../assets/js/lecture/objects.js';
import { appendLectureReference, insertRichLines, insertRichReference, richLinesOf, richPlainText, setRichMath } from '../assets/js/lecture/rich-text.js';
import { lectureSourceLink, lectureSourcesFromBibtex, lectureSourceText } from '../assets/js/lecture/sources.js';
import { boxToMarkdown, linesToMarkdown, markdownToLines, setBoxMarkdown } from '../assets/js/lecture/text-box.js';

const addLectureCopy = (lesson, slide, source, ...rest) => addLectureCopies(lesson, slide, [source], ...rest)[0];
const node = (tag, children, attrs = {}) => ({ tag, attrs, children });
const equation = (latex, id, shown = true) => node('code', [latex], { 'data-math': 'display', ...(id ? { id } : {}), ...(id && shown ? { 'data-number': '' } : {}) });
const box = (...children) => node('div', [node('p', children)], { 'data-role': 'text' });
const place = (x, y, height = 60) => ({ x, y, width: 400, height, layer: 0 });
const lesson = () => ({
  version: 1, lang: 'pt-BR', title: 'Aula', slides: [
    { id: 'slide-1', title: '', layout: 'cover', objects: [] },
    { id: 'slide-2', title: 'Um', objects: [{ id: 'texto-1', content: box('Ver ', lectureReference('eq-2'), ', ', lectureReference('slide-3'), ', ', lectureReference('secao-1')) }, { id: 'texto-2', content: box(equation('a', 'eq-1')) }] },
    { id: 'slide-3', title: 'Dois', section: { id: 'secao-1', title: 'Parte <b>' }, objects: [{ id: 'texto-3', content: box(equation('b', 'eq-2'), equation('c')) }] },
  ],
});
const text = (model, id) => lectureNumbers(model).targets.get(id)?.text;
const markdown = source => { const content = box(); setBoxMarkdown(content, source); return content; };

test('Numeração: contínua ou por seção, e referências pelo ID', () => {
  const model = lesson();
  validateLecture(model);
  assert.deepEqual(['eq-1', 'eq-2', 'slide-3', 'secao-1'].map(id => text(model, id)), ['(1)', '(2)', '3', '1']);
  setLectureNumbering(model, 'equations', 'section');
  assert.deepEqual(['eq-1', 'eq-2'].map(id => text(model, id)), ['(1)', '(1.1)'], 'Antes da primeira seção não há prefixo');
  model.slides.push(model.slides.splice(1, 1)[0]);
  assert.deepEqual(['eq-1', 'eq-2', 'slide-3'].map(id => text(model, id)), ['(1.2)', '(1.1)', '2']);
  setLectureNumbering(model, 'equations', null);
  assert.equal(Object.hasOwn(model, 'numbering'), false);
});

test('Numeração: a ordem no slide é de cima para baixo e da esquerda para a direita', () => {
  const model = lesson();
  model.slides[1].objects = [
    { id: 'c', content: box(equation('c', 'eq-c')), layout: place(0, 300) }, { id: 'b', content: box(equation('b', 'eq-b')), layout: place(450, 96) },
    { id: 'a', content: box(equation('a', 'eq-a')), layout: place(0, 100) },
    { id: 'n', content: node('aside', [node('p', [equation('n', 'eq-n')])], { 'data-role': 'speaker-note' }) },
  ];
  assert.deepEqual(['eq-a', 'eq-b', 'eq-c', 'eq-n'].map(id => text(model, id)), ['(1)', '(2)', '(3)', undefined]);
  delete model.slides[1].objects[0].layout;
  assert.deepEqual(['eq-c', 'eq-b', 'eq-a'].map(id => text(model, id)), ['(1)', '(2)', '(3)'], 'No fluxo vale a ordem do arquivo');
});

test('Numeração: número do slide, formato e capa', () => {
  const model = lesson();
  assert.equal(lectureSlideNumber(model, 1), null);
  setLectureNumbering(model, 'slides', 'n/total');
  assert.deepEqual([0, 1].map(at => lectureSlideNumber(model, at)), ['1/3', '2/3']);
  setLectureNumbering(model, 'cover', 'hidden');
  setLectureNumbering(model, 'slides', 'n');
  assert.deepEqual([0, 1].map(at => lectureSlideNumber(model, at)), [null, '2']);
});

test('Numeração: o arquivo leva os números escritos, e o modelo não muda', () => {
  const model = lesson();
  model.sources = [{ id: 'fonte-1', title: 'T "x"', link: 'https://a.b/?a=1&b=2' }];
  model.slides[2].objects[0].content.children.push(node('p', [lectureReference('fonte-1'), lectureReference('nada')]));
  const before = structuredClone(model);
  const html = serializeLecture(model);
  assert.deepEqual(model, before);
  assert.match(html, /<a data-ref="eq-2" href="#eq-2">\(2\)<\/a>, <a data-ref="slide-3" href="#slide-3">3<\/a>, <a data-ref="secao-1" href="#slide-3">1<\/a>/);
  assert.match(html, /<code data-math="display" data-number="\(2\)" id="eq-2">b<\/code><code data-math="display">c<\/code>/);
  assert.match(html, /<section data-section="secao-1" data-section-title="Parte &lt;b&gt;" id="slide-3">/);
  assert.match(html, /<a data-ref="fonte-1" href="https:\/\/a\.b\/\?a=1&amp;b=2">\[1\]<\/a><a data-missing="" data-ref="nada">\?\?<\/a>/);
  assert.match(html, /<p data-title="T &quot;x&quot;" data-link="https:\/\/a\.b\/\?a=1&amp;b=2" data-role="source" hidden id="fonte-1"><\/p>/);
});

test('Numeração: validação estrita', () => {
  const fails = (change, code) => { const model = lesson(); change(model); assert.throws(() => validateLecture(model), error => error instanceof LectureFormatError && error.code === code, code); };
  const content = model => model.slides[1].objects[0].content.children[0].children;
  fails(model => { model.numbering = {}; }, 'invalid-model');
  fails(model => { model.numbering = { slides: 'x' }; }, 'invalid-number');
  fails(model => { content(model).push(equation('x', 'eq-1')); }, 'duplicate-id');
  fails(model => { content(model).push(equation('x', 'slide-1')); }, 'duplicate-id');
  fails(model => { content(model).push(node('code', ['x'], { 'data-math': 'inline', id: 'eq-9' })); }, 'invalid-number');
  fails(model => { content(model).push(node('code', ['x'], { 'data-math': 'display', 'data-number': '' })); }, 'invalid-number');
  fails(model => { content(model).push(node('code', ['x'], { 'data-math': 'display', id: 'eq-9', 'data-number': '(7)' })); }, 'invalid-number');
  fails(model => { content(model).push(node('a', ['7'], { 'data-ref': 'eq-1' })); }, 'invalid-reference');
  fails(model => { content(model).push(node('a', [], { 'data-ref': 'eq-1', href: 'https://a.b' })); }, 'invalid-reference');
  fails(model => { content(model).push(node('a', [lectureReference('eq-1')], { href: 'https://a.b' })); }, 'unsupported-element');
  fails(model => { model.slides[1].section = { id: 'secao-1', title: 'x' }; }, 'duplicate-id');
  fails(model => { model.sources = [{ id: 'f', title: 'x', link: 'javascript:alert(1)' }]; }, 'invalid-link');
  fails(model => { model.sources = [{ id: 'f', title: ' ' }]; }, 'invalid-text');
});

test('Numeração: o ID de um alvo apagado não é dado a outro', () => {
  const model = lesson();
  model.slides[2].objects = [];
  assert.deepEqual(lectureNumbers(model).broken, [{ id: 'eq-2', slideId: 'slide-2', objectId: 'texto-1' }]);
  assert.equal(nextLectureId(model, 'eq'), 'eq-3');
});

test('Numeração: cópias têm IDs próprios, e as referências de dentro seguem a cópia', () => {
  const model = lesson();
  model.slides[1].objects[0].content.children[0].children.push(lectureReference('eq-1'));
  const id = duplicateLectureSlide(model, 'slide-2');
  validateLecture(model);
  const copy = model.slides.find(slide => slide.id === id);
  assert.deepEqual(copy.objects[0].content.children[0].children.filter(item => item.tag).map(({ attrs }) => attrs['data-ref']), ['eq-2', 'slide-3', 'secao-1', 'eq-3']);
  assert.equal(copy.objects[1].content.children[0].children[0].attrs.id, 'eq-3');
  duplicateLectureSlide(model, 'slide-3');
  assert.equal(validateLecture(model).slides.filter(({ section }) => section).length, 1, 'A cópia não começa outra seção');

  // Cut and pasted: the same equation. Pasted again: another one. From another lesson: always another one, and without targets.
  const other = lesson();
  const [cut] = other.slides[2].objects.splice(0, 1);
  addLectureCopy(other, 'slide-1', cut);
  assert.deepEqual([text(other, 'eq-2'), lectureNumbers(other).broken.length], ['(1)', 0]);
  addLectureCopy(other, 'slide-1', cut);
  validateLecture(other);
  addLectureCopy(other, 'slide-1', { id: 'x', content: box(equation('z', 'eq-9'), lectureReference('eq-9'), lectureReference('eq-1')) }, null, { foreign: true });
  validateLecture(other);
  const last = other.slides[0].objects.at(-1).content.children[0].children;
  assert.equal(last[1].attrs['data-ref'], last[0].attrs.id);
  assert.notEqual(last[2].attrs['data-ref'], 'eq-1');
  assert.equal(lectureNumbers(other).broken.length, 1);
});

test('Numeração: IDs repetidos no campo de texto são trocados, e os sem uso saem', () => {
  const model = lesson();
  model.slides[1].objects[0].content = box(equation('x', 'eq-1'), equation('y', 'slide-1'), equation('z', 'eq-8', false));
  repairLectureEquations(model);
  validateLecture(model);
  const ids = lectureIds(model);
  assert.equal(new Set(ids).size, ids.length);
  assert.equal(ids.includes('eq-8'), false);
});

test('Numeração: seções movidas, slide inicial excluído', () => {
  const model = lesson();
  moveLectureSection(model, 'secao-1', 'slide-2');
  assert.equal(model.slides[1].section.title, 'Parte <b>');
  removeLectureSlide(model, 'slide-2');
  assert.equal(model.slides[1].section.id, 'secao-1', 'A seção continua no slide seguinte');
  assert.equal(addLectureSection(model, 'slide-1', 'Início'), 'secao-2');
  assert.equal(text(model, 'secao-1'), '2');
});

test('Numeração: campo de texto do painel sem perda', () => {
  for (const source of ['Ver [@eq-1], em [@slide-2].', '$$x$$ {#eq-1}', 'a $$x$$ {#eq-1 -} b', '- item [@eq-1]\n$$y$$ {#eq-2}']) assert.equal(boxToMarkdown(markdown(source)), source);
  // The same signs as ordinary text.
  for (const content of [box('[@eq-1]'), box(equation('x'), ' {#eq-1}'), box(equation('x'), '{#eq-1}')]) {
    const written = boxToMarkdown(content);
    assert.notEqual(written, null);
    assert.deepEqual(markdown(written), content, written);
  }
  assert.deepEqual(markdown('[a [@eq-1]](https://a.b)').children[0].children[0], node('a', ['a [@eq-1]'], { href: 'https://a.b' }));
});

test('Numeração: referência no cursor, sem repetir a palavra', () => {
  const at = (value, offset = value.length) => ({ lines: richLinesOf(box(value)), start: { line: 0, offset }, end: { line: 0, offset } });
  const shown = state => richPlainText({ ...state, start: { line: 0, offset: 0 } }, id => `<${id}>`);
  assert.equal(shown(insertRichReference(at('Ver'), 'secao-1', 'seção')), 'Ver seção\u00a0<secao-1>');
  assert.equal(shown(insertRichReference(at('Na Seção '), 'secao-1', 'seção')), 'Na Seção <secao-1>');
  assert.equal(shown(insertRichReference(at('('), 'eq-1', '')), '(<eq-1>');
  const content = box();
  appendLectureReference(content, 'eq-1', '');
  assert.deepEqual(content.children[0].children, [lectureReference('eq-1')]);
});

test('Numeração: o número sai e volta com o mesmo ID, e só existe na equação em destaque', () => {
  const state = { lines: richLinesOf(box(equation('x', 'eq-1'))) };
  const at = { line: 0, offset: 0 };
  const attrs = (mode, shown) => setRichMath(state, at, 'x', mode, false, { id: 'eq-1', shown }).lines[0].units[0].node.attrs;
  assert.deepEqual(attrs('display', false), { 'data-math': 'display', id: 'eq-1' });
  assert.deepEqual(attrs('display', true), { 'data-math': 'display', id: 'eq-1', 'data-number': '' });
  assert.deepEqual(attrs('inline', true), { 'data-math': 'inline' });
});

test('Numeração: trecho copiado com equações e referências', () => {
  const model = lesson();
  const lines = markdownToLines(linesToMarkdown(markdownToLines('um $$b$$ {#eq-2}\n- ver [@eq-2]')));
  const target = box();
  setBoxMarkdown(target, linesToMarkdown(lines));
  const pasted = richLinesOf(adoptLectureContent(model, target, () => null));
  const start = { line: 0, offset: 3 };
  const next = insertRichLines({ lines: richLinesOf(box('ab cd')), start, end: start }, pasted);
  assert.deepEqual(next.lines.map(({ type }) => type), ['p', 'ul']);
  assert.equal(linesToMarkdown(next.lines), 'ab um $$b$$ {#eq-3}\n- ver [@eq-3]cd');
});

test('Fontes: link, DOI e texto no estilo IEEE', () => {
  assert.equal(lectureSourceLink(' '), '');
  assert.equal(lectureSourceLink('doi:10.1000/a(b)<c>#1'), 'https://doi.org/10.1000/a(b)%3Cc%3E%231');
  assert.equal(lectureSourceLink('https://doi.org/10.1000/x'), 'https://doi.org/10.1000/x');
  for (const value of ['javascript:alert(1)', 'data:text/html,x', 'ftp://a.b', 'a.b/c', '//a.b', 'https://a b']) assert.equal(lectureSourceLink(value), null, value);
  const source = { authors: 'A; B; C', title: 'T', venue: 'V', year: '2000', link: 'https://doi.org/10.1000/x' };
  assert.equal(lectureSourceText(source, 'pt-BR'), 'A, B e C, “T”, V, 2000. doi: 10.1000/x');
  assert.equal(lectureSourceText(source, 'en'), 'A, B, and C, “T,” V, 2000. doi: 10.1000/x');
  assert.equal(lectureSourceText({ title: 'Só isto' }, 'es'), '“Só isto”.', 'Nada é completado');
  const { sources, problems } = lectureSourcesFromBibtex('@article{a, author={Silva, Ana Bia and others}, title={T}, journal={J}, volume=2, pages={1--3}, year=2001, doi={10.1000/y}, url={https://a.b}}\n@misc{b, year=1}');
  assert.deepEqual(sources, [{ authors: 'A. B. Silva; et al.', title: 'T', venue: 'J, vol. 2, pp. 1–3', year: '2001', link: 'https://doi.org/10.1000/y' }]);
  assert.deepEqual(problems, ['b']);
});

test('Referências: slides gerados, paginados e retirados', () => {
  const model = lesson();
  model.sources = Array.from({ length: 40 }, (_, at) => ({ id: `fonte-${at + 1}`, title: `Título ${at} ${'palavra '.repeat(20)}`.trim(), link: 'https://a.b/c' }));
  syncLectureReferences(model);
  assert.equal(model.slides.length, 3, 'Sem citação não há slide');
  const { children } = model.slides[1].objects[0].content.children[0];
  children.push(...model.sources.toReversed().map(({ id }) => lectureReference(id)));
  syncLectureReferences(model);
  validateLecture(model);
  const pages = () => model.slides.filter(isReferencesSlide);
  const listed = () => pages().flatMap(({ objects }) => objects.find(({ generated }) => generated).content.children.map(({ children: [first] }) => first));
  const total = pages().length;
  assert.ok(total > 2);
  assert.deepEqual([listed().length, text(model, 'fonte-40'), text(model, 'fonte-1')], [40, '[1]', '[40]']);
  assert.match(listed()[0], /^\[1\] “Título 39 /);
  const once = structuredClone(model);
  syncLectureReferences(model);
  assert.deepEqual(model, once, 'Sem mudança, nada é escrito de novo');
  // What the person changed in the slide stays.
  pages()[0].title = 'Bibliografia';
  pages()[0].objects[0].content.attrs['data-size'] = '10';
  children.splice(-35);
  syncLectureReferences(model);
  assert.deepEqual([pages().length, pages()[0].title, pages()[0].objects[0].content.attrs['data-size'], listed().length], [1, 'Bibliografia', '10', 5]);
  removeLectureSlide(model, pages()[0].id);
  syncLectureReferences(model);
  assert.deepEqual([pages().length, model.numbering], [0, { references: 'hidden' }]);
  setLectureNumbering(model, 'references', null);
  children.splice(-5);
  syncLectureReferences(model);
  assert.equal(model.slides.length, 3);
});

test('uma referência sozinha é conteúdo da área, e a citação só na nota não numera', () => {
  const box = (...children) => ({ tag: 'div', attrs: { 'data-role': 'text' }, children: [{ tag: 'p', attrs: {}, children }] });
  for (const target of ['eq-1', 'sumiu']) {
    assert.equal(isLecturePlaceholder({ area: 'content', content: box(lectureReference(target)) }), false);
  }
  const source = (id, title) => ({ id, title });
  const note = (...children) => ({ tag: 'aside', attrs: { 'data-role': 'speaker-note' }, children: [{ tag: 'p', attrs: {}, children }] });
  const numbers = lectureNumbers({
    sources: [source('nota', 'Só na nota'), source('duas', 'Nas duas')],
    slides: [{ id: 'um', title: 'Um', objects: [
      { id: 'n', content: note(lectureReference('nota'), lectureReference('duas')) },
      { id: 't', content: box(lectureReference('duas')) },
    ] }],
  });
  assert.deepEqual(numbers.cited.map(({ id }) => id), ['duas']);
  assert.equal(numbers.targets.get('duas').text, '[1]');
  assert.equal(numbers.targets.get('nota').text, '[ ]');
  assert.deepEqual(numbers.broken, []);
});
