// SVG view + interaction layer of the generic visual editor (experimental). Domain-agnostic: the domain package plugs in
// through `symbolRenderer`, `numbers` and `paramActive`. No frameworks, no eval, no innerHTML: every node is built with
// createElementNS / createElement. Rendering is FULL and synchronous on every stack event (simple and always consistent;
// cost is linear in components+wires, fine for hundreds). Stored wires are authoritative (the model keeps them
// orthogonal with rubber-band edits); the view never re-routes at render time. See docs/API.md.
import {EditorError, canDisable, transformPoint, displayOf, positionForPivot, placementAfter, pivotOf, TILTABLE, tiltedPoint, componentPorts, endpointPosition} from '../document.js?v=1.1.183';
import {renderCanvasNote} from './canvas-note.js?v=1.1.183';
import {DRAWING_KINDS, DRAWING_TYPE, MAX_DRAWING_POINTS} from '../drawing.js?v=1.1.183';
import {snap, snapPoint, DEFAULT_VIEWBOX, ZOOM_LIMITS, fixAspect, clientToWorld, worldToClient, zoomAt, panBy, fitBox, openingBox, unionBox,
  rectFromPoints, transformBBox, placementMatrix, tiltedMatrix, relocatePinDots, matrixBBox, nearestPort, marqueeSelect, pointInRect} from './geometry.js?v=1.1.183';
import {isDrag, isDoubleClick, appendTrace, nearestOnWires, pickTarget, pickSlim, cursorFor, chooseLabelPlacement, labelSize, layoutLabelLines, layoutLabelSlots} from './interaction.js?v=1.1.183';
import {simplifyPath, locateOnPath, hopPathData} from '../wire-geometry.js?v=1.1.183';
import {keyToAction, NUDGE} from './keymap.js?v=1.1.183';
import {buildContextMenu, menuNavigate, placeMenu} from './context-menu-model.js?v=1.1.183';
import {routeOrthogonal, orthogonalizeTrace, orthogonalizeTraceWithLeads, pathBlocked, detourPath} from './wire-route.js?v=1.1.183';
import {createInspector} from './inspector.js?v=1.1.183';
import {artworkHandles, resizeArtworkParams} from './artwork-resize.js?v=1.1.183';
import {nextActiveRegion} from '../regions.js?v=1.1.183';
import {conductorMarks} from './conductor-marks.js?v=1.1.183';
import {createRegionTools, isRegion} from './region-interaction.js?v=1.1.183';
import {regionFrameHit} from '../regions.js?v=1.1.183';
import {regionMessage} from '../region-messages.js?v=1.1.183';
import {snapAnnotationAngle} from '../../annotations/geometry.js?v=1.1.183';
import {strokeIcon} from '../../ui/icons.js?v=1.1.183';
/** A disabled component is still in the drawing, much lighter than the ones in the circuit (also in an exported figure). */
const DISABLED_OPACITY = 0.25;

// Context-menu item id -> shared stroke icon name (assets/js/ui/icons.js).
const MENU_ICONS = {disable: 'stop', enable: 'check', copy: 'copy', duplicate: 'duplicate', paste: 'paste', 'delete-segment': 'clear', 'node-probe': 'pen', params: 'pen', 'artwork-group':'group', 'artwork-ungroup':'ungroup', 'artwork-back':'layer-back', 'artwork-front':'layer-front'};

const NS = 'http://www.w3.org/2000/svg';
let uid = 0;
const S = (tag, attrs = {}, ...kids) => {
  const e = document.createElementNS(NS, tag);
  for (const [k, v] of Object.entries(attrs)) if (v !== undefined && v !== null) e.setAttribute(k, String(v));
  for (const c of kids) if (c) e.append(c);
  return e;
};
const H = (tag, attrs = {}) => {
  const e = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) { if (v === undefined || v === null || v === false) continue; if (k === 'text') e.textContent = v; else e.setAttribute(k, v === true ? '' : String(v)); }
  return e;
};
// Routing obstacle: the component box inset by 2 so wires may run along its edge/leave from boundary pins.
const obstacle = (b) => (b.w > 4 && b.h > 4 ? {x: b.x + 2, y: b.y + 2, width: b.w - 4, height: b.h - 4} : {x: b.x, y: b.y, width: Math.max(b.w, 1), height: Math.max(b.h, 1)});
const TOUCH_LIFT_PX = 64;   // touch placement: the ghost is shown this far above the finger
const keyC = (id) => 'c:' + id, keyW = (id) => 'w:' + id;
const LONG_PRESS_MS = 550;
const DRAWING_TOOLS = new Set(DRAWING_KINDS);
const freehandTool = (tool) => tool === 'pen' || tool === 'highlight';

/** All the points of the path on one straight line. */
function isStraight(points) {
  if (points.length < 3) return true;
  const a = points[0], b = points[points.length - 1];
  return points.every((p) => Math.abs((b.x - a.x) * (p.y - a.y) - (b.y - a.y) * (p.x - a.x)) < 1e-6);
}

/**
 * createEditorView(container, {doc, stack, registry, symbolRenderer, i18n, grid=10, numbers, paramActive, onMessage, onSelection})
 * onWireOpen(wireId) -> true when the host handled a double click on that wire (e.g. it opened the wire's properties); otherwise nothing changes.
 * symbolRenderer(component) -> {node: SVGElement (fresh, local coords), bbox:{x,y,w,h}, valueText?, hidePorts?: unwired pins that the context leaves out (not drawn, no wire starts there), hideParams?: parameter names never written beside the symbol,
 *   labelSides?: sides tried for the label of a horizontal component, labelHit?: the label box also picks the component, before the pins around it}
 * i18n: {t(key, params?)}. Returns the view API (see docs/API.md).
 */
export function createEditorView(container, {doc, stack, registry = doc.registry, symbolRenderer, i18n, grid = 10, numbers, paramActive, onMessage, onSelection, onWireOpen, insertParams, onActiveRegion, menuExtras, wireInfo, getFolderDiodeModels, validateFolderDiode, folderModelOf, searchFolder, searchModel, showOpampBode, extraPanel, paramOrigin, helpUrl} = {}) {
  if (!container || !doc || !stack || typeof symbolRenderer !== 'function' || !i18n) throw new TypeError('createEditorView: container, doc, stack, symbolRenderer and i18n are required');
  const t = (k, p) => i18n.t(k, p);
  const id = ++uid;
  container.classList.add('eev-host');

  // ---------- DOM ----------
  const gridId = `eev-grid-${id}`;
  const svg = S('svg', {class: 'eev-svg', tabindex: 0, role: 'application', 'aria-label': t('aria.canvas'), 'aria-describedby': `eev-status-${id}`, xmlns: NS, preserveAspectRatio: 'xMidYMid meet'});
  const pattern = S('pattern', {id: gridId, patternUnits: 'userSpaceOnUse', width: grid, height: grid}, S('circle', {cx: 0, cy: 0, r: 0.8, class: 'eev-grid-dot'}));
  const gridRect = S('rect', {class: 'eev-grid', fill: `url(#${gridId})`});
  const gWires = S('g', {class: 'eev-wires'}), gComps = S('g', {class: 'eev-comps'}), gLabels = S('g', {class: 'eev-labels'});
  const gJunctions = S('g', {class: 'eev-junctions'}), gPorts = S('g', {class: 'eev-ports'}), gOverlay = S('g', {class: 'eev-overlay'});
  const gDrawBehind = S('g', {class: 'eev-drawings-behind'}), gDrawFront = S('g', {class: 'eev-drawings-front'});
  svg.append(S('title', {}, ), S('defs', {}, pattern), gridRect, gDrawBehind, gWires, gComps, gDrawFront, gLabels, gJunctions, gPorts, gOverlay);
  svg.firstChild.textContent = t('aria.canvas');
  const status = H('div', {class: 'eev-status', id: `eev-status-${id}`, role: 'status', 'aria-live': 'polite'});
  const toolHint = H('div', {class: 'eev-tool-hint', role: 'status', 'aria-live': 'polite'});
  // Action menu of the selected component(s), next to them (touch and mouse): rotate 90°, mirror, done (deselect) and delete.
  container.append(svg, status, toolHint);
  let toolHintTimer = null;
  function showToolHint(next) {
    clearTimeout(toolHintTimer);
    let key = null;
    if (next === 'line' || next === 'arrow') key = 'status.modifierAngle';
    else if (next === 'box') key = 'status.modifierSquare';
    else if (next === 'circle' || next === 'pen' || next === 'highlight' || next === 'text') key = 'status.modifierGrid';
    toolHint.textContent = key ? t(key) : '';
    if (key) toolHintTimer = setTimeout(() => { toolHint.textContent = ''; toolHintTimer = null; }, 3000);
  }
  // miniature of a type (default parameters) for pickers in the inspector: an <svg> in the symbol's own box
  // count > 1: that many copies side by side with the dashed coupling line between their core bars (a group of separate coupled components)
  const thumbnail = (type, count = 1, preset = null, overrides = null) => {
    const d = registry.getType(type), params = {...Object.fromEntries(Object.entries(d.params).map(([k, sc]) => [k, sc.default])), ...(overrides ?? {})};   // overrides: the parameters of the component being edited (the miniature is its real symbol)
    const make = () => symbolRenderer({id: '?', type, params, position: {x: 0, y: 0}, rotation: 0, mirror: false});
    if (preset === 'choke') {   // common-mode choke: two windings lying horizontally, bars facing each other, the Z between them
      const svgEl = S('svg', {viewBox: '-26 14 72 72', class: 'eev-thumb', 'aria-hidden': 'true', focusable: 'false'});
      const top = S('g', {class: 'eev-comp', transform: 'rotate(90 10 30)'}), bottom = S('g', {class: 'eev-comp', transform: 'translate(0 100) scale(1 -1) rotate(90 10 30)'});
      top.append(make().node); bottom.append(make().node); svgEl.append(top, bottom, S('line', {class: 'eev-link', x1: 26, y1: 42, x2: -6, y2: 58, 'stroke-dasharray': '3 2'}));
      return svgEl;
    }
    const out = make();
    const gap = out.bbox.w + 14, w = out.bbox.w + gap * (count - 1), pad = 4;
    const svgEl = S('svg', {viewBox: `${out.bbox.x - pad} ${out.bbox.y - pad} ${w + 2 * pad} ${out.bbox.h + 2 * pad}`, class: 'eev-thumb', 'aria-hidden': 'true', focusable: 'false'});
    for (let t = 0; t < count; t++) {
      const o = t === 0 ? out : make();
      const g = S('g', {class: 'eev-comp', transform: `translate(${gap * t} 0)`}); g.append(o.node); svgEl.append(g);
      if (t > 0 && out.barAt) svgEl.append(S('line', {class: 'eev-link', x1: out.barAt.x + gap * (t - 1), y1: out.barAt.y, x2: out.barAt.x + gap * t, y2: out.barAt.y, 'stroke-dasharray': '3 2'}));
    }
    return svgEl;
  };
  const inspector = createInspector(container, {doc, stack, registry, i18n, numbers, paramActive, thumbnail, getFolderDiodeModels, validateFolderDiode, folderModelOf, searchFolder, searchModel, showOpampBode, extraPanel, paramOrigin, helpUrl, onMessage: (m, kind) => say(m, kind), onRename: (from, to) => { renameFollow = from === null ? null : {from, to}; },
    onLabelName: (name) => { lastLabelName = name; },
    onSelect: (ids) => { setSelectionKeys([keyC(ids[0])], {silent: true}); render(); inspector.show(ids[0]); }});
  const regionTools = createRegionTools(doc, stack);
  // Região SEP ativa: a da última interação (clicar no fundo, num componente membro ou num fio); hover e biblioteca não a mudam.
  let activeRegion = null;
  function setActiveRegion(id) {
    const next = id && doc.getComponent(id) && isRegion(doc.getComponent(id)) ? id : null;
    if (next === activeRegion) return;
    activeRegion = next; render(); onActiveRegion?.(next);
  }
  function interact(event) {
    const regions = regionTools.regions();
    setActiveRegion(event.kind === 'component' && isRegion(doc.getComponent(event.componentId)) ? event.componentId : nextActiveRegion(regions, activeRegion, event));
  }
  // Prévia do arraste: a região sob o ponteiro é destacada (verde: recebe; vermelho: recusa) e o símbolo do componente já é o do contexto de destino.
  let dropPreview = null;
  const langNow = () => globalThis.document?.documentElement?.lang || 'pt-BR';
  const dropClass = (id) => !dropPreview ? '' : dropPreview.status === 'ambiguous' ? (dropPreview.candidates.includes(id) ? ' eev-drop-bad' : '') : dropPreview.to === id ? (dropPreview.status === 'refused' ? ' eev-drop-bad' : ' eev-drop-ok') : '';
  function updateDropPreview(ids, world) {
    const comps = ids.filter((id) => !isRegion(doc.getComponent(id)));
    const plan = comps.length === ids.length ? regionTools.dropPlan(comps, world) : {status: 'none', ids: []};
    const key = (p) => p ? `${p.status}|${p.to ?? ''}|${(p.candidates ?? []).join(',')}` : '';
    if (key(plan) === key(dropPreview)) return;
    dropPreview = plan.status === 'none' && !plan.ids.length ? null : plan; render();
    if (plan.status === 'refused') say(transferRefused(plan), 'error');
    else if (plan.status === 'ambiguous') say(regionMessage({code: 'drop-ambiguous'}, langNow()));
  }
  const clearDropPreview = () => { if (dropPreview) { dropPreview = null; render(); } };
  /** Interação do ponteiro: o alvo clicado (`pickAt`) decide o contexto. */
  function interactAt(hit, world) {
    if (hit?.kind === 'component') return interact({kind: 'component', componentId: hit.id});
    if (hit?.kind === 'segment' || hit?.kind === 'vertex' || hit?.kind === 'wire') {
      const w = doc.state.wires.find((x) => x.id === hit.wireId);
      return interact({kind: 'connection', endpoints: [w?.from?.componentId, w?.to?.componentId].filter(Boolean), point: world});
    }
    if (hit?.kind === 'junction' || hit?.kind === 'port') return;   // o contexto fica
    interact({kind: 'background', point: world});
  }
  let lastLabelName = null;   // sticky net-label placement repeats the last name used / typed

  // ---------- state ----------
  let vb = {...DEFAULT_VIEWBOX}, tool = 'select', insertType = null, insertPreset = null, insertKeep = false;
  let selection = new Set();           // 'c:<id>' | 'w:<id>'
  let scene = {ports: [], components: [], wires: [], junctions: []};
  let modelComponents = [], slimBodies = [], drawings = [];
  let gesture = null, menu = null, spaceHeld = false, hoverPort = null, hoverComp = null, hoverTarget = null, lastWorld = null, destroyed = false;
  let noteEdit = null, lastNoteSize = 16;
  let insertConfirm = false;   // touch (phone) insertion: the ghost waits, highlighted, until it is confirmed (rotate / nudge meanwhile)
  let pickHandler = null, ghostRot = 0, ghostMirror = false, ghostTilt = false, wiring = null, lastFinish = null, menuSeg = null, menuClient = {x: 0, y: 0}, lastClientPos = {x: 0, y: 0};
  let lastPointerType = 'mouse', renameFollow = null;   // renameFollow: the inspector is renaming {from,to}: the selection follows
  const ownArtworkDefaults = new Map();
  let artworkDefaults = ownArtworkDefaults, artworkBase = null;   // artworkBase: the look of new drawings in a special view (setArtworkBase)
  const pointers = new Map();
  const editingListeners = new Set();
  const contextProviders = new Set();
  const notifyEditing = () => { for (const listener of editingListeners) listener(); };
  let pendingEditingRefresh = false;
  const rectOf = () => { const r = svg.getBoundingClientRect(); return {left: r.left, top: r.top, width: r.width || 1, height: r.height || 1}; };
  const toWorld = (e) => clientToWorld(vb, rectOf(), e.clientX, e.clientY);
  const pxToWorld = (px) => px * vb.w / rectOf().width;

  function say(text, kind = 'info') {
    status.textContent = text ?? '';
    status.dataset.kind = kind;
    onMessage?.(text, kind);
  }
  let automatic = false;
  function applyViewBox(initial = false) {
    automatic = initial;
    const r = rectOf();
    vb = fixAspect(vb, r.width, r.height);
    svg.setAttribute('viewBox', `${vb.x} ${vb.y} ${vb.w} ${vb.h}`);
    let sp = grid; while (r.width / (vb.w / sp) < 7) sp *= 5;
    pattern.setAttribute('width', sp); pattern.setAttribute('height', sp);
    gridRect.setAttribute('x', vb.x - sp); gridRect.setAttribute('y', vb.y - sp); gridRect.setAttribute('width', vb.w + 2 * sp); gridRect.setAttribute('height', vb.h + 2 * sp);
    gridRect.setAttribute('transform', '');
    pattern.firstChild.setAttribute('r', Math.max(0.8, vb.w / r.width * 0.9));
    renderOverlay();
  }

  // ---------- scene + rendering ----------
  const isArtwork = (d) => !!(d.drawing || d.annotation || d.region);
  function render() {
    if (destroyed) return;
    const state = doc.state;
    if (activeRegion && !(doc.getComponent(activeRegion) && isRegion(doc.getComponent(activeRegion)))) { activeRegion = null; queueMicrotask(() => onActiveRegion?.(null)); }   // a região ativa foi removida
    const comps = [], ports = [], portPos = new Map();
    const owners = new Map();   // componente -> Região SEP de que é membro (símbolo contextual)
    const regionList = regionTools.regions();
    for (const r of regionList) for (const m of r.members) owners.set(m, r);
    if (dropPreview?.status === 'transfer') for (const id of dropPreview.ids) { const to = regionList.find((r) => r.id === dropPreview.to); if (to) owners.set(id, to); else owners.delete(id); }
    const wired = new Set(state.wires.flatMap((w) => [w.from, w.to]).filter((e) => e?.portId).map((e) => `${e.componentId}.${e.portId}`));
    for (const c of state.components) {
      if (isScript(c)) continue;   // initial / final script blocks live in the Scripts tab, not on the canvas
      const out = symbolRenderer(c, owners.has(c.id) ? {region: owners.get(c.id), connected: (portId) => wired.has(`${c.id}.${portId}`)} : undefined);
      const d = registry.getType(c.type);
      let bbox = transformBBox(out.bbox, c.rotation, c.mirror, c.position), tilt = null;
      if (c.tilt === true && TILTABLE.has(d.type)) {   // 45°: the body is drawn tilted about the pivot; the pins are on the grid, leads are stretched to them
        const pv = transformPoint(pivotOf(d), c.rotation, c.mirror, c.position);
        tilt = tiltedMatrix(placementMatrix(c.rotation, c.mirror, c.position), pv);
        bbox = matrixBBox(out.bbox, tilt.m);
        for (const p of doc.ports(c.id)) { const x0 = Math.min(bbox.x, p.position.x), y0 = Math.min(bbox.y, p.position.y), x1 = Math.max(bbox.x + bbox.w, p.position.x), y1 = Math.max(bbox.y + bbox.h, p.position.y); bbox = {x: x0, y: y0, w: x1 - x0, h: y1 - y0}; }
      }
      comps.push({c, d, out, bbox, tilt});
      for (const p of doc.ports(c.id)) { if (!out.hidePorts?.includes(p.id)) ports.push({componentId: c.id, portId: p.id, x: p.position.x, y: p.position.y, dir: p.dir, ...(p.hidden ? {hidden: true} : {})}); portPos.set(c.id + '.' + p.id, p.position); }
    }
    const wires = [];
    for (const w of state.wires) { const pts = doc.wirePoints(w.id); if (pts) wires.push({id: w.id, points: pts, from: w.from, to: w.to}); }
    const junctions = state.junctions.map((j) => ({id: j.id, x: j.position.x, y: j.position.y}));
    scene = {ports, components: comps.map(({c, bbox}) => ({id: c.id, bbox})), wires, junctions, portPos};
    slimBodies = comps.filter(({out}) => out.labelHit).map(({c, bbox: b}) => { const across = b.h > b.w; return {hit: c.id, x: b.x + (across ? 0 : b.w / 4), y: b.y + (across ? b.h / 4 : 0), w: across ? b.w : b.w / 2, h: across ? b.h / 2 : b.h}; });   // the middle half: the ends stay for the pins
    modelComponents = comps.filter(({d}) => !isArtwork(d)).map(({c, bbox}) => ({id: c.id, bbox}));
    drawings = [];

    gComps.replaceChildren(); gLabels.replaceChildren(); gWires.replaceChildren(); gJunctions.replaceChildren(); gPorts.replaceChildren();
    gDrawBehind.replaceChildren(); gDrawFront.replaceChildren();
    const obstacles = {
      segments: wires.flatMap((w) => w.points.slice(1).map((p, i) => [w.points[i], p])),
      points: ports.map((p) => ({x: p.x, y: p.y, r: 5})), rects: []
    };
    for (const {c, d, out, bbox, tilt} of comps) {
      const sel = selection.has(keyC(c.id));
      const g = S('g', {class: 'eev-comp' + (sel ? ' eev-selected' : '') + (c.id === activeRegion ? ' eev-active' : '') + dropClass(c.id) + (hoverComp === c.id ? ' eev-hovered' : '') + (c.disabled === true ? ' eev-disabled' : ''), ...(c.disabled === true ? {opacity: DISABLED_OPACITY} : {}), 'data-id': c.id, 'data-type': c.type, role: 'img',
        'aria-label': t('aria.component', {id: c.id, type: d.label, value: out.valueText ?? ''}) + (c.disabled === true ? `, ${t('aria.disabled')}` : ''),
        transform: `matrix(${(tilt ? tilt.m : placementMatrix(c.rotation, c.mirror, c.position)).join(' ')})`});
      if (tilt) g.append(...tiltedParts(d, c, out.node, tilt, c.id)); else g.append(out.node);
      const artwork = isArtwork(d), behind = artwork && (c.params.behind || d.region === true);   // a Região SEP fica sempre atrás dos componentes
      const outline = sel ? S('rect', {class: 'eev-sel-box', rx: 3}) : null;
      if (artwork) drawings.push({c, d, out, bbox, behind, outline});
      (artwork ? behind ? gDrawBehind : gDrawFront : gComps).append(g);
      if (outline) {
        updateSelectionOutline(outline, bbox);
        (artwork ? gDrawFront : gComps).append(outline);
      }
    }
    // partner links (coupled inductors): a dashed line between the core bars of two components, with the coupling on it. Drawn once per pair, under the symbols' labels.
    {
      const byId = new Map(comps.map((x) => [x.c.id.toLowerCase(), x])), done = new Set();
      for (const {c, out} of comps) {
        const link = registry.getType(c.type).link, partners = link ? String(c.params[link.param] ?? '').split(/[\s,;]+/).filter(Boolean) : [];
        if (!partners.length || !out.barAt || c.params.showLink === false) continue;
        for (const [pi, partner] of partners.entries()) {
        if (pi > 0 && c.params.showFar === false) continue;   // the arcs to the other partners can be hidden apart from the first link
        const o = byId.get(partner.toLowerCase());
        if (!o || o.c === c || o.c.type !== c.type || !o.out.barAt) continue;
        const key = [c.id, o.c.id].sort().join('\u0000');
        if (done.has(key)) continue;
        done.add(key);
        const at = (x) => { const m = placementMatrix(x.c.rotation, x.c.mirror, x.c.position); return {x: m[0] * x.out.barAt.x + m[2] * x.out.barAt.y + m[4], y: m[1] * x.out.barAt.x + m[3] * x.out.barAt.y + m[5]}; };
        const p = at({c, out}), q = at(o);
        // the first partner of a component is linked by a straight line; the next ones by arcs that rise higher each time, so links between aligned windings never run over each other
        const len = Math.hypot(q.x - p.x, q.y - p.y) || 1, rise = 18 * pi;
        let nx = (q.y - p.y) / len, ny = -(q.x - p.x) / len;
        if (ny > 0 || (ny === 0 && nx > 0)) { nx = -nx; ny = -ny; }
        const mx = (p.x + q.x) / 2 + nx * rise, my = (p.y + q.y) / 2 + ny * rise;   // apex of the arc
        obstacles.segments.push([p, q]);   // labels of the symbols keep away from the link
        if (c.params.linkStyle === 'z' && pi === 0) {   // common-mode choke: a Z between the core bars, upright on the sheet (top stroke on one bar, bottom stroke on the other)
          gComps.append(S('path', {class: 'eev-link eev-link-z', d: `M${p.x - 16} ${p.y}H${p.x + 16}L${q.x - 16} ${q.y}H${q.x + 16}`}));
          if (link.label) { const t = S('text', {class: 'eev-label eev-link-label', x: Math.max(p.x, q.x) + 22, y: (p.y + q.y) / 2 + 4, 'text-anchor': 'start', 'data-slot': 'link', 'data-owners': `${c.id} ${o.c.id}`}); t.textContent = `${link.label}=${paramText(c.params[link.label])}`; gLabels.append(t); }
          continue;
        }
        gComps.append(S('path', {class: 'eev-link', d: pi ? `M${p.x} ${p.y}Q${2 * mx - (p.x + q.x) / 2} ${2 * my - (p.y + q.y) / 2} ${q.x} ${q.y}` : `M${p.x} ${p.y}L${q.x} ${q.y}`, 'stroke-dasharray': '4 3'}));
        if (link.label && pi === 0) {   // one coefficient per component: its first link carries it
          const t = S('text', {class: 'eev-label eev-link-label', x: mx, y: my - 8, 'text-anchor': 'middle', 'data-slot': 'link', 'data-owners': `${c.id} ${o.c.id}`});
          t.textContent = `${link.label}=${paramText(c.params[link.label])}`;
          gLabels.append(t);
        }
        }
      }
    }
    // labels: pick the side with the fewest overlaps with wires, pins, other bodies and earlier labels
    for (const {c, d, out, bbox} of comps) {
      if (isArtwork(d)) continue;
      // name / value text follow the component's display flags; renderers can opt out entirely (net label flags draw their own name)
      const disp = displayOf(c);
      if (out.labelSlots && disp.pos === 'auto') {   // placed by slot: each winding's information beside it, coupling above the bars, name below
        for (const sl of layoutLabelSlots(out.labelSlots(disp, paramText), placementMatrix(c.rotation, c.mirror, c.position))) {
          obstacles.rects.push({...sl.box, label: true});
          for (const ln of sl.lines) {
            const lab = S('text', {class: 'eev-label', x: ln.x, y: ln.y, 'text-anchor': sl.anchor, 'data-side': sl.side, 'data-slot': sl.key, 'data-owner': c.id});
            lab.textContent = ln.text;
            gLabels.append(lab);
          }
        }
        continue;
      }
      const shownParams = Object.keys(disp.params).filter((k) => disp.params[k] && k in c.params && !out.hideParams?.includes(k)).map((k) => `${k}=${paramText(c.params[k])}`);
      const displayText = out.internalDisplayText ? '' : disp.text;
      const items = out.labelText !== undefined ? [displayText || out.labelText, ...shownParams] : out.hideLabel ? shownParams : [disp.name && !d.nameHidden?.(c.params) ? c.id : '', disp.value ? (displayText || (out.internalDisplayText ? '' : out.valueText)) : '', ...shownParams];
      const {lines, size, lineHeight} = layoutLabelLines(items, bbox, {grid});
      if (!lines.length) continue;
      const others = modelComponents.filter((o) => o.id !== c.id).map(({bbox}) => bbox);
      // a 45° component: its text goes on the two diagonal sides of the body (upper-right / lower-left for a "\" body, upper-left / lower-right for a "/" body)
      const slanted = c.tilt === true && TILTABLE.has(d.type), pp = slanted ? doc.ports(c.id).map((q) => q.position) : [], backslash = pp.length >= 2 && (pp[1].x - pp[0].x) * (pp[1].y - pp[0].y) > 0;   // the pins tell the slope
      const sides = disp.pos !== 'auto' ? [disp.pos] : slanted ? (backslash ? ['ur', 'll', 'lr', 'ul'] : ['ul', 'lr', 'ur', 'll']) : bbox.h > bbox.w ? ['right', 'left', 'bottom', 'top'] : out.labelSides ?? ['bottom', 'top', 'right', 'left'];
      const pick = chooseLabelPlacement(bbox, size, {...obstacles, rects: [...others, ...obstacles.rects]}, {sides, ...(slanted ? {center: transformPoint(pivotOf(d), c.rotation, c.mirror, c.position)} : {})});
      obstacles.rects.push({...pick.box, label: true, ...(out.labelHit ? {hit: c.id} : {})});
      // right: left-aligned block, left: right-aligned block, top/bottom: centred lines
      const anchor = pick.side === 'right' || pick.side === 'ur' || pick.side === 'lr' ? 'start' : pick.side === 'left' || pick.side === 'ul' || pick.side === 'll' ? 'end' : 'middle';
      const x = anchor === 'start' ? pick.box.x : anchor === 'end' ? pick.box.x + pick.box.w : pick.box.x + pick.box.w / 2;
      lines.forEach((line, i) => {
        if (disp.text && line.includes('$')) {   // free text with LaTeX between dollar signs: drawn like the canvas notes (vector formulas), re-rendered when they finish loading
          const g = S('g', {class: 'eev-label eev-label-math', 'data-side': pick.side, 'data-owner': c.id, 'data-label-math': ''});
          const note = renderCanvasNote(g, {params: {text: line, size: 11}, mirror: false});
          const left = anchor === 'start' ? x : anchor === 'end' ? x - note.bbox.w : x - note.bbox.w / 2;
          g.setAttribute('transform', `translate(${left} ${pick.box.y + i * lineHeight})`);
          g.style.color = 'var(--ink)';
          gLabels.append(g);
          return;
        }
        const lab = S('text', {class: 'eev-label', x, y: pick.box.y + (i + 1) * lineHeight - 3, 'text-anchor': anchor, 'data-side': pick.side, 'data-owner': c.id});
        lab.textContent = line;
        gLabels.append(lab);
      });
    }
    const off = new Set(comps.filter(({c}) => c.disabled === true).map(({c}) => c.id));
    if (off.size) for (const l of gLabels.children) if (off.has(l.dataset.owner)) l.setAttribute('opacity', DISABLED_OPACITY);
    scene.labels = obstacles.rects.filter((r) => r.label);
    const netOfWire = new Map();
    for (const n of doc.nets()) for (const id of n.wires) netOfWire.set(id, n.id);
    for (const w of wires) {
      const info = wireInfo?.(w.id) ?? {}, isShaft = info['data-dom'] === 'mechanical';
      const others = isShaft ? [] : wires.filter((o) => o !== w), diff = (o) => netOfWire.get(o.id) !== netOfWire.get(w.id);
      const d = hopPathData(w.points, others.map((o) => o.points), 5, others.filter(diff).map((o) => o.points));
      gWires.append(S('path', {class: 'eev-wire' + (selection.has(keyW(w.id)) ? ' eev-selected' : ''), 'data-id': w.id, ...info, ...(isShaft && !isStraight(w.points) ? {'data-bent': '1'} : {}), d,
        fill: 'none', role: 'img', 'aria-label': t('aria.wire', {id: w.id})}));
      const marks = info['data-conductors'] ? conductorMarks(w.points, info['data-conductors']) : null;   // identified bundle: one oblique tick per conductor and the set label (U2b)
      if (marks) {
        for (const k of marks.ticks) gWires.append(S('line', {class: 'eev-conductor-tick', 'data-wire': w.id, x1: k.x1, y1: k.y1, x2: k.x2, y2: k.y2}));
        const lab = S('text', {class: 'eev-conductor-label', 'data-wire': w.id, x: marks.label.x, y: marks.label.y, 'text-anchor': marks.label.anchor});
        lab.textContent = marks.label.text;
        gWires.append(lab);
      }
      if (isShaft) gWires.append(S('path', {class: 'eev-shaft-core', d, fill: 'none'}));   // a rotational wire is drawn as a shaft: a dark core inside a thick gray line
    }
    for (const d of doc.connectionDots()) gJunctions.append(S('circle', {class: 'eev-junction', cx: d.x, cy: d.y, r: 3.5, 'data-kind': d.kind, 'data-id': d.id}));
    // pins: only unconnected ones, plus every pin in wire mode and the pins under the pointer
    const connected = doc.connectedPorts(), showAll = tool === 'wire' || !!wiring;
    // pin marks drawn by the symbols (data-pin) disappear once the pin is connected: a connected pin shows no ball
    for (const m of gComps.querySelectorAll('[data-pin]')) { const owner = m.closest('[data-id]'); if (owner && connected.has(owner.getAttribute('data-id') + '.' + m.getAttribute('data-pin'))) m.setAttribute('visibility', 'hidden'); }
    for (const p of ports) {
      const key = p.componentId + '.' + p.portId, isConn = connected.has(key);
      const isHover = hoverPort && hoverPort.componentId === p.componentId && hoverPort.portId === p.portId;
      if (p.hidden && !isHover) continue;   // a hidden pin (the bar's) shows only while it is the target of a wire
      if (isConn && !isHover) continue;   // a connected pin shows no ball (black dots mark >= 3 connections, see connectionDots); only the pin under the pointer is highlighted
      gPorts.append(S('circle', {class: 'eev-port' + (isConn ? ' eev-wired' : '') + (isHover ? ' eev-hover' : '') + (showAll ? ' eev-armed' : ''),
        cx: p.x, cy: p.y, r: isHover ? 5 : showAll ? 4 : 3, 'data-port': key}));
    }
    renderOverlay();
    svg.dataset.tool = tool;
    svg.toggleAttribute('data-drawing-tool', DRAWING_TOOLS.has(tool));
  }

  function updateSelectionOutline(outline, {x, y, w, h}) {
    for (const [name, value] of Object.entries({x: x - 4, y: y - 4, width: w + 8, height: h + 8})) outline.setAttribute(name, value);
  }
  function updateNoteBounds(event) {
    if (event.target.closest?.('[data-label-math]')) { render(); return; }   // a label formula finished loading: its size changed
    const id = event.target.closest('[data-id]')?.getAttribute('data-id');
    const note = drawings.find(({c, d}) => c.id === id && d.annotation);
    if (!note) return;
    const {c, outline, bbox} = note;
    Object.assign(bbox, transformBBox(event.detail, c.rotation, c.mirror, c.position));
    if (outline) updateSelectionOutline(outline, bbox);
  }

  // ---------- wiring (click-click and press-and-drag trace) ----------
  const specPos = (s) => ({x: s.x, y: s.y});
  const endpointOf = (s) => s.kind === 'port' ? {componentId: s.componentId, portId: s.portId} : s.kind === 'wire' ? {wireId: s.wireId, point: {x: s.x, y: s.y}} : {point: {x: s.x, y: s.y}};
  const specLabel = (s) => s.kind === 'port' ? `${s.componentId}.${s.portId}` : s.kind === 'wire' ? s.wireId : `(${s.x}, ${s.y})`;
  const freeSpec = (world) => { const p = snapPoint(world, grid); return {kind: 'free', x: p.x, y: p.y}; };
  function targetAt(world, touch, exclude = null) {
    const tp = nearestPort(scene, world, tolPort(touch) * 1.2, exclude);
    if (tp) return {kind: 'port', componentId: tp.componentId, portId: tp.portId, x: tp.x, y: tp.y};
    const nw = nearestOnWires(scene.wires, world, pxToWorld(touch ? 10 : 6), grid);
    if (nw) return {kind: 'wire', wireId: nw.wireId, segment: nw.segment, x: nw.point.x, y: nw.point.y};
    return null;
  }
  const insideBody = (world) => modelComponents.some((c) => world.x > c.bbox.x + 3 && world.x < c.bbox.x + c.bbox.w - 3 && world.y > c.bbox.y + 3 && world.y < c.bbox.y + c.bbox.h - 3);
  function routeObstacles(...specs) {
    const own = new Set(specs.filter((s) => s?.kind === 'port').map((s) => s.componentId + '.' + s.portId));
    const rects = modelComponents.map(({bbox}) => obstacle(bbox));
    for (const p of scene.ports) if (!own.has(p.componentId + '.' + p.portId)) rects.push({x: p.x - 1, y: p.y - 1, width: 2, height: 2});
    return rects;
  }
  const dirOf = (a, b) => (a.y === b.y ? 'h' : 'v');
  /** A wire dragged over a component body goes around it and returns to its route (called when the drag ends). */
  function detourWire(wireId) {
    const w = scene.wires.find((x) => x.id === wireId);
    if (!w) return;
    // Pins of other components, and the free pins of the attached ones, are obstacles too: a wire must not run through a pin (it would connect to it).
    const own = new Set([w.from, w.to].filter((e) => e?.componentId !== undefined).map((e) => e.componentId + '.' + e.portId));
    const pins = scene.ports.filter((p) => !own.has(p.componentId + '.' + p.portId)).map((p) => ({x: p.x - 1, y: p.y - 1, width: 2, height: 2}));
    const pts = detourPath(w.points, [...modelComponents.map(({bbox}) => obstacle(bbox)), ...pins], {grid});
    if (pts) attempt(() => stack.setWireVertices(wireId, pts.slice(1, -1)));
  }
  /**
   * Wires attached to the pins of components that were just moved (drag, nudge, arrow keys) are re-routed around the bodies: a component slid along its
   * own wire past a corner would otherwise leave the wire running straight through it.
   */
  function detourAttached(ids) {
    const set = new Set(ids), wires = scene.wires.filter((w) => [w.from, w.to].some((e) => e?.componentId !== undefined && set.has(e.componentId)));
    for (const w of wires) detourWire(w.id);
  }
  // Every symbol already has a minimum-length pin stub, so wires are free to leave and enter a pin in any direction (no lead-axis constraint).
  // ...except at the hidden pins of a busbar (no stub of their own): the wire leaves them along their side and runs straight for BAR_LEAD before turning, so no stretch of it lies beside the bar
  const BAR_LEAD = 20;
  const hiddenPin = (s) => (s?.kind === 'port' ? scene.ports.find((q) => q.componentId === s.componentId && q.portId === s.portId && q.hidden) ?? null : null);
  const portDir = (s) => hiddenPin(s)?.dir ?? null;
  const leadOf = (w) => (hiddenPin(w.start) || hiddenPin(w.target) ? BAR_LEAD : grid);
  function routePath(w, end) {
    const base = [w.startPos, ...w.fixed], from = base[base.length - 1];
    let preferFirst = 'h';
    if (base.length > 1) preferFirst = dirOf(base[base.length - 2], from) === 'h' ? 'v' : 'h';
    else if (w.start.kind === 'wire') { const pts = scene.wires.find((x) => x.id === w.start.wireId)?.points; if (pts) preferFirst = dirOf(pts[w.start.segment], pts[w.start.segment + 1]) === 'h' ? 'v' : 'h'; }
    // Leave the first pin along its lead axis (only for the first leg) and enter the target pin along its own.
    const r = routeOrthogonal(from, end, {obstacles: routeObstacles(w.start, w.target), preferFirst, existingWires: scene.wires.map((x) => x.points), grid, lead: leadOf(w),
      startDir: base.length === 1 ? portDir(w.start) : null, endDir: portDir(w.target)});
    return simplifyPath([...base, ...r.points.slice(1)]);
  }
  function tracePath(w, end) {
    const tr = orthogonalizeTraceWithLeads(w.trace, {grid, start: w.startPos, end, lead: leadOf(w), startDir: portDir(w.start), endDir: portDir(w.target)}) ?? orthogonalizeTrace(w.trace, {grid, start: w.startPos, end});
    const obs = routeObstacles(w.start, w.target);
    if (!pathBlocked(tr, obs)) return tr;
    return simplifyPath([...[w.startPos], ...routeOrthogonal(w.startPos, end, {obstacles: obs, existingWires: scene.wires.map((x) => x.points), grid, lead: leadOf(w), startDir: portDir(w.start), endDir: portDir(w.target)}).points.slice(1)]);
  }
  const wiringPath = (w, end) => (w.tracing ? tracePath(w, end) : routePath(w, end));
  function startWiring(spec, {fromSelect = false, tracing = false, time = 0, client = null} = {}) {
    wiring = {start: spec, startPos: specPos(spec), fixed: [], history: [], cursor: specPos(spec), target: null, tracing, trace: tracing ? [specPos(spec)] : [], fromSelect, lastClick: client ? {t: time, ...client} : null};
    say(t('status.wireContinue'));
    render();
  }
  function cancelWiring(msg = true) { if (!wiring) return; wiring = null; if (msg) say(t('status.cancelled')); render(); }
  function updateWiringCursor(world, touch) {
    wiring.cursor = world;
    wiring.target = targetAt(world, touch, wiring.start.kind === 'port' ? wiring.start : null);
    renderOverlay();
  }
  function wiringEnd() { return wiring.target ?? freeSpec(wiring.cursor); }
  /** Result of the pre-check of the wire being drawn onto its target: {ok} or {ok:false, code, reason}. */
  function wiringCheck() {
    const tg = wiring.target;
    if (tg?.kind === 'port' && wiring.start.kind === 'port') return doc.checkConnection(endpointOf(wiring.start), endpointOf(tg));
    return {ok: true};
  }
  const wiringOk = () => wiringCheck().ok;
  /** addWire; wire-interior ends are resolved to junctions inside one transaction (one undo entry). */
  // A free end that lands on another wire (or junction) is joined there too (joinFreeEnds), so a wire that looks connected is connected.
  function addWireSpecs(a, b, vertices) {
    return stack.transaction(t('undo.wire'), (s) => {
      const resolve = (e) => {
        if (e.wireId === undefined) return e;
        const w = [e.wireId, ...s.state.wires.map((x) => x.id)].find((id) => s.state.wires.some((x) => x.id === id) && locateOnPath(doc.wirePoints(id), e.point));
        if (!w) return e;
        const jid = s.splitWire(w, e.point);
        return jid ? {junctionId: jid} : {wireId: w, point: e.point};
      };
      const from = resolve(a), to = resolve(b);
      const wid = s.addWire({from, to, vertices});
      s.joinFreeEnds([wid]);
      return wid;
    });
  }
  /** True when a wire end is on a rotational mechanical pin or wire (a shaft: it cannot bend; a gearbox turns the direction). */
  function isShaftEnd(spec) {
    if (spec.kind === 'port') return doc.ports(spec.componentId).find((p) => p.id === spec.portId)?.domain === 'mechanical';
    if (spec.wireId !== undefined) return wireInfo?.(spec.wireId)?.['data-dom'] === 'mechanical';
    return false;
  }
  function finishWiring(endSpec) {
    const w = wiring;
    const end = specPos(endSpec);
    w.target = endSpec.kind === 'free' ? null : endSpec;
    const path = wiringPath(w, end);
    if (path.every((p) => p.x === path[0].x && p.y === path[0].y)) { wiring = null; render(); return; }
    const a = endpointOf(w.start), b = endpointOf(endSpec);
    if (isShaftEnd(w.start) || isShaftEnd(endSpec)) {
      if (!isStraight(path)) { say(t('status.shaftBend'), 'error'); if (w.fromSelect || w.tracing) wiring = null; render(); return; }
    }
    if (endSpec.kind === 'port' && w.start.kind === 'port') {
      const r = doc.checkConnection(a, b);
      if (!r.ok) { say(refusal(r.code, r.reason), 'error'); if (w.fromSelect || w.tracing) wiring = null; render(); return; }
    }
    const wid = attempt(() => addWireSpecs(a, b, path.slice(1, -1)));
    lastFinish = {t: performance.now(), x: lastClientPos.x, y: lastClientPos.y};
    if (wid !== undefined) { wiring = null; say(t('status.wired', {from: specLabel(w.start), to: specLabel(endSpec)})); }
    else if (w.fromSelect || w.tracing) wiring = null;
    render();
  }
  function wiringClick(world, e, touch) {
    const tg = targetAt(world, touch, wiring.start.kind === 'port' ? wiring.start : null);
    if (tg) { wiring.target = tg; finishWiring(tg); return; }
    if (insideBody(world)) return;
    const now = {t: e.timeStamp, x: e.clientX, y: e.clientY};
    const p = freeSpec(world);
    if (isDoubleClick(wiring.lastClick, now)) { wiring.cursor = world; finishWiring(p); return; }
    wiring.history.push(wiring.fixed);
    wiring.target = null;
    wiring.fixed = wiringPath(wiring, specPos(p)).slice(1);
    wiring.lastClick = now;
    wiring.cursor = world;
    renderOverlay();
  }
  function wiringBackspace() {
    if (!wiring.history.length) { cancelWiring(); return; }
    wiring.fixed = wiring.history.pop();
    renderOverlay();
  }

  // ---------- overlay (marquee, wire preview, insert ghost) ----------
  function renderOverlay() {
    gOverlay.replaceChildren();
    if (tool === 'select' && selection.size === 1) {
      const item = drawings.find(({c}) => selection.has(keyC(c.id)));
      if (item) for (const h of artworkHandles(item.c, item.out.bbox)) {
        const point = transformPoint(h, item.c.rotation, item.c.mirror, item.c.position), r = pxToWorld(5);
        gOverlay.append(S('rect', {class: 'eev-artwork-handle', 'data-artwork-id': item.c.id, 'data-handle': h.handle,
          x: point.x-r, y: point.y-r, width: 2*r, height: 2*r, fill: 'var(--surface, white)', stroke: 'var(--accent, #2563eb)',
          'stroke-width': pxToWorld(1.5)}));
      }
    }
    if (gesture?.type === 'drawing' && gesture.points.length > 1) {
      const preview = drawingComponent(gesture);
      const {node} = symbolRenderer(preview);
      const {x, y} = preview.position;
      gOverlay.append(S('g', {class: 'eev-drawing-preview', transform: `translate(${x} ${y})`, opacity: 0.75}, node));
    }
    if (gesture?.type === 'marquee' && gesture.started) {
      const r = rectFromPoints(gesture.start, gesture.current);
      gOverlay.append(S('rect', {class: 'eev-marquee', x: r.x, y: r.y, width: r.w, height: r.h}));
    }
    if (wiring) {
      const end = wiringEnd(), pts = wiringPath(wiring, specPos(end));
      gOverlay.append(S('polyline', {class: 'eev-wire-preview' + (wiring.target ? (wiringOk() ? ' eev-ok' : ' eev-bad') : ''), points: pts.map((p) => `${p.x},${p.y}`).join(' '), fill: 'none'}));
      gOverlay.append(S('circle', {class: 'eev-wire-start', cx: wiring.startPos.x, cy: wiring.startPos.y, r: 3.5}));
      if (wiring.target) gOverlay.append(S('circle', {class: 'eev-snap', cx: end.x, cy: end.y, r: end.kind === 'port' ? 6 : 4.5}));
      const chk = wiring.target ? wiringCheck() : {ok: true};
      if (!chk.ok) {   // refused connection: red X on the target with the reason (tooltip and status line); releasing there creates no wire
        const g = S('g', {class: 'eev-refused', transform: `translate(${end.x} ${end.y})`}), tt = S('title', {});
        tt.textContent = refusal(chk.code, chk.reason);
        g.append(tt, S('circle', {r: 9, class: 'eev-refused-bg'}), S('path', {d: 'M-5 -5L5 5M5 -5L-5 5', class: 'eev-refused-x'}));
        gOverlay.append(g);
        say(refusal(chk.code, chk.reason), 'error');
      }
    } else if (tool === 'wire' && hoverTarget) {
      gOverlay.append(S('circle', {class: 'eev-snap', cx: hoverTarget.x, cy: hoverTarget.y, r: hoverTarget.kind === 'port' ? 6 : 4.5, 'data-kind': hoverTarget.kind}));
    }
    if (tool === 'insert' && insertType) {
      const w = lastWorld ?? {x: vb.x + vb.w / 2, y: vb.y + vb.h / 2};
      try {
        const plan = ghostPlan(w), pos = plan.pos, gcomp = ghostComponent(plan), out = symbolRenderer({...gcomp, position: {x: 0, y: 0}});
        const gd = registry.getType(gcomp.type);
        const gtilt = ghostTilt ? tiltedMatrix(placementMatrix(ghostRot, ghostMirror, pos), transformPoint(pivotOf(gd), ghostRot, ghostMirror, pos)) : null;
        const kids = gtilt ? tiltedParts(gd, gcomp, out.node, gtilt, '__ghost') : [out.node];   // tilted ghost: the leads already end on the grid pins
        if (insertConfirm) kids.unshift(S('rect', {class: 'eev-ghost-box', x: out.bbox.x - 6, y: out.bbox.y - 6, width: out.bbox.w + 12, height: out.bbox.h + 12, rx: 6}));
        gOverlay.append(S('g', {class: 'eev-ghost' + (insertConfirm ? ' eev-ghost-hot' : ''), 'data-rotation': ghostRot, 'data-mirror': ghostMirror, ...(ghostTilt ? {'data-tilt': 'true'} : {}), transform: `matrix(${(ghostTilt ? tiltedMatrix(placementMatrix(ghostRot, ghostMirror, pos), transformPoint(pivotOf(gd), ghostRot, ghostMirror, pos)).m : placementMatrix(ghostRot, ghostMirror, pos)).join(' ')})`}, ...kids));
      } catch { /* renderer refused the ghost: no preview */ }
    }
  }
  /**
   * The drawn parts of a TILTED two-terminal symbol: the symbol itself (its lead cut at a pin that lands inside it) and the leads stretched from its
   * terminals to the pins on the grid. Shared by the placed component and the ghost, so the ghost already shows the final length of every lead.
   */
  function tiltedParts(d, c, node, tilt, key) {
    const pv = pivotOf(d), paths = [], pinTo = new Map();
    let lo = -Infinity, hi = Infinity;
    for (const p of componentPorts(registry, c)) {
      const local = p.offset, to = tilt.inverse(tiltedPoint(d, c, p.offset)), left = local.x < pv.x;
      pinTo.set(p.id, to);
      if (left ? to.x > local.x + 0.05 : to.x < local.x - 0.05) { if (left) lo = Math.max(lo, to.x); else hi = Math.min(hi, to.x); continue; }   // pin inside the symbol's lead: the lead is cut there
      if (Math.hypot(local.x - to.x, local.y - to.y) > 0.05) paths.push(S('path', {d: `M${local.x} ${local.y}L${to.x} ${to.y}`}));
    }
    const dots = relocatePinDots(node, pinTo);   // the symbol's coloured pin dots (FastSim) follow the grid pins the leads now end on
    const parts = [];
    if (lo > -Infinity || hi < Infinity) {
      const id = `eev-tc-${String(key).replace(/[^\w-]/g, '_')}`;
      const clip = S('clipPath', {id}); clip.append(S('rect', {x: lo > -Infinity ? lo : -1e4, y: -1e4, width: (hi < Infinity ? hi : 1e4) - (lo > -Infinity ? lo : -1e4), height: 2e4}));
      const wrapped = S('g', {'clip-path': `url(#${id})`}); wrapped.append(node);
      parts.push(clip, wrapped);
    } else parts.push(node);
    if (paths.length || dots.length) { const leads = S('g', {class: 'eev-tilt-leads'}); leads.append(...paths, ...dots); parts.push(leads); }
    return parts;
  }
  // a preset that changes a form (plate data) also needs the values the type derives from it (`derive`, as when the field is edited), since nothing edits the field at insertion
  function presetDerived(d, params) {
    if (!insertPreset || !d.derive) return params;
    const full = {...Object.fromEntries(Object.entries(d.params).map(([n, s]) => [n, s.default])), ...params};
    const out = d.derive(full, Object.keys(insertPreset)[0]);
    return out?.set ? {...params, ...out.set} : params;
  }
  function ghostComponent({at, type, pos}) {
    const d = registry.getType(type), params = {};
    for (const [n, s] of Object.entries(d.params)) params[n] = s.default;
    Object.assign(params, insertParams?.(type) ?? {}, regionTools.insertParams(type, at, insertPreset));
    return {id: '__ghost', type, domainId: d.domainId, position: pos, rotation: ghostRot, mirror: ghostMirror, ...(ghostTilt ? {tilt: true} : {}), params};
  }

  // Drawings use the same component commands as the other editable Canvas objects.
  // Their path is stored in local coordinates so moving or copying a drawing only changes its anchor.
  const STYLE_KEYS = ['color', 'fill', 'opacity', 'strokeWidth', 'strokeStyle', 'arrowStart', 'arrowEnd', 'cornerRadius', 'behind', 'size', 'fontFamily', 'bold', 'italic', 'underline', 'align'];
  const ARTWORK_STYLE_STORAGE = 'eevl:canvas-artwork-styles';
  function restoreArtworkDefaults() {
    try {
      const data = JSON.parse(localStorage.getItem(ARTWORK_STYLE_STORAGE) ?? '{}');
      for (const [kind,style] of Object.entries(data)) {
        const type = kind === 'text' ? noteType() : DRAWING_TYPE;
        if ((!DRAWING_TOOLS.has(kind) && kind !== 'text') || !registry.hasType(type) || !style || typeof style !== 'object') continue;
        const schema = registry.getType(type).params, clean = {};
        for (const key of STYLE_KEYS) {
          const value = style[key], spec = schema[key];
          if (!spec || value === undefined) continue;
          if (spec.type === 'enum' ? !spec.options.includes(value) : spec.type === 'number' ? !Number.isFinite(value) || value < spec.min || value > spec.max : typeof value !== spec.type) continue;
          if (spec.validate && !spec.validate(value)) continue;
          clean[key] = value;
        }
        ownArtworkDefaults.set(kind, clean);
      }
    } catch { /* storage is optional */ }
  }
  function selectedArtwork() { return selectedComponents().map(id => doc.getComponent(id)).filter(c => c && isArtwork(registry.getType(c.type)) && !registry.getType(c.type).region); }   // a região não usa a barra de estilo de desenho
  function editableArtwork() {
    return selectedArtwork().filter((c) => tool === 'select' || (c.params.kind ?? 'text') === tool);
  }
  function getDrawingProperties() {
    const items = editableArtwork(), selected = items[0];
    const kind = selected ? selected.params.kind ?? 'text' : tool === 'text' ? 'text' : DRAWING_TOOLS.has(tool) ? tool : 'line';
    const type = kind === 'text' ? noteType() : DRAWING_TYPE;
    const schema = registry.hasType(type) ? registry.getType(type).params : {};
    const base = Object.fromEntries(STYLE_KEYS.filter(k => schema[k]).map(k => [k, schema[k].default]));
    if (kind !== 'text' && kind !== 'highlight') base.strokeWidth = 2;
    if (kind === 'highlight') Object.assign(base, {color: '#eab308', strokeWidth: 6, opacity: .35});
    Object.assign(base, artworkBase?.[kind] ?? {});
    return {...base, ...(artworkDefaults.get(kind) ?? {}), ...(selected ? Object.fromEntries(STYLE_KEYS.filter(k => k in selected.params).map(k => [k, selected.params[k]])) : {}), kind, selected: !!selected, selectedIds: items.map(c => c.id)};
  }
  function setDrawingProperties(patch) {
    const current = getDrawingProperties(), values = Object.fromEntries(Object.entries(patch).filter(([k]) => STYLE_KEYS.includes(k)));
    const items = editableArtwork();
    if (items.length) attempt(() => stack.transaction('artwork-style', () => {
      for (const c of items) for (const [k,v] of Object.entries(values)) if (registry.getType(c.type).params[k]) stack.setParam(c.id,k,v);
    }));
    artworkDefaults.set(current.kind, {...artworkDefaults.get(current.kind), ...values});
    if (artworkBase) { notifyEditing(); renderOverlay(); return; }   // the choices of a special view are not the person's defaults
    try { localStorage.setItem(ARTWORK_STYLE_STORAGE, JSON.stringify(Object.fromEntries(artworkDefaults))); } catch { /* storage is optional */ }
    notifyEditing(); renderOverlay();
  }
  function addImage(src, width, height, {center = false} = {}) {
    const scale = Math.min(1, 320 / width, 240 / height);
    const position = snapPoint(center ? {x:vb.x + (vb.w-width*scale)/2,y:vb.y + (vb.h-height*scale)/2} : lastWorld ?? {x: vb.x + vb.w / 2, y: vb.y + vb.h / 2}, 1);
    const cid = attempt(() => stack.addComponent({type: DRAWING_TYPE, position, params: {kind: 'image', src, width: width * scale, height: height * scale}}));
    if (cid) { setTool('select'); setSelectionKeys([keyC(cid)]); }
    return cid;
  }
  function localArtworkPoint(c, world) {
    const local = transformPoint({x: world.x-c.position.x, y: world.y-c.position.y}, (360-c.rotation)%360, false, {x:0,y:0});
    if(c.mirror) local.x = -local.x;
    return local;
  }
  function drawingComponent(g) {
    const d = registry.getType(DRAWING_TYPE);
    const params = Object.fromEntries(Object.entries(d.params).map(([name, schema]) => [name, schema.default]));
    params.kind = g.kind;
    params.points = JSON.stringify(g.points);
    if (g.kind !== 'highlight') params.strokeWidth = 2;
    if (g.kind === 'box') params.behind = true;
    if (g.kind === 'highlight') Object.assign(params, {color: '#eab308', strokeWidth: 6, opacity: 0.35});
    Object.assign(params, artworkBase?.[g.kind] ?? {}, artworkDefaults.get(g.kind) ?? {});
    return {id: '__drawing', type: DRAWING_TYPE, domainId: d.domainId, params, position: g.start, rotation: 0, mirror: false};
  }
  function collectDrawingPoint(g, world, finish = false, shift = false, ctrl = false) {
    let point = snapPoint(world, ctrl ? grid : 1);
    if (shift && (g.kind === 'arrow' || g.kind === 'line')) point = snapAnnotationAngle(g.start, point);
    if (shift && g.kind === 'box') {
      const dx = point.x - g.start.x, dy = point.y - g.start.y, side = Math.max(Math.abs(dx), Math.abs(dy));
      point = {x: g.start.x + (Math.sign(dx) || 1) * side, y: g.start.y + (Math.sign(dy) || 1) * side};
    }
    if (ctrl) point = snapPoint(point, grid);
    const local = {x: point.x - g.start.x, y: point.y - g.start.y};
    if (!g.freehand) {
      if (local.x || local.y) g.points[1] = local;
      else g.points.length = 1;
      return;
    }
    if (g.points.length >= MAX_DRAWING_POINTS) {
      g.points = g.points.filter((_, index) => index % 2 === 0);
      g.sampleGap *= 2;
    }
    appendTrace(g.points, local, finish ? 1 : g.sampleGap);
  }
  function completeDrawing(g, world, e) {
    collectDrawingPoint(g, world, true, e.shiftKey, e.ctrlKey);
    const distance = Math.hypot(e.clientX - g.startClient.x, e.clientY - g.startClient.y);
    if (g.points.length < 2 || (!g.freehand && !g.started && !isDrag({distPx: distance, pointerType: e.pointerType}))) { clearSelection(); return; }   // a tap elsewhere clears the selection
    if ((g.kind === 'box' || g.kind === 'circle') && (!g.points[1].x || !g.points[1].y)) { clearSelection(); return; }
    const {type, position, params} = drawingComponent(g);
    const id = attempt(() => stack.addComponent({type, position, params}));
    if (!id) return;
    setSelectionKeys([keyC(id)], {silent: true});
    say(t('status.drawingAdded'));
  }
  // The ghost (and the placement) keeps the type's pivot (the symbol centre on the grid) under the snapped cursor, so
  // rotating / flipping it never makes it jump: position = positionForPivot(pivot at the cursor, rotation, mirror).
  function ghostPlan(w) { const at = snapPoint(w, grid), type = regionTools.insertTypeFor(insertType, at); return {at, type, pos: positionForPivot(registry.getType(type), at, ghostRot, ghostMirror)}; }   // destino e tipo decididos UMA vez pelo ponto da grade; a origem só posiciona
  function ghostPos(w) { return ghostPlan(w).pos; }   // R, L, C numa região unifilar: o banco trifásico
  function ghostOp(op) {
    const r = placementAfter(registry.getType(insertType), {position: {x: 0, y: 0}, rotation: ghostRot, mirror: ghostMirror, tilt: ghostTilt}, op);
    ghostRot = r.rotation; ghostMirror = r.mirror; ghostTilt = r.tilt === true; renderOverlay();
  }
  function rotateGhost45() { if (!insertType || !TILTABLE.has(insertType)) return; ghostOp('rotate45'); say(t('status.ghostRotated', {deg: (ghostRot + (ghostTilt ? 45 : 0)) % 360})); }
  function rotateGhost() { ghostOp({rotate: 90}); say(t('status.ghostRotated', {deg: ghostRot})); }
  function mirrorGhost() { ghostOp('mirror'); }
  function flipGhost() { ghostOp('flipV'); }

  // ---------- selection ----------
  function setSelectionKeys(keys, {silent = false} = {}) {
    const valid = new Set(keys.filter((k) => k.startsWith('c:') ? !!doc.getComponent(k.slice(2)) : doc.state.wires.some((w) => w.id === k.slice(2))));
    const groups = new Set([...valid].filter((k) => k.startsWith('c:')).map((k) => doc.getComponent(k.slice(2))?.params.groupId).filter(Boolean));
    for (const c of doc.state.components) if (groups.has(c.params.groupId) && isArtwork(registry.getType(c.type))) valid.add(keyC(c.id));
    const same = valid.size === selection.size && [...valid].every((k) => selection.has(k));
    selection = valid;
    syncInspector();
    if (!same) {
      if (!silent) { const nc = selectedComponents().length, nw = selectedWires().length; say(valid.size ? t('status.selected', {components: nc, wires: nw}) : t('status.none')); }
      onSelection?.([...selection]);   // silent only mutes the status message, never the listener (the touch nudge pad follows the selection)
      notifyEditing();
    }
    render();
  }
  const selectedComponents = () => [...selection].filter((k) => k[0] === 'c').map((k) => k.slice(2));
  const selectedWires = () => [...selection].filter((k) => k[0] === 'w').map((k) => k.slice(2));
  const clearSelection = () => { if (selection.size) setSelectionKeys([], {silent: true}); };
  function canEdit(action) {
    switch (action) {
      case 'undo': return stack.canUndo;
      case 'redo': return stack.canRedo;
      case 'rotate': case 'mirror': case 'flip-vertical':
        return tool === 'insert' || selectedComponents().length > 0;
      case 'rotate-45': return tool === 'insert' ? !!insertType && TILTABLE.has(insertType) : tiltableIds().length > 0;
      case 'delete': return selection.size > 0;
      case 'duplicate': return tool !== 'insert' && selectedComponents().length > 0;
      case 'fit': case 'zoom-in': case 'zoom-out': return true;
      default: return false;
    }
  }
  function syncInspector() {
    if (inspector.applying) return;
    const comps = selectedComponents();
    if (inspector.componentId && !(comps.length === 1 && selection.size === 1 && comps[0] === inspector.componentId)) inspector.hide();
  }

  // ---------- commands ----------
  /** Seta do teclado e controle de toque: a região leva os membros e, se ficar dentro de outra, a transação inteira é desfeita. */
  function nudgeSelection(ids, dx, dy) {
    const move = (s) => { s.moveComponents(regionTools.withMembers(ids), dx, dy); s.joinPortsToWires(ids); };
    if (!ids.some((id) => isRegion(doc.getComponent(id)))) return attempt(() => move(stack));
    return attempt(() => stack.transaction('mover', (s) => { move(s); regionTools.assertNoNesting(); }));
  }
  /** Motivo de um arraste recusado; ao sair de uma região não há região de destino para nomear. */
  function transferRefused(plan) {
    const reason = regionMessage(plan.issues[0], langNow());
    return plan.to ? regionMessage({code: 'transfer-refused', component: plan.ids.join(', '), region: plan.to, reason}, langNow()) : reason;
  }
  function attempt(fn) {
    try { return fn(); } catch (e) {
      if (e instanceof EditorError) { say(e.details?.insertion ? e.message : refusal(e.code, e.message), 'error'); return undefined; }   // a refused insertion already says why
      throw e;
    }
  }
  /** Says that an edit was done, or why the document could not change (a protected model). */
  function done(key) { const why = stack.refusal; if (why) say(refusal('protected', why), 'error'); else say(t(key)); }
  function refusal(code, reason) {
    const k = 'reason.' + code, s = t(k);
    return t('status.refused', {reason: s === k ? reason : s});
  }
  function doRotate() { const ids = selectedComponents(); if (ids.length) attempt(() => stack.rotate(ids, 90)); }
  function doMirror() { const ids = selectedComponents(); if (ids.length) attempt(() => stack.mirror(ids)); }
  /** The selected components that are out of the simulation (`off`), or the ones in it that can be taken out. */
  const togglable = (off) => selectedComponents().filter((id) => { const c = doc.getComponent(id); return c && (c.disabled === true) === off && canDisable(registry.getType(c.type), c); });
  function doDisable(off) { const ids = togglable(!off); if (ids.length && attempt(() => stack.setDisabled(ids, off))) say(t(off ? 'status.disabled' : 'status.enabled', {count: ids.length})); }
  const tiltableIds = () => selectedComponents().filter((id) => TILTABLE.has(doc.getComponent(id)?.type));
  function doRotate45() { const ids = tiltableIds(); if (ids.length) attempt(() => stack.rotate45(ids)); }
  function doFlipVertical() { const ids = selectedComponents(); if (ids.length) attempt(() => stack.flipVertical(ids)); }
  // ---------- copy / cut / paste / duplicate ----------
  // In-memory clipboard of the view: the selected components (type, placement, parameters) and the wires that join two of them.
  // Pasting adds everything as ONE undoable entry, shifted by two grid steps more at each paste, with fresh names, and selects the copies.
  let clip = null, pasteCount = 0;
  // The system clipboard is replaced by a short marker text when components are copied, so an IMAGE copied earlier (outside the editor) is not pasted instead of them.
  // `clipMarked`: the marker was written, so an image found at paste time is a newer copy; without it (no permission) the editor's own copy wins over an image.
  let clipMarked = false;
  const markSystemClipboard = () => { clipMarked = false; try { navigator.clipboard?.writeText?.('EEVL').then(() => { clipMarked = true; }, () => {}); } catch { /* no clipboard permission: the editor's copy wins at paste time */ } };
  let clipboardImageHandler = null;
  function newGroupId() {
    const used = new Set(doc.state.components.map((c) => c.params.groupId).filter(Boolean));
    let i = 1; while (used.has('G' + i)) i++;
    return 'G' + i;
  }
  // Copy = exactly the selection: its components, the selected wires, and the wires between two copied parts. A wire end that is not copied (a component or junction left out)
  // becomes a free point where it was, so the pasted wire keeps its shape; junctions used by copied wires come along. Copying with nothing selected empties the editor's
  // clipboard: paste always follows the LAST copy, never an older one.
  function doCopy({quiet = false} = {}) {
    const ids = selectedComponents().filter((id) => !isScript(doc.getComponent(id))), wsel = new Set(selectedWires());   // an initial / final script is unique: never copied or duplicated
    if (!ids.length && !wsel.size) { clip = null; return false; }
    const set = new Set(ids), st = doc.state;
    const inSet = (e) => e.componentId !== undefined ? set.has(e.componentId) : false;
    const wires = st.wires.filter((w) => wsel.has(w.id) || (inSet(w.from) && inSet(w.to) && w.from.portId && w.to.portId));
    const juncIds = new Set(); for (const w of wires) for (const e of [w.from, w.to]) if (e.junctionId !== undefined) juncIds.add(e.junctionId);
    const ep = (e) => {
      if (e.componentId !== undefined) { if (set.has(e.componentId)) return {componentId: e.componentId, portId: e.portId}; const p = endpointPosition(st, registry, e); return p ? {point: p} : null; }
      if (e.junctionId !== undefined) return {junctionId: e.junctionId};
      return e.point ? {point: {...e.point}} : null;
    };
    const cw = []; for (const w of wires) { const from = ep(w.from), to = ep(w.to); if (from && to) cw.push({from, to, vertices: (w.vertices ?? []).map((v) => ({...v}))}); }
    clip = {
      comps: st.components.filter((c) => set.has(c.id)).map((c) => ({id: c.id, type: c.type, position: {...c.position}, rotation: c.rotation, mirror: c.mirror, tilt: c.tilt === true, disabled: c.disabled === true, group: c.group ?? '', params: structuredClone(c.params)})),
      junctions: st.junctions.filter((j) => juncIds.has(j.id)).map((j) => ({id: j.id, position: {...j.position}})),
      wires: cw,
    };
    pasteCount = 0;
    markSystemClipboard();
    if (!quiet) say(t('status.copied', {count: clip.comps.length || clip.wires.length}));
    return true;
  }
  const clipHas = () => !!clip && (clip.comps.length > 0 || clip.wires.length > 0);
  function doPaste() {
    if (!clipHas()) return false;
    const d = grid * 2 * ++pasteCount, made = [], madeWires = [];
    const ok = attempt(() => stack.transaction(t('undo.paste'), (s) => {
      const map = new Map(), jmap = new Map();
      const groups = new Map();
      for (const c of clip.comps) {
        const params = structuredClone(c.params);
        if (params.groupId) { if (!groups.has(params.groupId)) groups.set(params.groupId, newGroupId()); params.groupId = groups.get(params.groupId); }
        map.set(c.id, s.addComponent({type: c.type, position: {x: c.position.x + d, y: c.position.y + d}, rotation: c.rotation, mirror: c.mirror, tilt: c.tilt === true, disabled: c.disabled === true, group: c.group ?? '', params}));
      }
      for (const j of clip.junctions ?? []) jmap.set(j.id, s.addJunction({position: {x: j.position.x + d, y: j.position.y + d}}));
      const ep = (e) => e.componentId !== undefined ? {componentId: map.get(e.componentId), portId: e.portId} : e.junctionId !== undefined ? {junctionId: jmap.get(e.junctionId)} : {point: {x: e.point.x + d, y: e.point.y + d}};
      for (const w of clip.wires) madeWires.push(s.addWire({from: ep(w.from), to: ep(w.to), vertices: w.vertices.map((v) => ({x: v.x + d, y: v.y + d}))}));
      made.push(...map.values());
      // Região SEP colada: os membros passam a ser as cópias que vieram junto (os outros ids pertencem ao original)
      for (const c of clip.comps) if (isRegion(c)) {
        let old = []; try { old = JSON.parse(c.params.members ?? '[]'); } catch { old = []; }
        s.setParam(map.get(c.id), 'members', JSON.stringify(old.filter((m) => map.has(m)).map((m) => map.get(m))));
      }
      if (made.some((id) => isRegion(doc.getComponent(id)))) regionTools.assertNoNesting();
      if (made.length) s.joinPortsToWires(made);   // pasted onto a wire: joins it and replaces the piece of wire under it, like an insertion
      return true;
    }));
    if (ok === undefined) return false;
    setSelectionKeys([...made.map((id) => keyC(id)), ...madeWires.filter((id) => doc.state.wires.some((w) => w.id === id)).map((id) => keyW(id))]);
    say(t('status.pasted', {count: made.length || madeWires.length}));
    return true;
  }
  function doCut() { if (doCopy({quiet: true})) { doDelete(); say(t('status.cut', {count: clip.comps.length || clip.wires.length})); } }
  function doDuplicate() { if (doCopy({quiet: true})) doPaste(); }
  function doDelete() {
    const cs = selectedComponents(), ws = selectedWires();
    if (!cs.length && !ws.length) return;
    attempt(() => stack.transaction(t('undo.delete'), (s) => {
      for (const w of ws) if (s.state.wires.some((x) => x.id === w)) s.removeWire(w);
      if (cs.length) s.removeComponent(cs);
    }));
    clearSelection();
    done('status.deleted');
  }
  function doUndo() { if (gesture?.type === 'artwork-resize') { cancelGesture(); render(); return; } stack.undo() ? say(t('status.undone')) : say(t('status.nothingUndo')); }
  function doRedo() { if (gesture?.type === 'artwork-resize') { cancelGesture(); render(); return; } stack.redo() ? say(t('status.redone')) : say(t('status.nothingRedo')); }
  /**
   * Name and measurement of a node: the net's net label is its properties (name + "measure voltage"). A node without a label gets one,
   * dropped on the wire where the menu was opened, named with the first free N<k>; the inspector opens on it.
   */
  function doNodeProbe() {
    const seg = menuSeg; menuSeg = null;
    if (!seg) return;
    const net = doc.nets().find((n) => n.wires.includes(seg.wireId));
    // optional registry hook (domains with several label kinds): {type, prefix?} for this net, or null when the net cannot be labelled
    const pick = typeof registry.nodeLabel === 'function' ? registry.nodeLabel(net, doc) : undefined;
    if (pick === null) { say(t('status.noNodeLabel')); return; }
    const labelType = pick?.type ?? registry.typeNames().find((ty) => registry.getType(ty).netLabel), prefix = pick?.prefix ?? 'N';
    if (!labelType) return;
    let cid = net?.labels?.[0]?.componentId;
    if (!cid) {
      const d = registry.getType(labelType), p = d.netLabel.param, used = new Set(doc.state.components.filter((c) => registry.getType(c.type).netLabel).map((c) => String(c.params[registry.getType(c.type).netLabel.param] ?? '').toLowerCase()));
      let k = 1; while (used.has((prefix + k).toLowerCase())) k++;
      const world = clientToWorld(vb, rectOf(), menuClient.x, menuClient.y), hit = nearestOnWires(scene.wires.filter((w) => w.id === seg.wireId), world, 1e6, grid);
      if (!hit) return;
      cid = attempt(() => stack.transaction(t('undo.insert'), (s) => {
        const id = s.addComponent({type: labelType, position: hit.point, rotation: 0, mirror: false, params: {[p]: prefix + k, ...(d.params.measureV ? {measureV: true} : {})}});
        s.joinPortsToWires([id]);
        return id;
      }));
      if (cid === undefined) return;
      say(t('status.nodeLabeled', {name: prefix + k}));
    }
    setSelectionKeys([keyC(cid)], {silent: true}); render();
    inspector.show(cid); inspector.focus();
  }
  function doDeleteSegment() {
    if (!menuSeg || !doc.state.wires.some((w) => w.id === menuSeg.wireId)) return;
    const {wireId, segment} = menuSeg; menuSeg = null;
    attempt(() => stack.deleteWireSegment(wireId, segment));
    clearSelection();
    done('status.segmentDeleted');
  }
  /** Name for the next placed net label: the last one used (so one label can be dropped at several places), else the first free "N<k>". */
  function nextLabelName(d) {
    if (lastLabelName) return lastLabelName;
    const p = d.netLabel.param, used = new Set(doc.state.components.filter((c) => c.type === insertType).map((c) => String(c.params[p] ?? '').toLowerCase()));
    let k = 1; while (used.has('n' + k)) k++;
    return 'N' + k;
  }
  const paramText = (v) => { if (typeof v === 'number') { try { return numbers?.format ? numbers.format(v) : String(v); } catch { return String(v); } } return String(v); };
  let regionAssign = null;
  const regionNotice = (code) => regionMessage({code}, globalThis.document?.documentElement?.lang || 'pt-BR');
  function place(world, keepNow = false) {
    if (!insertType) return;
    regionAssign = null;
    const {at, type, pos} = ghostPlan(world), d = registry.getType(type), label = !!d.netLabel;
    const params = label ? {[d.netLabel.param]: nextLabelName(d)} : presetDerived(d, {...insertParams?.(type), ...regionTools.insertParams(type, at, insertPreset)});
    // A pin dropped on a wire joins it (the wire is split at the pin): one undo entry for the insertion and the join.
    const cid = attempt(() => stack.transaction(t('undo.insert'), (s) => {
      const id = s.addComponent({type, position: pos, rotation: ghostRot, mirror: ghostMirror, ...(ghostTilt ? {tilt: true} : {}), ...(params ? {params} : {})});
      s.joinPortsToWires([id]);
      if (isRegion(doc.getComponent(id))) regionTools.assertNoNesting();   // uma região dentro de outra é recusada (a transação inteira é desfeita)
      else { regionAssign = regionTools.assignOnInsert(s, id, at); regionTools.assertInserted(type, regionAssign); regionTools.assertPreset(type, insertPreset, params); }   // dentro de uma região: associação explícita, se o destino é único e compatível
      return id;
    }));
    if (cid === undefined) return;
    if (!isRegion(doc.getComponent(cid))) interact({kind: 'background', point: at}); else setActiveRegion(cid);   // inserir também é interagir: a região sob o ponto vira a ativa
    say(regionAssign?.reason ? regionNotice(regionAssign.reason) : t('status.inserted', {id: cid}));
    if (label) lastLabelName = params[d.netLabel.param];
    const sticky = insertKeep || keepNow;
    if (!sticky) { tool = 'select'; insertType = null; ghostRot = 0; ghostMirror = false; ghostTilt = false; svg.dispatchEvent(new CustomEvent('eev-tool', {detail: tool})); }
    setSelectionKeys([keyC(cid)], {silent: true}); render();
    // Sticky insertion never steals focus: the placed label is selected in the inspector so its name can be edited later.
    // A one-shot label opens the inspector with the Name field focused (a label is useless until named).
    if (label) { inspector.show(cid); if (!sticky) inspector.focus(); }
  }
  function connect(from, to) {
    const r = doc.checkConnection(from, to);
    if (!r.ok) { say(refusal(r.code, r.reason), 'error'); return false; }
    const find = (e) => doc.ports(e.componentId).find((p) => p.id === e.portId);
    const pa = find(from), pb = find(to), a = pa.position, b = pb.position;
    const rects = modelComponents.map(({bbox}) => obstacle(bbox));
    const existing = doc.state.wires.map((w) => doc.wirePoints(w.id)).filter(Boolean);
    const {points} = routeOrthogonal(a, b, {obstacles: rects, existingWires: existing, grid});
    const wid = attempt(() => stack.addWire({from, to, vertices: points.slice(1, -1)}));
    if (wid !== undefined) { say(t('status.wired', {from: `${from.componentId}.${from.portId}`, to: `${to.componentId}.${to.portId}`})); return true; }
    return false;
  }

  // ---------- context menu ----------
  function closeMenu({restoreFocus = true} = {}) {
    if (!menu) return;
    menu.el.remove(); document.removeEventListener('pointerdown', menu.outside, true); window.removeEventListener('blur', menu.blur);
    menu = null;
    if (restoreFocus && !destroyed) svg.focus({preventScroll: true});
  }
  function runMenu(idv) {
    closeMenu();
    switch (idv) {
      case 'rotate': doRotate(); break;
      case 'rotate-45': if (tool === 'insert') rotateGhost45(); else doRotate45(); break;
      case 'mirror': doMirror(); break;
      case 'flip-vertical': doFlipVertical(); break;
      case 'disable': doDisable(true); break;
      case 'enable': doDisable(false); break;
      case 'delete': case 'delete-wire': doDelete(); break;
      case 'copy': doCopy(); break;
      case 'duplicate': doDuplicate(); break;
      case 'paste': doPaste(); break;
      case 'delete-segment': doDeleteSegment(); break;
      case 'node-probe': doNodeProbe(); break;
      case 'artwork-font': svg.dispatchEvent(new CustomEvent('eev-artwork-font-request', {detail: {id: selectedComponents()[0]}})); break;
      case 'artwork-group': case 'artwork-ungroup':
        attempt(() => stack.transaction(idv, () => {
          const groupId = idv === 'artwork-group' ? newGroupId() : '';
          for (const id of selectedComponents()) if (isArtwork(registry.getType(doc.getComponent(id).type))) stack.setParam(id, 'groupId', groupId);
        })); break;
      case 'artwork-back': case 'artwork-front':
        attempt(() => stack.transaction('artwork-layer', () => {
          const ids = new Set(selectedComponents().filter((id) => isArtwork(registry.getType(doc.getComponent(id).type))));
          for (const id of ids) stack.setParam(id, 'behind', idv === 'artwork-back');
          const state = doc.state, selected = state.components.filter((c) => ids.has(c.id)), rest = state.components.filter((c) => !ids.has(c.id));
          stack.applyState({...state, components: idv === 'artwork-back' ? [...selected, ...rest] : [...rest, ...selected]}, 'artwork-order');
        })); break;
      case 'params': { const c = selectedComponents()[0]; if (c) editParams(c); break; }
      case 'undo': doUndo(); break;
      case 'redo': doRedo(); break;
      case 'zoom-out': zoomCentered(1 / 1.25); break;
      case 'zoom-in': zoomCentered(1.25); break;
      case 'fit': fit(); break;
      default: { const x = extraItems.find((it) => it.id === idv); x?.run?.(); break; }
    }
  }
  let extraItems = [];
  function openContextMenu(clientX, clientY, seg = null) {
    closeMenu({restoreFocus: false});
    menuSeg = seg; menuClient = {x: clientX, y: clientY};
    const cs = selectedComponents(), ws = selectedWires();
    const kind = cs.length ? 'component' : ws.length ? 'wire' : 'canvas';
    const hasParams = cs.length === 1 && Object.keys(registry.getType(doc.getComponent(cs[0]).type).params).length > 0;
    const items = buildContextMenu({kind, components: cs.length, wires: ws.length, hasParams, enabled: togglable(false).length, disabled: togglable(true).length, tiltable: tiltableIds().length > 0, hasSegment: !!menuSeg && ws.length === 1 && ws[0] === menuSeg.wireId}, {canUndo: stack.canUndo, canRedo: stack.canRedo, canPaste: clipHas(), showZoom: !globalThis.matchMedia?.('(max-width: 900px)').matches});
    if (cs.length === 1 && isNote(cs[0])) items.push({id: 'artwork-font', labelKey: 'menu.font', enabled: true});
    const artwork = cs.filter((id) => isArtwork(registry.getType(doc.getComponent(id).type)));
    if (artwork.length > 1 && artwork.length === cs.length && !ws.length) items.push({id:'artwork-group',labelKey:'menu.artworkGroup',enabled:true,separatorBefore:true});
    if (artwork.some((id) => doc.getComponent(id).params.groupId)) items.push({id:'artwork-ungroup',labelKey:'menu.artworkUngroup',enabled:true});
    if (artwork.length && artwork.length === cs.length && !ws.length) {
      items.push({id:'artwork-back', labelKey:'menu.artworkBack', enabled:true, separatorBefore:true});
      items.push({id:'artwork-front', labelKey:'menu.artworkFront', enabled:true});
    }
    // optional host items: menuExtras({wireId, point}|null) -> [{id, label, enabled?, run()}]
    extraItems = typeof menuExtras === 'function' ? (menuExtras(menuSeg) ?? []) : [];
    for (const provider of contextProviders) extraItems.push(...(provider({kind, world:toWorld({clientX,clientY}), selection:[...selection]}) ?? []));
    extraItems.forEach((it, i) => items.push({...it, labelKey: '', enabled: it.enabled !== false, separatorBefore: it.separatorBefore ?? i === 0}));
    const el = H('div', {class: 'eev-menu', role: 'menu', 'aria-label': t('menu.title')});
    const buttons = [];
    items.forEach((it, i) => {
      if (it.separatorBefore) el.append(H('div', {class: 'eev-menu-sep', role: 'separator'}));
      const b = H('button', {type: 'button', role: it.checked === undefined ? 'menuitem' : 'menuitemcheckbox', class: 'eev-menu-item', tabindex: -1, disabled: !it.enabled, 'data-action': it.id});
      const label = H('span', {class: 'eev-menu-label'});
      const icon = it.icon ?? MENU_ICONS[it.id];
      if (icon) label.append(strokeIcon(icon, {className: 'eev-menu-icon'}));
      label.append(H('span', {text: it.label ?? t(it.labelKey)}));
      if (it.checked !== undefined) { b.setAttribute('aria-checked',String(it.checked)); label.prepend(H('span',{text:it.checked?'✓':'　'})); }
      b.append(label);
      if (it.shortcut) b.append(H('kbd', {text: it.shortcut}));
      if (it.children?.length) {
        b.setAttribute('aria-haspopup','menu'); b.setAttribute('aria-expanded','false'); b.append(H('span',{text:'▸'}));
        const sub=H('div',{class:'eev-submenu',role:'menu',hidden:true});
        for (const child of it.children) { const c=H('button',{type:'button',role:'menuitem',class:'eev-menu-item','data-action':child.id}); c.textContent=child.label; c.addEventListener('click',()=>{closeMenu(); child.run?.();}); sub.append(c); }
        b.addEventListener('click',()=>{const open=sub.hidden; for(const other of el.querySelectorAll('.eev-submenu'))other.hidden=true; for(const parent of el.querySelectorAll('[aria-expanded]'))parent.setAttribute('aria-expanded','false'); sub.hidden=!open;b.setAttribute('aria-expanded',String(open)); const pos=placeMenu(clientX,clientY,el.offsetWidth,el.offsetHeight,window.innerWidth,window.innerHeight);el.style.left=pos.x+'px';el.style.top=pos.y+'px';if(open){sub.querySelector('button')?.focus({preventScroll:true});sub.scrollIntoView({block:'nearest'});}});
        b.addEventListener('keydown',(e)=>{if(e.key==='ArrowRight'){e.preventDefault();e.stopPropagation();b.click();}});
        sub.addEventListener('keydown',(e)=>{const bs=[...sub.querySelectorAll('button')],n=bs.indexOf(document.activeElement);if(e.key==='ArrowDown'||e.key==='ArrowUp'){e.preventDefault();e.stopPropagation();bs[(n+(e.key==='ArrowDown'?1:bs.length-1))%bs.length].focus();}else if(e.key==='ArrowLeft'){e.preventDefault();e.stopPropagation();sub.hidden=true;b.setAttribute('aria-expanded','false');b.focus();}});
        const wrap=H('div',{class:'eev-menu-subwrap'});wrap.append(b,sub);buttons[i]=b;el.append(wrap);return;
      }
      b.addEventListener('click', () => runMenu(it.id));
      buttons[i] = b; el.append(b);
    });
    el.style.visibility = 'hidden';
    document.body.append(el);
    const p = placeMenu(clientX, clientY, el.offsetWidth, el.offsetHeight, window.innerWidth, window.innerHeight);
    el.style.left = p.x + 'px'; el.style.top = p.y + 'px'; el.style.visibility = '';
    let index = items.findIndex((it) => it.enabled);
    const focusIdx = (i) => { if (i >= 0) { index = i; buttons[i].focus(); } };
    el.addEventListener('keydown', (e) => {
      if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); closeMenu(); return; }
      if (e.key === 'Tab') { closeMenu(); return; }
      if (['ArrowDown', 'ArrowUp', 'Home', 'End'].includes(e.key)) { e.preventDefault(); focusIdx(menuNavigate(items, index, e.key)); }
    });
    const outside = (e) => { if (!el.contains(e.target)) closeMenu({restoreFocus: false}); };
    const blur = () => closeMenu({restoreFocus: false});
    document.addEventListener('pointerdown', outside, true); window.addEventListener('blur', blur);
    menu = {el, outside, blur};
    focusIdx(index);
  }
  function selectionAnchorClient() {
    const r = rectOf(), cs = selectedComponents();
    const box = cs.length ? unionBox(scene.components.filter((c) => cs.includes(c.id)).map((c) => c.bbox)) : null;
    const w = box ? {x: box.x + box.w / 2, y: box.y + box.h / 2} : {x: vb.x + vb.w / 2, y: vb.y + vb.h / 2};
    return worldToClient(vb, r, w.x, w.y);
  }

  // ---------- text notes (annotation components): written in place, edited like any component ----------
  const isNote = (cid) => { const c = doc.getComponent(cid); return !!c && !!registry.getType(c.type).annotation; };
  const noteType = () => registry.typeNames({includeHidden: true}).find((n) => registry.getType(n).annotation);
  // ---------- script blocks (EEVL Spice): a note whose `role` is 'init' | 'post'; at most one per role ----------
  const isScript = (c) => !!c && !!registry.getType(c.type).annotation && !!c.params?.role && c.params.role !== 'none';
  const scriptOf = (role) => doc.state.components.find((c) => isScript(c) && c.params.role === role) ?? null;
  /** Text of the script block of that role ('' when there is none yet). */
  const scriptText = (role) => String(scriptOf(role)?.params.text ?? '');
  /** Writes the text of the block of that role (EEVL Spice "Scripts" tab). The block is a hidden note: created on the first non-empty text, edited afterwards; one undoable change. */
  function setScriptText(role, text) {
    if (!['init', 'post'].includes(role)) throw new RangeError('setScriptText: role must be init or post');
    const existing = scriptOf(role);
    if (existing) { if (scriptText(role) !== text) attempt(() => stack.setParam(existing.id, 'text', text)); return existing.id; }
    const type = noteType(); if (!text || !type || !registry.getType(type).params.role) return null;
    return attempt(() => stack.addComponent({type, position: {x: 0, y: 0}, params: {text, size: 14, width: 360, fontFamily: 'Courier New', role}}));
  }
  function closeNoteEditor() { if (!noteEdit) return; const {el} = noteEdit; noteEdit = null; el.remove(); }
  /** Tap with the text tool: on a note it edits that note, anywhere else it starts a new one at the snapped point. */
  function textAt(world, touch, snapToGrid = false) {
    const hit = pickAt(world, touch);
    if (hit?.kind === 'component' && isNote(hit.id)) editNote(hit.id); else openNoteEditor({world, snapToGrid});
  }
  function editNote(cid) { setSelectionKeys([keyC(cid)], {silent: true}); render(); openNoteEditor({id: cid}); }
  function openNoteEditor({id = null, world = null, snapToGrid = false}) {
    closeNoteEditor();
    const comp = id ? doc.getComponent(id) : null, type = noteType();
    if (!comp && !type) return;
    const defaults = {...artworkBase?.text, ...artworkDefaults.get('text')};
    const size = Number(comp?.params.size) || defaults.size || lastNoteSize, pos = comp ? comp.position : snapPoint(world, snapToGrid ? grid : 1);
    const el = document.createElement('textarea');
    el.className = 'eev-note-editor'; el.value = comp?.params.text ?? ''; el.rows = 1; el.spellcheck = false; el.setAttribute('aria-label', t('note.editor'));
    container.append(el); noteEdit = {el, id};
    const measure = document.createElement('canvas').getContext('2d');
    const fit = () => {
      const r = rectOf(), cr = container.getBoundingClientRect(), p = worldToClient(vb, r, pos.x, pos.y), k = r.width / vb.w, lines = el.value.split('\n');
      el.style.fontSize = `${size * k}px`;
      el.style.fontFamily = comp?.params.fontFamily ?? defaults.fontFamily ?? 'system-ui';
      el.style.color = comp?.params.color ?? defaults.color ?? '';
      el.style.fontWeight = (comp?.params.bold ?? defaults.bold) ? 'bold' : 'normal';
      el.style.fontStyle = (comp?.params.italic ?? defaults.italic) ? 'italic' : 'normal';
      el.style.textDecoration = (comp?.params.underline ?? defaults.underline) ? 'underline' : 'none';
      el.style.textAlign = comp?.params.align ?? defaults.align ?? 'left';
      if (measure) measure.font = `${el.style.fontStyle} ${el.style.fontWeight} ${size * k}px ${el.style.fontFamily}`;
      const textWidth = Math.max(3 * size * k * 0.6, ...lines.map(line => measure ? measure.measureText(line).width : line.length * size * k));
      const width = Math.min(Math.max(30, cr.width - 12), Math.max((Number(comp?.params.width) || 0) * k, textWidth + 14));
      el.style.width = `${width}px`; el.style.height = 'auto'; el.rows = 1;
      const height = Math.min(Math.max(size * k * 1.25, el.scrollHeight - 6), Math.max(24, cr.height - 10));
      el.style.height = `${height}px`;
      el.style.left = `${Math.max(0, Math.min(p.x - cr.left, cr.width - width - 10))}px`;
      el.style.top = `${Math.max(0, Math.min(p.y - cr.top, cr.height - height - 8))}px`;
    };
    const finish = (save) => {
      if (!noteEdit || noteEdit.el !== el) return;
      const text = el.value.replace(/\s+$/, '');
      closeNoteEditor();
      if (!save) { say(t('status.cancelled')); svg.focus({preventScroll: true}); return; }
      if (comp) {
        if (!text) { attempt(() => stack.removeComponent([comp.id])); clearSelection(); say(t('status.erased')); }
        else if (text !== comp.params.text) { attempt(() => stack.setParam(comp.id, 'text', text)); say(t('status.noteEdited')); }
      } else if (text) {
        const nid = attempt(() => stack.addComponent({type, position: pos, params: {text, size, ...defaults}}));
        if (nid) { if (!artworkBase) lastNoteSize = size; setSelectionKeys([keyC(nid)]); say(t('status.noteAdded')); }
      }
      if (tool === 'text') setTool('select');
      svg.focus({preventScroll: true});
    };
    el.addEventListener('input', fit);
    const code = isScript(comp);   // a script is code: Enter is a new line, Ctrl+Enter (or leaving the box) saves
    el.addEventListener('keydown', (e) => {
      e.stopPropagation();
      if (e.key === 'Enter' && !e.isComposing && (code ? (e.ctrlKey || e.metaKey) : !e.shiftKey)) { e.preventDefault(); finish(true); }
      else if (e.key === 'Escape') { e.preventDefault(); finish(false); }
    });
    el.addEventListener('blur', () => finish(true));
    fit(); el.focus({preventScroll: true}); el.select();
  }

  // ---------- params ----------
  function editParams(cid) {
    if (!doc.getComponent(cid)) return;
    if (selectedComponents().length !== 1 || selectedComponents()[0] !== cid || selection.size !== 1) setSelectionKeys([keyC(cid)], {silent: true});
    inspector.show(cid); inspector.focus();
  }

  // ---------- viewport ----------
  function contentBox() {
    return unionBox([...scene.components.map((c) => c.bbox), ...(scene.labels ?? []), ...scene.wires.map((w) => unionBox(w.points.map((p) => ({x: p.x, y: p.y, w: 0, h: 0}))))]);
  }
  function fitInitial() {
    const {width, height} = rectOf();
    automatic = true;
    if (width <= 1 || height <= 1) return;
    vb = openingBox(contentBox(), width, height, scene.components.map((c) => c.bbox));
    applyViewBox(true);
  }
  function fit() { const r = rectOf(); vb = fitBox(contentBox(), r.width, r.height, 40, 360); applyViewBox(); }
  function zoomCentered(f) { zoomView(f, {x: vb.x + vb.w / 2, y: vb.y + vb.h / 2}); }
  function zoomView(f, w) { vb = zoomAt(vb, f, w.x, w.y, ZOOM_LIMITS); applyViewBox(); if (tool === 'insert') renderOverlay(); }

  // ---------- pointer handling ----------
  // Insertion is sticky by default: the chosen type stays armed after each placement until Esc, another
  // tool or another palette item. keep:false gives a one-shot insertion.
  function setTool(next, {type = null, keep = true, confirm = false, onPick = null, hint = '', preset = null} = {}) {
    if (!['select', 'wire', 'insert', 'erase', 'text', 'pick'].includes(next) && !DRAWING_TOOLS.has(next)) throw new RangeError('Unknown tool: ' + next);
    if (next === 'insert' && (!type || !registry.hasType(type))) throw new RangeError('insert needs a registered type');
    if (DRAWING_TOOLS.has(next) && !registry.hasType(DRAWING_TYPE)) return;
    cancelGesture(); wiring = null; hoverTarget = null;
    hoverPort = null; hoverComp = null; svg.dataset.hover = ''; svg.classList.remove('eev-over-port');
    if (next === 'pick' && typeof onPick !== 'function') throw new RangeError('pick needs onPick');
    tool = next; insertType = next === 'insert' ? type : null; insertPreset = next === 'insert' ? preset : null; insertKeep = keep;
    pickHandler = next === 'pick' ? onPick : null;
    insertConfirm = next === 'insert' && confirm;
    ghostRot = 0; ghostMirror = false; ghostTilt = false;
    // Confirmed insertion starts with the ghost high and centred in the view, where the finger does not hide it.
    if (insertConfirm) lastWorld = snapPoint({x: vb.x + vb.w / 2, y: vb.y + vb.h * 0.3}, grid);
    if (next === 'insert') say(t('status.insertHint', {type: registry.getType(type).label}));
    else if (next === 'wire') say(t('status.wireHint'));
    else if (next === 'erase') say(t('status.eraseHint'));
    else if (next === 'text') say(t('status.textHint'));
    else if (next === 'pick') say(hint);
    else if (DRAWING_TOOLS.has(next)) say(t('status.drawingHint'));
    showToolHint(next);
    svg.dispatchEvent(new CustomEvent('eev-tool', {detail: tool}));
    render();
  }
  /** Eraser: remove the component or wire under the pointer (tap, or sweep across several). One undo entry per item. */
  function eraseAt(world, touch) {
    const hit = pickAt(world, touch);
    if (hit?.kind === 'component') attempt(() => stack.removeComponent([hit.id]));
    else if (hit?.kind === 'segment' || hit?.kind === 'vertex') attempt(() => stack.removeWire(hit.wireId));
    else return false;
    clearSelection(); say(t('status.erased'));
    return true;
  }
  function cancelGesture() {
    clearTimeout(gesture?.timer);
    dropPreview = null;   // a prévia do arraste (destaque e símbolo do destino) não sobrevive ao cancelamento (Esc, pointercancel, pinça)
    if (gesture?.type === 'artwork-resize' && gesture.started) stack.rollback();
    if (['move', 'wireedit', 'junction'].includes(gesture?.type) && gesture.started && gesture.depth !== undefined) {
      // abort a drag: undo the (single, coalesced) entry
      if (stack.undoDepth > gesture.depth) stack.undo();
    }
    if (gesture?.type === 'wire' && gesture.tracing) wiring = null;
    gesture = null;
  }
  const tolPort = (touch) => pxToWorld(touch ? 20 : 9);
  const lifted = (w) => ({x: w.x, y: w.y - pxToWorld(TOUCH_LIFT_PX)});
  function artworkAt(world, tolerance) {
    for (const behind of [false, true]) {
      for (let i = drawings.length - 1; i >= 0; i--) {
        const {c, d, bbox, out, behind: inBackground} = drawings[i];
        if (behind !== !!inBackground || !pointInRect(world, bbox, Math.max(tolerance, grid))) continue;
        const hit = {kind: 'component', id: c.id};
        if (d.region) {   // Região SEP: só o cabeçalho e a borda; o interior é fundo comum (componentes e fios dentro dela são editados normalmente)
          if (regionFrameHit({x: c.position.x, y: c.position.y, w: bbox.w, h: bbox.h}, world, Math.max(tolerance, grid / 2))) return hit;
          continue;
        }
        if (d.annotation || c.params.kind === 'image') return hit;
        const offset = {x: world.x - c.position.x, y: world.y - c.position.y};
        const local = transformPoint(offset, (360 - c.rotation) % 360, false, {x: 0, y: 0});
        if (c.mirror) local.x = -local.x;
        const shapes = typeof out.node.isPointInStroke === 'function' ? [out.node] : [...out.node.querySelectorAll('path, polyline, line, rect, circle, ellipse')];
        // Use the exact SVG outline instead of its bounding box. Empty boxes and diagonal
        // lines must leave the rest of their bounds free for ordinary Canvas interactions.
        const {x, y} = local;
        const radius = Math.max(tolerance, grid), samples = [local];
        for (let ring = 1; ring <= 4; ring++) for (let i = 0; i < 24; i++) {
          const angle = i * Math.PI / 12, r = radius * ring / 4;
          samples.push({x: x + Math.cos(angle) * r, y: y + Math.sin(angle) * r});
        }
        if (shapes.some((shape) => ((shape.getAttribute('fill') !== 'none') && shape.isPointInFill(local)) || samples.some((p) => shape.isPointInStroke(p)))) return hit;
      }
    }
    return null;
  }
  function pickAt(world, touch, opts) {
    const slim = tool === 'select' ? pickSlim({...scene, components: modelComponents}, slimBodies, world, {labelTol: pxToWorld(touch ? 8 : 2), bodyTol: pxToWorld(touch ? 4 : 0), portRadius: tolPort(touch)}) : null;
    if (slim) return slim;
    const options = opts ?? {portRadius: tolPort(touch) * (tool === 'wire' ? 1.3 : 1), wireTol: pxToWorld(touch ? 10 : 5)};
    return pickTarget({...scene, components: modelComponents}, world, options) ?? artworkAt(world, pxToWorld(touch ? 8 : 5));
  }
  // Selects what a context menu is about; returns the segment under the pointer (for "Delete segment").
  function selectForMenu(hit) {
    if (hit?.kind === 'component' && !selection.has(keyC(hit.id))) setSelectionKeys([keyC(hit.id)]);
    else if ((hit?.kind === 'segment' || hit?.kind === 'vertex') && !selection.has(keyW(hit.wireId))) setSelectionKeys([keyW(hit.wireId)]);
    else if (!hit || hit.kind === 'junction' || hit.kind === 'port') setSelectionKeys([]);
    return hit?.kind === 'segment' ? {wireId: hit.wireId, segment: hit.segment} : null;
  }
  const clientPt = (e) => ({x: e.clientX, y: e.clientY});

  // A wire end that is not attached to anything (a {point} end) is a connection point too: pressing it in the select tool
  // starts a wire from it (a T junction on that end), like the wire tool does.
  function freeEndSpec(world, touch) {
    const tol = pxToWorld(touch ? 10 : 6);
    for (const w of doc.state.wires) {
      const pts = scene.wires.find((x) => x.id === w.id)?.points;
      if (!pts) continue;
      for (const [end, pt, segment] of [[w.from, pts[0], 0], [w.to, pts[pts.length - 1], pts.length - 2]]) {
        if (end.componentId === undefined && end.junctionId === undefined && Math.hypot(world.x - pt.x, world.y - pt.y) <= tol) return {kind: 'wire', wireId: w.id, segment, x: pt.x, y: pt.y};
      }
    }
    return null;
  }
  function wireDown(e, world, touch) {
    const base = {type: 'wire', pointerId: e.pointerId, startClient: clientPt(e), startTime: e.timeStamp, tracing: false};
    if (wiring) { gesture = {...base, activeAtDown: true}; updateWiringCursor(world, touch); return; }
    const spec = targetAt(world, touch) ?? freeSpec(world);
    if (spec.kind === 'free' && insideBody(world)) { gesture = {type: 'idle', pointerId: e.pointerId}; return; }
    gesture = {...base, spec};
  }

  let linkDown = null;
  /** Opens a note's link in a new tab, with no access back to this page (noopener); only http and https addresses get here. */
  function openNoteLink(href) {
    if (!/^https?:\/\//i.test(href)) return;
    try { svg.ownerDocument.defaultView?.open(href, '_blank', 'noopener,noreferrer'); } catch { /* blocked popup */ }
  }
  function onPointerDown(e) {
    lastPointerType = e.pointerType || 'mouse'; lastClientPos = clientPt(e);
    closeMenu({restoreFocus: false});
    svg.focus({preventScroll: true});
    pointers.set(e.pointerId, {x: e.clientX, y: e.clientY, type: e.pointerType});
    // a link in a note: opened on pointerup when the pointer did not move (the capture below sends the click to the canvas)
    linkDown = e.button === 0 && !wiring ? {href: e.target?.closest?.('[data-eevl-link]')?.getAttribute('data-eevl-link') ?? null, x: e.clientX, y: e.clientY, pointerId: e.pointerId} : null;
    try { svg.setPointerCapture(e.pointerId); } catch { /* synthetic pointer */ }
    if (pointers.size === 2) { startPinch(); e.preventDefault(); return; }
    if (pointers.size > 2) return;
    if (e.button === 2) return;
    const world = toWorld(e); lastWorld = world;
    const touch = e.pointerType === 'touch';
    if (e.button === 1 || spaceHeld) { gesture = {type: 'pan', last: {x: e.clientX, y: e.clientY}, pointerId: e.pointerId}; svg.classList.add('eev-panning'); e.preventDefault(); return; }
    if (e.button !== 0 && e.pointerType === 'mouse') return;
    if (tool === 'insert') {
      // Touch: the ghost rides TOUCH_LIFT_PX above the finger (the finger would hide it); drag to position it, lift to place.
      gesture = {type: 'place', pointerId: e.pointerId, startClient: clientPt(e), touch};
      if (touch) { lastWorld = lifted(world); renderOverlay(); }
      return;
    }
    const handle = e.target?.closest?.('[data-artwork-id][data-handle]');
    if (tool === 'select' && handle) {
      const c = doc.getComponent(handle.dataset.artworkId), item = drawings.find(item => item.c.id === c?.id);
      if (item) { gesture = {type: 'artwork-resize', pointerId: e.pointerId, startClient: clientPt(e), start: world, started: false,
        component: c, bbox: {...item.out.bbox}, handle: handle.dataset.handle, ...(isRegion(c) ? {region: regionTools.regions().find((r) => r.id === c.id)} : {})}; e.preventDefault(); return; }
    }
    if (tool === 'pick') { pickHandler?.(pickAt(world, touch), world); return; }   // host-defined click tool (FastSim probe): stays armed until Esc or another tool
    if (tool === 'erase') { gesture = {type: 'erase', pointerId: e.pointerId, touch}; eraseAt(world, touch); return; }
    if (tool === 'text') { gesture = {type: 'text', pointerId: e.pointerId, startClient: clientPt(e), touch}; return; }   // the editor opens on release: a focus taken now would be lost to the click
    if (DRAWING_TOOLS.has(tool)) {
      const freehand = freehandTool(tool);
      gesture = {type: 'drawing', kind: tool, freehand, start: snapPoint(world, e.ctrlKey ? grid : 1),
        points: [{x: 0, y: 0}], sampleGap: pxToWorld(2), started: false, pointerId: e.pointerId, startClient: clientPt(e), startTime: e.timeStamp};
      e.preventDefault();
      return;
    }
    if (tool === 'wire' || wiring) { wireDown(e, world, touch); return; }
    const hit = pickAt(world, touch);
    interactAt(hit, world);
    const longPress = () => setTimeout(() => {
      if (!gesture || gesture.moved) return;
      gesture = null;
      const seg = selectForMenu(hit);
      openContextMenu(e.clientX, e.clientY, seg);
    }, LONG_PRESS_MS);
    const start = {pointerId: e.pointerId, startClient: clientPt(e), startTime: e.timeStamp, started: false, moved: false, start: world, applied: {x: 0, y: 0}};
    if (hit?.kind === 'port') {
      gesture = {type: 'wire', pointerId: e.pointerId, startClient: clientPt(e), startTime: e.timeStamp, tracing: false, fromSelect: true,
        spec: {kind: 'port', componentId: hit.componentId, portId: hit.portId, x: hit.x, y: hit.y}};
      return;
    }
    const freeEnd = !hit || hit.kind === 'segment' ? freeEndSpec(world, touch) : null;
    if (freeEnd) { gesture = {type: 'wire', pointerId: e.pointerId, startClient: clientPt(e), startTime: e.timeStamp, tracing: false, fromSelect: true, spec: freeEnd}; return; }
    if (hit?.kind === 'junction') { gesture = {...start, type: 'junction', id: hit.id}; return; }
    if (hit?.kind === 'component') {
      const k = keyC(hit.id);
      if (e.shiftKey) {
        const next = new Set(selection), groupId = doc.getComponent(hit.id)?.params.groupId;
        const keys = groupId ? doc.state.components.filter((c) => c.params.groupId === groupId && isArtwork(registry.getType(c.type))).map((c) => keyC(c.id)) : [k];
        for (const key of keys) { if (selection.has(k)) next.delete(key); else next.add(key); }
        setSelectionKeys([...next]); gesture = {type: 'idle', pointerId: e.pointerId}; return;
      }
      const wasSelected = selection.has(k);
      if (!wasSelected) setSelectionKeys([k]);
      gesture = {...start, type: 'move', collapseTo: wasSelected && selection.size > 1 ? k : null};
      gesture.timer = touch ? longPress() : 0;
      return;
    }
    if (hit?.kind === 'segment' || hit?.kind === 'vertex') {
      const k = keyW(hit.wireId);
      if (e.shiftKey) { const next = new Set(selection); next.has(k) ? next.delete(k) : next.add(k); setSelectionKeys([...next]); gesture = {type: 'idle', pointerId: e.pointerId}; return; }
      if (!(selection.size === 1 && selection.has(k))) setSelectionKeys([k]);
      gesture = {...start, type: 'wireedit', kind: hit.kind, wireId: hit.wireId, index: hit.kind === 'segment' ? hit.segment : hit.index, horiz: hit.horiz};
      gesture.timer = touch ? longPress() : 0;
      return;
    }
    // empty canvas
    if (touch) { gesture = {type: 'pan', last: {x: e.clientX, y: e.clientY}, pointerId: e.pointerId, moved: false, clearOnTap: !e.shiftKey, startClient: clientPt(e)}; gesture.timer = longPress(); return; }
    gesture = {type: 'marquee', pointerId: e.pointerId, start: world, current: world, startClient: clientPt(e), started: false, additive: e.shiftKey};
  }

  function onPointerMove(e) {
    if (pointers.has(e.pointerId)) pointers.set(e.pointerId, {x: e.clientX, y: e.clientY, type: e.pointerType});
    const world = toWorld(e); lastWorld = world; lastClientPos = clientPt(e);
    if (gesture?.type === 'pinch') { updatePinch(); return; }
    const touch = e.pointerType === 'touch';
    if (!gesture) {
      if (tool === 'insert') { renderOverlay(); return; }
      if (touch || DRAWING_TOOLS.has(tool)) return;
      if (wiring) { updateWiringCursor(world, false); return; }
      if (tool === 'wire') {
        const tg = targetAt(world, false);
        const hp = tg?.kind === 'port' ? {componentId: tg.componentId, portId: tg.portId} : null;
        const portChanged = (hp?.componentId + '.' + hp?.portId) !== (hoverPort?.componentId + '.' + hoverPort?.portId);
        hoverTarget = tg;
        if (portChanged) { hoverPort = hp; render(); } else renderOverlay();
        return;
      }
      const hit = pickAt(world, false);
      const hp = hit?.kind === 'port' ? {componentId: hit.componentId, portId: hit.portId} : null;
      const hc = hit?.kind === 'component' ? hit.id : hp ? hp.componentId : null;
      const changed = (hp?.componentId + '.' + hp?.portId) !== (hoverPort?.componentId + '.' + hoverPort?.portId) || hc !== hoverComp;
      hoverPort = hp; hoverComp = hc;
      svg.dataset.hover = cursorFor(hit); svg.classList.toggle('eev-over-port', !!hp);
      if (changed) render();
      return;
    }
    if (e.pointerId !== gesture.pointerId) return;
    const dxPx = gesture.startClient ? e.clientX - gesture.startClient.x : 0, dyPx = gesture.startClient ? e.clientY - gesture.startClient.y : 0;
    const farEnough = isDrag({distPx: Math.hypot(dxPx, dyPx), ms: gesture.startTime !== undefined ? e.timeStamp - gesture.startTime : Infinity, pointerType: e.pointerType});
    if (farEnough && gesture.timer !== undefined) { gesture.moved = true; clearTimeout(gesture.timer); }
    const g = gesture;
    const begin = () => { g.started = true; g.moved = true; stack.breakCoalescing(); g.depth = stack.undoDepth; };
    const total = () => snapPoint({x: world.x - g.start.x, y: world.y - g.start.y}, grid);
    switch (g.type) {
      case 'pan': {
        if (farEnough) g.moved = true;
        const r = rectOf();
        vb = panBy(vb, (e.clientX - g.last.x) * vb.w / r.width, (e.clientY - g.last.y) * vb.h / r.height);
        g.last = {x: e.clientX, y: e.clientY}; applyViewBox(); break;
      }
      case 'place':
        if (g.touch) { lastWorld = lifted(world); renderOverlay(); }
        break;
      case 'erase': eraseAt(world, touch); break;
      case 'drawing':
        if (farEnough) g.started = true;
        collectDrawingPoint(g, world, false, e.shiftKey, e.ctrlKey);
        renderOverlay();
        break;
      case 'artwork-resize': {
        if (!g.started) { if (!farEnough) break; g.started = true; stack.begin('artwork-resize'); }
        if (g.region) { const dd = snapPoint({x: world.x - g.start.x, y: world.y - g.start.y}, grid); attempt(() => regionTools.applyResize(g.region.id, g.region, g.handle, dd.x, dd.y)); break; }   // Região SEP: a borda anda, os membros ficam
        const target = snapPoint(world, e.ctrlKey ? grid : 1);
        const local = localArtworkPoint(g.component, target);
        const patch = resizeArtworkParams(g.component, g.bbox, g.handle, local, e.shiftKey);
        const schema = registry.getType(g.component.type).params;
        if (Object.entries(patch).some(([key,value]) => !schema[key] || (schema[key].type === 'number' && (!Number.isFinite(value) || value < schema[key].min || value > schema[key].max)) || (schema[key].validate && !schema[key].validate(value)))) break;
        attempt(() => {
          if (g.component.params.text !== undefined && g.handle === 'w') {
            const x = (g.component.params.width || g.bbox.w) - patch.width;
            const y = 0;
            const anchor = transformPoint({x,y}, g.component.rotation, g.component.mirror, g.component.position), current = doc.getComponent(g.component.id).position;
            stack.moveComponents([g.component.id], Math.round(anchor.x) - current.x, Math.round(anchor.y) - current.y);
            delete patch.x; delete patch.y;
          }
          for (const [key,value] of Object.entries(patch)) stack.setParam(g.component.id,key,value);
        });
        break;
      }
      case 'move': {
        if (!g.started) { if (!farEnough) break; begin(); }
        const ids = selectedComponents();
        const onlyArtwork = ids.length && ids.every((id) => isArtwork(registry.getType(doc.getComponent(id).type))) && !selectedWires().length;
        let d = total();
        if (onlyArtwork) {
          const first = g.artworkAnchor ??= {...doc.getComponent(ids[0]).position};
          const target = snapPoint({x:first.x+world.x-g.start.x,y:first.y+world.y-g.start.y}, e.ctrlKey || ids.some((id) => isRegion(doc.getComponent(id))) ? grid : 1);   // a região e seus membros andam na grade
          d = {x:target.x-first.x,y:target.y-first.y};
        }
        const inc = {x: d.x - g.applied.x, y: d.y - g.applied.y};
        if ((inc.x || inc.y) && ids.length) { attempt(() => stack.moveComponents(regionTools.withMembers(ids), inc.x, inc.y)); g.applied = d; }
        if (!onlyArtwork) updateDropPreview(ids, world);
        break;
      }
      case 'junction': {
        if (!g.started) { if (!farEnough) break; begin(); }
        const d = total(), inc = {x: d.x - g.applied.x, y: d.y - g.applied.y};
        if (inc.x || inc.y) { if (attempt(() => stack.moveJunction(g.id, inc.x, inc.y)) !== undefined) g.applied = d; }
        break;
      }
      case 'wireedit': {
        if (g.dead) break;
        if (!g.started) { if (!farEnough) break; begin(); }
        const d = total(), inc = {x: d.x - g.applied.x, y: d.y - g.applied.y};
        let idx;
        if (g.kind === 'segment') { const n = g.horiz ? inc.y : inc.x; if (!n) break; idx = attempt(() => stack.moveWireSegment(g.wireId, g.index, n)); }
        else { if (!inc.x && !inc.y) break; idx = attempt(() => stack.moveWireVertex(g.wireId, g.index, inc.x, inc.y)); }
        if (idx === undefined) break;
        g.applied = d;
        if (idx < 0) g.dead = true; else g.index = idx;
        break;
      }
      case 'marquee':
        if (!g.started && farEnough) g.started = true;
        g.current = world; renderOverlay(); break;
      case 'wire': {
        if (g.activeAtDown) { if (wiring) updateWiringCursor(world, touch); break; }
        if (!g.tracing) {
          if (!farEnough) break;
          g.tracing = true; startWiring(g.spec, {fromSelect: !!g.fromSelect, tracing: true});
        }
        appendTrace(wiring.trace, world, pxToWorld(3));
        updateWiringCursor(world, touch);
        break;
      }
      default: break;
    }
  }

  function onPointerUp(e) {
    pointers.delete(e.pointerId);
    const link = linkDown; linkDown = null;
    if (link?.href && link.pointerId === e.pointerId && Math.hypot(e.clientX - link.x, e.clientY - link.y) < 5) openNoteLink(link.href);
    try { svg.releasePointerCapture(e.pointerId); } catch { /* not captured */ }
    lastClientPos = clientPt(e);
    const g = gesture;
    if (g?.type === 'pinch') { if (pointers.size < 2) { gesture = null; } return; }
    if (!g || e.pointerId !== g.pointerId) return;
    clearTimeout(g.timer); gesture = null; svg.classList.remove('eev-panning');
    const world = toWorld(e), touch = e.pointerType === 'touch';
    switch (g.type) {
      case 'text':
        if (Math.hypot(e.clientX - g.startClient.x, e.clientY - g.startClient.y) < 12) textAt(world, touch, e.ctrlKey);
        break;
      case 'drawing': completeDrawing(g, world, e); break;
      case 'place':
        if (g.touch && insertConfirm) { lastWorld = lifted(world); renderOverlay(); }   // only positions the ghost: Place confirms
        else if (g.touch) place(lifted(world), e.shiftKey);
        else if (Math.hypot(e.clientX - g.startClient.x, e.clientY - g.startClient.y) < 12) place(world, e.shiftKey);
        break;
      case 'artwork-resize':
        if (g.started) {
          stack.commit(); notifyEditing();
          if (g.region) try { regionTools.assertNoNesting(); } catch (err) { if (!(err instanceof EditorError)) throw err; stack.undo(); say(err.message); }
        }
        break;
      case 'move':
        if (g.started) {
          const ids = selectedComponents();
          const noRegion = ids.length && ids.every((id) => !isRegion(doc.getComponent(id)));
          const plan = noRegion ? regionTools.dropPlan(ids, world) : {status: 'none', ids: []};
          clearDropPreview();
          if (plan.status === 'refused') {   // incompatível com a região de destino: o movimento é cancelado e o componente volta ao lugar
            stack.breakCoalescing(); stack.undo();
            say(transferRefused(plan), 'error');
            break;
          }
          if (plan.status === 'transfer') {
            // mover e mudar de região são UM passo de desfazer: o movimento (já aplicado durante o arraste) é refeito numa só transação com a associação
            const prev = regionTools.regions().find((r) => r.members.includes(plan.ids[0]))?.id ?? '', total = {...g.applied};
            stack.breakCoalescing(); if (stack.undoDepth > g.depth) stack.undo();
            const done = attempt(() => stack.transaction('mover e associar à região', (s) => {
              s.moveComponents(regionTools.withMembers(ids), total.x, total.y); s.joinPortsToWires(ids); regionTools.applyDrop(s, plan); regionTools.assertNoNesting(); return true;
            }));
            if (done) { detourAttached(ids); setActiveRegion(plan.to); say(regionMessage({code: plan.to ? 'joined' : 'left', component: plan.ids.join(', '), region: plan.to ?? prev}, langNow())); }
            break;
          }
          if (ids.length) { attempt(() => stack.joinPortsToWires(ids)); detourAttached(ids); }
          stack.breakCoalescing();
          // uma região não pode acabar dentro de outra: o movimento é desfeito e o motivo aparece (mover também não transfere membros)
          try {
            regionTools.assertNoNesting();
            if (plan.status === 'unchanged' && plan.to) setActiveRegion(plan.to);   // soltar dentro da região é interagir com ela
            if (plan.status === 'ambiguous') say(regionMessage({code: 'drop-ambiguous'}, langNow())); else done('status.moved');
          } catch (err) { if (!(err instanceof EditorError)) throw err; stack.undo(); say(err.message); }
        }
        else if (g.collapseTo && !e.shiftKey) setSelectionKeys([g.collapseTo]);
        break;
      case 'wireedit': case 'junction':
        if (g.started) { if (g.type === 'wireedit') { attempt(() => stack.joinFreeEnds([g.wireId])); detourWire(g.wireId); } stack.breakCoalescing(); done('status.moved'); }
        break;
      case 'marquee': {
        if (g.started) {
          const rect = rectFromPoints(g.start, g.current);
          // A backdrop surrounding the selection should stay put unless the marquee encloses it.
          const backdrops = new Set(drawings.filter(({behind}) => behind).map(({c}) => c.id));
          const components = scene.components.filter(({id, bbox: b}) => !backdrops.has(id)
            || (pointInRect(b, rect) && pointInRect({x: b.x + b.w, y: b.y + b.h}, rect)));
          const keys = marqueeSelect({...scene, components}, rect);
          setSelectionKeys(g.additive ? [...selection, ...keys] : keys);
        } else if (!g.additive) setSelectionKeys([]);
        else render();
        break;
      }
      case 'pan': if (!g.moved && g.clearOnTap) setSelectionKeys([]); break;
      case 'wire': {
        if (g.activeAtDown) { if (wiring) wiringClick(world, e, touch); break; }
        if (!g.tracing) {
          if (g.fromSelect) { startWiring(g.spec, {fromSelect: true, time: e.timeStamp, client: clientPt(e)}); break; }   // click on a pin / free end of the select tool: click-click wiring
          if (isDoubleClick(lastFinish, {t: e.timeStamp, x: e.clientX, y: e.clientY})) break;   // second click of a finishing double click
          startWiring(g.spec, {time: e.timeStamp, client: clientPt(e)});
          break;
        }
        const tg = targetAt(world, touch, g.spec.kind === 'port' ? g.spec : null);
        if (tg) { wiring.target = tg; finishWiring(tg); }
        else if (wiring.fromSelect) { say(t('status.wireCancelled')); wiring = null; render(); }
        else {   // released on empty canvas: the trace becomes fixed corners and wiring continues click by click
          const p = freeSpec(world);
          wiring.fixed = tracePath(wiring, specPos(p)).slice(1);
          wiring.tracing = false; wiring.trace = []; wiring.target = null; wiring.cursor = world;
          wiring.lastClick = {t: e.timeStamp, x: e.clientX, y: e.clientY};
          renderOverlay();
        }
        break;
      }
      default: break;
    }
    if (!gesture) renderOverlay();
  }
  function onPointerCancel(e) {
    pointers.delete(e.pointerId);
    if (gesture && (gesture.pointerId === e.pointerId || gesture.type === 'pinch')) { cancelGesture(); svg.classList.remove('eev-panning'); render(); }
  }

  // pinch (two pointers): zoom about the midpoint and pan with it
  function pinchState() { const [a, b] = [...pointers.values()]; return {mid: {x: (a.x + b.x) / 2, y: (a.y + b.y) / 2}, dist: Math.hypot(a.x - b.x, a.y - b.y) || 1}; }
  function startPinch() { cancelGesture(); gesture = {type: 'pinch', ...pinchState()}; gesture.pointerId = -1; render(); }
  function updatePinch() {
    const s = pinchState(), r = rectOf();
    const w = clientToWorld(vb, r, gesture.mid.x, gesture.mid.y);
    vb = zoomAt(vb, s.dist / gesture.dist, w.x, w.y, ZOOM_LIMITS);
    vb = panBy(vb, (s.mid.x - gesture.mid.x) * vb.w / r.width, (s.mid.y - gesture.mid.y) * vb.h / r.height);
    gesture.mid = s.mid; gesture.dist = s.dist; applyViewBox();
  }
  function onWheel(e) {
    e.preventDefault();
    const scale = e.deltaMode === 1 ? 0.05 : e.deltaMode === 2 ? 1 : 0.0016;
    const f = Math.exp(-Math.max(-300, Math.min(300, e.deltaY)) * scale);
    zoomView(f, toWorld(e));
  }
  function onContextMenu(e) {
    e.preventDefault();
    if (tool === 'insert') { if (lastPointerType !== 'touch') rotateGhost(); return; }   // right-click rotates the ghost, never a menu
    if (tool === 'wire' && lastPointerType === 'touch') return;                          // long-press while wiring: no menu
    if (DRAWING_TOOLS.has(tool)) return;
    if (wiring) { cancelWiring(); return; }
    const seg = selectForMenu(pickAt(toWorld(e), false, {portRadius: 0, wireTol: pxToWorld(6)}));
    openContextMenu(e.clientX, e.clientY, seg);
  }
  function onDblClick(e) {
    if (tool !== 'select') return;
    const hit = pickAt(toWorld(e), false, {portRadius: 0, wireTol: 0});
    if (onWireOpen && hit?.kind !== 'component') {
      const on = pickAt(toWorld(e), false, {portRadius: 0, wireTol: pxToWorld(6)});
      if ((on?.kind === 'segment' || on?.kind === 'vertex') && onWireOpen(on.wireId)) return;
    }
    if (!hit) { openNoteEditor({world: toWorld(e), snapToGrid: e.ctrlKey}); return; }
    if (hit.kind !== 'component') return;
    if (isNote(hit.id)) editNote(hit.id); else editParams(hit.id);
  }

  // ---------- keyboard ----------
  function cycle(dir) {
    const ids = doc.state.components.map((c) => c.id);
    if (!ids.length) return;
    const cur = selectedComponents()[0], i = cur ? ids.indexOf(cur) : -1;
    setSelectionKeys([keyC(ids[(i + dir + ids.length) % ids.length])]);
  }
  function onKeyDown(e) {
    if (e.key === ' ' && !e.ctrlKey && !e.metaKey) { spaceHeld = true; svg.classList.add('eev-space'); e.preventDefault(); return; }
    const action = keyToAction(e, {tool});
    if (!action) return;
    // Let the browser dispatch paste so the system clipboard can be inspected.
    if (action === 'paste') return;
    e.preventDefault();
    switch (action) {
      case 'undo': doUndo(); break;
      case 'redo': doRedo(); break;
      case 'copy': doCopy(); break;
      case 'cut': doCut(); break;
      case 'paste': doPaste(); break;
      case 'duplicate': doDuplicate(); break;
      case 'select-all': setSelectionKeys([...doc.state.components.map((c) => keyC(c.id)), ...doc.state.wires.map((w) => keyW(w.id))]); break;
      case 'delete': if (wiring) wiringBackspace(); else doDelete(); break;
      case 'rotate': if (tool === 'insert') rotateGhost(); else doRotate(); break;
      case 'rotate-45': if (tool === 'insert') rotateGhost45(); else doRotate45(); break;
      case 'mirror': if (tool === 'insert') mirrorGhost(); else doMirror(); break;
      case 'flip-vertical': if (tool === 'insert') flipGhost(); else doFlipVertical(); break;
      case 'wire-finish': if (wiring) finishWiring(wiring.target ?? freeSpec(wiring.cursor)); break;
      case 'fit': fit(); break;
      case 'zoom-in': zoomCentered(1.25); break;
      case 'zoom-out': zoomCentered(1 / 1.25); break;
      case 'context-menu': { const p = selectionAnchorClient(); openContextMenu(p.x, p.y); break; }
      case 'tool-wire': setTool('wire'); break;
      case 'tool-select': setTool('select'); break;
      case 'tool-erase': setTool('erase'); break;
      case 'tool-text': setTool('text'); break;
      case 'select-next': cycle(1); break;
      case 'select-prev': cycle(-1); break;
      case 'place': place(lastWorld ?? {x: vb.x + vb.w / 2, y: vb.y + vb.h / 2}); break;
      case 'cancel':
        if (wiring) { cancelGesture(); cancelWiring(); }
        else if (gesture) { cancelGesture(); render(); say(t('status.cancelled')); }
        else if (tool !== 'select') { setTool('select'); say(t('status.cancelled')); }
        else if (inspector.componentId) inspector.hide();
        else setSelectionKeys([]);
        break;
      default:
        if (action.startsWith('nudge-')) {
          const [dx, dy] = NUDGE[action.slice(6)], ids = selectedComponents();
          if (ids.length) { nudgeSelection(ids, dx * grid, dy * grid); detourAttached(ids); }   // onto a wire: joins it, like a drag
        } else if (action.startsWith('pan-')) {
          const [dx, dy] = NUDGE[action.slice(4)]; vb = panBy(vb, -dx * vb.w / 10, -dy * vb.h / 10); applyViewBox();
        }
    }
  }
  function onPaste(e) {
    if (e.target?.closest?.('input,textarea,[contenteditable]:not([contenteditable="false"])')) return;
    const items=Array.from(e.clipboardData?.items ?? []);
    const item=items.find(entry=>entry.kind==='file' && /^image\//i.test(entry.type));
    if(item && clipboardImageHandler && (!clipHas() || clipMarked)) {   // an image only wins over the editor's copy when it was copied after it
      e.preventDefault();
      const file=item.getAsFile(); if(file) clipboardImageHandler(file);
      return;
    }
    if(clipHas()) { e.preventDefault(); doPaste(); }
  }
  function onKeyUp(e) {
    if (e.key === ' ') { spaceHeld = false; svg.classList.remove('eev-space'); }
    if (e.key.startsWith('Arrow')) stack.breakCoalescing();
  }

  // ---------- wiring ----------
  const on = (el, ev, fn, opts) => { el.addEventListener(ev, fn, opts); disposers.push(() => el.removeEventListener(ev, fn, opts)); };
  const disposers = [];
  on(svg, 'pointerdown', onPointerDown); on(svg, 'pointermove', onPointerMove); on(svg, 'pointerup', onPointerUp);
  on(svg, 'click', (e) => { if (e.detail > 0 && e.target?.closest?.('[data-eevl-link]')) e.preventDefault(); });   // onPointerUp has opened it; Enter on the link (detail 0) is the browser's
  on(svg, 'pointercancel', onPointerCancel); on(svg, 'wheel', onWheel, {passive: false}); on(svg, 'contextmenu', onContextMenu);
  on(svg, 'dblclick', onDblClick); on(svg, 'keydown', onKeyDown); on(svg, 'keyup', onKeyUp); on(svg, 'paste', onPaste);
  // The copy / cut / paste / duplicate / undo / select-all shortcuts also work when the focus is on the page itself or on a button (after an inspector or a note editor
  // closes, the canvas may not hold the focus): never inside a text field or the canvas (which has its own handler above)
  const pageFocus = (e) => { const t = e.target; return !e.defaultPrevented && t instanceof Element && !svg.contains(t) && !t.closest('input,textarea,select,[contenteditable]:not([contenteditable="false"])') && (t === document.body || t === document.documentElement || !!t.closest('button')); };
  on(document, 'keydown', (e) => { if (!(e.ctrlKey || e.metaKey) || !pageFocus(e)) return; const a = keyToAction(e, {tool});
    if (a === 'paste') { if (clipHas()) { e.preventDefault(); doPaste(); } return; }   // nothing of ours to paste: the page's paste event may carry an image
    if (['copy', 'cut', 'duplicate', 'undo', 'redo', 'select-all'].includes(a)) onKeyDown(e); });
  on(document, 'paste', (e) => { if (pageFocus(e)) onPaste(e); });
  on(svg, 'pointerleave', () => { if (!gesture && (hoverPort || hoverComp || hoverTarget)) { hoverPort = null; hoverComp = null; hoverTarget = null; render(); } });
  on(svg, 'blur', () => { spaceHeld = false; svg.classList.remove('eev-space'); });
  on(svg, 'eev-tool', notifyEditing);
  on(svg, 'eev-note-layout', updateNoteBounds);
  let displayLayoutFrame = null;
  on(document, 'eev-display-layout', () => {
    if (displayLayoutFrame !== null) return;
    displayLayoutFrame = requestAnimationFrame(() => { displayLayoutFrame = null; if (!destroyed) render(); });
  });
  on(container, 'eev-inspector-close', () => svg.focus({preventScroll: true}));
  // Every event (including those inside a transaction: commit() emits none) re-renders; selection is pruned first.
  const unsub = stack.subscribe(({inTransaction}) => {
    if (renameFollow) {   // selection follows a rename (and its rollback) done by the inspector
      const {from, to} = renameFollow;
      if (selection.has(keyC(from)) && doc.getComponent(to) && !doc.getComponent(from)) selection = new Set([...selection].map((k) => (k === keyC(from) ? keyC(to) : k)));
      else if (selection.has(keyC(to)) && doc.getComponent(from) && !doc.getComponent(to)) selection = new Set([...selection].map((k) => (k === keyC(to) ? keyC(from) : k)));
    }
    setSelectionKeys([...selection], {silent: true});
    inspector.refresh();
    if (!inTransaction) notifyEditing();
    // Subcommands render immediately, but undo/redo become available only after commit.
    else if (!pendingEditingRefresh) {
      pendingEditingRefresh = true;
      queueMicrotask(() => {
        pendingEditingRefresh = false;
        notifyEditing();
      });
    }
  });
  let ro = null;
  if (typeof ResizeObserver === 'function') { ro = new ResizeObserver(() => {
    const {width, height} = rectOf();
    if (width <= 1 || height <= 1) return;
    if (automatic) fitInitial();
    else applyViewBox();
  }); ro.observe(container); }

  restoreArtworkDefaults();
  applyViewBox(); render(); say(t('status.ready'));

  return {
    svg, inspector,
    get tool() { return tool; },
    setTool, getTool: () => tool,
    getActiveRegion: () => activeRegion, setActiveRegion,
    getDrawingProperties, setDrawingProperties, getArtworkStyle: getDrawingProperties, setArtworkStyle: setDrawingProperties,
    /** `base`: {kind: params} of what is drawn in a special view (the symbol of a block), with choices of its own; null: back to the person's defaults. */
    setArtworkBase(base) { artworkBase = base; artworkDefaults = base ? new Map() : ownArtworkDefaults; notifyEditing(); }, hasArtworkBase: () => artworkBase !== null,
    getSelectedArtwork: selectedArtwork, addImage,
    setClipboardImageHandler(handler) { clipboardImageHandler = handler; },
    getSelection: () => [...selection],
    canEdit,
    /** True while components are selected in the Select tool (the toolbar then offers rotate / mirror, as while placing). */
    hasSelection() {
      if (tool === 'select') return selectedComponents().length > 0;
      // Drawing / text tools stay armed after a drawing is placed: the new item is selected, so its tools show right away.
      return (tool === 'text' || DRAWING_TOOLS.has(tool)) && selectedArtwork().length > 0;
    },
    subscribeEditing(listener) {
      editingListeners.add(listener);
      return () => editingListeners.delete(listener);
    },
    addContextMenuProvider(provider) { contextProviders.add(provider); return () => contextProviders.delete(provider); },
    setSelection: (keys) => setSelectionKeys(keys),
    scriptText, setScriptText, scriptOf: (role) => scriptOf(role)?.id ?? null,
    selectComponents: (ids) => setSelectionKeys(ids.map(keyC)),
    getViewBox: () => ({...vb}), getGridSize: () => grid, setViewBox(v) { vb = {...v}; applyViewBox(); },
    fit, fitInitial, zoomBy: (f) => zoomCentered(f), zoomAt: (f, x, y) => zoomView(f, {x, y}),
    editParams, openContextMenu, closeMenu,
    /** Net under a client point (wire segment, vertex or junction): {netId, wireId|null} (netId from doc.nets()) or null. */
    pickWire(clientX, clientY) {
      const hit = pickTarget(scene, clientToWorld(vb, rectOf(), clientX, clientY), {portRadius: 0, wireTol: pxToWorld(6)});
      if (!hit) return null;
      const wireId = hit.wireId ?? null;
      const net = doc.nets().find((n) => (wireId ? n.wires.includes(wireId) : hit.kind === 'junction' && n.junctions.includes(hit.id)));
      return net ? {netId: net.id, wireId} : null;
    },
    /** Move the selected components by whole grid cells (touch nudge pad). */
    nudge(dx, dy) {
      if (tool === 'insert' && insertConfirm) { lastWorld = snapPoint({x: (lastWorld?.x ?? 0) + dx * grid, y: (lastWorld?.y ?? 0) + dy * grid}, grid); renderOverlay(); return; }
      const ids = selectedComponents(); if (ids.length) { nudgeSelection(ids, dx * grid, dy * grid); detourAttached(ids); }
    },
    /** Confirmed (touch) insertion: place the waiting ghost / drop it. */
    isConfirming: () => tool === 'insert' && insertConfirm,
    confirmInsert() { if (tool === 'insert' && insertConfirm) place(lastWorld ?? {x: vb.x + vb.w / 2, y: vb.y + vb.h * 0.3}); },
    cancelInsert() { if (tool === 'insert') { setTool('select'); say(t('status.cancelled')); } },
    rotate: () => (tool === 'insert' ? rotateGhost() : doRotate()), mirror: () => (tool === 'insert' ? mirrorGhost() : doMirror()),
    rotate45: () => (tool === 'insert' ? rotateGhost45() : doRotate45()), flipVertical: () => (tool === 'insert' ? flipGhost() : doFlipVertical()), remove: doDelete, duplicate: doDuplicate,
    /** Diagnostics: placement ghost state and whether a wire is being drawn. */
    getGhost: () => {
      if (!insertType) return {type: null, rotation: ghostRot, mirror: ghostMirror};
      const {type, pos: position} = ghostPlan(lastWorld ?? {x: vb.x + vb.w / 2, y: vb.y + vb.h / 2}), d = registry.getType(type);
      return {type, rotation: ghostRot, mirror: ghostMirror, tilt: ghostTilt, position, pivot: transformPoint(pivotOf(d), ghostRot, ghostMirror, position)};
    }, isWiring: () => !!wiring, undo: doUndo, redo: doRedo,
    /** Wire two ports like the wire tool does (route + validate + addWire). Returns true on success. */
    connect, refresh: render,
    /** Test/diagnostic helpers (no mutation). */
    worldToClient: (x, y) => { const p = worldToClient(vb, rectOf(), x, y); return p; },
    getScene: () => ({ports: scene.ports.map((p) => ({...p})), components: scene.components.map((c) => ({...c, bbox: {...c.bbox}})), wires: scene.wires.map((w) => ({id: w.id, points: w.points.map((p) => ({...p}))})), junctions: scene.junctions.map((j) => ({...j}))}),
    destroy() {
      if (destroyed) return;
      cancelGesture(); closeMenu({restoreFocus: false});
      destroyed = true; unsub(); editingListeners.clear(); contextProviders.clear(); ro?.disconnect(); for (const d of disposers) d();
      clearTimeout(toolHintTimer); closeNoteEditor(); inspector.destroy(); svg.remove(); status.remove(); toolHint.remove(); container.classList.remove('eev-host');
    }
  };
}
