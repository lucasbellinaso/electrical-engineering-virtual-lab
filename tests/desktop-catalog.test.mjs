// EEVL Desktop D2: the catalogue as the Launcher sees it (desktop/src/catalog.mjs) and the portal adapter
// (assets/js/desktop-catalog.js). The Electron runtime itself is checked by desktop/scripts/check-d2.mjs.
import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {catalogStates, isLauncherUrl, onlineUrl, siteScope} from '../desktop/src/catalog.mjs';

const site = 'https://example.test/eevl/';
const catalog = [
  {id: 'fast-sim', status: 'available', path: 'experiments/fast-sim/index.html', version: 'beta'},
  {id: 'siso-design', status: 'available', path: 'simulators/control-systems/siso/index.html', version: '2.0.0'},
  {id: 'planned', status: 'planned', path: 'simulators/planned/index.html'},
  {id: 'bad', status: 'available', path: '../outside/index.html'},
];

test('site address: https, no credentials, query or fragment, ending in a folder', () => {
  assert.equal(siteScope(site), site);
  for (const bad of ['http://example.test/', 'https://u:p@example.test/', 'https://example.test/x?y', 'https://example.test/page.html', 'eevl://local/', '', null])
    assert.equal(siteScope(bad), null, String(bad));
});

test('the Launcher is the portal at the root of the local origin only', () => {
  assert.equal(isLauncherUrl('eevl://local/index.html', 'eevl://local'), true);
  assert.equal(isLauncherUrl('eevl://local/', 'eevl://local'), true);
  assert.equal(isLauncherUrl('eevl://local/index.html?x=1', 'eevl://local'), true);
  for (const bad of ['eevl://local/experiments/fast-sim/index.html', 'eevl://other/index.html', 'https://local/index.html', 'not a url'])
    assert.equal(isLauncherUrl(bad, 'eevl://local'), false, bad);
});

test('states: installed applications are local, the rest of the catalogue online; unsafe or unavailable entries are left out', () => {
  const apps = catalogStates(catalog, [{id: 'fast-sim', entry: 'experiments/fast-sim/index.html', bytes: 2048, fileCount: 3}]);
  assert.deepEqual(Object.keys(apps).sort(), ['fast-sim', 'siso-design']);
  assert.deepEqual(apps['fast-sim'], {state: 'local', path: 'experiments/fast-sim/index.html', version: 'beta', bytes: 2048, fileCount: 3});
  assert.equal(apps['siso-design'].state, 'online');
  assert.equal(apps['siso-design'].version, '2.0.0');
});

test('online address: the catalogue path under the site, never another place', () => {
  assert.equal(onlineUrl(catalog, 'siso-design', site), `${site}simulators/control-systems/siso/index.html`);
  assert.equal(onlineUrl(catalog, 'bad', site), null);
  assert.equal(onlineUrl(catalog, 'planned', site), null);
  assert.equal(onlineUrl(catalog, 'missing', site), null);
  assert.equal(onlineUrl(catalog, 'siso-design', null), null);
});

test('portal adapter: cards get their state, links open windows through the host, the web never loads it', async () => {
  const app = await readFile(new URL('../assets/js/app.js', import.meta.url), 'utf8');
  assert.match(app, /if \(globalThis\.eevlDesktop\?\.host === 'electron'\) import\('\.\/desktop-catalog\.js'\)/);
  const source = (await readFile(new URL('../assets/js/desktop-catalog.js', import.meta.url), 'utf8'))
    .replace("import {t, formatNumber, language} from './i18n.js';", '');
  const {attachDesktopCatalog} = await import(`data:text/javascript,${encodeURIComponent(`const t=k=>k,formatNumber=String,language='en';${source}`)}`);
  // A tiny document: two cards as assets/js/app.js renders them.
  const make = (id, path) => {
    const tags = {children: [], append(el) { this.children.push(el); }};
    const text = {textContent: 'Open '};
    const link = {href: `eevl://local/${path}`, firstChild: text, title: ''};
    const card = {dataset: {}, querySelector: s => s === '.open-link' ? link : s === '.card-tags' ? tags : s === '.desktop-state' ? tags.children[0] ?? null : null};
    return {card, link, tags, text};
  };
  const fast = make('fast-sim', 'experiments/fast-sim/index.html'), siso = make('siso-design', 'simulators/control-systems/siso/index.html');
  const listeners = {};
  const root = {querySelectorAll: s => s === '.sim-card' ? [fast.card, siso.card] : [], addEventListener(type, fn) { listeners[type] = fn; }};
  globalThis.document = {createElement: () => ({className: '', textContent: '', title: ''})};
  const opened = [];
  const host = {host: 'electron', catalog: async () => ({apps: catalogStates(catalog, [{id: 'fast-sim', entry: catalog[0].path, bytes: 21 * 1048576, fileCount: 1}])}),
    openApp: async id => opened.push(['app', id]), openOnline: async id => opened.push(['online', id])};
  assert.equal(await attachDesktopCatalog({host: {host: 'web'}, catalog, siteRoot: 'eevl://local/', root}), null);
  await attachDesktopCatalog({host, catalog, siteRoot: 'eevl://local/', root});
  assert.equal(fast.card.dataset.desktopState, 'local');
  assert.equal(siso.card.dataset.desktopState, 'online');
  assert.equal(fast.tags.children[0].textContent, 'desktopLocal · 21 MB');
  assert.equal(siso.text.textContent, 'desktopOpenOnline ');
  let prevented = 0;
  const click = link => listeners.click({target: {closest: () => link}, preventDefault() { prevented++; }});
  click(fast.link); click(siso.link); click({href: 'https://doi.org/10.1/x'});
  await new Promise(r => setImmediate(r));
  assert.deepEqual(opened, [['app', 'fast-sim'], ['online', 'siso-design']]);
  assert.equal(prevented, 2, 'other links keep their behaviour');
  delete globalThis.document;
});

test('navigation, whatever starts it (link, script, redirect of the server): local stays local, online stays on the site', async () => {
  const {navigationAllowed, testSiteScope} = await import('../desktop/src/catalog.mjs');
  const local = url => url.startsWith('eevl://local/');
  const go = (kind, url, isMainFrame = true) => navigationAllowed({kind, url, isMainFrame, site, local});
  assert.equal(go('local', 'eevl://local/experiments/fast-sim/index.html'), true);
  for (const url of ['https://example.test/eevl/x', 'eevl://other/x', 'file:///etc/passwd', 'data:text/html,x', 'about:blank']) assert.equal(go('local', url), false, url);
  for (const url of ['about:blank', 'about:srcdoc', 'blob:eevl://local/1', 'data:text/html,x']) assert.equal(go('local', url, false), true, `frame ${url}`);
  assert.equal(go('local', 'https://example.test/', false), false);
  assert.equal(go('online', `${site}simulators/x/index.html`), true);
  for (const url of ['https://example.test/other/', 'https://evil.test/eevl/', 'eevl://local/index.html', 'http://example.test/eevl/']) assert.equal(go('online', url), false, url);
  assert.equal(go('online', 'https://video.test/embed', false), true, 'a frame of the site may hold an https page');
  assert.equal(go('online', 'http://plain.test/', false), false);
  assert.equal(go('online', 'eevl://local/index.html', false), false);
  assert.equal(go('online', 42), false);
  // Only a server of this machine can stand for the site in the checks.
  assert.equal(testSiteScope('http://127.0.0.1:4567/site/'), 'http://127.0.0.1:4567/site/');
  for (const bad of ['http://127.0.0.1:4567/site', 'http://localhost:4567/', 'https://127.0.0.1:1/', 'http://127.0.0.1:1/../x/', 'http://10.0.0.1:80/']) assert.equal(testSiteScope(bad), null, bad);
});
