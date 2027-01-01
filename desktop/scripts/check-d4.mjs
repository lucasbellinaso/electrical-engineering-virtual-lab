// Check of EEVL Desktop D4 in the real Electron runtime, with a fresh profile and no network: a model given on the command
// line (a file association or shortcut) opens in FastSim; a second start with another file goes to the running runtime
// (one runtime, a new window); the presenter's projection opens as a window of the package with the size the page asks;
// screen placement is granted to local pages only; and the File System Access API is there for the applications' folder
// and save dialogs (the permission rules themselves are tested in tests/desktop-host-rules.test.mjs).
// Usage: node desktop/scripts/build-package.mjs fast-sim && xvfb-run -a node desktop/scripts/check-d4.mjs [--expect-no-network]
import assert from 'node:assert/strict';
import {copyFile, mkdir, mkdtemp, rm, writeFile} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join, resolve} from 'node:path';
import {attachPage, launch, networkReachable, readReport, repo, sleep} from './lib/harness.mjs';

const expectNoNetwork = process.argv.includes('--expect-no-network');
const results = [];
const pass = (name, detail = '') => { results.push({name, ok: true, detail}); console.log(`PASS  ${name}${detail ? `: ${detail}` : ''}`); };
const work = await mkdtemp(join(tmpdir(), 'eevl-desktop-d4-'));
const summary = {date: new Date().toISOString(), platform: `${process.platform}-${process.arch}`, checks: results};
let app, second;
try {
  summary.network = (await networkReachable()) ? 'reachable' : 'unreachable';
  if (expectNoNetwork) assert.equal(summary.network, 'unreachable', 'the machine can still reach the internet: run inside `unshare -n`');
  const reportFile = join(work, 'report.jsonl'), profile = join(work, 'profile');
  await writeFile(reportFile, '');
  // Two models in a folder of the user, with names that say which is which.
  const first = join(work, 'my models', 'antiwindup-aula.evlm'), other = join(work, 'my models', 'buck-aula.evlm');
  await mkdir(join(work, 'my models'), {recursive: true});
  await copyFile(resolve(repo, 'experiments/fast-sim/examples/anti-windup.evlm'), first);
  await copyFile(resolve(repo, 'experiments/fast-sim/examples/buck-live.evlm'), other);

  app = launch({profile, reportFile, files: [first]});
  const fast = await attachPage(app, url => url.startsWith('eevl://local/experiments/fast-sim/index.html'), 'FastSim opened for the file');
  await fast.wait("document.documentElement.dataset.ready==='1'", 'FastSim ready', 60000);
  await fast.wait("document.body.innerText.includes('antiwindup-aula')", 'the model of the command line in a tab', 20000);
  assert.equal(await fast.ev("window.eevlDesktop.launchFiles().then(f=>f.length)"), 0, 'a file is given once');
  pass('file given by the system opens in FastSim', 'antiwindup-aula.evlm from a folder of the user, in a tab; given once');

  // A second start with another file: the running runtime opens it; the second process leaves.
  second = launch({profile, reportFile: join(work, 'second.jsonl'), files: [other]});
  const code = await Promise.race([second.exited, sleep(20000).then(() => 'timeout')]);
  assert.notEqual(code, 'timeout', 'the second start hands over and leaves');
  second = null;
  const fast2 = await attachPage(app, url => url.startsWith('eevl://local/experiments/fast-sim/index.html') && url !== fast.target.url || false, 'second FastSim window', 5000)
    .catch(async () => {
      // both windows have the same address: take the newest page that is not the first one
      const pages = (await app.cdp.send('Target.getTargets')).targetInfos.filter(t => t.type === 'page' && t.targetId !== fast.target.targetId && t.url.startsWith('eevl://local/experiments/fast-sim/'));
      assert.equal(pages.length, 1, 'one new window for the second file');
      return attachPage(app, url => url === pages[0].url && true, 'second FastSim window');
    });
  const pages = (await app.cdp.send('Target.getTargets')).targetInfos.filter(t => t.type === 'page' && t.url.startsWith('eevl://local/experiments/fast-sim/'));
  assert.equal(pages.length, 2);
  const newest = pages.find(t => t.targetId !== fast.target.targetId);
  const {sessionId} = await app.cdp.send('Target.attachToTarget', {targetId: newest.targetId, flatten: true});
  const evNew = async expression => (await app.cdp.send('Runtime.evaluate', {expression, returnByValue: true, awaitPromise: true}, sessionId)).result.value;
  for (let i = 0; i < 200 && !(await evNew("document.body.innerText.includes('buck-aula')").catch(() => false)); i++) await sleep(100);
  assert.equal(await evNew("document.body.innerText.includes('buck-aula')"), true);
  void fast2;
  pass('second start goes to the running runtime', 'buck-aula.evlm opened in a new FastSim window of the same runtime');

  // Presenter: the projection is a window of the package, with the size the page asked (not the runtime's default).
  await fast.ev("window.open('help.html','eevl-size-check','popup=yes,width=801,height=602')&&true");
  const sized = await attachPage(app, url => url.startsWith('eevl://local/experiments/fast-sim/help.html'), 'window with the size asked');
  await sized.wait('document.readyState==="complete"', 'sized window');
  const size = await sized.ev('({w:outerWidth,h:outerHeight})');
  assert.ok(Math.abs(size.w - 801) <= 2 && Math.abs(size.h - 602) <= 40, `size ${size.w}x${size.h}`);
  await sized.close();
  const before = (await app.cdp.send('Target.getTargets')).targetInfos.filter(t => t.type === 'page').length;
  await fast.ev("document.getElementById('presenter-btn').click();true");
  let projection;
  for (let i = 0; i < 100 && !projection; i++) {
    projection = (await app.cdp.send('Target.getTargets')).targetInfos.find(t => t.type === 'page' && t.url.startsWith('eevl://local/') && /[?&]session=/.test(t.url));
    if (!projection) await sleep(100);
  }
  assert.ok(projection, 'projection window');
  assert.notEqual(projection.targetId, fast.target.targetId);
  summary.pagesBefore = before;
  summary.pagesAfter = (await app.cdp.send('Target.getTargets')).targetInfos.filter(t => t.type === 'page').map(t => t.url.replace(/session=[^&]+/, 'session=…'));
  summary.projection = projection.url.replace(/session=[^&]+/, 'session=…');
  pass('presenter projection opens as a window of the package', summary.projection);

  // Screen placement (Window Management API) for local pages; the File System Access API exists for the folder panels.
  assert.equal(await fast.ev("navigator.permissions.query({name:'window-management'}).then(p=>p.state)"), 'granted');
  assert.equal(await fast.ev("typeof window.getScreenDetails==='function'?window.getScreenDetails().then(d=>d.screens.length>0):false"), true);
  assert.deepEqual(await fast.ev("[typeof showDirectoryPicker,typeof showSaveFilePicker,typeof showOpenFilePicker]"), ['function', 'function', 'function']);
  pass('placement of the projection and file dialogs available', 'window-management granted to local pages, getScreenDetails answers; File System Access API present');

  await sleep(2500);
  const events = await readReport(reportFile);
  assert.deepEqual(events.filter(e => e.type === 'miss').map(e => e.path), []);
  assert.deepEqual(events.filter(e => e.type === 'blocked').map(e => e.url), []);
  assert.equal(events.filter(e => e.type === 'launch-file').length, 2);
  pass('nothing outside the package was needed', 'no missing file, no network');
  summary.ok = true;
} catch (error) {
  summary.ok = false;
  summary.error = String(error?.stack || error);
  if (app) summary.log = app.log().slice(-4000);
  console.error(`FAIL  ${error?.message || error}`);
  if (app) console.error(app.log().slice(-3000));
  process.exitCode = 1;
} finally {
  for (const p of [second, app]) if (p) { p.child.kill(); await p.exited; }
  await mkdir(resolve(repo, 'artifacts/desktop'), {recursive: true});
  await writeFile(resolve(repo, 'artifacts/desktop/d4-report.json'), JSON.stringify(summary, null, 2) + '\n');
  await rm(work, {recursive: true, force: true}).catch(() => {});
  if (summary.ok) console.log('\nD4: ok. Report: artifacts/desktop/d4-report.json');
}
