import { placeLectureMath } from '../../assets/js/lecture/math.js';
import { LECTURE_IMAGE_FRAME } from '../../assets/js/lecture/placement.js';
import { isLectureShape, paintLectureShape } from '../../assets/js/lecture/shape.js';
import { LECTURE_STAGE_RULES } from '../../assets/js/lecture/stage-style.js';
import { contentView, makeElement, paintTheme } from './canvas.js';

const HEIGHT = 540;
const FOOT = 40;
const style = new CSSStyleSheet();
// In min-content the width is the one of the longest word: a word is not cut to fit.
style.replaceSync(`${LECTURE_STAGE_RULES}
.sheet .object-content[data-whole-words] { overflow-wrap: normal; }`);

/**
 * Sizes that contents have in a slide with this title and theme, before the slide is on the screen:
 * { base, spacing, room, measure(contents, width), close() }. `width` is a number of units of the slide, 'max-content' or 'min-content'.
 */
export function openContentRuler({ title }, theme, { label, math }) {
  const host = makeElement('div');
  host.setAttribute('aria-hidden', 'true');
  for (const [name, value] of [['position', 'fixed'], ['left', '-10000px'], ['top', '0'], ['visibility', 'hidden']]) host.style.setProperty(name, value);
  const root = host.attachShadow({ mode: 'open' });
  root.adoptedStyleSheets = [style];
  const sheet = makeElement('div', 'sheet');
  const blocks = makeElement('div', 'blocks');
  sheet.append(makeElement('div', 'sheet-title', title), blocks);
  paintTheme(sheet, theme);
  root.append(sheet);
  document.body.append(host);

  async function measure(contents, width) {
    const elements = contents.map(content => {
      const element = makeElement('div', 'stage-object');
      const body = makeElement('div', 'object-content');
      if (isLectureShape(content)) element.dataset.free = '';
      body.toggleAttribute('data-whole-words', width === 'min-content');
      body.append(contentView(content, label));
      element.append(body);
      element.style.position = 'absolute';
      element.style.width = typeof width === 'number' ? `${width}px` : width;
      // The drawing itself takes no space. It puts the text in the label of the shape.
      if (isLectureShape(content)) paintLectureShape(body.firstElementChild, 100, 100);
      return element;
    });
    blocks.append(...elements);
    await Promise.all(elements.flatMap(element => [
      ...Array.from(element.querySelectorAll('code[data-math]'), async code => {
        const result = code.textContent.trim() && await math.request({ latex: code.textContent, mode: code.dataset.math });
        if (result?.svg) placeLectureMath(code, result);
      }),
      ...Array.from(element.querySelectorAll('img'), image => image.decode().catch(() => {})),
    ]));
    const sizes = elements.map(element => {
      // An image has its own size, without the empty space beside it.
      const image = element.querySelector(':scope > .object-content > img');
      const box = element.getBoundingClientRect();
      return { width: image?.offsetWidth ? image.offsetWidth + LECTURE_IMAGE_FRAME.width : box.width, height: box.height };
    });
    for (const element of elements) element.remove();
    return sizes;
  }

  return { base: theme.size, spacing: theme.spacing, room: HEIGHT - FOOT - blocks.offsetTop, measure, close: () => host.remove() };
}
