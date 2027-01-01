#!/usr/bin/env node
// The checks of the update channel desktop-stable (.github/workflows/desktop-channel.yml), in one place that the tests
// run too (tests/desktop-channel.test.mjs). Node's own modules and desktop/src only; the keys come from the repository.
//   --new <dir> (--old <dir> | --bootstrap) --keys <dir>
//       <dir>: the online files of a published desktop-v release (eevl-release.json, eevl-release.sig, the .eevlpkg files)
//       with its SHA256SUMS and SHA256SUMS.sig. Checks the signed list with the key named in the index's signature, the
//       exact line of every online file in it, the index's own signature and its channel (stable). --old: the folder with
//       the index the channel has now; a folder without it fails (a download that failed is never an empty channel).
//       --bootstrap: the channel has no index (its first publication, asked for by hand). Prints "publish" (older or
//       bootstrap), "resume" (the same release, byte for byte: a publication that stopped half way is finished again) or
//       fails (an older serial, or another index with the same one).
//   --published <dir> --expect <new dir> --keys <dir>
//       The files downloaded back from desktop-stable after publishing: the index is the expected one, its signature
//       verifies, and every archive it names is there with its size and SHA-256. Prints "ok" or fails.
import {verify} from 'node:crypto';
import {readFile, readdir} from 'node:fs/promises';
import {join, resolve} from 'node:path';
import {sha256} from '../src/package-store.mjs';
import {RELEASE_INDEX, RELEASE_SIGNATURE, SUMS, SUMS_SIGNATURE, checkSignature, loadTrust} from '../src/store.mjs';

const args = process.argv.slice(2);
const option = name => { const i = args.indexOf(name); return i >= 0 ? args[i + 1] : null; };
const fail = message => { console.error(`channel-check: ${message}`); process.exit(1); };
const keysDir = option('--keys') ? resolve(option('--keys')) : fail('--keys <folder of public keys> is required');
const trust = await loadTrust([keysDir]);
if (!trust.size) fail(`no public key in ${keysDir}`);

/** The signed index of a folder, checked: {bytes, index, keyId}. */
async function signedIndex(dir) {
  const bytes = await readFile(join(dir, RELEASE_INDEX)).catch(() => fail(`no ${RELEASE_INDEX} in ${dir}`));
  const signature = await readFile(join(dir, RELEASE_SIGNATURE), 'utf8').then(JSON.parse, () => fail(`no valid ${RELEASE_SIGNATURE} in ${dir}`));
  let keyId;
  try { keyId = checkSignature(bytes, signature, trust, 'the index'); } catch (error) { fail(error.message); }
  const index = JSON.parse(bytes.toString('utf8'));
  if (index.format !== 2 || !Number.isSafeInteger(index.serial) || !Array.isArray(index.packages)) fail('not a release index of format 2');
  return {bytes, index, keyId};
}
const archivesOf = index => index.packages.filter(p => p.archive).map(p => p.archive);

if (option('--new')) {
  const dir = resolve(option('--new'));
  const {bytes, index, keyId} = await signedIndex(dir);
  // The signed list of the whole release, with the same key, and the exact line of each file that goes to the channel.
  const sums = await readFile(join(dir, SUMS)).catch(() => fail(`no ${SUMS}`));
  const sumsSignature = await readFile(join(dir, SUMS_SIGNATURE)).catch(() => fail(`no ${SUMS_SIGNATURE}`));
  if (!verify(null, sums, trust.get(keyId), sumsSignature)) fail(`${SUMS} is not signed by ${keyId}`);
  const lines = new Map();
  for (const line of sums.toString('utf8').split('\n').filter(Boolean)) {
    const m = /^([0-9a-f]{64}) {2}(\S+)$/.exec(line);
    if (!m) fail(`a line of ${SUMS} is not "<sha256>  <name>"`);
    if (lines.has(m[2])) fail(`${m[2]} is listed twice in ${SUMS}`);
    lines.set(m[2], m[1]);
  }
  const files = [RELEASE_INDEX, RELEASE_SIGNATURE, ...archivesOf(index).map(a => a.name)];
  for (const name of files) {
    if (!/^[A-Za-z0-9._-]+$/.test(name)) fail(`unexpected file name ${name}`);
    const data = await readFile(join(dir, name)).catch(() => fail(`${name} is missing`));
    if (lines.get(name) !== sha256(data)) fail(`${name} does not match its line in ${SUMS}`);
  }
  for (const a of archivesOf(index)) if ((await readFile(join(dir, a.name))).length !== a.size) fail(`${a.name} is not the size the index names`);
  if (index.channel !== 'stable') fail(`channel ${index.channel}: only stable goes to desktop-stable`);
  if (args.includes('--bootstrap')) {
    if (option('--old')) fail('--bootstrap is for a channel without an index: not with --old');
    console.log('publish'); process.exit(0);
  }
  const oldDir = option('--old') ? resolve(option('--old')) : fail('--old <folder with the channel\'s index> or --bootstrap is required');
  const oldBytes = await readFile(join(oldDir, RELEASE_INDEX)).catch(() => null);
  if (!oldBytes) fail(`no ${RELEASE_INDEX} of desktop-stable in ${oldDir}: the channel's index could not be read, so nothing is compared. Run again; only a channel that has never had an index is published with bootstrap`);
  let oldSerial;
  try { oldSerial = JSON.parse(oldBytes.toString('utf8')).serial; } catch { oldSerial = null; }
  if (!Number.isSafeInteger(oldSerial)) fail('the index desktop-stable has now cannot be read: fix the channel by hand');
  if (index.serial > oldSerial) console.log('publish');
  else if (index.serial === oldSerial && oldBytes.equals(bytes)) console.log('resume');
  else fail(index.serial === oldSerial ? `desktop-stable has another index with serial ${oldSerial}` : `desktop-stable already has serial ${oldSerial}; this release has ${index.serial}`);
} else if (option('--published')) {
  const dir = resolve(option('--published')), expected = option('--expect') ? resolve(option('--expect')) : fail('--expect <new dir> is required');
  const {bytes, index} = await signedIndex(dir);
  if (!bytes.equals(await readFile(join(expected, RELEASE_INDEX)))) fail('desktop-stable has another index than the one published');
  const names = new Set(await readdir(dir));
  for (const a of archivesOf(index)) {
    if (!names.has(a.name)) fail(`${a.name} is missing from desktop-stable`);
    const data = await readFile(join(dir, a.name));
    if (data.length !== a.size || sha256(data) !== a.sha256) fail(`${a.name} on desktop-stable does not match the index`);
  }
  console.log('ok');
} else fail('usage: --new <dir> (--old <dir> | --bootstrap) --keys <dir> | --published <dir> --expect <dir> --keys <dir>');
