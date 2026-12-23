import assert from 'node:assert/strict';
import test from 'node:test';
import { serializeLecture, validateLecture } from '../assets/js/lecture/document.js';
import {
  canGroupLecture, groupLectureObjects, lectureGroupOf, lectureInRectangle, lectureUnion, scaleLectureLayouts, tidyLectureGroups, ungroupLectureObjects, withLectureGroups,
} from '../assets/js/lecture/group.js';
import { addLectureCopies, arrangeLectureObjects, duplicateLectureSlide } from '../assets/js/lecture/objects.js';

const text = (...children) => ({ tag: 'div', attrs: { 'data-role': 'text' }, children: [{ tag: 'p', attrs: {}, children }] });
const link = id => ({ tag: 'a', attrs: { href: `#${id}` }, children: ['ver'] });
const equation = id => ({ tag: 'code', attrs: { 'data-math': 'display', id, 'data-number': '' }, children: ['x'] });
const at = (x, y, width = 100, height = 50, layer = 0) => ({ x, y, width, height, layer });
const object = (id, layout, extra = {}) => ({ id, content: text(id), ...(layout ? { layout } : {}), ...extra });
const lesson = (...objects) => ({ version: 1, lang: 'pt-BR', title: 'Aula', slides: [{ id: 'slide-1', title: 'A', objects }] });
const groups = ({ objects }) => objects.map(({ group }) => group ?? null);

test('Lecture grupos: agrupar dá lugar ao que está no fluxo, sai da área e não aninha', () => {
  const data = lesson(object('a', at(0, 0)), object('b'), object('c', at(5, 5), { area: 'content', column: 1 }), object('d', at(9, 9)));
  const [slide] = data.slides;
  groupLectureObjects(slide, ['a', 'b'], id => at(id === 'b' ? 70 : -1, 7));
  assert.deepEqual([groups(slide), slide.objects[0].layout.x, slide.objects[1].layout.x], [['grupo-1', 'grupo-1', null, null], 0, 70]);
  assert.deepEqual(withLectureGroups(slide.objects, ['@title', 'b', 'd']), ['@title', 'a', 'b', 'd']);
  assert.deepEqual([lectureGroupOf(slide.objects, ['b', 'a']), lectureGroupOf(slide.objects, ['a']), lectureGroupOf(slide.objects, ['c'])], ['grupo-1', null, null]);
  // A group with one more object is one group, and what is left of another one is not.
  groupLectureObjects(slide, ['a', 'b', 'c'], () => null);
  assert.deepEqual([groups(slide), slide.objects[2].area, slide.objects[2].column], [['grupo-2', 'grupo-2', 'grupo-2', null], undefined, undefined]);
  validateLecture(data);
  groupLectureObjects(slide, ['c', 'd'], () => null);
  assert.deepEqual(groups(slide), ['grupo-2', 'grupo-2', 'grupo-1', 'grupo-1']);
  slide.objects.splice(0, 1);
  tidyLectureGroups(data);
  assert.deepEqual(groups(slide), [null, 'grupo-1', 'grupo-1']);
  ungroupLectureObjects(slide, ['c']);
  assert.deepEqual(groups(slide), [null, null, null]);
  assert.equal(canGroupLecture({ id: 'x', area: 'content', content: { tag: 'div', attrs: { 'data-role': 'text' }, children: [{ tag: 'p', attrs: {}, children: [] }] } }), false);
  assert.deepEqual([canGroupLecture(object('a')), canGroupLecture(object('a', null, { generated: true })), canGroupLecture(undefined)], [true, false, false]);
});

test('Lecture grupos: o formato grava data-group e recusa grupo sem layout, em área ou com nome inválido', () => {
  const data = lesson(object('a', at(0, 0), { group: 'grupo-1' }), object('b', at(9, 9), { group: 'grupo-1' }));
  assert.equal(serializeLecture(data).match(/ data-group="grupo-1"/g).length, 2);
  for (const extra of [{ group: 'Grupo 1' }, { group: '' }, { group: null }, { group: '"><script>' }, { layout: undefined }, { area: 'content' }]) {
    const wrong = structuredClone(data);
    Object.assign(wrong.slides[0].objects[0], extra);
    if ('layout' in extra) delete wrong.slides[0].objects[0].layout;
    assert.throws(() => validateLecture(wrong), { code: 'invalid-group' }, JSON.stringify(extra));
  }
});

test('Lecture grupos: cópias mantêm as distâncias, o grupo e as ligações entre elas', () => {
  const data = lesson(object('a', at(10, 10), { group: 'grupo-1' }), object('b', at(60, 90), { group: 'grupo-1' }), object('c', at(26, 26)));
  data.slides[0].objects[0].content = text(link('b'), equation('eq-1'));
  data.slides[0].objects[1].content = text({ tag: 'a', attrs: { 'data-ref': 'eq-1' }, children: [] }, link('c'));
  const sources = structuredClone(data.slides[0].objects.slice(0, 2));
  assert.deepEqual(addLectureCopies(data, 'slide-1', sources, 'b'), ['a-1', 'b-1']);
  const [slide] = data.slides;
  assert.deepEqual(slide.objects.map(({ id }) => id), ['a', 'b', 'a-1', 'b-1', 'c']);
  // The first step would put a copy over another object: all of them take one more.
  assert.deepEqual(slide.objects.slice(2, 4).map(({ layout, group }) => [layout.x, layout.y, group]), [[42, 42, 'grupo-2'], [92, 122, 'grupo-2']]);
  assert.deepEqual([slide.objects[2].content.children[0].children[0].attrs.href, slide.objects[2].content.children[0].children[1].attrs.id], ['#b-1', 'eq-2']);
  assert.deepEqual(slide.objects[3].content.children[0].children.map(({ attrs }) => attrs['data-ref'] ?? attrs.href), ['eq-2', '#c']);
  validateLecture(data);
  // One object alone leaves its group.
  const [id] = addLectureCopies(data, 'slide-1', [structuredClone(slide.objects[0])]);
  assert.equal(slide.objects.find(item => item.id === id).group, undefined);
  duplicateLectureSlide(data, 'slide-1');
  assert.deepEqual(groups(data.slides[1]), groups(data.slides[0]));
  validateLecture(data);
});

test('Lecture grupos: ordem em profundidade de vários objetos juntos', () => {
  const objects = [object('a', at(0, 0)), object('b', at(0, 0)), object('c', at(0, 0)), object('d', at(0, 0)), object('e', at(0, 0))];
  const painted = (changes, list = objects) => list.map(({ id, layout }, index) => ({ id, index, layer: changes?.get(id) ?? layout.layer })).sort((x, y) => x.layer - y.layer || x.index - y.index).map(({ id }) => id).join('');
  for (const [ids, where, expected] of [[['a', 'c'], 'front', 'bdeac'], [['b', 'd'], 'back', 'bdace'], [['a', 'b'], 'forward', 'cabde'], [['c', 'd'], 'backward', 'acdbe'], [['a', 'c'], 'forward', 'bdace']]) {
    assert.equal(painted(arrangeLectureObjects(objects, ids, where)), expected, `${ids} ${where}`);
  }
  assert.equal(arrangeLectureObjects(objects, ['d', 'e'], 'front'), null);
  assert.equal(arrangeLectureObjects(objects, ['a', 'b'], 'back'), null);
  assert.equal(arrangeLectureObjects(objects, [], 'front'), null);
  // One step passes a whole group, but a member passes the others one by one.
  const grouped = objects.map(item => ['b', 'c'].includes(item.id) ? { ...item, group: 'grupo-1' } : item);
  assert.equal(painted(arrangeLectureObjects(grouped, 'a', 'forward'), grouped), 'bcade');
  assert.equal(painted(arrangeLectureObjects(grouped, 'd', 'backward'), grouped), 'adbce');
  assert.equal(painted(arrangeLectureObjects(grouped, 'b', 'forward'), grouped), 'acbde');
});

test('Lecture grupos: o retângulo escolhe o que toca, linhas inteiras e nunca o que está em volta', () => {
  const items = [{ id: 'fundo', layout: at(0, 0, 900, 500) }, { id: 'a', layout: at(100, 100) }, { id: 'girado', layout: { ...at(300, 100, 200, 10), rotation: 90 } }, { id: 'seta', layout: at(100, 100, 400, 300), direction: 'right-down' }];
  assert.deepEqual(lectureInRectangle(items, { x: 190, y: 120, w: 20, h: 20 }), ['a']);
  assert.deepEqual(lectureInRectangle(items, { x: 395, y: 20, w: 20, h: 10 }), ['girado']);
  assert.deepEqual(lectureInRectangle(items, { x: 90, y: 90, w: 420, h: 320 }), ['a', 'girado', 'seta']);
  assert.deepEqual(lectureInRectangle(items, { x: -10, y: -10, w: 950, h: 520 }).length, 4);
});

test('Lecture grupos: a escala é uma só, com o canto oposto fixo', () => {
  const items = [{ layout: at(100, 100, 100, 50) }, { layout: { ...at(200, 200, 100, 100), rotation: 30 } }, { layout: at(100, 192, 100, 16), direction: 'right' }];
  const from = { x: 100, y: 100, width: 200, height: 200 };
  const double = scaleLectureLayouts(items, from, { width: 400, height: 400 }, 'se');
  assert.deepEqual(double[0].layout, at(100, 100, 200, 100));
  assert.deepEqual(double[1].layout, { ...at(300, 300, 200, 200), rotation: 30 });
  // The box of a line keeps its thickness: the ends are the ones that follow.
  assert.deepEqual(double[2], { layout: at(100, 292, 200, 16), direction: 'right' });
  const half = scaleLectureLayouts(items, from, { width: 100, height: 100 }, 'nw');
  assert.deepEqual([half[0].layout, half[2].layout], [at(200, 200, 50, 25), at(200, 242, 50, 16)]);
  // No object disappears.
  assert.equal(scaleLectureLayouts(items, from, { width: 2, height: 2 }, 'se')[0].layout.height, 8);
  const box = lectureUnion([at(0, 0, 100, 20), { ...at(200, 0, 100, 20), rotation: 90 }]);
  assert.deepEqual(Object.values(box).map(value => Math.round(value)), [0, -40, 260, 100]);
  assert.equal(lectureUnion([]), null);
});
