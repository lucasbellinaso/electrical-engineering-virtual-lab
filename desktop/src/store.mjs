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
import {cp, mkdir, readFile, readdir, rename, rm, stat, writeFile} from 'node:fs/promises';
import {join, resolve} from 'node:path';
import {PACKAGE_MANIFEST, isSafeRelativePath, openPackage, sha256} from './package-store.mjs';

export const RELEASE_INDEX = 'eevl-release.json';
export const RELEASE_SIGNATURE = 'eevl-release.sig';
export const SUMS = 'SHA256SUMS';
export const SUMS_SIGNATURE = 'SHA256SUMS.sig';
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

function checkSignature(bytes, signature, trust, what) {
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
async function writeJsonAtomic(path, value) {
  const tmp = `${path}.${randomUUID()}.tmp`;
  await writeFile(tmp, JSON.stringify(value, null, 1) + '\n');
  await rename(tmp, path);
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
    const pkg = await openPackage(dirs.get(id));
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
  await copy(join(release.root, 'packages', entry.id), to);
  const manifestBytes = await readFile(join(to, PACKAGE_MANIFEST));
  if (sha256(manifestBytes) !== entry.manifestHash) throw Error(`the manifest of ${entry.id} is not the signed one`);
  const pkg = await openPackage(to);   // every file, its hash, no links out, no extra paths
  if (pkg.manifest.packageHash !== entry.packageHash) throw Error(`${entry.id} does not match the signed release`);
  if (pkg.manifest.id !== entry.id || pkg.manifest.kind !== entry.kind || JSON.stringify(pkg.manifest.dependsOn ?? []) !== JSON.stringify(entry.dependsOn))
    throw Error(`${entry.id} is not the package the release names`);
  return pkg;
}

const defaultCopy = (from, to) => cp(from, to, {recursive: true, errorOnExist: true, force: false, verbatimSymlinks: true});

/**
 * Install applications of a trusted release into an installation folder, with the runtime of this platform when the
 * release brings it (`runtime: true`). One transaction: nothing changes before everything is staged and checked, and a
 * failure after that is undone by recover(). `fail(phase)` lets the tests simulate a failure at a phase
 * ('staged', 'journal', 'packages', 'runtime', 'active'); `copy` a failing copy (full disk).
 * Returns the ids of the packages installed or checked.
 */
export async function install({release, target, apps, runtime = false, copy = defaultCopy, fail = () => {}}) {
  const store = join(target, 'store');
  await recover(target);
  for (const dir of ['staging', 'packages', 'releases']) await mkdir(join(store, dir), {recursive: true});
  const active = await readJson(join(store, 'active.json'), emptyActive());
  let entries = plan(active, release.index, apps);
  const runtimeEntry = runtime ? release.index.packages.find(p => p.kind === 'runtime' && p.id === `runtime-${process.platform}-${process.arch}`) ?? null : null;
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
          await openPackage(place);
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
    await prune(store).catch(() => {});
    return entries.map(e => e.id).concat(runtimeEntry ? [runtimeEntry.id] : []);
  } catch (error) {
    await recover(target);
    throw error;
  } finally {
    await rm(staging, {recursive: true, force: true});
  }
}

/**
 * Remove installed package versions that neither the active set nor the previous one (rollback) uses. A runtime that
 * is still running keeps its files while it uses the previous set; restart after an update.
 */
export async function prune(store) {
  const active = await readJson(join(store, 'active.json'), emptyActive());
  const previous = await readJson(join(store, 'active.prev.json'), emptyActive());
  const keep = new Set([...Object.entries(active.packages), ...Object.entries(previous.packages)].map(([id, p]) => `${id}/${p.manifestHash}`));
  for (const id of await readdir(join(store, 'packages')).catch(() => [])) {
    for (const version of await readdir(join(store, 'packages', id)).catch(() => []))
      if (!keep.has(`${id}/${version}`)) await rm(join(store, 'packages', id, version), {recursive: true, force: true});
  }
  await rm(join(store, 'downloads'), {recursive: true, force: true}).catch(() => {});
}

/** Undo an installation or a rollback that stopped half way (journal present): the version before it comes back. */
export async function recover(target) {
  const journalPath = join(target, 'transaction.json');
  const journal = await readJson(journalPath, null);
  if (!journal) return false;
  if (journal.kind === 'rollback') {
    // Once the runtimes are swapped (or nothing had to be swapped) the rollback is finished; before that, undone.
    if (journal.stage === 'swapped') return finishRollback(target, journal);
    if (await exists(join(target, 'runtime.swap'))) {
      if (await exists(join(target, 'runtime'))) await rename(join(target, 'runtime'), join(target, 'runtime.prev'));
      await rename(join(target, 'runtime.swap'), join(target, 'runtime'));
    }
    await rm(journalPath, {force: true});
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
export async function rollback(target, {fail = () => {}} = {}) {
  await recover(target);
  const store = join(target, 'store');
  const previous = await readJson(join(store, 'active.prev.json'), null);
  if (!previous) throw Error('there is no previous version to go back to');
  const current = await readJson(join(store, 'active.json'), emptyActive());
  for (const [id, entry] of Object.entries(previous.packages)) await openPackage(join(store, 'packages', id, entry.manifestHash));
  const swapRuntime = (previous.runtime ?? null) !== (current.runtime ?? null) && await exists(join(target, 'runtime.prev'));
  const journal = {format: 1, kind: 'rollback', current, previous, stage: 'start'};
  await writeJsonAtomic(join(target, 'transaction.json'), journal);
  await fail('journal');
  if (swapRuntime) {
    await rename(join(target, 'runtime'), join(target, 'runtime.swap'));
    await fail('runtime');
    await rename(join(target, 'runtime.prev'), join(target, 'runtime'));
    await rename(join(target, 'runtime.swap'), join(target, 'runtime.prev'));
  }
  await writeJsonAtomic(join(target, 'transaction.json'), {...journal, stage: 'swapped'});
  await fail('swapped');
  await finishRollback(target, journal);
}

/** Remove an installed package unless another active package depends on it. Projects and user data are not in the store. */
export async function uninstall({target, id}) {
  await recover(target);
  const store = join(target, 'store');
  const active = await readJson(join(store, 'active.json'), emptyActive());
  const entry = active.packages[id];
  if (!entry) throw Error(`${id} is not installed`);
  const dependents = Object.entries(active.packages).filter(([other, p]) => other !== id && Object.hasOwn(p.dependsOn ?? {}, id)).map(([other]) => other);
  if (dependents.length) throw Error(`${id} is needed by ${dependents.join(', ')}`);
  const next = {...active, packages: {...active.packages}};
  delete next.packages[id];
  await writeJsonAtomic(join(store, 'active.json'), next);
  const kept = await readJson(join(store, 'active.prev.json'), emptyActive());
  if (kept.packages[id]?.manifestHash !== entry.manifestHash) await rm(join(store, 'packages', id, entry.manifestHash), {recursive: true, force: true});
}

/**
 * Open the active packages of a store as one local origin. Always: every file against its package manifest, every
 * dependency at its version, the same path always the same file. With `trust` (the keys the administrators installed,
 * never a folder the users can write): also the signed index each package comes from, so the check at every start is
 * cryptographic and not only an integrity check. Returns an object shaped like openPackage's.
 */
export async function openStore(store, {trust = null} = {}) {
  const active = await readJson(join(store, 'active.json'), emptyActive());
  const ids = Object.keys(active.packages).sort();
  if (!ids.length) throw Error(`nothing is installed in ${store}`);
  const files = new Map(), apps = [], packages = [], indexes = new Map();
  for (const id of ids) {
    const entry = active.packages[id];
    if (!ID.test(id) || !HASH.test(entry.packageHash ?? '') || !HASH.test(entry.manifestHash ?? '')) throw Error(`invalid entry ${id} in active.json`);
    const dir = join(store, 'packages', id, entry.manifestHash);
    if (sha256(await readFile(join(dir, PACKAGE_MANIFEST))) !== entry.manifestHash) throw Error(`the manifest of ${id} was changed`);
    const pkg = await openPackage(dir);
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
      const signed = indexes.get(entry.release).packages.find(p => p.id === id);
      if (signed?.packageHash !== entry.packageHash || signed?.manifestHash !== entry.manifestHash) throw Error(`${id} is not the signed package`);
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
