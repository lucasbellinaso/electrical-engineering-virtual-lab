// Shared stroke icon set (24x24 viewBox, currentColor, stroke-width 1.6, round caps/joins).
// Presenter, annotation and circuit-editor toolbars use the same dictionary and factory.
// Paths are static literals; the SVG is built with createElementNS/setAttribute only (no innerHTML).
export const ICON_PATHS = {
  // Annotation tools (unchanged from assets/js/annotations/view.js).
  pointer: 'M6 3l13 10-6 1-3 7-4-18Z',
  pen: 'M4 20l1-5L16 4a2.1 2.1 0 0 1 3 3L8 18l-4 2Zm10-14 4 4',
  highlight: 'M7 3v7l3 6h4l3-6V3M7 10h10M10 16v4l4-2v-2',
  line: 'M4 20 20 4', arrow: 'M4 20 20 4M12 4h8v8',
  box: 'M6 5h12a3 3 0 0 1 3 3v9a3 3 0 0 1-3 3H6a3 3 0 0 1-3-3V8a3 3 0 0 1 3-3Z',
  circle: 'M21 12a9 9 0 1 1-18 0 9 9 0 0 1 18 0Z',
  text: 'M5 4h14M12 4v16',
  'list-ul': 'M9 6h11M9 12h11M9 18h11M4 6h1M4 12h1M4 18h1',
  'list-ol': 'M10 6h10M10 12h10M10 18h10M4 4h1v4M3 8h3M3 15h3l-3 4h3',
  indent: 'M11 9h9M11 14h9M4 5h16M4 19h16M4 9l4 3-4 3',
  outdent: 'M11 9h9M11 14h9M4 5h16M4 19h16M8 9l-4 3 4 3',
  group: 'M3 3h18v18H3zM6 7h5v5H6zM13 12h5v5h-5z',
  ungroup: 'M3 3h5M3 3v5M21 3h-5M21 3v5M3 21h5M3 21v-5M21 21h-5M21 21v-5M6 7h5v5H6zM13 12h5v5h-5z',
  'layer-front': 'M4 9 12 4l8 5-8 5zM4 14l8 5 8-5M12 12V2m-3 3 3-3 3 3',
  'layer-back': 'M4 9 12 4l8 5-8 5zM4 14l8 5 8-5M12 14v8m-3-3 3 3 3-3',
  'layer-forward': 'M4 16l8-4 8 4-8 4zM12 11V3m-3 3 3-3 3 3',
  'layer-backward': 'M4 8l8-4 8 4-8 4zM12 13v8m-3-3 3 3 3-3',
  bold: 'M7 3h6a4 4 0 0 1 0 8H7zM7 11h7a5 5 0 0 1 0 10H7z',
  italic: 'M11 3h8M5 21h8M15 3 9 21',
  underline: 'M6 3v8a6 6 0 0 0 12 0V3M4 21h16',
  'align-left': 'M4 5h16M4 9h10M4 13h16M4 17h10M4 21h16',
  'align-center': 'M4 5h16M7 9h10M4 13h16M7 17h10M4 21h16',
  'align-right': 'M4 5h16M10 9h10M4 13h16M10 17h10M4 21h16',
  'align-justify': 'M4 5h16M4 9h16M4 13h16M4 17h16M4 21h16',
  eraser: 'M4 12 14 2a2 2 0 0 1 3 0l5 5a2 2 0 0 1 0 3L12 20a5.7 5.7 0 0 1-8-8Zm1-1 8 8M16 3l5 5',
  undo: 'M8 7H4V3M4 7c4-5 14-3 15 3 1 6-6 10-11 7',
  link: 'M10 13a5 5 0 0 0 7.5.5l3-3a5 5 0 0 0-7-7l-2 2M14 11a5 5 0 0 0-7.5-.5l-3 3a5 5 0 0 0 7 7l2-2',
  copy: 'M10.5 8.5h8a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2h-8a2 2 0 0 1-2-2v-8a2 2 0 0 1 2-2zM15.5 8.5V5.5a2 2 0 0 0-2-2h-8a2 2 0 0 0-2 2v8a2 2 0 0 0 2 2h3',
  duplicate: 'M10.5 8.5h8a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2h-8a2 2 0 0 1-2-2v-8a2 2 0 0 1 2-2zM15.5 8.5V5.5a2 2 0 0 0-2-2h-8a2 2 0 0 0-2 2v8a2 2 0 0 0 2 2h3M14.5 11.5v6M11.5 14.5h6',
  paste: 'M8 5H6.5a2 2 0 0 0-2 2v12a2 2 0 0 0 2 2h11a2 2 0 0 0 2-2V7a2 2 0 0 0-2-2H16M9 3h6v4H9zM8.5 12h7M8.5 16h7',
  clear: 'M4 7h16M9 3h6M6 7l1 14h10l1-14M10 10v7M14 10v7',
  down: 'm6 9 6 6 6-6',
  size: 'M3 19 8 5l5 14M5 14h6M19 4v16m-3-13 3-3 3 3m-6 10 3 3 3-3',
  // Presenter mode (unchanged from assets/js/presenter/icons.js).
  presenter: 'M3 3h18M4 3v13h16V3M12 16v3m0 0-4 3m4-3 4 3M6 12l4-5 4 3 4-4',
  open: 'M3 3h18M4 3v13h16V3M12 16v3m0 0-4 3m4-3 4 3M9 9h6m-3-3v6',
  close: 'M3 3h18M4 3v13h16V3M12 16v3m0 0-4 3m4-3 4 3M9 6l6 6m0-6-6 6',
  dismiss: 'M6 6l12 12M18 6 6 18',
  // Circuit editor.
  wire: 'M7 18h5V6h5M7 18a2 2 0 1 0-4 0 2 2 0 0 0 4 0ZM21 6a2 2 0 1 0-4 0 2 2 0 0 0 4 0Z',
  redo: 'M16 7h4V3M20 7c-4-5-14-3-15 3-1 6 6 10 11 7',
  rotate: 'M20 12a8 8 0 1 1-2.3-5.7M18 2.5v4.2h-4.2',
  mirror: 'M12 3v3M12 10v4M12 18v3M9 7 4 17h5ZM15 7l5 10h-5Z',
  // Two arrows chasing each other on a complete circle (clearly different from the single-hook undo/redo arrows).
  'rotate-arrows': 'M20 12a8 8 0 1 1-16 0 8 8 0 0 1 16 0ZM10.5 1.5 13.5 4l-3 2.5M13.5 17.5 10.5 20l3 2.5',
  // Same axis-and-triangles drawing as `mirror`, turned 90 degrees (flip top-bottom).
  'rotate-45': 'M4 20 15 9M11 4h9v9M3 12a9 9 0 0 1 3-6.7',
  trash: 'M4 7h16M9 7V4.5h6V7M6.5 7l1 13h9l1-13M10 11v6M14 11v6',
  'flip-vertical': 'M3 12h3M10 12h4M18 12h3M17 9 7 4v5ZM17 15 7 20v-5Z',
  'zoom-out': 'M10.5 18a7.5 7.5 0 1 1 0-15 7.5 7.5 0 0 1 0 15ZM16 16l5 5M7.5 10.5h6',
  more: 'M5 12h.01M12 12h.01M19 12h.01',
  ruler: 'M3 14 14 3l7 7-11 11-7-7ZM7 13l2 2m1-5 2 2m1-5 2 2m1-5 2 2',
  plus: 'M12 4v16M4 12h16',
  properties: 'M4 7h9M17 7h3M13 4.5v5M17 4.5v5M4 17h3M11 17h9M7 14.5v5M11 14.5v5',
  'zoom-in': 'M10.5 18a7.5 7.5 0 1 1 0-15 7.5 7.5 0 0 1 0 15ZM16 16l5 5M7.5 10.5h6M10.5 7.5v6',
  fit: 'M4 9V4h5M15 4h5v5M20 15v5h-5M9 20H4v-5',
  example: 'M6 3h9l4 4v14H6ZM15 3v4h4M9 16h1.5l1-3 2 5 1-2H16',
  'operating-point': 'M7 4l13 8-13 8Z',
  play: 'M7 4l13 8-13 8Z',
  lock: 'M6 11h12v9H6ZM8.5 11V8a3.5 3.5 0 0 1 7 0v3',
  probe: 'M5 20l7-7M11 14l-2-2 5-5 3 3-5 5ZM15 6l3-3 3 3-3 3',
  check: 'm5 12.5 4.5 4.5L19 7',
  stop: 'M7 7h10v10H7Z',
  // Simulation types: operating point = parabola with the highlighted point; AC = Bode magnitude (flat, then roll-off) on axes; transient = clock.
  'sim-op': 'M4 20Q12 -4 20 20M12 6.2a1.8 1.8 0 1 0 0 3.6 1.8 1.8 0 0 0 0-3.6Z',
  // Tabs of the left column (Spice and FastSim): folder, components, netlist/model text, scripts (code)
  folder: 'M3 7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z',
  parts: 'M2 12h4l2-5 3 10 2-5h1.5L15 12h7',
  netlist: 'M6 3h9l4 4v14H6ZM15 3v4h4M9 12h7M9 16h7M9 8h3',
  code: 'm8 7-5 5 5 5M16 7l5 5-5 5M14 4l-4 16',
  scenarios: 'M4 6h11M4 12h7M4 18h11M17 9l4 3-4 3Z',
  model: 'M4 5h16v6H4ZM4 13h7v6H4ZM14 13h6v6h-6Z',
  'folder-plus': 'M3 7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2zM12 10.5v5M9.5 13h5',
  'file-open': 'M3 7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z',
  'save': 'M5 3h11l4 4v12a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2zM7 3v5h8V3M7 21v-7h10v7',
  'image': 'M5 4h14a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2zM3 16l5-5 5 5 3-3 5 5M9 9.5h.01',
  'sim-dc': 'M3 3v18h18M6 17c3 0 4-1 6-5s4-5 7-5',
  'sim-ac': 'M3 3v18h18M6 8h6c2 0 3 1 4 3l3 7',
  'sim-tran': 'M21 12a9 9 0 1 1-18 0 9 9 0 0 1 18 0ZM12 7v5l3.5 2',
  'pause': 'M8 5h2.6v14H8zM13.4 5H16v14h-2.6z',
  // Panel layout (collapse/expand chevrons) and search.
  'chevron-left': 'm15 6-6 6 6 6',
  'chevron-right': 'm9 6 6 6-6 6',
  'chevron-up': 'm6 15 6-6 6 6',
  'chevron-down': 'm6 9 6 6 6-6',
  // EEVL Lecture editor.
  'file-new': 'M6 3h9l4 4v14H6ZM15 3v4h4M12.5 10.5v6M9.5 13.5h6',
  sigma: 'M18 7V4H6l7 8-7 8h12v-3',
  book: 'M12 6.5C10 5 7 4.5 3.5 4.5v14c3.5 0 6.5.5 8.5 2 2-1.5 5-2 8.5-2v-14c-3.5 0-6.5.5-8.5 2ZM12 6.5v14',
  app: 'M4 4h16v16H4ZM4 8.5h16M7 6.3h.01M9.5 6.3h.01M7 16l2.5-3 2.5 2 5-4',
  shapes: 'M3 3h10v10H3ZM21 15.5a5.5 5.5 0 1 1-11 0 5.5 5.5 0 0 1 11 0Z',
  table: 'M3 5h18v14H3ZM3 10h18M9 5v14M15 5v14',
  'valign-top': 'M4 4h16M12 20V8M8 12l4-4 4 4',
  'valign-middle': 'M4 12h16M12 3v6M9 6l3 3 3-3M12 21v-6M9 18l3-3 3 3',
  'valign-bottom': 'M4 20h16M12 4v12M8 12l4 4 4-4',
  'row-above': 'M4 12h16v8H4ZM12 12v8M12 9V3M9 6h6',
  'row-below': 'M4 4h16v8H4ZM12 4v8M12 15v6M9 18h6',
  'column-left': 'M12 4h8v16h-8ZM12 12h8M9 12H3M6 9v6',
  'column-right': 'M4 4h8v16H4ZM4 12h8M15 12h6M18 9v6',
  'row-delete': 'M4 3h16v5H4ZM4 16h16v5H4ZM10 10l4 4M14 10l-4 4',
  'column-delete': 'M3 4h5v16H3ZM16 4h5v16h-5ZM10 10l4 4M14 10l-4 4',
  palette: 'M12 3a9 9 0 1 0 0 18c1.8 0 2.1-1.3 1.4-2.4-.8-1.4.1-2.9 1.7-2.9H18a3 3 0 0 0 3-3C21 7.2 17 3 12 3ZM7.5 12h.01M9.5 7.8h.01M14 7.3h.01M17.2 10.7h.01',
  grid: 'M4 4h6v6H4ZM14 4h6v6h-6ZM4 14h6v6H4ZM14 14h6v6h-6Z',
  'panel-left': 'M5 4h14a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2ZM9 4v16',
  'panel-right': 'M5 4h14a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2ZM15 4v16',
  search: 'M10.5 18a7.5 7.5 0 1 1 0-15 7.5 7.5 0 0 1 0 15ZM16 16l5 5',
};

const SVG_NS = 'http://www.w3.org/2000/svg';

/** Stroke icon as an SVG element. `size` adds width/height; `focusable` (optional) sets the focusable attribute. */
export function strokeIcon(name, {document = globalThis.document, className, size, focusable} = {}) {
  const d = ICON_PATHS[name];
  if (typeof d !== 'string') throw new RangeError(`Unknown icon: ${name}`);
  const svg = document.createElementNS(SVG_NS, 'svg'), path = document.createElementNS(SVG_NS, 'path');
  if (className) svg.classList.add(className);
  const attrs = {viewBox: '0 0 24 24', 'aria-hidden': 'true', fill: 'none', stroke: 'currentColor', 'stroke-width': '1.6', 'stroke-linecap': 'round', 'stroke-linejoin': 'round'};
  if (size !== undefined) { attrs.width = String(size); attrs.height = String(size); }
  if (focusable !== undefined) attrs.focusable = String(focusable);
  for (const [key, value] of Object.entries(attrs)) svg.setAttribute(key, value);
  path.setAttribute('d', d); svg.append(path);
  return svg;
}
