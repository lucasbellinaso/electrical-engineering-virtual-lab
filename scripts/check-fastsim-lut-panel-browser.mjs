// Development check (not part of npm test): the 2-D table panel of the `lut` block in a real Chromium (experiments/fast-sim/lut-panel.js).
// Import (valid, invalid, oversize, TSV with empty corner), export and the limited preview, against the real page modules.
// Usage: node scripts/check-fastsim-lut-panel-browser.mjs
import {createServer} from 'node:http';
import {readFile, writeFile, mkdtemp, rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join, extname, normalize} from 'node:path';
import {createRequire} from 'node:module';
const root = new URL('..', import.meta.url).pathname, {chromium} = createRequire(import.meta.url)('playwright');
const TYPES = {'.js': 'text/javascript', '.mjs': 'text/javascript', '.html': 'text/html', '.json': 'application/json', '.css': 'text/css'};
const server = createServer(async (req, res) => {
  try { const path = normalize(join(root, decodeURIComponent(new URL(req.url, 'http://x').pathname))); if (!path.startsWith(root)) throw 0; const body = await readFile(path); res.writeHead(200, {'content-type': TYPES[extname(path)] ?? 'application/octet-stream'}); res.end(body); } catch { res.writeHead(404); res.end(); }
}).listen(0);
const port = server.address().port, tmp = await mkdtemp(join(tmpdir(), 'lut-panel-'));
let failed = 0;
const check = (name, ok, extra = '') => { if (!ok) failed++; console.log(`${ok ? 'ok' : 'FAIL'} - ${name}${ok ? '' : ' ' + extra}`); };
const file = async (name, text) => { const p = join(tmp, name); await writeFile(p, text); return p; };
const browser = await chromium.launch(), page = await browser.newPage(), errors = [];
page.on('pageerror', (e) => errors.push(String(e)));
await page.goto(`http://localhost:${port}/tests/browser/lut-panel.html`);
await page.evaluate(async () => {
  const {buildLutPanel} = await import('/experiments/fast-sim/lut-panel.js');
  const h = (tag, a = {}, ...c) => { const e = document.createElement(tag); for (const [k, v] of Object.entries(a)) { if (k === 'text') e.textContent = v; else e.setAttribute(k, v); } e.append(...c); return e; };
  const vals = {dimension: '2', domain: 'discrete', xtab: '[0 1]', ytab: '[0 1]', ztab: '[1 2; 3 4]'}, subs = [], writes = [];
  window.__vals = vals; window.__writes = writes;
  const box = buildLutPanel({type: 'lut', id: 'L1'}, {h, t: (k, p) => k + (p ? JSON.stringify(p) : ''), get: (k) => vals[k], set: (k, v) => { writes.push(k); vals[k] = v; subs.forEach((f) => f()); }, subscribe: (f) => subs.push(f)});
  document.body.append(box); window.__box = box; window.__set = (k, v) => { vals[k] = v; subs.forEach((f) => f()); };   // the field was edited by hand
});
const state = () => page.evaluate(() => ({vals: {...window.__vals}, writes: window.__writes.length, status: window.__box.querySelectorAll('p')[0].textContent, note: window.__box.querySelectorAll('p')[1].textContent, svg: !window.__box.querySelector('svg').hidden}));
const input = page.locator('input[type=file]');
let s = await state();
check('preview shown for a literal table also in the discrete domain', s.svg && s.note.startsWith('lut.previewNote'), JSON.stringify(s));
await input.setInputFiles(await file('bad.csv', 'c,0,0\n0,1,2\n1,3,4\n'));
await page.waitForTimeout(200); let t = await state();
check('invalid CSV is refused and leaves the table unchanged', t.writes === 0 && t.vals.xtab === '[0 1]' && t.status.startsWith('lut.error'), JSON.stringify(t));
await input.setInputFiles(await file('big.csv', 'x'.repeat(8e6 + 10)));
await page.waitForTimeout(200); t = await state();
check('oversize file is refused before reading', t.writes === 0 && t.status.includes('tooLarge'), JSON.stringify(t));
await input.setInputFiles(await file('ok.tsv', '\t0\t0,5\t1\n0\t1\t2\t3\n1\t4\t5,5\t6\n'));
await page.waitForTimeout(200); t = await state();
check('TSV with empty corner and decimal comma fills xtab, ytab, ztab', t.vals.xtab === '[0 0.5 1]' && t.vals.ytab === '[0 1]' && t.vals.ztab === '[1 2 3; 4 5.5 6]' && t.writes === 3 && t.status.startsWith('lut.imported'), JSON.stringify(t));
check('preview follows the imported table', t.svg && t.note.includes('"nx":3'), JSON.stringify(t));
await page.evaluate(() => window.__set('xtab', '[1 0]'));
const [download] = await Promise.all([page.waitForEvent('download', {timeout: 3000}).catch(() => null), page.evaluate(() => window.__box.querySelector('[data-act=lut-export]').click())]);
check('export is disabled for a table that the import would refuse (no file written)', download === null);
await page.evaluate(() => window.__set('xtab', '[0 0.5 1]'));
check('no page errors', errors.length === 0, errors.join('; '));
await browser.close(); server.close(); await rm(tmp, {recursive: true, force: true});
process.exit(failed ? 1 : 0);
