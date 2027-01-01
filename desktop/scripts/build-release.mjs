// Build a release of EEVL Desktop (D3): modular packages and a signed index, from one commit of the repository.
//   common          the portal (the Launcher) and what every catalogue application shares: the files present in the
//                   inventory of every simulator of data/offline-manifest.json, plus the catalogue's thumbnails
//   <application>   its inventory in data/offline-manifest.json minus what `common` already holds; depends on common
// No list is kept by hand. Identical files are stored once (in common), and every file is listed with size and SHA-256.
// The index is signed with Ed25519 when a private key is given; without one the release is a development build that
// no installer accepts unless told to (--allow-unsigned), and that no update ever accepts.
//   runtime-<os>-<arch>  (with --runtime) the Electron runtime of this machine's platform with the desktop host in
//                   resources/app: the complete offline installer is this release with its runtime (desktop/scripts/eevl-install.mjs)
//   --online        also the online update (D6, desktop/src/online.mjs): online/ holds the index, its signature and one
//                   archive per package (<id>.eevlpkg, named with size and SHA-256 in the signed index), the flat set of
//                   files a GitHub Release publishes
// Usage: node desktop/scripts/build-release.mjs <id> [<id> ...] [--runtime] [--online] [--out <folder>] [--key <private.pem> --key-id <name>]
//        [--channel <name>] [--serial <n>] [--root <repository>] [--runtime-from <folder>] [--runtime-dist <os>-<arch>=<folder>]...
//        (default folder: artifacts/desktop/release)
// The serial grows with every release (by default the commit's time in seconds): an update online never goes to a lower one.
// With a key, SHA256SUMS lists every file of the folder and SHA256SUMS.sig signs it (raw Ed25519, checkable with OpenSSL).
import {execFileSync} from 'node:child_process';
import {createPrivateKey, sign} from 'node:crypto';
import {copyFile, mkdir, readFile, readdir, rm, stat, writeFile} from 'node:fs/promises';
import {dirname, join, resolve} from 'node:path';
import {fileURLToPath} from 'node:url';
import {PACKAGE_FORMAT, PACKAGE_MANIFEST, isSafeRelativePath, packageHashOf, sha256} from '../src/package-store.mjs';
import {RELEASE_INDEX, RELEASE_SIGNATURE} from '../src/store.mjs';
import {packArchive} from '../src/online.mjs';
import {prepareOutput} from './lib/output.mjs';
import {writeSums} from './lib/sums.mjs';

const desktop = resolve(fileURLToPath(new URL('../', import.meta.url)));
const args = process.argv.slice(2);
const valued = new Set(['--out', '--key', '--key-id', '--channel', '--root', '--runtime-from', '--runtime-dist', '--serial']);
const option = name => { const i = args.indexOf(name); return i >= 0 ? args[i + 1] : null; };
const ids = args.filter((a, i) => !a.startsWith('--') && !valued.has(args[i - 1]));
const repo = resolve(option('--root') ?? resolve(desktop, '..'));
const out = resolve(option('--out') ?? resolve(repo, 'artifacts/desktop/release'));
if (!ids.length || ids.some(id => !/^[a-z0-9-]+$/.test(id) || id === 'common')) { console.error('usage: build-release.mjs <id> [<id> ...] [--out <folder>] [--key <private.pem> --key-id <name>]'); process.exit(2); }
if (!!option('--key') !== !!option('--key-id') || (option('--key-id') && !/^[a-z0-9-]+$/.test(option('--key-id')))) { console.error('--key and --key-id go together (key id: lowercase letters, digits, hyphens)'); process.exit(2); }

const inventory = JSON.parse(await readFile(resolve(repo, 'data/offline-manifest.json'), 'utf8'));
const lists = Object.values(inventory.simulators ?? {}).map(s => new Set(s.files));
const common = new Set(lists.length ? [...lists[0]].filter(f => lists.every(l => l.has(f))) : []);
const catalogue = JSON.parse(await readFile(resolve(repo, 'data/simulators.json'), 'utf8').catch(() => '[]'));
for (const s of catalogue) {
  if (typeof s.thumbnail === 'string' && isSafeRelativePath(s.thumbnail) && await stat(resolve(repo, s.thumbnail)).then(i => i.isFile(), () => false)) common.add(s.thumbnail);
}
if (!common.has('index.html')) { console.error('the common part of the inventory has no portal (index.html)'); process.exit(1); }
const git = (...a) => { try { return execFileSync('git', a, {cwd: repo, encoding: 'utf8'}).trim(); } catch { return null; } };
const commit = git('rev-parse', 'HEAD');
if (!commit) { console.error('the release must be built from a git checkout'); process.exit(1); }
const version = `${JSON.parse(await readFile(resolve(desktop, 'package.json'), 'utf8')).version}+${commit.slice(0, 12)}`;
const serial = option('--serial') !== null ? Number(option('--serial')) : Number(git('log', '-1', '--format=%ct'));
if (!Number.isSafeInteger(serial) || serial < 0) { console.error('--serial must be a whole number'); process.exit(2); }

await prepareOutput(out, {repo, marker: RELEASE_INDEX});
// `sources` maps each path of the package to the file it is copied from (the repository by default).
async function writePackage(id, kind, entry, paths, dependsOn, sources = new Map()) {
  const dir = join(out, 'packages', id), files = [];
  for (const path of [...paths].sort()) {
    if (!isSafeRelativePath(path)) throw Error(`unsafe path in the inventory: ${path}`);
    const source = sources.get(path) ?? resolve(repo, path);
    const bytes = await readFile(source);
    await mkdir(dirname(join(dir, path)), {recursive: true});
    await copyFile(source, join(dir, path));
    files.push({path, size: bytes.length, sha256: sha256(bytes)});
  }
  // The manifest depends only on the package's own files (the commit where they last changed, not the release's): a
  // package that did not change is byte for byte the same in the next release, and an update does not download it again.
  const own = kind === 'runtime' ? ['desktop/src', 'desktop/scripts/eevl-install.mjs', 'desktop/package.json', 'desktop/package-lock.json'] : [...paths];
  const manifest = {format: PACKAGE_FORMAT, id, kind, app: id, entry, apps: kind === 'app' ? [{id, entry}] : undefined, dependsOn,
    commit: git('log', '-1', '--format=%H', '--', ...own) || commit, worktreeClean: !git('status', '--porcelain', '--', ...own), files, packageHash: packageHashOf(files)};
  const manifestBytes = Buffer.from(JSON.stringify(manifest, null, 1) + '\n');
  await writeFile(join(dir, PACKAGE_MANIFEST), manifestBytes);
  // The index signs the manifest's exact bytes too: its metadata (entry, identity, dependencies) cannot change unnoticed.
  return {id, kind, packageHash: manifest.packageHash, manifestHash: sha256(manifestBytes), bytes: files.reduce((s, f) => s + f.size, 0), fileCount: files.length, dependsOn};
}
const packages = [await writePackage('common', 'common', 'index.html', common, [])];
for (const id of ids) {
  const entry = inventory.simulators?.[id] ?? inventory.integrations?.[id];
  if (!entry) { console.error(`${id} is not in data/offline-manifest.json`); process.exit(1); }
  packages.push(await writePackage(id, 'app', entry.path, entry.files.filter(f => !common.has(f)), ['common']));
}
// Runtimes: --runtime (this machine's, from the pinned electron package), --runtime-from <folder> (this machine's id, a
// stand-in in the tests) and --runtime-dist <os>-<arch>=<folder> (another platform's, from fetch-runtime.mjs; repeatable).
// One index lists every runtime, so an installation of any platform learns from the same online index that its runtime
// changed; a folder for one platform (split-release.mjs) keeps only its own runtime.
const runtimes = new Map();
if (args.includes('--runtime') || option('--runtime-from')) runtimes.set(`${process.platform}-${process.arch}`, resolve(option('--runtime-from') ?? resolve(desktop, 'node_modules/electron/dist')));
for (const spec of args.flatMap((a, i) => a === '--runtime-dist' ? [args[i + 1]] : [])) {
  const m = /^((?:win32|linux)-(?:x64|arm64))=(.+)$/.exec(spec ?? '');
  if (!m) { console.error('--runtime-dist <win32|linux>-<x64|arm64>=<folder> (macOS comes in D9)'); process.exit(2); }
  if (runtimes.has(m[1])) { console.error(`two runtimes for ${m[1]}`); process.exit(2); }
  runtimes.set(m[1], resolve(m[2]));
}
for (const [platform, dist] of runtimes) {
  // The runtime of a platform: Electron as the pinned package brings it, and the host (desktop/src, the installer and a
  // package.json) in resources/app, where Electron loads an application from.
  const os = platform.split('-')[0];
  const sources = new Map();
  const walk = async (dir, prefix) => {
    for (const e of await readdir(dir, {withFileTypes: true})) {
      const from = join(dir, e.name), path = prefix ? `${prefix}/${e.name}` : e.name;
      if (e.isDirectory()) await walk(from, path);
      else if (e.isFile()) sources.set(path === 'electron' ? 'eevl-desktop' : path === 'electron.exe' ? 'eevl-desktop.exe' : path, from);
      else throw Error(`the runtime holds a link, not supported yet: ${path}`);
    }
  };
  await walk(dist, '');
  if (sources.has('resources/default_app.asar')) sources.delete('resources/default_app.asar');
  await walk(resolve(desktop, 'src'), 'resources/app/src');
  sources.set('resources/app/scripts/eevl-install.mjs', resolve(desktop, 'scripts/eevl-install.mjs'));
  const host = JSON.parse(await readFile(resolve(desktop, 'package.json'), 'utf8'));
  const hostPackage = join(out, '.host-package.json');
  await mkdir(out, {recursive: true});
  await writeFile(hostPackage, JSON.stringify({name: host.name, version: host.version, private: true, type: 'module', main: 'src/main.mjs', license: host.license}, null, 2) + '\n');
  sources.set('resources/app/package.json', hostPackage);
  // The executable is renamed (the rest of the runtime finds its files relative to it).
  const executable = os === 'win32' ? 'eevl-desktop.exe' : 'eevl-desktop';
  if (!sources.has(executable)) throw Error(`${dist} is not an Electron runtime for ${platform} (no ${os === 'win32' ? 'electron.exe' : 'electron'})`);
  const runtimeId = `runtime-${platform}`;
  packages.push(await writePackage(runtimeId, 'runtime', executable, [...sources.keys()], [], sources));
  await rm(hostPackage);
}
// The complete offline installer: this folder, with a script that runs the installer on the Node inside the runtime.
// One install.cmd for the Windows runtimes of the folder (D9: x64 and ARM64): on an ARM64 Windows the ARM64 runtime if
// the folder has it, otherwise the x64 one (it also runs there, under emulation); a folder of one platform keeps one.
const windows = [...runtimes.keys()].filter(p => p.startsWith('win32-'));
if (windows.length) {
  const run = id => `"%~dp0packages\\${id}\\eevl-desktop.exe" "%~dp0packages\\${id}\\resources\\app\\scripts\\eevl-install.mjs" install --from "%~dp0." %*`;
  const lines = ['@echo off', 'rem Check this folder first (SHA256SUMS and SHA256SUMS.sig, docs/EEVL-DESKTOP-D3.md) or install it with an EEVL Desktop already installed.',
    'setlocal', 'set ELECTRON_RUN_AS_NODE=1', 'set rt=', 'set arm=',
    'if /I "%PROCESSOR_ARCHITECTURE%"=="ARM64" set arm=1', 'if /I "%PROCESSOR_ARCHITEW6432%"=="ARM64" set arm=1',
    'if defined arm if exist "%~dp0packages\\runtime-win32-arm64\\eevl-desktop.exe" set rt=runtime-win32-arm64',
    'if not defined rt if exist "%~dp0packages\\runtime-win32-x64\\eevl-desktop.exe" set rt=runtime-win32-x64',
    'if not defined rt (echo install.cmd: this folder has no runtime for this Windows & exit /b 1)',
    'if "%rt%"=="runtime-win32-arm64" goto arm64', run('runtime-win32-x64'), 'exit /b %errorlevel%', ':arm64', run('runtime-win32-arm64'), 'exit /b %errorlevel%'];
  await writeFile(join(out, 'install.cmd'), lines.join('\r\n') + '\r\n');
}
// One install.sh for the Unix runtimes of the folder: it picks the one of the machine it runs on.
const unix = [...runtimes.keys()].filter(p => !p.startsWith('win32-'));
if (unix.length) {
  const cases = unix.map(p => `  ${{'linux-x64': 'Linux-x86_64', 'linux-arm64': 'Linux-aarch64', 'darwin-x64': 'Darwin-x86_64', 'darwin-arm64': 'Darwin-arm64'}[p]}) rt=runtime-${p} ;;`).join('\n');
  await writeFile(join(out, 'install.sh'), `#!/bin/sh\n# Installs this release without network (desktop/scripts/eevl-install.mjs): ./install.sh --to <folder> --trust <folder of trusted keys>\n# This script and the runtime it starts come from this folder: check the folder first (SHA256SUMS and SHA256SUMS.sig, see\n# docs/EEVL-DESKTOP-D3.md) or install it with an EEVL Desktop already installed, which checks every file before using it.\ndir=$(cd "$(dirname "$0")" && pwd)\ncase "$(uname -s)-$(uname -m)" in\n${cases}\n  *) echo "install.sh: this folder has no runtime for $(uname -s) $(uname -m)" >&2; exit 1 ;;\nesac\nELECTRON_RUN_AS_NODE=1 exec "$dir/packages/$rt/eevl-desktop" "$dir/packages/$rt/resources/app/scripts/eevl-install.mjs" install --from "$dir" "$@"\n`, {mode: 0o755});
}
if (args.includes('--online')) {
  await mkdir(join(out, 'online'), {recursive: true});
  for (const p of packages.filter(p => p.kind !== 'runtime')) {
    const bytes = await packArchive(join(out, 'packages', p.id));
    const name = `${p.id}.eevlpkg`;
    await writeFile(join(out, 'online', name), bytes);
    p.archive = {name, size: bytes.length, sha256: sha256(bytes)};
  }
}
const index = {format: 2, channel: option('--channel') ?? 'development', version, serial, commit, created: new Date().toISOString(), packages};
const indexBytes = Buffer.from(JSON.stringify(index, null, 1) + '\n');
await writeFile(join(out, RELEASE_INDEX), indexBytes);
if (option('--key')) {
  const key = createPrivateKey(await readFile(resolve(option('--key')), 'utf8'));
  if (key.asymmetricKeyType !== 'ed25519') { console.error('the signing key must be Ed25519'); process.exit(1); }
  await writeFile(join(out, RELEASE_SIGNATURE), JSON.stringify({keyId: option('--key-id'), signature: sign(null, indexBytes, key).toString('base64')}) + '\n');
}
if (args.includes('--online')) {
  await copyFile(join(out, RELEASE_INDEX), join(out, 'online', RELEASE_INDEX));
  if (option('--key')) await copyFile(join(out, RELEASE_SIGNATURE), join(out, 'online', RELEASE_SIGNATURE));
}
// The list of every file of the folder (scripts and runtime included), signed with the same key: the whole installer can
// be checked before anything in it runs, with OpenSSL (docs/EEVL-DESKTOP-D3.md) or with an EEVL already installed.
if (option('--key')) await writeSums(out, createPrivateKey(await readFile(resolve(option('--key')), 'utf8')));
const total = packages.reduce((s, p) => s + p.bytes, 0);
console.log(`Release ${version} (${index.channel}${option('--key') ? `, signed by ${option('--key-id')}` : ', NOT signed: development only'}): ${packages.map(p => `${p.id} ${p.fileCount} files`).join(', ')}; ${(total / 1048576).toFixed(1)} MiB`);
console.log(`  ${out}`);
