import {readDrawingPoints, isRasterDataURL, MAX_IMAGE_DIMENSION} from '../drawing.js?v=1.1.183';
import {annotationBounds, annotationCircle, annotationArrowHead} from '../../annotations/geometry.js?v=1.1.183';

const NS = 'http://www.w3.org/2000/svg';
const element = (doc, name, attrs) => {
  const el = doc.createElementNS(NS, name);
  for (const [key, value] of Object.entries(attrs)) el.setAttribute(key, String(value));
  return el;
};

/** Draw one persistent graphic in the Canvas coordinates local to its component. */
export function renderCanvasDrawing(group, component, doc = group.ownerDocument, {ink = '#2563eb', line = 3} = {}) {   // ink, line: colour and width of a drawing that sets none
  const {kind, color, fill, opacity, strokeWidth, strokeStyle} = component.params;
  if (kind === 'image') {
    const x = Number(component.params.x) || 0, y = Number(component.params.y) || 0;
    const width = Math.min(MAX_IMAGE_DIMENSION, Math.max(1, Number(component.params.width) || 160));
    const height = Math.min(MAX_IMAGE_DIMENSION, Math.max(1, Number(component.params.height) || 120));
    if (isRasterDataURL(component.params.src)) group.append(element(doc, 'image', {
      x, y, width, height, href: component.params.src, preserveAspectRatio: 'none',
      opacity: Number.isFinite(opacity) ? opacity : 1, 'pointer-events': 'all',
    }));
    return {node: group, bbox: {x, y, w: width, h: height}, hideLabel: true};
  }
  const points = readDrawingPoints(component.params.points) ?? [{x: 0, y: 0}];
  const first = points[0], last = points.at(-1);
  let extent = [...points];
  let shape;
  const tips = [];
  const ownFill = /^#[0-9a-f]{6}$/i.test(fill) ? fill : 'none';
  const stroke = color === 'currentColor' || /^#[0-9a-f]{6}$/i.test(color) ? color : ink;
  const lineWidth = Number.isFinite(strokeWidth) ? strokeWidth : line;
  if (kind === 'box') {
    const bounds = annotationBounds(first, last);
    const radius = Math.min(component.params.cornerRadius ?? 8, bounds.width / 2, bounds.height / 2);
    shape = element(doc, 'rect', {...bounds, rx: radius, ry: radius, fill: ownFill});
  } else if (kind === 'circle') {
    const {cx, cy, r} = annotationCircle(first, last);
    shape = element(doc, 'circle', {cx, cy, r, fill: ownFill});
    extent = [{x: cx - r, y: cy - r}, {x: cx + r, y: cy + r}];
  } else if (kind === 'arrow') {
    const head = Math.min(Math.hypot(last.x - first.x, last.y - first.y) * .35, Math.max(12, 4 * lineWidth));
    shape = element(doc, 'path', {d: `M ${first.x} ${first.y} L ${last.x} ${last.y}`, fill: 'none'});
    for (const [from, tip, style, end] of [
      [last, first, component.params.arrowStart ?? 'none', 'start'],
      [first, last, component.params.arrowEnd ?? 'open', 'end'],
    ]) {
      if (style === 'none') continue;
      let marker;
      if (style === 'dot') {
        const r = Math.max(3, lineWidth * 1.5);
        marker = element(doc, 'circle', {cx: tip.x, cy: tip.y, r, fill: stroke});
        extent.push({x: tip.x - r, y: tip.y - r}, {x: tip.x + r, y: tip.y + r});
      } else {
        const [a, b] = annotationArrowHead(from, tip, head);
        extent.push(a, b);
        marker = element(doc, 'path', {d: `M ${a.x} ${a.y} L ${tip.x} ${tip.y} L ${b.x} ${b.y}${style === 'closed' ? ' Z' : ''}`, fill: style === 'closed' ? stroke : 'none'});
      }
      marker.setAttribute('data-arrow-tip', end);
      tips.push(marker);
    }
  } else if (kind === 'pen' || kind === 'highlight') {
    const trace = points.length > 1 ? points : [first, first];
    shape = element(doc, 'polyline', {points: trace.map((p) => `${p.x},${p.y}`).join(' '), fill: 'none'});
  } else {
    shape = element(doc, 'line', {x1: first.x, y1: first.y, x2: last.x, y2: last.y, fill: 'none'});
  }
  shape.setAttribute('stroke', strokeStyle === 'none' && (kind === 'box' || kind === 'circle') ? 'none' : stroke);
  shape.setAttribute('stroke-width', String(lineWidth));
  shape.setAttribute('stroke-linecap', 'round');
  shape.setAttribute('stroke-linejoin', 'round');
  shape.setAttribute('opacity', String(Number.isFinite(opacity) ? opacity : 1));
  if (strokeStyle === 'dashed') shape.setAttribute('stroke-dasharray', `${3 * lineWidth} ${2 * lineWidth}`);
  if (strokeStyle === 'dotted') shape.setAttribute('stroke-dasharray', `0 ${2 * lineWidth}`);
  group.append(shape);
  for (const tip of tips) {
    for (const [key, value] of Object.entries({stroke, 'stroke-width': lineWidth, 'stroke-linecap':'round', 'stroke-linejoin':'round', opacity: Number.isFinite(opacity) ? opacity : 1})) tip.setAttribute(key, String(value));
    group.append(tip);
  }
  const xs = extent.map((p) => p.x), ys = extent.map((p) => p.y), pad = Math.max(2, lineWidth / 2);
  return {node: group, bbox: {x: Math.min(...xs) - pad, y: Math.min(...ys) - pad,
    w: Math.max(...xs) - Math.min(...xs) + 2 * pad, h: Math.max(...ys) - Math.min(...ys) + 2 * pad}, hideLabel: true};
}
