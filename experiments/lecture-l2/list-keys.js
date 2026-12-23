import { editBoxLines } from '../../assets/js/lecture/text-box.js';
import { alignOfKey } from './font-choice.js';
import { listOfKey } from './rich-edit.js';

/** Applies a list action to the selected lines of a field and notifies it as typing. */
export function applyListAction(field, action) {
  const next = editBoxLines(field.value, field.selectionStart, field.selectionEnd, action);
  if (!next) return false;
  field.value = next.value;
  field.setSelectionRange(next.start, next.end);
  field.dispatchEvent(new Event('input', { bubbles: true }));
  return true;
}

/**
 * Keys of the field of a text box: Ctrl+Shift+7 and 8 are the buttons of the lists, and L, E, R and J the ones of the alignment. In an item, Tab and Shift+Tab change the
 * level and Enter starts the next one. After Esc, Tab leaves the field as usual. Returns true when the key was used here.
 */
export function createListKeys(field) {
  let released = false;
  return event => {
    const type = listOfKey(event) ?? alignOfKey(event);
    if (type) { event.preventDefault(); return applyListAction(field, type); }
    if (event.ctrlKey || event.metaKey || event.altKey) return false;
    if (event.key === 'Escape') { released = true; return false; }
    if (event.key === 'Tab') {
      if (released || !applyListAction(field, event.shiftKey ? 'outdent' : 'indent')) return false;
      event.preventDefault();
      return true;
    }
    if (event.key !== 'Shift') released = false;
    if (event.key !== 'Enter' || event.shiftKey || event.isComposing || !applyListAction(field, 'enter')) return false;
    event.preventDefault();
    return true;
  };
}
