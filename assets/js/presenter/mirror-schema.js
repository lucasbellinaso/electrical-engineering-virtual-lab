// Passive DOM vocabulary: no HTML strings, executable nodes or event attributes.
export const HTML_TAGS = new Set('a abbr aside b blockquote br button caption cite code col colgroup dd del details div dl dt em fieldset figcaption figure footer form h1 h2 h3 h4 h5 h6 header hr i img input ins kbd label legend li main mark nav ol optgroup option p pre q s section select small span strong sub summary sup table tbody td textarea tfoot th thead tr u ul'.split(' '));
export const SVG_TAGS = new Set('svg g defs marker symbol use path rect circle ellipse line polyline polygon text tspan clipPath linearGradient radialGradient stop mask pattern image title desc'.split(' '));
const ATTRS = new Set('id class role title hidden type name value checked disabled readonly selected multiple min max step maxlength tabindex placeholder for width height viewBox preserveAspectRatio d x y dx dy x1 y1 x2 y2 cx cy r rx ry points fill fill-opacity fill-rule stroke stroke-width stroke-linecap stroke-linejoin stroke-dasharray stroke-dashoffset stroke-opacity opacity transform clip-path clip-rule clipPathUnits gradientUnits gradientTransform patternUnits patternTransform offset stop-color stop-opacity vector-effect text-anchor dominant-baseline alignment-baseline font-family font-size font-weight font-style font-variant text-decoration textLength lengthAdjust baseline-shift marker-start marker-mid marker-end refX refY markerWidth markerHeight markerUnits orient paint-order colspan rowspan scope wrap spellcheck autocomplete autocapitalize autocorrect contenteditable focusable'.split(' '));
export function safeAttribute(name) { return ATTRS.has(name) || /^aria-[a-z-]+$/.test(name) || /^data-[a-z-]+$/.test(name); }
export function safeUrl(value, origin, base) {
  if (typeof value !== 'string') return null;
  if (value.startsWith('#')) return value;
  if (/^data:image\/(png|jpeg|gif|webp);base64,/i.test(value)) return value;
  try { const url = new URL(value, base); return url.origin === origin && /^https?:$/.test(url.protocol) ? url.href : null; } catch { return null; }
}
export function validMirror(m) {
  if (!m || !Number.isFinite(m.width) || !Number.isFinite(m.height) || m.width < 1 || m.height < 1 || m.width > 20000 || m.height > 20000 || !Number.isSafeInteger(m.revision) || !Number.isSafeInteger(m.context)) return false;
  if (!Array.isArray(m.tree) || !Array.isArray(m.sheets) || m.sheets.length > 100 || !m.sheets.every(s => typeof s === 'string' && s.length < 2000000)) return false;
  const strings = value => value && typeof value === 'object' && !Array.isArray(value) && Object.entries(value).every(([key, v]) => /^[-a-zA-Z0-9]+$/.test(key) && typeof v === 'string');
  const scroll = value => value && Number.isFinite(value.top) && Number.isFinite(value.left);
  if (!m.root || typeof m.root.className !== 'string' || !strings(m.root.styles) || !strings(m.root.bodyStyles) || !strings(m.root.dataset)) return false;
  if (m.root.rootDataset !== undefined && (!strings(m.root.rootDataset) || Object.keys(m.root.rootDataset).length > 64)) return false;
  if (!m.cursor || !Number.isFinite(m.cursor.x) || !Number.isFinite(m.cursor.y) || typeof m.cursor.visible !== 'boolean') return false;
  let nodes = 0, chars = m.sheets.reduce((n, s) => n + s.length, 0);
  const visit = (node, depth = 0) => {
    if (++nodes > 200000 || depth > 60 || !node || typeof node !== 'object') return false;
    if (typeof node.text === 'string') { chars += node.text.length; return chars <= 20000000; }
    const svg = node.ns === 'svg';
    if (!(svg ? SVG_TAGS : HTML_TAGS).has(node.tag) || !node.attrs || !node.styles || !Array.isArray(node.children)) return false;
    for (const [name, value] of Object.entries(node.attrs)) {
      if (!(safeAttribute(name) || name === 'src' || name === 'href') || typeof value !== 'string') return false;
      chars += name.length + value.length;
    }
    for (const [name, value] of Object.entries(node.styles)) {
      if (!/^[-a-zA-Z0-9]+$/.test(name) || typeof value !== 'string') return false;
      chars += name.length + value.length;
    }
    if (node.value !== undefined && typeof node.value !== 'string') return false;
    if (node.checked !== undefined && typeof node.checked !== 'boolean' || node.scroll !== undefined && !scroll(node.scroll)) return false;
    if (node.value) chars += node.value.length;
    if (node.shadow && (svg || !['div', 'span', 'section', 'main', 'aside', 'nav', 'header', 'footer', 'p'].includes(node.tag) || !Array.isArray(node.shadow.tree) || !Array.isArray(node.shadow.sheets) || node.shadow.sheets.length > 100 || !node.shadow.sheets.every(s => typeof s === 'string' && s.length < 2000000) || !node.shadow.tree.every(n => visit(n, depth + 1)))) return false;
    if (node.shadow) chars += node.shadow.sheets.reduce((n, s) => n + s.length, 0);
    return chars <= 20000000 && node.children.every(n => visit(n, depth + 1));
  };
  return m.tree.every(n => visit(n)) && chars <= 20000000;
}
