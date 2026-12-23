const TYPE = 'application/x-eevl-lecture-object';
const FIELD = 'input, textarea, select, [contenteditable]';

/**
 * Clipboard of the objects. Ctrl+C, X and V arrive as events of the browser, so the objects also pass to another tab with the editor,
 * and an image or a text copied in another program can be pasted. The menu has no access to that content: it pastes the last ones.
 * What is pasted is only data, checked by the format before it enters the lesson.
 */
export function createObjectClipboard({ selected, textOf, busy, onStage, remove, paste, pasteText, pasteImage, origin }) {
  let kept = null;
  let intended = false;

  function write(event) {
    const objects = selected();
    const typed = document.activeElement?.closest(FIELD) || !(getSelection()?.isCollapsed ?? true);
    if (!objects.length || busy() || !intended && (typed || !onStage())) return null;
    kept = structuredClone(objects);
    event.clipboardData.setData(TYPE, JSON.stringify({ objects, origin: origin() }));
    event.clipboardData.setData('text/plain', textOf());
    event.preventDefault();
    return true;
  }
  document.addEventListener('copy', write);
  document.addEventListener('cut', event => {
    if (write(event)) remove();
  });
  document.addEventListener('paste', event => {
    // The keys act on the slide only; the menu has its own command.
    if (busy() || !onStage() || document.activeElement?.closest(FIELD)) return;
    const data = event.clipboardData;
    const own = data.getData(TYPE);
    const image = [...data.files].find(({ type }) => type.startsWith('image/'));
    const text = data.getData('text/plain').replaceAll('\0', '');
    if (own) {
      let copied;
      try { copied = JSON.parse(own); } catch { return; }
      if (!Array.isArray(copied?.objects)) return;
      // In another lesson the same ids are of other things.
      paste(copied.objects, !!copied.origin && copied.origin !== origin());
    } else if (image) pasteImage(image);
    else if (text.trim()) pasteText(text.trim());
    else return;
    event.preventDefault();
  });

  return {
    get full() { return !!kept; },
    copy() {
      const objects = selected();
      if (!objects.length) return;
      kept = structuredClone(objects);
      // Also for the other programs, when the browser allows it.
      intended = true;
      try { document.execCommand('copy'); } finally { intended = false; }
    },
    paste() { if (kept) paste(structuredClone(kept)); },
  };
}
