// EEVL Desktop, main process: one Electron runtime for the Launcher and every application window.
// The applications are the web application, unchanged; this process only manages windows, the local origin, the
// online windows, permissions and the few privileged answers the preload may ask for.
// See docs/EEVL-DESKTOP-D1.md, docs/EEVL-DESKTOP-D2.md and docs/EEVL-DESKTOP-PLAN.md.
//
// Local origin: eevl://local/ serves only the files listed in the installed package (desktop/src/package-store.mjs), each
// checked against its SHA-256 before it is served. Nothing of the local path needs the network: every http(s)/ws request
// of the local session is refused and recorded, so a missing dependency shows up as a failure, never as a silent download.
// Online windows: the site itself, in a session of its own (cookies and storage apart from the local ones), without
// preload and without any privileged channel; it is the only place that reaches the network.
import {app, BrowserWindow, dialog, ipcMain, protocol, session, shell} from 'electron';
import {appendFileSync} from 'node:fs';
import {resolve} from 'node:path';
import {fileURLToPath} from 'node:url';
import {mimeOf, openPackage, readVerified, resolveRequest} from './package-store.mjs';
import {catalogStates, isLauncherUrl, navigationAllowed, onlineUrl, siteScope, testSiteScope} from './catalog.mjs';
import {loadTrust, openStore} from './store.mjs';

const started = performance.now();
const SCHEME = 'eevl', HOST = 'local', ORIGIN = `${SCHEME}://${HOST}`;
const LOCAL = 'persist:eevl-local', ONLINE = 'persist:eevl-online';
const here = fileURLToPath(new URL('.', import.meta.url));
const preload = resolve(here, 'preload.cjs');

// Diagnostics for the checks (desktop/scripts/check-*.mjs): one JSON line per event in the file named by EEVL_DESKTOP_REPORT.
const reportFile = process.env.EEVL_DESKTOP_REPORT || '';
const report = (type, data = {}) => {
  if (!reportFile) return;
  try { appendFileSync(reportFile, JSON.stringify({t: Math.round(performance.now() - started), type, ...data}) + '\n'); } catch {}
};
const noExternal = process.env.EEVL_DESKTOP_NO_EXTERNAL === '1';

// A clean profile for tests and for the laboratory (perfis descartáveis): --user-data-dir=<folder>.
const userData = app.commandLine.getSwitchValue('user-data-dir');
if (userData) { app.setPath('userData', resolve(userData)); app.setPath('sessionData', resolve(userData)); }

// standard + secure: a normal origin for modules, fetch, storage, Workers and WASM; no service worker (the installed package,
// not the Cache Storage, is what is available offline, so an old worker can never shadow the installed files).
protocol.registerSchemesAsPrivileged([{scheme: SCHEME, privileges: {
  standard: true, secure: true, supportFetchAPI: true, corsEnabled: true, stream: true, codeCache: true, allowServiceWorkers: false,
}}]);
app.enableSandbox();

// Installed (D3): the store next to the runtime (<installation>/runtime and <installation>/store, desktop/scripts/eevl-install.mjs)
// or --eevl-store=<folder>. Development: one folder built by desktop/scripts/build-package.mjs, or --eevl-package=<folder>.
const packageSwitch = app.commandLine.getSwitchValue('eevl-package');
const storeSwitch = app.commandLine.getSwitchValue('eevl-store');
// An installed runtime loads the host from resources/app (app.isPackaged depends on the executable's name, so it is not used).
const installed = resolve(app.getAppPath()) === resolve(process.resourcesPath, 'app');
const storeDir = storeSwitch ? resolve(storeSwitch) : !packageSwitch && installed ? resolve(process.resourcesPath, '..', '..', 'store') : null;
const packageDir = packageSwitch ? resolve(packageSwitch) : resolve(here, '../../artifacts/desktop/packages/local');
// --eevl-app=<id> opens an installed application directly (a shortcut); without it the Launcher opens.
const directApp = app.commandLine.getSwitchValue('eevl-app');

const isLocal = url => { try { const u = new URL(url); return u.protocol === `${SCHEME}:` && u.host === HOST; } catch { return false; } };

let pkg = null, catalog = [], site = null;
// What each page is: 'local' (package) or 'online' (the site). Decided by the runtime when it creates the window, never by the page.
const kinds = new WeakMap();

const secure = {contextIsolation: true, nodeIntegration: false, nodeIntegrationInSubFrames: false, sandbox: true, webSecurity: true,
  allowRunningInsecureContent: false, webviewTag: false, spellcheck: false};
const localOptions = () => ({width: 1366, height: 900, show: !process.env.EEVL_DESKTOP_HIDDEN, backgroundColor: '#ffffff',
  webPreferences: {...secure, partition: LOCAL, preload}});
const onlineOptions = () => ({width: 1366, height: 900, show: !process.env.EEVL_DESKTOP_HIDDEN, backgroundColor: '#ffffff',
  webPreferences: {...secure, partition: ONLINE}});

function openLocal(path) {
  const win = new BrowserWindow({...localOptions(), title: 'EEVL'});
  kinds.set(win.webContents, 'local');
  win.webContents.once('did-finish-load', () => report('loaded', {kind: 'local', url: win.webContents.getURL()}));
  win.loadURL(`${ORIGIN}/${path}`);
  return win;
}
function openOnline(url) {
  const win = new BrowserWindow({...onlineOptions(), title: 'EEVL (online)'});
  kinds.set(win.webContents, 'online');
  report('online', {url});
  win.loadURL(url).catch(error => report('online-failed', {url, message: error.message}));
  return win;
}
const openLauncher = () => openLocal(pkg.files.has('index.html') ? 'index.html' : pkg.manifest.entry);

// Rules for every page the runtime creates. A page created by window.open inherits the kind of its opener.
app.on('web-contents-created', (_event, contents) => {
  contents.on('will-attach-webview', event => { event.preventDefault(); report('refused', {what: 'webview'}); });
  const kind = () => kinds.get(contents) ?? 'local';
  const allowed = (url, isMainFrame) => navigationAllowed({kind: kind(), url, isMainFrame, site, local: isLocal});
  const allowedTop = url => allowed(url, true);
  const toBrowser = url => {
    if (/^https:\/\//i.test(url)) { report('external', {url}); if (!noExternal) shell.openExternal(url).catch(() => {}); }
    else report('refused', {what: 'window', url});
  };
  contents.on('will-navigate', (event, url) => {
    if (allowedTop(url)) return;
    event.preventDefault();
    if (kind() === 'online') toBrowser(url); else report('refused', {what: 'navigation', url});
  });
  contents.on('will-frame-navigate', details => {
    if (details.isMainFrame || allowed(details.url, false)) return;
    details.preventDefault();
    report('refused', {what: 'frame-navigation', url: details.url});
  });
  // A redirect of the server is not a navigation started by the page: the same rule applies to where it leads.
  contents.on('will-redirect', details => {
    if (allowed(details.url, details.isMainFrame)) return;
    details.preventDefault();
    report('refused', {what: 'redirect', url: details.url, mainFrame: details.isMainFrame});
    if (kind() === 'online' && details.isMainFrame) toBrowser(details.url);
  });
  contents.setWindowOpenHandler(({url}) => {
    if (kind() === 'local' && isLocal(url)) return {action: 'allow', overrideBrowserWindowOptions: localOptions()};
    if (kind() === 'online' && allowedTop(url)) return {action: 'allow', overrideBrowserWindowOptions: onlineOptions()};
    toBrowser(url);
    return {action: 'deny'};
  });
  contents.on('did-create-window', child => kinds.set(child.webContents, kind()));
});

function setupSessions() {
  const networkUrls = {urls: ['http://*/*', 'https://*/*', 'ws://*/*', 'wss://*/*']};
  // The default session is never used for pages; it must not download anything either (spell-check dictionaries).
  session.defaultSession.setSpellCheckerEnabled(false);
  session.defaultSession.webRequest.onBeforeRequest(networkUrls, (details, callback) => {
    report('blocked', {url: details.url, resourceType: details.resourceType, session: 'default'});
    callback({cancel: true});
  });
  // No camera, microphone, location, notifications, devices. Full screen (presentation) and writing to the clipboard stay,
  // for the local origin only; the online windows get nothing.
  const allowed = new Set(['fullscreen', 'clipboard-sanitized-write']);
  const local = session.fromPartition(LOCAL);
  local.setSpellCheckerEnabled(false);
  // Network: nothing from the local session reaches it (the checks also run with the machine's network removed).
  local.webRequest.onBeforeRequest(networkUrls, (details, callback) => {
    report('blocked', {url: details.url, resourceType: details.resourceType});
    callback({cancel: true});
  });
  local.setPermissionRequestHandler((contents, permission, callback, details) => {
    const ok = allowed.has(permission) && isLocal(details.requestingUrl || contents.getURL());
    if (!ok) report('refused', {what: 'permission', permission});
    callback(ok);
  });
  local.setPermissionCheckHandler((_contents, permission, origin) => allowed.has(permission) && isLocal(origin));
  local.setDevicePermissionHandler(() => false);
  local.protocol.handle(SCHEME, async request => {
    const url = new URL(request.url);
    if (url.host !== HOST) { report('miss', {url: request.url, reason: 'unknown host'}); return new Response('Not found', {status: 404}); }
    const found = resolveRequest(pkg, url.pathname);
    if (!found.file) {
      report('miss', {path: url.pathname, status: found.status, reason: found.reason});
      return new Response('Not found', {status: found.status, headers: {'content-type': 'text/plain; charset=utf-8'}});
    }
    try {
      const bytes = await readVerified(found.file);
      return new Response(bytes, {status: 200, headers: {
        'content-type': mimeOf(found.path), 'x-content-type-options': 'nosniff', 'cache-control': 'no-cache',
        'cross-origin-resource-policy': 'same-origin',
      }});
    } catch {
      report('refused', {what: 'changed-file', path: found.path});
      return new Response('Installed file changed', {status: 500});
    }
  });
  // The online session has no eevl: handler, no preload and no permissions: a page of the web cannot read the installed files.
  const online = session.fromPartition(ONLINE);
  online.setSpellCheckerEnabled(false);
  online.setPermissionRequestHandler((_contents, permission, callback) => { report('refused', {what: 'permission', permission, kind: 'online'}); callback(false); });
  online.setPermissionCheckHandler(() => false);
  online.setDevicePermissionHandler(() => false);
}

// Privileged questions of the pages. Every answer checks, in this process, the real sender: the top frame of a local window.
// The Launcher (the portal index.html of the package) may also open windows; an application may only ask what is running.
function sender(event, {launcher = false} = {}) {
  const frame = event.senderFrame;
  const ok = frame && frame === event.sender.mainFrame && kinds.get(event.sender) === 'local' && isLocal(frame.url)
    && (!launcher || isLauncherUrl(frame.url, ORIGIN));
  if (!ok) { report('refused', {what: 'ipc', url: frame?.url ?? null, launcher}); throw Error('not allowed'); }
}
ipcMain.handle('eevl:info', event => {
  sender(event);
  return {...pkg.info, runtime: {electron: process.versions.electron, chrome: process.versions.chrome, platform: process.platform, arch: process.arch}};
});
ipcMain.handle('eevl:catalog', event => {
  sender(event, {launcher: true});
  return {apps: catalogStates(catalog, pkg.apps), site};
});
const validId = id => typeof id === 'string' && /^[a-z0-9-]{1,64}$/.test(id);
ipcMain.handle('eevl:open-app', (event, id) => {
  sender(event, {launcher: true});
  const installed = validId(id) && pkg.apps.find(a => a.id === id);
  if (!installed) { report('refused', {what: 'open-app', id: String(id).slice(0, 64)}); throw Error('not installed'); }
  report('open-app', {id});
  openLocal(installed.entry);
  return true;
});
ipcMain.handle('eevl:open-online', (event, id) => {
  sender(event, {launcher: true});
  // The address comes from the catalogue and the site address of the package, never from the page.
  const url = validId(id) ? onlineUrl(catalog, id, site) : null;
  if (!url) { report('refused', {what: 'open-online', id: String(id).slice(0, 64)}); throw Error('unknown application'); }
  openOnline(url);
  return true;
});

async function readJson(path) {
  const file = pkg.files.get(path);
  return file ? JSON.parse((await readVerified(file)).toString('utf8')) : null;
}

if (!app.requestSingleInstanceLock()) app.quit();
else {
  app.on('second-instance', () => { if (pkg) openLauncher(); });
  app.on('window-all-closed', () => app.quit());
  app.whenReady().then(async () => {
    try {
      const t0 = performance.now();
      // An installed runtime also checks the signatures at every start when the administrators installed the trust store
      // (a folder the users cannot write); otherwise the check is of integrity only (docs/EEVL-DESKTOP-D3.md).
      const trustDirs = [process.platform === 'win32' ? resolve(process.env.ProgramData ?? 'C:\\ProgramData', 'EEVL', 'trust') : '/etc/eevl/trust'];
      if (reportFile && process.env.EEVL_DESKTOP_TRUST) trustDirs.push(resolve(process.env.EEVL_DESKTOP_TRUST));   // checks only
      const trust = storeDir ? await loadTrust(trustDirs) : null;
      pkg = storeDir ? await openStore(storeDir, {trust: trust?.size ? trust : null}) : await openPackage(packageDir);
      catalog = (await readJson('data/simulators.json')) ?? [];
      site = siteScope((await readJson('data/citation.json'))?.platform?.siteUrl);
      // The checks point the online windows at a server of this machine (redirects, desktop/scripts/check-d2.mjs).
      if (reportFile && process.env.EEVL_DESKTOP_TEST_SITE) site = testSiteScope(process.env.EEVL_DESKTOP_TEST_SITE) ?? site;
      report('package', {...pkg.info, source: storeDir ? 'store' : 'package', installed, verifyMs: Math.round(performance.now() - t0), chromiumSandbox: !app.commandLine.hasSwitch('no-sandbox'), site});
    } catch (error) {
      report('package-error', {message: error.message});
      if (!process.env.EEVL_DESKTOP_HIDDEN) dialog.showErrorBox('EEVL', `The installed application could not be opened.\n\n${error.message}`);
      app.exit(3);
      return;
    }
    setupSessions();
    const direct = directApp && pkg.apps.find(a => a.id === directApp);
    if (directApp && !direct) report('refused', {what: 'open-app', id: directApp});
    direct ? openLocal(direct.entry) : openLauncher();
    if (reportFile) {
      // Memory of the whole runtime (main, renderers, GPU, utility), for the measurements.
      let peak = 0;
      const sample = () => {
        const metrics = app.getAppMetrics();
        const kb = metrics.reduce((sum, m) => sum + (m.memory?.workingSetSize || 0), 0);
        peak = Math.max(peak, kb);
        return {workingSetKB: kb, peakKB: peak, processes: metrics.length, windows: BrowserWindow.getAllWindows().length};
      };
      setInterval(() => report('metrics', sample()), 2000).unref();
      app.on('before-quit', () => report('metrics', sample()));
    }
  });
}
