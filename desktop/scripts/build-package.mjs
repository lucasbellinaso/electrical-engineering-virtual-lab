// Build the local installation of EEVL Desktop from the repository: one coherent snapshot (one commit) holding the
// applications asked for, the portal that the Launcher reuses and the thumbnails of the catalogue.
// The file lists are not kept by hand: each application is its entry in data/offline-manifest.json, the same inventory
// the PWA downloads (scripts/build-offline-manifest.mjs); the portal is the common part of that inventory; the thumbnails
// are those data/simulators.json names. Files are copied with their relative paths and listed with size and SHA-256 in
// eevl-package.json, together with the commit.
// Usage: node desktop/scripts/build-package.mjs <id> [<id> ...] [--out <folder>] [--root <repository>]
//        (default folder: artifacts/desktop/packages/local)
import {execFileSync} from 'node:child_process';
import {copyFile, mkdir, readFile, stat, writeFile} from 'node:fs/promises';
import {dirname, resolve} from 'node:path';
import {fileURLToPath} from 'node:url';
import {PACKAGE_FORMAT, PACKAGE_MANIFEST, isSafeRelativePath, packageHashOf, sha256} from '../src/package-store.mjs';
import {prepareOutput} from './lib/output.mjs';

const desktop = resolve(fileURLToPath(new URL('../', import.meta.url)));
const args = process.argv.slice(2);
const option = name => { const i = args.indexOf(name); return i >= 0 ? args[i + 1] : null; };
const ids = args.filter((a, i) => !a.startsWith('--') && !['--out', '--root'].includes(args[i - 1]));
const repo = resolve(option('--root') ?? resolve(desktop, '..'));
if (!ids.length || ids.some(id => !/^[a-z0-9-]+$/.test(id))) { console.error('usage: build-package.mjs <id> [<id> ...] [--out <folder>] [--root <repository>]'); process.exit(2); }
const out = resolve(option('--out') ?? resolve(repo, 'artifacts/desktop/packages/local'));

const inventory = JSON.parse(await readFile(resolve(repo, 'data/offline-manifest.json'), 'utf8'));
const apps = [];
for (const id of ids) {
  const entry = inventory.simulators?.[id] ?? inventory.integrations?.[id];
  if (!entry) { console.error(`${id} is not in data/offline-manifest.json`); process.exit(1); }
  apps.push({id, entry: entry.path, files: [...entry.files].sort()});
}
const selected = new Set(apps.flatMap(a => a.files));
// The Launcher is the portal of the site (index.html and its modules, already in every inventory) with the catalogue's
// thumbnails, so the catalogue can be browsed without a network even for applications that are only online.
const catalogue = JSON.parse(await readFile(resolve(repo, 'data/simulators.json'), 'utf8').catch(() => '[]'));
for (const s of catalogue) {
  if (typeof s.thumbnail !== 'string' || !isSafeRelativePath(s.thumbnail)) continue;
  if (await stat(resolve(repo, s.thumbnail)).then(i => i.isFile(), () => false)) selected.add(s.thumbnail);
}
const git = (...a) => { try { return execFileSync('git', a, {cwd: repo, encoding: 'utf8'}).trim(); } catch { return null; } };
const commit = git('rev-parse', 'HEAD');
if (!commit) { console.error('the package must be built from a git checkout (its commit identifies the version)'); process.exit(1); }
// Local changes to the listed files make the commit alone an incomplete name for the package: record it (the hashes still are exact).
const dirty = git('status', '--porcelain', '--', ...selected);
const version = JSON.parse(await readFile(resolve(desktop, 'package.json'), 'utf8')).version;

await prepareOutput(out, {repo, marker: PACKAGE_MANIFEST});
const files = [];
for (const path of [...selected].sort()) {
  if (!isSafeRelativePath(path)) throw Error(`unsafe path in the inventory: ${path}`);
  const source = resolve(repo, path), target = resolve(out, path);
  const bytes = await readFile(source);
  await mkdir(dirname(target), {recursive: true});
  await copyFile(source, target);
  files.push({path, size: bytes.length, sha256: sha256(bytes)});
}
const manifest = {
  format: PACKAGE_FORMAT, app: apps[0].id, entry: apps[0].entry, apps, commit, worktreeClean: !dirty, version,
  source: 'data/offline-manifest.json', files, packageHash: packageHashOf(files),
};
await writeFile(resolve(out, PACKAGE_MANIFEST), JSON.stringify(manifest, null, 1) + '\n');
const bytes = files.reduce((sum, f) => sum + f.size, 0);
console.log(`Package ${ids.join(', ')}: ${files.length} files, ${(bytes / 1048576).toFixed(1)} MiB, commit ${commit.slice(0, 12)}${dirty ? ' (with local changes)' : ''}, hash ${manifest.packageHash.slice(0, 12)}`);
console.log(`  ${out}`);
