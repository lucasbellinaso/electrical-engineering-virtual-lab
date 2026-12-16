import test from 'node:test';
import assert from 'node:assert/strict';
import {
  safeStore,
  resolveLanguage,
  createThemeApplier
} from '../assets/js/ui/editor-prefs.js';

const LANGS = ['pt-BR', 'es', 'en'];

function memoryStore(saved) {
  return { get: (k) => (k === 'eevl-language' ? saved : null) };
}

test('resolveLanguage prefers a valid saved language over the browser language', () => {
  assert.equal(resolveLanguage(memoryStore('es'), LANGS, { language: 'pt-PT' }), 'es');
  assert.equal(resolveLanguage(memoryStore('pt-BR'), LANGS, { language: 'fr' }), 'pt-BR');
});

test('resolveLanguage maps browser languages to the supported set', () => {
  const none = memoryStore(null);
  assert.equal(resolveLanguage(none, LANGS, { language: 'pt-PT' }), 'pt-BR');
  assert.equal(resolveLanguage(none, LANGS, { language: 'es-MX' }), 'es');
  assert.equal(resolveLanguage(none, LANGS, { language: 'fr' }), 'en');
});

test('resolveLanguage falls back to en when there is no navigator', () => {
  assert.equal(resolveLanguage(memoryStore(null), LANGS, null), 'en');
  assert.equal(resolveLanguage(memoryStore(null), LANGS, {}), 'en');
});

test('resolveLanguage ignores an invalid saved language', () => {
  assert.equal(resolveLanguage(memoryStore('xx'), LANGS, { language: 'pt-PT' }), 'pt-BR');
  assert.equal(resolveLanguage(memoryStore('pt-PT'), LANGS, { language: 'es-MX' }), 'es');
  assert.equal(resolveLanguage(memoryStore('fr'), LANGS, null), 'en');
});

test('createThemeApplier resolves auto from prefers-color-scheme', () => {
  const root = { dataset: {} };
  const dark = createThemeApplier({ matches: true }, root);
  dark('auto');
  assert.equal(root.dataset.theme, 'dark');

  const light = createThemeApplier({ matches: false }, root);
  light('auto');
  assert.equal(root.dataset.theme, 'light');
});

test('createThemeApplier applies explicit light and dark regardless of system preference', () => {
  const root = { dataset: {} };
  const applyDarkSystem = createThemeApplier({ matches: true }, root);
  applyDarkSystem('light');
  assert.equal(root.dataset.theme, 'light');

  const applyLightSystem = createThemeApplier({ matches: false }, root);
  applyLightSystem('dark');
  assert.equal(root.dataset.theme, 'dark');
});

test('safeStore tolerates a missing localStorage', () => {
  const had = Object.getOwnPropertyDescriptor(globalThis, 'localStorage');
  delete globalThis.localStorage;
  try {
    assert.equal(safeStore.get('k'), null);
    assert.doesNotThrow(() => safeStore.set('k', 'v'));
    assert.equal(safeStore.get('k'), null);
  } finally {
    if (had) Object.defineProperty(globalThis, 'localStorage', had);
  }
});

test('safeStore reads and writes through a fake localStorage', () => {
  const had = Object.getOwnPropertyDescriptor(globalThis, 'localStorage');
  const data = new Map();
  Object.defineProperty(globalThis, 'localStorage', {
    configurable: true,
    writable: true,
    value: {
      getItem: (k) => (data.has(k) ? data.get(k) : null),
      setItem: (k, v) => data.set(k, String(v))
    }
  });
  try {
    assert.equal(safeStore.get('eevl-theme'), null);
    safeStore.set('eevl-theme', 'dark');
    assert.equal(data.get('eevl-theme'), 'dark');
    assert.equal(safeStore.get('eevl-theme'), 'dark');
  } finally {
    if (had) Object.defineProperty(globalThis, 'localStorage', had);
    else delete globalThis.localStorage;
  }
});

test('safeStore swallows errors thrown by a blocked localStorage', () => {
  const had = Object.getOwnPropertyDescriptor(globalThis, 'localStorage');
  Object.defineProperty(globalThis, 'localStorage', {
    configurable: true,
    get() { throw new Error('SecurityError'); }
  });
  try {
    assert.equal(safeStore.get('k'), null);
    assert.doesNotThrow(() => safeStore.set('k', 'v'));
  } finally {
    if (had) Object.defineProperty(globalThis, 'localStorage', had);
    else delete globalThis.localStorage;
  }
});
