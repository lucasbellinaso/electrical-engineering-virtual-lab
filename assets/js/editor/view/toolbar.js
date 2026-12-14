// Shared editing controls for visual editor workspaces. The placeholder is replaced
// with direct toolbar children so existing responsive controls keep working.
import {strokeIcon} from '../../ui/icons.js?v=1.1.183';
import {CANVAS_EDIT_ACTIONS} from './context-menu-model.js?v=1.1.183';
import {ANNOTATION_LABELS} from '../../annotations/messages.js?v=1.1.87';
import {DRAWING_KINDS} from '../drawing.js?v=1.1.183';
import {mountDrawingProperties} from './drawing-properties.js?v=1.1.183';

const GROUPS = [
  ['undo', 'redo'],
  ['rotate', 'rotate-45', 'mirror', 'flip-vertical', 'delete'],
  ['zoom-out', 'zoom-in', 'fit'],
];
const LABELS = {'flip-vertical': 'flipV', duplicate: 'duplicate', 'rotate-45': 'rotate45', 'zoom-out': 'zoomOut', 'zoom-in': 'zoomIn'};
const METHODS = {
  undo: (view) => view.undo(), redo: (view) => view.redo(),
  rotate: (view) => view.rotate(), 'rotate-45': (view) => view.rotate45(), mirror: (view) => view.mirror(),
  'flip-vertical': (view) => view.flipVertical(), delete: (view) => view.remove(), duplicate: (view) => view.duplicate(),
  'zoom-out': (view) => view.zoomBy(1 / 1.25), 'zoom-in': (view) => view.zoomBy(1.25), fit: (view) => view.fit(),
};

// Inline drawing-property rows mounted by mountCanvasToolbar, per view: mountDrawingToolbar's refreshLabels relabels them with the page language.
const INLINE_PROPERTIES = new WeakMap();

/** Replace placeholder with shared buttons and subscribe to editor availability. */
export function mountCanvasToolbar(placeholder, {view}) {
  const fragment = document.createDocumentFragment();
  const buttons = new Map();
  const inlineProps = [];
  INLINE_PROPERTIES.set(view, inlineProps);
  GROUPS.forEach((group, index) => {
    if (index) {
      const separator = document.createElement('span');
      separator.className = 'ce-sep'; separator.setAttribute('aria-hidden', 'true');
      fragment.append(separator);
    }
    for (const action of group) {
      const meta = CANVAS_EDIT_ACTIONS[action], label = LABELS[action] ?? action;
      const button = document.createElement('button');
      button.type = 'button'; button.className = 'ce-btn ce-icon-btn';
      button.id = action === 'flip-vertical' ? 'act-flip-v' : action === 'rotate-45' ? 'act-rot45' : `act-${action}`;
      button.dataset.m = label; button.dataset.mTip = `${label}Tip`; button.dataset.icon = meta.icon;
      if (meta.shortcut) button.setAttribute('aria-keyshortcuts', meta.shortcut === '+' ? 'Shift+=' : meta.shortcut.replace('Ctrl+', 'Control+'));
      button.prepend(strokeIcon(meta.icon, {className: 'ce-icon'}));
      button.addEventListener('click', () => METHODS[action](view));
      fragment.append(button); buttons.set(action, button);
      if (action === 'flip-vertical') {   // desktop: the basic properties of the selected drawing item (stroke, thickness, colour; text font and size) right after the flip buttons
        const slot = document.createElement('span'); slot.className = 'ce-props-slot';
        fragment.append(slot); inlineProps.push(mountDrawingProperties(slot, view, {inline: true}));
        slot.replaceWith(...slot.childNodes);
      }
    }
  });
  placeholder.replaceWith(fragment);
  const sync = () => {
    for (const [action, button] of buttons) button.disabled = !view.canEdit(action);
    const bar = buttons.get('rotate')?.parentElement;   // rotate / mirror / flip show while placing and while components are selected (the same place on the phone)
    if (bar) bar.dataset.selected = String(!!view.hasSelection?.());
    for (const p of inlineProps) p.refit();   // the rotate / mirror buttons just appeared: re-check whether the settings row still fits
  };
  // Phone: with a selection, rotate / mirror / flip also sit in a small bar at the bottom left (the place of the placement tools); the top bar hides its own copies.
  const selbar = document.createElement('div');
  selbar.className = 'ce-selbar'; selbar.id = 'selbar'; selbar.setAttribute('role', 'group'); selbar.hidden = true;
  const selButtons = new Map();
  // after the flip: copy (duplicates the selection next to it) and trash (delete), so touch needs neither the menu nor the keyboard
  const SEL_EXTRA = {duplicate: {icon: 'duplicate'}, delete: {icon: 'trash'}};
  for (const action of ['rotate', 'rotate-45', 'mirror', 'flip-vertical', 'duplicate', 'delete']) {
    const meta = SEL_EXTRA[action] ?? CANVAS_EDIT_ACTIONS[action], label = LABELS[action] ?? action, button = document.createElement('button');
    button.type = 'button'; button.className = 'ce-btn ce-icon-btn' + (action === 'delete' ? ' ce-sel-danger' : ''); button.id = `sel-${action === 'flip-vertical' ? 'flip-v' : action === 'rotate-45' ? 'rot45' : action}`;
    button.dataset.m = label; button.dataset.mTip = `${label}Tip`; button.dataset.icon = meta.icon;
    button.prepend(strokeIcon(meta.icon, {className: 'ce-icon'}));
    button.addEventListener('click', () => METHODS[action](view));
    selbar.append(button); selButtons.set(action, button);
  }
  // phone: the same properties sit in the selection bar, after the trash button
  inlineProps.push(mountDrawingProperties(selbar, view, {inline: true}));
  (view.svg.closest('section') ?? view.svg.parentElement).append(selbar);
  const syncSel = () => {
    selbar.hidden = !(view.hasSelection?.() && !view.isConfirming?.());
    for (const [action, button] of selButtons) { button.disabled = !view.canEdit(action); if (action === 'rotate-45') button.hidden = button.disabled; }
  };
  const unsubscribeSel = view.subscribeEditing(syncSel);
  syncSel();
  const unsub1 = view.subscribeEditing(sync);
  sync();
  return {sync, destroy: () => { unsub1(); unsubscribeSel(); for (const p of inlineProps) p.destroy(); INLINE_PROPERTIES.delete(view); selbar.remove(); }};
}

/** Bind Text and the shared drawing palette, using the canvas tool state. */
export function mountDrawingToolbar(toggle, textButton, view, {onImage} = {}) {
  const panel = document.createElement('div');
  panel.id = 'canvas-drawing-palette';
  panel.className = 'eev-drawing-palette';
  panel.setAttribute('popover', 'auto');
  panel.setAttribute('role', 'group');
  toggle.setAttribute('aria-controls', panel.id);
  toggle.setAttribute('aria-expanded', 'false');
  const buttons = new Map();
  const focusCanvas = () => view.svg.focus({preventScroll: true});
  for (const tool of ['text', 'line', 'arrow', 'box', 'circle', ...DRAWING_KINDS.filter((kind) => !['line', 'arrow', 'box', 'circle', 'text'].includes(kind) && (kind !== 'image' || onImage))]) {
    const button = document.createElement('button');
    button.type = 'button';
    button.id = `tool-${tool}`;
    button.className = 'ce-btn';
    const label = document.createElement('span');
    button.append(strokeIcon(tool, {className: 'ce-icon'}), label);
    button.addEventListener('click', () => {
      panel.hidePopover();
      if (tool === 'image') onImage();
      else { view.setTool(tool); focusCanvas(); }
    });
    panel.append(button);
    buttons.set(tool, {button, label});
  }
  toggle.after(panel);
  let openOnPointerDown = false;
  toggle.addEventListener('pointerdown', () => { openOnPointerDown = panel.matches(':popover-open'); }, true);
  toggle.addEventListener('pointercancel', () => { openOnPointerDown = false; });
  toggle.addEventListener('click', (event) => {
    const wasOpen = event.detail !== 0 && openOnPointerDown; openOnPointerDown = false;
    if (wasOpen) { if (panel.matches(':popover-open')) panel.hidePopover(); return; }
    if (panel.matches(':popover-open')) { panel.hidePopover(); return; }
    const rect = toggle.getBoundingClientRect();
    panel.style.left = `${Math.max(6, Math.min(rect.left, document.documentElement.clientWidth - 218))}px`;
    panel.style.top = `${rect.bottom + 4}px`;
    panel.style.maxHeight = `${Math.max(44, window.innerHeight - rect.bottom - 10)}px`;
    panel.showPopover();
    (buttons.get(view.getTool()) ?? buttons.values().next().value).button.focus({preventScroll: true});
  });
  panel.addEventListener('toggle', () => toggle.setAttribute('aria-expanded', String(panel.matches(':popover-open'))));
  panel.addEventListener('keydown', (event) => {
    if (event.key !== 'Escape') return;
    event.preventDefault();
    panel.hidePopover();
    toggle.focus();
  });
  textButton?.remove();
  buttons.get('text').button.setAttribute('aria-keyshortcuts', 'T');
  const properties = mountDrawingProperties(panel, view, {openPanel() { if (!panel.matches(':popover-open')) { const rect = toggle.getBoundingClientRect(); panel.style.left = `${Math.max(6, Math.min(rect.left, document.documentElement.clientWidth - 310))}px`; panel.style.top = `${rect.bottom + 4}px`; panel.style.maxHeight = `${Math.max(44, window.innerHeight - rect.bottom - 10)}px`; panel.showPopover(); } }});
  const sync = () => {
    const active = view.getTool();
    toggle.setAttribute('aria-pressed', String(buttons.has(active)));
    for (const [tool, {button}] of buttons) button.setAttribute('aria-pressed', String(active === tool));
  };
  const unsubscribe = view.subscribeEditing(sync);
  sync();
  return {
    destroy() { unsubscribe?.(); properties.destroy(); panel.remove(); },
    refreshLabels(lang) {
      const labels = ANNOTATION_LABELS[lang] ?? ANNOTATION_LABELS.en;
      panel.setAttribute('aria-label', toggle.getAttribute('aria-label'));
      for (const [tool, {label}] of buttons) label.textContent = tool === 'image' ? ({'pt-BR': 'Imagem', en: 'Image', es: 'Imagen'}[lang] ?? 'Image') : labels[tool];
      properties.refreshLabels(lang);
      for (const inline of INLINE_PROPERTIES.get(view) ?? []) inline.refreshLabels(lang);
    },
  };
}
