// The path from a file to a lesson, with PPTX2HTML (c8a96eb) and the changes of pptx2html.patch.
// build.sh makes the bundle.
import { loadPresentation } from 'pptx2html/pptx/presentation.js';
import { segsToSvg } from 'pptx2html/geometry/geometry.js';
import { RenderContext } from 'pptx2html/render/context.js';
import { chartHtml } from 'pptx2html/chart/render.js';
import { lessonFromPptx } from './adapter.js';
export const LIMITS = { entries: 5000, part: 64 * 2 ** 20, total: 256 * 2 ** 20, depth: 200 };
export function convert(bytes, title) {
  const deck = loadPresentation(new Uint8Array(bytes), { limits: LIMITS }), rc = new RenderContext(deck);
  return { deck, ...lessonFromPptx(deck, title, { segsToSvg, dataUrl: media => rc.url(media), chart: item => { rc.slide = deck.slides[0]; const html = chartHtml(item, rc), svg = /<svg[\s\S]*<\/svg>/.exec(html)?.[0]; return svg ? 'data:image/svg+xml;base64,' + btoa(unescape(encodeURIComponent(svg.includes('xmlns=') ? svg : svg.replace('<svg', '<svg xmlns="http://www.w3.org/2000/svg"')))) : ''; } }) };
}
