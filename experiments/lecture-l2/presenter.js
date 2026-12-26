// Presenter mode of the Lecture, on the shared one of assets/js/presenter (docs/PRESENTER-INTEGRATION.md). As in the other
// applications, the projection is a passive mirror and the annotation screen draws over it. While the lesson is presented, the
// mirror is the slide on the screen, each slide keeps its own annotations and the annotation screen shows the next slide, the
// notes and the controls to move, as in the presenter view of the slide programs. While editing, the mirror is the editor.
import { createPresenterController } from '../../assets/js/presenter/controller.js?v=1.1.107';
import { createMirrorCapture, snapshotElement } from '../../assets/js/presenter/mirror.js?v=1.1.90';
import { presenterIcon } from '../../assets/js/presenter/icons.js?v=1.1.107';
import { PRESENTER_HOST_MESSAGES } from '../../assets/js/presenter/messages.js?v=1.1.86';
import { LECTURE_NOTES_LIMIT, lectureSlideIndex, validLectureAction, validLectureState } from './presenter-core.js';

const LANGS = ['pt-BR', 'en', 'es'];
// The miniature of the next slide: the slide is 960 × 540, drawn at half its size.
export const LECTURE_NEXT_SIZE = Object.freeze({ width: 480, height: 270 });
const PREVIEW = 'presenter-preview';

/**
 * `presentation` is createPresentation. `deck` gives what the editor knows: `slides()` of the lesson, `current()` index of the slide
 * in the editor, `notes(index)`, `title(index)`, `miniature(index)` (a slide miniature that is not in the page) and `start()`,
 * which presents the lesson and resolves when it is on the screen.
 */
export function createLecturePresenter({ button, presentation, deck, announce = () => {} }) {
  const document = button.ownerDocument, editor = document.defaultView;
  let capture = null, source = null, sourceKey = 0, lastKey = '', revision = 0;
  // The mirror follows the window on the screen. Its revision keeps growing when that window changes.
  function mirror() {
    const target = presentation.window ?? editor;
    if (target !== source) {
      try { capture?.destroy(); } catch { /* the frame of a closed presentation is gone */ }
      source = target; sourceKey++;
      capture = createMirrorCapture({ source: target,
        // The annotation screen of the editor, the bar that the teacher uses to move and the black or white screen of the player stay
        // out of the copy: the projection draws that screen from `slides.screen`, and the annotation screen keeps showing the slide.
        exclude: node => !!node?.closest?.(`#${PREVIEW}, .lecture-bar, .lecture-blank`),
        cursorHidden: () => !!document.getElementById(PREVIEW)?.open });
    }
    const picture = capture.capture(), key = `${sourceKey}:${picture.revision}`;
    if (key !== lastKey) { lastKey = key; revision++; }
    return { ...picture, revision };
  }

  // The picture of the next slide is taken again only when its miniature changes (an equation drawn later, for example).
  let next = { host: null, observer: null, picture: null, revision: 0 };
  function nextPicture(index) {
    if (index < 0) return null;
    const host = deck.miniature(index);
    if (host !== next.host) {
      next.observer?.disconnect();
      next = { host, observer: new editor.MutationObserver(() => { next.picture = null; }), picture: null, revision: next.revision };
      next.observer.observe(host.shadowRoot ?? host, { subtree: true, childList: true, attributes: true, characterData: true });
    }
    if (!next.picture) {
      const { width, height } = LECTURE_NEXT_SIZE;
      host.style.setProperty('width', `${width}px`);
      host.style.setProperty('height', `${height}px`);
      host.shadowRoot?.querySelector('.sheet')?.style.setProperty('transform', `scale(${width / 960})`);
      next.observer.takeRecords();
      next.picture = { ...snapshotElement(host, { width, height }), revision: ++next.revision };
    }
    return next.picture;
  }

  let startedAt = null;
  function slides() {
    const lesson = deck.slides(), shown = lesson.map((_slide, index) => index).filter(index => !lesson[index].skip);
    if (!presentation.isOpen) { startedAt = null; return { presenting: false, position: 0, total: shown.length, title: '', next: null, nextTitle: '', notes: '', screen: null, startedAt: null }; }
    startedAt ??= Date.now(); // a presentation opened before this presenter mode existed
    const index = presentation.index, following = shown.find(at => at > index) ?? -1;
    return { presenting: true, position: Math.max(1, shown.filter(at => at <= index).length), total: Math.max(1, shown.length),
      title: deck.title(index).slice(0, 500), next: nextPicture(following), nextTitle: following < 0 ? '' : deck.title(following).slice(0, 500),
      notes: deck.notes(index).slice(0, LECTURE_NOTES_LIMIT), screen: presentation.screen, startedAt };
  }
  const slideId = () => deck.slides()[presentation.index]?.id;

  async function start() {
    if (!presentation.isOpen) await deck.start();
    // The presentation is a dialog too: the annotation screen goes back above it.
    if (presentation.isOpen && controller.isPreviewOpen()) controller.raise();
  }

  const controller = createPresenterController({ button, announce,
    presentationUrl: new URL('presenter.html', import.meta.url),
    validateState: validLectureState, validateAction: validLectureAction,
    getAnnotationContext: () => presentation.isOpen && slideId() ? `slide:${slideId()}` : 'editor',
    getContent: () => ({ mirror: mirror(), lang: LANGS.includes(document.documentElement.lang) ? document.documentElement.lang : 'en',
      theme: 'light', options: { layout: 'mirror', showConsole: false, fontSize: 22 }, slides: slides() }),
    getContentSignature: state => [state.slides.presenting, state.slides.position, state.slides.total, state.slides.title,
      state.slides.next?.revision ?? null, state.slides.nextTitle, state.slides.notes, state.slides.screen, state.slides.startedAt],
    onAppAction(action) {
      if (action.type !== 'lecture') return false;
      if (action.command === 'present') { void start().catch(() => {}); return true; }
      if (!presentation.isOpen) return true;
      const covered = presentation.screen;
      // As in the player, B or W again, or a move, shows the slide again (a move does not change the slide while it is covered);
      // a slide number goes there and shows it.
      if (action.command === 'black' || action.command === 'white') presentation.cover(covered === action.command ? null : action.command);
      // The number is the position shown on the annotation screen ("Slide 3 of 5"), counted among the slides presented.
      else if (action.command === 'go') { const at = lectureSlideIndex(deck.slides(), action.position); if (at >= 0) presentation.goTo(at); }
      else if (action.command === 'show' || covered) presentation.cover(null);
      else presentation.step(action.command === 'next' ? 1 : -1);
      return true;
    },
    onIdle() { try { capture?.pause(); } catch { /* gone */ } },
    onDestroy() { try { capture?.destroy(); } catch { /* gone */ } next.observer?.disconnect(); },
  });

  /** The same control in the bar of the presentation, where the button of the editor is covered. */
  function decorate(page) {
    // The presentation has just opened: the lesson time counts from here, whether or not a presenter window is open.
    startedAt = Date.now();
    const control = page.createElement('button');
    control.type = 'button';
    control.dataset.presenter = '';
    const text = (PRESENTER_HOST_MESSAGES[document.documentElement.lang] ?? PRESENTER_HOST_MESSAGES.en).open;
    control.title = text;
    control.setAttribute('aria-label', text);
    control.append(presenterIcon('presenter', page));
    // The click in the frame counts as a gesture of the editor, which opens the projection.
    control.addEventListener('click', () => button.click());
    page.querySelector('.lecture-bar [data-back]')?.before(control);
  }
  return { ...controller, decorate, start };
}
