const HOLD = 450;
const THRESHOLD = 6;

/**
 * Drag of a miniature to another position. The mouse drags at once; a finger holds first, so the list still scrolls.
 * onMove(id, index): the slide goes to before the one now at `index`.
 * chosen(id): the slides that move together with this one.
 * onHold(id, { x, y }): a finger that held a miniature and left it in the same place.
 */
export function bindSlideSort(list, { onMove, onHold, chosen = id => [id] }) {
  let drag = null;
  let dragged = false;

  const items = () => [...list.children];
  const horizontal = () => getComputedStyle(list).display === 'flex';

  function mark(index) {
    items().forEach((item, at) => {
      if (at === index) item.dataset.drop = 'before';
      else if (at === items().length - 1 && index === items().length) item.dataset.drop = 'after';
      else delete item.dataset.drop;
    });
  }

  function target(event) {
    const sideways = horizontal();
    const index = items().findIndex(item => {
      const box = item.getBoundingClientRect();
      return sideways ? event.clientX < box.left + box.width / 2 : event.clientY < box.top + box.height / 2;
    });
    return index === -1 ? items().length : index;
  }

  function start() {
    if (!drag || drag.active) return;
    drag.active = true;
    for (const item of drag.items) item.dataset.dragging = '';
    list.setPointerCapture(drag.pointer);
  }

  function end(keep) {
    if (!drag) return;
    const { items: moved, id, from, to, active, timer, touch, x, y } = drag;
    clearTimeout(timer);
    drag = null;
    for (const item of moved) delete item.dataset.dragging;
    mark(-1);
    if (!active) return;
    dragged = true;
    // The click that follows the release does not select.
    setTimeout(() => { dragged = false; });
    // One slide released on either side of itself stays.
    if (keep && to !== null && (moved.length > 1 || (to !== from && to !== from + 1))) onMove(id, to);
    else if (keep && touch && to === null) onHold?.(id, { x, y });
  }

  list.addEventListener('pointerdown', event => {
    const button = event.target.closest('.slide-choice');
    if (!button || event.button !== 0 || !event.isPrimary || event.ctrlKey || event.metaKey || event.shiftKey) return;
    end(false);
    const item = button.parentElement;
    const moved = chosen(button.dataset.slide);
    drag = { pointer: event.pointerId, items: items().filter(other => moved.includes(other.querySelector('.slide-choice').dataset.slide)), id: button.dataset.slide, from: items().indexOf(item), to: null,
      x: event.clientX, y: event.clientY, active: false, touch: event.pointerType === 'touch' };
    if (drag.touch) drag.timer = setTimeout(start, HOLD);
  });
  // On the window: the pointer can leave the list before the drag starts.
  window.addEventListener('pointermove', event => {
    if (drag?.pointer !== event.pointerId) return;
    if (!drag.active) {
      if (Math.hypot(event.clientX - drag.x, event.clientY - drag.y) < THRESHOLD) return;
      if (drag.touch) { end(false); return; }
      start();
    }
    event.preventDefault();
    drag.to = target(event);
    mark(drag.to);
    const rail = list.closest('.rail');
    const box = rail.getBoundingClientRect();
    if (event.clientY < box.top + 40) rail.scrollTop -= 12;
    else if (event.clientY > box.bottom - 40) rail.scrollTop += 12;
  });
  window.addEventListener('pointerup', event => { if (drag?.pointer === event.pointerId) end(true); });
  window.addEventListener('pointercancel', event => { if (drag?.pointer === event.pointerId) end(false); });
  list.addEventListener('touchmove', event => { if (drag?.active) event.preventDefault(); }, { passive: false });
  list.addEventListener('contextmenu', event => {
    if (!drag?.touch) return;
    event.preventDefault();
    // The finger may still move the miniature. The menu comes with onHold.
    event.stopImmediatePropagation();
  });
  list.addEventListener('dragstart', event => event.preventDefault());
  list.addEventListener('click', event => {
    if (!dragged) return;
    event.preventDefault();
    event.stopPropagation();
  }, true);
  window.addEventListener('keydown', event => { if (event.key === 'Escape' && drag) end(false); });
}
