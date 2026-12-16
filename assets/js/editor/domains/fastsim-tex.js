// LaTeX labels inside the Fast Sim symbols: the text of every block is typeset with the shared KaTeX -> SVG infrastructure
// (assets/js/graphics/latex-svg.js, vector paths, trust:false, no HTML). Symbol renderers are synchronous, so each label is a <g>
// holding a plain <text> fallback; once the math SVG exists (cached per source and size) it replaces the fallback, and the renderer
// that runs next finds it in the cache and draws it at once. Outside a browser (tests) or when typesetting fails, the fallback stays.
import {renderLatexSvg} from '../../graphics/latex-svg.js';
import {mathTextLatex} from '../../graphics/math-text.js';

const NS = 'http://www.w3.org/2000/svg';
const MATH_SCALE = 1.08;            // KaTeX glyphs look a little smaller than the UI font at the same size
const cache = new Map();            // "size|tex" -> {tpl: <svg>, w, h} | {error: true}
const pending = new Map();          // "size|tex" -> Promise
const keyOf = (tex, size) => `${size}|${tex}`;

/* ---------------- LaTeX sources from model text ---------------- */
const GREEK = new Set(['alpha', 'beta', 'gamma', 'delta', 'epsilon', 'zeta', 'eta', 'theta', 'iota', 'kappa', 'lambda', 'mu', 'nu', 'xi', 'pi', 'rho', 'sigma', 'tau', 'phi', 'chi', 'psi', 'omega', 'Gamma', 'Delta', 'Theta', 'Lambda', 'Xi', 'Pi', 'Sigma', 'Phi', 'Psi', 'Omega']);
/** Text inside \mathrm{}: special characters escaped. */
export const rm = (s) => `\\mathrm{${String(s).replace(/[\\{}$%&#_^~]/g, (c) => ({'\\': '\\backslash ', '{': '\\{', '}': '\\}', $: '\\$', '%': '\\%', '&': '\\&', '#': '\\#', _: '\\_', '^': '\\^{}', '~': '\\sim '}[c])).replace(/ /g, '\\ ')}}`;
/** A signal or variable name: single letters and Greek names in math italic, longer names upright. */
export function nameTex(s) {
  s = String(s ?? '').trim();
  if (!s) return '';
  if (GREEK.has(s)) return `\\${s}`;
  if (/^[A-Za-z]$/.test(s)) return s;
  const m = /^([A-Za-z])_([A-Za-z0-9]+)$/.exec(s);
  if (m) return `${m[1]}_{${rm(m[2])}}`;
  return rm(s);
}
const num = (t) => { const m = /^([+-]?\d*\.?\d+)[eE]([+-]?\d+)$/.exec(t); return m ? `${m[1]}\\times10^{${Number(m[2])}}` : t; };
/** Parameter expression (gain, constant value...): numbers, names (Vdc -> V_{dc}), + - * / ^ and parentheses; anything else upright text. */
export function exprTex(s) {
  s = String(s ?? '').trim();
  if (!s) return '';
  if (!/^[\w.\s+\-*/^()[\],;]+$/.test(s)) return rm(s);
  const out = s.replace(/[A-Za-z_][A-Za-z0-9_]*|\d*\.?\d+(?:[eE][+-]?\d+)?|\S/g, (t) => {
    if (/^\d|^\./.test(t)) return num(t);
    if (/^[A-Za-z_]/.test(t)) {
      const m = /^([A-Z])([a-z]{1,4})$/.exec(t);
      return m ? `${m[1]}_{${rm(m[2])}}` : nameTex(t);
    }
    return t === '*' ? '\\cdot ' : t === '[' ? '\\left[' : t === ']' ? '\\right]' : t === ';' ? '; ' : t === ',' ? ',\\,' : t;
  });
  return out.replace(/\s+/g, '\\,');
}
/** Coefficient vector "[1 2 3]" as a polynomial in `v` (descending powers); other text through exprTex. */
export function polyTex(s, v = 's') {
  const m = /^\s*\[([^\]]*)\]\s*$/.exec(String(s ?? ''));
  const c = m ? m[1].split(/[\s,]+/).filter(Boolean).map(Number) : null;
  if (!c || !c.length || c.some((x) => !Number.isFinite(x)) || c.length > 7) return exprTex(s);
  let out = '';
  c.forEach((a, i) => {
    const k = c.length - 1 - i;
    if (a === 0) return;
    const mag = Math.abs(a), body = k === 0 ? num(String(Number(mag.toPrecision(4)))) : `${mag === 1 ? '' : num(String(Number(mag.toPrecision(4))))}${v}${k > 1 ? `^{${k}}` : ''}`;
    out += (out ? (a < 0 ? '-' : '+') : a < 0 ? '-' : '') + body;
  });
  return out || '0';
}
const DEFAULTS = {'+': '+', '−': '-', '-': '-', '×': '\\times', 'Σ': '\\Sigma', '≠0': '\\neq 0', '> t': '>t', '≥ t': '\\geq t', '>': '>', '<': '<', '>=': '\\geq', '<=': '\\leq', '~=': '\\neq', '==': '=', '3~': '3\\sim', 'M': 'M'};
/** LaTeX for a plain label the symbol already had: known symbols mapped, anything else upright text. */
export const plainTex = (s) => DEFAULTS[String(s)] ?? rm(s);
/** Free display text uses the same explicit $...$ math convention as canvas notes. */
export function displayTex(s) {
  s = String(s ?? '');
  try { return mathTextLatex(s, 'mixed'); } catch { return rm(s); }
}

/* ---------------- drawing ---------------- */
function canTypeset(doc) { return !!(doc && doc.body && doc.fonts && doc.defaultView && typeof doc.defaultView.getComputedStyle === 'function'); }
export function labelScale(size, width, height, maxWidth = Infinity, maxHeight = Infinity) {
  return Math.max(8 / (size * MATH_SCALE), Math.min(1, maxWidth / width, maxHeight / height));
}
function build(doc, entry, anchor, maxWidth = Infinity, maxHeight = Infinity) {
  const svg = entry.tpl.cloneNode(true);
  // Keep the rendered em at least 8 px. Geometry must provide room for longer labels.
  const scale = labelScale(entry.size, entry.w, entry.h, maxWidth, maxHeight);
  const w = entry.w * scale, h = entry.h * scale;
  const x = anchor === 'start' ? 0 : anchor === 'end' ? -w : -w / 2;
  svg.setAttribute('width', String(w)); svg.setAttribute('height', String(h));
  svg.setAttribute('x', String(x)); svg.setAttribute('y', String(-h / 2));
  return svg;
}
function fill(doc, g) {
  const entry = cache.get(g.getAttribute('data-tex-key'));
  if (!entry || entry.error) return;
  for (const c of [...g.childNodes]) c.remove();
  g.appendChild(build(doc, entry, g.getAttribute('data-anchor') ?? 'middle', Number(g.getAttribute('data-max-width') || Infinity), Number(g.getAttribute('data-max-height') || Infinity)));
  g.removeAttribute('data-tex-pending');
}
const flushers = new WeakSet();
function flush(doc) { for (const g of doc.querySelectorAll('g[data-tex-pending]')) fill(doc, g); }
function ensure(doc, tex, size) {
  const key = keyOf(tex, size);
  if (cache.has(key)) return;
  if (!pending.has(key)) {
    pending.set(key, renderLatexSvg(tex, {fontSize: size * MATH_SCALE, color: '#000000', document: doc}).then((r) => {
      const svg = doc.importNode(new doc.defaultView.DOMParser().parseFromString(r.svg, 'image/svg+xml').documentElement, true);   // renderLatexSvg returns serialized SVG text
      for (const n of [svg, ...svg.querySelectorAll('*')]) for (const a of ['fill', 'stroke', 'color']) if (/^(#000000|#000|rgb\(0, ?0, ?0\)|black)$/i.test(n.getAttribute(a) ?? '')) n.setAttribute(a, 'currentColor');
      svg.setAttribute('class', 'fs-tex');   // fast-sim.css paints its glyph paths (the symbol CSS paints paths with fill:none; inline styles are blocked by the page CSP)
      cache.set(key, {tpl: svg, w: r.width, h: r.height, size});
    }).catch((e) => { if (globalThis.__texDebug) console.log('TEXERR', tex, e?.message); cache.set(key, {error: true}); }).finally(() => { pending.delete(key); flush(doc); setTimeout(() => flush(doc), 150); }));
  }
  if (!flushers.has(doc) && typeof doc.defaultView?.MutationObserver === 'function') {   // placeholders attached after the math was ready
    flushers.add(doc);
    let queued = false;
    new doc.defaultView.MutationObserver(() => { if (queued || !doc.querySelector('g[data-tex-pending]')) return; queued = true; (doc.defaultView.requestAnimationFrame ?? setTimeout)(() => { queued = false; flush(doc); }); }).observe(doc.documentElement, {childList: true, subtree: true});
  }
}

/**
 * Label of a symbol: <g transform data-tex...> with a <text> fallback, replaced by the typeset math. `transform` places and keeps it upright.
 * @param {Document} doc @param {Element} parent
 * @param {{text:string, tex?:string, size:number, transform:string, anchor?:'start'|'middle'|'end', weight?:number, cls?:string}} o
 */
export function addLabel(doc, parent, {text, tex, size, transform, anchor = 'middle', weight = 600, cls = 'fs-text', maxWidth = Infinity, maxHeight = Infinity}) {
  size = Math.max(8, size);
  const src = tex ?? plainTex(text);
  const g = doc.createElementNS(NS, 'g');
  g.setAttribute('transform', transform); g.setAttribute('data-anchor', anchor); g.setAttribute('data-tex-key', keyOf(src, size)); g.setAttribute('data-tex', src);
  if (Number.isFinite(maxWidth)) g.setAttribute('data-max-width', String(maxWidth));
  if (Number.isFinite(maxHeight)) g.setAttribute('data-max-height', String(maxHeight));
  const t = doc.createElementNS(NS, 'text');
  for (const [k, v] of Object.entries({x: 0, y: 0, 'text-anchor': anchor, 'dominant-baseline': 'central', 'font-size': size, 'font-weight': weight, fill: 'currentColor', stroke: 'none', class: cls})) t.setAttribute(k, String(v));
  t.textContent = String(text);
  g.appendChild(t); parent.appendChild(g);
  const hit = cache.get(keyOf(src, size));
  if (hit && !hit.error) { fill(doc, g); return g; }
  if (!hit && canTypeset(doc)) { g.setAttribute('data-tex-pending', ''); ensure(doc, src, size); }
  return g;
}
