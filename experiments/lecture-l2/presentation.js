import { EEVL_SITE, LECTURE_COMPACT_APPS, mountLectureApp } from '../../assets/js/lecture/app.js';
import { cropLectureImage } from '../../assets/js/lecture/crop.js';
import { buildLecturePage } from '../../assets/js/lecture/page.js';
import { lecturePlayer } from '../../assets/js/lecture/player.js';
import { lectureReading } from '../../assets/js/lecture/reading.js';
import { paintLectureShape } from '../../assets/js/lecture/shape.js';
import { paintLectureTable } from '../../assets/js/lecture/table.js';

// Beside the applications, as on the site or in a local copy of it, the preview uses them. The saved file uses the site.
export const previewSite = location.protocol.startsWith('http') ? new URL('../../', location.href).href : EEVL_SITE;

/**
 * Presents the lesson being edited, without saving it. The page of the student is parsed as inert data and
 * placed in an empty frame, where the same engine runs from the editor. No script of the page is executed.
 */
// A key as the teacher would press it in the presentation: the player handles black and white screens and slide numbers itself.
const press = (page, key) => page.body.dispatchEvent(new page.defaultView.KeyboardEvent('keydown', { key, bubbles: true, cancelable: true }));

export function createPresentation({ label, onClose, onOpen = () => {} }) {
  const dialog = document.getElementById('presentation');
  let player = null;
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
      // An empty frame has no doctype, and tables would ignore the colors of the slide.
      page.open();
      page.write('<!doctype html><title></title><body>');
      page.close();
      const source = new DOMParser().parseFromString(buildLecturePage(model, { equations }), 'text/html');
      const rules = new frame.contentWindow.CSSStyleSheet();
      rules.replaceSync([...source.querySelectorAll('style')].map(style => style.textContent).join('\n'));
      page.adoptedStyleSheets = [rules];
      page.documentElement.lang = model.lang;
      page.title = model.title;
      page.body.replaceChildren(...[...source.body.children].filter(element => element.localName !== 'script').map(element => page.importNode(element, true)));
      player = lecturePlayer(page, {}, paintLectureShape, cropLectureImage, element => mountLectureApp(element, EEVL_SITE, previewSite, LECTURE_COMPACT_APPS), paintLectureTable, lectureReading);
      player.show(player.placeOf(index + 1));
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
      // The frame has the address of the editor: a link to a slide or object must not load it.
      page.addEventListener('click', event => {
        const link = event.target.closest?.('a[href^="#"]');
        if (!link) return;
        event.preventDefault();
        player.go(link.getAttribute('href').slice(1));
      });
      frame.focus();
    },
  };
}
