// Small context menu shared by the Workspace tables of EEVL Spice and FastSim (right click, the menu key / Shift+F10, long press on touch).
// Items: [{id, label, disabled?, run()}]. Only text nodes are written to the DOM. One menu at a time; Esc, a click elsewhere or a scroll closes it.
let current = null;

export function closeContextMenu() { if (current) { const {el, off} = current; current = null; off(); el.remove(); } }

export function openContextMenu({x, y, items, label = ''}) {
  closeContextMenu();
  const before = document.activeElement;
  const el = document.createElement('div');
  el.className = 'ce-ctx'; el.setAttribute('role', 'menu'); if (label) el.setAttribute('aria-label', label);
  const buttons = [];
  for (const it of items) {
    const b = document.createElement('button');
    b.type = 'button'; b.className = 'ce-ctx-item'; b.setAttribute('role', 'menuitem'); b.dataset.id = it.id; b.textContent = it.label; b.disabled = !!it.disabled; b.tabIndex = -1;
    b.addEventListener('click', () => { closeContextMenu(); it.run?.(); });
    el.append(b); buttons.push(b);
  }
  document.body.append(el);
  const r = el.getBoundingClientRect();
  el.style.left = `${Math.max(4, Math.min(x, innerWidth - r.width - 4))}px`; el.style.top = `${Math.max(4, Math.min(y, innerHeight - r.height - 4))}px`;
  const enabled = () => buttons.filter((b) => !b.disabled);
  const onDown = (e) => { if (!el.contains(e.target)) closeContextMenu(); };
  const onKey = (e) => {
    if (e.key === 'Escape') { e.preventDefault(); closeContextMenu(); if (before?.isConnected) before.focus?.({preventScroll: true}); return; }
    if (e.key !== 'ArrowDown' && e.key !== 'ArrowUp') return;
    e.preventDefault(); const list = enabled(); if (!list.length) return;
    const i = list.indexOf(document.activeElement);
    list[(i + (e.key === 'ArrowDown' ? 1 : list.length - 1)) % list.length].focus();
  };
  const off = () => { document.removeEventListener('pointerdown', onDown, true); document.removeEventListener('keydown', onKey, true); removeEventListener('blur', closeContextMenu); removeEventListener('scroll', closeContextMenu, true); removeEventListener('resize', closeContextMenu); };
  document.addEventListener('pointerdown', onDown, true); document.addEventListener('keydown', onKey, true);
  addEventListener('blur', closeContextMenu); addEventListener('scroll', closeContextMenu, true); addEventListener('resize', closeContextMenu);
  current = {el, off};
  enabled()[0]?.focus();
  return el;
}

/**
 * Opens `getItems(row)` on the rows (`rowSelector`) of `host`: right click, the menu key, or a long press (500 ms) with touch/pen.
 * Nothing opens when getItems returns an empty list.
 */
export function bindRowMenu(host, {rowSelector = 'tr', getItems, label = ''}) {
  const open = (row, x, y) => { const items = getItems(row); if (items?.length) openContextMenu({x, y, items, label}); };
  host.addEventListener('contextmenu', (e) => {
    const row = e.target.closest(rowSelector); if (!row || !host.contains(row)) return;
    e.preventDefault();
    const box = row.getBoundingClientRect();
    open(row, e.clientX || box.left + 16, e.clientY || box.bottom);
  });
  let timer = 0, from = null;
  const cancel = () => { clearTimeout(timer); timer = 0; };
  host.addEventListener('pointerdown', (e) => {
    if (e.pointerType === 'mouse') return;
    const row = e.target.closest(rowSelector); if (!row) return;
    from = {x: e.clientX, y: e.clientY}; cancel();
    timer = setTimeout(() => { timer = 0; open(row, from.x, from.y); }, 500);
  });
  host.addEventListener('pointermove', (e) => { if (timer && from && Math.hypot(e.clientX - from.x, e.clientY - from.y) > 10) cancel(); });
  host.addEventListener('pointerup', cancel); host.addEventListener('pointercancel', cancel);
}

/** `text` + one plot line (a blank line first when the script already has content and does not end with a newline pair). */
export function appendScriptLines(text, lines) {
  const base = String(text ?? '').replace(/\s+$/, '');
  return (base ? base + '\n\n' : '') + lines.join('\n') + '\n';
}
