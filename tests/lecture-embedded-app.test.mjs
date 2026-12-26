import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { test } from 'node:test';
import vm from 'node:vm';
import { EEVL_SITE, isLectureAppInside, lectureAppContent } from '../assets/js/lecture/app.js';
import { serializeLecture, validateLecture } from '../assets/js/lecture/document.js';
import { blankLecture } from '../assets/js/lecture/editor-state.js';
import { buildLectureApp, lectureAppElement, lectureAppEquations, lectureAppFiles, lectureAppPackage, lectureAppSize } from '../assets/js/lecture/embedded-app.js';
import { buildLecturePage } from '../assets/js/lecture/page.js';

const read = path => readFile(new URL(`../${path}`, import.meta.url), 'utf8');
const apps = JSON.parse(await read('data/simulators.json')).filter(app => app.lessonFile);
const hash = text => `'sha256-${createHash('sha256').update(text).digest('base64')}'`;
const policy = html => /Content-Security-Policy" content="([^"]+)"/.exec(html)[1];
/** Drawings of createLectureMath, which needs a browser. */
const drawing = ({ latex, mode }, index) => ({ latex, mode, svg: `<svg xmlns="http://www.w3.org/2000/svg" width="2em" height="1.5em" viewBox="0 0 80 60" role="img" aria-label="${latex.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')}" data-math="${mode}" data-depth="${index % 2 ? '0.5em' : '0em'}"><title>t</title><g fill="currentColor"><path d="M0 0L${index % 3} 1Z"/><path d="M5 5H9"/></g></svg>` });

async function ready(app, lang) {
  const source = JSON.parse(await read(lectureAppPackage(app.id)));
  const { language, ...paths } = lectureAppFiles(source, lang);
  assert.equal(paths.messages, `locales/${language}.json`);
  const locales = await read(paths.locales);
  // The real texts and styles of the site are the business of the browser check.
  const messages = Object.fromEntries(source.messages.map(key => [key, `${key} <${language}>`]));
  const styles = paths.styles.map(path => `/* ${path}\n */\n.a {\n  color: red;\n}\n`);
  const texts = JSON.parse(locales)[language];
  const equations = lectureAppEquations(source, texts);
  return { source, texts, equations, app: buildLectureApp(source, { language, styles, texts, messages: { ...messages, other: 'x' }, drawings: equations.map(drawing) }) };
}
function lesson(app, attrs = {}, count = 1) {
  const data = blankLecture('pt-BR', 'Aula', 'Início');
  const content = lectureAppContent(app, 'pt-BR');
  Object.assign(content.attrs, attrs);
  data.slides[0].objects = Array.from({ length: count }, (_, index) => ({ id: `app-${index}`, content: structuredClone(content) }));
  return data;
}
const inside = { 'data-app-from': 'lesson' };

test('Aplicativo na aula: cada um do catálogo tem um pacote com o código em um script clássico', async () => {
  assert.ok(apps.length);
  for (const app of apps) {
    assert.equal(app.lessonFile, true, app.id);
    assert.equal(app.lessonView, true, `${app.id}: só o modo compacto vai na aula`);
    const source = JSON.parse(await read(lectureAppPackage(app.id)));
    assert.deepEqual([source.id, source.page], [app.id, app.path]);
    new vm.Script(source.script);
    assert.doesNotMatch(source.script, /\bimport\b\s*[({"']|\bfetch\(|<\/script|<!--/i);
    assert.doesNotMatch(source.main, /<script| style=| on[a-z]+=|(?:href|src)="(?!https:|#)/i);
  }
});

test('Aplicativo na aula: a página leva os textos de um idioma e cada contorno das equações uma vez', async () => {
  for (const app of apps) for (const [lang, language] of [['pt-BR', 'pt-BR'], ['pt', 'pt-BR'], ['es-UY', 'es'], ['fr', 'en']]) {
    const { app: { html, data, style, script }, texts, equations } = await ready(app, lang);
    assert.match(html, new RegExp(`^<!doctype html>\n<html lang="${language}" data-lesson-page="">`));
    assert.equal(html.match(/<script type="application\/json" id="lesson-app-data"><\/script>/g).length, 1);
    assert.deepEqual(data.files['locales.json'], { [language]: texts });
    assert.deepEqual(data.messages, Object.fromEntries(['fullSimulator', 'fixedValues', 'stateVersion', 'stateInvalid'].map(key => [key, `${key} <${language}>`])));
    assert.deepEqual(Object.keys(data.equations), equations.map(({ latex, mode }) => `${mode} ${latex}`));
    assert.deepEqual(data.outlines, ['M0 0L0 1Z', 'M5 5H9', 'M0 0L1 1Z', 'M0 0L2 1Z']);
    assert.ok(Object.values(data.equations).every(svg => !/title|xmlns|style=|data-/.test(svg) && / d="\d"/.test(svg)));
    // KaTeX draws 1.21 times the text around.
    assert.match(style, /\.lesson-equation-1 \{ width: 2\.42em !important; height: 1\.815em !important; vertical-align: -0\.605em !important; \}/);
    assert.ok(html.includes(`<style>${style}</style>`) && html.includes(`<script>${script}</script>`));
    assert.ok(style.startsWith('.a {\ncolor: red;\n}\n.a {'), 'sem comentários nem recuo');
  }
});

test('Aplicativo na aula: o arquivo leva um pacote por aplicativo, autorizado por hash, e não alcança o site', async () => {
  const [app] = apps;
  const { app: built } = await ready(app, 'pt-BR');
  const html = buildLecturePage(lesson(app, inside, 2), { packages: [built] });
  assert.equal(html.match(/<template data-eevl-lecture-app=/g).length, 1);
  const text = /<template data-eevl-lecture-app="[^"]+">([\s\S]*?)<\/template>/.exec(html)[1];
  assert.doesNotMatch(text, /[<&]/, 'nada nele é lido como HTML');
  assert.deepEqual(JSON.parse(text), { html: built.html, data: built.data });
  assert.ok(html.includes(lectureAppElement(built)));
  assert.equal(new TextEncoder().encode(lectureAppElement(built)).length, lectureAppSize(built));
  const rules = policy(html);
  assert.ok(rules.includes(hash(built.script)) && rules.includes(hash(built.style)));
  assert.doesNotMatch(rules, /https?:|unsafe|frame-src/);
  // The package only goes when the lesson asks for it. Without the package, or with another address, the application opens from the site.
  const site = `frame-src ${EEVL_SITE}`;
  for (const [data, packages] of [[lesson(app), [built]], [lesson(app, inside), []]]) {
    const page = buildLecturePage(data, { packages });
    assert.ok(!page.includes('<template data-eevl-lecture-app=') && policy(page).includes(site));
  }
  const other = lesson(app, inside);
  other.slides[0].objects[0].content.children[0].attrs.href = `${EEVL_SITE}simulators/a/b/index.html`;
  assert.ok(policy(buildLecturePage(other, { packages: [built] })).includes(site));
  const both = lesson(app, inside, 2);
  delete both.slides[0].objects[1].content.attrs['data-app-from'];
  assert.ok(policy(buildLecturePage(both, { packages: [built] })).includes(site));
});

test('Aplicativo na aula: o formato guarda a escolha, e só com o modo compacto', () => {
  const [app] = apps;
  const data = lesson(app, inside);
  validateLecture(data);
  assert.equal(isLectureAppInside(data.slides[0].objects[0].content), true);
  assert.equal(isLectureAppInside(lesson(app).slides[0].objects[0].content), false);
  assert.match(serializeLecture(data), /data-app-from="lesson"/);
  assert.throws(() => validateLecture(lesson(app, { 'data-app-from': 'site' })), { code: 'invalid-app' });
  const full = lesson(app, inside);
  delete full.slides[0].objects[0].content.attrs['data-app-view'];
  assert.throws(() => validateLecture(full), { code: 'invalid-app' });
});
