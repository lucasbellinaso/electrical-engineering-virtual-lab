// The EEVL Desktop download page (desktop.html): linked from every portal page, hidden inside the Desktop itself, and its
// links are the assets the release workflow publishes, under names without a version, in the Desktop release whose tag
// data/desktop.json names (/releases/download/<tag>/<name>, never releases/latest). The check comes before the download.
import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {DESKTOP_FILES, desktopLinks} from '../assets/js/desktop-links.js';
const read = path => readFile(new URL('../' + path, import.meta.url), 'utf8');

test('every portal page links the Desktop page, after Contribute', async () => {
  for (const path of ['index.html', 'papers.html', 'about.html', 'contribute.html', 'desktop.html', 'experiments/ai-connection/index.html']) {
    const nav = (await read(path)).match(/<nav\b[\s\S]*?<\/nav>/)?.[0];
    assert.match(nav, /data-i18n="contribute"[^>]*>[^<]*<\/a><a[^>]*href="[./]*desktop\.html"[^>]*data-i18n="desktopNav"[^>]*data-desktop-download/, path);
  }
  assert.match(await read('assets/js/desktop-catalog.js'), /a\[data-desktop-download\]'\)\) link\.hidden = true/);
});

test('the page links exactly the assets the release workflow publishes, and nothing before a release is named', async () => {
  const html = await read('desktop.html'), workflow = await read('.github/workflows/desktop-release.yml');
  const files = [...html.matchAll(/data-file="([^"]+)"/g)].map(m => m[1]);
  assert.deepEqual(files.sort(), [...DESKTOP_FILES].sort());
  for (const file of files.filter(f => !f.startsWith('SHA256SUMS'))) assert.ok(workflow.includes(file), `${file} is not published by the workflow`);
  assert.match(workflow, /sha256sum -- \* > SHA256SUMS/);
  assert.match(workflow, /--latest=false/);
  assert.match(html, /<div id="desktop-downloads" hidden>/);
  assert.doesNotMatch(html, /href="https:\/\/github\.com[^"]*releases/);   // links are made only once a release is named
  assert.doesNotMatch(await read('assets/js/desktop-page.js') + await read('assets/js/desktop-links.js'), /releases\/latest/);
  const state = JSON.parse(await read('data/desktop.json'));
  assert.ok(state.tag === null || (typeof state.tag === 'string' && /^desktop-v/.test(state.tag)), 'data/desktop.json tag');
  for (const lang of ['en', 'pt-BR', 'es']) {
    const locale = JSON.parse(await read(`locales/${lang}.json`));
    for (const key of [...html.matchAll(/data-i18n="(desktop[A-Za-z]+)"/g)].map(m => m[1])) assert.ok(locale[key], `${lang}: ${key}`);
  }
  const worker = await read('service-worker.js');
  for (const path of ['desktop.html', 'assets/js/desktop-page.js', 'assets/js/desktop-links.js', 'data/desktop.json']) assert.ok(worker.includes(`'${path}'`), path);
});

test('the check of the installer comes first, is required, and the page does not play down the Windows warning', async () => {
  const html = await read('desktop.html');
  const downloads = html.slice(html.indexOf('<div id="desktop-downloads"'), html.indexOf('<div class="info-grid">'));
  const order = ['desktopVerifyTitle', 'desktopVerifyFirst', 'eevl-desktop-setup-win32-x64.exe', 'SHA256SUMS.sig', 'openssl pkeyutl -verify', "grep -x '[0-9a-f]\\{64\\}  eevl-desktop-setup-win32-x64.exe' SHA256SUMS | sha256sum -c --strict -", 'desktopVerifyFail', 'desktopSmartScreen', 'desktopOtherTitle'];
  const at = order.map(part => downloads.indexOf(part));
  assert.ok(at.every(i => i >= 0), order.filter((_, i) => at[i] < 0).join(', '));
  assert.deepEqual([...at].sort((a, b) => a - b), at, 'check, then the files, then the commands, then what to do if they fail');
  assert.doesNotMatch(html, /--ignore-missing/);
  // The zip and the tar.gz: the same check, with the exact line of each, after their links.
  const other = downloads.slice(downloads.indexOf('desktopOtherTitle'));
  for (const file of ['eevl-desktop-setup-win32-arm64.exe', 'eevl-desktop-win32-x64.zip', 'eevl-desktop-win32-arm64.zip', 'eevl-desktop-linux-x64.tar.gz', 'eevl-desktop-linux-arm64.tar.gz']) {
    const link = other.indexOf(`data-file="${file}"`), line = other.indexOf(`grep -x '[0-9a-f]\\{64\\}  ${file}' SHA256SUMS | sha256sum -c --strict -`);
    assert.ok(link >= 0 && line > link, `${file}: link, then its own check`);
  }
  assert.ok(other.indexOf('desktopOtherVerify') > 0 && other.indexOf('openssl pkeyutl -verify') > other.indexOf('desktopOtherVerify'));
  const it = html.slice(html.indexOf('data-i18n="desktopItTitle"'));
  assert.ok(it.indexOf('/S</code>') > 0, 'the silent install stays in the IT section, after the check');
  for (const lang of ['en', 'pt-BR', 'es']) {
    const locale = JSON.parse(await read(`locales/${lang}.json`));
    assert.match(locale.desktopVerifyFirst, /(required|obrigatório|obligatorio)/, `${lang}: the check is required`);
    assert.match(locale.desktopVerifyFail, /(do not run|não execute|no lo ejecute)/, `${lang}: what to do if it fails`);
    assert.match(locale.desktopOtherVerify, /(do not run or unpack|não execute nem desempacote|no lo ejecute ni lo descomprima)/, `${lang}: the other files too`);
    assert.match(locale.desktopOtherVerify, /install\.cmd.*install\.sh/, `${lang}: before running their scripts`);
    assert.doesNotMatch(locale.desktopSmartScreen, /(safe|seguro|ignore|ignorar|Run anyway|Executar assim|Ejecutar de todos)/i, `${lang}: no encouragement past SmartScreen`);
  }
});

test('download links: none before a Desktop release is named, pinned to its tag after, never to another kind of tag', () => {
  const repository = 'https://github.com/lucasbellinaso/electrical-engineering-virtual-lab';
  assert.equal(desktopLinks(repository, {tag: null}), null, 'pending');
  assert.equal(desktopLinks(repository, null), null, 'no data/desktop.json');
  assert.equal(desktopLinks(repository, {published: true}), null, 'the old flag alone links nothing');
  for (const tag of ['v1.0.0', 'latest', 'desktop-stable', 'desktop-v', 'desktop-v1.0/../../x', 'desktop-v1 0', 'desktop-v1?x=1', 7])
    assert.equal(desktopLinks(repository, {tag}), null, `invalid tag ${tag}`);
  assert.equal(desktopLinks('https://example.com/a/b', {tag: 'desktop-v0.1.0'}), null, 'only a GitHub repository');
  const links = desktopLinks(repository, {tag: 'desktop-v0.1.0-1798836453'});
  assert.equal(links.tag, 'desktop-v0.1.0-1798836453');
  assert.equal(links.files['eevl-desktop-setup-win32-x64.exe'], `${repository}/releases/download/desktop-v0.1.0-1798836453/eevl-desktop-setup-win32-x64.exe`);
  assert.equal(links.files['SHA256SUMS.sig'], `${repository}/releases/download/desktop-v0.1.0-1798836453/SHA256SUMS.sig`);
  assert.equal(links.release, `${repository}/releases/tag/desktop-v0.1.0-1798836453`);
  assert.deepEqual(Object.keys(links.files).sort(), [...DESKTOP_FILES].sort());
  assert.ok(Object.values(links.files).every(url => url.startsWith(`${repository}/releases/download/desktop-v0.1.0-1798836453/`)), 'every file from the same release');
  assert.match(desktopLinks(repository, {tag: 'desktop-v1.2.3+abc'}).files.SHA256SUMS, /desktop-v1\.2\.3%2Babc\/SHA256SUMS$/);
});

test('there is no macOS build: the page sends Mac users to the site installed as an app (PWA), before and after a release', async () => {
  const html = await read('desktop.html');
  const mac = html.indexOf('id="desktop-mac"');
  assert.ok(mac > html.indexOf('<div class="info-grid">'), 'outside the downloads, so it shows while they are hidden');
  assert.ok(!DESKTOP_FILES.some(file => /darwin|mac/i.test(file)), 'no macOS file is linked');
  for (const lang of ['en', 'pt-BR', 'es']) {
    const locale = JSON.parse(await read(`locales/${lang}.json`));
    assert.match(locale.desktopMacText, /macOS/, lang);
    assert.match(locale.desktopMacText, /\(PWA\)/, lang);
    assert.ok(locale.desktopMacText.includes(`"${locale.offlineDownload}"`), `${lang}: names the offline button as the applications show it`);
  }
});
