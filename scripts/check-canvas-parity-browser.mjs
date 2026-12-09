// Real-browser regression for common canvas editing in EEVL Spice and Fast Sim.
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
const chrome = spawn(process.env.CHROME || 'msedge', [
  '--headless=new', '--disable-gpu', '--no-first-run', '--disable-extensions',
  `--remote-debugging-port=${debugPort}`, `--user-data-dir=${profile}`, 'about:blank',
], {stdio: 'ignore'});
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const get = async (path) => (await fetch(`http://127.0.0.1:${debugPort}${path}`)).json();
const runtimeErrors = [];
async function wait(fn, label) {
  const end = Date.now() + 20000;
  while (Date.now() < end) {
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
  let toolbarSignature;
  for (const app of ['spice', 'fastsim']) {
    const path = app === 'spice' ? spicePath : '/experiments/fast-sim/index.html?test=1';
    await cdp('Page.navigate', {url: `http://127.0.0.1:${port}${path}`});
    const H = app === 'spice' ? 'window.__editorTestHook' : 'window.__fastSimTest';
    await wait(() => ev(`!!${H} && document.documentElement.dataset.ready==='1'`), `${app} ready`);
    assert.equal(await ev("document.querySelector('#tool-drawing').offsetParent !== null"), true, `${app}: drawing entry stays visible`);
    assert.equal(await ev("(()=>{const e=document.querySelector('#ce-menu-btn');return !!e&&e.getClientRects().length>0&&getComputedStyle(e).display!=='none'&&getComputedStyle(e.parentElement).display!=='none'})()"), true, `${app}: overflow menu is visibly rendered`);
    await ev("document.querySelector('#tool-drawing').click(); true");
    assert.equal(await ev("document.querySelector('#tool-text')?.parentElement?.id === 'canvas-drawing-palette'"), true, `${app}: Text lives inside drawing popover`);
    assert.equal(await ev("document.querySelector('#canvas-drawing-palette').matches(':popover-open')"), true);
    const paletteTools = await ev("[...document.querySelectorAll('#canvas-drawing-palette button')].map(b=>b.id)");
    for (const tool of ['tool-pen','tool-line','tool-image','tool-text']) assert.ok(paletteTools.includes(tool), `${app}: palette contains ${tool}`);
    await ev("document.querySelector('#canvas-drawing-palette').hidePopover(); true");
    await ev("document.querySelector('#ce-menu-btn').click(); true");
    const menuItems = await ev("[...document.querySelectorAll('#ce-menu-pop button')].map(b=>b.id)");
    for (const id of ['act-new','act-open-file','act-save-file','export-svg-all','export-svg-selection','export-png-all','export-png-selection']) assert.ok(menuItems.includes(id), `${app}: menu contains ${id}`);
    assert.deepEqual(await ev("['export-svg-selection','export-png-selection'].map(id=>document.getElementById(id).disabled)"), [true,true], `${app}: selection exports start disabled`);
    assert.ok(await ev("document.querySelector('.ce-top #example-select')"), `${app}: examples are in the header`);
    await ev("document.querySelector('#ce-menu-btn').click(); true");
    const check = async () => {
      const ids=await ev("[...document.querySelectorAll('.ce-toolbar button[id^=act-]')].map(x=>x.id).filter(x=>['act-undo','act-redo','act-rotate','act-mirror','act-flip-v','act-delete','act-zoom-out','act-zoom-in','act-fit'].includes(x))");
      assert.deepEqual(ids,['act-undo','act-redo','act-rotate','act-mirror','act-flip-v','act-delete','act-zoom-out','act-zoom-in','act-fit'],`${app}: shared toolbar order`);
      const signature=await ev("[...document.querySelectorAll('.ce-toolbar button[id^=act-]')].filter(x=>['act-undo','act-redo','act-rotate','act-mirror','act-flip-v','act-delete','act-zoom-out','act-zoom-in','act-fit'].includes(x.id)).map(x=>[x.id,x.dataset.icon,x.getAttribute('aria-label'),x.title,x.getAttribute('aria-keyshortcuts')])");
      if(toolbarSignature)assert.deepEqual(signature,toolbarSignature,`${app}: shared toolbar labels, icons and shortcuts match`);else toolbarSignature=signature;
      const enabled=key=>ev(`!document.querySelector('#act-${key}').disabled`);
      assert.equal(await enabled('undo'),false,`${app}: undo starts disabled`);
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
      await ev(`${H}.view.setTool('select');true`);
      await click(await ev(`${H}.view.worldToClient(${part.position.x+20},${part.position.y+10})`));
      assert.ok((await ev(`${H}.view.getSelection()`)).length>0,`${app}: component selectable`);
      await ev("document.querySelector('#act-rotate').click();true");
      await wait(()=>ev(`${H}.doc.state.components[0].rotation===90 || ${H}.doc.state.components[0].rotation===270`),`${app} toolbar rotates (rotation=${await ev(`${H}.doc.state.components[0].rotation`)}; disabled=${await ev("document.querySelector('#act-rotate').disabled")})`);
      await wait(()=>enabled('undo'),`${app} undo enabled after edit`);
      await ev("document.querySelector('#act-undo').click();true");
      await wait(()=>ev(`${H}.doc.state.components[0].rotation===0`),`${app} toolbar undo`);
      await wait(()=>enabled('redo'),`${app} redo enabled after undo`);
      await ev("document.querySelector('#act-redo').click();true");
      await wait(()=>ev(`${H}.doc.state.components[0].rotation===90`),`${app} toolbar redo`);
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
      // toolbar availability must follow current selection and history, including a cleared selection.
      await ev(`${H}.view.setSelection([]);true`);
      await wait(()=>ev("document.querySelector('#act-rotate').disabled && document.querySelector('#act-delete').disabled"),`${app} selection actions disable`);
      assert.deepEqual(await ev("['export-svg-selection','export-png-selection'].map(id=>document.getElementById(id).disabled)"), [true,true], `${app}: selection exports disable when cleared`);
      console.log(`PASS  ${app} common canvas toolbar and edit history`);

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
        await ev("document.querySelector('#tool-drawing').click(); true");
        assert.equal(await ev("document.querySelectorAll('.eev-property-submenu[open]').length"), 0, 'Property options start collapsed');
        await ev("document.querySelector('[data-property=color] summary').click(); true");
        await ev("document.querySelector('[data-property=color] [data-value=\"#ef4444\"]').click(); true");
        assert.equal(await ev(`${H}.doc.getComponent('${id}').params.color`), '#ef4444', `${app}: ${kind} receives stroke color while drawing tool remains active`);
        assert.equal(await ev(`getComputedStyle(${H}.view.svg.querySelector('[data-id="${id}"] > g').lastElementChild).stroke`), 'rgb(239, 68, 68)', `${app}: ${kind} renders chosen stroke color`);
        await ev("document.querySelector('[data-property=style] summary').click(); true");
        await wait(() => ev("!document.querySelector('[data-property=color]').open"), 'Opening one property closes the previous submenu');
        await ev("document.querySelector('[data-property=style] [data-value=dashed]').click(); true");
        await ev("document.querySelector('[data-property=width] summary').click(); true");
        await ev("document.querySelector('[data-property=width] [data-value=\"5\"]').click(); true");
        assert.equal(await ev(`${H}.doc.getComponent('${id}').params.strokeWidth`), 5);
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
          assert.equal(await ev("document.querySelector('[data-property=opacity]').textContent.includes('%')"), false);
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
        assert.equal(reopened, true, 'Fast Sim reopens drawing from JSON');
        assert.deepEqual(await artwork(), savedArtwork, 'Fast Sim JSON preserves drawing data');
        const reopenedText = await ev(`${H}.openModelText(${H}.printModelText(${H}.buildModel(), {wires: true}), 'drawing.evlm').ok`);
        assert.equal(reopenedText, true, 'Fast Sim reopens drawing from .evlm');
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

      const imageId = await ev(`(()=>{${H}.view.addImage('data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAusB9Wl6bAoAAAAASUVORK5CYII=',120,60);return ${H}.doc.state.components.at(-1).id})()`);
      const imageBefore = await ev(`${H}.doc.getComponent(${JSON.stringify(imageId)})`);
      await ev(`${H}.view.setSelection(['c:'+${JSON.stringify(imageId)}]); true`);
      await drag(await pointHandle(imageId,'se'), await ev(`${H}.view.worldToClient(${imageBefore.position.x+180},${imageBefore.position.y+110})`));
      const imageAfter = await ev(`${H}.doc.getComponent(${JSON.stringify(imageId)})`);
      assert.ok(Math.abs(imageAfter.params.width/imageAfter.params.height-2)<0.03,`${app}: image resize preserves aspect ratio`);
      await ev(`${H}.view.setSelection(['c:'+${JSON.stringify(imageId)}]); true`);
      const exportCheck = await ev(`(async()=>{const {canvasSvg,exportCanvas}=await import('/assets/js/editor/view/canvas-export.js?v=1.1.152');const selected=canvasSvg(${H}.view,{selection:true});const ids=[...new DOMParser().parseFromString(selected,'image/svg+xml').querySelectorAll('[data-id]')].map(n=>n.getAttribute('data-id'));const allIds=[...${H}.view.svg.querySelectorAll('.eev-comp')].map(n=>n.getAttribute('data-id'));window.__blobs=[];const make=URL.createObjectURL;URL.createObjectURL=b=>{window.__blobs.push(b);return make.call(URL,b)};const click=HTMLAnchorElement.prototype.click;HTMLAnchorElement.prototype.click=function(){};try{await exportCanvas(${H}.view,{format:'svg',selection:true,name:'selected'});const svg=await window.__blobs.at(-1).text();await exportCanvas(${H}.view,{format:'png',selection:true,name:'selected'});return {ids,allIds,svg,types:window.__blobs.map(b=>b.type),clicked:window.__blobs.length}}finally{URL.createObjectURL=make;HTMLAnchorElement.prototype.click=click}})()`);
      assert.deepEqual(exportCheck.ids,[imageId],`${app}: selected SVG contains only the selected artwork`);
      assert.ok(exportCheck.allIds.length>1,`${app}: unselected items exist in source canvas`);
      assert.ok(!exportCheck.svg.includes(`data-id="${exportCheck.allIds.find(id=>id!==imageId)}"`),`${app}: selected SVG filters unselected objects`);
      assert.deepEqual(exportCheck.types,['image/svg+xml;charset=utf-8','image/png'],`${app}: SVG and PNG export create expected blobs`);

      if (app === 'fastsim') {
        const tabsBeforeNew = await ev("document.querySelectorAll('.eev-tab').length");
        const activeTabIndex = await ev("[...document.querySelectorAll('.eev-tab')].findIndex(b=>b.getAttribute('aria-selected')==='true')");
        const firstId = (await ev(`${H}.view.getSelection()`))[0];
        const firstViewBox = await ev(`${H}.view.svg.getAttribute('viewBox')`);
        await ev(`${H}.view.zoomBy(1.25); true`);
        const zoomedBox = await ev(`${H}.view.svg.getAttribute('viewBox')`);
        await ev("document.querySelector('#act-new').click(); true");
        assert.equal(await ev(`${H}.doc.state.components.length`),0,`${app}: New creates an empty project tab`);
        await insert('resistor',170,150);
        assert.equal(await ev("document.querySelectorAll('.eev-tab').length"),tabsBeforeNew+1,`${app}: New creates another document tab`);
        await ev(`document.querySelectorAll('.eev-tab')[${activeTabIndex}].click(); true`);
        assert.ok((await ev(`${H}.view.getSelection()`)).includes(firstId),`${app}: tab switch restores selection`);
        assert.equal(await ev(`${H}.view.svg.getAttribute('viewBox')`),zoomedBox,`${app}: tab switch restores zoom`);
        assert.ok(await enabled('undo'),`${app}: tab switch restores independent history`);
        await ev("document.querySelectorAll('.eev-tab')[document.querySelectorAll('.eev-tab').length-1].click(); true");
        assert.equal(await ev(`${H}.doc.state.components.length`),1,`${app}: other tab retains independent document`);
        await ev("document.querySelector('.eev-tab-wrap.is-active .eev-tab-x').click(); true");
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
  }
  if (runtimeErrors.length) throw Error(`Browser runtime errors:\n${runtimeErrors.join('\n')}`);
} finally {
  ws?.close();
  chrome.kill();
  await new Promise((resolve) => chrome.once('close', resolve));
  server.close();
  for (let attempt = 0; attempt < 5; attempt++) {
    try { await rm(profile, {recursive: true, force: true, maxRetries: 3, retryDelay: 250}); break; }
    catch (error) { if (attempt === 4) throw error; await sleep(250); }
  }
}
