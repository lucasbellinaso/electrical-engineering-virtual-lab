// EEVL Desktop D1: installed packages (desktop/src/package-store.mjs) and their builder (desktop/scripts/build-package.mjs).
// Plain Node: the Electron runtime itself is checked by desktop/scripts/check-d1.mjs (.github/workflows/desktop.yml).
import test from 'node:test';
import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {mkdtemp, mkdir, readFile, rm, symlink, writeFile} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {fileURLToPath} from 'node:url';
import {PACKAGE_MANIFEST, isSafeRelativePath, manifestProblems, mimeOf, openPackage, packageHashOf, readVerified, resolveRequest, sha256} from '../desktop/src/package-store.mjs';

const repo = fileURLToPath(new URL('../', import.meta.url));
const work = await mkdtemp(join(tmpdir(), 'eevl-desktop-pkg-'));
test.after(() => rm(work, {recursive: true, force: true}));

let count = 0;
async function makePackage(files = {'app/index.html': '<h1>ok</h1>', 'assets/a.js': 'export const a = 1;\n'}, entry = 'app/index.html') {
  const dir = join(work, `p${count++}`);
  const list = [];
  for (const [path, text] of Object.entries(files)) {
    await mkdir(join(dir, path, '..'), {recursive: true});
    await writeFile(join(dir, path), text);
    const bytes = Buffer.from(text);
    list.push({path, size: bytes.length, sha256: sha256(bytes)});
  }
  const manifest = {format: 1, app: 'demo', entry, commit: 'abcdef1234567', files: list, packageHash: packageHashOf(list)};
  await writeFile(join(dir, PACKAGE_MANIFEST), JSON.stringify(manifest));
  return {dir, manifest};
}

test('relative paths of a package: no traversal, absolute path, backslash, drive or empty segment', () => {
  for (const ok of ['index.html', 'assets/js/app.js', 'a b/ç.json']) assert.equal(isSafeRelativePath(ok), true, ok);
  for (const bad of ['', '/etc/passwd', '../x', 'a/../b', 'a/./b', 'a//b', 'a\\b', 'C:/x', 'c:x', 'a/', 'x\0y', 'a/b:c', 42, null])
    assert.equal(isSafeRelativePath(bad), false, String(bad));
});

test('manifest: shape, duplicated or unsafe paths, entry, hashes and package hash', async () => {
  const {manifest} = await makePackage();
  assert.deepEqual(manifestProblems(manifest), []);
  const broken = structuredClone(manifest);
  broken.files.push({...broken.files[0]});
  broken.files.push({path: '../escape', size: 1, sha256: 'x'});
  broken.entry = 'missing.html';
  broken.format = 2;
  const problems = manifestProblems(broken).join('\n');
  for (const expected of ['unsupported package format', 'duplicate path', 'invalid path', 'entry is not in the package']) assert.match(problems, new RegExp(expected));
  const withApps = structuredClone(manifest);
  withApps.apps = [{id: 'demo', entry: 'app/index.html', files: ['app/index.html']}, {id: 'Bad Id', entry: 'x'}, {id: 'other', entry: 'nowhere.html', files: ['missing.js']}];
  const appProblems = manifestProblems(withApps).join('\n');
  for (const expected of ['invalid app in apps', 'entry of other is not in the package', 'files of other are not in the package']) assert.match(appProblems, new RegExp(expected));
  const renamed = structuredClone(manifest);
  renamed.files[1].path = 'assets/b.js';
  assert.match(manifestProblems(renamed).join(), /package hash does not match/);
});

test('opening a package checks every file: changed, missing and linked files refuse the package', async () => {
  const good = await makePackage();
  const pkg = await openPackage(good.dir);
  assert.equal(pkg.info.fileCount, 2);
  assert.equal(pkg.info.packageHash, good.manifest.packageHash);

  const changed = await makePackage();
  await writeFile(join(changed.dir, 'assets/a.js'), 'export const a = 2;\n');
  await assert.rejects(openPackage(changed.dir), /assets\/a\.js was changed/);

  const missing = await makePackage();
  await rm(join(missing.dir, 'assets/a.js'));
  await assert.rejects(openPackage(missing.dir), /missing assets\/a\.js/);

  if (process.platform !== 'win32') {
    const outside = join(work, 'outside.js');
    await writeFile(outside, 'export const a = 1;\n');
    const linked = await makePackage();
    await rm(join(linked.dir, 'assets/a.js'));
    await symlink(outside, join(linked.dir, 'assets/a.js'));
    await assert.rejects(openPackage(linked.dir), /points outside the package/);
  }
});

test('requests of the local origin: only listed files, index.html for folders, refusals with a status', async () => {
  const {dir} = await makePackage({'index.html': 'home', 'app/index.html': 'app', 'app/data.json': '{}'}, 'app/index.html');
  const pkg = await openPackage(dir);
  assert.equal(resolveRequest(pkg, '/').path, 'index.html');
  assert.equal(resolveRequest(pkg, '/app/').path, 'app/index.html');
  assert.equal(resolveRequest(pkg, '/app/data.json').path, 'app/data.json');
  assert.equal(resolveRequest(pkg, '/app/%64ata.json').path, 'app/data.json');
  assert.equal(resolveRequest(pkg, `/${PACKAGE_MANIFEST}`).status, 404);
  assert.equal(resolveRequest(pkg, '/app/other.json').status, 404);
  for (const path of ['/%2e%2e/etc/passwd', '/app/..%2f..%2fx', '/app/%5c..%5cx', '/a//b', '/%E0%A4%A']) assert.ok([400, 403].includes(resolveRequest(pkg, path).status), path);
  assert.equal(mimeOf('x.wasm'), 'application/wasm');
  assert.equal(mimeOf('x.mjs'), 'text/javascript; charset=utf-8');
  assert.equal(mimeOf('x.unknown'), 'application/octet-stream');
});

test('a file changed after opening is never served', async () => {
  const {dir} = await makePackage();
  const pkg = await openPackage(dir);
  const {file} = resolveRequest(pkg, '/assets/a.js');
  assert.equal((await readVerified(file)).toString(), 'export const a = 1;\n');
  await writeFile(join(dir, 'assets/a.js'), 'export const a = 9;\n');
  await assert.rejects(readVerified(file), /changed after the package was opened/);
});

test('the builder copies what the offline inventory lists, with commit and hashes (no second list kept by hand)', async () => {
  // A small repository of its own: the real FastSim package is built and run by .github/workflows/desktop.yml.
  const source = join(work, 'repo');
  const files = {'index.html': 'home', 'apps/demo/index.html': '<h1>demo</h1>', 'apps/demo/worker.js': 'postMessage(1)', 'assets/x.wasm': 'wasm', 'unlisted.txt': 'no'};
  for (const [path, text] of Object.entries(files)) { await mkdir(join(source, path, '..'), {recursive: true}); await writeFile(join(source, path), text); }
  const listed = ['apps/demo/worker.js', 'index.html', 'apps/demo/index.html', 'assets/x.wasm'];
  await mkdir(join(source, 'data'), {recursive: true});
  await writeFile(join(source, 'data/offline-manifest.json'), JSON.stringify({version: 1, simulators: {demo: {path: 'apps/demo/index.html', files: listed}, other: {path: 'apps/other/index.html', files: ['index.html', 'apps/other/index.html']}}, integrations: {}}));
  // The catalogue's thumbnails go with the portal (the Launcher), also for applications that are only online.
  await writeFile(join(source, 'data/simulators.json'), JSON.stringify([{id: 'demo', thumbnail: 'assets/demo.webp'}, {id: 'web-only', thumbnail: 'assets/web.webp'}, {id: 'bad', thumbnail: '../x.webp'}]));
  for (const [path, text] of [['apps/other/index.html', 'other'], ['assets/demo.webp', 'img'], ['assets/web.webp', 'img']]) { await mkdir(join(source, path, '..'), {recursive: true}); await writeFile(join(source, path), text); }
  const git = (...a) => execFileSync('git', ['-c', 'user.email=t@example.invalid', '-c', 'user.name=t', '-c', 'commit.gpgsign=false', ...a], {cwd: source, stdio: 'ignore'});
  git('init', '-q'); git('add', '.'); git('commit', '-qm', 'x');
  const out = join(work, 'built');
  execFileSync(process.execPath, [join(repo, 'desktop/scripts/build-package.mjs'), 'demo', '--root', source, '--out', out], {stdio: 'ignore'});
  const pkg = await openPackage(out);
  assert.deepEqual(pkg.manifest.files.map(f => f.path), [...listed, 'assets/demo.webp', 'assets/web.webp'].sort());
  assert.deepEqual(pkg.apps.map(a => a.id), ['demo']);
  assert.equal(pkg.manifest.entry, 'apps/demo/index.html');
  assert.match(pkg.manifest.commit, /^[0-9a-f]{40}$/);
  assert.equal(pkg.manifest.worktreeClean, true);
  assert.equal(resolveRequest(pkg, '/unlisted.txt').status, 404);
  // A local change to a listed file is recorded: the commit alone no longer names the package.
  await writeFile(join(source, 'index.html'), 'changed');
  execFileSync(process.execPath, [join(repo, 'desktop/scripts/build-package.mjs'), 'demo', '--root', source, '--out', out], {stdio: 'ignore'});
  assert.equal((await openPackage(out)).manifest.worktreeClean, false);
  // Several applications in one coherent snapshot: shared files once, each application with its own entry and size.
  const both = join(work, 'both');
  execFileSync(process.execPath, [join(repo, 'desktop/scripts/build-package.mjs'), 'demo', 'other', '--root', source, '--out', both], {stdio: 'ignore'});
  const two = await openPackage(both);
  assert.deepEqual(two.apps.map(a => [a.id, a.entry, a.fileCount]), [['demo', 'apps/demo/index.html', 4], ['other', 'apps/other/index.html', 2]]);
  assert.equal(two.manifest.files.filter(f => f.path === 'index.html').length, 1);
  assert.equal(two.apps[1].bytes, 'changed'.length + 'other'.length);
  assert.throws(() => execFileSync(process.execPath, [join(repo, 'desktop/scripts/build-package.mjs'), 'missing', '--root', source, '--out', join(work, 'none')], {stdio: 'ignore'}));
});

test('the builders only empty a dedicated folder: never the repository, an ancestor, a source folder or other content', async () => {
  const {prepareOutput} = await import('../desktop/scripts/lib/output.mjs');
  // A repository of its own in a temporary folder: nothing real is ever at stake.
  const root = join(work, 'guard', 'repo');
  for (const dir of ['assets', 'artifacts/desktop/old']) await mkdir(join(root, dir), {recursive: true});
  await writeFile(join(root, 'assets', 'keep.js'), 'x');
  await writeFile(join(root, 'artifacts/desktop/old', PACKAGE_MANIFEST), '{}');
  const marker = PACKAGE_MANIFEST;
  await assert.rejects(prepareOutput(root, {repo: root, marker}), /is the repository or holds it/);
  await assert.rejects(prepareOutput(join(root, '..'), {repo: root, marker}), /is the repository or holds it/);
  await assert.rejects(prepareOutput(join(root, 'assets'), {repo: root, marker}), /only artifacts\//);
  const busy = join(work, 'guard', 'busy');
  await mkdir(busy, {recursive: true});
  await writeFile(join(busy, 'notes.txt'), 'mine');
  await assert.rejects(prepareOutput(busy, {repo: root, marker}), /other content/);
  assert.equal(await readFile(join(busy, 'notes.txt'), 'utf8'), 'mine', 'nothing removed');
  assert.equal(await readFile(join(root, 'assets', 'keep.js'), 'utf8'), 'x', 'nothing removed');
  // Accepted: a previous output of the builder, a new folder.
  await prepareOutput(join(root, 'artifacts/desktop/old'), {repo: root, marker});
  await prepareOutput(join(work, 'guard', 'new'), {repo: root, marker});
});
