import { EEVL_SITE, LECTURE_APP_SETUP, LECTURE_COMPACT_APPS, lectureAppLink, mountLectureApp } from '../../assets/js/lecture/app.js';
import { fitLimit, formatLimits, limitWithin, parseLimits } from '../../assets/js/lesson-limits.js';
import { makeElement } from './canvas.js';
import { previewSite } from './presentation.js';

const get = id => document.getElementById(id);

/**
 * The teacher leaves the application as it has to open in the slide, and chooses the controls that the student changes. The application
 * runs as in the presentation and tells its values at each change: see setupLessonParts in assets/js/lesson-view.js.
 */
export function createAppSetup({ label, lessonLanguage }) {
  const dialog = get('app-setup');
  const [place, refused, choice, list, ranges, rows, wrong, use] = ['app-setup-place', 'app-setup-refused', 'app-setup-controls', 'app-setup-list', 'app-setup-ranges', 'app-setup-rows', 'app-setup-wrong', 'app-setup-use'].map(get);
  let done = null;
  let content = null;
  /** Last message of the application with values that it accepts. */
  let told = null;
  /** The values of the application itself, known when it opens without the ones of the teacher. */
  let original = null;
  /** The controls that the lesson has, until the application says which ones exist. */
  let free = null;
  /** The limits that the lesson has, by control. */
  let limits = {};

  const finish = attrs => {
    const callback = done;
    done = null;
    dialog.close();
    if (attrs) callback?.(attrs);
  };

  function load(attrs) {
    told = original = null;
    use.disabled = choice.disabled = true;
    list.replaceChildren();
    rows.replaceChildren();
    ranges.hidden = true;
    refused.textContent = wrong.textContent = '';
    const element = makeElement('div');
    element.lang = lessonLanguage();
    // Values that the application does not accept are not the ones of the teacher: it says so and opens with its own.
    for (const name of ['data-app', 'data-app-view', 'data-app-values', 'data-app-part']) if (attrs[name] !== undefined) element.setAttribute(name, attrs[name]);
    element.dataset.appSetup = '';
    const link = makeElement('a', '', lectureAppLink(content).children.join(''));
    link.href = lectureAppLink(content).attrs.href;
    element.append(link);
    place.replaceChildren(element);
    mountLectureApp(element, EEVL_SITE, previewSite, LECTURE_COMPACT_APPS);
  }

  /** Minimum, maximum and step of each numeric control. An empty field is the one of the application, in grey. */
  function showRanges(controls) {
    rows.replaceChildren(...controls.filter(({ range }) => range).map(({ name, label: title, range }) => {
      const row = makeElement('div', 'app-setup-row');
      row.dataset.name = name;
      row.append(makeElement('span', '', title), ...['min', 'max', 'step'].map(key => {
        const line = makeElement('label', '', label(`app-setup-${key}`));
        const field = makeElement('input');
        field.type = 'number';
        field.step = 'any';
        field.dataset.key = key;
        field.placeholder = range[key];
        field.value = (Object.hasOwn(limits, name) ? limits[name][key] : undefined) ?? '';
        field.setAttribute('aria-label', `${title}: ${label(`app-setup-${key}`)}`);
        line.append(field);
        return line;
      }));
      return row;
    }));
    ranges.open = Object.keys(limits).length > 0;
  }

  /** The limits on the screen, or the reason why they do not serve. Only the controls that the student changes have them. */
  function readRanges() {
    const found = {};
    for (const row of rows.children) {
      if (row.hidden) continue;
      const { label: title, range } = told.controls.find(({ name }) => name === row.dataset.name);
      const fields = [...row.querySelectorAll('input')];
      const given = Object.fromEntries(fields.filter(field => field.value !== '' && Number(field.value) !== range[field.dataset.key]).map(field => [field.dataset.key, Number(field.value)]));
      const all = limitWithin(range, given);
      const text = value => value.toLocaleString(document.documentElement.lang);
      const say = key => label(key).replace('{control}', title).replaceAll('{min}', text(range.min)).replaceAll('{max}', text(range.max)).replaceAll('{step}', text(range.step)).replaceAll('{value}', text(range.value));
      // The application would refuse, or change, a number out of its own steps.
      if (fields.some(field => field.validity.badInput) || !all || Object.keys(given).some(key => given[key] !== all[key])) return { problem: say('app-setup-range-wrong') };
      if (!Object.keys(given).length) continue;
      if (fitLimit(range.value, all) !== range.value) return { problem: say('app-setup-range-value') };
      // What the lesson keeps has up to six decimal places.
      if (!parseLimits(formatLimits({ [row.dataset.name]: given }))) return { problem: say('app-setup-range-wrong') };
      found[row.dataset.name] = given;
    }
    return { found };
  }

  let valid = false;
  function refresh() {
    if (!told) return;
    const checked = [...list.querySelectorAll('input')].filter(box => box.checked).map(box => box.value);
    for (const row of rows.children) row.hidden = !checked.includes(row.dataset.name);
    ranges.hidden = [...rows.children].every(row => row.hidden);
    const { problem = '' } = readRanges();
    if (problem) ranges.open = true;
    if (wrong.textContent !== problem) wrong.textContent = problem;
    use.disabled = !valid || Boolean(problem);
  }
  for (const type of ['input', 'change']) choice.addEventListener(type, refresh);

  function showControls(controls) {
    list.replaceChildren(...controls.map(({ name, label: title }) => {
      const line = makeElement('label', 'window-check');
      const box = makeElement('input');
      box.type = 'checkbox';
      box.value = name;
      box.checked = !free || free.includes(name);
      line.append(box, title);
      return line;
    }));
    choice.disabled = false;
  }

  window.addEventListener('message', ({ source, data }) => {
    const frame = place.querySelector('iframe');
    if (!frame || source !== frame.contentWindow || !data?.eevlLessonApp) return;
    // What is on the screen is not what would go in the lesson: the teacher corrects it first.
    valid = Boolean(data.eevlLessonApp.values);
    if (!valid) use.disabled = true;
    refused.textContent = valid ? '' : label('app-setup-refused');
    if (!valid) return;
    const first = !told;
    told = data.eevlLessonApp;
    if (!first) { refresh(); return; }
    if (!place.firstElementChild.hasAttribute('data-app-values')) original = JSON.stringify(told.values);
    showControls(told.controls);
    showRanges(told.controls);
    refresh();
  });

  use.addEventListener('click', () => {
    const boxes = [...list.querySelectorAll('input')];
    const values = JSON.stringify(told.values);
    const { found, problem } = readRanges();
    if (problem) return;
    finish({
      // What is as the application opens by itself stays out of the lesson, and follows the application.
      'data-app-values': values === original ? undefined : values,
      'data-app-part': told.part === told.parts[0] ? undefined : told.part,
      'data-app-controls': boxes.every(box => box.checked) ? undefined : boxes.filter(box => box.checked).map(box => box.value).join(' '),
      'data-app-limits': formatLimits(found) || undefined,
    });
  });
  get('app-setup-original').addEventListener('click', () => {
    free = null;
    limits = {};
    load({ ...content.attrs, ...Object.fromEntries(LECTURE_APP_SETUP.map(name => [name, undefined])) });
  });
  get('app-setup-cancel').addEventListener('click', () => finish(null));
  // Without the dialog, the application does not go on running.
  dialog.addEventListener('close', () => { if (!dialog.open) { done = null; place.replaceChildren(); } });

  return {
    /** `callback` receives the attributes of LECTURE_APP_SETUP. The ones without a value leave the element. */
    open(application, callback) {
      content = application;
      done = callback;
      free = application.attrs['data-app-controls']?.split(' ').filter(Boolean) ?? null;
      limits = parseLimits(application.attrs['data-app-limits'] ?? '') ?? {};
      get('app-setup-title').textContent = `${label('app-setup-title')} · ${lectureAppLink(application).children.join('')}`;
      dialog.showModal();
      load(application.attrs);
    },
  };
}
