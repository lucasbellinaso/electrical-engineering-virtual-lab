// Persistent notes use the same math syntax and vector outlines as scientific figures.
import {DRAWING_FONT_FAMILIES} from '../drawing.js?v=1.1.183';
import {splitMathText} from '../../graphics/math-text.js';
import {renderLatexSvg} from '../../graphics/latex-svg.js';

const NS = 'http://www.w3.org/2000/svg';
const FONT = '"Segoe UI","Liberation Sans","DejaVu Sans",Arial,Helvetica,sans-serif';
const FALLBACKS = {'Arial': '"Arial","Liberation Sans","DejaVu Sans",Helvetica,sans-serif', 'Times New Roman': '"Times New Roman","Liberation Serif","DejaVu Serif",Times,serif', 'Georgia': '"Georgia","DejaVu Serif","Liberation Serif",serif', 'Courier New': '"Courier New","Liberation Mono","DejaVu Sans Mono",monospace', 'Verdana': '"Verdana","DejaVu Sans","Liberation Sans",sans-serif'};
const fontOf = (name) => !DRAWING_FONT_FAMILIES.includes(name) || name === 'system-ui' ? FONT : FALLBACKS[name];
const DEFAULT_INK = 'rgb(1, 2, 3)';
const MAX_CACHED_FORMULAS = 128;
const MAX_FORMULAS_PER_NOTE = 32;
const documents = new WeakMap();
const pendingNotes = new WeakMap();

function svg(doc, tag, attrs) {
  const node = doc.createElementNS(NS, tag);
  for (const [key, value] of Object.entries(attrs)) node.setAttribute(key, value);
  return node;
}

function textLines(text) { return String(text ?? '').split('\n'); }

/** Links written in a note as in Markdown, `[text](https://…)`: only http and https addresses; anything else stays plain text. */
const LINK_RE = /\[([^\]\n]+)\]\(([^)\s]+)\)/g;
/** The address of a link if it is a web page (http or https), normalized; null for anything else (javascript:, data:, a relative path…). */
export function noteLinkHref(raw) {
  try { const u = new URL(String(raw)); return u.protocol === 'https:' || u.protocol === 'http:' ? u.href : null; }
  catch { return null; }
}
/** A plain part of a note split into runs of text, each with the address of its link (`href`) when it is the label of one. */
export function noteLinkRuns(value) {
  const out = []; let at = 0;
  for (const m of String(value).matchAll(LINK_RE)) {
    const href = noteLinkHref(m[2]);
    if (!href) continue;
    if (m.index > at) out.push({text: value.slice(at, m.index)});
    out.push({text: m[1], href});
    at = m.index + m[0].length;
  }
  if (at < value.length || !out.length) out.push({text: value.slice(at)});
  return out;
}

/** Initial bounds of unformatted text, also used on platforms without text measurement. */
export function canvasNoteBox(text, size, width = 0) {
  const lines = textLines(text), longest = Math.max(1, ...lines.map((line) => line.length));
  if (width > 0) {
    const rows = lines.reduce((n, line) => n + Math.max(1, Math.ceil(line.length * size * .6 / Math.max(1, width - 8))), 0);
    return {x: 0, y: 0, w: width, h: Math.ceil(rows * size * 1.25 + 6)};
  }
  return {x: 0, y: 0, w: Math.ceil(longest * size * 0.6 + 8), h: Math.ceil(lines.length * size * 1.25 + 6)};
}

function stateOf(doc) {
  if (!documents.has(doc)) {
    let context = null;
    try { context = doc.createElement('canvas').getContext('2d'); } catch { /* no canvas backend */ }
    documents.set(doc, {context, formulas: new Map()});
  }
  return documents.get(doc);
}

function formulaOf(doc, formulas, latex, size) {
  const key = JSON.stringify([size, latex]);
  if (formulas.has(key)) return formulas.get(key);
  if (!doc.defaultView || !doc.fonts) return {failed: true};
  // Drop settled entries first so concurrent views of the same formula can reuse pending work.
  if (formulas.size >= MAX_CACHED_FORMULAS) {
    const stale = [...formulas].find(([, entry]) => !entry.pending);
    if (!stale) return {failed: true};
    formulas.delete(stale[0]);
  }
  const entry = {};
  entry.pending = renderLatexSvg(latex, {document: doc, fontSize: size, color: DEFAULT_INK})
    .then(({svg: markup, width, height, baseline}) => {
      const parsed = new doc.defaultView.DOMParser().parseFromString(markup, 'image/svg+xml');
      if (parsed.documentElement.localName !== 'svg') throw Error('Invalid vector formula');
      const source = doc.importNode(parsed.documentElement, true);
      source.classList.add('eev-note-math');
      // Preserve explicit LaTeX colors. The ordinary ink follows the note's theme and selection.
      for (const element of [source, ...source.querySelectorAll('*')]) {
        for (const attr of ['fill', 'stroke']) {
          const value = element.getAttribute(attr);
          if (value !== null) element.style.setProperty(attr, value === DEFAULT_INK ? 'currentColor' : value);
          else if (element.localName === 'g') element.style.setProperty(attr, 'inherit');
        }
      }
      source.style.stroke = 'none';
      entry.vector = {source, width, ascent: baseline, descent: height - baseline};
    })
    .catch(() => { entry.failed = true; })
    .finally(() => { entry.pending = null; });
  formulas.set(key, entry);
  return entry;
}

function noteRows(doc, text, size, fontFamily, wrapWidth, bold, italic) {
  const {context, formulas} = stateOf(doc);
  if (context) context.font = `${italic ? 'italic ' : ''}${bold ? 'bold ' : ''}${size}px ${fontOf(fontFamily)}`;
  const widthOf = (value) => context?.measureText(value).width ?? value.length * size * 0.6;
  const pending = new Set();
  let formulaCount = 0, error = false;
  const rows = textLines(text).flatMap((line) => {
    let parts;
    try { parts = line.includes('$') ? splitMathText(line) : [{kind: 'plain', value: line}]; }
    catch { parts = [{kind: 'plain', value: line}]; error = true; }
    const runs = parts.flatMap(({kind, value}) => {
      if (kind === 'plain') return noteLinkRuns(value).map((r) => ({...r, width: widthOf(r.text)}));
      const entry = ++formulaCount <= MAX_FORMULAS_PER_NOTE
        ? formulaOf(doc, formulas, value, size)
        : {failed: true};
      if (entry.vector) return entry.vector;
      if (entry.pending) pending.add(entry.pending);
      if (entry.failed) error = true;
      const literal = `$${value}$`;
      return {text: literal, width: widthOf(literal)};
    });
    const wrapped = [];
    let current = [], width = 0;
    const limit = wrapWidth > 0 ? Math.max(1, wrapWidth - 8) : Infinity;
    const flush = () => { wrapped.push(current); current = []; width = 0; };
    for (const run of runs) {
      const tokens = run.source ? [run] : (run.text.match(/\s+|\S+/gu) ?? ['']).map((text) => ({text, width: widthOf(text), ...(run.href ? {href: run.href} : {})}));
      for (const token of tokens) {
        if (current.length && width + token.width > limit) flush();
        // Keep vector formulas intact; only long plain words are split at Unicode code points.
        if (!token.source && token.width > limit) {
          for (const letter of token.text) {
            const w = widthOf(letter);
            if (current.length && width + w > limit) flush();
            current.push({text: letter, width: w, ...(token.href ? {href: token.href} : {})}); width += w;
          }
        } else { current.push(token); width += token.width; }
      }
    }
    if (current.length || !wrapped.length) flush();
    return wrapped.map((runs, index) => ({
      runs, width: runs.reduce((w, run) => w + run.width, 0),
      lastInParagraph: index === wrapped.length - 1,
      ascent: Math.max(size, ...runs.map((run) => run.ascent ?? 0)),
      descent: Math.max(size * 0.25, ...runs.map((run) => run.descent ?? 0)),
    }));
  });
  const bbox = {
    x: 0, y: 0,
    w: Math.ceil(Math.max(wrapWidth || 0, Math.max(size * 0.6, ...rows.map((row) => row.width)) + 8)),
    h: Math.ceil(rows.reduce((h, row) => h + row.ascent + row.descent, 6)),
  };
  return {rows, bbox, pending, error};
}

function draw(g, doc, size, fontFamily, mirror, layout, {bold, italic, underline, align}) {
  const {rows, bbox, error} = layout;
  const content = svg(doc, 'g', {class: 'eev-note-content'});
  if (mirror) content.setAttribute('transform', `translate(${bbox.w} 0) scale(-1 1)`);
  let top = 3;
  for (const {runs, width, ascent, descent, lastInParagraph} of rows) {
    const available = Math.max(0, bbox.w - 8 - width);
    let x = 4 + (align === 'center' ? available / 2 : align === 'right' ? available : 0);
    const spaces = align === 'justify' && !lastInParagraph ? runs.filter((run, i) => i > 0 && i < runs.length - 1 && /^\s+$/u.test(run.text ?? '')).length : 0;
    const extra = spaces ? available / spaces : 0;
    const baseline = top + ascent;
    const start = x;
    for (const [index, run] of runs.entries()) {
      if (run.source) {
        const node = run.source.cloneNode(true);
        node.setAttribute('x', x);
        node.setAttribute('y', baseline - run.ascent);
        content.append(node);
      } else if (run.text) {
        const node = svg(doc, 'text', {x, y: baseline, 'font-size': size, 'font-family': fontOf(fontFamily), fill: 'currentColor', stroke: 'none', class: 'eev-note-text', 'xml:space': 'preserve'});
        node.style.fontFamily = fontOf(fontFamily);
        node.setAttribute('font-weight', bold ? 'bold' : 'normal');
        node.setAttribute('font-style', italic ? 'italic' : 'normal');
        node.textContent = run.text;
        if (run.href) {
          // a link: underlined, and the editor opens it in a new tab on a click that is not a drag (editor-view.js); exported SVG keeps it
          node.setAttribute('text-decoration', 'underline');
          const a = svg(doc, 'a', {href: run.href, target: '_blank', rel: 'noopener noreferrer', class: 'eev-note-link', 'data-eevl-link': run.href});
          // the place to press is the whole line, with some room around the letters: small text is hard to touch
          a.append(svg(doc, 'rect', {x: x - 2, y: top - size * .15, width: run.width + 4, height: ascent + descent + size * .3, fill: 'none', stroke: 'none', class: 'eev-note-link-hit'}), node);
          content.append(a);
        } else content.append(node);
      }
      x += run.width;
      if (extra && index > 0 && index < runs.length - 1 && /^\s+$/u.test(run.text ?? '')) x += extra;
    }
    if (underline && x > start) content.append(svg(doc, 'line', {x1:start, y1:baseline + size * .12, x2:x, y2:baseline + size * .12, stroke:'currentColor', 'stroke-width':Math.max(1, size / 16)}));
    top = baseline + descent;
  }
  g.toggleAttribute('data-eevl-note-math-error', error);
  g.replaceChildren(svg(doc, 'rect', {x: 0, y: 0, width: bbox.w, height: bbox.h, fill: 'none', stroke: 'none', class: 'eev-note-hit', 'pointer-events': 'all'}), content);
}

/** Draw plain text and explicit $...$ math, preserving the source for subsequent editing. */
export function renderCanvasNote(g, component, doc = g.ownerDocument) {
  const size = Number(component.params.size) || 16, text = String(component.params.text ?? '');
  const fontFamily = component.params.fontFamily, width = Number(component.params.width) || 0;
  const format = {bold: !!component.params.bold, italic: !!component.params.italic, underline: !!component.params.underline, align: component.params.align ?? 'left'};
  const layout = noteRows(doc, text, size, fontFamily, width, format.bold, format.italic);
  g.setAttribute('data-eevl-note', '');
  g.style.color = /^#[0-9a-f]{6}$/i.test(component.params.color) ? component.params.color : '';
  draw(g, doc, size, fontFamily, component.mirror, layout, format);
  if (layout.pending.size) {
    const done = Promise.all(layout.pending).then(() => {
      if (!g.isConnected) return;
      const completed = noteRows(doc, text, size, fontFamily, width, format.bold, format.italic);
      draw(g, doc, size, fontFamily, component.mirror, completed, format);
      g.dispatchEvent(new doc.defaultView.CustomEvent('eev-note-layout', {bubbles: true, detail: completed.bbox}));
    }).finally(() => pendingNotes.delete(g));
    pendingNotes.set(g, done);
  }
  return {node: g, bbox: layout.bbox, valueText: text, hideLabel: true};
}

/** Wait before capturing SVG so appended formula paths are included in the export. */
export async function awaitCanvasNoteMath(root) {
  const tasks = [...root.querySelectorAll('[data-eevl-note]')].map((node) => pendingNotes.get(node)).filter(Boolean);
  await Promise.all(tasks);
}
