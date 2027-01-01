// Online updates of EEVL Desktop (D6). Plain Node: used by the runtime (Launcher, Electron's network stack), by the
// installer in a maintenance window (desktop/scripts/eevl-install.mjs update) and by the tests (tests/desktop-online.test.mjs).
//
// A release published online is the signed index of a release (eevl-release.json and eevl-release.sig, the same bytes
// as in the complete installer) and one archive per package, all in one flat folder (the assets of a GitHub Release):
//   <base>/eevl-release.json, <base>/eevl-release.sig, <base>/<id>.eevlpkg
// The index names each archive with its size and SHA-256, so every downloaded byte is covered by the signature.
// An archive is "EEVLPKG1\n", the length of the package manifest (4 bytes, big endian), the exact bytes of the manifest
// (eevl-package.json) and then the content of every file of the manifest, in its order, gzip-compressed. It holds no
// paths of its own: where each file goes comes from the signed manifest, whose hash the index signs too.
//
// What an update does: read the index (size limit), check its signature with the trust store of the computer, its channel,
// that it is newer than what is installed (no downgrade online) and the version the administrators pinned, if any; then
// download only the archives of the packages that change (size and hash checked while downloading), unpack them into a
// staging copy of the release and install it with the same transaction as the offline installer (desktop/src/store.mjs):
// everything checked before anything changes, the previous version kept for rollback. The running runtime keeps using
// the files of the version it opened (installed versions are never overwritten); the new one is used at the next start.
import {createHash, randomUUID} from 'node:crypto';
import {mkdir, readFile, rm, writeFile} from 'node:fs/promises';
import {hostname, tmpdir} from 'node:os';
import {join} from 'node:path';
import {createGunzip, gzipSync} from 'node:zlib';
import {PACKAGE_MANIFEST, isSafeRelativePath, sha256} from './package-store.mjs';
import {DOWNLOAD_OWNER, RELEASE_INDEX, RELEASE_SIGNATURE, install, openRelease, plan} from './store.mjs';

export const ARCHIVE_MAGIC = Buffer.from('EEVLPKG1\n');
export const MAX_INDEX_BYTES = 2 * 1048576;
export const MAX_SIGNATURE_BYTES = 4096;
// The default address: the latest release of the repository, in GitHub Releases (docs/EEVL-DESKTOP-D6.md).
// The Desktop's own channel: a GitHub Release with the fixed tag desktop-stable that holds the online files of the last
// published Desktop release (.github/workflows/desktop-channel.yml copies them there). Not releases/latest: that is the
// newest release of the whole repository, which can be a release of the web site without these files.
export const DEFAULT_UPDATE_URL = 'https://github.com/lucasbellinaso/electrical-engineering-virtual-lab/releases/download/desktop-stable';

/** Folders of the administrators (never writable by the users): the trusted keys and the policy file. */
export function systemPaths({platform = process.platform, env = process.env} = {}) {
  const root = platform === 'win32' ? join(env.ProgramData ?? 'C:\\ProgramData', 'EEVL') : '/etc/eevl';
  return {trust: join(root, 'trust'), policy: join(root, 'policy.json')};
}

/** The archive of a package folder (used by desktop/scripts/build-release.mjs --online). */
export async function packArchive(dir) {
  const manifestBytes = await readFile(join(dir, PACKAGE_MANIFEST));
  const manifest = JSON.parse(manifestBytes.toString('utf8'));
  const length = Buffer.alloc(4);
  length.writeUInt32BE(manifestBytes.length);
  const parts = [ARCHIVE_MAGIC, length, manifestBytes];
  for (const file of manifest.files) parts.push(await readFile(join(dir, ...file.path.split('/'))));
  return gzipSync(Buffer.concat(parts), {level: 9});
}

/**
 * Unpack an archive into `to`, as the package folder. `entry` is the package's entry in the signed index: the manifest
 * must be the signed one (manifestHash), every file must have its size and hash, the uncompressed size is limited to what
 * the manifest announces, and nothing may follow the last file. Throws on anything else; `to` is then left for the caller
 * to remove.
 */
export async function unpackArchive(bytes, entry, to) {
  const limit = ARCHIVE_MAGIC.length + 4 + 1048576 + (entry.bytes ?? 0) + 1;   // manifest at most 1 MiB
  const raw = await gunzipLimited(bytes, limit);
  if (!raw.subarray(0, ARCHIVE_MAGIC.length).equals(ARCHIVE_MAGIC)) throw Error(`${entry.id}: not a package archive`);
  let offset = ARCHIVE_MAGIC.length;
  if (raw.length < offset + 4) throw Error(`${entry.id}: archive cut short`);
  const manifestLength = raw.readUInt32BE(offset);
  offset += 4;
  if (manifestLength > 1048576 || raw.length < offset + manifestLength) throw Error(`${entry.id}: invalid manifest in the archive`);
  const manifestBytes = raw.subarray(offset, offset + manifestLength);
  offset += manifestLength;
  if (sha256(manifestBytes) !== entry.manifestHash) throw Error(`${entry.id}: the manifest of the archive is not the signed one`);
  const manifest = JSON.parse(manifestBytes.toString('utf8'));
  await mkdir(to, {recursive: true});
  await writeFile(join(to, PACKAGE_MANIFEST), manifestBytes);
  const seen = new Set();
  for (const file of manifest.files) {
    if (!isSafeRelativePath(file.path) || file.path === PACKAGE_MANIFEST || seen.has(file.path)) throw Error(`${entry.id}: invalid path ${String(file.path).slice(0, 80)}`);
    seen.add(file.path);
    if (!Number.isSafeInteger(file.size) || file.size < 0 || raw.length < offset + file.size) throw Error(`${entry.id}: archive cut short at ${file.path}`);
    const content = raw.subarray(offset, offset + file.size);
    offset += file.size;
    if (sha256(content) !== file.sha256) throw Error(`${entry.id}: ${file.path} was changed`);
    const target = join(to, ...file.path.split('/'));
    await mkdir(join(target, '..'), {recursive: true});
    await writeFile(target, content, {flag: 'wx'});
  }
  if (offset !== raw.length) throw Error(`${entry.id}: unexpected data after the last file`);
}

function gunzipLimited(bytes, limit) {
  return new Promise((ok, fail) => {
    const gunzip = createGunzip(), chunks = [];
    let total = 0;
    gunzip.on('data', chunk => {
      total += chunk.length;
      if (total > limit) { gunzip.destroy(); fail(Error('archive larger than announced')); return; }
      chunks.push(chunk);
    });
    gunzip.on('error', error => fail(Error(`archive damaged: ${error.message}`)));
    gunzip.on('end', () => ok(Buffer.concat(chunks, total)));
    gunzip.end(bytes);
  });
}

/**
 * Where updates come from and whether they are allowed, from the administrators' policy file (policy.json next to the
 * trust store: /etc/eevl/policy.json or %ProgramData%\EEVL\policy.json). Without a policy, updates are manual (the person
 * asks in the Launcher) from GitHub Releases. {updates: 'manual' | 'off', url, channel, pin: version, mcp: 'allowed' | 'off'}.
 */
export function readPolicy(text) {
  const policy = {updates: 'manual', url: DEFAULT_UPDATE_URL, channel: null, pin: null, mcp: 'allowed'};
  if (text == null) return policy;
  const value = JSON.parse(text);
  if (value.updates !== undefined) {
    if (!['manual', 'off'].includes(value.updates)) throw Error('policy: updates must be "manual" or "off"');
    policy.updates = value.updates;
  }
  if (value.url !== undefined) policy.url = baseUrl(value.url, {allowLocal: false});
  if (value.channel !== undefined) { if (typeof value.channel !== 'string' || !/^[a-z0-9-]{1,32}$/.test(value.channel)) throw Error('policy: invalid channel'); policy.channel = value.channel; }
  // AI agents (D7, desktop/src/mcp.mjs): "off" keeps the local MCP server closed whatever the person chooses.
  if (value.mcp !== undefined) { if (!['allowed', 'off'].includes(value.mcp)) throw Error('policy: mcp must be "allowed" or "off"'); policy.mcp = value.mcp; }
  if (value.pin !== undefined) { if (typeof value.pin !== 'string' || !value.pin || value.pin.length > 64) throw Error('policy: invalid pin'); policy.pin = value.pin; }
  return policy;
}

/** An address to download from: https, or http on this computer for the checks (`allowLocal`). No credentials, no query. */
export function baseUrl(text, {allowLocal = false} = {}) {
  let u;
  try { u = new URL(text); } catch { throw Error('invalid update address'); }
  const local = u.protocol === 'http:' && u.hostname === '127.0.0.1';
  if (u.protocol !== 'https:' && !(allowLocal && local)) throw Error('the update address must use https');
  if (u.username || u.password || u.search || u.hash) throw Error('invalid update address');
  return u.href.replace(/\/+$/, '');
}

/**
 * Where a redirect may lead: https (or this machine for the checks), no credentials. Unlike the base address, a query is
 * allowed here: the storage of GitHub Releases answers with signed, time-limited addresses.
 */
export function redirectUrl(text, from, {allowLocal = false} = {}) {
  let u;
  try { u = new URL(text, from); } catch { throw Error('invalid redirect'); }
  const local = u.protocol === 'http:' && u.hostname === '127.0.0.1';
  if (u.protocol !== 'https:' && !(allowLocal && local)) throw Error(`a redirect leaves https (${u.protocol})`);
  if (u.username || u.password) throw Error('a redirect carries credentials');
  return u.href;
}

/**
 * A fetcher for plain Node (the installer): follows redirects one by one (at most 5), each checked by `checkRedirect`.
 * The runtime has its own, on Electron's network stack, with the same contract (desktop/src/main.mjs).
 */
export function nodeFetcher(fetchImpl = fetch) {
  return async (url, {checkRedirect}) => {
    let address = url;
    for (let hop = 0; ; hop++) {
      const response = await fetchImpl(address, {redirect: 'manual', cache: 'no-store'});
      if (![301, 302, 303, 307, 308].includes(response.status)) return response;
      if (hop >= 5) throw Error('too many redirects');
      const location = response.headers.get('location');
      await response.body?.cancel().catch(() => {});
      if (!location) throw Error('a redirect without an address');
      address = checkRedirect(location, address);
    }
  };
}

/**
 * Download at most `limit` bytes (and exactly `size` when given). Every redirect must stay on https (checked hop by hop
 * by the fetcher); what the bytes are is decided by the signed index, never by where they came from.
 */
export async function download(fetcher, url, {limit, size = null, allowLocal = false}) {
  const response = await fetcher(url, {checkRedirect: (location, from) => redirectUrl(location, from, {allowLocal})});
  if (!response.ok) throw Error(`download failed (${response.status}): ${url.split('/').pop()}`);
  const declared = Number(response.headers.get('content-length'));
  if (Number.isFinite(declared) && declared > limit) throw Error(`${url.split('/').pop()} is larger than allowed`);
  const reader = response.body.getReader(), chunks = [];
  let total = 0;
  for (;;) {
    const {done, value} = await reader.read();
    if (done) break;
    total += value.length;
    if (total > limit) { await reader.cancel().catch(() => {}); throw Error(`${url.split('/').pop()} is larger than allowed`); }
    chunks.push(value);
  }
  const bytes = Buffer.concat(chunks.map(c => Buffer.from(c.buffer, c.byteOffset, c.byteLength)), total);
  if (size !== null && bytes.length !== size) throw Error(`${url.split('/').pop()}: ${bytes.length} bytes instead of ${size} (download interrupted?)`);
  return bytes;
}

const serialOf = active => Number.isSafeInteger(active?.release?.serial) ? active.release.serial : -1;

/**
 * What is available online for an installation. Returns {state, ...}: 'disabled' (policy off or no trust store), 'current'
 * (nothing newer), 'pinned' (a newer release exists but it is not the version the administrators pinned), 'available'
 * (with version, serial, the packages to download and their size) or throws when the index is invalid, unsigned or not trusted.
 */
export async function checkUpdate({fetcher, policy, trust, active, allowLocal = false}) {
  if (policy.updates === 'off') return {state: 'disabled', reason: 'policy'};
  if (!trust?.size) return {state: 'disabled', reason: 'no-trust'};
  const base = baseUrl(policy.url, {allowLocal});
  const indexBytes = await download(fetcher, `${base}/${RELEASE_INDEX}`, {limit: MAX_INDEX_BYTES, allowLocal});
  const signatureBytes = await download(fetcher, `${base}/${RELEASE_SIGNATURE}`, {limit: MAX_SIGNATURE_BYTES, allowLocal});
  // The same checks as a release folder (signature with the trust store, index format), in a folder of its own.
  const staging = join(tmpdir(), `eevl-update-check-${randomUUID()}`);
  let release;
  try {
    await mkdir(staging, {recursive: true});
    await writeFile(join(staging, RELEASE_INDEX), indexBytes);
    await writeFile(join(staging, RELEASE_SIGNATURE), signatureBytes);
    release = await openRelease(staging, {trust});
  } finally { await rm(staging, {recursive: true, force: true}); }
  const index = release.index;
  if (policy.channel && index.channel !== policy.channel) throw Error(`the release is of the channel ${index.channel}, not ${policy.channel}`);
  for (const p of index.packages) if (p.archive && (!/^[a-z0-9-]{1,64}\.eevlpkg$/.test(p.archive.name) || !Number.isSafeInteger(p.archive.size) || p.archive.size <= 0 || !/^[0-9a-f]{64}$/.test(p.archive.sha256)))
    throw Error(`invalid archive of ${p.id}`);
  const info = {version: index.version, serial: index.serial, channel: index.channel, installed: active?.release?.version ?? null};
  if (index.serial <= serialOf(active)) return {state: 'current', ...info};
  if (policy.pin && index.version !== policy.pin) return {state: 'pinned', pin: policy.pin, ...info};
  const apps = Object.entries(active?.packages ?? {}).filter(([, p]) => p.kind === 'app').map(([id]) => id).filter(id => index.packages.some(p => p.id === id));
  const entries = plan(active ?? {packages: {}}, index, apps);
  const needed = entries.filter(e => active?.packages?.[e.id]?.manifestHash !== e.manifestHash);
  for (const e of needed) if (!e.archive) throw Error(`the release has no archive for ${e.id}`);
  const runtime = index.packages.find(p => p.kind === 'runtime' && p.id === `runtime-${process.platform}-${process.arch}`);
  return {state: 'available', ...info, apps, packages: needed.map(e => e.id), bytes: needed.reduce((s, e) => s + e.archive.size, 0),
    runtimeChanged: !!runtime && !!active?.runtime && runtime.manifestHash !== active.runtime, indexBytes, signatureBytes};
}

/**
 * Download and install what checkUpdate found available, into the installation `target`. Packages only: the runtime
 * (Electron and the host) changes with the complete installer, which checks the whole folder (docs/EEVL-DESKTOP-D6.md).
 * `progress(done, total)` reports downloaded bytes. Returns the ids installed.
 */
export async function applyUpdate({fetcher, policy, currentPolicy = null, trust, target, found, allowLocal = false, progress = () => {}}) {
  if (found?.state !== 'available') throw Error('no update to install');
  const base = baseUrl(policy.url, {allowLocal});
  const mirror = join(target, 'store', 'downloads', randomUUID());
  try {
    await mkdir(join(mirror, 'packages'), {recursive: true});
    // Whose download this is: prune (maintenance) leaves it while this process lives (desktop/src/store.mjs).
    await writeFile(join(mirror, DOWNLOAD_OWNER), JSON.stringify({pid: process.pid, host: hostname(), at: new Date().toISOString()}));
    await writeFile(join(mirror, RELEASE_INDEX), found.indexBytes);
    await writeFile(join(mirror, RELEASE_SIGNATURE), found.signatureBytes);
    const release = await openRelease(mirror, {trust});   // the same bytes checkUpdate checked, checked again where they are used
    const byId = new Map(release.index.packages.map(p => [p.id, p]));
    let done = 0;
    for (const id of found.packages) {
      const entry = byId.get(id);
      const bytes = await download(fetcher, `${base}/${entry.archive.name}`, {limit: entry.archive.size, size: entry.archive.size, allowLocal});
      if (createHash('sha256').update(bytes).digest('hex') !== entry.archive.sha256) throw Error(`${entry.archive.name} was changed`);
      await unpackArchive(bytes, entry, join(mirror, 'packages', id));
      done += bytes.length;
      progress(done, found.bytes);
    }
    // Packages already installed at the signed version are not downloaded: install() checks them where they are.
    // Under the installation's lock, what is installed now is read again: a release installed meanwhile (the maintenance
    // command, another window) that is as new or newer stops this one. So does the policy as it is NOW in its file
    // (`currentPolicy`, read again here; an unreadable file stops it): updates turned off, another channel, another
    // pinned version or another update address since the check.
    return await install({release, target, apps: found.apps, guard: async active => {
      if (serialOf(active) >= release.index.serial) throw Error(`a release as new or newer (${active.release?.version}) was installed meanwhile`);
      let now;
      try { now = currentPolicy ? await currentPolicy() : policy; } catch (error) { throw Error(`the policy of this computer could not be read: ${error.message}`); }
      if (now.updates === 'off') throw Error('updates were turned off on this computer');
      if (now.channel && release.index.channel !== now.channel) throw Error(`the release is of the channel ${release.index.channel}, not ${now.channel}`);
      if (now.pin && release.index.version !== now.pin) throw Error(`this computer is pinned to ${now.pin}`);
      // The files came from the address the policy named at the check; a policy that names another one now (a mirror
      // the IT staff set meanwhile) stops it too.
      // (fileUrl: the address in the policy file when it was read; policy.url can differ from it by --url or in the checks).
      if (now.url !== (policy.fileUrl ?? policy.url)) throw Error(`the update address of this computer changed to ${now.url} since the check`);
    }});
  } finally {
    await rm(mirror, {recursive: true, force: true});
  }
}
