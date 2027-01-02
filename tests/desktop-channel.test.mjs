// The update channel desktop-stable (.github/workflows/desktop-channel.yml and desktop/scripts/channel-check.mjs):
// only a signed stable release goes there, never an older one; the same release again finishes a publication that
// stopped half way; what is published is read back and checked.
import test from 'node:test';
import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {createHash, generateKeyPairSync, sign} from 'node:crypto';
import {cp, mkdir, mkdtemp, readFile, readdir, rm, writeFile} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {fileURLToPath} from 'node:url';

const script = fileURLToPath(new URL('../desktop/scripts/channel-check.mjs', import.meta.url));
const work = await mkdtemp(join(tmpdir(), 'eevl-channel-'));
test.after(() => rm(work, {recursive: true, force: true}));
const {privateKey, publicKey} = generateKeyPairSync('ed25519');
const keys = join(work, 'keys');
await mkdir(keys);
await writeFile(join(keys, 'eevl-test.pem'), publicKey.export({type: 'spki', format: 'pem'}));
const sha = data => createHash('sha256').update(data).digest('hex');
let count = 0;

/** The online files of a release as the release workflow publishes them, with SHA256SUMS and its signature. */
async function release(serial, {channel = 'stable', content = `a ${serial}`, key = privateKey} = {}) {
  const dir = join(work, `release-${count++}`);
  await mkdir(dir);
  const archive = Buffer.from(content);
  await writeFile(join(dir, 'a.eevlpkg'), archive);
  const index = Buffer.from(JSON.stringify({format: 2, channel, version: `0.1.0+${serial}`, serial, packages: [{id: 'a', archive: {name: 'a.eevlpkg', size: archive.length, sha256: sha(archive)}}]}) + '\n');
  await writeFile(join(dir, 'eevl-release.json'), index);
  await writeFile(join(dir, 'eevl-release.sig'), JSON.stringify({keyId: 'eevl-test', signature: sign(null, index, key).toString('base64')}) + '\n');
  const lines = [];
  for (const name of (await readdir(dir)).sort()) lines.push(`${sha(await readFile(join(dir, name)))}  ${name}`);
  const sums = Buffer.from(lines.join('\n') + '\n');
  await writeFile(join(dir, 'SHA256SUMS'), sums);
  await writeFile(join(dir, 'SHA256SUMS.sig'), sign(null, sums, key));
  return dir;
}
const run = (...args) => {
  try { return {out: execFileSync(process.execPath, [script, ...args, '--keys', keys], {encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe']}).trim()}; }
  catch (error) { return {error: String(error.stderr)}; }
};

test('a signed stable release goes to an empty or older channel; an older serial, or another index with the same serial, does not', async () => {
  const r10 = await release(10), r20 = await release(20), other20 = await release(20, {content: 'another a'});
  assert.equal(run('--new', r10, '--bootstrap').out, 'publish', 'a channel that never had an index, by hand');
  // A channel whose index could not be downloaded is not an empty channel: nothing is published, even an older release.
  const failedDownload = await mkdtemp(join(tmpdir(), 'eevl-channel-old-'));
  assert.match(run('--new', r10, '--old', failedDownload).error, /the channel's index could not be read/);
  assert.match(run('--new', r10).error, /--old .* or --bootstrap is required/);
  assert.match(run('--new', r10, '--old', r20, '--bootstrap').error, /not with --old/);
  assert.equal(run('--new', r20, '--old', r10).out, 'publish', 'newer');
  assert.match(run('--new', r10, '--old', r20).error, /already has serial 20; this release has 10/);
  assert.match(run('--new', other20, '--old', r20).error, /another index with serial 20/);
});

test('publishing again the same release finishes one that stopped half way (the index already replaced)', async () => {
  const r10 = await release(10), r20 = await release(20);
  const channel = join(work, `channel-${count++}`);
  await cp(r10, channel, {recursive: true});
  // Stopped after the new index, before its signature and some archives.
  await cp(join(r20, 'eevl-release.json'), join(channel, 'eevl-release.json'));
  assert.equal(run('--new', r20, '--old', channel).out, 'resume');
  assert.match(run('--published', channel, '--expect', r20).error, /signature does not verify/, 'the half-published channel is seen as broken');
  for (const name of ['a.eevlpkg', 'eevl-release.json', 'eevl-release.sig']) await cp(join(r20, name), join(channel, name));
  assert.equal(run('--published', channel, '--expect', r20).out, 'ok');
});

test('what is copied is checked: the signed list, the exact line of each file, the index signature, the channel', async () => {
  const good = await release(30);
  const tampered = await release(31);
  await writeFile(join(tampered, 'a.eevlpkg'), 'changed');
  assert.match(run('--new', tampered).error, /a\.eevlpkg does not match its line in SHA256SUMS/);
  const unlisted = await release(32);
  await writeFile(join(unlisted, 'SHA256SUMS'), (await readFile(join(unlisted, 'SHA256SUMS'), 'utf8')).split('\n').filter(l => !l.endsWith('a.eevlpkg')).join('\n'));
  assert.match(run('--new', unlisted).error, /SHA256SUMS is not signed/, 'the list changed after signing');
  const otherKey = await release(33, {key: generateKeyPairSync('ed25519').privateKey});
  assert.match(run('--new', otherKey).error, /signature does not verify/);
  assert.match(run('--new', await release(34, {channel: 'beta'})).error, /channel beta: only stable/);
  const missing = await release(35);
  await rm(join(missing, 'a.eevlpkg'));
  assert.match(run('--new', missing).error, /a\.eevlpkg is missing/);
  assert.equal(run('--new', good, '--bootstrap').out, 'publish');
});

test('the published channel is read back: another index or a missing or different archive fails', async () => {
  const r40 = await release(40), r41 = await release(41);
  assert.match(run('--published', r40, '--expect', r41).error, /another index than the one published/);
  const broken = join(work, `channel-${count++}`);
  await cp(r41, broken, {recursive: true});
  await writeFile(join(broken, 'a.eevlpkg'), 'x');
  assert.match(run('--published', broken, '--expect', r41).error, /does not match the index/);
  await rm(join(broken, 'a.eevlpkg'));
  assert.match(run('--published', broken, '--expect', r41).error, /missing from desktop-stable/);
});
