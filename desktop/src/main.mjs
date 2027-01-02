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
import {app, BrowserWindow, dialog, ipcMain, net, protocol, safeStorage, screen, session, shell, WebContentsView} from 'electron';
import {appendFileSync, readFileSync, unwatchFile, watchFile} from 'node:fs';
import {Readable} from 'node:stream';
import {access, constants as fsConstants, mkdir, readFile, rename, writeFile} from 'node:fs/promises';
import {randomUUID} from 'node:crypto';
import {basename} from 'node:path';
import {resolve} from 'node:path';
import {fileURLToPath} from 'node:url';
import {mimeOf, openPackage, readVerified, resolveRequest} from './package-store.mjs';
import {catalogStates, isLauncherUrl, navigationAllowed, onlineUrl, siteScope, testSiteScope} from './catalog.mjs';
import {loadTrust, openForRuntime} from './store.mjs';
import {applyUpdate, baseUrl, checkUpdate, readPolicy, systemPaths} from './online.mjs';
import {READ_TOOLS, clientConfig, createServer, lineReader, readSettings, runAfterHost, toolsFromCatalog, writeSettings} from './mcp.mjs';
import {FASTSIM_TOOLS, MAX_APPROVAL_BYTES, MAX_ATTACHMENT_BYTES, MAX_DIFF_LINES, MAX_RESPONSE_BYTES, MAX_TOOL_CALLS, MAX_TOOL_ROUNDS, PROVIDERS, REQUEST_TIMEOUT_MS, checkChatSettings, destinationHost,
  destinationOf, endpoint, lineDiff, parseResponse, readChatSettings, readLimited, requestBody, requestHeaders, toolResultText} from './ai.mjs';
import {MAX_LAUNCH_BYTES, allowFileSystemCheck, allowPermission, documentApp, launchFiles, readLaunchFile, rescueBounds} from './host-rules.mjs';

const started = performance.now();
const SCHEME = 'eevl', HOST = 'local', ORIGIN = `${SCHEME}://${HOST}`;
const LOCAL = 'persist:eevl-local', ONLINE = 'persist:eevl-online';
const here = fileURLToPath(new URL('.', import.meta.url));
const preload = resolve(here, 'preload.cjs');
const chatPreload = resolve(here, 'chat', 'chat-preload.cjs');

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
// The person's profile: their settings (mcp.json) live here, whatever profile a mode below runs Chromium with.
const profile = app.getPath('userData');
// MCP server for AI agents of this computer (D7, desktop/src/mcp.mjs): --eevl-mcp, started by the agent, speaks MCP on
// stdin/stdout and runs the tools in a hidden window. It runs beside an open Launcher, in a Chromium profile of its own
// (the Launcher's stays locked by the Launcher), and opens no visible window.
const mcpMode = app.commandLine.hasSwitch('eevl-mcp');
if (mcpMode) {
  app.setPath('userData', resolve(profile, 'mcp-session'));
  app.setPath('sessionData', resolve(profile, 'mcp-session'));
  app.disableHardwareAcceleration();
}
const mcpSettingsFile = resolve(profile, 'mcp.json');
const chatSettingsFile = resolve(profile, 'ai.json'), chatKeysFile = resolve(profile, 'ai-keys.json');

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
// Online updates (D6, desktop/src/online.mjs): the trust store and the policy of the computer, and the last update found.
let trust = null, policy = null, policyFile = null, allowLocalUpdates = false, foundUpdate = null;
// The policy as it is now in its file (read again under the installation's lock before an update is installed).
const currentPolicy = async () => readPolicy(await readFile(policyFile, 'utf8').catch(error => { if (error.code === 'ENOENT') return null; throw error; }));
// The policy as its file says now, for the AI agents' access (MCP): no file is the default; one that cannot be read or
// is not valid turns the access off.
function policyNow() {
  if (!policyFile) return {...readPolicy(null), mcp: 'off'};
  let text = null;
  try { text = readFileSync(policyFile, 'utf8'); } catch (error) { if (error.code !== 'ENOENT') return {...readPolicy(null), updates: 'off', mcp: 'off'}; }
  try { return readPolicy(text); } catch { return {...readPolicy(null), updates: 'off', mcp: 'off'}; }
}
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
  // Ctrl+Shift+Space (Cmd on macOS) opens or closes the AI chat beside any local window (D8).
  contents.on('before-input-event', (event, input) => {
    if (input.type !== 'keyDown' || input.code !== 'Space' || !input.shift || !(input.control || input.meta) || kinds.get(contents) !== 'local') return;
    const win = BrowserWindow.fromWebContents(contents);
    if (win) { event.preventDefault(); toggleChat(win); }
  });
  const kind = () => kinds.get(contents) ?? 'local';
  const allowed = (url, isMainFrame) => navigationAllowed({kind: kind(), url, isMainFrame, site, local: isLocal});
  const allowedTop = url => allowed(url, true);
  const toBrowser = url => {
    if (kind() === 'mcp') { report('refused', {what: 'window', url, kind: 'mcp'}); return; }   // the hidden tools window opens nothing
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
    // Only the security options are imposed: size and position asked by the page (the presenter's projection) are kept.
    if (kind() === 'local' && isLocal(url)) return {action: 'allow', overrideBrowserWindowOptions: {show: !process.env.EEVL_DESKTOP_HIDDEN, webPreferences: localOptions().webPreferences}};
    if (kind() === 'online' && allowedTop(url)) return {action: 'allow', overrideBrowserWindowOptions: {show: !process.env.EEVL_DESKTOP_HIDDEN, webPreferences: onlineOptions().webPreferences}};
    toBrowser(url);
    return {action: 'deny'};
  });
  contents.on('did-create-window', child => kinds.set(child.webContents, kind()));
  // Unsaved changes: a page that asks before it leaves (beforeunload) gets the system's question, in the language of the
  // system, as a browser would show it. Electron alone would keep the page silently, and the window would not close.
  contents.on('will-prevent-unload', event => {
    // The checks answer without a dialog ('leave' or 'stay'); only in the checks' report mode, never for a person.
    const answer = reportFile ? process.env.EEVL_DESKTOP_UNLOAD : undefined;
    const leave = answer === 'leave' || answer === 'stay' ? answer === 'leave' : dialog.showMessageBoxSync(BrowserWindow.fromWebContents(contents) ?? undefined, unloadQuestion()) === 0;
    report('unload-question', {leave});
    if (leave) event.preventDefault();
  });
});

function unloadQuestion() {
  const lang = app.getLocale().toLowerCase();
  const text = lang.startsWith('pt') ? {message: 'Há alterações que não foram salvas.', detail: 'Sair mesmo assim? As alterações serão perdidas.', buttons: ['Sair', 'Ficar']}
    : lang.startsWith('es') ? {message: 'Hay cambios sin guardar.', detail: '¿Salir de todos modos? Se perderán los cambios.', buttons: ['Salir', 'Quedarse']}
      : {message: 'There are unsaved changes.', detail: 'Leave anyway? The changes will be lost.', buttons: ['Leave', 'Stay']};
  return {type: 'question', ...text, defaultId: 1, cancelId: 1, noLink: true};
}

function setupSessions() {
  const networkUrls = {urls: ['http://*/*', 'https://*/*', 'ws://*/*', 'wss://*/*']};
  // The default session is never used for pages; it must not download anything either (spell-check dictionaries).
  session.defaultSession.setSpellCheckerEnabled(false);
  session.defaultSession.webRequest.onBeforeRequest(networkUrls, (details, callback) => {
    report('blocked', {url: details.url, resourceType: details.resourceType, session: 'default'});
    callback({cancel: true});
  });
  // Permissions: desktop/src/host-rules.mjs (allowPermission). The online windows get nothing.
  const local = session.fromPartition(LOCAL);
  local.setSpellCheckerEnabled(false);
  // Network: nothing from the local session reaches it (the checks also run with the machine's network removed).
  local.webRequest.onBeforeRequest(networkUrls, (details, callback) => {
    report('blocked', {url: details.url, resourceType: details.resourceType});
    callback({cancel: true});
  });
  // Who asks is the frame that made the request (requestingUrl), never the window's address: without it, nothing is granted.
  // The files and the screens go only to an installed application's own document in the top frame of its own window.
  const facts = (contents, requesting, details) => {
    const app = requesting ? documentApp(requesting, pkg.apps) : null;
    return {kind: contents ? kinds.get(contents) ?? null : null, local: !!requesting && isLocal(requesting), mainFrame: details?.isMainFrame === true,
      trusted: !!app && !!contents && documentApp(contents.getURL(), pkg.apps) === app};
  };
  local.setPermissionRequestHandler((contents, permission, callback, details) => {
    const f = facts(contents, details.requestingUrl, details);
    const ok = allowPermission({...f, permission, details});
    report(ok ? 'permission' : 'refused', {what: 'permission', permission, url: details.requestingUrl ?? null, mainFrame: f.mainFrame, trusted: f.trusted,
      ...(permission === 'fileSystem' ? {access: details.fileAccessType, directory: details.isDirectory} : {})});
    callback(ok);
  });
  // Chromium asks this for the files picked in the system dialog (reading, then writing) without saying which window or
  // frame asks (desktop/src/host-rules.mjs, allowFileSystemCheck).
  local.setPermissionCheckHandler((contents, permission, origin, details) => {
    if (permission === 'fileSystem') {
      const ok = allowFileSystemCheck({hasWindow: !!contents, kind: contents ? kinds.get(contents) ?? null : null, local: isLocal(`${origin}/`),
        windowApp: contents ? documentApp(contents.getURL(), pkg.apps) : null, details});
      if (!ok) report('refused', {what: 'file-check', url: contents?.getURL() ?? null, access: details?.fileAccessType});
      return ok;
    }
    return allowPermission({...facts(contents, details?.requestingUrl, details), permission, details});
  });
  // Folders the system protects (the system's own, the profile's root) stay closed, as in Chrome.
  local.on('file-system-access-restricted', (_event, details, callback) => { report('refused', {what: 'restricted-folder'}); callback('deny'); });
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
  // The AI chat panel (D8) shows the host's own page: no network, no permission (its requests go from the main process).
  const chat = session.fromPartition('eevl-chat');
  chat.setSpellCheckerEnabled(false);
  chat.webRequest.onBeforeRequest(networkUrls, (details, callback) => { report('blocked', {url: details.url, session: 'chat'}); callback({cancel: true}); });
  chat.setPermissionRequestHandler((_contents, permission, callback) => { report('refused', {what: 'permission', permission, kind: 'chat'}); callback(false); });
  chat.setPermissionCheckHandler(() => false);
  chat.setDevicePermissionHandler(() => false);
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
  return {...pkg.info, launchLimit: MAX_LAUNCH_BYTES, runtime: {electron: process.versions.electron, chrome: process.versions.chrome, platform: process.platform, arch: process.arch}};
});
ipcMain.handle('eevl:catalog', event => {
  sender(event, {launcher: true});
  return {apps: catalogStates(catalog, pkg.apps), site};
});
const validId = id => typeof id === 'string' && /^[a-z0-9-]{1,64}$/.test(id);

// Online updates, only when the person asks in the Launcher (nothing is looked up by itself). The download runs in this
// process, in a session of its own that no page uses; what is installed is checked by the same transaction as the offline
// installer, and the new version is used at the next start (the running windows keep the files they opened).
// Each redirect is checked before it is followed (https only, no credentials: online.mjs redirectUrl), at most 5.
const updateFetch = (url, {checkRedirect}) => new Promise((ok, fail) => {
  let current = url, hops = 0, settled = false;
  const stop = error => { if (!settled) { settled = true; fail(error); } };
  const request = net.request({url, session: session.fromPartition('eevl-update'), redirect: 'manual', useSessionCookies: false});
  request.on('redirect', (_status, _method, to) => {
    try {
      if (++hops > 5) throw Error('too many redirects');
      current = checkRedirect(to, current);
      request.followRedirect();
    } catch (error) { stop(error); request.abort(); }
  });
  request.on('response', response => {
    const headers = new Headers();
    for (const [name, value] of Object.entries(response.headers)) headers.set(name, Array.isArray(value) ? value.join(', ') : String(value));
    settled = true;
    ok(new Response(Readable.toWeb(response), {status: response.statusCode, headers}));
  });
  request.on('error', stop);
  request.on('abort', () => stop(Error('download stopped')));
  request.end();
});
const installation = () => storeDir ? resolve(storeDir, '..') : null;
ipcMain.handle('eevl:update-check', async event => {
  sender(event, {launcher: true});
  foundUpdate = null;
  if (!storeDir) return {state: 'disabled', reason: 'development'};
  try {
    const active = JSON.parse(await readFile(resolve(storeDir, 'active.json'), 'utf8'));
    const found = await checkUpdate({fetcher: updateFetch, policy, trust, active, allowLocal: allowLocalUpdates});
    const writable = await access(storeDir, fsConstants.W_OK).then(() => true, () => false);
    if (found.state === 'available') foundUpdate = found;
    report('update-check', {state: found.state, version: found.version ?? null, packages: found.packages ?? null, writable,
      policy: {updates: policy.updates, channel: policy.channel, pin: policy.pin, url: policy.url, file: policyFile}});
    const {indexBytes, signatureBytes, ...answer} = found;
    return {...answer, writable};
  } catch (error) {
    report('update-check', {state: 'error', message: error.message});
    return {state: 'error', message: error.message};
  }
});
ipcMain.handle('eevl:update-apply', async event => {
  sender(event, {launcher: true});
  // Only what this process found and checked is installed; the page cannot name a release.
  const found = foundUpdate;
  foundUpdate = null;
  if (!found) return {ok: false, message: 'no update to install'};
  try {
    const placed = await applyUpdate({fetcher: updateFetch, policy, currentPolicy, trust, target: installation(), found, allowLocal: allowLocalUpdates});
    report('update-applied', {version: found.version, packages: placed, from: policy.url});
    return {ok: true, version: found.version};
  } catch (error) {
    report('update-failed', {message: error.message});
    return {ok: false, message: error.message};
  }
});
ipcMain.handle('eevl:restart', event => {
  sender(event, {launcher: true});
  report('restart');
  app.relaunch();
  app.quit();   // each window may still ask about unsaved work (will-prevent-unload)
  return true;
});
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

// Files given by the system (a file association, a shortcut, a terminal): each one opens in a new window of the
// application of its format, and only that application's own document in that window takes it, once, with
// launchFiles(). The file is dropped if the window closes or goes to another document first. The path comes from the
// command line, never from a page.
const pendingFiles = new Map();   // webContents id -> {app, files: [{path}]}
function openFiles(files) {
  for (const f of files) {
    const target = pkg.apps.find(a => a.id === f.app);
    if (!target) { report('refused', {what: 'launch-file', app: f.app}); continue; }
    const win = openLocal(target.entry);
    const contents = win.webContents, id = contents.id;
    pendingFiles.set(id, {app: target.id, files: [f]});
    const drop = reason => { if (pendingFiles.delete(id)) report('launch-file-dropped', {app: target.id, reason}); };
    contents.once('destroyed', () => drop('closed'));
    contents.on('did-navigate', (_e, url) => { if (documentApp(url, pkg.apps) !== target.id) drop('navigated'); });
    report('launch-file', {app: f.app, name: basename(f.path)});
  }
}
ipcMain.handle('eevl:launch-files', async event => {
  sender(event);
  const pending = pendingFiles.get(event.sender.id);
  if (!pending) return [];
  if (documentApp(event.senderFrame.url, pkg.apps) !== pending.app) {
    report('refused', {what: 'launch-files', url: event.senderFrame.url});
    return [];
  }
  pendingFiles.delete(event.sender.id);
  const out = [];
  for (const f of pending.files) out.push(await readLaunchFile(f.path));
  return out;
});

async function readJson(path) {
  const file = pkg.files.get(path);
  return file ? JSON.parse((await readVerified(file)).toString('utf8')) : null;
}

// A second start hands its files to this runtime. Relative paths are resolved against the folder it was started in; a
// start that arrives while this runtime is still opening waits in a queue instead of being lost.
// The MCP server (D7). The tools run in a hidden window of the local session (network blocked) that loads the AI
// Connection page of the installed package and calls its runner (experiments/ai-connection/runner.js), the same code as
// the web page: no other engine. The request goes in as JSON; nothing of the page reaches this process but the answer.
// The tools of AI Connection (D7 and D8): a hidden window of the local session (network blocked) that loads the AI
// Connection page of the installed package and calls its runner (experiments/ai-connection/runner.js), the same code as
// the web page: no other engine. The request goes in as JSON; nothing of the page reaches this process but the answer.
const runnerPage = 'experiments/ai-connection/index.html', runnerModule = 'experiments/ai-connection/runner.js';
const hasRunner = () => pkg.files.has(runnerPage) && pkg.files.has(runnerModule);
let toolCatalog = null;
const catalogTools = async () => toolCatalog ??= toolsFromCatalog(hasRunner() ? await readJson('experiments/ai-connection/tools.json') : null, hasRunner() ? pkg.apps.map(a => a.id) : []);
let toolWindow = null;
const toolHost = () => toolWindow ??= new Promise((ok, fail) => {
  const win = new BrowserWindow({show: false, width: 1024, height: 768, webPreferences: {...secure, partition: LOCAL}});
  kinds.set(win.webContents, 'mcp');
  win.webContents.once('did-finish-load', () => { report('mcp-host', {url: win.webContents.getURL()}); ok(win); });
  win.webContents.once('did-fail-load', (_e, code, description) => { toolWindow = null; fail(Error(`the tools page did not load (${description})`)); });
  win.webContents.on('render-process-gone', () => { toolWindow = null; });
  win.on('closed', () => { toolWindow = null; });
  win.loadURL(`${ORIGIN}/${runnerPage}`);
});
// A run stopped before the window is ready never starts; a page that does not stop after an abort is closed
// (runAfterHost in desktop/src/mcp.mjs).
const runTool = (id, input, signal) => runAfterHost(toolHost, signal, async win => {
  const key = JSON.stringify(randomUUID());
  const stop = () => { win.webContents.executeJavaScript(`globalThis.__eevlMcp?.get(${key})?.abort()`).catch(() => {}); };
  signal.addEventListener('abort', stop, {once: true});
  try {
    const code = `(async () => { const m = await import('/${runnerModule}'); const calls = globalThis.__eevlMcp ??= new Map();
      const c = new AbortController(); calls.set(${key}, c);
      try { return JSON.stringify(await m.runRequest(${JSON.stringify({tool: id, input})}, {signal: c.signal})); } finally { calls.delete(${key}); } })()`;
    return JSON.parse(await win.webContents.executeJavaScript(code));
  } finally { signal.removeEventListener('abort', stop); }
}, {onStuck: win => { report('mcp-stuck', {}); toolWindow = null; if (!win.isDestroyed()) win.destroy(); }});
const installedApps = () => {
  const names = new Map(catalog.map(entry => [entry.id, typeof entry.title === 'string' ? entry.title : entry.title?.en ?? entry.id]));
  return {release: pkg.info?.version ?? null, apps: pkg.apps.map(a => ({id: a.id, name: names.get(a.id) ?? a.id})),
    tools: hasRunner() ? 'installed' : 'the AI Connection package is not installed: only eevl_apps is available'};
};

// The MCP server (D7): the tools above, offered over stdio to an agent of this computer (desktop/src/mcp.mjs).
async function startMcp() {
  const tools = await catalogTools();
  let current = readSettings(null, policyNow());
  // The person's choice and the administrators' policy are both read again at every request (a policy that cannot be
  // read turns the access off), and a change of either file stops at once what it no longer allows.
  const settings = () => {
    let text = null;
    try { text = readFileSync(mcpSettingsFile, 'utf8'); } catch {}
    current = readSettings(text, policyNow());
    return current;
  };
  const run = runTool;
  const apps = installedApps;
  const send = message => { try { process.stdout.write(JSON.stringify(message) + '\n'); } catch {} };
  const server = createServer({send, settings, run, apps, tools, version: app.getVersion(), log: (type, data) => report(`mcp-${type}`, data)});
  settings();
  report('mcp', {tools: tools.map(t => t.name), enabled: current.enabled, run: current.run, policyOff: current.policyOff});
  // Turning access off in the Launcher, or the administrators turning it off in policy.json, stops what is no longer allowed, now.
  watchFile(mcpSettingsFile, {interval: 500}, () => { settings(); server.enforce('The person withdrew the access in the EEVL Desktop Launcher.'); });
  watchFile(policyFile, {interval: 500}, () => { settings(); server.enforce('The administrators of this computer turned off EEVL Desktop\'s access for AI agents (policy.json).'); });
  process.stdout.on('error', () => app.quit());
  process.stdin.setEncoding('utf8');
  process.stdin.on('data', lineReader(line => server.receive(line)));
  process.stdin.on('end', () => { unwatchFile(mcpSettingsFile); unwatchFile(policyFile); app.quit(); });
}

// AI chat (D8, desktop/src/ai.mjs): a panel beside a local window (a view of its own, with the host's own page, never a
// page of a package), shared by the Launcher and every application. The person configures a provider; the key goes to
// the system's secure storage (never a file in plain text, never back to a page). The requests go from this process, in a
// session of their own, only to the configured address. The model may call the tools of AI Connection: the ones that
// only read run at once, the ones that run code wait for the person's approval in the panel. What is sent is what the
// person wrote, plus what they chose to add (the application open, a file they picked), and the results of the tools.
const CHAT_WIDTH = 400;
const chats = new Map();   // BrowserWindow id -> panel
const testAiBase = reportFile ? process.env.EEVL_DESKTOP_TEST_AI_BASE || null : null;   // the checks: a server of this machine
const testAiKey = reportFile ? process.env.EEVL_DESKTOP_TEST_AI_KEY || null : null;     // the checks: a key held in memory only
// Safe storage of the system: on Linux the 'basic_text' store only hides the key, so it counts as no secure storage.
const secureStorage = async () => {
  try {
    if (!await safeStorage.isAsyncEncryptionAvailable()) return false;
    if (process.platform === 'linux' && ['basic_text', 'unknown'].includes(safeStorage.getSelectedStorageBackend?.())) return false;
    return true;
  } catch { return false; }
};
const readKeys = () => { try { return JSON.parse(readFileSync(chatKeysFile, 'utf8')); } catch { return {}; } };
async function writeKeys(keys) {
  await mkdir(profile, {recursive: true});
  const tmp = `${chatKeysFile}.${process.pid}.tmp`;
  await writeFile(tmp, JSON.stringify(keys) + '\n', {mode: 0o600});
  await rename(tmp, chatKeysFile);
}
async function providerKey(provider) {
  if (!PROVIDERS[provider]?.key) return null;
  if (testAiKey) return testAiKey;
  const stored = readKeys()[provider];
  if (!stored || !await secureStorage()) return null;
  try { return (await safeStorage.decryptStringAsync(Buffer.from(stored, 'base64'))).result; } catch { return null; }
}
const chatSettings = () => { try { return readChatSettings(readFileSync(chatSettingsFile, 'utf8')); } catch { return readChatSettings(null); } };
const appOf = win => {
  const id = documentApp(win.webContents.getURL(), pkg.apps);
  const entry = id && catalog.find(c => c.id === id);
  return id ? {id, name: typeof entry?.title === 'string' ? entry.title : entry?.title?.en ?? id} : {id: 'launcher', name: 'EEVL Launcher'};
};
function layoutChat(win, panel) {
  const [width, height] = win.getContentSize();
  panel.view.setBounds({x: Math.max(0, width - CHAT_WIDTH), y: 0, width: Math.min(CHAT_WIDTH, width), height});
}
function toggleChat(win) {
  let panel = chats.get(win.id);
  if (panel) {
    panel.open = !panel.open;
    panel.view.setVisible(panel.open);
    if (panel.open) { layoutChat(win, panel); panel.view.webContents.focus(); }
    report('chat', {open: panel.open});
    return panel.open;
  }
  const view = new WebContentsView({webPreferences: {...secure, partition: 'eevl-chat', preload: chatPreload}});
  kinds.set(view.webContents, 'chat');
  panel = {view, win, open: true, conversation: [], destination: null, controller: null, approvals: new Map()};
  chats.set(win.id, panel);
  win.contentView.addChildView(view);
  layoutChat(win, panel);
  win.on('resize', () => layoutChat(win, panel));
  win.on('closed', () => { panel.controller?.abort(); chats.delete(win.id); });
  view.webContents.loadFile(resolve(here, 'chat', 'chat.html'));
  view.webContents.once('did-finish-load', () => report('chat', {open: true, app: appOf(win).id}));
  return true;
}
const chatOf = event => {
  for (const panel of chats.values()) if (panel.view.webContents === event.sender && event.senderFrame === event.sender.mainFrame) return panel;
  report('refused', {what: 'chat-ipc'});
  throw Error('not allowed');
};
const emit = (panel, message) => { if (!panel.view.webContents.isDestroyed()) panel.view.webContents.send('eevl-chat:event', message); };
const lang = async win => { try { return String(await win.webContents.executeJavaScript('document.documentElement.lang || navigator.language')).slice(0, 10); } catch { return 'en'; } };

ipcMain.handle('eevl:chat-toggle', event => {
  sender(event);
  const win = BrowserWindow.fromWebContents(event.sender);
  return win ? toggleChat(win) : false;
});
ipcMain.handle('eevl-chat:state', async event => {
  const panel = chatOf(event);
  const keys = readKeys(), secureNow = await secureStorage();
  return {settings: chatSettings(), providers: Object.fromEntries(Object.entries(PROVIDERS).map(([id, p]) => [id, {name: p.name, key: p.key}])),
    secure: secureNow || !!testAiKey, hasKey: Object.fromEntries(Object.keys(PROVIDERS).map(id => [id, !!testAiKey || (!!keys[id] && secureNow)])),
    app: appOf(panel.win), lang: await lang(panel.win), tools: (await catalogTools()).length > 1, history: panel.conversation.length,
    destination: destinationOf(chatSettings(), testAiBase), host: destinationHost(destinationOf(chatSettings(), testAiBase)),
    historyHost: panel.conversation.length ? destinationHost(panel.destination) : null, historyDestination: panel.conversation.length ? panel.destination : null, busy: !!panel.controller};
});
ipcMain.handle('eevl-chat:settings', async (event, value) => {
  chatOf(event);
  const settings = checkChatSettings(value);
  await mkdir(profile, {recursive: true});
  const tmp = `${chatSettingsFile}.${process.pid}.tmp`;
  await writeFile(tmp, JSON.stringify(settings) + '\n');
  await rename(tmp, chatSettingsFile);
  report('chat-settings', {provider: settings.provider, local: settings.provider === 'local'});
  // Every panel shows where its next message goes: all of them read it again.
  for (const other of chats.values()) emit(other, {type: 'settings-changed'});
  return settings;
});
ipcMain.handle('eevl-chat:key', async (event, {provider, key} = {}) => {
  chatOf(event);
  if (!PROVIDERS[provider]?.key) throw Error('this provider takes no key');
  // Without the system's secure storage the key is not kept at all: never in plain text (docs/EEVL-DESKTOP-D8.md).
  if (!await secureStorage()) { report('refused', {what: 'chat-key', reason: 'no-secure-storage'}); throw Error('no secure storage'); }
  if (typeof key !== 'string' || !/^[\x21-\x7e]{8,400}$/.test(key)) throw Error('invalid key');
  await writeKeys({...readKeys(), [provider]: (await safeStorage.encryptStringAsync(key)).toString('base64')});
  report('chat-key', {provider, stored: true});
  return true;
});
ipcMain.handle('eevl-chat:forget-key', async (event, provider) => {
  chatOf(event);
  const keys = readKeys();
  delete keys[provider];
  await writeKeys(keys);
  return true;
});
ipcMain.handle('eevl-chat:pick-file', async event => {
  const panel = chatOf(event);
  const answer = await dialog.showOpenDialog(panel.win, {properties: ['openFile']});
  if (answer.canceled || !answer.filePaths[0]) return null;
  const path = answer.filePaths[0];
  const read = await readLaunchFile(path, {limit: MAX_ATTACHMENT_BYTES});
  if (read.error) return {name: basename(path), error: read.error};
  if (read.text.includes('\u0000')) return {name: basename(path), error: 'not-text'};
  report('chat-file', {bytes: read.size});
  return {name: basename(path), size: read.size, text: read.text};
});
ipcMain.handle('eevl-chat:approve', (event, {id, yes} = {}) => {
  const panel = chatOf(event);
  const decide = panel.approvals.get(String(id));
  if (!decide) return false;
  panel.approvals.delete(String(id));
  decide(yes === true);
  return true;
});
ipcMain.handle('eevl-chat:cancel', event => { const panel = chatOf(event); panel.controller?.abort(Error('cancelled by the person')); return true; });
ipcMain.handle('eevl-chat:clear', event => {
  const panel = chatOf(event);
  panel.controller?.abort(Error('cleared'));
  panel.conversation = [];
  panel.destination = null;
  report('chat-clear');
  return true;
});
ipcMain.handle('eevl-chat:close', event => { const panel = chatOf(event); if (panel.open) toggleChat(panel.win); return true; });
ipcMain.handle('eevl-chat:send', async (event, {text, includeApp = true, files = [], destination = null, transfer = false} = {}) => {
  const panel = chatOf(event);
  if (panel.controller) throw Error('busy');
  const settings = chatSettings();
  if (!settings.provider) throw Error('no provider');
  // Only to the destination the panel showed when the person pressed Send; a conversation held with another one goes
  // there only with the person's word (transfer), since it carries the earlier messages, files and tool results.
  const current = destinationOf(settings, testAiBase);
  if (destination !== current) { report('refused', {what: 'chat-destination'}); throw Error('destination-changed'); }
  if (panel.conversation.length && panel.destination !== current && transfer !== true) throw Error('history-destination');
  const key = await providerKey(settings.provider);
  if (PROVIDERS[settings.provider].key && !key) throw Error('no key');
  if (typeof text !== 'string' || !text.trim() || text.length > 100000) throw Error('invalid message');
  const context = {app: includeApp ? appOf(panel.win) : null,
    files: (Array.isArray(files) ? files : []).slice(0, 4).filter(f => typeof f?.name === 'string' && typeof f?.text === 'string' && f.text.length <= MAX_ATTACHMENT_BYTES)};
  const controller = panel.controller = new AbortController();
  if (panel.destination !== current) report('chat-transfer', {messages: panel.conversation.length});
  panel.destination = current;
  panel.conversation.push({role: 'user', text, context});
  let callsUsed = 0;
  // The tools of AI Connection, and those of the window the panel is beside when its application offers them (FastSim).
  const inFastSim = appOf(panel.win).id === 'fast-sim' && await panel.win.webContents.executeJavaScript("typeof window.eevlFastSim === 'object'").catch(() => false);
  const tools = [...await catalogTools(), ...(inFastSim ? FASTSIM_TOOLS : [])];
  const page = code => panel.win.webContents.executeJavaScript(code);
  // One card, one answer of the person (or none: stopped).
  const ask = async (tool, fields) => {
    const id = randomUUID();
    emit(panel, {type: 'approval', id, tool: tool.name, title: tool.title, host: destinationHost(current), destination: current, ...fields});
    report('chat-approval', {tool: tool.id});
    const yes = await new Promise(decide => {
      panel.approvals.set(id, decide);
      controller.signal.addEventListener('abort', () => { panel.approvals.delete(id); decide(false); }, {once: true});
    });
    report('chat-decision', {tool: tool.id, approved: yes});
    if (controller.signal.aborted) throw controller.signal.reason ?? Error('cancelled');
    return yes;
  };
  // A change of the open model: shown as its complete differences with the text on the screen now, and applied only
  // onto that same text and revision. If the model changed while the card waited (an edit, even one undone, another
  // model opened, even with the same text), the card is dropped and the differences are shown again for a new answer;
  // too large to show whole, it is not offered.
  const applyModel = async (tool, input) => {
    const proposed = String(input.text ?? '');
    for (let attempt = 0; attempt < 3; attempt++) {
      const now = await page('window.eevlFastSim.getModelText()').catch(error => ({ok: false, message: String(error?.message ?? error)}));
      if (!now?.ok) return {envelope: now ?? {ok: false, message: 'the model could not be read'}};
      const diff = lineDiff(now.text, proposed, {limit: MAX_DIFF_LINES});
      if (!diff) {
        emit(panel, {type: 'too-large', tool: tool.name, bytes: Buffer.byteLength(proposed)});
        return {result: {text: `Not applied: the change is too large to show the person in full (over ${MAX_DIFF_LINES} lines). Propose a smaller change.`, isError: true}};
      }
      if (!diff.added && !diff.removed) return {result: {text: 'Nothing to apply: the text is the model on the screen.', isError: false}};
      if (!await ask(tool, {kind: tool.id, input: {summary: String(input.summary ?? '')}, diff, attempt})) return {result: {text: 'The person did not approve this change.', isError: true}};
      emit(panel, {type: 'running', tool: tool.name});
      const applied = await page(`window.eevlFastSim.applyModelText(${JSON.stringify(proposed)}, {base: ${JSON.stringify(now.text)}, revision: ${JSON.stringify(now.revision ?? null)}})`)
        .catch(error => ({ok: false, message: String(error?.message ?? error)}));
      if (applied?.code !== 'changed') return {envelope: applied};
      emit(panel, {type: 'changed', tool: tool.name});
      report('chat-model-changed', {attempt});
    }
    return {result: {text: 'Not applied: the model on the screen kept changing while the person reviewed the change.', isError: true}};
  };
  const url = endpoint(settings, testAiBase);
  try {
    for (let round = 0; ; round++) {
      const body = JSON.stringify(requestBody(settings, panel.conversation, tools));
      report('ai-request', {host: new URL(url).host, provider: settings.provider, bytes: body.length, round});
      const response = await session.fromPartition('eevl-ai').fetch(url, {method: 'POST', headers: requestHeaders(settings, key), body, redirect: 'error',
        signal: AbortSignal.any([controller.signal, AbortSignal.timeout(REQUEST_TIMEOUT_MS)])});
      const raw = await readLimited(response, MAX_RESPONSE_BYTES);   // bytes, read as they come: a larger answer is cancelled
      let parsed;
      try { parsed = JSON.parse(raw); } catch { throw Error(`the provider answered ${response.status} ${raw.slice(0, 200)}`); }
      if (!response.ok && !parsed?.error) throw Error(`the provider answered ${response.status}`);
      const answer = parseResponse(settings, parsed);
      panel.conversation.push({role: 'assistant', text: answer.text, calls: answer.calls});
      if (answer.text) emit(panel, {type: 'assistant', text: answer.text});
      if (!answer.calls.length) break;
      callsUsed += answer.calls.length;
      if (round >= MAX_TOOL_ROUNDS || callsUsed > MAX_TOOL_CALLS) {
        for (const call of answer.calls) panel.conversation.push({role: 'tool', id: call.id, name: call.name, text: 'Limit of tool calls for one message reached.', isError: true});
        emit(panel, {type: 'error', code: 'rounds'});
        break;
      }
      for (const call of answer.calls) {
        const tool = tools.find(t => t.name === call.name);
        let result;
        if (!tool) result = {text: `Unknown tool ${call.name}`, isError: true};
        else if (Object.keys(call.input).some(k => !tool.fields.includes(k))) result = {text: `Fields not accepted by ${tool.name}: ${Object.keys(call.input).filter(k => !tool.fields.includes(k)).join(', ')}`, isError: true};
        else {
          const inputText = JSON.stringify(call.input, null, 2);
          if (tool.id === 'fastsim.model.apply') {
            const done = await applyModel(tool, call.input);
            if (done.envelope) {
              result = {text: toolResultText(done.envelope), isError: done.envelope?.ok === false};
              emit(panel, {type: 'tool', tool: tool.name, ok: done.envelope?.ok !== false, result: JSON.stringify(done.envelope).slice(0, 20000)});
              report('chat-tool', {tool: tool.id, ok: done.envelope?.ok !== false});
            } else result = done.result;
          } else if (!READ_TOOLS.has(tool.id) && Buffer.byteLength(inputText) > MAX_APPROVAL_BYTES) {
            // Never a card with part of what would run: too large to review is not run.
            emit(panel, {type: 'too-large', tool: tool.name, bytes: Buffer.byteLength(inputText)});
            result = {text: `Not run: the input is larger than ${MAX_APPROVAL_BYTES / 1024} KiB and cannot be reviewed by the person. Send a smaller one.`, isError: true};
          } else if (!READ_TOOLS.has(tool.id) && !await ask(tool, {input: call.input, inputText, kind: tool.id === 'fastsim.model.read' ? tool.id : 'run'})) {
            result = {text: 'The person did not approve this run.', isError: true};
          } else {
            emit(panel, {type: 'running', tool: tool.name});
            const envelope = tool.id === 'eevl.apps' ? installedApps()
              : tool.id === 'fastsim.model.read' ? await page('(({revision, ...read}) => read)(window.eevlFastSim.getModelText())')
                : await runTool(tool.id, call.input, controller.signal);
            result = {text: toolResultText(envelope), isError: envelope?.ok === false};
            emit(panel, {type: 'tool', tool: tool.name, ok: envelope?.ok !== false, result: JSON.stringify(envelope).slice(0, 20000)});
            report('chat-tool', {tool: tool.id, ok: envelope?.ok !== false});
          }
        }
        panel.conversation.push({role: 'tool', id: call.id, name: call.name, ...result});
      }
    }
    emit(panel, {type: 'done'});
    return true;
  } catch (error) {
    const message = controller.signal.aborted ? String(controller.signal.reason?.message ?? 'cancelled') : String(error?.message ?? error);
    report('chat-error', {message: message.slice(0, 200)});
    emit(panel, {type: 'error', message});
    // A conversation cut in the middle of tool calls is closed so the next message is a valid request.
    const at = panel.conversation.findLastIndex(m => m.role === 'assistant');
    const answered = new Set(panel.conversation.slice(at + 1).filter(m => m.role === 'tool').map(m => m.id));
    if (at >= 0 && panel.conversation.slice(at + 1).every(m => m.role === 'tool')) {
      for (const call of panel.conversation[at].calls ?? []) if (!answered.has(call.id)) panel.conversation.push({role: 'tool', id: call.id, name: call.name, text: 'Stopped.', isError: true});
    }
    if (panel.conversation.at(-1)?.role === 'user') panel.conversation.pop();
    return false;
  } finally {
    panel.controller = null;
  }
});

// The Launcher's switches for AI agents: the person's choice, in their profile (no page writes it).
ipcMain.handle('eevl:mcp-get', event => {
  sender(event, {launcher: true});
  let text = null;
  try { text = readFileSync(mcpSettingsFile, 'utf8'); } catch {}
  const s = readSettings(text, policyNow());
  return {...s, config: clientConfig(process.execPath, installed ? {} : {prefix: [resolve(app.getAppPath())]})};
});
ipcMain.handle('eevl:mcp-set', async (event, value) => {
  sender(event, {launcher: true});
  if (policyNow().mcp === 'off') throw Error('turned off by the administrators');
  const next = {enabled: value?.enabled === true, run: value?.enabled === true && value?.run === true};
  await mkdir(profile, {recursive: true});
  const tmp = `${mcpSettingsFile}.${process.pid}.tmp`;
  await writeFile(tmp, writeSettings(next));
  await rename(tmp, mcpSettingsFile);
  report('mcp-settings', next);
  return readSettings(writeSettings(next), policy ?? {});
});

let ready = false;
const queuedStarts = [];
const handleStart = files => { files.length ? openFiles(files) : openLauncher(); };
if (!mcpMode && !app.requestSingleInstanceLock()) app.quit();
else {
  if (!mcpMode) {
    app.on('second-instance', (_event, argv, workingDirectory) => {
      const files = launchFiles(argv, workingDirectory);
      report('second-instance', {files: files.length, queued: !ready});
      if (ready) handleStart(files); else queuedStarts.push(files);
    });
    app.on('window-all-closed', () => app.quit());
    // The hidden tools window (AI chat) never keeps the runtime open once the person closed every window.
    app.on('browser-window-created', (_event, win) => win.on('closed', () => {
      if (BrowserWindow.getAllWindows().every(w => w.isDestroyed() || kinds.get(w.webContents) === 'mcp')) app.quit();
    }));
  }
  app.whenReady().then(async () => {
    try {
      // The checks hold the start a little to deliver a second start while this runtime is still opening (check-d4.mjs).
      const hold = reportFile ? Math.min(Number(process.env.EEVL_DESKTOP_TEST_HOLD_MS) || 0, 10000) : 0;
      if (hold > 0) await new Promise(r => setTimeout(r, hold));
      const t0 = performance.now();
      // An installed runtime also checks the signatures at every start when the administrators installed the trust store
      // (a folder the users cannot write); otherwise the check is of integrity only (docs/EEVL-DESKTOP-D3.md).
      const system = systemPaths();
      const trustDirs = [system.trust];
      if (reportFile && process.env.EEVL_DESKTOP_TRUST) trustDirs.push(resolve(process.env.EEVL_DESKTOP_TRUST));   // checks only
      trust = storeDir ? await loadTrust(trustDirs) : null;
      // The checks give their own policy file and a server of this machine (desktop/scripts/check-d6.mjs).
      policyFile = reportFile && process.env.EEVL_DESKTOP_POLICY ? resolve(process.env.EEVL_DESKTOP_POLICY) : system.policy;
      try { policy = readPolicy(await readFile(policyFile, 'utf8').catch(() => null)); }
      catch (error) { policy = {...readPolicy(null), updates: 'off', mcp: 'off'}; report('policy-error', {message: error.message}); }
      policy.fileUrl = policy.url;   // what the file says, compared again before an update is installed
      if (reportFile && process.env.EEVL_DESKTOP_TEST_UPDATE_URL) { policy.url = baseUrl(process.env.EEVL_DESKTOP_TEST_UPDATE_URL, {allowLocal: true}); allowLocalUpdates = true; }
      // The versions this runtime reads stay on disk while it runs, even if an update installs newer ones (prune spares
      // them): one snapshot of the active set is leased and that same snapshot is opened, coordinated with a prune or a
      // removal running meanwhile (openForRuntime in store.mjs).
      let giveBack = null, leased = false;
      if (storeDir) ({opened: pkg, giveBack, leased} = await openForRuntime(storeDir, {trust: trust?.size ? trust : null}));
      else pkg = await openPackage(packageDir);
      catalog = (await readJson('data/simulators.json')) ?? [];
      site = siteScope((await readJson('data/citation.json'))?.platform?.siteUrl);
      // The checks point the online windows at a server of this machine (redirects, desktop/scripts/check-d2.mjs).
      if (reportFile && process.env.EEVL_DESKTOP_TEST_SITE) site = testSiteScope(process.env.EEVL_DESKTOP_TEST_SITE) ?? site;
      if (storeDir) {
        if (!leased) report('lease-failed', {store: storeDir});   // read-only: prune and uninstall only with EEVL closed (docs/EEVL-DESKTOP-D6.md)
        app.on('will-quit', () => { giveBack(); });
      }
      report('package', {...pkg.info, source: storeDir ? 'store' : 'package', installed, verifyMs: Math.round(performance.now() - t0), chromiumSandbox: !app.commandLine.hasSwitch('no-sandbox'), site});
    } catch (error) {
      report('package-error', {message: error.message});
      if (mcpMode) process.stderr.write(`eevl-desktop: the installed application could not be opened: ${error.message}\n`);
      else if (!process.env.EEVL_DESKTOP_HIDDEN) dialog.showErrorBox('EEVL', `The installed application could not be opened.\n\n${error.message}`);
      app.exit(3);
      return;
    }
    setupSessions();
    if (mcpMode) { await startMcp(); return; }
    const direct = directApp && pkg.apps.find(a => a.id === directApp);
    if (directApp && !direct) report('refused', {what: 'open-app', id: directApp});
    const files = launchFiles(process.argv.slice(1), process.cwd());
    if (files.length) openFiles(files);
    else direct ? openLocal(direct.entry) : openLauncher();
    ready = true;
    for (const queued of queuedStarts.splice(0)) handleStart(queued);
    // A screen removed during a class (projector unplugged): windows left outside every screen come back to the main one.
    screen.on('display-removed', () => {
      const displays = screen.getAllDisplays(), primary = screen.getPrimaryDisplay();
      for (const win of BrowserWindow.getAllWindows()) {
        const bounds = rescueBounds(win.getBounds(), displays, primary);
        if (!bounds) continue;
        if (win.isFullScreen()) win.setFullScreen(false);
        win.setBounds(bounds);
        report('rescued-window', {url: win.webContents.getURL()});
      }
    });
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
