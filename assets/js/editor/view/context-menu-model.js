// Pure model of the context menu (no DOM). Labels are i18n keys resolved by the view.
export const CANVAS_EDIT_ACTIONS = Object.freeze({
  undo: {labelKey: 'menu.undo', shortcut: 'Ctrl+Z', icon: 'undo'},
  redo: {labelKey: 'menu.redo', shortcut: 'Ctrl+Y', icon: 'redo'},
  rotate: {labelKey: 'menu.rotate', shortcut: 'R', icon: 'rotate-arrows'},
  'rotate-45': {labelKey: 'menu.rotate45', shortcut: 'Shift+R', icon: 'rotate-45'},
  mirror: {labelKey: 'menu.mirror', shortcut: 'M', icon: 'mirror'},
  'flip-vertical': {labelKey: 'menu.flipVertical', shortcut: 'Shift+M', icon: 'flip-vertical'},
  delete: {labelKey: 'menu.delete', shortcut: 'Delete', icon: 'clear'},
  'zoom-out': {labelKey: 'zoomOut', shortcut: '-', icon: 'zoom-out'},
  'zoom-in': {labelKey: 'zoomIn', shortcut: '+', icon: 'zoom-in'},
  fit: {labelKey: 'menu.fit', shortcut: '0', icon: 'fit'},
});

function editItem(id, enabled, extra) {
  return {id, ...CANVAS_EDIT_ACTIONS[id], enabled, ...extra};
}

/**
 * target: {kind:'component'|'wire'|'canvas', components:number, wires:number, hasParams:boolean, enabled?/disabled?:number (selected components in / out of the simulation that can be switched), hasSegment?:boolean (wire menu: the pointer is over a segment)}
 * state: {canUndo, canRedo}
 * Returns [{id, labelKey, shortcut?, enabled, separatorBefore?}].
 */
export function buildContextMenu(target, state = {}) {
  const items = [];
  const n = (target.components ?? 0) + (target.wires ?? 0);
  const comps = target.components ?? 0;
  if (comps === 0 && (target.wires ?? 0) > 0) {
    items.push({...editItem('delete', true), id: 'delete-wire', labelKey: 'menu.deleteWire'});
    items.push({id: 'delete-segment', labelKey: 'menu.deleteSegment', enabled: !!target.hasSegment});
    items.push({id: 'node-probe', labelKey: 'menu.nodeProbe', enabled: !!target.hasSegment && comps === 0 && (target.wires ?? 0) === 1, separatorBefore: true});
  } else if (n > 0) {
    items.push(editItem('rotate', comps > 0));
    if (target.tiltable) items.push(editItem('rotate-45', true));
    items.push(editItem('mirror', comps > 0));
    items.push(editItem('flip-vertical', comps > 0));
    items.push({id: 'copy', labelKey: 'menu.copy', shortcut: 'Ctrl+C', enabled: comps > 0});
    items.push({id: 'duplicate', labelKey: 'menu.duplicate', shortcut: 'Ctrl+D', enabled: comps > 0});
    if (target.enabled) items.push({id: 'disable', labelKey: 'menu.disable', enabled: true});
    if (target.disabled) items.push({id: 'enable', labelKey: 'menu.enable', enabled: true});
    items.push(editItem('delete', true));
    if (target.kind === 'component' && comps === 1 && (target.wires ?? 0) === 0) {
      items.push({id: 'params', labelKey: 'menu.params', enabled: !!target.hasParams, separatorBefore: true});
    }
  } else {
    items.push(editItem('undo', !!state.canUndo));
    items.push(editItem('redo', !!state.canRedo));
    if (state.showZoom !== false) {
      items.push(editItem('zoom-out', true, {separatorBefore: true}));
      items.push(editItem('zoom-in', true));
    }
    items.push(editItem('fit', true, state.showZoom === false ? {separatorBefore: true} : undefined));
    items.push({id: 'paste', labelKey: 'menu.paste', shortcut: 'Ctrl+V', enabled: !!state.canPaste, separatorBefore: true});
  }
  return items;
}
/** Keyboard navigation over enabled items. Returns the new index (or the same when nothing applies). */
export function menuNavigate(items, index, key) {
  const idx = items.map((it, i) => it.enabled ? i : -1).filter((i) => i >= 0);
  if (!idx.length) return -1;
  if (key === 'Home') return idx[0];
  if (key === 'End') return idx[idx.length - 1];
  const pos = idx.indexOf(index);
  if (key === 'ArrowDown') return idx[(pos + 1) % idx.length];
  if (key === 'ArrowUp') return idx[(pos <= 0 ? idx.length : pos) - 1];
  return index;
}
/** Place a menu of size (mw, mh) at (x, y) inside a viewport (vw, vh) so that it stays fully visible. */
export function placeMenu(x, y, mw, mh, vw, vh, margin = 4) {
  return {x: Math.max(margin, Math.min(x, vw - mw - margin)), y: Math.max(margin, Math.min(y, vh - mh - margin))};
}
