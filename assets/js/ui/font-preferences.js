// Shared font-size scale for the text panels of EEVL applications.
// The host chooses its own storage key and CSS property; figures and canvas are unaffected.
import {createSizePicker} from '../size-picker.js?v=1.1.87';

export const FONT_SIZES = Object.freeze({small: 12, medium: 13, large: 16, xlarge: 20});
export const FONT_LABEL = Object.freeze({small: 'fontSmall', medium: 'fontMedium', large: 'fontLarge', xlarge: 'fontXlarge'});
export const parseFont = raw => Object.hasOwn(FONT_SIZES, raw) ? raw : 'medium';

/** Uses the same accessible size picker as the Scripts editor, backed by the native select. */
export function createFontPicker({button, select, value, tr}) {
  select.value = parseFont(value);
  return createSizePicker({
    button, value: select.value, label: () => tr('fontLabel'),
    options: Object.keys(FONT_SIZES).map(value => ({value, label: () => tr(FONT_LABEL[value])})),
    onChange(next) {
      select.value = next;
      select.dispatchEvent(new Event('change', {bubbles: true}));
    },
  });
}
