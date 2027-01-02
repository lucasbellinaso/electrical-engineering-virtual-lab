import { EEVL_SITE, isLectureApp, LECTURE_COMPACT_APPS, mountLectureApp } from '../../assets/js/lecture/app.js';
import { cropLectureImage } from '../../assets/js/lecture/crop.js';
import { buildLecturePage } from '../../assets/js/lecture/page.js';
import { lecturePictures } from '../../assets/js/lecture/pictures.js';
import { lecturePlayer } from '../../assets/js/lecture/player.js';
import { lectureAnswers } from '../../assets/js/lecture/question-answers.js';
import { createLectureQuestions } from '../../assets/js/lecture/question-view.js';
import { lectureScripts } from './script-engine.js';
import { lectureReading } from '../../assets/js/lecture/reading.js';
import { paintLectureShape } from '../../assets/js/lecture/shape.js';
import { isLectureSimPart, LECTURE_SIM_APPS, mountLectureSimulation } from '../../assets/js/lecture/sim.js';
import { paintLectureTable } from '../../assets/js/lecture/table.js';

// Beside the applications, as on the site or in a local copy of it, the preview uses them. The saved file uses the site.
export const previewSite = location.protocol.startsWith('http') ? new URL('../../', location.href).href : EEVL_SITE;

// The page of the student, parsed as inert data, and what it brings to the frame: its styles, language and title. It is read in a
// template, where a style element is only text: in a document of DOMParser, browsers such as Chromium 153 hold it against the policy of the editor.
const HEAD = 'meta, title, style, script';
function readLesson(frame, model, html) {
  const page = frame.contentDocument, template = document.createElement('template');
  template.innerHTML = html;
  const source = template.content;
  const rules = new frame.contentWindow.CSSStyleSheet();
  rules.replaceSync([...source.querySelectorAll('style')].map(style => style.textContent).join('\n'));
  page.adoptedStyleSheets = [rules];
  page.documentElement.lang = model.lang;
  page.title = model.title;
  return [...source.children].filter(element => !element.matches(HEAD));
}

// Which application of the lesson an element is: its slide and its setup as written in the page, with a count for repeats. The
// same application in the lesson written again keeps what was done in it (updateLecturePresentation). A part of a simulation is
// the same only while the start of its simulation is the same too.
const appKeys = new WeakMap();
const APPS = '[data-app], [data-sim]';
function nameApps(sources, elements) {
  const found = sources.flatMap(element => [...element.querySelectorAll(APPS)]);
  const placed = elements.flatMap(element => [...element.querySelectorAll(APPS)]);
  const seen = new Map();
  found.forEach((source, at) => {
    const start = source.hasAttribute('data-sim') ? `\n${source.getRootNode().getElementById(source.dataset.sim)?.textContent ?? ''}` : '';
    const name = `${source.closest('section')?.id ?? ''}\n${source.outerHTML}${start}`, count = seen.get(name) ?? 0;
    seen.set(name, count + 1);
    if (placed[at]) appKeys.set(placed[at], `${name}\n${count}`);
  });
  return placed;
}

// `kept`: applications that are not opened, because a running frame is about to be moved into them.
function startPlayer(page, index, focus, kept = new Set(), apps = true) {
  const open = element => {
    if (!apps || kept.has(element)) return;
    if (element.hasAttribute('data-sim')) mountLectureSimulation(element, previewSite, LECTURE_SIM_APPS);
    else mountLectureApp(element, EEVL_SITE, previewSite, LECTURE_COMPACT_APPS);
  };
  const player = lecturePlayer(page, {}, paintLectureShape, cropLectureImage, open, paintLectureTable, lectureReading, null,
    // What the teacher answers here is only a test: it is not kept.
    (owner, lang) => createLectureQuestions(owner, lectureAnswers, lang, { keep: false, scripts: lectureScripts }), null, lecturePictures);
  // The browser names the file of a print after the page at the top, that is the editor, and not after the lesson in the frame.
  const own = document.title, view = page.defaultView;
  view.addEventListener('beforeprint', () => { document.title = page.title; });
  view.addEventListener('afterprint', () => { document.title = own; });
  // A frame shown nowhere (the stage of the presenter mode) takes neither the focus nor the address of the editor.
  if (focus) player.show(player.placeOf(index + 1));
  else player.show(player.placeOf(index + 1), { focus: false, hash: false });
  // The frame has the address of the editor: a link to a slide or object must not load it.
  page.querySelector('main')?.addEventListener('click', event => {
    const link = event.target.closest?.('a[href^="#"]');
    if (!link) return;
    event.preventDefault();
    player.go(link.getAttribute('href').slice(1));
  });
  return player;
}

/**
 * Writes the presented lesson into an empty frame of this page and starts the player on the slide at `index` (`html` is the page of
 * the lesson when the caller has it already; without `apps` the applications stay closed). The page of the
 * student is parsed as inert data: no script of it runs, and the engine is the editor's. The frame must be in the document.
 */
export function renderLecturePresentation(frame, model, equations, index, { html = buildLecturePage(model, { equations }), focus = true, apps = true } = {}) {
  const page = frame.contentDocument;
  // An empty frame has no doctype, and tables would ignore the colors of the slide.
  page.open();
  page.write('<!doctype html><title></title><body>');
  page.close();
  const sources = readLesson(frame, model, html), elements = sources.map(element => page.importNode(element, true));
  nameApps(sources, elements);
  page.body.replaceChildren(...elements);
  return startPlayer(page, index, focus, new Set(), apps);
}

/**
 * Writes the lesson again in a frame where `player` presents it, in the same page: an application whose slide and setup did not
 * change keeps its frame running, with what was done in it. The new lesson goes in before the old one and its player starts without
 * opening such an application, and arranges the slide with the frame still out of it (a frame put in place the usual way loads
 * again); then Element.moveBefore, which keeps a frame running, takes the frame into it, and the old lesson goes away. Without that move, or with nothing presented yet, the page is written anew.
 */
export function updateLecturePresentation(frame, player, model, equations, index, { html = buildLecturePage(model, { equations }), focus = false } = {}) {
  const page = frame.contentDocument;
  if (!player || typeof page.body?.moveBefore !== 'function') return renderLecturePresentation(frame, model, equations, index, { html, focus });
  const open = new Map();
  for (const element of page.querySelectorAll(APPS)) {
    const key = appKeys.get(element);
    if (key && element.dataset.appState === 'open' && element.querySelector(':scope > .app-frame')) open.set(key, element);
  }
  player.destroy();
  const before = [...page.body.childNodes];
  const sources = readLesson(frame, model, html), elements = sources.map(element => page.importNode(element, true));
  const moves = [];
  for (const element of nameApps(sources, elements)) {
    const key = appKeys.get(element), running = open.get(key);
    if (!running) continue;
    open.delete(key);
    moves.push([element, running]);
  }
  // First in the page, so that the player finds this lesson and not the old one.
  page.body.prepend(...elements);
  const started = startPlayer(page, index, focus, new Set(moves.map(([element]) => element)));
  for (const [element, running] of moves) {
    for (const child of [...running.children]) if (child.matches('.app-frame')) element.moveBefore(child, null);
    element.dataset.appState = 'open';
  }
  for (const node of before) node.remove();
  return started;
}

/**
 * The lesson being edited as a PDF, `slides` or `reading`, by the print window of the browser, without saving or opening it: a frame out of
 * sight has it for as long as the window is open. With applications it covers the editor instead, with a curtain, since a frame out of sight
 * draws nothing. `printed` is false when the browser does not print and null when the teacher gives up, and `plain` has the names of the
 * applications that are only a link in the PDF.
 */
export async function printLecture(model, equations, kind) {
  const frame = document.createElement('iframe');
  frame.className = 'paper-frame';
  const apps = model.slides.some(({ objects }) => objects.some(({ content }) => isLectureApp(content) || isLectureSimPart(content)));
  if (apps) frame.dataset.apps = '';
  else {
    frame.tabIndex = -1;
    frame.setAttribute('aria-hidden', 'true');
  }
  document.body.append(frame);
  try {
    const player = renderLecturePresentation(frame, model, equations, 0, { focus: false });
    const printed = await player.exportPaper(kind);
    return { printed, plain: player.plain };
  } finally {
    frame.remove();
  }
}

// A key as the teacher would press it in the presentation: the player handles black and white screens and slide numbers itself.
const press = (page, key) => page.body.dispatchEvent(new page.defaultView.KeyboardEvent('keydown', { key, bubbles: true, cancelable: true }));

/**
 * Presents the lesson being edited, without saving it. The page of the student is parsed as inert data and
 * placed in an empty frame, where the same engine runs from the editor. No script of the page is executed.
 */
export function createPresentation({ label, onClose, onOpen = () => {} }) {
  const dialog = document.getElementById('presentation');
  let player = null, presented = null;
  let opened = false;

  function close() {
    if (!dialog.open) return;
    const index = player ? player.number - 1 : 0;
    player = null;
    if (document.fullscreenElement) void document.exitFullscreen().catch(() => {});
    dialog.close();
    dialog.replaceChildren();
    onClose(index, opened);
  }
  // Escape with the focus outside of the frame.
  dialog.addEventListener('cancel', event => { event.preventDefault(); close(); });

  return {
    get isOpen() { return dialog.open && !!player; },
    /** The window of the frame where the lesson is presented, or null. */
    get window() { return dialog.open && player ? dialog.querySelector('iframe')?.contentWindow ?? null : null; },
    /** Index in the lesson of the slide on the screen. */
    get index() { return player ? player.number - 1 : -1; },
    /** The lesson presented, as it was when the presentation opened, and the id of the slide on the screen. */
    get model() { return player ? presented : null; },
    get slideId() { return player ? presented.slides[player.number - 1]?.id : undefined; },
    /** One click forward or back, as the buttons of the bar: the next step of the slide, or else the next slide. */
    step(direction) {
      const control = this.window?.document.querySelector(direction > 0 ? '.lecture-bar [data-next]' : '.lecture-bar [data-previous]');
      if (control && control.getAttribute('aria-disabled') !== 'true') control.click();
    },
    /** The black or white screen of the player that covers the slide, as 'black' or 'white', or null. */
    get screen() {
      const blank = this.window?.document.querySelector('.lecture-blank');
      if (!blank) return null;
      return /255|#fff/i.test(blank.style.getPropertyValue('background')) ? 'white' : 'black';
    },
    /** Covers the slide with a black or white screen, as the keys B and W do, or shows it again with null. */
    cover(color) {
      const page = this.window?.document;
      if (!page || player?.reading) return;
      if (this.screen) press(page, 'u');
      if (color) press(page, color === 'white' ? 'w' : 'b');
    },
    /** Shows the slide at `index` in the lesson, as opening the presentation there does, and uncovers the screen. */
    goTo(index) {
      const page = this.window?.document;
      if (!page || !player || player.reading || !Number.isSafeInteger(index) || index < 0) return;
      if (this.screen) press(page, 'u');
      player.show(player.placeOf(index + 1));
    },
    /** `reading` opens it as continuous text. */
    open(model, equations, index, reading = false) {
      opened = reading;
      const frame = document.createElement('iframe');
      frame.title = model.title;
      frame.allow = 'fullscreen';
      dialog.replaceChildren(frame);
      dialog.showModal();
      const page = frame.contentDocument;
      player = renderLecturePresentation(frame, model, equations, index);
      presented = model;
      player.setReading(reading);

      const back = page.createElement('button');
      back.type = 'button';
      back.dataset.back = '';
      back.textContent = '✕';
      back.title = label('back-to-editor');
      back.setAttribute('aria-label', back.title);
      back.addEventListener('click', close);
      page.querySelector('.lecture-bar').append(back);
      // The presenter mode adds its control to the bar (presenter.js).
      onOpen(page);
      // The player uses Escape to leave a blank screen. F5 starts over instead of loading the editor again.
      page.addEventListener('keydown', event => {
        if (event.key === 'F5' && !event.ctrlKey && !event.metaKey) { event.preventDefault(); if (!event.shiftKey) player.show(0); }
        if (event.key === 'Escape' && !event.defaultPrevented && !page.fullscreenElement) close();
      });
      frame.focus();
    },
  };
}
