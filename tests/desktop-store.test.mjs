// EEVL Desktop D3: signed releases, the installation as one transaction and the offline installer (desktop/src/store.mjs,
// desktop/scripts/build-release.mjs, desktop/scripts/eevl-install.mjs): untrusted or missing signatures, changed files
// and metadata, a whole folder checked (OpenSSL too), coherent partial updates, failures and a power cut at every phase of
// the switch with the runtime, rollback, uninstalling with dependents. The installed runtime is checked by check-d3.mjs.
import test from 'node:test';
import assert from 'node:assert/strict';
import {execFileSync, spawn, spawnSync} from 'node:child_process';
import {generateKeyPairSync} from 'node:crypto';
import {cp, mkdir, mkdtemp, readFile, readdir, rm, symlink, writeFile} from 'node:fs/promises';
import {hostname, tmpdir} from 'node:os';
import {join} from 'node:path';
import {fileURLToPath, pathToFileURL} from 'node:url';
import {PACKAGE_MANIFEST, packageHashOf, resolveRequest, sha256} from '../desktop/src/package-store.mjs';
import {closure, install, loadTrust, openRelease, openStore, plan, recover, rollback, uninstall, withLock} from '../desktop/src/store.mjs';

const repo = fileURLToPath(new URL('../', import.meta.url));
const work = await mkdtemp(join(tmpdir(), 'eevl-desktop-store-'));
test.after(() => rm(work, {recursive: true, force: true}));
const runtimeId = `runtime-${process.platform}-${process.arch}`;
const exe = process.platform === 'win32' ? 'eevl-desktop.exe' : 'eevl-desktop';

// A small repository: three simulators share the portal; a and b also share apps/shared.js (not common: c lacks it).
const source = join(work, 'repo');
const put = async (root, files) => { for (const [path, text] of Object.entries(files)) { await mkdir(join(root, path, '..'), {recursive: true}); await writeFile(join(root, path), text); } };
await put(source, {
  'index.html': 'portal', 'assets/js/app.js': 'export{}', 'assets/t.webp': 'img', 'apps/shared.js': 'v1',
  'apps/a/index.html': 'A', 'apps/a/worker.js': 'postMessage(1)', 'apps/b/index.html': 'B', 'apps/c/index.html': 'C',
  'data/simulators.json': JSON.stringify([{id: 'a', thumbnail: 'assets/t.webp'}]),
  'data/offline-manifest.json': JSON.stringify({version: 1, integrations: {}, simulators: {
    a: {path: 'apps/a/index.html', files: ['index.html', 'assets/js/app.js', 'apps/shared.js', 'apps/a/index.html', 'apps/a/worker.js']},
    b: {path: 'apps/b/index.html', files: ['index.html', 'assets/js/app.js', 'apps/shared.js', 'apps/b/index.html']},
    c: {path: 'apps/c/index.html', files: ['index.html', 'assets/js/app.js', 'apps/c/index.html']},
  }}),
});
const git = (...a) => execFileSync('git', ['-c', 'user.email=t@example.invalid', '-c', 'user.name=t', '-c', 'commit.gpgsign=false', ...a], {cwd: source, stdio: 'ignore'});
git('init', '-q'); git('add', '.'); git('commit', '-qm', 'v1');
// A stand-in for the runtime (the real one is checked by check-d3.mjs): its marker says which version is active.
const runtimeDir = join(work, 'runtime-src');
await put(runtimeDir, {[exe]: 'runtime v1', 'resources/app/package.json': '{}'});

async function keyPair(name) {
  const dir = join(work, `keys-${name}`), {privateKey, publicKey} = generateKeyPairSync('ed25519');
  await mkdir(join(dir, 'trust'), {recursive: true});
  await writeFile(join(dir, 'private.pem'), privateKey.export({type: 'pkcs8', format: 'pem'}));
  await writeFile(join(dir, 'trust', `${name}.pem`), publicKey.export({type: 'spki', format: 'pem'}));
  return {privateKey: join(dir, 'private.pem'), trustDir: join(dir, 'trust'), publicPem: join(dir, 'trust', `${name}.pem`)};
}
const lab = await keyPair('lab'), other = await keyPair('other');
let count = 0;
const buildRelease = (ids = ['a', 'b', 'c'], extra = []) => {
  const out = join(work, `release-${count++}`);
  execFileSync(process.execPath, [join(repo, 'desktop/scripts/build-release.mjs'), ...ids, '--root', source, '--out', out, ...extra], {stdio: 'ignore'});
  return out;
};
const signed = (ids, more = []) => buildRelease(ids, ['--key', lab.privateKey, '--key-id', 'lab', '--channel', 'test', ...more]);
const withRuntime = ids => signed(ids, ['--runtime', '--runtime-from', runtimeDir]);
const newTarget = () => join(work, `installation-${count++}`);
const trust = await loadTrust([lab.trustDir]);
const open = dir => openRelease(dir, {trust, whole: true});
const activeOf = target => readFile(join(target, 'store', 'active.json'), 'utf8');

test('release: common holds what every simulator shares and the thumbnails; each application the rest; metadata signed', async () => {
  const release = await open(signed());
  const byId = Object.fromEntries(release.index.packages.map(p => [p.id, p]));
  assert.deepEqual(Object.keys(byId), ['common', 'a', 'b', 'c']);
  assert.equal(byId.common.fileCount, 3);   // index.html, app.js, thumbnail
  assert.equal(byId.a.fileCount, 3);        // shared.js, index.html, worker.js
  assert.deepEqual(byId.a.dependsOn, ['common']);
  assert.match(byId.a.manifestHash, /^[0-9a-f]{64}$/);
  assert.deepEqual(closure(release.index, ['b']).map(p => p.id), ['common', 'b']);
});

test('signatures: unsigned, untrusted key, index changed after signing and a swapped signature are refused', async () => {
  const unsigned = buildRelease();
  await assert.rejects(openRelease(unsigned, {trust}), /not signed/);
  assert.equal((await openRelease(unsigned, {trust, allowUnsigned: true})).signed, false);
  await assert.rejects(openRelease(buildRelease(['a'], ['--key', other.privateKey, '--key-id', 'other']), {trust}), /untrusted key/);
  const changed = signed();
  const index = JSON.parse(await readFile(join(changed, 'eevl-release.json'), 'utf8'));
  index.packages[1].packageHash = '0'.repeat(64);
  await writeFile(join(changed, 'eevl-release.json'), JSON.stringify(index, null, 1) + '\n');
  await assert.rejects(openRelease(changed, {trust}), /does not verify/);
  const swapped = signed();
  const sig = JSON.parse(await readFile(join(swapped, 'eevl-release.sig'), 'utf8'));
  await writeFile(join(swapped, 'eevl-release.sig'), JSON.stringify({...sig, signature: Buffer.alloc(64).toString('base64')}));
  await assert.rejects(openRelease(swapped, {trust}), /does not verify/);
});

test('the whole folder is signed: a changed script or runtime file is found before anything runs (Node and OpenSSL)', async () => {
  const dir = withRuntime(['a']);
  assert.ok((await readdir(dir)).includes(process.platform === 'win32' ? 'install.cmd' : 'install.sh'));
  await open(dir);
  const script = process.platform === 'win32' ? 'install.cmd' : 'install.sh';
  const openssl = spawnSync('openssl', ['version']).status === 0 && process.platform !== 'win32';
  const sslVerify = d => spawnSync('openssl', ['pkeyutl', '-verify', '-pubin', '-inkey', lab.publicPem, '-rawin', '-in', join(d, 'SHA256SUMS'), '-sigfile', join(d, 'SHA256SUMS.sig')], {encoding: 'utf8'});
  const sums = d => spawnSync('sha256sum', ['-c', '--quiet', 'SHA256SUMS'], {cwd: d, encoding: 'utf8'});
  if (openssl) {
    assert.equal(sslVerify(dir).status, 0, sslVerify(dir).stderr);
    assert.equal(sums(dir).status, 0, sums(dir).stdout);
  }
  for (const victim of [script, `packages/${runtimeId}/${exe}`]) {
    const copy = join(work, `tampered-${count++}`);
    await cp(dir, copy, {recursive: true});
    await writeFile(join(copy, victim), 'evil');
    await assert.rejects(open(copy), new RegExp(`${victim.replace(/[.]/g, '\\.')} was changed`));
    if (openssl) { assert.equal(sslVerify(copy).status, 0); assert.notEqual(sums(copy).status, 0, 'sha256sum -c finds it'); }
  }
  const forged = join(work, `forged-${count++}`);
  await cp(dir, forged, {recursive: true});
  await writeFile(join(forged, 'SHA256SUMS'), (await readFile(join(forged, 'SHA256SUMS'), 'utf8')).replace(/^[0-9a-f]{64}/, '0'.repeat(64)));
  await assert.rejects(open(forged), /file list signature does not verify/);
  if (openssl) assert.notEqual(sslVerify(forged).status, 0, 'OpenSSL refuses the changed list');
});

test('install and open the store: one origin from several packages; uninstall respects dependents', async () => {
  const release = await open(signed());
  const target = newTarget(), store = join(target, 'store');
  assert.deepEqual(await install({release, target, apps: ['a']}), ['common', 'a']);
  let opened = await openStore(store, {trust});
  assert.deepEqual(opened.info.apps, ['a']);
  assert.equal(opened.info.verification, 'signature');
  assert.equal(resolveRequest(opened, '/apps/a/worker.js').path, 'apps/a/worker.js');
  assert.equal(resolveRequest(opened, '/apps/b/index.html').status, 404);
  assert.deepEqual(await install({release, target, apps: ['b']}), ['common', 'b'], 'common already installed is checked, not copied again');
  opened = await openStore(store);
  assert.deepEqual(opened.info.apps.sort(), ['a', 'b']);
  assert.equal(opened.info.verification, 'integrity');
  await assert.rejects(uninstall({target, id: 'common'}), /needed by a, b/);
  await uninstall({target, id: 'a'});
  assert.deepEqual((await openStore(store)).info.apps, ['b']);
  await assert.rejects(uninstall({target, id: 'a'}), /not installed/);
  assert.deepEqual(await readdir(join(store, 'staging')), [], 'no staging left behind');
});

test('changed, missing, linked or malicious files and changed metadata are refused; the installation stays as it was', async () => {
  const target = newTarget();
  await install({release: await open(signed()), target, apps: ['a']});
  const before = await activeOf(target);
  const attempt = async (tamper, message) => {
    const dir = signed();
    await tamper(join(dir, 'packages', 'b'));
    // The folder list would catch all of these; the package checks must catch them on their own too.
    await assert.rejects(install({release: await openRelease(dir, {trust}), target, apps: ['b']}), message);
    assert.equal(await activeOf(target), before);
    assert.deepEqual(await readdir(join(target, 'store', 'staging')), []);
    assert.deepEqual((await openStore(join(target, 'store'), {trust})).info.apps, ['a'], 'what was installed still opens');
  };
  await attempt(dir => writeFile(join(dir, 'apps/b/index.html'), 'changed'), /was changed/);
  await attempt(dir => rm(join(dir, 'apps/b/index.html')), /missing apps\/b\/index\.html/);
  if (process.platform !== 'win32') await attempt(async dir => {
    await rm(join(dir, 'apps/b/index.html'));
    await symlink('/etc/hostname', join(dir, 'apps/b/index.html'));
  }, /is a link/);
  const rewrite = async (dir, change) => {
    const manifest = JSON.parse(await readFile(join(dir, PACKAGE_MANIFEST), 'utf8'));
    change(manifest);
    await writeFile(join(dir, PACKAGE_MANIFEST), JSON.stringify(manifest, null, 1) + '\n');
  };
  // Consistently rewritten files (new hashes and package hash) and changed metadata with the same files.
  await attempt(async dir => {
    await writeFile(join(dir, 'apps/b/index.html'), 'evil');
    await rewrite(dir, m => { m.files = m.files.map(f => f.path === 'apps/b/index.html' ? {...f, size: 4, sha256: sha256(Buffer.from('evil'))} : f); m.packageHash = packageHashOf(m.files); });
  }, /not the signed one/);
  await attempt(dir => rewrite(dir, m => { m.entry = 'apps/shared.js'; m.apps = [{id: 'b', entry: 'apps/shared.js'}]; }), /not the signed one/);
  await attempt(dir => rewrite(dir, m => { m.files.push({path: '../../escape.txt', size: 1, sha256: '0'.repeat(64)}); }), /not the signed one/);
});

test('partial updates stay coherent: a changed dependency takes its dependents along or nothing changes', async () => {
  const target = newTarget(), store = join(target, 'store');
  await install({release: await open(signed()), target, apps: ['a', 'b']});
  const v1 = await activeOf(target);
  // v2 changes apps/shared.js, held by a and by b.
  await writeFile(join(source, 'apps/shared.js'), 'v2'); git('commit', '-qam', 'v2');
  await assert.rejects(install({release: await open(signed(['a'])), target, apps: ['a']}), /incoherent set: apps\/shared\.js differs/);
  assert.equal(await activeOf(target), v1, 'nothing changed');
  // With b in the release, updating a updates b in the same transaction.
  assert.deepEqual((await install({release: await open(signed(['a', 'b'])), target, apps: ['a']})).sort(), ['a', 'b', 'common']);
  assert.equal(resolveRequest(await openStore(store, {trust}), '/apps/shared.js').file.sha256, sha256(Buffer.from('v2')));
  // v3 changes the portal (common): an installed application built with the old common cannot be left behind.
  await writeFile(join(source, 'index.html'), 'portal v3'); git('commit', '-qam', 'v3');
  const v3only = await open(signed(['c']));
  const active = JSON.parse(await activeOf(target));
  assert.throws(() => plan(active, v3only.index, ['c']), /would break a/);
  await assert.rejects(install({release: v3only, target, apps: ['c']}), /would break/);
  assert.deepEqual((await openStore(store, {trust})).info.apps.sort(), ['a', 'b']);
  assert.deepEqual((await install({release: await open(signed()), target, apps: ['c']})).sort(), ['a', 'b', 'c', 'common'], 'the whole affected set');
  await writeFile(join(source, 'apps/shared.js'), 'v1'); await writeFile(join(source, 'index.html'), 'portal'); git('commit', '-qam', 'back to v1');
});

test('one transaction with the runtime: a failure or a power cut at any phase leaves the previous version working', async () => {
  const target = newTarget();
  await install({release: await open(withRuntime(['a'])), target, apps: ['a'], runtime: true});
  const marker = () => readFile(join(target, 'runtime', exe), 'utf8');
  assert.equal(await marker(), 'runtime v1');
  const v1 = await activeOf(target);
  await writeFile(join(runtimeDir, exe), 'runtime v2');
  await writeFile(join(source, 'apps/a/index.html'), 'A v2'); git('commit', '-qam', 'a v2');
  const v2 = await open(withRuntime(['a']));
  for (const phase of ['staged', 'journal', 'packages', 'runtime', 'active']) {
    await assert.rejects(install({release: v2, target, apps: ['a'], runtime: true, fail: p => { if (p === phase) throw Error(`stop at ${p}`); }}), new RegExp(`stop at ${phase}`));
    assert.equal(await marker(), 'runtime v1', `runtime after a failure at ${phase}`);
    assert.equal(await activeOf(target), v1, `active after a failure at ${phase}`);
    await openStore(join(target, 'store'), {trust});
  }
  // A power cut: the process stops in the middle of the switch, without any cleanup; the next run undoes it.
  for (const phase of ['packages', 'runtime', 'active']) {
    const script = `import {install, loadTrust, openRelease} from ${JSON.stringify(pathToFileURL(join(repo, 'desktop/src/store.mjs')).href)};
      const trust = await loadTrust([${JSON.stringify(lab.trustDir)}]);
      const release = await openRelease(${JSON.stringify(v2.root)}, {trust});
      await install({release, target: ${JSON.stringify(target)}, apps: ['a'], runtime: true, fail: p => { if (p === ${JSON.stringify(phase)}) process.exit(9); }});`;
    assert.equal(spawnSync(process.execPath, ['--input-type=module', '-e', script]).status, 9);
    assert.ok((await readdir(target)).includes('transaction.json'), `journal left by the cut at ${phase}`);
    assert.equal(await recover(target), true);
    assert.equal(await marker(), 'runtime v1', `runtime after a cut at ${phase}`);
    assert.equal(await activeOf(target), v1, `active after a cut at ${phase}`);
  }
  // Without failures: the new version, and rollback goes back and forth.
  await install({release: v2, target, apps: ['a'], runtime: true});
  assert.equal(await marker(), 'runtime v2');
  assert.equal(resolveRequest(await openStore(join(target, 'store'), {trust}), '/apps/a/index.html').file.size, 4);
  await rollback(target);
  assert.equal(await marker(), 'runtime v1');
  assert.equal(await activeOf(target), v1);
  await rollback(target);
  assert.equal(await marker(), 'runtime v2');
  const v2active = await activeOf(target);
  // The rollback is journaled too: the process stopped between any two of its steps, the next run leaves the runtime and
  // the active set of one version, whole: before the previous runtime is in place it is undone, after that it is finished.
  const cutRollback = phase => spawnSync(process.execPath, ['--input-type=module', '-e', `import {rollback} from ${JSON.stringify(pathToFileURL(join(repo, 'desktop/src/store.mjs')).href)};
    await rollback(${JSON.stringify(target)}, {fail: p => { if (p === ${JSON.stringify(phase)}) process.exit(9); }});`]).status;
  for (const [phase, after] of [['journal', 'v2'], ['runtime', 'v2'], ['runtime-2', 'v1'], ['runtime-3', 'v1'], ['swapped', 'v1']]) {
    assert.equal(cutRollback(phase), 9);
    assert.ok((await readdir(target)).includes('transaction.json'), `journal left by the cut at ${phase}`);
    assert.equal(await recover(target), true);
    assert.equal(await marker(), `runtime ${after}`, `runtime after a rollback cut at ${phase}`);
    assert.equal(await activeOf(target), after === 'v2' ? v2active : v1, `active after a rollback cut at ${phase}`);
    assert.ok(!(await readdir(target)).includes('runtime.swap'));
    if (after === 'v1') await rollback(target);   // back to v2 for the next cut
    assert.equal(await marker(), 'runtime v2');
  }
  await rollback(target);
  assert.equal(await marker(), 'runtime v1');
  await rollback(target);
  // An installation that does not bring the runtime leaves it alone, and so does its rollback.
  await writeFile(join(source, 'apps/a/index.html'), 'A v3'); git('commit', '-qam', 'a v3');
  await install({release: await open(signed(['a'])), target, apps: ['a']});
  await rollback(target);
  assert.equal(await marker(), 'runtime v2');
  assert.equal(await activeOf(target), v2active);
  await writeFile(join(runtimeDir, exe), 'runtime v1');
  await writeFile(join(source, 'apps/a/index.html'), 'A'); git('commit', '-qam', 'a back');
});

test('a full disk during staging changes nothing', async () => {
  const target = newTarget();
  const release = await open(signed());
  await install({release, target, apps: ['a']});
  const before = await activeOf(target);
  const copy = async (from, to) => { await cp(from, to, {recursive: true}); const e = Error('ENOSPC: no space left on device'); e.code = 'ENOSPC'; throw e; };
  await assert.rejects(install({release, target, apps: ['b'], copy}), /ENOSPC/);
  assert.equal(await activeOf(target), before);
  assert.deepEqual(await readdir(join(target, 'store', 'staging')), []);
});

test('the installer: trust never from the release, whole folder checked, fingerprint, install, list, rollback, uninstall', async () => {
  const dir = withRuntime(['a', 'b']), target = newTarget();
  const run = (...args) => spawnSync(process.execPath, [join(repo, 'desktop/scripts/eevl-install.mjs'), ...args], {encoding: 'utf8'});
  await cp(lab.trustDir, join(dir, 'trust'), {recursive: true});
  assert.match(run('install', '--from', dir, '--to', target, '--trust', join(dir, 'trust')).stderr, /cannot come from the release itself/);
  assert.match(run('install', '--from', dir, '--to', target).stderr, /untrusted key/);
  assert.match(run('verify', '--from', dir, '--trust', lab.trustDir).stderr, /holds what its signed list does not: trust\/lab\.pem is not in the signed list/, 'a file added to the folder');
  await rm(join(dir, 'trust'), {recursive: true});
  assert.match(run('verify', '--from', dir, '--trust', lab.trustDir).stdout, /every file of the folder checked/);
  const ok = run('install', '--from', dir, '--to', target, '--trust', lab.trustDir, '--apps', 'b');
  assert.equal(ok.status, 0, ok.stderr);
  assert.match(ok.stdout, /signed by lab \(SHA-256 of the key [0-9a-f ]{79}\)/);
  assert.match(ok.stdout, new RegExp(`Installed: common, b, ${runtimeId}`));
  assert.deepEqual(JSON.parse(run('list', '--to', target).stdout).apps, ['b']);
  assert.match(run('uninstall', '--to', target, 'common').stderr, /needed by b/);
  assert.equal(run('uninstall', '--to', target, 'b').status, 0);
  assert.equal(run('rollback', '--to', target).status, 0);
  assert.match(run('install', '--from', buildRelease(), '--to', target, '--trust', lab.trustDir).stderr, /not signed/);
});

test('nothing but the signed files: a file added to the runtime, to the folder or as a link is refused; so is one added to an installed package', async () => {
  const dir = withRuntime(['a']);
  const runtimeDir = `packages/${runtimeId}`;
  for (const [victim, link] of [[`${runtimeDir}/resources/app/src/extra.mjs`, false], ['README-extra.txt', false], [`${runtimeDir}/extra-link`, true]]) {
    const copy = join(work, `extra-${count++}`);
    await cp(dir, copy, {recursive: true, verbatimSymlinks: true});
    if (link) { if (process.platform === 'win32') continue; await symlink('/etc/hostname', join(copy, victim)); }
    else await writeFile(join(copy, victim), 'not signed');
    await assert.rejects(open(copy), /holds what its signed list does not/, victim);
    if (victim.startsWith(runtimeDir)) {
      // Without the folder check (an installer that only reads the index), the package check refuses it too.
      await assert.rejects(install({release: await openRelease(copy, {trust}), target: newTarget(), apps: ['a'], runtime: true}), /holds what its signed manifest does not/);
    }
  }
  const target = newTarget();
  await install({release: await open(dir), target, apps: ['a']});
  const active = JSON.parse(await activeOf(target));
  await writeFile(join(target, 'store', 'packages', 'a', active.packages.a.manifestHash, 'extra.js'), 'x');
  await assert.rejects(openStore(join(target, 'store'), {trust}), /extra\.js is not in the signed list/);
});

test('one installation at a time: a second process is refused while the first holds the folder; a stale lock is taken over', async () => {
  const release = await open(signed(['a']));
  const target = newTarget();
  await mkdir(target, {recursive: true});
  const holder = spawn(process.execPath, ['--input-type=module', '-e', `import {withLock} from ${JSON.stringify(pathToFileURL(join(repo, 'desktop/src/store.mjs')).href)};
    await withLock(${JSON.stringify(target)}, async () => { console.log('held'); await new Promise(r => setTimeout(r, 4000)); });`]);
  await new Promise(ok => holder.stdout.once('data', ok));
  await assert.rejects(install({release, target, apps: ['a']}), /another installation is running/);
  await assert.rejects(rollback(target), /another installation is running/);
  await new Promise(ok => holder.on('close', ok));
  assert.deepEqual(await install({release, target, apps: ['a']}), ['common', 'a']);
  // A lock left by a process that ended without removing it.
  const dead = spawnSync(process.execPath, ['-e', 'console.log(process.pid)'], {encoding: 'utf8'}).stdout.trim();
  await writeFile(join(target, 'install.lock'), JSON.stringify({pid: Number(dead), host: hostname()}));
  await uninstall({target, id: 'a'}).catch(error => assert.match(error.message, /nothing|needed/));
  assert.ok(!(await readdir(target)).includes('install.lock'));
});

test('with the trust store, dependencies come from the signed index, not from active.json alone', async () => {
  const target = newTarget();
  await install({release: await open(signed(['a'])), target, apps: ['a']});
  const path = join(target, 'store', 'active.json');
  const active = JSON.parse(await readFile(path, 'utf8'));
  delete active.packages.a.dependsOn.common;
  await writeFile(path, JSON.stringify(active));
  await openStore(join(target, 'store'));   // integrity only: active.json is self-consistent
  await assert.rejects(openStore(join(target, 'store'), {trust}), /dependencies of a are not the signed ones/);
});

test('two processes that find the same abandoned lock: exactly one takes it over, the other is refused, never both inside', async () => {
  const target = newTarget();
  await mkdir(target, {recursive: true});
  const dead = Number(spawnSync(process.execPath, ['-e', 'console.log(process.pid)'], {encoding: 'utf8'}).stdout.trim());
  for (let round = 0; round < 5; round++) {
    await writeFile(join(target, 'install.lock'), JSON.stringify({pid: dead, host: hostname()}));
    // Both read the abandoned lock before either acts on it.
    let arrived = 0, release;
    const barrier = new Promise(ok => { release = ok; });
    const afterRead = async () => { if (++arrived === 2) release(); await barrier; };
    let inside = 0, most = 0;
    const work = async () => { inside++; most = Math.max(most, inside); await new Promise(r => setTimeout(r, 50)); inside--; return 'done'; };
    const results = await Promise.allSettled([withLock(target, work, {afterRead}), withLock(target, work, {afterRead})]);
    assert.equal(results.filter(r => r.status === 'fulfilled').length, 1, `round ${round}: one takes over`);
    assert.match(results.find(r => r.status === 'rejected').reason.message, /another (installation is running|process is taking over)/);
    assert.equal(most, 1, 'never two inside');
    assert.deepEqual((await readdir(target)).filter(n => n.startsWith('install.lock')), [], 'nothing left behind');
  }
});
