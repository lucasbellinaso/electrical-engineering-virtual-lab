// Check of EEVL Desktop D6 in the real Electron runtime, with the network of the machine removed and only a server of this
// machine (loopback) standing for GitHub Releases (with its redirect to a storage address that carries a signed query): an installation of a signed release (FastSim) finds, in the Launcher
// and only when the person asks, a newer signed release whose FastSim changed; it downloads only that package, installs
// it for the next start (the running windows keep the files they opened), and the next start uses it. A changed download
// is refused and nothing changes; updates off by the policy, no newer release and an installation the user cannot write
// each show their own message. Ephemeral keys sign the test releases.
// Usage (the loopback interface up, as for check-d2.mjs): xvfb-run -a node desktop/scripts/check-d6.mjs [--expect-no-network]
import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {generateKeyPairSync} from 'node:crypto';
import {createServer} from 'node:http';
import {appendFile, chmod, mkdir, mkdtemp, readFile, readdir, rm, writeFile} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join, resolve} from 'node:path';
import {install, loadTrust, openRelease} from '../src/store.mjs';
import {attachPage, desktop, launch, networkReachable, readReport, repo, sleep} from './lib/harness.mjs';

const expectNoNetwork = process.argv.includes('--expect-no-network');
const results = [];
const pass = (name, detail = '') => { results.push({name, ok: true, detail}); console.log(`PASS  ${name}${detail ? `: ${detail}` : ''}`); };
const work = await mkdtemp(join(tmpdir(), 'eevl-desktop-d6-'));
const summary = {date: new Date().toISOString(), platform: `${process.platform}-${process.arch}`, checks: results};
let app, server;
const git = (cwd, ...a) => execFileSync('git', ['-c', 'user.email=check@example.invalid', '-c', 'user.name=check', '-c', 'commit.gpgsign=false', ...a], {cwd, encoding: 'utf8'}).trim();
try {
  summary.network = (await networkReachable()) ? 'reachable' : 'unreachable';
  if (expectNoNetwork) assert.equal(summary.network, 'unreachable', 'the machine can still reach the internet: run inside `unshare -n`');

  // --- two signed releases: v1 from this checkout, v2 from a copy of the same commit where FastSim's help changed
  const keys = join(work, 'keys'), trustDir = join(keys, 'trust');
  await mkdir(trustDir, {recursive: true});
  const {privateKey, publicKey} = generateKeyPairSync('ed25519');
  await writeFile(join(keys, 'private.pem'), privateKey.export({type: 'pkcs8', format: 'pem'}));
  await writeFile(join(trustDir, 'check.pem'), publicKey.export({type: 'spki', format: 'pem'}));
  const build = (root, out, serial) => execFileSync(process.execPath, [join(desktop, 'scripts/build-release.mjs'), 'fast-sim', '--root', root, '--out', out, '--online',
    '--serial', String(serial), '--key', join(keys, 'private.pem'), '--key-id', 'check', '--channel', 'check'], {stdio: 'ignore'});
  const worktree = join(work, 'worktree');
  // A clone (the checkout itself is never touched) at the same commit.
  git(work, 'clone', '-q', '--no-hardlinks', repo, worktree);
  git(worktree, 'checkout', '-q', '--detach', git(repo, 'rev-parse', 'HEAD'));
  const v1 = join(work, 'v1'), v2 = join(work, 'v2'), v3 = join(work, 'v3');
  build(worktree, v1, 1);
  const marker = '<!-- eevl-d6-check: version 2 -->';
  await appendFile(join(worktree, 'experiments/fast-sim/help.html'), `\n${marker}\n`);
  git(worktree, 'commit', '-qam', 'check-d6: version 2');
  build(worktree, v2, 2);
  await appendFile(join(worktree, 'experiments/fast-sim/help.html'), '\n<!-- version 3 -->\n');
  git(worktree, 'commit', '-qam', 'check-d6: version 3');
  build(worktree, v3, 3);
  const trust = await loadTrust([trustDir]);
  const installation = join(work, 'installation');
  await install({release: await openRelease(v1, {trust}), target: installation, apps: ['fast-sim']});
  const index2 = JSON.parse(await readFile(join(v2, 'eevl-release.json'), 'utf8'));
  pass('signed releases with online archives', index2.packages.map(p => `${p.id} ${(p.archive.size / 1048576).toFixed(1)} MiB`).join(', '));

  // --- the server of this machine: the assets of a release, in one flat folder
  let served = join(v2, 'online'), requests = [], corrupt = false;
  server = createServer(async (req, res) => {
    const {pathname} = new URL(req.url, 'http://x');
    const name = decodeURIComponent(pathname.split('/').pop());
    // As GitHub Releases does: the release's address redirects to the storage, with a signed query.
    if (pathname.startsWith('/releases/')) { res.writeHead(302, {location: `/storage/${encodeURIComponent(name)}?sig=check&expires=9`}).end(); return; }
    requests.push(name);
    const bytes = await readFile(join(served, name)).catch(() => null);
    if (!bytes) { res.writeHead(404).end(); return; }
    if (corrupt && name.endsWith('.eevlpkg')) bytes[bytes.length - 9] ^= 1;
    res.writeHead(200, {'content-length': bytes.length}).end(bytes);
  });
  await new Promise(ok => server.listen(0, '127.0.0.1', ok));
  const updateUrl = `http://127.0.0.1:${server.address().port}/releases/download/desktop-stable`;

  const profile = join(work, 'profile');
  let reportFile;
  const start = async (name, env = {}) => {
    reportFile = join(work, `${name}.jsonl`);
    await writeFile(reportFile, '');
    app = launch({pkg: null, profile, reportFile, extra: [`--eevl-store=${join(installation, 'store')}`],
      env: {EEVL_DESKTOP_TRUST: trustDir, EEVL_DESKTOP_TEST_UPDATE_URL: updateUrl, EEVL_DESKTOP_POLICY: join(work, 'policy.json'), ...env}});
    const launcher = await attachPage(app, url => url === 'eevl://local/index.html', 'Launcher', 30000);
    await launcher.wait("!!document.getElementById('desktop-updates')", 'update line in the Launcher');
    return launcher;
  };
  const stop = async () => { app.child.kill(); await app.exited; app = null; };
  const ask = async (launcher, expected) => {
    await launcher.ev("document.querySelector('#desktop-updates button').click();true");
    await launcher.wait(`['${expected}','error'].includes(document.getElementById('desktop-updates').dataset.found)`, `update answer ${expected}`, 60000);
    return launcher.ev("({found: document.getElementById('desktop-updates').dataset.found, text: document.querySelector('#desktop-updates [role=status]').textContent, button: document.querySelector('#desktop-updates button').hidden ? null : document.querySelector('#desktop-updates button').textContent})");
  };
  const activeVersion = async () => JSON.parse(await readFile(join(installation, 'store', 'active.json'), 'utf8')).release.serial;

  // --- nothing is looked up by itself; asked, the Launcher finds v2 and installs it for the next start
  let launcher = await start('update');
  await sleep(1500);
  const leases = await readdir(join(installation, 'store', 'leases'));
  assert.equal(leases.length, 1, 'the running runtime leaves a lease on the versions it reads');
  assert.deepEqual(requests, [], 'the Launcher does not go online by itself');
  let answer = await ask(launcher, 'available');
  assert.equal(answer.found, 'available', answer.text);
  assert.deepEqual(requests, ['eevl-release.json', 'eevl-release.sig'], 'the check reads the signed index only');
  assert.match(answer.text, new RegExp(index2.version.replace(/[.+]/g, '\\$&')));
  let events = await readReport(reportFile);
  const checked = events.find(e => e.type === 'update-check');
  assert.deepEqual(checked.packages, ['fast-sim'], 'only the package that changed');
  await launcher.ev("document.querySelector('.sim-card[data-desktop-id=fast-sim] .open-link').click();true");
  const fast = await attachPage(app, url => url.startsWith('eevl://local/experiments/fast-sim/index.html'), 'FastSim before the update');
  await fast.wait("document.documentElement.dataset.ready==='1'", 'FastSim ready', 60000);
  requests = [];
  answer = await ask(launcher, 'installed');
  assert.equal(answer.found, 'installed', answer.text);
  assert.deepEqual(requests, ['fast-sim.eevlpkg'], 'only the FastSim archive (the index was read by the check and is installed as checked)');
  assert.equal(await activeVersion(), 2);
  assert.equal(await fast.ev("fetch('help.html').then(r=>r.text()).then(t=>t.includes('eevl-d6-check'))"), false, 'the running window keeps the version it opened');
  assert.equal(await fast.ev("document.documentElement.dataset.ready"), '1');
  await stop();
  launcher = await start('after');
  await launcher.ev("document.querySelector('.sim-card[data-desktop-id=fast-sim] .open-link').click();true");
  const fast2 = await attachPage(app, url => url.startsWith('eevl://local/experiments/fast-sim/index.html'), 'FastSim after the restart');
  await fast2.wait("document.documentElement.dataset.ready==='1'", 'FastSim ready', 60000);
  assert.equal(await fast2.ev("fetch('help.html').then(r=>r.text()).then(t=>t.includes('eevl-d6-check'))"), true, 'the next start uses the new version');
  answer = await ask(launcher, 'current');
  assert.equal(answer.found, 'current', answer.text);
  pass('update asked in the Launcher', `nothing online before the button; v2 found, only fast-sim.eevlpkg downloaded, running FastSim unchanged, the next start uses v2; then up to date`);

  // --- a changed download: refused, nothing changes
  served = join(v3, 'online'); corrupt = true;
  answer = await ask(launcher, 'available');
  assert.equal(answer.found, 'available');
  answer = await ask(launcher, 'installed');
  assert.equal(answer.found, 'error');
  assert.match(answer.text, /was changed/);
  assert.equal(await activeVersion(), 2, 'nothing changed');
  assert.ok((await readReport(reportFile)).some(e => e.type === 'update-failed'));
  corrupt = false;
  await stop();
  pass('changed download refused', 'the archive with one byte changed is refused; the installation stays at v2');

  // --- updates off by the policy; an installation the user cannot write
  await writeFile(join(work, 'policy.json'), JSON.stringify({updates: 'off'}));
  launcher = await start('off');
  requests = [];
  await launcher.ev("document.querySelector('#desktop-updates button').click();true");
  await launcher.wait("document.getElementById('desktop-updates').dataset.found==='disabled'", 'updates off');
  assert.deepEqual(requests, [], 'nothing asked online when updates are off');
  await stop();
  await rm(join(work, 'policy.json'));
  await chmod(join(installation, 'store'), 0o555);
  launcher = await start('readonly');
  answer = await ask(launcher, 'available');
  assert.equal(answer.found, 'available');
  assert.doesNotMatch(answer.button ?? '', /^(Update|Atualizar|Actualizar)$/, 'no Update button');
  assert.match(answer.text, /\b(TI|IT)\b/);
  await stop();
  await chmod(join(installation, 'store'), 0o755);
  pass('policy and managed installation', 'updates off: nothing asked online; read-only installation: the update is shown as a task for IT, no Update button');

  events = [];
  for (const name of ['update', 'after', 'off', 'readonly']) events.push(...await readReport(join(work, `${name}.jsonl`)));
  assert.deepEqual(events.filter(e => e.type === 'blocked').map(e => e.url), [], 'the pages reached no network');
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
  server?.close();
  await mkdir(resolve(repo, 'artifacts/desktop'), {recursive: true});
  await writeFile(resolve(repo, 'artifacts/desktop/d6-report.json'), JSON.stringify(summary, null, 2) + '\n');
  await chmod(join(work, 'installation', 'store'), 0o755).catch(() => {});
  await rm(work, {recursive: true, force: true}).catch(() => {});
  if (summary.ok) console.log('\nD6: ok. Report: artifacts/desktop/d6-report.json');
}
