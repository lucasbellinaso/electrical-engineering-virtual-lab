// Installer of EEVL Desktop (D3), without network: installs a signed release (the complete offline installer: a folder
// copied from a pen drive or the university's network) into an installation folder.
//   verify    --from <release> [--trust <folder>]...                 checks the whole folder, installs nothing
//   install   --from <release> --to <installation> [--apps <id,id>|all] [--trust <folder>]... [--allow-unsigned]
//   uninstall --to <installation> <id>
//   rollback  --to <installation>                                     back to the version before the last installation
//   list      --to <installation>
//   prune     --to <installation>                                     removes versions nothing uses (maintenance, EEVL closed)
//   remove    --to <installation>                                     before uninstalling it all: refused while EEVL is open;
//             removes the store and the previous runtime (the runtime folder is the uninstaller's)
//   update    --to <installation> [--check] [--url <https address>] [--trust <folder>]...
//             online (D6): the newer signed release of the channel, if the policy allows it (/etc/eevl/policy.json or
//             %ProgramData%\EEVL\policy.json); only the packages that changed are downloaded (desktop/src/online.mjs).
//             Behind a proxy: NODE_USE_ENV_PROXY=1 with HTTPS_PROXY set.
// The release is trusted only if its signatures verify with a public key of the trust store, which is never taken from
// the release itself: --trust folders and the system folder of the administrators (/etc/eevl/trust on Linux and macOS,
// %ProgramData%\EEVL\trust on Windows). Before installing, every file of the folder is checked against its signed list
// (SHA256SUMS), the runtime and the scripts included, and the key's fingerprint is printed for the laboratory staff.
// Who checks matters: run from an EEVL Desktop already installed (<installation>/runtime), this installer is trusted code
// checking a new folder. Run from the folder's own install.sh/install.cmd, it is code of the folder checking itself: the
// folder must then be checked first with OpenSSL (docs/EEVL-DESKTOP-D3.md) or come from a trusted origin.
// Installing is one transaction (desktop/src/store.mjs): projects and user data are never in the installation folder.
import {isAbsolute, join, relative, resolve} from 'node:path';
import {readFile} from 'node:fs/promises';
import {fingerprint, install, loadTrust, openRelease, openStore, prune, recover, removeInstallation, rollback, uninstall} from '../src/store.mjs';
import {applyUpdate, baseUrl, checkUpdate, nodeFetcher, readPolicy, systemPaths} from '../src/online.mjs';

const [command, ...rest] = process.argv.slice(2);
const many = name => rest.flatMap((a, i) => a === name ? [rest[i + 1]] : []);
const option = name => many(name)[0] ?? null;
const positional = rest.filter((a, i) => !a.startsWith('--') && !['--from', '--to', '--apps', '--trust', '--url'].includes(rest[i - 1]));
const fail = message => { console.error(`eevl-install: ${message}`); process.exit(1); };
const target = option('--to') ? resolve(option('--to')) : null;
const system = systemPaths();
const systemTrust = system.trust;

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
  } else if (command === 'prune') {
    if (!target) fail('--to <installation folder> is required');
    const removed = await prune(target);
    console.log(removed.length ? `Removed ${removed.length} unused package versions` : 'Nothing to remove');
  } else if (command === 'remove') {
    if (!target) fail('--to <installation folder> is required');
    const removed = await removeInstallation(target);
    console.log(removed.length ? `Removed ${removed.join(' and ')} from ${target}` : `Nothing to remove in ${target}`);
  } else if (command === 'update') {
    if (!target) fail('--to <installation folder> is required');
    await recover(target);
    const policy = readPolicy(await readFile(system.policy, 'utf8').catch(() => null));
    policy.fileUrl = policy.url;   // --url can differ; the file is what is compared again before installing
    // Only http on this machine is accepted besides https, for the checks (tests/desktop-online.test.mjs).
    const allowLocal = process.env.EEVL_DESKTOP_ALLOW_LOCAL_UPDATES === '1';
    if (option('--url')) policy.url = baseUrl(option('--url'), {allowLocal});
    const trust = await loadTrust([...many('--trust').map(d => resolve(d)), systemTrust]);
    if ((process.env.HTTPS_PROXY || process.env.https_proxy) && process.env.NODE_USE_ENV_PROXY !== '1') console.log('Note: HTTPS_PROXY is set; add NODE_USE_ENV_PROXY=1 to use it');
    const active = JSON.parse(await readFile(join(target, 'store', 'active.json'), 'utf8'));
    const found = await checkUpdate({fetcher: nodeFetcher(fetch), policy, trust, active, allowLocal});
    const installed = active.release?.version ?? 'nothing';
    if (found.state === 'disabled') { console.log(found.reason === 'policy' ? 'Updates are off by the policy of this computer' : 'No trusted key: updates are off'); process.exit(0); }
    if (found.state === 'current') { console.log(`Up to date (${installed}; newest online ${found.version})`); process.exit(0); }
    if (found.state === 'pinned') { console.log(`Pinned to ${found.pin}: ${found.version} is online and is not installed`); process.exit(0); }
    console.log(`Update ${installed} -> ${found.version}: ${found.packages.join(', ')} (${(found.bytes / 1048576).toFixed(1)} MiB)${found.runtimeChanged ? '; the runtime also changed: install the complete installer of this version to update it' : ''}`);
    if (rest.includes('--check')) process.exit(0);
    // The policy file is read again under the installation's lock, just before installing (an unreadable file stops it).
    const currentPolicy = async () => readPolicy(await readFile(system.policy, 'utf8').catch(error => { if (error.code === 'ENOENT') return null; throw error; }));
    const placed = await applyUpdate({fetcher: nodeFetcher(fetch), policy, currentPolicy, trust, target, found, allowLocal});
    console.log(`Updated: ${placed.join(', ')} (restart EEVL Desktop to use it; rollback returns to ${installed}; old versions stay until prune)`);
  } else fail('commands: verify, install, uninstall, rollback, list, update, prune, remove');
} catch (error) {
  fail(error.message);
}
