// Shared by the checks of EEVL Desktop (desktop/scripts/check-*.mjs): start the real Electron runtime with a fresh profile,
// talk to it over the DevTools protocol on a pipe (no socket, so the checks also run inside `unshare -n`), read the
// runtime's report (EEVL_DESKTOP_REPORT) and check whether the machine can reach the internet.
import {spawn} from 'node:child_process';
import {readFile} from 'node:fs/promises';
import {connect} from 'node:net';
import {resolve} from 'node:path';
import {fileURLToPath} from 'node:url';

export const desktop = resolve(fileURLToPath(new URL('../../', import.meta.url)));
export const repo = resolve(desktop, '..');
export const defaultPackage = resolve(repo, 'artifacts/desktop/packages/local');
export const electronBin = process.env.ELECTRON_BIN || resolve(desktop, 'node_modules/electron/dist', process.platform === 'win32' ? 'electron.exe' : 'electron');
export const sleep = ms => new Promise(r => setTimeout(r, ms));

export function networkReachable() {
  return new Promise(done => {
    const socket = connect({host: '1.1.1.1', port: 443, timeout: 3000});
    socket.once('connect', () => { socket.destroy(); done(true); });
    socket.once('error', () => done(false));
    socket.once('timeout', () => { socket.destroy(); done(false); });
  });
}

// `bin`: another runtime (an installed one, D3); `appDir: null` runs it as a packaged application (resources/app).
// `pkg: null` leaves the package to the runtime (the store next to an installed runtime). `files`: paths to open, after the application.
// `env`: more variables for the runtime (EEVL_DESKTOP_TEST_SITE in the redirect check). `cwd`: folder the runtime starts in.
// `unload`: the answer to the question about unsaved changes ('leave' by default, so navigating in a check never hangs).
export function launch({pkg = defaultPackage, profile, reportFile, extra = [], bin = electronBin, appDir = desktop, files = [], env: more = {}, cwd, unload = 'leave'}) {
  const env = {...process.env, NODE_OPTIONS: '', EEVL_DESKTOP_REPORT: reportFile, EEVL_DESKTOP_HIDDEN: '1', EEVL_DESKTOP_NO_EXTERNAL: '1', EEVL_DESKTOP_UNLOAD: unload, ...more};
  for (const k of ['HTTP_PROXY', 'HTTPS_PROXY', 'http_proxy', 'https_proxy', 'ALL_PROXY', 'NO_PROXY', 'no_proxy']) delete env[k];
  const child = spawn(bin, [`--user-data-dir=${profile}`, ...(pkg ? [`--eevl-package=${pkg}`] : []), ...extra, '--remote-debugging-pipe', ...(appDir ? [appDir] : []), ...files],
    {stdio: ['ignore', 'pipe', 'pipe', 'pipe', 'pipe'], env, ...(cwd ? {cwd} : {})});
  let log = '';
  child.stdout.on('data', d => { log += d; });
  child.stderr.on('data', d => { log += d; });
  const exited = new Promise(done => child.once('exit', code => done(code)));
  return {child, exited, log: () => log, cdp: devtools(child)};
}

// A minimal DevTools client over the pipe (messages separated by NUL), with flat sessions for pages.
export function devtools(child) {
  const write = child.stdio[3], read = child.stdio[4];
  let id = 0, buffer = '';
  const pending = new Map(), listeners = new Set();
  read.setEncoding('utf8');
  read.on('data', chunk => {
    buffer += chunk;
    const parts = buffer.split('\0');
    buffer = parts.pop();
    for (const part of parts) {
      const message = JSON.parse(part);
      if (message.id && pending.has(message.id)) {
        const {ok, reject} = pending.get(message.id);
        pending.delete(message.id);
        message.error ? reject(Error(message.error.message)) : ok(message.result);
      } else for (const listener of listeners) listener(message);
    }
  });
  const send = (method, params = {}, sessionId) => new Promise((ok, reject) => {
    const requestId = ++id;
    pending.set(requestId, {ok, reject});
    write.write(JSON.stringify({id: requestId, method, params, ...(sessionId ? {sessionId} : {})}) + '\0');
  });
  return {send, on: listener => listeners.add(listener)};
}

/** Wait for a page target whose address passes `match`, attach to it and return helpers bound to its session. */
export async function attachPage(app, match, label = 'page', ms = 20000) {
  let target;
  const end = Date.now() + ms;
  while (!target && Date.now() < end) {
    if (app.child.exitCode !== null) throw Error(`runtime exited (${app.child.exitCode})\n${app.log()}`);
    target = (await app.cdp.send('Target.getTargets').catch(() => ({targetInfos: []}))).targetInfos.find(t => t.type === 'page' && match(t.url));
    if (!target) await sleep(100);
  }
  if (!target) throw Error(`${label}: no window`);
  const {sessionId} = await app.cdp.send('Target.attachToTarget', {targetId: target.targetId, flatten: true});
  const errors = [];
  app.cdp.on(message => {
    if (message.sessionId !== sessionId) return;
    if (message.method === 'Runtime.exceptionThrown') errors.push(message.params.exceptionDetails.exception?.description || message.params.exceptionDetails.text);
    if (message.method === 'Runtime.consoleAPICalled' && message.params.type === 'error') errors.push(message.params.args.map(a => a.value || a.description || '').join(' '));
  });
  const send = (method, params) => app.cdp.send(method, params, sessionId);
  const ev = async expression => {
    const r = await send('Runtime.evaluate', {expression, returnByValue: true, awaitPromise: true, userGesture: true});
    if (r.exceptionDetails) throw Error(r.exceptionDetails.exception?.description || r.exceptionDetails.text);
    return r.result.value;
  };
  const wait = async (expression, what, limit = 30000) => {
    const stop = Date.now() + limit;
    while (Date.now() < stop) { try { if (await ev(expression)) return; } catch {} await sleep(50); }
    throw Error(`${what}: timed out${errors.length ? `\n${errors.join('\n')}` : ''}`);
  };
  await send('Runtime.enable');
  await send('Page.enable');
  return {target, sessionId, send, ev, wait, errors, navigate: url => send('Page.navigate', {url}), close: () => app.cdp.send('Target.closeTarget', {targetId: target.targetId})};
}

export async function readReport(file) {
  const text = await readFile(file, 'utf8').catch(() => '');
  return text.split('\n').filter(Boolean).map(line => JSON.parse(line));
}
