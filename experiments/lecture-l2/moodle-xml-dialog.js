import { lectureMoodleQuestions } from '../../assets/js/lecture/moodle-xml.js';
import { makeElement } from './canvas.js';

const get = id => document.getElementById(id);
const LEVELS = ['same', 'near', 'none'];

/** The questions of the lesson, what Moodle does with each one, and which ones go to the file. */
export function createMoodleXmlDialog({ label }) {
  const dialog = get('moodle-xml-dialog'), report = get('moodle-xml-report'), accept = get('moodle-xml-accept');
  let answer = null;
  let entries = [];
  const close = value => {
    const resolve = answer;
    answer = null;
    if (dialog.open) dialog.close();
    resolve?.(value);
  };
  const text = (key, values = {}) => Object.entries(values).reduce((all, [name, value]) => all.replaceAll(`{${name}}`, typeof value === 'number' ? value.toLocaleString(document.documentElement.lang) : value), label(key));
  const chosen = () => entries.filter((_, index) => report.querySelector(`input[data-question="${index}"]`)?.checked);
  const count = () => {
    const { length } = chosen();
    accept.disabled = !length;
    accept.textContent = length ? text('moodle-xml-accept', { n: length }) : label('moodle-xml-nothing');
  };
  report.addEventListener('change', count);
  accept.addEventListener('click', () => close(chosen()));
  get('moodle-xml-cancel').addEventListener('click', () => close(null));
  dialog.addEventListener('close', () => { if (!dialog.open) close(null); });

  function row({ id, slide, title, type, level, notes }, index) {
    const item = makeElement('li', `moodle-question is-${level}`), name = makeElement('label'), box = makeElement('input');
    box.type = 'checkbox';
    box.dataset.question = index;
    // What Moodle grades in another way only goes when the teacher says so.
    box.checked = level === 'same';
    box.disabled = level === 'none';
    name.append(box, makeElement('span', '', title), makeElement('span', 'detail', `${label('slide')} ${slide + 1} · ${label(`question-${type}`)} · ID ${id}`));
    item.append(name);
    const important = notes.filter(note => note.level !== 'info'), others = notes.filter(note => note.level === 'info');
    if (notes.length) {
      const list = makeElement('ul');
      list.append(...[...important, ...others].map(({ code, level: of, values }) => makeElement('li', of === 'info' ? 'detail' : 'moodle-reason', text(`moodle-xml-${code}`, values))));
      item.append(list);
    }
    return item;
  }

  return {
    /** Asks. Resolves with the questions chosen, or null. `calculated` is what readLectureCalculated() found in this lesson. */
    choose(lesson, calculated) {
      close(null);
      entries = lectureMoodleQuestions(lesson, calculated);
      const groups = LEVELS.map(level => [level, entries.map((entry, index) => ({ entry, index })).filter(({ entry }) => entry.level === level)]).filter(([, list]) => list.length);
      get('moodle-xml-summary').textContent = entries.length ? label('moodle-xml-summary') : label('moodle-xml-empty');
      report.replaceChildren(...groups.flatMap(([level, list]) => {
        const element = makeElement('ul', 'moodle-questions');
        element.append(...list.map(({ entry, index }) => row(entry, index)));
        return [makeElement('h3', '', `${label(`moodle-xml-${level}`)} (${list.length})`), element];
      }), ...(entries.some(({ level }) => level !== 'none') ? [makeElement('h3', '', label('moodle-xml-know')), (() => {
        const element = makeElement('ul');
        element.append(...['moodle-xml-key', 'moodle-xml-only', 'moodle-xml-rules', 'moodle-xml-number', 'moodle-xml-how'].map(key => makeElement('li', '', label(key))));
        return element;
      })()] : []));
      count();
      dialog.showModal();
      (accept.disabled ? get('moodle-xml-cancel') : accept).focus();
      return new Promise(resolve => { answer = resolve; });
    },
  };
}
