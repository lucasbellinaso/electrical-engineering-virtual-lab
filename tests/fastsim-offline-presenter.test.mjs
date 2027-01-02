import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';

const read = path => readFile(new URL(`../${path}`, import.meta.url), 'utf8');
const html = await read('experiments/fast-sim/index.html');
const app = await read('experiments/fast-sim/app.js');
const locales = JSON.parse(await read('experiments/fast-sim/locales.json'));
const manifest = JSON.parse(await read('data/offline-manifest.json'));
const worker = await read('service-worker.js');

test('FastSim reuses the shared offline button and presenter adapter, in the Scripts toolbar slot (presenter, offline, settings)', () => {
  assert.match(app, /import \{setupOfflineButton\} from '\.\.\/\.\.\/assets\/js\/offline\.js'/);
  assert.match(app, /import \{createMirrorPresenter\} from '\.\.\/\.\.\/assets\/js\/presenter\/mirror-presenter\.js/);
  assert.match(app, /registerPWA\(\);\s*setupOfflineButton\(\{before: settingsSlot, translate: tr\}\)/);
  assert.match(html, /class="eevl-app-actions"[\s\S]*?id="app-help-link"[\s\S]*?id="presenter-btn"[\s\S]*?id="ce-prefs"/);
  assert.match(html, /id="presenter-btn"[^>]*aria-haspopup="dialog"/);
  assert.match(html, /assets\/css\/presenter\/host\.css/);
  // No second copy of the shared infrastructure.
  assert.doesNotMatch(app, /createMirrorCapture|createPresenterController|serviceWorker\.register/);
});

test('FastSim is a catalogue simulator (Beta) with its own offline package, and the worker accepts that id', () => {
  const entry = manifest.simulators['fast-sim'];
  assert.equal(entry.path, 'experiments/fast-sim/index.html');
  for (const file of ['experiments/fast-sim/app.js', 'experiments/fast-sim/locales.json', 'assets/js/fastsim/sim-worker.js',
    'assets/js/presenter/mirror-presenter.js', 'assets/presenter/view.html', 'assets/vendor/plotly-2.35.2.min.js', 'assets/js/offline.js'])
    assert.ok(entry.files.includes(file), file);
  assert.ok(!Object.hasOwn(manifest.integrations, 'fast-sim'), 'one package: the catalogue entry, not a second integration');
  assert.match(worker, /manifest\.integrations/);
});

test('FastSim texts: offline labels in all three languages and the product name written FastSim', () => {
  for (const lang of ['pt-BR', 'en', 'es']) {
    for (const key of ['offlineDownload', 'offlineReady', 'offlinePreparing', 'offlineProgress', 'offlineError', 'offlineUnsupported', 'offlineNeedsUpdate', 'offlineDesktop'])
      assert.equal(typeof locales[lang][key], 'string', `${lang}.${key}`);
    assert.equal(locales[lang].brand, 'FastSim');
    assert.match(locales[lang].pageTitle, /FastSim/);
    assert.doesNotMatch(locales[lang].pageTitle, /Fast Sim|Fastsim/);
  }
  assert.doesNotMatch(html.replace(/<link[^>]*>/g, ''), /Fast Sim|Fastsim/);
});
