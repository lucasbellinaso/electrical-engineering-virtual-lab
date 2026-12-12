// Verifica se a CSP das páginas do EEVL bloqueia WebAssembly na thread principal e num Worker de arquivo.
// p1.html: script-src 'self' (como o EEVL Spice); p2.html: acrescenta 'wasm-unsafe-eval'. Requer Playwright.
import { createRequire } from 'node:module';
import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { extname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
const { chromium } = createRequire(import.meta.url)('playwright');
const ROOT = fileURLToPath(new URL('../', import.meta.url));
const mime = { '.html': 'text/html', '.js': 'text/javascript', '.wasm': 'application/wasm' };
const srv = createServer(async (q, s) => { const p = resolve(ROOT, '.' + new URL(q.url, 'http://x').pathname); try { s.setHeader('Content-Type', mime[extname(p)] ?? 'application/octet-stream'); s.end(await readFile(p)); } catch { s.writeHead(404); s.end(); } });
await new Promise((r) => srv.listen(0, '127.0.0.1', r));
const b = await chromium.launch();
for (const p of ['p1', 'p2']) { const pg = await b.newPage(); await pg.goto(`http://127.0.0.1:${srv.address().port}/csp/${p}.html`); await pg.waitForTimeout(1500); console.log(p, await pg.title()); }
await b.close(); srv.close();
