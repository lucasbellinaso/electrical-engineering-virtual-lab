// Installer of EEVL Desktop (D3), without network: installs a signed release (the complete offline installer: a folder
// copied from a pen drive or the university's network) into an installation folder.
//   verify    --from <release> [--trust <folder>]...                 checks the whole folder, installs nothing
//   install   --from <release> --to <installation> [--apps <id,id>|all] [--trust <folder>]... [--allow-unsigned]
//   uninstall --to <installation> <id>
//   rollback  --to <installation>                                     back to the version before the last installation
//   list      --to <installation>
// The release is trusted only if its signatures verify with a public key of the trust store, which is never taken from
// the release itself: --trust folders and the system folder of the administrators (/etc/eevl/trust on Linux and macOS,
// %ProgramData%\EEVL\trust on Windows). Before installing, every file of the folder is checked against its signed list
// (SHA256SUMS), the runtime and the scripts included, and the key's fingerprint is printed for the laboratory staff.
// Who checks matters: run from an EEVL Desktop already installed (<installation>/runtime), this installer is trusted code
// checking a new folder. Run from the folder's own install.sh/install.cmd, it is code of the folder checking itself: the
// folder must then be checked first with OpenSSL (docs/EEVL-DESKTOP-D3.md) or come from a trusted origin.
// Installing is one transaction (desktop/src/store.mjs): projects and user data are never in the installation folder.
import {isAbsolute, join, relative, resolve} from 'node:path';
import {fingerprint, install, loadTrust, openRelease, openStore, recover, rollback, uninstall} from '../src/store.mjs';

const [command, ...rest] = process.argv.slice(2);
const many = name => rest.flatMap((a, i) => a === name ? [rest[i + 1]] : []);
const option = name => many(name)[0] ?? null;
const positional = rest.filter((a, i) => !a.startsWith('--') && !['--from', '--to', '--apps', '--trust'].includes(rest[i - 1]));
const fail = message => { console.error(`eevl-install: ${message}`); process.exit(1); };
const target = option('--to') ? resolve(option('--to')) : null;
const systemTrust = process.platform === 'win32' ? join(process.env.ProgramData ?? 'C:\\ProgramData', 'EEVL', 'trust') : '/etc/eevl/trust';

async function trustedRelease() {
  const from = option('--from') ? resolve(option('--from')) : fail('--from <release folder> is required');
  const trustDirs = [...many('--trust').map(d => resolve(d)), systemTrust];
  for (const dir of trustDirs) {
    const rel = relative(from, dir);
    if (rel === '' || (!rel.startsWith('..') && !isAbsolute(rel))) fail(`the trusted keys cannot come from the release itself (${dir})`);
  }
  const trust = await loadTrust(trustDirs);
  const release = await openRelease(from, {trust, allowUnsigned: rest.includes('--allow-unsigned'), whole: true});
  if (release.signed) console.log(`Release ${release.index.version} signed by ${release.keyId} (SHA-256 of the key ${fingerprint(trust.get(release.keyId)).match(/.{4}/g).join(' ')}); every file of the folder checked`);
  else console.log(`Release ${release.index.version} NOT signed (development build, accepted because of --allow-unsigned)`);
  return release;
}

try {
  if (command === 'verify') {
    await trustedRelease();
  } else if (command === 'install') {
    if (!target) fail('--to <installation folder> is required');
    const release = await trustedRelease();
    const appIds = release.index.packages.filter(p => p.kind === 'app').map(p => p.id);
    const apps = !option('--apps') || option('--apps') === 'all' ? appIds : option('--apps').split(',');
    const placed = await install({release, target, apps, runtime: true});
    if (!placed.some(id => id.startsWith('runtime-'))) console.log('The release has no runtime for this platform: only the packages were installed');
    console.log(`Installed: ${placed.join(', ')} in ${target}`);
  } else if (command === 'uninstall') {
    if (!target || positional.length !== 1) fail('uninstall --to <installation> <id>');
    await uninstall({target, id: positional[0]});
    console.log(`Uninstalled ${positional[0]} (projects and user data are kept)`);
  } else if (command === 'rollback') {
    if (!target) fail('--to <installation folder> is required');
    await rollback(target);
    console.log('Back to the previous version (projects and user data are kept)');
  } else if (command === 'list') {
    if (!target) fail('--to <installation folder> is required');
    if (await recover(target)) console.log('An interrupted installation was undone');
    const opened = await openStore(join(target, 'store'));
    console.log(JSON.stringify({version: opened.info.version, signed: opened.info.signed, keyId: opened.info.keyId, apps: opened.info.apps, packages: opened.info.packages}, null, 1));
  } else fail('commands: verify, install, uninstall, rollback, list');
} catch (error) {
  fail(error.message);
}
