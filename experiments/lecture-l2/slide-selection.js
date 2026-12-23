const TYPE = 'application/x-eevl-lecture-slides';

/**
 * Several slides of the column at once: Ctrl and click marks one, Shift and click marks all between, as in the presentation programs.
 * The current slide is always one of the chosen ones. They move, are copied, duplicated and removed together.
 */
export function createSlideSelection({ list, lesson, current, origin, label, busy, show, redraw, move, duplicate, paste, remove }) {
  let chosen = new Set();
  let anchor = null;
  let picking = false;
  let kept = null;
  let intended = false;
  // The kept slides did not reach the clipboard of the system; and the text that went with them when they did.
  let unsent = false;
  let sent = null;

  const slides = () => lesson().slides;
  /** The chosen slides, in the order of the lesson. After an undo or another lesson, what is not there any more does not count. */
  function ids() {
    const known = slides().filter(({ id }) => chosen.has(id)).map(({ id }) => id);
    return known.length > 1 && known.includes(current()) ? known : [current()];
  }
  const several = id => ids().length > 1 && ids().includes(id);
  /** The chosen slides when `id` is one of them; otherwise only it. */
  const together = id => several(id) ? ids() : [id];

  function clear() {
    chosen = new Set();
    anchor = null;
    picking = false;
  }
  function choose(next) {
    chosen = new Set(next);
    redraw();
  }
  function range(to) {
    const order = slides().map(({ id }) => id);
    if (!order.includes(anchor)) anchor = current();
    const [first, last] = [order.indexOf(anchor), order.indexOf(to)].sort((a, b) => a - b);
    chosen = new Set(order.slice(first, last + 1));
    show(to);
  }
  function toggle(id) {
    const next = new Set(ids());
    if (!next.has(id)) { next.add(id); chosen = next; anchor = id; show(id); return; }
    // One slide stays chosen.
    if (next.size === 1) return;
    next.delete(id);
    chosen = next;
    anchor = null;
    show(id === current() ? slides().find(slide => next.has(slide.id)).id : current());
  }

  /** True when the click on a miniature only changes what is chosen. */
  function click(id, event) {
    if (event.shiftKey) range(id);
    else if (event.ctrlKey || event.metaKey || picking) toggle(id);
    else return false;
    return true;
  }

  /** The chosen slides can go one step up (-1) or down (1): also to come together, when others are between them. */
  function canMove(offset) {
    const positions = ids().map(id => slides().findIndex(slide => slide.id === id));
    const [first, last] = [positions[0], positions.at(-1)];
    if (last - first >= positions.length) return true;
    return offset < 0 ? first > 0 : last < slides().length - 1;
  }
  function step(offset) {
    if (!canMove(offset)) return;
    const positions = ids().map(id => slides().findIndex(slide => slide.id === id));
    move(ids(), offset < 0 ? Math.max(0, positions[0] - 1) : Math.min(slides().length, positions.at(-1) + 2));
  }

  /** The lesson keeps one slide of its own: the one with the references is made from the others. */
  const canRemove = () => slides().some(slide => !ids().includes(slide.id) && !slide.objects.some(object => object.generated))
    || slides().every(slide => !ids().includes(slide.id) || slide.objects.some(object => object.generated));
  function removeChosen() {
    const gone = ids();
    if (!canRemove()) return false;
    const question = gone.length > 1 ? label('delete-slides-question').replace('{count}', String(gone.length)) : label('delete-slide-question');
    return window.confirm(question) && remove(gone);
  }

  const take = () => {
    const taken = structuredClone(slides().filter(({ id }) => ids().includes(id)));
    const used = new Set(taken.map(slide => slide.theme?.image));
    return { slides: taken, images: structuredClone((lesson().images ?? []).filter(({ id }) => used.has(id))), origin: origin() };
  };
  const inList = () => list.contains(document.activeElement);
  // In another lesson the same ids are of other things.
  const put = data => paste(data.slides, { images: data.images, foreign: data.origin !== origin() });
  function write(event) {
    // Whatever is copied now takes the place of slides that stayed only here.
    unsent = false;
    if (busy() || !(intended || inList())) return false;
    kept = take();
    sent = kept.slides.map(slide => slide.title || `${label('slide')} ${slides().findIndex(({ id }) => id === slide.id) + 1}`).join('\n');
    event.clipboardData.setData(TYPE, JSON.stringify(kept));
    event.clipboardData.setData('text/plain', sent);
    event.preventDefault();
    return true;
  }
  function copy() {
    kept = take();
    unsent = true;
    sent = null;
    // Also for another tab, when the browser allows it.
    intended = true;
    try { document.execCommand('copy'); } finally { intended = false; }
  }
  function cut() {
    if (!canRemove()) return;
    copy();
    remove(ids());
    list.querySelector('[aria-current="true"]')?.focus();
  }
  document.addEventListener('copy', write);
  document.addEventListener('cut', event => {
    if (!inList() || !canRemove() || !write(event)) return;
    remove(ids());
    list.querySelector('[aria-current="true"]')?.focus();
  });
  document.addEventListener('paste', event => {
    if (busy() || !inList()) return;
    let data;
    // A browser can refuse the copy, or keep only its text: the slides kept here are then the last ones.
    const own = event.clipboardData.getData(TYPE);
    const here = unsent || !own && sent !== null && event.clipboardData.getData('text/plain').replaceAll('\r', '') === sent;
    // What is pasted is only data, checked by the format before it enters the lesson.
    try { data = here ? structuredClone(kept) : JSON.parse(own); } catch { return; }
    if (!Array.isArray(data?.slides) || !data.slides.length || !Array.isArray(data.images)) return;
    event.preventDefault();
    put(data);
  });

  list.addEventListener('keydown', event => {
    const { slide } = event.target.dataset;
    if (!slide || event.altKey) return;
    const command = event.ctrlKey || event.metaKey;
    const offset = { ArrowUp: -1, ArrowDown: 1 }[event.key];
    const key = event.key.toLowerCase();
    let action = null;
    // Delete on a slide of the column, as in the presentation programs. The focus stays there for the next one.
    if (!command && (event.key === 'Delete' || event.key === 'Backspace')) action = () => {
      if (!several(slide) && slide !== current()) { clear(); show(slide); }
      if (removeChosen()) list.querySelector('[aria-current="true"]')?.focus();
    };
    else if (command && offset) action = () => {
      if (!several(slide) && slide !== current()) { clear(); show(slide); }
      step(offset);
      list.querySelector(`[data-slide="${current()}"]`)?.focus();
    };
    else if (event.shiftKey && offset) action = () => {
      const next = slides()[slides().findIndex(({ id }) => id === slide) + offset];
      if (next) { anchor ??= slide; range(next.id); }
    };
    else if (command && key === 'a') action = () => { choose(slides().map(({ id }) => id)); list.querySelector(`[data-slide="${slide}"]`)?.focus(); };
    else if (command && key === 'd') action = () => duplicate(together(slide));
    else if (event.key === 'Escape' && (several(slide) || picking)) action = () => {
      clear();
      redraw();
      list.querySelector(`[data-slide="${slide}"]`)?.focus();
    };
    if (!action) return;
    event.preventDefault();
    event.stopPropagation();
    action();
  });

  return {
    ids, several, chosen: together, clear, choose, click, show, canMove, canRemove, cut, copy,
    move: step,
    remove: removeChosen,
    duplicate: () => duplicate(ids()),
    paste: () => { if (kept) put(structuredClone(kept)); },
    pickMore() { picking = true; anchor = current(); },
    get full() { return !!kept; },
  };
}
