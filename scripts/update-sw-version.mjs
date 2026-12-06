// Stamps `const VERSION='eevl-<hash>'` in service-worker.js from the content of every resource the worker can cache.
// Usage: node scripts/update-sw-version.mjs [--check]   (--check exits 1 when the stamped VERSION is out of date)
// Hash scope: service-worker.js (VERSION line ignored), its precache list (`urls`), data/offline-manifest.json and every file it lists.
// Not committed by hand: .github/workflows/stamp-service-worker.yml runs this on every push to main.
import {createHash} from 'node:crypto';
import {readFile, writeFile} from 'node:fs/promises';
import {resolve} from 'node:path';
import {fileURLToPath} from 'node:url';

const VERSION_LINE = /const VERSION='[^']*'/;
const sha = bytes => createHash('sha256').update(bytes).digest('hex');
// Text files are hashed with LF endings so a Windows checkout (CRLF) stamps the same VERSION as CI; binaries are hashed as they are.
const TEXT = /\.(?:m?js|json|html|css|svg|md|txt|csv|webmanifest)$/i;
const content = (path, bytes) => (TEXT.test(path) ? Buffer.from(bytes.toString('utf8').replace(/\r\n/g, '\n')) : bytes);

/** Paths in the worker's precache list (`const urls=[...].map(...)`), scope-relative; './' is the portal page. */
export function precachePaths(workerSource) {
  const m = /const urls=\[([\s\S]*?)\]\.map/.exec(workerSource);
  if (!m) throw new Error('service-worker.js: precache list `urls` not found');
  return [...m[1].matchAll(/'([^']+)'/g)].map(x => (x[1] === './' ? 'index.html' : x[1]));
}

/** Every file the offline manifest declares (simulators and integrations). */
export function manifestPaths(manifest) {
  const paths = [];
  for (const group of [manifest.simulators, manifest.integrations]) for (const entry of Object.values(group ?? {})) paths.push(...(entry.files ?? []));
  return paths;
}

/** Version string for the tree at `root`: stable for identical content, different when any cached resource changes. */
export async function computeVersion(root) {
  const worker = await readFile(resolve(root, 'service-worker.js'), 'utf8');
  const manifestBytes = await readFile(resolve(root, 'data/offline-manifest.json'));
  const paths = new Set(['data/offline-manifest.json', ...precachePaths(worker), ...manifestPaths(JSON.parse(manifestBytes.toString('utf8')))]);
  const lines = [`service-worker.js\0${sha(worker.replace(/\r\n/g, '\n').replace(VERSION_LINE, "const VERSION=''"))}`];
  for (const path of [...paths].sort()) {
    let bytes;
    try { bytes = await readFile(resolve(root, path)); } catch { throw new Error(`cached resource not found: ${path}`); }
    lines.push(`${path}\0${sha(content(path, bytes))}`);
  }
  return 'eevl-' + sha(lines.join('\n')).slice(0, 12);
}

export async function stampVersion(root, {check = false} = {}) {
  const file = resolve(root, 'service-worker.js');
  const source = await readFile(file, 'utf8');
  if (!VERSION_LINE.test(source)) throw new Error('service-worker.js: VERSION line not found');
  const wanted = await computeVersion(root);
  const current = /const VERSION='([^']*)'/.exec(source)[1];
  if (current === wanted) return {changed: false, version: wanted};
  if (!check) await writeFile(file, source.replace(VERSION_LINE, `const VERSION='${wanted}'`));
  return {changed: true, version: wanted, previous: current};
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const root = resolve(fileURLToPath(import.meta.url), '../..'), check = process.argv.includes('--check');
  const r = await stampVersion(root, {check});
  if (!r.changed) console.log(`Service worker VERSION is current: ${r.version}`);
  else if (check) { console.error(`Service worker VERSION is stale: ${r.previous} -> ${r.version}. Run: node scripts/update-sw-version.mjs`); process.exit(1); }
  else console.log(`Service worker VERSION updated: ${r.previous} -> ${r.version}`);
}
