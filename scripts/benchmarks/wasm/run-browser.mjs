// Servidor local (COOP/COEP opcional) + Chrome headless; grava o relatório que a página envia.
import { createServer } from 'node:http';
import { readFile, writeFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
const { chromium } = createRequire(import.meta.url)('playwright')   // Playwright instalado localmente ou em NODE_PATH;
import { extname, resolve, join } from 'node:path';
import { fileURLToPath } from 'node:url';
const REPO = fileURLToPath(new URL('../../../', import.meta.url));
const isolate = process.argv.includes('--coi'), quick = process.argv.includes('--quick');
const mime = { '.html': 'text/html', '.js': 'text/javascript', '.mjs': 'text/javascript', '.wasm': 'application/wasm' };
let chrome;
const srv = createServer(async (req, res) => {
  const u = new URL(req.url, 'http://x');
  if (u.pathname === '/__done') { let b = ''; for await (const c of req) b += c; await writeFile(process.argv.find((a) => a.endsWith('.json')) ?? 'artifacts/wasm-chrome.json', b); res.end('ok'); console.log(JSON.parse(b).text); await chrome.kill(); srv.close(); process.exit(0); }
  const p = resolve(REPO, '.' + decodeURIComponent(u.pathname));
  if (!p.startsWith(REPO)) { res.writeHead(403); res.end(); return; }
  if (isolate) { res.setHeader('Cross-Origin-Opener-Policy', 'same-origin'); res.setHeader('Cross-Origin-Embedder-Policy', 'require-corp'); }
  try { const d = await readFile(p); res.setHeader('Content-Type', mime[extname(p)] ?? 'application/octet-stream'); res.end(d); } catch { res.writeHead(404); res.end(); }
}).listen(0, '127.0.0.1', () => {
  const url = `http://127.0.0.1:${srv.address().port}/scripts/benchmarks/wasm/browser.html${quick ? '?quick' : ''}`;
  (async () => { const b = await chromium.launch(); chrome = { kill: () => b.close() }; const pg = await b.newPage();
    pg.on('console', (m) => { if (m.type() === 'error') console.error('console:', m.text()); }); pg.on('pageerror', (e) => console.error('pageerror:', e.message));
    await pg.goto(url); })();
  setTimeout(() => { console.error('timeout'); chrome.kill(); process.exit(1); }, 600000);
});
