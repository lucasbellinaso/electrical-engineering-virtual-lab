import { ANNOTATION_VIEWBOX } from './core.js?v=1.1.87';
import { annotationBounds, annotationCircle, annotationArrowHead } from './geometry.js?v=1.1.152';

// The caller supplies validated items. Text is always inserted as textContent.
export function createAnnotationRenderer(document = globalThis.document) {
  const { width, height } = ANNOTATION_VIEWBOX;
  const svgElement = name => document.createElementNS('http://www.w3.org/2000/svg', name);
  function renderItem(item) {
    const pts = item.points.map(p => ({x:p.x * width, y:p.y * height}));
    const first = pts[0], last = pts[pts.length - 1];
    let el;
    if (item.type === 'pen' || item.type === 'highlight') {
      el = svgElement('polyline'); el.setAttribute('points', pts.map(p => `${p.x},${p.y}`).join(' '));
      el.setAttribute('stroke-width', item.type === 'highlight' ? '18' : '3');
      if (item.type === 'highlight') el.setAttribute('opacity', '.35');
    } else if (item.type === 'circle') {
      el = svgElement('circle');
      for (const [name, value] of Object.entries(annotationCircle(first, last))) el.setAttribute(name, value);
      el.setAttribute('stroke-width','3');
    } else if (item.type === 'box') {
      el = svgElement('rect');
      for (const [name, value] of Object.entries(annotationBounds(first, last))) el.setAttribute(name, value);
      el.setAttribute('rx','12'); el.setAttribute('stroke-width','3');
    } else if (item.type === 'text') {
      return textElement(item).element;
    } else {
      el = svgElement('path');
      let d = `M ${first.x} ${first.y} L ${last.x} ${last.y}`;
      if (item.type === 'arrow') {
        const [a, b] = annotationArrowHead(first, last, 20);
        d += ` M ${a.x} ${a.y} L ${last.x} ${last.y} L ${b.x} ${b.y}`;
      }
      el.setAttribute('d', d); el.setAttribute('stroke-width','3');
    }
    el.setAttribute('fill','none'); el.setAttribute('stroke',item.color); el.setAttribute('stroke-linecap','round'); el.setAttribute('stroke-linejoin','round'); el.setAttribute('vector-effect','non-scaling-stroke'); return el;
  }
  function textElement(item) {
    const p = item.points[0];
    const element = svgElement('foreignObject');
    element.setAttribute('x', p.x * width); element.setAttribute('y', p.y * height);
    element.setAttribute('width', Math.max(1, (1-p.x) * width)); element.setAttribute('height', String((item.size || 24)*1.5));
    const label = document.createElementNS('http://www.w3.org/1999/xhtml', 'div');
    label.className = 'presenter-annotation-label'; label.style.color = item.color; label.style.fontSize = `${item.size || 24}px`; label.style.lineHeight = '1.25'; label.textContent = item.text;
    element.append(label); return { element, label };
  }
  return { svgElement, renderItem, textElement };
}
