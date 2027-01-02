// D6 check of the installers (docs/EEVL-DESKTOP-D6.md), with the real runtimes: one signed release with the runtimes of
// Linux x64 and Windows x64 (the Windows one downloaded and checked against the SHA-256 pinned in the electron package),
// the installer folder of each platform, and the Windows .exe built with NSIS. The .exe is unpacked (7-Zip reads NSIS)
// and must hold exactly the signed Windows folder, which its own installer then checks whole with the trusted keys.
// The Linux folder is installed with its install.sh. Running the .exe is for a Windows machine (it cannot run here).
// Needs makensis and 7z; downloads the Windows runtime unless --runtime-win <folder> gives one.
// Usage: node desktop/scripts/check-d6-installer.mjs [--runtime-win <folder>] [--keep <folder>]
import assert from 'node:assert/strict';
import {execFileSync, spawn, spawnSync} from 'node:child_process';
import {generateKeyPairSync} from 'node:crypto';
import {mkdir, mkdtemp, readFile, readdir, rm, stat, writeFile} from 'node:fs/promises';
import {hostname, tmpdir} from 'node:os';
import {join, resolve} from 'node:path';
import {fileURLToPath} from 'node:url';

const desktop = resolve(fileURLToPath(new URL('../', import.meta.url)));
const args = process.argv.slice(2);
const option = name => { const i = args.indexOf(name); return i >= 0 ? args[i + 1] : null; };
const has = tool => spawnSync(tool, tool === '7z' ? ['i'] : ['-VERSION'], {stdio: 'ignore'}).status === 0;
if (!has('makensis') || !has('7z')) { console.log('SKIP: makensis and 7z are needed (apt-get install nsis p7zip-full)'); process.exit(0); }
const work = option('--keep') ? resolve(option('--keep')) : await mkdtemp(join(tmpdir(), 'eevl-d6-installer-'));
await mkdir(work, {recursive: true});
const node = (script, list, options = {}) => execFileSync(process.execPath, [join(desktop, 'scripts', script), ...list], {encoding: 'utf8', ...options});
const step = text => console.log(`• ${text}`);

const {privateKey, publicKey} = generateKeyPairSync('ed25519');
const key = join(work, 'release.pem'), trust = join(work, 'trust');
await mkdir(trust, {recursive: true});
await writeFile(key, privateKey.export({type: 'pkcs8', format: 'pem'}), {mode: 0o600});
await writeFile(join(trust, 'eevl-check.pem'), publicKey.export({type: 'spki', format: 'pem'}));

let win = option('--runtime-win') ? resolve(option('--runtime-win')) : null;
if (!win) { win = join(work, 'runtime-win32-x64'); step(node('fetch-runtime.mjs', ['win32-x64', '--out', win]).trim()); }

const full = join(work, 'release'), folders = {win: join(work, 'win32-x64'), linux: join(work, 'linux-x64')};
node('build-release.mjs', ['fast-sim', '--runtime', '--runtime-dist', `win32-x64=${win}`, '--online', '--key', key, '--key-id', 'eevl-check', '--channel', 'check', '--out', full]);
const index = JSON.parse(await readFile(join(full, 'eevl-release.json'), 'utf8'));
assert.deepEqual(index.packages.filter(p => p.kind === 'runtime').map(p => p.id).sort(), ['runtime-linux-x64', 'runtime-win32-x64']);
step(`release ${index.version} with both runtimes, signed`);
node('split-release.mjs', ['--from', full, '--platform', 'win32-x64', '--out', folders.win, '--key', key]);
node('split-release.mjs', ['--from', full, '--platform', 'linux-x64', '--out', folders.linux, '--key', key]);
// The Windows folder as the IT staff checks it with OpenSSL before using it (docs/EEVL-DESKTOP-D3.md).
execFileSync('openssl', ['pkeyutl', '-verify', '-pubin', '-inkey', join(trust, 'eevl-check.pem'), '-rawin', '-in', join(folders.win, 'SHA256SUMS'), '-sigfile', join(folders.win, 'SHA256SUMS.sig')], {stdio: 'ignore'});
step('one folder per platform, each with its own signed list (OpenSSL)');

const exe = join(work, 'eevl-desktop-setup.exe');
node('build-installer.mjs', ['--from', folders.win, '--trust', trust, '--out', exe, '--fast'], {stdio: 'ignore'});
const unpacked = join(work, 'unpacked');
execFileSync('7z', ['x', '-y', `-o${unpacked}`, exe], {stdio: 'ignore'});
const top = (await readdir(unpacked)).sort();
assert.deepEqual(top, ['$PLUGINSDIR', 'uninstall.exe'].sort(), `unexpected contents of the .exe: ${top}`);
const carried = join(unpacked, '$PLUGINSDIR', 'release');
const list = async dir => (await readdir(dir, {recursive: true, withFileTypes: true})).filter(e => e.isFile()).map(e => join(e.parentPath, e.name).slice(dir.length + 1)).sort();
const [a, b] = [await list(carried), await list(folders.win)];
assert.deepEqual(a, b, 'the .exe does not carry exactly the signed Windows folder');
for (const f of a) assert.ok((await readFile(join(carried, f))).equals(await readFile(join(folders.win, f))), `${f} differs in the .exe`);
assert.match(node('eevl-install.mjs', ['verify', '--from', carried, '--trust', trust]), /every file of the folder checked/);
step(`the .exe (${((await stat(exe)).size / 1048576).toFixed(0)} MiB) carries exactly the signed Windows folder, which its installer accepts`);

// The Linux folder, installed by its own script; then the installed runtime lists what it has.
const target = join(work, 'installation');
const out = execFileSync(join(folders.linux, 'install.sh'), ['--to', target, '--trust', trust], {encoding: 'utf8'});
assert.match(out, /Installed: .*runtime-linux-x64/);
const listed = execFileSync(join(target, 'runtime', 'eevl-desktop'), [join(target, 'runtime', 'resources/app/scripts/eevl-install.mjs'), 'list', '--to', target],
  {encoding: 'utf8', env: {...process.env, ELECTRON_RUN_AS_NODE: '1'}});
assert.match(listed, /fast-sim/);
step('the Linux folder installed by its install.sh; the installed runtime lists fast-sim');

// What the uninstaller runs first (eevl-install remove, with the installed runtime): refused while EEVL is open.
const installer = (args, env = {}) => execFileSync(join(target, 'runtime', 'eevl-desktop'),
  [join(target, 'runtime', 'resources/app/scripts/eevl-install.mjs'), ...args],
  {encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'], env: {...process.env, ELECTRON_RUN_AS_NODE: '1', ...env}});
const open = spawn(process.execPath, ['-e', 'setTimeout(() => {}, 60000)']);
await mkdir(join(target, 'store', 'leases'), {recursive: true});
await writeFile(join(target, 'store', 'leases', `${hostname()}-${open.pid}.json`), JSON.stringify({pid: open.pid, host: hostname(), packages: []}));
assert.throws(() => installer(['remove', '--to', target]), error => /EEVL Desktop is open/.test(String(error.stderr)));
open.kill();
await new Promise(done => open.once('exit', done));
assert.match(installer(['remove', '--to', target]), /Removed store/);
assert.ok(!(await readdir(target)).includes('store'));
step('before uninstalling: refused while a runtime holds a lease, then the store is removed under the lock');
if (!option('--keep')) await rm(work, {recursive: true, force: true});
console.log('D6 installers: PASS');
