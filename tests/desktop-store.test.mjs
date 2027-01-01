// EEVL Desktop D3: signed releases, the installed store and the offline installer (desktop/src/store.mjs,
// desktop/scripts/build-release.mjs, desktop/scripts/eevl-install.mjs). Missing, changed and malicious files, untrusted
// or missing signatures, a failure in the middle of an installation and uninstalling with dependents.
// The installed runtime itself is checked by desktop/scripts/check-d3.mjs.
import test from 'node:test';
import assert from 'node:assert/strict';
import {execFileSync, spawnSync} from 'node:child_process';
import {generateKeyPairSync} from 'node:crypto';
import {cp, mkdir, mkdtemp, readFile, readdir, rm, symlink, writeFile} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {fileURLToPath} from 'node:url';
import {PACKAGE_MANIFEST, packageHashOf, resolveRequest, sha256} from '../desktop/src/package-store.mjs';
import {closure, install, loadTrust, openRelease, openStore, uninstall} from '../desktop/src/store.mjs';

const repo = fileURLToPath(new URL('../', import.meta.url));
const work = await mkdtemp(join(tmpdir(), 'eevl-desktop-store-'));
test.after(() => rm(work, {recursive: true, force: true}));

// A small repository: two simulators share the portal; the catalogue has a thumbnail.
const source = join(work, 'repo');
const files = {
  'index.html': 'portal', 'assets/js/app.js': 'export{}', 'assets/t.webp': 'img',
  'apps/a/index.html': 'A', 'apps/a/worker.js': 'postMessage(1)', 'apps/b/index.html': 'B',
};
for (const [path, text] of Object.entries(files)) { await mkdir(join(source, path, '..'), {recursive: true}); await writeFile(join(source, path), text); }
await mkdir(join(source, 'data'), {recursive: true});
await writeFile(join(source, 'data/offline-manifest.json'), JSON.stringify({version: 1, integrations: {}, simulators: {
  a: {path: 'apps/a/index.html', files: ['index.html', 'assets/js/app.js', 'apps/a/index.html', 'apps/a/worker.js']},
  b: {path: 'apps/b/index.html', files: ['index.html', 'assets/js/app.js', 'apps/b/index.html']},
}}));
await writeFile(join(source, 'data/simulators.json'), JSON.stringify([{id: 'a', thumbnail: 'assets/t.webp'}]));
const git = (...a) => execFileSync('git', ['-c', 'user.email=t@example.invalid', '-c', 'user.name=t', '-c', 'commit.gpgsign=false', ...a], {cwd: source, stdio: 'ignore'});
git('init', '-q'); git('add', '.'); git('commit', '-qm', 'x');

async function keyPair(name) {
  const dir = join(work, `keys-${name}`), {privateKey, publicKey} = generateKeyPairSync('ed25519');
  await mkdir(join(dir, 'trust'), {recursive: true});
  await writeFile(join(dir, 'private.pem'), privateKey.export({type: 'pkcs8', format: 'pem'}));
  await writeFile(join(dir, 'trust', `${name}.pem`), publicKey.export({type: 'spki', format: 'pem'}));
  return {privateKey: join(dir, 'private.pem'), trustDir: join(dir, 'trust')};
}
const lab = await keyPair('lab'), other = await keyPair('other');
let count = 0;
const buildRelease = (extra = []) => {
  const out = join(work, `release-${count++}`);
  execFileSync(process.execPath, [join(repo, 'desktop/scripts/build-release.mjs'), 'a', 'b', '--root', source, '--out', out, ...extra], {stdio: 'ignore'});
  return out;
};
const signedRelease = () => buildRelease(['--key', lab.privateKey, '--key-id', 'lab', '--channel', 'test']);
const newStore = () => join(work, `store-${count++}`);
const trust = await loadTrust([lab.trustDir]);

test('release: common holds what every simulator shares and the thumbnails; each application the rest', async () => {
  const release = await openRelease(signedRelease(), {trust});
  const byId = Object.fromEntries(release.index.packages.map(p => [p.id, p]));
  assert.deepEqual(Object.keys(byId), ['common', 'a', 'b']);
  assert.equal(byId.common.fileCount, 3);   // index.html, app.js, thumbnail
  assert.deepEqual(byId.a.dependsOn, ['common']);
  assert.equal(byId.a.fileCount, 2);
  assert.equal(release.keyId, 'lab');
  assert.deepEqual(closure(release.index, ['b']).map(p => p.id), ['common', 'b']);
});

test('signatures: unsigned, untrusted key and an index changed after signing are refused', async () => {
  const unsigned = buildRelease();
  await assert.rejects(openRelease(unsigned, {trust}), /not signed/);
  assert.equal((await openRelease(unsigned, {trust, allowUnsigned: true})).signed, false);
  const foreign = buildRelease(['--key', other.privateKey, '--key-id', 'other']);
  await assert.rejects(openRelease(foreign, {trust}), /untrusted key/);
  const changed = signedRelease();
  const index = JSON.parse(await readFile(join(changed, 'eevl-release.json'), 'utf8'));
  index.packages[1].packageHash = '0'.repeat(64);
  await writeFile(join(changed, 'eevl-release.json'), JSON.stringify(index, null, 1) + '\n');
  await assert.rejects(openRelease(changed, {trust}), /does not verify/);
  // The key named by the signature must be the one that signed.
  const swapped = signedRelease();
  const sig = JSON.parse(await readFile(join(swapped, 'eevl-release.sig'), 'utf8'));
  await writeFile(join(swapped, 'eevl-release.sig'), JSON.stringify({...sig, keyId: 'lab', signature: Buffer.alloc(64).toString('base64')}));
  await assert.rejects(openRelease(swapped, {trust}), /does not verify/);
});

test('install and open the store: one origin from several packages; uninstall respects dependents', async () => {
  const release = await openRelease(signedRelease(), {trust});
  const store = newStore();
  assert.deepEqual(await install({release, store, apps: ['a']}), ['common', 'a']);
  let opened = await openStore(store);
  assert.deepEqual(opened.info.apps, ['a']);
  assert.equal(opened.info.signed, true);
  assert.equal(resolveRequest(opened, '/apps/a/worker.js').path, 'apps/a/worker.js');
  assert.equal(resolveRequest(opened, '/index.html').path, 'index.html');
  assert.equal(resolveRequest(opened, '/apps/b/index.html').status, 404);
  assert.deepEqual(await install({release, store, apps: ['b']}), ['common', 'b'], 'common already installed is checked, not copied again');
  opened = await openStore(store);
  assert.deepEqual(opened.info.apps.sort(), ['a', 'b']);
  await assert.rejects(uninstall({store, id: 'common'}), /needed by a, b/);
  await uninstall({store, id: 'a'});
  assert.deepEqual((await openStore(store)).info.apps, ['b']);
  await assert.rejects(uninstall({store, id: 'a'}), /not installed/);
  assert.deepEqual(await readdir(join(store, 'staging')), [], 'no staging left behind');
});

test('changed, missing, linked or malicious files are refused and leave the installation as it was', async () => {
  const store = newStore();
  await install({release: await openRelease(signedRelease(), {trust}), store, apps: ['a']});
  const before = await readFile(join(store, 'active.json'), 'utf8');
  const attempt = async (tamper, message) => {
    const dir = signedRelease();
    await tamper(join(dir, 'packages', 'b'));
    await assert.rejects(install({release: await openRelease(dir, {trust}), store, apps: ['b']}), message);
    assert.equal(await readFile(join(store, 'active.json'), 'utf8'), before);
    assert.deepEqual(await readdir(join(store, 'staging')), []);
    assert.deepEqual((await openStore(store)).info.apps, ['a'], 'what was installed still opens');
  };
  await attempt(dir => writeFile(join(dir, 'apps/b/index.html'), 'changed'), /was changed/);
  await attempt(dir => rm(join(dir, 'apps/b/index.html')), /missing apps\/b\/index\.html/);
  if (process.platform !== 'win32') await attempt(async dir => {
    await rm(join(dir, 'apps/b/index.html'));
    await symlink('/etc/hostname', join(dir, 'apps/b/index.html'));
  }, /points outside the package/);
  // A package rewritten consistently (new hashes, new package hash) no longer matches the signed index.
  await attempt(async dir => {
    const manifest = JSON.parse(await readFile(join(dir, PACKAGE_MANIFEST), 'utf8'));
    await writeFile(join(dir, 'apps/b/index.html'), 'evil');
    manifest.files = manifest.files.map(f => f.path === 'apps/b/index.html' ? {...f, size: 4, sha256: sha256(Buffer.from('evil'))} : f);
    manifest.packageHash = packageHashOf(manifest.files);
    await writeFile(join(dir, PACKAGE_MANIFEST), JSON.stringify(manifest));
  }, /does not match the signed release/);
  // A path that climbs out of the package.
  await attempt(async dir => {
    const manifest = JSON.parse(await readFile(join(dir, PACKAGE_MANIFEST), 'utf8'));
    manifest.files.push({path: '../../escape.txt', size: 1, sha256: '0'.repeat(64)});
    await writeFile(join(dir, PACKAGE_MANIFEST), JSON.stringify(manifest));
  }, /invalid path/);
});

test('a failure in the middle (full disk, power cut) keeps the previous installation working', async () => {
  const store = newStore();
  const release = await openRelease(signedRelease(), {trust});
  await install({release, store, apps: ['a']});
  const before = await readFile(join(store, 'active.json'), 'utf8');
  const copy = async (from, to) => { await cp(from, to, {recursive: true}); const e = Error('ENOSPC: no space left on device'); e.code = 'ENOSPC'; throw e; };
  await assert.rejects(install({release, store, apps: ['b'], copy}), /ENOSPC/);
  assert.equal(await readFile(join(store, 'active.json'), 'utf8'), before);
  assert.deepEqual(await readdir(join(store, 'staging')), []);
  assert.deepEqual((await openStore(store)).info.apps, ['a']);
});

test('the installer: trust never from the release, fingerprint printed, install, list and uninstall without network', async () => {
  const dir = signedRelease(), target = join(work, 'installation');
  const run = (...args) => spawnSync(process.execPath, [join(repo, 'desktop/scripts/eevl-install.mjs'), ...args], {encoding: 'utf8'});
  await cp(lab.trustDir, join(dir, 'trust'), {recursive: true});
  assert.match(run('install', '--from', dir, '--to', target, '--trust', join(dir, 'trust')).stderr, /cannot come from the release itself/);
  assert.match(run('install', '--from', dir, '--to', target).stderr, /untrusted key/);
  const ok = run('install', '--from', dir, '--to', target, '--trust', lab.trustDir, '--apps', 'b');
  assert.equal(ok.status, 0, ok.stderr);
  assert.match(ok.stdout, /signed by lab \(SHA-256 of the key [0-9a-f ]{79}\)/);
  assert.match(ok.stdout, /no runtime for this platform/);
  assert.deepEqual(JSON.parse(run('list', '--to', target).stdout).apps, ['b']);
  assert.match(run('uninstall', '--to', target, 'common').stderr, /needed by b/);
  assert.equal(run('uninstall', '--to', target, 'b').status, 0);
  assert.match(run('install', '--from', buildRelease(), '--to', target, '--trust', lab.trustDir).stderr, /not signed/);
});
