// Presenter page of the Lecture: the shared presentation view (assets/js/presenter/view.js) and, on the annotation screen, the
// next slide, the moves and the notes. Arrows and Page Up/Down move in both windows, as a presentation clicker does.
// Nothing here runs the lesson: the next slide is a passive mirror and each move is a request that the teacher's tab validates.
import { createPresenterView } from '../../assets/js/presenter/view.js?v=1.1.107';
import { lecturePresenterText, validLectureAction, validLectureState } from './presenter-core.js';

const $ = id => document.getElementById(id);
const session = new URLSearchParams(location.search).get('session') || '';
let lang = 'pt-BR', slides = null, nextRevision = -1;

// The next slide uses the same passive mirror page as the projection.
const nextFrame = $('lecture-next-frame');
const mirrorUrl = new URL('../../assets/presenter/mirror.html?v=1.1.90', import.meta.url);
mirrorUrl.searchParams.set('session', session);
function sendNext(force = false) {
  if (!slides?.next || (!force && slides.next.revision === nextRevision)) return;
  nextRevision = slides.next.revision;
  nextFrame.contentWindow?.postMessage({ type: 'mirror-state', session, snapshot: slides.next, lang, theme: 'light' }, location.origin);
}
addEventListener('message', event => {
  if (event.origin === location.origin && event.source === nextFrame.contentWindow && event.data?.type === 'mirror-ready' && event.data.session === session) sendNext(true);
});
nextFrame.src = mirrorUrl.href;
const fit = () => { const box = $('lecture-next-box'); nextFrame.style.transform = `scale(${box.clientWidth / 480})`; };
new ResizeObserver(fit).observe($('lecture-next-box'));

function retext() {
  for (const element of document.querySelectorAll('[data-lecture]')) element.textContent = lecturePresenterText(lang, element.dataset.lecture);
  nextFrame.title = lecturePresenterText(lang, 'next');
}

function paint(state, { preview, lang: language }) {
  const changedLanguage = language !== lang;
  lang = language;
  slides = state.slides;
  if (changedLanguage) retext();
  $('lecture-side').hidden = !preview;
  const { presenting, position, total, next, nextTitle, notes } = slides;
  for (const id of ['lecture-next-title', 'lecture-position', 'lecture-notes-title']) $(id).closest('section, div').hidden = !presenting;
  $('lecture-editing').hidden = presenting;
  if (!presenting) return;
  $('lecture-position').textContent = lecturePresenterText(lang, 'position', { n: position, total });
  $('lecture-next-box').toggleAttribute('data-empty', !next);
  $('lecture-next-name').textContent = next ? nextTitle : lecturePresenterText(lang, 'end');
  const notesBox = $('lecture-notes');
  notesBox.toggleAttribute('data-empty', !notes.trim());
  const shown = notes.trim() ? notes : lecturePresenterText(lang, 'noNotes');
  if (notesBox.textContent !== shown) notesBox.textContent = shown;
  if (next) sendNext(changedLanguage);
}

const view = createPresenterView({ validateState: validLectureState, validateAction: validLectureAction, onState: paint });
const send = command => view.sendAction({ type: 'lecture', command });
for (const button of document.querySelectorAll('[data-command]')) button.addEventListener('click', () => send(button.dataset.command));

// A presentation clicker sends Page Down and Page Up; the arrows work too. Typing an annotation, or a control that uses the
// arrows itself (the colors), keeps them.
const MOVES = { ArrowRight: 'next', ArrowDown: 'next', PageDown: 'next', ArrowLeft: 'previous', ArrowUp: 'previous', PageUp: 'previous' };
document.addEventListener('keydown', event => {
  const command = MOVES[event.key];
  if (!command || event.defaultPrevented || event.altKey || event.ctrlKey || event.metaKey || !slides?.presenting) return;
  if (event.target.closest?.('input, textarea, select, [contenteditable="true"], [role="radiogroup"], .presenter-annotation-toolbar')) return;
  event.preventDefault();
  send(command);
});
retext();
