#!/usr/bin/env node
// Signs a release folder that build-release.mjs built without a key (D6): the index (eevl-release.sig, also in
// online/ when the folder has it) and SHA256SUMS of every file with its signature. Used by the signing job of
// .github/workflows/desktop-release.yml, so that the private key is only in a job that installs no dependency and runs
// nothing from the built files: only this script, split-release.mjs and build-installer.mjs (Node built-ins and
// desktop/src), makensis, 7-Zip and OpenSSL. It does not make the build trustworthy: what it signs is what the build made.
// Usage: node desktop/scripts/sign-release.mjs --from <release folder> --key <private.pem> --key-id <name> --trust <folder>
//   --trust: folder with the public key (<key id>.pem); the signed folder is opened with it before the script ends.
import {createPrivateKey, createPublicKey, sign} from 'node:crypto';
import {readFile, readdir, stat, writeFile} from 'node:fs/promises';
import {join, resolve} from 'node:path';
import {RELEASE_INDEX, RELEASE_SIGNATURE, SUMS, SUMS_SIGNATURE, loadTrust, openRelease} from '../src/store.mjs';
import {writeSums} from './lib/sums.mjs';

const args = process.argv.slice(2);
const option = name => { const i = args.indexOf(name); return i >= 0 ? args[i + 1] : null; };
const fail = message => { console.error(`sign-release: ${message}`); process.exit(1); };
const from = option('--from') && resolve(option('--from'));
const keyId = option('--key-id');
if (!from || !option('--key') || !keyId || !option('--trust')) fail('usage: --from <release folder> --key <private.pem> --key-id <name> --trust <folder>');
if (!/^[a-z0-9-]+$/.test(keyId)) fail('key id: lowercase letters, digits, hyphens');
const key = createPrivateKey(await readFile(resolve(option('--key')), 'utf8'));
if (key.asymmetricKeyType !== 'ed25519') fail('the signing key must be Ed25519');
const trusted = await readFile(join(resolve(option('--trust')), `${keyId}.pem`), 'utf8').catch(() => fail(`no ${keyId}.pem in the trust folder`));
const der = k => k.export({type: 'spki', format: 'der'}).toString('base64');
if (der(createPublicKey(key)) !== der(createPublicKey(trusted))) fail(`the key is not the private half of ${keyId}.pem`);

const exists = path => stat(path).then(() => true, () => false);
for (const name of [RELEASE_SIGNATURE, SUMS, SUMS_SIGNATURE]) if (await exists(join(from, name))) fail(`${name} is already there: the folder must come unsigned from build-release.mjs`);
const indexBytes = await readFile(join(from, RELEASE_INDEX)).catch(() => fail(`no ${RELEASE_INDEX} in ${from}`));
const index = JSON.parse(indexBytes);
if (index.format !== 2) fail(`release format ${index.format}, expected 2`);
const signature = JSON.stringify({keyId, signature: sign(null, indexBytes, key).toString('base64')}) + '\n';
await writeFile(join(from, RELEASE_SIGNATURE), signature);
if (await exists(join(from, 'online'))) {
  const online = await readFile(join(from, 'online', RELEASE_INDEX)).catch(() => fail('online/ has no index'));
  if (!online.equals(indexBytes)) fail('online/ has another index than the folder');
  if ((await readdir(join(from, 'online'))).includes(RELEASE_SIGNATURE)) fail('online/ is already signed');
  await writeFile(join(from, 'online', RELEASE_SIGNATURE), signature);
}
const files = await writeSums(from, key);
// Opened as an installer opens it, with the public key: the signature of the index and SHA256SUMS of every file.
const release = await openRelease(from, {trust: await loadTrust([resolve(option('--trust'))]), whole: true});
if (release.keyId !== keyId) fail(`signed by ${release.keyId}, expected ${keyId}`);
console.log(`Signed ${index.version} (${index.channel}, serial ${index.serial}) with ${keyId}: index, ${files} files in ${SUMS}; ${index.packages.length} packages`);
