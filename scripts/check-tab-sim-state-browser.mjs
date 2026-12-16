// Real-browser regression: Fast Sim keeps results, Workspace and figures per project tab (switching tabs, opening an example, closing, editing).
// Usage: CHROME=/usr/bin/google-chrome EEVL_CHROME_NO_SANDBOX=1 node scripts/check-tab-sim-state-browser.mjs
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
  const T = 'window.__fastSimTest';
  await cdp('Page.navigate', {url: `http://127.0.0.1:${port}/experiments/fast-sim/index.html?test=1`});
  await wait(() => ev(`!!${T} && document.documentElement.dataset.ready==='1'`), 'fastsim ready');
  const state = () => ev(`(()=>{const s=${T}.figures.snapshot();return {figs:s.figures.map(f=>f.id),rows:document.querySelectorAll('#ws-body tr').length,tabs:${T}.projectTabs.list().map(t=>t.name+(t.active?'*':'')),stats:!document.querySelector('#run-stats').hidden,stale:/before the edit/.test(JSON.stringify(s.figures.map(f=>f.spec.sgtitle||'')))};})()`);
  const runAndWait = async () => {
    await ev(`${T}.runSimulation();true`);
    try { await wait(() => ev(`!document.querySelector('#run-sim').disabled && !!window.__fastSimLastResult`), 'run finished'); }
    catch (e) { throw Error(e.message + '\n' + await ev(`'status='+document.querySelector('#run-status').textContent+' warn='+[...document.querySelectorAll('.ce-console-body li, .ce-con-line, [data-kind]')].map(x=>x.textContent).join(' / ').slice(0,500)`)); }
  };
  await ev(`${T}.openExample('rl-pi');true`);
  await wait(() => ev(`${T}.doc.state.components.length>0`), 'example A open');   // the example loads asynchronously (fetch)
  await runAndWait();
  const a1 = await state();
  assert.ok(a1.figs.length >= 1 && a1.rows >= 1, `tab A has figures and workspace rows: ${JSON.stringify(a1)}`);
  // opening another example opens a new tab; tab A keeps its simulation
  await ev(`${T}.openExample('anti-windup');true`);
  await wait(() => ev(`${T}.projectTabs.list().length===2 && ${T}.doc.state.components.length>0`), 'example B open');
  const b0 = await state();
  assert.deepEqual([b0.figs.length, b0.rows], [0, 0], `new tab starts without the previous results: ${JSON.stringify(b0)}`);
  await runAndWait();
  const b1 = await state();
  assert.ok(b1.figs.length >= 1 && b1.rows >= 1, 'tab B has its own results');
  // switching back restores A exactly; B is kept too
  const ids = await ev(`${T}.projectTabs.list().map(t=>t.id)`);
  await ev(`${T}.projectTabs.switchTo(${ids[0]});true`);
  const a2 = await state();
  assert.deepEqual([a2.figs, a2.rows, a2.stats], [a1.figs, a1.rows, a1.stats], 'tab A simulation restored after switching back');
  await ev(`${T}.projectTabs.switchTo(${ids[1]});true`);
  const b2 = await state();
  assert.deepEqual([b2.figs, b2.rows], [b1.figs, b1.rows], 'tab B simulation restored');
  console.log('PASS  results, workspace and figures follow the tab (switch and open example)');
  // editing marks only the active tab's results as older than the edit (they are kept)
  await ev(`${T}.projectTabs.switchTo(${ids[0]});true`);
  await ev(`${T}.invalidateSimulationResults();true`);
  const a3 = await state();
  assert.deepEqual([a3.figs, a3.rows, a3.stale], [a1.figs, a1.rows, true], 'an edit keeps the results of the active tab, marked as older than the edit');
  await ev(`${T}.projectTabs.switchTo(${ids[1]});true`);
  const b3 = await state();
  assert.deepEqual([b3.figs, b3.rows, b3.stale], [b1.figs, b1.rows, false], 'editing tab A does not touch tab B');
  // closing a tab drops its state; the neighbour keeps its own
  await ev(`${T}.projectTabs.close(${ids[1]});true`);
  await wait(() => ev(`${T}.projectTabs.list().length===1`), 'tab closed');
  const a4 = await state();
  assert.equal(a4.tabs.length, 1);
  await ev(`${T}.projectTabs.switchTo(${ids[0]});true`);
  assert.equal((await state()).stale, true, 'the stale mark survives a tab switch');
  await ev(`${T}.projectTabs.switchTo(${ids[1]});true`);
  console.log('PASS  editing and closing a tab leave the other tab results alone');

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
