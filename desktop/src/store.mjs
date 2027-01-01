// Releases and the installation of EEVL Desktop (D3). Plain Node: used by the runtime, by the installer
// (desktop/scripts/eevl-install.mjs) and by the tests (tests/desktop-store.test.mjs).
//
// A release is a folder (the complete offline installer) with modular packages, a signed index and a signed list of
// every file of the folder:
//   eevl-release.json   {format: 2, channel, version, serial, commit, created,
//                        packages: [{id, kind, packageHash, manifestHash, bytes, fileCount, dependsOn, archive?}]}
//                       serial: an integer that grows with every release (no downgrade online, desktop/src/online.mjs);
//                       archive: {name, size, sha256} of the package for online updates (build-release.mjs --online)
//   eevl-release.sig    {keyId, signature}: Ed25519 (base64) of the exact bytes of eevl-release.json
//   SHA256SUMS          "<sha256>  <path>" for every other file of the folder (install scripts and runtime included)
//   SHA256SUMS.sig      raw Ed25519 signature of SHA256SUMS, with the same key (checkable with OpenSSL before anything of
//                       the folder runs: docs/EEVL-DESKTOP-D3.md)
//   packages/<id>/      files of the package + eevl-package.json (desktop/src/package-store.mjs)
// `packageHash` covers the list of files, sizes and hashes; `manifestHash` is the SHA-256 of the exact bytes of the
// package's eevl-package.json, so its metadata (entry, id, kind, dependencies, commit) is signed too.
// A release is trusted only when its signatures verify with a key of the trust store, which never comes from the release.
//
// An installation is a folder with runtime/ (Electron and the host) and store/:
//   store/packages/<id>/<manifestHash>/  installed packages, by the signed manifest (several versions may be kept)
//   store/releases/<indexHash>.json|.sig the signed indexes the active packages come from (checked again at every start
//                                        when the runtime has the trust store)
//   store/active.json                    {release, runtime: manifestHash of the runtime installed with it, packages:
//                                          {id: {packageHash, manifestHash, kind, dependsOn: {id: packageHash}, release}}}
//   store/active.prev.json, runtime.prev the previous version, kept until the next installation (rollback)
//   transaction.json                     present only while an installation switches versions (recovery)
// Installing stages and checks everything (runtime and packages), checks that the new set of active packages is
// coherent (each dependency at the exact version it was built with, the same path always the same file), and only then
// switches: runtime first, then active.json in one rename. A failure or a power cut at any point is undone by recover()
// (run by the installer before anything else) and leaves the previous version working.
import {createHash, createPublicKey, randomUUID, verify} from 'node:crypto';
import {copyFile, mkdir, open, readFile, readdir, rename, rm, stat, writeFile} from 'node:fs/promises';
import {hostname} from 'node:os';
import {dirname, join, resolve} from 'node:path';
import {PACKAGE_MANIFEST, isSafeRelativePath, openPackage, sha256, unlisted} from './package-store.mjs';

export const RELEASE_INDEX = 'eevl-release.json';
export const RELEASE_SIGNATURE = 'eevl-release.sig';
export const SUMS = 'SHA256SUMS';
export const SUMS_SIGNATURE = 'SHA256SUMS.sig';
// Markers of the two steps that remove files a runtime may be about to open (see openForRuntime): `removing.json` in the
// installation folder while the whole installation is being removed (from eevl-install remove until the uninstaller has
// deleted the last file), `pruning.json` in the store while prune runs.
export const REMOVING = 'removing.json', PRUNING = 'pruning.json';
export const DOWNLOAD_OWNER = 'owner.json';   // in store/downloads/<id>: the process whose update this is (desktop/src/online.mjs)
export const ID = /^[a-z0-9-]{1,64}$/;
const HASH = /^[0-9a-f]{64}$/;

/** Public keys trusted by this runtime: every *.pem (SPKI, Ed25519) in the given folders. Key id = file name without .pem. */
export async function loadTrust(dirs) {
  const keys = new Map();
  for (const dir of dirs) {
    const names = await readdir(dir).catch(() => []);
    for (const name of names.filter(n => /^[a-z0-9-]+\.pem$/.test(n)).sort()) {
      const key = createPublicKey(await readFile(join(dir, name), 'utf8'));
      if (key.asymmetricKeyType !== 'ed25519') throw Error(`trusted key ${name} is not Ed25519`);
      keys.set(name.slice(0, -4), key);
    }
  }
  return keys;
}

export const fingerprint = key => createHash('sha256').update(key.export({type: 'spki', format: 'der'})).digest('hex');

export function indexProblems(index) {
  const problems = [];
  if (!index || index.format !== 2) return ['unsupported release format'];
  if (typeof index.version !== 'string' || !index.version) problems.push('no version');
  if (typeof index.commit !== 'string' || !/^[0-9a-f]{7,64}$/.test(index.commit)) problems.push('invalid commit');
  if (!Number.isSafeInteger(index.serial) || index.serial < 0) problems.push('invalid serial');
  if (!Array.isArray(index.packages) || !index.packages.length) return [...problems, 'no packages'];
  const ids = new Set(index.packages.map(p => p?.id));
  for (const p of index.packages) {
    if (!p || !ID.test(p.id ?? '')) { problems.push('invalid package id'); continue; }
    if (!['common', 'app', 'runtime'].includes(p.kind)) problems.push(`invalid kind of ${p.id}`);
    if (!HASH.test(p.packageHash ?? '') || !HASH.test(p.manifestHash ?? '')) problems.push(`invalid hashes of ${p.id}`);
    if (!Array.isArray(p.dependsOn) || p.dependsOn.some(d => !ids.has(d) || d === p.id)) problems.push(`unresolved dependency of ${p.id}`);
  }
  if (ids.size !== index.packages.length) problems.push('duplicate package');
  return problems;
}

export function checkSignature(bytes, signature, trust, what) {
  const key = signature && typeof signature.keyId === 'string' ? trust.get(signature.keyId) : null;
  if (!key) throw Error(`${what} signed by an untrusted key (${String(signature?.keyId).slice(0, 40)})`);
  const raw = typeof signature.signature === 'string' ? Buffer.from(signature.signature, 'base64') : signature.signature;
  if (!Buffer.isBuffer(raw) || !verify(null, bytes, key, raw)) throw Error(`${what} signature does not verify`);
  return signature.keyId;
}

/**
 * Read a release folder and check its signatures. `allowUnsigned` is only for development builds (a release without
 * signature is never trusted otherwise). With `whole`, every file of the folder is also checked against SHA256SUMS, so
 * the runtime and the scripts of the folder are authenticated too. Returns {root, index, indexBytes, signature, keyId, signed}.
 */
export async function openRelease(dir, {trust, allowUnsigned = false, whole = false}) {
  const root = resolve(dir);
  const indexBytes = await readFile(join(root, RELEASE_INDEX));
  const signature = await readFile(join(root, RELEASE_SIGNATURE), 'utf8').then(JSON.parse, () => null);
  let keyId = null;
  if (signature) keyId = checkSignature(indexBytes, signature, trust, 'release');
  else if (!allowUnsigned) throw Error('release is not signed');
  const index = JSON.parse(indexBytes.toString('utf8'));
  const problems = indexProblems(index);
  if (problems.length) throw Error(`invalid release: ${problems.join('; ')}`);
  if (whole && signature) await checkSums(root, trust, keyId);
  return {root, index, indexBytes, signature, keyId, signed: !!signature};
}

/** Every file listed in SHA256SUMS has its hash, the list is signed with the release's key, and it covers the index. */
export async function checkSums(root, trust, keyId) {
  const sums = await readFile(join(root, SUMS));
  const raw = await readFile(join(root, SUMS_SIGNATURE));
  checkSignature(sums, {keyId, signature: raw}, trust, 'file list');
  const listed = new Map();
  for (const line of sums.toString('utf8').split('\n').filter(Boolean)) {
    const m = /^([0-9a-f]{64}) {2}(.+)$/.exec(line);
    if (!m || !isSafeRelativePath(m[2]) || listed.has(m[2])) throw Error(`invalid line in ${SUMS}: ${line.slice(0, 80)}`);
    listed.set(m[2], m[1]);
  }
  for (const required of [RELEASE_INDEX, RELEASE_SIGNATURE]) if (!listed.has(required)) throw Error(`${SUMS} does not cover ${required}`);
  for (const [path, hash] of listed) {
    const bytes = await readFile(join(root, ...path.split('/'))).catch(() => null);
    if (!bytes) throw Error(`missing ${path}`);
    if (sha256(bytes) !== hash) throw Error(`${path} was changed`);
  }
  // Nothing else in the folder: a file the list does not name (in the runtime or anywhere), a link or a device is refused.
  const extra = await unlisted(root, new Set([...listed.keys(), SUMS, SUMS_SIGNATURE]));
  if (extra.length) throw Error(`the folder holds what its signed list does not: ${extra.slice(0, 5).join('; ')}`);
  return listed.size;
}

/** Every package some applications need, dependencies first, from an index. */
export function closure(index, ids) {
  const byId = new Map(index.packages.map(p => [p.id, p])), out = [], seen = new Set();
  const visit = (id, path = []) => {
    if (path.includes(id)) throw Error(`dependency cycle: ${[...path, id].join(' > ')}`);
    if (seen.has(id)) return;
    const p = byId.get(id);
    if (!p) throw Error(`package ${id} is not in the release`);
    for (const d of p.dependsOn) visit(d, [...path, id]);
    seen.add(id);
    out.push(p);
  };
  for (const id of ids) visit(id);
  return out;
}

const emptyActive = () => ({format: 2, packages: {}});
async function readJson(path, fallback) { return readFile(path, 'utf8').then(JSON.parse, () => fallback); }
// The journal and the pointers to the active version are written to a new file, flushed to the disk, renamed over the old
// one, and the folder is flushed too (where the system allows it), so a power cut leaves the old or the new file, whole.
async function writeJsonAtomic(path, value) {
  const tmp = `${path}.${randomUUID()}.tmp`;
  const handle = await open(tmp, 'w');
  try { await handle.writeFile(JSON.stringify(value, null, 1) + '\n'); await handle.sync(); } finally { await handle.close(); }
  await rename(tmp, path);
  await syncFolder(dirname(path));
}
async function syncFolder(dir) {
  let handle = null;
  try { handle = await open(dir, 'r'); await handle.sync(); } catch {} finally { await handle?.close().catch(() => {}); }   // not on Windows
}
const exists = path => stat(path).then(() => true, () => false);

/**
 * The packages an installation of `apps` from `index` changes, given what is active: their closure, plus every active
 * package that depends on a package whose version changes (taken from the same release, which has to hold it).
 * Returns the index entries to install; throws when an active package would be left with a dependency it was not built with.
 */
export function plan(active, index, apps) {
  const byId = new Map(index.packages.map(p => [p.id, p]));
  const chosen = new Map(closure(index, apps).filter(p => p.kind !== 'runtime').map(p => [p.id, p]));
  for (let changed = true; changed;) {
    changed = false;
    for (const [id, entry] of Object.entries(active.packages)) {
      if (chosen.has(id)) continue;
      const broken = Object.entries(entry.dependsOn ?? {}).some(([dep, hash]) => chosen.has(dep) && chosen.get(dep).packageHash !== hash);
      if (!broken) continue;
      if (!byId.has(id)) throw Error(`installing would break ${id}: it needs a version of ${Object.keys(entry.dependsOn).join(', ')} that this release replaces, and the release does not bring a new ${id}`);
      for (const p of closure(index, [id])) if (!chosen.has(p.id)) { chosen.set(p.id, p); changed = true; }
    }
  }
  return [...chosen.values()];
}

/**
 * Check a candidate set of active packages before it is switched on: every dependency present at the exact version,
 * every package opened and checked, and the same path always the same file. `dirs` maps id to the folder of the package.
 */
async function checkCandidate(candidate, dirs) {
  const files = new Map();
  for (const [id, entry] of Object.entries(candidate)) {
    for (const [dep, hash] of Object.entries(entry.dependsOn ?? {}))
      if (candidate[dep]?.packageHash !== hash) return {message: `${id} needs ${dep} at another version`};
    const pkg = await openPackage(dirs.get(id), {strict: true});
    for (const [path, file] of pkg.files) {
      const other = files.get(path);
      if (other && other.sha256 !== file.sha256) return {message: `${path} differs between ${other.id} and ${id}`, ids: [other.id, id]};
      if (!other) files.set(path, {sha256: file.sha256, id});
    }
  }
  return null;
}

/** Copy a package of the release aside and check it against the signed index (files, manifest bytes, identity). */
async function stagePackage(release, entry, to, copy) {
  // The signed manifest first; then only the files it lists are copied (nothing else of the release folder can reach the
  // installation), and a package folder of the release holding anything else is refused.
  const from = join(release.root, 'packages', entry.id);
  const manifestBytes = await readFile(join(from, PACKAGE_MANIFEST));
  if (sha256(manifestBytes) !== entry.manifestHash) throw Error(`the manifest of ${entry.id} is not the signed one`);
  const listed = JSON.parse(manifestBytes.toString('utf8')).files;
  if (!Array.isArray(listed) || listed.some(f => !isSafeRelativePath(f?.path))) throw Error(`${entry.id}: invalid file list`);
  const extra = await unlisted(from, new Set([PACKAGE_MANIFEST, ...listed.map(f => f.path)]));
  if (extra.length) throw Error(`${entry.id} holds what its signed manifest does not: ${extra.slice(0, 5).join('; ')}`);
  await mkdir(to, {recursive: true});
  await writeFile(join(to, PACKAGE_MANIFEST), manifestBytes);
  for (const f of listed) {
    const target = join(to, ...f.path.split('/'));
    await mkdir(dirname(target), {recursive: true});
    await copy(join(from, ...f.path.split('/')), target).catch(error => { throw error.code === 'ENOENT' ? Error(`${entry.id}: missing ${f.path}`) : error; });
  }
  const pkg = await openPackage(to, {strict: true});   // every file, its hash, no links out, nothing else
  if (pkg.manifest.packageHash !== entry.packageHash) throw Error(`${entry.id} does not match the signed release`);
  if (pkg.manifest.id !== entry.id || pkg.manifest.kind !== entry.kind || JSON.stringify(pkg.manifest.dependsOn ?? []) !== JSON.stringify(entry.dependsOn))
    throw Error(`${entry.id} is not the package the release names`);
  return pkg;
}

const defaultCopy = (from, to) => copyFile(from, to);

/**
 * Install applications of a trusted release into an installation folder, with the runtime of this platform when the
 * release brings it (`runtime: true`). One transaction: nothing changes before everything is staged and checked, and a
 * failure after that is undone by recover(). `fail(phase)` lets the tests simulate a failure at a phase
 * ('staged', 'journal', 'packages', 'runtime', 'active'); `copy` a failing copy (full disk).
 * Returns the ids of the packages installed or checked.
 */
async function installUnlocked({release, target, apps, runtime = false, copy = defaultCopy, fail = () => {}, guard = null}) {
  const store = join(target, 'store');
  await recoverUnlocked(target);
  for (const dir of ['staging', 'packages', 'releases']) await mkdir(join(store, dir), {recursive: true});
  const active = await readJson(join(store, 'active.json'), emptyActive());
  if (guard) await guard(active);   // a caller's last check against what is installed now, under the lock (desktop/src/online.mjs)
  let entries = plan(active, release.index, apps);
  let runtimeEntry = runtime ? release.index.packages.find(p => p.kind === 'runtime' && p.id === `runtime-${process.platform}-${process.arch}`) ?? null : null;
  // The installer folder of another platform (split-release.mjs) lists this platform's runtime in its index, not in its files.
  if (runtimeEntry && !await exists(join(release.root, 'packages', runtimeEntry.id))) runtimeEntry = null;
  const staging = join(store, 'staging', randomUUID());
  const indexHash = sha256(release.indexBytes);
  const dirs = new Map(Object.keys(active.packages).map(id => [id, join(store, 'packages', id, active.packages[id].manifestHash)]));
  try {
    // 1. Stage and check everything (nothing active changes here). An active package that holds a path of a new one
    //    with other contents is updated in the same transaction when the release brings it; otherwise nothing changes.
    const candidate = {...active.packages};
    const hashOf = new Map(release.index.packages.map(p => [p.id, p.packageHash]));
    const byId = new Map(release.index.packages.map(p => [p.id, p]));
    const staged = new Set();
    for (;;) {
      for (const entry of entries) {
        if (staged.has(entry.id)) continue;
        const place = join(store, 'packages', entry.id, entry.manifestHash);
        if (await exists(place)) {
          if (sha256(await readFile(join(place, PACKAGE_MANIFEST))) !== entry.manifestHash) throw Error(`installed ${entry.id} does not match the release`);
          await openPackage(place, {strict: true});
          dirs.set(entry.id, place);
        } else {
          await stagePackage(release, entry, join(staging, entry.id), copy);
          dirs.set(entry.id, join(staging, entry.id));
        }
        staged.add(entry.id);
        candidate[entry.id] = {packageHash: entry.packageHash, manifestHash: entry.manifestHash, kind: entry.kind,
          dependsOn: Object.fromEntries(entry.dependsOn.map(d => [d, hashOf.get(d)])), release: indexHash};
      }
      const problem = await checkCandidate(candidate, dirs);
      if (!problem) break;
      const stale = (problem.ids ?? []).find(id => !staged.has(id) && byId.has(id));
      if (!stale) throw Error(`installing would leave an incoherent set: ${problem.message}`);
      entries = [...entries, ...closure(release.index, [stale]).filter(p => !staged.has(p.id) && !entries.includes(p))];
    }
    if (runtimeEntry) await stagePackage(release, runtimeEntry, join(staging, runtimeEntry.id), copy);
    await fail('staged');
    // 2. Switch, with a journal that recover() follows if anything stops half way.
    const hadRuntime = await exists(join(target, 'runtime'));
    if (runtimeEntry) await rm(join(target, 'runtime.prev'), {recursive: true, force: true});   // the version before the current one
    const journal = {format: 1, previous: active, runtime: !!runtimeEntry, hadRuntime, swapping: false};
    await writeJsonAtomic(join(target, 'transaction.json'), journal);
    await fail('journal');
    await writeFile(join(store, 'releases', `${indexHash}.json`), release.indexBytes);
    if (release.signature) await writeFile(join(store, 'releases', `${indexHash}.sig`), JSON.stringify(release.signature) + '\n');
    for (const entry of entries) {
      const from = dirs.get(entry.id), place = join(store, 'packages', entry.id, entry.manifestHash);
      if (from === place) continue;
      await mkdir(join(store, 'packages', entry.id), {recursive: true});
      await rename(from, place);
    }
    await fail('packages');
    if (runtimeEntry) {
      await writeJsonAtomic(join(target, 'transaction.json'), {...journal, swapping: true});
      if (hadRuntime) await rename(join(target, 'runtime'), join(target, 'runtime.prev'));
      await fail('runtime');
      await rename(join(staging, runtimeEntry.id), join(target, 'runtime'));
    }
    await writeJsonAtomic(join(store, 'active.prev.json'), active);
    await fail('active');
    await writeJsonAtomic(join(store, 'active.json'), {format: 2, release: {version: release.index.version, serial: release.index.serial, commit: release.index.commit, keyId: release.keyId, signed: release.signed, index: indexHash},
      runtime: runtimeEntry ? runtimeEntry.manifestHash : active.runtime ?? null, packages: candidate});
    await rm(join(target, 'transaction.json'), {force: true});
    return entries.map(e => e.id).concat(runtimeEntry ? [runtimeEntry.id] : []);
  } catch (error) {
    await recoverUnlocked(target);
    throw error;
  } finally {
    await rm(staging, {recursive: true, force: true});
  }
}

/**
 * Versions in use. A running runtime keeps reading the files of the version it opened, so it leaves a lease
 * (store/leases/<host>-<pid>.json with the versions it opened) where it can write; removing versions spares them.
 * Returns a function that gives the lease back.
 */
export async function takeLease(store, packages) {
  const path = join(store, 'leases', `${hostname()}-${process.pid}.json`);
  try {
    await mkdir(join(store, 'leases'), {recursive: true});
    await writeJsonAtomic(path, {pid: process.pid, host: hostname(), at: new Date().toISOString(), packages});
  } catch { return Object.assign(async () => {}, {held: false}); }   // a read-only installation: prune is then for EEVL closed
  return Object.assign(async () => { await rm(path, {force: true}).catch(() => {}); }, {held: true});
}
/**
 * Before the whole installation is removed (the Windows uninstaller, desktop/installer/eevl-desktop.nsi): under the
 * installation's lock, mark the installation as being removed (REMOVING), refuse while a runtime of this computer holds
 * a lease (EEVL is open) or a lease of another computer exists, then take the store and the previous runtime away. The
 * runtime folder and the marker are left to the caller, which runs from that folder and deletes the marker once every
 * file is gone; until then nothing opens or installs here, and running this again resumes. Returns what was removed.
 */
export async function removeInstallation(target, {afterMarker = null} = {}) {
  return withLock(target, async () => {
    const store = join(target, 'store');
    await recoverUnlocked(target);
    // The marker comes first and stays until the uninstaller has removed the last file (it deletes it): from here on no
    // runtime opens this installation and no installation, update or prune runs in it (withLock, openForRuntime). A
    // runtime that leased before the marker is found below; one that leases after it sees the marker and gives up.
    const hadMarker = await exists(join(target, REMOVING));
    await writeJsonAtomic(join(target, REMOVING), {pid: process.pid, host: hostname(), at: new Date().toISOString()});
    if (afterMarker) await afterMarker();   // the tests start a runtime here
    const open = [];
    for (const name of await readdir(join(store, 'leases')).catch(() => [])) {
      const lease = await readJson(join(store, 'leases', name), null);
      if (!lease || (lease.host === hostname() && lease.pid === process.pid)) continue;
      if (lease.host === hostname() && Number.isSafeInteger(lease.pid) && !alive(lease.pid)) continue;
      open.push(lease.host === hostname() ? `process ${lease.pid}` : `computer ${String(lease.host).slice(0, 64)}`);
    }
    if (open.length) {
      if (!hadMarker) await rm(join(target, REMOVING), {force: true});   // nothing was removed: EEVL stays usable
      throw Error(`EEVL Desktop is open (${open.join(', ')}): close it and try again`);
    }
    // Renamed first, then removed: a failure leaves a folder no runtime opens, never half a store that one would.
    const removed = [];
    for (const name of ['store', 'runtime.prev']) {
      const from = join(target, name);
      if (!await exists(from)) continue;
      const trash = join(target, `.removing-${name}-${randomUUID()}`);
      await rename(from, trash);
      await rm(trash, {recursive: true, force: true});
      removed.push(name);
    }
    return removed;
  }, {removal: true});
}

/** The versions of the active set of a store as "id/manifestHash", to lease them before they are opened. */
export async function activeVersions(store) {
  const active = await readJson(join(store, 'active.json'), emptyActive());
  return Object.entries(active.packages).map(([id, p]) => `${id}/${p.manifestHash}`);
}

/**
 * Remove installed package versions that nothing uses: not the active set, not the previous one (rollback) and not the
 * versions a running runtime of this computer leased. A lease of a process that ended is removed; one of another
 * computer (a shared installation folder) is kept, since it cannot be checked from here. Nothing is removed by an
 * installation or an update by itself: this is a maintenance step (eevl-install prune), best done with EEVL closed,
 * because a runtime on a read-only installation cannot leave a lease.
 */
export async function prune(target, {afterLeases = null} = {}) {
  return withLock(target, async () => {
    const store = join(target, 'store');
    // Written before the leases are read: a runtime that leases a version after this point waits for the marker to go
    // and then checks that its versions are still there (openForRuntime), so a lease prune did not see costs no files.
    await mkdir(store, {recursive: true});
    await writeJsonAtomic(join(store, PRUNING), {pid: process.pid, host: hostname(), at: new Date().toISOString()});
    try { return await pruneUnlocked(store, afterLeases); } finally { await rm(join(store, PRUNING), {force: true}); }
  });
}
async function pruneUnlocked(store, afterLeases) {
  {
    const active = await readJson(join(store, 'active.json'), emptyActive());
    const previous = await readJson(join(store, 'active.prev.json'), emptyActive());
    const keep = new Set([...Object.entries(active.packages), ...Object.entries(previous.packages)].map(([id, p]) => `${id}/${p.manifestHash}`));
    for (const name of await readdir(join(store, 'leases')).catch(() => [])) {
      const lease = await readJson(join(store, 'leases', name), null);
      if (lease && lease.host === hostname() && Number.isSafeInteger(lease.pid) && !alive(lease.pid)) { await rm(join(store, 'leases', name), {force: true}); continue; }
      for (const version of Array.isArray(lease?.packages) ? lease.packages : []) keep.add(String(version));
    }
    if (afterLeases) await afterLeases();   // the tests start a runtime here
    const removed = [];
    for (const id of await readdir(join(store, 'packages')).catch(() => [])) {
      for (const version of await readdir(join(store, 'packages', id)).catch(() => []))
        if (!keep.has(`${id}/${version}`)) { await rm(join(store, 'packages', id, version), {recursive: true, force: true}); removed.push(`${id}/${version}`); }
    }
    // An update downloads before it takes the lock: its folder goes only once its process no longer runs on this computer
    // (or, with no owner written, after a day).
    for (const name of await readdir(join(store, 'downloads')).catch(() => [])) {
      const dir = join(store, 'downloads', name), owner = await readJson(join(dir, DOWNLOAD_OWNER), null);
      const gone = owner ? owner.host === hostname() && Number.isSafeInteger(owner.pid) && !alive(owner.pid)
        : Date.now() - ((await stat(dir).catch(() => null))?.mtimeMs ?? Date.now()) > 86400000;
      if (gone) { await rm(dir, {recursive: true, force: true}); removed.push(`downloads/${name}`); }
    }
    return removed;
  }
}

/**
 * How a runtime opens an installed store: the active set is read once, that exact set is leased, and that same snapshot
 * is opened (openStore with `active`), so the lease always covers what is read. A prune or a removal that was already
 * running when the lease was written may not have seen it, so after writing it the runtime waits while a prune runs
 * (its marker, with a live process) and then checks that every version of the snapshot is still on disk; if one is
 * gone, it drops the lease and starts again from a fresh snapshot. A prune still running when the wait is over means
 * the snapshot cannot be trusted: the lease is dropped and the opening refused, with no retry. While the installation
 * is being removed (its marker), nothing is opened. A lease that cannot be written (a read-only installation) cannot take part in this: there,
 * maintenance that removes files (prune, uninstalling) must run with every EEVL closed (docs/EEVL-DESKTOP-D6.md).
 * Returns {opened, giveBack, leased}; `hooks` let the tests stop it between the steps.
 */
export async function openForRuntime(store, {trust = null, hooks = {}, wait = 60000} = {}) {
  const target = dirname(store);
  const removing = () => exists(join(target, REMOVING));
  for (let attempt = 0; attempt < 5; attempt++) {
    if (await removing()) throw Error('EEVL Desktop is being uninstalled from this computer');
    const active = await readJson(join(store, 'active.json'), emptyActive());
    if (hooks.afterSnapshot) await hooks.afterSnapshot(attempt);
    const giveBack = await takeLease(store, Object.entries(active.packages).map(([id, p]) => `${id}/${p.manifestHash}`));
    if (hooks.afterLease) await hooks.afterLease(attempt);
    if (giveBack.held) {
      if (await removing()) { await giveBack(); throw Error('EEVL Desktop is being uninstalled from this computer'); }
      if (!await whilePruning(store, wait)) {
        // Still running after the wait: the prune may not have seen this lease, so nothing of the snapshot is used.
        await giveBack();
        throw Error(`maintenance of this installation is still running (${join(store, PRUNING)}): open EEVL again when it has finished. If no EEVL maintenance runs on any computer, an administrator can remove that file`);
      }
      const present = await Promise.all(Object.entries(active.packages).map(([id, p]) => exists(join(store, 'packages', id, String(p.manifestHash)))));
      if (!present.every(Boolean)) { await giveBack(); continue; }
    }
    try { return {opened: await openStore(store, {trust, active}), giveBack, leased: giveBack.held}; }
    catch (error) { await giveBack(); throw error; }
  }
  throw Error('the installation kept changing while it was being opened: open EEVL again');
}
// True once no prune runs; false if one still runs when the wait is over. A marker of this computer counts while its
// process lives; a marker of another computer (a shared installation folder) always counts, whatever its age, because
// nothing here can tell that the other process has stopped: it is removed by that prune, or by an administrator.
async function whilePruning(store, wait) {
  const end = Date.now() + wait;
  for (;;) {
    const marker = await readJson(join(store, PRUNING), null);
    const running = marker && (marker.host !== hostname() || !Number.isSafeInteger(marker.pid) || alive(marker.pid));
    if (!running) return true;
    if (Date.now() > end) return false;
    await new Promise(done => setTimeout(done, 50));
  }
}

/** The signed manifest of the runtime in a folder (the runtime package keeps it), or null. */
async function runtimeIdentity(dir) {
  return readFile(join(dir, PACKAGE_MANIFEST)).then(sha256, () => null);
}

// One installation, rollback or uninstall at a time per installation folder: a second one is refused instead of taking
// the journal of a running one for an interrupted one. A lock left by a process that no longer runs on this computer is
// taken over, but only by one process: breaking it takes a second exclusive file first and reads the lock again under it,
// so two processes that both found the same abandoned lock cannot both remove it (the second finds the first one's live
// lock). A break file left by a process that stopped in those few steps is not taken over by itself: it is named in the
// error for the administrators to remove.
const LOCK = 'install.lock', BREAK = 'install.lock.break';
const alive = pid => { try { process.kill(pid, 0); return true; } catch (error) { return error.code === 'EPERM'; } };
const abandoned = holder => holder && holder.host === hostname() && Number.isSafeInteger(holder.pid) && !alive(holder.pid);
async function createExclusive(path, content) {
  const handle = await open(path, 'wx');
  try { await handle.writeFile(content); await handle.sync(); } finally { await handle.close(); }
}
export async function withLock(target, work, {afterRead = null, removal = false} = {}) {
  await mkdir(target, {recursive: true});
  const path = join(target, LOCK), breakPath = join(target, BREAK);
  const mine = JSON.stringify({pid: process.pid, host: hostname(), at: new Date().toISOString(), id: randomUUID()});
  let taken = false;
  for (let attempt = 0; attempt < 2 && !taken; attempt++) {
    try { await createExclusive(path, mine); taken = true; break; }
    catch (error) { if (error.code !== 'EEXIST') throw error; }
    const seen = await readFile(path, 'utf8').catch(() => null);
    const holder = seen ? (() => { try { return JSON.parse(seen); } catch { return null; } })() : null;
    if (afterRead) await afterRead();   // the tests line two processes up here
    if (seen !== null && !abandoned(holder)) throw Error(`another installation is running in ${target} (process ${holder?.pid ?? 'unknown'}); if none is, remove ${path}`);
    try { await createExclusive(breakPath, mine); }
    catch (error) {
      if (error.code !== 'EEXIST') throw error;
      throw Error(`another process is taking over the lock of ${target}; if none is, remove ${breakPath}`);
    }
    try {
      // Under the break file: remove the lock only if it is still the abandoned one that was read.
      if (seen !== null && await readFile(path, 'utf8').catch(() => null) === seen) await rm(path, {force: true});
    } finally { await rm(breakPath, {force: true}); }
  }
  if (!taken) throw Error(`another installation is running in ${target}`);
  try {
    // A removal of the whole installation that has begun is finished, never undone by another step (uninstall again).
    if (!removal && await exists(join(target, REMOVING))) throw Error(`EEVL Desktop is being uninstalled from ${target}: finish it (uninstall again) before installing`);
    return await work();
  } finally {
    // Only our own lock is removed.
    if (await readFile(path, 'utf8').catch(() => null) === mine) await rm(path, {force: true});
  }
}
export const install = options => withLock(options.target, () => installUnlocked(options));
export const recover = target => withLock(target, () => recoverUnlocked(target));
export const rollback = (target, options) => withLock(target, () => rollbackUnlocked(target, options));
export const uninstall = options => withLock(options.target, () => uninstallUnlocked(options));

/** Undo an installation or a rollback that stopped half way (journal present): the version before it comes back. */
async function recoverUnlocked(target) {
  const journalPath = join(target, 'transaction.json');
  const journal = await readJson(journalPath, null);
  if (!journal) return false;
  if (journal.kind === 'rollback') {
    // Where the runtimes are is read from the folders themselves (each runtime holds its signed manifest), so a stop
    // between any two renames is either finished or undone, with the runtime and the active set of the same version:
    // runtime missing and runtime.swap present: undo; runtime and runtime.swap present: finish the last rename and the
    // rollback; no runtime.swap: finished only if the runtime is already the previous one.
    if (journal.stage === 'swapped') return finishRollback(target, journal);
    const runtime = join(target, 'runtime'), swap = join(target, 'runtime.swap'), prev = join(target, 'runtime.prev');
    if (journal.swapRuntime) {
      if (await exists(swap)) {
        if (!await exists(runtime)) { await rename(swap, runtime); await syncFolder(target); }
        else { await rename(swap, prev); await syncFolder(target); return finishRollback(target, journal); }
      } else if (await runtimeIdentity(runtime) === journal.previous.runtime) return finishRollback(target, journal);
    }
    await rm(journalPath, {force: true});
    await syncFolder(target);
    return true;
  }
  // The runtime only changed if the journal says the swap had started; then the previous one comes back.
  if (journal.runtime && journal.swapping) {
    if (journal.hadRuntime) {
      if (await exists(join(target, 'runtime.prev'))) {
        await rm(join(target, 'runtime'), {recursive: true, force: true});
        await rename(join(target, 'runtime.prev'), join(target, 'runtime'));
      }
    } else await rm(join(target, 'runtime'), {recursive: true, force: true});
  }
  await mkdir(join(target, 'store'), {recursive: true});
  await writeJsonAtomic(join(target, 'store', 'active.json'), journal.previous);
  await rm(journalPath, {force: true});
  return true;
}

async function finishRollback(target, journal) {
  const store = join(target, 'store');
  await writeJsonAtomic(join(store, 'active.prev.json'), journal.current);
  await writeJsonAtomic(join(store, 'active.json'), journal.previous);
  await rm(join(target, 'transaction.json'), {force: true});
  return true;
}

/**
 * Go back to the version before the last installation: its active packages and, when that installation changed the
 * runtime, its runtime. Journaled like an installation, so a power cut leaves one of the two versions, whole.
 * `fail(phase)` ('journal', 'runtime', 'swapped') is for the tests.
 */
async function rollbackUnlocked(target, {fail = () => {}} = {}) {
  await recoverUnlocked(target);
  const store = join(target, 'store');
  const previous = await readJson(join(store, 'active.prev.json'), null);
  if (!previous) throw Error('there is no previous version to go back to');
  const current = await readJson(join(store, 'active.json'), emptyActive());
  for (const [id, entry] of Object.entries(previous.packages)) await openPackage(join(store, "packages", id, entry.manifestHash), {strict: true});
  const swapRuntime = (previous.runtime ?? null) !== (current.runtime ?? null) && await exists(join(target, 'runtime.prev'));
  const journal = {format: 1, kind: 'rollback', current, previous, swapRuntime, stage: 'start'};
  await writeJsonAtomic(join(target, 'transaction.json'), journal);
  await fail('journal');
  if (swapRuntime) {
    await rename(join(target, 'runtime'), join(target, 'runtime.swap'));
    await fail('runtime');
    await rename(join(target, 'runtime.prev'), join(target, 'runtime'));
    await fail('runtime-2');
    await rename(join(target, 'runtime.swap'), join(target, 'runtime.prev'));
    await fail('runtime-3');
    await syncFolder(target);
  }
  await writeJsonAtomic(join(target, 'transaction.json'), {...journal, stage: 'swapped'});
  await fail('swapped');
  await finishRollback(target, journal);
}

/** Remove an installed package unless another active package depends on it. Projects and user data are not in the store. */
async function uninstallUnlocked({target, id}) {
  await recoverUnlocked(target);
  const store = join(target, 'store');
  const active = await readJson(join(store, 'active.json'), emptyActive());
  const entry = active.packages[id];
  if (!entry) throw Error(`${id} is not installed`);
  const dependents = Object.entries(active.packages).filter(([other, p]) => other !== id && Object.hasOwn(p.dependsOn ?? {}, id)).map(([other]) => other);
  if (dependents.length) throw Error(`${id} is needed by ${dependents.join(', ')}`);
  const next = {...active, packages: {...active.packages}};
  delete next.packages[id];
  await writeJsonAtomic(join(store, 'active.json'), next);
  // The files stay: a runtime still open may read them. prune() removes them once nothing uses them.
}

/**
 * Open the active packages of a store as one local origin. Always: every file against its package manifest, every
 * dependency at its version, the same path always the same file. With `trust` (the keys the administrators installed,
 * never a folder the users can write): also the signed index each package comes from, so the check at every start is
 * cryptographic and not only an integrity check. Returns an object shaped like openPackage's.
 */
export async function openStore(store, {trust = null, active = null} = {}) {
  active ??= await readJson(join(store, 'active.json'), emptyActive());
  const ids = Object.keys(active.packages).sort();
  if (!ids.length) throw Error(`nothing is installed in ${store}`);
  const files = new Map(), apps = [], packages = [], indexes = new Map();
  for (const id of ids) {
    const entry = active.packages[id];
    if (!ID.test(id) || !HASH.test(entry.packageHash ?? '') || !HASH.test(entry.manifestHash ?? '')) throw Error(`invalid entry ${id} in active.json`);
    const dir = join(store, 'packages', id, entry.manifestHash);
    if (sha256(await readFile(join(dir, PACKAGE_MANIFEST))) !== entry.manifestHash) throw Error(`the manifest of ${id} was changed`);
    const pkg = await openPackage(dir, {strict: true});
    if (pkg.manifest.packageHash !== entry.packageHash || pkg.manifest.id !== id) throw Error(`${id} does not match active.json`);
    for (const [dep, hash] of Object.entries(entry.dependsOn ?? {})) if (active.packages[dep]?.packageHash !== hash) throw Error(`${id} needs ${dep} at another version`);
    if (trust) {
      if (!HASH.test(entry.release ?? '')) throw Error(`${id} has no signed release`);
      if (!indexes.has(entry.release)) {
        const bytes = await readFile(join(store, 'releases', `${entry.release}.json`));
        if (sha256(bytes) !== entry.release) throw Error(`the release index of ${id} was changed`);
        checkSignature(bytes, await readJson(join(store, 'releases', `${entry.release}.sig`), null), trust, `release of ${id}`);
        indexes.set(entry.release, JSON.parse(bytes.toString('utf8')));
      }
      const index = indexes.get(entry.release);
      const signed = index.packages.find(p => p.id === id);
      if (signed?.packageHash !== entry.packageHash || signed?.manifestHash !== entry.manifestHash) throw Error(`${id} is not the signed package`);
      // The dependencies come from the signed index too, never from active.json alone: the same ids, each at the version
      // that index was built with.
      const wanted = Object.fromEntries(signed.dependsOn.map(d => [d, index.packages.find(p => p.id === d)?.packageHash]));
      if (JSON.stringify(Object.entries(wanted).sort()) !== JSON.stringify(Object.entries(entry.dependsOn ?? {}).sort())) throw Error(`the dependencies of ${id} are not the signed ones`);
    }
    for (const [path, file] of pkg.files) {
      const other = files.get(path);
      if (other && other.sha256 !== file.sha256) throw Error(`${path} differs between packages`);
      if (!other) files.set(path, file);
    }
    packages.push(pkg);
    if (pkg.manifest.kind === 'app') apps.push(...pkg.apps);
  }
  const manifest = {entry: apps[0]?.entry ?? 'index.html', commit: active.release?.commit ?? packages[0].manifest.commit};
  return {root: resolve(store), manifest, files, apps, packages, info: {
    app: apps[0]?.id ?? null, entry: manifest.entry, apps: apps.map(a => a.id), commit: manifest.commit,
    version: active.release?.version ?? null, signed: !!active.release?.signed, keyId: active.release?.keyId ?? null,
    verification: trust ? 'signature' : 'integrity',
    packageHash: packages.map(p => `${p.manifest.id}:${p.manifest.packageHash}`).join(','), fileCount: files.size,
    packages: Object.fromEntries(packages.map(p => [p.manifest.id, p.manifest.packageHash])),
  }};
}

export {PACKAGE_MANIFEST};
