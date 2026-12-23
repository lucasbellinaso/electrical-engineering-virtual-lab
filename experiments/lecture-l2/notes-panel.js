import { readLectureNote, writeLectureNote } from '../../assets/js/lecture/notes.js';
import { storage } from '../../assets/js/i18n.js';
import { bindSplitter } from '../../assets/js/ui/panel-layout.js?v=1.1.138';
import { createListKeys } from './list-keys.js';

const get = id => document.getElementById(id);
const HEIGHT = { min: 48, def: 84 };
/** Height that is always left for the slide. */
const SLIDE = 150;

/**
 * Notes of the presenter, below the slide. They are written as any text of the lesson, with the same marks.
 * `keys(field)` are the shortcuts of the marks. What is typed until the field loses the focus is one step of the history.
 */
export function createNotesPanel({ stage, edit, endGroup, bindMarks, slide }) {
  const [panel, field, splitter, convert] = ['notes-panel', 'notes-field', 'split-notes', 'notes-convert'].map(get);
  // Kept as text: "" is the choice of the program, which hides the notes when the window is too low for them.
  let choice = storage.get('eevl-lecture-notes') ?? '';
  let height = Number(storage.get('eevl-lecture-notes-height')) || null;
  const tall = matchMedia('(min-height: 540px)');
  let shown = null;

  const bounds = () => ({ min: HEIGHT.min, max: Math.max(HEIGHT.min, stage.clientHeight - SLIDE) });
  function setHeight(value) {
    height = value;
    if (value) stage.style.setProperty('--notes-height', `${Math.round(value)}px`);
    else stage.style.removeProperty('--notes-height');
  }
  setHeight(height);
  const divider = bindSplitter({
    el: splitter, axis: 'y', sign: -1, container: stage, getBounds: bounds,
    getSize: () => panel.offsetHeight || height || HEIGHT.def,
    setSize(value, final) { setHeight(value); if (final) storage.set('eevl-lecture-notes-height', String(Math.round(value))); },
    reset() { setHeight(null); storage.set('eevl-lecture-notes-height', ''); },
  });

  const wanted = () => choice ? choice === 'on' : tall.matches;
  function arrange() {
    // The keyboard of a phone makes the window low while the notes are being written.
    const visible = wanted() || (!choice && document.activeElement === field);
    panel.hidden = splitter.hidden = !visible;
    divider.paint();
  }
  tall.addEventListener('change', arrange);
  field.addEventListener('blur', () => { endGroup(); arrange(); });

  field.addEventListener('input', () => {
    const id = slide().id;
    edit(draft => writeLectureNote(draft, id, field.value), { group: `notes:${id}`, preserveFields: true });
  });
  // Another edit starts here, also after a change made somewhere else.
  field.addEventListener('focus', endGroup);
  field.addEventListener('keydown', createListKeys(field));
  bindMarks(field);
  // A structure that the marks do not have is only changed after a decision. It can be undone.
  convert.addEventListener('click', () => {
    endGroup();
    edit(draft => writeLectureNote(draft, slide().id, readLectureNote(slide()).text));
    field.focus();
  });

  arrange();
  return {
    get visible() { return !panel.hidden; },
    render(typing) {
      const current = slide();
      const { text, faithful } = readLectureNote(current);
      // While it is being written, the field is what the person typed, and not how the program would write it.
      if (!(typing && document.activeElement === field && shown === current.id) && field.value !== text) field.value = text;
      if (shown !== current.id) field.scrollTop = 0;
      shown = current.id;
      field.readOnly = !faithful;
      convert.parentElement.hidden = faithful;
    },
    show(visible) {
      choice = visible ? 'on' : 'off';
      storage.set('eevl-lecture-notes', choice);
      arrange();
    },
    focus() { if (panel.hidden) this.show(true); field.focus(); },
  };
}
