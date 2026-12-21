// Real-browser check of the shared guided-tour engine (assets/js/ui/guided-tour.js) on tests/browser/guided-tour-demo.html:
// halo over the target and never blocking clicks, popover inside the window and not covering the target, focus, keyboard,
// missing target (centred, no halo), resume after reload, phone sheet, and no console errors or CSP violations.
// Usage: CHROME=/usr/bin/google-chrome EEVL_CHROME_NO_SANDBOX=1 node scripts/check-guided-tour-browser.mjs [--shots=<dir>]
import assert from 'node:assert/strict';
import {spawn} from 'node:child_process';
import {mkdtemp, readFile, realpath, rm, mkdir, writeFile} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join, resolve, relative, isAbsolute, extname} from 'node:path';
import {fileURLToPath} from 'node:url';
import http from 'node:http';

const root = await realpath(fileURLToPath(new URL('../', import.meta.url)));
const shots = process.argv.find((a) => a.startsWith('--shots='))?.slice(8);
const mime = {'.html': 'text/html', '.js': 'text/javascript', '.mjs': 'text/javascript', '.json': 'application/json', '.css': 'text/css', '.svg': 'image/svg+xml'};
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
const profile = await mkdtemp(join(tmpdir(), 'eevl-tour-'));
const args = ['--headless=new', '--disable-gpu', '--no-first-run', '--disable-extensions', `--remote-debugging-port=${debugPort}`, `--user-data-dir=${profile}`, 'about:blank'];
if (process.env.EEVL_CHROME_NO_SANDBOX === '1') args.unshift('--no-sandbox');
const chrome = spawn(process.env.CHROME || (process.platform === 'win32' ? 'msedge' : '/usr/bin/google-chrome'), args, {stdio: 'ignore'});
let chromeError;
chrome.once('error', (e) => { chromeError = e; });
const chromeClosed = new Promise((r) => chrome.once('close', r));
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const get = async (p) => (await fetch(`http://127.0.0.1:${debugPort}${p}`)).json();
const runtimeErrors = [];
async function wait(fn, label) {
  const end = Date.now() + 15000;
  while (Date.now() < end) {
    if (chromeError) throw Error(`Could not start browser: ${chromeError.message}`);
    try { const v = await fn(); if (v) return v; } catch { /* retry */ }
    await sleep(50);
  }
  throw Error(`${label}: timed out${runtimeErrors.length ? `\n${runtimeErrors.join('\n')}` : ''}`);
}
let ws, id = 0;
const pending = new Map();
const cdp = (method, params = {}) => new Promise((resolve, reject) => { const i = ++id; pending.set(i, {resolve, reject}); ws.send(JSON.stringify({id: i, method, params})); });
try {
  const page = await wait(() => get('/json/list').then((p) => p.find((x) => x.type === 'page')), 'Chrome page');
  ws = new WebSocket(page.webSocketDebuggerUrl);
  await new Promise((resolve, reject) => { ws.onopen = resolve; ws.onerror = reject; });
  ws.onmessage = (event) => {
    const m = JSON.parse(event.data);
    if (m.method === 'Runtime.exceptionThrown') runtimeErrors.push(m.params.exceptionDetails.exception?.description || m.params.exceptionDetails.text);
    if (m.method === 'Runtime.consoleAPICalled' && m.params.type === 'error') runtimeErrors.push(m.params.args.map((a) => a.value || a.description || '').join(' '));
    if (m.method === 'Log.entryAdded' && m.params.entry.level === 'error') runtimeErrors.push(m.params.entry.text);
    if (!m.id) return;
    const r = pending.get(m.id); pending.delete(m.id);
    m.error ? r.reject(Error(m.error.message)) : r.resolve(m.result);
  };
  const ev = async (expression) => {
    const r = await cdp('Runtime.evaluate', {expression, returnByValue: true, awaitPromise: true, userGesture: true});
    if (r.exceptionDetails) throw Error(r.exceptionDetails.exception?.description || r.exceptionDetails.text);
    return r.result.value;
  };
  await cdp('Page.enable'); await cdp('Runtime.enable'); await cdp('Log.enable');
  const size = (width, height, mobile = false) => cdp('Emulation.setDeviceMetricsOverride', {width, height, deviceScaleFactor: 1, mobile});
  const goto = async (clear = true) => {
    await cdp('Page.navigate', {url: `http://127.0.0.1:${port}/tests/browser/guided-tour-demo.html`});
    await wait(() => ev(`document.documentElement.dataset.ready==='1'`), 'demo ready');
    if (clear) await ev(`localStorage.removeItem('eevl-demo-tour');true`);
  };
  const shot = async (name) => { if (!shots) return; await mkdir(shots, {recursive: true}); await writeFile(join(shots, `${name}.png`), Buffer.from((await cdp('Page.captureScreenshot', {format: 'png'})).data, 'base64')); };
  const R = (sel) => `(()=>{const r=document.querySelector(${JSON.stringify(sel)}).getBoundingClientRect();return {l:r.left,t:r.top,r:r.right,b:r.bottom}})()`;
  const state = () => ev(`(()=>{const q=s=>document.querySelector(s);const p=q('.gt-pop').getBoundingClientRect();const h=q('.gt-halo');
    return {id:__tour.stepId,idx:__tour.index,pop:{l:p.left,t:p.top,r:p.right,b:p.bottom},haloHidden:h.hidden,halo:h.hidden?null:(r=>({l:r.left,t:r.top,r:r.right,b:r.bottom}))(h.getBoundingClientRect()),
    title:q('.gt-title').textContent,count:q('.gt-count').textContent,note:q('.gt-note').textContent,side:q('.gt-pop').dataset.side,
    focus:document.activeElement===q('.gt-pop'),vw:innerWidth,vh:innerHeight}})()`);
  const inside = (s) => s.pop.l >= 0 && s.pop.t >= 0 && s.pop.r <= s.vw + 0.5 && s.pop.b <= s.vh + 0.5;
  const overlap = (a, b) => a.l < b.r && b.l < a.r && a.t < b.b && b.t < a.b;

  // 1) desktop: halo over the target, popover beside it, clicks pass through, advance on click is optional
  await size(1280, 800);
  await goto();
  await ev(`__tour.start();true`);
  await wait(() => ev(`!!document.querySelector('.gt-pop') && __tour.stepId==='one'`), 'step one');
  await sleep(250);
  let s = await state(), a = await ev(R('#btn-a'));
  assert.equal(s.count, 'Step 1 of 5'); assert.equal(s.title, 'Primeiro'); assert.ok(s.focus, 'focus on the popover');
  assert.ok(!s.haloHidden && s.halo.l <= a.l && s.halo.t <= a.t && s.halo.r >= a.r && s.halo.b >= a.b, 'halo covers the target');
  assert.ok(s.halo.l >= a.l - 8 && s.halo.t >= a.t - 8, 'halo hugs the target');
  assert.ok(inside(s) && !overlap(s.pop, a), 'popover inside the window and off the target');
  assert.equal(await ev(`document.querySelector('.gt-halo').getAttribute('aria-hidden')`), 'true');
  assert.equal(await ev(`getComputedStyle(document.querySelector('.gt-halo')).pointerEvents`), 'none');
  assert.equal(await ev(`document.elementFromPoint(${(a.l + a.r) / 2},${(a.t + a.b) / 2}).id`), 'btn-a', 'the target stays clickable');
  assert.equal(await ev(`document.querySelector('.gt-body code').textContent`), 'Vdc', 'code span');
  assert.equal(await ev(`document.querySelector('.gt-ui').textContent`), 'Botão A', '{ui:…} resolved by tr');
  assert.equal(await ev(`document.querySelector('.gt-pop').getAttribute('aria-modal')`), null, 'non-modal');
  await shot('desktop-1');
  await ev(`document.getElementById('btn-a').click();true`);
  await wait(() => ev(`document.querySelector('.gt-note').dataset.kind==='done'`), 'click marks done');
  console.log('PASS  desktop: halo over the target, popover beside it, target clickable, click marks the step done');

  // 2) keyboard and navigation
  await ev(`document.querySelector('.gt-pop').dispatchEvent(new KeyboardEvent('keydown',{key:'ArrowRight',bubbles:true}));true`);
  await wait(() => ev(`__tour.stepId==='two'`), 'ArrowRight');
  await sleep(250);
  s = await state();
  const b = await ev(R('#btn-b')); a = await ev(R('#btn-a'));
  assert.ok(s.halo.l <= a.l && s.halo.r >= b.r, 'halo covers the union of two targets');
  assert.equal(await ev(`document.querySelector('.gt-doit').hidden`), false, '"Do it for me" shown');
  await ev(`document.querySelector('.gt-doit').click();true`);
  await wait(() => ev(`window.__did===1 && document.querySelector('.gt-note').dataset.kind==='done'`), 'do it for me');
  await ev(`__emit('component:added');true`);
  // regression: a slow «Fazer por mim» that finishes after the student moved on must not mark the next step as done
  await ev(`window.__hold=true;__tour.goTo('two');true`);
  await wait(() => ev(`__tour.stepId==='two' && document.querySelector('.gt-note').dataset.kind===''`), 'step two fresh');
  await ev(`document.querySelector('.gt-doit').click();true`);
  await wait(() => ev(`typeof window.__release==='function'`), 'slow action started');
  await ev(`document.querySelector('.gt-next').click();true`);
  await wait(() => ev(`__tour.stepId==='three'`), 'moved on during the action');
  await ev(`window.__release();window.__hold=false;true`);
  await sleep(300);
  assert.equal(await ev(`document.querySelector('.gt-note').dataset.kind`), 'hidden', 'the slow action did not mark step three done (it only shows its own notice)');
  assert.notEqual(await ev(`document.querySelector('.gt-note').dataset.kind`), 'done');
  await ev(`__tour.goTo('two');true`);
  await wait(() => ev(`__tour.stepId==='two'`), 'back to two');
  await ev(`document.querySelector('.gt-prev').click();true`);
  await wait(() => ev(`__tour.stepId==='one'`), 'back');
  await ev(`document.querySelector('.gt-next').click();true`);
  await wait(() => ev(`__tour.stepId==='two'`), 'next');
  await ev(`document.querySelector('.gt-next').click();true`);
  await wait(() => ev(`__tour.stepId==='three'`), 'step three');
  await sleep(350);
  s = await state();
  assert.ok(s.haloHidden, 'missing target: no halo');
  assert.equal(s.side, 'center', 'missing target: centred');
  assert.match(s.note, /not visible/, 'missing target: notice');
  assert.ok(inside(s));
  assert.ok((await ev(`window.__log||[]`)).some((l) => l.includes('three')), 'missing target is logged');
  await shot('desktop-3-missing');
  await ev(`document.querySelector('.gt-next').click();true`);
  await wait(() => ev(`__tour.stepId==='four'`), 'step four');
  await sleep(250);
  s = await state();
  assert.equal(s.side, 'left', 'preferred side honoured when it fits');
  assert.ok(inside(s) && !overlap(s.pop, await ev(R('#panel-d'))), 'popover off the target');
  console.log('PASS  desktop: union of targets, "do it for me", navigation, missing target centred without halo, function target');

  // 3) pause with Esc, resume after reload, focus returns
  await ev(`document.getElementById('btn-b').focus();true`);
  await ev(`__tour.pause();true`);
  assert.equal(await ev(`window.__closed`), 'paused');
  assert.equal(await ev(`document.querySelectorAll('.gt-root').length`), 0, 'closed removes the DOM');
  assert.equal(await ev(`document.activeElement.id`), 'btn-b', 'focus returns');
  const rec = JSON.parse(await ev(`localStorage.getItem('eevl-demo-tour')`));
  assert.deepEqual([rec.status, rec.step], ['paused', 'four']);
  await goto(false);
  assert.equal(JSON.parse(await ev(`localStorage.getItem('eevl-demo-tour')`)).step, 'four', 'record survives reload');
  await ev(`__tour.start({stepId: JSON.parse(localStorage.getItem('eevl-demo-tour')).step});true`);
  await wait(() => ev(`__tour.stepId==='four'`), 'resumed at four');
  await ev(`document.querySelector('.gt-pop').dispatchEvent(new KeyboardEvent('keydown',{key:'Escape',bubbles:true}));true`);
  await wait(() => ev(`!document.querySelector('.gt-root')`), 'Escape closes');
  await ev(`__tour.start({stepId:'five'});true`);
  await wait(() => ev(`__tour.stepId==='five'`), 'last step');
  assert.equal(await ev(`document.querySelector('.gt-next').textContent`), 'Finish');
  await ev(`document.querySelector('.gt-next').click();true`);
  assert.equal(await ev(`window.__closed`), 'done');
  assert.equal(JSON.parse(await ev(`localStorage.getItem('eevl-demo-tour')`)).status, 'done');
  await ev(`__tour.start();true`);
  await wait(() => ev(`!!document.querySelector('.gt-skip')`), 'reopen');
  await ev(`document.querySelector('.gt-skip').click();true`);
  assert.equal(await ev(`document.querySelector('.gt-skiprow').hidden`), false, 'inline skip confirmation');
  await ev(`document.querySelector('.gt-skipok').click();true`);
  assert.equal(await ev(`window.__closed`), 'skipped');
  assert.equal(JSON.parse(await ev(`localStorage.getItem('eevl-demo-tour')`)).status, 'skipped');
  console.log('PASS  pause (Esc), resume by step id, finish, skip with confirmation, focus returns');

  // 4) phone: bottom sheet above the target, fits the window, phone text
  await size(390, 844, true);
  await goto();
  await ev(`__tour.start({stepId:'four'});true`);
  await wait(() => ev(`__tour.stepId==='four'`), 'phone step');
  await sleep(300);
  s = await state();
  assert.equal(s.side, 'sheet', 'phone: bottom sheet');
  assert.ok(inside(s) && s.pop.b >= s.vh - 12, 'sheet sits at the bottom edge');
  assert.equal(await ev(`document.querySelector('.gt-body').textContent`), 'Alvo por função (celular).', 'phone text');
  assert.ok(await ev(`document.querySelector('.gt-root').classList.contains('gt-phone')`));
  assert.ok((await ev(`document.querySelector('.gt-next').getBoundingClientRect().height`)) >= 44, 'touch target ≥ 44 px');
  await shot('phone-4');
  // crossing the 600 px breakpoint mid-tour re-renders the current step
  await size(1280, 800);
  await wait(() => ev(`!document.querySelector('.gt-root').classList.contains('gt-phone') && document.querySelector('.gt-body').textContent==='Alvo por função.'`), 'resize to desktop');
  await sleep(200);
  s = await state();
  assert.equal(s.id, 'four'); assert.ok(inside(s) && s.side !== 'sheet');
  console.log('PASS  phone: bottom sheet, phone text, 44 px targets; crossing the breakpoint keeps the step');

  assert.deepEqual(runtimeErrors, [], `no console errors or CSP violations:\n${runtimeErrors.join('\n')}`);
  console.log('PASS  no console errors');
} finally {
  try { ws?.close(); } catch { /* ignore */ }
  chrome.kill();
  await Promise.race([chromeClosed, sleep(3000)]);
  server.close();
  await rm(profile, {recursive: true, force: true}).catch(() => {});
}
