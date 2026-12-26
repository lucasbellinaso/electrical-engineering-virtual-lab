// Captures visible application DOM, including CodeMirror's rendered ShadowRoot.
// File handles, listeners and JavaScript execution state are never copied.
import { HTML_TAGS, SVG_TAGS, safeAttribute, safeUrl, validMirror } from './mirror-schema.js?v=1.1.90';
import { FRAME_BASE_CSS, FRAME_BODY, FRAME_HTML, frameRulesCss } from './mirror-frame-css.js';

const SVG = 'http://www.w3.org/2000/svg';
const rewriteStates = css => css.replace(/:hover\b/g, '.mirror-hover').replace(/:focus-visible\b/g, '.mirror-focus-visible').replace(/:focus\b/g, '.mirror-focus').replace(/:active\b/g, '.mirror-active').replace(/:popover-open\b/g, '.mirror-popover-open');
// The popover attribute is not mirrored (the mirror is inert), so the UA rule that hides closed popovers is lost; restate it.
const POPOVER_CSS = '.mirror-popover:not(.mirror-popover-open){display:none!important}';
const styles = el => Object.fromEntries(Array.from(el.style || [], name => [name, el.style.getPropertyValue(name)]));
function sheetsOf(sheets) {
  return Array.from(sheets || [], sheet => { try { return rewriteStates(Array.from(sheet.cssRules, r => r.cssText).join('\n')); } catch { return ''; } }).filter(Boolean);
}
// A frame of the same origin is copied as a block of its size holding the frame's page in a shadow root. A frame of another
// origin, without that origin (sandbox) or too large to copy keeps only its place.
const FRAME_LIMIT = 4000000, FRAME_PICTURES = 3000000;
const attributesOf = node => Object.fromEntries(Array.from(node.attributes, ({ name, value }) => [name, value]).filter(([name]) => safeAttribute(name) && name !== 'class'));
function snapshotFrame(frame, context) {
  const attrs = attributesOf(frame);
  attrs['data-mirror-frame'] = '';
  const hostStyles = { ...styles(frame), display: 'block', width: `${frame.offsetWidth}px`, height: `${frame.offsetHeight}px`, 'box-sizing': 'border-box', overflow: 'hidden' };
  if (frame.className) attrs.class = String(frame.getAttribute('class'));
  const place = { tag: 'div', ns: 'html', attrs: { ...attrs, 'data-mirror-frame': 'closed' }, styles: hostStyles, children: [] };
  let doc = null;
  try { doc = frame.contentDocument; } catch { /* another origin */ }
  const view = doc?.defaultView;
  const ready = !!(doc?.documentElement && doc.body && view);
  context.frame(frame, ready ? doc : null);
  if (!ready) return place;
  const html = doc.documentElement, body = doc.body;
  // Pictures of canvases inside the frame have FRAME_PICTURES of its room; the rest is left to its DOM and styles. A picture
  // beyond that keeps only its place. If the page still does not fit, it is copied once more without pictures, so that only
  // pictures, never the controls of the application, are lost. Room refused here goes back to the capture.
  let room = FRAME_PICTURES, spent = 0;
  const refund = n => { room += n; spent -= n; context.refund(n); };
  const build = pictures => {
    const inner = { ...context, refund, canvas(element) {
      if (!pictures) return '';
      const picture = context.canvas(element);
      if (!picture) return '';
      if (picture.length > room) { context.refund(picture.length); return ''; }
      room -= picture.length; spent += picture.length;
      return picture;
    } };
    const children = Array.from(body.childNodes, child => snapshotNode(child, inner)).filter(Boolean);
    return { tag: 'div', ns: 'html', attrs: { ...attributesOf(html), class: `${FRAME_HTML} ${html.getAttribute('class') ?? ''}`.trim() },
      styles: { ...styles(html), '--mirror-frame-vh': `${view.innerHeight / 100}px`, '--mirror-frame-vw': `${view.innerWidth / 100}px` },
      children: [{ tag: 'div', ns: 'html', attrs: { ...attributesOf(body), class: `${FRAME_BODY} ${body.getAttribute('class') ?? ''}`.trim() }, styles: styles(body), children }] };
  };
  let root = build(true), size = JSON.stringify(root).length;
  if (size >= FRAME_LIMIT && spent) { context.refund(spent); spent = 0; root = build(false); size = JSON.stringify(root).length; }
  const scrolling = doc.scrollingElement ?? html;
  if (scrolling.scrollTop || scrolling.scrollLeft) root.scroll = { top: scrolling.scrollTop, left: scrolling.scrollLeft };
  const matches = condition => { try { return view.matchMedia(condition).matches; } catch { return false; } };
  const css = FRAME_BASE_CSS + '\n' + [...doc.styleSheets, ...doc.adoptedStyleSheets].map(sheet => {
    try { return frameRulesCss(sheet.cssRules, { matches, base: sheet.href || doc.baseURI, states: rewriteStates }); } catch { return ''; }
  }).join('\n') + POPOVER_CSS;
  const result = { tag: 'div', ns: 'html', attrs, styles: hostStyles, children: [], shadow: { sheets: [css], tree: [root] } };
  if (css.length < 2000000 && size < FRAME_LIMIT) return result;
  context.refund(spent);
  return place;
}
// A canvas has no DOM to copy: it goes as a PNG picture of its pixels, at its size on the page. A very large canvas is
// reduced to about 3 megapixels. A canvas that cannot be read (pixels of another origin) keeps only its place.
const CANVAS_PIXELS = 3000000;
export function encodeCanvas(canvas) {
  try {
    const { width, height } = canvas;
    if (!width || !height) return '';
    if (width * height <= CANVAS_PIXELS) return canvas.toDataURL('image/png');
    const k = Math.sqrt(CANVAS_PIXELS / (width * height)), copy = canvas.ownerDocument.createElement('canvas');
    copy.width = Math.max(1, Math.round(width * k)); copy.height = Math.max(1, Math.round(height * k));
    copy.getContext('2d').drawImage(canvas, 0, 0, copy.width, copy.height);
    return copy.toDataURL('image/png');
  } catch { return ''; }
}
function snapshotCanvas(canvas, context) {
  const attrs = attributesOf(canvas);
  if (canvas.getAttribute('class')) attrs.class = canvas.getAttribute('class');
  const width = canvas.offsetWidth || canvas.width, height = canvas.offsetHeight || canvas.height;
  const box = { ...styles(canvas), width: `${width}px`, height: `${height}px` };
  const picture = context.canvas(canvas);
  if (!picture) return { tag: 'span', ns: 'html', attrs: { ...attrs, 'data-mirror-canvas': 'closed' }, styles: { display: 'inline-block', ...box }, children: [] };
  return { tag: 'img', ns: 'html', attrs: { ...attrs, src: picture, 'data-mirror-canvas': '' }, styles: box, children: [] };
}
/**
 * Passive description of a node and its subtree; `observe(shadowRoot)` lets a live capture follow the editor inside it,
 * `frame(element, document)` the page of a frame and `canvas(element)` give the picture of a canvas. Addresses resolve against
 * the node's own document.
 */
function snapshotNode(node, context) {
  const { location, exclude, observe } = context;
  const snapshot = child => snapshotNode(child, context);
  if (node.nodeType === 3) return { text: node.nodeValue };
  if (node.nodeType !== 1 || exclude(node)) return null;
  const svg = node.namespaceURI === SVG, tag = svg ? node.localName : node.localName.toLowerCase();
  if (!svg && tag === 'iframe') return snapshotFrame(node, context);
  if (!svg && tag === 'canvas') return snapshotCanvas(node, context);
  if (!(svg ? SVG_TAGS : HTML_TAGS).has(tag)) return null;
  const attrs = {}, base = node.ownerDocument?.baseURI || location.href;
  for (const { name, value } of node.attributes) {
    if (name === 'src' || name === 'href' || name === 'xlink:href') {
      const url = safeUrl(value, location.origin, base); if (url) attrs[name === 'xlink:href' ? 'href' : name] = url;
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
  // What this capture listens to: the page, the shadow roots and frame pages that the last copy met. A copy forgets
  // whatever it no longer meets (a frame removed, the old page of a reloaded frame), so that a long lesson keeps nothing.
  const roots = new Map(), frames = new Map();
  let met = null;
  const mark = () => { dirty = true; };
  function observe(root) {
    met?.add(root);
    if (roots.has(root)) return;
    const mo = new source.MutationObserver(records => {
      if (records.some(r => !exclude(r.target.nodeType === 1 ? r.target : r.target.parentElement))) mark();
    });
    mo.observe(root, { subtree: true, childList: true, attributes: true, characterData: true });
    for (const type of ['scroll', 'input', 'change']) root.addEventListener(type, mark, true);
    roots.set(root, () => { mo.disconnect(); for (const type of ['scroll', 'input', 'change']) root.removeEventListener(type, mark, true); });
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
  // The page of a frame: its changes, its reloads and the pointer over it. One record per frame element, with one load
  // listener; the listeners of its page are replaced when the frame shows another page.
  const safely = action => { try { action(); } catch { /* a window or root that is no longer reachable */ } };
  function watchPage(element, doc) {
    const view = doc.defaultView;
    const move = event => {
      // The frame may be scaled (a slide drawn smaller): its own pixels times the scale of its box.
      const box = element.getBoundingClientRect(), sx = element.offsetWidth ? box.width / element.offsetWidth : 1, sy = element.offsetHeight ? box.height / element.offsetHeight : 1;
      cursor = { x: box.left + (element.clientLeft + event.clientX) * sx, y: box.top + (element.clientTop + event.clientY) * sy, visible: !exclude(element) };
      if (previousTarget !== event.target) { previousTarget = event.target; mark(); }
    };
    view?.addEventListener('resize', mark);
    doc.addEventListener('pointermove', move, true);
    // The frame may have gone to another origin since: its window then refuses to be touched, while its old document does not.
    return () => { safely(() => doc.removeEventListener('pointermove', move, true)); safely(() => view?.removeEventListener('resize', mark)); };
  }
  function frame(element, doc) {
    met?.add(element);
    let record = frames.get(element);
    if (!record) { element.addEventListener('load', mark); record = { doc: null, release: () => {} }; frames.set(element, record); }
    if (record.doc !== doc) { safely(record.release); record.doc = doc; record.release = doc ? watchPage(element, doc) : () => {}; }
    if (doc) observe(doc.documentElement);
  }
  function forget() {
    for (const [root, release] of roots) if (root !== document.documentElement && !met.has(root)) { safely(release); roots.delete(root); }
    for (const [element, record] of frames) if (!met.has(element)) { safely(record.release); element.removeEventListener('load', mark); frames.delete(element); }
  }
  // Drawing on a canvas changes no DOM: its pictures are compared at most every CANVAS_CHECK ms, and a change starts a new
  // capture. Pictures in one capture stay under CANVAS_BUDGET characters, so that a large drawing cannot refuse the whole copy.
  const CANVAS_CHECK = 400, CANVAS_BUDGET = 8000000;
  const pictures = new WeakMap(), boxes = new WeakMap(), canvases = new Set();
  let canvasCheck = 0, canvasRoom = CANVAS_BUDGET;
  // A WebGL canvas made without preserveDrawingBuffer is empty when read outside the frame that drew it. Only for such a canvas
  // (its picture equals an empty canvas of its size), and only while this capture lives, a stream of the canvas (captureStream)
  // gives its frames as the browser composes them; the app itself is not changed and pays nothing outside the presenter mode.
  const STREAMS = 8, streams = new Map(), blanks = new Map();
  function blankOf(element) {
    const key = `${element.width}x${element.height}`;
    if (!blanks.has(key)) {
      const empty = element.ownerDocument.createElement('canvas');
      empty.width = element.width; empty.height = element.height;
      blanks.set(key, encodeCanvas(empty));
    }
    return blanks.get(key);
  }
  function streamed(element) {
    let entry = streams.get(element);
    if (!entry) {
      if (streams.size >= STREAMS || typeof element.captureStream !== 'function') return '';
      try {
        const doc = element.ownerDocument, stream = element.captureStream(4), video = doc.createElement('video');
        video.muted = true; video.playsInline = true; video.srcObject = stream;
        Promise.resolve(video.play()).catch(() => {});
        entry = { stream, video, copy: doc.createElement('canvas') };
        streams.set(element, entry);
      } catch { return ''; }
    }
    const { video, copy } = entry;
    if (video.readyState < 2 || !video.videoWidth || !video.videoHeight) return '';
    copy.width = video.videoWidth; copy.height = video.videoHeight;
    try { copy.getContext('2d').drawImage(video, 0, 0); } catch { return ''; }
    return encodeCanvas(copy);
  }
  function pictureOf(element) {
    const picture = encodeCanvas(element);
    if (!picture || (!streams.has(element) && picture !== blankOf(element))) return picture;
    return streamed(element) || picture;
  }
  function release(element) {
    const entry = streams.get(element);
    if (!entry) return;
    for (const track of entry.stream.getTracks()) track.stop();
    entry.video.srcObject = null;
    streams.delete(element);
  }
  function stopStreams() { for (const element of [...streams.keys()]) release(element); }
  function canvas(element) {
    canvases.add(element);
    boxes.set(element, `${element.offsetWidth}x${element.offsetHeight}`);
    if (!pictures.has(element)) pictures.set(element, pictureOf(element));
    const picture = pictures.get(element);
    if (picture.length > canvasRoom) return '';
    canvasRoom -= picture.length;
    return picture;
  }
  function checkCanvases() {
    const now = Date.now();
    if (!canvases.size || now - canvasCheck < CANVAS_CHECK) return;
    canvasCheck = now;
    for (const element of [...canvases]) {
      if (!element.isConnected) {
        canvases.delete(element); mark(); release(element);
        continue;
      }
      const picture = pictureOf(element), box = `${element.offsetWidth}x${element.offsetHeight}`;
      if (picture !== pictures.get(element)) { pictures.set(element, picture); mark(); }
      // A canvas laid out again (its box grows with the page) changes no DOM and no pixels: its size is compared too.
      if (boxes.get(element) !== box) { boxes.set(element, box); mark(); }
    }
  }
  const refund = n => { canvasRoom += n; };
  const snapshot = node => snapshotNode(node, { location, exclude, observe, frame, canvas, refund });
  return {
    capture() {
      const width = source.innerWidth, height = source.innerHeight;
      checkCanvases();
      if (dirty || !cached || width !== cached.width || height !== cached.height) {
        dirty = false; canvases.clear(); canvasRoom = CANVAS_BUDGET;
        met = new Set();
        let tree;
        try { tree = Array.from(document.body.childNodes, snapshot).filter(Boolean); } finally { forget(); met = null; }
        // A stream belongs to a canvas of this copy: the others (removed, in a frame that left, no longer shown) let it go now.
        for (const element of [...streams.keys()]) if (!canvases.has(element)) release(element);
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
    destroy() {
      stopStreams();
      for (const release of roots.values()) safely(release);
      for (const [element, record] of frames) { safely(record.release); element.removeEventListener('load', mark); }
      roots.clear(); frames.clear();
      document.removeEventListener('pointermove', pointer, true); document.documentElement.removeEventListener('pointerleave', leave); window.removeEventListener('blur', leave); document.removeEventListener('visibilitychange', leave); window.removeEventListener('resize', mark);
    },
    /** How many pages and shadow roots, frames and canvas streams the capture holds (for checks and diagnosis). */
    watching: () => ({ roots: roots.size, frames: frames.size, streams: streams.size }),
    /** Nobody looks at the copy (no projection, no annotation screen): canvas streams stop, and the next capture reads those
     *  canvases again, starting their streams anew. */
    pause() { for (const element of streams.keys()) pictures.delete(element); stopStreams(); mark(); },
  };
}

/**
 * One-off picture of a single element at a given size, for example a miniature built only to be shown elsewhere. The element
 * need not be in a document. Its page styles are not carried: the element brings its own inline and shadow styles.
 */
export function snapshotElement(element, { width, height, location = element.ownerDocument.defaultView.location, exclude = () => false } = {}) {
  if (!Number.isFinite(width) || !Number.isFinite(height) || width < 1 || height < 1) throw new TypeError('A positive size is required');
  const node = snapshotNode(element, { location, exclude, observe: () => {}, frame: () => {}, canvas: encodeCanvas, refund: () => {} });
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
        } else if (el.shadowRoot?.childNodes.length) el.shadowRoot.replaceChildren(); // a frame that can no longer be copied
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
