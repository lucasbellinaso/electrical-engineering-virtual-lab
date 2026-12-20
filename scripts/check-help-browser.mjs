// Real-browser check of the component help (FastSim): the help page resolves the inspector's request to the page and the variation, and the
// inspector's Help button opens it (new tab on the desktop, side panel on the phone) without losing what was typed in the form.
// Usage: CHROME=/usr/bin/google-chrome EEVL_CHROME_NO_SANDBOX=1 node scripts/check-help-browser.mjs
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
const profile = await mkdtemp(join(tmpdir(), 'eevl-help-'));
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
  await cdp('Page.addScriptToEvaluateOnNewDocument', {source: "try{localStorage.setItem('eevl-language','pt-BR');localStorage.setItem('eevl-theme','light');localStorage.removeItem('eevl:canvas-artwork-styles')}catch{}"});
  const T = 'window.__fastSimTest';
  const goto = async (url) => { await cdp('Page.navigate', {url: `http://127.0.0.1:${port}${url}`}); };
  const settle = () => wait(() => ev(`document.querySelectorAll('.h-comp').length>0`), 'help page built');
  // 1) the help page itself: every component, table with the descriptor's unit and default, request -> page + variation
  await goto('/experiments/fast-sim/help.html');
  await settle();
  const articles = await ev(`document.querySelectorAll('.h-comp').length`);   // one article per documented component (the catalog grows)
  assert.ok(articles >= 12, `one article per component: ${articles}`);
  assert.equal(await ev(`(()=>{const r=[...document.querySelectorAll('#c-resistor tbody tr')].find(t=>t.querySelector('.h-pcode')?.textContent==='R');return r?[...r.children].map(c=>c.textContent.replace(/\s+/g,' ').trim().slice(0,12)).slice(1,3).join('|'):'none'})()`), 'Ω|1', 'R: unit and default come from the descriptor');
  console.log('PASS  help page: components; unit and default read from the descriptor');
  const hit = async (hash) => { await goto('/experiments/fast-sim/help.html' + hash); await settle(); await sleep(150); return ev(`[location.hash, [...document.querySelectorAll('#c-' + CSS.escape(location.hash.slice(3).split('/')[0]) + ' details.h-var[open]')].map(d=>d.id).join(',')].join(' ; ')`); };
  assert.equal(await hit('#t=nl_resistor'), '#c-resistor/nonlinear ; c-resistor/nonlinear', 'nl_resistor -> nonlinear');
  assert.equal(await hit('#t=resistor'), '#c-resistor/linear ; c-resistor/linear', 'resistor -> linear');
  assert.equal(await hit('#t=diode&level=basic'), '#c-diode/basic ; c-diode/basic', 'diode level 2');
  assert.equal(await hit('#t=diode_curve'), '#c-diode/curve ; c-diode/curve', 'diode level 3');
  assert.equal(await hit('#t=vsine3p'), '#c-vsine/3 ; c-vsine/3', 'three-phase sine source');
  assert.equal(await hit('#t=transformer&level=coupled'), '#c-transformer/coupled ; c-transformer/coupled', 'transformer level');
  assert.equal(await hit('#t=ground'), '#c-ground ; ', 'component without variations: its page');
  console.log('PASS  requests of the inspector resolve to the page and open only the selected variation');
  await goto('/experiments/fast-sim/help.html#t=nao_existe');
  await settle(); await sleep(150);
  assert.match(await ev(`document.getElementById('h-notice').textContent`), /nao_existe/, 'unknown type: notice');
  assert.equal(await ev(`document.querySelectorAll('.h-comp').length`), articles, 'unknown type: the index stays');
  console.log('PASS  type without a page: notice and the index (never an error)');
  await goto('/experiments/fast-sim/help.html?embed=1#c-diode');
  await settle();
  assert.equal(await ev(`document.body.classList.contains('h-embed') && getComputedStyle(document.querySelector('.h-brand')).display==='none'`), true, 'embed hides the brand');
  console.log('PASS  embedded mode (side panel) shows only the menu');

  // 2) the inspector button on the desktop: new tab on the component's variation; the form keeps what was typed
  await goto('/experiments/fast-sim/index.html?test=1');
  await wait(() => ev(`!!${T} && document.documentElement.dataset.ready==='1'`), 'fastsim ready');
  await ev(`${T}.openExample('buck-submodel');true`);
  await wait(() => ev(`${T}.doc.state.components.length>0`), 'example open');
  const rid = await ev(`${T}.doc.state.components.find(c=>c.type==='vdc')?.id ?? ''`);
  assert.ok(rid, 'the example has a DC source');
  await ev(`${T}.view.inspector.show(${JSON.stringify(rid)});true`);
  await wait(() => ev(`!!document.querySelector('.ce-insp-win .eev-help')`), 'help button');
  assert.equal(await ev(`document.querySelectorAll('.ce-insp-win .eev-help').length`), 1, 'one Help button');
  assert.equal(await ev(`document.querySelectorAll('.ce-insp-win [data-help-field], .ce-insp-win .eev-field-help').length`), 0, 'no per-field "?"');
  assert.equal(await ev(`[...document.querySelectorAll('.ce-insp-win .eev-actions .eev-btn')].map(b=>b.dataset.action).join(',')`), 'help,ok,apply,close', 'beside OK, Apply and Close');
  await ev(`(()=>{window.__opened=[];const c=HTMLAnchorElement.prototype.click;HTMLAnchorElement.prototype.click=function(){window.__opened.push([this.getAttribute('href'),this.target,this.rel]);};const i=document.querySelector('.ce-insp-win input[data-param="V"]');i.value='123';i.dispatchEvent(new Event('input',{bubbles:true}));document.querySelector('.ce-insp-win .eev-help').click();})()`);
  assert.deepEqual(await ev(`window.__opened`), [['help.html#t=vdc', '_blank', 'noopener']], 'desktop: one new tab with the request');
  assert.equal(await ev(`document.querySelector('.ce-insp-win input[data-param="V"]').value`), '123', 'the typed value is still in the form');
  assert.equal(await ev(`document.querySelectorAll('.eev-help-panel').length`), 0, 'desktop: no side panel');
  console.log('PASS  desktop: Help opens a new tab on the component and keeps the form as typed');

  // 3) the phone: side panel with the same page in a frame; the typed value survives; Escape closes and focus returns
  await cdp('Emulation.setDeviceMetricsOverride', {width: 390, height: 800, deviceScaleFactor: 2, mobile: true});
  await sleep(300);
  await ev(`${T}.view.inspector.show(${JSON.stringify(rid)});true`);
  await wait(() => ev(`!!document.querySelector('.ce-insp-win .eev-help')`), 'help button (phone)');
  await ev(`(()=>{const i=document.querySelector('.ce-insp-win input[data-param="V"]');i.value='456';i.dispatchEvent(new Event('input',{bubbles:true}));document.querySelector('.ce-insp-win .eev-help').click();})()`);
  await wait(() => ev(`!!document.querySelector('.eev-help-panel iframe')`), 'side panel');
  assert.match(await ev(`document.querySelector('.eev-help-panel iframe').src`), /help\.html\?embed=1#t=vdc$/, 'phone: the frame loads the embedded page');
  await wait(() => ev(`document.querySelector('.eev-help-panel iframe').contentDocument?.querySelectorAll('.h-comp').length>=12 && document.querySelector('.eev-help-panel iframe').contentDocument.location.hash==='#c-vdc'`), 'frame resolved the request');
  assert.equal(await ev(`document.querySelector('.ce-insp-win input[data-param="V"]').value`), '456', 'phone: the typed value is still in the form');
  await ev(`document.querySelector('.eev-help-panel .eev-help-x').dispatchEvent(new KeyboardEvent('keydown',{key:'Escape',bubbles:true}));true`);
  assert.equal(await ev(`document.querySelectorAll('.eev-help-panel').length`), 0, 'Escape closes the panel');
  assert.equal(await ev(`document.activeElement?.classList.contains('eev-help')`), true, 'focus returns to the Help button');
  assert.equal(await ev(`document.querySelector('.ce-insp-win input[data-param="V"]').value`), '456', 'the form is untouched after closing');
  console.log('PASS  phone: side panel on the component; the form keeps what was typed; Escape returns to it');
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
