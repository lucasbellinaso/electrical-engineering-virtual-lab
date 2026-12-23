// Real-browser regression for common canvas editing in EEVL Spice and FastSim.
// Usage: CHROME=".../msedge.exe" node scripts/check-canvas-parity-browser.mjs
import assert from 'node:assert/strict';
import {spawn} from 'node:child_process';
import {mkdtemp, readFile, realpath, rm, mkdir, writeFile} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join, resolve, relative, isAbsolute, extname} from 'node:path';
import {fileURLToPath} from 'node:url';
import http from 'node:http';

const root = await realpath(fileURLToPath(new URL('../', import.meta.url)));
const mime = {
  '.html': 'text/html', '.js': 'text/javascript', '.mjs': 'text/javascript',
  '.json': 'application/json', '.css': 'text/css', '.svg': 'image/svg+xml',
};
const server = http.createServer(async (req, res) => {
  try {
    const pathname = decodeURIComponent(new URL(req.url, 'http://x').pathname);
    const file = await realpath(resolve(root, '.' + (pathname.endsWith('/') ? pathname + 'index.html' : pathname)));
    const rel = relative(root, file);
    if (rel.startsWith('..') || isAbsolute(rel)) throw Error('outside workspace');
    res.writeHead(200, {
      'content-type': (mime[extname(file)] || 'application/octet-stream') + '; charset=utf-8',
      'cache-control': 'no-store',
    }).end(await readFile(file));
  } catch {
    res.writeHead(404).end();
  }
});
const listen = (s) => new Promise((resolve) => s.listen(0, '127.0.0.1', () => resolve(s.address().port)));
const port = await listen(server);
const probe = http.createServer();
const debugPort = await listen(probe);
await new Promise((resolve) => probe.close(resolve));
const profile = await mkdtemp(join(tmpdir(), 'eevl-parity-'));
const args = [
  '--headless=new', '--disable-gpu', '--no-first-run', '--disable-extensions',
  `--remote-debugging-port=${debugPort}`, `--user-data-dir=${profile}`, 'about:blank',
];
if (process.env.EEVL_CHROME_NO_SANDBOX === '1') args.unshift('--no-sandbox');
const chrome = spawn(process.env.CHROME || (process.platform === 'win32' ? 'msedge' : '/usr/bin/google-chrome'), args, {stdio: 'ignore'});
let chromeError;
chrome.once('error', error => { chromeError = error; });
const chromeClosed = new Promise(resolve => chrome.once('close', resolve));
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const get = async (path) => (await fetch(`http://127.0.0.1:${debugPort}${path}`)).json();
const runtimeErrors = [];
async function wait(fn, label) {
  const end = Date.now() + 20000;
  while (Date.now() < end) {
    if (chromeError) throw Error(`Could not start browser: ${chromeError.message}`);
    if (chrome.exitCode !== null) throw Error(`Browser exited with code ${chrome.exitCode}`);
    try { const value = await fn(); if (value) return value; } catch {}
    await sleep(50);
  }
  let pageError = '';
  try { pageError = await ev("document.documentElement.dataset.error || ''"); } catch {}
  throw Error(`${label}: timed out${pageError ? `\n${pageError}` : ''}${runtimeErrors.length ? `\n${runtimeErrors.join('\n')}` : ''}`);
}
let ws, id = 0;
const pending = new Map();
const cdp = (method, params = {}) => new Promise((resolve, reject) => {
  const requestId = ++id;
  pending.set(requestId, {resolve, reject});
  ws.send(JSON.stringify({id: requestId, method, params}));
});
try {
  const page = await wait(() => get('/json/list').then((pages) => pages.find((p) => p.type === 'page')), 'Chrome page');
  ws = new WebSocket(page.webSocketDebuggerUrl);
  await new Promise((resolve, reject) => { ws.onopen = resolve; ws.onerror = reject; });
  ws.onmessage = (event) => {
    const message = JSON.parse(event.data);
    if (!message.id) return;
    const request = pending.get(message.id);
    pending.delete(message.id);
    message.error ? request.reject(Error(message.error.message)) : request.resolve(message.result);
  };
  const ev = async (expression) => {
    const result = await cdp('Runtime.evaluate', {expression, returnByValue: true, awaitPromise: true, userGesture: true});
    if (result.exceptionDetails) throw Error(result.exceptionDetails.exception?.description || result.exceptionDetails.text);
    return result.result.value;
  };
  await cdp('Page.enable');
  await cdp('Runtime.enable');
  ws.addEventListener('message', (event) => {
    const message = JSON.parse(event.data);
    if (message.method === 'Runtime.exceptionThrown') runtimeErrors.push(message.params.exceptionDetails.exception?.description || message.params.exceptionDetails.text);
    if (message.method === 'Runtime.consoleAPICalled' && message.params.type === 'error') runtimeErrors.push(message.params.args.map((arg) => arg.value || arg.description || '').join(' '));
  });
  await cdp('Emulation.setDeviceMetricsOverride', {width: 1366, height: 900, deviceScaleFactor: 1, mobile: false});
  await cdp('Page.addScriptToEvaluateOnNewDocument', {source: "try{localStorage.setItem('eevl-language','en');localStorage.setItem('eevl-theme','light');localStorage.removeItem('eevl:canvas-artwork-styles')}catch{}"});
  const spicePath = '/experiments/circuit-editor/index.html?test=1';
  let toolbarSignature, primarySignature;
  for (const app of ['spice', 'fastsim']) {
    const path = app === 'spice' ? spicePath : '/experiments/fast-sim/index.html?test=1';
    await cdp('Page.navigate', {url: `http://127.0.0.1:${port}${path}`});
    const H = app === 'spice' ? 'window.__editorTestHook' : 'window.__fastSimTest';
    await wait(() => ev(`!!${H} && document.documentElement.dataset.ready==='1'`), `${app} ready`);
    assert.equal(await ev("document.querySelector('#tool-drawing').offsetParent !== null"), true, `${app}: drawing entry stays visible`);
    {   // a Workspace height saved in a tall window must not push the figures out of a short one (the stored size is kept inside what the window allows now)
      const key = app === 'spice' ? 'eevl-circuit-editor-layout-v3' : 'eevl-fast-sim-layout-v3';
      await cdp('Emulation.setDeviceMetricsOverride', {width: 1366, height: 620, deviceScaleFactor: 1, mobile: false});
      await ev(`localStorage.setItem(${JSON.stringify(key)}, JSON.stringify({sizes:{left:280,right:340,ws:600},collapsed:{}}));true`);
      await cdp('Page.navigate', {url: `http://127.0.0.1:${port}${path}`});
      await wait(() => ev(`!!${H} && document.documentElement.dataset.ready==='1'`), `${app} ready (short window)`);
      const geo = await ev("(()=>{const d=document.querySelector('#dock-right-body').getBoundingClientRect(),f=document.querySelector('#fig-host').getBoundingClientRect(),w=document.querySelector('#panel-workspace').getBoundingClientRect();return {dockTop:d.top,dockBottom:d.bottom,wsTop:w.top,figTop:f.top,figBottom:f.bottom,figH:f.height,wsH:w.height}})()");
      assert.ok(geo.figH >= 130 && geo.figBottom <= geo.dockBottom + 1, `${app}: figures stay inside the right dock of a short window: ${JSON.stringify(geo)}`);
      await ev(`localStorage.removeItem(${JSON.stringify(key)});true`);
      await cdp('Emulation.setDeviceMetricsOverride', {width: 1366, height: 900, deviceScaleFactor: 1, mobile: false});
      await cdp('Page.navigate', {url: `http://127.0.0.1:${port}${path}`});
      await wait(() => ev(`!!${H} && document.documentElement.dataset.ready==='1'`), `${app} ready again`);
      console.log(`PASS  ${app}: figures stay visible when a saved Workspace height is too tall for the window`);
    }
    if (app === 'fastsim') {   // Simulate runs the .evlm document in memory; the Text tab and its download are that document (6c.3)
      await ev(`${H}.openExample('rl-pi').then(()=>true)`);
      await wait(() => ev(`!!${H}.evlmDoc && /model rl_pi/.test(${H}.evlmDoc.text)`), 'rl-pi open as a document');
      await ev(`${H}.copyLocked();true`);   // examples open protected: the edits below are made in a copy
      await ev("document.querySelector('#tab-model').click();true");   // the Text tab stays open during the diagram change
      await wait(() => ev(`${H}.textEditor.getText() === ${H}.evlmDoc.text`), 'Text tab shows the document');
      // only the .evlm the tab saves (text/plain): the page makes other blobs too (a worker's script, say)
      const grab = `(async()=>{const blobs=[],make=URL.createObjectURL,click=HTMLAnchorElement.prototype.click;URL.createObjectURL=b=>{blobs.push(b);return make.call(URL,b)};HTMLAnchorElement.prototype.click=function(){};try{document.querySelector('#text-save').click();const text=()=>blobs.filter(b=>/^text\\/plain/.test(b.type));for(let i=0;i<40&&!text().length;i++)await new Promise(r=>setTimeout(r,25));return text().length?await text().at(-1).text():null}finally{URL.createObjectURL=make;HTMLAnchorElement.prototype.click=click}})()`;
      // a graphic change (an argument in the inspector) with the Text tab open, then Simulate
      await ev(`${H}.stack.setParam('R1','R','2*R');true`);
      await ev("window.__fastSimLastResult=null;document.querySelector('#run-sim').click();true");
      await wait(() => ev(`!document.querySelector('#run-sim').disabled && !!window.__fastSimLastResult`), 'run finished');
      const ran = await ev(`${H}.evlmDoc.text`);
      assert.match(ran, /R1 = resistor\(p=n1, n=n2, R=2\*R\)/, 'the diagram change went into the document that ran');
      assert.equal(await ev(`${H}.textEditor.getText()`), ran, 'the Text tab shows the document that ran');
      assert.equal(await ev(grab), ran, 'the downloaded file is the document that ran');
      // another graphic change and a download with no run in between: the file holds it too
      await ev(`${H}.stack.setParam('R1','R','3*R');true`);
      const saved = await ev(grab);
      assert.match(saved, /R=3\*R\)/);
      assert.equal(saved, await ev(`${H}.evlmDoc.text`));
      assert.equal(await ev(`${H}.textEditor.getText()`), saved);
      console.log(`PASS  ${app}: Simulate writes the diagram into the document, the Text tab and its download are the document that ran`);
      {   // the window of a submodel instance comes from the param(...) of the submodel (docs/evlm/README.md, `parameters`)
        const winText = "evlm 1\nmodel top\n  netlist\n    G = ground(p=gnd)\n    X1 = stage(a=n1, method='dsogi', Kp=3)\n    R1 = resistor(p=n1, n=gnd, R=2)\n  end\n  simulation = transient(tStop=1e-4, dt=1e-6)\n\n  model stage\n    ports\n      a = electrical()\n    end\n    parameters\n      show = param(true, label='Show')\n      Kp = param(177.7, unit='V', min=0, max=1000, when=method == 'srf', group='PI', label='Gain')\n      method = param('srf', choices=['srf', 'dsogi'], group='Method', label='Method')\n    end\n    netlist\n      V = vdc(p=a, n=gnd, V=Kp)\n    end\n  end\nend\n";
        assert.equal(await ev(`${H}.openModelText(${JSON.stringify(winText)}, 'window.evlm').ok`), true, 'a document with a submodel opens');
        await ev(`${H}.view.selectComponents(['X1']);${H}.view.editParams('X1');true`);
        const shown = () => ev(`[...document.querySelectorAll('.eev-inspector [data-param]')].filter((i)=>!i.closest('.eev-field').hidden).map((i)=>i.dataset.param+':'+(i.tagName==='SELECT'?'select':i.type)).join(',')`);
        assert.equal(await shown(), 'show:checkbox,method:select', 'dsogi hides Kp (when=method == srf)');
        assert.equal(await ev(`[...document.querySelectorAll('.eev-inspector select[data-param=method] option')].map((o)=>o.textContent+'='+o.value).join(',')`), "srf='srf',dsogi='dsogi'", 'the choices, shown without quotes');
        assert.equal(await ev(`[...document.querySelectorAll('.eev-inspector .eev-param-group')].filter((g)=>!g.hidden).map((g)=>g.textContent).join(',')`), 'Method', 'the PI group has no field shown, so no title');
        assert.equal(await ev(`document.querySelector('.eev-inspector label[for$="-show"]').textContent`), 'Show', 'the label of the param');
        await ev(`(()=>{const s=document.querySelector('.eev-inspector select[data-param=method]');s.value="'srf'";s.dispatchEvent(new Event('change',{bubbles:true}));return true})()`);
        await wait(() => ev(`!!document.querySelector('.eev-inspector [data-param=Kp]') && !document.querySelector('.eev-inspector [data-param=Kp]').closest('.eev-field').hidden`), 'Kp shown with srf');
        assert.match(await ev(`document.querySelector('.eev-inspector label[for$="-Kp"]').textContent`), /^Gain \(V\)$/);
        await ev(`(()=>{const i=document.querySelector('.eev-inspector [data-param=Kp]');i.value='2000';i.dispatchEvent(new Event('input',{bubbles:true}));return true})()`);
        assert.match(await ev(`document.querySelector('.eev-inspector [data-param=Kp]').closest('.eev-field').querySelector('.eev-field-error').textContent`), /1000/, 'out of range: the field says the limit');
        assert.equal(await ev(`${H}.doc.getComponent('X1').params.method`), "'srf'", 'the choice applies at once, in quotes');
        console.log(`PASS  ${app}: a submodel instance's window: control by value, labels, groups, condition and range`);
      }
      // the checks of the document are read after the run (evlm/checks.js) and listed under the Text tab, each with its line
      const ckText = "evlm 1\nmodel rc_checks\n  parameters\n    Vin = param(10, unit='V')\n  end\n  netlist\n    G = ground(p=gnd)\n    V1 = vdc(p=a, n=gnd, V=Vin)\n    R1 = resistor(p=a, n=vo, R=1000)\n    C1 = capacitor(p=vo, n=gnd, C=1e-6)\n  end\n  simulation = transient(tStop=6e-3, dt=1e-6)\n  checks\n    c1 = steady(vo, min=0.98*Vin, max=1.02*Vin, after=5e-3)\n    c2 = peak(vo, max=5)\n  end\nend\n";
      assert.equal(await ev(`${H}.openModelText(${JSON.stringify(ckText)}, 'rc-checks.evlm').ok`), true, 'a document with checks opens');
      await ev("window.__fastSimLastResult=null;document.querySelector('#run-sim').click();true");
      await wait(() => ev(`!document.querySelector('#run-sim').disabled && !!window.__fastSimLastResult`), 'run with checks finished');
      const results = await ev('JSON.stringify(window.__fastSimLastResult.checks.map((c)=>[c.name,c.passed]))');
      assert.equal(results, JSON.stringify([['c1', true], ['c2', false]]), 'the run answers its checks');
      const listed = await ev("document.querySelector('#text-problems [data-checks]')?.textContent ?? ''");
      assert.match(listed, /14\D+✓ c1/, `c1 passes on line 14: ${listed}`);
      assert.match(listed, /15\D+✗ c2/, `c2 fails on line 15 with what was measured: ${listed}`);
      assert.match(listed, /vo\D+0\D+9\.9/, `the measured range is shown: ${listed}`);
      assert.equal(await ev("Object.keys(window.__fastSimLastResult.signals).some((n)=>n.startsWith('__ck'))"), false, 'the probes of the checks stay hidden');
      console.log(`PASS  ${app}: the checks of a document are read after the run and listed with their lines`);
      await cdp('Page.navigate', {url: `http://127.0.0.1:${port}${path}`});
      await wait(() => ev(`!!${H} && document.documentElement.dataset.ready==='1'`), `${app} ready after the document run`);
    }
    {   // the left column of both simulators: icon-only tabs, one panel at a time, collapsible component categories, the Workspace context menu
      const tabIds = app === 'spice' ? ['ltab-folder', 'ltab-parts', 'ltab-netlist', 'ltab-scripts'] : ['tab-folder', 'tab-components', 'tab-scripts', 'tab-model', 'tab-scenarios'];
      const info = await ev(`[...document.querySelectorAll('.ce-ltabs-ico [role=tab]')].map((b)=>({id:b.id,text:b.textContent.trim(),svg:!!b.querySelector('svg'),label:b.getAttribute('aria-label')||''}))`);
      assert.deepEqual(info.map((x) => x.id), tabIds, `${app}: left tabs in order`);
      assert.ok(info.every((x) => x.text === '' && x.svg && x.label), `${app}: icon-only tabs with an accessible name`);
      for (const id of tabIds) {
        await ev(`document.getElementById('${id}').click();true`);
        const shown = await ev(`[...document.querySelectorAll('.ce-ltabs-ico [role=tab]')].map((b)=>{const p=document.getElementById(b.getAttribute('aria-controls'));return b.getAttribute('aria-selected')==='true'&&p&&!p.hidden&&p.getClientRects().length>0})`);
        assert.equal(shown.filter(Boolean).length, 1, `${app}: exactly one left panel visible for ${id}`);
      }
      await ev(`document.getElementById('${tabIds[1]}').click();true`);
      assert.ok((await ev("document.querySelectorAll('#palette .fs-cat').length")) >= 2, `${app}: palette has categories`);
      assert.equal(await ev("document.querySelector('#palette .fs-cat-btn').getAttribute('aria-expanded')"), 'true', `${app}: first category open`);
      if (app === 'fastsim') {
        await ev("document.querySelector('#tab-model').click();true");
        assert.equal(await ev("!!document.querySelector('#pane-text') && document.querySelector('#pane-model-text').contains(document.querySelector('#pane-text'))"), true, 'fastsim: text editor lives in Model and text');
        assert.equal(await ev("document.querySelectorAll('#ws-table thead th').length"), 5);
        {   // the signals the simulator records on its own (machines) start hidden; the Automáticos checkbox shows them
          await ev(`(()=>{window.__fastSimTest.wsPanel.setRows([{name:'vo',kind:'signal',rows:3,cols:1,last:1,min:0,max:1},{name:'M1.w',kind:'signal',rows:3,cols:1,last:1,min:0,max:1}]);return true})()`);
          const names = () => ev("[...document.querySelectorAll('#ws-body tr')].map((r)=>r.firstElementChild.textContent.replace(/^~/,''))");
          assert.deepEqual(await names(), ['vo']);
          assert.equal(await ev("document.querySelectorAll('#ws-filter input').length"), 6);
          assert.equal(await ev("document.querySelector('#ws-filter input[value=auto]').checked"), false);
          await ev("document.querySelector('#ws-filter input[value=auto]').click();true");
          assert.deepEqual((await names()).sort(), ['M1.w', 'vo']);
          await ev("document.querySelector('#ws-filter input[value=auto]').click();true");
          assert.deepEqual(await names(), ['vo']);
          console.log('PASS  fastsim: automatic (machine) signals start hidden in the Workspace and the filter shows them');
        }
        // the Workspace context menu: Plot / new figure / write the plot in the post script
        await ev(`(()=>{window.__fastSimTest.wsPanel.setRows([{name:'vo',kind:'signal',rows:3,cols:1,last:1,min:0,max:1}]);return true})()`);
        await ev(`(()=>{const r=document.querySelector('#ws-body tr');const b=r.getBoundingClientRect();r.dispatchEvent(new MouseEvent('contextmenu',{bubbles:true,cancelable:true,clientX:b.left+10,clientY:b.top+5}));return true})()`);
        assert.deepEqual(await ev("[...document.querySelectorAll('.ce-ctx .ce-ctx-item')].map((b)=>b.dataset.id)"), ['origin', 'plot', 'plot-new', 'write']);
        await ev("document.querySelector('.ce-ctx [data-id=write]').click();true");
        assert.equal(await ev("document.querySelector('#stab-post').getAttribute('aria-selected')"), 'true', 'fastsim: post script opened');
        assert.match(await ev("window.__fastSimTest.buildModel().scripts.post"), /plot\(t, vo\)/);
        await ev("document.querySelector('#tab-components').click();true");
      }
    }
    if (app === 'fastsim') {   // "Buscar na pasta": component models (JSON) of the folder fill a diode / IGBT / MOSFET block (level 2)
      await ev(`(()=>{
        class FFile{constructor(n,t){this.kind='file';this.name=n;this.text=t}async getFile(){return new File([this.text],this.name)}}
        class FDir{constructor(n,ch){this.kind='directory';this.name=n;this.c=new Map(ch.map((h)=>[h.name,h]))}async*entries(){for(const e of this.c)yield e}async queryPermission(){return 'granted'}async requestPermission(){return 'granted'}}
        const m=(o)=>JSON.stringify({format:'eevl-fastsim-component',version:1,...o});
        window.__root=new FDir('proj',[new FFile('notes.json','{"blocks":[]}'),new FDir('models',[
          new FFile('igbt.json',m({kind:'igbt',name:'FF300',description:'1200 V module',params:{Vce0:0.9,rce:'4e-3',Eon:3.5e-3,level:'ideal',bogus:1}})),
          new FFile('diode.json',m({kind:'diode',name:'DFAST',params:{Vf:0.65,Ron:0.01}})),
          new FFile('broken.json',m({kind:'igbt',name:'X',params:{}}))])]);
        return true})()`);
      await ev(`${H}.folder.adopt(window.__root)`);
      await ev("document.querySelector('#palette-folder-search').click();true");
      await wait(() => ev("document.querySelector('.ce-fsearch')?.open === true && document.querySelectorAll('#fsearch-list .ce-fsearch-item').length > 0"), 'fastsim folder search lists models');
      const names = () => ev("JSON.stringify([...document.querySelectorAll('#fsearch-list .ce-fsearch-item')].map((b)=>b.dataset.kind+':'+b.dataset.name).sort())");
      assert.deepEqual(JSON.parse(await names()), ['diode:DFAST', 'igbt:FF300'], 'only valid component models; whole models and broken files are not offered');
      // from the palette with nothing selected: insertion starts, and the placed block carries level 2 and the file values
      await ev("document.querySelector('#fsearch-list .ce-fsearch-item[data-name=FF300]').click();true");
      assert.equal(await ev(`${H}.view.getTool()`), 'insert');
      await ev(`${H}.view.placeAt ? ${H}.view.placeAt({x:200,y:200}) : true`);
      await ev(`(()=>{${H}.stack.addComponent({type:'igbt',position:{x:200,y:200},params:{level:'basic'}});return true})()`);
      await ev(`${H}.view.setTool('select');true`);
      // from the block's inspector: only models of the same kind are listed and the pick fills the block as ONE undo entry
      const id = await ev(`${H}.doc.state.components.find((c)=>c.type==='igbt').id`);
      await ev(`${H}.view.editParams(${JSON.stringify(id)});true`);
      const find = "[...document.querySelectorAll('.eev-inspector button')].find((b)=>/Search the folder/.test(b.textContent))";
      assert.equal(await ev(`!!(${find})`), true, 'inspector button');
      const depth = await ev(`${H}.stack.undoDepth`);
      await ev(`(${find}).click();true`);
      await wait(() => ev("document.querySelector('.ce-fsearch')?.open === true"), 'dialog from the block');
      assert.deepEqual(JSON.parse(await names()), ['igbt:FF300'], 'from an IGBT block only IGBT models are listed');
      await ev("document.querySelector('#fsearch-list .ce-fsearch-item[data-name=FF300]').click();true");
      const p = await ev(`JSON.stringify(${H}.doc.getComponent(${JSON.stringify(id)}).params)`);
      const params = JSON.parse(p);
      assert.deepEqual([params.level, params.Vce0, params.rce, params.Eon], ['basic', '0.9', '4e-3', '0.0035']);
      assert.equal(await ev(`${H}.stack.undoDepth`), depth + 1, 'one undo entry');
      // back to the state the toolbar checks below expect
      await cdp('Page.navigate', {url: `http://127.0.0.1:${port}${path}`});   // fresh page: no history, nothing selected
      await wait(() => ev(`!!${H} && document.documentElement.dataset.ready==='1'`), `${app} ready again`);
    }
    assert.equal(await ev("(()=>{const e=document.querySelector('#ce-menu-btn');return !!e&&e.getClientRects().length>0&&getComputedStyle(e).display!=='none'&&getComputedStyle(e.parentElement).display!=='none'})()"), true, `${app}: overflow menu is visibly rendered`);
    const primary=await ev(`(()=>{const toolbar=document.querySelector('.ce-toolbar'),buttons=[...toolbar.children].flatMap(e=>e.id==='ce-menu'?[e.querySelector('#ce-menu-btn')]:e.tagName==='BUTTON'?[e]:[]);return buttons.filter(b=>b&&b.getClientRects().length>0).map(b=>({id:b.id==='run-op'||b.id==='run-sim'?'run':b.id,icon:b.querySelector('svg path')?.getAttribute('d')||''}))})()`);
    if(primarySignature) assert.deepEqual(primary,primarySignature,`${app}: top canvas toolbar matches Spice`); else primarySignature=primary;
    const simulationPlacement=await ev(`(()=>{const draw=document.querySelector('#tool-drawing').getBoundingClientRect(),config=document.querySelector('#sim-config').getBoundingClientRect(),run=document.querySelector('.ce-toolbar .ce-run').getBoundingClientRect();return {gap:config.left-draw.right,between:run.left-config.right,configY:config.top,runY:run.top}})()`);
    assert.ok(simulationPlacement.gap>30 && simulationPlacement.between>=0 && simulationPlacement.between<=10 && Math.abs(simulationPlacement.configY-simulationPlacement.runY)<1,`${app}: simulation controls stay grouped to the right: ${JSON.stringify(simulationPlacement)}`);
    for(const theme of ['light','dark']) {
      const runStyle=await ev(`(()=>{const root=document.documentElement,old=root.getAttribute('data-theme');root.setAttribute('data-theme',${JSON.stringify(theme)});const b=document.querySelector('.ce-toolbar .ce-run'),s=getComputedStyle(b),icon=getComputedStyle(b.querySelector('svg'));const result={background:s.backgroundColor,color:s.color,fill:icon.fill,width:b.getBoundingClientRect().width,height:b.getBoundingClientRect().height,label:b.getAttribute('aria-label')};if(old===null)root.removeAttribute('data-theme');else root.setAttribute('data-theme',old);return result})()`);
      assert.equal(runStyle.background,'rgb(21, 105, 168)',`${app}: ${theme} run background matches Scripts`);
      assert.equal(runStyle.color,'rgb(255, 255, 255)');assert.equal(runStyle.fill,'rgb(255, 255, 255)');
      assert.ok(runStyle.label && Math.abs(runStyle.width-runStyle.height)<=1,`${app}: run is a labelled compact square`);
    }
    assert.deepEqual(await ev("[...document.querySelector('.ce-toolbar').children].map(e=>e.id).filter(id=>['ce-menu','act-save-file','tool-select'].includes(id))"), ['ce-menu','act-save-file','tool-select'], `${app}: menu and save precede select`);
    assert.ok(await ev("document.querySelector('.canvas-settings #ce-prefs #language') && document.querySelector('.canvas-settings #ce-prefs #theme')"), `${app}: preferences in settings`);
    await ev("document.querySelector('.canvas-settings > button').click();true");
    assert.equal(await ev("document.querySelector('.canvas-settings-pop').hidden"),false);
    await ev("document.querySelector('.canvas-settings > button').click();true");
    await ev("document.querySelector('#tool-drawing').click(); true");
    assert.equal(await ev("document.querySelector('#tool-text')?.parentElement?.id === 'canvas-drawing-palette'"), true, `${app}: Text lives inside drawing popover`);
    assert.equal(await ev("document.querySelector('#canvas-drawing-palette').matches(':popover-open')"), true);
    const paletteTools = await ev("[...document.querySelectorAll('#canvas-drawing-palette button')].map(b=>b.id)");
    for (const tool of ['tool-pen','tool-line','tool-image','tool-text']) assert.ok(paletteTools.includes(tool), `${app}: palette contains ${tool}`);
    await ev("document.querySelector('#canvas-drawing-palette').hidePopover(); true");
    await ev("document.querySelector('#ce-menu-btn').click(); true");
    assert.ok(await ev("document.querySelector('.canvas-menu-title').textContent.trim().length > 0"), `${app}: menu identifies active tab`);
    assert.equal(await ev("document.querySelectorAll('.canvas-export-row summary').length"), 1, `${app}: figure export actions share one submenu`);
    assert.equal(await ev("document.querySelectorAll('.canvas-menu-item svg').length"),0,`${app}: project menu actions are text only`);
    assert.deepEqual(await ev("[...document.querySelectorAll('.canvas-export-row button')].map(b=>b.textContent)"),['Selection PNG','Selection SVG','All PNG','All SVG'],`${app}: export submenu order`);
    const menuItems = await ev("[...document.querySelectorAll('#ce-menu-pop button')].map(b=>b.id)");
    for (const id of ['act-new','act-open-file','export-svg-all','export-svg-selection','export-png-all','export-png-selection']) assert.ok(menuItems.includes(id), `${app}: menu contains ${id}`);
    assert.equal(await ev(`['act-undo','act-redo'].every(id=>{const b=document.getElementById(id),k=b.querySelector('kbd'),r=b.getBoundingClientRect(),q=k.getBoundingClientRect();return q.width>0&&q.right<=r.right&&getComputedStyle(b,'::after').content.includes(b.getAttribute('aria-label'))})`),true,`${app}: desktop menu shows undo/redo labels and shortcuts`);
    assert.deepEqual(await ev("['export-svg-selection','export-png-selection'].map(id=>document.getElementById(id).disabled)"), [true,true], `${app}: selection exports start disabled`);
    assert.ok(await ev("document.querySelector('.ce-top #example-select, .ce-top #examples-btn')"), `${app}: examples are in the header`);
    if (app === 'fastsim') {
      const header = await ev(`(()=>{const nav=document.querySelector('#app-strip'),r=nav.getBoundingClientRect(),actions=document.querySelector('.eevl-app-actions');return {mid:(r.left+r.right)/2,width:innerWidth,ids:[...actions.children].map(e=>e.id||e.className),labels:[...nav.querySelectorAll('#examples-btn,#apps-btn')].map(b=>b.textContent.trim())}})()`);
      assert.ok(Math.abs(header.mid-header.width/2)<2, 'FastSim: examples and apps centered on viewport');
      assert.deepEqual(header.labels, ['Examples','Apps']);
      assert.equal(header.ids[0], 'app-help-link');
      assert.equal(header.ids[1], 'presenter-btn');
      assert.match(header.ids[2], /offline-button/);
      assert.equal(header.ids[3], 'canvas-settings');
      assert.equal(await ev("document.querySelector('#app-help-link').getAttribute('href')"),'help.html');
      await ev("document.querySelector('#examples-btn').click();true");
      assert.ok(await ev("document.querySelector('.s-ctx [data-id=rl-pi]') || [...document.querySelectorAll('.s-ctx [role=menuitem]')].length>5"));
      assert.equal(await ev("document.querySelector('#examples-btn').getAttribute('aria-expanded')"),'true');
      await ev("document.querySelector('#apps-btn').click();true");
      assert.equal(await ev("document.querySelector('#examples-btn').getAttribute('aria-expanded')"),'false');
      await cdp('Input.dispatchKeyEvent',{type:'keyDown',key:'Escape',code:'Escape',windowsVirtualKeyCode:27});
      await cdp('Input.dispatchKeyEvent',{type:'keyUp',key:'Escape',code:'Escape',windowsVirtualKeyCode:27});
      await ev("document.querySelector('.canvas-settings > button').click();document.querySelector('#font-size-button').click();true");
      const beforeFont = await ev("getComputedStyle(document.querySelector('#ws-table')).fontSize");
      await ev("(()=>{const b=document.querySelector('.s-size-options:not([hidden]) [data-size-value=xlarge]');b.dispatchEvent(new PointerEvent('pointerdown',{bubbles:true}));b.click();return true})()");
      assert.equal(await ev("document.querySelector('.canvas-settings-pop').hidden"),false,'font selection keeps settings open');
      assert.equal(await ev("localStorage.getItem('eevl-fastsim-font')"),'xlarge');
      assert.equal(await ev("getComputedStyle(document.querySelector('#script-host').shadowRoot.querySelector('.cm-editor')).fontSize"),'20px');
      assert.ok(parseFloat(await ev("getComputedStyle(document.querySelector('#ws-table')).fontSize"))>parseFloat(beforeFont));
      assert.equal(await ev("getComputedStyle(document.querySelector('.ce-con-log')).fontSize"),'20px');
      await ev("document.querySelector('#font-size-button').click();document.querySelector('.s-size-options:not([hidden]) [data-size-value=medium]').click();document.querySelector('.canvas-settings > button').click();true");
    }
    await ev("if(document.querySelector('#ce-menu').classList.contains('is-open'))document.querySelector('#ce-menu-btn').click(); true");
    const check = async () => {
      const ids=await ev("[...document.querySelectorAll('.ce-toolbar button[id^=act-]')].map(x=>x.id).filter(x=>['act-undo','act-redo','act-rotate','act-mirror','act-flip-v','act-delete','act-zoom-out','act-zoom-in','act-fit'].includes(x))");
      assert.deepEqual(ids,['act-undo','act-redo','act-rotate','act-mirror','act-flip-v','act-delete','act-zoom-out','act-zoom-in','act-fit'],`${app}: shared toolbar order`);
      const signature=await ev("[...document.querySelectorAll('.ce-toolbar button[id^=act-]')].filter(x=>['act-undo','act-redo','act-rotate','act-mirror','act-flip-v','act-delete','act-zoom-out','act-zoom-in','act-fit'].includes(x.id)).map(x=>[x.id,x.dataset.icon,x.getAttribute('aria-label'),x.title,x.getAttribute('aria-keyshortcuts')])");
      if(toolbarSignature)assert.deepEqual(signature,toolbarSignature,`${app}: shared toolbar labels, icons and shortcuts match`);else toolbarSignature=signature;
      const enabled=key=>ev(`!document.querySelector('#act-${key}').disabled`);
      assert.equal(await enabled('undo'),false,`${app}: undo starts disabled`);
      assert.equal(await ev(`['act-undo','act-redo'].every(id=>!!document.getElementById(id).closest('#ce-menu-pop'))`),true,`${app}: undo and redo are in the desktop overflow menu`);
      assert.equal(await ev(`[...document.querySelectorAll('.ce-toolbar > .ce-sep')].every(e=>getComputedStyle(e).display==='none')`),true,`${app}: toolbar has no orphaned separators`);
      assert.deepEqual(await ev(`['act-undo','act-redo'].map(id=>document.querySelector('#'+id+' kbd')?.textContent)`),['Ctrl+Z','Ctrl+Y'],`${app}: undo and redo show keyboard shortcuts`);
      assert.equal(await ev(`['act-rotate','act-mirror','act-flip-v','act-delete','act-zoom-out','act-zoom-in','act-fit'].every(id=>getComputedStyle(document.getElementById(id)).display==='none')`),true,`${app}: desktop hides editing and zoom controls until placement`);
      await ev(`${H}.view.setTool('insert',{type:'resistor'});true`);
      assert.equal(await ev(`['act-rotate','act-mirror','act-flip-v'].every(id=>getComputedStyle(document.getElementById(id)).display!=='none')`),true,`${app}: desktop shows transforms when placing components`);
      await ev(`${H}.view.setTool('select');${H}.view.setSelection([]);window.__zoomBefore=${H}.view.getViewBox();${H}.view.openContextMenu(400,300);true`);
      assert.deepEqual(await ev(`['zoom-out','zoom-in','fit'].map(id=>!!document.querySelector('.eev-menu [data-action="'+id+'"]'))`),[true,true,true]);
      await ev(`document.querySelector('.eev-menu [data-action="zoom-in"]').click();true`);
      assert.ok(await ev(`${H}.view.getViewBox().w < window.__zoomBefore.w`),`${app}: context menu zoom in changes the canvas`);
      await ev(`${H}.view.openContextMenu(400,300);document.querySelector('.eev-menu [data-action="zoom-out"]').click();true`);
      assert.ok(await ev(`Math.abs(${H}.view.getViewBox().w-window.__zoomBefore.w)<0.001`),`${app}: context menu zoom out restores scale`);
      await ev(`${H}.view.openContextMenu(400,300);document.querySelector('.eev-menu [data-action="fit"]').click();${H}.view.setViewBox(window.__zoomBefore);true`);
      const insert=async(type,x,y)=>{await ev(`document.querySelector('.ce-pal[data-type=${JSON.stringify(type)}]').click();true`);await wait(()=>ev(`${H}.view.getTool()==='insert'`),`${app} activate ${type}`);await click(await ev(`${H}.view.worldToClient(${x},${y})`));};
      const click=async(p,modifiers=0)=>{await cdp('Input.dispatchMouseEvent',{type:'mouseMoved',x:p.x,y:p.y,modifiers});await cdp('Input.dispatchMouseEvent',{type:'mousePressed',x:p.x,y:p.y,button:'left',buttons:1,clickCount:1,modifiers});await cdp('Input.dispatchMouseEvent',{type:'mouseReleased',x:p.x,y:p.y,button:'left',buttons:0,clickCount:1,modifiers});};
      const drag = async (a, b, modifiers = 0) => {
        await cdp('Input.dispatchMouseEvent', {type:'mouseMoved', ...a, modifiers});
        await cdp('Input.dispatchMouseEvent', {type:'mousePressed', ...a, button:'left', buttons:1, modifiers});
        for (let i=1; i<=6; i++) await cdp('Input.dispatchMouseEvent', {type:'mouseMoved', x:a.x+(b.x-a.x)*i/6, y:a.y+(b.y-a.y)*i/6, buttons:1, modifiers});
        await cdp('Input.dispatchMouseEvent', {type:'mouseReleased', ...b, button:'left', buttons:0, modifiers});
      };
      const key=async(key,code,vk,modifiers=0,text)=>{await cdp('Input.dispatchKeyEvent',{type:'keyDown',key,code,windowsVirtualKeyCode:vk,modifiers,text:modifiers?undefined:text});await cdp('Input.dispatchKeyEvent',{type:'keyUp',key,code,windowsVirtualKeyCode:vk,modifiers});};
      const drawingToggle = await ev("(()=>{const r=document.querySelector('#tool-drawing').getBoundingClientRect();return {x:r.x+r.width/2,y:r.y+r.height/2}})()");
      await click(drawingToggle);
      assert.equal(await ev("document.querySelector('#canvas-drawing-palette').matches(':popover-open')"), true);
      assert.deepEqual(await ev("[...document.querySelectorAll('#canvas-drawing-palette > button')].slice(0,5).map(b=>b.id)"), ['tool-text','tool-line','tool-arrow','tool-box','tool-circle']);
      await click(drawingToggle);
      assert.equal(await ev("document.querySelector('#canvas-drawing-palette').matches(':popover-open')"), false, `${app}: second pointer click closes drawing menu`);
      await insert('resistor',130,130);await wait(()=>enabled('undo'),`${app} toolbar undo updates`);
      const part=await ev(`${H}.doc.state.components[0]`);assert.equal(part.position.x%10,0);assert.equal(part.position.y%10,0);
      if(app==='spice') {
        await ev(`${H}.view.editParams(${JSON.stringify(part.id)});true`);
        assert.ok(await ev(`document.querySelector('.eev-number-hint')?.textContent.includes('Meg')`),'Spice component inspector explains UI and netlist prefixes');
        for(const [raw,expected] of [['1M',1e6],['1 m\u03a9',1e-3],['10u',1e-5]]) {
          await ev(`(()=>{const e=document.querySelector('.eev-inspector input[data-param="value"]');e.value=${JSON.stringify(raw)};e.dispatchEvent(new Event('input',{bubbles:true}));${H}.view.inspector.apply();return true})()`);
          assert.ok(await ev(`Math.abs(${H}.doc.getComponent(${JSON.stringify(part.id)}).params.value-${expected})<1e-12`),`Spice component ${raw} uses engineering prefix`);
        }
        assert.equal(await ev(`document.querySelector('.eev-inspector input[data-param="value"]').value`),'10u','Spice component field keeps the text as typed (10u)');
        await ev(`${H}.stack.setParam(${JSON.stringify(part.id)},'value',${part.params.value});${H}.view.inspector.hide();true`);
      }
      if(app==='fastsim') {
        await ev(`${H}.view.editParams(${JSON.stringify(part.id)});true`);
        for(const [raw,expected] of [['1 Mohm',null],['1 M\u03a9','1000000'],['1 m\u03a9','0.001'],['Vdc/2','Vdc/2']]) {
          if(expected === null) continue;
          await ev(`(()=>{const e=document.querySelector('.eev-inspector input[data-param="R"]');e.value=${JSON.stringify(raw)};e.dispatchEvent(new Event('input',{bubbles:true}));${H}.view.inspector.apply();return true})()`);
          assert.equal(await ev(`${H}.doc.getComponent(${JSON.stringify(part.id)}).params.R`),expected,`FastSim component preserves numeric units and expressions: ${raw}`);
        }
        await ev(`${H}.stack.setParam(${JSON.stringify(part.id)},'R',${JSON.stringify(part.params.R)});${H}.view.inspector.hide();true`);
      }
      await ev(`${H}.view.setTool('select');true`);
      await click(await ev(`${H}.view.worldToClient(${part.position.x+20},${part.position.y+10})`));
      assert.ok((await ev(`${H}.view.getSelection()`)).length>0,`${app}: component selectable`);
      await ev(`${H}.view.openContextMenu(400,300);document.querySelector('.eev-menu [data-action="rotate"]').click();true`);
      await wait(()=>ev(`${H}.doc.state.components[0].rotation===90 || ${H}.doc.state.components[0].rotation===270`),`${app} selected component rotates from context menu`);
      await wait(()=>enabled('undo'),`${app} undo enabled after edit`);
      await ev("document.querySelector('#ce-menu-btn').click();document.querySelector('#act-undo').click();true");
      await wait(()=>ev(`${H}.doc.state.components[0].rotation===0`),`${app} menu undo`);
      await wait(()=>enabled('redo'),`${app} redo enabled after undo`);
      await ev("document.querySelector('#ce-menu-btn').click();document.querySelector('#act-redo').click();true");
      await wait(()=>ev(`${H}.doc.state.components[0].rotation===90`),`${app} menu redo`);
      await insert('resistor',250,130);
      const parts=await ev(`${H}.doc.state.components.map(c=>({id:c.id,position:{...c.position}}))`), pair=parts.slice(-2);
      await ev(`${H}.view.setTool('select');true`);
      const center=async cid=>ev(`(()=>{const b=${H}.view.getScene().components.find(c=>c.id===${JSON.stringify(cid)}).bbox;return{x:b.x+b.w/2,y:b.y+b.h/2}})()`);
      const c0=await center(pair[0].id),c1=await center(pair[1].id);
      await click(await ev(`${H}.view.worldToClient(${c0.x},${c0.y})`));
      await click(await ev(`${H}.view.worldToClient(${c1.x},${c1.y})`),8);
      const selected=await ev(`${H}.view.getSelection()`);assert.ok(selected.includes(`c:${pair[0].id}`)&&selected.includes(`c:${pair[1].id}`),`${app}: Shift+click selects both`);
      const beforeMove=await ev(`${H}.doc.state.components.filter(c=>[${JSON.stringify(pair[0].id)},${JSON.stringify(pair[1].id)}].includes(c.id)).map(c=>({...c.position}))`);
      await drag(await ev(`${H}.view.worldToClient(${c0.x},${c0.y})`),await ev(`${H}.view.worldToClient(${c0.x+17},${c0.y+13})`));
      const moved=await ev(`${H}.doc.state.components.filter(c=>[${JSON.stringify(pair[0].id)},${JSON.stringify(pair[1].id)}].includes(c.id)).map(c=>({...c.position}))`);
      assert.ok(moved.every(p=>p.x%10===0&&p.y%10===0),`${app}: multi-drag snaps both items`);
      const deltas=moved.map((p,i)=>({x:p.x-beforeMove[i].x,y:p.y-beforeMove[i].y}));
      assert.deepEqual(deltas[0],deltas[1],`${app}: multi-drag preserves spacing`);
      assert.ok(deltas[0].x!==0||deltas[0].y!==0,`${app}: drag moved the selection`);
      await ev(`${H}.view.setSelection(['c:'+${JSON.stringify(pair[0].id)},'c:'+${JSON.stringify(pair[1].id)}]);true`);
      const ports=await ev(`${H}.doc.ports(${JSON.stringify(pair[0].id)}).map(p=>p.id)`), otherPorts=await ev(`${H}.doc.ports(${JSON.stringify(pair[1].id)}).map(p=>p.id)`);
      assert.equal(await ev(`${H}.view.connect({componentId:${JSON.stringify(pair[0].id)},portId:${JSON.stringify(ports[0])}},{componentId:${JSON.stringify(pair[1].id)},portId:${JSON.stringify(otherPorts[0])}})`),true,`${app}: connection accepted`);
      const wireCount=await ev(`${H}.doc.state.wires.length`);assert.ok(wireCount>0,`${app}: connected wire persisted`);
      const beforePaste=await ev(`${H}.doc.state`), countBeforePaste=beforePaste.components.length;
      await ev(`${H}.view.svg.focus();true`);await key('c','KeyC',67,2);await key('v','KeyV',86,2);
      await wait(()=>ev(`${H}.doc.state.components.length===${countBeforePaste+2} && ${H}.doc.state.wires.length===${wireCount+1}`),`${app} copy/paste retains internal wire`);
      const afterPaste=await ev(`${H}.doc.state`), oldIds=new Set(beforePaste.components.map(c=>c.id)), pastedIds=afterPaste.components.filter(c=>!oldIds.has(c.id)).map(c=>c.id);
      const pastedWire=afterPaste.wires.find(w=>!beforePaste.wires.some(old=>old.id===w.id));
      assert.equal(pastedIds.length,2,`${app}: paste creates fresh component identities`);
      assert.ok(pastedWire&&pastedIds.includes(pastedWire.from.componentId)&&pastedIds.includes(pastedWire.to.componentId),`${app}: pasted wire joins the pasted components`);
      await ev("document.querySelector('#act-undo').click();true");
      await wait(()=>ev(`${H}.doc.state.components.length===${countBeforePaste} && ${H}.doc.state.wires.length===${wireCount}`),`${app} paste is one undo transaction`);
      await ev("document.querySelector('#act-redo').click();true");
      await wait(()=>ev(`${H}.doc.state.components.length===${countBeforePaste+2} && ${H}.doc.state.wires.length===${wireCount+1}`),`${app} paste redo restores connectivity`);
      if (app === 'fastsim') {
        const wire=await ev(`${H}.doc.state.wires[0].id`);
        await ev(`${H}.view.setSelection(['w:'+${JSON.stringify(wire)}]);${H}.view.openContextMenu(450,300,{wireId:${JSON.stringify(wire)},segment:0});true`);
        assert.ok(await ev(`!!document.querySelector('[data-action="fs-probe"]')`),`${app}: wire context menu retains probe action`);
        await ev(`document.querySelector('[data-action="fs-probe"]').click();true`);
        assert.equal(await ev(`${H}.model.probes.length`),1,`${app}: probe can still be added through wire context menu`);
      }
      // toolbar availability must follow current selection and history, including a cleared selection.
      await ev(`${H}.view.setSelection([]);true`);
      await wait(()=>ev("document.querySelector('#act-rotate').disabled && document.querySelector('#act-delete').disabled"),`${app} selection actions disable`);
      assert.deepEqual(await ev("['export-svg-selection','export-png-selection'].map(id=>document.getElementById(id).disabled)"), [true,true], `${app}: selection exports disable when cleared`);
      console.log(`PASS  ${app} common canvas toolbar and edit history`);

      const priorGuideView = await ev(`${H}.view.getViewBox()`);
      await ev(`${H}.view.openContextMenu(450,300); document.querySelector('[data-action="guide-add"]').click(); document.querySelector('[data-action="guide-single"]').click(); true`);
      await ev(`${H}.view.setSelection([]); ${H}.view.openContextMenu(450,300); true`);
      assert.equal(await ev(`document.querySelector('[data-action="guide-ruler"]').getAttribute('aria-checked')`), 'true');
      await ev(`${H}.view.closeMenu();true`);
      assert.equal(await ev(`document.querySelectorAll('.canvas-guide-boundary').length`), 1);
      assert.ok(await ev(`document.querySelectorAll('.canvas-guide-tick').length`) > 0);
      assert.equal(await ev(`document.querySelector('.eev-svg .canvas-guide-boundary') === null`), true);
      const guideHandle = await ev(`(()=>{const r=document.querySelector('.canvas-figure-handle').getBoundingClientRect();return {x:r.left+r.width/2,y:r.top+r.height/2}})()`);
      const guideLeft = await ev(`Number(document.querySelector('.canvas-guide-boundary').getAttribute('x'))`);
      await drag(guideHandle, {x:guideHandle.x+35,y:guideHandle.y+20});
      assert.ok(await ev(`Number(document.querySelector('.canvas-guide-boundary').getAttribute('x'))`) > guideLeft + 10, `${app}: guide moves by handle`);
      const snapped = await ev(`(()=>{const svg=document.querySelector('.eev-svg'), r=svg.getBoundingClientRect(), h=svg.parentElement.getBoundingClientRect(), v=${H}.view.getViewBox(), b=document.querySelector('.canvas-guide-boundary'); return v.x+(Number(b.getAttribute('x'))-(r.left-h.left))*v.w/r.width})()`);
      assert.ok(Math.abs(snapped / 10 - Math.round(snapped / 10)) < 1e-8, `${app}: area origin snaps to grid`);
      await ev(`${H}.view.openContextMenu(700,400); document.querySelector('[data-action="guide-add"]').click(); document.querySelector('[data-action="guide-custom"]').click(); true`);
      assert.equal(await ev(`document.querySelector('.canvas-guide-settings').hidden`), false);
      await ev(`(()=>{const w=document.querySelector('[data-field="width"]'),h=document.querySelector('[data-field="height"]');w.value='120';h.value='200';document.querySelector('[data-action="apply"]').click();return true})()`);
      assert.equal(await ev(`document.querySelectorAll('.canvas-guide-boundary').length`), 2);
      assert.equal(await ev(`document.querySelectorAll('.canvas-figure-handle:not([hidden])').length`), 2);
      const countBeforeGuideDeletion = await ev(`${H}.doc.state.components.length`);
      await ev(`document.querySelectorAll('.canvas-figure-handle')[1].dispatchEvent(new MouseEvent('contextmenu',{bubbles:true,clientX:450,clientY:300}));true`);
      assert.equal(await ev(`document.querySelector('.canvas-guide-context').hidden`), false);
      assert.deepEqual(await ev(`[...document.querySelectorAll('.canvas-guide-context [data-export]')].map(e=>e.dataset.export)`), ['svg','png']);
      await ev(`document.querySelector('.canvas-guide-context [data-export="png"]').click();true`);
      assert.equal(await ev(`document.querySelector('.canvas-guide-png').hidden`), false);
      assert.deepEqual(await ev(`[...document.querySelectorAll('.canvas-guide-png select option')].map(e=>e.value)`), ['300','600','1200']);
      await ev(`document.querySelector('.canvas-guide-png [data-action="cancel"]').click(); document.querySelectorAll('.canvas-figure-handle')[1].dispatchEvent(new MouseEvent('contextmenu',{bubbles:true,clientX:450,clientY:300}));true`);
      await ev(`document.querySelector('.canvas-guide-context button:last-child').click();true`);
      assert.equal(await ev(`document.querySelectorAll('.canvas-guide-boundary').length`), 1);
      await ev(`document.querySelector('.canvas-figure-handle').focus();true`);
      await key('Delete','Delete',46);
      assert.equal(await ev(`document.querySelectorAll('.canvas-guide-boundary').length`), 0);
      assert.equal(await ev(`${H}.doc.state.components.length`), countBeforeGuideDeletion, `${app}: deleting guides preserves objects`);
      await ev(`${H}.view.setSelection([]); ${H}.view.openContextMenu(450,300); document.querySelector('[data-action="guide-ruler"]').click(); ${H}.view.setViewBox(${JSON.stringify(priorGuideView)}); true`);
      await ev(`${H}.view.openContextMenu(450,300);true`);
      assert.equal(await ev(`document.querySelector('[data-action="guide-ruler"]').getAttribute('aria-checked')`), 'false');
      await ev(`${H}.view.closeMenu();true`);
      console.log(`PASS  ${app} publication rulers and drawing areas`);

      const canvasPoint = (x, y) => ev(`${H}.view.worldToClient(${x}, ${y})`);
      await ev(`${H}.view.setTool('arrow'); true`);
      assert.match(await ev("document.querySelector('.eev-tool-hint').textContent"), /Ctrl.*Shift.*45/);
      await ev(`${H}.view.setTool('box'); true`);
      assert.match(await ev("document.querySelector('.eev-tool-hint').textContent"), /Ctrl.*Shift.*square/i);
      await sleep(3200);
      assert.equal(await ev("document.querySelector('.eev-tool-hint').textContent"), '', `${app}: modifier hint disappears after three seconds`);
      await ev(`${H}.view.setTool('circle'); true`);
      assert.match(await ev("document.querySelector('.eev-tool-hint').textContent"), /Ctrl/);
      await ev(`${H}.view.setTool('select'); true`);
      assert.equal(await ev("document.querySelector('.eev-tool-hint').textContent"), '', `${app}: changing tools clears old hint`);
      const shapeKinds = ['pen', 'highlight', 'line', 'arrow', 'box', 'circle'];
      const shapeCount = () => ev(`${H}.doc.state.components.filter(c => c.type === 'drawing').length`);
      for (const [index, kind] of shapeKinds.entries()) {
        await ev("document.querySelector('#tool-drawing').click(); true");
        assert.equal(await ev("document.querySelector('#canvas-drawing-palette').matches(':popover-open')"), true);
        await ev(`document.querySelector('#tool-${kind}').click(); true`);
        assert.equal(await ev(`${H}.view.getTool()`), kind);
        const x = 330 + 45 * (index % 3), y = 115 + 65 * Math.floor(index / 3);
        await drag(await canvasPoint(x, y), await canvasPoint(x + 30, y + 44));
        assert.equal(await shapeCount(), index + 1, `${app}: ${kind} created`);
        assert.equal(await ev(`${H}.doc.state.components.at(-1).params.kind`), kind);
      }
      assert.equal(await ev(`${H}.doc.state.wires.length`), wireCount + 1, `${app}: drawing preserves wires`);
      await ev("document.querySelector('#act-undo').click(); true");
      assert.equal(await shapeCount(), 5, `${app}: undo removes one drawing`);
      await ev("document.querySelector('#act-redo').click(); true");
      assert.equal(await shapeCount(), 6, `${app}: redo restores drawing`);

      await ev(`${H}.view.setTool('line'); true`);
      const startCancelled = await canvasPoint(320, 240), endCancelled = await canvasPoint(365, 265);
      await cdp('Input.dispatchMouseEvent', {type: 'mousePressed', button: 'left', buttons: 1, ...startCancelled});
      await cdp('Input.dispatchMouseEvent', {type: 'mouseMoved', buttons: 1, ...endCancelled});
      assert.equal(await ev(`!!${H}.view.svg.querySelector('.eev-drawing-preview')`), true, `${app}: preview uses the document geometry`);
      await key('Escape', 'Escape', 27);
      await cdp('Input.dispatchMouseEvent', {type: 'mouseReleased', button: 'left', buttons: 0, ...endCancelled});
      assert.equal(await shapeCount(), 6, `${app}: Escape drops only the preview`);

      // Drawn geometry must not take over the entire rectangle around an unfilled box.
      const box = await ev(`${H}.doc.state.components.find(c => c.type === 'drawing' && c.params.kind === 'box')`);
      const secondCorner = JSON.parse(box.params.points)[1];
      // Stay between the west and north resize grips to exercise outline dragging.
      const edge = {x: box.position.x + secondCorner.x / 4, y: box.position.y};
      await ev(`${H}.view.setTool('select'); true`);
      await click(await canvasPoint(box.position.x + secondCorner.x / 2, edge.y + secondCorner.y / 2));
      assert.deepEqual(await ev(`${H}.view.getSelection()`), [], `${app}: empty box interior leaves the canvas selectable`);
      await click(await canvasPoint(edge.x, edge.y));
      assert.deepEqual(await ev(`${H}.view.getSelection()`), [`c:${box.id}`], `${app}: box outline is selectable`);
      assert.equal(await ev(`!!document.querySelector('.eev-drawings-behind [data-id="${box.id}"]')`), true, `${app}: box rendered behind the model`);
      await new Promise((r) => setTimeout(r, 250));   // the selected item's settings appear in the toolbar and may reflow it: measure the canvas after that
      await drag(await canvasPoint(edge.x, edge.y), await canvasPoint(edge.x, edge.y + 20));
      assert.equal(await ev(`${H}.doc.getComponent(${JSON.stringify(box.id)}).position.y`), box.position.y + 20, `${app}: outline drag moves box`);
      await ev(`${H}.view.setSelection(['c:${box.id}']); ${H}.view.openContextMenu(400,300); true`);
      await ev("document.querySelector('[data-action=artwork-front]').click(); true");
      assert.equal(await ev(`${H}.doc.getComponent('${box.id}').params.behind`), false, `${app}: bring to front`);
      await ev(`${H}.view.openContextMenu(400,300); document.querySelector('[data-action=artwork-back]').click(); true`);
      assert.equal(await ev(`${H}.doc.getComponent('${box.id}').params.behind`), true, `${app}: send to back`);
      const circleId = await ev(`${H}.doc.state.components.find(c=>c.type==='drawing' && c.params.kind==='circle').id`);
      await ev(`${H}.view.setSelection(['c:${box.id}','c:${circleId}']); ${H}.view.openContextMenu(400,300); true`);
      assert.equal(await ev("!!document.querySelector('[data-action=artwork-group] svg')"), true, `${app}: group has icon`);
      await ev("document.querySelector('[data-action=artwork-group]').click(); true");
      const groupId = await ev(`${H}.doc.getComponent('${box.id}').params.groupId`);
      assert.ok(groupId);
      assert.equal(await ev(`${H}.doc.getComponent('${circleId}').params.groupId`), groupId);
      await ev(`${H}.view.setSelection(['c:${circleId}']); true`);
      assert.deepEqual(new Set(await ev(`${H}.view.getSelection()`)), new Set([`c:${box.id}`,`c:${circleId}`]), `${app}: selecting group selects all members`);
      await ev(`${H}.view.openContextMenu(400,300); document.querySelector('[data-action=artwork-ungroup]').click(); true`);
      assert.equal(await ev(`${H}.doc.getComponent('${box.id}').params.groupId`), '');
      await ev(`${H}.view.undo(); true`);
      assert.equal(await ev(`${H}.doc.getComponent('${box.id}').params.groupId`), groupId, `${app}: undo restores grouping`);
      await ev(`${H}.view.redo(); true`);

      // Changing a property after drawing must update the selected shape while its tool is still active.
      for (const kind of ['arrow', 'circle', 'box']) {
        const id = await ev(`${H}.doc.state.components.find(c => c.params.kind === '${kind}').id`);
        await ev(`${H}.view.setTool('${kind}'); ${H}.view.setSelection(['c:${id}']); true`);
        await ev(`${H}.view.inspector.show('${id}');true`);
        assert.equal(await ev(`!!document.querySelector('[data-param=arrowStart]')`),kind==='arrow',`${app}: ${kind} inspector shows arrowheads only for arrows`);
        assert.equal(await ev(`!!document.querySelector('[data-param=arrowEnd]')`),kind==='arrow');
        assert.equal(await ev(`!!document.querySelector('[data-param=cornerRadius]')`),kind==='box');
        await ev(`${H}.view.inspector.hide();true`);
        await ev("document.querySelector('#tool-drawing').click(); true");
        assert.deepEqual(await ev(`[...document.querySelectorAll('.eev-drawing-properties:not(.is-inline) > .eev-property-submenu:not([hidden])')].map(x=>x.dataset.property)`),kind==='box'?['style','width','color','cornerRadius','fill','opacity']:kind==='circle'?['style','width','color','fill','opacity']:['style','width','color','arrowStart','arrowEnd'],`${app}: ${kind} property order and visibility`);
        assert.deepEqual(await ev(`[...document.querySelectorAll('[data-property=width] button')].map(x=>x.dataset.value)`),['1','2','4','6']);
        assert.equal(await ev("document.querySelectorAll('.eev-property-submenu[open]').length"), 0, 'Property options start collapsed');
        await ev("document.querySelector('[data-property=color] summary').click(); true");
        await ev("document.querySelector('[data-property=color] [data-value=\"#ef4444\"]').click(); true");
        assert.equal(await ev(`${H}.doc.getComponent('${id}').params.color`), '#ef4444', `${app}: ${kind} receives stroke color while drawing tool remains active`);
        assert.equal(await ev(`getComputedStyle(${H}.view.svg.querySelector('[data-id="${id}"] > g').lastElementChild).stroke`), 'rgb(239, 68, 68)', `${app}: ${kind} renders chosen stroke color`);
        await ev("document.querySelector('[data-property=style] summary').click(); true");
        await wait(() => ev("!document.querySelector('[data-property=color]').open"), 'Opening one property closes the previous submenu');
        await ev("document.querySelector('[data-property=style] [data-value=dashed]').click(); true");
        await ev("document.querySelector('[data-property=width] summary').click(); true");
        await ev("document.querySelector('[data-property=width] [data-value=\"4\"]').click(); true");
        assert.equal(await ev(`${H}.doc.getComponent('${id}').params.strokeWidth`), 4);
        assert.equal(await ev(`${H}.doc.getComponent('${id}').params.strokeStyle`), 'dashed');
        if (kind === 'arrow') {
          for (const [end, value] of [['arrowStart','dot'], ['arrowEnd','closed']]) {
            await ev(`document.querySelector('[data-property=${end}] summary').click(); document.querySelector('[data-property=${end}] [data-value=${value}]').click(); true`);
            assert.equal(await ev(`${H}.doc.getComponent('${id}').params.${end}`), value);
          }
          assert.equal(await ev(`${H}.view.svg.querySelector('[data-id="${id}"] [data-arrow-tip=start]').tagName`), 'circle');
        }
        if (kind !== 'arrow') {
          await ev("document.querySelector('[data-property=fill] summary').click(); true");
          await ev("document.querySelector('[data-property=fill] [data-value=\"#22c55e\"]').click(); true");
          assert.equal(await ev(`${H}.doc.getComponent('${id}').params.fill`), '#22c55e', `${app}: ${kind} receives chosen fill`);
          await ev("document.querySelector('[data-property=opacity] summary').click(); true");
          assert.equal(await ev("document.querySelector('[data-property=opacity] [data-value=\"1\"]').getAttribute('aria-pressed')"), 'true');
          assert.equal(await ev("document.querySelectorAll('[data-property=opacity] .eev-opacity-button .eev-opacity-icon').length"), 4);
          assert.deepEqual(await ev(`[...document.querySelectorAll('[data-property=opacity] button')].map(x=>x.dataset.value)`),['0.13','0.25','0.5','1']);
          assert.equal(await ev(`document.querySelector('[data-property=opacity] summary span').textContent`),'Transparency');
          assert.equal(await ev("document.querySelector('[data-property=opacity]').textContent.includes('%')"), false);
          await ev("document.querySelector('[data-property=opacity] [data-value=\"0.13\"]').click(); true");
          assert.equal(await ev(`${H}.doc.getComponent('${id}').params.opacity`), 0.13, `${app}: 13% opacity is applied`);
          await ev("document.querySelector('[data-property=opacity] [data-value=\"0.5\"]').click(); true");
          assert.equal(await ev(`${H}.doc.getComponent('${id}').params.opacity`), 0.5, `${app}: ${kind} applies opacity`);
          assert.equal(await ev(`${H}.view.svg.querySelector('[data-id="${id}"] > g').lastElementChild.getAttribute('opacity')`), '0.5');
          await ev("document.querySelector('[data-property=style] summary').click(); document.querySelector('[data-property=style] [data-value=none]').click(); true");
          assert.equal(await ev(`${H}.doc.getComponent('${id}').params.strokeStyle`), 'none');
          assert.equal(await ev(`${H}.view.svg.querySelector('[data-id="${id}"] > g').lastElementChild.getAttribute('stroke')`), 'none');
        }
        if (kind === 'box') {
          assert.equal(await ev(`${H}.doc.getComponent('${id}').params.cornerRadius`), 8);
          await ev("document.querySelector('[data-property=cornerRadius] summary').click(); document.querySelector('[data-property=cornerRadius] [data-value=\"4\"]').click(); true");
          assert.equal(await ev(`(()=>{const buttons=[...document.querySelectorAll('[data-property=cornerRadius] button')];return buttons.length===4 && buttons.every(b=>Math.abs(b.getBoundingClientRect().top-buttons[0].getBoundingClientRect().top)<1)})()`),true,`${app}: four corner choices fit in one row`);
          assert.equal(await ev(`${H}.view.svg.querySelector('[data-id="${id}"] > g rect').getAttribute('rx')`), '4');
        }
        await ev("document.querySelectorAll('.eev-property-submenu').forEach(e => e.open = false); document.querySelector('#canvas-drawing-palette').hidePopover(); true");
      }
      console.log(`PASS  ${app} active drawing properties and compact submenus`);

      await ev("document.querySelector('#tool-drawing').click(); document.querySelector('#tool-text').click(); true");
      await click(await canvasPoint(350, 245));
      await wait(() => ev("!!document.querySelector('.eev-note-editor')"), `${app} opens text entry`);
      const source = String.raw`test $\frac{1}{2}$`;
      await cdp('Input.insertText', {text: source});
      await key('Enter', 'Enter', 13);
      assert.equal(await ev(`${H}.doc.state.components.at(-1).params.text`), source);
      await wait(() => ev(`!!${H}.view.svg.querySelector('.eev-note-math path')`), `${app} renders LaTeX as vector paths`);
      const noteId = await ev(`${H}.doc.state.components.at(-1).id`);
      await ev(`${H}.stack.setParam('${noteId}','width',24);true`);
      const notePosition=await ev(`${H}.doc.getComponent('${noteId}').position`);
      const editPoint=await ev(`${H}.view.worldToClient(${notePosition.x+4},${notePosition.y+5})`);
      await ev(`${H}.view.svg.dispatchEvent(new MouseEvent('dblclick',{bubbles:true,clientX:${editPoint.x},clientY:${editPoint.y},button:0}));true`);
      await wait(()=>ev(`!!document.querySelector('.eev-note-editor')`),`${app} edits a narrow LaTeX note`);
      const editorBounds=await ev(`(()=>{const e=document.querySelector('.eev-note-editor'),r=e.getBoundingClientRect(),p=e.parentElement.getBoundingClientRect();return {value:e.value,clientWidth:e.clientWidth,scrollWidth:e.scrollWidth,clientHeight:e.clientHeight,scrollHeight:e.scrollHeight,inside:r.left>=p.left-1&&r.right<=p.right+1&&r.top>=p.top-1&&r.bottom<=p.bottom+1}})()`);
      assert.equal(editorBounds.value,source);assert.ok(editorBounds.clientWidth>24,`${app}: editor expands beyond the note width`);
      assert.ok(editorBounds.scrollWidth<=editorBounds.clientWidth+1 && editorBounds.scrollHeight<=editorBounds.clientHeight+1,`${app}: entire short LaTeX source is visible`);
      assert.equal(editorBounds.inside,true,`${app}: editor stays inside the canvas`);
      const longEditor=await ev(`(()=>{const e=document.querySelector('.eev-note-editor');e.value='x'.repeat(5000);e.dispatchEvent(new Event('input',{bubbles:true}));const r=e.getBoundingClientRect(),p=e.parentElement.getBoundingClientRect();return {inside:r.left>=p.left-1&&r.right<=p.right+1&&r.top>=p.top-1&&r.bottom<=p.bottom+1,scroll:e.scrollHeight>e.clientHeight,overflow:getComputedStyle(e).overflowY}})()`);
      assert.equal(longEditor.inside,true,`${app}: long source remains within canvas`);
      assert.equal(longEditor.scroll,true,`${app}: long source can scroll`);assert.equal(longEditor.overflow,'auto');
      await key('Escape','Escape',27);assert.equal(await ev(`${H}.doc.getComponent('${noteId}').params.width`),24,`${app}: editing does not resize the note`);
      await ev(`${H}.stack.setParam('${noteId}','width',0);true`);
      await ev("document.querySelector('#tool-drawing').click(); true");
      assert.equal(await ev("document.querySelector('[data-property=color] summary span').textContent"), 'Text color');
      for (const key of ['bold','italic','underline']) await ev(`document.querySelector('[data-format=${key}]').click(); true`);
      for (const key of ['left','center','right','justify']) {
        await ev(`document.querySelector('[data-align=${key}]').click(); true`);
        assert.equal(await ev(`${H}.doc.getComponent('${noteId}').params.align`), key);
      }
      assert.deepEqual(await ev(`['bold','italic','underline'].map(k=>${H}.doc.getComponent('${noteId}').params[k])`), [true,true,true]);
      assert.equal(await ev(`${H}.view.svg.querySelector('[data-id="${noteId}"] .eev-note-text').getAttribute('font-weight')`), 'bold');
      await ev("document.querySelector('#canvas-drawing-palette').hidePopover(); true");
      await ev(`${H}.view.setTool('select'); true`);
      const blank = await canvasPoint(60, 290);
      await ev(`${H}.view.svg.dispatchEvent(new MouseEvent('dblclick',{bubbles:true,clientX:${blank.x},clientY:${blank.y},button:0})); true`);
      await wait(() => ev("!!document.querySelector('.eev-note-editor')"), `${app} double click creates text`);
      await cdp('Input.insertText', {text:'Double click'});
      await key('Enter', 'Enter', 13);
      assert.equal(await ev(`${H}.doc.state.components.at(-1).params.text`), 'Double click');
      // Leave a reviewable browser artifact showing the shared drawing properties UI.
      if (app === 'fastsim') {
        await ev(`${H}.view.setSelection(['c:'+${H}.doc.state.components.find(c=>c.type==='drawing').id]); true`);
        await ev("document.querySelector('#tool-drawing').click(); true");
        const screenshot = await cdp('Page.captureScreenshot', {format: 'png', captureBeyondViewport: false});
        const artifactDir = resolve(root, 'artifacts'); await mkdir(artifactDir, {recursive: true});
        await writeFile(join(artifactDir, 'canvas-workspace-preview.png'), Buffer.from(screenshot.data, 'base64'));
        await ev("document.querySelector('#canvas-drawing-palette').hidePopover(); true");
      }
      const artwork = () => ev(`${H}.doc.state.components.filter(c => c.type === 'drawing').map(c => ({
        position: c.position, rotation: c.rotation, mirror: c.mirror, params: c.params
      }))`);
      const savedArtwork = await artwork();
      if (app === 'spice') {
        const svg = await ev(`${H}.schematicSvg()`);
        assert.ok(svg.includes('eev-note-math') && svg.includes('eev-drawings-behind'), 'SPICE SVG includes formulas and drawings');
        const reopened = await ev(`${H}.openNetlistText(${H}.netlist.getFullText(), 'drawing.cir')`);
        assert.equal(reopened.ok, true, `SPICE reopens drawing from .cir: ${reopened.message ?? ''}`);
      } else {
        const reopened = await ev(`${H}.openModelText(JSON.stringify(${H}.buildModel()), 'drawing.json').ok`);
        assert.equal(reopened, true, 'FastSim reopens drawing from JSON');
        assert.deepEqual(await artwork(), savedArtwork, 'FastSim JSON preserves drawing data');
        const reopenedText = await ev(`${H}.openModelText(${H}.printEvlmModel(${H}.buildModel()).text, 'drawing.evlm').ok`);
        assert.equal(reopenedText, true, 'FastSim reopens drawing from .evlm');
      }
      assert.equal(await shapeCount(), 6, `${app}: all drawing tools persist on reload`);
      assert.deepEqual(await artwork(), savedArtwork, `${app}: reload preserves drawing position, geometry and style`);
      assert.equal(await ev(`${H}.doc.state.components.find(c => c.type === 'note').params.text`), source);

      for (const kind of ['line', 'arrow', 'box']) {
        await ev(`${H}.view.setTool('${kind}'); true`);
        await drag(await canvasPoint(360, 210), await canvasPoint(407, 243), 8);
        const points = JSON.parse(await ev(`${H}.doc.state.components.at(-1).params.points`));
        assert.ok(Math.abs(points[1].x-points[1].y) < 1e-9, `${app}: Shift constrains ${kind}`);
        await ev(`${H}.view.undo(); true`);
      }
      for (const modifiers of [0, 2]) {
        await ev(`${H}.view.setTool('arrow'); true`);
        await drag(await canvasPoint(363, 213), await canvasPoint(407, 243), modifiers);
        const shape = await ev(`${H}.doc.state.components.at(-1)`);
        const [first, last] = JSON.parse(shape.params.points);
        if (modifiers) {
          for (const value of [shape.position.x, shape.position.y, last.x, last.y]) assert.ok(Math.abs(value % 10) < 1e-9, `${app}: Ctrl snaps artwork to grid`);
          assert.ok(Math.abs(last.x-last.y) > 1, `${app}: Ctrl does not lock the angle`);
        } else {
          assert.ok(shape.position.x % 10 !== 0, `${app}: drawing is free of grid snap without Ctrl`);
          assert.deepEqual(first, {x:0,y:0});
        }
        await ev(`${H}.view.undo(); true`);
      }

      // Resize the arrow by its real endpoint handle. One history step restores both its points.
      const arrow = await ev(`${H}.doc.state.components.find(c=>c.type==='drawing'&&c.params.kind==='arrow')`);
      await ev(`${H}.view.setTool('select'); ${H}.view.setSelection(['c:'+${JSON.stringify(arrow.id)}]); true`);
      const pointHandle = async (id, handle) => ev(`(()=>{const e=${H}.view.svg.querySelector('[data-artwork-id="${id}"][data-handle="${handle}"]');const r=e.getBoundingClientRect();return{x:r.x+r.width/2,y:r.y+r.height/2}})()`);
      const oldPoints = arrow.params.points;
      await ev("document.querySelector('#canvas-drawing-palette').hidePopover(); true");
      const handleAt = await pointHandle(arrow.id,'point-1');
      const resizeTo = await ev(`${H}.view.worldToClient(${arrow.position.x+90},${arrow.position.y+80})`);
      const hit = await ev(`document.elementFromPoint(${handleAt.x},${handleAt.y})?.outerHTML`);
      await ev(`${H}.view.svg.__resizeEvents=[]; for(const type of ['pointerdown','pointermove','pointerup']) ${H}.view.svg.addEventListener(type,e=>${H}.view.svg.__resizeEvents.push([type,e.target?.outerHTML?.slice(0,120),e.clientX,e.clientY]),{once:false}); true`);
      await drag(handleAt, resizeTo);
      assert.notEqual(await ev(`${H}.doc.getComponent(${JSON.stringify(arrow.id)}).params.points`), oldPoints, `${app}: endpoint handle resizes artwork (hit=${String(hit)}; events=${JSON.stringify(await ev(`${H}.view.svg.__resizeEvents`))}; from=${JSON.stringify(handleAt)}; to=${JSON.stringify(resizeTo)})`);
      await ev("document.querySelector('#act-undo').click(); true");
      await wait(()=>ev(`${H}.doc.getComponent(${JSON.stringify(arrow.id)}).params.points===${JSON.stringify(oldPoints)}`),`${app} resize is one undo step`);
      // A cancelled pointer gesture must leave the geometry untouched.
      const handleStart = await pointHandle(arrow.id,'point-1'), handleEnd = await ev(`${H}.view.worldToClient(${arrow.position.x+100},${arrow.position.y+95})`);
      await cdp('Input.dispatchMouseEvent',{type:'mouseMoved',...handleStart});
      await cdp('Input.dispatchMouseEvent',{type:'mousePressed',button:'left',buttons:1,...handleStart});
      await cdp('Input.dispatchMouseEvent',{type:'mouseMoved',buttons:1,...handleEnd}); await key('Escape','Escape',27);
      await cdp('Input.dispatchMouseEvent',{type:'mouseReleased',button:'left',buttons:0,...handleEnd});
      assert.equal(await ev(`${H}.doc.getComponent(${JSON.stringify(arrow.id)}).params.points`),oldPoints,`${app}: Escape cancels artwork resize`);

      const beforeImagePaste=await ev(`${H}.doc.state.components.length`);
      const pasteAccepted=await ev(`(()=>{const raw=atob('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAusB9Wl6bAoAAAAASUVORK5CYII='),data=new DataTransfer();data.items.add(new File([Uint8Array.from(raw,c=>c.charCodeAt(0))],'clipboard.png',{type:'image/png'}));const event=new ClipboardEvent('paste',{clipboardData:data,bubbles:true,cancelable:true});${H}.view.svg.dispatchEvent(event);return event.defaultPrevented})()`);
      assert.equal(pasteAccepted,true,`${app}: image clipboard paste is handled`);
      await wait(()=>ev(`${H}.doc.state.components.length===${beforeImagePaste+1}`),`${app} clipboard image inserted`);
      assert.equal(await ev(`${H}.doc.state.components.at(-1).params.kind`),'image');
      assert.equal(await ev(`${H}.view.getSelection().includes('c:'+${H}.doc.state.components.at(-1).id)`),true,`${app}: pasted image is selected`);
      assert.equal(await ev(`(()=>{const c=${H}.doc.state.components.at(-1),v=${H}.view.getViewBox();return Math.abs(c.position.x+c.params.width/2-(v.x+v.w/2))<=1&&Math.abs(c.position.y+c.params.height/2-(v.y+v.h/2))<=1})()`),true,`${app}: pasted image is centered`);
      await ev(`document.querySelector('#act-undo').click();true`);
      assert.equal(await ev(`${H}.doc.state.components.length`),beforeImagePaste,`${app}: clipboard image is one undo step`);
      assert.equal(await ev(`(()=>{const f=document.createElementNS('http://www.w3.org/2000/svg','foreignObject'),field=document.createElement('textarea'),data=new DataTransfer();f.append(field);${H}.view.svg.append(f);data.items.add(new File(['a'],'image.png',{type:'image/png'}));const event=new ClipboardEvent('paste',{clipboardData:data,bubbles:true,cancelable:true});field.dispatchEvent(event);f.remove();return event.defaultPrevented})()`),false,`${app}: paste in text fields is not intercepted`);
      console.log(`PASS  ${app} clipboard image insertion and undo`);
      const imageId = await ev(`(()=>{${H}.view.addImage('data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAusB9Wl6bAoAAAAASUVORK5CYII=',120,60);return ${H}.doc.state.components.at(-1).id})()`);
      const imageBefore = await ev(`${H}.doc.getComponent(${JSON.stringify(imageId)})`);
      await ev(`${H}.view.setSelection(['c:'+${JSON.stringify(imageId)}]); true`);
      await ev(`${H}.view.openContextMenu(450,300); document.querySelector('[data-action="selection-export"]').click(); true`);
      assert.deepEqual(await ev(`[...document.querySelectorAll('.eev-submenu:not([hidden]) button')].map(b=>b.dataset.action)`), ['selection-export-png','selection-export-svg']);
      await ev(`${H}.view.closeMenu();true`);
      await ev(`${H}.view.openContextMenu(innerWidth-6,innerHeight-6); document.querySelector('[data-action="selection-export"]').click(); true`);
      assert.equal(await ev(`(()=>{const s=document.querySelector('.eev-submenu:not([hidden])'),r=s.getBoundingClientRect(),m=document.querySelector('.eev-menu').getBoundingClientRect();return r.top>=m.top-1&&r.bottom<=m.bottom+1&&r.right<=innerWidth&&r.left>=0&&r.bottom<=innerHeight})()`),true,`${app}: export submenu remains visible at viewport edge`);
      await ev(`${H}.view.closeMenu();true`);
      await drag(await pointHandle(imageId,'se'), await ev(`${H}.view.worldToClient(${imageBefore.position.x+180},${imageBefore.position.y+110})`));
      const imageAfter = await ev(`${H}.doc.getComponent(${JSON.stringify(imageId)})`);
      assert.ok(Math.abs(imageAfter.params.width/imageAfter.params.height-2)<0.03,`${app}: image resize preserves aspect ratio`);
      await ev(`${H}.view.setSelection(['c:'+${JSON.stringify(imageId)}]); true`);
      const exportCheck = await ev(`(async()=>{const {canvasSvg,exportCanvas}=await import('/assets/js/editor/view/canvas-export.js?v=1.1.168');const selected=canvasSvg(${H}.view,{selection:true});const ids=[...new DOMParser().parseFromString(selected,'image/svg+xml').querySelectorAll('[data-id]')].map(n=>n.getAttribute('data-id'));const allIds=[...${H}.view.svg.querySelectorAll('.eev-comp')].map(n=>n.getAttribute('data-id'));window.__blobs=[];const make=URL.createObjectURL;URL.createObjectURL=b=>{window.__blobs.push(b);return make.call(URL,b)};const click=HTMLAnchorElement.prototype.click;HTMLAnchorElement.prototype.click=function(){};try{await exportCanvas(${H}.view,{format:'svg',selection:true,name:'selected'});const svg=await window.__blobs.at(-1).text();await exportCanvas(${H}.view,{format:'png',selection:true,name:'selected'});return {ids,allIds,svg,types:window.__blobs.map(b=>b.type),clicked:window.__blobs.length}}finally{URL.createObjectURL=make;HTMLAnchorElement.prototype.click=click}})()`);
      assert.deepEqual(exportCheck.ids,[imageId],`${app}: selected SVG contains only the selected artwork`);
      assert.ok(exportCheck.allIds.length>1,`${app}: unselected items exist in source canvas`);
      assert.ok(!exportCheck.svg.includes(`data-id="${exportCheck.allIds.find(id=>id!==imageId)}"`),`${app}: selected SVG filters unselected objects`);
      assert.deepEqual(exportCheck.types,['image/svg+xml;charset=utf-8','image/png'],`${app}: SVG and PNG export create expected blobs`);
      const areaExport = await ev(`(async()=>{const {exportCanvas}=await import('/assets/js/editor/view/canvas-export.js?v=1.1.168');const ns='http://www.w3.org/2000/svg',svg=document.createElementNS(ns,'svg');svg.innerHTML='<g class="eev-comps"><rect x="10" y="20" width="30" height="40" fill="red"/><rect x="90" y="70" width="30" height="15" fill="blue"/><rect x="130" y="10" width="20" height="20" fill="green"/></g>';document.body.append(svg);let clipped=0;const view={svg,getSelection:()=>[]},area={x:0,y:0,w:100,h:100},blobs=[],make=URL.createObjectURL,click=HTMLAnchorElement.prototype.click;URL.createObjectURL=b=>{blobs.push(b);return make.call(URL,b)};HTMLAnchorElement.prototype.click=function(){};try{await exportCanvas(view,{format:'svg',area,onClipped:()=>clipped++});const xml=new DOMParser().parseFromString(await blobs.at(-1).text(),'image/svg+xml').documentElement;await exportCanvas(view,{format:'png',area,dpi:600});const bytes=new Uint8Array(await blobs.at(-1).arrayBuffer()),d=new DataView(bytes.buffer);let unexpectedClip=0;await exportCanvas(view,{format:'svg',area:{x:0,y:0,w:80,h:70},onClipped:()=>unexpectedClip++});return {unexpectedClip,box:xml.getAttribute('viewBox').split(' ').map(Number),width:xml.getAttribute('width'),height:xml.getAttribute('height'),clipped,pngWidth:d.getUint32(16),pngHeight:d.getUint32(20),chunk:String.fromCharCode(...bytes.slice(37,41)),ppm:d.getUint32(41)}}finally{svg.remove();URL.createObjectURL=make;HTMLAnchorElement.prototype.click=click}})()`);
      assert.equal(areaExport.clipped,1, `${app}: clipping triggers notification`);
      assert.equal(areaExport.unexpectedClip,0, `${app}: fully contained artwork does not trigger clipping notification`);
      assert.deepEqual(areaExport.box, [10,20,90,65], `${app}: SVG crops whitespace and clips crossing shapes`);
      assert.ok(areaExport.width.endsWith('mm') && areaExport.height.endsWith('mm'), `${app}: SVG preserves physical dimensions`);
      assert.deepEqual([areaExport.pngWidth,areaExport.pngHeight], [563,407], `${app}: PNG pixel dimensions use 600 DPI`);
      assert.equal(areaExport.chunk,'pHYs'); assert.equal(areaExport.ppm,23622, `${app}: PNG stores requested resolution`);

      if (app === 'fastsim') {
        const tabsBeforeNew = await ev("document.querySelectorAll('.eev-tab').length");
        const activeTabIndex = await ev("[...document.querySelectorAll('.eev-tab')].findIndex(b=>b.getAttribute('aria-selected')==='true')");
        const firstId = (await ev(`${H}.view.getSelection()`))[0];
        const firstViewBox = await ev(`${H}.view.svg.getAttribute('viewBox')`);
        await ev(`${H}.view.zoomBy(1.25); true`);
        const zoomedBox = await ev(`${H}.view.svg.getAttribute('viewBox')`);
        await ev("document.querySelector('#ce-menu-btn').click(); document.querySelector('[data-menu-action=new]').click(); true");
        assert.equal(await ev(`${H}.doc.state.components.length`),0,`${app}: New creates an empty project tab`);
        await insert('resistor',170,150);
        assert.equal(await ev("document.querySelectorAll('.eev-tab').length"),tabsBeforeNew+1,`${app}: New creates another document tab`);
        await ev(`document.querySelectorAll('.eev-tab')[${activeTabIndex}].click(); true`);
        assert.ok((await ev(`${H}.view.getSelection()`)).includes(firstId),`${app}: tab switch restores selection`);
        assert.equal(await ev(`${H}.view.svg.getAttribute('viewBox')`),zoomedBox,`${app}: tab switch restores zoom`);
        assert.ok(await enabled('undo'),`${app}: tab switch restores independent history`);
        await ev("document.querySelectorAll('.eev-tab')[document.querySelectorAll('.eev-tab').length-1].click(); true");
        assert.equal(await ev(`${H}.doc.state.components.length`),1,`${app}: other tab retains independent document`);
        await ev("document.querySelector('#ce-menu-btn').click(); document.querySelector('[data-menu-action=close]').click(); true");
        await wait(()=>ev("!!document.querySelector('.canvas-close-dialog')"),`${app} dirty tab close prompt`);
        await ev("[...document.querySelectorAll('.canvas-close-dialog button')].find(b=>b.textContent==='Cancel').click(); true");
        await wait(()=>ev("!document.querySelector('.canvas-close-dialog')"), `${app} Cancel finishes closing the prompt`);
        assert.equal(await ev("document.querySelectorAll('.eev-tab').length"),tabsBeforeNew+1,`${app}: close Cancel keeps tab`);
        await ev("document.querySelector('.eev-tab-wrap.is-active .eev-tab-x').click(); true");
        await wait(()=>ev("!!document.querySelector('.canvas-close-dialog')"),`${app} second close prompt`);
        await ev("[...document.querySelectorAll('.canvas-close-dialog button')].find(b=>b.textContent==='Discard').click(); true");
        await wait(()=>ev(`document.querySelectorAll('.eev-tab').length===${tabsBeforeNew}`),`${app} close Discard removes tab`);
        // Restoring the initial view also exercises snapshot restoration after tab removal.
        assert.ok(firstViewBox && zoomedBox,`${app}: independent zoom snapshots were valid`);
      }
      console.log(`PASS  ${app} drawing tools and LaTeX note`);
    };
    await check();
    const originalTab=await ev(`[...document.querySelectorAll('.eev-tab')].findIndex(b=>b.getAttribute('aria-selected')==='true')`);
    const tabsBeforeAreas=await ev(`document.querySelectorAll('.eev-tab').length`);
    await ev(`${H}.view.setSelection([]);${H}.view.openContextMenu(450,300);document.querySelector('[data-action="guide-add"]').click();document.querySelector('[data-action="guide-single"]').click();true`);
    const firstGuide=await ev(`document.querySelector('.canvas-guide-boundary').getAttribute('x')`);
    await ev(`document.querySelector('#ce-menu-btn').click();document.querySelector('[data-menu-action="new"]').click();true`);
    assert.equal(await ev(`document.querySelectorAll('.canvas-figure-handle').length`),0,`${app}: new tab starts without previous drawing areas`);
    await ev(`${H}.view.openContextMenu(600,350);document.querySelector('[data-action="guide-add"]').click();document.querySelector('[data-action="guide-double"]').click();true`);
    await ev(`document.querySelectorAll('.eev-tab')[${originalTab}].click();true`);
    assert.equal(await ev(`document.querySelectorAll('.canvas-figure-handle').length`),1,`${app}: first tab restores its own area`);
    assert.equal(await ev(`document.querySelector('.canvas-guide-boundary').getAttribute('x')`),firstGuide);
    await ev(`document.querySelectorAll('.eev-tab')[document.querySelectorAll('.eev-tab').length-1].click();true`);
    assert.equal(await ev(`document.querySelectorAll('.canvas-figure-handle').length`),1,`${app}: second tab restores its own area`);
    await ev(`document.querySelectorAll('.eev-tab-wrap')[document.querySelectorAll('.eev-tab-wrap').length-1].querySelector('.eev-tab-x').click();true`);
    await wait(()=>ev(`document.querySelectorAll('.eev-tab').length===${tabsBeforeAreas}`),`${app} closes guide test tab`);
    console.log(`PASS  ${app} drawing areas are independent by tab`);
    const shortcut=async(key,code,vk)=>{await cdp('Input.dispatchKeyEvent',{type:'keyDown',key,code,windowsVirtualKeyCode:vk,modifiers:1});await cdp('Input.dispatchKeyEvent',{type:'keyUp',key,code,windowsVirtualKeyCode:vk,modifiers:1});};
    await shortcut('n','KeyN',78);
    await wait(()=>ev(`document.querySelectorAll('.eev-tab').length===${tabsBeforeAreas+1}`),`${app} Alt+N opens a tab`);
    await shortcut('w','KeyW',87);
    await wait(()=>ev(`document.querySelectorAll('.eev-tab').length===${tabsBeforeAreas}`),`${app} Alt+W closes a tab`);
    const activeBeforeContext=await ev(`document.querySelector('.eev-tab-wrap.is-active').dataset.tabId`);
    await ev(`document.querySelector('#ce-menu-btn').click();document.querySelector('[data-menu-action="new"]').click();true`);
    const temporaryTab=await ev(`document.querySelector('.eev-tab-wrap.is-active').dataset.tabId`);
    await ev(`document.querySelectorAll('.eev-tab')[0].dispatchEvent(new MouseEvent('contextmenu',{bubbles:true,button:2,clientX:80,clientY:100}));true`);
    assert.deepEqual(await ev(`[...document.querySelectorAll('.s-ctx [data-id]')].map(x=>x.dataset.id)`),['tab-move-left','tab-move-right','tab-save','tab-saveas','tab-rename','tab-duplicate','tab-close','tab-close-others']);
    assert.equal(await ev(`document.querySelector('.s-ctx [data-id=tab-move-left]').getAttribute('aria-disabled')`),'true');
    const originalFirst=await ev(`document.querySelectorAll('.eev-tab-name')[0].textContent`);
    await ev(`document.querySelector('.s-ctx [data-id=tab-move-right]').click();true`);
    assert.equal(await ev(`document.querySelectorAll('.eev-tab-name')[1].textContent`),originalFirst,`${app}: context menu reorders the targeted inactive tab`);
    await ev(`document.querySelector('.eev-tab-wrap[data-tab-id="${temporaryTab}"] .eev-tab').dispatchEvent(new MouseEvent('contextmenu',{bubbles:true,button:2,clientX:80,clientY:100}));document.querySelector('.s-ctx [data-id=tab-close]').click();true`);
    await ev(`document.querySelector('.canvas-close-dialog button:nth-of-type(2)')?.click();true`);
    await wait(()=>ev(`document.querySelectorAll('.eev-tab').length===${tabsBeforeAreas}`),`${app} closes target from tab context menu`);
    await ev(`document.querySelector('.eev-tab-wrap[data-tab-id="${activeBeforeContext}"] .eev-tab').click();true`);
    console.log(`PASS  ${app} shared tab context menu and ordering`);
    await ev(`(()=>{window.__originalPrompt=window.prompt;window.prompt=()=> 'Projeto Teste';document.querySelector('#ce-menu-btn').click();document.querySelector('[data-menu-action="rename"]').click();return true})()`);
    assert.equal(await ev(`document.querySelector('.eev-tab[aria-selected="true"] .eev-tab-name').textContent`),'Projeto Teste',`${app}: rename updates the active tab`);
    await ev(`(()=>{window.__originalPicker=window.showSaveFilePicker;window.__pickerCount=0;window.__savedTexts=[];window.showSaveFilePicker=async()=>{window.__pickerCount++;return {name:${JSON.stringify(app==='spice'?'Projeto Salvo.cir':'Projeto Salvo.json')},createWritable:async()=>({write:async(text)=>{window.__savedTexts.push(text);if(window.__holdSave)await new Promise(resolve=>window.__releaseSave=resolve)},close:async()=>{},abort:async()=>{}})}};document.querySelector('#ce-menu-btn').click();document.querySelector('[data-menu-action="save-as"]').click();return true})()`);
    await wait(()=>ev(`window.__savedTexts.length===1`),`${app} Save as writes selected file`);
    await wait(()=>ev(`document.querySelector('.eev-tab[aria-selected="true"] .eev-tab-name').textContent==='Projeto Salvo'`),`${app} Save as updates name`);
    await ev(`document.querySelector('#ce-menu-btn').click();document.querySelector('[data-menu-action="save"]').click();true`);
    await wait(()=>ev(`window.__savedTexts.length===2`),`${app} Save writes same file`);
    assert.equal(await ev(`window.__pickerCount`),1,`${app}: Save reuses the selected handle`);
    await ev(`window.__holdSave=true;document.querySelector('#ce-menu-btn').click();document.querySelector('[data-menu-action="save"]').click();true`);
    await wait(()=>ev(`typeof window.__releaseSave==='function'`),`${app} delayed save started`);
    await ev(`${H}.stack.moveComponents([${H}.doc.state.components[0].id],10,0);window.__holdSave=false;window.__releaseSave();true`);
    await wait(()=>ev(`!!document.querySelector('.eev-tab[aria-selected="true"] .eev-tab-mod')`),`${app} editing during save stays dirty`);
    await ev(`document.querySelector('#ce-menu-btn').click();document.querySelector('[data-menu-action="save"]').click();true`);
    await wait(()=>ev(`window.__savedTexts.length===4 && !document.querySelector('.eev-tab[aria-selected="true"] .eev-tab-mod')`),`${app} subsequent save clears dirty state`);
    await ev(`document.querySelector('#ce-menu-btn').click();document.querySelector('[data-menu-action="duplicate"]').click();true`);
    assert.equal(await ev(`document.querySelectorAll('.eev-tab').length`),tabsBeforeAreas+1,`${app}: duplicate opens a new tab`);
    assert.equal(await ev(`document.querySelectorAll('.canvas-figure-handle').length`),1,`${app}: duplicate includes its own copy of the guide`);
    await ev(`document.querySelector('#ce-menu-btn').click();document.querySelector('[data-menu-action="save"]').click();true`);
    await wait(()=>ev(`window.__savedTexts.length===5`),`${app} duplicate Save`);
    assert.equal(await ev(`window.__pickerCount`),2,`${app}: duplicate has no original file handle`);
    await ev(`document.querySelectorAll('.eev-tab-wrap')[document.querySelectorAll('.eev-tab-wrap').length-1].querySelector('.eev-tab-x').click();true`);
    await wait(()=>ev(`document.querySelectorAll('.eev-tab').length===${tabsBeforeAreas}`),`${app} closes duplicate`);
    await ev(`window.prompt=window.__originalPrompt;if(window.__originalPicker)window.showSaveFilePicker=window.__originalPicker;else delete window.showSaveFilePicker;true`);
    console.log(`PASS  ${app} rename, Save as and independent duplicate`);
    await ev(`document.querySelector('#sim-config').click();true`);
    assert.equal(await ev(`document.querySelector('#sim-dialog').open`),true,`${app}: simulation settings open`);
    assert.deepEqual(await ev(`[...document.querySelectorAll('.ce-sim-types button')].map(b=>b.dataset.simType)`),['op','dc','ac','tran']);
    assert.equal(await ev(`document.querySelector('#sim-type').hidden && !document.querySelector('#sim-go') && !document.querySelector('#sim-type-btn') && !document.querySelector('#tool-probe')`),true);
    await ev(`document.querySelector('[data-sim-type="tran"]').click();true`);
    if (app === 'fastsim') {
      const modes = await ev(`(() => {
        const events = document.querySelector('#sim-switchingEvents');
        const mode = document.querySelector('#sim-diodeLocalization');
        const pwm = document.querySelector('#sim-resolution');
        const enabled = events.checked, previous = mode.value, grid = pwm.value;
        if (enabled) events.click();
        const disabled = mode.disabled;
        events.click();
        const active = !mode.disabled;
        const select = value => {
          mode.value = value;
          mode.dispatchEvent(new Event('change', {bubbles:true}));
          return ${H}.model.simulation.diodeLocalization;
        };
        const values = Array.from(mode.options, option => select(option.value));
        select(previous);
        if (!enabled) events.click();
        return {disabled, active, values, preserved: pwm.value === grid};
      })()`);
      assert.deepEqual(modes, {disabled:true, active:true, values:['off','fast','precise'], preserved:true});
    }
    const tranInput=app==='spice'?'#sim-tran-tstop':'#sim-tStop';
    await ev(`(()=>{const input=document.querySelector(${JSON.stringify(tranInput)});input.value='0.02';input.dispatchEvent(new Event('input',{bubbles:true}));input.dispatchEvent(new Event('change',{bubbles:true}));return true})()`);
    await ev(`(()=>{const input=document.querySelector(${JSON.stringify(tranInput)});input.value='0.1 s';input.dispatchEvent(new Event('input',{bubbles:true}));return true})()`);
    assert.notEqual(await ev(`document.querySelector(${JSON.stringify(tranInput)}).getAttribute('aria-invalid')`),'true',`${app}: time with unit is valid`);
    if(app==='fastsim') assert.equal(await ev(`${H}.model.simulation.tStop`),0.1,'FastSim stores seconds as a number');
    if(app==='fastsim') {   // resizable boxes: a TF with cols x rows draws a bigger body and keeps its pins in the middle of the sides
      const n0 = await ev(`${H}.doc.state.components.length`);
      await ev(`${H}.stack.addComponent({type:'tf',position:{x:400,y:300},params:{cols:6,rows:3}});true`);
      const tf = await ev(`${H}.doc.state.components.find((c)=>c.type==='tf'&&c.params.cols===6)`);
      assert.ok(tf, 'a tf with cols 6 rows 3 exists');
      const body = await ev(`(()=>{const r=[...${H}.view.svg.querySelectorAll('[data-sym="tf"] rect')].map((e)=>+e.getAttribute('width')).sort((a,b)=>b-a);return r[0]})()`);
      assert.equal(body, 100, 'the body of a 120 px wide box is 100 px (10 px leads on each side)');
      // one block for both domains: domain=discrete is the engine's dtf, and the drawing says z (not s)
      await ev(`${H}.stack.setParam(${JSON.stringify(tf.id)},'domain','discrete');true`);
      assert.equal(await ev(`${H}.doc.state.components.find((c)=>c.id===${JSON.stringify(tf.id)}).params.domain`), 'discrete', 'domain is stored');
      assert.equal(await ev(`${H}.doc.state.components.some((c)=>c.type==='dtf'||c.type==='dss')`), false, 'no dtf / dss editor types');
      await ev(`${H}.stack.undo();${H}.stack.undo();true`);
      assert.equal(await ev(`${H}.doc.state.components.length`), n0, 'undo removes it');
    }
    assert.equal(await ev(`document.querySelector('.ce-sim-summary').textContent.split(String.fromCharCode(10))[0].split('→').pop().trim()`),'0.1 s',`${app}: time unit is not repeated`);
    assert.ok((await ev(`document.querySelector('.ce-sim-summary').textContent`)).startsWith('t: '),`${app}: transient summary shows the step before the stop time`);
    await ev(`(()=>{const input=document.querySelector(${JSON.stringify(tranInput)});input.value='0.02';input.dispatchEvent(new Event('input',{bubbles:true}));input.dispatchEvent(new Event('change',{bubbles:true}));return true})()`);
    const savedTran=await ev(`document.querySelector(${JSON.stringify(tranInput)}).value`);
    assert.equal(await ev(`document.querySelector('.ce-sim-summary').textContent.split(String.fromCharCode(10))[0].split('→').pop().trim()`),'0.02 s',`${app}: transient summary displays stop time and unit`);
    if(app==='spice') {
      assert.ok(await ev(`document.querySelector('#sim-dialog [data-m="spice.unitsHint"]').textContent.includes('Meg')`),'Spice simulation dialog explains prefix conventions');
      await ev(`(()=>{const e=document.querySelector('#sim-tran-tstep');e.value='10u';e.dispatchEvent(new Event('input',{bubbles:true}));e.dispatchEvent(new Event('change',{bubbles:true}));return true})()`);
      assert.equal(await ev(`document.querySelector('#sim-tran-tstep').value`),'10u','Spice simulation fields keep the text as typed (10u)');
      assert.ok(await ev(`Math.abs(${H}.doc.state.meta.analysis.tran.tstep-1e-5)<1e-15`),'Spice simulation stores microseconds as seconds');
    }
    if(app==='fastsim') {
      await ev(`(()=>{const e=document.querySelector('#sim-continuous');e.checked=true;e.dispatchEvent(new Event('change',{bubbles:true}));return true})()`);
      assert.equal(await ev(`document.querySelector('.ce-sim-summary').textContent.split(String.fromCharCode(10))[0].split('→').pop().trim()`),'∞','FastSim continuous simulation does not show a finite stop time');
      await ev(`(()=>{const e=document.querySelector('#sim-continuous');e.checked=false;e.dispatchEvent(new Event('change',{bubbles:true}));return true})()`);
    }
    if(app==='fastsim') {   // OP, Parameter Sweep and AC are future features there: visible, aria-disabled with a tip, and clicking does not select them
      for(const t of ['op','dc','ac']) {
        await ev(`document.querySelector('[data-sim-type="${t}"]').click();true`);
        assert.equal(await ev(`document.querySelector('[data-sim-type="${t}"]').getAttribute('aria-disabled')`),'true',`fastsim: ${t} is disabled`);
        assert.ok(await ev(`document.querySelector('[data-sim-type="${t}"]').title.length>20`),`fastsim: ${t} has a tip`);
      }
      assert.equal(await ev(`document.querySelector('[data-sim-type="tran"]').getAttribute('aria-pressed')`),'true','fastsim: still on the time simulation');
    } else {
    await ev(`document.querySelector('[data-sim-type="ac"]').click();true`);
    await ev(`(()=>{const input=document.querySelector('#sim-ac-fstart');input.value='123';input.dispatchEvent(new Event('input',{bubbles:true}));input.dispatchEvent(new Event('change',{bubbles:true}));return true})()`);
    const savedAc=await ev(`document.querySelector('#sim-ac-fstart').value`);
    await ev(`(()=>{const input=document.querySelector('#sim-ac-fstop');input.value='9876';input.dispatchEvent(new Event('input',{bubbles:true}));input.dispatchEvent(new Event('change',{bubbles:true}));return true})()`);
    assert.equal(await ev(`document.querySelector('.ce-sim-summary').textContent`),'f: 123 Hz → 9876 Hz',`${app}: AC summary displays initial and final frequencies with units`);
    await ev(`(()=>{const e=document.querySelector('#sim-ac-fstop');e.value='1 MHz';e.dispatchEvent(new Event('input',{bubbles:true}));return true})()`);
    assert.notEqual(await ev(`document.querySelector('#sim-ac-fstop').getAttribute('aria-invalid')`),'true',`${app}: frequency with unit is valid`);
    assert.equal(await ev(`document.querySelector('.ce-sim-summary').textContent`),'f: 123 Hz \u2192 1 MHz',`${app}: frequency unit is not repeated`);
    if(app==='spice') {
      await ev(`(()=>{const e=document.querySelector('#sim-ac-fstop');e.value='1M';e.dispatchEvent(new Event('input',{bubbles:true}));e.dispatchEvent(new Event('change',{bubbles:true}));return true})()`);
      assert.equal(await ev(`${H}.doc.state.meta.analysis.ac.fstop`),1e6,'Spice AC setup reads M as mega');
      assert.equal(await ev(`document.querySelector('.ce-sim-summary').textContent`),'f: 123 Hz → 1 MHz','Spice AC summary displays engineering units');
      assert.match(await ev(`${H}.getNetlist()`),/\.ac\s+\S+\s+\S+\s+\S+\s+1meg\b/i,'SPICE netlist serializes mega as meg');
    }
    await ev(`document.querySelector('[data-sim-type="dc"]').click();for(const [id,value] of [['sim-dc-start','1'],['sim-dc-stop','3']]){const input=document.getElementById(id);input.value=value;input.dispatchEvent(new Event('input',{bubbles:true}));input.dispatchEvent(new Event('change',{bubbles:true}));}true`);
    assert.ok(await ev(`document.querySelector('.ce-sim-summary').textContent.includes('1 → 3')`),`${app}: DC summary displays sweep limits`);
    if(app==='spice') {
      const source=await ev(`${H}.stack.addComponent({type:'isource',position:{x:30,y:30}})`);
      await ev(`(()=>{const select=document.querySelector('#sim-dc-source');select.value=${JSON.stringify(source)};select.dispatchEvent(new Event('change',{bubbles:true}));return true})()`);
      assert.ok(await ev(`document.querySelector('.ce-sim-summary').textContent.includes(${JSON.stringify(source)}) && document.querySelector('.ce-sim-summary').textContent.includes(' A')`),'Spice current-source sweep shows amperes');
    }
    await ev(`document.querySelector('[data-sim-type="dc"]').click();document.querySelector('[data-sim-type="op"]').click();document.querySelector('[data-sim-type="tran"]').click();true`);
    assert.equal(await ev(`document.querySelector(${JSON.stringify(tranInput)}).value`),savedTran,`${app}: transient settings retained across type changes`);
    await ev(`document.querySelector('[data-sim-type="ac"]').click();true`);
    assert.equal(await ev(`document.querySelector('#sim-ac-fstart').value`),savedAc,`${app}: AC settings retained across type changes`);
    assert.equal(await ev(`document.querySelector('[data-sim-type="ac"]').getAttribute('aria-pressed')`),'true');
    }
    await ev(`document.querySelector('#sim-done').click();true`);
    await ev(`${H}.view.setTool('select');${H}.view.setSelection([]);true`);   // the step summary yields to the placement buttons on a narrow bar, so measure it without a placement in progress
    await cdp('Emulation.setDeviceMetricsOverride',{width:1024,height:900,deviceScaleFactor:1,mobile:false});
    await wait(()=>ev(`innerWidth===1024`),`${app} narrow desktop`);
    const summaryPlacement=await ev(`(()=>{const a=document.querySelector('.ce-toolbar .ce-run').getBoundingClientRect(),b=document.querySelector('.ce-sim-summary').getBoundingClientRect(),t=document.querySelector('.ce-toolbar');return {runY:a.top+a.height/2,summaryY:b.top+b.height/2,runRight:a.right,summaryLeft:b.left,width:b.width,bar:[t.getBoundingClientRect().left,t.getBoundingClientRect().right,t.scrollWidth,t.clientWidth],children:[...t.children].filter(e=>e.getClientRects().length).map(e=>[e.id,e.getBoundingClientRect().width])}})()`);
    assert.ok(Math.abs(summaryPlacement.runY-summaryPlacement.summaryY)<3&&summaryPlacement.summaryLeft>=summaryPlacement.runRight&&summaryPlacement.width>20,`${app}: summary stays beside play at narrow desktop width: ${JSON.stringify(summaryPlacement)}`);
    await cdp('Emulation.setDeviceMetricsOverride',{width:1366,height:900,deviceScaleFactor:1,mobile:false});
    await wait(()=>ev(`innerWidth===1366`),`${app} desktop width restored`);
    console.log(`PASS  ${app} shared simulation type buttons and retained settings`);
    await cdp('Emulation.setDeviceMetricsOverride', {width:390,height:844,deviceScaleFactor:1,mobile:false});
    await wait(()=>ev("matchMedia('(max-width: 900px)').matches"),`${app} phone layout`);
    assert.equal(await ev(`getComputedStyle(document.querySelector('.ce-toolbar .ce-run')).backgroundColor`),'rgb(21, 105, 168)',`${app}: mobile run remains blue`);
    await ev(`${H}.view.setSelection([]);${H}.view.setTool('select');true`);   // with a selection the row also carries rotate / mirror / flip and drops save, setup and fit
    assert.equal(await ev(`getComputedStyle(document.querySelector('.ce-sim-summary')).display`),'none',`${app}: summary is hidden on phone`);
    const fitButton=await ev(`(()=>{const b=document.querySelector('#act-fit'),r=b.getBoundingClientRect(),toolbar=document.querySelector('.ce-toolbar');return {display:getComputedStyle(b).display,left:r.left,right:r.right,width:r.width,viewport:innerWidth,scroll:toolbar.scrollLeft,children:[...toolbar.children].filter(e=>e.getClientRects().length).map(e=>[e.id,e.getBoundingClientRect().left,e.getBoundingClientRect().right])}})()`);
    assert.ok(fitButton.display!=='none'&&fitButton.width>=40&&fitButton.left>=0&&fitButton.right<=fitButton.viewport,`${app}: fit button is visible on phone: ${JSON.stringify(fitButton)}`);
    {   // with a component selected the phone offers rotate / mirror / flip at the bottom left (not in the top row), and the row keeps Run and fit
      const id=await ev(`${H}.doc.state.components[0]?.id??null`);
      if(id){await ev(`${H}.view.setSelection(['c:${id}']);true`);await sleep(150);
        const sel=await ev(`(()=>{const r=document.querySelector('.ce-toolbar .ce-run').getBoundingClientRect(),f=document.querySelector('#act-fit').getBoundingClientRect(),m=document.querySelector('#sel-mirror').getBoundingClientRect(),bar=document.querySelector('#selbar').getBoundingClientRect();return {runRight:r.right,runW:r.width,fitW:f.width,topMirror:getComputedStyle(document.querySelector('#act-mirror')).display,mirrorW:m.width,left:bar.left,bottom:bar.bottom,vw:innerWidth,vh:innerHeight}})()`);
        assert.ok(sel.runW>=40&&sel.fitW>=40&&sel.topMirror==='none'&&sel.mirrorW>=40&&sel.left<=sel.vw/2&&sel.bottom<=sel.vh,`${app}: with a selection the tools are at the bottom left and the top row keeps its buttons: ${JSON.stringify(sel)}`);
        await ev(`document.querySelector('#sel-rotate').click();true`);
        await ev(`${H}.view.setSelection([]);true`);await sleep(100);
        assert.equal(await ev(`document.querySelector('#selbar').hidden`),true,`${app}: selection bar hides without a selection`);}
    }
    {   // selecting a drawing item shows its own settings (the drawing menu's controls, icon only) in the selection bar; a component shows the properties button
      await ev(`${H}.view.setSelection([]);true`);
      const line=await ev(`${H}.stack.addComponent({type:'drawing',position:{x:200,y:200},rotation:0,mirror:false,params:{kind:'line',points:JSON.stringify([{x:0,y:0},{x:120,y:20}])}})`);
      await ev(`${H}.view.setTool('select');${H}.view.setSelection(['c:${line}']);true`);await sleep(250);
      const bar=await ev(`(()=>{const b=document.querySelector('#selbar .eev-drawing-properties.is-inline'),r=b.getBoundingClientRect(),s=document.querySelector('#selbar').getBoundingClientRect();return {shown:!b.hidden&&r.width>0,kinds:[...b.querySelectorAll(':scope>details:not([hidden])')].map(d=>d.dataset.inlineProperty),titles:[...b.querySelectorAll('details:not([hidden])>summary')].every(x=>x.title),noText:[...b.querySelectorAll('details>summary')].every(x=>getComputedStyle(x.firstElementChild).position==='absolute'),inside:s.left>=0&&s.right<=innerWidth,props:!document.querySelector('#propbar').hidden}})()`);
      assert.deepEqual(bar.kinds,['style','width','color'],`${app}: line settings in the phone selection bar`);
      assert.ok(bar.shown&&bar.titles&&bar.noText&&bar.inside&&!bar.props,`${app}: settings are icon only with a title, fit the screen and replace the properties button: ${JSON.stringify(bar)}`);
      await ev(`document.querySelector('#selbar [data-inline-property=color] summary').click();true`);await sleep(150);
      await ev(`document.querySelector('#selbar [data-inline-property=color] [data-value="#ef4444"]').click();true`);
      assert.equal(await ev(`${H}.doc.getComponent('${line}').params.color`),'#ef4444',`${app}: a colour picked in the bar changes the selected line`);
      await cdp('Emulation.setDeviceMetricsOverride',{width:1280,height:800,deviceScaleFactor:1,mobile:false});
      await wait(()=>ev("!matchMedia('(max-width: 900px)').matches"),`${app} desktop layout`);await sleep(200);
      assert.equal(await ev(`(()=>{const b=document.querySelector('.ce-toolbar .eev-drawing-properties.is-inline'),f=document.querySelector('#act-flip-v');return !b.hidden&&getComputedStyle(b).display==='flex'&&b.getBoundingClientRect().width>0&&b.previousElementSibling===f&&getComputedStyle(document.querySelector('#selbar')).display==='none'})()`),true,`${app}: desktop shows the settings in the toolbar, right after the mirror/flip buttons`);
      await ev(`${H}.view.setSelection([]);true`);await sleep(100);
      assert.equal(await ev(`document.querySelector('.ce-toolbar .eev-drawing-properties.is-inline').hidden`),true,`${app}: settings hide without a drawing item selected`);
      await ev(`${H}.stack.removeComponent&&${H}.stack.removeComponent('${line}');true`);
      await cdp('Emulation.setDeviceMetricsOverride',{width:390,height:844,deviceScaleFactor:1,mobile:false});
      await wait(()=>ev("matchMedia('(max-width: 900px)').matches"),`${app} phone layout again`);
      const comp=await ev(`${H}.doc.state.components.find(c=>c.type!=='drawing')?.id??null`);
      if(comp){await ev(`${H}.view.setSelection(['c:${comp}']);true`);await sleep(150);
        assert.equal(await ev(`!document.querySelector('#propbar').hidden&&getComputedStyle(document.querySelector('#propbar')).display==='flex'`),true,`${app}: a selected component offers its settings button at the bottom`);
        await ev(`document.querySelector('#prop-open').click();true`);
        assert.equal(await ev(`!${H}.view.inspector.element.hidden`),true,`${app}: the settings button opens the component inspector`);
        await ev(`${H}.view.inspector.hide();${H}.view.setSelection([]);true`);}
    }
    await ev(`window.__fitView=${H}.view.getViewBox();${H}.view.setViewBox({x:0,y:0,w:10000,h:10000});document.querySelector('#act-fit').click();true`);
    assert.ok(await ev(`${H}.view.getViewBox().w<10000`),`${app}: phone fit button adjusts the viewport`);
    await ev(`${H}.view.setViewBox(window.__fitView);true`);
    await ev(`${H}.view.setSelection([]);${H}.view.openContextMenu(400,300);true`);
    assert.equal(await ev(`!document.querySelector('.eev-menu [data-action="zoom-in"]') && !document.querySelector('.eev-menu [data-action="zoom-out"]') && !!document.querySelector('.eev-menu [data-action="fit"]')`),true,`${app}: phone context menu retains fit without zoom buttons`);
    await ev(`${H}.view.closeMenu();true`);
    assert.deepEqual(await ev(`['act-rotate','act-mirror','act-flip-v','act-zoom-out','act-zoom-in'].map(id=>getComputedStyle(document.getElementById(id)).display)`),['none','none','none','none','none'],`${app}: phone hides transforms and zoom while not placing`);
    await wait(()=>ev(`document.querySelector('#act-undo').closest('#ce-menu-pop')!==null && document.querySelector('#act-redo').closest('#ce-menu-pop')!==null`),`${app} phone menu actions moved`);
    assert.equal(await ev(`['act-rotate','act-mirror','act-flip-v','act-zoom-out','act-zoom-in'].every(id=>!document.getElementById(id).closest('#ce-menu-pop'))`),true);
    // A resize closes open menus; allow that event and its layout to settle before opening.
    await ev(`new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(()=>resolve(true))))`);
    await ev(`document.querySelector('#ce-menu-btn').click();true`);
    await wait(()=>ev(`document.querySelector('#act-undo').getBoundingClientRect().width>100`),`${app}: phone menu labels use the full width`);
    assert.equal(await ev(`(()=>{const b=document.querySelector('#act-undo'),k=b.querySelector('kbd');return k.getBoundingClientRect().right<=b.getBoundingClientRect().right && getComputedStyle(b,'::after').content.includes(b.getAttribute('aria-label'))})()`),true,`${app}: phone undo displays label and shortcut`);
    await ev(`document.querySelector('#ce-menu-btn').click(); ${H}.view.setTool('insert',{type:'resistor'});true`);
    assert.equal(await ev(`['act-rotate','act-mirror','act-flip-v'].every(id=>getComputedStyle(document.getElementById(id)).display!=='none')`),true,`${app}: phone shows placement transforms`);
    assert.equal(await ev(`['act-rotate','act-mirror','act-flip-v'].every(id=>{const r=document.getElementById(id).getBoundingClientRect();return r.left>=0&&r.right<=innerWidth})`),true,`${app}: placement transforms remain in the phone viewport`);
    const rotationBefore=await ev(`${H}.view.getGhost().rotation`);
    await ev(`document.querySelector('#act-rotate').click();true`);
    assert.notEqual(await ev(`${H}.view.getGhost().rotation`),rotationBefore,`${app}: placement rotation works`);
    await cdp('Emulation.setDeviceMetricsOverride', {width:320,height:700,deviceScaleFactor:1,mobile:false});
    await wait(()=>ev('innerWidth===320'),`${app} narrow phone layout`);
    assert.equal(await ev(`['act-rotate','act-mirror','act-flip-v'].every(id=>{const r=document.getElementById(id).getBoundingClientRect();return r.left>=0&&r.right<=innerWidth})`),true,`${app}: placement controls remain visible on a narrow phone`);
    await ev(`${H}.view.setTool('select');true`);
    assert.equal(await ev(`getComputedStyle(document.querySelector('#act-rotate')).display`),'none');
    assert.equal(await ev(`(()=>{const r=document.querySelector('#act-fit').getBoundingClientRect();return r.left>=0&&r.right<=innerWidth})()`),true,`${app}: phone fit stays visible at 320 px`);
    if (app === 'fastsim') {
      await cdp('Page.navigate', {url:`http://127.0.0.1:${port}${path}`});
      await wait(()=>ev(`!!${H} && document.documentElement.dataset.ready==='1'`),`${app} fresh phone startup`);
      await ev(`document.querySelector('#tab-parts').click(); true`);
      const visiblePalette=await ev(`(()=>{const b=document.querySelector('#palette .ce-pal:not([hidden])');return {count:document.querySelectorAll('#palette .ce-pal').length,visible:!!b&&b.getClientRects().length>0,body:getComputedStyle(document.querySelector('#dock-left-body')).display,layout:document.querySelector('#ce-layout').className}})()`);
      assert.ok(visiblePalette.count>0&&visiblePalette.visible,`${app}: components visible after fresh phone startup: ${JSON.stringify(visiblePalette)}`);
      await ev(`localStorage.setItem('eevl-fast-sim-layout-v3',JSON.stringify({sizes:{},collapsed:{left:true,components:true}}));true`);
      await cdp('Page.navigate', {url:`http://127.0.0.1:${port}${path}`});
      await wait(()=>ev(`!!${H} && document.documentElement.dataset.ready==='1'`),`${app} phone startup with collapsed desktop docks`);
      await ev(`document.querySelector('#tab-parts').click(); true`);
      const savedPalette=await ev(`(()=>{const b=document.querySelector('#palette .ce-pal:not([hidden])');return {visible:!!b&&b.getClientRects().length>0,body:getComputedStyle(document.querySelector('#dock-left-body')).display,layout:document.querySelector('#ce-layout').className}})()`);
      assert.ok(savedPalette.visible,`${app}: phone components visible when desktop dock is collapsed: ${JSON.stringify(savedPalette)}`);
      assert.equal(await ev(`JSON.parse(localStorage.getItem('eevl-fast-sim-layout-v3')).collapsed.left`),true,`${app}: mobile keeps saved desktop preference`);
      await ev(`(()=>{const item=document.querySelector('#palette .ce-pal[data-type="resistor"]');const category=item.closest('.fs-cat');if(category.querySelector('.ce-palette-list').hidden)category.querySelector('.fs-cat-btn').click();item.click();return true})()`);
      assert.equal(await ev(`${H}.view.getTool()`),'insert',`${app}: phone component can be armed`);
      assert.equal(await ev(`document.querySelector('#ce-layout').dataset.panel`),'canvas',`${app}: choosing a component returns to canvas`);
      console.log('PASS  fastsim fresh phone startup loads components');
    }
    await cdp('Emulation.setDeviceMetricsOverride', {width:1366,height:900,deviceScaleFactor:1,mobile:false});
    await wait(()=>ev("!matchMedia('(max-width: 900px)').matches"),`${app} desktop layout restored`);
    await wait(()=>ev(`!!document.querySelector('#act-undo').closest('#ce-menu-pop') && getComputedStyle(document.querySelector('#act-zoom-in')).display==='none'`),`${app} desktop controls stay compact after resizing`);
    if (app === 'fastsim') assert.equal(await ev(`document.querySelector('#ce-layout').classList.contains('left-collapsed') && getComputedStyle(document.querySelector('#dock-left-body')).display==='none'`),true,`${app}: desktop dock remains collapsed after resizing`);
    console.log(`PASS  ${app} phone placement controls and compact menu`);
    const compactTabBar=await ev(`(()=>{const last=[...document.querySelectorAll('.eev-tab-wrap')].at(-1).getBoundingClientRect(),add=document.querySelector('.eev-tab-add').getBoundingClientRect(),list=document.querySelector('.eev-tab-list');return {gap:add.left-last.right,hidden:list.hidden}})()`);
    assert.ok(Math.abs(compactTabBar.gap)<=1&&compactTabBar.hidden,`${app}: + stays immediately after the last tab when they fit: ${JSON.stringify(compactTabBar)}`);
    const firstTabId=await ev(`document.querySelector('.eev-tab-wrap.is-active').dataset.tabId`);
    await ev(`(()=>{for(let i=0;i<12;i++)document.querySelector('.eev-tab-add').click();return true})()`);
    await wait(()=>ev(`!document.querySelector('.eev-tab-list').hidden`),`${app} shows overflow tab list`);
    const lastTabId=await ev(`document.querySelector('.eev-tab-wrap.is-active').dataset.tabId`);
    await ev(`${H}.stack.addComponent({type:'resistor',position:{x:50,y:50}});true`);
    await wait(()=>ev(`!!document.querySelector('.eev-tab-wrap.is-active .eev-tab-mod')`),`${app} marks modified overflow tab`);
    const overflow=await ev(`(()=>{const shell=document.querySelector('.eev-tabs-shell').getBoundingClientRect(),bar=document.querySelector('.eev-tabbar').getBoundingClientRect(),add=document.querySelector('.eev-tab-add').getBoundingClientRect(),list=document.querySelector('.eev-tab-list').getBoundingClientRect();return {count:document.querySelectorAll('.eev-tab').length,visible:add.width>0&&list.width>0&&add.left>=bar.right-1&&list.right<=shell.right+1,scrollbar:getComputedStyle(document.querySelector('.eev-tabbar')).scrollbarWidth}})()`);
    assert.ok(overflow.count>=12&&overflow.visible,`${app}: + and list stay outside the scrolling tabs: ${JSON.stringify(overflow)}`);
    assert.equal(overflow.scrollbar,'none');
    await ev(`new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(()=>resolve(true))))`);
    await ev(`document.querySelector('.eev-tab-list').click();true`);
    assert.equal(await ev(`document.querySelectorAll('.s-ctx [data-id^="tab-go-"]').length`),overflow.count,`${app}: overflow menu lists every tab`);
    assert.equal(await ev(`document.querySelector('.s-ctx [data-id="tab-go-${lastTabId}"] .s-ctx-hint')?.textContent`),'●',`${app}: overflow menu marks unsaved tabs`);
    await ev(`document.querySelector('.s-ctx [data-id="tab-go-${firstTabId}"]').click();true`);
    assert.equal(await ev(`document.querySelector('.eev-tab-wrap.is-active').dataset.tabId`),firstTabId,`${app}: overflow menu activates chosen tab`);
    assert.equal(await ev(`(()=>{const a=document.querySelector('.eev-tab-wrap.is-active').getBoundingClientRect(),b=document.querySelector('.eev-tabbar').getBoundingClientRect();return a.left>=b.left-1&&a.right<=b.right+1})()`),true,`${app}: selected tab scrolls into view`);
    await cdp('Emulation.setDeviceMetricsOverride',{width:390,height:844,deviceScaleFactor:1,mobile:false});
    await wait(()=>ev(`innerWidth===390 && !document.querySelector('.eev-tab-list').hidden`),`${app} phone tab overflow`);
    assert.equal(await ev(`(()=>{const a=document.querySelector('.eev-tab-add').getBoundingClientRect(),b=document.querySelector('.eev-tab-list').getBoundingClientRect();return a.width>=40&&b.width>=40&&a.left>=0&&b.right<=innerWidth})()`),true,`${app}: phone tab controls remain reachable`);
    await cdp('Emulation.setDeviceMetricsOverride',{width:3600,height:900,deviceScaleFactor:1,mobile:false});
    await wait(()=>ev(`innerWidth===3600 && document.querySelector('.eev-tab-list').hidden`),`${app} overflow list hides when tabs fit`);
    await cdp('Emulation.setDeviceMetricsOverride',{width:1366,height:900,deviceScaleFactor:1,mobile:false});
    console.log(`PASS  ${app} many tabs, overflow list and responsive controls`);
    if(app==='fastsim') {
      assert.equal(await ev(`document.querySelector('#crumb').hidden && document.querySelector('#crumb').getBoundingClientRect().height===0`),true,'root model has no breadcrumb row');
      await ev(`${H}.createSubmodel('CrumbTest');${H}.openSub('CrumbTest');true`);
      assert.equal(await ev(`!document.querySelector('#crumb').hidden && document.querySelector('#crumb').getBoundingClientRect().height>0 && document.querySelector('#crumb [data-depth="0"]')?.disabled===false`),true,'submodel shows breadcrumb and root navigation');
      const submodelTab=await ev(`document.querySelector('.eev-tab-wrap.is-active').dataset.tabId`);
      await ev(`document.querySelector('.eev-tab-add').click();true`);
      assert.equal(await ev(`document.querySelector('#crumb').hidden`),true,'new root tab has no breadcrumb');
      await ev(`document.querySelector('.eev-tab-wrap[data-tab-id="${submodelTab}"] .eev-tab').click();true`);
      assert.equal(await ev(`!document.querySelector('#crumb').hidden && document.querySelector('#crumb [data-depth="1"]')?.textContent==='CrumbTest'`),true,'switching back restores submodel breadcrumb');
      await ev(`document.querySelector('#crumb [data-depth="0"]').click();true`);
      assert.equal(await ev(`document.querySelector('#crumb').hidden && document.querySelector('#crumb').getBoundingClientRect().height===0`),true,'returning to root hides breadcrumb');
      console.log('PASS  fastsim breadcrumb shown only in submodels');
      {   // IGBT without the antiparallel diode, level 2: the diode fields, the diode line and the recovery energy leave the inspector and the equations
        await ev(`(()=>{${H}.stack.addComponent({type:'igbt',position:{x:400,y:300},params:{level:'basic',thermal:'pin'}});return true})()`);
        const qid = await ev(`${H}.doc.state.components.filter((c)=>c.type==='igbt').pop().id`);
        await ev(`${H}.view.editParams(${JSON.stringify(qid)});true`);
        const shownParams = () => ev(`[...document.querySelectorAll('.eev-inspector [data-param]')].filter((i)=>i.closest('.eev-field')&&!i.closest('.eev-field').hidden&&i.closest('.eev-field').getClientRects().length>0).map((i)=>i.dataset.param)`);
        const eqText = () => ev(`document.querySelector('.fs-thermal')?.textContent||''`);
        assert.ok((await shownParams()).includes('Vf') && /Vd = /.test(await eqText()), 'with the diode: Vf and the diode line are there');
        await ev(`${H}.stack.setParam(${JSON.stringify(qid)},'symbolStyle','no-diode');true`);
        await ev(`${H}.view.editParams(${JSON.stringify(qid)});true`);
        const after = await shownParams();
        assert.ok(!after.some((n) => ['Vf', 'rf', 'Err', 'Vf_2', 'rf_2', 'Err_2', 'bRr', 'kVf'].includes(n)), `diode fields hidden: ${after}`);
        assert.ok(after.includes('Vce0'), 'transistor fields stay');
        const eq = await eqText();
        assert.ok(!/Vd = |Err/.test(eq) && /Vce = /.test(eq), `equations without the diode: ${eq}`);
        console.log('PASS  fastsim IGBT without diode hides the diode fields at level 2');
      }
      for (const type of ['deadtime', 'pwm']) {
        await ev(`${H}.stack.addComponent({type:'${type}',position:{x:600,y:400}});true`);
        const id = JSON.stringify(await ev(`${H}.doc.state.components.filter(c=>c.type==='${type}').pop().id`));
        await ev(`${H}.view.selectComponents([${id}]);${H}.view.editParams(${id});true`);
        const selector = "document.querySelector('.eev-inspector select[data-param=timingMode]')";
        assert.equal(await ev(selector + '.value'), 'dead');
        assert.deepEqual(await ev(`Array.from(${selector}.options, o=>o.textContent)`),
          ['Dead time — Voltage source', 'Overlap time — Current source']);
        await ev(`(()=>{const s=${selector};s.value='overlap';s.dispatchEvent(new Event('change',{bubbles:true}));return true})()`);
        assert.equal(await ev(`${H}.doc.getComponent(${id}).params.timingMode`), 'overlap');
        console.log('PASS  source-specific timing mode on', type);
      }
      {   // choices apply at once in the FastSim inspector: the Integrator's layout icons (pins, wires, symbol), lists and checkboxes; typed fields wait for Apply
        await ev(`(()=>{${H}.stack.addComponent({type:'integrator',position:{x:300,y:200}});${H}.stack.addComponent({type:'gain',position:{x:200,y:300}});return true})()`);
        const iid = await ev(`${H}.doc.state.components.filter((c)=>c.type==='integrator').pop().id`), gid = await ev(`${H}.doc.state.components.filter((c)=>c.type==='gain').pop().id`);
        await ev(`${H}.view.selectComponents([${JSON.stringify(iid)}]);${H}.view.editParams(${JSON.stringify(iid)});true`);
        const par = () => ev(`${H}.doc.getComponent(${JSON.stringify(iid)}).params`), depth = () => ev(`${H}.stack.undoDepth`);
        const pins = () => ev(`${H}.doc.getComponent(${JSON.stringify(iid)}) && ${H}.registry && ${H}.doc.state.wires.filter((w)=>[w.from,w.to].some((e)=>e.componentId===${JSON.stringify(iid)})).map((w)=>[w.from,w.to].find((e)=>e.componentId===${JSON.stringify(iid)}).portId)`);
        const choice = (id) => ev(`(()=>{const b=document.querySelector('.eev-inspector .eev-kind-opt[data-choice="${id}"]');b.focus();b.click();return !!b})()`);
        const d0 = await depth();
        await ev(`(()=>{const i=document.querySelector('.eev-inspector [data-param=ki]');i.value='5';i.dispatchEvent(new Event('input',{bubbles:true}));return true})()`);   // typed, not applied
        await choice('reset');
        assert.equal((await par()).layout, 'reset', 'the layout icon applies at once'); assert.equal(await depth(), d0 + 1);
        assert.equal(String((await par()).ki), '1', 'a typed gain waits for Apply'); assert.equal(await ev(`document.querySelector('.eev-inspector [data-param=ki]').value`), '5', 'and survives the rebuild');
        assert.equal(await ev(`document.activeElement?.dataset?.field`), 'icon:layout:reset', 'focus stays on the icon');
        await ev(`${H}.stack.addWire({from:{componentId:${JSON.stringify(gid)},portId:'y'},to:{componentId:${JSON.stringify(iid)},portId:'r'}});true`);
        assert.deepEqual(await pins(), ['r']);
        await choice('normal');   // the reset pin goes away: its wire is removed at once (as the Nonlinearity kinds do), the undo brings it back
        assert.equal((await par()).layout, 'normal'); assert.deepEqual(await pins(), [], 'the wire of the pin that went away is removed');
        await ev(`${H}.view.undo();true`);
        assert.equal((await par()).layout, 'reset'); assert.deepEqual(await pins(), ['r'], 'undo restores layout and wire in one step');
        // lists and boxes apply at once too; the domain list shows the sampled fields
        await ev(`(()=>{const s=document.querySelector('.eev-inspector [data-param=domain]');s.value='discrete';s.dispatchEvent(new Event('change',{bubbles:true}));return true})()`);
        assert.equal((await par()).domain, 'discrete');
        assert.equal(await ev(`!document.querySelector('.eev-inspector [data-param=Ts]').closest('.eev-field').hidden`), true, 'the sampling field appears');
        const d1 = await depth();
        await ev(`(()=>{const c=document.querySelector('.eev-inspector [data-field=show-param-ki]');c.checked=!c.checked;c.dispatchEvent(new Event('change',{bubbles:true}));return true})()`);
        assert.equal(await depth(), d1 + 1, 'the gain display box applies at once'); assert.equal(String((await par()).ki), '1');
        assert.equal(await ev(`${H}.doc.getComponent(${JSON.stringify(iid)}).display.params.ki`), true, 'the gain is displayed as a parameter');
        await ev(`document.querySelector('.eev-inspector button[data-action=apply]').click();true`);
        assert.equal(String((await par()).ki), '5', 'Apply still applies what was typed');
        console.log('PASS  fastsim choices apply at once (Integrator layout icons, lists, boxes); typed fields wait for Apply');
      }
    }
  }
  // Enter through the actual static Pages paths, without the editor test hooks.
  for (const [app, example] of [['fast-sim', 'dab-battery'], ['circuit-editor', 'rc-lowpass'], ['scripts', 'scientific-plot']]) {
    const url = `http://127.0.0.1:${port}/experiments/${app}/examples/${example}/`;
    await cdp('Page.navigate', {url});
    await wait(() => ev(`location.search === '?example=${example}' && !!document.getElementById('copy-example-link')`), url);
    await ev(`Object.defineProperty(navigator, 'clipboard', {configurable: true, value: {writeText: async value => {window.copiedLink = value;}}});
      document.getElementById('copy-example-link').click(); true`);
    assert.equal(await ev('window.copiedLink'), url);
    console.log('PASS  open and copy', url);
  }
  if (runtimeErrors.length) throw Error(`Browser runtime errors:\n${runtimeErrors.join('\n')}`);
} finally {
  ws?.close();
  chrome.kill();
  await chromeClosed;
  server.close();
  for (let attempt = 0; attempt < 5; attempt++) {
    try { await rm(profile, {recursive: true, force: true, maxRetries: 3, retryDelay: 250}); break; }
    catch (error) { if (attempt === 4) throw error; await sleep(250); }
  }
}
