import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile, readdir } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { dirname, resolve, relative } from 'node:path';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const vendor = resolve(root, 'assets/vendor/tscircuit/schematic-symbols');
const manifest = await readFile(resolve(vendor, 'UPSTREAM.md'), 'utf8');
const entries = [...manifest.matchAll(/^- ([^\s:]+): ([0-9a-f]{40})\s*$/gm)]
  .map(m => ({ rel: m[1], sha: m[2] }));

const gitBlobSha = bytes => createHash('sha1')
  .update(Buffer.concat([Buffer.from(`blob ${bytes.length}\0`), bytes]))
  .digest('hex');

async function listVendorFiles(dir) {
  const out = [];
  for (const entry of await readdir(dir, { withFileTypes: true })) {
    const p = resolve(dir, entry.name);
    if (entry.isDirectory()) out.push(...await listVendorFiles(p));
    else out.push(relative(vendor, p).split('\\').join('/'));
  }
  return out;
}

test('UPSTREAM.md lists the expected vendored assets', () => {
  const svg = entries.filter(e => e.rel.endsWith('.svg'));
  const json = entries.filter(e => e.rel.startsWith('generated/') && e.rel.endsWith('.json'));
  assert.equal(entries.length, 49);
  assert.equal(svg.length, 24);
  assert.equal(json.length, 24);
  assert.equal(entries.filter(e => e.rel === 'LICENSE').length, 1);
});

test('every listed file exists and matches its upstream git blob sha1', async () => {
  for (const { rel, sha } of entries) {
    const bytes = await readFile(resolve(vendor, rel));
    assert.equal(gitBlobSha(bytes), sha, `blob mismatch: ${rel}`);
  }
});

test('no unlisted files are present in the vendor folder', async () => {
  const listed = new Set(entries.map(e => e.rel));
  const present = (await listVendorFiles(vendor)).filter(f => f !== 'UPSTREAM.md');
  for (const f of present) assert.ok(listed.has(f), `unlisted vendor file: ${f}`);
});

test('vendored SVGs contain no script, href, foreignObject or on* attributes', async () => {
  for (const { rel } of entries.filter(e => e.rel.endsWith('.svg'))) {
    const text = await readFile(resolve(vendor, rel), 'utf8');
    assert.doesNotMatch(text, /<script/i, `script in ${rel}`);
    assert.doesNotMatch(text, /href/i, `href in ${rel}`);
    assert.doesNotMatch(text, /<foreignObject/i, `foreignObject in ${rel}`);
    assert.doesNotMatch(text, /\son[a-z-]+\s*=/i, `event attribute in ${rel}`);
  }
});

test('vendored JSON pin files parse and carry refblocks pin positions', async () => {
  for (const { rel } of entries.filter(e => e.rel.endsWith('.json'))) {
    const data = JSON.parse(await readFile(resolve(vendor, rel), 'utf8'));
    const refs = data.refblocks;
    assert.ok(refs && typeof refs === 'object' && !Array.isArray(refs), `refblocks in ${rel}`);
    const pins = Object.values(refs);
    assert.ok(pins.length > 0, `no pins in ${rel}`);
    for (const p of pins) {
      assert.ok(Number.isFinite(p.x) && Number.isFinite(p.y), `pin coordinates in ${rel}`);
    }
  }
});
