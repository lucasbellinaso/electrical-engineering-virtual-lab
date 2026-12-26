// Presenter page of the Lecture: the shared presentation view (assets/js/presenter/view.js) and, on the annotation screen, the
// next slide, the moves, the notes, the lesson time and the clock, the black or white screen and a slide by its number. Arrows and
// Page Up/Down move in both windows, as a presentation clicker does; B or ".", W or ",", and a number followed by Enter work too.
// Nothing here runs the lesson: the next slide is a passive mirror and each move is a request that the teacher's tab validates.
import { createPresenterView } from '../../assets/js/presenter/view.js?v=1.1.107';
import { followLectureTimer, lecturePresenterText, validLectureAction, validLectureState } from './presenter-core.js';

const $ = id => document.getElementById(id);
const session = new URLSearchParams(location.search).get('session') || '';
let lang = 'pt-BR', slides = null, nextRevision = -1, preview = false;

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

function paint(state, { preview: annotating, lang: language }) {
  const changedLanguage = language !== lang;
  lang = language;
  preview = annotating;
  slides = state.slides;
  if (changedLanguage) retext();
  paintCover();
  if (preview) tick();
  $('lecture-side').hidden = !preview;
  const { presenting, position, total, next, nextTitle, notes } = slides;
  for (const id of ['lecture-next-title', 'lecture-position', 'lecture-notes-title']) $(id).closest('section, div').hidden = !presenting;
  $('lecture-editing').hidden = presenting;
  if (!presenting) return;
  $('lecture-position').textContent = lecturePresenterText(lang, 'position', { n: position, total });
  $('lecture-go-number').max = String(total);
  $('lecture-next-box').toggleAttribute('data-empty', !next);
  $('lecture-next-name').textContent = next ? nextTitle : lecturePresenterText(lang, 'end');
  const notesBox = $('lecture-notes');
  notesBox.toggleAttribute('data-empty', !notes.trim());
  const shown = notes.trim() ? notes : lecturePresenterText(lang, 'noNotes');
  if (notesBox.textContent !== shown) notesBox.textContent = shown;
  if (next) sendNext(changedLanguage);
}

// The black or white screen: the projection draws it over everything; the annotation screen keeps the slide and says so.
function paintCover() {
  const screen = slides?.presenting ? slides.screen : null;
  const cover = $('lecture-cover');
  cover.hidden = preview || !screen;
  if (screen) cover.dataset.color = screen; else delete cover.dataset.color;
  const notice = $('lecture-covered');
  notice.hidden = !screen;
  if (screen) {
    notice.dataset.color = screen;
    notice.textContent = lecturePresenterText(lang, 'covered', { color: lecturePresenterText(lang, screen === 'white' ? 'colorWhite' : 'colorBlack') });
  }
  for (const color of ['black', 'white']) $(`lecture-${color}`).setAttribute('aria-pressed', String(screen === color));
}

// Lesson time, from when the teacher started presenting (slides.startedAt); Pause and Reset are kept for this presenter session
// if the annotation screen opens again.
const TIMER_KEY = `eevl-lecture-timer:${session}`;
let timer = { start: null, paused: null, anchor: null };
try { timer = { ...timer, ...JSON.parse(sessionStorage.getItem(TIMER_KEY) || '{}') }; } catch { /* a fresh timer */ }
const keepTimer = () => { try { sessionStorage.setItem(TIMER_KEY, JSON.stringify(timer)); } catch { /* memory only */ } };
const elapsed = () => timer.start === null ? 0 : (timer.paused ?? Date.now()) - timer.start;
function duration(ms) {
  const s = Math.floor(ms / 1000), h = Math.floor(s / 3600), m = Math.floor(s / 60) % 60, pad = n => String(n).padStart(2, '0');
  return h ? `${h}:${pad(m)}:${pad(s % 60)}` : `${m}:${pad(s % 60)}`;
}
function tick() {
  if (!preview) return;
  const followed = followLectureTimer(timer, slides?.presenting ? slides.startedAt : null);
  if (followed !== timer) { timer = followed; keepTimer(); }
  $('lecture-timer').textContent = duration(elapsed());
  $('lecture-clock').textContent = new Intl.DateTimeFormat(lang, { hour: '2-digit', minute: '2-digit' }).format(new Date());
  const pause = $('lecture-timer-pause');
  pause.setAttribute('aria-pressed', String(timer.paused !== null));
  pause.textContent = lecturePresenterText(lang, timer.paused !== null ? 'resume' : 'pause');
}
setInterval(tick, 1000);
$('lecture-timer-pause').addEventListener('click', () => {
  if (timer.start === null) return;
  if (timer.paused === null) timer.paused = Date.now();
  else { timer.start += Date.now() - timer.paused; timer.paused = null; }
  keepTimer(); tick();
});
$('lecture-timer-reset').addEventListener('click', () => {
  timer = { ...timer, start: slides?.presenting ? Date.now() : null, paused: null };
  keepTimer(); tick();
});

const view = createPresenterView({ validateState: validLectureState, validateAction: validLectureAction, onState: paint });
const send = command => view.sendAction({ type: 'lecture', command });
for (const button of document.querySelectorAll('[data-command]')) button.addEventListener('click', () => send(button.dataset.command));
$('lecture-go').addEventListener('submit', event => {
  event.preventDefault();
  const number = Number($('lecture-go-number').value);
  if (Number.isSafeInteger(number) && number >= 1) view.sendAction({ type: 'lecture', command: 'go', position: number });
  $('lecture-go-number').value = '';
});

// A presentation clicker sends Page Down and Page Up; the arrows work too. Typing an annotation, or a control that uses the
// arrows itself (the colors), keeps them.
const MOVES = { ArrowRight: 'next', ArrowDown: 'next', PageDown: 'next', ArrowLeft: 'previous', ArrowUp: 'previous', PageUp: 'previous' };
// B, W and the slide number as in the player. On the annotation screen B also picks the box tool while the drawing surface has the
// focus: "." gives the black screen there, as clickers with a black screen button send.
const SCREENS = { b: 'black', '.': 'black', w: 'white', ',': 'white' };
let typed = '', typedAt = 0;
document.addEventListener('keydown', event => {
  if (event.defaultPrevented || event.altKey || event.ctrlKey || event.metaKey || !slides?.presenting) return;
  if (event.target.closest?.('input, textarea, select, [contenteditable="true"], [role="radiogroup"], .presenter-annotation-toolbar')) return;
  if (/^[0-9]$/.test(event.key)) {
    typed = event.timeStamp - typedAt < 2000 ? typed + event.key : event.key;
    typedAt = event.timeStamp;
    return;
  }
  const number = event.timeStamp - typedAt < 2000 ? Number(typed) : 0;
  typed = '';
  if (event.key === 'Enter' && number >= 1 && !event.target.closest?.('button, a')) {
    event.preventDefault();
    view.sendAction({ type: 'lecture', command: 'go', position: number });
    return;
  }
  const command = MOVES[event.key] ?? SCREENS[event.key.toLowerCase()];
  if (!command) return;
  event.preventDefault();
  send(command);
});
retext();
