// The Warnings / Output panel is shared by EEVL Spice and Fast Sim (assets/js/ui/console-panel.js): one module, the same markup hosts,
// the same translation keys in the three languages, the shortcuts help inside the Warnings tab (no stand-alone help line under the diagram).
import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';

const read = (p) => readFile(new URL('../' + p, import.meta.url), 'utf8');
const APPS = ['fast-sim', 'circuit-editor'];
const LANGS = ['pt-BR', 'en', 'es'];
const KEYS = ['console.title', 'console.tabWarn', 'console.tabOut', 'console.label', 'console.warnLabel', 'console.warnCount', 'console.copy', 'console.clear', 'console.copied', 'console.copyFailed', 'splitConsole', 'navConsole', 'helpTitle'];

test('console-panel.js has no eval, no innerHTML and no inline style strings', async () => {
  const src = await read('assets/js/ui/console-panel.js');
  assert.doesNotMatch(src, /\beval\s*\(|new Function|innerHTML|insertAdjacentHTML|\.cssText|setAttribute\('style'/);
  assert.match(src, /export function mountConsolePanel/);
});

for (const app of APPS) {
  test(`${app}: uses the shared panel, hosts it under the diagram and has no separate help line`, async () => {
    const js = await read(`experiments/${app}/app.js`), html = await read(`experiments/${app}/index.html`);
    assert.match(js, /assets\/js\/ui\/console-panel\.js/);
    assert.match(js, /mountConsolePanel\(/);
    assert.match(html, /<section class="ce-panel ce-console-panel" id="panel-console">/);
    assert.match(html, /id="split-console"/);
    assert.match(html, /class="ce-col-center" id="col-center"/);
    assert.match(html, /data-target="console"/, 'phone tab for the panel');
    assert.doesNotMatch(html, /class="ce-help"|id="help-list"|id="help-power"/, 'the shortcuts live in the Warnings tab');
    assert.match(js, /titleKey: 'helpTitle'/, 'shortcuts are a help group of the panel');
  });

  test(`${app}: translations of the panel and of the shortcuts exist in pt-BR, en and es`, async () => {
    const d = JSON.parse(await read(`experiments/${app}/locales.json`));
    for (const lang of LANGS) {
      for (const k of KEYS) assert.ok(typeof d[lang]?.[k] === 'string' && d[lang][k].length, `${app} ${lang} ${k}`);
      for (let i = 1; i <= 6; i++) assert.ok(d[lang][`help.${i}`], `${app} ${lang} help.${i}`);
    }
    if (app === 'fast-sim') for (const lang of LANGS) assert.ok(d[lang]['help.7'], `${lang} help.7`);
    if (app === 'circuit-editor') for (const lang of LANGS) for (let i = 1; i <= 5; i++) assert.ok(d[lang][`helpPower.${i}`], `${lang} helpPower.${i}`);
  });
}

test('Spice routes its messages to the panel: warnings and errors to Warnings, the run log to Output', async () => {
  const sim = await read('experiments/circuit-editor/simulation.js'), app = await read('experiments/circuit-editor/app.js'), scripts = await read('experiments/circuit-editor/scripts-panel.js');
  assert.match(sim, /onMessage\(text, cls === 'ce-err' \? 'error' : cls === 'ce-warn' \? 'warn' : 'info'\)/);
  assert.match(app, /onMessage: log/);
  assert.match(app, /onLog: log/);
  assert.match(scripts, /onLog\(`\$\{label\(role\)\}: \$\{r\.message\}`, 'error'\)/);
  assert.match(app, /log\(verdict, r\.converged \? 'info' : 'warn'\)/);
});
