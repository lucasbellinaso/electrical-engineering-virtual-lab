// The conversion apart from the page, as the editor would do it: the bytes go in, the markup and the report come out.
import { convert } from '/libs/lesson.js';

/** The text of each object of the model that is shown, as its paragraphs. Equations are measured apart. */
const lines = paragraphs => (paragraphs ?? []).map(({ runs }) => runs.map(({ kind, text }) => (kind === 'math' ? '' : text ?? '')).join(''));
const texts = list => list.filter(({ hidden }) => !hidden).flatMap(item => [lines(item.text?.paragraphs), ...(item.table?.rows ?? []).flatMap(row => row.cells.filter(cell => !cell.hMerge && !cell.vMerge).map(cell => lines(cell.text?.paragraphs))), ...texts(item.children ?? [])]);
const blocked = []; addEventListener('securitypolicyviolation', ({ blockedURI, effectiveDirective }) => blocked.push(`${effectiveDirective} ${blockedURI}`));
onmessage = ({ data: { bytes, title } }) => {
  const start = performance.now();
  try {
    const { deck, html, report } = convert(bytes, title);
    postMessage({ ms: performance.now() - start, html, report, model: deck.slides.map(slide => texts(slide.elements)), blocked, ran: self.__mau === 1 });
  } catch (error) { postMessage({ ms: performance.now() - start, error: String(error).slice(0, 200), blocked, ran: self.__mau === 1 }); }
};
