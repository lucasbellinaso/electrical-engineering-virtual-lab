import { isLectureApp, isLectureAppInside } from '../../assets/js/lecture/app.js';
import { isLectureQuestion } from '../../assets/js/lecture/question.js';
import { isLectureSimPart } from '../../assets/js/lecture/sim.js';
import { makeElement } from './canvas.js';

const get = id => document.getElementById(id);

/** What the teacher has to know before the .zip goes to a Moodle. */
export function createScormDialog({ label }) {
  const dialog = get('scorm-dialog');
  let answer = null;
  const close = value => {
    const resolve = answer;
    answer = null;
    if (dialog.open) dialog.close();
    resolve?.(value);
  };
  get('scorm-accept').addEventListener('click', () => close(true));
  get('scorm-cancel').addEventListener('click', () => close(false));
  dialog.addEventListener('close', () => { if (!dialog.open) close(false); });
  const text = (key, values = {}) => Object.entries(values).reduce((all, [name, value]) => all.replaceAll(`{${name}}`, value), label(key));
  const list = (tag, items) => { const element = makeElement(tag); element.append(...items.map(item => makeElement('li', '', item))); return element; };

  return {
    /** Asks. `size` in bytes, and `missing` is the message of what could not go in the .zip, or null. */
    confirm({ name, size, model, missing }) {
      close(false);
      // A hidden slide is not in the lesson of the student.
      const contents = model.slides.filter(({ skip }) => !skip).flatMap(({ objects }) => objects).map(({ content }) => content);
      const questions = contents.filter(isLectureQuestion), essay = ({ attrs }) => attrs['data-question'] === 'essay';
      const graded = questions.filter(node => !essay(node) && Number(node.attrs['data-weight'] ?? 1) > 0).length, essays = questions.filter(essay).length;
      const online = contents.filter(node => isLectureSimPart(node) || (isLectureApp(node) && !isLectureAppInside(node))).length;
      const megabytes = Math.max(size / 1e6, 0.1).toLocaleString(document.documentElement.lang, { maximumFractionDigits: 1 });
      get('scorm-summary').textContent = text('scorm-summary', { name, size: megabytes });
      get('scorm-report').replaceChildren(...(missing ? [makeElement('p', 'scorm-missing', text(`scorm-${missing.key}`, missing.params))] : []),
        makeElement('h3', '', label('scorm-grade')), list('ul', [graded ? text('scorm-graded', { n: graded }) : label('scorm-ungraded'), ...(essays ? [text('scorm-essay', { n: essays })] : []), ...(graded ? [label('scorm-study')] : [])]),
        ...(online ? [makeElement('p', '', text('scorm-online', { n: online }))] : []),
        makeElement('h3', '', label('scorm-how')), list('ol', ['scorm-step-add', 'scorm-step-navigation', 'scorm-step-try'].map(key => label(key))));
      dialog.showModal();
      get('scorm-accept').focus();
      return new Promise(resolve => { answer = resolve; });
    },
  };
}
