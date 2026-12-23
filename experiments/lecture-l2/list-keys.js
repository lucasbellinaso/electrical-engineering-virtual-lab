import { editLectureListLines } from '../../assets/js/lecture/text.js';

/** Applies a list action to the selected lines of a field and notifies it as typing. */
export function applyListAction(field, action) {
  const next = editLectureListLines(field.value, field.selectionStart, field.selectionEnd, action);
  if (!next) return false;
  field.value = next.value;
  field.setSelectionRange(next.start, next.end);
  field.dispatchEvent(new Event('input', { bubbles: true }));
  return true;
}

/**
 * Keys of a list field: Tab and Shift+Tab change the level and Enter starts the next item.
 * After Esc, Tab leaves the field as usual. Returns true when the key was used here.
 */
export function createListKeys(field) {
  let released = false;
  return event => {
    if (event.ctrlKey || event.metaKey || event.altKey) return false;
    if (event.key === 'Escape') { released = true; return false; }
    if (event.key === 'Tab') {
      if (released) return false;
      event.preventDefault();
      applyListAction(field, event.shiftKey ? 'outdent' : 'indent');
      return true;
    }
    if (event.key !== 'Shift') released = false;
    if (event.key !== 'Enter' || event.shiftKey || event.isComposing || !applyListAction(field, 'enter')) return false;
    event.preventDefault();
    return true;
  };
}
