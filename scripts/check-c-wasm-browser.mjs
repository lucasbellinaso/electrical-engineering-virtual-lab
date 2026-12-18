// Development only: real-Chrome test of experiments/c-wasm/ (CDP): new file with the template, compile + strip, contract check,
// equivalence check, a project folder with a main .c and a .h, and a compile error.
// Usage: node scripts/check-c-wasm-browser.mjs   (Node 22, Chrome/Chromium; CHROME=/path, EEVL_CHROME_NO_SANDBOX=1 when root)
// By default the page loads Binaryen from its pinned CDN URL. EEVL_BINARYEN_LOCAL=/path/to/binaryen/index.js serves that file
// instead (for machines without CDN access: only this test server rewrites experiments/c-wasm/config.js, the page itself has no override).
import http from 'node:http';
import assert from 'node:assert/strict';
import {spawn} from 'node:child_process';
import {mkdtemp, mkdir, readFile, realpath, rm, writeFile} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {resolve, join, relative, isAbsolute, extname} from 'node:path';
import {fileURLToPath} from 'node:url';

const root = await realpath(fileURLToPath(new URL('../', import.meta.url)));
const mime = {'.html': 'text/html', '.js': 'text/javascript', '.mjs': 'text/javascript', '.json': 'application/json', '.css': 'text/css', '.svg': 'image/svg+xml', '.wasm': 'application/wasm'};
const localBinaryen = process.env.EEVL_BINARYEN_LOCAL;
const server = http.createServer(async (req, res) => {
  try {
    const p = decodeURIComponent(new URL(req.url, 'http://x').pathname);
    const headers = (f) => ({'content-type': (mime[extname(f)] || 'application/octet-stream') + '; charset=utf-8', 'cache-control': 'no-store'});
    if (localBinaryen && p === '/__binaryen/index.js') return void res.writeHead(200, headers('x.js')).end(await readFile(localBinaryen));
    const file = await realpath(resolve(root, '.' + (p.endsWith('/') ? p + 'index.html' : p)));
    const rel = relative(root, file); if (rel.startsWith('..') || isAbsolute(rel)) throw Error('outside');
    let body = await readFile(file);
    if (localBinaryen && rel === 'experiments/c-wasm/config.js') body = Buffer.from(String(body).replace(/https:\/\/cdn[^']*/, '/__binaryen/index.js'));
    res.writeHead(200, headers(file)).end(body);
  } catch { res.writeHead(404).end(); }
});
const listen = (s) => new Promise((r) => s.listen(0, '127.0.0.1', () => r(s.address().port)));
const port = await listen(server), probe = http.createServer(), debugPort = await listen(probe);
await new Promise((r) => probe.close(r));
const profile = await mkdtemp(join(tmpdir(), 'eevl-cw-')), data = await mkdtemp(join(tmpdir(), 'eevl-cw-data-'));
const args = ['--headless=new', '--disable-gpu', '--no-first-run', '--disable-extensions', `--remote-debugging-port=${debugPort}`, `--user-data-dir=${profile}`, 'about:blank'];
if (process.env.EEVL_CHROME_NO_SANDBOX === '1') args.unshift('--no-sandbox');
const child = spawn(process.env.CHROME || '/usr/bin/google-chrome', args, {stdio: 'ignore'});
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const json = async (p) => (await fetch(`http://127.0.0.1:${debugPort}${p}`)).json();
async function wait(fn, label, timeout = 60000) {
  const until = Date.now() + timeout; let last;
  while (Date.now() < until) { try { const v = await fn(); if (v) return v; } catch (e) { last = e; } await sleep(100); }
  throw Error(`${label}: timeout${last ? ': ' + last.message : ''}`);
}
let socket, seq = 0; const pending = new Map(), consoleErrors = [];
const cdp = (method, params = {}) => new Promise((resolve, reject) => { const id = ++seq; pending.set(id, {resolve, reject}); socket.send(JSON.stringify({id, method, params})); });
const results = [];
const step = async (name, fn) => { try { await fn(); results.push([true, name]); console.log('PASS  ' + name); } catch (e) { results.push([false, name]); console.log('FAIL  ' + name + '\n      ' + String(e.message).split('\n')[0]); } };
let failed = false;
try {
  const targets = await wait(() => json('/json/list'), 'browser');
  socket = new WebSocket(targets.find((t) => t.type === 'page').webSocketDebuggerUrl);
  await new Promise((res, rej) => { socket.onopen = res; socket.onerror = rej; });
  socket.onmessage = (event) => {
    const m = JSON.parse(event.data);
    if (m.id) { const t = pending.get(m.id); pending.delete(m.id); m.error ? t.reject(Error(m.error.message)) : t.resolve(m.result); return; }
    if (m.method === 'Runtime.exceptionThrown') consoleErrors.push('exception: ' + (m.params.exceptionDetails.exception?.description || m.params.exceptionDetails.text));
    if (m.method === 'Runtime.consoleAPICalled' && m.params.type === 'error') consoleErrors.push('console.error: ' + m.params.args.map((a) => a.value ?? a.description).join(' '));
    if (m.method === 'Log.entryAdded' && m.params.entry.level === 'error' && !/favicon/.test(m.params.entry.url ?? '')) consoleErrors.push('log: ' + m.params.entry.text + ' ' + (m.params.entry.url ?? ''));
  };
  const ev = async (expression) => {
    const r = await cdp('Runtime.evaluate', {expression, returnByValue: true, awaitPromise: true, userGesture: true});
    if (r.exceptionDetails) throw Error(r.exceptionDetails.exception?.description || r.exceptionDetails.text);
    return r.result.value;
  };
  const click = (id) => ev(`document.getElementById(${JSON.stringify(id)}).click();true`);
  const text = (id) => ev(`document.getElementById(${JSON.stringify(id)}).textContent`);
  const compileAndWait = async (level) => {
    await ev(`document.getElementById('level').value=${JSON.stringify(level)};document.getElementById('result').hidden=true;document.getElementById('errors').hidden=true;true`);
    await click('compile');
    await wait(() => ev("!document.getElementById('result').hidden || !document.getElementById('errors').hidden"), 'compile finished');
  };
  await cdp('Page.enable'); await cdp('Runtime.enable'); await cdp('Log.enable'); await cdp('DOM.enable');
  await cdp('Emulation.setDeviceMetricsOverride', {width: 1000, height: 900, deviceScaleFactor: 1, mobile: false});
  await cdp('Page.addScriptToEvaluateOnNewDocument', {source: "try{localStorage.setItem('eevl-language','en')}catch{};try{Object.defineProperty(Navigator.prototype,'serviceWorker',{get(){return undefined}})}catch{};"});
  await cdp('Page.navigate', {url: `http://127.0.0.1:${port}/experiments/c-wasm/index.html`});
  await wait(() => ev("document.getElementById('title')===null&&document.querySelector('h1').textContent.includes('C → Wasm')&&document.getElementById('editor').shadowRoot!==null"), 'page ready');

  await step('empty page: files note asks for files, editor controls disabled', async () => {
    assert.match(await text('files-note'), /No files yet/); assert.equal(await ev("document.getElementById('enlarge').disabled"), true);
    await click('compile'); assert.match(await text('status'), /Mark one \.c file/);
  });
  await step('new .c file starts with the template in the CodeMirror editor and is marked as main', async () => {
    await click('new-file');
    assert.equal(await ev("document.getElementById('file-name').value"), 'controller.c');
    assert.match(await ev("document.getElementById('editor').shadowRoot.textContent"), /__eevl_step/);
    assert.equal(await ev("document.querySelector('#file-list input[type=radio]').checked"), true);
  });
  await step('compile with strip: contract ok, 64-hex hash, no imports, hardened module not larger', async () => {
    await compileAndWait('strip');
    assert.equal(await ev("document.getElementById('errors').hidden"), true, await text('errors'));
    assert.match(await text('problems'), /follows the black-box contract/);
    const facts = await text('facts'); assert.match(facts, /[0-9a-f]{64}/); assert.match(facts, /ImportsnoneExports|Importsnone/i);
    const [out, raw] = [...facts.matchAll(/(\d+) B/g)].map((m) => Number(m[1])); assert.ok(out <= raw, `${out} > ${raw}`);
  });
  await step('equivalence check: raw and hardened modules give identical outputs', async () => {
    await click('verify'); await wait(async () => /Identical outputs in 500 steps/.test(await text('verify-status')), 'verify');
  });
  await step('invalid port counts are refused without running', async () => {
    await ev("document.getElementById('nin').value='0';true"); await click('verify');
    assert.match(await text('verify-status'), /integers from 1 to 16/); await ev("document.getElementById('nin').value='2';true");
  });
  await step('a project folder: main.c includes ctrl.h; only the marked .c is compiled; level none keeps the raw module', async () => {
    await mkdir(join(data, 'proj', 'inc'), {recursive: true});
    await writeFile(join(data, 'proj', 'inc', 'ctrl.h'), '#define KP 2.5f\n');
    await writeFile(join(data, 'proj', 'main.c'), '#include "inc/ctrl.h"\nstatic float in_[1], out_[1];\nfloat *__eevl_inputs(void){return in_;}\nfloat *__eevl_outputs(void){return out_;}\nvoid __eevl_step(void){out_[0]=KP*in_[0];}\n');
    await writeFile(join(data, 'proj', 'broken.c'), 'int broken( {\n');
    await writeFile(join(data, 'proj', 'notes.txt'), 'ignored');
    const {root: doc} = await cdp('DOM.getDocument');
    const {nodeId} = await cdp('DOM.querySelector', {nodeId: doc.nodeId, selector: '#files-input'});
    await cdp('DOM.setFileInputFiles', {nodeId, files: [join(data, 'proj', 'main.c'), join(data, 'proj', 'broken.c'), join(data, 'proj', 'notes.txt')]});
    await wait(async () => /broken\.c/.test(await text('file-list')), 'files added');
    assert.match(await text('files-note'), /Ignored files: 1/);
    // headers come from a folder in the real flow; add it through the new-file path with a nested name instead
    await click('new-file');
    await ev("(()=>{const i=document.getElementById('file-name');i.value='inc/ctrl.h';i.dispatchEvent(new Event('change'));return true})()");
    assert.match(await text('file-list'), /inc\/ctrl\.h/);
    await ev("document.getElementById('editor').shadowRoot.querySelector('.cm-content').focus();true");
    await ev("(()=>{document.execCommand('selectAll');document.execCommand('insertText',false,'#define KP 2.5f\\n');return true})()");
    await ev("[...document.querySelectorAll('#file-list li')].find(l=>l.textContent.includes('main.c')).querySelector('input[type=radio]').click();true");
    await compileAndWait('none');
    assert.equal(await ev("document.getElementById('errors').hidden"), true, await text('errors'));
    assert.match(await text('facts'), /Hardeningnone/);
  });
  await step('opening a folder keeps relative paths (inc/ctrl.h) and drops the folder name', async () => {
    await ev("[...document.querySelectorAll('#file-list .cw-x')].forEach(b=>b.click());true");
    const {root: doc} = await cdp('DOM.getDocument');
    const {nodeId} = await cdp('DOM.querySelector', {nodeId: doc.nodeId, selector: '#folder-input'});
    await cdp('DOM.setFileInputFiles', {nodeId, files: [join(data, 'proj')]});
    await wait(async () => /inc\/ctrl\.h/.test(await text('file-list')), 'folder files added');
    const names = await ev("[...document.querySelectorAll('#file-list .cw-pick')].map(b=>b.textContent).join(',')");
    assert.equal(names, 'broken.c,inc/ctrl.h,main.c');
  });
  await step('a compile error shows the compiler diagnostics and no result', async () => {
    await ev("[...document.querySelectorAll('#file-list li')].find(l=>l.textContent.includes('broken.c')).querySelector('input[type=radio]').click();true");
    await compileAndWait('none');
    assert.equal(await ev("document.getElementById('result').hidden"), true); assert.match(await text('errors'), /compiler reported errors/);
  });
  if (process.env.EEVL_SHOTS) {
    await mkdir(process.env.EEVL_SHOTS, {recursive: true});
    await ev("[...document.querySelectorAll('#file-list li')].find(l=>l.textContent.includes('main.c')).querySelector('input[type=radio]').click();true");
    await compileAndWait('none'); await ev('window.scrollTo(0,0);true');
    for (const [name, w, h, mobile] of [['desktop', 1100, 1500, false], ['celular', 390, 2200, true]]) {
      await cdp('Emulation.setDeviceMetricsOverride', {width: w, height: h, deviceScaleFactor: 1, mobile}); await sleep(400);
      await writeFile(join(process.env.EEVL_SHOTS, `c-wasm-${name}.png`), Buffer.from((await cdp('Page.captureScreenshot', {format: 'png'})).data, 'base64'));
    }
  }
  await step('Portuguese interface texts', async () => {
    await ev("(()=>{const s=document.getElementById('language');s.value='pt-BR';s.dispatchEvent(new Event('change'));return true})()");
    await wait(async () => /Compilador C/.test(await text('s1').then(() => ev("document.querySelector('h1').textContent"))), 'pt title');
    assert.equal(await text('compile'), 'Compilar');
  });
  await step('no console errors, no CSP violations', async () => { assert.deepEqual(consoleErrors, []); });
  failed = results.some(([ok]) => !ok);
  console.log(`Browser: ${(await json('/json/version')).Browser}; ${results.filter(([ok]) => ok).length}/${results.length} passed`);
} catch (e) { failed = true; console.error(e); }
finally { socket?.close(); child.kill(); server.close(); await sleep(200); await rm(profile, {recursive: true, force: true}).catch(() => {}); await rm(data, {recursive: true, force: true}).catch(() => {}); }
process.exit(failed ? 1 : 0);
