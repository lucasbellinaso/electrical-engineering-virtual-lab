import { placeLectureMath } from '../../assets/js/lecture/math.js';
import { lectureSourceText } from '../../assets/js/lecture/sources.js';
import { makeElement } from './canvas.js';

const get = id => document.getElementById(id);
const DOUBLE_CLICK = 500;
const plain = text => text.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase();

/**
 * Window with everything that a reference can point to: numbered equations, sections, slides and sources.
 * `state()` gives the lesson and its numbers. open(current, done, cancel): done(id, kind) runs after the window closes, and `cancel` when nothing was chosen.
 */
export function createReferencePicker({ label, math, state, onNewSource }) {
  const dialog = get('reference-dialog');
  const search = get('reference-search');
  const list = get('reference-list');
  let done = null;
  let cancelled = null;
  let current = null;
  let groups = [];
  let origin = null;
  let last = null;
  window.addEventListener('click', event => { last = event.detail ? { x: event.clientX, y: event.clientY, time: event.timeStamp } : null; }, true);

  function choose(id, kind) {
    const finish = done;
    done = cancelled = null;
    dialog.close();
    finish(id, kind);
  }
  function item(kind, id, number, text) {
    const button = makeElement('button', 'reference-choice');
    button.type = 'button';
    button.dataset.target = id;
    if (id === current) button.setAttribute('aria-current', 'true');
    button.append(makeElement('strong', '', number), makeElement('span', '', text));
    button.addEventListener('click', event => {
      // The second half of the double click that opened the window, in the same place, is not a choice.
      if (origin && event.timeStamp - origin.time < DOUBLE_CLICK && Math.hypot(event.clientX - origin.x, event.clientY - origin.y) < 6) return;
      choose(id, kind);
    });
    return { button, words: plain(`${number} ${text}`) };
  }
  function build() {
    const { lesson, numbers } = state();
    const titleOf = id => {
      const index = lesson.slides.findIndex(slide => slide.id === id);
      return lesson.slides[index].title || `${label('slide')} ${index + 1}`;
    };
    const cited = new Map(numbers.cited.map(source => [source.id, numbers.targets.get(source.id).text]));
    groups = [
      ['equation', label('ref-no-equation'), numbers.equations.map(({ id, text, latex, slideId }) => {
        const entry = item('equation', id, text, latex);
        const drawing = makeElement('code');
        const show = result => { if (result.svg && drawing.isConnected) placeLectureMath(drawing, result); };
        drawing.textContent = latex;
        entry.button.lastChild.replaceChildren(drawing, makeElement('small', '', titleOf(slideId)));
        if (latex.trim()) void Promise.resolve(math.request({ latex, mode: 'display' })).then(show);
        return entry;
      })],
      ['section', label('ref-no-section'), numbers.sections.map(({ id, number, title }) => item('section', id, String(number), title))],
      ['slide', '', lesson.slides.map((slide, index) => item('slide', slide.id, String(index + 1), titleOf(slide.id)))],
      ['source', label('ref-no-source'), (lesson.sources ?? []).map(source => item('source', source.id, cited.get(source.id) ?? '[ ]', lectureSourceText(source, lesson.lang)))],
    ];
    list.replaceChildren(...groups.flatMap(([kind, empty, items]) => {
      const box = makeElement('div', 'reference-group');
      box.dataset.kind = kind;
      box.setAttribute('role', 'group');
      box.setAttribute('aria-label', label(`ref-${kind}`));
      box.append(makeElement('h3', '', label(`ref-${kind}`)), ...items.map(({ button }) => button));
      if (!items.length) box.append(makeElement('p', 'hint', empty));
      return [box];
    }));
    filter();
  }
  function filter() {
    const words = plain(search.value).split(/\s+/).filter(Boolean);
    for (const [kind, , items] of groups) {
      let shown = 0;
      for (const { button, words: text } of items) {
        button.hidden = !words.every(word => text.includes(word));
        if (!button.hidden) shown++;
      }
      list.querySelector(`[data-kind="${kind}"]`).hidden = !!words.length && !shown;
    }
  }
  search.addEventListener('input', filter);
  const visible = () => [...list.querySelectorAll('.reference-choice:not([hidden])')];
  dialog.addEventListener('keydown', event => {
    const items = visible();
    const at = items.indexOf(document.activeElement);
    if (event.key === 'Enter' && document.activeElement === search) { event.preventDefault(); if (search.value.trim()) items[0]?.click(); return; }
    const next = { ArrowDown: at + 1, ArrowUp: at - 1 }[event.key];
    if (next === undefined) return;
    event.preventDefault();
    if (next < 0) search.focus();
    else items[next]?.focus();
  });
  dialog.addEventListener('close', () => { const cancel = cancelled; done = cancelled = null; cancel?.(); });
  get('reference-cancel').addEventListener('click', () => dialog.close());
  get('reference-sources').addEventListener('click', () => onNewSource(() => build()));

  return {
    open(id, finish, cancel) {
      [current, done, cancelled] = [id, finish, cancel];
      search.value = '';
      dialog.showModal();
      origin = last;
      build();
      search.focus();
      list.querySelector('[aria-current]')?.scrollIntoView({ block: 'nearest' });
    },
  };
}
