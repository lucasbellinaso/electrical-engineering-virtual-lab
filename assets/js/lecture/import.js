// Converts HTML written without the Lecture convention into a lesson, with a report of every loss.
// The source is read as inert data: no script runs, no resource is loaded and no element reaches the page.
import { findLectureApp, lectureAppContent } from './app.js';
import { LECTURE_VERSION, LectureFormatError, validateLecture } from './document.js';
import { readOuterTags } from './html.js';
import { cleanLectureSvg } from './svg.js';
import { LECTURE_SPAN_MAX } from './table.js';
import { isLectureList, isPlainTextBox, LECTURE_TEXT_BLOCKS, lectureTextBox } from './text.js';

const TEXT = 3;
const ELEMENT = 1;
const COMMENT = 8;
const INLINE = { a: 'a', b: 'strong', strong: 'strong', i: 'em', em: 'em', cite: 'em', dfn: 'em', var: 'em', sub: 'sub', sup: 'sup',
  u: 'u', ins: 'u', s: 's', strike: 's', del: 's',
  code: 'code', kbd: 'code', samp: 'code', tt: 'code', br: 'br' };
const PLAIN_INLINE = new Set(['abbr', 'acronym', 'bdi', 'bdo', 'big', 'data', 'font', 'label', 'mark', 'nobr', 'output', 'q', 'ruby',
  'small', 'span', 'time', 'wbr']);
const IGNORED = new Set(['base', 'link', 'meta', 'noscript', 'script', 'style', 'template', 'title']);
const CONTROLS = new Set(['button', 'datalist', 'input', 'meter', 'nav', 'progress', 'select', 'textarea']);
const EMBEDS = new Set(['applet', 'audio', 'canvas', 'embed', 'iframe', 'object', 'video']);
const MATH_TEXT = /\\\(([\s\S]+?)\\\)|\\\[([\s\S]+?)\\\]|\$\$([\s\S]+?)\$\$/g;
const NOTE = '[data-role="speaker-note"], aside.notes, .speaker-note, .speaker-notes';
const RASTER = /^data:image\/(?:png|jpeg|gif|webp);base64,/i;
const MAX_SOURCE = 40 * 1024 * 1024;

const KINDS = {
  pt: { image: 'Imagem', drawing: 'Desenho', video: 'Vídeo', audio: 'Áudio', canvas: 'Gráfico interativo', iframe: 'Página incorporada', other: 'Conteúdo incorporado' },
  en: { image: 'Image', drawing: 'Drawing', video: 'Video', audio: 'Audio', canvas: 'Interactive graphic', iframe: 'Embedded page', other: 'Embedded content' },
  es: { image: 'Imagen', drawing: 'Dibujo', video: 'Video', audio: 'Audio', canvas: 'Gráfico interactivo', iframe: 'Página incrustada', other: 'Contenido incrustado' },
};

const node = (tag, children = [], attrs = {}) => ({ tag, attrs, children });
const excerpt = value => {
  const text = value.replace(/\s+/g, ' ').trim();
  return text.length > 120 ? `${text.slice(0, 117)}…` : text;
};

function slug(value) {
  const text = value.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase()
    .replace(/^[\s\d.):–—-]+(?=\p{L})/u, '').replace(/[^a-z0-9]+/g, '-').replace(/^[^a-z]+|-+$/g, '');
  return text.length > 60 ? text.slice(0, 60).replace(/-[^-]*$/, '') : text;
}

/** Slides of the page: the first structure that is present wins. */
function findSlides(document) {
  const root = document.querySelector('main') ?? document.body;
  const marked = [...document.querySelectorAll('section[data-slide-id]')];
  if (marked.length) return marked.map(element => ({ element, nodes: [...element.childNodes] }));
  const reveal = document.querySelector('.reveal .slides');
  if (reveal) {
    // Reveal.js stacks vertical slides in an outer section.
    return [...reveal.children].filter(element => element.localName === 'section').flatMap(element => {
      const inner = [...element.children].filter(child => child.localName === 'section');
      return inner.length ? inner : [element];
    }).map(element => ({ element, nodes: [...element.childNodes] }));
  }
  const outermost = list => list.filter(element => !list.some(other => other !== element && other.contains(element)));
  for (const selector of ['.slide, [class~="step"]', 'section, article']) {
    const found = outermost([...root.querySelectorAll(selector)]);
    if (found.length > 1 || (found.length && selector.startsWith('.'))) return found.map(element => ({ element, nodes: [...element.childNodes] }));
  }
  // A continuous page: each heading of the most used top level starts a slide.
  let holder = root;
  while (holder.children.length === 1 && /^(?:div|main|article|section)$/.test(holder.children[0].localName)) [holder] = holder.children;
  const level = ['h2', 'h1', 'h3'].find(tag => [...holder.children].filter(child => child.localName === tag).length > 1);
  if (!level) return [{ element: null, nodes: [...holder.childNodes] }];
  const slides = [];
  for (const child of holder.childNodes) {
    if (child.localName === level) slides.push({ element: null, nodes: [] });
    slides.at(-1)?.nodes.push(child);
  }
  return slides;
}

const HEAD = /^(?:title|meta|link|base|style)$/;

/**
 * The page as an inert fragment, the same way the lessons are read: nothing runs and nothing is requested.
 * A fragment has no html, head or body elements, so what they hold is read apart.
 */
function readPage(source, ownerDocument) {
  const template = ownerDocument.createElement('template');
  const { content } = template;
  const outer = readOuterTags(source, ownerDocument);
  template.innerHTML = source;
  const body = content.ownerDocument.createElement('div');
  // One at a time: a large page has more nodes than a call can have arguments.
  for (const item of Array.from(content.childNodes)) if (!HEAD.test(item.localName ?? '')) body.append(item);
  content.append(body);
  return {
    body, outer: Object.values(outer), lang: outer.html.getAttribute('lang') ?? '',
    title: [...content.children].find(item => item.localName === 'title')?.textContent ?? '',
    styled: Object.values(outer).some(element => element.hasAttribute('style')),
    querySelector: selector => content.querySelector(selector),
    querySelectorAll: selector => content.querySelectorAll(selector),
    createTreeWalker: (root, show) => content.ownerDocument.createTreeWalker(root, show),
    createComment: value => content.ownerDocument.createComment(value),
  };
}

/** `apps` is the EEVL catalog: frames and links of its applications become applications of the lesson. */
export function importLectureHtml(source, window = globalThis, { apps = [] } = {}) {
  if (typeof source !== 'string' || !source.trim() || source.includes('\0') || source.length > MAX_SOURCE) {
    throw new LectureFormatError('invalid-source', 'html', 'Forneça um arquivo HTML de texto, com até 40 MB.');
  }
  const document = readPage(source, window.document);
  const claimedLang = document.lang;
  const lang = /^[a-z]{2,3}(?:-[A-Za-z0-9]{2,8})*$/.test(claimedLang) ? claimedLang : 'pt-BR';
  const kinds = KINDS[lang.split('-')[0]] ?? KINDS.en;
  const report = [];
  const used = new Set();
  let current = null;
  const note = (code, detail = '', lost = true) => {
    const text = excerpt(detail);
    const same = report.find(item => item.code === code && item.slide === current && item.detail === text);
    if (same) same.count++;
    else report.push({ code, slide: current, detail: text, count: 1, lost });
  };

  // A file that claims to be a lesson has its mistakes explained, not guessed.
  const claiming = document.querySelector('[data-eevl-lecture-version]') ?? document.outer.find(element => element.hasAttribute('data-eevl-lecture-version'));
  const claimed = claiming?.getAttribute('data-eevl-lecture-version') ?? null;
  if (claimed !== null) {
    if (claimed !== String(LECTURE_VERSION)) throw new LectureFormatError('unsupported-version', 'aula', `Versão ${claimed} sem migração disponível.`);
    throw new LectureFormatError('native-lesson', 'aula', 'O arquivo se declara uma aula do Lecture, mas não segue a convenção. Ele não é convertido.');
  }
  const slides = findSlides(document);
  const given = slides.map(({ element }) => element?.getAttribute('data-slide-id')).filter(Boolean);
  const repeated = given.find((id, index) => given.indexOf(id) !== index);
  if (repeated) throw new LectureFormatError('duplicate-id', 'aula', `Identificador de slide repetido: ${excerpt(repeated)}.`);

  const css = [...document.querySelectorAll('style')].map(style => style.textContent).join('\n');
  const hiddenNote = /\.notes?\s*\{[^}]*display\s*:\s*none/i.test(css);
  const isNote = element => element.matches(NOTE) || (hiddenNote && element.matches('.note, .notes'));

  const ids = new Set();
  const renamed = new Map();
  const counters = new Map();
  const VALID_ID = /^[a-z][a-z0-9]*(?:-[a-z0-9]+)*$/;
  function takeId(wanted, prefix, original) {
    let id = wanted && VALID_ID.test(wanted) && wanted.length <= 80 && !ids.has(wanted) ? wanted : slug(wanted ?? '');
    if (!id || ids.has(id)) {
      const base = id || prefix;
      let number = id ? 2 : (counters.get(base) ?? 0) + 1;
      while (ids.has(`${base}-${number}`)) number++;
      if (!id) counters.set(base, number);
      id = `${base}-${number}`;
    }
    ids.add(id);
    if (original && !renamed.has(original)) renamed.set(original, id);
    return id;
  }

  const useText = root => {
    const walker = document.createTreeWalker(root, 4);
    if (root.nodeType === TEXT) used.add(root);
    while (walker.nextNode()) used.add(walker.currentNode);
  };
  /** Text of a node that is not converted further. Scripts and controls inside of it are left to the final check. */
  const plainText = root => {
    useText(root);
    return root.textContent;
  };

  function mathOf(element) {
    const tex = element.localName === 'script' && /^math\/tex/i.test(element.type) ? element
      : element.matches('.katex, .katex-display, math, mjx-container') ? element.querySelector('annotation[encoding="application/x-tex"]') : null;
    if (!tex?.textContent.trim()) return null;
    useText(element);
    const display = element.matches('.katex-display, [display="block"], [display="true"]') || /mode=display/i.test(element.type ?? '');
    return node('code', [tex.textContent.trim()], { 'data-math': display ? 'display' : 'inline' });
  }

  function textNodes(text) {
    used.add(text);
    const value = text.data;
    const result = [];
    let last = 0;
    for (const match of value.matchAll(MATH_TEXT)) {
      if (match.index > last) result.push(value.slice(last, match.index).replace(/\s+/g, ' '));
      result.push(node('code', [(match[1] ?? match[2] ?? match[3]).trim()], { 'data-math': match[1] === undefined ? 'display' : 'inline' }));
      last = match.index + match[0].length;
    }
    if (last < value.length) result.push(value.slice(last).replace(/\s+/g, ' '));
    return result;
  }

  const address = value => {
    try {
      const url = new URL(value);
      return /^https?:$/.test(url.protocol) ? url.href : null;
    } catch { return null; }
  };
  function application(url, element) {
    const app = findLectureApp(url ?? '', apps);
    if (!app) return null;
    const content = lectureAppContent(app, lang);
    // The words of the author stay as the title. An address written as text says nothing.
    const words = (element.localName === 'a' ? element.textContent : element.title ?? '').replace(/\s+/g, ' ').trim();
    if (words && !/^(?:https?:|www\.)\S*$/i.test(words)) content.children[0].children = [words];
    note('app', textOf(content), false);
    const { search, hash } = new URL(url);
    if (search || hash) note('app-address', search + hash);
    if (element.localName === 'a') useText(element);
    return content;
  }
  /** Visible mark for what could not be converted, with its address when there is one. */
  function placeholder(kind, element) {
    const link = address(element.getAttribute('src') ?? element.getAttribute('data') ?? element.querySelector?.('source[src]')?.getAttribute('src') ?? '');
    const name = excerpt(element.getAttribute('title') || element.getAttribute('alt') || element.getAttribute('aria-label') || '');
    note('placeholder', `${kind}${name ? `: ${name}` : ''}${link ? ` (${link})` : ''}`);
    const text = `[${kind}${name ? `: ${name}` : ''}]`;
    return node('p', [link ? node('a', [text], { href: link }) : text]);
  }

  function image(element) {
    const src = element.getAttribute('src') ?? element.getAttribute('data-src') ?? '';
    const alt = element.getAttribute('alt') ?? '';
    if (!element.hasAttribute('alt')) note('image-alt', src.startsWith('data:') ? '' : src, false);
    if (/^data:image\/svg\+xml/i.test(src)) {
      try {
        const [, header, body] = /^data:([^,]*),([\s\S]*)$/.exec(src);
        const text = /;base64/i.test(header) ? new TextDecoder().decode(Uint8Array.from(atob(body), character => character.charCodeAt(0))) : decodeURIComponent(body);
        return svgImage(text, alt);
      } catch { return placeholder(kinds.image, element); }
    }
    const result = node('img', [], { alt, src: RASTER.test(src) ? src.replace(/\s/g, '') : src });
    if (accepted(result)) {
      if (!src.startsWith('data:')) note('image-linked', src, false);
      return result;
    }
    return placeholder(kinds.image, element);
  }

  function svgImage(source, alt) {
    const { svg, removed } = cleanLectureSvg(source, window);
    if (removed) note('svg-cleaned', alt);
    const bytes = new TextEncoder().encode(svg);
    let binary = '';
    for (let at = 0; at < bytes.length; at += 32768) binary += String.fromCharCode(...bytes.subarray(at, at + 32768));
    return node('img', [], { alt, src: `data:image/svg+xml;base64,${btoa(binary)}` });
  }

  /** Checks one object alone, without the references that depend on the whole lesson. */
  function accepted(content) {
    const probe = structuredClone(content);
    const drop = part => {
      if (typeof part === 'string') return;
      if (part.tag === 'a' && part.attrs.href?.startsWith('#')) part.attrs.href = '#s';
      part.children.forEach(drop);
    };
    drop(probe);
    try {
      validateLecture({ version: LECTURE_VERSION, lang: 'pt', title: 't', slides: [{ id: 's', title: 't', objects: [{ id: 'o', content: probe }] }] });
      return true;
    } catch { return false; }
  }

  const isIgnored = element => {
    if (element.hasAttribute('hidden') && !isNote(element)) { note('hidden', element.textContent); useText(element); return true; }
    if (IGNORED.has(element.localName)) {
      if (element.localName === 'script') note('script');
      if (element.localName === 'noscript') note('hidden', element.textContent);
      useText(element);
      return true;
    }
    if (CONTROLS.has(element.localName) || element.matches('.toolbar, .controls, [role="toolbar"], [role="navigation"]')) {
      note('control', element.getAttribute('aria-label') ?? element.textContent);
      useText(element);
      return true;
    }
    return false;
  };
  const isBlock = element => !Object.hasOwn(INLINE, element.localName) && !PLAIN_INLINE.has(element.localName)
    && !element.matches('.katex, .katex-display, math, mjx-container');

  /** Inline content. Blocks inside of it become lines. */
  function inline(nodes, inLink = false) {
    const result = [];
    const line = () => { if (result.length && result.at(-1).tag !== 'br') result.push(node('br')); };
    for (const child of nodes) {
      if (child.nodeType === TEXT) { result.push(...textNodes(child)); continue; }
      if (child.nodeType !== ELEMENT) continue;
      const math = mathOf(child);
      if (math) { result.push(math); continue; }
      if (isIgnored(child)) continue;
      const tag = INLINE[child.localName];
      if (tag === 'br') result.push(node('br'));
      else if (tag === 'code') {
        const text = plainText(child).replace(/\s+/g, ' ');
        if (text.trim()) result.push(node('code', [text]));
      } else if (tag === 'a') {
        const href = child.getAttribute('href')?.trim() ?? '';
        const target = href[0] === '#' ? href : address(href);
        const content = inline(child.childNodes, true);
        if (!target || inLink) {
          if (href && !inLink) note('link', `${excerpt(child.textContent)} → ${href}`);
          result.push(...content);
        } else if (content.length) result.push(node('a', content, { href: target }));
      } else if (tag) {
        const content = inline(child.childNodes, inLink);
        if (content.length) result.push(node(tag, content));
      } else if (PLAIN_INLINE.has(child.localName)) result.push(...inline(child.childNodes, inLink));
      else if (child.localName === 'li') {
        line();
        result.push('• ', ...inline(child.childNodes, inLink));
      } else if (child.localName === 'img' || child.localName === 'svg' || EMBEDS.has(child.localName)) {
        const name = excerpt(child.getAttribute('alt') || child.getAttribute('aria-label') || child.getAttribute('title') || '');
        // The text inside of it, if any, stays unread and is listed by the final check.
        note('inline-image', name || child.localName);
        if (name) result.push(`[${name}]`);
      } else {
        line();
        result.push(...inline(child.childNodes, inLink));
        line();
      }
    }
    return tidy(result);
  }

  /** Joins text, removes spaces at the edges and around line breaks. */
  function tidy(children) {
    const result = [];
    for (const child of children) {
      if (typeof child === 'string' && typeof result.at(-1) === 'string') result.push((result.pop() + child).replace(/\s+/g, ' '));
      else if (child !== '') result.push(child);
    }
    const isBreak = item => item === undefined || item.tag === 'br';
    const trimmed = result.map((child, index) => {
      if (typeof child !== 'string') return child;
      let value = child;
      if (index && isBreak(result[index - 1])) value = value.trimStart();
      if (index < result.length - 1 && isBreak(result[index + 1])) value = value.trimEnd();
      return value;
    }).filter(child => child !== '');
    while (trimmed.at(-1)?.tag === 'br') trimmed.pop();
    while (trimmed[0]?.tag === 'br') trimmed.shift();
    return trimmed;
  }
  const trimEnds = children => {
    const result = [...children];
    if (typeof result[0] === 'string') result[0] = result[0].trimStart();
    if (typeof result.at(-1) === 'string') result[result.length - 1] = result.at(-1).trimEnd();
    return result.filter(child => child !== '');
  };
  const hasContent = children => children.some(child => typeof child !== 'string' || child.trim());

  function list(element) {
    const items = [];
    for (const child of element.children) {
      if (child.localName !== 'li') {
        // Some pages put a nested list directly inside a list.
        if (child.matches('ul, ol') && items.length) items.at(-1).children.push(list(child));
        else if (!isIgnored(child)) items.push(node('li', trimEnds(inline([child]))));
        continue;
      }
      const parts = [];
      let run = [];
      const flush = () => {
        const text = trimEnds(inline(run));
        run = [];
        if (hasContent(text)) parts.push(...(parts.length ? [node('p', text)] : text));
      };
      for (const inner of child.childNodes) {
        if (inner.nodeType === ELEMENT && inner.matches('ul, ol')) { flush(); parts.push(list(inner)); }
        else run.push(inner);
      }
      flush();
      items.push(node('li', parts));
    }
    if (element.hasAttribute('start') || element.hasAttribute('reversed')) note('list-number', element.textContent);
    return node(element.localName === 'ol' ? 'ol' : 'ul', items.filter(item => hasContent(item.children)));
  }

  function table(element) {
    const caption = element.caption;
    const rows = [...element.rows];
    const inHead = row => row.parentNode === element.tHead;
    const taken = rows.map(() => []);
    let changed = false;
    const lines = rows.map((row, at) => {
      const end = inHead(row) ? rows.filter(inHead).length : rows.length;
      let column = 0;
      return node('tr', [...row.cells].map(cell => {
        while (taken[at][column]) column++;
        const wanted = [cell.colSpan, cell.rowSpan || end - at];
        let width = Math.min(wanted[0], LECTURE_SPAN_MAX);
        const height = Math.min(wanted[1], end - at, LECTURE_SPAN_MAX);
        // A joined cell does not go over another one.
        for (let x = 1; x < width; x++) if (taken[at][column + x]) width = x;
        if (width < wanted[0] || height < Math.min(wanted[1], end - at)) changed = true;
        for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) taken[at + y][column + x] = true;
        column += width;
        return node(cell.localName, trimEnds(inline(cell.childNodes)), {
          ...(cell.localName === 'th' && ['row', 'col'].includes(cell.scope) ? { scope: cell.scope } : {}), ...(width > 1 ? { colspan: String(width) } : {}), ...(height > 1 ? { rowspan: String(height) } : {}),
        });
      }));
    });
    if (changed) note('table-span', caption?.textContent ?? rows[0]?.textContent ?? '');
    const width = Math.max(0, ...taken.map(row => row.length));
    // A row without cells only counts where a joined cell comes down to it.
    const kept = at => taken[at].length > 0;
    // Every row has the same width, as in a table of the editor.
    taken.forEach((row, at) => { if (kept(at)) for (let column = 0; column < width; column++) if (!row[column]) lines[at].children.push(node('td')); });
    const heading = rows.filter((row, at) => inHead(row) && kept(at)).length;
    const written = lines.filter((_, at) => kept(at));
    let heads = heading;
    if (!heads && written.length > 1 && written[0].children.every(({ tag, attrs }) => tag === 'th' && !attrs.rowspan)) heads = 1;
    const parts = [];
    if (caption && caption.textContent.trim()) parts.push(node('caption', trimEnds(inline(caption.childNodes))));
    if (heads) parts.push(node('thead', written.slice(0, heads)));
    if (written.length > heads) parts.push(node('tbody', written.slice(heads)));
    return node('table', parts);
  }

  const PREFIX = { p: 'texto', h3: 'subtitulo', ul: 'texto', ol: 'texto', pre: 'codigo', table: 'tabela', img: 'imagem', figure: 'figura', div: 'aplicativo', blockquote: 'citacao', aside: 'nota' };

  /** Objects of a slide, in reading order. Containers without a meaning in the format are opened. */
  function blocks(nodes, objects) {
    let run = [];
    const add = (content, element) => {
      if (!accepted(LECTURE_TEXT_BLOCKS.includes(content.tag) ? lectureTextBox([content]) : content)) {
        const text = element ? excerpt(element.textContent) : '';
        note('simplified', text);
        content = node('p', [element ? plainText(element).replace(/\s+/g, ' ').trim() : '']);
      }
      const original = element?.id || null;
      const last = objects.at(-1)?.content;
      // A list goes in the same box as the paragraph that introduces it.
      if (isLectureList(content.tag) && !original && last && isPlainTextBox(last) && last.children.at(-1).tag === 'p') { last.children.push(content); return; }
      objects.push({ id: takeId(original, PREFIX[content.tag], original), content: LECTURE_TEXT_BLOCKS.includes(content.tag) ? lectureTextBox([content]) : content });
    };
    const flush = () => {
      const text = trimEnds(inline(run));
      run = [];
      if (hasContent(text)) add(node('p', text), null);
    };
    for (const child of nodes) {
      if (child.nodeType === TEXT || (child.nodeType === ELEMENT && !isBlock(child) && !isNote(child))) { run.push(child); continue; }
      if (child.nodeType !== ELEMENT) continue;
      if (child.localName === 'script' && mathOf(child)) { run.push(child); continue; }
      flush();
      if (isNote(child)) {
        const inner = [];
        for (const item of child.childNodes) {
          if (item.nodeType === ELEMENT && item.matches('ul, ol')) inner.push(list(item));
          else {
            const text = trimEnds(inline([item]));
            if (!hasContent(text)) continue;
            if (item.nodeType === TEXT || !isBlock(item)) {
              if (inner.at(-1)?.open) inner.at(-1).children.push(...text);
              else inner.push({ ...node('p', text), open: true });
            } else inner.push(node('p', text));
          }
        }
        if (inner.length) {
          note('speaker-note', child.textContent, false);
          add(node('aside', inner.map(({ tag, attrs, children }) => node(tag, children, attrs)), { 'data-role': 'speaker-note' }), child);
        }
        continue;
      }
      if (isIgnored(child)) continue;
      const tag = child.localName;
      if (/^h[1-6]$/.test(tag) || tag === 'summary' || tag === 'dt') {
        const text = trimEnds(inline(child.childNodes));
        if (hasContent(text)) add(node('h3', text), child);
      } else if (tag === 'p' || tag === 'address' || tag === 'legend') {
        // An image is the only content of many paragraphs.
        const images = [...child.querySelectorAll('img, svg')];
        if (images.length && !child.textContent.trim()) blocks(images, objects);
        else {
          // A paragraph with nothing but the address of an application is the place of the application.
          const [only] = child.children;
          const app = child.children.length === 1 && only.localName === 'a' && only.textContent.trim() === child.textContent.trim() && application(only.getAttribute('href'), only);
          const text = app ? [] : trimEnds(inline(child.childNodes));
          if (app) add(app, child);
          else if (hasContent(text)) add(node('p', text), child);
        }
      } else if (tag === 'ul' || tag === 'ol' || tag === 'menu') {
        const content = list(child);
        if (content.children.length) add(content, child);
      } else if (tag === 'pre') {
        const code = [...child.childNodes].filter(item => item.nodeType === TEXT || !item.matches?.('button')).map(item => {
          useText(item);
          return item.textContent;
        }).join('').replace(/\r\n?/g, '\n');
        for (const button of child.querySelectorAll('button')) isIgnored(button);
        if (code.trim()) add(node('pre', [node('code', [code])]), child);
      } else if (tag === 'table') {
        const content = table(child);
        if (content.children.length) add(content, child);
      } else if (tag === 'blockquote') {
        const inner = [];
        const temporary = [];
        blocks(child.childNodes, temporary);
        for (const { id, content } of temporary) {
          ids.delete(id);
          inner.push(...(isPlainTextBox(content) ? content.children : [node('p', [textOf(content)])]));
        }
        if (inner.length) add(node('blockquote', inner), child);
      } else if (tag === 'img') add(image(child), child);
      else if (tag === 'svg') {
        const name = child.getAttribute('aria-label') ?? child.querySelector('title')?.textContent ?? '';
        try {
          add(svgImage(new window.XMLSerializer().serializeToString(child), excerpt(name)), child);
          note('svg', name || child.textContent, false);
          useText(child);
        } catch { add(placeholder(kinds.drawing, child), child); }
      } else if (tag === 'figure') {
        const caption = child.querySelector('figcaption');
        const pictures = [...child.querySelectorAll('img, svg')].filter(item => !item.parentElement.closest('svg'));
        const others = child.querySelector('table, pre, ul, ol, video, iframe, canvas');
        if (pictures.length === 1 && !others) {
          const holder = [];
          blocks([pictures[0]], holder);
          const [{ id, content }] = holder;
          ids.delete(id);
          if (content.tag === 'img') {
            const text = caption ? trimEnds(inline(caption.childNodes)) : [];
            add(hasContent(text) ? node('figure', [content, node('figcaption', text)]) : content, child);
          } else {
            add(content, child);
            if (caption) blocks([caption], objects);
          }
        } else blocks(child.childNodes, objects);
      } else if (EMBEDS.has(tag)) {
        add((tag === 'iframe' && application(child.getAttribute('src') ?? child.getAttribute('data-src'), child)) || placeholder(kinds[tag] ?? kinds.other, child), child);
      } else if (tag === 'hr') note('separator');
      else {
        if (tag === 'form' || tag === 'fieldset') note('form', child.textContent);
        blocks(child.childNodes, objects);
      }
    }
    flush();
  }
  const textOf = content => typeof content === 'string' ? content : content.children.map(textOf).join(' ').replace(/\s+/g, ' ').trim();

  const outline = slides.map(({ element, nodes }, index) => {
    const holder = element ?? null;
    const titles = nodes.flatMap(item => item.nodeType !== ELEMENT ? [] : /^h[1-4]$/.test(item.localName) ? [item] : [...item.querySelectorAll('h1, h2, h3, h4')])
      .filter(item => !item.closest('[hidden], nav') && item.textContent.trim());
    const [title] = titles;
    const name = title?.textContent.replace(/\s+/g, ' ').trim() || `Slide ${index + 1}`;
    if (title) useText(title);
    else { current = index; note('slide-title', name, false); }
    const wanted = holder?.getAttribute('data-slide-id') || holder?.id || slug(name);
    const id = takeId(wanted, 'slide', holder?.getAttribute('data-slide-id') || holder?.id || null);
    if (title?.id && !renamed.has(title.id)) renamed.set(title.id, id);
    return { id, name, title, nodes };
  });
  const lessonSlides = outline.map(({ id, name, title, nodes }, index) => {
    current = index;
    const objects = [];
    // The title leaves the content, wherever it is.
    const marker = title ? document.createComment('') : null;
    const own = nodes.map(item => item === title ? marker : item);
    if (title) title.replaceWith(marker);
    blocks(own, objects);
    return { id, title: name, objects };
  });

  // Links to ids that no longer exist become text.
  const fix = (content, slide) => {
    content.children = content.children.flatMap(child => {
      if (typeof child === 'string') return [child];
      fix(child, slide);
      if (child.tag !== 'a' || child.attrs.href[0] !== '#') return [child];
      let wanted = child.attrs.href.slice(1);
      try { wanted = decodeURIComponent(wanted); } catch { /* Keep the text as it is. */ }
      const target = renamed.get(wanted) ?? (ids.has(wanted) ? wanted : null);
      if (target) return [{ ...child, attrs: { href: `#${target}` } }];
      current = slide;
      note('link', `${textOf(child)} → ${child.attrs.href}`);
      return child.children;
    });
  };
  lessonSlides.forEach((slide, index) => slide.objects.forEach(({ content }) => fix(content, index)));

  current = null;
  const heading = [...document.querySelectorAll('h1')].find(item => !used.has(item.firstChild) && item.textContent.trim());
  if (heading) useText(heading);
  const title = (heading?.textContent ?? document.title).replace(/\s+/g, ' ').trim() || lessonSlides[0].title;

  // Final check: every text that nothing above has read is listed.
  for (const script of document.querySelectorAll('script')) if (!used.has(script.firstChild) && !/^math\/tex/i.test(script.type)) { note('script'); useText(script); }
  for (const style of document.querySelectorAll('style, title, template')) useText(style);
  if (css.trim() || document.styled || document.querySelector('[style], link[rel~="stylesheet"]')) note('style');
  const walker = document.createTreeWalker(document.body, 4 | 128);
  const missing = new Map();
  while (walker.nextNode()) {
    const { currentNode } = walker;
    if (currentNode.nodeType === COMMENT || used.has(currentNode) || !currentNode.data.trim()) continue;
    const parent = currentNode.parentElement.closest('nav, header, footer, p, div, section, li, aside') ?? currentNode.parentElement;
    missing.set(parent, `${missing.get(parent) ?? ''} ${currentNode.data}`);
  }
  for (const [parent, text] of missing) note(parent.closest('nav, button, select, .toolbar') ? 'control' : 'text', text);

  const lesson = validateLecture({ version: LECTURE_VERSION, lang, title, slides: lessonSlides });
  return { lesson, report };
}
