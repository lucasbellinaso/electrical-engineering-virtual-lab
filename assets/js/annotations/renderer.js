import { ANNOTATION_VIEWBOX } from './core.js?v=1.1.87';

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
      const radius = Math.min(Math.abs(last.x-first.x),Math.abs(last.y-first.y))/2;
      el = svgElement('circle'); el.setAttribute('cx',Math.min(first.x,last.x)+radius); el.setAttribute('cy',Math.min(first.y,last.y)+radius); el.setAttribute('r',radius); el.setAttribute('stroke-width','3');
    } else if (item.type === 'box') {
      el = svgElement('rect'); el.setAttribute('x', Math.min(first.x,last.x)); el.setAttribute('y', Math.min(first.y,last.y)); el.setAttribute('width', Math.abs(last.x-first.x)); el.setAttribute('height', Math.abs(last.y-first.y)); el.setAttribute('rx','12'); el.setAttribute('stroke-width','3');
    } else if (item.type === 'text') {
      return textElement(item).element;
    } else {
      el = svgElement('path');
      let d = `M ${first.x} ${first.y} L ${last.x} ${last.y}`;
      if (item.type === 'arrow') { const a = Math.atan2(last.y-first.y,last.x-first.x), size = 20; d += ` M ${last.x-size*Math.cos(a-.5)} ${last.y-size*Math.sin(a-.5)} L ${last.x} ${last.y} L ${last.x-size*Math.cos(a+.5)} ${last.y-size*Math.sin(a+.5)}`; }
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
