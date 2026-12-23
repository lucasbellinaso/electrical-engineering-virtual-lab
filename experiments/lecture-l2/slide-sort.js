const HOLD = 450;
const THRESHOLD = 6;

/**
 * Drag of a miniature to another position. The mouse drags at once; a finger holds first, so the list still scrolls.
 * onMove(id, index): index of the slide after the move.
 * onHold(id, { x, y }): a finger that held a miniature and left it in the same place.
 */
export function bindSlideSort(list, { onMove, onHold }) {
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
    drag.item.dataset.dragging = '';
    list.setPointerCapture(drag.pointer);
  }

  function end(keep) {
    if (!drag) return;
    const { item, id, from, to, active, timer, touch, x, y } = drag;
    clearTimeout(timer);
    drag = null;
    delete item.dataset.dragging;
    mark(-1);
    if (!active) return;
    dragged = true;
    // The click that follows the release does not select.
    setTimeout(() => { dragged = false; });
    const index = to > from ? to - 1 : to;
    if (keep && to !== null && index !== from) onMove(id, index);
    else if (keep && touch && to === null) onHold?.(id, { x, y });
  }

  list.addEventListener('pointerdown', event => {
    const button = event.target.closest('.slide-choice');
    if (!button || event.button !== 0 || !event.isPrimary) return;
    end(false);
    const item = button.parentElement;
    drag = { pointer: event.pointerId, item, id: button.dataset.slide, from: items().indexOf(item), to: null,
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
    const box = list.parentElement.getBoundingClientRect();
    if (event.clientY < box.top + 40) list.parentElement.scrollTop -= 12;
    else if (event.clientY > box.bottom - 40) list.parentElement.scrollTop += 12;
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
