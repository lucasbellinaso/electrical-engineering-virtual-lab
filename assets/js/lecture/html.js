import { LECTURE_LAYOUT_FIELDS, LECTURE_VERSION, LectureFormatError, lectureAcceptsText, validateLecture } from './document.js';
import { isLecturePlaceholder, LECTURE_LAYOUTS, LECTURE_TITLE_BOX, lectureLayoutBox } from './layouts.js';
import { LECTURE_STYLE_ATTRIBUTES } from './font.js';
import { LECTURE_GUIDE_AXES, LECTURE_SLIDE_SIZE, readLectureGuides } from './guides.js';
import { LECTURE_NUMBERING } from './numbering.js';
import { LECTURE_SOURCE_FIELDS } from './sources.js';
import { LECTURE_THEME_FIELDS, lectureThemeFromText } from './theme.js';

const HTML_NAMESPACE = 'http://www.w3.org/1999/xhtml';
const ELEMENT = 1;
const TEXT = 3;
const COMMENT = 8;
const LAYOUT_ATTRIBUTES = LECTURE_LAYOUT_FIELDS.map(field => `data-layout-${field}`);
const ROTATION_ATTRIBUTE = 'data-layout-rotation';
const AREA_ATTRIBUTE = 'data-area';
const COLUMN_ATTRIBUTE = 'data-column';
const GROUP_ATTRIBUTE = 'data-group';
const SHOW_ATTRIBUTE = 'data-show';
const APPEAR_ATTRIBUTE = 'data-appear';
const EQUATION_ATTRIBUTES = ['data-math', 'id', 'data-number'];
const GENERATED_ATTRIBUTE = 'data-generated';
const FILE_ATTRIBUTES = { path: 'data-file', from: 'data-file-from', hash: 'data-file-hash' };
const NUMBERING_ATTRIBUTES = Object.keys(LECTURE_NUMBERING).map(key => `data-number-${key}`);
const GUIDE_ATTRIBUTES = LECTURE_GUIDE_AXES.map(axis => `data-guides-${axis}`);
const THEME_ATTRIBUTES = LECTURE_THEME_FIELDS.map(field => `data-theme-${field}`);
const DERIVED = [['style', 'data-eevl-lecture-theme'], ['style', 'data-eevl-lecture-player'], ['script', 'data-eevl-lecture-player'],
  ['template', 'data-eevl-lecture-math']];
const DECIMAL = /^-?\d+(?:\.\d+)?(?:e[+-]?\d+)?$/i;

function attributes(element, allowed, path) {
  for (const name of element.getAttributeNames()) {
    if (!allowed.includes(name)) {
      throw new LectureFormatError('unsupported-attribute', path, `Atributo não aceito: ${name}.`);
    }
  }
}

function structure(parent, path) {
  return Array.from(parent.childNodes).filter(node => {
    if (node.nodeType === COMMENT || (node.nodeType === TEXT && !node.data.trim())) return false;
    if (node.nodeType === ELEMENT && node.namespaceURI === HTML_NAMESPACE) return true;
    throw new LectureFormatError('unexpected-node', path, 'Esperado um elemento HTML do formato Lecture.');
  });
}

function heading(element, tag, path, allowed = []) {
  if (element?.localName !== tag || element.children.length) {
    throw new LectureFormatError('missing-title', path, `O primeiro elemento deve ser um título ${tag} em texto simples.`);
  }
  attributes(element, allowed, path);
  return element.textContent;
}

function readNode(element, path, objectRoot = false, depth = 0) {
  if (depth >= 40 || element.namespaceURI !== HTML_NAMESPACE) {
    throw new LectureFormatError('unsupported-element', path, 'Elemento de outra linguagem ou fora do limite de aninhamento.');
  }
  const tag = element.localName;
  // The text, the address and the number are written again from the ids: what the file has can be out of date.
  if (tag === 'a' && element.hasAttribute('data-ref')) {
    attributes(element, ['data-ref', 'href', 'data-missing'], path);
    return { tag, attrs: { 'data-ref': element.getAttribute('data-ref') }, children: [] };
  }
  // The same order as in the editor: the attributes of an equation are compared as text.
  const names = tag === 'code' ? element.getAttributeNames().sort((a, b) => EQUATION_ATTRIBUTES.indexOf(a) - EQUATION_ATTRIBUTES.indexOf(b)) : element.getAttributeNames();
  const attrs = Object.fromEntries(names.filter(name =>
    !(objectRoot && (name === 'id' || name === AREA_ATTRIBUTE || name === COLUMN_ATTRIBUTE || name === GROUP_ATTRIBUTE || name === SHOW_ATTRIBUTE || name === APPEAR_ATTRIBUTE || name === GENERATED_ATTRIBUTE || Object.values(FILE_ATTRIBUTES).includes(name) || (name === 'hidden' && element.hasAttribute(AREA_ATTRIBUTE)) || name === ROTATION_ATTRIBUTE || LAYOUT_ATTRIBUTES.includes(name))) && !(tag === 'aside' && name === 'hidden'))
    .map(name => [name, tag === 'code' && name === 'data-number' ? '' : element.getAttribute(name)]));
  const children = [];
  for (const child of element.childNodes) {
    if (child.nodeType === COMMENT) continue;
    if (child.nodeType === TEXT) {
      if (lectureAcceptsText(tag, attrs) || child.data.trim()) {
        // Comments are not part of the model. Merge text split by a comment.
        const last = children.length - 1;
        if (typeof children[last] === 'string') children[last] += child.data;
        else children.push(child.data);
      }
      continue;
    }
    if (child.nodeType !== ELEMENT) throw new LectureFormatError('unexpected-node', path, 'Nó HTML não aceito.');
    children.push(readNode(child, `${path}/${child.localName}`, false, depth + 1));
  }
  return { tag, attrs, children };
}

function readLayout(element, path) {
  const rotation = element.getAttribute(ROTATION_ATTRIBUTE);
  if (rotation === null && !LAYOUT_ATTRIBUTES.some(name => element.hasAttribute(name))) return null;
  const values = LAYOUT_ATTRIBUTES.map(name => element.getAttribute(name));
  if (values.some(value => value === null || !DECIMAL.test(value))) {
    throw new LectureFormatError('invalid-layout', path, 'Informe os cinco atributos decimais do layout.');
  }
  const layout = Object.fromEntries(LECTURE_LAYOUT_FIELDS.map((field, index) => [field, Number(values[index])]));
  if (rotation !== null && !DECIMAL.test(rotation)) {
    throw new LectureFormatError('invalid-layout', path, 'Informe a rotação em graus, como número decimal.');
  }
  if (Number(rotation)) layout.rotation = Number(rotation);
  return layout;
}

function readObject(element, path) {
  const result = { id: element.getAttribute('id'), content: readNode(element, path, true) };
  const layout = readLayout(element, path);
  if (layout) result.layout = layout;
  if (element.hasAttribute(GENERATED_ATTRIBUTE)) {
    if (element.getAttribute(GENERATED_ATTRIBUTE) !== 'references') throw new LectureFormatError('unsupported-attribute', path, `Use ${GENERATED_ATTRIBUTE}="references".`);
    result.generated = true;
  }
  if (element.hasAttribute(GROUP_ATTRIBUTE)) result.group = element.getAttribute(GROUP_ATTRIBUTE);
  const link = Object.entries(FILE_ATTRIBUTES).filter(([, name]) => element.hasAttribute(name)).map(([field, name]) => [field, element.getAttribute(name)]);
  if (link.length) result.file = Object.fromEntries(link);
  if (element.hasAttribute(SHOW_ATTRIBUTE)) result.show = element.getAttribute(SHOW_ATTRIBUTE);
  if (element.hasAttribute(APPEAR_ATTRIBUTE)) result.appear = element.getAttribute(APPEAR_ATTRIBUTE);
  // Anything but 0 or 1 is refused by the validation of the lesson.
  if (element.hasAttribute(COLUMN_ATTRIBUTE)) result.column = { 0: 0, 1: 1 }[element.getAttribute(COLUMN_ATTRIBUTE)] ?? -1;
  if (element.hasAttribute(AREA_ATTRIBUTE)) {
    result.area = element.getAttribute(AREA_ATTRIBUTE);
    // Only an empty area is hidden. Content is never hidden without a notice, nor shown against the file.
    if (element.hasAttribute('hidden') && !isLecturePlaceholder(result)) {
      throw new LectureFormatError('invalid-area', path, 'Uma área com conteúdo não pode ter o atributo hidden.');
    }
  }
  return result;
}

/** Title and layout of a slide. Without a position in the file, the title takes the one of the layout. */
function readTitle(section, element, path) {
  const id = section.getAttribute('data-layout');
  const title = heading(element, 'h2', path, id === null ? LECTURE_STYLE_ATTRIBUTES : [...LECTURE_STYLE_ATTRIBUTES, 'hidden', ROTATION_ATTRIBUTE, ...LAYOUT_ATTRIBUTES]);
  const titleAttrs = Object.fromEntries(LECTURE_STYLE_ATTRIBUTES.filter(name => element.hasAttribute(name)).map(name => [name, element.getAttribute(name)]));
  const style = Object.keys(titleAttrs).length ? { titleAttrs } : {};
  if (id === null) return { title, ...style };
  if (element.hasAttribute('hidden') && title.trim()) throw new LectureFormatError('missing-title', path, 'Um título com texto não pode ter o atributo hidden.');
  const place = readLayout(element, path) ?? (title.trim() ? lectureLayoutBox((Object.hasOwn(LECTURE_LAYOUTS, id) && LECTURE_LAYOUTS[id].title) || LECTURE_TITLE_BOX) : null);
  return { title: title.trim() ? title : '', layout: id, ...(place ? { titleLayout: place } : {}), ...style };
}

function readTheme(element) {
  const entries = LECTURE_THEME_FIELDS.filter(field => element.hasAttribute(`data-theme-${field}`))
    .map(field => [field, element.getAttribute(`data-theme-${field}`)]);
  return entries.length ? { theme: lectureThemeFromText(Object.fromEntries(entries)) } : {};
}

function readSlide(element, index) {
  const path = `aula.slides[${index}]`;
  if (element.localName !== 'section') throw new LectureFormatError('invalid-slide', path, 'Esperado um elemento section.');
  attributes(element, ['id', 'data-layout', 'data-section', 'data-section-title', 'data-skip', ...THEME_ATTRIBUTES], path);
  if (element.hasAttribute('data-skip') && element.getAttribute('data-skip') !== 'true') throw new LectureFormatError('invalid-slide', path, 'data-skip aceita apenas "true".');
  const section = element.hasAttribute('data-section') || element.hasAttribute('data-section-title')
    ? { section: { id: element.getAttribute('data-section'), title: element.getAttribute('data-section-title') } } : {};
  const [title, ...objects] = structure(element, path);
  return {
    id: element.getAttribute('id'), ...readTitle(element, title, path), ...section,
    ...(element.hasAttribute('data-skip') ? { skip: true } : {}),
    objects: objects.map((element, at) => readObject(element, `${path}.objects[${at}]`)), ...readTheme(element),
  };
}

/** The background images come after the slides. */
function readImage(element, index) {
  const path = `aula.images[${index}]`;
  attributes(element, ['alt', 'data-role', 'hidden', 'id', 'src'], path);
  if (element.getAttribute('data-role') !== 'background') {
    throw new LectureFormatError('unsupported-element', path, 'Uma imagem fora dos slides precisa de data-role="background".');
  }
  return { id: element.getAttribute('id'), src: element.getAttribute('src') };
}

function readGuides(main) {
  const guides = LECTURE_GUIDE_AXES.filter(axis => main.hasAttribute(`data-guides-${axis}`)).map(axis => {
    const positions = readLectureGuides(main.getAttribute(`data-guides-${axis}`), axis);
    if (!positions) throw new LectureFormatError('invalid-guide', `aula.guides.${axis}`, `Informe posições decimais de 0 a ${LECTURE_SLIDE_SIZE[axis]}, separadas por espaço.`);
    return [axis, positions];
  });
  return guides.length ? { guides: Object.fromEntries(guides) } : {};
}

/** The bibliographic sources come after the slides too. */
function readSource(element, index) {
  const path = `aula.sources[${index}]`;
  attributes(element, ['data-role', 'hidden', 'id', ...LECTURE_SOURCE_FIELDS.map(field => `data-${field}`)], path);
  if (element.getAttribute('data-role') !== 'source' || element.childNodes.length) {
    throw new LectureFormatError('unsupported-element', path, 'Um parágrafo fora dos slides precisa de data-role="source" e não tem conteúdo.');
  }
  return { id: element.getAttribute('id'), title: element.getAttribute('data-title'),
    ...Object.fromEntries(LECTURE_SOURCE_FIELDS.filter(field => element.hasAttribute(`data-${field}`)).map(field => [field, element.getAttribute(`data-${field}`)])) };
}

/**
 * Attributes of the html, head and body tags, which a fragment drops. Returns an inert element for each one.
 * The browser itself reads the page: each tag is first renamed to a void one that a fragment keeps, so comments, scripts,
 * attribute values, templates, SVG and MathML are told apart by its parser. "meta" leaves an SVG as "body" does; "wbr" stays in it as "html" does.
 */
export function readOuterTags(source, ownerDocument = globalThis.document) {
  let mark = 'data-outer-';
  while (source.toLowerCase().includes(mark)) mark += '-';
  const template = ownerDocument.createElement('template');
  const { content } = template;
  // The first element makes the fragment start in the body, whatever the page starts with. The mark says where the tag is in the source.
  const read = text => {
    template.innerHTML = `<br>${text.replace(/<\/?(?:html|head|body)(?=[\t\n\f\r />])/gi,
      (tag, at) => `<${/^<(?:\/|html)/i.test(tag) ? 'wbr' : 'meta'}/${mark}${at}/`)}`;
  };
  // The mark comes first, unless the tag was written inside another one. An "html" inside an SVG is only an SVG element.
  const tagOf = element => {
    const attribute = element.attributes?.[0]?.name ?? '';
    if (!attribute.startsWith(mark) || element.namespaceURI !== 'http://www.w3.org/1999/xhtml') return null;
    const place = Number.parseInt(attribute.slice(mark.length), 10);
    return { place, name: /^<(html|head|body)/i.exec(source.slice(place, place + 5))?.[1].toLowerCase() };
  };
  read(source);
  let tags = [...content.querySelectorAll('meta, wbr')].map(tagOf).filter(tag => tag?.name);
  if (tags.some(({ name }) => name === 'head')) {
    // The head only counts before any content. A stray "</p>" is not content there, though a fragment makes a paragraph of it.
    read(source.replace(/<\/p(?=[\t\n\f\r />])/gi, '</q'));
    const first = [...content.childNodes].slice(1).find(node => node.nodeType === 1 ? tagOf(node)?.name !== 'html' : node.nodeType === 3 && node.data.trim());
    const head = first && tagOf(first)?.place;
    tags = tags.filter(({ name, place }) => name !== 'head' || place === head);
  }
  const outer = Object.fromEntries(['html', 'head', 'body'].map(name => [name, ownerDocument.createElement('div')]));
  for (const { place, name } of tags) {
    template.innerHTML = `<div${source.slice(place + 5)}`;
    // A repeated tag adds the attributes that the first one does not have.
    for (const attribute of content.firstElementChild?.attributes ?? []) {
      if (!outer[name].hasAttribute(attribute.name)) outer[name].setAttributeNode(attribute.cloneNode());
    }
  }
  return outer;
}

/** True when the file says it is a lesson, valid or not, wherever the mark is. */
export function declaresLecture(source, ownerDocument = globalThis.document) {
  const template = ownerDocument.createElement('template');
  template.innerHTML = source;
  return !!template.content.querySelector('[data-eevl-lecture-version]')
    || Object.values(readOuterTags(source, ownerDocument)).some(element => element.hasAttribute('data-eevl-lecture-version'));
}

export function parseLectureHtml(source, ownerDocument = globalThis.document) {
  if (typeof source !== 'string' || source.includes('\0')) {
    throw new LectureFormatError('invalid-source', 'aula', 'Forneça o conteúdo HTML como texto UTF-8.');
  }
  // Work with an inert fragment. No received element is mounted in the editor or returned to the caller.
  const template = ownerDocument.createElement('template');
  template.innerHTML = source;
  const roots = structure(template.content, 'html');
  const mains = roots.filter(node => node.localName === 'main');
  if (mains.length !== 1 || !mains[0].hasAttribute('data-eevl-lecture-version')) {
    throw new LectureFormatError('not-lecture', 'aula', 'Esperado um main com data-eevl-lecture-version.');
  }
  const [main] = mains;
  const version = main.getAttribute('data-eevl-lecture-version');
  if (version !== String(LECTURE_VERSION)) {
    throw new LectureFormatError('unsupported-version', 'aula', `Versão ${version} sem migração disponível.`);
  }

  attributes(main, ['data-eevl-lecture-version', 'lang', 'data-author', 'data-license', ...NUMBERING_ATTRIBUTES, ...GUIDE_ATTRIBUTES, ...THEME_ATTRIBUTES], 'aula');
  for (const element of roots) {
    if (element === main) continue;
    if (element.localName === 'title') {
      heading(element, 'title', 'html');
    } else if (element.localName === 'meta' && element.hasAttribute('charset')) {
      attributes(element, ['charset'], 'html');
    } else if (element.localName === 'meta' && element.getAttribute('name') === 'viewport') {
      attributes(element, ['name', 'content'], 'html');
    } else if (element.localName === 'meta' && element.getAttribute('http-equiv') === 'Content-Security-Policy') {
      attributes(element, ['http-equiv', 'content'], 'html');
    } else if (DERIVED.some(([tag, name]) => element.localName === tag && element.hasAttribute(name))) {
      // Theme style, drawn equations and presentation engine: never read or executed here, and written again on save.
      if (element.getAttributeNames().length > 1) attributes(element, [], 'html');
    } else {
      throw new LectureFormatError('unsupported-element', 'html', `Elemento fora do documento de aula: ${element.localName}.`);
    }
  }
  const [title, ...parts] = structure(main, 'aula');
  const images = parts.filter(({ localName }) => localName === 'img');
  const sources = parts.filter(({ localName }) => localName === 'p');
  const slides = parts.filter(({ localName }) => localName !== 'img' && localName !== 'p');
  const numbering = Object.fromEntries(Object.keys(LECTURE_NUMBERING).filter(key => main.hasAttribute(`data-number-${key}`))
    .map(key => [key, main.getAttribute(`data-number-${key}`)]));
  const metadata = Object.fromEntries(['author', 'license'].filter(key => main.hasAttribute(`data-${key}`))
    .map(key => [key, main.getAttribute(`data-${key}`)]));
  return validateLecture({
    version: LECTURE_VERSION, lang: main.getAttribute('lang'), title: heading(title, 'h1', 'aula'),
    slides: slides.map(readSlide), ...metadata, ...readGuides(main), ...readTheme(main),
    ...(images.length ? { images: images.map(readImage) } : {}),
    ...(Object.keys(numbering).length ? { numbering } : {}),
    ...(sources.length ? { sources: sources.map(readSource) } : {}),
  });
}
