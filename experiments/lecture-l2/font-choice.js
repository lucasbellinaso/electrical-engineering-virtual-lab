import { LECTURE_ALIGNMENTS, LECTURE_FONT_KEYS, LECTURE_FONT_SIZES, LECTURE_FONTS } from '../../assets/js/lecture/font.js';
import { LECTURE_THEME_FONTS } from '../../assets/js/lecture/theme.js';
import { strokeIcon } from '../../assets/js/ui/icons.js?v=1.1.183';
import { makeElement } from './canvas.js';

const NAMES = { arial: 'Arial', calibri: 'Calibri', verdana: 'Verdana', 'trebuchet-ms': 'Trebuchet MS', 'times-new-roman': 'Times New Roman', georgia: 'Georgia', cambria: 'Cambria', 'courier-new': 'Courier New' };

/** Lists of font and size, as in the other presentation editors. `onChoose(key, value)` receives 'theme' to follow the theme again. */
export function createFontChoice({ label, onChoose }) {
  const selects = Object.fromEntries(LECTURE_FONT_KEYS.map(key => {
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
    show(values) { for (const key of LECTURE_FONT_KEYS) selects[key].value = values[key] ?? ''; },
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
