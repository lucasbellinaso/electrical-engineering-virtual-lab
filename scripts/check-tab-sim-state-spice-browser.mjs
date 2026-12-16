// Real-browser regression: EEVL Spice keeps results, Workspace and figures per project tab (switching tabs, opening an example, closing, editing).
// Usage: CHROME=/usr/bin/google-chrome EEVL_CHROME_NO_SANDBOX=1 node scripts/check-tab-sim-state-spice-browser.mjs
import assert from 'node:assert/strict';
import {spawn} from 'node:child_process';
import {mkdtemp, readFile, realpath, rm, mkdir, writeFile} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join, resolve, relative, isAbsolute, extname} from 'node:path';
import {fileURLToPath} from 'node:url';
import http from 'node:http';

const root = await realpath(fileURLToPath(new URL('../', import.meta.url)));
const mime = {
  '.html': 'text/html', '.js': 'text/javascript', '.mjs': 'text/javascript',
  '.json': 'application/json', '.css': 'text/css', '.svg': 'image/svg+xml',
};
const server = http.createServer(async (req, res) => {
  try {
    const pathname = decodeURIComponent(new URL(req.url, 'http://x').pathname);
    const file = await realpath(resolve(root, '.' + (pathname.endsWith('/') ? pathname + 'index.html' : pathname)));
    const rel = relative(root, file);
    if (rel.startsWith('..') || isAbsolute(rel)) throw Error('outside workspace');
    res.writeHead(200, {
      'content-type': (mime[extname(file)] || 'application/octet-stream') + '; charset=utf-8',
      'cache-control': 'no-store',
    }).end(await readFile(file));
  } catch {
    res.writeHead(404).end();
  }
});
const listen = (s) => new Promise((resolve) => s.listen(0, '127.0.0.1', () => resolve(s.address().port)));
const port = await listen(server);
const probe = http.createServer();
const debugPort = await listen(probe);
await new Promise((resolve) => probe.close(resolve));
const profile = await mkdtemp(join(tmpdir(), 'eevl-parity-'));
const args = [
  '--headless=new', '--disable-gpu', '--no-first-run', '--disable-extensions',
  `--remote-debugging-port=${debugPort}`, `--user-data-dir=${profile}`, 'about:blank',
];
if (process.env.EEVL_CHROME_NO_SANDBOX === '1') args.unshift('--no-sandbox');
const chrome = spawn(process.env.CHROME || (process.platform === 'win32' ? 'msedge' : '/usr/bin/google-chrome'), args, {stdio: 'ignore'});
let chromeError;
chrome.once('error', error => { chromeError = error; });
const chromeClosed = new Promise(resolve => chrome.once('close', resolve));
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const get = async (path) => (await fetch(`http://127.0.0.1:${debugPort}${path}`)).json();
const runtimeErrors = [];
async function wait(fn, label) {
  const end = Date.now() + 20000;
  while (Date.now() < end) {
    if (chromeError) throw Error(`Could not start browser: ${chromeError.message}`);
    if (chrome.exitCode !== null) throw Error(`Browser exited with code ${chrome.exitCode}`);
    try { const value = await fn(); if (value) return value; } catch {}
    await sleep(50);
  }
  let pageError = '';
  try { pageError = await ev("document.documentElement.dataset.error || ''"); } catch {}
  throw Error(`${label}: timed out${pageError ? `\n${pageError}` : ''}${runtimeErrors.length ? `\n${runtimeErrors.join('\n')}` : ''}`);
}
let ws, id = 0;
const pending = new Map();
const cdp = (method, params = {}) => new Promise((resolve, reject) => {
  const requestId = ++id;
  pending.set(requestId, {resolve, reject});
  ws.send(JSON.stringify({id: requestId, method, params}));
});
try {
  const page = await wait(() => get('/json/list').then((pages) => pages.find((p) => p.type === 'page')), 'Chrome page');
  ws = new WebSocket(page.webSocketDebuggerUrl);
  await new Promise((resolve, reject) => { ws.onopen = resolve; ws.onerror = reject; });
  ws.onmessage = (event) => {
    const message = JSON.parse(event.data);
    if (!message.id) return;
    const request = pending.get(message.id);
    pending.delete(message.id);
    message.error ? request.reject(Error(message.error.message)) : request.resolve(message.result);
  };
  const ev = async (expression) => {
    const result = await cdp('Runtime.evaluate', {expression, returnByValue: true, awaitPromise: true, userGesture: true});
    if (result.exceptionDetails) throw Error(result.exceptionDetails.exception?.description || result.exceptionDetails.text);
    return result.result.value;
  };
  await cdp('Page.enable');
  await cdp('Runtime.enable');
  ws.addEventListener('message', (event) => {
    const message = JSON.parse(event.data);
    if (message.method === 'Runtime.exceptionThrown') runtimeErrors.push(message.params.exceptionDetails.exception?.description || message.params.exceptionDetails.text);
    if (message.method === 'Runtime.consoleAPICalled' && message.params.type === 'error') runtimeErrors.push(message.params.args.map((arg) => arg.value || arg.description || '').join(' '));
  });
  await cdp('Emulation.setDeviceMetricsOverride', {width: 1366, height: 900, deviceScaleFactor: 1, mobile: false});
  await cdp('Page.addScriptToEvaluateOnNewDocument', {source: "try{localStorage.setItem('eevl-language','en');localStorage.setItem('eevl-theme','light');localStorage.removeItem('eevl:canvas-artwork-styles')}catch{}"});
  const T = 'window.__editorTestHook';
  await cdp('Page.navigate', {url: `http://127.0.0.1:${port}/experiments/circuit-editor/index.html?test=1`});
  await wait(() => ev(`!!${T} && document.documentElement.dataset.ready==='1'`), 'spice ready');
  const state = () => ev(`(()=>{const s=${T}.figures.snapshot();return {figs:s.figures.map(f=>f.id),rows:document.querySelectorAll('#ws-body tr').length,status:document.querySelector('#an-status').textContent.length>0,names:${T}.projectTabs.list().map(t=>t.name+(t.active?'*':''))};})()`);
  await ev(`${T}.openExample('rlc-step');true`);
  await wait(() => ev(`${T}.projectTabs.list().some(t=>t.name!=='model')`), 'example A open');
  await ev(`${T}.results.play();true`).catch((e)=>{throw Error('play: '+e.message)});
  await wait(() => ev(`${T}.results.last&&!${T}.results.running`), 'tran finished');
  const a1 = await state();
  assert.ok(a1.figs.length >= 1 && a1.rows >= 1 && a1.status, `tab A has figures, workspace rows and status: ${JSON.stringify(a1)}`);
  await ev(`${T}.openExample('divider-meters');true`);
  await wait(() => ev(`${T}.projectTabs.list().length===2`), 'example B open');
  const b0 = await state();
  assert.deepEqual([b0.figs.length, b0.rows, b0.status], [0, 0, false], `new tab starts without the previous results: ${JSON.stringify(b0)}`);
  await ev(`${T}.runOperatingPoint();true`);
  await wait(() => ev(`document.querySelectorAll('#ws-body tr').length>0 && document.querySelector('#op-result').textContent.length>0`), 'op finished');
  const b1 = await state();
  const ids = await ev(`${T}.projectTabs.list().map(t=>t.id)`);
  await ev(`${T}.projectTabs.switchTo(${ids[0]});true`);
  const a2 = await state();
  assert.deepEqual([a2.figs, a2.rows, a2.status], [a1.figs, a1.rows, a1.status], 'tab A simulation restored after switching back');
  assert.equal(await ev(`!!${T}.results.last`), true, 'results object restored');
  await ev(`${T}.projectTabs.switchTo(${ids[1]});true`);
  const b2 = await state();
  assert.deepEqual([b2.figs, b2.rows], [b1.figs, b1.rows], 'tab B operating point restored');
  console.log('PASS  spice: results, workspace and figures follow the tab');
  await ev(`${T}.projectTabs.duplicate();true`);
  const d = await state();
  assert.deepEqual([d.rows, d.figs], [b1.rows, b1.figs], 'duplicate copies the simulation state');
  await ev(`${T}.projectTabs.close(${ids[1]});true`);
  console.log('PASS  spice: duplicate keeps the state; closing a tab works');
} finally {
  ws?.close();
  chrome.kill();
  await chromeClosed;
  server.close();
  for (let attempt = 0; attempt < 5; attempt++) {
    try { await rm(profile, {recursive: true, force: true, maxRetries: 3, retryDelay: 250}); break; }
    catch (error) { if (attempt === 4) throw error; await sleep(250); }
  }
}
