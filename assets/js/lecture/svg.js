const SVG = 'http://www.w3.org/2000/svg';
const LOCAL = /^(?:#|data:image\/(?:png|jpeg|gif|webp);base64,)/i;

/**
 * Prepares an SVG file to be used as an image in a lesson. In an img the browser runs no script and loads nothing from outside.
 * These parts are removed as well, so the copy in the file is harmless if someone extracts it.
 * Returns { svg, removed } or throws when the text is not an SVG.
 */
export function cleanLectureSvg(source, window = globalThis) {
  const document = new window.DOMParser().parseFromString(source, 'image/svg+xml');
  const root = document.documentElement;
  if (document.querySelector('parsererror') || root.namespaceURI !== SVG || root.localName !== 'svg') throw new Error('SVG inválido.');
  let removed = 0;
  // The document type can declare entities. They are already expanded in the tree.
  document.doctype?.remove();
  for (const element of [root, ...root.querySelectorAll('*')]) {
    if (['script', 'iframe', 'object', 'embed', 'handler', 'listener'].includes(element.localName.toLowerCase())) {
      element.remove();
      removed++;
      continue;
    }
    for (const { name, localName, value } of [...element.attributes]) {
      const outside = (localName === 'href' || localName === 'src') && element.localName !== 'a' && !LOCAL.test(value.trim());
      const link = localName === 'href' && element.localName === 'a' && !/^(?:#|https?:)/i.test(value.trim());
      if (/^on/i.test(localName) || outside || link || /javascript:/i.test(value)) {
        element.removeAttribute(name);
        removed++;
      }
    }
  }
  // Without a size, an SVG image has no natural proportion in some browsers.
  const box = (root.getAttribute('viewBox') ?? '').trim().split(/[\s,]+/).map(Number);
  if (box.length === 4 && box[2] > 0 && box[3] > 0) {
    const fixed = name => /^\d*\.?\d+(?:px|pt|mm|cm|in|em)?$/.test(root.getAttribute(name) ?? '');
    if (!fixed('width') || !fixed('height')) {
      root.setAttribute('width', String(box[2]));
      root.setAttribute('height', String(box[3]));
    }
  }
  return { svg: new window.XMLSerializer().serializeToString(root), removed };
}
