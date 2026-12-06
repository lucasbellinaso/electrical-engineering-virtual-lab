// The circuit editor page and its modules are not precached by the service worker, so after a deploy the browser's
// HTTP cache (GitHub Pages: ~10 min) could mix old and new files. Every import that reaches editor-owned code
// (assets/js/editor, experiments/circuit-editor) or the shared UI/schematic modules it depends on must carry the same
// ?v= tag, and the page must load its script and stylesheet with that tag. Bump the tag when these files change.
import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile, readdir} from 'node:fs/promises';
import {join, dirname, normalize, relative} from 'node:path';
import {fileURLToPath} from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const TARGETS = ['assets/js/editor/', 'experiments/circuit-editor/', 'assets/js/ui/', 'assets/js/schematic/'];
const IMPORT = /(?:\bfrom|\bimport)\s*\(?\s*['"](\.{1,2}\/[^'"?]+\.js)(?:\?v=([0-9.]+))?['"]/g;

async function jsFiles(dir) {
  const out = [];
  for (const e of await readdir(join(root, dir), {withFileTypes: true})) {
    const p = join(dir, e.name);
    if (e.isDirectory()) out.push(...await jsFiles(p));
    else if (e.name.endsWith('.js')) out.push(p);
  }
  return out;
}

test('circuit editor imports of editor-owned and shared UI modules are versioned with one tag', async () => {
  const files = [...await jsFiles('assets/js/editor'), ...await jsFiles('experiments/circuit-editor')];
  const tags = new Set(), unversioned = [];
  for (const f of files) {
    const text = await readFile(join(root, f), 'utf8');
    for (const m of text.matchAll(IMPORT)) {
      const target = relative(root, normalize(join(root, dirname(f), m[1]))).split('\\').join('/');
      if (!TARGETS.some((t) => target.startsWith(t))) continue;
      if (m[2]) tags.add(m[2]); else unversioned.push(`${f}: ${m[1]}`);
    }
  }
  assert.deepEqual(unversioned, [], 'unversioned imports');
  assert.equal(tags.size, 1, `one ?v tag expected, found ${[...tags].join(', ')}`);
  const page = await readFile(join(root, 'experiments/circuit-editor/index.html'), 'utf8');
  const [tag] = tags;
  assert.ok(page.includes(`src="app.js?v=${tag}"`), 'app.js loaded with the tag');
  assert.ok(page.includes(`circuit-editor.css?v=${tag}`), 'stylesheet loaded with the tag');
});
