/** The small window of find and replace, over the slide. The slide stays in use while it is open. */
import { findLecture, LECTURE_INLINE_TAGS, lectureFindPattern, replaceLecture } from '../../assets/js/lecture/find.js';

const MARK = 'lecture-find';

/** The text nodes of the page in the same runs that `findLecture` reads in the model: lines and cells apart, no equations nor references. */
function runsOnPage(root) {
  const runs = [[]];
  const cut = () => { if (runs.at(-1).length) runs.push([]); };
  const walk = element => {
    for (const child of element.childNodes) {
      if (child.nodeType === Node.TEXT_NODE) { runs.at(-1).push(child); continue; }
      if (child.nodeType !== Node.ELEMENT_NODE) continue;
      const opaque = child.matches('[data-ref], code[data-math]');
      const inside = LECTURE_INLINE_TAGS.has(child.localName) && !opaque;
      if (!inside) cut();
      if (!opaque) walk(child);
      if (!inside) cut();
    }
  };
  walk(root);
  return runs.filter(run => run.length);
}

export function createFindPanel({ host, model, label, show, edit, changed }) {
  const make = (tag, properties = {}) => Object.assign(document.createElement(tag), properties);
  const panel = make('div', { className: 'find-panel', hidden: true });
  panel.setAttribute('role', 'dialog');
  const field = () => make('input', { type: 'text', autocomplete: 'off', spellcheck: false });
  const query = field();
  const replacement = field();
  const matchCase = make('input', { type: 'checkbox' });
  const count = make('span', { className: 'find-count' });
  count.setAttribute('role', 'status');
  const button = (key, text) => { const element = make('button', { type: 'button', textContent: text ?? '' }); element.dataset.find = key; return element; };
  const buttons = { previous: button('previous', '↑'), next: button('next', '↓'), close: button('close', '×'), one: button('one'), all: button('all') };
  const row = (...children) => { const element = make('div', { className: 'find-row' }); element.append(...children); return element; };
  const caption = [make('span'), make('span'), make('span')];
  const named = (text, input) => { const element = make('label'); element.append(text, input); return element; };
  const check = make('label', { className: 'find-case' });
  check.append(matchCase, caption[2]);
  panel.append(row(named(caption[0], query), count, buttons.previous, buttons.next, buttons.close),
    row(named(caption[1], replacement), buttons.one, buttons.all), check);
  host.append(panel);

  let matches = [];
  /** The occurrence on screen, or -1 before one is chosen. */
  let at = -1;
  let message = '';
  const options = () => ({ matchCase: matchCase.checked });

  function translate() {
    panel.setAttribute('aria-label', label('find-title'));
    [caption[0].textContent, caption[1].textContent, caption[2].textContent] = [label('find-query'), label('find-replacement'), label('find-case')];
    for (const [key, element] of Object.entries(buttons)) {
      const text = label(`find-${key}`);
      element.title = text;
      element.setAttribute('aria-label', text);
    }
    buttons.one.textContent = label('find-one');
    buttons.all.textContent = label('find-all');
  }

  const unmark = () => window.CSS?.highlights?.delete(MARK);
  /** Paints the occurrence on the slide, where the browser can do it without changing the page. */
  function mark() {
    unmark();
    const match = matches[at];
    if (!match || !window.CSS?.highlights) return;
    const target = match.field === 'title' ? document.getElementById('current-title')
      : match.object && document.querySelector(`#sheet [data-object="${match.object}"] .object-content`);
    if (!target) return;
    const pattern = lectureFindPattern(query.value, options());
    const found = runsOnPage(target).flatMap(nodes => [...nodes.map(node => node.data).join('').matchAll(pattern)].map(hit => ({ nodes, hit })))[match.nth];
    if (!found) return;
    const { nodes, hit } = found;
    const point = offset => {
      for (const node of nodes) {
        if (offset <= node.length) return [node, offset];
        offset -= node.length;
      }
      return [target, 0];
    };
    const range = document.createRange();
    range.setStart(...point(hit.index));
    range.setEnd(...point(hit.index + hit[0].length));
    window.CSS.highlights.set(MARK, new window.Highlight(range));
  }

  /** The lesson or the search changed: counts again, and keeps the position. */
  function refresh() {
    if (panel.hidden) return;
    matches = findLecture(model(), query.value, options());
    at = Math.min(at, matches.length - 1);
    count.textContent = message || (!query.value ? '' : !matches.length ? label('find-none') : at < 0 ? String(matches.length) : `${at + 1}/${matches.length}`);
    for (const key of ['previous', 'next', 'one', 'all']) buttons[key].disabled = !matches.length;
    mark();
  }

  function go(index) {
    if (!matches.length) return;
    at = (index + matches.length) % matches.length;
    show(matches[at]);
    refresh();
  }
  const step = way => go(at < 0 ? (way > 0 ? 0 : -1) : at + way);

  function replace(all) {
    if (!matches.length) return;
    // The first press shows what will be replaced.
    if (!all && at < 0) { go(0); return; }
    const index = all ? null : at;
    let total = 0;
    const before = at;
    if (!edit(draft => { total = replaceLecture(draft, query.value, replacement.value, options(), index); })) return;
    if (all) {
      at = -1;
      message = label('find-replaced').replace('{total}', total);
      refresh();
      message = '';
      return;
    }
    matches = findLecture(model(), query.value, options());
    // The next one, which is not inside what was just written.
    const inside = matches[before] ? replacement.value.match(lectureFindPattern(query.value, options()))?.length ?? 0 : 0;
    go(before + inside);
    if (!matches.length) refresh();
  }

  function close() {
    panel.hidden = true;
    unmark();
    changed();
  }

  for (const input of [query, matchCase]) input.addEventListener('input', () => { at = -1; refresh(); });
  buttons.previous.addEventListener('click', () => step(-1));
  buttons.next.addEventListener('click', () => step(1));
  buttons.one.addEventListener('click', () => replace(false));
  buttons.all.addEventListener('click', () => replace(true));
  buttons.close.addEventListener('click', close);
  panel.addEventListener('keydown', event => {
    if (event.key === 'Escape') close();
    else if (event.key === 'Enter' && event.target === query) step(event.shiftKey ? -1 : 1);
    else if (event.key === 'Enter' && event.target === replacement) replace(false);
    else return;
    event.preventDefault();
    event.stopPropagation();
  });

  return {
    refresh,
    translate,
    open() {
      translate();
      panel.hidden = false;
      at = -1;
      refresh();
      query.focus();
      query.select();
    },
  };
}
