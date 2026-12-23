import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import { serializeLecture, validateLecture } from '../assets/js/lecture/document.js';
import { createLectureEditor } from '../assets/js/lecture/editor-state.js';
import { isLecturePlaceholder, LECTURE_AREA_ROLES, LECTURE_LAYOUT_ORIGIN, LECTURE_LAYOUTS } from '../assets/js/lecture/layouts.js';
import { addLectureCopies, duplicateLectureSlide } from '../assets/js/lecture/objects.js';
import { buildLecturePage } from '../assets/js/lecture/page.js';
import {
  addLectureSlide, applyLectureLayout, lectureAreaLayout, newLecture, placeLectureTitle, removeLectureTitle, setLectureTitle,
} from '../assets/js/lecture/slide-layout.js';
import { LECTURE_THEME_FIELDS } from '../assets/js/lecture/theme.js';

const addLectureCopy = (lesson, slide, source, ...rest) => addLectureCopies(lesson, slide, [source], ...rest)[0];
const NAMES = Object.keys(LECTURE_LAYOUTS);
const block = (tag, ...children) => ({ tag: 'div', attrs: { 'data-role': 'text' }, children: [{ tag, attrs: {}, children }] });
const p = (...children) => block('p', ...children);
const textOf = ({ children }) => children[0]?.children?.[0] ?? '';
const lesson = layout => { const data = newLecture('pt-BR', 'Aula'); data.slides = []; addLectureSlide(data, layout); return data; };
const areas = slide => slide.objects.filter(({ area }) => area).map(({ area, content }) => [area, textOf(content)]);
const texts = slide => slide.objects.map(({ content }) => textOf(content)).sort();
const write = (slide, ...values) => slide.objects.forEach((object, index) => { if (values[index]) object.content = p(values[index]); });
const slideBox = ({ x, y, width, height }) => ({ x: x + LECTURE_LAYOUT_ORIGIN.x, y: y + LECTURE_LAYOUT_ORIGIN.y, width, height });
const overlap = (a, b) => a.x < b.x + b.width && b.x < a.x + a.width && a.y < b.y + b.height && b.y < a.y + a.height;

test('Lecture layouts: catálogo com seis layouts, só com dados de posição e função, dentro do slide e sem sobreposição', async () => {
  assert.deepEqual(NAMES, ['cover', 'title-only', 'title-content', 'two-columns', 'comparison', 'blank']);
  assert.deepEqual(NAMES.map(id => LECTURE_LAYOUTS[id].areas.map(({ role }) => role)),
    [['subtitle'], [], ['content'], ['content', 'content'], ['heading', 'content', 'heading', 'content'], []]);
  for (const id of NAMES) {
    const { title, areas: list, rest } = LECTURE_LAYOUTS[id];
    const boxes = [title, rest, ...list.map(({ box }) => box)].filter(Boolean);
    for (const [at, box] of boxes.entries()) {
      assert.deepEqual(Object.keys(box), ['x', 'y', 'width', 'height']);
      assert.ok(box.x >= 0 && box.y >= 0 && box.x + box.width <= 960 && box.y + box.height <= 540, id);
      for (const other of boxes.slice(at + 1)) assert.ok(!overlap(box, other), id);
    }
    // Nothing of the theme is in the catalog.
    const keys = [...Object.keys(LECTURE_LAYOUTS[id]), ...list.flatMap(area => Object.keys(area))];
    assert.deepEqual(keys.filter(key => LECTURE_THEME_FIELDS.includes(key)), []);
  }
  const source = await readFile(new URL('../assets/js/lecture/layouts.js', import.meta.url), 'utf8');
  assert.doesNotMatch(source, /^import/m);
});

test('Lecture layouts: aula nova começa pela capa e cada slide novo tem só áreas vazias, sem texto de orientação', () => {
  const data = newLecture('pt-BR', 'Aula');
  assert.deepEqual([data.slides.length, data.slides[0].layout, data.slides[0].title], [1, 'cover', '']);
  for (const id of NAMES) addLectureSlide(data, id, 1);
  validateLecture(data);
  assert.deepEqual(data.slides.map(({ layout }) => layout), ['cover', ...NAMES.toReversed()]);
  for (const slide of data.slides) {
    assert.equal(slide.objects.every(isLecturePlaceholder), true);
    assert.deepEqual(slide.objects.map(({ layout }) => slideBox(layout)), LECTURE_LAYOUTS[slide.layout].areas.map(({ box }) => ({ ...box })));
    assert.equal(!!slide.titleLayout, slide.layout !== 'blank');
  }
  // Every area and empty title is hidden in the file, and has no text.
  const html = serializeLecture(data);
  assert.equal(html.match(/<h2 [^>]*hidden><\/h2>|<h2 hidden><\/h2>/g).length, 7);
  assert.equal(html.match(/data-area=/g).length, html.match(/data-area="[a-z]+"[^>]* hidden>\n      <(?:p><\/p|h3><\/h3)>/g).length);
});

test('Lecture layouts: uma área é vazia só quando não tem conteúdo nenhum', () => {
  const area = content => isLecturePlaceholder({ area: 'content', content });
  assert.equal(area(p()), true);
  assert.equal(area(p('  ')), true);
  assert.equal(area(block('ul', { tag: 'li', attrs: {}, children: [] })), true);
  assert.equal(area(p('x')), false);
  assert.equal(area({ ...p(), children: [...p().children, ...block('ul', { tag: 'li', attrs: {}, children: ['x'] }).children] }), false);
  assert.equal(area({ tag: 'img', attrs: { src: 'a.png', alt: '' }, children: [] }), false);
  assert.equal(area({ tag: 'table', attrs: {}, children: [{ tag: 'tbody', attrs: {}, children: [] }] }), false);
  assert.equal(isLecturePlaceholder({ content: p() }), false, 'Sem função de área, o parágrafo é do autor');
});

test('Lecture layouts: nenhuma troca perde conteúdo, e a ida e volta devolve as posições', () => {
  for (const from of NAMES) for (const to of NAMES) {
    const data = lesson(from);
    const [slide] = data.slides;
    setLectureTitle(slide, 'Título');
    write(slide, 'A', 'B', 'C', 'D');
    slide.objects.push({ id: 'livre', content: p('Livre'), layout: { x: 5, y: 7, width: 90, height: 40, layer: 3, rotation: 15 } },
      { id: 'nota', content: { tag: 'aside', attrs: { 'data-role': 'speaker-note' }, children: p('N').children } });
    const before = structuredClone(slide);
    applyLectureLayout(data, slide.id, to);
    validateLecture(data);
    assert.equal(slide.title, 'Título');
    assert.deepEqual(texts({ objects: slide.objects.filter(object => !isLecturePlaceholder(object)) }).length, texts(before).length, `${from} ${to}`);
    for (const object of before.objects) assert.deepEqual(slide.objects.find(({ id }) => id === object.id).content, object.content);
    assert.deepEqual(slide.objects.find(({ id }) => id === 'livre'), before.objects.find(({ id }) => id === 'livre'));
    // The areas of the new layout are all there.
    const wanted = LECTURE_LAYOUTS[to].areas.length;
    assert.ok(slide.objects.filter(({ area }) => area).length >= wanted);
    applyLectureLayout(data, slide.id, from);
    // Coming from two columns, a layout without them keeps the column of each content; everything else is as before.
    for (const object of slide.objects) delete object.column;
    if (LECTURE_LAYOUTS[from].title) assert.deepEqual(slide, before, `${from} ${to} ${from}`);
  }
});

test('Lecture layouts: os excedentes dividem a última área e o subtítulo da coluna acompanha o seu conteúdo', () => {
  const data = lesson('comparison');
  const [slide] = data.slides;
  write(slide, 'A', 'B', 'C', 'D');
  applyLectureLayout(data, slide.id, 'two-columns', { heightOf: id => id.startsWith('cabecalho') ? 30 : 60 });
  assert.deepEqual(areas(slide), [['heading', 'A'], ['content', 'B'], ['heading', 'C'], ['content', 'D']]);
  const boxes = slide.objects.map(({ layout }) => slideBox(layout));
  const [left, right] = LECTURE_LAYOUTS['two-columns'].areas.map(({ box }) => box);
  assert.deepEqual(boxes.map(({ x }) => x), [left.x, left.x, right.x, right.x]);
  assert.ok(boxes[0].height < boxes[1].height);
  assert.equal(boxes[1].y + boxes[1].height, left.y + left.height);
  applyLectureLayout(data, slide.id, 'title-content');
  const stacked = slide.objects.map(({ layout }) => layout);
  stacked.forEach((box, index) => { for (const other of stacked.slice(index + 1)) assert.ok(!overlap(box, other)); });
  // Too tall for the area: the parts shrink in proportion and still fit.
  applyLectureLayout(data, slide.id, 'title-content', { heightOf: () => 900 });
  const last = slideBox(slide.objects.at(-1).layout);
  assert.ok(Math.abs(last.y + last.height - 500) < .1);
});

test('Lecture layouts: subtítulo e parágrafo trocam de função, e outros conteúdos não viram subtítulo', () => {
  const data = lesson('cover');
  const [slide] = data.slides;
  write(slide, 'Sub');
  applyLectureLayout(data, slide.id, 'title-content');
  assert.deepEqual(areas(slide), [['content', 'Sub']]);
  applyLectureLayout(data, slide.id, 'cover');
  assert.deepEqual(areas(slide), [['subtitle', 'Sub']]);
  slide.objects[0] = { ...slide.objects[0], area: 'content', content: { tag: 'img', attrs: { src: 'a.png', alt: '' }, children: [] } };
  applyLectureLayout(data, slide.id, 'cover');
  assert.deepEqual(slide.objects.map(({ area, content }) => `${area} ${content.tag}`), ['subtitle div', 'content img']);
  assert.deepEqual(slideBox(slide.objects[1].layout), { ...LECTURE_LAYOUTS.cover.rest });
});

test('Lecture layouts: slide antigo recebe um layout sem mudar os objetos já posicionados', () => {
  const old = { version: 1, lang: 'pt-BR', title: 'Aula', slides: [{ id: 'antigo', title: 'Antes', objects: [
    { id: 'texto', content: p('Texto') },
    { id: 'forma', content: { tag: 'div', attrs: { 'data-shape': 'box' }, children: [] }, layout: { x: 10, y: 20, width: 50, height: 40, layer: 1 } },
  ] }] };
  const html = serializeLecture(old);
  assert.match(html, /<section id="antigo">\n    <h2>Antes<\/h2>/);
  const data = structuredClone(old);
  applyLectureLayout(data, 'antigo', 'two-columns', { originY: 104.4 });
  const [slide] = data.slides;
  assert.equal(slide.objects.find(({ id }) => id === 'forma').layout.y, 86.4);
  assert.deepEqual(areas(slide), [['content', 'Texto'], ['content', '']]);
  // The title alone can move too.
  const moved = structuredClone(old);
  placeLectureTitle(moved.slides[0], { x: 0, y: -66.4, width: 874, height: 44, layer: 0 }, 104.4);
  assert.deepEqual([moved.slides[0].titleLayout.y, moved.slides[0].objects[1].layout.y, moved.slides[0].layout], [0, 86.4, 'title-only']);
  const removed = structuredClone(old);
  removeLectureTitle(removed.slides[0], 104.4);
  validateLecture(removed);
  assert.deepEqual([removed.slides[0].title, removed.slides[0].titleLayout, removed.slides[0].layout], ['', undefined, 'blank']);
});

test('Lecture layouts: título vazio só em slide com layout; sem lugar, o texto o cria', () => {
  const data = lesson('blank');
  const [slide] = data.slides;
  setLectureTitle(slide, 'Agora');
  validateLecture(data);
  assert.ok(slide.titleLayout);
  applyLectureLayout(data, slide.id, 'blank');
  assert.equal(slide.title, 'Agora', 'O layout em branco não apaga o título');
  setLectureTitle(slide, ' ');
  assert.equal(slide.title, '');
  const old = { id: 's', title: 'Fica', objects: [] };
  setLectureTitle(old, '');
  assert.equal(old.title, 'Fica');
});

test('Lecture layouts: área citada por um link continua no slide', () => {
  const data = lesson('two-columns');
  const [slide] = data.slides;
  slide.objects[0].content = p({ tag: 'a', attrs: { href: `#${slide.objects[1].id}` }, children: ['ver'] });
  applyLectureLayout(data, slide.id, 'title-only');
  validateLecture(data);
  assert.equal(slide.objects.length, 2);
});

test('Lecture layouts: a troca é um só passo do histórico', () => {
  const editor = createLectureEditor(lesson('comparison'));
  editor.change(model => write(model.slides[0], 'A', 'B', 'C', 'D'));
  const before = editor.model;
  editor.change(model => applyLectureLayout(model, 'slide-1', 'title-content'));
  const after = editor.model;
  editor.undo();
  assert.deepEqual(editor.model, before);
  editor.redo();
  assert.deepEqual(editor.model, after);
});

test('Lecture layouts: cópias mantêm a função da área e o lugar no layout é encontrado', () => {
  const data = lesson('two-columns');
  const [slide] = data.slides;
  write(slide, 'A', 'B');
  assert.deepEqual(lectureAreaLayout(slide, slide.objects[1].id), slide.objects[1].layout);
  addLectureCopy(data, slide.id, slide.objects[0]);
  assert.equal(slide.objects[2].area, 'content');
  assert.equal(lectureAreaLayout(slide, slide.objects[0].id), null, 'Três conteúdos em duas áreas');
  duplicateLectureSlide(data, slide.id);
  validateLecture(data);
  assert.deepEqual([data.slides[1].layout, data.slides[1].titleLayout], [slide.layout, slide.titleLayout]);
});

test('Lecture layouts: recusa layout, função e posição fora do formato', () => {
  const invalid = change => { const data = lesson('title-content'); change(data.slides[0]); return () => validateLecture(data); };
  assert.throws(invalid(slide => { slide.layout = 'toString'; }), { code: 'invalid-layout' });
  assert.throws(invalid(slide => { slide.layout = ''; }), { code: 'invalid-layout' });
  assert.throws(invalid(slide => { slide.objects[0].area = 'constructor'; }), { code: 'invalid-area' });
  assert.throws(invalid(slide => { slide.titleLayout.width = 0; }), { code: 'invalid-layout' });
  assert.throws(invalid(slide => { slide.title = 'x'; delete slide.titleLayout; }), { code: 'invalid-layout' });
  assert.throws(invalid(slide => { delete slide.layout; }), { code: 'invalid-text' });
  assert.throws(invalid(slide => { slide.objects[0].content = { tag: 'aside', attrs: { 'data-role': 'speaker-note' }, children: p('n').children }; }), { code: 'invalid-area' });
});

test('Lecture layouts: qualquer tema funciona com qualquer layout, sem mudar posições', () => {
  const data = lesson('comparison');
  const plain = buildLecturePage(data);
  data.theme = { base: 'board', size: 30 };
  const themed = buildLecturePage(data);
  const body = html => html.match(/<section[\s\S]*<\/section>/)[0];
  assert.equal(body(themed), body(plain));
  assert.deepEqual(Object.keys(LECTURE_AREA_ROLES), ['subtitle', 'heading', 'content']);
});

/** Heading of each content, by the side of the slide: 'left' or 'right'. */
const sides = slide => Object.fromEntries(slide.objects.filter(object => !isLecturePlaceholder(object))
  .map(({ content, layout }) => [textOf(content), layout.x + LECTURE_LAYOUT_ORIGIN.x < 480 ? 'left' : 'right']));

test('Lecture layouts: com áreas vazias, cada conteúdo fica na sua coluna e com o seu cabeçalho', () => {
  const filled = [['USA', null, 'Brasil', 'Brasília'], ['USA', 'Washington', 'Brasil', null], [null, 'Washington', 'Brasil', 'Brasília'],
    ['USA', 'Washington', null, 'Brasília'], [null, null, 'Brasil', 'Brasília'], [null, 'Washington', null, 'Brasília']];
  for (const values of filled) {
    for (const path of [['comparison'], ['two-columns', 'comparison'], ['two-columns', 'two-columns', 'comparison'], ['cover', 'comparison'],
      ['title-content', 'comparison'], ['cover', 'title-content', 'blank', 'comparison'], ['title-content', 'cover', 'two-columns', 'comparison']]) {
      const data = lesson('comparison');
      const [slide] = data.slides;
      write(slide, ...values);
      const before = sides(slide);
      const ids = Object.fromEntries(slide.objects.filter(object => !isLecturePlaceholder(object)).map(o => [textOf(o.content), o.id]));
      for (const layout of path) {
        applyLectureLayout(data, slide.id, layout);
        validateLecture(data);
        const written = serializeLecture(data).includes('data-column=');
        const paired = layout === 'comparison' || layout === 'two-columns';
        assert.equal(written, !paired, `${values} ${path} ${layout}`);
        if (paired) assert.deepEqual(sides(slide), before, `${values} ${path}`);
      }
      for (const [text, id] of Object.entries(ids)) assert.equal(textOf(slide.objects.find(o => o.id === id).content), text);
    }
  }
  // A lesson that never had columns: a content stays with the heading that it follows.
  const data = lesson('comparison');
  write(data.slides[0], 'USA', null, 'Brasil', 'Brasília');
  applyLectureLayout(data, data.slides[0].id, 'title-content');
  applyLectureLayout(data, data.slides[0].id, 'comparison');
  assert.deepEqual(sides(data.slides[0]), { USA: 'left', Brasil: 'right', 'Brasília': 'right' });
});

test('Lecture layouts: muitos conteúdos numa área têm sempre altura positiva, e a troca é um passo', () => {
  for (const count of [16, 17, 40, 400]) {
    for (const heightOf of [() => null, () => 40, id => id.endsWith('2') ? 0.001 : 9000]) {
      const data = newLecture('pt-BR', 'Aula');
      data.slides = [{ id: 'slide-1', title: 'A', objects: Array.from({ length: count },
        (_, index) => ({ id: `texto-${index + 1}`, content: p(`t${index}`) })) }];
      const editor = createLectureEditor(data);
      editor.change(draft => applyLectureLayout(draft, 'slide-1', 'cover', { heightOf }));
      const [slide] = editor.model.slides;
      validateLecture(editor.model);
      serializeLecture(editor.model);
      assert.equal(texts(slide).length, count);
      assert.ok(slide.objects.every(({ layout }) => layout.height > 0 && slideBox(layout).y + layout.height <= 500.01), `${count}`);
      editor.undo();
      assert.deepEqual(editor.model, data);
      assert.equal(editor.canUndo, false);
    }
  }
});

test('Lecture layouts: aula antiga com mais subtítulos que colunas troca de layout sem inventar colunas', () => {
  for (const [pairs, layout] of [3, 4].flatMap(pairs => ['cover', 'title-content', 'title-only', 'blank', 'comparison'].map(layout => [pairs, layout]))) {
    const data = newLecture('pt-BR', 'Aula');
    data.slides = [{ id: 'slide-1', title: 'Teste', objects: Array.from({ length: pairs * 2 }, (_, index) => ({
      id: `bloco-${index + 1}`, content: block(index % 2 ? 'p' : 'h3', `t${index}`),
    })) }];
    const editor = createLectureEditor(data);
    editor.change(draft => applyLectureLayout(draft, 'slide-1', layout));
    for (const next of ['cover', 'title-content', 'comparison']) {
      const draft = editor.model;
      applyLectureLayout(draft, 'slide-1', next);
      validateLecture(draft);
      serializeLecture(draft);
      for (const { id, content } of data.slides[0].objects) {
        assert.deepEqual(draft.slides[0].objects.find(object => object.id === id).content, content, `${pairs} ${layout} ${next}`);
      }
    }
    editor.undo();
    assert.deepEqual(editor.model, data);
    assert.equal(editor.canUndo, false);
  }
});
