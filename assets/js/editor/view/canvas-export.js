import {awaitCanvasNoteMath} from './canvas-note.js?v=1.1.183';

const NS = 'http://www.w3.org/2000/svg';
const CONTENT = '.eev-wires, .eev-comps, .eev-labels, .eev-junctions, .eev-drawings-behind, .eev-drawings-front';

const FONTS = '"Segoe UI","Liberation Sans","DejaVu Sans",Arial,Helvetica,sans-serif';
/** Colors and text sizes of the exported Canvas. */
export const CANVAS_EXPORT_RULES = `.eev-comp,.eev-wire{color:#1b2a3a}.eev-comp g{fill:none;stroke:currentColor;stroke-width:1.5;stroke-linecap:round;stroke-linejoin:round}.eev-wire{fill:none;stroke:currentColor;stroke-width:1.6;stroke-linejoin:round;stroke-linecap:round}.eev-junction{fill:#1b2a3a}.eev-wire[data-bundle]{stroke-width:5;color:#6b5b95}.fs-line-run{color:#6b5b95}.eev-conductor-tick{stroke:#6b5b95;stroke-width:1.6;stroke-linecap:round}.eev-conductor-label{fill:#6b5b95;font:600 11px ${FONTS}}.eev-label{font:11px ${FONTS};fill:#1b2a3a}.eev-note-text{font-family:${FONTS}}.fs-tex path,.fs-tex rect,.fs-tex line{fill:currentColor;stroke:none}.eev-comp .eev-polarity{opacity:0;fill:currentColor;stroke:none}.eev-comp .eev-polarity[data-on="1"]{opacity:1}.eev-region-title,.eev-region-summary{fill:#1b2a3a;stroke:none}`;

/** A standalone SVG of the Canvas, with the same crop for vector and raster output. */
export function canvasSvg(view, {selection = false, margin = 20, area = null} = {}) {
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
    // identified-bundle marks belong to their wire (data-wire): the ones of wires left out of the selection go too
    for (const mark of clone.querySelectorAll('.eev-conductor-tick, .eev-conductor-label')) if (!selected.has('w:' + mark.getAttribute('data-wire'))) mark.remove();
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
  try { bounds = area ?? content.getBBox(); } finally { measure.remove(); }
  if (!bounds || (area ? !(area.w > 0 && area.h > 0) : (!bounds.width && !bounds.height))) return null;
  const x = bounds.x - (area ? 0 : margin), y = bounds.y - (area ? 0 : margin);
  const width = (area ? area.w : bounds.width + 2 * margin), height = (area ? area.h : bounds.height + 2 * margin);
  clone.setAttribute('xmlns', NS);
  clone.setAttribute('viewBox', `${x} ${y} ${width} ${height}`);
  clone.setAttribute('width', String(Math.ceil(width * 1.5)));
  clone.setAttribute('height', String(Math.ceil(height * 1.5)));
  const style = document.createElementNS(NS, 'style');
  style.textContent = `svg{font-family:${FONTS}}${CANVAS_EXPORT_RULES}`;
  const background = document.createElementNS(NS, 'rect');
  for (const [key, value] of Object.entries({x, y, width, height, fill: '#ffffff'})) background.setAttribute(key, String(value));
  if (area) clone.prepend(style); else clone.prepend(style, background);
  return '<?xml version="1.0" encoding="UTF-8"?>\n' + new XMLSerializer().serializeToString(clone);
}

async function svgPng(svg, pixels = null) {
  const parsed = new DOMParser().parseFromString(svg, 'image/svg+xml').documentElement;
  const width = pixels?.width ?? Number(parsed.getAttribute('width')), height = pixels?.height ?? Number(parsed.getAttribute('height'));
  if (pixels && (width > 8192 || height > 8192 || width * height > 32_000_000)) throw Error('PNG_SIZE_LIMIT');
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

/** Measure painted pixels within a clipped area, then retain the SVG's vector content. */
async function trimAreaSvg(svg, area) {
  const scale = Math.min(2, 4096 / Math.max(area.w, area.h), Math.sqrt(12_000_000 / (area.w * area.h)));
  const width = Math.max(1, Math.ceil(area.w * scale)), height = Math.max(1, Math.ceil(area.h * scale));
  const dx=area.w/width,dy=area.h/height, expanded=new DOMParser().parseFromString(svg,'image/svg+xml').documentElement;
  expanded.setAttribute('viewBox',`${area.x-dx} ${area.y-dy} ${area.w+2*dx} ${area.h+2*dy}`);
  expanded.setAttribute('width',String(width+2)); expanded.setAttribute('height',String(height+2));
  const bitmap = document.createElement('canvas'); bitmap.width = width+2; bitmap.height = height+2;
  const image = new Image(); image.src = 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(new XMLSerializer().serializeToString(expanded)); await image.decode();
  const ctx = bitmap.getContext('2d', {willReadFrequently:true}); ctx.drawImage(image, 0, 0, width+2, height+2);
  const rgba = ctx.getImageData(0, 0, width+2, height+2).data;
  const alpha=(x,y)=>rgba[(y*(width+2)+x)*4+3];
  let clipped=false;
  for(let x=1;x<=width&&!clipped;x++) clipped=!!((alpha(x,0)&&alpha(x,1))||(alpha(x,height+1)&&alpha(x,height)));
  for(let y=1;y<=height&&!clipped;y++) clipped=!!((alpha(0,y)&&alpha(1,y))||(alpha(width+1,y)&&alpha(width,y)));
  let minX=width,minY=height,maxX=-1,maxY=-1;
  for (let y=0; y<height; y++) for (let x=0; x<width; x++) if (alpha(x+1,y+1)) { minX=Math.min(minX,x); maxX=Math.max(maxX,x); minY=Math.min(minY,y); maxY=Math.max(maxY,y); }
  if (maxX<0) return null;
  const x=area.x+area.w*minX/width, y=area.y+area.h*minY/height;
  const w=area.w*(maxX+1-minX)/width, h=area.h*(maxY+1-minY)/height;
  const parsed = new DOMParser().parseFromString(svg,'image/svg+xml').documentElement;
  parsed.setAttribute('viewBox',`${x} ${y} ${w} ${h}`);
  parsed.setAttribute('width',`${w*25.4/96}mm`); parsed.setAttribute('height',`${h*25.4/96}mm`);
  return {svg:new XMLSerializer().serializeToString(parsed), widthMm:w*25.4/96, heightMm:h*25.4/96, clipped};
}

/** Add PNG pHYs so consumers can recover the intended print resolution. */
async function setPngDpi(blob, dpi) {
  const bytes = new Uint8Array(await blob.arrayBuffer()), chunk = new Uint8Array(21), data = new DataView(chunk.buffer);
  data.setUint32(0, 9); chunk.set([112,72,89,115], 4);
  const ppm = Math.round(dpi / 0.0254); data.setUint32(8, ppm); data.setUint32(12, ppm); chunk[16]=1;
  let crc=0xffffffff; for (const value of chunk.subarray(4,17)) { crc^=value; for (let i=0;i<8;i++) crc=(crc>>>1)^((crc&1)?0xedb88320:0); }
  data.setUint32(17,(crc^0xffffffff)>>>0);
  return new Blob([bytes.subarray(0,33),chunk,bytes.subarray(33)],{type:'image/png'});
}

/** The Canvas as an SVG text that needs no other file: formulas are drawn and the images are embedded. null when there is nothing to show. */
export async function selfContainedSvg(view, {selection = false, area = null} = {}) {
  await awaitCanvasNoteMath(view.svg);
  const svg = canvasSvg(view, {selection, area});
  if (!svg) return null;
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
  return new XMLSerializer().serializeToString(parsed.documentElement);
}

export async function exportCanvas(view, {format = 'svg', selection = false, name = 'canvas', area = null, dpi = 300, onClipped = () => {}} = {}) {
  let svg = await selfContainedSvg(view, {selection, area});
  if (!svg) return false;
  let dimensions = null;
  if (area) { dimensions = await trimAreaSvg(svg, area); if (!dimensions) return false; svg = dimensions.svg; }
  if (area && format === 'png' && (!Number.isFinite(dpi) || dpi < 72 || dpi > 2400)) throw Error('INVALID_DPI');
  const pixels = dimensions && format === 'png' ? {width:Math.max(1,Math.ceil(dimensions.widthMm / 25.4 * dpi)),height:Math.max(1,Math.ceil(dimensions.heightMm / 25.4 * dpi))} : null;
  const blob = format === 'png' ? (area ? await setPngDpi(await svgPng(svg,pixels),dpi) : await svgPng(svg)) : new Blob([svg], {type: 'image/svg+xml;charset=utf-8'});
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url; a.download = name + '.' + format;
  document.body.append(a); a.click(); a.remove();
  if (dimensions?.clipped) onClipped();
  setTimeout(() => URL.revokeObjectURL(url), 2000);
  document.dispatchEvent(new CustomEvent('eevl-export'));   // a citation reminder, once per visit (cite-button.js)
  return true;
}
