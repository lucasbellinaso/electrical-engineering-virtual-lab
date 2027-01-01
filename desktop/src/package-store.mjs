// Installed application packages of EEVL Desktop: reading a package manifest, checking that every file on disk is the
// one the manifest names, and resolving a request of the local origin to one of those files. Plain Node (no Electron),
// so the same code is tested by `node --test` (tests/desktop-package-store.test.mjs) and used by the main process.
//
// A package is a folder that mirrors the repository tree (relative paths of the web application keep working) with a
// manifest, `eevl-package.json`, built by desktop/scripts/build-package.mjs from data/offline-manifest.json:
//   {format: 1, app, entry, apps: [{id, entry, files}], commit, version, files: [{path, size, sha256}], packageHash}
// `apps` lists every application installed in the package (D2: a coherent snapshot of several applications); a package
// without it holds only `app` (D1). `files` of an application are the listed paths it needs (they may be shared).
// Only the files listed there are ever served, and each one is served only if its bytes still have the listed hash.
import {createHash} from 'node:crypto';
import {readFile, readdir, realpath, stat} from 'node:fs/promises';
import {extname, isAbsolute, join, relative, resolve, sep} from 'node:path';

export const PACKAGE_MANIFEST = 'eevl-package.json';
export const PACKAGE_FORMAT = 1;

// Types of the files the web application loads. A file outside this table is served as bytes, never as a page or script.
export const MIME = Object.freeze({
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8', '.json': 'application/json; charset=utf-8', '.svg': 'image/svg+xml',
  '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.webp': 'image/webp', '.gif': 'image/gif',
  '.ico': 'image/x-icon', '.wasm': 'application/wasm', '.woff': 'font/woff', '.woff2': 'font/woff2', '.ttf': 'font/ttf',
  '.md': 'text/markdown; charset=utf-8', '.txt': 'text/plain; charset=utf-8', '.evlm': 'text/plain; charset=utf-8',
  '.evlib': 'text/plain; charset=utf-8', '.csv': 'text/csv; charset=utf-8', '.xml': 'application/xml', '.pdf': 'application/pdf',
  '.webmanifest': 'application/manifest+json',
});
export const mimeOf = path => MIME[extname(path).toLowerCase()] || 'application/octet-stream';

export const sha256 = bytes => createHash('sha256').update(bytes).digest('hex');

/** The hash that names a whole package: every listed path, size and hash, in order. */
export function packageHashOf(files) {
  const hash = createHash('sha256');
  for (const f of files) hash.update(`${f.path}\0${f.size}\0${f.sha256}\n`);
  return hash.digest('hex');
}

const SAFE_SEGMENT = /^[^\\/:*?"<>|\0]+$/;
/** A relative path of a package: forward slashes, no empty, '.' or '..' segments, no drive or scheme, no backslash. */
export function isSafeRelativePath(path) {
  if (typeof path !== 'string' || !path || path.length > 1024 || path.startsWith('/') || path.includes('\\')) return false;
  return path.split('/').every(segment => segment && segment !== '.' && segment !== '..' && SAFE_SEGMENT.test(segment));
}

/** Validate the shape of a parsed manifest. Returns a list of problems (empty when valid). */
export function manifestProblems(manifest) {
  const problems = [];
  if (!manifest || typeof manifest !== 'object') return ['manifest is not an object'];
  if (manifest.format !== PACKAGE_FORMAT) problems.push(`unsupported package format ${manifest.format}`);
  if (typeof manifest.app !== 'string' || !/^[a-z0-9-]+$/.test(manifest.app)) problems.push('invalid app id');
  if (!isSafeRelativePath(manifest.entry)) problems.push('invalid entry');
  if (typeof manifest.commit !== 'string' || !/^[0-9a-f]{7,64}$/.test(manifest.commit)) problems.push('invalid commit');
  if (!Array.isArray(manifest.files) || !manifest.files.length) { problems.push('no files'); return problems; }
  const seen = new Set();
  for (const f of manifest.files) {
    if (!f || !isSafeRelativePath(f.path)) { problems.push(`invalid path ${JSON.stringify(f?.path)}`); continue; }
    if (f.path === PACKAGE_MANIFEST) problems.push('the manifest cannot list itself');
    if (seen.has(f.path)) problems.push(`duplicate path ${f.path}`);
    seen.add(f.path);
    if (!Number.isSafeInteger(f.size) || f.size < 0) problems.push(`invalid size for ${f.path}`);
    if (typeof f.sha256 !== 'string' || !/^[0-9a-f]{64}$/.test(f.sha256)) problems.push(`invalid hash for ${f.path}`);
  }
  if (!seen.has(manifest.entry)) problems.push('entry is not in the package');
  if (manifest.apps !== undefined) {
    if (!Array.isArray(manifest.apps) || !manifest.apps.length) problems.push('invalid apps');
    else for (const a of manifest.apps) {
      if (!a || typeof a.id !== 'string' || !/^[a-z0-9-]+$/.test(a.id)) { problems.push('invalid app in apps'); continue; }
      if (!isSafeRelativePath(a.entry) || !seen.has(a.entry)) problems.push(`entry of ${a.id} is not in the package`);
      if (a.files !== undefined && (!Array.isArray(a.files) || a.files.some(f => !seen.has(f)))) problems.push(`files of ${a.id} are not in the package`);
    }
  }
  if (problems.length === 0 && manifest.packageHash !== packageHashOf(manifest.files)) problems.push('package hash does not match the file list');
  return problems;
}

/**
 * Open an installed package: read and validate its manifest, then check every listed file on disk (size, hash, and that
 * the real path stays inside the package, so a symbolic link cannot point elsewhere). With `strict` (installed releases,
 * desktop/src/store.mjs), the folder may hold nothing else: no file the manifest does not list, no link, no other kind of
 * entry. Throws with every problem found.
 */
export async function openPackage(dir, {strict = false} = {}) {
  const root = await realpath(dir);
  const manifest = JSON.parse(await readFile(resolve(root, PACKAGE_MANIFEST), 'utf8'));
  const problems = manifestProblems(manifest);
  if (problems.length) throw Error(`Invalid package ${root}: ${problems.join('; ')}`);
  const files = new Map();
  for (const f of manifest.files) {
    const full = await realpath(resolve(root, ...f.path.split('/'))).catch(() => null);
    if (!full) { problems.push(`missing ${f.path}`); continue; }
    const rel = relative(root, full);
    if (!rel || rel.startsWith('..') || isAbsolute(rel)) { problems.push(`${f.path} points outside the package`); continue; }
    if (rel.split(sep).join('/') !== f.path) { problems.push(`${f.path} is a link to ${rel.split(sep).join('/')}`); continue; }
    const bytes = await readFile(full);
    if (bytes.length !== f.size || sha256(bytes) !== f.sha256) { problems.push(`${f.path} was changed`); continue; }
    files.set(f.path, {...f, full});
  }
  if (strict) problems.push(...await unlisted(root, new Set([PACKAGE_MANIFEST, ...manifest.files.map(f => f.path)])));
  if (problems.length) throw Error(`Damaged package ${root}: ${problems.slice(0, 20).join('; ')}${problems.length > 20 ? ` (+${problems.length - 20})` : ''}`);
  const apps = (manifest.apps ?? [{id: manifest.app, entry: manifest.entry}]).map(a => {
    const list = a.files ?? manifest.files.map(f => f.path);
    return {id: a.id, entry: a.entry, fileCount: list.length, bytes: list.reduce((sum, p) => sum + (files.get(p)?.size ?? 0), 0)};
  });
  return {root, manifest, files, apps, info: {app: manifest.app, entry: manifest.entry, apps: apps.map(a => a.id), commit: manifest.commit, version: manifest.version ?? null, packageHash: manifest.packageHash, fileCount: manifest.files.length}};
}

/** Everything in a folder that is not one of the listed regular files: extra files, links, devices, pipes. */
export async function unlisted(root, listed, prefix = '') {
  const problems = [];
  for (const e of await readdir(prefix ? join(root, ...prefix.split('/')) : root, {withFileTypes: true})) {
    const path = prefix ? `${prefix}/${e.name}` : e.name;
    if (e.isDirectory()) problems.push(...await unlisted(root, listed, path));
    else if (e.isSymbolicLink()) problems.push(`${path} is a link`);
    else if (!e.isFile()) problems.push(`${path} is not a regular file`);
    else if (!listed.has(path)) problems.push(`${path} is not in the signed list`);
  }
  return problems;
}

/**
 * Turn the path of a request of the local origin into a listed file of the package, or a refusal.
 * `pathname` is the URL path as the browser sends it (percent-encoded, starting with '/').
 * Returns {path, file} when served, or {status, reason} when refused.
 */
export function resolveRequest(pkg, pathname) {
  let path;
  try { path = decodeURIComponent(pathname); } catch { return {status: 400, reason: 'bad encoding'}; }
  if (!path.startsWith('/')) return {status: 400, reason: 'relative path'};
  path = path.slice(1);
  if (path === '' || path.endsWith('/')) path += 'index.html';
  if (!isSafeRelativePath(path)) return {status: 403, reason: 'unsafe path'};
  const file = pkg.files.get(path);
  if (!file) return {status: 404, reason: 'not in the package'};
  return {path, file};
}

/** Read a listed file and check it again right before serving it (the served bytes are always the installed ones). */
export async function readVerified(file) {
  const info = await stat(file.full);
  if (info.size !== file.size) throw Error(`${file.path} changed after the package was opened`);
  const bytes = await readFile(file.full);
  if (sha256(bytes) !== file.sha256) throw Error(`${file.path} changed after the package was opened`);
  return bytes;
}
