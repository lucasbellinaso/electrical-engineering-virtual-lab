import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {messages} from '../experiments/lecture-l2/messages.js';

const read = path => readFile(new URL(`../${path}`, import.meta.url), 'utf8');
const html = await read('experiments/lecture-l2/index.html');
const editor = await read('experiments/lecture-l2/editor.js');
const manifest = JSON.parse(await read('data/offline-manifest.json'));
const worker = await read('service-worker.js');

test('Lecture reuses the shared worker registration and offline button, beside the language, only when served over HTTP', () => {
  assert.match(editor, /import \{ registerPWA \} from '\.\.\/\.\.\/assets\/js\/common\.js'/);
  assert.match(editor, /import \{ setupOfflineButton \} from '\.\.\/\.\.\/assets\/js\/offline\.js'/);
  assert.match(editor, /if \(location\.protocol\.startsWith\('http'\)\) \{\s*void registerPWA\(\);\s*setupOfflineButton\(\{ before: get\('language'\), translate: labelWith \}\);/);
  // Same order as EEVL Scripts and FastSim: presenter mode, offline (placed before the language), then the language.
  assert.match(html, /<div class="header-actions">\s*<button type="button" id="presenter-btn" aria-haspopup="dialog"><\/button>\s*<select id="language"/);
  // No second copy of the shared infrastructure.
  assert.doesNotMatch(editor, /serviceWorker\.register|OFFLINE_PREPARE/);
  // The button reads its texts again when the language changes.
  assert.match(editor, /dispatchEvent\(new CustomEvent\('languagechange'\)\)/);
});

test('Lecture offline texts exist in the three languages', () => {
  for (const key of ['offlineDownload', 'offlineReady', 'offlinePreparing', 'offlineProgress', 'offlineError', 'offlineUnsupported', 'offlineNeedsUpdate', 'offlineDesktop']) {
    assert.equal(messages[key]?.length, 3, key);
    for (const text of messages[key]) assert.ok(typeof text === 'string' && text.length, key);
  }
  for (const text of messages.offlineProgress) assert.match(text, /\{done\}\/\{total\}/);
});

test('Lecture has its own offline package: editor, presentation engine, math fonts, example, AI guide and lesson applications', async () => {
  const entry = manifest.integrations.lecture;
  assert.equal(entry.path, 'experiments/lecture-l2/index.html');
  assert.ok(!Object.hasOwn(manifest.simulators, 'lecture'), 'the Lecture is not in the catalogue');
  const files = new Set(entry.files);
  for (const file of ['experiments/lecture-l2/index.html', 'experiments/lecture-l2/editor.js', 'experiments/lecture-l2/editor.css',
    'experiments/lecture-l2/presentation.js', 'assets/js/lecture/player.js', 'assets/js/lecture/app.js', 'assets/js/graphics/latex-svg.js',
    'assets/vendor/katex/katex.mjs', 'assets/vendor/katex/katex.min.css', 'assets/vendor/katex/fonts/KaTeX_Main-Regular.ttf',
    'experiments/lecture-l1/sistemas-arquivos.html', 'docs/EEVL-LECTURE-AI.md', 'data/simulators.json', 'logoEEVL.svg',
    'assets/js/offline.js', 'assets/js/common.js', 'data/offline-manifest.json', 'assets/css/project-directory.css'])
    assert.ok(files.has(file), file);
  // Each application that goes inside a lesson brings its package, styles and texts.
  for (const id of ['entropy-coding', 'adaptive-streaming', 'image-compression-dct']) assert.ok(files.has(`data/lecture-apps/${id}.json`), id);
  for (const file of entry.files.filter(path => path.startsWith('data/lecture-apps/'))) {
    const pkg = JSON.parse(await read(file));
    for (const path of [...pkg.styles, pkg.locales]) assert.ok(files.has(path), `${file}: ${path}`);
  }
  assert.equal(new Set(entry.files).size, entry.files.length);
});

test('The worker serves the Lecture folder and its index, network first, from the saved copy offline', () => {
  assert.match(worker, /path==='experiments\/lecture-l2\/'\)key\.pathname\+='index\.html'/);
  for (const prefix of ['experiments/lecture-l2/', 'experiments/lecture-l1/', 'assets/js/lecture/', 'data/lecture-apps/'])
    assert.ok(worker.includes(`path.startsWith('${prefix}')`), prefix);
});
