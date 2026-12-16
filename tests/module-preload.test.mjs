import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {resolve} from 'node:path';
import {PAGES, ROOT, preloadUrls, applyBlock} from '../scripts/build-module-preload.mjs';
import {importsOf, importUrlConflicts} from '../scripts/lib/module-graph.mjs';

test('importsOf: finds static, re-exported and dynamic imports and ignores comments', () => {
  const r = importsOf(`import a from './a.js?v=1';\nimport {b,\n c} from "../b.js";\nexport * from './c.js';\nimport './d.js';\n// import x from './no.js';\n/* import y from './no2.js' */\nconst z = await import('./e.js');`);
  assert.deepEqual(r.static, ['./a.js?v=1', '../b.js', './c.js', './d.js']);
  assert.deepEqual(r.dynamic, ['./e.js']);
});

test('every browser module is imported under a single URL across assets/ and experiments/ (a different ?v= is a second download and a second instance)', async () => {
  assert.deepEqual(await importUrlConflicts(ROOT), []);
});

for (const page of PAGES) {
  test(`${page.html}: each module is imported under a single URL (the browser downloads and runs a different URL twice)`, async () => {
    const {duplicates} = await preloadUrls(page);
    assert.deepEqual(duplicates, [], 'unify the ?v= of these imports: ' + JSON.stringify(duplicates));
  });
  test(`${page.html}: the modulepreload block lists every start-up module (run npm run preload:build)`, async () => {
    const {urls} = await preloadUrls(page);
    const html = await readFile(resolve(ROOT, page.html), 'utf8');
    assert.equal(applyBlock(html, urls), html);
    assert.ok(urls.length > 100);
  });
}

test('KaTeX is loaded on the first equation, not with the page (it is ~600 KB and every caller is asynchronous)', async () => {
  const src = await readFile(resolve(ROOT, 'assets/js/graphics/latex-svg.js'), 'utf8');
  assert.deepEqual(importsOf(src).static.filter((s) => /katex/.test(s)), []);
  assert.ok(importsOf(src).dynamic.some((s) => /vendor\/katex\/katex\.mjs$/.test(s)));
  for (const page of PAGES) assert.ok(!(await preloadUrls(page)).urls.some((u) => /katex/.test(u)), page.html);
});
