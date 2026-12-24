// Real-browser release audit of FastSim: every example opens, simulates without errors in the console, leaves finite signals and
// figures, in the three languages, at phone, tablet and desktop widths. --shots=DIR saves a screenshot of each run.
// Usage: CHROME=/usr/bin/google-chrome EEVL_CHROME_NO_SANDBOX=1 node scripts/check-fastsim-release-browser.mjs [--shots=DIR] [--only=id]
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
const profile = await mkdtemp(join(tmpdir(), 'eevl-release-'));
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
  const shots = process.argv.find((a) => a.startsWith('--shots='))?.slice(8);
  const only = process.argv.find((a) => a.startsWith('--only='))?.slice(7);
  if (shots) await mkdir(shots, {recursive: true});
  const {EXAMPLES} = await import('../experiments/fast-sim/examples.js');
  const ids = EXAMPLES.map((e) => e.id).filter((x) => !only || x === only);
  const problems = [];
  const POWER_FLOW = new Set(['distribution-feeder', 'ieee30-gd-faltas', 'swer-line', 'voltage-regulator']);   // examples that open as an operating point: the result is the bus table of the region, not waveforms
  const RMS = new Set(['maquina-rede-falta-rms', 'inverter-pll-pq']);   // examples whose region runs in RMS mode: the result is the figures of the phasor run, not a transient result
  const buses = "document.querySelectorAll('#sep-flow-buses tbody tr').length";
  const rows = [];
  const setLang = (lang) => cdp('Page.addScriptToEvaluateOnNewDocument', {source: `try{localStorage.setItem('eevl-language','${lang}');localStorage.setItem('eevl-theme','light');localStorage.removeItem('eevl:canvas-artwork-styles')}catch{}`});
  for (const [lang, width, height] of [['en', 1366, 900], ['pt-BR', 1366, 900], ['es', 1366, 900], ['en', 390, 800], ['en', 820, 1100]]) {
    const mobile = width < 600;
    await cdp('Emulation.setDeviceMetricsOverride', {width, height, deviceScaleFactor: 1, mobile});
    await setLang(lang);
    for (const id of ids) {
      if (width !== 1366 && lang === 'en' && id !== ids[0] && !['rl-pi', 'rectifier-12-pulse'].includes(id)) continue;   // phone and tablet: a sample is enough
      runtimeErrors.length = 0;
      await cdp('Page.navigate', {url: `http://127.0.0.1:${port}/experiments/fast-sim/index.html?test=1`});
      await wait(() => ev(`!!${T} && document.documentElement.dataset.ready==='1'`), `fastsim ready (${lang} ${width})`);
      await ev(`${T}.openExample(${JSON.stringify(id)});true`);
      await wait(() => ev(`${T}.doc.state.components.length>0`), `${id} open`);
      const t0 = Date.now();
      await ev(`${T}.runSimulation();true`);
      const flow = POWER_FLOW.has(id), rms = RMS.has(id), done = flow ? `${buses}>0` : rms ? `${T}.figures.snapshot().figures.length>0` : '!!window.__fastSimLastResult';
      let status = 'ok';
      try { await wait(() => ev(`!document.querySelector('#run-sim').disabled && ${done}`), `${id} run finished`); }
      catch (e) { status = 'timeout'; problems.push(`${id} [${lang} ${width}]: ${e.message.split('\n')[0]}`); }
      const info = await ev(`(()=>{const r=window.__fastSimLastResult||{};const sig=r.signals||{};let nf=0,n=0;const walk=(a)=>{for(let i=0;i<a.length;i++){const x=a[i];if(x&&typeof x==='object'&&x.length!==undefined)walk(x);else{n++;if(!Number.isFinite(x))nf++;}}};for(const k of Object.keys(sig)){const a=sig[k];if(a&&a.length)walk(a);}
        const s=${T}.figures.snapshot();return {points:(r.t||[]).length,signals:Object.keys(sig).length,samples:n,nonFinite:nf,figs:s.figures.length,wsRows:document.querySelectorAll('#ws-body tr').length,status:document.querySelector('#run-status')?.textContent?.trim().slice(0,120),
        errLines:[...document.querySelectorAll('#console .ce-error, .ce-console-body .error, [data-kind="error"]')].map(x=>x.textContent.trim().slice(0,200)),
        overflowX:document.documentElement.scrollWidth>window.innerWidth+1,keysShown:[...document.querySelectorAll('[data-m]')].filter(e=>e.textContent.trim()===e.dataset.m).length};})()`);
      const label = `${id} [${lang} ${width}x${height}]`;
      if (status === 'ok' && !flow && !rms && (!info.points || !info.signals)) problems.push(`${label}: empty result`);
      if (info.nonFinite) problems.push(`${label}: ${info.nonFinite} non-finite samples`);
      if (info.errLines.length) problems.push(`${label}: console errors: ${info.errLines.join(' | ')}`);
      if (runtimeErrors.length) problems.push(`${label}: runtime errors: ${runtimeErrors.slice(0, 2).join(' | ').slice(0, 300)}`);
      if (info.overflowX) problems.push(`${label}: horizontal overflow`);
      if (info.keysShown) problems.push(`${label}: ${info.keysShown} raw translation keys shown`);
      if (!flow && !info.figs) problems.push(`${label}: no figure after the run`);
      rows.push({label, ms: Date.now() - t0, ...info, errLines: info.errLines.length});
      if (shots) { const shot = await cdp('Page.captureScreenshot', {format: 'png'}); await writeFile(join(shots, `${id}-${lang}-${width}.png`), Buffer.from(shot.data, 'base64')); }
    }
  }
  for (const r of rows) console.log(`${r.nonFinite || r.errLines ? 'FAIL' : 'ok  '}  ${r.label}: ${r.points} points, ${r.signals} signals, ${r.figs} figures, ${r.wsRows} workspace rows, ${r.ms} ms; ${r.status}`);
  if (problems.length) { console.log('\nPROBLEMS:\n' + problems.join('\n')); process.exitCode = 1; }
  else console.log(`PASS  ${rows.length} runs: no console errors, no non-finite samples, no raw translation keys, no horizontal overflow`);
} finally {
  ws?.close();
  chrome.kill();
  await chromeClosed;
  server.close();
  await rm(profile, {recursive: true, force: true}).catch(() => {});
}
