import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';

const app = new URL('../simulators/control-systems/mrac-design/', import.meta.url);
const read = name => readFile(new URL(name, app), 'utf8');
const placeholders = text => (text.match(/\{\w+\}/g) ?? []).sort();

test('MRAC Design translations cover the interface and use identical placeholders', async () => {
  const [source, html] = await Promise.all([read('locales.json'), read('index.html')]);
  const dictionaries = JSON.parse(source);
  const languages = ['en', 'es', 'pt-BR'];
  assert.deepEqual(Object.keys(dictionaries).sort(), languages);

  const keys = Object.keys(dictionaries.en).sort();
  const htmlKeys = Array.from(html.matchAll(/data-m="([\w-]+)"/g), match => match[1]);
  for (const lang of languages) {
    const dictionary = dictionaries[lang];
    assert.deepEqual(Object.keys(dictionary).sort(), keys);
    for (const key of htmlKeys) assert.ok(Object.hasOwn(dictionary, key), lang + '/' + key);
    for (const key of keys) {
      const message = dictionary[key];
      assert.ok(typeof message === 'string' && message.trim(), lang + '/' + key);
      assert.deepEqual(placeholders(message), placeholders(dictionaries.en[key]), lang + '/' + key);
    }
  }
});
