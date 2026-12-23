import { nextLectureId } from '../../assets/js/lecture/editor-state.js';
import { addLectureSection, moveLectureSection, setLectureNumbering } from '../../assets/js/lecture/numbering-edit.js';
import { LECTURE_SOURCE_FIELDS, lectureSourceLink, lectureSourcesFromBibtex, lectureSourceText } from '../../assets/js/lecture/sources.js';
import { makeElement } from './canvas.js';

const get = id => document.getElementById(id);
const FIELDS = LECTURE_SOURCE_FIELDS;

/**
 * Window of the numbering: slides, sections, equations and sources. Each change goes to the lesson at once, as one step of the history.
 * `state()` gives { lesson, numbers, slideId }.
 */
export function createNumberingDialog({ label, state, edit }) {
  const dialog = get('numbering-dialog');
  let editing = null;
  let closed = null;
  const field = name => get(`source-${name}`);
  const say = (text, error = false) => { get('source-note').textContent = text; get('source-note').dataset.error = String(error); };
  const change = operation => { edit(operation); paint(); };
  const slideName = (slide, index) => `${index + 1} · ${slide.title || label('slide')}`;

  function tab(name) {
    for (const id of ['numbers', 'sources']) {
      get(`tab-${id}`).setAttribute('aria-selected', String(id === name));
      get(`tab-${id}`).tabIndex = id === name ? 0 : -1;
      get(`panel-${id}`).hidden = id !== name;
    }
  }
  function button(text, run, name = text) {
    const element = makeElement('button', '', text);
    element.type = 'button';
    element.title = name;
    element.setAttribute('aria-label', name);
    element.addEventListener('click', run);
    return element;
  }

  function sectionRow({ id, number, title, slideId }) {
    const { lesson } = state();
    const row = makeElement('li');
    row.dataset.section = id;
    const name = makeElement('input');
    name.type = 'text';
    name.value = title;
    name.setAttribute('aria-label', `${label('section-name')} ${number}`);
    name.addEventListener('change', () => {
      const value = name.value.trim();
      const own = slides => slides.find(({ section }) => section?.id === id).section;
      if (!value) { name.value = own(state().lesson.slides).title; return; }
      // The rows stay: a click on one of their buttons is what ends the typing.
      edit(draft => { own(draft.slides).title = value; });
    });
    const place = makeElement('select');
    place.setAttribute('aria-label', `${label('section-start')} · ${title}`);
    lesson.slides.forEach((slide, index) => {
      if (slide.section && slide.id !== slideId) return;
      place.add(new Option(slideName(slide, index), slide.id, false, slide.id === slideId));
    });
    place.addEventListener('change', () => {
      change(draft => moveLectureSection(draft, id, place.value));
      get('section-list').querySelector(`[data-section="${id}"] select`)?.focus();
    });
    row.append(makeElement('strong', '', String(number)), name, place, button('×', () => {
      change(draft => { delete draft.slides.find(({ section }) => section?.id === id).section; });
      get('add-section').focus();
    }, `${label('section-remove')} · ${title}`));
    return row;
  }

  /** The current slide or, when a section starts there already, the next one that is free. */
  function freeSlide() {
    const { lesson: { slides }, slideId } = state();
    const at = slides.findIndex(({ id }) => id === slideId);
    return [...slides.slice(at), ...slides.slice(0, at)].find(({ section }) => !section)?.id;
  }
  function addSection() {
    const slide = freeSlide();
    if (!slide) return;
    let id;
    change(draft => { id = addLectureSection(draft, slide, label('section-new')); });
    const name = get('section-list').querySelector(`[data-section="${id}"] input`);
    name?.focus();
    name?.select();
  }

  function sourceRow(source, number) {
    const { lesson } = state();
    const row = makeElement('li');
    row.dataset.source = source.id;
    if (source.id === editing) row.setAttribute('aria-current', 'true');
    const text = makeElement('span', '', lectureSourceText(source, lesson.lang));
    if (!number) text.append(' ', makeElement('small', '', label('source-uncited')));
    row.append(makeElement('strong', '', number ?? '–'), text,
      button(label('source-edit'), () => { fill(source); field('authors').focus(); }, `${label('source-edit')} · ${source.title}`),
      button('×', () => {
        if (editing === source.id) fill(null);
        change(draft => {
          draft.sources = draft.sources.filter(({ id }) => id !== source.id);
          if (!draft.sources.length) delete draft.sources;
        });
        say(number ? label('source-removed-cited') : '');
        field('authors').focus();
      }, `${label('source-remove')} · ${source.title}`));
    return row;
  }
  function fill(source) {
    editing = source?.id ?? null;
    for (const name of FIELDS) field(name).value = source?.[name] ?? '';
    get('source-save').textContent = label(editing ? 'source-save' : 'source-add');
    get('source-new').hidden = !editing;
    say('');
    for (const row of get('source-list').children) row.setAttribute('aria-current', String(row.dataset.source === editing));
  }

  function paint() {
    const { lesson, numbers } = state();
    const { slides, cover, equations, references } = lesson.numbering ?? {};
    get('number-slides').checked = !!slides;
    get('number-format').value = slides ?? 'n';
    get('number-format').disabled = get('number-cover').disabled = !slides;
    get('number-cover').checked = !!cover;
    get('number-equations').value = equations ?? 'lesson';
    get('section-list').replaceChildren(...numbers.sections.map(sectionRow));
    get('add-section').disabled = !freeSlide();
    get('show-references').checked = !references;
    const cited = new Set(numbers.cited.map(({ id }) => id));
    const rest = (lesson.sources ?? []).filter(({ id }) => !cited.has(id));
    get('source-list').replaceChildren(...numbers.cited.map(source => sourceRow(source, numbers.targets.get(source.id).text)), ...rest.map(source => sourceRow(source, null)));
    get('source-empty').hidden = !!lesson.sources;
  }

  const set = (key, value) => change(draft => setLectureNumbering(draft, key, value));
  get('number-slides').addEventListener('change', event => set('slides', event.target.checked ? get('number-format').value : null));
  get('number-format').addEventListener('change', event => set('slides', event.target.value));
  get('number-cover').addEventListener('change', event => set('cover', event.target.checked ? 'hidden' : null));
  get('number-equations').addEventListener('change', event => set('equations', event.target.value === 'section' ? 'section' : null));
  get('show-references').addEventListener('change', event => set('references', event.target.checked ? null : 'hidden'));
  get('add-section').addEventListener('click', addSection);

  get('source-form').addEventListener('submit', event => {
    event.preventDefault();
    const values = Object.fromEntries(FIELDS.map(name => [name, field(name).value.replace(/\s+/g, ' ').trim()]));
    if (!values.title) { say(label('source-no-title'), true); field('title').focus(); return; }
    const link = lectureSourceLink(values.link);
    if (link === null) { say(label('source-bad-link'), true); field('link').focus(); return; }
    const source = Object.fromEntries(Object.entries({ ...values, link }).filter(([, value]) => value));
    const id = editing;
    change(draft => {
      if (id) draft.sources = draft.sources.map(item => item.id === id ? { id, ...source } : item);
      else draft.sources = [...(draft.sources ?? []), { id: nextLectureId(draft, 'fonte'), ...source }];
    });
    fill(null);
    say(label(id ? 'source-saved' : 'source-added'));
    field('authors').focus();
  });
  get('source-new').addEventListener('click', () => { fill(null); field('authors').focus(); });
  get('bibtex-import').addEventListener('click', () => {
    const { sources, problems } = lectureSourcesFromBibtex(get('bibtex-text').value);
    const same = source => JSON.stringify(FIELDS.map(name => source[name] ?? ''));
    const known = new Set((state().lesson.sources ?? []).map(same));
    const added = sources.filter(source => { const key = same(source); return !known.has(key) && known.add(key); });
    if (added.length) change(draft => {
      for (const source of added) draft.sources = [...(draft.sources ?? []), { id: nextLectureId(draft, 'fonte'), ...source }];
    });
    const parts = [label('bibtex-added').replace('{n}', String(added.length))];
    if (sources.length > added.length) parts.push(label('bibtex-repeated').replace('{n}', String(sources.length - added.length)));
    if (problems.length) parts.push(`${label('bibtex-problems')} ${problems.slice(0, 8).join(', ')}.`);
    say(sources.length || problems.length ? parts.join(' ') : label('bibtex-none'), !sources.length || !!problems.length);
    if (added.length && !problems.length) get('bibtex-text').value = '';
  });

  for (const id of ['numbers', 'sources']) {
    get(`tab-${id}`).addEventListener('click', () => tab(id));
    get(`tab-${id}`).addEventListener('keydown', event => {
      if (event.key !== 'ArrowLeft' && event.key !== 'ArrowRight') return;
      const other = id === 'numbers' ? 'sources' : 'numbers';
      tab(other);
      get(`tab-${other}`).focus();
    });
  }
  get('numbering-close').addEventListener('click', () => dialog.close());
  dialog.addEventListener('close', () => { const finish = closed; closed = null; finish?.(); });

  return {
    /** The lesson changed by undo or redo. */
    refresh() { if (dialog.open) paint(); },
    /** `name`: 'numbers' or 'sources'. `section`: start one at the current slide, or go to the one that starts there. */
    open(name = 'numbers', { section = false, onClose = null } = {}) {
      closed = onClose;
      dialog.showModal();
      paint();
      fill(null);
      tab(name);
      if (!section) { get(name === 'sources' ? 'source-authors' : 'number-slides').focus(); return; }
      const { lesson, slideId } = state();
      const own = lesson.slides.find(({ id }) => id === slideId).section;
      if (!own) { addSection(); return; }
      get('section-list').querySelector(`[data-section="${own.id}"] input`).focus();
    },
  };
}
