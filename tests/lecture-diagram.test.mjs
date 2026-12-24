import test from 'node:test';
import assert from 'node:assert/strict';
import { drawLectureDiagrams, lectureArrowOf, lectureDiagramLine, splitLectureArrow } from '../assets/js/lecture/diagram.js';
import { serializeLecture } from '../assets/js/lecture/document.js';
import { lectureDrawings } from '../assets/js/lecture/reading.js';
import { lectureLineEnds } from '../assets/js/lecture/shape.js';
import { lectureTextBox } from '../assets/js/lecture/text.js';

const node = (tag, children = [], attrs = {}) => ({ tag, attrs, children });
const textOf = content => typeof content === 'string' ? content : content.tag === 'br' ? '\n' : content.children.map(textOf).join('');
const RIGHT = { text: '→', label: '', start: false, end: true };
const DOWN = { text: '↓', label: '', start: false, end: true };
const box = (text, small = null) => ({ children: small ? [text, node('br'), small] : [text], small: !!small, kind: 'box' });
const sequence = (texts, link = RIGHT, axis = 'x') => ({ nodes: texts.map(text => box(text)), links: texts.slice(1).map(() => link && { ...link }), axis });
const paragraph = (id, text) => ({ id, content: lectureTextBox([node('p', [text])]) });

/** A slide where each character is half as wide as the font size and each line has 1.3 of it. */
function ruler({ base = 21, room = 396 } = {}) {
  const measure = async (contents, width) => contents.map(content => {
    const size = Number(content.attrs['data-size'] ?? base);
    const lines = textOf(content).split('\n');
    const words = lines.flatMap(line => line.split(' '));
    const wide = list => Math.max(0, ...list.map(item => item.length)) * size / 2 + 24;
    if (typeof width !== 'number') return { width: wide(width === 'min-content' ? words : lines), height: size * 1.3 * lines.length + 12 };
    const across = Math.max(1, Math.floor((width - 24) / (size / 2)));
    return { width, height: size * 1.3 * lines.reduce((sum, line) => sum + Math.max(1, Math.ceil(line.length / across)), 0) + 12 };
  });
  return () => ({ base, spacing: 10, room, measure });
}
function page(objects, diagrams) {
  const lesson = { version: 1, lang: 'pt-BR', title: 'Aula', slides: [{ id: 'slide-1', title: 'Um', objects: objects.map(object => typeof object === 'string'
    ? { id: object, content: lectureTextBox([node('p', lectureDiagramLine(diagrams[object]))]) } : object) }] };
  return { lesson, diagrams: new Map(Object.entries(diagrams)), report: Object.keys(diagrams).map(detail => ({ code: 'diagram-line', slide: 0, detail, count: 1, lost: false })) };
}
const isArrow = ({ content }) => content.attrs['data-shape'] === 'arrow';
const draw = (texts, options, link, axis) => drawLectureDiagrams(page(['d'], { d: sequence(texts, link, axis) }), ruler(options)).then(({ lesson }) => lesson.slides[0].objects);

/** Words beside a vertical arrow: a shape without a line and without a color. */
const isWords = ({ content }) => content.attrs['data-stroke-style'] === 'none' && !content.attrs['data-fill'];
/** Each arrow goes from the side of a box to the side of the next one, every text fits where it is, and nothing covers anything. */
async function assertJoined(objects, options) {
  const { measure } = ruler(options)();
  for (const { content, layout } of objects) {
    const [natural] = await measure([content], 'max-content');
    if (isArrow({ content })) { if (textOf(content)) assert.ok(natural.width <= layout.width, `Texto maior que a seta: ${textOf(content)}`); continue; }
    const [size] = await measure([content], layout.width);
    const [least] = await measure([content], 'min-content');
    assert.ok(size.height <= layout.height + .01 && least.width <= layout.width, `Texto fora da caixa: ${textOf(content)}`);
  }
  const solid = objects.filter(object => !isArrow(object));
  const boxes = solid.filter(object => !isWords(object));
  const arrows = objects.filter(isArrow);
  for (const { layout } of objects) assert.ok(layout.x >= 0 && layout.x + layout.width <= 874 && layout.y >= 0, JSON.stringify(layout));
  solid.forEach((a, index) => solid.slice(index + 1).forEach(({ layout: b }) => assert.ok(
    a.layout.x + a.layout.width <= b.x || b.x + b.width <= a.layout.x || a.layout.y + a.layout.height <= b.y || b.y + b.height <= a.layout.y, 'Caixas sobrepostas')));
  const near = ({ x, y }, { layout }) => Math.hypot(Math.max(layout.x - x, 0, x - layout.x - layout.width), Math.max(layout.y - y, 0, y - layout.y - layout.height));
  arrows.forEach((arrow, index) => {
    const [start, end] = lectureLineEnds(arrow.layout, arrow.content.attrs['data-direction']);
    assert.deepEqual([near(start, boxes[index]), near(end, boxes[index + 1])].map(value => Math.round(value)), [6, 6], `Seta ${index + 1}`);
    assert.ok(Math.hypot(end.x - start.x, end.y - start.y) >= 24);
  });
}

test('arrows are read by their sign, and words with an arrow are not one', () => {
  const read = text => { const found = lectureArrowOf(text); return found && `${found.axis}${found.start ? '<' : ''}${found.end ? '>' : ''}`; };
  for (const [text, wanted] of [['→', 'x>'], [' ➡️ ', 'x>'], ['——→', 'x>'], ['-->', 'x>'], ['=>', 'x>'], ['←', 'x<'], ['<-', 'x<'], ['⇄', 'x<>'], ['<->', 'x<>'], ['↓', 'y>'], ['⬇️', 'y>'], ['↑', 'y<'], ['↕', 'y<>'],
    ['', null], ['-', null], ['—', null], ['A →', null], ['>', null], ['→←', null], ['1/3', null], ['<', null]]) assert.equal(read(text), wanted, text);
  assert.deepEqual(splitLectureArrow('HTTP  → 2'), { signs: '→', label: 'HTTP 2' });
});

test('a diagram as one line keeps every word', () => {
  const diagram = { nodes: [box('Alice', 'texto claro'), { ...box('chave'), kind: 'label' }, box(node('strong', ['AES'])), box('João')],
    links: [null, { ...RIGHT, label: 'usa' }, RIGHT], axis: 'x' };
  assert.deepEqual(lectureDiagramLine(diagram), ['Alice (texto claro) · chave usa → ', node('strong', ['AES']), ' → João']);
});

test('boxes and arrows take the place of the line, and the slide goes on below them', async () => {
  const source = page([paragraph('antes', 'Um'), 'd', paragraph('depois', 'Dois'), { id: 'nota', content: node('aside', [node('p', ['x'])], { 'data-role': 'speaker-note' }) }],
    { d: { nodes: [box('Computador A', 'mensagem'), box('Rede'), box('Computador B')], links: [RIGHT, { ...RIGHT, start: true }], axis: 'x' } });
  const copy = structuredClone(source.lesson);
  const { lesson, report } = await drawLectureDiagrams(source, ruler());
  assert.deepEqual(source.lesson, copy);
  assert.deepEqual(report.map(({ code }) => code), ['diagram']);
  const { objects } = lesson.slides[0];
  assert.deepEqual(objects.map(({ id, group }) => [id, group]), [['antes', undefined], ['d', 'grupo-1'], ['seta-1', 'grupo-1'], ['forma-1', 'grupo-1'], ['seta-2', 'grupo-1'], ['forma-2', 'grupo-1'], ['depois', undefined], ['nota', undefined]]);
  const drawing = objects.filter(({ group }) => group);
  await assertJoined(drawing);
  // In the middle of the slide, with boxes of the same size.
  const [first, , , , last] = drawing;
  assert.equal(first.layout.x, 874 - last.layout.x - last.layout.width);
  assert.deepEqual([first.layout.width, first.layout.height], [last.layout.width, last.layout.height]);
  assert.deepEqual([drawing[1].content.attrs['aria-label'], drawing[3].content.attrs['data-arrow-start']], ['→', 'open']);
  assert.deepEqual(first.content.children, ['Computador A', node('br'), node('span', ['mensagem'], { 'data-size': '16' })]);
  const [before, after] = [objects[0], objects[6]];
  assert.ok(before.layout.y + before.layout.height + 20 <= first.layout.y && first.layout.y + first.layout.height + 20 <= after.layout.y);
  assert.equal(objects[7].layout, undefined);
  // The reading takes the drawing as one, without the texts around it.
  const facts = objects.slice(0, 7).map(({ layout, content, group }) => ({ ...layout, shape: !!content.attrs['data-shape'], group }));
  assert.deepEqual(lectureDrawings(facts), [[1, 2, 3, 4, 5]]);
  assert.match(serializeLecture(lesson), /data-group="grupo-1"/);
});

test('a sequence of any length joins neighbors, and turns at the end of each line', async () => {
  for (let count = 2; count <= 16; count++) for (const word of ['ab', 'Quantização', 'Codificação de canal']) {
    const objects = await draw(Array.from({ length: count }, (_, index) => `${word} ${index}`), {});
    assert.equal(objects.filter(object => !isArrow(object)).length, count);
    await assertJoined(objects);
  }
  const directions = (await draw(Array.from({ length: 9 }, () => 'Quantização 1'), {})).filter(isArrow).map(({ content }) => content.attrs['data-direction'] ?? 'right');
  const turn = directions.indexOf('down');
  assert.ok(turn > 0 && directions.slice(0, turn).every(name => name === 'right') && directions[turn + 1] === 'left', directions.join());
});

test('a vertical diagram stays vertical while it fits in the slide', async () => {
  const across = objects => new Set(objects.map(({ layout }) => layout.y + layout.height / 2)).size === 1;
  const short = await draw(['A', 'B', 'C'], {}, DOWN, 'y');
  await assertJoined(short);
  assert.equal(across(short), false);
  assert.deepEqual(short.filter(isArrow).map(({ content }) => content.attrs['data-direction']), ['down', 'down']);
  const long = await draw(['A', 'B', 'C', 'D', 'E'], { room: 300 }, DOWN, 'y');
  await assertJoined(long, { room: 300 });
  assert.equal(across(long), true);
  // Words on a vertical arrow are beside it.
  const named = await draw(['A', 'B'], {}, { ...DOWN, label: 'pede' }, 'y');
  assert.deepEqual(named.map(({ content }) => textOf(content)), ['A', '', 'pede', 'B']);
});

test('words of any length on an arrow have their own place', async () => {
  const words = ['bits', 'bits codificados', 'envia o pedido com os dados do usuário', 'w'.repeat(40)];
  for (const base of [16, 21, 28, 36]) for (const label of words) for (let count = 2; count <= 9; count++) for (const [link, axis] of [[DOWN, 'y'], [RIGHT, 'x']]) {
    const options = { base, room: 2000 };
    const objects = await draw(Array.from({ length: count }, (_, index) => `Etapa ${index}`), options, { ...link, label }, axis);
    // Only a word wider than half of the slide has no place beside an arrow.
    if (objects.length === 1) { assert.ok(label === words[3] && base >= 28, `${base} ${label}`); continue; }
    await assertJoined(objects, options);
    assert.equal(objects.filter(object => textOf(object.content) === label).length, count - 1);
  }
});

test('a drawing never makes a slide taller than the screen', async () => {
  const bottom = objects => Math.max(...objects.map(({ layout }) => layout.y + layout.height));
  const long = Array.from({ length: 12 }, (_, index) => `Codificação de canal ${index}`);
  const slide = async (texts, before, options) => {
    const { lesson, report } = await drawLectureDiagrams(page([...(before ? [paragraph('antes', before)] : []), 'd'], { d: sequence(texts) }), ruler(options));
    const { objects } = lesson.slides[0];
    return { code: report[0].code, bottom: objects[0].layout ? bottom(objects) : null, drawing: objects.filter(({ content }) => content.attrs['data-shape']) };
  };
  for (let room = 60; room <= 500; room += 20) for (const count of [2, 5, 9, 12]) for (const before of ['', 'Uma linha.', 'palavra '.repeat(40)]) {
    const found = await slide(long.slice(0, count), before, { room });
    if (found.code === 'diagram') assert.ok(found.bottom <= room, `${count} caixas em ${room}: ${found.bottom}`);
    if (found.drawing.length) await assertJoined(found.drawing);
  }
  // Small letters come before the line of text.
  const [loose, tight, line] = await Promise.all([400, 230, 100].map(room => slide(long, 'Uma linha.', { room })));
  assert.deepEqual([loose.code, tight.code, line.code], ['diagram', 'diagram', 'diagram-line']);
  assert.ok(Number(tight.drawing[0].content.attrs['data-size']) < 18 && tight.bottom <= 230);
  // Texts that already go over the end do not take the drawing away, but the report says it. A drawing larger than the screen is never made.
  const over = await slide(['A', 'B', 'C'], 'palavra '.repeat(400), {});
  assert.deepEqual([over.code, over.drawing.length], ['diagram-tall', 5]);
  assert.equal((await slide(long, 'palavra '.repeat(400), { room: 100 })).code, 'diagram-line');
});

test('two diagrams with the same number of boxes are in line', async () => {
  const { lesson } = await drawLectureDiagrams(page(['d', 'e'], { d: sequence(['A', 'B', 'C']), e: sequence(['Segredo de sessão', 'B', 'C']) }), ruler());
  const { objects } = lesson.slides[0];
  assert.deepEqual(objects.slice(0, 5).map(({ layout }) => [layout.x, layout.width]), objects.slice(5).map(({ layout }) => [layout.x, layout.width]));
  assert.deepEqual([...new Set(objects.map(({ group }) => group))], ['grupo-1', 'grupo-2']);
});

test('without a known size or without room for a word, the line of text stays', async () => {
  const picture = { id: 'foto', content: node('img', [], { alt: '', src: 'fig/a.png' }) };
  for (const source of [page([picture, 'd'], { d: sequence(['A', 'B']) }), page(['d'], { d: sequence(['x'.repeat(80), 'B', 'C']) })]) {
    const { lesson, report } = await drawLectureDiagrams(source, ruler());
    assert.deepEqual(lesson, source.lesson);
    assert.equal(report[0].code, 'diagram-line');
  }
});
