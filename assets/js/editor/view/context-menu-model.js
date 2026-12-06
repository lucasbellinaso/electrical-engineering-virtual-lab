// Pure model of the context menu (no DOM). Labels are i18n keys resolved by the view.
/**
 * target: {kind:'component'|'wire'|'canvas', components:number, wires:number, hasParams:boolean, hasSegment?:boolean (wire menu: the pointer is over a segment)}
 * state: {canUndo, canRedo}
 * Returns [{id, labelKey, shortcut?, enabled, separatorBefore?}].
 */
export function buildContextMenu(target, state = {}) {
  const items = [];
  const n = (target.components ?? 0) + (target.wires ?? 0);
  const comps = target.components ?? 0;
  if (comps === 0 && (target.wires ?? 0) > 0) {
    items.push({id: 'delete-wire', labelKey: 'menu.deleteWire', shortcut: 'Del', enabled: true});
    items.push({id: 'delete-segment', labelKey: 'menu.deleteSegment', enabled: !!target.hasSegment});
    items.push({id: 'node-probe', labelKey: 'menu.nodeProbe', enabled: !!target.hasSegment && comps === 0 && (target.wires ?? 0) === 1, separatorBefore: true});
  } else if (n > 0) {
    items.push({id: 'rotate', labelKey: 'menu.rotate', shortcut: 'R', enabled: comps > 0});
    items.push({id: 'mirror', labelKey: 'menu.mirror', shortcut: 'M', enabled: comps > 0});
    items.push({id: 'flip-vertical', labelKey: 'menu.flipVertical', shortcut: 'Shift+M', enabled: comps > 0});
    items.push({id: 'copy', labelKey: 'menu.copy', shortcut: 'Ctrl+C', enabled: comps > 0});
    items.push({id: 'duplicate', labelKey: 'menu.duplicate', shortcut: 'Ctrl+D', enabled: comps > 0});
    items.push({id: 'delete', labelKey: 'menu.delete', shortcut: 'Del', enabled: true});
    if (target.kind === 'component' && comps === 1 && (target.wires ?? 0) === 0) {
      items.push({id: 'params', labelKey: 'menu.params', enabled: !!target.hasParams, separatorBefore: true});
    }
  } else {
    items.push({id: 'undo', labelKey: 'menu.undo', shortcut: 'Ctrl+Z', enabled: !!state.canUndo});
    items.push({id: 'redo', labelKey: 'menu.redo', shortcut: 'Ctrl+Y', enabled: !!state.canRedo});
    items.push({id: 'fit', labelKey: 'menu.fit', shortcut: '0', enabled: true, separatorBefore: true});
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
