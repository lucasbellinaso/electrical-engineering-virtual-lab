// The EEVL Desktop download page (desktop.html): linked from every portal page, hidden inside the Desktop itself, and its
// links are the assets the release workflow publishes, under names without a version (releases/latest/download/<name>).
import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
const read = path => readFile(new URL('../' + path, import.meta.url), 'utf8');

test('every portal page links the Desktop page, after Contribute', async () => {
  for (const path of ['index.html', 'papers.html', 'about.html', 'contribute.html', 'desktop.html', 'experiments/ai-connection/index.html']) {
    const nav = (await read(path)).match(/<nav\b[\s\S]*?<\/nav>/)?.[0];
    assert.match(nav, /data-i18n="contribute"[^>]*>[^<]*<\/a><a[^>]*href="[./]*desktop\.html"[^>]*data-i18n="desktopNav"[^>]*data-desktop-download/, path);
  }
  assert.match(await read('assets/js/desktop-catalog.js'), /a\[data-desktop-download\]'\)\) link\.hidden = true/);
});

test('the page links exactly the assets the release workflow publishes, and nothing before the first release', async () => {
  const html = await read('desktop.html'), workflow = await read('.github/workflows/desktop-release.yml');
  const files = [...html.matchAll(/data-file="([^"]+)"/g)].map(m => m[1]);
  assert.deepEqual(files.sort(), ['SHA256SUMS', 'SHA256SUMS.sig', 'eevl-desktop-linux-x64.tar.gz', 'eevl-desktop-setup-win32-x64.exe', 'eevl-desktop-win32-x64.zip'].sort());
  for (const file of files.filter(f => !f.startsWith('SHA256SUMS'))) assert.ok(workflow.includes(file), `${file} is not published by the workflow`);
  assert.match(workflow, /sha256sum -- \* > SHA256SUMS/);
  assert.match(html, /<div id="desktop-downloads" hidden>/);
  assert.doesNotMatch(html, /href="https:\/\/github\.com[^"]*releases/);   // links are made only once published
  const state = JSON.parse(await read('data/desktop.json'));
  assert.equal(typeof state.published, 'boolean');
  const script = await read('assets/js/desktop-page.js');
  assert.match(script, /state\?\.published === true/);
  assert.match(script, /releases\/latest\/download\//);
  for (const lang of ['en', 'pt-BR', 'es']) {
    const locale = JSON.parse(await read(`locales/${lang}.json`));
    for (const key of [...html.matchAll(/data-i18n="(desktop[A-Za-z]+)"/g)].map(m => m[1])) assert.ok(locale[key], `${lang}: ${key}`);
  }
  const worker = await read('service-worker.js');
  for (const path of ['desktop.html', 'assets/js/desktop-page.js', 'data/desktop.json']) assert.ok(worker.includes(`'${path}'`), path);
});
