import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp, mkdir, readFile, writeFile, rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {computeVersion, stampVersion, precachePaths, manifestPaths} from '../scripts/update-sw-version.mjs';

const worker = v => `/* header */\nconst VERSION='${v}';\nconst root=new URL('./',self.location.href);\nconst urls=[\n './','about.html','assets/app.js',\n 'assets/logo.png'\n].map(p=>new URL(p,root).href);\n`;
async function fixture() {
  const root = await mkdtemp(join(tmpdir(), 'eevl-sw-'));
  await mkdir(join(root, 'assets')); await mkdir(join(root, 'data')); await mkdir(join(root, 'labs'));
  await writeFile(join(root, 'service-worker.js'), worker('old'));
  await writeFile(join(root, 'index.html'), '<html>\n</html>\n'); await writeFile(join(root, 'about.html'), 'about');
  await writeFile(join(root, 'assets/app.js'), 'export {}\n'); await writeFile(join(root, 'assets/logo.png'), Buffer.from([137, 80, 78, 71, 13, 10]));
  await writeFile(join(root, 'labs/sim.js'), 'sim'); await writeFile(join(root, 'labs/extra.js'), 'extra');
  await writeFile(join(root, 'data/offline-manifest.json'), JSON.stringify({simulators: {a: {files: ['labs/sim.js']}}, integrations: {b: {files: ['labs/extra.js']}}}));
  return root;
}

test('reads the precache list and every file of the offline manifest', async () => {
  assert.deepEqual(precachePaths(worker('x')), ['index.html', 'about.html', 'assets/app.js', 'assets/logo.png']);
  assert.deepEqual(manifestPaths({simulators: {a: {files: ['x']}}, integrations: {b: {files: ['y']}}}), ['x', 'y']);
  assert.deepEqual(manifestPaths({}), []);
});

test('VERSION is stable for identical content and changes with any cached resource', async () => {
  const root = await fixture();
  try {
    const v0 = await computeVersion(root);
    assert.match(v0, /^eevl-[0-9a-f]{12}$/); assert.equal(await computeVersion(root), v0);
    for (const [path, data] of [['assets/app.js', 'export const x=1;\n'], ['labs/sim.js', 'sim2'], ['labs/extra.js', 'extra2'], ['index.html', '<html>new</html>'], ['assets/logo.png', Buffer.from([1, 2, 3])]]) {
      const before = await readFile(join(root, path));
      await writeFile(join(root, path), data); assert.notEqual(await computeVersion(root), v0, path);
      await writeFile(join(root, path), before); assert.equal(await computeVersion(root), v0, path + ' restored');
    }
    // the worker's own code counts, its VERSION line does not
    const w = await readFile(join(root, 'service-worker.js'), 'utf8');
    await writeFile(join(root, 'service-worker.js'), w.replace("'old'", "'something-else'")); assert.equal(await computeVersion(root), v0);
    await writeFile(join(root, 'service-worker.js'), w.replace('/* header */', '/* changed */')); assert.notEqual(await computeVersion(root), v0);
  } finally { await rm(root, {recursive: true, force: true}); }
});

test('Windows line endings in text files do not change VERSION; binary bytes do', async () => {
  const root = await fixture();
  try {
    const v0 = await computeVersion(root);
    await writeFile(join(root, 'index.html'), '<html>\r\n</html>\r\n'); await writeFile(join(root, 'assets/app.js'), 'export {}\r\n');
    assert.equal(await computeVersion(root), v0);
    await writeFile(join(root, 'assets/logo.png'), Buffer.from([137, 80, 78, 71, 10, 10])); assert.notEqual(await computeVersion(root), v0);
  } finally { await rm(root, {recursive: true, force: true}); }
});

test('stampVersion writes the line once, --check reports staleness without writing, missing files fail loudly', async () => {
  const root = await fixture();
  try {
    const stale = await stampVersion(root, {check: true});
    assert.equal(stale.changed, true); assert.match(await readFile(join(root, 'service-worker.js'), 'utf8'), /VERSION='old'/);
    const done = await stampVersion(root); assert.equal(done.changed, true);
    const text = await readFile(join(root, 'service-worker.js'), 'utf8');
    assert.ok(text.includes(`const VERSION='${done.version}';`)); assert.equal((text.match(/const VERSION=/g) || []).length, 1);
    assert.equal((await stampVersion(root)).changed, false); assert.equal((await stampVersion(root, {check: true})).changed, false);
    await rm(join(root, 'labs/sim.js')); await assert.rejects(computeVersion(root), /cached resource not found: labs\/sim\.js/);
  } finally { await rm(root, {recursive: true, force: true}); }
});

test('the real service worker carries a stamped VERSION and its documented workflow exists', async () => {
  const code = await readFile(new URL('../service-worker.js', import.meta.url), 'utf8');
  assert.match(code, /const VERSION='eevl-[0-9a-f]{12}';/);
  const wf = await readFile(new URL('../.github/workflows/stamp-service-worker.yml', import.meta.url), 'utf8');
  assert.match(wf, /branches: \[main\]/); assert.match(wf, /contents: write/); assert.match(wf, /update-sw-version\.mjs/);
});
