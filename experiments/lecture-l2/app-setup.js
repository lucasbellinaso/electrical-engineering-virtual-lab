import { EEVL_SITE, LECTURE_APP_SETUP, LECTURE_COMPACT_APPS, lectureAppLink, mountLectureApp } from '../../assets/js/lecture/app.js';
import { makeElement } from './canvas.js';
import { previewSite } from './presentation.js';

const get = id => document.getElementById(id);

/**
 * The teacher leaves the application as it has to open in the slide, and chooses the controls that the student changes. The application
 * runs as in the presentation and tells its values at each change: see setupLessonParts in assets/js/lesson-view.js.
 */
export function createAppSetup({ label, lessonLanguage }) {
  const dialog = get('app-setup');
  const [place, refused, choice, list, use] = ['app-setup-place', 'app-setup-refused', 'app-setup-controls', 'app-setup-list', 'app-setup-use'].map(get);
  let done = null;
  let content = null;
  /** Last message of the application with values that it accepts. */
  let told = null;
  /** The values of the application itself, known when it opens without the ones of the teacher. */
  let original = null;
  /** The controls that the lesson has, until the application says which ones exist. */
  let free = null;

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
    refused.textContent = '';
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
    const valid = Boolean(data.eevlLessonApp.values);
    use.disabled = !valid;
    refused.textContent = valid ? '' : label('app-setup-refused');
    if (!valid) return;
    const first = !told;
    told = data.eevlLessonApp;
    if (!first) return;
    if (!place.firstElementChild.hasAttribute('data-app-values')) original = JSON.stringify(told.values);
    showControls(told.controls);
  });

  use.addEventListener('click', () => {
    const boxes = [...list.querySelectorAll('input')];
    const values = JSON.stringify(told.values);
    finish({
      // What is as the application opens by itself stays out of the lesson, and follows the application.
      'data-app-values': values === original ? undefined : values,
      'data-app-part': told.part === told.parts[0] ? undefined : told.part,
      'data-app-controls': boxes.every(box => box.checked) ? undefined : boxes.filter(box => box.checked).map(box => box.value).join(' '),
    });
  });
  get('app-setup-original').addEventListener('click', () => {
    free = null;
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
      get('app-setup-title').textContent = `${label('app-setup-title')} · ${lectureAppLink(application).children.join('')}`;
      dialog.showModal();
      load(application.attrs);
    },
  };
}
