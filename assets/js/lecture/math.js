import { renderLatexSvg } from '../graphics/latex-svg.js';

const SIZE = 40;
const INK = '#010203';
const em = value => `${Number((value / SIZE).toFixed(4))}em`;
export const lectureMathKey = (latex, mode) => `${mode} ${latex}`;

/** Equations of a lesson, without repetition. */
export function lectureEquations(lesson) {
  const found = new Map();
  const visit = node => {
    if (typeof node === 'string') return;
    if (node.attrs['data-math']) {
      const latex = node.children.join('');
      const mode = node.attrs['data-math'];
      if (latex.trim()) found.set(lectureMathKey(latex, mode), { latex, mode });
    }
    node.children.forEach(visit);
  };
  for (const slide of lesson.slides) for (const object of slide.objects) visit(object.content);
  return [...found.values()];
}

/** Part of the height of a drawing that has ink, with a little space above and below. */
function inkOf(root, height, document) {
  const probe = document.importNode(root, true);
  for (const [name, value] of [['position', 'absolute'], ['left', '-10000px'], ['top', '0'], ['visibility', 'hidden']]) probe.style.setProperty(name, value);
  document.body.append(probe);
  const box = probe.getBBox();
  probe.remove();
  if (!box.height) return { top: 0, height, depth: 0 };
  const top = Math.max(0, Math.floor(box.y - SIZE / 8));
  return { top, height: Math.min(height, Math.ceil(box.y + box.height + SIZE / 8)) - top, depth: 0 };
}

/** Vector drawing with glyph outlines: em units and the color of the text around it. */
async function draw({ latex, mode }, document) {
  const { svg, width, height, baseline } = await renderLatexSvg(latex, { fontSize: SIZE, displayMode: mode === 'display', color: INK, document });
  const window = document.defaultView;
  const root = new window.DOMParser().parseFromString(svg, 'image/svg+xml').documentElement;
  // A centered equation comes with the margins of a page. On the slide the space around it is the one of the text.
  const place = mode === 'display' ? inkOf(root, height, document) : { top: 0, height, depth: height - baseline };
  root.setAttribute('viewBox', `0 ${place.top} ${width} ${place.height}`);
  root.setAttribute('width', em(width));
  root.setAttribute('height', em(place.height));
  root.setAttribute('data-math', mode);
  root.setAttribute('data-depth', em(place.depth));
  for (const element of root.querySelectorAll('*')) {
    for (const name of ['fill', 'stroke']) if (element.getAttribute(name) === 'rgb(1, 2, 3)') element.setAttribute(name, 'currentColor');
  }
  return new window.XMLSerializer().serializeToString(root);
}

/** Drawings kept for the page: each equation is drawn once. */
export function createLectureMath(document) {
  const results = new Map();
  const pending = new Map();
  function request(equation) {
    const key = lectureMathKey(equation.latex, equation.mode);
    if (results.has(key)) return results.get(key);
    if (!pending.has(key)) {
      pending.set(key, draw(equation, document).then(svg => ({ ...equation, svg }), error => {
        // A mistake in the LaTeX is final. A resource that did not load can be tried again.
        const wrong = error?.name === 'ParseError' || /^Invalid|^Missing|^Unsupported/.test(error?.message);
        return { ...equation, error: error.message.replace(/^KaTeX parse error: /, ''), retry: !wrong };
      }).then(result => {
        pending.delete(key);
        if (!result.retry) results.set(key, result);
        return result;
      }));
    }
    return pending.get(key);
  }
  return {
    request,
    get: (latex, mode) => results.get(lectureMathKey(latex, mode)),
    all: lesson => Promise.all(lectureEquations(lesson).map(request)),
  };
}

export function placeLectureMath(element, { svg }) {
  const { ownerDocument: document } = element;
  const root = new document.defaultView.DOMParser().parseFromString(svg, 'image/svg+xml').documentElement;
  const drawing = document.importNode(root, true);
  drawing.style.setProperty('vertical-align', `-${root.getAttribute('data-depth')}`);
  element.replaceChildren(drawing);
  element.dataset.drawn = '';
}
