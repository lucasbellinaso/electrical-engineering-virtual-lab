// Installer of EEVL Desktop (D3), without network: installs a signed release (the complete offline installer: a folder
// copied from a pen drive or the university's network) into an installation folder, and uninstalls applications.
//   install   --from <release> --to <installation> [--apps <id,id>|all] [--trust <folder>]... [--allow-unsigned]
//   uninstall --to <installation> <id>
//   list      --to <installation>
// It runs with the Node that comes inside the runtime (ELECTRON_RUN_AS_NODE=1; install.sh / install.cmd of the release) or
// with any Node 22. The release is trusted only if its signature verifies with a public key of the trust store, which is
// never taken from the release itself: --trust folders and the system folder of the administrators
// (/etc/eevl/trust on Linux and macOS, %ProgramData%\EEVL\trust on Windows). The key's fingerprint is printed so the
// laboratory staff can compare it with the one the project publishes.
// Installation folder: runtime/ (Electron and the host, replaced only after the new one is checked), store/ (packages).
// Projects and user data are never in it, so reinstalling a newer release or uninstalling keeps them.
import {createHash, randomUUID} from 'node:crypto';
import {cp, mkdir, rename, rm, stat} from 'node:fs/promises';
import {isAbsolute, join, relative, resolve} from 'node:path';
import {openPackage} from '../src/package-store.mjs';
import {install, loadTrust, openRelease, openStore, uninstall} from '../src/store.mjs';

const [command, ...rest] = process.argv.slice(2);
const many = name => rest.flatMap((a, i) => a === name ? [rest[i + 1]] : []);
const option = name => many(name)[0] ?? null;
const positional = rest.filter((a, i) => !a.startsWith('--') && !['--from', '--to', '--apps', '--trust'].includes(rest[i - 1]));
const fail = message => { console.error(`eevl-install: ${message}`); process.exit(1); };
const target = option('--to') ? resolve(option('--to')) : null;
if (!target) fail('--to <installation folder> is required');
const store = join(target, 'store');
const systemTrust = process.platform === 'win32' ? join(process.env.ProgramData ?? 'C:\\ProgramData', 'EEVL', 'trust') : '/etc/eevl/trust';

try {
  if (command === 'install') {
    const from = option('--from') ? resolve(option('--from')) : fail('--from <release folder> is required');
    const trustDirs = [...many('--trust').map(d => resolve(d)), systemTrust];
    for (const dir of trustDirs) {
      const rel = relative(from, dir);
      if (rel === '' || (!rel.startsWith('..') && !isAbsolute(rel))) fail(`the trusted keys cannot come from the release itself (${dir})`);
    }
    const trust = await loadTrust(trustDirs);
    const release = await openRelease(from, {trust, allowUnsigned: rest.includes('--allow-unsigned')});
    if (release.signed) {
      const fingerprint = createHash('sha256').update(trust.get(release.keyId).export({type: 'spki', format: 'der'})).digest('hex');
      console.log(`Release ${release.index.version} signed by ${release.keyId} (SHA-256 of the key ${fingerprint.match(/.{4}/g).join(' ')})`);
    } else console.log(`Release ${release.index.version} NOT signed (development build, accepted because of --allow-unsigned)`);
    await mkdir(target, {recursive: true});
    // Runtime of this platform, if the release brings it: copied aside, checked, then swapped in.
    const runtime = release.index.packages.find(p => p.kind === 'runtime' && p.id === `runtime-${process.platform}-${process.arch}`);
    if (runtime) {
      const staging = join(target, `.runtime-${randomUUID()}`), current = join(target, 'runtime');
      try {
        await cp(join(release.root, 'packages', runtime.id), staging, {recursive: true, verbatimSymlinks: true, errorOnExist: true});
        const pkg = await openPackage(staging);
        if (pkg.manifest.packageHash !== runtime.packageHash || pkg.manifest.id !== runtime.id) throw Error('the runtime does not match the signed release');
        const old = join(target, `.runtime-old-${randomUUID()}`);
        const had = await stat(current).then(() => true, () => false);
        if (had) await rename(current, old);
        await rename(staging, current);
        if (had) await rm(old, {recursive: true, force: true});
        console.log(`Runtime ${runtime.id} installed`);
      } finally { await rm(staging, {recursive: true, force: true}); }
    } else console.log('The release has no runtime for this platform: only the packages are installed');
    const appIds = release.index.packages.filter(p => p.kind === 'app').map(p => p.id);
    const apps = !option('--apps') || option('--apps') === 'all' ? appIds : option('--apps').split(',');
    const placed = await install({release, store, apps});
    console.log(`Installed: ${placed.join(', ')} in ${target}`);
  } else if (command === 'uninstall') {
    if (positional.length !== 1) fail('uninstall --to <installation> <id>');
    await uninstall({store, id: positional[0]});
    console.log(`Uninstalled ${positional[0]} (projects and user data are kept)`);
  } else if (command === 'list') {
    const opened = await openStore(store);
    console.log(JSON.stringify({version: opened.info.version, signed: opened.info.signed, keyId: opened.info.keyId, apps: opened.info.apps, packages: opened.info.packages}, null, 1));
  } else fail('commands: install, uninstall, list');
} catch (error) {
  fail(error.message);
}
