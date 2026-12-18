// EEVL Scripts · ícones SVG das ferramentas de figura (mesmo estilo do sprite do EEVL Scripts: viewBox 24, traço 2 em currentColor).
// O sprite é montado pelo DOM (createElementNS), sem marcação em texto nem estilo inline (CSP); serve ao EEVL Scripts e à janela da figura.
// Prefixo `f-` para não colidir com os símbolos `i-` do index.html.
const NS = 'http://www.w3.org/2000/svg';

/** Símbolos: nome -> lista de [tag, atributos]. Todos em grupo com traço de 2 px, pontas e junções redondas. */
export const ICONS = Object.freeze({
  'f-grid': [['rect', { x: 4, y: 4, width: 16, height: 16, rx: 2 }], ['path', { d: 'M4 12h16M12 4v16' }]],
  'f-tip': [['path', { d: 'M6 4h12a2 2 0 0 1 2 2v7a2 2 0 0 1-2 2h-4.5L12 18.5 10.5 15H6a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2z' }], ['path', { d: 'M8 8h8M8 11h5' }]],
  'f-tip-clear': [['path', { d: 'M6 4h12a2 2 0 0 1 2 2v7a2 2 0 0 1-2 2h-4.5L12 18.5 10.5 15H6a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2z' }], ['path', { d: 'M9.5 7.5l5 5M14.5 7.5l-5 5' }]],
  'f-cursor': [['path', { d: 'M8 3v18M16 3v18' }], ['circle', { cx: 8, cy: 9, r: 2.4 }], ['circle', { cx: 16, cy: 15, r: 2.4 }]],
  'f-png': [['rect', { x: 3, y: 6, width: 18, height: 14, rx: 2 }], ['circle', { cx: 12, cy: 13, r: 3.5 }], ['path', { d: 'M8.5 6l1.3-2h4.4l1.3 2' }]],
  'f-restore': [['path', { d: 'M4 9h5V4M20 9h-5V4M4 15h5v5M20 15h-5v5' }]],
  'f-expand': [['path', { d: 'M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5' }]],
  'f-window': [['path', { d: 'M10 6H6a2 2 0 0 0-2 2v10a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2v-4M14 4h6v6M20 4l-9 9' }]],
  'f-close': [['path', { d: 'M6 6l12 12M18 6L6 18' }]],
});

const make = (tag, attrs) => {
  const e = document.createElementNS(NS, tag);
  for (const [k, v] of Object.entries(attrs)) e.setAttribute(k, String(v));
  return e;
};

/** Garante o sprite no documento (uma vez). */
export function ensureFigureSprite(doc = document) {
  if (doc.getElementById('figure-sprite')) return;
  const svg = make('svg', { id: 'figure-sprite', width: 0, height: 0, 'aria-hidden': 'true', focusable: 'false', class: 's-fig-sprite' });
  const defs = make('defs', {});
  for (const [id, shapes] of Object.entries(ICONS)) {
    const sym = make('symbol', { id, viewBox: '0 0 24 24' });
    const g = make('g', { fill: 'none', stroke: 'currentColor', 'stroke-width': 2, 'stroke-linecap': 'round', 'stroke-linejoin': 'round' });
    for (const [tag, a] of shapes) g.appendChild(make(tag, a));
    sym.appendChild(g); defs.appendChild(sym);
  }
  svg.appendChild(defs);
  doc.body.insertBefore(svg, doc.body.firstChild);
}

/** Elemento <svg><use/></svg> do ícone (decorativo: o botão leva o nome acessível). */
export function figureIcon(name) {
  const svg = make('svg', { class: 's-fig-ico', 'aria-hidden': 'true', focusable: 'false' });
  const use = make('use', { href: `#${name}` });
  svg.appendChild(use);
  return svg;
}
