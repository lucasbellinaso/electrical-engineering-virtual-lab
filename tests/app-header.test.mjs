import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {FONT_SIZES, FONT_LABEL, parseFont} from '../assets/js/ui/font-preferences.js';
import {FONT_SIZES as scriptsSizes} from '../experiments/scripts/layout-core.js';

test('FastSim and Scripts use one font scale and invalid settings default to medium', () => {
  assert.equal(FONT_SIZES, scriptsSizes);
  assert.deepEqual(FONT_SIZES, {small:12, medium:13, large:16, xlarge:20});
  for (const key of [null, '', 'bad', 'constructor', '20']) assert.equal(parseFont(key), 'medium');
  for (const key of Object.keys(FONT_SIZES)) assert.equal(parseFont(key), key);
});

test('both application headers have localized examples, apps, documentation and font controls', () => {
  for (const app of ['fast-sim','scripts']) {
    const html = readFileSync(new URL(`../experiments/${app}/index.html`, import.meta.url),'utf8');
    const locales = JSON.parse(readFileSync(new URL(`../experiments/${app}/locales.json`, import.meta.url),'utf8'));
    const header = html.match(/<header class="[^"]*eevl-app-header">[\s\S]*?<\/header>/)[0];
    const ids = ['app-strip','examples-btn','apps-btn','app-help-link','presenter-btn','font-size-button'];
    for (let i=1;i<ids.length;i++) assert.ok(header.indexOf(`id="${ids[i]}"`) > header.indexOf(`id="${ids[i-1]}"`), app);
    assert.match(header, /id="app-help-link" href="help.html" target="_blank" rel="noopener"/);
    for (const [lang,doc] of [['pt-BR','Ajuda'],['en','Help'],['es','Ayuda']]) {
      const d=locales[lang];
      assert.equal(d.appHelp ?? d['inspector.help'], doc);
      for (const key of ['appHelpTip', 'fontLabel', ...Object.values(FONT_LABEL)]) assert.ok(d[key], `${app} ${lang}: ${key}`);
    }
  }
});
