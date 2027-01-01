// The offline installer of one platform (D6), from a signed release with the runtimes of several platforms: the same
// signed index and packages, only the runtime of that platform and its install script, and a SHA256SUMS of its own,
// signed with the same key. The index still lists every runtime (the online index is the same for every platform), and
// the installer of the folder installs only the runtime of the machine it runs on (desktop/src/store.mjs).
// The release is checked first, whole, with the public half of the key: a folder is split only from a release that key signed.
// Usage: node desktop/scripts/split-release.mjs --from <release> --platform <os>-<arch> --out <folder> --key <private.pem>
import {createPrivateKey, createPublicKey} from 'node:crypto';
import {copyFile, mkdir, readFile, readdir} from 'node:fs/promises';
import {dirname, join, resolve} from 'node:path';
import {fileURLToPath} from 'node:url';
import {RELEASE_INDEX, RELEASE_SIGNATURE, openRelease} from '../src/store.mjs';
import {prepareOutput} from './lib/output.mjs';
import {writeSums} from './lib/sums.mjs';

const desktop = resolve(fileURLToPath(new URL('../', import.meta.url)));
const args = process.argv.slice(2);
const option = name => { const i = args.indexOf(name); return i >= 0 ? args[i + 1] : null; };
const [from, platform, out, keyFile] = [option('--from'), option('--platform'), option('--out'), option('--key')];
if (!from || !out || !keyFile || !/^(win32|linux)-(x64|arm64)$/.test(platform ?? '')) {
  console.error('usage: split-release.mjs --from <release> --platform <win32|linux>-<x64|arm64> --out <folder> --key <private.pem>');
  process.exit(2);
}
const key = createPrivateKey(await readFile(resolve(keyFile), 'utf8'));
if (key.asymmetricKeyType !== 'ed25519') { console.error('the signing key must be Ed25519'); process.exit(1); }
const signature = JSON.parse(await readFile(join(resolve(from), RELEASE_SIGNATURE), 'utf8'));
const release = await openRelease(from, {trust: new Map([[signature.keyId, createPublicKey(key)]]), whole: true}).catch(e => {
  console.error(/signature does not verify/.test(e.message) ? `the release was not signed with this key (${e.message})` : e.message);
  process.exit(1);
});
const runtime = `runtime-${platform}`;
if (!release.index.packages.some(p => p.id === runtime)) { console.error(`the release has no ${runtime}`); process.exit(1); }

const target = await prepareOutput(resolve(out), {repo: resolve(desktop, '..'), marker: RELEASE_INDEX});
const copyTree = async (src, dst) => {
  await mkdir(dst, {recursive: true});
  for (const e of await readdir(src, {withFileTypes: true})) {
    if (e.isDirectory()) await copyTree(join(src, e.name), join(dst, e.name));
    else if (e.isFile()) await copyFile(join(src, e.name), join(dst, e.name));
    else throw Error(`not a file: ${join(src, e.name)}`);
  }
};
for (const file of [RELEASE_INDEX, RELEASE_SIGNATURE, platform.startsWith('win32-') ? 'install.cmd' : 'install.sh']) {
  await mkdir(dirname(join(target, file)), {recursive: true});
  await copyFile(join(release.root, file), join(target, file));
}
for (const p of release.index.packages.filter(p => p.kind !== 'runtime' || p.id === runtime)) {
  await copyTree(join(release.root, 'packages', p.id), join(target, 'packages', p.id));
}
const files = await writeSums(target, key);
console.log(`Installer folder of ${release.index.version} for ${platform} (${files} files, signed by ${release.keyId}): ${target}`);
