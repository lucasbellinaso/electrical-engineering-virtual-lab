// EEVL Desktop D6: online updates (desktop/src/online.mjs) from a server of this machine: archives covered by the signed
// index, only what changed downloaded, no downgrade, the version the administrators pinned, updates off by policy, and
// a changed, cut or oversized download that leaves the installation as it was. The Launcher side is checked by check-d6.mjs.
import test from 'node:test';
import assert from 'node:assert/strict';
import {execFileSync, spawn} from 'node:child_process';
import {generateKeyPairSync} from 'node:crypto';
import {createServer} from 'node:http';
import {cp, mkdir, mkdtemp, readFile, readdir, rm, writeFile} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {fileURLToPath} from 'node:url';
import {gzipSync, gunzipSync} from 'node:zlib';
import {readVerified, resolveRequest, sha256} from '../desktop/src/package-store.mjs';
import {applyUpdate, baseUrl, checkUpdate, nodeFetcher, packArchive, readPolicy, redirectUrl, unpackArchive} from '../desktop/src/online.mjs';
import {install, loadTrust, openRelease, openStore, prune, takeLease} from '../desktop/src/store.mjs';

const repo = fileURLToPath(new URL('../', import.meta.url));
const work = await mkdtemp(join(tmpdir(), 'eevl-desktop-online-'));
const source = join(work, 'repo');
const put = async (root, files) => { for (const [path, text] of Object.entries(files)) { await mkdir(join(root, path, '..'), {recursive: true}); await writeFile(join(root, path), text); } };
await put(source, {
  'index.html': 'portal', 'assets/js/app.js': 'export{}', 'apps/a/index.html': 'A v1', 'apps/b/index.html': 'B v1',
  'data/simulators.json': '[]',
  'data/offline-manifest.json': JSON.stringify({version: 1, integrations: {}, simulators: {
    a: {path: 'apps/a/index.html', files: ['index.html', 'assets/js/app.js', 'apps/a/index.html']},
    b: {path: 'apps/b/index.html', files: ['index.html', 'assets/js/app.js', 'apps/b/index.html']},
  }}),
});
const git = (...a) => execFileSync('git', ['-c', 'user.email=t@example.invalid', '-c', 'user.name=t', '-c', 'commit.gpgsign=false', ...a], {cwd: source, stdio: 'ignore'});
git('init', '-q'); git('add', '.'); git('commit', '-qm', 'v1');
const keys = join(work, 'keys');
await mkdir(join(keys, 'trust'), {recursive: true});
const {privateKey, publicKey} = generateKeyPairSync('ed25519');
await writeFile(join(keys, 'private.pem'), privateKey.export({type: 'pkcs8', format: 'pem'}));
await writeFile(join(keys, 'trust', 'lab.pem'), publicKey.export({type: 'spki', format: 'pem'}));
const trust = await loadTrust([join(keys, 'trust')]);
let count = 0;
const build = (serial, extra = []) => {
  const out = join(work, `release-${count++}`);
  execFileSync(process.execPath, [join(repo, 'desktop/scripts/build-release.mjs'), 'a', 'b', '--root', source, '--out', out, '--online', '--serial', String(serial),
    '--key', join(keys, 'private.pem'), '--key-id', 'lab', '--channel', 'stable', ...extra], {stdio: 'ignore'});
  return out;
};

// A server of this machine that serves one folder (the assets of a release), and records what was asked.
let served = null, requests = [], tamper = null;
const server = createServer(async (req, res) => {
  const {pathname} = new URL(req.url, 'http://x');
  const name = decodeURIComponent(pathname.split('/').pop());
  // GitHub Releases answers with a redirect to its storage, whose address carries a signed query.
  if (pathname.startsWith('/redirect/')) { res.writeHead(302, {location: `/storage/${encodeURIComponent(name)}?sig=abc123&expires=999`}).end(); return; }
  if (pathname.startsWith('/downgrade/')) { res.writeHead(302, {location: `http://example.invalid/${name}`}).end(); return; }
  requests.push(name);
  const bytes = await readFile(join(served, name)).catch(() => null);
  if (!bytes) { res.writeHead(404).end(); return; }
  if (tamper) { tamper(name, bytes, res); if (res.writableEnded || res.headersSent) return; }
  res.writeHead(200, {'content-length': bytes.length}).end(bytes);
});
await new Promise(ok => server.listen(0, '127.0.0.1', ok));
const url = `http://127.0.0.1:${server.address().port}/releases/latest`;
test.after(async () => { server.close(); await rm(work, {recursive: true, force: true}); });
const policy = readPolicy(null);
policy.url = url;
const options = {fetcher: nodeFetcher(fetch), policy, trust, allowLocal: true};
const activeOf = async target => JSON.parse(await readFile(join(target, 'store', 'active.json'), 'utf8'));

const v1 = build(100);
await writeFile(join(source, 'apps/a/index.html'), 'A v2'); git('commit', '-qam', 'v2');
const v2 = build(200);
await writeFile(join(source, 'apps/a/index.html'), 'A v3'); git('commit', '-qam', 'v3');
const v3 = build(300);

test('archives: the signed manifest and every file, nothing else; oversized, cut or extra data refused', async () => {
  const release = await openRelease(v1, {trust});
  const entry = release.index.packages.find(p => p.id === 'a');
  const archive = await readFile(join(v1, 'online', entry.archive.name));
  assert.equal(archive.length, entry.archive.size);
  assert.equal(sha256(archive), entry.archive.sha256);
  assert.deepEqual(await packArchive(join(v1, 'packages', 'a')), archive, 'the same package gives the same archive');
  const to = join(work, `unpack-${count++}`);
  await unpackArchive(archive, entry, to);
  assert.equal(await readFile(join(to, 'apps/a/index.html'), 'utf8'), 'A v1');
  const raw = gunzipSync(archive);
  const attempt = async (bytes, message, e = entry) => assert.rejects(unpackArchive(bytes, e, join(work, `unpack-${count++}`)), message);
  await attempt(gzipSync(Buffer.concat([raw, Buffer.from('x')])), /unexpected data/);
  await attempt(gzipSync(raw.subarray(0, raw.length - 2)), /cut short/);
  const changed = Buffer.from(raw); changed[changed.length - 1] ^= 1;
  await attempt(gzipSync(changed), /was changed/);
  await attempt(archive, /not the signed one/, {...entry, manifestHash: '0'.repeat(64)});
  await attempt(gzipSync(Buffer.concat([raw, Buffer.alloc(4 * 1048576)])), /larger than announced/);
  await attempt(Buffer.from('not gzip'), /damaged/);
});

test('policy and address: https only (this machine only for the checks), updates off, channel and pinned version', () => {
  assert.equal(readPolicy(null).updates, 'manual');
  assert.match(readPolicy(null).url, /^https:\/\/github\.com\/lucasbellinaso\/electrical-engineering-virtual-lab\/releases\/download\/desktop-stable$/);
  assert.deepEqual(readPolicy(JSON.stringify({updates: 'off', url: 'https://mirror.example.edu/eevl/', channel: 'stable', pin: '0.1.0+abc'})),
    {updates: 'off', url: 'https://mirror.example.edu/eevl', channel: 'stable', pin: '0.1.0+abc', mcp: 'allowed'});
  assert.equal(readPolicy(JSON.stringify({mcp: 'off'})).mcp, 'off');   // AI agents (D7)
  assert.throws(() => readPolicy(JSON.stringify({mcp: 'yes'})), /mcp/);
  assert.throws(() => readPolicy(JSON.stringify({url: 'http://mirror.example.edu/'})), /https/);
  assert.throws(() => readPolicy(JSON.stringify({updates: 'auto'})), /manual/);
  assert.throws(() => baseUrl('http://127.0.0.1:8/x'), /https/);
  assert.equal(baseUrl('http://127.0.0.1:8/x/', {allowLocal: true}), 'http://127.0.0.1:8/x');
  assert.throws(() => baseUrl('https://user:pw@example.edu/x'), /invalid/);
});

test('update: only the changed package is downloaded, installed as one transaction, used at the next start', async () => {
  const target = join(work, `install-${count++}`);
  await install({release: await openRelease(v1, {trust}), target, apps: ['a', 'b']});
  served = join(v1, 'online'); requests = [];
  assert.equal((await checkUpdate({...options, active: await activeOf(target)})).state, 'current');
  served = join(v2, 'online'); requests = [];
  const found = await checkUpdate({...options, active: await activeOf(target)});
  assert.equal(found.state, 'available');
  assert.deepEqual(found.packages, ['a'], 'common and b did not change');
  assert.equal(found.runtimeChanged, false);
  const progress = [];
  assert.deepEqual((await applyUpdate({...options, target, found, progress: (d, t) => progress.push([d, t])})).sort(), ['a', 'b', 'common']);
  assert.deepEqual(requests.sort(), ['a.eevlpkg', 'eevl-release.json', 'eevl-release.sig'].sort());
  assert.equal(progress.at(-1)[0], found.bytes);
  const store = await openStore(join(target, 'store'), {trust});
  assert.equal((await activeOf(target)).release.serial, 200);
  assert.equal(resolveRequest(store, '/apps/a/index.html').file.size, 4);
  assert.equal((await readVerified(resolveRequest(store, '/apps/a/index.html').file)).toString(), 'A v2');
  assert.deepEqual(await readdir(join(target, 'store', 'packages', 'a')).then(v => v.length), 2, 'the previous version stays for rollback');
  // No downgrade online: the older release is not offered again.
  served = join(v1, 'online');
  assert.equal((await checkUpdate({...options, active: await activeOf(target)})).state, 'current');
});

test('pinned version, updates off, no trust store, another channel, unsigned or untrusted index', async () => {
  const target = join(work, `install-${count++}`);
  await install({release: await openRelease(v1, {trust}), target, apps: ['a']});
  const active = await activeOf(target);
  served = join(v2, 'online');
  assert.equal((await checkUpdate({...options, active, policy: {...policy, pin: '9.9.9'}})).state, 'pinned');
  const v2version = JSON.parse(await readFile(join(v2, 'eevl-release.json'), 'utf8')).version;
  assert.equal((await checkUpdate({...options, active, policy: {...policy, pin: v2version}})).state, 'available');
  assert.deepEqual(await checkUpdate({...options, active, policy: {...policy, updates: 'off'}}), {state: 'disabled', reason: 'policy'});
  assert.deepEqual(await checkUpdate({...options, active, trust: new Map()}), {state: 'disabled', reason: 'no-trust'});
  await assert.rejects(checkUpdate({...options, active, policy: {...policy, channel: 'beta'}}), /channel stable, not beta/);
  const other = generateKeyPairSync('ed25519');
  await assert.rejects(checkUpdate({...options, active, trust: new Map([['lab', other.publicKey]])}), /does not verify/);
  const unsigned = join(work, `unsigned-${count++}`);
  await cp(join(v2, 'online'), unsigned, {recursive: true});
  await rm(join(unsigned, 'eevl-release.sig'));
  served = unsigned;
  await assert.rejects(checkUpdate({...options, active}), /404/);
  assert.equal(await readFile(join(target, 'store', 'active.json'), 'utf8'), JSON.stringify(active, null, 1) + '\n', 'nothing changed');
});

test('a changed, cut or oversized download leaves the installation as it was', async () => {
  const target = join(work, `install-${count++}`);
  await install({release: await openRelease(v1, {trust}), target, apps: ['a', 'b']});
  const before = await readFile(join(target, 'store', 'active.json'), 'utf8');
  served = join(v2, 'online');
  const attempt = async (how, message) => {
    tamper = null;
    const found = await checkUpdate({...options, active: await activeOf(target)});
    tamper = how;
    await assert.rejects(applyUpdate({...options, target, found}), message);
    tamper = null;
    assert.equal(await readFile(join(target, 'store', 'active.json'), 'utf8'), before);
    assert.deepEqual(await readdir(join(target, 'store', 'downloads')).catch(() => []), []);
    await openStore(join(target, 'store'), {trust});
  };
  await attempt((name, bytes, res) => { if (name.endsWith('.eevlpkg')) { const b = Buffer.from(bytes); b[b.length - 5] ^= 1; res.writeHead(200, {'content-length': b.length}).end(b); } }, /was changed/);
  await attempt((name, bytes, res) => { if (name.endsWith('.eevlpkg')) { res.writeHead(200); res.write(bytes.subarray(0, 10)); res.destroy(); } }, /interrupted|terminated|fetch failed|other side closed/i);
  await attempt((name, bytes, res) => { if (name.endsWith('.eevlpkg')) res.writeHead(200).end(Buffer.concat([bytes, Buffer.alloc(100)])); }, /larger than allowed/);
  await attempt((name, bytes, res) => { if (name.endsWith('.eevlpkg')) res.writeHead(500).end(); }, /download failed \(500\)/);
  // The index changed on the server after the check: the archive no longer matches what was checked.
  await attempt((name, bytes, res) => { if (name.endsWith('.eevlpkg')) { const other = gzipSync(Buffer.from('EEVLPKG1\n')); res.writeHead(200, {'content-length': other.length}).end(other); } }, /instead of|was changed/);
});

test('the installer updates in a maintenance window: --check says what would change, then installs it', async () => {
  const target = join(work, `install-${count++}`);
  await install({release: await openRelease(v1, {trust}), target, apps: ['a', 'b']});
  served = join(v2, 'online');
  const run = (...args) => new Promise(ok => {
    const child = spawn(process.execPath, [join(repo, 'desktop/scripts/eevl-install.mjs'), ...args], {env: {...process.env, EEVL_DESKTOP_ALLOW_LOCAL_UPDATES: '1'}});
    let out = '', err = '';
    child.stdout.on('data', d => { out += d; }); child.stderr.on('data', d => { err += d; });
    child.on('close', status => ok({status, out, err}));
  });
  const trustArgs = ['--trust', join(keys, 'trust'), '--url', url];
  const check = await run('update', '--to', target, ...trustArgs, '--check');
  assert.equal(check.status, 0, check.err);
  assert.match(check.out, /Update .+ -> .+: a \(/);
  assert.equal((await activeOf(target)).release.serial, 100, '--check changes nothing');
  const done = await run('update', '--to', target, ...trustArgs);
  assert.equal(done.status, 0, done.err);
  assert.match(done.out, /Updated: .*a/);
  assert.equal((await activeOf(target)).release.serial, 200);
  assert.match((await run('update', '--to', target, ...trustArgs)).out, /Up to date/);
  assert.match((await run('update', '--to', target, '--trust', join(keys, 'trust'), '--url', 'http://example.invalid/x')).err, /https/);
});

test('redirects: followed one by one to https storage with a signed query; a redirect that leaves https is refused', async () => {
  assert.equal(redirectUrl('https://objects.example.com/a?sig=1&x=2', 'https://github.com/x'), 'https://objects.example.com/a?sig=1&x=2');
  assert.equal(redirectUrl('/b?sig=1', 'https://github.com/x/y'), 'https://github.com/b?sig=1');
  assert.throws(() => redirectUrl('http://objects.example.com/a', 'https://github.com/x'), /leaves https/);
  assert.throws(() => redirectUrl('https://u:p@objects.example.com/a', 'https://github.com/x'), /credentials/);
  const target = join(work, `install-${count++}`);
  await install({release: await openRelease(v1, {trust}), target, apps: ['a', 'b']});
  served = join(v2, 'online');
  const via = {...options, policy: {...policy, url: url.replace('/releases/latest', '/redirect/latest')}};
  const found = await checkUpdate({...via, active: await activeOf(target)});
  assert.equal(found.state, 'available');
  await applyUpdate({...via, target, found});
  assert.equal((await activeOf(target)).release.serial, 200);
  const away = {...options, policy: {...policy, url: url.replace('/releases/latest', '/downgrade/latest')}};
  await assert.rejects(checkUpdate({...away, active: await activeOf(target)}), /leaves https/);
});

test('a version a running runtime still uses stays on disk through two updates; prune spares it until the lease ends', async () => {
  const target = join(work, `install-${count++}`), store = join(target, 'store');
  await install({release: await openRelease(v1, {trust}), target, apps: ['a', 'b']});
  const opened = await openStore(store, {trust});   // the runtime started on v1
  const giveBack = await takeLease(store, opened.packages.map(p => `${p.manifest.id}/${p.root.split(/[\\/]/).pop()}`));
  const aFile = resolveRequest(opened, '/apps/a/index.html').file;
  for (const release of [v2, v3]) {
    served = join(release, 'online');
    const found = await checkUpdate({...options, active: await activeOf(target)});
    await applyUpdate({...options, target, found});
  }
  assert.equal((await activeOf(target)).release.serial, 300);
  assert.equal((await readVerified(aFile)).toString(), 'A v1', 'the running runtime still reads its version after v2 and v3');
  assert.deepEqual(await prune(target), [], 'leased, active and previous versions are all kept');
  assert.equal((await readVerified(aFile)).toString(), 'A v1');
  await giveBack();
  const removed = await prune(target);
  assert.equal(removed.length, 1, 'only the first version of a, unused now');
  assert.match(removed[0], /^a\//);
  await openStore(store, {trust});
});

test('two updates that finish out of order: the older one, found first, does not install over the newer one', async () => {
  const target = join(work, `install-${count++}`);
  await install({release: await openRelease(v1, {trust}), target, apps: ['a', 'b']});
  served = join(v2, 'online');
  const foundOld = await checkUpdate({...options, active: await activeOf(target)});
  assert.equal(foundOld.version.length > 0, true);
  // Meanwhile the maintenance command installs v3.
  await install({release: await openRelease(v3, {trust}), target, apps: ['a', 'b']});
  await assert.rejects(applyUpdate({...options, target, found: foundOld}), /as new or newer/);
  assert.equal((await activeOf(target)).release.serial, 300);
  // A pin set after the check is enforced at installation too.
  const target2 = join(work, `install-${count++}`);
  await install({release: await openRelease(v1, {trust}), target: target2, apps: ['a', 'b']});
  const found = await checkUpdate({...options, active: await activeOf(target2)});
  await assert.rejects(applyUpdate({...options, policy: {...policy, pin: '9.9.9'}, target: target2, found}), /pinned to 9\.9\.9/);
  assert.equal((await activeOf(target2)).release.serial, 100);
});

test('uninstalling keeps the files a running runtime reads; prune removes them once the lease ends', async () => {
  const {uninstall} = await import('../desktop/src/store.mjs');
  const target = join(work, `install-${count++}`), store = join(target, 'store');
  await install({release: await openRelease(v1, {trust}), target, apps: ['a', 'b']});
  const opened = await openStore(store, {trust});
  const giveBack = await takeLease(store, opened.packages.map(p => `${p.manifest.id}/${p.root.split(/[\\/]/).pop()}`));
  const bFile = resolveRequest(opened, '/apps/b/index.html').file;
  await uninstall({target, id: 'b'});
  assert.equal((await activeOf(target)).packages.b, undefined, 'b is no longer active');
  assert.equal((await readVerified(bFile)).toString(), 'B v1', 'the open runtime still reads b');
  assert.deepEqual(await prune(target), [], 'leased: kept');
  await giveBack();
  assert.deepEqual((await prune(target)).filter(v => v.startsWith('b/')).length, 1, 'then removed by prune');
});

test('prune leaves the download of an update still running and removes the ones whose process ended', async () => {
  const {utimes} = await import('node:fs/promises');
  const target = join(work, `install-${count++}`), downloads = join(target, 'store', 'downloads');
  await install({release: await openRelease(v1, {trust}), target, apps: ['a']});
  const ended = spawn(process.execPath, ['-e', '0']);
  await new Promise(done => ended.once('exit', done));
  const folder = async (name, owner) => { await mkdir(join(downloads, name), {recursive: true}); if (owner) await writeFile(join(downloads, name, 'owner.json'), JSON.stringify(owner)); };
  await folder('running', {pid: process.pid, host: (await import('node:os')).hostname()});
  await folder('ended', {pid: ended.pid, host: (await import('node:os')).hostname()});
  await folder('elsewhere', {pid: 1, host: 'another-computer'});
  await folder('fresh-no-owner');
  await folder('old-no-owner');
  const old = new Date(Date.now() - 3 * 86400000);
  await utimes(join(downloads, 'old-no-owner'), old, old);
  const removed = await prune(target);
  assert.deepEqual(removed.filter(r => r.startsWith('downloads/')).sort(), ['downloads/ended', 'downloads/old-no-owner']);
  assert.deepEqual((await readdir(downloads)).sort(), ['elsewhere', 'fresh-no-owner', 'running']);
});

test('the policy is read again from its file under the lock: turned off, another channel, pinned or unreadable since the check', async () => {
  const policyFile = join(work, `policy-${count++}.json`);
  const currentPolicy = async () => readPolicy(await readFile(policyFile, 'utf8').catch(error => { if (error.code === 'ENOENT') return null; throw error; }));
  const cases = [[{updates: 'off'}, /turned off/], [{channel: 'beta'}, /channel stable, not beta/], [{pin: '0.0.1+x'}, /pinned to 0\.0\.1\+x/], ['{not json', /could not be read/]];
  for (const [value, refused] of cases) {
    const target = join(work, `install-${count++}`);
    await install({release: await openRelease(v1, {trust}), target, apps: ['a', 'b']});
    served = join(v2, 'online');
    await rm(policyFile, {force: true});
    const found = await checkUpdate({...options, active: await activeOf(target)});
    assert.equal(found.state, 'available');
    await writeFile(policyFile, typeof value === 'string' ? value : JSON.stringify(value));   // the IT staff changes the file meanwhile
    await assert.rejects(applyUpdate({...options, currentPolicy, target, found}), refused);
    assert.equal((await activeOf(target)).release.serial, 100, 'nothing changed');
  }
  // The update address: the file named none (the default) at the check and names a mirror now.
  const {DEFAULT_UPDATE_URL} = await import('../desktop/src/online.mjs');
  const fromFile = {...options, policy: {...policy, fileUrl: DEFAULT_UPDATE_URL}};
  for (const [value, refused] of [[{url: 'https://mirror.example.edu/eevl'}, /update address of this computer changed to https:\/\/mirror\.example\.edu\/eevl/], [null, null]]) {
    const target = join(work, `install-${count++}`);
    await install({release: await openRelease(v1, {trust}), target, apps: ['a', 'b']});
    await rm(policyFile, {force: true});
    const found = await checkUpdate({...fromFile, active: await activeOf(target)});
    if (value) await writeFile(policyFile, JSON.stringify(value));
    if (refused) await assert.rejects(applyUpdate({...fromFile, currentPolicy, target, found}), refused);
    else await applyUpdate({...fromFile, currentPolicy, target, found});
    assert.equal((await activeOf(target)).release.serial, refused ? 100 : 200);
  }
});

test('a runtime that leases while a prune runs waits for it, finds its snapshot gone, and opens the current one', async () => {
  const {openForRuntime} = await import('../desktop/src/store.mjs');
  const target = join(work, `install-${count++}`), store = join(target, 'store');
  await install({release: await openRelease(v1, {trust}), target, apps: ['a', 'b']});
  const gate = () => { let open; const shut = new Promise(done => { open = done; }); return {shut, open}; };
  const snapshot = gate(), lease = gate(), leased = gate();
  const attempts = [];
  // The runtime reads the active set (v1) and stops before writing its lease.
  const runtime = openForRuntime(store, {trust, hooks: {
    afterSnapshot: async attempt => { attempts.push(attempt); if (attempt === 0) { snapshot.open(); await lease.shut; } },
    afterLease: async attempt => { if (attempt === 0) leased.open(); }}});
  await snapshot.shut;
  for (const release of [v2, v3]) {   // meanwhile two updates: v1 is now neither active nor previous
    served = join(release, 'online');
    await applyUpdate({...options, target, found: await checkUpdate({...options, active: await activeOf(target)})});
  }
  // A prune reads the leases (the runtime's is not written yet), then lets the runtime write it and check, then removes.
  const pruning = prune(target, {afterLeases: async () => { lease.open(); await leased.shut; await new Promise(done => setTimeout(done, 150)); }});
  const [{opened, giveBack, leased: held}, removed] = await Promise.all([runtime, pruning]);
  assert.ok(removed.some(r => r.startsWith('a/')), 'prune removed the v1 version of a, which its lease list did not have');
  assert.deepEqual(attempts, [0, 1], 'the runtime waited for the prune, found its snapshot gone and read the active set again');
  assert.equal(held, true);
  assert.equal((await readVerified(resolveRequest(opened, '/apps/a/index.html').file)).toString(), 'A v3');
  const leases = await readdir(join(store, 'leases'));
  assert.equal(leases.length, 1);
  const leasedVersions = JSON.parse(await readFile(join(store, 'leases', leases[0]), 'utf8')).packages.sort();
  assert.deepEqual(leasedVersions, opened.packages.map(p => `${p.manifest.id}/${p.root.split(/[\\/]/).pop()}`).sort(), 'the lease is exactly what was opened');
  await giveBack();
});

test('a prune still running when the wait is over: the runtime drops its lease and does not open its snapshot', async () => {
  const {openForRuntime} = await import('../desktop/src/store.mjs');
  const target = join(work, `install-${count++}`), store = join(target, 'store');
  await install({release: await openRelease(v1, {trust}), target, apps: ['a', 'b']});
  const gate = () => { let open; const shut = new Promise(done => { open = done; }); return {shut, open}; };
  const snapshot = gate(), lease = gate(), refused = gate();
  const attempts = [];
  const runtime = openForRuntime(store, {trust, wait: 200, hooks: {
    afterSnapshot: async attempt => { attempts.push(attempt); if (attempt === 0) { snapshot.open(); await lease.shut; } }}});
  await snapshot.shut;
  for (const release of [v2, v3]) {
    served = join(release, 'online');
    await applyUpdate({...options, target, found: await checkUpdate({...options, active: await activeOf(target)})});
  }
  // The prune has read the leases (the runtime's is not written yet) and is held past the runtime's wait.
  const pruning = prune(target, {afterLeases: async () => { lease.open(); await refused.shut; }});
  await assert.rejects(runtime, /maintenance of this installation is still running .*pruning\.json/);
  assert.deepEqual(attempts, [0], 'no retry on a snapshot that a running prune may remove');
  assert.deepEqual(await readdir(join(store, 'leases')).catch(() => []), [], 'the lease was given back');
  refused.open();
  const removed = await pruning;
  assert.ok(removed.some(r => r.startsWith('a/')), 'the prune went on and removed v1');
});

test('a prune marker of another computer holds a runtime back whatever its age', async () => {
  const {openForRuntime, PRUNING} = await import('../desktop/src/store.mjs');
  const target = join(work, `install-${count++}`), store = join(target, 'store');
  await install({release: await openRelease(v1, {trust}), target, apps: ['a', 'b']});
  await writeFile(join(store, PRUNING), JSON.stringify({pid: 1, host: 'another-computer.example', at: '2020-01-01T00:00:00.000Z'}));
  await assert.rejects(openForRuntime(store, {trust, wait: 100}), /still running .*an administrator can remove that file/);
  assert.deepEqual(await readdir(join(store, 'leases')).catch(() => []), []);
  await rm(join(store, PRUNING));
  const {giveBack} = await openForRuntime(store, {trust, wait: 100});
  await giveBack();
});

test('while the installation is being removed, no runtime opens it and no installation runs in it', async () => {
  const {openForRuntime, REMOVING} = await import('../desktop/src/store.mjs');
  const target = join(work, `install-${count++}`), store = join(target, 'store');
  await install({release: await openRelease(v1, {trust}), target, apps: ['a', 'b']});
  await writeFile(join(target, REMOVING), JSON.stringify({pid: process.pid}));
  await assert.rejects(openForRuntime(store, {trust}), /being uninstalled/);
  await assert.rejects(install({release: await openRelease(v2, {trust}), target, apps: ['a', 'b']}), /being uninstalled .*finish it/);
  await assert.rejects(prune(target), /being uninstalled/);
  assert.deepEqual(await readdir(join(store, 'leases')).catch(() => []), [], 'no lease left behind');
});

test('removing the whole installation (the Windows uninstaller) is refused while EEVL is open, then takes store and previous runtime', async () => {
  const {removeInstallation} = await import('../desktop/src/store.mjs');
  const {hostname} = await import('node:os');
  const target = join(work, `install-${count++}`), store = join(target, 'store');
  await install({release: await openRelease(v1, {trust}), target, apps: ['a', 'b']});
  for (const name of ['runtime', 'runtime.prev']) await mkdir(join(target, name), {recursive: true});   // the fixture has no runtime
  const runtime = spawn(process.execPath, ['-e', 'setTimeout(() => {}, 60000)']);   // an open EEVL of this computer
  try {
    await mkdir(join(store, 'leases'), {recursive: true});
    const lease = join(store, 'leases', `${hostname()}-${runtime.pid}.json`);
    await writeFile(lease, JSON.stringify({pid: runtime.pid, host: hostname(), at: new Date().toISOString(), packages: []}));
    await assert.rejects(removeInstallation(target), /EEVL Desktop is open \(process \d+\)/);
    assert.ok((await readdir(target)).includes('store'), 'nothing removed while it is open');
    assert.ok(!(await readdir(target)).includes('removing.json'), 'refused: no marker left, EEVL stays usable');
    const other = join(store, 'leases', 'lab-pc-7-42.json');   // a lease of another computer on a shared installation
    await writeFile(other, JSON.stringify({pid: 42, host: 'lab-pc-7', packages: []}));
    runtime.kill();
    await new Promise(done => runtime.once('exit', done));
    await assert.rejects(removeInstallation(target), /computer lab-pc-7/);
    await rm(other);
    // A runtime that starts once the marker is written does not open the installation.
    const {openForRuntime} = await import('../desktop/src/store.mjs');
    let late;
    assert.deepEqual(await removeInstallation(target, {afterMarker: async () => { late = await openForRuntime(store, {trust}).catch(error => error); }}),
      ['store', 'runtime.prev'], 'the lease of an ended process does not stop it');
    assert.match(String(late?.message), /being uninstalled/);
    const left = await readdir(target);
    assert.ok(!left.includes('store') && !left.includes('runtime.prev') && left.includes('runtime') && left.includes('removing.json'), left.join(' '));
    // Until the uninstaller deletes the marker (after the last file), nothing installs here; removing again resumes.
    await assert.rejects(install({release: await openRelease(v2, {trust}), target, apps: ['a', 'b']}), /being uninstalled/);
    assert.deepEqual(await removeInstallation(target), [], 'a second try resumes and changes nothing');
  } finally { runtime.kill(); }
});
