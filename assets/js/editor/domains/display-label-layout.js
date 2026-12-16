import {renderLatexSvg} from '../../graphics/latex-svg.js';
import {splitMathText, mathTextLatex} from '../../graphics/math-text.js';

// Match the KaTeX scale used by Fast Sim labels. Dimensions are SVG units.
export const DISPLAY_MIN_SIZE = 8;
export const DISPLAY_MATH_SCALE = 1.08;
export const DISPLAY_MAX_WIDTH = 368;
const layouts = new Map();
const failedLayouts = new Set();
const layoutKey = (text, maxWidth) => JSON.stringify([text, maxWidth]);

/** Return the measured layout when available. Start measurement on a miss. */
export function getDisplayLabelLayout(text, {maxWidth = DISPLAY_MAX_WIDTH} = {}) {
  const key = layoutKey(text, maxWidth);
  if (failedLayouts.has(key)) return null;
  if (!layouts.get(key)?.value) {
    const promise = measureDisplayLabel(text, {maxWidth});
    const entry = layouts.get(key);
    if (!entry.notify) {
      entry.notify = true;
      promise.then(() => globalThis.document?.dispatchEvent(new CustomEvent('eev-display-layout'))).catch(() => { failedLayouts.add(key); });
    }
    return null;
  }
  return layouts.get(key).value ?? null;
}

/** Measure mixed text at the minimum readable size, wrapping only between words.
 * Math expressions remain indivisible. The returned TeX lines can be rendered
 * with the same typesetter used for measurement.
 */
export function measureDisplayLabel(text, {maxWidth = DISPLAY_MAX_WIDTH, document = globalThis.document} = {}) {
  const key = layoutKey(text, maxWidth);
  if (!layouts.has(key)) {
    const entry = {};
    entry.promise = computeDisplayLabel(text, {maxWidth, document}).then(value => { failedLayouts.delete(key); entry.value = value; return value; }).catch(error => { layouts.delete(key); throw error; });
    layouts.set(key, entry);
  }
  return layouts.get(key).promise;
}

async function computeDisplayLabel(text, {maxWidth, document}) {
  if (!Number.isFinite(maxWidth) || maxWidth <= 0) throw new RangeError('Invalid display width');
  const parts = splitMathText(String(text), 'mixed');
  const tokens = [];
  for (const p of parts) {
    if (p.kind === 'latex') tokens.push({tex: '{' + p.value + '}', space: false});
    else for (const word of p.value.split(/(\r\n|\r|\n|[^\S\r\n]+)/).filter(Boolean)) {
      if (/^(?:\r\n|\r|\n)$/.test(word)) tokens.push({newline: true});
      else if (/^\s+$/.test(word)) tokens.push({space: true});
      else tokens.push({tex: mathTextLatex(word, 'plain'), space: false});
    }
  }
  const cache = new Map();
  const measure = tex => {
    if (!cache.has(tex)) cache.set(tex, renderLatexSvg(tex, {fontSize: DISPLAY_MIN_SIZE * DISPLAY_MATH_SCALE, document}));
    return cache.get(tex);
  };
  const lines = [];
  let tex = '', space = false, box = null;
  for (const token of tokens) {
    if (token.newline) {
      lines.push(tex ? {tex, width: box.width, height: box.height, baseline: box.baseline} :
        {tex: '', width: 0, height: DISPLAY_MIN_SIZE * DISPLAY_MATH_SCALE, baseline: 0});
      tex = ''; box = null; space = false; continue;
    }
    if (token.space) { space = true; continue; }
    const candidate = tex + (tex && space ? '\\ ' : '') + token.tex;
    const next = await measure(candidate);
    if (next.width > maxWidth) {
      if (!tex) throw new RangeError('Uma parte do texto excede a largura máxima do bloco. Encurte o texto.');
      lines.push({tex, width: box.width, height: box.height, baseline: box.baseline});
      tex = token.tex;
      box = await measure(tex);
      if (box.width > maxWidth) throw new RangeError('Uma parte do texto excede a largura máxima do bloco. Encurte o texto.');
    } else { tex = candidate; box = next; }
    space = false;
  }
  if (tex) lines.push({tex, width: box.width, height: box.height, baseline: box.baseline});
  const gap = 3;
  return {lines, width: Math.max(0, ...lines.map(l => l.width)), height: lines.reduce((n, l) => n + l.height, 0) + Math.max(0, lines.length - 1) * gap, gap};
}
