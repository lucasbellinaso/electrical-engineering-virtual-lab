// Development only: real-Chrome test of experiments/ai-connection/ (CDP): project folder read/write through the real page runner.
// Usage: node scripts/check-ai-connection-browser.mjs   (Node 22, Chrome/Chromium; CHROME=/path, EEVL_CHROME_NO_SANDBOX=1 when root)
// Needs Node 22 and Chrome/Chromium (CHROME=/path, default /usr/bin/google-chrome; EEVL_CHROME_NO_SANDBOX=1 when root).
import http from 'node:http';
import assert from 'node:assert/strict';
import {spawn} from 'node:child_process';
import {mkdtemp, readFile, realpath, rm, writeFile} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {resolve, join, relative, isAbsolute, extname} from 'node:path';
import {fileURLToPath} from 'node:url';

const root = await realpath(fileURLToPath(new URL('../', import.meta.url)));
const mime = {'.html': 'text/html', '.js': 'text/javascript', '.mjs': 'text/javascript', '.json': 'application/json', '.css': 'text/css', '.svg': 'image/svg+xml'};
const arg = (n) => process.argv.find((a) => a.startsWith('--' + n + '='))?.slice(n.length + 3);
const server = http.createServer(async (req, res) => {
  try {
    const p = decodeURIComponent(new URL(req.url, 'http://x').pathname);
    const file = await realpath(resolve(root, '.' + (p.endsWith('/') ? p + 'index.html' : p)));
    const rel = relative(root, file); if (rel.startsWith('..') || isAbsolute(rel)) throw Error('outside');
    res.writeHead(200, {'content-type': (mime[extname(file)] || 'application/octet-stream') + '; charset=utf-8', 'cache-control': 'no-store'}).end(await readFile(file));
  } catch { res.writeHead(404).end(); }
});
const listen = (s) => new Promise((r) => s.listen(0, '127.0.0.1', () => r(s.address().port)));
const port = await listen(server), probe = http.createServer(), debugPort = await listen(probe);
await new Promise((r) => probe.close(r));
const profile = await mkdtemp(join(tmpdir(), 'eevl-ce-'));
const args = ['--headless=new', '--disable-gpu', '--no-first-run', '--disable-extensions', `--remote-debugging-port=${debugPort}`, `--user-data-dir=${profile}`, 'about:blank'];
if (process.env.EEVL_CHROME_NO_SANDBOX === '1') args.unshift('--no-sandbox');
const child = spawn(process.env.CHROME || '/usr/bin/google-chrome', args, {stdio: 'ignore'});
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const json = async (p) => (await fetch(`http://127.0.0.1:${debugPort}${p}`)).json();
async function wait(fn, label, timeout = 20000) {
  const until = Date.now() + timeout; let last;
  while (Date.now() < until) { try { const v = await fn(); if (v) return v; } catch (e) { last = e; } await sleep(50); }
  throw Error(`${label}: timeout${last ? ': ' + last.message : ''}`);
}
let socket, seq = 0; const pending = new Map(); const consoleErrors = [];
const cdp = (method, params = {}) => new Promise((resolve, reject) => { const id = ++seq; pending.set(id, {resolve, reject}); socket.send(JSON.stringify({id, method, params})); });
const results = [];
const only = arg('only');   // --only=<text>: run just the steps whose name contains it (steps that need an earlier step's state may then fail)
const step = async (name, fn) => { if (only && !name.includes(only)) return; try { await fn(); results.push([true, name]); console.log('PASS  ' + name); } catch (e) { results.push([false, name]); console.log('FAIL  ' + name + ': ' + e.message); } };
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
    if (m.method === 'Log.entryAdded' && m.params.entry.level === 'error') consoleErrors.push('log: ' + m.params.entry.text + ' ' + (m.params.entry.url ?? ''));
  };
  const ev = async (expression) => {
    const r = await cdp('Runtime.evaluate', {expression, returnByValue: true, awaitPromise: true, userGesture: true});
    if (r.exceptionDetails) throw Error(r.exceptionDetails.exception?.description || r.exceptionDetails.text);
    return r.result.value;
  };
  await cdp('Page.enable'); await cdp('Runtime.enable'); await cdp('Log.enable');
  await cdp('Emulation.setDeviceMetricsOverride', {width: 1366, height: 900, deviceScaleFactor: 1, mobile: false});

  await cdp('Page.addScriptToEvaluateOnNewDocument', {source: "try{localStorage.setItem('eevl-language','en')}catch{};"
    + "window.showDirectoryPicker=async()=>{const r=await navigator.storage.getDirectory();window.__pickedRoot=r;return r;};"});
  await cdp('Page.navigate', {url: `http://127.0.0.1:${port}/experiments/ai-connection/index.html`});
  await wait(() => ev("document.querySelectorAll('#tool option').length>=3&&document.getElementById('pick-folder')!==null"), 'page ready');
  const run = async (request) => ev(`(async()=>{const R=document.getElementById('result');R.value='';document.getElementById('request').value=${JSON.stringify(JSON.stringify(request))};document.getElementById('run').click();for(let i=0;i<200&&!R.value;i++)await new Promise(r=>setTimeout(r,100));return JSON.parse(R.value)})()`);
  const CSV = 't_s,x_clean,x_noisy\n0.000,0.000000,0.060585\n0.005,0.062791,-0.185714\n0.010,0.125333,0.626087\n0.015,0.187381,0.100000\n';
  const CODE = "M=readmatrix('dados/sinal.csv');t=M(:,1);y=M(:,3);fprintf('n=%d s=%.4f\\n',numel(t),sum(y));writematrix([t y],'saida.csv');figure(1,'Height',65);plot(t,y);exportgraphics(1,'sinais.svg');";

  await step('folder: with nothing chosen the request fails clearly and the status asks for a folder', async () => {
    assert.match(await ev("document.getElementById('folder-status').textContent"), /No folder chosen/);
    const r = await run({tool: 'script-studio.run', input: {code: 'disp(1)', folder: true}});
    assert.equal(r.ok, false); assert.match(r.error, /No project folder selected/);
  });
  await step('folder: pick a folder, readmatrix reads its CSV, outputs (CSV and SVG) are written back and no file content is returned', async () => {
    await ev(`(async()=>{const r=await navigator.storage.getDirectory();for await(const k of r.keys())await r.removeEntry(k,{recursive:true});const d=await r.getDirectoryHandle('dados',{create:true});const f=await d.getFileHandle('sinal.csv',{create:true});const w=await f.createWritable();await w.write(${JSON.stringify(CSV)});await w.close();return true})()`);
    await ev("document.getElementById('pick-folder').click();true");
    await wait(() => ev("/read and write allowed/.test(document.getElementById('folder-status').textContent)"), 'folder chosen');
    const r = await run({tool: 'script-studio.run', input: {code: CODE, folder: true}});
    assert.equal(r.ok, true, JSON.stringify(r));
    assert.match(r.result.console, /n=4 s=0\.6010/); assert.deepEqual(r.result.folder.read, ['dados/sinal.csv']);
    assert.deepEqual(r.result.folder.written.map(w => w.filename).sort(), ['saida.csv', 'sinais.svg']);
    assert.equal(r.result.fileBundle, undefined, 'no file content in the result');
    assert.ok(JSON.stringify(r).length < 3000, 'result stays small');
    const disk = JSON.parse(await ev(`(async()=>{const r=await navigator.storage.getDirectory();const t=async n=>(await (await r.getFileHandle(n)).getFile()).text();const s=await t('sinais.svg');return JSON.stringify({csv:(await t('saida.csv')).split('\\n').length,svgW:/width="83.82mm"/.test(s),svg:s.startsWith('<svg')})})()`));
    assert.equal(disk.csv, 5); assert.ok(disk.svg);
  });
  await step('folder: inline files win over folder files on equal names', async () => {
    const r = await run({tool: 'script-studio.run', input: {folder: true, files: {protocol: 'eevl-files/1', files: [{filename: 'dados/sinal.csv', encoding: 'utf8', content: 't_s,a,b\n1,2,3\n'}]}, code: "M=readmatrix('dados/sinal.csv');disp(size(M));"}});
    assert.equal(r.ok, true, JSON.stringify(r)); assert.match(r.result.console, /1\s+3/);
  });
  await step('folder: without the flag the folder is untouched and files still come back in the result', async () => {
    const r = await run({tool: 'script-studio.run', input: {code: "writematrix([1 2],'x.csv');", fileEncoding: 'utf8'}});
    assert.equal(r.ok, true); assert.equal(r.result.folder, undefined); assert.equal(r.result.fileBundle.files[0].content, '1,2\n');
    assert.equal(await ev("(async()=>{const r=await navigator.storage.getDirectory();try{await r.getFileHandle('x.csv');return true}catch{return false}})()"), false);
  });
  await step('folder: forget button clears the choice', async () => {
    await ev("document.getElementById('forget-folder').click();true");
    await wait(() => ev("/No folder chosen/.test(document.getElementById('folder-status').textContent)"), 'forgotten');
  });
  await step('evlm: the catalog\'s .evlm examples run in the page, the simulation in the FastSim Worker, with the checks evaluated', async () => {
    const catalog = JSON.parse(await ev("fetch('tools.json').then((r)=>r.text())"));
    for (const id of ['evlm.catalog', 'evlm.validate', 'evlm.simulate']) {
      const r = await run(catalog.tools.find((t) => t.id === id).example);
      assert.equal(r.ok, true, `${id}: ${JSON.stringify(r).slice(0, 400)}`);
    }
    const r = await run({tool: 'evlm.simulate', input: {...catalog.tools.find((t) => t.id === 'evlm.simulate').example.input, parameters: {Vin: 12}}});
    assert.equal(r.result.passed, true, JSON.stringify(r.result.checks));
    assert.deepEqual(r.result.checks[0].limit, {min: 11.76, max: 12.24});
    assert.equal(r.result.t.length, 50);
    const bad = await run({tool: 'evlm.validate', input: {text: 'evlm 1\nmodel x\n  netlist\n    R1 = resistr(p=a, n=gnd, R=1)\n  end\nend\n'}});
    assert.equal(bad.ok, false);
    assert.equal(bad.result.problems[0].code, 'E101');
  });
  await step('experimental SEP region tool runs load flow in its Worker', async () => {
    const catalog = JSON.parse(await ev("fetch('tools.json').then((r)=>r.text())"));
    const example = catalog.tools.find(t=>t.id==='fastsim.sep.run').example;
    const r = await run(example);
    assert.equal(r.ok,true,JSON.stringify(r).slice(0,400));
    assert.equal(r.result.result.converged,true);
    assert.ok(Math.abs(r.result.result.buses[1].voltage.re-0.95)<1e-8);
    assert.equal(r.result.metadata.buses[1].V,13800);
  });
  await step('no console errors, no CSP violations', async () => { assert.deepEqual(consoleErrors, []); });
  failed = results.some(([ok]) => !ok);
  console.log(`Browser: ${(await json('/json/version')).Browser}; ${results.filter(([ok]) => ok).length}/${results.length} passed`);
} catch (e) { failed = true; console.error(e); }
finally { socket?.close(); child.kill(); server.close(); await sleep(200); await rm(profile, {recursive: true, force: true}).catch(() => {}); }
process.exit(failed ? 1 : 0);
