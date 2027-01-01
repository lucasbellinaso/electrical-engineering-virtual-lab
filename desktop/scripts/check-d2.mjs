// Check of EEVL Desktop D2: the Launcher. The real Electron runtime opens the portal of the installed package as the
// Launcher, with a fresh profile and no network: the real catalogue (data/simulators.json) with the state of each
// application (installed or online), search and the three languages, with no file missing; an installed application opens
// in a window of its own; an online one opens the site in a separate session without any privileged channel; the
// privileged channel answers only the top frame of the Launcher.
// Usage: node desktop/scripts/build-package.mjs fast-sim && xvfb-run -a node desktop/scripts/check-d2.mjs [--expect-no-network]
// (network removed as in check-d1.mjs). Writes artifacts/desktop/d2-report.json.
import assert from 'node:assert/strict';
import {mkdir, mkdtemp, readFile, rm, writeFile} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join, resolve} from 'node:path';
import {attachPage, defaultPackage, launch, networkReachable, readReport, repo, sleep} from './lib/harness.mjs';

const expectNoNetwork = process.argv.includes('--expect-no-network');
const results = [];
const pass = (name, detail = '') => { results.push({name, ok: true, detail}); console.log(`PASS  ${name}${detail ? `: ${detail}` : ''}`); };
const work = await mkdtemp(join(tmpdir(), 'eevl-desktop-d2-'));
const reportFile = join(work, 'report.jsonl');
const manifest = JSON.parse(await readFile(join(defaultPackage, 'eevl-package.json'), 'utf8'));
const installed = (manifest.apps ?? [{id: manifest.app}]).map(a => a.id);
const catalog = JSON.parse(await readFile(resolve(repo, 'data/simulators.json'), 'utf8')).filter(s => s.status === 'available');
const site = JSON.parse(await readFile(resolve(repo, 'data/citation.json'), 'utf8')).platform.siteUrl;
const summary = {date: new Date().toISOString(), installed, catalog: catalog.length, platform: `${process.platform}-${process.arch}`, checks: results};
let app;
try {
  summary.network = (await networkReachable()) ? 'reachable' : 'unreachable';
  if (expectNoNetwork) assert.equal(summary.network, 'unreachable', 'the machine can still reach the internet: run inside `unshare -n`');
  console.log(`Network of the machine: ${summary.network}`);
  await writeFile(reportFile, '');
  const launchedAt = performance.now();
  app = launch({profile: join(work, 'profile'), reportFile});
  const launcher = await attachPage(app, url => url === 'eevl://local/index.html', 'Launcher');
  const {ev, wait, send, navigate} = launcher;
  const cards = "document.querySelectorAll('.sim-card[data-desktop-state]').length";
  await wait(`${cards}===${catalog.length}`, 'Launcher with the catalogue', 30000);
  summary.startupMs = Math.round(performance.now() - launchedAt);
  const states = await ev("Object.fromEntries([...document.querySelectorAll('.sim-card[data-desktop-state]')].map(c=>[c.dataset.desktopId,c.dataset.desktopState]))");
  for (const s of catalog) assert.equal(states[s.id], installed.includes(s.id) ? 'local' : 'online', s.id);
  pass('Launcher opens without network with the real catalogue', `${catalog.length} applications, ${installed.length} installed (${installed.join(', ')}), ${summary.startupMs} ms`);

  // Languages: the catalogue and the states are translated (portal dictionaries).
  const expected = {en: ['Installed', 'Open online'], 'pt-BR': ['Instalado', 'Abrir online'], es: ['Instalado', 'Abrir en línea']};
  for (const [lang, [local, online]] of Object.entries(expected)) {
    await send('Page.addScriptToEvaluateOnNewDocument', {source: `try{localStorage.setItem('eevl-language','${lang}')}catch{}`});
    await navigate('eevl://local/index.html');
    await wait(`document.documentElement.lang===${JSON.stringify(lang)} && ${cards}===${catalog.length}`, `Launcher in ${lang}`);
    const seen = await ev("({local:document.querySelector('.sim-card[data-desktop-state=local] .desktop-state')?.textContent,online:document.querySelector('.sim-card[data-desktop-state=online] .open-link')?.textContent.trim()})");
    assert.ok(seen.local.startsWith(local), `${lang}: ${seen.local}`);
    assert.ok(seen.online.startsWith(online), `${lang}: ${seen.online}`);
  }
  // Search of the portal still works on the local catalogue.
  await ev("const s=document.querySelector('#search');s.value='FastSim';s.dispatchEvent(new Event('input'));true");
  await wait("document.querySelectorAll('.sim-card').length>=1 && [...document.querySelectorAll('.sim-card')].every(c=>c.dataset.desktopId)", 'search');
  assert.ok(await ev("[...document.querySelectorAll('.sim-card')].some(c=>c.dataset.desktopId==='fast-sim')"));
  pass('languages and search', 'states in en, pt-BR and es; search of the portal on the local catalogue');

  // Installed application: its own window, without opener, from the package.
  await ev("document.querySelector('#search').value='';document.querySelector('#search').dispatchEvent(new Event('input'));true");
  await wait(`${cards}===${catalog.length}`, 'catalogue again');
  await ev("document.querySelector('.sim-card[data-desktop-id=fast-sim] .open-link').click();true");
  const fast = await attachPage(app, url => url.startsWith('eevl://local/experiments/fast-sim/index.html'), 'FastSim window from the Launcher');
  await fast.wait("document.documentElement.dataset.ready==='1'", 'FastSim ready', 60000);
  assert.equal(await fast.ev('window.opener'), null);
  assert.equal(await ev('location.href'), 'eevl://local/index.html', 'the Launcher stays');
  pass('installed application opens in a window of its own', 'FastSim from the package, no opener, the Launcher stays open');

  // Online application: the site in a separate session, no preload, no local files.
  const onlineId = catalog.find(s => !installed.includes(s.id)).id;
  const onlinePath = catalog.find(s => s.id === onlineId).path;
  await ev(`document.querySelector('.sim-card[data-desktop-id=${onlineId}] .open-link').click();true`);
  const online = await attachPage(app, url => url.startsWith(site) || url.startsWith('chrome-error://'), 'online window');
  await sleep(1500);
  const onlineEvents = (await readReport(reportFile)).filter(e => e.type === 'online');
  assert.deepEqual(onlineEvents.map(e => e.url), [new URL(onlinePath, site).href], 'address from the catalogue of the package');
  assert.equal(await online.ev('typeof window.eevlDesktop'), 'undefined');
  assert.equal(await online.ev("fetch('eevl://local/index.html').then(()=>'read',()=>'refused')"), 'refused');
  summary.online = {id: onlineId, url: onlineEvents[0].url, loaded: (await online.ev('location.href')).startsWith(site)};
  pass('online application opens the site apart', `${onlineId} at ${onlineEvents[0].url}; no desktop API, no local files${summary.network === 'unreachable' ? ' (no network here, so the page itself does not load)' : ''}`);

  // The privileged channel: only the top frame of the Launcher, only installed or catalogued ids.
  assert.equal(await ev(`eevlDesktop.openApp(${JSON.stringify(onlineId)}).then(()=>'opened',()=>'refused')`), 'refused', 'an application that is not installed');
  for (const id of ['../x', 'fast-sim/../../etc', '', 'x'.repeat(200)]) assert.equal(await ev(`eevlDesktop.openApp(${JSON.stringify(id)}).then(()=>'opened',()=>'refused')`), 'refused', id);
  assert.equal(await ev("eevlDesktop.openOnline('not-in-the-catalogue').then(()=>'opened',()=>'refused')"), 'refused');
  assert.equal(await fast.ev(`eevlDesktop.openOnline(${JSON.stringify(onlineId)}).then(()=>'opened',()=>'refused')`), 'refused', 'an application window cannot open windows');
  // A frame with an opaque origin (how imported content must be shown) cannot reach the Launcher's API.
  assert.equal(await ev("(async()=>{const f=document.createElement('iframe');f.sandbox='allow-scripts';f.srcdoc='<script>try{parent.eevlDesktop.openApp(\"fast-sim\");parent.postMessage(\"reached\",\"*\")}catch(e){parent.postMessage(\"blocked\",\"*\")}<\\/script>';const r=new Promise(ok=>addEventListener('message',e=>ok(e.data),{once:true}));document.body.append(f);const v=await r;f.remove();return v})()"), 'blocked');
  // A frame of the same origin shares the page (the web platform allows it); recorded, see docs/EEVL-DESKTOP-D2.md.
  summary.sameOriginFrameSeesApi = await ev("(async()=>{const f=document.createElement('iframe');f.srcdoc='<p>x</p>';document.body.append(f);await new Promise(r=>f.onload=r);const v=typeof f.contentWindow.eevlDesktop+'/'+typeof f.contentWindow.parent.eevlDesktop;f.remove();return v})()");
  const windows = (await app.cdp.send('Target.getTargets')).targetInfos.filter(t => t.type === 'page').length;
  assert.equal(windows, 3, 'Launcher, FastSim and the online window; refused calls opened nothing');
  pass('privileged channel', 'only the Launcher opens windows, only installed or catalogued ids, opaque frames blocked, application windows refused');

  await sleep(2500);
  const events = await readReport(reportFile);
  const misses = events.filter(e => e.type === 'miss'), blocked = events.filter(e => e.type === 'blocked' && !e.url.startsWith(site));
  summary.misses = misses.map(e => e.path ?? e.url);
  summary.blocked = blocked.map(e => e.url);
  assert.deepEqual(summary.misses, [], 'files the Launcher asked for that the package lacks');
  assert.deepEqual(summary.blocked, [], 'requests to the network from the local windows');
  const metrics = events.filter(e => e.type === 'metrics').at(-1);
  summary.memory = metrics ? {peakMiB: Math.round(metrics.peakKB / 1024), lastMiB: Math.round(metrics.workingSetKB / 1024), windows: metrics.windows, processes: metrics.processes} : null;
  pass('nothing outside the package was needed', 'thumbnails, portal and catalogue all from the package; no network from local windows');
  summary.ok = true;
} catch (error) {
  summary.ok = false;
  summary.error = String(error?.stack || error);
  if (app) summary.log = app.log().slice(-4000);
  console.error(`FAIL  ${error?.message || error}`);
  if (app) console.error(app.log().slice(-3000));
  process.exitCode = 1;
} finally {
  if (app) { app.child.kill(); await app.exited; }
  await mkdir(resolve(repo, 'artifacts/desktop'), {recursive: true});
  await writeFile(resolve(repo, 'artifacts/desktop/d2-report.json'), JSON.stringify(summary, null, 2) + '\n');
  await rm(work, {recursive: true, force: true}).catch(() => {});
  if (summary.ok) console.log(`\nD2: ok. Launcher ready in ${summary.startupMs} ms; memory with 3 windows ${summary.memory?.lastMiB} MiB (peak ${summary.memory?.peakMiB}). Report: artifacts/desktop/d2-report.json`);
}
