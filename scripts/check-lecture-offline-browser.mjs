// Real-browser check: the Lecture editor after the offline download. The server stops answering (sockets destroyed) and the
// editor opens from its folder address, loads the example lesson, draws an equation with the math fonts and presents the lesson.
// Usage: CHROME=/usr/bin/google-chrome EEVL_CHROME_NO_SANDBOX=1 node scripts/check-lecture-offline-browser.mjs
import assert from 'node:assert/strict';
import {spawn} from 'node:child_process';
import {mkdtemp, readFile, realpath, rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join, resolve, relative, isAbsolute, extname} from 'node:path';
import {fileURLToPath} from 'node:url';
import http from 'node:http';

const root = await realpath(fileURLToPath(new URL('../', import.meta.url)));
const mime = {'.html': 'text/html', '.js': 'text/javascript', '.mjs': 'text/javascript', '.json': 'application/json', '.css': 'text/css',
  '.svg': 'image/svg+xml', '.md': 'text/markdown', '.woff2': 'font/woff2', '.woff': 'font/woff', '.ttf': 'font/ttf', '.png': 'image/png'};
let offline = false;
const server = http.createServer(async (req, res) => {
  if (offline) { req.socket.destroy(); return; }
  try {
    const pathname = decodeURIComponent(new URL(req.url, 'http://x').pathname);
    const file = await realpath(resolve(root, '.' + (pathname.endsWith('/') ? pathname + 'index.html' : pathname)));
    const rel = relative(root, file);
    if (rel.startsWith('..') || isAbsolute(rel)) throw Error('outside workspace');
    res.writeHead(200, {'content-type': (mime[extname(file)] || 'application/octet-stream') + '; charset=utf-8', 'cache-control': 'no-store'})
      .end(await readFile(file));
  } catch { res.writeHead(404).end(); }
});
const listen = (s) => new Promise((done) => s.listen(0, '127.0.0.1', () => done(s.address().port)));
const port = await listen(server);
const probe = http.createServer();
const debugPort = await listen(probe);
await new Promise((done) => probe.close(done));
const profile = await mkdtemp(join(tmpdir(), 'eevl-lecture-offline-'));
const args = ['--headless=new', '--disable-gpu', '--no-first-run', '--disable-extensions', `--remote-debugging-port=${debugPort}`, `--user-data-dir=${profile}`, 'about:blank'];
if (process.env.EEVL_CHROME_NO_SANDBOX === '1') args.unshift('--no-sandbox');
const chrome = spawn(process.env.CHROME || (process.platform === 'win32' ? 'msedge' : '/usr/bin/google-chrome'), args, {stdio: 'ignore'});
let chromeError;
chrome.once('error', (error) => { chromeError = error; });
const chromeClosed = new Promise((done) => chrome.once('close', done));
const sleep = (ms) => new Promise((done) => setTimeout(done, ms));
const get = async (path) => (await fetch(`http://127.0.0.1:${debugPort}${path}`)).json();
const runtimeErrors = [];
let ws, id = 0;
const pending = new Map();
const cdp = (method, params = {}) => new Promise((done, fail) => {
  const requestId = ++id;
  pending.set(requestId, {done, fail});
  ws.send(JSON.stringify({id: requestId, method, params}));
});
const ev = async (expression) => {
  const result = await cdp('Runtime.evaluate', {expression, returnByValue: true, awaitPromise: true, userGesture: true});
  if (result.exceptionDetails) throw Error(result.exceptionDetails.exception?.description || result.exceptionDetails.text);
  return result.result.value;
};
async function wait(fn, label, ms = 20000) {
  const end = Date.now() + ms;
  while (Date.now() < end) {
    if (chromeError) throw Error(`Could not start browser: ${chromeError.message}`);
    if (chrome.exitCode !== null) throw Error(`Browser exited with code ${chrome.exitCode}`);
    try { const value = await fn(); if (value) return value; } catch { /* retry */ }
    await sleep(50);
  }
  let status = '';
  try { status = await ev("document.getElementById('status')?.textContent || ''"); } catch { /* page gone */ }
  throw Error(`${label}: timed out${status ? `\nstatus: ${status}` : ''}${runtimeErrors.length ? `\n${runtimeErrors.join('\n')}` : ''}`);
}
const open = async (path) => {
  await cdp('Page.navigate', {url: 'about:blank'});
  await cdp('Page.navigate', {url: `http://127.0.0.1:${port}${path}`});
};
const button = "document.querySelector('.header-actions .offline-button')";
try {
  const page = await wait(() => get('/json/list').then((pages) => pages.find((p) => p.type === 'page')), 'Chrome page');
  ws = new WebSocket(page.webSocketDebuggerUrl);
  await new Promise((done, fail) => { ws.onopen = done; ws.onerror = fail; });
  ws.onmessage = (event) => {
    const message = JSON.parse(event.data);
    if (message.method === 'Runtime.exceptionThrown') runtimeErrors.push(message.params.exceptionDetails.exception?.description || message.params.exceptionDetails.text);
    if (message.method === 'Runtime.consoleAPICalled' && message.params.type === 'error') runtimeErrors.push(message.params.args.map((arg) => arg.value || arg.description || '').join(' '));
    // A leave-page question (unsaved lesson) must not stop the navigation of the check.
    if (message.method === 'Page.javascriptDialogOpening') void cdp('Page.handleJavaScriptDialog', {accept: true});
    if (!message.id) return;
    const request = pending.get(message.id);
    pending.delete(message.id);
    message.error ? request.fail(Error(message.error.message)) : request.done(message.result);
  };
  await cdp('Page.enable');
  await cdp('Runtime.enable');
  await cdp('Emulation.setDeviceMetricsOverride', {width: 1440, height: 940, deviceScaleFactor: 1, mobile: false});
  await cdp('Page.addScriptToEvaluateOnNewDocument', {source: "try{localStorage.setItem('eevl-language','pt-BR')}catch{}"});

  await open('/experiments/lecture-l2/?example=sistemas-arquivos');
  await wait(() => ev("document.querySelectorAll('#slide-list li').length === 3"), 'example lesson online');
  await wait(() => ev(`!!${button} && !${button}.disabled && ${button}.dataset.state === 'offlineDownload'`), 'offline control beside the language', 40000);
  assert.equal(await ev(`${button}.nextElementSibling.id`), 'language', 'the button stands before the language, as in the other applications');
  assert.equal(await ev(`${button}.title`), 'Disponibilizar offline');
  await ev(`${button}.click(); true`);
  await wait(() => ev(`${button}.dataset.state === 'offlineReady'`), 'offline preparation', 120000);
  const total = await ev("fetch('../../data/offline-manifest.json').then(r => r.json()).then(m => m.integrations.lecture.files.length)");
  console.log(`PASS  download finished: ${total} files of the Lecture package`);

  offline = true;   // from here on the network does not answer
  runtimeErrors.length = 0;
  await open('/experiments/lecture-l2/');
  await wait(() => ev("document.querySelectorAll('#slide-list li').length >= 1 && !!document.querySelector('.header-actions .offline-button')"), 'editor offline, from the folder address');
  await wait(() => ev(`${button}.dataset.state === 'offlineReady'`), 'offline state after the reload');
  await ev("(() => { const s = document.getElementById('language'); s.value = 'es'; s.dispatchEvent(new Event('change', {bubbles: true})); })()");
  assert.equal(await ev(`${button}.title`), 'Disponible sin conexión', 'the button follows the language of the editor');
  console.log('PASS  editor opens offline from its folder, button ready and translated');

  await open('/experiments/lecture-l2/?example=sistemas-arquivos');
  await wait(() => ev("document.querySelectorAll('#slide-list li').length === 3"), 'example lesson offline');
  // An equation needs KaTeX and its fonts, from the package.
  const drawn = await ev(`(async () => {
    const {createLectureMath} = await import('../../assets/js/lecture/math.js');
    const result = await createLectureMath(document).request({latex: 'v(t) = V_0 e^{-t/\\\\tau}', mode: 'display'});
    return {svg: !!result.svg && result.svg.includes('<svg'), error: result.error || ''};
  })()`);
  assert.deepEqual(drawn, {svg: true, error: ''}, 'equation drawn offline');
  console.log('PASS  example lesson and an equation offline');

  await ev("document.getElementById('present').click(); true");
  await wait(() => ev("document.getElementById('presentation').open && !!document.querySelector('#presentation iframe').contentDocument.querySelector('main section:not([hidden])')"), 'presentation offline');
  assert.deepEqual(runtimeErrors, [], `no runtime errors offline:\n${runtimeErrors.join('\n')}`);
  console.log('PASS  presentation offline, without errors');
} finally {
  offline = false;
  ws?.close();
  chrome.kill();
  await Promise.race([chromeClosed, sleep(3000)]);
  server.close();
  await rm(profile, {recursive: true, force: true}).catch(() => {});
}
