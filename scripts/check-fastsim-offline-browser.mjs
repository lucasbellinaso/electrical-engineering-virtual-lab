// Real-browser check: FastSim after the offline download. The server stops answering (sockets destroyed) and every example still
// opens and simulates, the help page and a component article load, in the three languages.
// Usage: CHROME=/usr/bin/google-chrome EEVL_CHROME_NO_SANDBOX=1 node scripts/check-fastsim-offline-browser.mjs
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
let offline = false;
const server = http.createServer(async (req, res) => {
  if (offline) { req.socket.destroy(); return; }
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
const profile = await mkdtemp(join(tmpdir(), 'eevl-offline-'));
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
async function wait(fn, label, ms = 20000) {
  const end = Date.now() + ms;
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
  const {EXAMPLES} = await import('../experiments/fast-sim/examples.js');
  await cdp('Emulation.setDeviceMetricsOverride', {width: 1366, height: 900, deviceScaleFactor: 1, mobile: false});
  await cdp('Page.addScriptToEvaluateOnNewDocument', {source: "try{localStorage.setItem('eevl-language','en');localStorage.setItem('eevl-theme','light')}catch{}"});
  await cdp('Page.navigate', {url: `http://127.0.0.1:${port}/experiments/fast-sim/index.html`});
  await wait(() => ev("document.documentElement.dataset.ready==='1'"), 'FastSim online');
  await wait(() => ev("!!document.querySelector('.offline-button')&&!document.querySelector('.offline-button').disabled"), 'offline control', 40000);
  await ev("document.querySelector('.offline-button').click();true");
  await wait(() => ev("document.querySelector('.offline-button').dataset.state==='offlineReady'"), 'offline preparation', 120000);
  const count = await ev(`(async()=>{const names=await caches.keys();let n=0;for(const k of names){n+=(await (await caches.open(k)).keys()).length}return n})()`);
  console.log(`PASS  download finished: ${count} resources cached`);
  offline = true;   // from here on the network does not answer
  const problems = [];
  const RMS_ONLY = new Set(['inverter-pll-pq']);   // examples that only the RMS region simulates: opening them offline is the check (the time-domain run has no model; scripts/check-sep-rms-inversor-exemplo-browser.mjs runs them)
  const POWER_FLOW = new Set(['distribution-feeder', 'ieee30-gd-faltas', 'swer-line', 'voltage-regulator']);   // examples that open as an operating point: the result is the bus table of the region, not waveforms
  const RMS = new Set(['maquina-rede-falta-rms']);   // region in RMS mode: the result is the figures of the phasor run
  const buses = "document.querySelectorAll('#sep-flow-buses tbody tr').length";
  for (const lang of ['en', 'pt-BR', 'es']) {
    await cdp('Page.addScriptToEvaluateOnNewDocument', {source: `try{localStorage.setItem('eevl-language','${lang}')}catch{}`});
    for (const ex of EXAMPLES) {
      if (lang !== 'en' && !['rl-pi', 'buck-submodel', 'rectifier-12-pulse', 'pv-generator'].includes(ex.id)) continue;
      runtimeErrors.length = 0;
      await cdp('Page.navigate', {url: `http://127.0.0.1:${port}/experiments/fast-sim/index.html?test=1`});
      await wait(() => ev(`!!${T} && document.documentElement.dataset.ready==='1'`), `offline reload (${lang})`);
      await ev(`${T}.openExample(${JSON.stringify(ex.id)});true`);
      await wait(() => ev(`${T}.doc.state.components.length>0`), `${ex.id} open offline`);
      if (RMS_ONLY.has(ex.id)) { console.log(`ok    offline ${ex.id} [${lang}]: opens (RMS-only)`); continue; }
      await ev(`${T}.runSimulation();true`);
      if (POWER_FLOW.has(ex.id)) {
        await wait(() => ev(`!document.querySelector('#run-sim').disabled && ${buses}>0`), `${ex.id} power flow offline`, 60000);
        if (runtimeErrors.length) problems.push(`${ex.id} [${lang}]: ${runtimeErrors[0].slice(0, 200)}`);
        console.log(`ok    offline ${ex.id} [${lang}]: power flow, ${await ev(buses)} buses`);
        continue;
      }
      if (RMS.has(ex.id)) {
        await wait(() => ev(`!document.querySelector('#run-sim').disabled && ${T}.figures.snapshot().figures.length>0`), `${ex.id} RMS run offline`, 60000);
        if (runtimeErrors.length) problems.push(`${ex.id} [${lang}]: ${runtimeErrors[0].slice(0, 200)}`);
        console.log(`ok    offline ${ex.id} [${lang}]: RMS run, ${await ev(`${T}.figures.snapshot().figures.length`)} figures`);
        continue;
      }
      await wait(() => ev(`!document.querySelector('#run-sim').disabled && !!window.__fastSimLastResult`), `${ex.id} run offline`, 60000);
      const info = await ev(`({points:(window.__fastSimLastResult.t||[]).length,figs:${T}.figures.snapshot().figures.length})`);
      if (!info.points || !info.figs) problems.push(`${ex.id} [${lang}]: no result offline`);
      if (runtimeErrors.length) problems.push(`${ex.id} [${lang}]: ${runtimeErrors[0].slice(0, 200)}`);
      console.log(`ok    offline ${ex.id} [${lang}]: ${info.points} points, ${info.figs} figures`);
    }
  }
  // the help page and a component article, in the three languages, from the package (translated text, not the Portuguese fallback)
  for (const [lang, expected] of [['en', 'Resistance between two terminals'], ['es', 'Resistencia entre dos terminales'], ['pt-BR', 'Resistência entre dois terminais']]) {
    await cdp('Page.addScriptToEvaluateOnNewDocument', {source: `try{localStorage.setItem('eevl-language','${lang}')}catch{}`});
    await cdp('Page.navigate', {url: `http://127.0.0.1:${port}/experiments/fast-sim/help.html?l=${lang}`});
    await wait(() => ev(`location.search==='?l=${lang}'&&document.querySelectorAll('.h-comp').length>10`), `help offline (${lang})`);
    assert.ok(await ev(`document.getElementById('c-resistor').textContent.includes(${JSON.stringify(expected)})`), `help article in ${lang}`);
  }
  console.log('PASS  help page offline, articles in en, es and pt-BR');
  // Simple C Function: compiled for real with the network off (nothing was compiled online, so only the downloaded package can answer)
  const wcc = await ev(`fetch('../../data/offline-manifest.json').then(r=>r.json()).then(m=>m.simulators['fast-sim'].files.filter(f=>f.startsWith('assets/vendor/wcc/')).length)`);
  assert.ok(wcc > 0, 'the offline package lists the C compiler files');
  const model = ['evlm 1', 'model offline_c', '  netlist', '    G = ground(p=gnd)', '    SRC = constant(y=x, value=2)',
    '    C1 = simple_c(inputs={a: x}, outputs={y: yc}, Ts=1e-4)', "    P1 = probe(u=yc, name='yc')", '  end',
    '  simulation = transient(tStop=1e-3, dt=1e-5, decimation=1)', '', '  ```c C1', '  y = 3 * a + 1;', '  ```', 'end', ''].join('\n');
  runtimeErrors.length = 0;
  await cdp('Page.navigate', {url: `http://127.0.0.1:${port}/experiments/fast-sim/index.html?test=1`});
  await wait(() => ev(`!!${T} && document.documentElement.dataset.ready==='1'`), 'offline reload (Simple C)');
  await ev(`window.__fastSimLastResult=null; ${T}.openModelText(${JSON.stringify(model)}, 'offline_c.evlm'); true`);
  await wait(() => ev(`${T}.doc.state.components.length>0`), 'Simple C model open offline');
  await ev(`${T}.runSimulation();true`);
  try { await wait(() => ev(`!!window.__fastSimLastResult`), 'Simple C run offline', 90000); }
  catch (e) { throw Error(`${e.message}\n${await ev(`[document.querySelector('#run-status')?.textContent, ...[...document.querySelectorAll('.ce-con-line')].map((x) => x.textContent)].join('\\n').slice(0, 1500)`)}`); }
  const last = await ev(`(()=>{const y=window.__fastSimLastResult.signals.yc;return y?y[y.length-1]:null})()`);
  assert.equal(last, 7, 'the block compiled offline computes 3*2+1');
  assert.deepEqual(runtimeErrors, [], `no runtime errors: ${runtimeErrors.join('\n')}`);
  console.log(`PASS  Simple C Function compiled and run offline (${wcc} compiler files in the package)`);
  if (problems.length) { console.log('\nPROBLEMS:\n' + problems.join('\n')); process.exitCode = 1; }
  else console.log('PASS  offline: every example opens and simulates, help loads');
} finally {
  offline = false;
  ws?.close();
  chrome.kill();
  await chromeClosed;
  server.close();
  await rm(profile, {recursive: true, force: true}).catch(() => {});
}
