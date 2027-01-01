// Check of EEVL Desktop D3: the complete offline installer. With the network removed, a signed release with the runtime
// of this platform (desktop/scripts/build-release.mjs --runtime) is installed by its own script (install.sh, the installer
// on the Node inside the runtime), and the installed runtime, started as a packaged application, opens the Launcher and
// FastSim from the store and simulates, checking the signatures at every start. The folder is checked with OpenSSL first.
// A newer release is installed by the installed runtime (a changed script in it is refused), rollback goes back, data is
// kept; uninstalling FastSim turns it back to online; a changed installed file stops the start. An ephemeral key signs the test release (a real release is signed
// with the institution's key, docs/EEVL-DESKTOP-D3.md).
// Usage: xvfb-run -a node desktop/scripts/check-d3.mjs [--expect-no-network]   (Linux; network removed as in check-d1.mjs)
import assert from 'node:assert/strict';
import {execFileSync, spawnSync} from 'node:child_process';
import {generateKeyPairSync} from 'node:crypto';
import {appendFile, mkdir, mkdtemp, readFile, readdir, rm, stat, writeFile} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join, resolve} from 'node:path';
import {attachPage, desktop, launch, networkReachable, readReport, repo, sleep} from './lib/harness.mjs';

const expectNoNetwork = process.argv.includes('--expect-no-network');
const results = [];
const pass = (name, detail = '') => { results.push({name, ok: true, detail}); console.log(`PASS  ${name}${detail ? `: ${detail}` : ''}`); };
const work = await mkdtemp(join(tmpdir(), 'eevl-desktop-d3-'));
const summary = {date: new Date().toISOString(), platform: `${process.platform}-${process.arch}`, checks: results};
const du = async dir => { let n = 0; for (const e of await readdir(dir, {withFileTypes: true})) { const p = join(dir, e.name); n += e.isDirectory() ? await du(p) : (await stat(p)).size; } return n; };
let app;
const reports = [];
try {
  summary.network = (await networkReachable()) ? 'reachable' : 'unreachable';
  if (expectNoNetwork) assert.equal(summary.network, 'unreachable', 'the machine can still reach the internet: run inside `unshare -n`');
  console.log(`Network of the machine: ${summary.network}`);

  // --- release: signed with an ephemeral key, with the runtime of this platform
  const keys = join(work, 'keys'), trust = join(keys, 'trust');
  await mkdir(trust, {recursive: true});
  const {privateKey, publicKey} = generateKeyPairSync('ed25519');
  await writeFile(join(keys, 'private.pem'), privateKey.export({type: 'pkcs8', format: 'pem'}));
  await writeFile(join(trust, 'check.pem'), publicKey.export({type: 'spki', format: 'pem'}));
  const release = join(work, 'release');
  let t0 = performance.now();
  execFileSync(process.execPath, [join(desktop, 'scripts/build-release.mjs'), 'fast-sim', '--runtime', '--out', release, '--key', join(keys, 'private.pem'), '--key-id', 'check', '--channel', 'check'], {stdio: 'inherit'});
  summary.buildMs = Math.round(performance.now() - t0);
  const index = JSON.parse(await readFile(join(release, 'eevl-release.json'), 'utf8'));
  summary.release = {version: index.version, packages: index.packages.map(p => ({id: p.id, files: p.fileCount, MiB: +(p.bytes / 1048576).toFixed(1)})), MiB: Math.round(await du(release) / 1048576)};
  pass('signed release with the runtime', summary.release.packages.map(p => `${p.id} ${p.MiB} MiB`).join(', '));

  // --- the administrator checks the whole folder before running anything in it (OpenSSL, docs/EEVL-DESKTOP-D3.md)
  if (process.platform !== 'win32' && spawnSync('openssl', ['version']).status === 0) {
    const ssl = spawnSync('openssl', ['pkeyutl', '-verify', '-pubin', '-inkey', join(trust, 'check.pem'), '-rawin', '-in', join(release, 'SHA256SUMS'), '-sigfile', join(release, 'SHA256SUMS.sig')], {encoding: 'utf8'});
    assert.equal(ssl.status, 0, ssl.stderr + ssl.stdout);
    const sums = spawnSync('sha256sum', ['-c', '--quiet', 'SHA256SUMS'], {cwd: release, encoding: 'utf8'});
    assert.equal(sums.status, 0, sums.stdout + sums.stderr);
    pass('release folder checked with OpenSSL before running it', 'SHA256SUMS.sig verifies with the public key; sha256sum -c finds every file');
  }

  // --- install with the release's own script (the Node inside the runtime), no network
  const installation = join(work, 'installation');
  const installer = process.platform === 'win32' ? ['cmd', ['/c', join(release, 'install.cmd')]] : [join(release, 'install.sh'), []];
  t0 = performance.now();
  const installed = spawnSync(installer[0], [...installer[1], '--to', installation, '--trust', trust], {encoding: 'utf8'});
  summary.installMs = Math.round(performance.now() - t0);
  assert.equal(installed.status, 0, installed.stderr + installed.stdout);
  assert.match(installed.stdout, /signed by check \(SHA-256 of the key/);
  summary.installedMiB = Math.round(await du(installation) / 1048576);
  pass('installed from the release without network', `${summary.installMs} ms, ${summary.installedMiB} MiB installed, with the runtime's own Node`);

  // --- the installed runtime opens the Launcher and FastSim from the store
  const bin = join(installation, 'runtime', process.platform === 'win32' ? 'eevl-desktop.exe' : 'eevl-desktop');
  const profile = join(work, 'profile');
  const start = async reportFile => {
    reports.push(reportFile);
    await writeFile(reportFile, '');
    app = launch({bin, appDir: null, pkg: null, profile, reportFile, env: {EEVL_DESKTOP_TRUST: trust}});
    return attachPage(app, url => url === 'eevl://local/index.html', 'Launcher of the installed runtime', 30000);
  };
  const report1 = join(work, 'r1.jsonl');
  t0 = performance.now();
  let launcher = await start(report1);
  await launcher.wait("document.querySelector('.sim-card[data-desktop-id=fast-sim]')?.dataset.desktopState==='local'", 'FastSim installed in the Launcher');
  summary.launcherMs = Math.round(performance.now() - t0);
  const started = (await readReport(report1)).find(e => e.type === 'package');
  assert.equal(started.source, 'store');
  assert.equal(started.installed, true);
  assert.equal(started.signed, true);
  assert.equal(started.keyId, 'check');
  assert.equal(started.verification, 'signature', 'with a trust store the runtime checks the signatures at every start');
  await launcher.ev("document.querySelector('.sim-card[data-desktop-id=fast-sim] .open-link').click();true");
  const fast = await attachPage(app, url => url.startsWith('eevl://local/experiments/fast-sim/index.html'), 'FastSim');
  await fast.wait("document.documentElement.dataset.ready==='1'", 'FastSim ready', 60000);
  await fast.navigate('eevl://local/experiments/fast-sim/index.html?test=1');
  await fast.wait("!!window.__fastSimTest && document.documentElement.dataset.ready==='1'", 'FastSim with test hooks');
  await fast.ev("window.__fastSimTest.openExample('rl-pi');true");
  await fast.wait('window.__fastSimTest.doc.state.components.length>0', 'rl-pi open');
  await fast.ev('window.__fastSimLastResult=null;window.__fastSimTest.runSimulation();true');
  await fast.wait("!document.querySelector('#run-sim').disabled && !!window.__fastSimLastResult", 'rl-pi run', 60000);
  const points = await fast.ev('window.__fastSimLastResult.t.length');
  await fast.ev("localStorage.setItem('eevl-desktop-check','kept');true");
  await sleep(2500);
  let events = await readReport(report1);
  assert.deepEqual(events.filter(e => e.type === 'miss').map(e => e.path), []);
  assert.deepEqual(events.filter(e => e.type === 'blocked').map(e => e.url), []);
  const metrics = events.filter(e => e.type === 'metrics').at(-1);
  summary.memoryMiB = metrics ? Math.round(metrics.workingSetKB / 1024) : null;
  app.child.kill(); await app.exited; app = null;
  pass('installed runtime opens the Launcher and FastSim from the store', `installed layout, signed by check; Launcher in ${summary.launcherMs} ms; rl-pi ${points} points; nothing missing, no network`);

  // --- a newer release by pen drive, installed by the installer of the installed runtime: it checks every file of the
  //     new folder (scripts and runtime included) before using any; runtime and packages switch in one transaction
  const run = (...a) => spawnSync(bin,
    [join(installation, 'runtime', 'resources', 'app', 'scripts', 'eevl-install.mjs'), ...a], {encoding: 'utf8', env: {...process.env, ELECTRON_RUN_AS_NODE: '1'}});
  const release2 = join(work, 'release2');
  execFileSync(process.execPath, [join(desktop, 'scripts/build-release.mjs'), 'fast-sim', '--runtime', '--out', release2, '--key', join(keys, 'private.pem'), '--key-id', 'check', '--channel', 'check'], {stdio: 'ignore'});
  const script2 = join(release2, process.platform === 'win32' ? 'install.cmd' : 'install.sh');
  const original = await readFile(script2);
  await appendFile(script2, '\necho changed\n');
  assert.match(run('verify', '--from', release2, '--trust', trust).stderr, /was changed/);
  await writeFile(script2, original);
  const again = run('install', '--from', release2, '--to', installation, '--trust', trust);
  assert.equal(again.status, 0, again.stderr);
  assert.ok(await stat(join(installation, 'runtime.prev')).then(() => true, () => false), 'the previous runtime is kept for rollback');
  launcher = await start(join(work, 'r2.jsonl'));
  await launcher.wait("document.querySelector('.sim-card[data-desktop-id=fast-sim]')?.dataset.desktopState==='local'", 'Launcher after the update');
  assert.equal(await launcher.ev("localStorage.getItem('eevl-desktop-check')"), 'kept');
  app.child.kill(); await app.exited; app = null;
  pass('newer release installed by the installed runtime', 'a changed script in the new folder refused before use; update with the runtime in one transaction; user data kept');

  // --- rollback to the version before (runtime and packages)
  assert.equal(run('rollback', '--to', installation).status, 0);
  launcher = await start(join(work, 'r2b.jsonl'));
  await launcher.wait("document.querySelector('.sim-card[data-desktop-id=fast-sim]')?.dataset.desktopState==='local'", 'Launcher after rollback');
  assert.equal(await launcher.ev("localStorage.getItem('eevl-desktop-check')"), 'kept');
  app.child.kill(); await app.exited; app = null;
  pass('rollback', 'the previous runtime and packages start; user data kept');

  // --- uninstalling FastSim: the Launcher shows it online; common stays (the Launcher needs it)
  assert.match(run('uninstall', '--to', installation, 'common').stderr, /needed by fast-sim/);
  assert.equal(run('uninstall', '--to', installation, 'fast-sim').status, 0);
  launcher = await start(join(work, 'r3.jsonl'));
  await launcher.wait("document.querySelector('.sim-card[data-desktop-id=fast-sim]')?.dataset.desktopState==='online'", 'FastSim online after uninstall');
  assert.equal(await launcher.ev("localStorage.getItem('eevl-desktop-check')"), 'kept');
  app.child.kill(); await app.exited; app = null;
  pass('uninstall', 'FastSim removed (now online in the Launcher), the portal kept because FastSim needed it, user data kept');

  // --- a changed installed file stops the start
  const activeStore = JSON.parse(await readFile(join(installation, 'store', 'active.json'), 'utf8'));
  const commonDir = join(installation, 'store', 'packages', 'common', activeStore.packages.common.manifestHash);
  await appendFile(join(commonDir, 'index.html'), '<!-- changed -->');
  const report4 = join(work, 'r4.jsonl');
  await writeFile(report4, '');
  app = launch({bin, appDir: null, pkg: null, profile, reportFile: report4, env: {EEVL_DESKTOP_TRUST: trust}});
  const code = await Promise.race([app.exited, sleep(30000).then(() => 'timeout')]);
  if (code === 'timeout') app.child.kill();
  app = null;
  assert.equal(code, 3);
  assert.ok((await readReport(report4)).some(e => e.type === 'package-error' && /index\.html was changed/.test(e.message)));
  pass('changed installed file refused', 'the installed runtime does not start with a changed portal file');
  summary.ok = true;
} catch (error) {
  summary.ok = false;
  summary.error = String(error?.stack || error);
  if (app) summary.log = app.log().slice(-4000);
  for (const file of reports) summary.events = [...(summary.events ?? []), ...(await readReport(file)).filter(e => e.type !== 'metrics')];
  console.error(`FAIL  ${error?.message || error}`);
  for (const e of summary.events ?? []) if (e.type === 'package-error') console.error(`      ${e.message}`);
  if (app) console.error(app.log().slice(-3000));
  process.exitCode = 1;
} finally {
  if (app) { app.child.kill(); await app.exited; }
  await mkdir(resolve(repo, 'artifacts/desktop'), {recursive: true});
  await writeFile(resolve(repo, 'artifacts/desktop/d3-report.json'), JSON.stringify(summary, null, 2) + '\n');
  await rm(work, {recursive: true, force: true}).catch(() => {});
  if (summary.ok) console.log(`\nD3: ok. Release ${summary.release.MiB} MiB, installed ${summary.installedMiB} MiB in ${summary.installMs} ms. Report: artifacts/desktop/d3-report.json`);
}
