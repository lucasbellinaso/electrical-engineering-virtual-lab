// Check of EEVL Desktop D4 in the real Electron runtime, with a fresh profile and no network: models given on the command
// line (a file association, a shortcut or a terminal, with relative paths and spaces) open in FastSim; a second start,
// even one that arrives while the runtime is still opening, goes to the running runtime with paths resolved in its own
// folder; a missing or too large file gets its own message; the presenter's projection opens as a window of the package
// with the size the page asks; screen placement goes only to an application's own document in its top frame (not to a
// frame, not to another page of the package); and, where xdotool is available, the real system dialogs save and open a
// model (GTK under Xvfb). The permission rules themselves are tested in tests/desktop-host-rules.test.mjs.
// Usage: node desktop/scripts/build-package.mjs fast-sim && xvfb-run -a node desktop/scripts/check-d4.mjs [--expect-no-network]
import assert from 'node:assert/strict';
import {execFileSync, spawnSync} from 'node:child_process';
import {copyFile, mkdir, mkdtemp, readFile, rm, writeFile} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join, resolve} from 'node:path';
import {attachPage, launch, networkReachable, readReport, repo, sleep} from './lib/harness.mjs';

const expectNoNetwork = process.argv.includes('--expect-no-network');
const results = [];
const pass = (name, detail = '') => { results.push({name, ok: true, detail}); console.log(`PASS  ${name}${detail ? `: ${detail}` : ''}`); };
const skip = (name, why) => { results.push({name, ok: null, detail: why}); console.log(`SKIP  ${name}: ${why}`); };
const work = await mkdtemp(join(tmpdir(), 'eevl-desktop-d4-'));
const summary = {date: new Date().toISOString(), platform: `${process.platform}-${process.arch}`, checks: results};
const fastPages = async app => (await app.cdp.send('Target.getTargets')).targetInfos.filter(t => t.type === 'page' && t.url.startsWith('eevl://local/experiments/fast-sim/index.html'));
async function attachTarget(app, target) {
  const {sessionId} = await app.cdp.send('Target.attachToTarget', {targetId: target.targetId, flatten: true});
  return async expression => (await app.cdp.send('Runtime.evaluate', {expression, returnByValue: true, awaitPromise: true, userGesture: true}, sessionId)).result.value;
}
// The FastSim windows whose page text mentions each name (one window per file).
async function windowsShowing(app, names, ms = 30000) {
  const end = Date.now() + ms, found = new Map();
  while (Date.now() < end && found.size < names.length) {
    for (const page of await fastPages(app)) {
      if ([...found.values()].includes(page.targetId)) continue;
      const ev = await attachTarget(app, page);
      const text = await ev('document.body?.innerText ?? ""').catch(() => '');
      for (const name of names) if (!found.has(name) && text.includes(name)) { found.set(name, page.targetId); break; }
    }
    if (found.size < names.length) await sleep(200);
  }
  assert.deepEqual([...found.keys()].sort(), [...names].sort(), 'a window for each file');
  return found;
}
let app, second;
try {
  summary.network = (await networkReachable()) ? 'reachable' : 'unreachable';
  if (expectNoNetwork) assert.equal(summary.network, 'unreachable', 'the machine can still reach the internet: run inside `unshare -n`');
  const reportFile = join(work, 'report.jsonl'), profile = join(work, 'profile');
  await writeFile(reportFile, '');
  // Models in folders of the user, with spaces, given by relative paths from two different folders.
  const models = join(work, 'my models'), elsewhere = join(work, 'other folder');
  await mkdir(models, {recursive: true}); await mkdir(elsewhere, {recursive: true});
  await copyFile(resolve(repo, 'experiments/fast-sim/examples/anti-windup.evlm'), join(models, 'antiwindup aula.evlm'));
  await copyFile(resolve(repo, 'experiments/fast-sim/examples/buck-live.evlm'), join(models, 'buck-aula.evlm'));

  // First start from the models' folder (a terminal: `eevl-desktop "antiwindup aula.evlm"`), held while it opens; a second
  // start from another folder arrives before it is ready and must not be lost.
  // The dialogs below are GTK's own: a portal version no system has keeps Chromium from looking for the desktop portal,
  // which the CI runners do not run.
  app = launch({profile, reportFile, files: ['antiwindup aula.evlm'], cwd: models, env: {EEVL_DESKTOP_TEST_HOLD_MS: '3000'}, extra: ['--xdg-portal-required-version=99']});
  await sleep(800);
  second = launch({profile, reportFile: join(work, 'second.jsonl'), files: [join('..', 'my models', 'buck-aula.evlm')], cwd: elsewhere});
  const code = await Promise.race([second.exited, sleep(20000).then(() => 'timeout')]);
  assert.notEqual(code, 'timeout', 'the second start hands over and leaves');
  second = null;
  const fast = await attachPage(app, url => url.startsWith('eevl://local/experiments/fast-sim/index.html'), 'FastSim opened for a file', 30000);
  await fast.wait("document.documentElement.dataset.ready==='1'", 'FastSim ready', 60000);
  const windows = await windowsShowing(app, ['antiwindup aula', 'buck-aula']);
  let events = await readReport(reportFile);
  assert.ok(events.some(e => e.type === 'second-instance' && e.queued === true && e.files === 1), 'the second start arrived while opening and waited');
  const firstEv = await attachTarget(app, (await fastPages(app)).find(t => t.targetId === windows.get('antiwindup aula')));
  assert.equal(await firstEv('window.eevlDesktop.launchFiles().then(f=>f.length)'), 0, 'a file is given once');
  pass('files given by a terminal open in FastSim', 'relative paths with spaces, each resolved in the folder of its own start; a second start during the opening waited and opened; given once');

  // Per-file answers: a missing file and one over the limit each get their message; the limit is the editor's.
  await writeFile(join(models, 'big.evlm'), Buffer.alloc(24 * 1048576 + 1, 0x20));
  second = launch({profile, reportFile: join(work, 'third.jsonl'), files: ['missing.evlm', 'big.evlm'], cwd: models});
  await Promise.race([second.exited, sleep(20000)]);
  second = null;
  await windowsShowing(app, ['missing.evlm', 'big.evlm']);
  const info = await fast.ev('window.eevlDesktop.info()');
  const editorLimit = await fast.ev("import('/experiments/fast-sim/model-core.js').then(m=>m.MAX_FILE_BYTES)");
  assert.equal(info.launchLimit, editorLimit, 'the host reads up to the limit of the FastSim editor');
  pass('missing and too large files', `each in its own window with its message; limit ${editorLimit / 1048576} MiB, the same as the editor's Open`);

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

  // Screen placement: the application's own document in its top frame; not a frame inside it, not another page.
  assert.equal(await fast.ev("navigator.permissions.query({name:'window-management'}).then(p=>p.state)"), 'granted');
  assert.equal(await fast.ev("typeof window.getScreenDetails==='function'?window.getScreenDetails().then(d=>d.screens.length>0):false"), true);
  await fast.ev("new Promise(r=>{const f=document.createElement('iframe');f.id='d4-frame';f.src='help.html';f.onload=()=>r(true);document.body.append(f);})");
  const inFrame = await fast.ev(`(async()=>{const w=document.getElementById('d4-frame').contentWindow;
    const state=(await w.navigator.permissions.query({name:'window-management'})).state;
    const screens=await w.getScreenDetails().then(()=>'granted',e=>e.name);
    return {state,screens,api:typeof w.eevlDesktop};})()`);
  assert.notEqual(inFrame.state, 'granted', 'a frame does not get screen placement');
  assert.notEqual(inFrame.screens, 'granted');
  assert.equal(inFrame.api, 'undefined', 'no desktop API in a frame');
  await fast.ev("window.open('help.html','eevl-other-page','popup=yes,width=700,height=500')&&true");
  const other = await attachPage(app, url => url.startsWith('eevl://local/experiments/fast-sim/help.html'), 'another page of the package');
  await other.wait('document.readyState==="complete"', 'other page');
  assert.notEqual(await other.ev("window.getScreenDetails().then(()=>'granted',e=>e.name)"), 'granted', 'another page of the package does not get screen placement');
  assert.deepEqual(await other.ev('window.eevlDesktop.launchFiles()'), [], 'nothing pending for another page');
  await other.close();
  pass('screen placement only for the application document', `granted to FastSim's top frame; frame: ${inFrame.state}/${inFrame.screens}; help page refused`);

  // The real system dialogs (GTK under Xvfb), driven by xdotool: FastSim saves a model where the person picks and opens one.
  const xdo = (...a) => execFileSync('xdotool', a, {encoding: 'utf8'}).trim();
  if (process.platform !== 'linux' || spawnSync('xdotool', ['version']).status !== 0) skip('real save and open dialogs', 'xdotool is not installed (the CI runner or Windows: tested by hand)');
  else {
    const pick = async (expression, path) => {
      const before = new Set(spawnSync('xdotool', ['search', '--onlyvisible', '--name', '.'], {encoding: 'utf8'}).stdout.split('\n').filter(Boolean));
      fast.send('Runtime.evaluate', {expression, userGesture: true, awaitPromise: false});
      let dialog;
      // GTK may take a while the first time (icon theme, file system monitors without a session bus).
      for (let i = 0; i < 450 && !dialog; i++) {
        await sleep(100);
        dialog = spawnSync('xdotool', ['search', '--onlyvisible', '--name', '.'], {encoding: 'utf8'}).stdout.split('\n').filter(w => w && !before.has(w)).at(-1);
      }
      if (!dialog) spawnSync('import', ['-window', 'root', resolve(repo, 'artifacts/desktop/d4-no-dialog.png')]);   // for the CI artifacts
      assert.ok(dialog, 'the system dialog opened');
      const name = xdo('getwindowname', dialog);
      await sleep(1500);
      xdo('windowfocus', '--sync', dialog);
      if (/save/i.test(name)) { xdo('mousemove', '--window', dialog, '300', '26'); xdo('click', '1'); await sleep(200); xdo('key', '--clearmodifiers', 'ctrl+a'); }
      else { xdo('key', '--clearmodifiers', 'ctrl+l'); await sleep(300); }
      xdo('type', '--delay', '20', path); await sleep(400);
      // The dialog's confirming button (Save or Open) is at its bottom right; Return in the name field does not confirm.
      const geometry = Object.fromEntries(xdo('getwindowgeometry', '--shell', dialog).split('\n').map(l => l.split('=')));
      xdo('mousemove', '--window', dialog, String(Number(geometry.WIDTH) - 50), String(Number(geometry.HEIGHT) - 24)); xdo('click', '1');
      return name;
    };
    const saved = join(elsewhere, 'saved by dialog.evlm');
    const saveName = await pick(`showSaveFilePicker({suggestedName:'x.evlm'}).then(async h=>{const w=await h.createWritable();await w.write('EVLM saved through the dialog');await w.close();window.__d4save='ok:'+h.name},e=>window.__d4save=e.name)`, saved);
    await fast.wait('!!window.__d4save', 'save through the dialog', 20000);
    assert.equal(await fast.ev('window.__d4save'), 'ok:saved by dialog.evlm');
    assert.equal(await readFile(saved, 'utf8'), 'EVLM saved through the dialog');
    const openName = await pick(`showOpenFilePicker().then(async([h])=>{window.__d4open=await (await h.getFile()).text()},e=>window.__d4open='error:'+e.name)`, join(models, 'buck-aula.evlm'));
    await fast.wait('!!window.__d4open', 'open through the dialog', 20000);
    assert.equal(await fast.ev('window.__d4open'), await readFile(join(models, 'buck-aula.evlm'), 'utf8'));
    pass('real save and open dialogs', `"${saveName}" wrote the model where it was picked; "${openName}" read the picked model`);
  }

  await sleep(2500);
  events = await readReport(reportFile);
  assert.deepEqual(events.filter(e => e.type === 'miss').map(e => e.path), []);
  assert.deepEqual(events.filter(e => e.type === 'blocked').map(e => e.url), []);
  assert.equal(events.filter(e => e.type === 'launch-file').length, 4);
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
