import { strokeIcon } from '../ui/icons.js?v=1.1.107';
import { createSizePicker } from '../size-picker.js?v=1.1.87';
import { COLORS, TOOLS, toolPreferences, TEXT_SIZES, createAnnotationState, normalizeDocument, ANNOTATION_VIEWBOX, ANNOTATION_LIMITS } from './core.js?v=1.1.87';

import { ANNOTATION_LABELS as LABELS } from './messages.js?v=1.1.87';
import { createAnnotationRenderer } from './renderer.js?v=1.1.87';
export { ANNOTATION_LABELS } from './messages.js?v=1.1.87';
const clamp = n => Math.max(0, Math.min(1, n));
let paletteId = 0;
const icon = (name, document) => strokeIcon(name, { document, className: 'presenter-tool-icon' });

// The document belongs to the host viewport, not to underlying code or data.
// The caller changes context only for a different overlay session, not content edits.
export function createAnnotations({host, toolbar, lang = 'pt-BR', onChange = () => {}, onAction = () => {}, onUndo, onPointer = () => {}}) {
  if (!host || !toolbar) throw new TypeError('host and toolbar are required');
  const document = host.ownerDocument, source = document.defaultView;
  const { width, height } = ANNOTATION_VIEWBOX;
  const { svgElement, renderItem, textElement } = createAnnotationRenderer(document);
  let destroyed = false;
  const listeners = [], inputListeners = [];
  const listen = (node, type, handler) => {
    node.addEventListener(type, handler);
    (node === input ? inputListeners : listeners).push(() => node.removeEventListener(type, handler));
  };
  const clearInputListeners = () => { for (const unbind of inputListeners.splice(0)) unbind(); };
  const state = createAnnotationState();
  let language = LABELS[lang] ? lang : 'pt-BR';
  let tool = 'pointer', ink = COLORS[4], marker = COLORS[0], gesture = null, input = null, context = null;
  let colorByTool = toolPreferences().colors, textSize = 24;
  let pendingTool = null;
  const previousPosition = host.style.position;
  const positionedHost = source.getComputedStyle(host).position === 'static';
  if (positionedHost) host.style.position = 'relative';
  const surface = svgElement('svg');
  surface.classList.add('presenter-annotation-surface');
  surface.setAttribute('viewBox', `0 0 ${width} ${height}`);
  surface.setAttribute('preserveAspectRatio', 'none');
  surface.setAttribute('tabindex', '0');
  surface.setAttribute('role', 'application');
  const drawings = svgElement('g'); surface.append(drawings);
  host.append(surface);
  toolbar.classList.add('presenter-annotation-toolbar');
  const controls = document.createElement('span');
  controls.className = 'presenter-annotation-controls';
  toolbar.append(controls);
  const status = document.createElement('span'); status.setAttribute('role', 'status'); status.className = 'presenter-annotation-status'; toolbar.append(status);
  let pointer = null;
  function paintPointer(p) {
    pointer = p;
    let dot = surface.querySelector('.presenter-pointer');
    if (!p) { dot?.remove(); return; }
    if (!dot) { dot = svgElement('circle'); dot.classList.add('presenter-pointer'); dot.setAttribute('r', '12'); dot.setAttribute('fill', '#ef444466'); dot.setAttribute('stroke', '#ef4444'); dot.setAttribute('stroke-width', '2'); dot.setAttribute('pointer-events', 'none'); surface.append(dot); }
    dot.setAttribute('fill', `${colorByTool.pointer}66`); dot.setAttribute('stroke', colorByTool.pointer);
    dot.setAttribute('cx', p.x * width); dot.setAttribute('cy', p.y * height);
  }
  function announceLimit() { status.textContent = LABELS[language].limit; }
  const buttons = new Map();
  function button(key, action) {
    const el = document.createElement('button'); el.type = 'button'; el.dataset.annotationAction = key;
    el.append(icon(key, document)); listen(el, 'click', action); controls.append(el); buttons.set(key, el); return el;
  }
  TOOLS.filter(name => name !== 'eraser').forEach(name => button(name, () => setTool(name)));
  const sizeButton = document.createElement('button'); sizeButton.type='button'; sizeButton.dataset.annotationAction='size'; controls.append(sizeButton);
  const sizePicker = createSizePicker({button:sizeButton,options:TEXT_SIZES.map((value,i)=>({value,label:()=>LABELS[language].sizes[i]})),value:textSize,label:()=>LABELS[language].size,preserveFocus:true,
    onChange(size){textSize=size;updateDraftSize();onAction({type:'text-size',size});}});
  const palettes = {};
  for (const kind of ['active']) {
    const group = document.createElement('span'); group.className = 'presenter-annotation-palette'; group.setAttribute('role', 'group');
    controls.append(group);
    const toggle = document.createElement('button'); toggle.type = 'button'; toggle.className = 'presenter-palette-toggle'; toggle.dataset.paletteToggle = kind;
    toggle.setAttribute('aria-haspopup', 'dialog'); toggle.setAttribute('aria-expanded', 'false'); const ball = document.createElement('span'); ball.className = 'presenter-color-ball'; ball.setAttribute('aria-hidden', 'true'); toggle.append(ball);
    const panel = document.createElement('div'); panel.className = 'presenter-palette-panel'; panel.id = `presenter-colors-${++paletteId}`; panel.hidden = true; panel.setAttribute('role', 'dialog');
    toggle.setAttribute('aria-controls', panel.id);
    const label = document.createElement('strong'); panel.append(label);
    const swatches = document.createElement('div'); swatches.className = 'presenter-palette-swatches'; panel.append(swatches);
    group.append(toggle, panel);
    listen(toggle, 'click', () => {
      const show = panel.hidden; closePalettes();
      if (show) {
        panel.hidden = false; toggle.setAttribute('aria-expanded', 'true'); panel.style.left = '0px';
        const rect = panel.getBoundingClientRect();
        if (rect.right > source.innerWidth - 8) panel.style.left = `${source.innerWidth - 8 - rect.right}px`;
        palettes[kind].buttons.find(el => el.getAttribute('aria-pressed') === 'true')?.focus();
      }
    });
    palettes[kind] = {group, label, panel, toggle, buttons: COLORS.map((color, i) => {
      const el = document.createElement('button'); el.type = 'button'; el.className = 'presenter-annotation-color'; el.style.backgroundColor = color;
      listen(el, 'click', () => { colorByTool[tool] = color; ink = color; marker = colorByTool.highlight; updateControls(); closePalettes(); toggle.focus(); onAction({type:'color', tool, color}); });
      listen(el, 'keydown', e => {
        const keys = ['ArrowLeft', 'ArrowRight', 'Home', 'End']; if (!keys.includes(e.key)) return;
        e.preventDefault(); const n = e.key === 'Home' ? 0 : e.key === 'End' ? COLORS.length - 1 : (i + (e.key === 'ArrowRight' ? 1 : COLORS.length - 1)) % COLORS.length;
        palettes[kind].buttons[n].focus();
      });
      swatches.append(el); return el;
    })};
  }
  const separator = document.createElement('span'); separator.className = 'presenter-tool-separator'; separator.setAttribute('aria-hidden', 'true'); controls.append(separator);
  button('eraser', () => setTool('eraser')); button('undo', undo); button('clear', clear);
  function closePalettes() { for (const p of Object.values(palettes)) { p.panel.hidden = true; p.toggle.setAttribute('aria-expanded', 'false'); } }
  const outside = e => { if (!controls.contains(e.target)) closePalettes(); };
  listen(document, 'pointerdown', outside);
  function updateControls() {
    const t = LABELS[language]; surface.setAttribute('aria-label', t.surface); surface.dataset.tool = tool;
    const shortcuts = {pointer:'Esc', pen:'P', highlight:'H', line:'L', arrow:'A', box:'B', circle:'C', text:'T', eraser:'E', undo:'Ctrl+Z', clear:'Del'};
    for (const [name, el] of buttons) { el.title = name === 'size' ? `${t.size}: ${t.sizes[TEXT_SIZES.indexOf(textSize)]}` : `${t[name]} (${shortcuts[name]})`; el.setAttribute('aria-label', name === 'size' ? el.title : t[name]); if (TOOLS.includes(name)) el.setAttribute('aria-pressed', String(name === tool)); }
    sizePicker.setValue(textSize);
    const palette = palettes.active, color = tool === 'highlight' ? marker : ink;
    palette.toggle.disabled = tool === 'eraser';
    palette.group.setAttribute('aria-label', t.palette); palette.label.textContent = t.palette;
    palette.panel.setAttribute('aria-label', t.palette); palette.toggle.title = t.palette; palette.toggle.setAttribute('aria-label', t.palette);
    palette.toggle.style.setProperty('--annotation-selected-color', color);
    palette.buttons.forEach((el, i) => { el.setAttribute('aria-label', `${t.palette}: ${t.colors[i]}`); el.setAttribute('aria-pressed', String(COLORS[i] === color)); });
    if (input) input.setAttribute('aria-label', t.input); if (status.textContent) status.textContent = t.limit;
  }
  function render() {
    const elements = state.get().flatMap((item, index) => {
      const element = renderItem(item); element.dataset.annotationIndex = String(index);
      if (tool !== 'eraser' || item.type === 'text') return [element];
      // A transparent stroke gives mouse and touch a generous hit area without
      // changing the drawing. Later objects remain above earlier objects.
      const hit = element.cloneNode(true); hit.classList.add('presenter-erase-hit');
      hit.setAttribute('stroke', 'transparent'); hit.setAttribute('stroke-width', item.type === 'highlight' ? '28' : '18');
      hit.setAttribute('pointer-events', 'stroke'); hit.setAttribute('aria-hidden', 'true');
      return [element, hit];
    });
    drawings.replaceChildren(...elements, ...(gesture ? [renderItem(gesture.item)] : [])); paintPointer(pointer);
  }
  function changed(action) { status.textContent = ''; render(); onChange(state.get()); onAction({type:action, context}); }
  function undo() { if (destroyed) return; if (typeof onUndo === 'function') { onUndo(); return; } if (state.undo()) changed('undo'); }
  function clear() { if (destroyed) return; if (state.clear()) changed('clear'); }
  function cancelGesture() { if (!gesture) return; const id = gesture.pointerId; gesture = null; if (surface.hasPointerCapture(id)) surface.releasePointerCapture(id); render(); }
  function setTool(value) { if (destroyed || !TOOLS.includes(value)) return; finishText(); closePalettes(); cancelGesture(); paintPointer(null); onPointer(null); tool = value; pendingTool = {tool, time:source.performance.now()}; ink = colorByTool[tool]; marker = colorByTool.highlight; updateControls(); render(); onAction({type:'tool', tool}); }
  function point(event) { const r = surface.getBoundingClientRect(); return {x:clamp((event.clientX-r.left)/(r.width || 1)), y:clamp((event.clientY-r.top)/(r.height || 1))}; }
  function finishText(returnPointer = false) {
    if (!input) return;
    const current = input; input = null; clearInputListeners(); const value = current.textContent; const position = current.annotationPoint; current.parentNode.remove();
    if (value.trim()) { if (state.add({type:'text', color:current.annotationColor, size:current.annotationSize, points:[position], text:value.slice(0,ANNOTATION_LIMITS.textLength)})) changed('add'); else announceLimit(); }
    if (returnPointer) { setTool('pointer'); surface.focus(); }
  }
  function discardText() { if (!input) return; const current = input; input = null; clearInputListeners(); current.parentNode.remove(); }
  function updateDraftSize() { if (input) { input.annotationSize = textSize; input.style.fontSize = `${textSize}px`; input.parentNode.setAttribute('height', String(textSize*1.5)); } }
  function beginText(p) {
    finishText();
    const draft = textElement({ points:[p], color:ink, size:textSize, text:'' });
    input = draft.label; input.classList.add('presenter-annotation-text'); input.contentEditable = 'plaintext-only';
    input.spellcheck = false; input.setAttribute('role', 'textbox'); input.setAttribute('aria-multiline', 'false');
    input.annotationSize = textSize; input.annotationPoint = p; input.annotationColor = ink; input.setAttribute('aria-label', LABELS[language].input);
    listen(input, 'input', () => { if (input && input.textContent.length > ANNOTATION_LIMITS.textLength) input.textContent = input.textContent.slice(0,ANNOTATION_LIMITS.textLength); });
    listen(input, 'keydown', e => { if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); finishText(true); } else if (e.key === 'Enter') { e.preventDefault(); e.stopPropagation(); finishText(); surface.focus(); } });
    listen(input, 'blur', () => finishText());
    surface.append(draft.element); input.focus();
  }
  function down(e) {
    if (e.target.closest('.presenter-annotation-text')) return;
    if (e.button !== 0 || gesture) return;
    e.preventDefault(); surface.focus();
    if (tool === 'pointer') return;
    if (tool === 'eraser') {
      const target = e.target.closest('[data-annotation-index]');
      if (target && drawings.contains(target) && state.remove(Number(target.dataset.annotationIndex))) changed('remove');
      return;
    }
    const p = point(e);
    if (tool === 'text') { beginText(p); return; }
    const item = {type:tool, color:tool === 'highlight' ? marker : ink, points: tool === 'pen' || tool === 'highlight' ? [p] : [p,p]};
    gesture = {pointerId:e.pointerId, item}; surface.setPointerCapture(e.pointerId); render();
  }
  function move(e) { if (!gesture && tool === 'pointer') { const p = point(e); paintPointer(p); onPointer(p); return; } if (!gesture || gesture.pointerId !== e.pointerId) return; const p = point(e), item = gesture.item; if (item.type === 'pen' || item.type === 'highlight') { if (item.points.length < ANNOTATION_LIMITS.pointsPerItem) item.points.push(p); else { cancelGesture(); announceLimit(); return; } } else item.points[1] = p; render(); }
  function up(e) { if (!gesture || gesture.pointerId !== e.pointerId) return; move(e); if (!gesture) return; const item = gesture.item; gesture = null; if (surface.hasPointerCapture(e.pointerId)) surface.releasePointerCapture(e.pointerId); if (state.add(item)) changed('add'); else { render(); announceLimit(); } }
  function keydown(e) {
    if (e.target.closest('input, textarea, [contenteditable]:not([contenteditable="false"])')) return;
    const key = e.key.toLowerCase();
    const openPalette = Object.values(palettes).find(p => !p.panel.hidden);
    if (key === 'escape' && openPalette) { e.preventDefault(); closePalettes(); openPalette.toggle.focus(); return; }
    if ((e.ctrlKey || e.metaKey) && !e.altKey && key === 'z') { e.preventDefault(); undo(); return; }
    if (e.ctrlKey || e.metaKey || e.altKey) return;
    const shortcuts = {p:'pen', h:'highlight', l:'line', a:'arrow', b:'box', c:'circle', t:'text', e:'eraser', escape:'pointer'};
    if (shortcuts[key]) { e.preventDefault(); setTool(shortcuts[key]); }
    else if (key === 'delete') { e.preventDefault(); clear(); }
  }
  listen(surface, 'pointerdown', down); listen(surface, 'pointermove', move); listen(surface, 'pointerup', up); listen(surface, 'pointercancel', e => { if (gesture?.pointerId === e.pointerId) cancelGesture(); }); listen(surface, 'lostpointercapture', e => { if (gesture?.pointerId === e.pointerId) cancelGesture(); });
  listen(surface, 'keydown', keydown); listen(controls, 'keydown', keydown);
  listen(surface, 'pointerleave', () => { if (tool === 'pointer') { paintPointer(null); onPointer(null); } });
  updateControls(); render();
  return {
    setContext(key) { if (key === context) return; cancelGesture(); discardText(); context = key; state.replace([]); render(); },
    setDocument(items) { const next = normalizeDocument(items); if (!Array.isArray(items) || next.length !== items.length) { announceLimit(); return; } cancelGesture(); if (JSON.stringify(next) !== JSON.stringify(state.get())) { discardText(); state.replace(next); } render(); },
    getDocument: () => state.get(),
    setPointer: paintPointer,
    setPreferences(prefs) {
      if (!prefs) return;
      const next = toolPreferences(prefs);
      // An older broadcast must not cancel a gesture begun immediately after
      // choosing a tool. Await its acknowledgement, with a bounded fallback.
      if (pendingTool && pendingTool.tool !== next.tool && source.performance.now()-pendingTool.time < 2000) return;
      pendingTool = null;
      if (tool !== next.tool) { cancelGesture(); tool = next.tool; paintPointer(null); }
      colorByTool = next.colors; ink = next.ink; marker = next.marker; textSize = next.textSize;
      updateDraftSize(); updateControls(); render();
    },
    setLanguage(value) { language = LABELS[value] ? value : 'pt-BR'; updateControls(); },
    setTool, getTool: () => tool, undo, clear,
    destroy() { if (destroyed) return; destroyed = true; for (const unbind of listeners.splice(0)) unbind(); sizePicker.destroy(); cancelGesture(); discardText(); surface.remove(); controls.remove(); status.remove(); if (positionedHost && host.style.position === 'relative') host.style.position = previousPosition; toolbar.classList.remove('presenter-annotation-toolbar'); }
  };
}
