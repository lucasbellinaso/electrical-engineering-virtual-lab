// Development check (not part of npm test): the state diagram panel of the `fsm` block in a real Chromium (experiments/fast-sim/fsm-panel.js).
// Draws the reference sequencer, follows an edit of the tables, explains an invalid table and (with a path argument) saves a screenshot.
// Usage: node scripts/check-fastsim-fsm-panel-browser.mjs [screenshot.png [second.png]]
import {createServer} from 'node:http';
import {readFile} from 'node:fs/promises';
import {join, extname, normalize} from 'node:path';
import {createRequire} from 'node:module';
const root = new URL('..', import.meta.url).pathname, {chromium} = createRequire(import.meta.url)('playwright');
const TYPES = {'.js': 'text/javascript', '.mjs': 'text/javascript', '.html': 'text/html', '.json': 'application/json', '.css': 'text/css'};
const server = createServer(async (req, res) => {
  try { const path = normalize(join(root, decodeURIComponent(new URL(req.url, 'http://x').pathname))); if (!path.startsWith(root)) throw 0; const body = await readFile(path); res.writeHead(200, {'content-type': TYPES[extname(path)] ?? 'application/octet-stream'}); res.end(body); } catch { res.writeHead(404); res.end(); }
}).listen(0);
const port = server.address().port, shot = process.argv[2];
let failed = 0;
const check = (name, ok, extra = '') => { if (!ok) failed++; console.log(`${ok ? 'ok' : 'FAIL'} - ${name}${ok ? '' : ' ' + extra}`); };
const browser = await chromium.launch(), page = await browser.newPage({viewport: {width: 760, height: 640}, deviceScaleFactor: 2}), errors = [];
page.on('pageerror', (e) => errors.push(String(e)));
await page.goto(`http://localhost:${port}/tests/browser/fsm-panel.html`);
await page.evaluate(async () => {
  const {buildFsmPanel} = await import('/experiments/fast-sim/fsm-panel.js');
  const h = (tag, a = {}, ...c) => { const e = document.createElement(tag); for (const [k, v] of Object.entries(a)) { if (k === 'text') e.textContent = v; else e.setAttribute(k, v); } e.append(...c); return e; };
  const vals = {nin: 3, nout: 2, stateNames: 'precharge, energize, run, fault', stateInit: 'precharge',
    stateTrans: 'precharge>energize: c1 after 0.2; energize>run: c2; run>fault: c3; energize>fault: c3; fault>precharge: !c3 after 0.3; run>run: c1 & !c2; energize>fault: c1', stateOut: '1,0; 1,1; 0,1; 0,0'}, subs = [];
  const box = buildFsmPanel({type: 'fsm', id: 'S1'}, {h, t: (k, p) => ({'fsm.diagramTitle': 'State diagram', 'fsm.diagramNote': `${p?.n} states, ${p?.m} transitions.`, 'fsm.diagramInvalid': `Invalid table: ${p?.reason}`, 'fsm.diagramLabel': 'State diagram'}[k] ?? k), get: (k) => vals[k], subscribe: (f) => subs.push(f)});
  box.style.maxWidth = '700px'; document.body.append(box); window.__box = box; window.__set = (k, v) => { vals[k] = v; subs.forEach((f) => f()); };
});
const info = () => page.evaluate(() => ({states: window.__box.querySelectorAll('[data-state]').length, arrows: window.__box.querySelectorAll('[data-from]').length, initial: window.__box.querySelectorAll('[data-initial]').length,
  note: window.__box.querySelector('p').textContent, alert: window.__box.querySelector('p').getAttribute('role'), hidden: window.__box.querySelector('svg').hidden, box: (({width, height}) => ({width, height}))(window.__box.querySelector('svg').getBoundingClientRect())}));
let s = await info();
check('draws four states, seven arrows and one entry arrow', s.states === 4 && s.arrows === 7 && s.initial === 1 && s.note === '4 states, 7 transitions.' && !s.hidden, JSON.stringify(s));
check('the drawing has a visible size', s.box.width > 200 && s.box.height > 150, JSON.stringify(s.box));
if (shot) await page.screenshot({path: shot, clip: await page.evaluate(() => { const r = window.__box.getBoundingClientRect(); return {x: r.x - 8, y: r.y - 8, width: r.width + 16, height: r.height + 16}; })});
await page.evaluate(() => window.__set('stateTrans', 'precharge>energize: c1 after 0.2; energize>run: c2; run>precharge: !c3'));
s = await info();
check('follows an edit of the tables', s.arrows === 3 && s.note === '4 states, 3 transitions.', JSON.stringify(s));
await page.evaluate(() => window.__set('stateTrans', 'precharge>nowhere: c1'));
s = await info();
check('an invalid table says why and draws nothing', s.hidden && s.alert === 'alert' && /Invalid table: .*não é um estado/.test(s.note), JSON.stringify(s));
await page.evaluate(() => window.__set('stateTrans', 'precharge>energize: c1'));
s = await info();
check('recovers when the table is valid again', !s.hidden && s.alert === null && s.arrows === 1, JSON.stringify(s));
await page.evaluate(() => { window.__set('nin', 1); window.__set('nout', 8); window.__set('stateNames', 'A, Estado_longo_B'); window.__set('stateInit', 'A'); window.__set('stateTrans', 'A>A: c1; A>Estado_longo_B: !c1; Estado_longo_B>A: c1'); window.__set('stateOut', '123456,234567,345678,456789,567890,678901,789012,890123; 0,0,0,0,0,0,0,0'); });
const fit = await page.evaluate(() => {
  const svg = window.__box.querySelector('svg'), vb = svg.viewBox.baseVal, bad = [];
  for (const g of svg.querySelectorAll('[data-state]')) {
    const e = g.querySelector('ellipse').getBBox();
    for (const tx of g.querySelectorAll('text')) {
      const b = tx.getBBox(), cx = b.x + b.width / 2, cy = b.y + b.height / 2, corner = [[b.x, b.y], [b.x + b.width, b.y], [b.x, b.y + b.height], [b.x + b.width, b.y + b.height]];
      for (const [x, y] of corner) if (((x - (e.x + e.width / 2)) / (e.width / 2)) ** 2 + ((y - (e.y + e.height / 2)) / (e.height / 2)) ** 2 > 1.02) bad.push(`${g.dataset.state}: text corner outside the box`);
    }
  }
  for (const tx of svg.querySelectorAll('text')) { const b = tx.getBBox(); if (b.x < vb.x - 1 || b.y < vb.y - 1 || b.x + b.width > vb.x + vb.width + 1 || b.y + b.height > vb.y + vb.height + 1) bad.push(`text outside the viewBox: ${tx.textContent}`); }
  return bad;
});
if (process.argv[3]) await page.screenshot({path: process.argv[3], clip: await page.evaluate(() => { const r = window.__box.getBoundingClientRect(); return {x: r.x - 8, y: r.y - 8, width: r.width + 16, height: r.height + 16}; })});
check('long outputs and names stay inside their box and the viewBox', fit.length === 0, JSON.stringify(fit));
check('no page errors', errors.length === 0, errors.join('; '));
await browser.close(); server.close();
process.exit(failed ? 1 : 0);
