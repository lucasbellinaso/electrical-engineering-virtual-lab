// Texts of the demo examples, kept in memory while the page is open: an example is read once; switching keeps the edits of the one left.
// Pure module (the loader is passed in) so the switching rules are tested in Node (tests/evlm-demo-store.test.mjs).

/** `load(id)` -> Promise<string>. `select(id, editorText)` returns the text to show for `id`; `editorText` is what the editor holds now
 *  and is kept for the example shown before, but only once that example was really loaded (never the empty editor at start). */
export function createExampleStore(load) {
  const texts = new Map();
  let shown = null;
  return {
    get shown() { return shown; },
    async select(id, editorText) {
      if (shown !== null && typeof editorText === 'string') texts.set(shown, editorText);
      shown = null;
      if (!texts.has(id)) texts.set(id, await load(id));
      shown = id;
      return texts.get(id);
    },
    /** Forgets the edits of `id` (Restore): the next select reads the file again. */
    reset(id) { texts.delete(id); if (shown === id) shown = null; },
  };
}
