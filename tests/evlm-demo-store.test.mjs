// Example switching of the .evlm demo page (experiments/evlm-demo/example-store.js). Regression: the first example (pll_lab) used to be
// replaced by the empty editor text before it was ever loaded, so the page opened blank and pll_lab stayed blank after switching back.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createExampleStore } from '../experiments/evlm-demo/example-store.js';

const files = { pll_lab: readFileSync(new URL('../docs/evlm/examples/pll_lab.evlm', import.meta.url), 'utf8'), buck_isr: readFileSync(new URL('../docs/evlm/examples/buck_isr.evlm', import.meta.url), 'utf8') };

test('the first example opens with its text, and edits survive switching', async () => {
  const reads = [];
  const store = createExampleStore(async (id) => { reads.push(id); return files[id]; });
  let editor = '';                                   // the editor starts empty
  editor = await store.select('pll_lab', store.shown ? editor : undefined);
  assert.equal(editor, files.pll_lab, 'pll_lab is shown at start');
  editor += '\n% edited';
  editor = await store.select('buck_isr', editor);
  assert.equal(editor, files.buck_isr);
  editor = await store.select('pll_lab', editor);
  assert.equal(editor, files.pll_lab + '\n% edited', 'the edit of pll_lab is kept');
  assert.deepEqual(reads, ['pll_lab', 'buck_isr'], 'each file read once');
  store.reset('pll_lab');
  editor = await store.select('pll_lab', store.shown ? editor : undefined);
  assert.equal(editor, files.pll_lab, 'Restore reads the file again');
});

test('a failed read does not store an empty text', async () => {
  let fail = true;
  const store = createExampleStore(async (id) => { if (fail) throw new Error('HTTP 404'); return files[id]; });
  await assert.rejects(store.select('pll_lab', undefined), /404/);
  assert.equal(store.shown, null);
  fail = false;
  assert.equal(await store.select('pll_lab', undefined), files.pll_lab);
});
