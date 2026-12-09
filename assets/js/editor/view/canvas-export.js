import {awaitCanvasNoteMath} from './canvas-note.js?v=1.1.152';

const NS = 'http://www.w3.org/2000/svg';
const CONTENT = '.eev-wires, .eev-comps, .eev-labels, .eev-junctions, .eev-drawings-behind, .eev-drawings-front';

/** A standalone SVG of the Canvas, with the same crop for vector and raster output. */
export function canvasSvg(view, {selection = false, margin = 20} = {}) {
  const live = view.svg;
  const selected = new Set(selection ? view.getSelection() : []);
  if (selection && !selected.size) return null;
  const clone = live.cloneNode(true);
  if (selection) {
    for (const node of clone.querySelectorAll('.eev-comp, .eev-wire')) {
      const prefix = node.classList.contains('eev-wire') ? 'w:' : 'c:';
      if (!selected.has(prefix + node.getAttribute('data-id'))) node.remove();
    }
    for (const label of clone.querySelectorAll('.eev-label')) {
      const owners = (label.dataset.owners ?? label.dataset.owner ?? '').split(' ');
      if (!owners.some((id) => selected.has('c:' + id))) label.remove();
    }
    clone.querySelector('.eev-junctions')?.replaceChildren();
  }
  for (const node of clone.querySelectorAll('.eev-grid, .eev-ports, .eev-overlay, .eev-sel-box, .eev-resize-handles, title')) node.remove();
  clone.querySelectorAll('.eev-selected, .eev-hovered').forEach((node) => node.classList.remove('eev-selected', 'eev-hovered'));
  for (const key of ['tabindex', 'role', 'aria-label', 'aria-describedby', 'data-tool', 'data-drawing-tool', 'class', 'style']) clone.removeAttribute(key);
  // Measure the cleaned clone while attached. getBBox incorporates labels and transformed symbols.
  const measure = document.createElementNS(NS, 'svg');
  measure.style.position = 'fixed'; measure.style.left = '-100000px'; measure.style.width = '1000px'; measure.style.height = '1000px';
  measure.setAttribute('aria-hidden', 'true');
  const content = document.createElementNS(NS, 'g');
  for (const node of clone.querySelectorAll(CONTENT)) content.append(node.cloneNode(true));
  measure.append(content); document.body.append(measure);
  let bounds;
  try { bounds = content.getBBox(); } finally { measure.remove(); }
  if (!bounds || (!bounds.width && !bounds.height)) return null;
  const x = bounds.x - margin, y = bounds.y - margin;
  const width = bounds.width + 2 * margin, height = bounds.height + 2 * margin;
  clone.setAttribute('xmlns', NS);
  clone.setAttribute('viewBox', `${x} ${y} ${width} ${height}`);
  clone.setAttribute('width', String(Math.ceil(width * 1.5)));
  clone.setAttribute('height', String(Math.ceil(height * 1.5)));
  const style = document.createElementNS(NS, 'style');
  style.textContent = '.eev-comp,.eev-wire{color:#1b2a3a}.eev-comp g{fill:none;stroke:currentColor;stroke-width:1.5;stroke-linecap:round;stroke-linejoin:round}.eev-wire{fill:none;stroke:currentColor;stroke-width:1.6;stroke-linejoin:round;stroke-linecap:round}.eev-junction{fill:#1b2a3a}.eev-label{font:11px "Segoe UI",Arial,sans-serif;fill:#1b2a3a}.eev-note-text{font-family:"Segoe UI",Arial,sans-serif}.eev-comp .eev-meter-plus{stroke:#c62828}.eev-comp .eev-meter-sign{fill:#c62828}';
  const background = document.createElementNS(NS, 'rect');
  for (const [key, value] of Object.entries({x, y, width, height, fill: '#ffffff'})) background.setAttribute(key, String(value));
  clone.prepend(style, background);
  return '<?xml version="1.0" encoding="UTF-8"?>\n' + new XMLSerializer().serializeToString(clone);
}

async function svgPng(svg) {
  const parsed = new DOMParser().parseFromString(svg, 'image/svg+xml').documentElement;
  const width = Number(parsed.getAttribute('width')), height = Number(parsed.getAttribute('height'));
  const factor = Math.min(1, 8192 / Math.max(width, height), Math.sqrt(32_000_000 / (width * height)));
  const bitmap = document.createElement('canvas');
  bitmap.width = Math.max(1, Math.round(width * factor));
  bitmap.height = Math.max(1, Math.round(height * factor));
  {
    const image = new Image();
    image.src = 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(svg);
    await image.decode();
    bitmap.getContext('2d').drawImage(image, 0, 0, bitmap.width, bitmap.height);
    return await new Promise((resolve, reject) => bitmap.toBlob((blob) => blob ? resolve(blob) : reject(Error('PNG export failed')), 'image/png'));
  }
}

export async function exportCanvas(view, {format = 'svg', selection = false, name = 'canvas'} = {}) {
  await awaitCanvasNoteMath(view.svg);
  let svg = canvasSvg(view, {selection});
  if (!svg) return false;
  const parsed = new DOMParser().parseFromString(svg, 'image/svg+xml');
  for (const image of parsed.querySelectorAll('image')) {
    const href = image.getAttribute('href') ?? image.getAttributeNS('http://www.w3.org/1999/xlink', 'href');
    if (!href || href.startsWith('data:')) continue;
    const url = new URL(href, document.baseURI);
    if (url.origin !== location.origin) throw Error('External image is unavailable for export');
    const response = await fetch(url);
    if (!response.ok) throw Error('Image is unavailable for export');
    const data = await new Promise((resolve, reject) => {
      response.blob().then((blob) => {
        const reader = new FileReader(); reader.onload = () => resolve(reader.result); reader.onerror = () => reject(reader.error); reader.readAsDataURL(blob);
      }).catch(reject);
    });
    image.removeAttributeNS('http://www.w3.org/1999/xlink', 'href');
    image.setAttribute('href', data);
  }
  svg = new XMLSerializer().serializeToString(parsed.documentElement);
  const blob = format === 'png' ? await svgPng(svg) : new Blob([svg], {type: 'image/svg+xml;charset=utf-8'});
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url; a.download = name + '.' + format;
  document.body.append(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 2000);
  return true;
}
