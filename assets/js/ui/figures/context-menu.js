// Menu de contexto compartilhado do EEVL Scripts (abas de script, abas de figura, lista da pasta, Workspace).
//
// API (módulo ES, sem dependências; o menu vive no document da página, nunca num ShadowRoot):
//
//   openContextMenu({ title, items, anchor, x, y, returnFocus, focusFirst, label })
//     title        nome completo exibido no topo (não focável); também é o aria-label do menu (ou `label`, se dado)
//     items        lista de itens (abaixo)
//     anchor       elemento a que o menu se prende (abre embaixo dele, no canto esquerdo); alternativa a x, y
//     x, y         coordenadas de viewport (clientX/clientY) quando não há anchor
//     returnFocus  elemento que recebe o foco ao fechar (padrão: document.activeElement no momento da abertura)
//     onClose      chamado quando o menu fecha (por qualquer motivo)
//     focusFirst   true (padrão) foca o primeiro item ativo; false foca só o menu (↑/↓ entram nos itens)
//     devolve { close() }; abrir outro menu fecha o atual (um menu por vez)
//   closeContextMenu({ restoreFocus = true })  fecha o menu aberto, se houver
//   bindContextMenu(element, selector, buildItems, { touch = true, keyboardAt }) -> unbind()
//     Liga botão direito, Shift+F10, tecla ContextMenu e toque longo (~500 ms, sem mover mais de 8 px nem rolar)
//     nos descendentes de `element` que casam com `selector`.
//     buildItems(target, event) devolve { title, items, returnFocus?, label? } ou só a lista de itens;
//     lista vazia ou null = sem menu (o menu nativo do navegador continua).
//     touch:false desliga o toque longo (ex.: dentro de gráficos, onde o toque é pan/zoom); keyboardAt(target) devolve {x, y}
//     onde abrir o menu pedido pelo teclado (padrão: embaixo do elemento, preso a ele).
//
//   Item:       { id, label, hint?, icon?, image?, checked?, disabled?, disabledTip?, danger?, onSelect }
//     checked (booleano) torna o item uma alternância: role="menuitemcheckbox", aria-checked e o sinal ✓ na coluna do ícone.
//   Separador:  { separator: true }
//   Setas:      { arrows: { left: Item, right: Item } }  (uma linha com dois botões ← e →; ←/→ alternam entre eles)
//     detail (opcional): segunda linha em texto menor sob o rótulo (ex.: resumo); tip: dica (title) do item.
//     image (opcional): URL da miniatura decorativa, reutilizada do catálogo de aplicativos.
//     icon é texto curto (ex.: "←") ou um elemento, como o de strokeIcon (assets/js/ui/icons.js); no grupo de setas o padrão é ← e →. hint é texto à direita (ex.: "botão do meio").
//     Item desativado não é focável (as setas o pulam); disabledTip vira o title (dica ao passar o mouse).
//     onSelect() roda DEPOIS de o menu fechar e de o foco voltar à origem (pode mover o foco depois).
//
//   Teclado: ↑/↓ navegam (circular), Home/End, Enter/Espaço ativam, Esc fecha, Tab fecha, ←/→ na linha de setas.
//   Fecham também: clique fora, rolagem, redimensionamento e perda de foco da janela.
//
// Funções puras exportadas (testadas em node, tests/script-studio-context-menu.test.mjs):
//   placeMenu, nextRowIndex, isRowEnabled, arrowSide, longPressStep, LONG_PRESS.

export const LONG_PRESS = { delay: 500, tolerance: 8 };
const MARGIN = 8;

// ---- lógica pura ------------------------------------------------------------------------------
// Posição (left/top) do menu de largura w e altura h aberto no ponto (x, y) de uma viewport vw×vh.
// Se não couber à direita/abaixo, inverte (abre à esquerda/acima do ponto); depois limita às bordas.
// Com `anchorRect`, abre abaixo do elemento (ou acima dele, se faltar espaço) alinhado à esquerda.
export function placeMenu({ x, y, w, h, vw, vh, margin = MARGIN, anchorRect = null }) {
  let left = x, top = y;
  if (anchorRect) { left = anchorRect.left; top = anchorRect.bottom; }
  if (left + w > vw - margin) left = anchorRect ? anchorRect.right - w : x - w;
  if (top + h > vh - margin) top = anchorRect ? anchorRect.top - h : y - h;
  left = Math.max(margin, Math.min(left, vw - margin - w));
  top = Math.max(margin, Math.min(top, vh - margin - h));
  return { left, top };
}

const buttonOn = (b) => !!b && !b.disabled;
// Uma linha navegável: item ativo, ou grupo de setas com ao menos um botão ativo. Separador nunca.
export function isRowEnabled(row) {
  if (!row || row.separator) return false;
  if (row.arrows) return buttonOn(row.arrows.left) || buttonOn(row.arrows.right);
  return !row.disabled;
}

// Próximo índice de foco para ArrowDown/ArrowUp/Home/End, pulando separadores e desativados; -1 se não há linha ativa.
// `current` pode ser -1 (nada focado): ArrowDown vai ao primeiro, ArrowUp ao último.
export function nextRowIndex(rows, current, key) {
  const n = rows.length;
  const ok = (i) => isRowEnabled(rows[i]);
  if (!rows.some((_, i) => ok(i))) return -1;
  if (key === 'Home') { for (let i = 0; i < n; i++) if (ok(i)) return i; }
  if (key === 'End') { for (let i = n - 1; i >= 0; i--) if (ok(i)) return i; }
  const step = key === 'ArrowUp' ? -1 : 1;
  let i = current < 0 ? (step > 0 ? -1 : n) : current;
  for (let k = 0; k < n; k++) { i = (i + step + n) % n; if (ok(i)) return i; }
  return current;
}

// Botão ('left' | 'right') que recebe o foco numa linha de setas após ←/→; fica onde está se o outro está desativado.
export function arrowSide(row, side, key) {
  const want = key === 'ArrowLeft' ? 'left' : key === 'ArrowRight' ? 'right' : side;
  return buttonOn(row.arrows[want]) ? want : side;
}

// Máquina de estados do toque longo. Estados: { phase: 'idle' | 'pending' | 'fired', x, y, id }.
// Eventos: down{x,y,id} | move{x,y,id} | up | cancel | scroll | timer. Devolve { state, action } com
// action 'start' (armar o temporizador), 'stop' (desarmá-lo), 'open' (abrir o menu) ou null.
// Só o ponteiro que começou conta; mover mais que `tolerance` px, rolar ou cancelar desarma sem abrir.
export function longPressStep(state, ev, tolerance = LONG_PRESS.tolerance) {
  const idle = { phase: 'idle' };
  switch (ev.type) {
    case 'down':
      return { state: { phase: 'pending', x: ev.x, y: ev.y, id: ev.id }, action: 'start' };
    case 'move': {
      if (state.phase !== 'pending' || ev.id !== state.id) return { state, action: null };
      return Math.hypot(ev.x - state.x, ev.y - state.y) > tolerance ? { state: idle, action: 'stop' } : { state, action: null };
    }
    case 'timer':
      return state.phase === 'pending' ? { state: { ...state, phase: 'fired' }, action: 'open' } : { state, action: null };
    case 'up': case 'cancel': case 'scroll':
      return { state: idle, action: state.phase === 'pending' ? 'stop' : null };
    default:
      return { state, action: null };
  }
}

// ---- DOM --------------------------------------------------------------------------------------
let current = null; // { el, rows, returnFocus, off, close }

export function closeContextMenu({ restoreFocus = true } = {}) {
  const c = current;
  if (!c) return;
  current = null;
  c.off();
  c.el.remove();
  if (c.onClose) { try { c.onClose(); } catch (e) { console.error(e); } }
  const f = c.returnFocus;
  if (restoreFocus && f && f.isConnected && typeof f.focus === 'function') f.focus({ preventScroll: true });
}

function makeButton(item, { arrow = false, defaultIcon = '' } = {}) {
  const b = document.createElement('button');
  b.type = 'button';
  const toggle = typeof item.checked === 'boolean';
  b.setAttribute('role', toggle ? 'menuitemcheckbox' : 'menuitem');
  if (toggle) b.setAttribute('aria-checked', String(item.checked));
  b.tabIndex = -1;
  b.className = `s-ctx-item${arrow ? ' s-ctx-arrow' : ''}${item.danger ? ' is-danger' : ''}`;
  if (item.id) b.dataset.id = item.id;
  const icon = toggle ? (item.checked ? '\u2713' : '') : (item.icon ?? defaultIcon);
  if (icon || toggle) { const i = document.createElement('span'); i.className = 's-ctx-icon'; i.setAttribute('aria-hidden', 'true'); i.append(icon); b.append(i); }
  if (item.image && !arrow) { const image = document.createElement('img'); image.className = 's-ctx-image'; image.src = item.image; image.alt = ''; image.width = 72; image.height = 45; b.append(image); b.classList.add('has-image'); }
  if (arrow) b.setAttribute('aria-label', item.label || '');
  if (!arrow) { const l = document.createElement('span'); l.className = 's-ctx-label'; l.textContent = item.label || ''; b.append(l); }
  if (item.detail && !arrow) { const d = document.createElement('span'); d.className = 's-ctx-detail'; d.textContent = item.detail; b.append(d); b.classList.add('has-detail'); }
  if (item.hint) { const h = document.createElement('span'); h.className = 's-ctx-hint'; h.textContent = item.hint; b.append(h); }
  if (item.tip && !item.disabled) b.title = item.tip;
  if (item.disabled) { b.setAttribute('aria-disabled', 'true'); b.classList.add('is-disabled'); }
  if (item.disabled && item.disabledTip) b.title = item.disabledTip;
  else if (arrow && item.label) b.title = item.label;
  return b;
}

export function openContextMenu({ title = '', items = [], anchor = null, x = 0, y = 0, returnFocus, focusFirst = true, label, onClose: onCloseCb } = {}) {
  closeContextMenu({ restoreFocus: false });
  const list = (items || []).filter(Boolean);
  if (!list.length) return { close() {} };
  const origin = returnFocus || document.activeElement;
  const el = document.createElement('div');
  el.className = 's-ctx';
  el.setAttribute('role', 'menu');
  el.setAttribute('aria-label', label || title || '');
  el.tabIndex = -1;
  if (title) { const t = document.createElement('div'); t.className = 's-ctx-title'; t.setAttribute('aria-hidden', 'true'); t.textContent = title; el.append(t); }
  const rows = list.map((item) => {
    if (item.separator) { const s = document.createElement('div'); s.className = 's-ctx-sep'; s.setAttribute('role', 'separator'); el.append(s); return { item, el: s }; }
    if (item.arrows) {
      const g = document.createElement('div'); g.className = 's-ctx-arrows'; g.setAttribute('role', 'group');
      g.setAttribute('aria-label', [item.arrows.left?.label, item.arrows.right?.label].filter(Boolean).join(' / '));
      const left = makeButton(item.arrows.left, { arrow: true, defaultIcon: '←' });
      const right = makeButton(item.arrows.right, { arrow: true, defaultIcon: '→' });
      g.append(left, right); el.append(g);
      return { item, el: g, buttons: { left, right }, side: 'left' };
    }
    const b = makeButton(item); el.append(b); return { item, el: b, button: b };
  });
  el.style.visibility = 'hidden';
  document.body.append(el);
  const vw = document.documentElement.clientWidth || window.innerWidth, vh = document.documentElement.clientHeight || window.innerHeight;
  const rect = el.getBoundingClientRect();
  const aRect = anchor && anchor.getBoundingClientRect ? anchor.getBoundingClientRect() : null;
  const pos = placeMenu({ x, y, w: rect.width, h: rect.height, vw, vh, anchorRect: aRect });
  el.style.left = `${pos.left}px`; el.style.top = `${pos.top}px`; el.style.visibility = '';

  const focusRow = (i, side) => {
    const r = rows[i]; if (!r) return;
    if (r.buttons) { r.side = side || r.side; if (!buttonOn(r.item.arrows[r.side])) r.side = r.side === 'left' ? 'right' : 'left'; r.buttons[r.side].focus(); }
    else r.button.focus();
  };
  const indexOfFocus = () => rows.findIndex((r) => (r.button ? r.button === document.activeElement : r.buttons && (r.buttons.left === document.activeElement || r.buttons.right === document.activeElement)));
  const activate = (item) => {
    if (!item || item.disabled) return;
    closeContextMenu();
    try { const p = item.onSelect && item.onSelect(); if (p && typeof p.catch === 'function') p.catch((e) => console.error(e)); } catch (e) { console.error(e); }
  };
  const itemOf = (btn) => {
    for (const r of rows) { if (r.button === btn) return r.item; if (r.buttons) { if (r.buttons.left === btn) return r.item.arrows.left; if (r.buttons.right === btn) return r.item.arrows.right; } }
    return null;
  };

  const onKey = (e) => {
    const items = rows.map((r) => r.item);
    const idx = indexOfFocus();
    if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); closeContextMenu(); return; }
    if (e.key === 'Tab') { e.preventDefault(); closeContextMenu(); return; }
    if (['ArrowDown', 'ArrowUp', 'Home', 'End'].includes(e.key)) {
      e.preventDefault(); e.stopPropagation();
      const n = nextRowIndex(items, idx, e.key);
      if (n >= 0) focusRow(n, idx >= 0 && rows[idx].buttons ? rows[idx].side : 'left');
      return;
    }
    if ((e.key === 'ArrowLeft' || e.key === 'ArrowRight') && idx >= 0 && rows[idx].buttons) {
      e.preventDefault(); e.stopPropagation();
      const r = rows[idx]; focusRow(idx, arrowSide(r.item, r.side, e.key)); return;
    }
    if (e.key === 'Enter' || e.key === ' ') {
      const btn = document.activeElement;
      if (btn && el.contains(btn) && String(btn.getAttribute('role')).startsWith('menuitem')) { e.preventDefault(); e.stopPropagation(); activate(itemOf(btn)); }
    }
  };
  const onClick = (e) => {
    const btn = e.target.closest && e.target.closest('[role^=menuitem]');
    if (btn && el.contains(btn)) { e.preventDefault(); activate(itemOf(btn)); }
  };
  const onFocusIn = (e) => { // o último botão focado numa linha de setas vira o lado atual
    for (const r of rows) if (r.buttons) { if (e.target === r.buttons.left) r.side = 'left'; if (e.target === r.buttons.right) r.side = 'right'; }
  };
  const onOutside = (e) => { if (!el.contains(e.target)) closeContextMenu({ restoreFocus: false }); };
  const onScroll = (e) => { if (!el.contains(e.target)) closeContextMenu(); };
  const onClose = () => closeContextMenu();
  el.addEventListener('keydown', onKey);
  el.addEventListener('click', onClick);
  el.addEventListener('focusin', onFocusIn);
  el.addEventListener('contextmenu', (e) => e.preventDefault());
  document.addEventListener('pointerdown', onOutside, true);
  window.addEventListener('scroll', onScroll, true);
  window.addEventListener('wheel', onScroll, { capture: true, passive: true });
  window.addEventListener('resize', onClose);
  window.addEventListener('blur', onClose);
  const off = () => {
    document.removeEventListener('pointerdown', onOutside, true);
    window.removeEventListener('scroll', onScroll, true);
    window.removeEventListener('wheel', onScroll, true);
    window.removeEventListener('resize', onClose);
    window.removeEventListener('blur', onClose);
  };
  current = { el, rows, returnFocus: origin, off, onClose: onCloseCb };
  const first = nextRowIndex(list, -1, 'Home');
  if (focusFirst && first >= 0) focusRow(first, 'left'); else el.focus({ preventScroll: true });
  return { close: () => { if (current && current.el === el) closeContextMenu(); } };
}

// Liga os gatilhos do menu a `element` para os descendentes que casam com `selector`.
export function bindContextMenu(element, selector, buildItems, { touch = true, keyboardAt = null } = {}) {
  const open = (target, ev, extra) => {
    const built = buildItems(target, ev);
    const spec = Array.isArray(built) ? { items: built } : built;
    if (!spec || !spec.items || !spec.items.length) return false;
    openContextMenu({ returnFocus: target, ...extra, ...spec });
    return true;
  };
  const targetOf = (e) => (e.target && e.target.closest ? e.target.closest(selector) : null);
  const inside = (t) => t && element.contains(t);
  let kbAt = 0, touchOpenedAt = 0;

  const openFromKeyboard = (t, ev) => {
    const r = t.getBoundingClientRect();
    const at = keyboardAt && keyboardAt(t);
    return open(t, ev, at ? { x: at.x, y: at.y, focusFirst: true } : { anchor: t, x: r.left, y: r.bottom, focusFirst: true });
  };
  const onContextMenu = (e) => {
    const t = targetOf(e); if (!inside(t)) return;
    if (e.pointerType !== 'mouse' && (Date.now() - kbAt < 400 || Date.now() - touchOpenedAt < 800)) { e.preventDefault(); return; } // eco do gatilho por teclado/toque longo
    const fromKeyboard = e.button !== 2 && e.pointerType !== 'touch' && e.pointerType !== 'mouse' && !e.clientX && !e.clientY;
    const ok = fromKeyboard ? openFromKeyboard(t, e) : open(t, e, { x: e.clientX, y: e.clientY, focusFirst: false });
    if (ok) e.preventDefault();
  };
  const onKeyDown = (e) => {
    if (!(e.key === 'ContextMenu' || (e.key === 'F10' && e.shiftKey))) return;
    const t = targetOf(e); if (!inside(t)) return;
    if (openFromKeyboard(t, e)) { e.preventDefault(); kbAt = Date.now(); }
  };

  // toque longo
  let lp = { phase: 'idle' }, timer = 0, lpTarget = null, lpEvent = null;
  const feed = (ev) => {
    const r = longPressStep(lp, ev); lp = r.state;
    if (r.action === 'start') { clearTimeout(timer); timer = setTimeout(() => feed({ type: 'timer' }), LONG_PRESS.delay); }
    else if (r.action === 'stop') clearTimeout(timer);
    else if (r.action === 'open') {
      if (open(lpTarget, lpEvent, { x: lp.x, y: lp.y, focusFirst: false })) {
        touchOpenedAt = Date.now();
        const eat = (e) => { e.preventDefault(); e.stopPropagation(); };
        window.addEventListener('click', eat, { capture: true, once: true });
        setTimeout(() => window.removeEventListener('click', eat, true), 700);
      }
    }
  };
  const onDown = (e) => {
    if (!touch || e.pointerType !== 'touch') return;
    const t = targetOf(e); if (!inside(t)) return;
    lpTarget = t; lpEvent = e;
    feed({ type: 'down', x: e.clientX, y: e.clientY, id: e.pointerId });
  };
  const onMove = (e) => { if (e.pointerType === 'touch') feed({ type: 'move', x: e.clientX, y: e.clientY, id: e.pointerId }); };
  const onUp = (e) => { if (e.pointerType === 'touch') feed({ type: 'up' }); };
  const onCancel = (e) => { if (e.pointerType === 'touch') feed({ type: 'cancel' }); };
  const onScrollLp = () => feed({ type: 'scroll' });

  element.addEventListener('contextmenu', onContextMenu);
  element.addEventListener('keydown', onKeyDown);
  element.addEventListener('pointerdown', onDown);
  element.addEventListener('pointermove', onMove);
  element.addEventListener('pointerup', onUp);
  element.addEventListener('pointercancel', onCancel);
  window.addEventListener('scroll', onScrollLp, true);
  return () => {
    clearTimeout(timer);
    element.removeEventListener('contextmenu', onContextMenu);
    element.removeEventListener('keydown', onKeyDown);
    element.removeEventListener('pointerdown', onDown);
    element.removeEventListener('pointermove', onMove);
    element.removeEventListener('pointerup', onUp);
    element.removeEventListener('pointercancel', onCancel);
    window.removeEventListener('scroll', onScrollLp, true);
  };
}
