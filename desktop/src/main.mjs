// EEVL Desktop, main process (D1 proof of concept): one Electron runtime that opens the installed FastSim package.
// The simulation code is the web application, unchanged; this process only manages windows, the local origin, permissions
// and the few privileged answers the preload may ask for. See docs/desktop/D1.md and docs/EEVL-DESKTOP-PLAN.md.
//
// Local origin: eevl://local/ serves only the files listed in the installed package (desktop/src/package-store.mjs), each
// checked against its SHA-256 before it is served. Nothing of the local path needs the network: every http(s)/ws request
// of the local session is refused and recorded, so a missing dependency shows up as a failure, never as a silent download.
import {app, BrowserWindow, dialog, ipcMain, protocol, session, shell} from 'electron';
import {appendFileSync} from 'node:fs';
import {resolve} from 'node:path';
import {fileURLToPath} from 'node:url';
import {mimeOf, openPackage, readVerified, resolveRequest} from './package-store.mjs';

const started = performance.now();
const SCHEME = 'eevl', HOST = 'local', ORIGIN = `${SCHEME}://${HOST}`;
const PARTITION = 'persist:eevl-local';
const here = fileURLToPath(new URL('.', import.meta.url));
const preload = resolve(here, 'preload.cjs');

// Diagnostics for the checks (desktop/scripts/check-d1.mjs): one JSON line per event in the file named by EEVL_DESKTOP_REPORT.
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

const packageDir = app.commandLine.getSwitchValue('eevl-package')
  || (app.isPackaged ? resolve(process.resourcesPath, 'packages', 'fast-sim') : resolve(here, '../../artifacts/desktop/packages/fast-sim'));

const isLocal = url => { try { const u = new URL(url); return u.protocol === `${SCHEME}:` && u.host === HOST; } catch { return false; } };
const isInert = url => /^(?:about:blank|about:srcdoc|blob:eevl:\/\/local\/|data:)/.test(url);

let pkg = null;

function windowOptions() {
  return {
    width: 1366, height: 900, show: !process.env.EEVL_DESKTOP_HIDDEN, backgroundColor: '#ffffff',
    webPreferences: {
      partition: PARTITION, preload, contextIsolation: true, nodeIntegration: false, nodeIntegrationInSubFrames: false,
      sandbox: true, webSecurity: true, allowRunningInsecureContent: false, webviewTag: false, spellcheck: false,
    },
  };
}

function openWindow(path = pkg.manifest.entry) {
  const win = new BrowserWindow({...windowOptions(), title: 'EEVL'});
  win.webContents.once('did-finish-load', () => report('loaded', {url: win.webContents.getURL()}));
  win.loadURL(`${ORIGIN}/${path}`);
  return win;
}

// Rules for every page the runtime creates (windows opened by the application included).
app.on('web-contents-created', (_event, contents) => {
  contents.on('will-attach-webview', event => { event.preventDefault(); report('refused', {what: 'webview'}); });
  contents.on('will-navigate', (event, url) => {
    if (isLocal(url)) return;
    event.preventDefault();
    report('refused', {what: 'navigation', url});
  });
  contents.on('will-frame-navigate', details => {
    if (details.isMainFrame || isLocal(details.url) || isInert(details.url)) return;
    details.preventDefault();
    report('refused', {what: 'frame-navigation', url: details.url});
  });
  contents.setWindowOpenHandler(({url}) => {
    if (isLocal(url)) return {action: 'allow', overrideBrowserWindowOptions: windowOptions()};
    // Links of the application to the web (references, repository) go to the person's browser; nothing else leaves.
    if (/^https:\/\//i.test(url)) {
      report('external', {url});
      if (!noExternal) shell.openExternal(url).catch(() => {});
    } else report('refused', {what: 'window', url});
    return {action: 'deny'};
  });
});

async function setupSession() {
  // The default session is never used for pages; it must not download anything either (spell-check dictionaries).
  session.defaultSession.setSpellCheckerEnabled(false);
  session.defaultSession.webRequest.onBeforeRequest({urls: ['http://*/*', 'https://*/*', 'ws://*/*', 'wss://*/*']}, (details, callback) => {
    report('blocked', {url: details.url, resourceType: details.resourceType, session: 'default'});
    callback({cancel: true});
  });
  const ses = session.fromPartition(PARTITION);
  ses.setSpellCheckerEnabled(false);
  // Network: nothing from the local session reaches it (the check of D1 also runs with the machine's network removed).
  ses.webRequest.onBeforeRequest({urls: ['http://*/*', 'https://*/*', 'ws://*/*', 'wss://*/*']}, (details, callback) => {
    report('blocked', {url: details.url, resourceType: details.resourceType});
    callback({cancel: true});
  });
  // No camera, microphone, location, notifications, devices. Full screen (presentation) and writing to the clipboard stay.
  const allowed = new Set(['fullscreen', 'clipboard-sanitized-write']);
  ses.setPermissionRequestHandler((contents, permission, callback, details) => {
    const ok = allowed.has(permission) && isLocal(details.requestingUrl || contents.getURL());
    if (!ok) report('refused', {what: 'permission', permission});
    callback(ok);
  });
  ses.setPermissionCheckHandler((_contents, permission, origin) => allowed.has(permission) && isLocal(origin));
  ses.setDevicePermissionHandler(() => false);
  ses.protocol.handle(SCHEME, async request => {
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
    } catch (error) {
      report('refused', {what: 'changed-file', path: found.path});
      return new Response('Installed file changed', {status: 500});
    }
  });
}

// The only privileged question a page may ask: which package is running. Answered to the top frame of the local origin only.
ipcMain.handle('eevl:info', event => {
  const frame = event.senderFrame;
  if (!frame || frame !== event.sender.mainFrame || !isLocal(frame.url)) {
    report('refused', {what: 'ipc', channel: 'eevl:info', url: frame?.url ?? null});
    throw Error('not allowed');
  }
  return {...pkg.info, runtime: {electron: process.versions.electron, chrome: process.versions.chrome, platform: process.platform, arch: process.arch}};
});

if (!app.requestSingleInstanceLock()) app.quit();
else {
  app.on('second-instance', () => { if (pkg) openWindow(); });
  app.on('window-all-closed', () => app.quit());
  app.whenReady().then(async () => {
    try {
      const t0 = performance.now();
      pkg = await openPackage(packageDir);
      report('package', {...pkg.info, verifyMs: Math.round(performance.now() - t0), chromiumSandbox: !app.commandLine.hasSwitch('no-sandbox')});
    } catch (error) {
      report('package-error', {message: error.message});
      if (!process.env.EEVL_DESKTOP_HIDDEN) dialog.showErrorBox('EEVL', `The installed application could not be opened.\n\n${error.message}`);
      app.exit(3);
      return;
    }
    await setupSession();
    openWindow();
    if (reportFile) {
      // Memory of the whole runtime (main, renderers, GPU, utility), for the measurements of D1.
      let peak = 0;
      const sample = () => {
        const metrics = app.getAppMetrics();
        const kb = metrics.reduce((sum, m) => sum + (m.memory?.workingSetSize || 0), 0);
        peak = Math.max(peak, kb);
        return {workingSetKB: kb, peakKB: peak, processes: metrics.length};
      };
      setInterval(() => report('metrics', sample()), 2000).unref();
      app.on('before-quit', () => report('metrics', sample()));
    }
  });
}
