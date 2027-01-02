import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { followLectureTimer, lectureSlideIndex, lectureStageSlide, validLectureAction, validLectureSlides, validLectureState, lecturePresenterText, LECTURE_PRESENTER_TEXTS } from '../experiments/lecture-l2/presenter-core.js';
import { validMirror, HTML_TAGS } from '../assets/js/presenter/mirror-schema.js';
import { createAnnotationSession } from '../assets/js/annotations/session.js';

const read = path => readFile(new URL(`../${path}`, import.meta.url), 'utf8');
const mirror = (extra = {}) => ({ width: 480, height: 270, revision: 1, context: 0, cursor: { x: 0, y: 0, visible: false }, sheets: [],
  root: { className: '', styles: {}, bodyStyles: {}, dataset: {}, rootDataset: { lecturePlayer: '' } },
  tree: [{ tag: 'figure', ns: 'html', attrs: {}, styles: {}, children: [{ tag: 'figcaption', ns: 'html', attrs: {}, styles: {}, children: [{ text: 'Figura 1' }] }] }], ...extra });
const slides = (extra = {}) => ({ presenting: true, position: 2, total: 5, title: 'Mapa', next: mirror(), nextTitle: 'Referências', notes: [{ tag: 'p', children: ['Lembrar do ', { tag: 'strong', children: ['NFS'] }] }], screen: null, startedAt: 1767000000000, ...extra });
const state = (extra = {}) => ({ mirror: mirror(), lang: 'pt-BR', theme: 'light', options: { layout: 'mirror', showConsole: false, fontSize: 22 },
  ...createAnnotationSession({ context: 'slide:mapa' }).snapshot(), slides: slides(), ...extra });

test('the presenter state of the Lecture is the shared one plus where the lesson is, the next slide and the notes', () => {
  assert.equal(validLectureState(state()), true);
  assert.equal(validLectureState(state({ slides: slides({ presenting: false, position: 0, next: null, title: '', nextTitle: '', notes: [], startedAt: null }) })), true);
  assert.equal(validLectureState(state({ slides: slides({ next: null, nextTitle: '' }) })), true, 'the last slide has no next one');
  for (const change of [s => delete s.slides, s => s.slides.extra = 1, s => s.slides.position = 6, s => s.slides.position = 0,
    s => s.slides.notes = ['x'.repeat(20001)], s => s.slides.notes = 'texto', s => s.slides.notes = [{ tag: 'script', children: [] }], s => s.slides.notes = [{ tag: 'a', href: 'javascript:x()', children: [] }], s => s.slides.next.tree[0].tag = 'script', s => s.slides.next.tree[0].attrs.onclick = 'x()',
    s => s.slides.presenting = 'yes', s => s.extra = 1, s => s.theme = 'other']) {
    const s = state(); change(s); assert.equal(validLectureState(s), false, String(change));
  }
  assert.equal(validLectureSlides(slides({ presenting: false, position: 1 })), false, 'no position while editing');
  for (const screen of ['black', 'white']) assert.equal(validLectureSlides(slides({ screen })), true, screen);
  assert.equal(validLectureSlides(slides({ screen: 'red' })), false);
  assert.equal(validLectureSlides(slides({ presenting: false, position: 0, screen: 'black', startedAt: null })), false, 'no black screen while editing');
  assert.equal(validLectureSlides(slides({ startedAt: null })), false, 'presenting has a start');
  assert.equal(validLectureSlides(slides({ presenting: false, position: 0, startedAt: 5 })), false, 'editing has none');
  const { screen, ...old } = slides(); assert.equal(validLectureSlides(old), false, 'the screen is always told');
});

test('the presenter page can only ask to move, to go to a slide, to cover the screen or to annotate', () => {
  for (const command of ['next', 'previous', 'black', 'white', 'show']) assert.equal(validLectureAction({ type: 'lecture', command }), true);
  assert.equal(validLectureAction({ type: 'lecture', command: 'go', position: 3 }), true, 'a slide by its number');
  for (const action of [{ type: 'lecture', command: 'save' }, { type: 'lecture', command: 'next', slide: 3 }, { type: 'execute', code: 'x' },
    { type: 'lecture', command: 'go' }, { type: 'lecture', command: 'go', position: 0 }, { type: 'lecture', command: 'go', position: 2.5 },
    { type: 'lecture', command: 'go', position: '3' }, { type: 'lecture', command: 'go', position: 3, slide: 'x' }, { type: 'lecture', command: 'black', position: 1 },
    { type: 'lecture', command: 'present' }])
    assert.equal(validLectureAction(action), false);
  assert.equal(validLectureAction({ type: 'annotation-undo', context: 'slide:mapa' }), true);
});

test('the passive mirror carries figures, quotations and the data attributes of the root element, nothing executable', () => {
  for (const tag of ['figure', 'figcaption', 'blockquote', 'caption', 'h5', 'h6', 'del', 'ins', 'tfoot']) assert.ok(HTML_TAGS.has(tag), tag);
  for (const tag of ['script', 'iframe', 'object', 'embed', 'style', 'link', 'canvas']) assert.ok(!HTML_TAGS.has(tag), tag);
  assert.equal(validMirror(mirror()), true);
  assert.equal(validMirror(mirror({ root: { ...mirror().root, rootDataset: { 'bad key': 'x' } } })), false);
  const { root } = mirror(); delete root.rootDataset;
  assert.equal(validMirror(mirror({ root })), true, 'older captures without the root data stay valid');
});

test('presenter texts in the three languages', () => {
  const keys = Object.keys(LECTURE_PRESENTER_TEXTS['pt-BR']);
  for (const lang of ['en', 'es']) assert.deepEqual(Object.keys(LECTURE_PRESENTER_TEXTS[lang]), keys);
  assert.equal(lecturePresenterText('pt-BR', 'position', { n: 2, total: 5 }), 'Slide 2 de 5');
  assert.equal(lecturePresenterText('fr', 'position', { n: 1, total: 3 }), 'Slide 1 of 3');
});

test('the Lecture uses the shared presenter: controller, mirror, view, annotation screen and the same page resources', async () => {
  const [adapter, view, page, editor, html, presentation, controller, controls] = await Promise.all(['experiments/lecture-l2/presenter.js',
    'experiments/lecture-l2/presenter-view.js', 'experiments/lecture-l2/presenter.html', 'experiments/lecture-l2/editor.js',
    'experiments/lecture-l2/index.html', 'experiments/lecture-l2/presentation.js', 'assets/js/presenter/controller.js', 'assets/js/presenter/controls.js'].map(read));
  assert.match(adapter, /createPresenterController\(/);
  assert.match(adapter, /createMirrorCapture\(/);
  assert.match(adapter, /getAnnotationContext: \(\) => \(slideId\(\) \? `slide:\$\{slideId\(\)\}` : 'lesson'\)/);
  assert.match(adapter, /exclude: node => !!node\?\.closest\?\.\('\.lecture-bar, \.lecture-blank'\)/);
  // The projection is never the editor: the presentation of the editor while it is open, else the stage of the lesson.
  assert.match(adapter, /const target = presentation\.window \?\? stageWindow;/);
  assert.doesNotMatch(adapter, /presentation\.window \?\? editor/);
  assert.match(view, /createPresenterView\(\{ validateState: validLectureState, validateAction: validLectureAction, onState: paint \}\)/);
  assert.match(view, /PageDown: 'next'/);
  assert.match(page, /assets\/presenter\/mirror\.html|presenter-view\.js/);
  assert.doesNotMatch(page, /unsafe-|<script(?![^>]*type="module" src="\.\/presenter-view\.js")/);
  assert.match(editor, /const presenter = location\.protocol\.startsWith\('http'\) \? createLecturePresenter\(/);
  assert.match(html, /assets\/css\/presenter\/host\.css/);
  assert.match(presentation, /onOpen\(page\);/);
  assert.match(presentation, /step\(direction\) \{/);
  // Shared additions: a transparency per context, actions of the application, raising the annotation screen.
  assert.match(controller, /getAnnotationContext = \(\) => 'screen', onAppAction = \(\) => false/);
  assert.match(controller, /if \(onAppAction\(value\) === true\)/);
  assert.match(controls, /const dialogClose = \(\) => \{ if \(dialog\.open\) return;/);
  // The projection never runs the lesson.
  assert.doesNotMatch(view, /lecturePlayer|mountLectureApp|new Worker/);
});

test('the presenter page travels in the offline package of the Lecture', async () => {
  const files = new Set(JSON.parse(await read('data/offline-manifest.json')).integrations.lecture.files);
  for (const file of ['experiments/lecture-l2/presenter.html', 'experiments/lecture-l2/presenter-view.js', 'experiments/lecture-l2/presenter.css',
    'experiments/lecture-l2/presenter-core.js', 'experiments/lecture-l2/presenter.js', 'assets/presenter/mirror.html', 'assets/js/presenter/mirror-entry.js',
    'assets/js/presenter/view.js', 'assets/js/annotations/view.js', 'assets/css/presenter/view.css', 'assets/css/annotations.css', 'assets/css/main.css'])
    assert.ok(files.has(file), file);
});

test('with no projection and no annotation screen, the adapters let go of the canvas streams of their capture', async () => {
  const { readFile } = await import('node:fs/promises');
  const read = path => readFile(new URL(`../${path}`, import.meta.url), 'utf8');
  assert.match(await read('assets/js/presenter/controller.js'), /onStatus\(status\) \{ controls\.setStatus\(status\); if \(status !== 'connected'\) onIdle\(\); \}/);
  assert.match(await read('experiments/lecture-l2/presenter.js'), /onIdle\(\) \{\n\s*try \{ capture\?\.pause\(\); \}[^\n]*\n[^\n]*\n\s*stopStage\(\);/);
  assert.match(await read('assets/js/presenter/mirror-presenter.js'), /onIdle: \(\) => capture\.pause\(\)/);
  const mirror = await read('assets/js/presenter/mirror.js');
  assert.match(mirror, /pause\(\) \{ for \(const element of streams\.keys\(\)\) pictures\.delete\(element\); stopStreams\(\); mark\(\); \}/);
  assert.match(mirror, /for \(const element of \[\.\.\.streams\.keys\(\)\]\) if \(!canvases\.has\(element\)\) release\(element\);/);
});

test('a slide by its position counts only the slides presented, and the lesson time follows when the teacher started presenting', () => {
  const lesson = [{ id: 'a' }, { id: 'b', skip: true }, { id: 'c' }, { id: 'd' }];
  assert.deepEqual([1, 2, 3].map(position => lectureSlideIndex(lesson, position)), [0, 2, 3], 'the hidden slide is skipped, and the last is reachable');
  for (const position of [0, 4, 1.5]) assert.equal(lectureSlideIndex(lesson, position), -1);
  // The annotation screen opens long after the presentation started: the time counts from the start of the presentation.
  const fresh = { start: null, paused: null, anchor: null };
  assert.deepEqual(followLectureTimer(fresh, 1000), { start: 1000, paused: null, anchor: 1000 });
  const paused = { start: 1000, paused: 5000, anchor: 1000 };
  assert.equal(followLectureTimer(paused, 1000), paused, 'pause and reset stay while the same presentation goes on');
  assert.equal(followLectureTimer(paused, null), paused, 'nothing changes while editing');
  assert.deepEqual(followLectureTimer(paused, 9000), { start: 9000, paused: null, anchor: 9000 }, 'presenting again starts over');
});

test('when the lesson is written again on the stage, the projected slide is found by its id, not by its place', () => {
  const lesson = (...ids) => ({ slides: ids.map(id => (typeof id === 'string' ? { id } : id)) });
  const before = lesson('a', 'b', 'c');
  assert.equal(lectureStageSlide(before, lesson('x', 'a', 'b', 'c'), 'b'), 2, 'a slide added before it');
  assert.equal(lectureStageSlide(before, lesson('b', 'c'), 'b'), 0, 'a slide removed before it');
  assert.equal(lectureStageSlide(before, lesson('c', 'b', 'a'), 'b'), 1, 'slides reordered');
  assert.equal(lectureStageSlide(lesson('x', 'a', 'b', 'c'), before, 'b'), 1, 'undo');
  assert.equal(lectureStageSlide(before, lesson('a', 'c'), 'b'), 1, 'the slide removed: the next one that is still there');
  assert.equal(lectureStageSlide(lesson('a', 'b', 'c'), lesson('a', 'b'), 'c'), 1, 'the last slide removed: the one before it');
  assert.equal(lectureStageSlide(before, lesson('a', { id: 'b', skip: true }, 'c'), 'b'), 1, 'hidden: its place, where the player shows the next one');
  assert.equal(lectureStageSlide(null, before, undefined), 0, 'nothing on the stage yet');
});

test('position, titles, notes, transparency and moves come from the lesson on the screen, not from the editor', async () => {
  const adapter = await read('experiments/lecture-l2/presenter.js'), stage = await read('experiments/lecture-l2/presenter-stage.js');
  assert.match(adapter, /const on = view\(\), model = on\.model;/);
  assert.match(adapter, /title: deck\.title\(index, model\)/);
  assert.match(adapter, /const slideId = \(\) => view\(\)\.slideId;/);
  assert.match(adapter, /lectureSlideIndex\(on\.model\.slides, action\.position\)/);
  assert.match(adapter, /lastSlide = presentation\.slideId/);
  assert.doesNotMatch(adapter, /deck\.slides\(\)\[on\.index\]/);
  // The stage moves without taking the focus or the address of the editor.
  assert.match(stage, /player\.step\(direction > 0 \? 1 : -1, QUIET\)/);
  assert.doesNotMatch(stage, /\.click\(\)/);
  assert.match(await read('assets/js/lecture/player.js'), /if \(index !== active\) show\(index, \{ \.\.\.options, complete: way < 0 \}\);/);
});

test('the stage writes the lesson again in the same page and keeps the applications that did not change', async () => {
  const presentation = await read('experiments/lecture-l2/presentation.js'), stage = await read('experiments/lecture-l2/presenter-stage.js');
  const player = await read('assets/js/lecture/player.js');
  assert.match(stage, /updateLecturePresentation\(frame, current, model, equations, index, \{ html: next \}\)/);
  // The frame moves after the player has arranged the slide: arranging it the usual way would load it again.
  assert.match(presentation, /const started = startPlayer\(page, index, focus, new Set\(moves\.map\(\(\[element\]\) => element\)\)\);\n\s*for \(const \[element, running\] of moves\) \{\n\s*for \(const child of \[\.\.\.running\.children\]\) if \(child\.matches\('\.app-frame'\)\) element\.moveBefore\(child, null\);/);
  // Only then is it open: the player arranges an application that is open as already in its place.
  assert.match(presentation, /element\.moveBefore\(child, null\);\n\s*element\.dataset\.appState = 'open';/);
  // Without the move that keeps a frame running, the page is written anew, as before.
  assert.match(presentation, /typeof page\.body\?\.moveBefore !== 'function'\) return renderLecturePresentation\(/);
  // An application is the same when its slide and its setup, as written in the page, are; a part of a simulation, also its start.
  assert.match(presentation, /`\$\{source\.closest\('section'\)\?\.id \?\? ''\}\\n\$\{source\.outerHTML\}\$\{start\}`/);
  assert.match(presentation, /const start = source\.hasAttribute\('data-sim'\) \? `\\n\$\{source\.getRootNode\(\)\.getElementById\(source\.dataset\.sim\)\?\.textContent \?\? ''\}` : '';/);
  // The old player stops listening to the page before the new one starts.
  assert.match(presentation, /player\.destroy\(\);/);
  for (const listener of ["document.addEventListener('keydown', onKey, { signal })", "window.addEventListener('afterprint', endPrint, { signal })"]) assert.ok(player.includes(listener), listener);
  assert.match(player, /function destroy\(\) \{\n\s*ending\.abort\(\);/);
  // The invisible copy that keeps the space of a positioned object never takes a running application with it.
  assert.match(player, /for \(const node of ghost\.querySelectorAll\('\.app-frame, \.app-status'\)\) node\.remove\(\);/);
});
