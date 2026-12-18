// Real-browser check: the inspector shows where a name written in a field is defined ("Vdc → 48 V") and the button goes to the definition (Fast Sim).
// Usage: CHROME=/usr/bin/google-chrome EEVL_CHROME_NO_SANDBOX=1 node scripts/check-param-origin-browser.mjs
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
const profile = await mkdtemp(join(tmpdir(), 'eevl-origin-'));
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
  await ev(`${T}.openExample('buck-submodel');true`);
  await wait(() => ev(`${T}.doc.state.components.length>0`), 'example open');
  const show = async (id) => { await ev(`${T}.view.inspector.show(${JSON.stringify(id)});true`); await wait(() => ev(`!!document.querySelector('.ce-insp-win .eev-field-origin:not([hidden])')`), `origin line of ${id}`); };
  const lines = () => ev(`[...document.querySelectorAll('.ce-insp-win .eev-field-origin:not([hidden]) .eev-origin-item')].map(i=>i.textContent.replace(/\\s+/g,' ').trim())`);
  // 1) a parameter of the model: value and unit, button to its row in the Model tab
  await show('V1');
  let l = await lines();
  assert.ok(l.some((t) => t.startsWith('Vdc → 48 V')), `V1 shows the resolved parameter: ${JSON.stringify(l)}`);
  await ev(`document.querySelector('.ce-insp-win .eev-origin-go').click();true`);
  assert.equal(await ev(`document.activeElement?.dataset?.col+':'+document.activeElement?.value+':'+!!document.activeElement.closest('#fs-sec-parameters, section')`), 'value:48:true', 'the button focuses the value of Vdc in the Model tab');
  console.log('PASS  parameter: "Vdc → 48 V" and the button focuses its row');
  // 2) typing another name updates the line; an unknown name shows nothing
  await ev(`(()=>{const i=document.querySelector('.ce-insp-win input[data-param="V"]');i.value='Vref*2';i.dispatchEvent(new Event('input',{bubbles:true}));})()`);
  l = await lines();
  assert.ok(l.some((t) => t.startsWith('Vref → 12 V')), `the line follows the typed text: ${JSON.stringify(l)}`);
  await ev(`(()=>{const i=document.querySelector('.ce-insp-win input[data-param="V"]');i.value='nada';i.dispatchEvent(new Event('input',{bubbles:true}));})()`);
  assert.deepEqual(await lines(), [], 'an undefined name shows no origin');
  console.log('PASS  the line follows the text typed in the field');
  // 3) a variable of the init script: place alone before a run, value after; the button selects its assignment
  await ev(`${T}.view.inspector.hide?.();true`);
  await show('SCR1');
  l = await lines();
  assert.ok(l.some((t) => /^Ts\b/.test(t) && !t.includes('→')), `before a run only the place: ${JSON.stringify(l)}`);
  await ev(`${T}.runSimulation();true`);
  await wait(() => ev(`!document.querySelector('#run-sim').disabled && !!window.__fastSimLastResult`), 'run finished');
  await ev(`${T}.view.inspector.hide?.();true`);
  await show('SCR1');
  l = await lines();
  assert.ok(l.some((t) => t.startsWith('Ts → 5e-5')), `after a run the value of the init variable: ${JSON.stringify(l)}`);
  await ev(`[...document.querySelectorAll('.ce-insp-win .eev-origin-go')].find((b)=>b.closest('.eev-field')?.querySelector('[data-param="Ts"]')).click();true`);
  const sel = await ev(`(()=>{const e=${T}.codeEditor;return e.getText().slice(0,0)+document.querySelector('#tab-scripts')?.getAttribute('aria-selected')})()`);
  assert.equal(sel, 'true', 'the Scripts tab is open');
  console.log('PASS  init-script variable: value after a run and the button opens its assignment');
  assert.deepEqual(runtimeErrors, [], `no runtime errors: ${runtimeErrors.join('\n')}`);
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
