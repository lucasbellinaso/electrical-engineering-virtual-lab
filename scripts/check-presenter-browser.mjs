#!/usr/bin/env node
// Verificação independente do Modo Apresentador no navegador real. Não integra npm test.
// Uso: CHROME=/caminho/do/navegador node scripts/check-presenter-browser.mjs [--only-apps]
import http from 'node:http';
import net from 'node:net';
import { spawn } from 'node:child_process';
import { mkdtemp, readFile, realpath, rm, stat, mkdir, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { resolve, join, relative, isAbsolute, extname } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = await realpath(fileURLToPath(new URL('../', import.meta.url)));
const mime = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.mjs': 'text/javascript; charset=utf-8', '.json': 'application/json', '.css': 'text/css', '.svg': 'image/svg+xml' };
let legacyCacheProbe = false, networkUnavailable = false;
const legacyAssets = {
  '/experiments/scripts/app.js': ['text/javascript', 'window.__legacyStudioLoaded=true;'],
  '/experiments/scripts/presenter-annotations-core.js': ['text/javascript', "export const TOOLS=['pointer','pen'];"],
  '/experiments/scripts/locales.json': ['application/json', JSON.stringify({'pt-BR':{exMenu:'Exemplos'},en:{exMenu:'Examples'},es:{exMenu:'Ejemplos'}})]
};
const server = http.createServer(async (req, res) => {
  try {
    if (networkUnavailable) { req.socket.destroy(); return; }
    const requestUrl = new URL(req.url, 'http://localhost');
    const requestedPath = decodeURIComponent(requestUrl.pathname);
    const pathname = requestedPath.startsWith('/subdir/') ? requestedPath.slice('/subdir'.length) : requestedPath;
    if (pathname === '/cache-warm.html') {
      res.writeHead(200, {'content-type':'text/html','cache-control':'no-store'}).end(`<script type="module">import '/experiments/scripts/app.js';import '/experiments/scripts/presenter-annotations-core.js';await fetch('/experiments/scripts/locales.json');window.__cachePrimed=true;</script>`);return;
    }
    if (legacyCacheProbe && !requestUrl.search && legacyAssets[pathname]) {
      const [type, body] = legacyAssets[pathname];res.writeHead(200, {'content-type':type,'cache-control':'public,max-age=600'}).end(body);return;
    }
    const file = await realpath(resolve(root, `.${pathname.endsWith('/') ? pathname + 'index.html' : pathname}`));
    const rel = relative(root, file);
    if (rel.startsWith('..') || isAbsolute(rel) || !(await stat(file)).isFile()) { res.writeHead(404).end(); return; }
    res.writeHead(200, { 'content-type': mime[extname(file)] || 'application/octet-stream', 'cache-control': 'no-store' }).end(await readFile(file));
  } catch { res.writeHead(404).end(); }
});
const sleep = ms => new Promise(r => setTimeout(r, ms));
const listen = srv => new Promise((ok, fail) => { srv.once('error', fail); srv.listen(0, '127.0.0.1', () => ok(srv.address().port)); });
const freePort = async () => { const s = net.createServer(); const port = await listen(s); await new Promise(r => s.close(r)); return port; };
const port = await listen(server), debugPort = await freePort();
const profile = await mkdtemp(join(tmpdir(), 'eevl-presenter-'));
const windowsEdge = process.env['PROGRAMFILES(X86)'] ? join(process.env['PROGRAMFILES(X86)'], 'Microsoft/Edge/Application/msedge.exe') : null;
const browser = process.env.CHROME || (process.platform === 'win32' ? windowsEdge : '/usr/bin/google-chrome');
let browserErr = '', browserFailure;
const chrome = spawn(browser, ['--headless=new', '--no-sandbox', '--disable-gpu', '--disable-extensions', '--no-first-run', '--disable-dev-shm-usage', `--remote-debugging-port=${debugPort}`, `--user-data-dir=${profile}`, 'about:blank'], { stdio: ['ignore', 'ignore', 'pipe'] });
chrome.on('error', e => { browserFailure = e; });
chrome.stderr.on('data', chunk => { browserErr += chunk; });
const sockets = [];
const json = async (path, options) => { const r = await fetch(`http://127.0.0.1:${debugPort}${path}`, options); if (!r.ok) throw new Error(`DevTools ${r.status}`); return path.startsWith('/json/close/') ? r.text() : r.json(); };
async function connect(target) {
  const ws = new WebSocket(target.webSocketDebuggerUrl); sockets.push(ws);
  await new Promise((ok, fail) => { ws.onopen = ok; ws.onerror = () => fail(new Error('Falha ao conectar ao DevTools')); });
  let id = 0; const pending = new Map(), events = [];
  ws.onmessage = e => { const m = JSON.parse(e.data); if (m.id && pending.has(m.id)) { const {ok, fail} = pending.get(m.id); pending.delete(m.id); m.error ? fail(new Error(m.error.message)) : ok(m.result); } else if (m.method) events.push(m); };
  const cdp = (method, params = {}) => new Promise((ok, fail) => { const n = ++id; pending.set(n, {ok, fail}); ws.send(JSON.stringify({id:n, method, params})); });
  const ev = async expression => { const r = await cdp('Runtime.evaluate', { expression, returnByValue:true, awaitPromise:true, userGesture:true }); if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description || r.exceptionDetails.text); return r.result.value; };
  await cdp('Runtime.enable'); await cdp('Page.enable'); await cdp('Log.enable');
  await cdp('Emulation.setDeviceMetricsOverride', {width:1366, height:768, deviceScaleFactor:1, mobile:false});
  return { cdp, ev, events };
}
async function wait(fn, description, ms = 20000) {
  const until = Date.now() + ms; let value, error;
  while (Date.now() < until) { try { value = await fn(); if (value) return value; } catch (e) { error = e; } await sleep(100); }
  throw new Error(`${description}: tempo esgotado${error ? ` (${error.message})` : ''}`);
}
const assert = (ok, message) => { if (!ok) throw new Error(message); };
const base = process.env.PRESENTER_BASE || `http://127.0.0.1:${port}`;
async function shot(page, name) {
  if (!process.env.PRESENTER_SHOTS) return;
  await mkdir(process.env.PRESENTER_SHOTS, { recursive: true });
  const r = await page.cdp('Page.captureScreenshot', { format: 'png' });
  await writeFile(join(process.env.PRESENTER_SHOTS, `${name}.png`), Buffer.from(r.data, 'base64'));
}
const results = [];
async function check(name, fn) { try { await fn(); results.push(true); console.log(`PASS  ${name}`); } catch (e) { results.push(false); console.error(`FAIL  ${name}: ${e.message}`); } }
let exitCode = 1;
async function runChecks() {
  const targets = await wait(async () => { if (browserFailure) throw browserFailure; try { return await json('/json/list'); } catch { return null; } }, `DevTools não respondeu: ${browserErr.slice(0, 400)}`);
  const teacher = await connect(targets.find(t => t.type === 'page'));
  await teacher.cdp('Page.addScriptToEvaluateOnNewDocument', {source:`localStorage.setItem('eevl-language','pt-BR');localStorage.setItem('eevl-theme','light');window.__controlledAtStart=!!navigator.serviceWorker?.controller;window.__csp=[];document.addEventListener('securitypolicyviolation',e=>window.__csp.push(e.effectiveDirective+' '+e.blockedURI));`});
  if (process.argv.includes('--only-siso')) {
    const { runSisoPresenterChecks } = await import('./lib/siso-presenter-checks.mjs');
    await runSisoPresenterChecks({ teacher, connect, json, wait, check, assert,
      base: process.env.PRESENTER_BASE || `${base}/subdir`, setOffline: value => { networkUnavailable = value; } });
    return;
  }
  if (!process.env.PRESENTER_BASE) {
  legacyCacheProbe = true;
  await teacher.cdp('Page.navigate', {url:`${base}/cache-warm.html`});
  await wait(()=>teacher.ev('window.__cachePrimed && window.__legacyStudioLoaded'),'old release HTTP cache primed');
  legacyCacheProbe = false;
  assert(await teacher.ev("(async()=>{const a=await(await fetch('/experiments/scripts/app.js')).text(),l=await(await fetch('/experiments/scripts/locales.json')).json();return a.includes('__legacyStudioLoaded')&&!l['pt-BR'].appsMenu})()"),'legacy resources not retained in fresh HTTP cache');
  }
  await teacher.cdp('Page.navigate', {url:`${base}/experiments/scripts/`});
  // The first service-worker activation reloads the page. Do not start against
  // its short-lived editor; wait for a document already controlled at startup.
  try {
    await wait(() => teacher.ev("window.__controlledAtStart && document.body?.dataset.ready === '1' && !!window.__presenterHost && !!document.querySelector('#cm-host')?.shadowRoot?.querySelector('.cm-editor')"), 'EEVL Scripts e host após ativação do service worker');
  } catch (error) {
    const errors = teacher.events.filter(e => e.method === 'Runtime.exceptionThrown').map(e => e.params.exceptionDetails.exception?.description || e.params.exceptionDetails.text);
    throw new Error(`${error.message}\n${errors.join('\n').slice(0,3000)}`);
  }
  console.log(`Navegador: ${(await json('/json/version')).Browser}`);
  if (!process.env.PRESENTER_BASE) await check('new release bypasses fresh cached app, translations and annotation modules', async () => {
    assert(await teacher.ev("document.querySelector('#apps-btn').textContent.trim()==='Apps' && document.querySelector('#apps-btn').getAttribute('data-tooltip')!=='appsMenuTip'"),'stale Apps translations');
    assert(await teacher.ev('!window.__legacyStudioLoaded'),'cached app entry executed');
  });
  await check('shared controls and annotations work without EEVL Scripts and release their listeners', async () => {
    const target = await json(`/json/new?${encodeURIComponent(`${base}/tests/browser/presenter-controls.html`)}`, {method:'PUT'});
    try {
      const page = await connect(target);
      const checks = await wait(() => page.ev('window.__sharedPresenterChecks'), 'shared controls fixture');
      assert(checks.length === 7 && checks.every(check => check.passed), JSON.stringify(checks));
      await page.ev("window.__annotationDemo.view.setTool('line');document.querySelector('.presenter-annotation-surface').addEventListener('pointerdown',e=>window.__annotationPointerId=e.pointerId,{once:true});true");
      const r = await page.ev("(()=>{const r=window.__annotationDemo.host.getBoundingClientRect();return {x:r.left,y:r.top,w:r.width,h:r.height}})()");
      const from = { x: r.x + r.w * .2, y: r.y + r.h * .2 }, to = { x: r.x + r.w * .7, y: r.y + r.h * .7 };
      await page.cdp('Input.dispatchMouseEvent', {type:'mousePressed',...from,button:'left',buttons:1,clickCount:1});
      await page.cdp('Input.dispatchMouseEvent', {type:'mouseMoved',...to,buttons:1});
      await page.ev("document.querySelector('.presenter-annotation-surface').dispatchEvent(new PointerEvent('pointercancel',{pointerId:window.__annotationPointerId}));true");
      await page.cdp('Input.dispatchMouseEvent', {type:'mouseReleased',...to,button:'left',buttons:0,clickCount:1});
      assert(await page.ev('window.__annotationDemo.view.getDocument().length===0'), 'cancelled gesture was committed');
      await page.cdp('Input.dispatchMouseEvent', {type:'mousePressed',...from,button:'left',buttons:1,clickCount:1});
      await page.cdp('Input.dispatchMouseEvent', {type:'mouseMoved',...to,buttons:1});
      await page.cdp('Input.dispatchMouseEvent', {type:'mouseReleased',...to,button:'left',buttons:0,clickCount:1});
      assert(await page.ev("window.__annotationDemo.session.snapshot().annotations.screen.length===1"), 'standalone drawing not committed');
    } finally { await json(`/json/close/${target.id}`); await teacher.cdp('Page.bringToFront'); }
  });
  await check('Apps is beside Examples and opens SisoApp in a separate tab', async () => {
    assert(await teacher.ev("(()=>{const e=document.querySelector('#examples-btn').getBoundingClientRect(),a=document.querySelector('#apps-btn').getBoundingClientRect();return a.left>=e.right&&Math.abs(a.top-e.top)<2})()"),'Apps position');
    const text=await teacher.ev("document.querySelector('#cm-host').shadowRoot.querySelector('.cm-content').textContent");
    await teacher.ev("document.querySelector('#apps-btn').focus();true");
    await teacher.cdp('Input.dispatchKeyEvent',{type:'keyDown',key:'ArrowDown',code:'ArrowDown',windowsVirtualKeyCode:40});
    await teacher.cdp('Input.dispatchKeyEvent',{type:'keyUp',key:'ArrowDown',code:'ArrowDown',windowsVirtualKeyCode:40});
    await wait(()=>teacher.ev("document.activeElement?.dataset.id==='siso'"),'Apps keyboard focus');
    assert(await teacher.ev("document.querySelector('#apps-btn').getAttribute('aria-expanded')==='true' && document.querySelectorAll('.s-ctx [role=menuitem]').length===3"),'three app shortcuts appear');
    assert(await teacher.ev("document.querySelector('.s-ctx [data-id=fast-sim] img')?.src.endsWith('/assets/images/fast-sim.webp') && !document.querySelector('.s-ctx [data-id=script-studio]')"),'FastSim shortcut without a Scripts self-link');
    await wait(()=>teacher.ev("(()=>{const i=document.querySelector('.s-ctx-image');return i?.complete&&i.naturalWidth>0})()"),'catalog thumbnail loaded');
    assert(await teacher.ev("(()=>{const b=document.querySelector('.s-ctx [data-id=siso]'),i=b.querySelector('img'),d=b.querySelector('.s-ctx-detail'),r=i.getBoundingClientRect();return i.src.endsWith('/assets/images/siso.svg')&&i.alt===''&&r.width===72&&r.height===45&&d.textContent.includes('Bode')&&d.textContent.includes('raízes')&&d.getBoundingClientRect().left>r.right})()"),'SisoApp summary and reduced catalog icon');
    await shot(teacher,'apps-menu-descricao');
    await teacher.ev("document.querySelector('.s-ctx [data-id=siso]').click();true");
    const app=await wait(async()=>(await json('/json/list')).find(t=>t.url===`${base}/simulators/control-systems/siso/?full=1`),'SisoApp tab');
    const opened=await connect(app);
    assert(await opened.ev('window.opener===null'),'new tab retains opener');
    assert(await teacher.ev(`document.querySelector('#cm-host').shadowRoot.querySelector('.cm-content').textContent===${JSON.stringify(text)} && document.querySelector('#apps-btn').getAttribute('aria-expanded')==='false'`),'script changed or menu stayed open');
    await json(`/json/close/${app.id}`);
    await teacher.cdp('Page.bringToFront');
    await shot(teacher,'studio-apps');
  });
  await check('Apps opens the MRAC Design lab by keyboard and preserves the current script', async () => {
    const text = await teacher.ev("document.querySelector('#cm-host').shadowRoot.querySelector('.cm-content').textContent");
    await teacher.ev("document.querySelector('#apps-btn').click();true");
    await teacher.cdp('Input.dispatchKeyEvent',{type:'keyDown',key:'ArrowDown',code:'ArrowDown',windowsVirtualKeyCode:40});
    await teacher.cdp('Input.dispatchKeyEvent',{type:'keyUp',key:'ArrowDown',code:'ArrowDown',windowsVirtualKeyCode:40});
    await wait(() => teacher.ev("document.activeElement?.dataset.id==='mrac-design'"),'MRAC Design keyboard focus');
    await wait(() => teacher.ev("(()=>{const option=document.activeElement, image=option.querySelector('img');return image?.complete && image.naturalWidth>0 && image.src.endsWith('/assets/images/mrac-design.svg') && option.querySelector('.s-ctx-detail').textContent.includes('mínimos quadrados')})()"),'MRAC Design thumbnail and Portuguese description');
    await teacher.cdp('Input.dispatchKeyEvent',{type:'keyDown',key:'Enter',code:'Enter',windowsVirtualKeyCode:13});
    await teacher.cdp('Input.dispatchKeyEvent',{type:'keyUp',key:'Enter',code:'Enter',windowsVirtualKeyCode:13});
    const target = await wait(async () => (await json('/json/list')).find(t => t.url === base + '/simulators/control-systems/mrac-design/index.html'),'MRAC Design tab');
    try {
      const opened = await connect(target);
      await wait(() => opened.ev("window.opener===null && document.title.includes('MRAC Design') && document.querySelector('#csv')?.disabled===false"),'MRAC Design simulation ready');
      assert(await teacher.ev("document.querySelector('#cm-host').shadowRoot.querySelector('.cm-content').textContent") === text,'script changed');
      assert(await teacher.ev("document.querySelector('#apps-btn').getAttribute('aria-expanded')==='false'"),'menu stayed open');
    } finally {
      await json('/json/close/' + target.id);
      await teacher.cdp('Page.bringToFront');
    }
  });
  if (process.argv.includes('--only-apps')) return;
  await check('EEVL Scripts font uses shared TT menu with four symbolic sizes', async () => {
    await teacher.cdp('Page.bringToFront');
    await teacher.ev("document.querySelector('#settings-btn').click();true");
    assert(await teacher.ev("(()=>{const a=document.querySelector('#settings-language-label'),b=document.querySelector('#settings-font-label'),g=document.querySelector('#font-field');return a.textContent==='Idioma'&&b.textContent==='Tamanho da fonte'&&getComputedStyle(g).borderTopWidth==='1px'&&g.getBoundingClientRect().top>document.querySelector('#language').getBoundingClientRect().bottom})()"),'settings sections not separated');
    await shot(teacher,'configuracoes-idioma-fonte');
    await teacher.ev("document.querySelector('#font-size-button').click();true");
    assert(await teacher.ev("[...document.querySelectorAll('.s-size-options:not([hidden]) button')].length===4 && [...document.querySelectorAll('.s-size-options:not([hidden]) button')].every(b=>b.textContent==='T' && b.title)"),'font menu options');
    await teacher.cdp('Input.dispatchKeyEvent',{type:'keyDown',key:'ArrowDown',code:'ArrowDown',windowsVirtualKeyCode:40,nativeVirtualKeyCode:40});
    await teacher.cdp('Input.dispatchKeyEvent',{type:'keyUp',key:'ArrowDown',code:'ArrowDown',windowsVirtualKeyCode:40,nativeVirtualKeyCode:40});
    await teacher.cdp('Input.dispatchKeyEvent',{type:'keyDown',key:'Enter',code:'Enter',windowsVirtualKeyCode:13,nativeVirtualKeyCode:13});
    await teacher.cdp('Input.dispatchKeyEvent',{type:'keyUp',key:'Enter',code:'Enter',windowsVirtualKeyCode:13,nativeVirtualKeyCode:13});
    await wait(() => teacher.ev("document.documentElement.dataset.font==='large'"),'EEVL Scripts large font');
    await teacher.ev("document.querySelector('#font-size-button').click();document.querySelector('.s-size-options:not([hidden]) [data-size-value=medium]').click();document.querySelector('#settings-btn').click();true");
  });
  const code = 't=0:0.1:1; plot(t,t.^2); disp(42)';
  await teacher.ev(`(async()=>{const {EditorView}=await import('/assets/vendor/codemirror/index.js'); const v=EditorView.findFromDOM(document.querySelector('#cm-host').shadowRoot.querySelector('.cm-editor')); v.dispatch({changes:{from:0,to:v.state.doc.length,insert:${JSON.stringify(code)}},selection:{anchor:2,head:8}}); return true})()`);
  await teacher.ev("document.querySelector('#run').click(); true");
  await wait(() => teacher.ev("!document.querySelector('#run').disabled && document.querySelector('#console').textContent.includes('42')"), 'execução do script', 30000);
  await teacher.ev("document.querySelector('#presenter-btn').click(); true");
  const host = await wait(() => teacher.ev('window.__presenterHost.snapshot()?.session && window.__presenterHost.snapshot()'), 'sessão do professor');
  const target = await wait(async () => (await json('/json/list')).find(t => t.type === 'page' && t.url.includes('presenter.html') && t.url.includes(host.session) && !t.url.includes('preview=1')), 'janela de projeção');
  const audience = await connect(target);
  const annotationTarget = await json(`/json/new?${encodeURIComponent(`${base}/experiments/scripts/presenter.html?session=${host.session}&preview=1`)}`, {method:'PUT'});
  const projection = await connect(annotationTarget);
  let beforeText;
  await wait(() => audience.ev("window.__presenter?.snapshot().status === 'connected'"), 'audience connected');
  await wait(() => projection.ev("window.__presenter?.snapshot().status === 'connected' && document.body.classList.contains('is-preview')"),'annotation screen ready');
  await check('audience has no toolbar and uses the entire viewport; annotation screen retains controls', async () => {
    assert(await audience.ev("(()=>{const r=document.querySelector('#stage-frame').getBoundingClientRect();return r.top===0&&r.height===innerHeight&&getComputedStyle(document.querySelector('.presenter-bar')).display==='none'&&document.querySelector('#annotation-host').inert})()"),'audience toolbar or reduced height');
    assert(await projection.ev("document.body.classList.contains('is-preview') && getComputedStyle(document.querySelector('.presenter-bar')).display!=='none'"),'annotation toolbar missing');
  });
  await wait(() => projection.ev("window.__presenter?.snapshot().status === 'connected' && window.__presenter.snapshot().state"), 'sincronização inicial');
  await check('documento, seleção, figura e console espelhados', async () => {
    const s = await projection.ev('window.__presenter.snapshot().state');
    assert(s.document.text === code && s.document.selections.some(x => x.anchor === 2 && x.head === 8), 'texto ou seleção divergente');
    assert(s.figure?.spec?.axes?.length && s.console.text.includes('42'), 'figura ou console ausente');
    assert(Number.isFinite(s.document.scroll.anchor) && Number.isFinite(s.document.scroll.offset), 'rolagem inválida');
  });
  await check('editor da projeção somente leitura', async () => {
    const value = await wait(() => projection.ev("document.querySelector('#mirror-frame')?.contentDocument?.querySelector('#cm-host')?.shadowRoot?.querySelector('.cm-content')?.getAttribute('contenteditable')"), 'editor projetado');
    assert(value === 'false', `contenteditable=${value}`);
  });
  await check('function help from ? and F1 appears and closes in both presenter mirrors', async () => {
    await teacher.cdp('Page.bringToFront');
    await teacher.ev("document.querySelector('#presenter-preview').close();true");
    // Use the existing plot call so the script and figure remain unchanged.
    await teacher.ev(`(async()=>{const {EditorView}=await import('/assets/vendor/codemirror/index.js');const v=EditorView.findFromDOM(document.querySelector('#cm-host').shadowRoot.querySelector('.cm-editor'));v.dispatch({selection:{anchor:${code.indexOf('plot') + 2}}});v.focus();return true})()`);
    const press = async (key, vk) => {
      await teacher.cdp('Input.dispatchKeyEvent', {type:'keyDown',key,code:key,windowsVirtualKeyCode:vk,nativeVirtualKeyCode:vk});
      await teacher.cdp('Input.dispatchKeyEvent', {type:'keyUp',key,code:key,windowsVirtualKeyCode:vk,nativeVirtualKeyCode:vk});
    };
    for (const trigger of ['button', 'F1']) {
      if (trigger === 'button') {
        const p = await teacher.ev("(()=>{const r=document.querySelector('#help-cursor').getBoundingClientRect();return {x:r.x+r.width/2,y:r.y+r.height/2}})()");
        await teacher.cdp('Input.dispatchMouseEvent', {type:'mousePressed',...p,button:'left',clickCount:1});
        await teacher.cdp('Input.dispatchMouseEvent', {type:'mouseReleased',...p,button:'left',clickCount:1});
      } else await press('F1',112);
      for (const client of [audience, projection]) {
        await wait(() => client.ev("(()=>{const d=document.querySelector('#mirror-frame')?.contentDocument,h=d?.querySelector('#cm-host')?.shadowRoot?.querySelector('.s-help');if(!h)return false;const r=h.getBoundingClientRect();return h.textContent.includes('plot')&&!!h.querySelector('a[href$=\"help.html#plot\"]')&&r.width>0&&r.height>0&&r.top>=0&&r.bottom<=d.defaultView.innerHeight})()"), `${trigger} help visible in mirror`);
      }
      await press('Escape',27);
      for (const client of [audience, projection]) await wait(() => client.ev("!document.querySelector('#mirror-frame').contentDocument.querySelector('#cm-host').shadowRoot.querySelector('.s-help')"), 'help dismissed in mirror');
    }
  });
  await wait(() => projection.ev("!!document.querySelector('#mirror-frame')?.contentDocument?.querySelector('#panel-figures svg.main-svg')"), 'desenho da figura espelhada');
  await check('aplicativo completo preserva dimensões, painéis, workspace e pasta', async () => {
    await teacher.ev("document.querySelector('#presenter-preview').close();window.showDirectoryPicker=async()=>({name:'aula',kind:'directory',entries:async function*(){yield ['exemplo.m',{kind:'file',name:'exemplo.m',getFile:async()=>new File(['x=7;'],'exemplo.m')}];}});document.querySelector('#folder-pick').click();true");
    await wait(() => projection.ev("document.querySelector('#mirror-frame').contentDocument.body.textContent.includes('exemplo.m')"), 'pasta espelhada');
    const geometry = `(()=>{const d=DOCUMENT;return ['panel-folder','panel-editor','panel-console','panel-workspace','panel-figures'].map(id=>{const e=d.getElementById(id);const r=e?.getBoundingClientRect();return [id,r&&[r.x,r.y,r.width,r.height]]})})()`;
    const source = await teacher.ev(geometry.replace('DOCUMENT','document'));
    const mirrored = await projection.ev(geometry.replace('DOCUMENT',"document.querySelector('#mirror-frame').contentDocument"));
    assert(JSON.stringify(source)===JSON.stringify(mirrored), `geometria divergente ${JSON.stringify({source,mirrored})}`);
    assert(await projection.ev("document.querySelector('#mirror-frame').contentDocument.querySelector('#cm-host').shadowRoot.querySelector('.cm-content').getAttribute('contenteditable')==='false'"), 'editor espelhado editável');
    await teacher.ev("document.querySelector('#split-folder').focus();true");
    await teacher.cdp('Input.dispatchKeyEvent',{type:'keyDown',key:'ArrowRight',code:'ArrowRight',windowsVirtualKeyCode:39,nativeVirtualKeyCode:39});
    await teacher.cdp('Input.dispatchKeyEvent',{type:'keyUp',key:'ArrowRight',code:'ArrowRight',windowsVirtualKeyCode:39,nativeVirtualKeyCode:39});
    const resized = await teacher.ev(geometry.replace('DOCUMENT','document'));
    assert(JSON.stringify(source)!==JSON.stringify(resized),'divisória não mudou');
    await wait(async () => JSON.stringify(await projection.ev(geometry.replace('DOCUMENT',"document.querySelector('#mirror-frame').contentDocument")))===JSON.stringify(resized),'larguras alteradas pelo professor');
    await teacher.ev("document.querySelector('#files-menu-btn').click();true");
    await wait(() => projection.ev("!!document.querySelector('#mirror-frame').contentDocument.querySelector('.s-ctx')"),'menu do professor');
    await teacher.ev("document.body.dispatchEvent(new KeyboardEvent('keydown',{key:'Escape',bubbles:true}));true");
    await teacher.cdp('Emulation.setDeviceMetricsOverride',{width:1500,height:850,deviceScaleFactor:1,mobile:false});
    await wait(() => projection.ev("document.querySelector('#mirror-frame').contentWindow.innerWidth===1500 && document.querySelector('#mirror-frame').contentWindow.innerHeight===850"), 'dimensões do professor');
    await teacher.cdp('Emulation.setDeviceMetricsOverride',{width:1366,height:768,deviceScaleFactor:1,mobile:false});
    await wait(() => projection.ev("document.querySelector('#mirror-frame').contentWindow.innerWidth===1366"), 'retorno de dimensões');
  });
  await shot(projection, 'apresentador-inicial');
  await shot(audience, 'projecao-sem-ferramentas');
  await check('datatip transitório e fixo do professor aparecem no espelho', async () => {
    await teacher.ev("window.Plotly.Fx.hover(window.__figs.plotDiv(),[{curveNumber:0,pointNumber:5}]);true");
    await wait(() => teacher.ev("!!window.__figs.plotDiv().querySelector('.hoverlayer .hovertext')"),'datatip no professor');
    const tip = await teacher.ev("window.__figs.plotDiv().querySelector('.hoverlayer').textContent");
    await wait(() => projection.ev(`document.querySelector('#mirror-frame').contentDocument.querySelector('.hoverlayer')?.textContent===${JSON.stringify(tip)}`),'datatip no espelho');
    await teacher.ev("window.__figs.plotView().addPin(0,.5,.25);true");
    await wait(() => projection.ev("!!document.querySelector('#mirror-frame').contentDocument.querySelector('.annotation-text')"),'datatip fixo no espelho');
  });
  await check('pointer in presentation shows datatip and hides it on leave', async () => {
    await teacher.ev("window.__figs.plotView().clearPins();true");
    const location = await teacher.ev("(()=>{const d=window.__figs.plotDiv(),r=d.getBoundingClientRect(),f=d._fullLayout;return {x:r.left+f.xaxis._offset+f.xaxis.d2p(.5),y:r.top+f.yaxis._offset+f.yaxis.d2p(.25)}})()");
    const point = await projection.ev(`(()=>{const r=document.querySelector('.presenter-annotation-surface').getBoundingClientRect();const m=window.__presenter.snapshot().state.mirror;return {x:r.x+r.width*${location.x}/m.width,y:r.y+r.height*${location.y}/m.height}})()`);
    await projection.cdp('Input.dispatchMouseEvent',{type:'mouseMoved',...point});
    await wait(() => projection.ev("!!document.querySelector('#mirror-frame').contentDocument.querySelector('.hoverlayer .hovertext')"),'datatip by pointer');
    assert(await projection.ev("(()=>{const d=document.querySelector('#mirror-frame').contentDocument,e=d.querySelector('.hoverlayer .hovertext'),r=e.getBoundingClientRect();return r.width>0&&r.height>0&&r.top>=0&&r.bottom<=d.defaultView.innerHeight&&d.defaultView.getComputedStyle(e.closest('svg')).position==='absolute'})()"),'datatip outside visible plot');
    await shot(projection,'apresentador-datatip');
    await projection.cdp('Input.dispatchMouseEvent',{type:'mouseMoved',x:15,y:20});
    await wait(() => projection.ev("!document.querySelector('#mirror-frame').contentDocument.querySelector('.hoverlayer .hovertext')"),'datatip hidden on leave');
  });
  await check('ponteiro do professor desaparece ao sair da janela ou aba e volta apenas ao mover', async () => {
    await teacher.cdp('Page.bringToFront');
    const visible = () => projection.ev("window.__presenter.snapshot().state.mirror.cursor.visible");
    const move = () => teacher.ev("document.querySelector('#panel-editor').dispatchEvent(new PointerEvent('pointermove',{bubbles:true,clientX:400,clientY:250}));true");
    await move(); await wait(visible,'ponteiro do professor');
    await teacher.ev("window.dispatchEvent(new Event('blur'));true");
    await wait(async () => !(await visible()),'ponteiro oculto sem foco');
    await teacher.ev("window.dispatchEvent(new Event('focus'));true");
    assert(!(await visible()),'ponteiro reapareceu sem movimento');
    await move(); await wait(visible,'retorno do ponteiro');
    await teacher.ev("document.dispatchEvent(new Event('visibilitychange'));true");
    await wait(async () => !(await visible()),'ponteiro oculto ao trocar aba');
    assert(await projection.ev("!!document.querySelector('#mirror-frame').contentDocument.querySelector('#panel-editor')"),'aplicativo sumiu com o ponteiro');
  });
  await check('ferramentas só com ícones, contraste no hover e seletor compacto de cores', async () => {
    await projection.cdp('Page.bringToFront');
    assert(await projection.ev("(()=>{const b=document.querySelector('.presenter-bar').getBoundingClientRect(),t=document.querySelector('#annotation-toolbar').getBoundingClientRect(),s=document.querySelector('#status').getBoundingClientRect();return b.height<65&&t.y<b.bottom&&Math.abs((t.y+t.height/2)-(s.y+s.height/2))<2})()"), 'ferramentas fora da linha de status');
    assert(await projection.ev("[...document.querySelectorAll('[data-annotation-action]')].every(b=>!b.textContent.trim() && b.querySelector('svg') && b.getAttribute('aria-label') && b.title)"), 'ícone ou nome acessível ausente');
    const normal = await projection.ev("getComputedStyle(document.querySelector('[data-annotation-action=line]')).color");
    const rect = await projection.ev("(()=>{const r=document.querySelector('[data-annotation-action=line]').getBoundingClientRect();return {x:r.x+r.width/2,y:r.y+r.height/2}})()");
    await projection.cdp('Input.dispatchMouseEvent', {type:'mouseMoved',...rect}); await sleep(160);
    const hover = await projection.ev("getComputedStyle(document.querySelector('[data-annotation-action=line]')).color");
    assert(normal !== hover, `contraste não mudou: ${normal}`);
    await projection.ev("document.querySelector('[data-palette-toggle=active]').click();true");
    assert(await projection.ev("document.querySelectorAll('.presenter-palette-panel:not([hidden])').length===1 && document.querySelector('.presenter-palette-panel:not([hidden])').querySelectorAll('.presenter-annotation-color').length===7"), 'menu de cores');
    await shot(projection, 'apresentador-menu-cores');
    await projection.ev("document.querySelectorAll('.presenter-palette-panel:not([hidden]) .presenter-annotation-color')[1].click();true");
    await wait(() => teacher.ev("window.__presenterHost.snapshot().state.toolPrefs.ink==='#22c55e'"), 'cor da sessão');
  });
  await check('cliente de outra sessão não recebe conteúdo', async () => {
    const isolatedTarget = await json(`/json/new?${encodeURIComponent(`${base}/experiments/scripts/presenter.html?session=${'f'.repeat(32)}`)}`, {method:'PUT'});
    const isolated = await connect(isolatedTarget);
    await wait(() => isolated.ev('!!window.__presenter'), 'cliente isolado'); await sleep(600);
    const s = await isolated.ev('window.__presenter.snapshot()');
    assert(!s.state && s.status !== 'connected', 'sessão diferente recebeu dados');
    await json(`/json/close/${isolatedTarget.id}`);
  });
  await check('app completo fixo e tela cheia com icone acessivel', async () => {
    assert(await projection.ev("!document.querySelector('#layout') && !document.querySelector('#font') && !document.querySelector('#console-toggle') && !!document.querySelector('#fullscreen svg') && !document.querySelector('#fullscreen').textContent.trim() && document.querySelector('#fullscreen').title && document.querySelector('#fullscreen').getAttribute('aria-label')"), 'controles antigos ou botao sem icone');
  });
  await check('desenho por ponteiro real sincroniza anotação', async () => {
    await projection.cdp('Page.bringToFront');
    await projection.ev("[...document.querySelectorAll('#annotation-toolbar button')].find(b=>b.getAttribute('aria-label')==='Linha').click();true");
    const rect = await projection.ev("(()=>{const r=document.querySelector('.presenter-annotation-surface').getBoundingClientRect();return {x:r.x,y:r.y,w:r.width,h:r.height}})()");
    const x = rect.x + rect.w * .3, y = rect.y + rect.h * .3;
    await projection.cdp('Input.dispatchMouseEvent', {type:'mousePressed', x, y, button:'left', buttons:1, clickCount:1});
    await projection.cdp('Input.dispatchMouseEvent', {type:'mouseMoved', x:x+80, y:y+50, button:'left', buttons:1});
    await projection.cdp('Input.dispatchMouseEvent', {type:'mouseReleased', x:x+80, y:y+50, button:'left', buttons:0, clickCount:1});
    await wait(() => teacher.ev("(()=>{const s=window.__presenterHost.snapshot().state;return s?.annotations?.[s.annotationContext]?.some(a=>a.type==='line')})()"), 'anotação no professor');
    await wait(() => audience.ev("!!document.querySelector('.presenter-annotation-surface path')"),'audience annotations');
    assert(await projection.ev("!!document.querySelector('.presenter-annotation-surface path')"), 'traço SVG ausente');
  });
  await check('texto por teclado', async () => {
    await projection.ev("[...document.querySelectorAll('#annotation-toolbar button')].find(b=>b.getAttribute('aria-label')==='Texto').click();true");
    const r = await projection.ev("(()=>{const r=document.querySelector('.presenter-annotation-surface').getBoundingClientRect();return {x:r.x,y:r.y,w:r.width,h:r.height}})()");
    const x=r.x+r.w*.5, y=r.y+r.h*.5;
    await projection.cdp('Input.dispatchMouseEvent', {type:'mousePressed', x, y, button:'left', buttons:1, clickCount:1});
    await projection.cdp('Input.dispatchMouseEvent', {type:'mouseReleased', x, y, button:'left', buttons:0, clickCount:1});
    await wait(() => projection.ev("!!document.querySelector('.presenter-annotation-text')"), 'campo de texto');
    await projection.cdp('Input.insertText', {text:'Exemplo de aula'});
    await projection.cdp('Emulation.setDeviceMetricsOverride',{width:1500,height:850,deviceScaleFactor:1,mobile:false});
    await wait(() => projection.ev("document.querySelector('.presenter-annotation-text')?.textContent==='Exemplo de aula' && document.activeElement===document.querySelector('.presenter-annotation-text')"),'draft after resize');
    await projection.cdp('Emulation.setDeviceMetricsOverride',{width:1366,height:768,deviceScaleFactor:1,mobile:false});
    await shot(projection,'anotacoes-texto-editando');
    for (const size of [32,44,24,32]) {
      await projection.ev(`document.querySelector('[data-annotation-action=size]').click();document.querySelector('.s-size-options:not([hidden]) [data-size-value="${size}"]').click();true`);
      await wait(() => projection.ev(`getComputedStyle(document.querySelector('.presenter-annotation-text')).fontSize==='${size}px'`),'text draft size');
      await wait(() => teacher.ev(`window.__presenterHost.snapshot().state.toolPrefs.textSize===${size}`),'shared text size');
    }
    beforeText = await projection.ev("(()=>{const e=document.querySelector('.presenter-annotation-text'),r=e.getBoundingClientRect(),c=getComputedStyle(e);return {x:r.x,y:r.y,font:c.font,color:c.color}})()");

    await projection.cdp('Input.dispatchKeyEvent', {type:'keyDown', key:'Enter', code:'Enter', windowsVirtualKeyCode:13, nativeVirtualKeyCode:13});
    await projection.cdp('Input.dispatchKeyEvent', {type:'keyUp', key:'Enter', code:'Enter', windowsVirtualKeyCode:13, nativeVirtualKeyCode:13});
    await wait(() => teacher.ev("(()=>{const s=window.__presenterHost.snapshot().state;return s?.annotations?.[s.annotationContext]?.some(a=>a.type==='text' && a.text==='Exemplo de aula')})()"), 'texto no professor');
  });
  await check('text has final appearance and survives resizing all three windows', async () => {
    const saved = await projection.ev("(()=>{const e=[...document.querySelectorAll('.presenter-annotation-label')].find(e=>e.textContent==='Exemplo de aula'),r=e.getBoundingClientRect(),c=getComputedStyle(e);return {x:r.x,y:r.y,font:c.font,color:c.color}})()");
    assert(saved.font.includes('32px'),'large text size lost');
    assert(Math.abs(saved.x-beforeText.x)<.5 && Math.abs(saved.y-beforeText.y)<.5 && saved.font===beforeText.font && saved.color===beforeText.color,'text moved or changed style on commit');
    const context = await teacher.ev('window.__presenterHost.snapshot().state.annotationContext');
    for (const page of [projection,audience,teacher]) {
      await page.cdp('Emulation.setDeviceMetricsOverride',{width:1500,height:850,deviceScaleFactor:1,mobile:false});
      await wait(() => teacher.ev(`(()=>{const s=window.__presenterHost.snapshot().state;return s.annotationContext===${JSON.stringify(context)}&&s.annotations[s.annotationContext]?.some(a=>a.text==='Exemplo de aula')})()`),'text after window resize');
      await page.cdp('Emulation.setDeviceMetricsOverride',{width:1366,height:768,deviceScaleFactor:1,mobile:false});
    }
    await wait(() => audience.ev("[...document.querySelectorAll('.presenter-annotation-label')].some(e=>e.textContent==='Exemplo de aula')"),'text on audience after resize');
    await wait(() => projection.ev("window.__presenter.snapshot().state.mirror.width===1366"),'restored source viewport');
    await shot(projection,'anotacoes-texto');
  });
  await check('one seven-color palette remembers each tool color', async () => {
    for (const [tool,index] of [['pen',5],['line',1],['highlight',3],['text',6]]) {
      await projection.ev(`document.querySelector('[data-annotation-action=${tool}]').click();document.querySelector('[data-palette-toggle=active]').click();document.querySelectorAll('.presenter-annotation-color')[${index}].click();true`);
      await wait(() => teacher.ev(`window.__presenterHost.snapshot().state.toolPrefs.colors.${tool}===${JSON.stringify(['#facc15','#22c55e','#38bdf8','#f472b6','#ef4444','#000000','#ffffff'][index])}`),'stored tool color');
    }
    for (const [tool,color] of [['pen','#000000'],['text','#ffffff'],['highlight','#f472b6'],['line','#22c55e']]) {
      await projection.ev(`document.querySelector('[data-annotation-action=${tool}]').click();true`);
      await wait(() => projection.ev(`document.querySelector('[data-palette-toggle=active]').style.getPropertyValue('--annotation-selected-color')===${JSON.stringify(color)}`),'remembered tool color');
    }
    assert(await projection.ev("document.querySelectorAll('.presenter-annotation-palette').length===1 && document.querySelectorAll('.presenter-annotation-color').length===7"),'palette count');
  });
  await check('caneta, marca-texto, seta e caixa; seletor unico de cinco cores', async () => {
    await projection.cdp('Page.bringToFront');
    for (const [label, type] of [['Caneta', 'pen'], ['Marca-texto', 'highlight'], ['Seta', 'arrow'], ['Caixa', 'box'], ['C\u00edrculo', 'circle']]) {
      await projection.ev(`[...document.querySelectorAll('#annotation-toolbar button')].find(b=>b.getAttribute('aria-label')===${JSON.stringify(label)}).click();true`);
      await wait(() => projection.ev(`window.__presenter.snapshot().state.toolPrefs.tool===${JSON.stringify(type)}`),'tool acknowledgement');
      const r = await projection.ev("(()=>{const r=document.querySelector('.presenter-annotation-surface').getBoundingClientRect();return {x:r.x,y:r.y,w:r.width,h:r.height}})()");
      const x=r.x+r.w*.15, y=r.y+r.h*.65;
      await projection.cdp('Input.dispatchMouseEvent', { type:'mousePressed', x, y, button:'left', buttons:1, clickCount:1 });
      await projection.cdp('Input.dispatchMouseEvent', { type:'mouseMoved', x:x+100, y:y+35, button:'left', buttons:1 });
      await projection.cdp('Input.dispatchMouseEvent', { type:'mouseReleased', x:x+100, y:y+35, button:'left', buttons:0, clickCount:1 });
      await wait(() => teacher.ev(`(()=>{const s=window.__presenterHost.snapshot().state;return s.annotations[s.annotationContext]?.some(a=>a.type===${JSON.stringify(type)})})()`), type);
    }
    assert(await projection.ev("document.querySelectorAll('.presenter-annotation-palette').length===1 && [...document.querySelectorAll('.presenter-annotation-palette')].every(p=>p.querySelectorAll('.presenter-annotation-color').length===7)"), 'paletas');
    assert(await projection.ev("document.querySelector('[data-annotation-action=box]').nextElementSibling.dataset.annotationAction==='circle' && !!document.querySelector('.presenter-annotation-surface circle[fill=none]')"),'circle order and drawing');
    assert(await projection.ev("!!document.querySelector('.presenter-annotation-surface rect[rx][fill=none]')"), 'caixa arredondada sem preenchimento');
  });
  await check('eraser deletes individual strokes and text; shared undo restores each item', async () => {
    await projection.cdp('Page.bringToFront');
    await projection.ev("document.querySelector('[data-annotation-action=eraser]').click();true");
    await wait(()=>projection.ev("window.__presenter.snapshot().state.toolPrefs.tool==='eraser'"),'eraser acknowledgement');
    assert(await projection.ev("document.querySelector('[data-annotation-action=eraser]').nextElementSibling.dataset.annotationAction==='undo'"),'eraser order');
    const before=await teacher.ev('JSON.stringify(window.__presenterHost.snapshot().state.annotations.screen)');
    for (const type of ['text','circle','pen']) {
      const point=await projection.ev(`(()=>{const s=window.__presenter.snapshot().state.annotations.screen,i=s.findIndex(a=>a.type===${JSON.stringify(type)}),e=document.querySelector('[data-annotation-index="'+i+'"]');if(!e)throw Error('missing annotation');let x,y;if(s[i].type==='text'){const r=e.firstElementChild.getBoundingClientRect();x=r.left+Math.min(r.width/2,10);y=r.top+r.height/2;}else{let p;if(s[i].type==='circle'){p={x:+e.getAttribute('cx')+(+e.getAttribute('r')),y:+e.getAttribute('cy')};}else{p={x:s[i].points[0].x*1600,y:s[i].points[0].y*900};}const r=document.querySelector('.presenter-annotation-surface').getBoundingClientRect();x=r.left+p.x*r.width/1600;y=r.top+p.y*r.height/900;}const target=document.elementFromPoint(x,y).closest('[data-annotation-index]');return {x,y,index:target?+target.dataset.annotationIndex:-1};})()`);
      assert(point.index>=0,'eraser hit area missing');
      const list=JSON.parse(before), expected=JSON.stringify(list.filter((_,i)=>i!==point.index));
      await projection.cdp('Input.dispatchMouseEvent',{type:'mousePressed',x:point.x,y:point.y,button:'left',buttons:1,clickCount:1});
      await projection.cdp('Input.dispatchMouseEvent',{type:'mouseReleased',x:point.x,y:point.y,button:'left',buttons:0,clickCount:1});
      await wait(()=>audience.ev(`JSON.stringify(window.__presenter.snapshot().state.annotations.screen)===${JSON.stringify(expected)}`),'single deletion in mirror');
      await projection.ev("document.querySelector('[data-annotation-action=undo]').click();true");
      await wait(()=>projection.ev(`JSON.stringify(window.__presenter.snapshot().state.annotations.screen)===${JSON.stringify(before)}`),'undo deletion');
    }
    await shot(projection,'borracha-anotacoes');
  });
  await check('eraser works through the embedded annotation screen with real mouse input', async () => {
    await teacher.cdp('Page.bringToFront');
    await teacher.ev('window.__presenterHost.preview();true');
    await wait(()=>teacher.ev("document.querySelector('#presenter-preview iframe')?.contentWindow?.__presenter?.snapshot().status==='connected'"),'embedded preview connected');
    await teacher.ev("document.querySelector('#presenter-preview iframe').contentDocument.querySelector('[data-annotation-action=eraser]').click();true");
    await wait(()=>teacher.ev("document.querySelector('#presenter-preview iframe').contentWindow.__presenter.snapshot().state.toolPrefs.tool==='eraser'"),'embedded eraser selected');
    const before=await teacher.ev('window.__presenterHost.snapshot().state.annotations.screen');
    const hit=await teacher.ev("(()=>{const f=document.querySelector('#presenter-preview iframe'),d=f.contentDocument,p=d.querySelector('.presenter-annotation-surface'),r=p.getBoundingClientRect(),s=f.contentWindow.__presenter.snapshot().state.annotations.screen,i=s.findIndex(a=>a.type==='line'),a=s[i],x=r.left+(a.points[0].x+a.points[1].x)/2*r.width,y=r.top+(a.points[0].y+a.points[1].y)/2*r.height,e=d.elementFromPoint(x,y)?.closest('[data-annotation-index]'),fr=f.getBoundingClientRect();return {x:fr.left+x,y:fr.top+y,index:e?+e.dataset.annotationIndex:-1}})()");
    assert(hit.index>=0,'embedded hit area missing');
    await teacher.cdp('Input.dispatchMouseEvent',{type:'mousePressed',x:hit.x,y:hit.y,button:'left',buttons:1,clickCount:1});
    await teacher.cdp('Input.dispatchMouseEvent',{type:'mouseReleased',x:hit.x,y:hit.y,button:'left',buttons:0,clickCount:1});
    const expected=JSON.stringify(before.filter((_,i)=>i!==hit.index));
    await wait(()=>audience.ev(`JSON.stringify(window.__presenter.snapshot().state.annotations.screen)===${JSON.stringify(expected)}`),'embedded deletion mirrored');
    await teacher.ev("document.querySelector('#presenter-preview iframe').contentDocument.querySelector('[data-annotation-action=undo]').click();true");
    await wait(()=>teacher.ev(`JSON.stringify(window.__presenterHost.snapshot().state.annotations.screen)===${JSON.stringify(JSON.stringify(before))}`),'embedded undo');
    await teacher.ev("document.querySelector('#presenter-preview').close();true");
  });
  await check('limpar e desfazer usam histórico do professor', async () => {
    const count = await teacher.ev("(()=>{const s=window.__presenterHost.snapshot().state;return s.annotations[s.annotationContext].length})()");
    await projection.ev("[...document.querySelectorAll('#annotation-toolbar button')].find(b=>b.getAttribute('aria-label')==='Limpar anotações').click();true");
    await wait(() => teacher.ev("(()=>{const s=window.__presenterHost.snapshot().state;return s.annotations[s.annotationContext].length===0})()"), 'limpeza');
    await projection.ev("[...document.querySelectorAll('#annotation-toolbar button')].find(b=>b.getAttribute('aria-label')==='Desfazer').click();true");
    await wait(() => teacher.ev(`(()=>{const s=window.__presenterHost.snapshot().state;return s.annotations[s.annotationContext].length===${count}})()`), 'desfazer limpeza');
  });
  await check('ponteiro chega ao professor sem alterar anotações', async () => {
    await projection.ev("[...document.querySelectorAll('#annotation-toolbar button')].find(b=>b.getAttribute('aria-label')==='Ponteiro').click();true");
    const r = await projection.ev("(()=>{const r=document.querySelector('.presenter-annotation-surface').getBoundingClientRect();return {x:r.x,y:r.y,w:r.width,h:r.height}})()");
    await projection.cdp('Input.dispatchMouseEvent', { type:'mouseMoved', x:r.x+r.w*.4, y:r.y+r.h*.4 });
    await wait(() => teacher.ev("!!window.__presenterHost.snapshot().state.pointer"), 'ponteiro compartilhado');
  });
  await check('preview sincronizada', async () => {
    await teacher.ev('window.__presenterHost.preview(); true');
    await wait(() => teacher.ev("!!document.querySelector('#presenter-preview iframe')?.contentWindow?.__presenter"), 'preview');
    await wait(() => teacher.ev("document.querySelector('#presenter-preview iframe').contentWindow.__presenter.snapshot().status==='connected'"), 'sincronizacao preview');
    const snap = await teacher.ev("document.querySelector('#presenter-preview iframe').contentWindow.__presenter.snapshot()");
    assert(snap.preview && snap.state.annotations[snap.state.annotationContext]?.some(a => a.type === 'line'), 'preview sem traco');
  });
  await check('fechar e reabrir preserva sessão e anotações', async () => {
    const before = await teacher.ev('window.__presenterHost.snapshot().state');
    await teacher.ev('window.__presenterHost.close(); true');
    await teacher.ev('window.__presenterHost.open(); true');
    const reopened = await wait(async () => (await json('/json/list')).find(t => t.type === 'page' && t.url.includes('presenter.html') && t.url.includes(host.session) && t.id !== target.id && !t.url.includes('preview=1')), 'reabertura');
    const again = await connect(reopened);
    await wait(() => again.ev("window.__presenter?.snapshot().status==='connected'"), 'ressincronização');
    const after = await again.ev('window.__presenter.snapshot().state');
    assert(JSON.stringify(after.annotations[before.annotationContext]) === JSON.stringify(before.annotations[before.annotationContext]), 'anotações não preservadas');
  });
  const currentTarget = (await json('/json/list')).find(t => t.type === 'page' && t.url.includes('presenter.html') && t.url.includes(host.session) && !t.url.includes('preview=1'));
  const current = await connect(currentTarget);
  await check('desfazer na prévia sincroniza com a projeção', async () => {
    const before = await teacher.ev("(()=>{const s=window.__presenterHost.snapshot().state;return s.annotations[s.annotationContext].length})()");
    await teacher.ev("[...document.querySelector('#presenter-preview iframe').contentDocument.querySelectorAll('#annotation-toolbar button')].find(b=>b.getAttribute('aria-label')==='Desfazer').click();true");
    await wait(() => current.ev(`(()=>{const s=window.__presenter.snapshot().state;return s.annotations[s.annotationContext].length===${before - 1}})()`), 'desfazer compartilhado');
  });
  await check('zoom 2-D do professor chega à figura projetada', async () => {
    await teacher.ev("document.querySelector('#presenter-preview').close(); true");
    await teacher.ev("window.Plotly.relayout(window.__figs.plotDiv(),{'xaxis.range':[0.2,0.7]});true");
    await wait(() => current.ev("(()=>{const r=window.__presenter.snapshot().state.figure?.view?.ranges?.[0]?.x;return r && Math.abs(r[0]-.2)<1e-8 && Math.abs(r[1]-.7)<1e-8})()"), 'enquadramento');
  });
  await check('editing, scrolling and changing tabs preserve the screen overlay', async () => {
    const before=await current.ev('window.__presenter.snapshot().state');
    const overlay=JSON.stringify(before.annotations[before.annotationContext]);
    assert(before.annotations[before.annotationContext].length>0,'empty test overlay');
    const source = Array.from({length:150}, (_,i)=>`x${i} = ${i}; % comentário`).join('\n');
    await teacher.ev(`(async()=>{const {EditorView}=await import('/assets/vendor/codemirror/index.js'); const v=EditorView.findFromDOM(document.querySelector('#cm-host').shadowRoot.querySelector('.cm-editor')); v.dispatch({changes:{from:0,to:v.state.doc.length,insert:${JSON.stringify(source)}},selection:{anchor:1200,head:1210},effects:EditorView.scrollIntoView(1200,{y:'start'})});return true})()`);
    await wait(() => current.ev(`window.__presenter.snapshot().state.document.text===${JSON.stringify(source)}`), 'texto atualizado');
    await wait(() => current.ev("window.__presenter.snapshot().state.document.scroll.anchor>0"), 'rolagem atualizada');
    const state = await current.ev('window.__presenter.snapshot().state');
    assert(state.document.selections[0].anchor===1200 && state.annotationContext===before.annotationContext && JSON.stringify(state.annotations[state.annotationContext])===overlay, 'selection or overlay changed');
    const scroll = await current.ev("document.querySelector('#mirror-frame').contentDocument.querySelector('#cm-host').shadowRoot.querySelector('.cm-scroller').scrollTop");
    const sourceScroll = await teacher.ev("document.querySelector('#cm-host').shadowRoot.querySelector('.cm-scroller').scrollTop");
    assert(Math.abs(scroll-sourceScroll)<2, `scroll ${scroll}/${sourceScroll}`);
    await teacher.ev("document.querySelector('#tab-add').click();true");
    await wait(()=>current.ev(`window.__presenter.snapshot().state.document.id!==${JSON.stringify(before.document.id)}`),'new script tab');
    assert(await current.ev(`(()=>{const s=window.__presenter.snapshot().state;return s.annotationContext===${JSON.stringify(before.annotationContext)}&&JSON.stringify(s.annotations[s.annotationContext])===${JSON.stringify(overlay)}})()`),'tab change hid annotations');
    await projection.ev("document.querySelector('[data-annotation-action=clear]').click();true");
    await wait(()=>current.ev("window.__presenter.snapshot().state.annotations.screen.length===0"),'manual clear after editing');
    await projection.ev("document.querySelector('[data-annotation-action=undo]').click();true");
    await wait(()=>current.ev(`JSON.stringify(window.__presenter.snapshot().state.annotations.screen)===${JSON.stringify(overlay)}`),'undo after editing');
    await shot(current,'transparencia-apos-edicao');

  });
  await check('merged rlocus datatip parameters and characteristics appear in the mirror', async () => {
    const source='G=tf(1,[1 2 0]); rlocus(G,[0 1 4]);';
    await teacher.cdp('Page.bringToFront');
    await teacher.ev(`(async()=>{const {EditorView}=await import('/assets/vendor/codemirror/index.js');const v=EditorView.findFromDOM(document.querySelector('#cm-host').shadowRoot.querySelector('.cm-editor'));v.dispatch({changes:{from:0,to:v.state.doc.length,insert:${JSON.stringify(source)}}});return true})()`);
    await teacher.ev("document.querySelector('#run').click();true");
    await wait(()=>teacher.ev("window.__figs.plotDiv()?.data?.[0]?.customdata?.[2]?.includes('K: 4')"),'rlocus metadata');
    await teacher.ev("window.Plotly.Fx.hover(window.__figs.plotDiv(),[{curveNumber:0,pointNumber:2}]);true");
    await wait(()=>current.ev("(()=>{const t=document.querySelector('#mirror-frame').contentDocument.querySelector('.hoverlayer')?.textContent||'';return t.includes('K: 4')&&t.includes('Overshoot (2nd order)')})()"),'mirrored control characteristics');
    await teacher.ev("(()=>{const v=window.__figs.plotView(),t=v.div.data[0];v.addPin(0,t.x[2],t.y[2],'left',0,2);return true})()");
    await wait(()=>current.ev("[...document.querySelector('#mirror-frame').contentDocument.querySelectorAll('.annotation-text')].some(e=>e.textContent.includes('K: 4'))"),'mirrored parametric pin');
    const bode='G=tf(2,[1 1]); bode(G,[1 2 3]);';
    await teacher.ev(`(async()=>{const {EditorView}=await import('/assets/vendor/codemirror/index.js');const v=EditorView.findFromDOM(document.querySelector('#cm-host').shadowRoot.querySelector('.cm-editor'));v.dispatch({changes:{from:0,to:v.state.doc.length,insert:${JSON.stringify(bode)}}});return true})()`);
    await teacher.ev("document.querySelector('#run').click();true");
    await wait(()=>teacher.ev("window.__figs.plotDiv()?.data?.[0]?.customdata?.[0]?.includes('Linear gain: 1.41421')"),'Bode metadata');
    await teacher.ev("window.Plotly.Fx.hover(window.__figs.plotDiv(),[{curveNumber:0,pointNumber:0}]);true");
    await wait(()=>current.ev("document.querySelector('#mirror-frame').contentDocument.querySelector('.hoverlayer')?.textContent.includes('Linear gain: 1.41421')"),'mirrored Bode linear gain');

  });
  await check('tema e idiomas da projeção seguem o professor', async () => {
    await teacher.ev("document.documentElement.dataset.theme='dark';true");
    await wait(() => current.ev("document.documentElement.dataset.theme==='dark'"), 'tema escuro');
    for (const lang of ['en','es','pt-BR']) {
      await teacher.ev(`document.querySelector('#language').value=${JSON.stringify(lang)};document.querySelector('#language').dispatchEvent(new Event('change'));true`);
      await wait(() => current.ev(`document.documentElement.lang===${JSON.stringify(lang)}`), lang);
      assert(await current.ev("!document.querySelector('#annotation-toolbar').textContent.includes('undefined')"), 'tradução incompleta');
    }
    await shot(current, 'apresentador-escuro');
  });
  await check('figura 3-D e câmera do professor são espelhadas', async () => {
    const originalOverlay=await current.ev('JSON.stringify(window.__presenter.snapshot().state.annotations)');
    await teacher.cdp('Page.bringToFront');
    const source = 't=0:0.1:1; figure(2); plot3(t,t.^2,t.^3);';
    await teacher.ev(`(async()=>{const {EditorView}=await import('/assets/vendor/codemirror/index.js'); const v=EditorView.findFromDOM(document.querySelector('#cm-host').shadowRoot.querySelector('.cm-editor')); v.dispatch({changes:{from:0,to:v.state.doc.length,insert:${JSON.stringify(source)}}});return true})()`);
    await teacher.ev("document.querySelector('#run').click();true");
    await wait(() => current.ev("window.__presenter.snapshot().state.figure?.id===2 && !!document.querySelector('#mirror-frame').contentDocument.querySelector('.s-fig3d svg')"), 'figura 3-D');
    await teacher.ev("window.__figs.plotView().cams.set(0,{az:30,el:20,zoom:1.5}); window.__figs.redraw(); true");
    await wait(() => current.ev("(()=>{const c=window.__presenter.snapshot().state.figure?.view?.cameras?.[0]?.camera;return c && c.az===30 && c.el===20 && c.zoom===1.5})()"), 'câmera espelhada');
    await projection.ev("document.querySelector('[data-annotation-action=pointer]').click();true");
    const hit = await wait(() => teacher.ev("(()=>{const v=window.__figs.plotView().cells.find(c=>c.view).view,p=v.project(.5,.25,.125),r=v.el.getBoundingClientRect();return p&&{x:r.left+p[0],y:r.top+p[1]}})()"),'render da cena 3-D');
    await projection.cdp('Page.bringToFront');
    const point = await projection.ev(`(()=>{const r=document.querySelector('.presenter-annotation-surface').getBoundingClientRect(),m=window.__presenter.snapshot().state.mirror;return {x:r.left+r.width*${hit.x}/m.width,y:r.top+r.height*${hit.y}/m.height}})()`);
    await projection.cdp('Input.dispatchMouseEvent',{type:'mouseMoved',...point});
    await wait(() => current.ev("(()=>{const d=document.querySelector('#mirror-frame').contentDocument,e=d.querySelector('.s-fig3d-tip');return e&&!e.hidden&&e.getBoundingClientRect().width>0})()"),'datatip 3-D na projeção');
    assert(await current.ev(`JSON.stringify(window.__presenter.snapshot().state.annotations)===${JSON.stringify(originalOverlay)}`),'execution or new figure changed overlay');
    await shot(current, 'apresentador-3d');
  });
  await check('expanded figures panel keeps every tab and is mirrored with its view state', async () => {
    await teacher.cdp('Page.bringToFront');
    const annotations = await current.ev('JSON.stringify(window.__presenter.snapshot().state.annotations)');
    const source = Array.from({length:7}, (_,i)=>`figure(${i+1}); plot([0 1 2],[0 ${i+1} 0]);`).join('\n');
    await teacher.ev(`(async()=>{const {EditorView}=await import('/assets/vendor/codemirror/index.js');const v=EditorView.findFromDOM(document.querySelector('#cm-host').shadowRoot.querySelector('.cm-editor'));v.dispatch({changes:{from:0,to:v.state.doc.length,insert:${JSON.stringify(source)}}});return true})()`);
    await teacher.ev("document.querySelector('#run').click();true");
    await wait(()=>teacher.ev("!document.querySelector('#run').disabled && window.__figs.snapshot().figures.length===7 && window.__figs.plotDiv()?.data?.[0]?.y?.[1]===7"),'seven figures');
    await teacher.ev("window.Plotly.relayout(window.__figs.plotDiv(),{'xaxis.range':[.2,1.2]});window.__panelBefore=document.querySelector('#panel-figures');window.__plotBefore=window.__figs.plotDiv();window.__figs.plotView().addPin(0,1,7,'left',0,1);true");
    assert(await teacher.ev("(()=>{const b=document.querySelector('#fig-expand').getBoundingClientRect(),t=document.querySelector('.s-fig-tabs').getBoundingClientRect();return b.width<=36&&Math.abs((b.top+b.height/2)-(t.top+t.height/2))<3&&b.left>=t.right-1})()"),'small pinned icon beside tabs');
    await teacher.ev("document.querySelector('#fig-expand').click();true");
    await wait(()=>current.ev("document.querySelector('#mirror-frame').contentDocument.querySelectorAll('.s-fig-overlay .s-fig-tab').length===7"),'expanded tabs in audience mirror');
    assert(await teacher.ev("document.querySelector('.s-fig-overlay #panel-figures')===window.__panelBefore && window.__figs.plotDiv()===window.__plotBefore && document.querySelector('#fig-expand').getAttribute('aria-expanded')==='true'"),'panel or plot replaced');
    await teacher.ev("window.__figs.select(2);true");
    await wait(()=>current.ev("document.querySelector('#mirror-frame').contentDocument.querySelector('.s-fig-overlay .s-fig-tab[aria-selected=true]')?.dataset.fig==='2'"),'expanded tab selection mirrored');
    await teacher.ev("window.__figs.select(7);true");
    await wait(()=>teacher.ev("window.__figs.plotDiv()?._fullLayout?.xaxis.range[0]===.2"),'zoom preserved after tab switch');
    assert(await teacher.ev("window.__figs.snapshot().figures.find(f=>f.id===7).pins.length===1"),'pin lost');
    assert(await current.ev(`JSON.stringify(window.__presenter.snapshot().state.annotations)===${JSON.stringify(annotations)}`),'screen annotations moved');
    await wait(()=>current.ev("document.querySelector('#mirror-frame').contentDocument.querySelector('.s-fig-overlay .s-fig-tab[aria-selected=true]')?.dataset.fig==='7'"),'return to active tab in mirror');
    await wait(()=>teacher.ev("(()=>{const p=window.__figs.plotDiv(),s=p.querySelector('svg.main-svg');return s&&s.getBoundingClientRect().width>p.getBoundingClientRect().width*.9})()"),'selected plot fills expanded panel');
    await wait(()=>current.ev("(()=>{const p=document.querySelector('#mirror-frame').contentDocument.querySelector('.s-fig-overlay .s-fig-plot:not([hidden])'),s=p?.querySelector('svg.main-svg');return s&&s.getBoundingClientRect().width>p.getBoundingClientRect().width*.9})()"),'expanded plot size in mirror');
    await shot(current,'painel-figuras-ampliado');
    await teacher.ev("window.__figs.closeFigures([7]);true");
    await wait(()=>teacher.ev("window.__figs.snapshot().figures.length===6 && !!document.querySelector('.s-fig-overlay')"),'close active figure keeps panel expanded');
    await teacher.ev("window.__figs.openOverlay(2);true");
    assert(await teacher.ev("window.__figs.snapshot().active===2"),'context expansion did not select target');
    await teacher.cdp('Input.dispatchKeyEvent',{type:'keyDown',key:'Escape',code:'Escape',windowsVirtualKeyCode:27});
    await teacher.cdp('Input.dispatchKeyEvent',{type:'keyUp',key:'Escape',code:'Escape',windowsVirtualKeyCode:27});
    await wait(()=>current.ev("!document.querySelector('#mirror-frame').contentDocument.querySelector('.s-fig-overlay')"),'restored panel in mirror');
    assert(await teacher.ev("document.querySelector('.s-right>#panel-figures')===window.__panelBefore && !document.querySelector('.s-fig-placeholder')"),'original layout not restored');
    await teacher.ev("window.__figs.openOverlay();document.querySelector('#run').click();true");
    await wait(()=>teacher.ev("!document.querySelector('#run').disabled && window.__figs.snapshot().figures.length===7 && !!document.querySelector('.s-fig-overlay')"),'execution updates expanded panel');
    await teacher.ev("window.__figs.closeFigures(window.__figs.snapshot().figures.map(f=>f.id));true");
    await wait(()=>teacher.ev("!document.querySelector('.s-fig-overlay') && !window.__figs.snapshot().figures.length"),'last figure restores panel');
  });
  await check('CSP sem violações no professor e projeção', async () => {
    const csp = await teacher.ev('window.__csp');
    const errors = [...teacher.events, ...projection.events].filter(e => e.method === 'Log.entryAdded' && /content security policy/i.test(e.params.entry.text));
    assert(!csp.length && !errors.length, JSON.stringify({csp, errors}));
  });
  await check('session reload keeps preferences; embedded symbol commands open and close windows', async () => {
    const prefs = await teacher.ev('window.__presenterHost.snapshot().state.toolPrefs');
    await teacher.ev('window.__reloadProbe=true;true');
    await teacher.cdp('Page.reload');
    await wait(() => teacher.ev("!window.__reloadProbe && document.body?.dataset.ready==='1' && !!window.__presenterHost"),'reloaded EEVL Scripts');
    assert(await teacher.ev("!!document.querySelector('#presenter-btn svg') && !document.querySelector('#presenter-btn').textContent.trim() && document.querySelector('#presenter-btn').title==='Modo do apresentador'"),'presenter button icon');
    await teacher.ev("document.querySelector('#presenter-btn').click();true");
    assert(JSON.stringify(await teacher.ev('window.__presenterHost.snapshot().state.toolPrefs'))===JSON.stringify(prefs),'preferences lost on reload');
    await wait(() => teacher.ev("document.querySelector('#presenter-preview iframe').contentDocument?.querySelectorAll('[data-presenter-command]').length===3"),'embedded command buttons');
    assert(await teacher.ev("getComputedStyle(document.querySelector('.s-presenter-controls')).display==='none' && document.querySelector('#presenter-preview iframe').getBoundingClientRect().top-document.querySelector('#presenter-preview').getBoundingClientRect().top<6"),'extra dialog header height');
    await shot(teacher,'tela-anotacoes-compacta');
    assert(await teacher.ev("(()=>{const d=document.querySelector('#presenter-preview iframe').contentDocument,l=d.querySelector('.presenter-left-controls'),r=d.querySelector('.presenter-right-controls'),t=d.querySelector('#annotation-toolbar');return r.firstElementChild.contains(d.querySelector('[data-presenter-command=openPresentation]'))&&r.firstElementChild.contains(d.querySelector('[data-presenter-command=closePresentation]'))&&r.children.length===3&&r.children[1].id==='fullscreen'&&r.lastElementChild.dataset.presenterCommand==='closeAnnotations'&&l.getBoundingClientRect().right<=t.getBoundingClientRect().left&&t.getBoundingClientRect().right<=r.getBoundingClientRect().left})()"),'toolbar grouping and order');
    const session = await teacher.ev('window.__presenterHost.snapshot().session');
    const hasProjection = async () => (await json('/json/list')).some(t=>t.type==='page'&&t.url.includes(session)&&t.url.includes('presenter.html')&&!t.url.includes('preview=1'));
    await teacher.ev("document.querySelector('#presenter-preview iframe').contentDocument.querySelector('[data-presenter-command=closePresentation]').click();true");
    await wait(async()=>!await hasProjection(),'close presentation icon');
    await teacher.ev("document.querySelector('#presenter-preview iframe').contentDocument.querySelector('[data-presenter-command=openPresentation]').click();true");
    await wait(hasProjection,'open presentation icon');
    await teacher.ev("document.querySelector('#presenter-preview iframe').contentDocument.querySelector('[data-presenter-command=closeAnnotations]').click();true");
    assert(await teacher.ev("!document.querySelector('#presenter-preview').open"),'close annotations icon');
  });
  await check('multi-screen integration requests permission before opening and positions only the projection', async () => {
    await teacher.ev(`(()=>{
      window.__presenterHost.close();
      const descriptor=Object.getOwnPropertyDescriptor(screen,'isExtended'),getDetails=window.getScreenDetails,open=window.open;
      window.__screenCalls=[];Object.defineProperty(screen,'isExtended',{configurable:true,value:true});
      const current={isPrimary:true,availLeft:0,availTop:0,availWidth:1366,availHeight:728},other={isPrimary:false,availLeft:-1920,availTop:0,availWidth:1920,availHeight:1040};
      window.getScreenDetails=()=>{window.__screenCalls.push('details');return Promise.resolve({currentScreen:current,screens:[current,other]});};
      window.open=function(...args){window.__screenCalls.push('open');const p=open.apply(window,args);if(p){p.moveTo=(...v)=>window.__screenCalls.push(['move',...v]);p.resizeTo=(...v)=>window.__screenCalls.push(['size',...v]);}return p;};
      window.__restoreScreens=()=>{window.open=open;window.getScreenDetails=getDetails;if(descriptor)Object.defineProperty(screen,'isExtended',descriptor);else delete screen.isExtended;};
      return true;
    })()`);
    try {
      await teacher.ev('window.__presenterHost.open();true');
      await wait(()=>teacher.ev('window.__screenCalls.length===4'),'screen placement');
      assert(JSON.stringify(await teacher.ev('window.__screenCalls'))===JSON.stringify(['details','open',['move',-1920,0],['size',1920,1040]]),'placement order or geometry');
    } finally { await teacher.ev('window.__restoreScreens();true'); }
  });
}
try {
  await runChecks();
  exitCode = results.every(Boolean) ? 0 : 1;
  console.log(`\n${results.filter(Boolean).length} PASS, ${results.filter(x => !x).length} FAIL`);
} catch (e) { console.error(`FAIL  preparação: ${e.message}`); }
finally {
  for (const ws of sockets) ws.close();
  if (chrome.exitCode === null && !browserFailure) { chrome.kill(); await Promise.race([new Promise(r => chrome.once('exit', r)), sleep(3000)]); }
  await new Promise(r => server.close(r));
  await rm(profile, {recursive:true, force:true, maxRetries:5, retryDelay:200}).catch(e => console.error(`Falha ao remover perfil temporário ${profile}: ${e.message}`));
}
process.exitCode = exitCode;
