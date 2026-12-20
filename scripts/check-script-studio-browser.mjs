#!/usr/bin/env node
// Verificação em navegador (ferramenta de desenvolvimento; NÃO faz parte de `npm test`).
// Sobe um servidor estático do repositório, abre tests/browser/script-exec.html num Chrome headless
// (Chrome DevTools Protocol, sem dependências) e imprime PASS/FAIL/SKIP de cada teste.
// Depois da página de execução, abre a página real do EEVL Scripts e verifica o editor CodeMirror
// (scripts/lib/studio-editor-checks.mjs). Uso: node scripts/check-script-studio-browser.mjs [--only-table-view | --only-editor | --only-figures | --only-debug | --only-files | --only-mobile | --only-layout | --only-i18n | --only-ctxmenu | --only-tabs | --only-ws | --only-3d]
// (CHROME=/caminho/do/chrome para escolher o binário)
import http from 'node:http';
import net from 'node:net';
import { spawn } from 'node:child_process';
import { readFile, mkdtemp, rm, stat } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve, extname, normalize, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('../', import.meta.url));
const MIME = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.mjs': 'text/javascript; charset=utf-8', '.json': 'application/json', '.css': 'text/css', '.svg': 'image/svg+xml' };
const exists = async (p) => { try { return (await stat(p)).isFile(); } catch { return false; } };

// ---- servidor estático (127.0.0.1) com sobreposição de teste do tradutor ----
// translate.js servido = adaptador que repassa fontes "//js:<módulo>" (módulos gerados à mão) e
// delega o resto ao tradutor real (servido como translate.real.js). Se o tradutor/suporte reais
// ainda não existem, serve stubs vazios. Nada é gravado no repositório.
const T = '/assets/js/script/translate/';
const realTranslate = resolve(root, 'assets/js/script/translate/translate.js');
const realSupport = resolve(root, 'assets/js/script/translate/support.js');
const haveReal = (await exists(realTranslate)) && (await exists(realSupport));
const OVERLAY = {
  [`${T}translate.js`]: `import * as real from './translate.real.js';
export function translate(source, options) {
  if (String(source).startsWith('//js:')) return { ok: true, code: String(source).slice(5) };
  const fn = real.translate || real.default;
  if (typeof fn !== 'function') return { ok: false, errors: [{ code: 'internalError', params: { detail: 'tradutor real indisponível' }, message: 'tradutor real indisponível', loc: { line: 1 } }] };
  return fn(source, options);
}
`,
};
if (!haveReal) {
  OVERLAY[`${T}translate.real.js`] = 'export {};\n';
  OVERLAY[`${T}support.js`] = 'export function atLine(e, ln, fn) { if (e && typeof e === "object" && e.line === undefined) { e.line = ln; e.func = fn; } return e; }\n';
}

let preferencesOffline = false;
const server = http.createServer(async (req, res) => {
  try {
    const requestUrl = new URL(req.url, 'http://x');
    const path = decodeURIComponent(requestUrl.pathname);
    if (path === '/__browser_ready__.html') {
      res.writeHead(200, { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store' }).end('<!doctype html><title>Browser check</title>'); return;
    }
    if (process.argv.includes('--only-preferences') && path === '/__studio-test-network') {
      preferencesOffline = requestUrl.searchParams.get('offline') === '1';
      res.writeHead(200, { 'cache-control': 'no-store' }).end('ok'); return;
    }
    if (preferencesOffline) { res.destroy(); return; }
    let body;
    if (!process.argv.includes('--only-preferences') && OVERLAY[path] !== undefined) body = Buffer.from(OVERLAY[path]);
    else if (path === `${T}translate.real.js` && haveReal) body = await readFile(realTranslate);
    else {
      const file = normalize(join(root, path.endsWith('/') ? path + 'index.html' : path));
      if (!file.startsWith(root.endsWith(sep) ? root : root + sep) || !(await exists(file))) { res.writeHead(404).end('not found'); return; }
      body = await readFile(file);
      if (!MIME[extname(file)]) { res.writeHead(200, { 'content-type': 'application/octet-stream' }).end(body); return; }
      res.writeHead(200, { 'content-type': MIME[extname(file)], 'cache-control': 'no-store' }).end(body);
      return;
    }
    res.writeHead(200, { 'content-type': 'text/javascript; charset=utf-8', 'cache-control': 'no-store' }).end(body);
  } catch (e) { res.writeHead(500).end(String(e)); }
});
const listen = (srv) => new Promise((ok) => srv.listen(0, '127.0.0.1', () => ok(srv.address().port)));
const freePort = () => new Promise((ok) => { const s = net.createServer(); s.listen(0, '127.0.0.1', () => { const p = s.address().port; s.close(() => ok(p)); }); });
const port = await listen(server);

// ---- Chrome ----
const userDir = await mkdtemp(join(tmpdir(), 'eevl-chrome-'));
const debugPort = await freePort();
const chrome = spawn(process.env.CHROME || '/usr/bin/google-chrome', [
  ...(/msedge/i.test(process.env.CHROME || '') ? ['--inprivate'] : []), // prevent Windows account sync dialogs in test profiles
  '--headless=new', '--no-sandbox', '--disable-gpu', '--disable-extensions', '--no-first-run', '--disable-dev-shm-usage', '--disable-background-timer-throttling', '--disable-renderer-backgrounding', '--disable-backgrounding-occluded-windows',
  `--remote-debugging-port=${debugPort}`, `--user-data-dir=${userDir}`, 'about:blank',
], { windowsHide: true, stdio: ['ignore', 'ignore', 'pipe'] });
let chromeErr = '';
chrome.stderr.on('data', (d) => { chromeErr += d; });

async function cleanup() {
  try { chrome.kill('SIGKILL'); } catch { /* ignora */ }
  server.close();
  await rm(userDir, { recursive: true, force: true }).catch(() => {});
}
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
async function getJson(url) { const r = await fetch(url, { signal: AbortSignal.timeout(3000) }); if (!r.ok) throw new Error(`DevTools HTTP ${r.status}`); return r.json(); }

let exitCode = 1;
try {
  let targets = null;
  const startupDeadline = Date.now() + 90000;
  while (!targets && Date.now() < startupDeadline) {
    if (chrome.exitCode !== null) throw new Error(`Chrome encerrou (${chrome.exitCode}): ${chromeErr.slice(-3000)}`);
    try {
      const list = await getJson(`http://127.0.0.1:${debugPort}/json/list`);
      if (Array.isArray(list) && list.some(t => t.type === 'page' && t.webSocketDebuggerUrl)) targets = list;
    } catch { /* Chrome still starting */ }
    if (!targets) await sleep(250);
  }
  if (!targets) throw new Error(`Chrome não respondeu no DevTools após 90 s: ${chromeErr.slice(-3000)}`);
  const page = targets.find((t) => t.type === 'page');
  const ws = new WebSocket(page.webSocketDebuggerUrl);
  await new Promise((ok, bad) => { ws.onopen = ok; ws.onerror = () => bad(new Error('falha ao conectar ao DevTools')); });
  let nextId = 1;
  const pending = new Map();
  const events = [];
  ws.onmessage = (ev) => {
    const m = JSON.parse(ev.data);
    if (m.id && pending.has(m.id)) { const { ok, bad } = pending.get(m.id); pending.delete(m.id); m.error ? bad(new Error(m.error.message)) : ok(m.result); } else if (m.method) events.push(m);
  };
  const cdp = (method, params = {}) => new Promise((ok, bad) => { const id = nextId++; pending.set(id, { ok, bad }); ws.send(JSON.stringify({ id, method, params })); });

  await cdp('Runtime.enable');
  await cdp('Log.enable');
  await cdp('Page.enable');
  // Janela de desktop (1366x768) para todas as verificações; o headless padrão (800 px) cairia na interface de celular (<= 820 px), sem depuração.
  await cdp('Emulation.setDeviceMetricsOverride', { width: 1366, height: 768, deviceScaleFactor: 1, mobile: false });
  const url = `http://127.0.0.1:${port}/tests/browser/script-exec.html?real=${haveReal ? 1 : 0}`;
  console.log(`Chrome ${(await getJson(`http://127.0.0.1:${debugPort}/json/version`)).Browser} | ${url}`);
  console.log(haveReal ? 'Tradutor real: presente' : 'Tradutor real: AUSENTE (testes com scripts reais ficam SKIP; stubs servidos pelo verificador)');
  const onlyProject = process.argv.includes('--only-project');
  const onlyExecution = process.argv.includes('--only-execution');
  const onlyTableView = process.argv.includes('--only-table-view');
  const onlyFigures = process.argv.includes('--only-figures');
  const onlyDebug = process.argv.includes('--only-debug');
  const onlyFiles = process.argv.includes('--only-files');
  const onlyMobile = process.argv.includes('--only-mobile');
  const onlyLayout = process.argv.includes('--only-layout');
  const onlyI18n = process.argv.includes('--only-i18n');
  const onlyWs = process.argv.includes('--only-ws');
  const onlyTabs = process.argv.includes('--only-tabs');
  const onlyCtxMenu = process.argv.includes('--only-ctxmenu');
  const only3d = process.argv.includes('--only-3d');
  const onlyPreferences = process.argv.includes('--only-preferences');
  const onlyCtx = onlyCtxMenu || onlyWs || onlyTabs || only3d || onlyPreferences; // qualquer um destes também pula os demais blocos
  const onlyEditor = onlyProject || onlyTableView || process.argv.includes('--only-editor') || onlyCtx || onlyFigures || onlyDebug || onlyFiles || onlyMobile || onlyLayout || onlyI18n;
  const fresh = () => cdp('Storage.clearDataForOrigin', { origin: `http://127.0.0.1:${port}`, storageTypes: 'indexeddb,local_storage' }); // a sessão de arquivos persiste entre as páginas
  // Activate the real PWA before opening a consumer. Otherwise its first claim
  // can reload an already mounted editor in the middle of the first assertion.
  await cdp('Page.navigate', { url: `http://127.0.0.1:${port}/__browser_ready__.html` });
  let controlled = false;
  for (let i = 0; i < 150 && !controlled; i++) {
    const r = await cdp('Runtime.evaluate', { expression: "location.pathname==='/__browser_ready__.html' && (navigator.serviceWorker.controller ? true : (navigator.serviceWorker.register('/service-worker.js').catch(()=>{}), false))", returnByValue: true });
    controlled = r.result.value === true;
    if (!controlled) await sleep(100);
  }
  if (!controlled) throw new Error('A PWA não ativou antes do checador');
  if (!onlyEditor) await cdp('Page.navigate', { url });

  let state = null;
  const t0 = Date.now();
  while (!onlyEditor && Date.now() - t0 < 120000) {
    await sleep(400);
    const r = await cdp('Runtime.evaluate', { expression: 'JSON.stringify(window.__scriptExec || null)', returnByValue: true });
    state = r.result.value ? JSON.parse(r.result.value) : null;
    if (state && state.done) break;
  }
  const extra = events.filter((e) => e.method === 'Runtime.exceptionThrown' || (e.method === 'Log.entryAdded' && e.params.entry.level === 'error' && !/favicon/.test(e.params.entry.url || '')));
  if (onlyEditor) exitCode = 0;
  else if (!state || !state.done) {
    console.log('FAIL  a página não terminou (tempo esgotado)');
    console.log(JSON.stringify(state && state.results, null, 1));
  } else {
    for (const r of state.results) console.log(`${r.status}  ${r.name}${r.detail ? `  [${r.detail}]` : ''}`);
    const fails = state.results.filter((r) => r.status === 'FAIL').length;
    const skips = state.results.filter((r) => r.status === 'SKIP').length;
    console.log(`\n${state.results.length - fails - skips} PASS, ${fails} FAIL, ${skips} SKIP`);
    exitCode = fails ? 1 : 0;
  }
  if (extra.length) {
    console.log('\nEventos de erro do navegador:');
    for (const e of extra) console.log(' -', e.method === 'Runtime.exceptionThrown' ? JSON.stringify(e.params.exceptionDetails.exception?.description || e.params.exceptionDetails.text) : `${e.params.entry.text} ${e.params.entry.url || ''}`);
  }
  if (onlyExecution) { ws.close(); await cleanup(); process.exit(exitCode); }
  if (onlyTableView) {
    console.log('\nVisualizador de tabelas do Workspace (grade virtual, rolagem, ordenação da vista, Stop, clear, medições):');
    const { runTableViewChecks } = await import('./lib/studio-table-view-checks.mjs');
    const results = await runTableViewChecks({ cdp, events, base: `http://127.0.0.1:${port}` });
    for (const r of results) console.log(`${r.status}  ${r.name}${r.detail ? `  [${r.detail}]` : ''}`);
    exitCode = results.some((r) => r.status === 'FAIL') ? 1 : 0;
    ws.close(); await cleanup(); process.exit(exitCode);
  }
  if (onlyProject) {
    const {runFolderChecks}=await import('./lib/studio-folder-checks.mjs');
    const results=await runFolderChecks({cdp,events,base: `http://127.0.0.1:${port}`,projectOnly:true});
    for(const r of results)console.log(r.status+'  '+r.name+' '+r.detail);
    exitCode=results.some(r=>r.status==='FAIL')?1:0;
    ws.close();await cleanup();process.exit(exitCode);
  }
  // ---- editor CodeMirror na página real do EEVL Scripts ----
  if (!onlyFigures && !onlyDebug && !onlyFiles && !onlyMobile && !onlyLayout && !onlyI18n && !onlyCtx) {
    await fresh();
    console.log('\nEditor do EEVL Scripts (CodeMirror 6 num ShadowRoot, sob a CSP da página):');
    const { runEditorChecks } = await import('./lib/studio-editor-checks.mjs');
    const editorResults = await runEditorChecks({ cdp, events, base: `http://127.0.0.1:${port}` });
    for (const r of editorResults) console.log(`${r.status}  ${r.name}${r.detail ? `  [${r.detail}]` : ''}`);
    const editorFails = editorResults.filter((r) => r.status === 'FAIL').length;
    console.log(`\n${editorResults.length - editorFails} PASS, ${editorFails} FAIL (editor)`);
    if (editorFails) exitCode = 1;
  }
  // ---- depuração (breakpoints, passos, pilha, seções) na página real ----
  if (process.argv.includes('--only-editor')) { ws.close(); await cleanup(); process.exit(exitCode); }
  if (!onlyFigures && !onlyFiles && !onlyMobile && !onlyLayout && !onlyI18n && !onlyCtx) {
    await fresh();
    console.log('\nDepuração do EEVL Scripts (margem de breakpoints, pausa, passos, pilha, Run Section/Selection):');
    const { runDebugChecks } = await import('./lib/studio-debug-checks.mjs');
    const dbgResults = await runDebugChecks({ cdp, events, base: `http://127.0.0.1:${port}` });
    for (const r of dbgResults) console.log(`${r.status}  ${r.name}${r.detail ? `  [${r.detail}]` : ''}`);
    const dbgFails = dbgResults.filter((r) => r.status === 'FAIL').length;
    console.log(`\n${dbgResults.length - dbgFails} PASS, ${dbgFails} FAIL (depuração)`);
    if (dbgFails) exitCode = 1;
  }
  if (onlyDebug) { ws.close(); await cleanup(); process.exit(exitCode); }
  // ---- painel Figuras (Plotly sob a CSP) na página real ----
  if (!onlyFiles && !onlyMobile && !onlyLayout && !onlyI18n && !onlyCtx) {
  await fresh();
  console.log('\nPainel Figuras do EEVL Scripts (Plotly SVG sob a CSP da página):');
  const { runFigureChecks } = await import('./lib/studio-figures-checks.mjs');
  const figResults = await runFigureChecks({ cdp, events, base: `http://127.0.0.1:${port}`, debugPort });
  for (const r of figResults) console.log(`${r.status}  ${r.name}${r.detail ? `  [${r.detail}]` : ''}`);
  const figFails = figResults.filter((r) => r.status === 'FAIL').length;
  console.log(`\n${figResults.length - figFails} PASS, ${figFails} FAIL (figuras)`);
  if (figFails) exitCode = 1;
  }
  // ---- arquivos, abas, persistência, Problemas e formatador na página real ----
  if (!onlyFigures && !onlyDebug && !onlyMobile && !onlyLayout && !onlyI18n && !onlyCtx && !process.argv.includes('--only-editor')) {
    await fresh();
    console.log('\nArquivos do EEVL Scripts (abas, persistência no IndexedDB, abrir/salvar, Problemas, Ctrl+I):');
    const { runFilesChecks } = await import('./lib/studio-files-checks.mjs');
    const fileResults = await runFilesChecks({ cdp, events, base: `http://127.0.0.1:${port}` });
    for (const r of fileResults) console.log(`${r.status}  ${r.name}${r.detail ? `  [${r.detail}]` : ''}`);
    const fileFails = fileResults.filter((r) => r.status === 'FAIL').length;
    console.log(`\n${fileResults.length - fileFails} PASS, ${fileFails} FAIL (arquivos)`);
    if (fileFails) exitCode = 1;
    // pasta do computador (File System Access simulado): menu, renomear/excluir no disco, atualização da lista
    await fresh();
    console.log('\nPasta do computador do EEVL Scripts (File System Access simulado: menu de contexto, renomear e excluir no disco):');
    const { runFolderChecks } = await import('./lib/studio-folder-checks.mjs');
    const shot = process.env.STUDIO_SHOTS ? async (name) => {
      const { writeFile, mkdir } = await import('node:fs/promises');
      await mkdir(process.env.STUDIO_SHOTS, { recursive: true });
      const r = await cdp('Page.captureScreenshot', { format: 'png' });
      await writeFile(`${process.env.STUDIO_SHOTS}/${name}.png`, Buffer.from(r.data, 'base64'));
    } : null;
    const folderResults = await runFolderChecks({ cdp, events, base: `http://127.0.0.1:${port}`, shot });
    for (const r of folderResults) console.log(`${r.status}  ${r.name}${r.detail ? `  [${r.detail}]` : ''}`);
    const folderFails = folderResults.filter((r) => r.status === 'FAIL').length;
    console.log(`\n${folderResults.length - folderFails} PASS, ${folderFails} FAIL (pasta)`);
    if (folderFails) exitCode = 1;
  }
  // ---- interface compacta: celular 390x844 e desktop 1366x768 ----
  if (!onlyFigures && !onlyDebug && !onlyFiles && !onlyLayout && !onlyI18n && !onlyCtx && !process.argv.includes('--only-editor')) {
    await fresh();
    console.log('\nInterface compacta do EEVL Scripts (celular 390x844 com toque e desktop 1366x768: barras, menus, aviso temporário):');
    const { runMobileChecks } = await import('./lib/studio-mobile-checks.mjs');
    const mobResults = await runMobileChecks({ cdp, events, base: `http://127.0.0.1:${port}` });
    for (const r of mobResults) console.log(`${r.status}  ${r.name}${r.detail ? `  [${r.detail}]` : ''}`);
    const mobFails = mobResults.filter((r) => r.status === 'FAIL').length;
    console.log(`\n${mobResults.length - mobFails} PASS, ${mobFails} FAIL (interface compacta)`);
    if (mobFails) exitCode = 1;
  }
  // ---- layout de computador: pasta, divisórias, fonte ----
  if (!onlyFigures && !onlyDebug && !onlyFiles && !onlyMobile && !onlyI18n && !onlyCtx && !process.argv.includes('--only-editor')) {
    await fresh();
    console.log('\nLayout de computador do EEVL Scripts (pasta, divisórias arrastáveis e por teclado, fonte, sem botões de breakpoint):');
    const { runLayoutChecks } = await import('./lib/studio-layout-checks.mjs');
    const layoutResults = await runLayoutChecks({ cdp, events, base: `http://127.0.0.1:${port}` });
    for (const r of layoutResults) console.log(`${r.status}  ${r.name}${r.detail ? `  [${r.detail}]` : ''}`);
    const layoutFails = layoutResults.filter((r) => r.status === 'FAIL').length;
    console.log(`\n${layoutResults.length - layoutFails} PASS, ${layoutFails} FAIL (layout)`);
    if (layoutFails) exitCode = 1;
  }
  // ---- idioma do conteúdo (erro de execução e ajuda em pt-BR, en e es) ----
  if (onlyI18n || !(onlyFigures || onlyDebug || onlyFiles || onlyMobile || onlyLayout || onlyCtx || process.argv.includes('--only-editor'))) {
    await fresh();
    console.log('\nIdioma do conteúdo do EEVL Scripts (mensagem de erro de execução e help em pt-BR, en e es):');
    const { runI18nChecks } = await import('./lib/studio-i18n-checks.mjs');
    const i18nResults = await runI18nChecks({ cdp, events, base: `http://127.0.0.1:${port}` });
    for (const r of i18nResults) console.log(`${r.status}  ${r.name}${r.detail ? `  [${r.detail}]` : ''}`);
    const i18nFails = i18nResults.filter((r) => r.status === 'FAIL').length;
    console.log(`\n${i18nResults.length - i18nFails} PASS, ${i18nFails} FAIL (idioma)`);
    if (i18nFails) exitCode = 1;
  }
  // ---- menu de contexto compartilhado e mensagem com Desfazer ----
  if (onlyCtxMenu || !(onlyFigures || onlyDebug || onlyFiles || onlyMobile || onlyLayout || onlyI18n || onlyCtx || process.argv.includes('--only-editor'))) {
    await fresh();
    console.log('\nMenu de contexto e mensagem Desfazer do EEVL Scripts (teclado, Esc, foco, toque longo):');
    const { runContextMenuChecks } = await import('./lib/studio-contextmenu-checks.mjs');
    const ctxResults = await runContextMenuChecks({ cdp, events, base: `http://127.0.0.1:${port}` });
    for (const r of ctxResults) console.log(`${r.status}  ${r.name}${r.detail ? `  [${r.detail}]` : ''}`);
    const ctxFails = ctxResults.filter((r) => r.status === 'FAIL').length;
    console.log(`\n${ctxResults.length - ctxFails} PASS, ${ctxFails} FAIL (menu de contexto)`);
    if (ctxFails) exitCode = 1;
  }
  // ---- menu por variável do Workspace ----
  if (onlyWs || !(onlyFigures || onlyDebug || onlyFiles || onlyMobile || onlyLayout || onlyI18n || onlyCtx || process.argv.includes('--only-editor'))) {
    await fresh();
    console.log('\nMenu do Workspace do EEVL Scripts (linhas focáveis, comandos na Command Window, copiar, renomear, apagar, desativação, toque longo):');
    const { runWorkspaceChecks } = await import('./lib/studio-ws-checks.mjs');
    const wsResults = await runWorkspaceChecks({ cdp, events, base: `http://127.0.0.1:${port}` });
    for (const r of wsResults) console.log(`${r.status}  ${r.name}${r.detail ? `  [${r.detail}]` : ''}`);
    const wsFails = wsResults.filter((r) => r.status === 'FAIL').length;
    console.log(`\n${wsResults.length - wsFails} PASS, ${wsFails} FAIL (Workspace)`);
    if (wsFails) exitCode = 1;
  }
  // ---- abas de script (estrutura, ×, +, extensão oculta, rolagem, ⌄, arrasto, menu, Desfazer, celular) ----
  if (onlyTabs || !(onlyFigures || onlyDebug || onlyFiles || onlyMobile || onlyLayout || onlyI18n || onlyCtx || process.argv.includes('--only-editor'))) {
    await fresh();
    console.log('\nAbas de script do EEVL Scripts (estrutura, +, ⌄, rolagem, arrasto, menu de contexto, Desfazer, celular):');
    const { runTabsChecks } = await import('./lib/studio-tabs-checks.mjs');
    const tabResults = await runTabsChecks({ cdp, events, base: `http://127.0.0.1:${port}` });
    for (const r of tabResults) console.log(`${r.status}  ${r.name}${r.detail ? `  [${r.detail}]` : ''}`);
    const tabFails = tabResults.filter((r) => r.status === 'FAIL').length;
    console.log(`\n${tabResults.length - tabFails} PASS, ${tabFails} FAIL (abas)`);
    if (tabFails) exitCode = 1;
  }
  // ---- gráficos 3-D próprios em SVG (surf, mesh, plot3, scatter3, giro, zoom, exportação, CSP) ----
  if (only3d || !(onlyFigures || onlyDebug || onlyFiles || onlyMobile || onlyLayout || onlyI18n || onlyCtx || process.argv.includes('--only-editor'))) {
    await fresh();
    console.log('\nGráficos 3-D do EEVL Scripts (renderizador SVG próprio: surf, mesh, plot3, scatter3, arrasto, zoom, duplo clique, SVG/PNG, CSP):');
    const { run3dChecks } = await import('./lib/studio-3d-checks.mjs');
    const r3 = await run3dChecks({ cdp, events, base: `http://127.0.0.1:${port}` });
    for (const r of r3) console.log(`${r.status}  ${r.name}${r.detail ? `  [${r.detail}]` : ''}`);
    const f3 = r3.filter((r) => r.status === 'FAIL').length;
    console.log(`\n${r3.length - f3} PASS, ${f3} FAIL (3-D)`);
    if (f3) exitCode = 1;
  }
  if (onlyPreferences) {
    const { runPreferencesChecks } = await import('./lib/studio-preferences-checks.mjs');
    const results = await runPreferencesChecks({ cdp, base: `http://127.0.0.1:${port}` });
    for (const r of results) console.log(`${r.status}  ${r.name}${r.detail ? `  [${r.detail}]` : ''}`);
    const fails = results.filter(r => r.status === 'FAIL').length;
    console.log(`\n${results.length - fails} PASS, ${fails} FAIL (preferências e offline)`);
    if (fails) exitCode = 1;
  }
  ws.close();
} catch (e) {
  console.log(`FAIL  ${e.message}`);
} finally {
  await cleanup();
}
process.exit(exitCode);
