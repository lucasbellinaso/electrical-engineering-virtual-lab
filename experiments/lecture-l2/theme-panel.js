import { storage } from '../../assets/js/i18n.js';
import { downloadBlob } from '../../assets/js/util.js?v=1.1.183';
import {
  combineLectureThemes, LECTURE_DEFAULT_THEME, LECTURE_NO_IMAGE, LECTURE_THEME_COLORS, LECTURE_THEME_FONTS, LECTURE_THEME_RANGES, LECTURE_THEMES,
  lectureThemeContrastIssues, parseLectureTheme, resolveLectureTheme, serializeLectureTheme,
} from '../../assets/js/lecture/theme.js';
import { makeElement } from './canvas.js';

const PERSON = 'eevl-lecture-theme-person';
const COURSE = 'eevl-lecture-theme-course';
const get = id => document.getElementById(id);

// Course theme file: kept in this browser and copied to the lessons created from it.
function readCourse() {
  const text = storage.get(COURSE);
  if (!text) return null;
  try { return parseLectureTheme(text); } catch { return null; }
}

export function createThemePanel({ label, say, edit, endGroup, refresh, lesson, slideId }) {
  const fields = new Map();
  let person = Object.hasOwn(LECTURE_THEMES, storage.get(PERSON) ?? '') ? storage.get(PERSON) : '';
  let course = readCourse();

  const slide = (from = lesson()) => from.slides.find(item => item.id === slideId());
  const onSlide = () => get('theme-scope').value === 'slide';
  const defaults = () => [
    { base: storage.get('eevl-theme') === 'dark' ? 'eevl-dark' : LECTURE_DEFAULT_THEME },
    person ? { base: person } : null, course?.theme,
  ];
  const resolveFor = (from, item) => resolveLectureTheme([...defaults(), from.theme, item?.theme]);
  const resolve = item => resolveFor(lesson(), item);
  /** A new base theme changes the colors. The background image is chosen apart and stays. */
  const keptImage = draft => {
    const own = target(draft).theme;
    const image = own?.image ?? (onSlide() && !own?.base ? draft.theme?.image : undefined);
    return image && image !== LECTURE_NO_IMAGE ? { image } : {};
  };
  const target = draft => onSlide() ? slide(draft) : draft;

  function store(key, value) {
    storage.set(key, value);
    if ((storage.get(key) ?? '') === value) return true;
    say('error-storage', true);
    return false;
  }

  function change(field, value, group) {
    edit(draft => {
      const owner = target(draft);
      // Local defaults are not part of the file: record them with the first adjustment that depends on them.
      const complete = owner.theme?.base || draft.theme?.base;
      const inherited = complete ? [owner.theme] : [...defaults(), draft.theme, onSlide() ? owner.theme : null];
      owner.theme = { ...combineLectureThemes(inherited), [field]: value };
    }, { group, preserveFields: true });
  }

  function options(select, entries) {
    const { value } = select;
    select.replaceChildren(...entries.map(([id, text]) => {
      const option = makeElement('option', '', text);
      option.value = id;
      return option;
    }));
    select.value = value;
  }

  function addField(name, type, container) {
    const field = makeElement('label');
    const title = makeElement('span');
    title.dataset.label = `theme-${name}`;
    const input = makeElement('input');
    input.type = type;
    input.dataset.theme = name;
    if (type === 'color') {
      input.addEventListener('input', () => change(name, input.value, `theme:${name}`));
      input.addEventListener('change', endGroup);
    } else {
      [input.min, input.max] = LECTURE_THEME_RANGES[name];
      input.addEventListener('change', () => {
        if (input.value && input.checkValidity()) change(name, input.valueAsNumber);
        else { say('error-layout', true); render(); }
      });
    }
    field.append(title, input);
    container.append(field);
    fields.set(name, input);
  }
  for (const name of LECTURE_THEME_COLORS) addField(name, 'color', get('theme-colors'));
  for (const name of Object.keys(LECTURE_THEME_RANGES)) addField(name, 'number', get('theme-numbers'));
  fields.set('font', get('theme-font'));

  function render() {
    const bases = Object.keys(LECTURE_THEMES).map(id => [id, label(`theme-${id}`)]);
    const own = target(lesson()).theme;
    const current = resolve(onSlide() ? slide() : null);
    options(get('theme-base'), [['', label('theme-inherit')], ...bases.map(([id, text]) =>
      [id, own?.base === id && Object.keys(own).length > 1 ? `${text} (${label('theme-custom')})` : text])]);
    get('theme-base').value = own?.base ?? '';
    options(get('theme-font'), Object.keys(LECTURE_THEME_FONTS).map(id => [id, label(`theme-${id}`)]));
    for (const [name, input] of fields) if (input.value !== String(current[name])) input.value = current[name];
    get('theme-origin').textContent = label(own ? 'theme-origin-own'
      : onSlide() && lesson().theme ? 'theme-origin-lesson' : 'theme-origin-default');

    const issues = lectureThemeContrastIssues(current);
    const contrast = get('theme-contrast');
    const ratio = new Intl.NumberFormat(document.documentElement.lang, { maximumFractionDigits: 1, roundingMode: 'floor' });
    const message = issues.length ? `${label('theme-contrast-low')} ${issues.map(({ front, back, ratio: value }) =>
      `${label(`theme-${front}`)} / ${label(`theme-${back}`)} ${ratio.format(value)}:1`).join('; ')}.` : label('theme-contrast-ok');
    if (contrast.textContent !== message) contrast.textContent = message;
    contrast.dataset.low = String(issues.length > 0);

    options(get('theme-person'), [['', label('theme-platform')], ...bases]);
    get('theme-person').value = person;
    get('theme-course').textContent = `${label('theme-course')} ${course?.name ?? label('theme-none')}`;
    get('theme-clear-course').disabled = !course;
  }

  function show(visible) {
    get('theme-panel').hidden = !visible;
    get('property-panel').hidden = visible;
    get('theme').setAttribute('aria-pressed', String(visible));
  }

  function setCourse(text) {
    const next = parseLectureTheme(text);
    if (!store(COURSE, text)) return;
    course = next;
    refresh();
    say('theme-course-set');
  }
  const lessonTheme = () => serializeLectureTheme(lesson().title.slice(0, 200), combineLectureThemes([...defaults(), lesson().theme]));

  get('theme').addEventListener('click', () => show(get('theme-panel').hidden));
  get('theme-scope').addEventListener('change', render);
  get('theme-base').addEventListener('change', event => {
    const { value } = event.target;
    edit(draft => {
      const image = keptImage(draft);
      if (value) target(draft).theme = { base: value, ...image };
      else if (!onSlide() && image.image) draft.theme = image;
      else delete target(draft).theme;
    });
  });
  get('theme-font').addEventListener('change', event => change('font', event.target.value));
  get('theme-person').addEventListener('change', event => {
    if (store(PERSON, event.target.value)) person = event.target.value;
    refresh();
  });
  get('theme-set-course').addEventListener('click', () => setCourse(lessonTheme()));
  get('theme-clear-course').addEventListener('click', () => {
    if (!store(COURSE, '')) return;
    course = null;
    refresh();
    say('theme-course-cleared');
    get('theme-set-course').focus();
  });
  get('theme-export').addEventListener('click', () =>
    downloadBlob(new Blob([lessonTheme()], { type: 'application/json;charset=utf-8' }), 'tema.eevl-theme.json'));
  get('theme-import').addEventListener('click', () => get('theme-file').click());
  get('theme-file').addEventListener('change', async event => {
    const [file] = event.target.files;
    event.target.value = '';
    if (!file) return;
    try {
      if (file.size > 65536) throw new TypeError('64 KB');
      setCourse(await file.text());
    } catch (error) { say('error-theme', error); }
  });

  return {
    render,
    resolve,
    resolveFor,
    defaults,
    show,
    start: model => course ? { ...model, theme: { ...course.theme } } : model,
  };
}
