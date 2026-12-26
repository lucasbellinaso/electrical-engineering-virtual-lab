// Captures visible application DOM, including CodeMirror's rendered ShadowRoot.
// File handles, listeners and JavaScript execution state are never copied.
import { HTML_TAGS, SVG_TAGS, safeAttribute, safeUrl, validMirror } from './mirror-schema.js?v=1.1.90';

const SVG = 'http://www.w3.org/2000/svg';
const rewriteStates = css => css.replace(/:hover\b/g, '.mirror-hover').replace(/:focus-visible\b/g, '.mirror-focus-visible').replace(/:focus\b/g, '.mirror-focus').replace(/:active\b/g, '.mirror-active').replace(/:popover-open\b/g, '.mirror-popover-open');
// The popover attribute is not mirrored (the mirror is inert), so the UA rule that hides closed popovers is lost; restate it.
const POPOVER_CSS = '.mirror-popover:not(.mirror-popover-open){display:none!important}';
const styles = el => Object.fromEntries(Array.from(el.style || [], name => [name, el.style.getPropertyValue(name)]));
function sheetsOf(sheets) {
  return Array.from(sheets || [], sheet => { try { return rewriteStates(Array.from(sheet.cssRules, r => r.cssText).join('\n')); } catch { return ''; } }).filter(Boolean);
}
/** Passive description of a node and its subtree; `observe(shadowRoot)` lets a live capture follow the editor inside it. */
function snapshotNode(node, { location, exclude, observe }) {
  const snapshot = child => snapshotNode(child, { location, exclude, observe });
  if (node.nodeType === 3) return { text: node.nodeValue };
  if (node.nodeType !== 1 || exclude(node)) return null;
  const svg = node.namespaceURI === SVG, tag = svg ? node.localName : node.localName.toLowerCase();
  if (!(svg ? SVG_TAGS : HTML_TAGS).has(tag)) return null;
  const attrs = {};
  for (const { name, value } of node.attributes) {
    if (name === 'src' || name === 'href' || name === 'xlink:href') {
      const url = safeUrl(value, location.origin, location.href); if (url) attrs[name === 'xlink:href' ? 'href' : name] = url;
    } else if (safeAttribute(name)) attrs[name] = value;
  }
  let className = attrs.class || '';
  for (const [pseudo, cls] of [[':hover', 'mirror-hover'], [':focus-visible', 'mirror-focus-visible'], [':focus', 'mirror-focus'], [':active', 'mirror-active'], [':popover-open', 'mirror-popover-open']]) {
    try { if (node.matches(pseudo)) className += ` ${cls}`; } catch { /* browser without this pseudo */ }
  }
  if (node.hasAttribute('popover')) className += ' mirror-popover';
  if (className) attrs.class = className;
  const result = { tag, ns: svg ? 'svg' : 'html', attrs, styles: styles(node), children: Array.from(node.childNodes, snapshot).filter(Boolean) };
  if (['input', 'select', 'textarea'].includes(tag)) result.value = tag === 'input' && node.type === 'file' ? '' : String(node.value);
  if (tag === 'input') result.checked = !!node.checked;
  if (node.scrollHeight > node.clientHeight || node.scrollWidth > node.clientWidth) result.scroll = { top: node.scrollTop, left: node.scrollLeft };
  if (node.shadowRoot) {
    observe(node.shadowRoot);
    result.shadow = { sheets: sheetsOf(node.shadowRoot.adoptedStyleSheets), tree: Array.from(node.shadowRoot.childNodes, snapshot).filter(Boolean) };
  }
  return result;
}
// Data attributes of the root element: page styles may depend on them ([data-mode] body { … }). The theme travels apart.
const rootDataset = document => Object.fromEntries(Object.entries(document.documentElement.dataset).filter(([key]) => key !== 'theme'));

export function createMirrorCapture({ source = window, exclude = () => false, cursorHidden = () => false, getContext = () => null } = {}) {
  const document = source.document, window = source, location = source.location;
  let dirty = true, previous = '', previousContext = '', revision = 0, context = 0, cached = null;
  let cursor = { x: 0, y: 0, visible: false }, previousTarget = null;
  const watched = new Set(), observers = [];
  const mark = () => { dirty = true; };
  function observe(root) {
    if (watched.has(root)) return;
    watched.add(root);
    const mo = new source.MutationObserver(records => {
      if (records.some(r => !exclude(r.target.nodeType === 1 ? r.target : r.target.parentElement))) mark();
    });
    mo.observe(root, { subtree: true, childList: true, attributes: true, characterData: true }); observers.push(mo);
    root.addEventListener('scroll', mark, true); root.addEventListener('input', mark, true); root.addEventListener('change', mark, true);
  }
  observe(document.documentElement);
  const pointer = event => {
    const hidden = !!exclude(event.target);
    cursor = { x: event.clientX, y: event.clientY, visible: !hidden };
    if (previousTarget !== event.target) { previousTarget = event.target; mark(); }
  };
  document.addEventListener('pointermove', pointer, true);
  const leave = () => { cursor = { ...cursor, visible: false }; };
  document.documentElement.addEventListener('pointerleave', leave);
  window.addEventListener('blur', leave);
  document.addEventListener('visibilitychange', leave);
  window.addEventListener('resize', mark);
  const snapshot = node => snapshotNode(node, { location, exclude, observe });
  return {
    capture() {
      const width = source.innerWidth, height = source.innerHeight;
      if (dirty || !cached || width !== cached.width || height !== cached.height) {
        dirty = false;
        const tree = Array.from(document.body.childNodes, snapshot).filter(Boolean);
        const root = { className: document.body.className, styles: styles(document.documentElement), bodyStyles: styles(document.body), dataset: { ...document.body.dataset }, rootDataset: rootDataset(document) };
        // Plotly's CSP shim installs its CSS as constructed document sheets.
        // Missing these places its overlay SVGs in normal flow, outside the plot.
        const sheets = [...sheetsOf([...document.styleSheets, ...document.adoptedStyleSheets]), POPOVER_CSS];
        const serialized = JSON.stringify([width, height, root, tree, sheets]);
        if (serialized !== previous) { previous = serialized; revision++; }
        const nextContext = JSON.stringify(getContext(root));
        if (nextContext !== previousContext) { previousContext = nextContext; context++; }
        cached = { width, height, root, tree, sheets, revision, context };
      }
      return { ...cached, cursor: { ...cursor, visible: cursor.visible && !document.hidden && !cursorHidden() } };
    },
    destroy() { for (const mo of observers) mo.disconnect(); for (const root of watched) { root.removeEventListener('scroll', mark, true); root.removeEventListener('input', mark, true); root.removeEventListener('change', mark, true); } document.removeEventListener('pointermove', pointer, true); document.documentElement.removeEventListener('pointerleave', leave); window.removeEventListener('blur', leave); document.removeEventListener('visibilitychange', leave); window.removeEventListener('resize', mark); },
  };
}

/**
 * One-off picture of a single element at a given size, for example a miniature built only to be shown elsewhere. The element
 * need not be in a document. Its page styles are not carried: the element brings its own inline and shadow styles.
 */
export function snapshotElement(element, { width, height, location = element.ownerDocument.defaultView.location, exclude = () => false } = {}) {
  if (!Number.isFinite(width) || !Number.isFinite(height) || width < 1 || height < 1) throw new TypeError('A positive size is required');
  const node = snapshotNode(element, { location, exclude, observe: () => {} });
  if (!node) return null;
  return { width: Math.round(width), height: Math.round(height), revision: 0, context: 0,
    root: { className: '', styles: {}, bodyStyles: { margin: '0px', overflow: 'hidden' }, dataset: {}, rootDataset: {} },
    tree: [node], sheets: [POPOVER_CSS], cursor: { x: 0, y: 0, visible: false } };
}

const scalarStyles = (el, values) => {
  for (const name of Array.from(el.style)) if (!(name in values)) el.style.removeProperty(name);
  for (const [name, value] of Object.entries(values)) if (el.style.getPropertyValue(name) !== value) el.style.setProperty(name, value);
};
const stylesheetCache = new WeakMap();
function installSheets(root, texts) {
  const signature = texts.join('\n'); if (stylesheetCache.get(root) === signature) return;
  const document = root.nodeType === 9 ? root : root.ownerDocument;
  root.adoptedStyleSheets = texts.map(text => { const sheet = new document.defaultView.CSSStyleSheet(); sheet.replaceSync(text); return sheet; });
  stylesheetCache.set(root, signature);
}
export function applyMirror(snapshot, { lang, theme, document = globalThis.document } = {}) {
  const location = document.defaultView.location;
  if (!validMirror(snapshot)) return false;
  const html = document.documentElement, rootData = snapshot.root.rootDataset || {};
  for (const key of Object.keys(html.dataset)) if (key !== 'theme' && !(key in rootData)) delete html.dataset[key];
  for (const [key, value] of Object.entries(rootData)) if (key !== 'theme') html.dataset[key] = value;
  html.lang = lang || 'pt-BR'; html.dataset.theme = theme || 'light';
  scalarStyles(document.documentElement, snapshot.root.styles);
  document.body.className = snapshot.root.className;
  scalarStyles(document.body, snapshot.root.bodyStyles || {});
  for (const key of Object.keys(document.body.dataset)) if (!(key in (snapshot.root.dataset || {}))) delete document.body.dataset[key];
  for (const [key, value] of Object.entries(snapshot.root.dataset || {})) document.body.dataset[key] = value;
  document.body.inert = true;
  installSheets(document, snapshot.sheets);
  const scrolls = [];
  function patch(parent, descriptions) {
    let index = 0;
    for (const info of descriptions) {
      let el = parent.childNodes[index];
      const text = typeof info.text === 'string';
      const match = text ? el?.nodeType === 3 : el?.nodeType === 1 && el.localName === info.tag && (!info.attrs.id || el.id === info.attrs.id);
      if (!match) {
        const next = text ? document.createTextNode('') : info.ns === 'svg' ? document.createElementNS(SVG, info.tag) : document.createElement(info.tag);
        if (el) parent.replaceChild(next, el); else parent.append(next); el = next;
      }
      if (text) { if (el.nodeValue !== info.text) el.nodeValue = info.text; }
      else {
        for (const { name } of Array.from(el.attributes)) if (!(name in info.attrs) && name !== 'style') el.removeAttribute(name);
        for (const [name, value] of Object.entries(info.attrs)) {
          if (name === 'src' || name === 'href') { const url = safeUrl(value, location.origin, location.href); if (url) el.setAttribute(name, url); }
          else if (safeAttribute(name) && el.getAttribute(name) !== value) el.setAttribute(name, value);
        }
        if (el.hasAttribute('contenteditable')) el.setAttribute('contenteditable', 'false');
        scalarStyles(el, info.styles);
        patch(el, info.children);
        if (info.shadow) {
          const shadow = el.shadowRoot || el.attachShadow({ mode: 'open' });
          installSheets(shadow, info.shadow.sheets); patch(shadow, info.shadow.tree);
        }
        if (info.value !== undefined && el.value !== info.value) el.value = info.value;
        if (typeof info.checked === 'boolean') el.checked = info.checked;
        if (info.scroll) scrolls.push([el, info.scroll]);
      }
      index++;
    }
    while (parent.childNodes.length > index) parent.lastChild.remove();
  }
  patch(document.body, snapshot.tree);
  for (const [el, scroll] of scrolls) { el.scrollTop = scroll.top; el.scrollLeft = scroll.left; }
  return true;
}
