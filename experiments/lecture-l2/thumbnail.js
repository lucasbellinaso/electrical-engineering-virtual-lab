import { cropLectureImage } from '../../assets/js/lecture/crop.js';
import { isLecturePlaceholder, LECTURE_LAYOUT_ORIGIN, lectureHasFlow } from '../../assets/js/lecture/layouts.js';
import { isLectureOnSlide } from '../../assets/js/lecture/reading.js';
import { placeLectureMath } from '../../assets/js/lecture/math.js';
import { isLectureShape, paintLectureShape } from '../../assets/js/lecture/shape.js';
import { LECTURE_STAGE_RULES } from '../../assets/js/lecture/stage-style.js';
import { objectView, makeElement, numberSheet, paintBackground, styleTitle } from './canvas.js';

// Inside a shadow root: the miniature repeats the slide without repeating its ids and selectors in the page.
const style = new CSSStyleSheet();
style.replaceSync(`${LECTURE_STAGE_RULES}
:host { display: block; position: relative; overflow: hidden; aspect-ratio: 16 / 9; }
.sheet { position: absolute; left: 0; top: 0; height: 540px; overflow: hidden; pointer-events: none; }
.stage-object * { pointer-events: none !important; }`);

/** Miniature of a slide with its real content, scaled to the width of the host. */
export function createThumbnails({ label, math }) {
  const cache = new Map();
  const observer = new ResizeObserver(entries => {
    for (const { target } of entries) {
      const width = target.clientWidth;
      if (width) target.shadowRoot.querySelector('.sheet').style.transform = `scale(${width / 960})`;
    }
  });

  function place(element, layout, origin = { x: 0, y: 0 }) {
    element.dataset.positioned = '';
    element.style.left = `${origin.x + layout.x}px`;
    element.style.top = `${origin.y + layout.y}px`;
    element.style.width = `${layout.width}px`;
    element.style.height = `${layout.height}px`;
    element.style.zIndex = String(layout.layer);
    if (layout.rotation) element.style.transform = `rotate(${layout.rotation}deg)`;
  }

  function build(slide, image) {
    const host = makeElement('span', 'thumb');
    const root = host.attachShadow({ mode: 'open' });
    root.adoptedStyleSheets = [style];
    const sheet = makeElement('div', 'sheet');
    const blocks = makeElement('div', 'blocks');
    paintBackground(sheet, image);
    if (slide.layout) sheet.dataset.layout = slide.layout;
    numberSheet(sheet, slide);
    const title = makeElement('div', 'sheet-title', slide.title);
    styleTitle(title, slide);
    if (slide.titleLayout) {
      place(title, slide.titleLayout, LECTURE_LAYOUT_ORIGIN);
      const ghost = makeElement('div', 'title-ghost', slide.title || '\u200b');
      styleTitle(ghost, slide);
      blocks.append(ghost);
    }
    sheet.append(...(slide.title ? [title] : []), blocks);
    root.append(sheet);
    const flow = lectureHasFlow(slide);
    for (const object of slide.objects) {
      const { content, layout } = object;
      // As in the presentation, an empty area, the notes and the reading text are not shown.
      if (isLecturePlaceholder(object) || !isLectureOnSlide(object)) continue;
      const element = makeElement('div', 'stage-object');
      const body = makeElement('div', 'object-content');
      body.append(objectView(object, label));
      element.append(body);
      const shape = isLectureShape(content);
      if (shape) element.dataset.free = '';
      const slot = shape ? element : makeElement('div', 'object-slot');
      if (!shape) {
        // The natural space stays in the flow, as on the slide.
        if (layout && flow) {
          const ghost = makeElement('div', 'stage-object object-ghost');
          ghost.append(body.cloneNode(true));
          slot.append(ghost);
        }
        slot.append(element);
      }
      blocks.append(slot);
      if (!layout) continue;
      place(element, layout);
      if (shape) paintLectureShape(body.firstElementChild, layout.width, layout.height);
    }
    for (const image of root.querySelectorAll('img[data-crop]')) cropLectureImage(image);
    for (const element of root.querySelectorAll('code[data-math]')) {
      const equation = { latex: element.textContent, mode: element.dataset.math };
      if (!equation.latex.trim()) continue;
      const show = result => { if (result.svg) placeLectureMath(element, result); };
      const ready = math.get(equation.latex, equation.mode);
      if (ready) show(ready);
      else void math.request(equation).then(show);
    }
    observer.observe(host);
    return host;
  }

  /** The same miniature is kept while the slide and its theme do not change. */
  return function thumbnail(slide, theme, image, place = 'list') {
    const key = JSON.stringify([slide.title, slide.layout, slide.titleLayout, slide.titleAttrs, slide.number, slide.objects, theme, document.documentElement.lang]);
    const id = `${place}:${slide.id}`;
    let entry = cache.get(id);
    if (entry?.key !== key || entry.image !== image) {
      if (entry) observer.unobserve(entry.host);
      cache.set(id, entry = { key, image, host: build(slide, image) });
    }
    return entry.host;
  };
}
