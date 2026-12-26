import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { test } from 'node:test';
import { EEVL_SITE, findLectureApp, LECTURE_APP_VALUES_LIMIT, LECTURE_COMPACT_APPS, lectureAppContent } from '../assets/js/lecture/app.js';
import { serializeLecture, validateLecture } from '../assets/js/lecture/document.js';
import { blankLecture } from '../assets/js/lecture/editor-state.js';
import { isLecturePlaceholder, LECTURE_AREA_ROLES, LECTURE_LAYOUTS } from '../assets/js/lecture/layouts.js';
import { buildLecturePage } from '../assets/js/lecture/page.js';
import { addLectureSlide, applyLectureLayout, newLecture } from '../assets/js/lecture/slide-layout.js';

const apps = JSON.parse(await readFile(new URL('../data/simulators.json', import.meta.url), 'utf8'));
const lesson = content => {
  const data = blankLecture('pt-BR', 'Aula', 'Início');
  if (content) data.slides[0].objects.push({ id: 'app', content });
  return data;
};

test('Lecture L5: todo aplicativo do catálogo pode entrar na aula, em três idiomas', () => {
  assert.ok(apps.length > 20);
  for (const app of apps) for (const lang of ['pt-BR', 'en', 'es-MX']) {
    const content = lectureAppContent(app, lang);
    assert.ok(content.children[0].children[0]);
    validateLecture(lesson(content));
    assert.equal(findLectureApp(content.children[0].attrs.href, apps).id, app.id);
  }
  assert.match(serializeLecture(lesson(lectureAppContent(apps.find(app => app.id === 'entropy-coding'), 'pt-BR'))),
    /<div data-app="entropy-coding" data-app-view="compact" id="app"><a href="https:\/\/lucasbellinaso\.github\.io\/electrical-engineering-virtual-lab\/simulators\/[^"]+">Codificação de entropia[^<]*<\/a><\/div>/);
});

test('Lecture L5: endereço reconhecido nas formas usuais, e só no site do EEVL', () => {
  const { id, path } = apps.find(app => app.id === 'entropy-coding');
  const folder = path.replace('index.html', '');
  for (const address of [path, folder, folder.slice(0, -1), `${folder}?lang=en#a`]) assert.equal(findLectureApp(EEVL_SITE + address, apps)?.id, id, address);
  for (const address of ['', 'x', 'https://example.com/' + path, EEVL_SITE, `${EEVL_SITE}simulators/`, EEVL_SITE.replace('lucas', 'outro') + path]) {
    assert.equal(findLectureApp(address, apps), null, address);
  }
});

test('Lecture L5: recusa aplicativo com outro endereço, conteúdo ou atributo', () => {
  const link = (href, children = ['t']) => ({ tag: 'a', attrs: { href }, children });
  const app = (children, attrs = {}) => ({ tag: 'div', attrs: { 'data-app': 'entropy-coding', ...attrs }, children });
  const good = `${EEVL_SITE}simulators/a/b/index.html`;
  validateLecture(lesson(app([link(good)])));
  for (const content of [app([]), app([link('https://example.com/simulators/a/')]), app([link(`${EEVL_SITE}simulators/../../x/`)]), app([link(`${EEVL_SITE}simulators/a/?x=1`)]),
    app([link(good), link(good)]), app(['texto', link(good)]), app([link(good)], { 'data-shape': 'box' }), app([link(good)], { 'data-app': 'A b' }), app([link(good)], { 'data-app-view': 'full' })]) {
    assert.throws(() => validateLecture(lesson(content)), { code: 'invalid-app' });
  }
});

test('Lecture L5: valores, parte inicial e controles que o professor deixa, só no modo compacto', () => {
  const entropy = apps.find(app => app.id === 'entropy-coding');
  const withSetup = (attrs, view = 'compact') => {
    const content = lectureAppContent(entropy, 'pt-BR');
    Object.assign(content.attrs, attrs);
    if (!view) delete content.attrs['data-app-view'];
    return lesson(content);
  };
  const values = JSON.stringify({ version: 1, state: { mode: 'text', text: 'ação "<b>" & \'x\'', preset: '' } });
  const all = { 'data-app-values': values, 'data-app-part': 'tree', 'data-app-controls': 'message new-seed', 'data-app-limits': 'length=100:500:50' };
  validateLecture(withSetup(all));
  validateLecture(withSetup({ 'data-app-controls': '' }));
  const html = serializeLecture(withSetup(all));
  assert.ok(html.includes('data-app-controls="message new-seed"') && html.includes('data-app-part="tree"'));
  assert.doesNotMatch(/<div data-app[^]*?<a /.exec(html)[0], /<b>/, 'os valores são texto');
  for (const [name, value] of Object.entries(all)) assert.throws(() => validateLecture(withSetup({ [name]: value }, '')), { code: 'invalid-app' }, name);
  for (const attrs of [
    ...['', '{', '1', 'null', '[]', '{"version":1}', '{"version":"1","state":{}}', '{"version":1,"state":[]}', '{"version":1,"state":null}', '{"version":1,"state":{},"app":"x"}',
      // Short in the lesson and long in the address: 1e9 is written there as 1000000000.
      `{"version":1,"state":{"list":[${Array(2400).fill('1e9').join(',')}]}}`,
      JSON.stringify({ version: 1, state: { text: 'é'.repeat(LECTURE_APP_VALUES_LIMIT / 2) } })].map(text => ({ 'data-app-values': text })),
    ...['', 'length', 'length=5:1', 'length=1:2,seed=1:2', 'length=1:2 length=1:3'].map(text => ({ 'data-app-limits': text })),
    ...['', 'A', 'a b', '&setup=1', 'a"'].map(text => ({ 'data-app-part': text })),
    ...[' ', 'a,b', 'a  b', ' a', 'Mean', 'a&b'].map(text => ({ 'data-app-controls': text })),
  ]) assert.throws(() => validateLecture(withSetup(attrs)), { code: 'invalid-app' }, JSON.stringify(attrs).slice(0, 80));
});

test('Lecture L5: a CSP só abre o site do EEVL, e só em aula com aplicativo', () => {
  const policy = html => /Content-Security-Policy" content="([^"]+)"/.exec(html)[1];
  assert.doesNotMatch(policy(buildLecturePage(lesson())), /frame-src|https:/);
  assert.doesNotMatch(buildLecturePage(lesson()), /mountLectureApp/);
  const withApp = policy(buildLecturePage(lesson(lectureAppContent(apps[0], 'pt-BR'))));
  assert.match(withApp, new RegExp(`; frame-src ${EEVL_SITE.replaceAll('.', '\\.')};`));
  assert.deepEqual(withApp.match(/https:[^ ;]+/g), [`${EEVL_SITE}logoEEVL.svg`, EEVL_SITE]);
});

test('Lecture L5: o aplicativo ocupa uma área do layout e se mantém na troca de layout', () => {
  const entropy = apps.find(app => app.id === 'entropy-coding');
  const lesson = newLecture('pt-BR', 'Aula');
  const slideId = addLectureSlide(lesson, 'title-content');
  const [area] = lesson.slides[1].objects;
  assert.ok(LECTURE_AREA_ROLES.content.offers.includes('app'));
  area.content = lectureAppContent(entropy, 'pt-BR');
  assert.equal(isLecturePlaceholder(area), false);
  assert.match(serializeLecture(lesson), /<div data-app="entropy-coding" data-app-view="compact" data-area="content" [^>]*id="conteudo-1"><a /);
  applyLectureLayout(lesson, slideId, 'two-columns');
  const [app, empty] = lesson.slides[1].objects;
  assert.deepEqual(app.content, lectureAppContent(entropy, 'pt-BR'));
  assert.deepEqual([app.layout.width, isLecturePlaceholder(empty)], [LECTURE_LAYOUTS['two-columns'].areas[0].box.width, true]);
  validateLecture(lesson);
});

test('Lecture L5: a lista do modo compacto que a aula leva é a do catálogo', () => {
  assert.deepEqual({ ...LECTURE_COMPACT_APPS }, Object.fromEntries(apps.filter(app => app.lessonView).map(app => [app.id, app.path.replace('index.html', '')])
    .sort(([a], [b]) => a < b ? -1 : 1)));
});
