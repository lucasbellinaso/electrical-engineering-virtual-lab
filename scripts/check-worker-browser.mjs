// Development only: real browser regression, static subdirectory/offline and optional measurements.
import http from 'node:http';
import { spawn } from 'node:child_process';
import { mkdtemp, readFile, realpath, rm, writeFile, mkdir } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { resolve, join, relative, isAbsolute, extname, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
const root = await realpath(fileURLToPath(new URL('../', import.meta.url)));
const mime = { '.html': 'text/html', '.js': 'text/javascript', '.mjs': 'text/javascript', '.json': 'application/json', '.css': 'text/css', '.svg': 'image/svg+xml' };
let offline = false;
const sparseFixture=process.argv.includes('--sparse');
const foundationFixture=process.argv.includes('--linear-spice');
const mathFixture=process.argv.includes('--math-export');
const server = http.createServer(async (request, response) => {
  if (offline) { request.socket.destroy(); return; }
  try {
    const pathname = decodeURIComponent(new URL(request.url, 'http://localhost').pathname).replace(/^\/subdir\//, '/');
    const file = await realpath(resolve(root, '.' + (pathname.endsWith('/') ? pathname + 'index.html' : pathname)));
    const path = relative(root, file);
    if (path.startsWith('..') || isAbsolute(path)) throw Error('outside root');
    if(sparseFixture||foundationFixture){response.setHeader('Cross-Origin-Opener-Policy','same-origin');response.setHeader('Cross-Origin-Embedder-Policy','require-corp');}
    response.writeHead(200, { 'content-type': (mime[extname(file)] || 'application/octet-stream') + '; charset=utf-8', 'cache-control': 'no-store' }).end(await readFile(file));
  } catch { response.writeHead(404).end(); }
});
const listen = server => new Promise(resolve => server.listen(0, '127.0.0.1', () => resolve(server.address().port)));
const port = await listen(server), probe = http.createServer(), debugPort = await listen(probe);
await new Promise(resolve => probe.close(resolve));
const profile = await mkdtemp(join(tmpdir(), 'eevl-worker-check-'));
const browser = process.env.CHROME || join(process.env['PROGRAMFILES(X86)'] || '', 'Microsoft/Edge/Application/msedge.exe');
const extraArgs=sparseFixture||foundationFixture||mathFixture?['--disable-background-timer-throttling','--disable-renderer-backgrounding','--disable-backgrounding-occluded-windows']:[];
if(process.env.EEVL_CHROME_NO_SANDBOX==='1')extraArgs.push('--no-sandbox');
const child = spawn(browser, ['--headless=new', '--disable-gpu', '--no-first-run', '--disable-extensions', ...extraArgs, `--remote-debugging-port=${debugPort}`, `--user-data-dir=${profile}`, 'about:blank'], { stdio: 'ignore' });
let launchError; child.on('error', error => { launchError = error; });
const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));
const json = async (path, options) => (await fetch(`http://127.0.0.1:${debugPort}${path}`, { ...options, signal: AbortSignal.timeout(5000) })).json();
async function wait(callback, label, timeout = 30000) {
  const until = Date.now() + timeout; let last;
  while (Date.now() < until) {
    if (launchError) throw launchError;
    try { const value = await callback(); if (value) return value; } catch (error) { last = error; }
    await sleep(100);
  }
  throw Error(`${label}: timeout${last ? ': ' + last.message : ''}`);
}
let socket, sequence = 0; const pending = new Map(), events = [];
let cdp;
const failPending = error => {
  for (const task of pending.values()) { clearTimeout(task.timer); task.reject(error); }
  pending.clear();
};
const watchdog = setTimeout(() => {
  console.error('FAIL  browser test exceeded 4-minute watchdog; pending CDP: ' + [...pending.values()].map(t => t.method).join(', '));
  child.kill('SIGKILL');
  server.closeAllConnections();
  process.exit(1);
}, 240000);
try {
  const targets = await wait(async () => json('/json/list'), 'browser');
  socket = new WebSocket(targets.find(target => target.type === 'page').webSocketDebuggerUrl);
  await new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(Error('CDP WebSocket connection timeout')), 10000);
    socket.onopen = () => { clearTimeout(timer); resolve(); };
    socket.onerror = () => { clearTimeout(timer); reject(Error('CDP WebSocket connection failed')); };
    socket.onclose = () => { clearTimeout(timer); reject(Error('CDP WebSocket closed before connection')); };
  });
  socket.onclose = () => failPending(Error('CDP WebSocket closed'));
  socket.onerror = () => failPending(Error('CDP WebSocket error'));
  socket.onmessage = event => { const message = JSON.parse(event.data); if (message.id) { const task = pending.get(message.id); if (!task) return; pending.delete(message.id); clearTimeout(task.timer); message.error ? task.reject(Error(message.error.message)) : task.resolve(message.result); } else events.push(message); };
  cdp = (method, params = {}, timeout = 30000) => new Promise((resolve, reject) => {
    if (socket.readyState !== WebSocket.OPEN) { reject(Error('CDP socket not open: ' + method)); return; }
    const id = ++sequence;
    const timer = setTimeout(() => { pending.delete(id); reject(Error('CDP timeout: ' + method + (params.expression ? ' (' + params.expression.slice(0, 160) + ')' : ''))); }, timeout);
    pending.set(id, { resolve, reject, timer, method });
    try { socket.send(JSON.stringify({ id, method, params })); }
    catch (error) { clearTimeout(timer); pending.delete(id); reject(error); }
  });
  const ev = async expression => {
    const result = await cdp('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true, userGesture: true });
    if (result.exceptionDetails) throw Error(result.exceptionDetails.exception?.description || result.exceptionDetails.text);
    return result.result.value;
  };
  await cdp('Page.enable'); await cdp('Runtime.enable');
  await cdp('Emulation.setDeviceMetricsOverride', { width: 1366, height: 768, deviceScaleFactor: 1, mobile: false });
  await cdp('Page.addScriptToEvaluateOnNewDocument', { source: "window.__controlledAtStart=!!navigator.serviceWorker.controller;localStorage.setItem('eevl-language','en');window.__csp=[];document.addEventListener('securitypolicyviolation',e=>window.__csp.push(e.effectiveDirective));" });
  const base = `http://127.0.0.1:${port}/subdir`;
  const parforFixture=process.argv.includes('--parfor');
  await cdp('Page.bringToFront');
  await cdp('Page.navigate', { url: `${base}/tests/browser/${foundationFixture?'linear-netlist':sparseFixture?'sparse':parforFixture?'script-parfor':mathFixture?'math-export':'worker-tasks'}.html` });
  const checks = await wait(() => ev('window.__workerChecks'), 'Worker fixture',sparseFixture||foundationFixture||parforFixture||mathFixture?120000:30000);
  for (const check of checks) console.log(`${check.passed ? 'PASS' : 'FAIL'}  ${check.name}${check.error ? ': ' + check.error : ''}`);
  if (checks.some(check => !check.passed)) throw Error('Worker fixture failed');
  console.log(`Browser: ${(await json('/json/version')).Browser}`);
  if (!parforFixture&&!sparseFixture&&!foundationFixture&&!mathFixture) {
  if (process.argv.includes('--benchmark')) {
    const result = await ev('window.__workerBenchmark()');
    const path = resolve(root, 'artifacts/worker-benchmark.json');
    const { mkdir } = await import('node:fs/promises'); await mkdir(dirname(path), { recursive: true });
    await writeFile(path, JSON.stringify(result, null, 2) + '\n');
    console.log('Measurements: ' + JSON.stringify(result));
  }
  const ready = () => ev("window.__controlledAtStart && document.querySelectorAll('#samples tr').length===11 && !document.querySelector('#csv').disabled");
  const navigate = async url => { await ev('window.__controlledAtStart=false;true'); await cdp('Page.navigate', { url }); };
  await ev(`navigator.serviceWorker.register(${JSON.stringify(base + '/service-worker.js')},{scope:${JSON.stringify(base + '/')}}).then(()=>navigator.serviceWorker.ready).then(()=>true)`);
  await wait(() => ev('!!navigator.serviceWorker.controller'), 'PWA control before UI');
  for (const lab of ['rl-rc', 'rlc-series-parallel']) {
    await navigate(`${base}/simulators/electrical-circuits/${lab}/`);
    await wait(ready, `${lab} UI after PWA activation`);
    await cdp('Page.bringToFront');
    if (lab === 'rl-rc') {
      await ev("(()=>{const f=document.querySelector('#parameters');f.elements.source.value=9;f.requestSubmit();f.elements.source.value=3;f.requestSubmit()})()");
      await wait(() => ev("(async()=>{const {simulate,presets}=await import('../../../simulators/electrical-circuits/shared/model.js');const expected=simulate({...presets.rc,source:3}).samples.at(-1).vc;return !document.querySelector('#csv').disabled&&document.querySelector('#samples tr:last-child td:nth-child(2)').textContent===new Intl.NumberFormat('en',{maximumSignificantDigits:7}).format(expected)})()"), 'latest source parameters win');
    }
    for (const topology of lab === 'rl-rc' ? ['rl', 'rc'] : ['parallel', 'series']) {
      await ev(`document.querySelector('[data-topology=${topology}]').click();true`);
      await wait(ready, `${topology} result`);
      if (!await ev('window.__csp.length===0')) throw Error('CSP violation');
    }
    console.log(`PASS  ${lab}: UI, replacement runs and topology changes`);
  }
  // Prepare the RC/RL application's actual dependency graph before disconnecting.
  const url = `${base}/simulators/electrical-circuits/rl-rc/`;
  await navigate(url); await wait(ready, 'RC before offline');
  await wait(() => ev("!!document.querySelector('.offline-button')&&!document.querySelector('.offline-button').disabled"), 'offline control');
  await ev("document.querySelector('.offline-button').click();true");
  await wait(() => ev("document.querySelector('.offline-button').dataset.state==='offlineReady'"), 'prepare offline', 60000);
  offline = true;
  await navigate(url); await wait(ready, 'RC without HTTP server');
  await ev("document.querySelector('[data-topology=rl]').click();true"); await wait(ready, 'RL without HTTP server');
  console.log('PASS  shared manager and circuit Worker run offline under a subdirectory');
  const exceptions = events.filter(event => event.method === 'Runtime.exceptionThrown');
  if (exceptions.length) throw Error(JSON.stringify(exceptions.map(event => event.params.exceptionDetails.text)));
  }
  if (parforFixture) {
    await ev(`navigator.serviceWorker.register(${JSON.stringify(base + '/service-worker.js')},{scope:${JSON.stringify(base + '/')}}).then(()=>navigator.serviceWorker.ready).then(()=>true)`);
    await wait(() => ev('!!navigator.serviceWorker.controller'), 'PWA before EEVL Scripts parfor');
    await cdp('Page.navigate', {url:`${base}/experiments/scripts/`});
    await wait(() => ev("window.__controlledAtStart && document.body.dataset.ready==='1' && !!document.querySelector('#cm-host')?.shadowRoot?.querySelector('.cm-editor')"), 'EEVL Scripts parfor UI');
    for (const button of ['run','fast-run']) {
      await ev(`(async()=>{const {EditorView}=await import('../../assets/vendor/codemirror/index.js');const view=EditorView.findFromDOM(document.querySelector('#cm-host').shadowRoot.querySelector('.cm-editor'));view.dispatch({changes:{from:0,to:view.state.doc.length,insert:'y=zeros(1,6); parfor (i=1:6, workers=4); y(i)=i^2; end; disp(sum(y));'}});document.querySelector('#clear').click();document.querySelector('#${button}').click();return true;})()`);
      await wait(()=>ev("document.querySelector('#stop').disabled && /91/.test(document.querySelector('#console').textContent)"),`${button} parfor from editor`);
      console.log(`PASS  ${button}: parfor executes through the EEVL Scripts editor`);
    }
    await wait(()=>ev("!!document.querySelector('.offline-button')&&!document.querySelector('.offline-button').disabled"),'EEVL Scripts offline control');
    await ev("document.querySelector('.offline-button').click();true");
    await wait(()=>ev("document.querySelector('.offline-button').dataset.state==='offlineReady'"),'EEVL Scripts parfor offline preparation',60000);
    offline=true;
    await ev('window.__controlledAtStart=false;true');
    await cdp('Page.navigate',{url:`${base}/experiments/scripts/`});
    await wait(()=>ev("window.__controlledAtStart && document.body.dataset.ready==='1'"),'offline EEVL Scripts reload');
    await ev("document.querySelector('#clear').click();document.querySelector('#fast-run').click();true");
    await wait(()=>ev("document.querySelector('#stop').disabled && /91/.test(document.querySelector('#console').textContent)"),'offline parfor');
    if(!await ev('window.__csp.length===0'))throw Error('EEVL Scripts parfor CSP');
    console.log('PASS  parfor and child runtime resources work offline in a subdirectory');
  }
  if(sparseFixture||foundationFixture){
    const report=await ev(foundationFixture?'window.__linearDCReport':'window.__sparseBenchmark');
    await ev(`navigator.serviceWorker.register(${JSON.stringify(base+'/service-worker.js')},{scope:${JSON.stringify(base+'/')}}).then(()=>navigator.serviceWorker.ready).then(()=>true)`);
    await wait(()=>ev('!!navigator.serviceWorker.controller'),'PWA before sparse offline');
    await ev(`window.__sparsePrepared=false;const channel=new MessageChannel();channel.port1.onmessage=e=>{if(e.data.type==='complete')window.__sparsePrepared=true;else if(e.data.type==='error')window.__sparsePrepared=e.data;};navigator.serviceWorker.controller.postMessage({type:'OFFLINE_PREPARE',id:'script-studio'},[channel.port2]);true`);
    await wait(()=>ev('window.__sparsePrepared===true'),'prepare actual EEVL Scripts offline inventory',60000);
    if(foundationFixture){
      const vendor=JSON.parse(await readFile(resolve(root,'assets/vendor/spice-ts/solver/UPSTREAM.json'),'utf8'));
      const foundation=JSON.parse(await readFile(resolve(root,'assets/vendor/spice-ts/solver/FOUNDATION.json'),'utf8'));
      // the linear lane modules and every module they import (static relative imports, transitively): the lane grows new dependencies
      // (for example laplace-source.js -> rational-tf.js -> core) and each one has to be warmed into the offline cache
      const closure=new Set(),queue=['assets/js/circuits/linear-netlist.js','assets/js/circuits/linear-execution.js','assets/js/circuits/linear-worker.js','assets/js/circuits/dc-sources.js'];
      while(queue.length){
        const p=queue.shift();
        if(closure.has(p))continue;
        closure.add(p);
        const src=await readFile(resolve(root,p),'utf8');
        for(const m of src.matchAll(/(?:^|[;\s])(?:import|export)\b[^'"`;]*?\bfrom\s*['"](\.{1,2}\/[^'"]+)['"]/g))queue.push(resolve('/',p,'..',m[1]).slice(1));
      }
      const paths=[...closure,...[...vendor.emitted,...foundation.emitted].map(f=>'assets/vendor/spice-ts/solver/dist/'+f.path)];
      await ev(`Promise.all(${JSON.stringify(paths.map(p=>base+'/'+p))}.map(async url=>{const r=await fetch(url);if(!r.ok)throw Error(url);await r.arrayBuffer();})).then(()=>true)`);
    }
    offline=true;
    await cdp('Page.navigate',{url:base+'/experiments/scripts/'});
    await wait(()=>ev('document.body.dataset.ready===\'1\''),'fresh offline EEVL Scripts');
    const result=foundationFixture?await ev(`(async()=>{const {solveLinearDC}=await import(${JSON.stringify(base+'/assets/js/circuits/linear-netlist.js')});const {createLinearCircuitExecution}=await import(${JSON.stringify(base+'/assets/js/circuits/linear-execution.js')});const netlist='offline\\nV1 a 0 5\\nR1 a 0 1k';const direct=solveLinearDC(netlist);const lane=createLinearCircuitExecution();try{const worker=await lane.submit({netlist});return [direct.nodes[1].voltage,worker.nodes[1].voltage];}finally{lane.dispose();}})()`):
      await ev(`(async()=>{const {sparseSolve}=await import(${JSON.stringify(base+'/assets/js/core/sparse.js')});return [...sparseSolve({format:'csc',rows:2,cols:2,colPtr:[0,1,2],rowIndex:[0,1],values:[2,4]},[6,8])];})()`);
    if(JSON.stringify(result)!==(foundationFixture?'[5,5]':'[3,2]'))throw Error('offline solver result');
    if(!await ev('window.__csp.length===0'))throw Error('sparse CSP violation');
    const evidence={checks:[...checks,{name:foundationFixture?'fresh document loads numeric netlist, MNA and Worker offline in subdirectory, no CSP violations':'fresh document loads published sparse closure offline in subdirectory, no CSP violations',passed:true}],browser:(await json('/json/version')).Browser,report};
    const output=foundationFixture?'artifacts/linear-dc':'artifacts/sparse-integration';
    await mkdir(resolve(root,output),{recursive:true});
    await writeFile(resolve(root,output,'browser.json'),JSON.stringify(evidence,null,2)+'\n');
    console.log('PASS  fresh document imported '+(foundationFixture?'linear netlist and Worker':'sparse solver')+' with HTTP server disconnected, CSP intact');
  }
  console.log(`${checks.length + (sparseFixture||foundationFixture?1:3)} PASS, 0 FAIL`);
} catch (error) {
  console.error('FAIL  ' + error.message);
  if (cdp) {
    const state = await cdp('Runtime.evaluate', { expression: "JSON.stringify({url:location.href,controlled:window.__controlledAtStart,state:document.querySelector('#state')?.textContent,error:document.querySelector('#error')?.textContent,csp:window.__csp})", returnByValue: true }, 3000).catch(() => null);
    console.error(state?.result?.value || 'No page state');
    console.error(JSON.stringify(events.filter(e => e.method === 'Runtime.exceptionThrown').map(e => e.params.exceptionDetails.exception?.description)));
  }
  process.exitCode = 1;
}
finally {
  offline = false;
  if (cdp) await cdp('Browser.close', {}, 3000).catch(() => {});
  failPending(Error('CDP cleanup'));
  socket?.close();
  if (child.exitCode === null && child.signalCode === null) child.kill('SIGKILL');
  await new Promise(resolve => { server.close(resolve); server.closeAllConnections(); });
  // The profile was created by this process directly under the OS temporary dir.
  if (resolve(dirname(profile)) === resolve(tmpdir())) await rm(profile, { recursive: true, force: true, maxRetries: 8, retryDelay: 200 }).catch(() => {});
  clearTimeout(watchdog);
}
