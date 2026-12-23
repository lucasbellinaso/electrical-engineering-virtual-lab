import { EEVL_SITE, LECTURE_COMPACT_APPS, mountLectureApp } from '../../assets/js/lecture/app.js';
import { cropLectureImage } from '../../assets/js/lecture/crop.js';
import { buildLecturePage } from '../../assets/js/lecture/page.js';
import { lecturePlayer } from '../../assets/js/lecture/player.js';
import { paintLectureShape } from '../../assets/js/lecture/shape.js';
import { paintLectureTable } from '../../assets/js/lecture/table.js';

// Beside the applications, as on the site or in a local copy of it, the preview uses them. The saved file uses the site.
const site = location.protocol.startsWith('http') ? new URL('../../', location.href).href : EEVL_SITE;

/**
 * Presents the lesson being edited, without saving it. The page of the student is parsed as inert data and
 * placed in an empty frame, where the same engine runs from the editor. No script of the page is executed.
 */
export function createPresentation({ label, onClose }) {
  const dialog = document.getElementById('presentation');
  let player = null;

  function close() {
    if (!dialog.open) return;
    const index = player?.index ?? 0;
    player = null;
    if (document.fullscreenElement) void document.exitFullscreen().catch(() => {});
    dialog.close();
    dialog.replaceChildren();
    onClose(index);
  }
  // Escape with the focus outside of the frame.
  dialog.addEventListener('cancel', event => { event.preventDefault(); close(); });

  return {
    open(model, equations, index) {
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
      player = lecturePlayer(page, {}, paintLectureShape, cropLectureImage, element => mountLectureApp(element, EEVL_SITE, site, LECTURE_COMPACT_APPS), paintLectureTable);
      player.show(index);

      const back = page.createElement('button');
      back.type = 'button';
      back.dataset.back = '';
      back.textContent = '✕';
      back.title = label('back-to-editor');
      back.setAttribute('aria-label', back.title);
      back.addEventListener('click', close);
      page.querySelector('.lecture-bar').append(back);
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
        const target = page.getElementById(link.getAttribute('href').slice(1));
        const slides = [...page.querySelectorAll('main > section')];
        const at = slides.findIndex(slide => slide.contains(target));
        if (at === -1) return;
        player.show(at);
        if (target !== slides[at]) { target.tabIndex = -1; target.focus(); }
      });
      frame.focus();
    },
  };
}
