// Releases and the installed store of EEVL Desktop (D3). Plain Node: used by the runtime, by the installer
// (desktop/scripts/eevl-install.mjs) and by the tests (tests/desktop-store.test.mjs).
//
// A release is a folder with modular packages and a signed index:
//   eevl-release.json   {format: 1, channel, version, commit, created, packages: [{id, kind, packageHash, bytes, fileCount, dependsOn}]}
//   eevl-release.sig    {keyId, signature}: Ed25519 signature (base64) of the exact bytes of eevl-release.json
//   packages/<id>/      files of the package + eevl-package.json (desktop/src/package-store.mjs, with kind and dependsOn)
// `common` holds the portal (the Launcher) and what every application shares; each application package holds the rest of
// its files and depends on `common`. A release is trusted only when its signature verifies with a key of the trust store
// (public keys, installed with the runtime by a channel independent of the release); a hash given by the release itself
// proves nothing about who made it.
//
// The store is where packages are installed: store/packages/<id>/<packageHash>/ and store/active.json, the packages in use.
// Installing copies into store/staging, checks everything, moves the package into place and then replaces active.json in
// one rename: a failure at any point leaves the previous installation as it was. Uninstalling refuses to remove a package
// that an installed package depends on. Projects and user data never live in the store.
import {createPublicKey, randomUUID, verify} from 'node:crypto';
import {cp, mkdir, readFile, readdir, rename, rm, stat, writeFile} from 'node:fs/promises';
import {join, resolve} from 'node:path';
import {PACKAGE_MANIFEST, openPackage} from './package-store.mjs';

export const RELEASE_INDEX = 'eevl-release.json';
export const RELEASE_SIGNATURE = 'eevl-release.sig';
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

export function indexProblems(index) {
  const problems = [];
  if (!index || index.format !== 1) return ['unsupported release format'];
  if (typeof index.version !== 'string' || !index.version) problems.push('no version');
  if (typeof index.commit !== 'string' || !/^[0-9a-f]{7,64}$/.test(index.commit)) problems.push('invalid commit');
  if (!Array.isArray(index.packages) || !index.packages.length) return [...problems, 'no packages'];
  const ids = new Set(index.packages.map(p => p?.id));
  for (const p of index.packages) {
    if (!p || !ID.test(p.id ?? '')) { problems.push('invalid package id'); continue; }
    if (!['common', 'app', 'runtime'].includes(p.kind)) problems.push(`invalid kind of ${p.id}`);
    if (!HASH.test(p.packageHash ?? '')) problems.push(`invalid hash of ${p.id}`);
    if (!Array.isArray(p.dependsOn) || p.dependsOn.some(d => !ids.has(d))) problems.push(`unresolved dependency of ${p.id}`);
  }
  if (ids.size !== index.packages.length) problems.push('duplicate package');
  return problems;
}

/**
 * Read a release folder and check its signature. `trust` is the map of loadTrust; `allowUnsigned` is only for
 * development builds (a release without signature is never trusted otherwise). Returns {root, index, keyId, signed}.
 */
export async function openRelease(dir, {trust, allowUnsigned = false}) {
  const root = resolve(dir);
  const bytes = await readFile(join(root, RELEASE_INDEX));
  const signature = await readFile(join(root, RELEASE_SIGNATURE), 'utf8').then(JSON.parse, () => null);
  let keyId = null;
  if (signature) {
    const key = typeof signature.keyId === 'string' ? trust.get(signature.keyId) : null;
    if (!key) throw Error(`release signed by an untrusted key (${String(signature.keyId).slice(0, 40)})`);
    const ok = typeof signature.signature === 'string' && verify(null, bytes, key, Buffer.from(signature.signature, 'base64'));
    if (!ok) throw Error('release signature does not verify');
    keyId = signature.keyId;
  } else if (!allowUnsigned) throw Error('release is not signed');
  const index = JSON.parse(bytes.toString('utf8'));
  const problems = indexProblems(index);
  if (problems.length) throw Error(`invalid release: ${problems.join('; ')}`);
  return {root, index, keyId, signed: !!signature};
}

/** Every package an application needs, itself last (dependencies first), from the index. */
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

async function readActive(store) {
  return readFile(join(store, 'active.json'), 'utf8').then(JSON.parse, () => ({format: 1, packages: {}}));
}
async function writeActive(store, active) {
  const tmp = join(store, `active.${randomUUID()}.tmp`);
  await writeFile(tmp, JSON.stringify(active, null, 1) + '\n');
  await rename(tmp, join(store, 'active.json'));
}

/**
 * Install applications (with their dependencies) from a trusted release into a store.
 * `copy` can be replaced by the tests to simulate a failure (a full disk, a power cut) at any file.
 * Returns the list of installed packages.
 */
export async function install({release, store, apps, copy = (from, to) => cp(from, to, {recursive: true, errorOnExist: true, force: false, verbatimSymlinks: true})}) {
  const wanted = closure(release.index, apps);
  await mkdir(join(store, 'staging'), {recursive: true});
  await mkdir(join(store, 'packages'), {recursive: true});
  const active = await readActive(store);
  const placed = [];
  const staging = join(store, 'staging', randomUUID());
  try {
    for (const p of wanted) {
      const target = join(store, 'packages', p.id, p.packageHash);
      if (await stat(target).then(() => true, () => false)) {
        const existing = await openPackage(target);   // already installed: checked again, not copied
        if (existing.manifest.packageHash !== p.packageHash) throw Error(`installed ${p.id} does not match the release`);
        placed.push(p);
        continue;
      }
      const from = join(release.root, 'packages', p.id), tmp = join(staging, p.id);
      await copy(from, tmp);
      const pkg = await openPackage(tmp);   // every file, its hash, no links out, no extra paths served
      if (pkg.manifest.packageHash !== p.packageHash) throw Error(`${p.id} does not match the signed release`);
      if (pkg.manifest.id !== p.id || pkg.manifest.kind !== p.kind) throw Error(`${p.id} is not the package the release names`);
      await mkdir(join(store, 'packages', p.id), {recursive: true});
      await rename(tmp, target);
      placed.push(p);
    }
    const next = {format: 1, release: {version: release.index.version, commit: release.index.commit, keyId: release.keyId, signed: release.signed},
      packages: {...active.packages}};
    for (const p of placed) next.packages[p.id] = {packageHash: p.packageHash, kind: p.kind, dependsOn: p.dependsOn};
    await writeActive(store, next);
    return placed.map(p => p.id);
  } finally {
    await rm(staging, {recursive: true, force: true});
  }
}

/** Remove an installed package unless another installed package depends on it. Projects and user data are not in the store. */
export async function uninstall({store, id}) {
  const active = await readActive(store);
  const entry = active.packages[id];
  if (!entry) throw Error(`${id} is not installed`);
  const dependents = Object.entries(active.packages).filter(([other, p]) => other !== id && p.dependsOn.includes(id)).map(([other]) => other);
  if (dependents.length) throw Error(`${id} is needed by ${dependents.join(', ')}`);
  const next = {...active, packages: {...active.packages}};
  delete next.packages[id];
  await writeActive(store, next);
  await rm(join(store, 'packages', id, entry.packageHash), {recursive: true, force: true});
}

/**
 * Open the active packages of a store as one local origin: every path maps to one package, and the same path in two
 * packages must be the same file (same hash). Returns an object shaped like openPackage's (files, apps, info, manifest).
 */
export async function openStore(store) {
  const active = await readActive(store);
  const ids = Object.keys(active.packages);
  if (!ids.length) throw Error(`nothing is installed in ${store}`);
  const files = new Map(), apps = [], packages = [];
  for (const id of ids.sort()) {
    const {packageHash} = active.packages[id];
    if (!ID.test(id) || !HASH.test(packageHash)) throw Error(`invalid entry ${id} in active.json`);
    const pkg = await openPackage(join(store, 'packages', id, packageHash));
    if (pkg.manifest.packageHash !== packageHash) throw Error(`${id} does not match active.json`);
    for (const dep of active.packages[id].dependsOn ?? []) if (!active.packages[dep]) throw Error(`${id} needs ${dep}, which is not installed`);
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
    packageHash: packages.map(p => `${p.manifest.id ?? p.manifest.app}:${p.manifest.packageHash}`).join(','), fileCount: files.size,
    packages: Object.fromEntries(packages.map(p => [p.manifest.id ?? p.manifest.app, p.manifest.packageHash])),
  }};
}

export {PACKAGE_MANIFEST};
