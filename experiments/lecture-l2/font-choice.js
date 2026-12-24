import { LECTURE_ALIGNMENTS, LECTURE_FONT_LISTS, LECTURE_FONT_SIZES, LECTURE_FONTS, LECTURE_HIGHLIGHTS, LECTURE_TEXT_COLORS } from '../../assets/js/lecture/font.js';
import { LECTURE_THEME_FONTS } from '../../assets/js/lecture/theme.js';
import { strokeIcon } from '../../assets/js/ui/icons.js?v=1.1.183';
import { makeElement } from './canvas.js';

const NAMES = { arial: 'Arial', calibri: 'Calibri', verdana: 'Verdana', 'trebuchet-ms': 'Trebuchet MS', 'times-new-roman': 'Times New Roman', georgia: 'Georgia', cambria: 'Cambria', 'courier-new': 'Courier New' };

/** Lists of font and size, as in the other presentation editors. `onChoose(key, value)` receives 'theme' to follow the theme again. */
export function createFontChoice({ label, onChoose }) {
  const selects = Object.fromEntries(LECTURE_FONT_LISTS.map(key => {
    const select = makeElement('select');
    select.dataset.fontChoice = key;
    select.title = label(`text-${key}`);
    select.setAttribute('aria-label', select.title);
    // Shown when the chosen text has more than one.
    const mixed = new Option('—', '');
    mixed.hidden = true;
    select.add(mixed);
    select.add(new Option(label('text-theme'), 'theme'));
    for (const value of key === 'font' ? Object.keys(LECTURE_FONTS) : LECTURE_FONT_SIZES.map(String)) {
      const option = new Option(key === 'size' ? value : Object.hasOwn(LECTURE_THEME_FONTS, value) ? label(`theme-${value}`) : NAMES[value], value);
      if (key === 'font') option.style.setProperty('font-family', LECTURE_FONTS[value]);
      select.add(option);
    }
    select.addEventListener('change', () => { if (select.value) onChoose(key, select.value); });
    return [key, select];
  }));
  return {
    elements: Object.values(selects),
    show(values) { for (const key of LECTURE_FONT_LISTS) selects[key].value = values[key] ?? ''; },
  };
}

/** Shortcut of an alignment, as in Google Docs: Ctrl+Shift+L, E, R or J. */
export function alignOfKey(event) {
  if (!(event.ctrlKey || event.metaKey) || !event.shiftKey || event.altKey) return null;
  return { KeyL: 'left', KeyE: 'center', KeyR: 'right', KeyJ: 'justify' }[event.code] ?? null;
}

/** Buttons of alignment. `show` receives the one in use, or null for a mixture. */
export function createAlignChoice({ label, onChoose }) {
  const elements = LECTURE_ALIGNMENTS.map(align => {
    const button = makeElement('button');
    button.type = 'button';
    button.dataset.alignChoice = align;
    button.title = label(`align-${align}`);
    button.setAttribute('aria-label', button.title);
    button.append(strokeIcon(`align-${align}`, { className: 'tool-icon' }));
    // The text keeps the selection.
    button.addEventListener('mousedown', event => event.preventDefault());
    button.addEventListener('click', () => onChoose(align));
    return button;
  });
  return { elements, show(align) { for (const button of elements) button.setAttribute('aria-pressed', String(button.dataset.alignChoice === align)); } };
}

const themed = value => ['accent', 'heading', 'muted'].includes(value);
/** Name of a color of a text or of a highlighter. */
export const lectureColorName = (label, value) => label(themed(value) ? `theme-${value}` : `color-${value}`);

/** A sample of a color of a text ('color') or of a highlighter ('highlight'). 'theme' is none: the color of the theme. */
export function colorSample(key, value) {
  const sample = makeElement('span', `ink is-${key}`, 'A');
  if (value && value !== 'theme') sample.dataset.ink = value;
  return sample;
}
/** The options of a color, as [value, name], with the one that takes it away first. */
export const colorOptions = (label, key) => [['theme', label(key === 'color' ? 'text-theme' : 'highlight-none')],
  ...Object.keys(key === 'color' ? LECTURE_TEXT_COLORS : LECTURE_HIGHLIGHTS).map(value => [value, lectureColorName(label, value)])];

/**
 * Buttons of the text color and of the highlighter, for the bar of a text being written. The swatches open in the bar itself, so the
 * text keeps its selection. `onChoose(key, value)` as in the lists of font; `onToggle()` when the bar changes its size.
 */
export function createColorChoice({ label, onChoose, onToggle }) {
  const panel = makeElement('div', 'ink-panel');
  panel.hidden = true;
  let now = {};
  const press = (button, run) => {
    button.type = 'button';
    button.addEventListener('mousedown', event => event.preventDefault());
    button.addEventListener('click', run);
    return button;
  };
  const named = (button, name) => { button.title = name; button.setAttribute('aria-label', name); return button; };
  const close = () => {
    panel.hidden = true;
    delete panel.dataset.key;
    for (const button of buttons) button.setAttribute('aria-expanded', 'false');
  };
  const buttons = ['color', 'highlight'].map(key => {
    const button = named(makeElement('button'), label(`text-${key}`));
    button.dataset.inkChoice = key;
    button.setAttribute('aria-expanded', 'false');
    button.append(colorSample(key, 'theme'));
    return press(button, () => {
      const open = panel.dataset.key !== key;
      close();
      if (open) {
        panel.dataset.key = key;
        panel.hidden = false;
        button.setAttribute('aria-expanded', 'true');
        panel.replaceChildren(...colorOptions(label, key).map(([value, name]) => {
          const item = named(makeElement('button'), name);
          item.dataset.ink = value;
          item.setAttribute('aria-pressed', String(value === (now[key] ?? '')));
          item.append(colorSample(key, value));
          return press(item, () => { close(); onToggle(); onChoose(key, value); });
        }));
      }
      onToggle();
    });
  });
  return {
    buttons, panel, close,
    show(values) {
      now = values;
      for (const button of buttons) button.replaceChildren(colorSample(button.dataset.inkChoice, values[button.dataset.inkChoice]));
    },
  };
}
