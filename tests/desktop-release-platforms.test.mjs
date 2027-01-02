// EEVL Desktop D6: one signed release with the runtimes of several platforms, and the installer folder of each platform
// (desktop/scripts/build-release.mjs --runtime-dist, split-release.mjs, build-installer.mjs). The .exe itself is built
// and unpacked by desktop/scripts/check-d6-installer.mjs (NSIS); running it is for a Windows machine.
import test from 'node:test';
import assert from 'node:assert/strict';
import {execFileSync, spawnSync} from 'node:child_process';
import {generateKeyPairSync} from 'node:crypto';
import {mkdir, mkdtemp, readFile, readdir, rm, stat, writeFile} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {fileURLToPath} from 'node:url';
import {install, loadTrust, openRelease} from '../desktop/src/store.mjs';

const repo = fileURLToPath(new URL('../', import.meta.url));
const work = await mkdtemp(join(tmpdir(), 'eevl-desktop-platforms-'));
test.after(() => rm(work, {recursive: true, force: true}));
const here = `${process.platform}-${process.arch}`;
const other = process.platform === 'win32' ? 'linux-x64' : 'win32-x64';
const put = async (root, files) => { for (const [path, text] of Object.entries(files)) { await mkdir(join(root, path, '..'), {recursive: true}); await writeFile(join(root, path), text); } };

const source = join(work, 'repo');
await put(source, {
  'index.html': 'portal', 'apps/a/index.html': 'A', 'apps/b/index.html': 'B',
  'data/offline-manifest.json': JSON.stringify({version: 1, integrations: {}, simulators: {
    a: {path: 'apps/a/index.html', files: ['index.html', 'apps/a/index.html']}, b: {path: 'apps/b/index.html', files: ['index.html', 'apps/b/index.html']}}}),
});
const git = (...a) => execFileSync('git', ['-c', 'user.email=t@example.invalid', '-c', 'user.name=t', '-c', 'commit.gpgsign=false', ...a], {cwd: source, stdio: 'ignore'});
git('init', '-q'); git('add', '.'); git('commit', '-qm', 'v1');
// Stand-ins for the runtimes (the real ones: check-d3.mjs and check-d6-installer.mjs).
const runtimeHere = join(work, 'runtime-here'), runtimeOther = join(work, 'runtime-other');
await put(runtimeHere, {[process.platform === 'win32' ? 'electron.exe' : 'electron']: 'here'});
await put(runtimeOther, {[other.startsWith('win32') ? 'electron.exe' : 'electron']: 'other', 'locales/en-US.pak': 'x'});

async function keyPair(name) {
  const dir = join(work, `keys-${name}`), {privateKey, publicKey} = generateKeyPairSync('ed25519');
  await mkdir(join(dir, 'trust'), {recursive: true});
  await writeFile(join(dir, 'private.pem'), privateKey.export({type: 'pkcs8', format: 'pem'}));
  await writeFile(join(dir, 'trust', `${name}.pem`), publicKey.export({type: 'spki', format: 'pem'}));
  return {privateKey: join(dir, 'private.pem'), trustDir: join(dir, 'trust')};
}
const lab = await keyPair('lab'), stranger = await keyPair('stranger');
const trust = await loadTrust([lab.trustDir]);
const node = (script, args) => spawnSync(process.execPath, [join(repo, 'desktop/scripts', script), ...args], {encoding: 'utf8'});
let count = 0;
const full = join(work, 'full');
const built = node('build-release.mjs', ['a', '--root', source, '--out', full, '--key', lab.privateKey, '--key-id', 'lab',
  '--runtime-from', runtimeHere, '--runtime-dist', `${other}=${runtimeOther}`]);
const split = (platform, from = full, key = lab.privateKey) => {
  const out = join(work, `split-${count++}`);
  return {out, run: node('split-release.mjs', ['--from', from, '--platform', platform, '--out', out, '--key', key])};
};
const files = async dir => (await readdir(dir, {recursive: true, withFileTypes: true})).filter(e => e.isFile()).map(e => join(e.parentPath, e.name).slice(dir.length + 1).replaceAll('\\', '/')).sort();

test('one index lists the runtime of every platform; each gets its install script', async () => {
  assert.equal(built.status, 0, built.stderr);
  const release = await openRelease(full, {trust, whole: true});
  assert.deepEqual(release.index.packages.map(p => p.id).sort(), ['a', 'common', `runtime-${here}`, `runtime-${other}`].sort());
  const names = await readdir(full);
  assert.ok(names.includes('install.cmd') && names.includes('install.sh'));
  if (process.platform !== 'win32') assert.match(await readFile(join(full, 'install.sh'), 'utf8'), new RegExp(`rt=runtime-${here} ;;`));
  const bad = node('build-release.mjs', ['a', '--root', source, '--out', join(work, 'bad'), '--runtime-dist', `${other}=${source}`]);
  assert.notEqual(bad.status, 0);
  assert.match(bad.stderr, /is not an Electron runtime/);
  assert.match(node('build-release.mjs', ['a', '--root', source, '--out', join(work, 'bad2'), '--runtime-dist', `darwin-arm64=${runtimeOther}`]).stderr, /macOS comes in D9/);
});

test('the folder of a platform: the same signed index, only its runtime and script, its own signed list', async () => {
  const {out, run} = split(other);
  assert.equal(run.status, 0, run.stderr);
  const release = await openRelease(out, {trust, whole: true});
  assert.deepEqual(await readFile(join(out, 'eevl-release.json')), await readFile(join(full, 'eevl-release.json')));
  const all = await files(out);
  assert.ok(all.some(f => f.startsWith(`packages/runtime-${other}/`)));
  assert.ok(!all.some(f => f.startsWith(`packages/runtime-${here}/`)));
  assert.ok(!all.some(f => f.startsWith('online/')));
  assert.ok(all.includes(other.startsWith('win32') ? 'install.cmd' : 'install.sh'));
  assert.ok(!all.includes(other.startsWith('win32') ? 'install.sh' : 'install.cmd'));
  assert.equal(release.index.packages.length, 4);   // the index still lists both runtimes
  // Nothing can be added to it afterwards, not even in the other platform's place.
  await put(out, {[`packages/runtime-${here}/eevl-desktop`]: 'planted'});
  await assert.rejects(openRelease(out, {trust, whole: true}), /holds what its signed list does not/);
});

test('installing the folder of another platform installs the packages and no runtime', async () => {
  const {out} = split(other);
  const target = join(work, 'installation');
  const placed = await install({release: await openRelease(out, {trust, whole: true}), target, apps: ['a'], runtime: true});
  assert.deepEqual(placed.sort(), ['a', 'common']);
  assert.equal(await stat(join(target, 'runtime')).then(() => true, () => false), false);
  const cli = node('eevl-install.mjs', ['install', '--from', out, '--to', join(work, 'installation-cli'), '--trust', lab.trustDir]);
  assert.equal(cli.status, 0, cli.stderr);
  assert.match(cli.stdout, /no runtime for this platform/);
  const own = split(here);
  const mine = await install({release: await openRelease(own.out, {trust, whole: true}), target: join(work, 'installation-own'), apps: ['a'], runtime: true});
  assert.ok(mine.includes(`runtime-${here}`));
});

test('splitting needs the key that signed the release; a missing runtime or a bad platform is refused', async () => {
  assert.match(split(other, full, stranger.privateKey).run.stderr, /not signed with this key/);
  const {run} = split('linux-arm64');
  assert.notEqual(run.status, 0);
  assert.match(run.stderr, /has no runtime-linux-arm64/);
  assert.equal(split('darwin-arm64').run.status, 2);
});

test('the Windows installer is built only from a folder the trusted keys signed, with the Windows runtime', async () => {
  const exe = join(work, 'out', 'setup.exe');
  const untrusted = node('build-installer.mjs', ['--from', full, '--trust', stranger.trustDir, '--out', exe]);
  assert.notEqual(untrusted.status, 0);
  assert.match(untrusted.stderr, /untrusted key/);
  if (other !== 'win32-x64') return;
  const {out} = split(here);   // this machine's folder: no Windows runtime
  const noWindows = node('build-installer.mjs', ['--from', out, '--trust', lab.trustDir, '--out', exe]);
  assert.notEqual(noWindows.status, 0);
  assert.match(noWindows.stderr, /no Windows runtime/);
  assert.equal(node('build-installer.mjs', ['--from', out, '--trust', lab.trustDir, '--out', join(work, 'setup.msi')]).status, 2);
});

test('Windows x64 and ARM64 in one release (D9): install.cmd picks the runtime of the machine; each folder keeps one', async () => {
  const x64 = join(work, 'rt-win-x64'), arm = join(work, 'rt-win-arm64');
  await put(x64, {'electron.exe': 'x64'});
  await put(arm, {'electron.exe': 'arm64'});
  const both = join(work, 'both-windows');
  const run = node('build-release.mjs', ['a', '--root', source, '--out', both, '--key', lab.privateKey, '--key-id', 'lab',
    '--runtime-dist', `win32-x64=${x64}`, '--runtime-dist', `win32-arm64=${arm}`]);
  assert.equal(run.status, 0, run.stderr);
  const cmd = await readFile(join(both, 'install.cmd'), 'utf8');
  assert.match(cmd, /if \/I "%PROCESSOR_ARCHITECTURE%"=="ARM64" set arm=1/);
  assert.match(cmd, /if \/I "%PROCESSOR_ARCHITEW6432%"=="ARM64" set arm=1/, 'also from a 32-bit prompt on ARM64');
  assert.match(cmd, /if defined arm if exist "%~dp0packages\\runtime-win32-arm64\\eevl-desktop\.exe" set rt=runtime-win32-arm64/);
  assert.match(cmd, /if not defined rt if exist "%~dp0packages\\runtime-win32-x64\\eevl-desktop\.exe" set rt=runtime-win32-x64/, 'x64 otherwise (emulated on ARM64)');
  assert.ok(cmd.split('\r\n').length > 10 && !/\n(?<!\r\n)/.test(cmd.replace(/\r\n/g, '')), 'CRLF lines');
  const splitArm = join(work, 'split-win-arm64');
  assert.equal(node('split-release.mjs', ['--from', both, '--platform', 'win32-arm64', '--out', splitArm, '--key', lab.privateKey]).status, 0);
  const kept = await readdir(join(splitArm, 'packages'));
  assert.ok(kept.includes('runtime-win32-arm64') && !kept.includes('runtime-win32-x64'), kept.join(' '));
  assert.equal(await readFile(join(splitArm, 'install.cmd'), 'utf8'), cmd, 'the same script, which finds the one runtime the folder has');
  const exe = join(work, 'out', 'both.exe');
  const two = node('build-installer.mjs', ['--from', both, '--trust', lab.trustDir, '--out', exe]);
  assert.notEqual(two.status, 0);
  assert.match(two.stderr, /two Windows runtimes: split it/);
});

test('the key signs only after the Windows (x64, ARM64) and Linux (x64, ARM64) checks passed on the same commit', async () => {
  const release = await readFile(join(repo, '.github/workflows/desktop-release.yml'), 'utf8');
  assert.match(release, /\n {2}sign:\n(?: {4}.*\n)*? {4}needs: \[build, windows, linux\]\n/);
  assert.match(release, /\n {2}linux:\n(?: {4}.*\n)*? {4}uses: \.\/\.github\/workflows\/desktop\.yml\n/);
  assert.match(release, /\n {2}windows:\n(?: {4}.*\n)*? {4}uses: \.\/\.github\/workflows\/desktop-windows\.yml\n/);
  const linux = await readFile(join(repo, '.github/workflows/desktop.yml'), 'utf8');
  assert.match(linux, /\n {2}workflow_call:\n/);
  assert.match(linux, /runner: ubuntu-24\.04-arm, arch: arm64/);
  const windows = await readFile(join(repo, '.github/workflows/desktop-windows.yml'), 'utf8');
  assert.match(windows, /\n {2}workflow_call:\n/);
  assert.match(windows, /runner: windows-11-arm, arch: arm64/);
  assert.match(windows, /-OtherSetup /, 'the other architecture\'s installer is tried on each Windows');
  const nsis = await readFile(join(repo, 'desktop/installer/eevl-desktop.nsi'), 'utf8');
  assert.match(nsis, /"Architecture" "\$\{ARCH\}"/, 'the uninstall entry names the architecture');
  assert.match(nsis, /ReadRegStr \$1 HKLM "\$\{UNINSTALL_KEY\}" "Architecture"\n\s*StrCmp \$1 "\$\{OTHER_ARCH\}" 0 archOk/, 'an installation of the other architecture is refused');
});
