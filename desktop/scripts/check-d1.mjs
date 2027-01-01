// Check of EEVL Desktop D1: the real Electron runtime opens the installed FastSim package from eevl://local/ with a fresh
// profile and no network, simulates, compiles C to WASM, loads the help in three languages, matches the engine run in Node,
// and keeps the boundaries (no Node in the page, no navigation or window outside the package, no network, no file outside
// the package, a changed package refuses to open). It writes artifacts/desktop/d1-report.json with the measurements.
//
// Usage (Linux, needs a display: xvfb-run):
//   node desktop/scripts/build-package.mjs fast-sim
//   xvfb-run -a node desktop/scripts/check-d1.mjs [--smoke|--full]
// With the network really removed (root only; the runtime then runs as the user named by EEVL_DESKTOP_USER, because
// Chromium's sandbox does not run as root):
//   sudo unshare -n -- sudo -u "$USER" env DISPLAY=$DISPLAY node desktop/scripts/check-d1.mjs --smoke --expect-no-network
// The DevTools protocol runs over a pipe (--remote-debugging-pipe), so the check needs no socket, not even the loopback.
import assert from 'node:assert/strict';
import {spawn} from 'node:child_process';
import {cp, mkdir, mkdtemp, readFile, rm, stat, writeFile} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join, resolve} from 'node:path';
import {fileURLToPath} from 'node:url';

const desktop = resolve(fileURLToPath(new URL('../', import.meta.url)));
const repo = resolve(desktop, '..');
const args = process.argv.slice(2);
const full = args.includes('--full');
const expectNoNetwork = args.includes('--expect-no-network');
const packageDir = resolve(repo, 'artifacts/desktop/packages/fast-sim');
const electronBin = process.env.ELECTRON_BIN || resolve(desktop, 'node_modules/electron/dist', process.platform === 'win32' ? 'electron.exe' : 'electron');
const sleep = ms => new Promise(r => setTimeout(r, ms));
const results = [];
const pass = (name, detail = '') => { results.push({name, ok: true, detail}); console.log(`PASS  ${name}${detail ? `: ${detail}` : ''}`); };

// The network of this process: with --expect-no-network the check refuses to run while the machine can still reach the internet.
async function networkReachable() {
  const {connect} = await import('node:net');
  return new Promise(done => {
    const socket = connect({host: '1.1.1.1', port: 443, timeout: 3000});
    socket.once('connect', () => { socket.destroy(); done(true); });
    socket.once('error', () => done(false));
    socket.once('timeout', () => { socket.destroy(); done(false); });
  });
}

function launch({pkg = packageDir, profile, reportFile}) {
  const env = {...process.env, NODE_OPTIONS: '', EEVL_DESKTOP_REPORT: reportFile, EEVL_DESKTOP_HIDDEN: '1', EEVL_DESKTOP_NO_EXTERNAL: '1'};
  for (const k of ['HTTP_PROXY', 'HTTPS_PROXY', 'http_proxy', 'https_proxy', 'ALL_PROXY', 'NO_PROXY', 'no_proxy']) delete env[k];
  const child = spawn(electronBin, [`--user-data-dir=${profile}`, `--eevl-package=${pkg}`, '--remote-debugging-pipe', desktop],
    {stdio: ['ignore', 'pipe', 'pipe', 'pipe', 'pipe'], env});
  let log = '';
  child.stdout.on('data', d => { log += d; });
  child.stderr.on('data', d => { log += d; });
  const exited = new Promise(done => child.once('exit', code => done(code)));
  return {child, exited, log: () => log};
}

// A minimal DevTools client over the pipe (messages separated by NUL), with flat sessions for the page.
function devtools(child) {
  const write = child.stdio[3], read = child.stdio[4];
  let id = 0, buffer = '';
  const pending = new Map(), listeners = new Set();
  read.setEncoding('utf8');
  read.on('data', chunk => {
    buffer += chunk;
    const parts = buffer.split('\0');
    buffer = parts.pop();
    for (const part of parts) {
      const message = JSON.parse(part);
      if (message.id && pending.has(message.id)) {
        const {resolve: ok, reject} = pending.get(message.id);
        pending.delete(message.id);
        message.error ? reject(Error(message.error.message)) : ok(message.result);
      } else for (const listener of listeners) listener(message);
    }
  });
  const send = (method, params = {}, sessionId) => new Promise((ok, reject) => {
    const requestId = ++id;
    pending.set(requestId, {resolve: ok, reject});
    write.write(JSON.stringify({id: requestId, method, params, ...(sessionId ? {sessionId} : {})}) + '\0');
  });
  return {send, on: listener => listeners.add(listener)};
}

async function readReport(file) {
  const text = await readFile(file, 'utf8').catch(() => '');
  return text.split('\n').filter(Boolean).map(line => JSON.parse(line));
}

const work = await mkdtemp(join(tmpdir(), 'eevl-desktop-d1-'));
const reportFile = join(work, 'report.jsonl');
const profile = join(work, 'profile');
const manifest = JSON.parse(await readFile(join(packageDir, 'eevl-package.json'), 'utf8'));
const summary = {date: new Date().toISOString(), mode: full ? 'full' : 'smoke', package: {app: manifest.app, commit: manifest.commit,
  worktreeClean: manifest.worktreeClean, packageHash: manifest.packageHash, files: manifest.files.length,
  bytes: manifest.files.reduce((s, f) => s + f.size, 0)}, platform: `${process.platform}-${process.arch}`, network: null, checks: results};
let app;
try {
  summary.network = (await networkReachable()) ? 'reachable' : 'unreachable';
  if (expectNoNetwork) assert.equal(summary.network, 'unreachable', 'the machine can still reach the internet: run inside `unshare -n`');
  console.log(`Network of the machine: ${summary.network}`);
  await writeFile(reportFile, '');
  const launchedAt = performance.now();
  app = launch({profile, reportFile});
  const cdp = devtools(app.child);
  const runtimeErrors = [];
  let sessionId = null;
  cdp.on(message => {
    if (message.sessionId !== sessionId) return;
    if (message.method === 'Runtime.exceptionThrown') runtimeErrors.push(message.params.exceptionDetails.exception?.description || message.params.exceptionDetails.text);
    if (message.method === 'Runtime.consoleAPICalled' && message.params.type === 'error') runtimeErrors.push(message.params.args.map(a => a.value || a.description || '').join(' '));
  });
  let target;
  for (let i = 0; i < 200 && !target; i++) {
    if (app.child.exitCode !== null) throw Error(`runtime exited (${app.child.exitCode})\n${app.log()}`);
    target = (await cdp.send('Target.getTargets').catch(() => ({targetInfos: []}))).targetInfos.find(t => t.type === 'page' && t.url.startsWith('eevl://local/'));
    if (!target) await sleep(100);
  }
  assert.ok(target, 'the window of the installed FastSim');
  ({sessionId} = await cdp.send('Target.attachToTarget', {targetId: target.targetId, flatten: true}));
  const send = (method, params) => cdp.send(method, params, sessionId);
  const ev = async expression => {
    const r = await send('Runtime.evaluate', {expression, returnByValue: true, awaitPromise: true, userGesture: true});
    if (r.exceptionDetails) throw Error(r.exceptionDetails.exception?.description || r.exceptionDetails.text);
    return r.result.value;
  };
  const wait = async (expression, label, ms = 30000) => {
    const end = Date.now() + ms;
    while (Date.now() < end) { try { if (await ev(expression)) return; } catch {} await sleep(50); }
    throw Error(`${label}: timed out${runtimeErrors.length ? `\n${runtimeErrors.join('\n')}` : ''}`);
  };
  await send('Runtime.enable');
  await send('Page.enable');
  const navigate = async url => { await send('Page.navigate', {url}); };
  const T = 'window.__fastSimTest';
  await wait("document.documentElement.dataset.ready==='1'", 'first start of the installed FastSim', 60000);
  summary.startupMs = Math.round(performance.now() - launchedAt);
  pass('first start with an empty profile', `${summary.startupMs} ms to a ready FastSim`);
  await sleep(2200);
  const atStart = (await readReport(reportFile)).filter(e => e.type === 'metrics').at(-1);
  summary.memoryAtStartMiB = atStart ? Math.round(atStart.workingSetKB / 1024) : null;

  // --- the installed version is the one running
  const info = await ev('window.eevlDesktop.info()');
  assert.equal(info.commit, manifest.commit);
  assert.equal(info.packageHash, manifest.packageHash);
  assert.equal(await ev('location.origin'), 'eevl://local');
  summary.runtime = info.runtime;
  pass('running package identified', `commit ${info.commit.slice(0, 12)}, package ${info.packageHash.slice(0, 12)}, Electron ${info.runtime.electron}`);
  assert.equal(await ev("document.querySelector('.offline-button')?.dataset.state"), 'offlineDesktop');
  pass('offline control shows the installed package', 'offlineDesktop');

  // --- boundaries of the page
  assert.deepEqual(await ev("[typeof require,typeof process,typeof module,typeof Buffer]"), ['undefined', 'undefined', 'undefined', 'undefined']);
  assert.deepEqual(await ev('Object.keys(window.eevlDesktop).sort()'), ['apiVersion', 'host', 'info', 'installed']);
  assert.equal(await ev("(async()=>{try{await fetch('https://desktop-check.invalid/x');return 'reached'}catch{return 'blocked'}})()"), 'blocked');
  for (const path of ['/desktop/src/main.mjs', '/eevl-package.json', '/%2e%2e/%2e%2e/etc/passwd', '/..%2f..%2fetc%2fpasswd', '/assets/..%5c..%5cetc']) {
    const status = await ev(`fetch(${JSON.stringify(path)}).then(r=>r.status)`);
    assert.ok(status === 403 || status === 404, `${path} answered ${status}`);
  }
  assert.equal(await ev("window.open('https://desktop-check.invalid/window')===null"), true);
  assert.equal(await ev("(async()=>{const f=document.createElement('iframe');document.body.append(f);await new Promise(r=>setTimeout(r,300));const same=typeof f.contentWindow.eevlDesktop;f.src='https://desktop-check.invalid/frame';await new Promise(r=>setTimeout(r,800));let where;try{where=f.contentWindow.location.href}catch{where='cross-origin'}f.remove();return same+'|'+where})()").then(v => v.split('|')[0]), 'undefined');
  assert.equal(await ev("(async()=>{try{await navigator.serviceWorker.register('../../service-worker.js');return 'registered'}catch{return 'refused'}})()"), 'refused');
  assert.equal(await ev("(async()=>{const b=new Blob(['postMessage(6*7)'],{type:'text/javascript'});const w=new Worker(URL.createObjectURL(b));return await new Promise(r=>{w.onmessage=e=>{w.terminate();r(e.data)}})})()"), 42);
  // A second window of the package (the help opens in its own window), kept inside the local origin.
  assert.equal(await ev("window.open('help.html')!==null"), true);
  let helpWindow;
  for (let i = 0; i < 100 && !helpWindow; i++) { helpWindow = (await cdp.send('Target.getTargets')).targetInfos.find(t => t.type === 'page' && t.url.startsWith('eevl://local/experiments/fast-sim/help.html')); if (!helpWindow) await sleep(100); }
  assert.ok(helpWindow, 'help window of the package');
  await cdp.send('Target.closeTarget', {targetId: helpWindow.targetId});
  await ev("location.href='https://desktop-check.invalid/navigate';true");
  await sleep(500);
  assert.ok((await ev('location.href')).startsWith('eevl://local/'), 'navigation outside the package is refused');
  pass('windows and boundaries', 'a second window of the package opens; no Node in the page, minimal preload API, no network, no file outside the package, no window, frame or navigation outside it, no service worker, Blob Worker allowed');

  // --- FastSim: examples, languages, help, C to WASM (same hooks as scripts/check-fastsim-offline-browser.mjs)
  const {EXAMPLES} = await import(new URL('../../experiments/fast-sim/examples.js', import.meta.url).href);
  const RMS_ONLY = new Set(['inverter-pll-pq']);
  const POWER_FLOW = new Set(['distribution-feeder', 'ieee30-gd-faltas', 'swer-line', 'voltage-regulator', 'hvdc-elo-fluxo', 'ieee33-contingencias']);
  const RMS = new Set(['maquina-rede-falta-rms', 'motor-afundamento-rms']);
  const smokeIds = ['rl-pi', 'buck-submodel', 'rectifier-12-pulse', 'pv-generator', 'distribution-feeder', 'maquina-rede-falta-rms', 'inverter-pll-pq'];
  const buses = "document.querySelectorAll('#sep-flow-buses tbody tr').length";
  const problems = [];
  let opened = 0;
  for (const lang of ['en', 'pt-BR', 'es']) {
    await send('Page.addScriptToEvaluateOnNewDocument', {source: `try{localStorage.setItem('eevl-language','${lang}');localStorage.setItem('eevl-theme','light')}catch{}`});
    for (const ex of EXAMPLES) {
      if (!full && !smokeIds.includes(ex.id)) continue;
      if (lang !== 'en' && ex.id !== 'rl-pi') continue;
      runtimeErrors.length = 0;
      await navigate('eevl://local/experiments/fast-sim/index.html?test=1');
      await wait(`!!${T} && document.documentElement.dataset.ready==='1' && document.documentElement.lang===${JSON.stringify(lang)}`, `reload (${lang})`);
      await ev(`${T}.openExample(${JSON.stringify(ex.id)});true`);
      await wait(`${T}.doc.state.components.length>0`, `${ex.id} open`);
      opened++;
      if (RMS_ONLY.has(ex.id)) { console.log(`ok    ${ex.id} [${lang}]: opens (RMS only)`); continue; }
      if (ex.run?.continuous) await ev("document.getElementById('sim-continuous').click();true");
      await ev(`window.__fastSimLastResult=null;${T}.runSimulation();true`);
      if (POWER_FLOW.has(ex.id)) {
        await wait(`!document.querySelector('#run-sim').disabled && ${buses}>0`, `${ex.id} power flow`, 60000);
        console.log(`ok    ${ex.id} [${lang}]: power flow, ${await ev(buses)} buses`);
      } else if (RMS.has(ex.id)) {
        await wait(`!document.querySelector('#run-sim').disabled && ${T}.figures.snapshot().figures.length>0`, `${ex.id} RMS run`, 60000);
        console.log(`ok    ${ex.id} [${lang}]: RMS run, ${await ev(`${T}.figures.snapshot().figures.length`)} figures`);
      } else {
        await wait(`!document.querySelector('#run-sim').disabled && !!window.__fastSimLastResult`, `${ex.id} run`, 90000);
        const r = await ev(`({points:(window.__fastSimLastResult.t||[]).length,figs:${T}.figures.snapshot().figures.length,drawn:document.querySelectorAll('svg *').length})`);
        if (!r.points || !r.figs || !r.drawn) problems.push(`${ex.id} [${lang}]: no result`);
        console.log(`ok    ${ex.id} [${lang}]: ${r.points} points, ${r.figs} figures, ${r.drawn} drawn SVG elements`);
      }
      if (runtimeErrors.length) problems.push(`${ex.id} [${lang}]: ${runtimeErrors[0].slice(0, 300)}`);
    }
  }
  assert.deepEqual(problems, []);
  pass('examples open and simulate', `${opened} openings (${full ? 'every example in English' : 'smoke set'}; RL in pt-BR and es)`);

  // Same engine, same answer: the RL example run in the installed runtime against the engine run by Node from the repository.
  await send('Page.addScriptToEvaluateOnNewDocument', {source: "try{localStorage.setItem('eevl-language','en')}catch{}"});
  await navigate('eevl://local/experiments/fast-sim/index.html?test=1');
  await wait(`!!${T} && document.documentElement.dataset.ready==='1'`, 'reload (regression)');
  await ev(`${T}.openExample('rl-pi');true`);
  await wait(`${T}.doc.state.components.length>0`, 'rl-pi open');
  await ev(`window.__fastSimLastResult=null;${T}.runSimulation();true`);
  await wait(`!document.querySelector('#run-sim').disabled && !!window.__fastSimLastResult`, 'rl-pi run', 60000);
  const desktopRun = await ev("(()=>{const r=window.__fastSimLastResult;return {t:Array.from(r.t),signals:Object.fromEntries(Object.entries(r.signals).map(([k,v])=>[k,Array.from(v)]))}})()");
  const builtModel = await ev(`JSON.parse(JSON.stringify(${T}.buildModel()))`);
  const {runModel} = await import(new URL('../../assets/js/fastsim/runner.js', import.meta.url).href);
  const {makeLoader} = await import(new URL('../../tests/helpers/harness.mjs', import.meta.url).href);
  await mkdir(join(work, 'modules'), {recursive: true});
  const nodeRun = await runModel(builtModel, {}, {loader: makeLoader(join(work, 'modules'))});
  let compared = 0, worst = 0;
  assert.equal(desktopRun.t.length, nodeRun.t.length, 'same number of points');
  for (const [name, values] of Object.entries(desktopRun.signals)) {
    const reference = nodeRun.signals[name];
    if (!reference) continue;
    assert.equal(values.length, reference.length, `${name}: same length`);
    for (let i = 0; i < values.length; i++) {
      const error = Math.abs(values[i] - reference[i]) / Math.max(1, Math.abs(reference[i]));
      worst = Math.max(worst, error);
    }
    compared++;
  }
  assert.ok(compared > 0, 'signals compared');
  assert.ok(worst <= 1e-9, `relative difference ${worst}`);
  summary.regression = {example: 'rl-pi', points: desktopRun.t.length, signals: compared, worstRelativeDifference: worst, tolerance: 1e-9};
  pass('numerical regression against the engine in Node', `rl-pi, ${compared} signals x ${desktopRun.t.length} points, worst relative difference ${worst.toExponential(2)} (tolerance 1e-9)`);

  for (const [lang, expected] of [['en', 'Resistance between two terminals'], ['es', 'Resistencia entre dos terminales'], ['pt-BR', 'Resistência entre dois terminais']]) {
    await send('Page.addScriptToEvaluateOnNewDocument', {source: `try{localStorage.setItem('eevl-language','${lang}')}catch{}`});
    await navigate(`eevl://local/experiments/fast-sim/help.html?l=${lang}`);
    await wait(`location.search==='?l=${lang}'&&document.querySelectorAll('.h-comp').length>10`, `help (${lang})`);
    assert.ok(await ev(`document.getElementById('c-resistor').textContent.includes(${JSON.stringify(expected)})`), `help article in ${lang}`);
  }
  pass('help in en, es and pt-BR');

  const cModel = ['evlm 1', 'model offline_c', '  netlist', '    G = ground(p=gnd)', '    SRC = constant(y=x, value=2)',
    '    C1 = simple_c(inputs={a: x}, outputs={y: yc}, Ts=1e-4)', "    P1 = probe(u=yc, name='yc')", '  end',
    '  simulation = transient(tStop=1e-3, dt=1e-5, decimation=1)', '', '  ```c C1', '  y = 3 * a + 1;', '  ```', 'end', ''].join('\n');
  runtimeErrors.length = 0;
  await navigate('eevl://local/experiments/fast-sim/index.html?test=1');
  await wait(`!!${T} && document.documentElement.dataset.ready==='1'`, 'reload (C)');
  await ev(`window.__fastSimLastResult=null;${T}.openModelText(${JSON.stringify(cModel)},'offline_c.evlm');true`);
  await wait(`${T}.doc.state.components.length>0`, 'C model open');
  await ev(`${T}.runSimulation();true`);
  await wait('!!window.__fastSimLastResult', 'C compiled and run', 90000);
  assert.equal(await ev('(()=>{const y=window.__fastSimLastResult.signals.yc;return y[y.length-1]})()'), 7);
  assert.deepEqual(runtimeErrors, []);
  pass('C compiled to WASM and run in the installed runtime', '3*2+1 = 7');

  // --- what left the local path, and the measurements
  await sleep(2500);
  const events = await readReport(reportFile);
  const blocked = events.filter(e => e.type === 'blocked'), misses = events.filter(e => e.type === 'miss');
  const unexpectedBlocked = blocked.filter(e => !e.url.startsWith('https://desktop-check.invalid/'));
  const negativePaths = new Set(['/desktop/src/main.mjs', '/eevl-package.json', '/%2e%2e/%2e%2e/etc/passwd', '/..%2f..%2fetc%2fpasswd', '/assets/..%5c..%5cetc', '/etc/passwd']);
  const unexpectedMisses = misses.filter(e => !negativePaths.has(e.path));
  summary.blocked = blocked.map(e => e.url);
  summary.misses = misses.map(e => `${e.status ?? ''} ${e.path ?? e.url}`);
  summary.unexpected = {network: unexpectedBlocked.map(e => e.url), missing: unexpectedMisses.map(e => e.path ?? e.url)};
  const metrics = events.filter(e => e.type === 'metrics');
  summary.memory = metrics.length ? {peakMiB: Math.round(metrics.at(-1).peakKB / 1024), lastMiB: Math.round(metrics.at(-1).workingSetKB / 1024), processes: metrics.at(-1).processes} : null;
  summary.packageVerifyMs = events.find(e => e.type === 'package')?.verifyMs ?? null;
  summary.chromiumSandbox = events.find(e => e.type === 'package')?.chromiumSandbox ?? null;
  assert.deepEqual(summary.unexpected.network, [], 'requests to the network from the local path');
  assert.deepEqual(summary.unexpected.missing, [], 'files the application asked for that the package lacks');
  pass('nothing outside the package was needed', `${blocked.length} network requests refused by the runtime and ${misses.length} paths refused, all from the boundary checks`);
  app.child.kill();
  await app.exited;
  app = null;

  // --- a changed installed file: the package refuses to open
  const damaged = join(work, 'damaged');
  await cp(packageDir, damaged, {recursive: true});
  const victim = join(damaged, manifest.entry);
  await writeFile(victim, (await readFile(victim, 'utf8')) + '<!-- changed -->');
  const damagedReport = join(work, 'damaged.jsonl');
  await writeFile(damagedReport, '');
  const second = launch({pkg: damaged, profile: join(work, 'profile-2'), reportFile: damagedReport});
  const code = await Promise.race([second.exited, sleep(30000).then(() => 'timeout')]);
  if (code === 'timeout') second.child.kill();
  assert.equal(code, 3, 'exit code of a damaged package');
  assert.ok((await readReport(damagedReport)).some(e => e.type === 'package-error' && e.message.includes('was changed')));
  pass('damaged package refused', 'a changed file stops the start, nothing is served');

  const runtimeDir = resolve(electronBin, '..');
  const du = async dir => { const {readdir} = await import('node:fs/promises'); let n = 0; for (const e of await readdir(dir, {withFileTypes: true})) { const p = join(dir, e.name); n += e.isDirectory() ? await du(p) : (await stat(p)).size; } return n; };
  summary.runtimeMiB = Math.round(await du(runtimeDir) / 1048576);
  summary.ok = true;
} catch (error) {
  summary.ok = false;
  summary.error = String(error?.stack || error);
  if (app) summary.log = app.log().slice(-4000);
  console.error(`FAIL  ${error?.message || error}`);
  if (app) console.error(app.log().slice(-4000));
  process.exitCode = 1;
} finally {
  if (app) { app.child.kill(); await app.exited; }
  await mkdir(resolve(repo, 'artifacts/desktop'), {recursive: true});
  await writeFile(resolve(repo, 'artifacts/desktop/d1-report.json'), JSON.stringify(summary, null, 2) + '\n');
  await rm(work, {recursive: true, force: true}).catch(() => {});
  if (summary.ok) console.log(`\nD1 ${summary.mode}: ok. Start ${summary.startupMs} ms, memory peak ${summary.memory?.peakMiB} MiB, package ${(summary.package.bytes / 1048576).toFixed(1)} MiB, runtime ${summary.runtimeMiB} MiB. Report: artifacts/desktop/d1-report.json`);
}
