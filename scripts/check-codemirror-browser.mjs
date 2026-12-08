#!/usr/bin/env node
// Verificação em navegador do CodeMirror 6 vendorizado (ferramenta de desenvolvimento; NÃO faz parte de `npm test`).
// Sobe um servidor estático do repositório (127.0.0.1), abre tests/browser/codemirror.html (mesma CSP do Script
// EEVL Scripts) num Chrome headless via Chrome DevTools Protocol e imprime PASS/FAIL, violações de CSP e erros de console.
// Uso: node scripts/check-codemirror-browser.mjs   (CHROME=/caminho/do/chrome para escolher o binário)
import http from 'node:http';
import net from 'node:net';
import { spawn } from 'node:child_process';
import { readFile, mkdtemp, rm, stat } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, extname, normalize, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('../', import.meta.url));
const MIME = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.mjs': 'text/javascript; charset=utf-8', '.json': 'application/json', '.css': 'text/css', '.svg': 'image/svg+xml' };
const exists = async (p) => { try { return (await stat(p)).isFile(); } catch { return false; } };
const server = http.createServer(async (req, res) => {
  try {
    const path = decodeURIComponent(new URL(req.url, 'http://x').pathname);
    const file = normalize(join(root, path === '/' ? 'index.html' : path));
    if (!file.startsWith(root.endsWith(sep) ? root : root + sep) || !(await exists(file))) { res.writeHead(404).end('not found'); return; }
    res.writeHead(200, { 'content-type': MIME[extname(file)] || 'application/octet-stream', 'cache-control': 'no-store' }).end(await readFile(file));
  } catch (e) { res.writeHead(500).end(String(e)); }
});
const listen = (srv) => new Promise((ok) => srv.listen(0, '127.0.0.1', () => ok(srv.address().port)));
const freePort = () => new Promise((ok) => { const s = net.createServer(); s.listen(0, '127.0.0.1', () => { const p = s.address().port; s.close(() => ok(p)); }); });
const port = await listen(server);
const userDir = await mkdtemp(join(tmpdir(), 'eevl-chrome-'));
const debugPort = await freePort();
const chrome = spawn(process.env.CHROME || '/usr/bin/google-chrome', [
  '--headless=new', '--no-sandbox', '--disable-gpu', '--disable-extensions', '--no-first-run', '--disable-dev-shm-usage',
  `--remote-debugging-port=${debugPort}`, `--user-data-dir=${userDir}`, 'about:blank',
], { stdio: ['ignore', 'ignore', 'pipe'] });
let chromeErr = '';
chrome.stderr.on('data', (d) => { chromeErr += d; });
async function cleanup() { try { chrome.kill('SIGKILL'); } catch { /* ignora */ } server.close(); await rm(userDir, { recursive: true, force: true }).catch(() => {}); }
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const getJson = async (url) => (await fetch(url)).json();

let exitCode = 0;
try {
  let targets = null;
  for (let i = 0; i < 100 && !targets; i++) { try { targets = await getJson(`http://127.0.0.1:${debugPort}/json/list`); } catch { await sleep(100); } }
  if (!targets) throw new Error(`Chrome não respondeu no DevTools: ${chromeErr.slice(0, 500)}`);
  const ws = new WebSocket(targets.find((t) => t.type === 'page').webSocketDebuggerUrl);
  await new Promise((ok, bad) => { ws.onopen = ok; ws.onerror = () => bad(new Error('falha ao conectar ao DevTools')); });
  let nextId = 1; const pending = new Map(); const events = [];
  ws.onmessage = (ev) => {
    const m = JSON.parse(ev.data);
    if (m.id && pending.has(m.id)) { const { ok, bad } = pending.get(m.id); pending.delete(m.id); m.error ? bad(new Error(m.error.message)) : ok(m.result); } else if (m.method) events.push(m);
  };
  const cdp = (method, params = {}) => new Promise((ok, bad) => { const id = nextId++; pending.set(id, { ok, bad }); ws.send(JSON.stringify({ id, method, params })); });
  await cdp('Runtime.enable'); await cdp('Log.enable'); await cdp('Page.enable');
  for (const mode of ['shadow', 'document']) {
  const url = `http://127.0.0.1:${port}/tests/browser/codemirror.html?mode=${mode}`;
  events.length = 0;
  console.log(`\n=== modo ${mode} ===`);
  if (mode === 'shadow') console.log(`Chrome ${(await getJson(`http://127.0.0.1:${debugPort}/json/version`)).Browser}`);
  console.log(url);
  await cdp('Page.navigate', { url });
  let state = null; const t0 = Date.now();
  while (Date.now() - t0 < 60000) {
    await sleep(300);
    const r = await cdp('Runtime.evaluate', { expression: 'JSON.stringify(window.__cm || null)', returnByValue: true });
    state = r.result.value ? JSON.parse(r.result.value) : null;
    if (state && state.done) break;
  }
  const consoleErrors = events.filter((e) => e.method === 'Runtime.exceptionThrown' || (e.method === 'Log.entryAdded' && ['error', 'warning'].includes(e.params.entry.level) && !/favicon/.test(e.params.entry.url || '')));
  if (!state || !state.done) { console.log('FAIL  a página não terminou (tempo esgotado)'); console.log(JSON.stringify(state, null, 1)); }
  else {
    for (const r of state.results) console.log(`${r.status}  ${r.name}${r.detail ? `  [${r.detail}]` : ''}`);
    const expectedFail = (r) => mode === 'document' && r.name.startsWith('estilos do tema'); // CSP bloqueia o <style> do style-mod
    const fails = state.results.filter((r) => r.status === 'FAIL' && !expectedFail(r)).length;
    console.log(`\n${state.results.filter((r) => r.status === 'PASS').length} PASS, ${fails} FAIL${mode === 'document' ? ' (falha esperada de estilos ignorada: CSP bloqueia <style>)' : ''}`);
    console.log(`Violações de CSP (securitypolicyviolation): ${state.violations.length}`);
    for (const v of state.violations) console.log(' -', JSON.stringify(v));
    console.log(`Erros de página: ${state.errors.length}`); for (const e of state.errors) console.log(' -', e);
    // Modo shadow: deve passar sem nenhuma violação. Modo document: as violações de style-src-elem (style-mod
    // injeta <style>) são o comportamento ESPERADO sob a CSP atual e ficam documentadas; só as demais falham.
    const bad = state.violations.filter((v) => mode === 'shadow' || v.directive !== 'style-src-elem');
    if (fails || bad.length || state.errors.length) exitCode = 1;
  }
  console.log(`Eventos de console/exceção do navegador: ${consoleErrors.length}`);
  for (const e of consoleErrors) console.log(' -', e.method === 'Runtime.exceptionThrown' ? JSON.stringify(e.params.exceptionDetails.exception?.description || e.params.exceptionDetails.text) : `${e.params.entry.level}: ${e.params.entry.text} ${e.params.entry.url || ''}`);
  if (mode === 'shadow' && consoleErrors.length) exitCode = 1;
  }
  ws.close();
} catch (e) { console.log(`FAIL  ${e.message}`); } finally { await cleanup(); }
process.exit(exitCode);
