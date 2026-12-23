import { LECTURE_THEMES, lectureContrast, resolveLectureTheme } from '../../assets/js/lecture/theme.js';
import { makeElement, paintBackground, paintTheme } from './canvas.js';
import { readLectureBackground } from './image-file.js';

const get = id => document.getElementById(id);
// In the order of the names in the message background-colors.
const COLORS = ['#ffffff', '#f4f6f9', '#e3e9f1', '#fbf7ee', '#fff6d6', '#fde8dc', '#fbe3e8', '#efe6f8',
  '#e1eefb', '#dff3f1', '#e4f3e2', '#d9d9d9', '#5f6b78', '#ffd966', '#e07b28', '#185d9e',
  '#163553', '#101c25', '#0f5e5a', '#173a2f', '#8a3b12', '#7a1f2b', '#57306f', '#000000'];

/**
 * Background window: a color, an image of the computer or the background of the theme.
 * open(theme, image, done): the theme and image of the slide, and done(choice, all) with the choice of setLectureBackground.
 */
export function createBackgroundDialog({ label }) {
  const dialog = get('background-dialog');
  let theme;
  let choice;
  let done;
  let version = 0;

  function paint(note = '') {
    const color = choice.color ?? (choice.image ? theme.background : LECTURE_THEMES[theme.base].background);
    const shown = { ...resolveLectureTheme([{ base: theme.base }]), ...theme, background: color };
    const preview = get('background-preview');
    paintTheme(preview, shown);
    paintBackground(preview, choice.image);
    for (const button of get('background-colors').children) button.setAttribute('aria-pressed', String(button.dataset.color === choice.color));
    get('background-custom').value = color;
    get('background-choose').setAttribute('aria-pressed', String(!!choice.image));
    get('background-remove').setAttribute('aria-pressed', String(!choice.image && !choice.color));
    const low = choice.color && ['text', 'heading'].some(name => lectureContrast(shown[name], color) < 4.5);
    get('background-note').textContent = note || label(low ? 'background-contrast'
      : choice.image && !choice.image.startsWith('data:') ? 'background-linked' : 'background-removed');
    get('background-note').hidden = !note && !low && !(choice.image && !choice.image.startsWith('data:')) && !!(choice.color || choice.image);
  }
  const choose = next => { version++; choice = next; paint(); };

  get('background-colors').append(...COLORS.map(color => {
    const button = makeElement('button', 'swatch');
    button.type = 'button';
    button.dataset.color = color;
    button.style.setProperty('background', color);
    button.addEventListener('click', () => choose({ color }));
    return button;
  }));
  get('background-custom').addEventListener('input', event => choose({ color: event.target.value }));
  get('background-remove').addEventListener('click', () => choose({}));
  get('background-choose').addEventListener('click', () => get('background-file').click());
  get('background-file').addEventListener('change', async event => {
    const [file] = event.target.files;
    event.target.value = '';
    if (!file) return;
    const current = ++version;
    try {
      const { src, reduced, removed } = await readLectureBackground(file);
      if (current !== version || !dialog.open) return;
      choice = { image: src };
      paint(reduced ? label('background-reduced') : removed ? label('svg-cleaned') : '');
    } catch { if (current === version && dialog.open) paint(label('error-background')); }
  });
  const apply = all => {
    const [finish, chosen] = [done, choice];
    dialog.close();
    finish(chosen, all);
  };
  get('background-slide').addEventListener('click', () => apply(false));
  get('background-all').addEventListener('click', () => apply(true));
  get('background-cancel').addEventListener('click', () => dialog.close());
  dialog.addEventListener('close', () => {
    version++;
    paintBackground(get('background-preview'), null);
  });

  return {
    open(current, image, finish) {
      theme = current;
      done = finish;
      choice = image ? { image } : theme.background === LECTURE_THEMES[theme.base].background ? {} : { color: theme.background };
      const names = label('background-colors').split(', ');
      [...get('background-colors').children].forEach((button, index) => {
        button.title = names[index];
        button.setAttribute('aria-label', names[index]);
      });
      paint();
      dialog.showModal();
      (get('background-colors').querySelector('[aria-pressed="true"]') ?? get('background-colors').firstElementChild).focus();
    },
  };
}
