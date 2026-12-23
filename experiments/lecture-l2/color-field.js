import { LECTURE_FILL_COLORS } from '../../assets/js/lecture/fill.js';
import { makeElement } from './canvas.js';

/**
 * Choice among the colors of the theme or a free one. `extra` are other options before the colors, as [value, text]. A value that is
 * null shows a mixture. `write(value, live)` receives `live` while the picker of the free color is moved.
 */
export function createColorField({ label, name, title, value, extra = [], write, endGroup, reopen }) {
  const custom = value?.[0] === '#';
  const field = makeElement('label');
  const select = makeElement('select');
  select.dataset.field = name;
  const mixed = new Option('—', '', false, value === null);
  mixed.hidden = true;
  select.add(mixed);
  for (const [id, text] of [...extra, ...LECTURE_FILL_COLORS.map(id => [id, `${label('theme')}: ${label(`theme-${id}`)}`]), ['custom', label('shape-custom')]]) {
    select.add(new Option(text, id, false, id === (custom ? 'custom' : value)));
  }
  select.addEventListener('change', () => { write(select.value === 'custom' ? '#d9480f' : select.value, false); reopen?.(name); });
  field.append(makeElement('span', '', title), select);
  if (custom) {
    const picker = makeElement('input');
    picker.type = 'color';
    picker.value = value.toLowerCase();
    picker.dataset.field = `${name}-custom`;
    picker.setAttribute('aria-label', `${title} · ${label('shape-custom')}`);
    picker.addEventListener('input', () => write(picker.value, true));
    picker.addEventListener('change', endGroup);
    field.append(picker);
  }
  return field;
}
