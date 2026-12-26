// Development only: a headless Chrome page driven over the DevTools protocol, served from this repository, for the real-browser checks.
// Usage: const b = await launchPage({shots}); await b.goto('/path'); await b.ev('expression'); ...; await b.close();
// CHROME=<path> picks the browser; EEVL_CHROME_NO_SANDBOX=1 adds --no-sandbox (containers).
import {spawn} from 'node:child_process';
import {mkdtemp, readFile, realpath, rm, mkdir, writeFile} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join, resolve, relative, isAbsolute, extname} from 'node:path';
import {fileURLToPath} from 'node:url';
import http from 'node:http';

const root = await realpath(fileURLToPath(new URL('../../', import.meta.url)));
const mime = {'.html': 'text/html', '.js': 'text/javascript', '.mjs': 'text/javascript', '.json': 'application/json', '.css': 'text/css', '.svg': 'image/svg+xml',
  '.evlm': 'text/plain', '.woff2': 'font/woff2', '.woff': 'font/woff', '.ttf': 'font/ttf', '.wasm': 'application/wasm', '.png': 'image/png'};
export const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

/** `args` adds switches of the browser, for example to give it WebGL through SwiftShader. */
export async function launchPage({shots = null, args: extra = []} = {}) {
  const server = http.createServer(async (req, res) => {
    try {
      const pathname = decodeURIComponent(new URL(req.url, 'http://x').pathname);
      const file = await realpath(resolve(root, '.' + (pathname.endsWith('/') ? pathname + 'index.html' : pathname)));
      const rel = relative(root, file);
      if (rel.startsWith('..') || isAbsolute(rel)) throw Error('outside workspace');
      res.writeHead(200, {'content-type': (mime[extname(file)] || 'application/octet-stream') + '; charset=utf-8', 'cache-control': 'no-store'}).end(await readFile(file));
    } catch { res.writeHead(404).end(); }
  });
  const listen = (s) => new Promise((r) => s.listen(0, '127.0.0.1', () => r(s.address().port)));
  const port = await listen(server);
  const probe = http.createServer();
  const debugPort = await listen(probe);
  await new Promise((r) => probe.close(r));
  const profile = await mkdtemp(join(tmpdir(), 'eevl-page-'));
  const args = ['--headless=new', '--disable-gpu', '--no-first-run', '--disable-extensions', ...extra, `--remote-debugging-port=${debugPort}`, `--user-data-dir=${profile}`, 'about:blank'];
  if (process.env.EEVL_CHROME_NO_SANDBOX === '1') args.unshift('--no-sandbox');
  const chrome = spawn(process.env.CHROME || (process.platform === 'win32' ? 'msedge' : '/usr/bin/google-chrome'), args, {stdio: 'ignore'});
  let chromeError;
  chrome.once('error', (e) => { chromeError = e; });
  const chromeClosed = new Promise((r) => chrome.once('close', r));
  const runtimeErrors = [], warnings = [];
  const get = async (p) => (await fetch(`http://127.0.0.1:${debugPort}${p}`)).json();
  const wait = async (fn, label, ms = 15000) => {
    const end = Date.now() + ms;
    while (Date.now() < end) {
      if (chromeError) throw Error(`Could not start browser: ${chromeError.message}`);
      try { const v = await fn(); if (v) return v; } catch { /* retry */ }
      await sleep(50);
    }
    throw Error(`${label}: timed out${runtimeErrors.length ? `\n${runtimeErrors.join('\n')}` : ''}${warnings.length ? `\nwarnings:\n${warnings.slice(-5).join('\n')}` : ''}`);
  };
  const page = await wait(() => get('/json/list').then((p) => p.find((x) => x.type === 'page')), 'Chrome page');
  const ws = new WebSocket(page.webSocketDebuggerUrl);
  await new Promise((resolve, reject) => { ws.onopen = resolve; ws.onerror = reject; });
  let id = 0;
  let held = null;
  const pending = new Map();
  ws.onmessage = (event) => {
    const m = JSON.parse(event.data);
    if (m.method === 'Runtime.exceptionThrown') runtimeErrors.push(m.params.exceptionDetails.exception?.description || m.params.exceptionDetails.text);
    if (m.method === 'Runtime.consoleAPICalled' && m.params.type === 'error') runtimeErrors.push(m.params.args.map((a) => a.value || a.description || '').join(' '));
    if (m.method === 'Runtime.consoleAPICalled' && m.params.type === 'warning') warnings.push(m.params.args.map((a) => a.value || a.description || '').join(' '));
    if (m.method === 'Fetch.requestPaused') held?.push(m.params.requestId);
    if (m.method === 'Log.entryAdded' && m.params.entry.level === 'error') runtimeErrors.push(`${m.params.entry.text} ${m.params.entry.url ?? ''}`);
    if (!m.id) return;
    const r = pending.get(m.id); pending.delete(m.id);
    m.error ? r.reject(Error(m.error.message)) : r.resolve(m.result);
  };
  const cdp = (method, params = {}, sessionId) => new Promise((resolve, reject) => { const i = ++id; pending.set(i, {resolve, reject}); ws.send(JSON.stringify({id: i, method, params, sessionId})); });
  const ev = async (expression, {sessionId, contextId} = {}) => {
    const r = await cdp('Runtime.evaluate', {expression, contextId, returnByValue: true, awaitPromise: true, userGesture: true}, sessionId);
    if (r.exceptionDetails) throw Error(r.exceptionDetails.exception?.description || r.exceptionDetails.text);
    return r.result.value;
  };
  await cdp('Page.enable'); await cdp('Runtime.enable'); await cdp('Log.enable');
  /**
   * The frame of the page that has a sandbox and no origin: `ev` for its document, and `cdp`. Its errors, also the ones from before, go to
   * runtimeErrors. Some browsers keep it in a process of its own, as another target, and others in the one of the page.
   */
  const frame = async () => {
    const apart = async () => (await cdp('Target.getTargets')).targetInfos.find((x) => x.type === 'iframe');
    const beside = async () => (await cdp('Page.getFrameTree')).frameTree.childFrames?.[0]?.frame;
    const found = await wait(async () => await apart() ?? await beside(), 'Frame');
    if (found.targetId) {
      const {sessionId} = await cdp('Target.attachToTarget', {targetId: found.targetId, flatten: true});
      for (const domain of ['Page', 'Runtime', 'Log']) await cdp(`${domain}.enable`, {}, sessionId);
      return {ev: (expression) => ev(expression, {sessionId}), cdp: (method, params) => cdp(method, params, sessionId)};
    }
    const {executionContextId} = await cdp('Page.createIsolatedWorld', {frameId: found.id, worldName: 'eevl-check'});
    return {ev: (expression) => ev(expression, {contextId: executionContextId}), cdp};
  };
  return {
    port, cdp, ev, frame, wait, sleep, runtimeErrors, warnings,
    /** Ids of the requests that Fetch.enable holds go to this list. Fetch.continueRequest frees one, and Fetch.disable all of them. */
    hold: (list) => { held = list; },
    size: (width, height, mobile = false) => cdp('Emulation.setDeviceMetricsOverride', {width, height, deviceScaleFactor: 1, mobile}),
    navigate: (url) => cdp('Page.navigate', {url: `http://127.0.0.1:${port}${url}`}),
    shot: async (name) => { if (!shots) return; await mkdir(shots, {recursive: true}); await writeFile(join(shots, `${name}.png`), Buffer.from((await cdp('Page.captureScreenshot', {format: 'png'})).data, 'base64')); },
    async close() {
      try { ws.close(); } catch { /* ignore */ }
      chrome.kill();
      await Promise.race([chromeClosed, sleep(3000)]);
      server.close();
      await rm(profile, {recursive: true, force: true}).catch(() => {});
    },
  };
}
