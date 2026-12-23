// Development only: real-Chrome smoke test of experiments/circuit-editor/ (CDP, real mouse/keyboard input).
// Usage: node scripts/check-circuit-editor-browser.mjs [--screenshot-wiring=/path/w.png --screenshot-hover=/path/h.png] [--screenshot-bode=/path/b.png --screenshot-tran=/path/t.png] [--screenshot=/path/a.png] [--screenshot-narrow=/path/b.png] [--screenshot2=/path/c.png (before the inspector opens)] [--theme=light|dark] [--mobile-shots=/dir (editor-mobile-*.png from the phone steps)] [--screenshot-delay=/path/d.png --screenshot-latch=/path/l.png (Delay block Inspector with the Padé warning; SR latch example after its transient)] [--screenshot-seq=/dir (seq-*.png: Latch / Flip-flop palette, canvas, Inspector, block examples simulated)]
// Needs Node 22 and Chrome/Chromium (CHROME=/path, default /usr/bin/google-chrome; EEVL_CHROME_NO_SANDBOX=1 when root).
import http from 'node:http';
import assert from 'node:assert/strict';
import {spawn} from 'node:child_process';
import {mkdtemp, readFile, realpath, rm, writeFile} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {resolve, join, relative, isAbsolute, extname} from 'node:path';
import {fileURLToPath} from 'node:url';

const root = await realpath(fileURLToPath(new URL('../', import.meta.url)));
const mime = {'.html': 'text/html', '.js': 'text/javascript', '.mjs': 'text/javascript', '.json': 'application/json', '.css': 'text/css', '.svg': 'image/svg+xml'};
const arg = (n) => process.argv.find((a) => a.startsWith('--' + n + '='))?.slice(n.length + 3);
const server = http.createServer(async (req, res) => {
  try {
    const p = decodeURIComponent(new URL(req.url, 'http://x').pathname);
    const file = await realpath(resolve(root, '.' + (p.endsWith('/') ? p + 'index.html' : p)));
    const rel = relative(root, file); if (rel.startsWith('..') || isAbsolute(rel)) throw Error('outside');
    res.writeHead(200, {'content-type': (mime[extname(file)] || 'application/octet-stream') + '; charset=utf-8', 'cache-control': 'no-store'}).end(await readFile(file));
  } catch { res.writeHead(404).end(); }
});
const listen = (s) => new Promise((r) => s.listen(0, '127.0.0.1', () => r(s.address().port)));
const port = await listen(server), probe = http.createServer(), debugPort = await listen(probe);
await new Promise((r) => probe.close(r));
const profile = await mkdtemp(join(tmpdir(), 'eevl-ce-'));
const args = ['--headless=new', '--disable-gpu', '--no-first-run', '--disable-extensions', `--remote-debugging-port=${debugPort}`, `--user-data-dir=${profile}`, 'about:blank'];
if (process.env.EEVL_CHROME_NO_SANDBOX === '1') args.unshift('--no-sandbox');
const child = spawn(process.env.CHROME || '/usr/bin/google-chrome', args, {stdio: 'ignore'});
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const json = async (p) => (await fetch(`http://127.0.0.1:${debugPort}${p}`)).json();
let activeStep = 'browser setup', cdpTimeout = null;
async function wait(fn, label, timeout = 20000) {
  const until = Date.now() + timeout; let last;
  while (Date.now() < until) { try { const v = await fn(); if (v) return v; } catch (e) { if (cdpTimeout) throw cdpTimeout; last = e; } await sleep(50); }
  throw Error(`${label}: timeout${last ? ': ' + last.message : ''}`);
}
let socket, seq = 0; const pending = new Map(); const consoleErrors = [];
const cdp = (method, params = {}) => new Promise((resolve, reject) => {
  if (cdpTimeout) { reject(cdpTimeout); return; }
  const id = ++seq, hint = method === 'Runtime.evaluate' ? ` (${String(params.expression || '').replace(/\s+/g, ' ').slice(0, 120)})` : '';
  const timer = setTimeout(() => {
    pending.delete(id);
    cdpTimeout = Error(`CDP ${method} timed out after 30 s during "${activeStep}"${hint}`);
    reject(cdpTimeout);
  }, 30000);
  pending.set(id, {resolve: value => { clearTimeout(timer); resolve(value); }, reject: error => { clearTimeout(timer); reject(error); }});
  try { socket.send(JSON.stringify({id, method, params})); }
  catch (error) { pending.delete(id); clearTimeout(timer); reject(error); }
});
const results = [];
const only = arg('only');   // --only=<text>: run just the steps whose name contains it (steps that need an earlier step's state may then fail)
const step = async (name, fn) => {
  if ((only && !name.includes(only)) || cdpTimeout) return;
  activeStep = name;
  console.log('RUN   ' + name);
  try { await fn(); results.push([true, name]); console.log('PASS  ' + name); }
  catch (e) { results.push([false, name]); console.log('FAIL  ' + e.message + ' @' + String(e.stack).split('\n').find((l) => /check-circuit-editor-browser/.test(l))); }
};
let failed = false;
try {
  const targets = await wait(() => json('/json/list'), 'browser');
  socket = new WebSocket(targets.find((t) => t.type === 'page').webSocketDebuggerUrl);
  await new Promise((res, rej) => { socket.onopen = res; socket.onerror = rej; });
  socket.onmessage = (event) => {
    const m = JSON.parse(event.data);
    if (m.id) { const t = pending.get(m.id); if (!t) return; pending.delete(m.id); m.error ? t.reject(Error(m.error.message)) : t.resolve(m.result); return; }
    if (m.method === 'Runtime.exceptionThrown') consoleErrors.push('exception: ' + (m.params.exceptionDetails.exception?.description || m.params.exceptionDetails.text));
    if (m.method === 'Runtime.consoleAPICalled' && m.params.type === 'error') consoleErrors.push('console.error: ' + m.params.args.map((a) => a.value ?? a.description).join(' '));
    if (m.method === 'Log.entryAdded' && m.params.entry.level === 'error') consoleErrors.push('log: ' + m.params.entry.text + ' ' + (m.params.entry.url ?? ''));
  };
  const ev = async (expression) => {
    const r = await cdp('Runtime.evaluate', {expression, returnByValue: true, awaitPromise: true, userGesture: true});
    if (r.exceptionDetails) throw Error(r.exceptionDetails.exception?.description || r.exceptionDetails.text);
    return r.result.value;
  };
  await cdp('Page.enable'); await cdp('Runtime.enable'); await cdp('Log.enable');
  await cdp('Emulation.setDeviceMetricsOverride', {width: 1366, height: 900, deviceScaleFactor: 1, mobile: false});
  await cdp('Page.addScriptToEvaluateOnNewDocument', {source: "try{localStorage.setItem('eevl-language','en');localStorage.setItem('eevl-theme','"+(arg('theme')==='dark'?'dark':'light')+"')}catch{}"});
  await cdp('Page.navigate', {url: `http://127.0.0.1:${port}/experiments/circuit-editor/index.html?test=1`});
  await wait(() => ev("document.documentElement.dataset.ready==='1'"), 'page ready');
  assert.equal(await ev('document.documentElement.dataset.error||""'), '');

  // ---- input helpers (real browser input via CDP) ----
  const H = 'window.__editorTestHook';
  // Keep temporary imported circuits from exhausting the editor's project-tab limit.
  const isolatedProject = async (run) => {
    const previousId = await ev(`${H}.projectTabs.activeId`);
    try { return await run(); }
    finally {
      await ev(`(()=>{const tabs=${H}.projectTabs;if(tabs.activeId!==${JSON.stringify(previousId)}){tabs.markClean();tabs.close(tabs.activeId)}return true})()`);
    }
  };
  const client = (x, y) => ev(`${H}.view.worldToClient(${x},${y})`);
  const mouse = (type, p, o = {}) => cdp('Input.dispatchMouseEvent', {type, x: p.x, y: p.y, button: o.button ?? 'left', buttons: o.buttons ?? (type === 'mouseReleased' || type === 'mouseMoved' ? 0 : 1), clickCount: o.clickCount ?? 1, modifiers: o.modifiers ?? 0, pointerType: 'mouse'});
  const click = async (p, o = {}) => { await mouse('mouseMoved', p, {buttons: 0}); await mouse('mousePressed', p, o); await mouse('mouseReleased', p, o); };
  const drag = async (a, b) => { await mouse('mouseMoved', a, {buttons: 0}); await mouse('mousePressed', a); for (let i = 1; i <= 8; i++) await mouse('mouseMoved', {x: a.x + (b.x - a.x) * i / 8, y: a.y + (b.y - a.y) * i / 8}, {buttons: 1}); await mouse('mouseReleased', b); };
  const key = async (k, code, vk, modifiers = 0, text) => { await cdp('Input.dispatchKeyEvent', {type: 'keyDown', key: k, code, windowsVirtualKeyCode: vk, modifiers, text: modifiers ? undefined : text}); await cdp('Input.dispatchKeyEvent', {type: 'keyUp', key: k, code, windowsVirtualKeyCode: vk, modifiers}); };
  const CTRL = 2, SHIFT = 8;
  const state = () => ev(`JSON.parse(JSON.stringify(${H}.doc.state))`);
  const saveAsText = async () => {
    await ev(`(()=>{window.__testOriginalPicker=window.showSaveFilePicker;window.__testSavedText=null;window.showSaveFilePicker=async()=>({name:'test.cir',createWritable:async()=>({write:async text=>{window.__testSavedText=text},close:async()=>{},abort:async()=>{}})});document.querySelector('#ce-menu-btn').click();document.querySelector('[data-menu-action="save-as"]').click();return true})()`);
    try { await wait(()=>ev("window.__testSavedText!==null"),'save as writes text'); return await ev('window.__testSavedText'); }
    finally { await ev(`(()=>{if(window.__testOriginalPicker)window.showSaveFilePicker=window.__testOriginalPicker;else delete window.showSaveFilePicker;return true})()`); }
  };
  const portClient = async (comp, portId) => { const p = await ev(`${H}.doc.ports(${JSON.stringify(comp)}).find(p=>p.id===${JSON.stringify(portId)}).position`); return client(p.x, p.y); };
  const insert = async (type, wx, wy) => {
    await click(await ev(`(()=>{const r=document.querySelector('.ce-pal[data-type=${type}]').getBoundingClientRect();return {x:r.x+r.width/2,y:r.y+r.height/2}})()`));
    assert.equal(await ev(`${H}.view.getTool()`), 'insert');
    await click(await client(wx, wy));
  };

  assert.equal(await ev("document.querySelector('#sim-type').value"), 'tran', 'the default simulation is in time (transient)');
  const setSimOp = () => ev("(()=>{const s=document.querySelector('#sim-type');if(s&&s.value!=='op'){s.value='op';s.dispatchEvent(new Event('change'))}return true})()");
  await setSimOp();   // most steps below check the operating point
  await step('palette insert R, V, ground by clicking type then canvas; Esc cancels', async () => {
    await insert('resistor', 250, 100); await insert('vsource', 100, 110); await insert('ground', 180, 220);
    const s = await state();
    assert.deepEqual(s.components.map((c) => c.id), ['R1', 'V1', 'GND1']);
    assert.ok(s.components.every((c) => c.position.x % 10 === 0 && c.position.y % 10 === 0));
    await click(await ev(`(()=>{const r=document.querySelector('.ce-pal[data-type=capacitor]').getBoundingClientRect();return {x:r.x+r.width/2,y:r.y+r.height/2}})()`));
    await ev(`${H}.view.svg.focus();true`);
    await key('Escape', 'Escape', 27);
    assert.equal(await ev(`${H}.view.getTool()`), 'select');
    assert.equal((await state()).components.length, 3);
  });
  await step('wire by dragging port to port; refused duplicate shows a reason', async () => {
    await drag(await portClient('V1', 'plus'), await portClient('R1', 'a'));
    await drag(await portClient('R1', 'b'), await portClient('GND1', 'gnd'));
    await drag(await portClient('V1', 'minus'), await portClient('GND1', 'gnd'));
    let s = await state(); assert.equal(s.wires.length, 3);
    await drag(await portClient('V1', 'minus'), await portClient('GND1', 'gnd'));
    s = await state(); assert.equal(s.wires.length, 3);
    const msg = await ev("document.querySelector('.eev-status').textContent");
    assert.match(msg, /refused/i, msg);
    assert.ok(await ev('document.querySelectorAll(".eev-wire").length') === 3);
  });
  const netlist = () => ev(`${H}.getNetlist()`);
  await step('netlist pane reflects connections', async () => {
    const n = await netlist();
    assert.match(n, /^V1 N001 0 DC 12$/m, n); assert.match(n, /^R1 N001 0 1k$/m, n);
  });
  await step('select, rotate (R), undo (Ctrl+Z), redo (Ctrl+Y)', async () => {
    const r = await ev(`${H}.doc.getComponent('R1').position`);
    await click(await client(r.x + 20, r.y + 10));
    assert.deepEqual(await ev(`${H}.view.getSelection()`), ['c:R1']);
    assert.equal(await ev('document.activeElement.classList.contains("eev-svg")'), true, 'canvas keeps focus');
    await key('r', 'KeyR', 82, 0, 'r');
    assert.equal(await ev(`${H}.doc.getComponent('R1').rotation`), 90);
    await key('z', 'KeyZ', 90, CTRL);
    assert.equal(await ev(`${H}.doc.getComponent('R1').rotation`), 0);
    await key('y', 'KeyY', 89, CTRL);
    assert.equal(await ev(`${H}.doc.getComponent('R1').rotation`), 90);
    await key('z', 'KeyZ', 90, CTRL);
    assert.equal(await ev(`${H}.doc.getComponent('R1').rotation`), 0);
  });
  await step('drag-move is one coalesced undo entry and wires follow', async () => {
    const before = await ev(`({d:${H}.stack.undoDepth,p:${H}.doc.getComponent('R1').position})`);
    await drag(await client(before.p.x + 20, before.p.y + 10), await client(before.p.x + 20 + 40, before.p.y + 10 + 20));
    const after = await ev(`({d:${H}.stack.undoDepth,p:${H}.doc.getComponent('R1').position})`);
    assert.equal(after.d, before.d + 1); assert.deepEqual([after.p.x - before.p.x, after.p.y - before.p.y], [40, 20]);
    await ev(`${H}.view.svg.focus();true`);
    await key('z', 'KeyZ', 90, CTRL);
    assert.deepEqual(await ev(`${H}.doc.getComponent('R1').position`), before.p);
  });
  await step('marquee selects all; Delete removes; undo restores', async () => {
    const a = await client(0, 20), b = await client(380, 260);
    await drag(a, b);
    const sel = await ev(`${H}.view.getSelection()`);
    assert.ok(sel.includes('c:R1') && sel.includes('c:V1') && sel.includes('c:GND1'), sel.join());
    await key('Delete', 'Delete', 46);
    assert.equal((await state()).components.length, 0);
    await key('z', 'KeyZ', 90, CTRL);
    const s = await state(); assert.equal(s.components.length, 3); assert.equal(s.wires.length, 3);
  });
  await step('45° tilt (Shift+R): resistor draws tilted with stretched leads, undo restores', async () => {
    await ev(`${H}.view.setSelection ? ${H}.view.setSelection(['c:R1']) : 0;true`);
    await ev(`${H}.view.rotate45();true`);
    assert.equal(await ev(`${H}.doc.getComponent('R1').tilt`), true);
    assert.ok(await ev("!!document.querySelector('.eev-tilt-leads, [clip-path]')"), 'leads group or clipped symbol');
    assert.ok(await ev(`${H}.doc.ports('R1').every((p) => p.position.x % 10 === 0 && p.position.y % 10 === 0)`), 'grid');
    await ev(`${H}.view.svg.focus();true`);
    await key('z', 'KeyZ', 90, CTRL);
    assert.equal(await ev(`${H}.doc.getComponent('R1').tilt ?? false`), false);
  });
  await step('display.text: free text replaces the value text; $...$ draws a vector formula', async () => {
    await ev(`${H}.stack.setDisplay('R1', {text: 'carga'});true`);
    assert.ok(await ev("[...document.querySelectorAll('text.eev-label')].some((n) => n.textContent.includes('carga'))"), 'plain text');
    await ev(`${H}.stack.setDisplay('R1', {text: '$R_{L}$'});true`);
    await wait(() => ev("!!document.querySelector('.eev-label-math .eev-note-math, .eev-label-math [data-eevl-note-math-error]')"), 'formula');
    await ev(`${H}.stack.setDisplay('R1', {text: ''});true`);
    assert.ok(await ev("!document.querySelector('.eev-label-math')"), 'cleared');
  });
  await step('context menu (right-click) -> Edit parameters, change R to 4.7k in one undo step', async () => {
    const r = await ev(`${H}.doc.getComponent('R1').position`);
    await click(await client(r.x + 20, r.y + 10), {button: 'right', buttons: 2});
    await wait(() => ev("!!document.querySelector('.eev-menu')"), 'menu');
    const items = await ev("[...document.querySelectorAll('.eev-menu-item')].filter(b=>!b.closest('.eev-submenu')).map(b=>b.dataset.action)");
    assert.deepEqual(items, ['rotate', 'rotate-45', 'mirror', 'flip-vertical', 'copy', 'duplicate', 'disable', 'delete', 'params', 'selection-export']);
    await ev("document.querySelector('.eev-menu-item[data-action=params]').click();true");
    await wait(() => ev("!!document.querySelector('.eev-inspector:not([hidden]) input[data-param=value]')"), 'inspector');
    const depth = await ev(`${H}.stack.undoDepth`);
    await ev("(()=>{const i=document.querySelector('input[data-param=value]');i.value='4.7k';i.dispatchEvent(new Event('input',{bubbles:true}));document.querySelector('.eev-inspector button[data-action=apply]').click();})()");
    assert.equal(await ev(`${H}.doc.getComponent('R1').params.value`), 4700);
    assert.equal(await ev(`${H}.stack.undoDepth`), depth + 1);
    assert.match(await netlist(), /^R1 N001 0 4\.7k$/m);
    await ev("(()=>{const i=document.querySelector('input[data-param=value]');i.value='4.7#k';i.dispatchEvent(new Event('input',{bubbles:true}));})()");
    assert.match(await ev("document.querySelector('input[data-param=value]').closest('.eev-field').querySelector('.eev-field-error').textContent"), /Invalid number/);
    await ev("document.querySelector('.eev-inspector button[data-action=apply]').click();true");
    assert.equal(await ev(`${H}.doc.getComponent('R1').params.value`), 4700, 'invalid input not applied');
  });
  await step('Shift+F10 opens the menu by keyboard; Escape closes and returns focus', async () => {
    await ev(`${H}.view.svg.focus();true`);
    await key('F10', 'F10', 121, SHIFT);
    await wait(() => ev("!!document.querySelector('.eev-menu')"), 'menu by keyboard');
    assert.equal(await ev("document.activeElement.classList.contains('eev-menu-item')"), true);
    await key('Escape', 'Escape', 27);
    assert.equal(await ev("!!document.querySelector('.eev-menu')"), false);
    assert.equal(await ev("document.activeElement.classList.contains('eev-svg')"), true);
  });
  await step('zoom (wheel, +/-) and pan (middle drag) change the viewBox', async () => {
    await ev(`${H}.view.inspector.hide();true`);   // the (wider) floating property window must not sit under the wheel / drag points
    const vb0 = await ev(`${H}.view.getViewBox()`);
    await cdp('Input.dispatchMouseEvent', {type: 'mouseWheel', x: 500, y: 300, deltaX: 0, deltaY: -200});
    const vb1 = await ev(`${H}.view.getViewBox()`); assert.ok(vb1.w < vb0.w);
    await ev(`${H}.view.svg.focus();true`);
    await key('-', 'Minus', 189, 0, '-');
    assert.ok((await ev(`${H}.view.getViewBox()`)).w > vb1.w);
    const vb2 = await ev(`${H}.view.getViewBox()`);
    const a = {x: 600, y: 400};
    await mouse('mouseMoved', a, {buttons: 0}); await mouse('mousePressed', a, {button: 'middle', buttons: 4});
    await mouse('mouseMoved', {x: 640, y: 420}, {button: 'middle', buttons: 4}); await mouse('mouseReleased', {x: 640, y: 420}, {button: 'middle', buttons: 0});
    const vb3 = await ev(`${H}.view.getViewBox()`); assert.ok(vb3.x < vb2.x && vb3.y < vb2.y);
    await ev(`${H}.view.fit();true`);
  });
  await step('inspector shows the selected mode fields immediately; operating point uses t=0 value of a PULSE source', async () => {
    await ev(`${H}.view.editParams('V1');true`);
    const depth0 = await ev(`${H}.stack.undoDepth`);
    const vis = (p) => ev(`(()=>{const i=document.querySelector('.eev-inspector [data-param="${p}"]');return !!i&&!i.closest('.eev-field').hidden;})()`);
    const sel = "document.querySelector('.eev-inspector select[data-param=\"mode\"]')";
    const setMode = (m) => ev(`(()=>{const s=${sel};s.value='${m}';s.dispatchEvent(new Event('change',{bubbles:true}));return true;})()`);
    await setMode('pulse');
    assert.equal(await vis('v1'), true, 'pulse fields shown'); assert.equal(await vis('vo'), false); assert.equal(await vis('dc'), false);
    await setMode('sin');
    assert.equal(await vis('vo'), true, 'sin fields shown (a waveform choice applies at once, one undo step each)'); assert.equal(await vis('v1'), false); assert.equal(await vis('per'), false);
    await setMode('pulse');
    await ev("(()=>{const i=document.querySelector('.eev-inspector [data-param=\"v1\"]');i.value='2';i.dispatchEvent(new Event('input',{bubbles:true}));document.querySelector('.eev-inspector button[data-action=apply]').click();return true;})()");
    assert.match(await netlist(), /V1 \S+ 0 PULSE\(2 /);
    await ev("document.querySelector('#run-op').click();true"); await wait(() => ev("document.querySelector('#op-result').dataset.result!==undefined||!!document.querySelector('#op-result .ce-err')"), 'op result');
    const res = JSON.parse(await ev("document.querySelector('#op-result').dataset.result"));
    assert.ok(Object.values(res).some((v) => Math.abs(v - 2) < 1e-9), JSON.stringify(res));
    await ev(`${H}.stack.undo();true`);
    assert.equal(await ev(`${H}.stack.undoDepth`), depth0 + 3, 'three choices and the typed v1 (Apply): one undo step each, the last undone here');
    await ev(`(()=>{while(${H}.stack.undoDepth>${depth0})${H}.stack.undo();return true;})()`);
    assert.doesNotMatch(await netlist(), /PULSE/);
  });
  await step("selection tools: rotate / mirror / flip in the top toolbar (no floating menu); hidden with no selection", async () => {
    const vis = (id) => ev(`(()=>{const b=document.querySelector('#${id}');return !!b&&b.offsetParent!==null&&!b.disabled;})()`);
    await ev(`${H}.view.setSelection([]);true`); await sleep(100);
    assert.equal(await vis('act-rotate'), false, 'no selection: rotate is not offered');
    assert.equal(await ev("!!document.querySelector('.eev-selbar')"), false, 'the floating menu is gone');
    await ev(`${H}.view.setSelection(['c:R1']);true`); await sleep(100);
    assert.equal(await vis('act-rotate') && await vis('act-mirror') && await vis('act-flip-v'), true, 'selected: rotate, mirror and flip are offered');
    const rot0 = await ev(`${H}.doc.getComponent('R1').rotation`);
    await ev("document.querySelector('#act-rotate').click();true");
    assert.equal(await ev(`${H}.doc.getComponent('R1').rotation`), (rot0 + 90) % 360, 'rotate turns it by 90');
    const m0 = await ev(`${H}.doc.getComponent('R1').mirror`);
    await ev("document.querySelector('#act-mirror').click();true");
    assert.equal(await ev(`${H}.doc.getComponent('R1').mirror`), !m0, 'mirror toggles');
    await ev(`${H}.view.setSelection([]);true`); await sleep(100);
    assert.equal(await vis('act-rotate'), false, 'deselected: hidden again');
    await ev(`${H}.stack.undo();true`); await ev(`${H}.stack.undo();true`);
  });
  await step('style miniatures are the REAL symbol of the canvas (sum layouts)', async () => {
    const id = await ev(`${H}.stack.addComponent({type:'math_sum',position:{x:600,y:400}})`);
    await ev(`${H}.view.editParams(${JSON.stringify(id)});true`);
    const opts = await ev("[...document.querySelectorAll('.eev-inspector .eev-kind-opt')].map((b)=>b.dataset.choice)");
    assert.deepEqual(opts.sort(), ['box', 'circle', 'circle-tb', 'circle3'].sort(), 'sum: four layouts');
    for (const o of opts) {
      const real = await ev(`document.querySelector('.eev-inspector .eev-kind-opt[data-choice="${o}"] svg g.eev-comp') !== null`);
      assert.equal(real, true, `layout ${o}: its miniature is the symbol drawn by the canvas renderer`);
    }
    await ev(`${H}.stack.undo();true`);
  });
  await step('source waveform icons: 7 (8 with T on the grounded source), sub-buttons choose among the stored modes, T sets the style', async () => {
    await ev(`${H}.view.editParams('V1');true`);
    const depthStart = await ev(`${H}.stack.undoDepth`);
    const modeNow = () => ev("document.querySelector('.eev-inspector select[data-param=\"mode\"]').value");
    const icons = () => ev("document.querySelectorAll('.eev-inspector [data-param=\"mode\"] ~ .eev-kind .eev-kind-opt, .eev-inspector .eev-kind .eev-kind-opt').length");
    assert.equal(await icons(), 7, 'vsource: seven waveform icons');
    const click = (sel) => ev(`(()=>{const b=document.querySelector(${JSON.stringify(sel)});b.click();return !!b;})()`);
    await click('.eev-inspector .eev-kind-opt[data-choice="square"]');
    assert.equal(await modeNow(), 'square');
    assert.equal(await ev("document.querySelectorAll('.eev-inspector .eev-sub-opt').length"), 2, 'square: two sub-buttons');
    await click('.eev-inspector .eev-sub-opt[data-mode="pulse"]');
    assert.equal(await modeNow(), 'pulse'); assert.equal(await ev("!document.querySelector('.eev-inspector [data-param=\"v1\"]').closest('.eev-field').hidden"), true, 'levels and times: pulse fields');
    await click('.eev-inspector .eev-kind-opt[data-choice="points"]');
    assert.equal(await modeNow(), 'steps');
    await click('.eev-inspector .eev-sub-opt[data-mode="pwl"]');
    assert.equal(await modeNow(), 'pwl');
    await click('.eev-inspector .eev-kind-opt[data-choice="triangle"]');
    assert.equal(await modeNow(), 'triangle');
    await click('.eev-inspector .eev-sub-opt[data-mode="sawtooth"]');
    assert.equal(await modeNow(), 'sawtooth');
    await ev(`${H}.stack.addComponent({type:'vgnd',position:{x:300,y:260}});true`);
    const gid = await ev(`${H}.doc.state.components.find((c)=>c.type==='vgnd').id`);
    await ev(`${H}.view.editParams(${JSON.stringify(gid)});true`);
    assert.equal(await icons(), 8, 'grounded source: eight icons');
    assert.equal(await ev("document.querySelector('.eev-inspector .eev-kind-line:last-child .eev-kind-opt:last-child').dataset.choice"), 'dc-tee', 'T is the last icon');
    await click('.eev-inspector .eev-kind-opt[data-choice="dc-tee"]');
    assert.equal(await modeNow(), 'dc'); assert.equal(await ev("document.querySelector('.eev-inspector [data-param=\"style\"]').value"), 'tee');
    await click('.eev-inspector .eev-kind-opt[data-choice="sin"]');
    assert.equal(await ev("document.querySelector('.eev-inspector [data-param=\"style\"]').value"), 'circle');
    await ev(`(()=>{while(${H}.stack.undoDepth>${depthStart})${H}.stack.undo();return true;})()`);   // every icon applied at once: one undo step each
  });
  await step('meters: signal output is a symbol of the grid (no field), palette voltmeter is the circle with V with its connections top and bottom', async () => {
    const pal = await ev("(()=>{const s=document.querySelector('.ce-pal[data-type=\"voltmeter\"] svg');const b=s.firstElementChild.getBBox();return {w:b.width,h:b.height,v:[...s.querySelectorAll('text')].some((t)=>t.textContent==='V')};})()");
    assert.ok(pal.h > pal.w && pal.v, 'palette voltmeter: vertical circle with V ' + JSON.stringify(pal));
    const depthBefore = await ev(`${H}.stack.undoDepth`);
    await ev(`${H}.stack.addComponent({type:'voltmeter',position:{x:400,y:120}});${H}.stack.addComponent({type:'ammeter',position:{x:480,y:120}});true`);
    const ids = await ev(`${H}.doc.state.components.filter((c)=>c.type==='voltmeter'||c.type==='ammeter').map((c)=>c.id)`);
    const click = (sel) => ev(`(()=>{const b=document.querySelector(${JSON.stringify(sel)});b.click();return !!b;})()`);
    const val = (p) => ev(`document.querySelector('.eev-inspector [data-param="${p}"]').value`);
    const outRowHidden = () => ev("document.querySelector('.eev-inspector [data-param=\"output\"]').closest('.eev-field').hidden");
    const [vm, am] = ids;
    await ev(`${H}.view.editParams(${JSON.stringify(vm)});true`);
    assert.equal(await ev("document.querySelectorAll('.eev-inspector .eev-kind-opt').length"), 7, 'voltmeter: seven symbols'); assert.equal(await outRowHidden(), true, 'no output field');
    await click('.eev-inspector .eev-kind-opt[data-choice="differential-out"]');
    assert.equal(await val('symbolStyle'), 'differential'); assert.equal(await ev("document.querySelector('.eev-inspector [data-param=\"output\"]').checked"), true);
    await click('.eev-inspector .eev-kind-opt[data-choice="differential"]');
    assert.equal(await ev("document.querySelector('.eev-inspector [data-param=\"output\"]').checked"), false);
    await ev(`${H}.view.editParams(${JSON.stringify(am)});true`);
    assert.equal(await ev("document.querySelectorAll('.eev-inspector .eev-kind-opt').length"), 4, 'ammeter: four symbols');
    await click('.eev-inspector .eev-kind-opt[data-choice="circle-out"]');
    assert.equal(await ev("document.querySelector('.eev-inspector [data-param=\"output\"]').checked"), true);
    assert.equal(await ev(`${H}.stack.undoDepth`), depthBefore + 5, 'two additions and three symbol choices (the symbol and its output flag in ONE step): one undo step each');
    await ev(`(()=>{while(${H}.stack.undoDepth>${depthBefore})${H}.stack.undo();return true;})()`);
  });
  await step('operating point button solves the divider in the analysis Worker', async () => {
    await ev(`${H}.stack.setParam('V1','dc',5);true`);
    await ev("document.querySelector('#run-op').click();true"); await wait(() => ev("document.querySelector('#op-result').dataset.result!==undefined||!!document.querySelector('#op-result .ce-err')"), 'op result');
    const res = JSON.parse(await ev("document.querySelector('#op-result').dataset.result"));
    assert.ok(Object.values(res).some((v) => Math.abs(v - 5) < 1e-6), JSON.stringify(res));
    await ev(`${H}.stack.setParam('V1','dc',6);true`);
    assert.equal(await ev("document.querySelector('#op-result').dataset.result===undefined&&document.querySelector('#op-result').childElementCount===0"), true, 'stale operating point must be cleared on edit');
    await ev(`${H}.stack.undo();true`);
  });
  await step('visual-only types render as <image> (never inlined) when enabled', async () => {
    await ev("(()=>{const c=document.querySelector('#show-visual');c.checked=true;c.dispatchEvent(new Event('change'));})()");
    assert.ok(await ev("document.querySelectorAll('.ce-pal').length") > 7);
    await ev(`${H}.stack.addComponent({type:'led',position:{x:300,y:200}});true`);
    assert.equal(await ev("document.querySelectorAll('.eev-comp image').length"), 1);
    assert.match(await netlist(), /visual-only|apenas visual|LED|X1/i);
    await ev(`${H}.view.selectComponents(['X1']);${H}.view.remove();${H}.stack.undo();true`);
  });
  await step('toolbar: accessible primary controls, undo shortcuts, and context menu', async () => {
    for (const id of ['ce-menu-btn','act-save-file','tool-select','tool-wire','tool-erase','tool-drawing','sim-config','run-op']) {
      const info = await ev(`(()=>{const b=document.getElementById('${id}'),r=b.getBoundingClientRect();return {svg:!!b.querySelector('svg path[d]'),label:b.getAttribute('aria-label'),title:b.title,w:r.width,h:r.height}})()`);
      assert.ok(info.svg && info.label && info.title && info.w >= 40 && info.h >= 40, id + ': ' + JSON.stringify(info));
    }
    await ev("document.querySelector('#ce-menu-btn').click();true");
    assert.match(await ev("document.querySelector('#act-undo').textContent"), /Ctrl\s*\+\s*Z/i);
    assert.match(await ev("document.querySelector('#act-redo').textContent"), /Ctrl\s*\+\s*Y/i);
    await ev("document.querySelector('#ce-menu-btn').click();true");
    assert.equal(await ev("document.querySelector('#tool-select').getAttribute('aria-pressed')"), 'true');
    await ev("document.querySelector('#tool-wire').click();true");
    assert.equal(await ev("document.querySelector('#tool-wire').getAttribute('aria-pressed')+document.querySelector('#tool-select').getAttribute('aria-pressed')"), 'truefalse');
    await ev("document.querySelector('#tool-select').click();true");
    await ev(`${H}.view.svg.focus();true`); await key('F10', 'F10', 121, SHIFT);
    await wait(() => ev("!!document.querySelector('.eev-menu')"), 'menu');
    await key('Escape', 'Escape', 27);
  });
  // ---- EEVL Scripts style shell: collapsible, resizable panels ----
  const rect = (sel) => ev(`(()=>{const r=document.querySelector(${JSON.stringify(sel)}).getBoundingClientRect();return {x:r.x,y:r.y,w:r.width,h:r.height,cx:r.x+r.width/2,cy:r.y+r.height/2}})()`);
  const attr = (sel, a) => ev(`document.querySelector(${JSON.stringify(sel)}).getAttribute(${JSON.stringify(a)})`);
  const stored = () => ev("JSON.parse(localStorage.getItem('eevl-circuit-editor-layout-v3')||'null')");
  const focusEl = (sel) => ev(`document.querySelector(${JSON.stringify(sel)}).focus();true`);
  const cols = () => ev("getComputedStyle(document.querySelector('#palette .ce-palette-list')).gridTemplateColumns.split(' ').length");
  await step('shell: regions, separators with ARIA, collapse buttons with icon + aria-expanded + translated name', async () => {
    for (const id of ['panel-components', 'dock-right', 'panel-workspace', 'fig-host']) assert.ok(await rect('#' + id), id);
    for (const id of ['split-left', 'split-right', 'split-ws']) {
      assert.equal(await attr('#' + id, 'role'), 'separator');
      assert.equal(await attr('#' + id, 'tabindex'), '0');
      assert.ok(await attr('#' + id, 'aria-label'));
      assert.ok(Number(await attr('#' + id, 'aria-valuenow')) >= Number(await attr('#' + id, 'aria-valuemin')));
      assert.ok(Number(await attr('#' + id, 'aria-valuemax')) >= Number(await attr('#' + id, 'aria-valuenow')));
    }
    assert.equal(await attr('#split-left', 'aria-orientation'), 'vertical');
    assert.equal(await attr('#split-ws', 'aria-orientation'), 'horizontal');
    const btns = await ev("[...document.querySelectorAll('.ce-collapse')].map(b=>({id:b.id,e:b.getAttribute('aria-expanded'),svg:!!b.querySelector('svg path[d]'),l:b.getAttribute('aria-label'),c:document.getElementById(b.getAttribute('aria-controls'))!==null}))");
    assert.equal(btns.length, 3);   // the two side docks and the Warnings / Output panel
    const side = btns.filter((b) => b.id !== 'collapse-console'), con = btns.find((b) => b.id === 'collapse-console');
    for (const b of side) assert.ok(b.e === 'true' && b.svg && /^Collapse /.test(b.l) && b.c, JSON.stringify(b));
    assert.ok(con.e === 'false' && con.svg && /^Expand /.test(con.l) && con.c, 'the Warnings / Output panel starts minimized: ' + JSON.stringify(con));
    assert.equal(await attr('#split-left', 'aria-label'), 'Components panel width');
  });
  await step('shell: components splitter resized by pointer drag; ARIA value and persistence follow', async () => {
    const before = (await rect('#panel-components')).w, sp = await rect('#split-left');
    await drag({x: sp.cx, y: sp.cy}, {x: sp.cx + 90, y: sp.cy});
    const after = (await rect('#panel-components')).w;
    assert.ok(Math.abs(after - before - 90) <= 2, `${before} -> ${after}`);
    assert.equal(Number(await attr('#split-left', 'aria-valuenow')), Math.round(after));
    assert.equal(Math.round((await stored()).sizes.left), Math.round(after));
    assert.ok((await rect('#canvas')).w > 300, 'canvas keeps flexing');
  });
  await step('shell: palette grid adapts its columns to the panel width', async () => {
    await focusEl('#split-left'); await key('End', 'End', 35);
    const wide = await cols(); await key('Home', 'Home', 36);
    const narrow = await cols();
    assert.ok(wide > narrow && narrow >= 1, `${narrow} vs ${wide}`);
    assert.equal(Math.round((await rect('#panel-components')).w), 150, 'Home = minimum width');
    assert.ok(await ev("document.querySelector('#palette').scrollWidth<=document.querySelector('#palette').clientWidth+1"), 'no horizontal overflow');
  });
  await step('shell: keyboard on splitters (arrows, Shift, Home/End); right dock sign is inverted; workspace height', async () => {
    await focusEl('#split-left'); await key('End', 'End', 35); await key('Home', 'Home', 36);
    const w0 = (await rect('#panel-components')).w;
    await key('ArrowRight', 'ArrowRight', 39); assert.equal(Math.round((await rect('#panel-components')).w - w0), 16);
    await key('ArrowRight', 'ArrowRight', 39, SHIFT); assert.equal(Math.round((await rect('#panel-components')).w - w0), 16 + 64);
    await key('ArrowLeft', 'ArrowLeft', 37); assert.equal(Math.round((await rect('#panel-components')).w - w0), 64);
    assert.equal(Number(await attr('#split-left', 'aria-valuenow')), Math.round(w0 + 64));
    await focusEl('#split-right'); const r0 = (await rect('#dock-right')).w;
    await key('ArrowLeft', 'ArrowLeft', 37); assert.equal(Math.round((await rect('#dock-right')).w - r0), 16, 'moving the bar left grows the right dock');
    await focusEl('#split-ws'); const h0 = (await rect('#panel-workspace')).h;
    await key('ArrowDown', 'ArrowDown', 40); assert.equal(Math.round((await rect('#panel-workspace')).h - h0), 16);
    await key('Home', 'Home', 36); assert.equal(Math.round((await rect('#panel-workspace')).h), 70);
    const st = await stored(); assert.ok(st.sizes.left && st.sizes.right && st.sizes.ws);
    await focusEl('#split-left'); await ev("document.querySelector('#split-left').dispatchEvent(new MouseEvent('dblclick',{bubbles:true}));true");
    assert.equal(Math.round((await rect('#panel-components')).w), 280, 'double click restores the default');
  });
  await step('shell: collapse and expand Components (rail) and the right panels', async () => {
    await ev("document.querySelector('#collapse-left').click();true");
    assert.equal(await attr('#collapse-left', 'aria-expanded'), 'false');
    assert.match(await attr('#collapse-left', 'aria-label'), /^Expand /);
    assert.equal(Math.round((await rect('#panel-components')).w), 44);
    assert.equal(await ev("getComputedStyle(document.querySelector('#palette-body')).display"), 'none');
    assert.equal(await ev("getComputedStyle(document.querySelector('#split-left')).display"), 'none');
    assert.equal((await stored()).collapsed.left, true);
    await ev("document.querySelector('#collapse-left').click();true");
    assert.equal(Math.round((await rect('#panel-components')).w), 280);
    // the right dock (workspace over figures) folds to a rail on the right, so the schematic can take almost the whole window
    const cw0 = (await rect('#canvas')).w;
    await ev("document.querySelector('#collapse-right').click();true");
    assert.equal(await attr('#collapse-right', 'aria-expanded'), 'false');
    assert.match(await attr('#collapse-right', 'aria-label'), /^Expand /);
    assert.equal(Math.round((await rect('#dock-right')).w), 44);
    assert.equal(await ev("getComputedStyle(document.querySelector('#dock-right-body')).display"), 'none');
    assert.equal(await ev("getComputedStyle(document.querySelector('#split-right')).display"), 'none');
    assert.equal((await stored()).collapsed.right, true);
    assert.ok((await rect('#canvas')).w > cw0 + 200, 'the canvas takes the freed width');
    await ev("document.querySelector('#collapse-left').click();true");   // both columns folded: almost full-screen canvas
    const cw2 = (await rect('#canvas')).w; assert.ok(cw2 > cw0 + 400, 'canvas nearly full width: ' + cw2);
    await ev("document.querySelector('#collapse-left').click();document.querySelector('#collapse-right').click();true");
    assert.equal(await attr('#collapse-right', 'aria-expanded'), 'true');
    assert.ok(Math.abs((await rect('#canvas')).w - cw0) <= 1, 'canvas back to its width');
  });
  await step('shell: palette search filters by name and shows an empty-state message', async () => {
    await ev("(()=>{const i=document.querySelector('#palette-search');i.value='resis';i.dispatchEvent(new Event('input',{bubbles:true}))})()");
    assert.deepEqual(await ev("[...document.querySelectorAll('.ce-pal:not([hidden])')].map(b=>b.dataset.type)"), ['resistor']);
    await ev("(()=>{const i=document.querySelector('#palette-search');i.value='zzzz';i.dispatchEvent(new Event('input',{bubbles:true}))})()");
    assert.equal(await ev("document.querySelector('#palette-none').hidden"), false);
    await ev("(()=>{const i=document.querySelector('#palette-search');i.value='';i.dispatchEvent(new Event('input',{bubbles:true}))})()");
    assert.ok(await ev("document.querySelectorAll('.ce-pal:not([hidden])').length") >= 7);
    assert.equal(await ev("document.querySelector('#palette-none').hidden"), true);
  });
  await step('inspector is a floating window: opens from the context menu with the field focused, title bar drags it, Esc and the X close it and return focus to the canvas', async () => {
    assert.equal(await ev("document.querySelector('.eev-inspector').parentElement.matches('dialog.ce-insp-win')"), true);
    assert.equal(await ev("document.querySelector('.ce-insp-win').open"), false);
    assert.equal(await ev("document.getElementById('panel-inspector')"), null, 'no Inspector panel in the dock');
    /** One right click on R1 opens ITS menu, with `items` in it; otherwise the error tells what was under the pointer, what is selected and what the menu has. */
    const menuOfR1 = async (...items) => {
      await ev("new Promise((r)=>requestAnimationFrame(()=>requestAnimationFrame(()=>r(true))))");   // the steps before resize the canvas: its view follows in the next frame
      const r = await ev(`${H}.doc.getComponent('R1').position`), p = await client(r.x + 20, r.y + 10);
      await click(p, {button: 'right', buttons: 2});
      await wait(() => ev("!!document.querySelector('.eev-menu')"), 'menu');
      const seen = await ev(`({selection:${H}.view.getSelection(),items:[...document.querySelectorAll('.eev-menu-item')].map(b=>b.dataset.action),now:${H}.view.worldToClient(${r.x + 20},${r.y + 10}),tool:${H}.view.tool})`);
      assert.deepEqual([seen.selection, items.filter((x) => !seen.items.includes(x))], [['c:R1'], []], `menu of R1, clicked at ${JSON.stringify(p)}: ${JSON.stringify(seen)}`);
    };
    const pick = (action) => ev(`document.querySelector('.eev-menu-item[data-action=${action}]').click();true`);
    await menuOfR1('params', 'disable'); await pick('disable');   // out of the simulation and back: the properties open all the same
    assert.equal(await ev(`${H}.doc.getComponent('R1').disabled`), true);
    await menuOfR1('params', 'enable'); await pick('enable');
    assert.equal(await ev(`${H}.doc.getComponent('R1').disabled === undefined`), true);
    await menuOfR1('params', 'disable'); await pick('params');
    await wait(() => ev("!!document.querySelector('.eev-inspector:not([hidden]) input[data-param=value]')"), 'inspector');
    assert.equal(await ev("document.querySelector('.ce-insp-win').open"), true);
    assert.equal(await ev("document.activeElement.matches('.ce-insp-win input')"), true, 'parameter field focused');
    assert.equal(await ev("getComputedStyle(document.querySelector('.ce-insp-win')).position"), 'fixed');
    assert.match(await ev("document.querySelector('.ce-insp-win .eev-inspector-title').textContent"), /^R1 · /);
    const w0 = await rect('.ce-insp-win'), cv = await rect('#canvas');
    assert.ok(w0.x + w0.w <= cv.x + cv.w + 1 && w0.x >= cv.x, 'opens over the canvas, inside its right edge');
    const bar = await rect('.ce-insp-win .eev-inspector-head');
    await drag({x: bar.x + 40, y: bar.cy}, {x: bar.x + 40 - 220, y: bar.cy + 90});
    const w1 = await rect('.ce-insp-win');
    assert.ok(Math.abs(w1.x - (w0.x - 220)) <= 3 && Math.abs(w1.y - (w0.y + 90)) <= 3, 'dragged by the title bar ' + JSON.stringify([w0, w1]));
    await key('Escape', 'Escape', 27);
    assert.equal(await ev("document.querySelector('.ce-insp-win').open"), false, 'Esc closes');
    await ev(`${H}.view.editParams('R1');true`);
    await wait(() => ev("document.querySelector('.ce-insp-win').open"), 'reopened');
    const w2 = await rect('.ce-insp-win'); assert.ok(Math.abs(w2.x - w1.x) <= 3, 'keeps the place the person gave it');
    await ev("document.querySelector('.eev-inspector-x').click();true");
    assert.equal(await ev("document.querySelector('.ce-insp-win').open"), false);
    assert.equal(await ev("document.activeElement.classList.contains('eev-svg')"), true);
  });
  await step('shell: sizes and collapsed state persist across reload', async () => {
    await focusEl('#split-left'); await key('End', 'End', 35); await key('ArrowLeft', 'ArrowLeft', 37, SHIFT);
    const w = Math.round((await rect('#panel-components')).w);
    await focusEl('#split-right'); await key('Home', 'Home', 36);
    const rw = Math.round((await rect('#dock-right')).w);
    await ev("document.querySelector('#collapse-right').click();true");
    await ev('window.__beforeReload=true'); await cdp('Page.reload');
    await wait(() => ev("window.__beforeReload!==true && document.documentElement.dataset.ready==='1'"), 'page ready after reload');
    assert.equal(Math.round((await rect('#panel-components')).w), w);
    assert.equal(Math.round((await rect('#dock-right')).w), 44, 'collapsed right rail persists');
    assert.equal(await attr('#collapse-right', 'aria-expanded'), 'false');
    assert.equal(await attr('#collapse-left', 'aria-expanded'), 'true');
    assert.equal(Number(await attr('#split-left', 'aria-valuenow')), w);
    await ev("document.querySelector('#collapse-right').click();true");
    assert.equal(Math.round((await rect('#dock-right')).w), rw);
    await ev("document.querySelector('#collapse-left').click();true");
    await ev('window.__beforeReload=true'); await cdp('Page.reload');
    await wait(() => ev("window.__beforeReload!==true && document.documentElement.dataset.ready==='1'"), 'page ready after reload 2');
    assert.equal(Math.round((await rect('#panel-components')).w), 44, 'collapsed Components rail persists');
    await ev("document.querySelector('#collapse-left').click();true");
    // damaged storage falls back to defaults without errors
    await ev("localStorage.setItem('eevl-circuit-editor-layout-v3','{broken');true");
    await ev('window.__beforeReload=true'); await cdp('Page.reload');
    await wait(() => ev("window.__beforeReload!==true && document.documentElement.dataset.ready==='1'"), 'page ready after bad storage');
    assert.equal(Math.round((await rect('#panel-components')).w), 280);
  });
  await step('shell: narrow width (600px) switches to the phone layout: tab bar, one view at a time, splitters hidden, no horizontal overflow', async () => {
    await cdp('Emulation.setDeviceMetricsOverride', {width: 600, height: 900, deviceScaleFactor: 1, mobile: false});
    await sleep(150);
    assert.equal(await ev("getComputedStyle(document.querySelector('#split-left')).display"), 'none');
    assert.ok(await ev("document.documentElement.scrollWidth<=window.innerWidth+1"), 'no horizontal overflow');
    assert.equal(await ev("getComputedStyle(document.querySelector('.ce-nav')).display"), 'flex');
    const c = await rect('#canvas');
    assert.ok(c.w >= 599 && c.h > 400, 'canvas takes the main area');
    assert.equal(await ev("getComputedStyle(document.querySelector('#panel-components')).display"), 'none');
    await ev("document.querySelector('#tab-parts').click();true");
    assert.ok((await rect('#panel-components')).w >= 599);
    await ev("document.querySelector('#tab-canvas').click();true");
    await cdp('Emulation.setDeviceMetricsOverride', {width: 1366, height: 900, deviceScaleFactor: 1, mobile: false});
    await sleep(150);
  });
  // ---- wiring interaction: ghost rotation, click-click, trace, T junctions, pins, edits (real mouse) ----
  const palBtn = (type) => ev(`(()=>{const b=document.querySelector('.ce-pal[data-type=${type}]');b.scrollIntoView({block:'nearest'});const r=b.getBoundingClientRect();return {x:r.x+r.width/2,y:r.y+r.height/2}})()`);
  const rightClick = (p) => click(p, {button: 'right', buttons: 2});
  const resetDoc = () => ev(`(()=>{const h=${H};const ids=h.doc.state.components.map(c=>c.id);if(ids.length)h.stack.removeComponent(ids);h.stack.clearHistory();h.view.setTool('select');return true})()`);
  const focusSvg = () => ev(`${H}.view.svg.focus();true`);
  const place = async (type, wx, wy, rots = 0) => {
    await click(await palBtn(type)); await focusSvg();
    const p = await client(wx, wy); await mouse('mouseMoved', p, {buttons: 0});
    for (let i = 0; i < rots; i++) await key('r', 'KeyR', 82, 0, 'r');
    await click(p);
    await key('Escape', 'Escape', 27); // insertion is sticky: leave it
  };
  const wireTool = async () => { await focusSvg(); await key('w', 'KeyW', 87, 0, 'w'); assert.equal(await ev(`${H}.view.getTool()`), 'wire'); };
  const selectTool = async () => { await focusSvg(); await key('v', 'KeyV', 86, 0, 'v'); assert.equal(await ev(`${H}.view.getTool()`), 'select'); };
  const wpts = (id) => ev(`${H}.doc.wirePoints(${JSON.stringify(id)})`);
  const ortho = (pts) => pts.every((q, i) => i === 0 || q.x === pts[i - 1].x || q.y === pts[i - 1].y);
  const portW = (c, p) => ev(`${H}.doc.ports(${JSON.stringify(c)}).find(p=>p.id===${JSON.stringify(p)}).position`);
  const cl = (w) => client(w.x, w.y);
  const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
  const bends = (pts) => { let n = 0; for (let i = 2; i < pts.length; i++) if ((pts[i].x === pts[i - 1].x) !== (pts[i - 1].x === pts[i - 2].x)) n++; return n; };
  const undoK = async () => { await focusSvg(); await key('z', 'KeyZ', 90, CTRL); };
  const traceDrag = async (pts) => {
    await mouse('mouseMoved', pts[0], {buttons: 0}); await mouse('mousePressed', pts[0]);
    for (let k = 1; k < pts.length; k++) for (let i = 1; i <= 6; i++) await mouse('mouseMoved', {x: pts[k - 1].x + (pts[k].x - pts[k - 1].x) * i / 6, y: pts[k - 1].y + (pts[k].y - pts[k - 1].y) * i / 6}, {buttons: 1});
    await mouse('mouseReleased', pts[pts.length - 1]);
  };

  await step('placement ghost: R and right-click rotate it (no context menu), left click places rotated, Esc cancels', async () => {
    await resetDoc();
    await click(await palBtn('resistor')); await focusSvg();
    const p = await client(250, 100); await mouse('mouseMoved', p, {buttons: 0});
    assert.equal(await ev("document.querySelectorAll('.eev-ghost').length"), 1);
    const m0 = await ev("document.querySelector('.eev-ghost').getAttribute('transform')");
    await key('r', 'KeyR', 82, 0, 'r');
    assert.equal(await ev(`${H}.view.getGhost().rotation`), 90);
    assert.notEqual(await ev("document.querySelector('.eev-ghost').getAttribute('transform')"), m0);
    await rightClick(p); assert.equal(await ev(`${H}.view.getGhost().rotation`), 180);
    await rightClick(p); assert.equal(await ev(`${H}.view.getGhost().rotation`), 270);
    assert.equal(await ev("!!document.querySelector('.eev-menu')"), false, 'right-click while placing must not open the menu');
    assert.equal(await ev(`${H}.view.getTool()`), 'insert');
    await click(p);
    assert.equal(await ev(`${H}.doc.getComponent('R1').rotation`), 270);
    // Sticky insertion: the resistor stays armed (with its rotation) for the next click, no re-pick needed.
    assert.equal(await ev(`${H}.view.getTool()`), 'insert'); assert.equal(await ev("document.querySelectorAll('.eev-ghost').length"), 1);
    const p2 = await client(350, 100); await mouse('mouseMoved', p2, {buttons: 0}); await click(p2);
    assert.equal(await ev(`${H}.doc.getComponent('R2').rotation`), 270);
    assert.equal((await state()).components.length, 2);
    await key('Escape', 'Escape', 27);
    assert.equal(await ev(`${H}.view.getTool()`), 'select'); assert.equal(await ev("document.querySelectorAll('.eev-ghost').length"), 0);
    assert.equal((await state()).components.length, 2);
    await key('z', 'KeyZ', 90, CTRL); await key('z', 'KeyZ', 90, CTRL); assert.equal((await state()).components.length, 0);
  });

  let wBase;
  await step('click-click wire: click pin, click a corner, click the other pin (no button held)', async () => {
    await resetDoc();
    await place('vsource', 100, 110); await place('resistor', 200, 50); await place('resistor', 300, 130, 1); await place('ground', 100, 220);
    await wireTool();
    const a = await portW('V1', 'plus'), b = await portW('R1', 'a');
    const corner = {x: a.x, y: b.y};
    await click(await cl(a));
    assert.equal(await ev(`${H}.view.isWiring()`), true, 'first click starts the rubber band');
    await mouse('mouseMoved', await cl({x: corner.x + 40, y: corner.y + 20}), {buttons: 0});
    assert.equal(await ev("document.querySelectorAll('.eev-wire-preview').length"), 1);
    await click(await cl(corner));
    assert.equal(await ev(`${H}.view.isWiring()`), true);
    await click(await cl(b));
    assert.equal(await ev(`${H}.view.isWiring()`), false);
    const s = await state(); assert.equal(s.wires.length, 1);
    assert.ok(same(s.wires[0].vertices, [corner]), JSON.stringify(s.wires[0]) + JSON.stringify([a, b]));
    assert.ok(same(s.wires[0].from, {componentId: 'V1', portId: 'plus'}) && same(s.wires[0].to, {componentId: 'R1', portId: 'a'}));
    await undoK(); assert.equal((await state()).wires.length, 0);
    await key('y', 'KeyY', 89, CTRL); assert.equal((await state()).wires.length, 1);
    wBase = (await state()).wires[0].id;
  });
  await step('Esc cancels a wire, Backspace removes the last corner, Enter and double-click end at a free point', async () => {
    const a = await cl({x: 330, y: 200}), c1 = await cl({x: 330, y: 240}), c2 = await cl({x: 370, y: 240});
    await click(a); await click(c1); await click(c2);
    await key('Backspace', 'Backspace', 8);
    assert.equal(await ev(`${H}.view.isWiring()`), true);
    await key('Escape', 'Escape', 27);
    assert.equal(await ev(`${H}.view.isWiring()`), false); assert.equal(await ev(`${H}.view.getTool()`), 'wire'); assert.equal((await state()).wires.length, 1);
    await click(a); await click(c1); await mouse('mouseMoved', c2, {buttons: 0}); await key('Enter', 'Enter', 13);
    let s = await state(); assert.equal(s.wires.length, 2);
    assert.ok(s.wires[1].from.point && s.wires[1].to.point, JSON.stringify(s.wires[1]));
    await undoK();
    await click(a); await click(c1); await click(c2); await click(c2);
    s = await state(); assert.equal(s.wires.length, 2); assert.ok(s.wires[1].to.point);
    assert.deepEqual(await ev(`${H}.doc.wirePoints('${s.wires[1].id}').at(-1)`), await ev(`(()=>{const p=${H}.view.getScene().wires.at(-1).points;return p[p.length-1]})()`));
    await undoK(); assert.equal((await state()).wires.length, 1);
  });
  await step('drag-trace wire follows the mouse path with few bends (and avoids a straight diagonal through bodies)', async () => {
    const a = await portW('R1', 'b'), b = await portW('R2', 'a');
    const A = await cl(a), B = await cl(b), corner = await cl({x: b.x, y: a.y});
    const jitter = (p, i) => ({x: p.x + (i % 2 ? 1 : -1), y: p.y + (i % 3 ? 1 : -1)});
    await traceDrag([A, jitter({x: (A.x + corner.x) / 2, y: A.y}, 1), jitter(corner, 2), jitter({x: corner.x, y: (corner.y + B.y) / 2}, 3), B]);
    const s = await state(); assert.equal(s.wires.length, 2, JSON.stringify(s.wires));
    const w = s.wires[1], pts = await wpts(w.id);
    assert.ok(same(w.from, {componentId: 'R1', portId: 'b'}) && same(w.to, {componentId: 'R2', portId: 'a'}));
    assert.ok(ortho(pts) && bends(pts) <= 2, JSON.stringify(pts));
    await undoK(); assert.equal((await state()).wires.length, 1);
    await traceDrag([A, B]);   // straight diagonal: falls back to the automatic router
    assert.equal((await state()).wires.length, 2); assert.ok(ortho(await wpts((await state()).wires[1].id)));
    await undoK();
  });
  let tJ;
  await step('T connection on a wire interior: junction dot, one undo entry, nets merged in the netlist', async () => {
    const a = await portW('V1', 'minus'), g = await portW('GND1', 'gnd');
    await click(await cl(a)); await click(await cl(g));
    let s = await state(); assert.equal(s.wires.length, 2);
    const gw = s.wires[1], pts = await wpts(gw.id);
    const k = pts.findIndex((p, i) => i > 0 && (Math.abs(p.x - pts[i - 1].x) + Math.abs(p.y - pts[i - 1].y)) >= 30);
    assert.ok(k > 0, JSON.stringify(pts));
    const m = {x: (pts[k].x + pts[k - 1].x) / 2, y: (pts[k].y + pts[k - 1].y) / 2}; const mw = {x: Math.round(m.x / 10) * 10, y: Math.round(m.y / 10) * 10};
    const r2b = await portW('R2', 'b');
    const before = await state(), depth = await ev(`${H}.stack.undoDepth`);
    await click(await cl(r2b));
    await mouse('mouseMoved', await cl(mw), {buttons: 0});
    assert.equal(await ev("document.querySelectorAll('.eev-snap').length"), 1, 'snap indicator on the wire');
    await click(await cl(mw));
    s = await state();
    assert.equal(s.junctions.length, 1); assert.equal(s.wires.length, 4);
    assert.equal(await ev(`${H}.stack.undoDepth`), depth + 1, 'one history entry');
    assert.equal(await ev(`${H}.doc.connectionDots().filter(d=>d.kind==='junction'&&d.degree===3).length`), 1);
    assert.equal(await ev("document.querySelectorAll('.eev-junction[data-kind=junction]').length"), 1);
    assert.equal(await ev(`${H}.doc.netOf('R2','b').id===${H}.doc.netOf('V1','minus').id`), true);
    assert.match(await netlist(), /^R2 \S+ 0 /m, await netlist());
    tJ = s.junctions[0].id;
    await undoK(); assert.ok(same(await state(), before));
    await key('y', 'KeyY', 89, CTRL); assert.equal((await state()).junctions.length, 1);
  });
  await step('connected pins remain hidden in wire mode and appear on hover', async () => {
    await selectTool();
    await mouse('mouseMoved', {x: 5, y: 5}, {buttons: 0});
    const total = await ev(`${H}.view.getScene().ports.length`), conn = await ev(`${H}.doc.connectedPorts().size`);
    assert.ok(conn > 0 && conn < total);
    assert.equal(await ev("document.querySelectorAll('.eev-port').length"), total - conn);
    assert.equal(await ev("document.querySelectorAll('.eev-port.eev-wired').length"), 0);
    await mouse('mouseMoved', await portClient('V1', 'plus'), {buttons: 0});
    assert.equal(await ev("document.querySelectorAll('.eev-port.eev-wired').length") >= 1, true);
    await wireTool();
    try {
      assert.equal(await ev("document.querySelectorAll('.eev-port').length"), total - conn, 'connected pins stay hidden until hovered');
    } finally {
      await selectTool();
    }
  });
  await step('segment drag keeps 90 degrees and attachments, is one undo entry; Ctrl+Z restores', async () => {
    const id = wBase, before = await wpts(id), st0 = await state(), depth = await ev(`${H}.stack.undoDepth`);
    const k = before.findIndex((p, i) => i > 0 && p.y === before[i - 1].y && p.x !== before[i - 1].x);
    assert.ok(k > 0, JSON.stringify(before));
    const mx = (before[k].x + before[k - 1].x) / 2, y = before[k].y;
    await mouse('mouseMoved', await cl({x: mx, y}), {buttons: 0});
    assert.equal(await ev("document.querySelector('.eev-svg').dataset.hover"), 'seg-h', 'perpendicular resize cursor');
    await drag(await cl({x: mx, y}), await cl({x: mx, y: y + 20}));
    const after = await wpts(id);
    assert.ok(ortho(after)); assert.ok(same(after[0], before[0]) && same(after.at(-1), before.at(-1)));
    assert.ok(after.some((p) => p.y === y + 20), JSON.stringify(after));
    assert.equal(await ev(`${H}.stack.undoDepth`), depth + 1);
    await undoK(); assert.ok(same(await state(), st0));
  });
  await step('vertex drag moves the elbow keeping 90 degrees; junction drag moves the junction; undo restores each', async () => {
    let s = await state();
    const w = s.wires.find((x) => x.vertices.length >= 1), before = await wpts(w.id), v = w.vertices[0], st0 = s;
    await drag(await cl(v), await cl({x: v.x + 20, y: v.y - 20}));
    const after = await wpts(w.id);
    assert.ok(ortho(after) && same(after[0], before[0]) && same(after.at(-1), before.at(-1)));
    assert.ok(after.some((p) => p.x === v.x + 20 && p.y === v.y - 20), JSON.stringify(after));
    await undoK(); assert.ok(same(await state(), st0));
    const j = st0.junctions[0], depth = await ev(`${H}.stack.undoDepth`);
    await drag(await cl(j.position), await cl({x: j.position.x + 20, y: j.position.y}));
    s = await state(); assert.equal(s.junctions[0].position.x, j.position.x + 20);
    for (const x of s.wires) assert.ok(ortho(await wpts(x.id)));
    assert.equal(await ev(`${H}.stack.undoDepth`), depth + 1);
    await undoK(); assert.ok(same(await state(), st0));
    assert.ok(tJ);
  });
  await step('wire selection + Delete; wire context menu offers Delete wire / Delete segment', async () => {
    const st0 = await state(), id = wBase, pts = await wpts(id);
    const k = pts.findIndex((p, i) => i > 0 && p.y === pts[i - 1].y && p.x !== pts[i - 1].x);
    const m = await cl({x: (pts[k].x + pts[k - 1].x) / 2, y: pts[k].y});
    await click(m); assert.deepEqual(await ev(`${H}.view.getSelection()`), ['w:' + id]);
    await rightClick(m); await wait(() => ev("!!document.querySelector('.eev-menu')"), 'wire menu');
    assert.deepEqual(await ev("[...document.querySelectorAll('.eev-menu-item')].filter(b=>!b.closest('.eev-submenu')).map(b=>[b.dataset.action,!b.disabled])"), [['delete-wire', true], ['delete-segment', true], ['node-probe', true], ['selection-export', true]]);
    await ev("document.querySelector('.eev-menu-item[data-action=delete-segment]').click();true");
    const s1 = await state(); assert.ok(s1.wires.length >= st0.wires.length && !s1.wires.some((w) => w.id === id && same(w, st0.wires.find((q) => q.id === id))));
    await undoK(); assert.ok(same(await state(), st0));
    await click(m); await focusSvg(); await key('Delete', 'Delete', 46);
    assert.ok(!(await state()).wires.some((w) => w.id === id)); assert.equal((await state()).junctions.length, 1);
    await undoK(); assert.ok(same(await state(), st0));
  });
  await step('touch: tap-tap wiring works; long-press opens the menu only outside wiring', async () => {
    const touch = (type, p) => cdp('Input.dispatchTouchEvent', {type, touchPoints: type === 'touchEnd' ? [] : [{x: p.x, y: p.y, id: 1}]});
    const tap = async (p) => { await touch('touchStart', p); await touch('touchEnd', p); await sleep(40); };
    const st0 = await state();
    await ev(`${H}.view.setTool('wire');true`);
    const a = await portW('R1', 'a'), b = await portW('R2', 'a');
    await tap(await cl(a)); assert.equal(await ev(`${H}.view.isWiring()`), true);
    await sleep(400);
    await tap(await cl(b));
    assert.equal((await state()).wires.length, st0.wires.length + 1);
    await undoK(); await ev(`${H}.view.setTool('select');true`);
    const wp = await wpts(wBase), k = wp.findIndex((p, i) => i > 0 && p.y === wp[i - 1].y && p.x !== wp[i - 1].x);
    const m = await cl({x: (wp[k].x + wp[k - 1].x) / 2, y: wp[k].y});
    await touch('touchStart', m); await sleep(750); await touch('touchEnd', m);
    assert.equal(await ev("!!document.querySelector('.eev-menu')"), true, 'long-press menu in select mode');
    await key('Escape', 'Escape', 27);
    await ev(`${H}.view.setTool('wire');true`);
    await touch('touchStart', await cl({x: 330, y: 200})); await sleep(750); await touch('touchEnd', {x: 0, y: 0});
    assert.equal(await ev("!!document.querySelector('.eev-menu')"), false, 'no menu while wiring');
    await ev(`${H}.view.setTool('select');true`);
  });
  await step('maintainer scene: V1, four resistors and ground built with the click tools only', async () => {
    await resetDoc();
    await place('vsource', 80, 120); await place('ground', 80, 230);
    await place('resistor', 190, 50); await place('resistor', 190, 140); await place('resistor', 320, 100, 1); await place('resistor', 320, 200, 1);
    await wireTool();
    const comps = (await state()).components, idOf = (t, n = 0) => comps.filter((c) => c.type === t)[n].id;
    const V = idOf('vsource'), G = idOf('ground'), [R1, R2, R3, R4] = [0, 1, 2, 3].map((n) => idOf('resistor', n));
    const link = async (c1, p1, c2, p2) => { await click(await cl(await portW(c1, p1))); await click(await cl(await portW(c2, p2))); };
    await link(V, 'plus', R1, 'a'); await link(R1, 'b', R3, 'a'); await link(R3, 'b', R4, 'a');
    await link(R4, 'b', G, 'gnd'); await link(V, 'minus', G, 'gnd');
    // R2 branches off the first wire (T junction on its interior)
    const w1 = (await state()).wires[0], pts = await wpts(w1.id);
    const k = pts.findIndex((p, i) => i > 0 && p.y === pts[i - 1].y && Math.abs(p.x - pts[i - 1].x) >= 20);
    const jp = {x: Math.round((pts[k].x + pts[k - 1].x) / 20) * 10, y: pts[k].y};
    await click(await cl(await portW(R2, 'a'))); await click(await cl(jp));
    await link(R2, 'b', G, 'gnd');
    const s = await state();
    assert.equal(s.components.length, 6); assert.ok(s.junctions.length >= 1);
    for (const w of s.wires) assert.ok(ortho(await wpts(w.id)), w.id);
    const rects = await ev(`${H}.view.getScene().components.map(c=>c.bbox)`);
    for (const w of s.wires) { const p = await wpts(w.id); for (let i = 1; i < p.length; i++) for (const r of rects) {
      const x0 = Math.min(p[i].x, p[i - 1].x), x1 = Math.max(p[i].x, p[i - 1].x), y0 = Math.min(p[i].y, p[i - 1].y), y1 = Math.max(p[i].y, p[i - 1].y);
      assert.ok(!(x0 < r.x + r.w - 2 && x1 > r.x + 2 && y0 < r.y + r.h - 2 && y1 > r.y + 2), `${w.id} crosses a body`);
    } }
    await selectTool();
  });
  // ---- vertical flip, centre pivot, net labels, inspector name/visibility, lead-axis routing ----
  const resetFresh = () => ev(`(async()=>{const m=await import('/assets/js/editor/document.js');${H}.view.setTool('select');${H}.doc.replaceState(m.emptyState(${H}.doc.state.domain),{validate:false});${H}.stack.clearHistory();return true})()`).then(setSimOp);
  const mid = async (id) => { const ps = await ev(`${H}.doc.ports(${JSON.stringify(id)}).map(p=>p.position)`); return {x: ps.reduce((a, q) => a + q.x, 0) / ps.length, y: ps.reduce((a, q) => a + q.y, 0) / ps.length}; };
  const comp = (id) => ev(`(()=>{const c=${H}.doc.getComponent(${JSON.stringify(id)});return c&&{rotation:c.rotation,mirror:c.mirror,position:c.position,display:c.display,params:c.params}})()`);
  const depth = () => ev(`${H}.stack.undoDepth`);
  const setField = (sel, value) => ev(`(()=>{const i=document.querySelector(${JSON.stringify(sel)});i.value=${JSON.stringify(value)};i.dispatchEvent(new Event('input',{bubbles:true}));return true})()`);
  const setCheck = (sel, on) => ev(`(()=>{const i=document.querySelector(${JSON.stringify(sel)});i.checked=${on};i.dispatchEvent(new Event('change',{bubbles:true}));return true})()`);
  const submit = () => ev("document.querySelector('.eev-inspector button[data-action=apply]').click();true");
  const labelTexts = () => ev("[...document.querySelectorAll('.eev-label')].map(t=>t.textContent)");
  const addC = (o) => ev(`${H}.stack.addComponent(${JSON.stringify(o)})`);
  const PP = (componentId, portId) => ({componentId, portId});
  const conn = (a, b) => ev(`${H}.view.connect(${JSON.stringify(a)},${JSON.stringify(b)})`);
  await step('vertical flip: toolbar button and Shift+M, one undo entry each; pins stay on the grid and the centre stays put', async () => {
    await resetFresh();
    const V1 = await addC({type: 'vsource', position: {x: 100, y: 60}});
    await ev(`${H}.view.selectComponents([${JSON.stringify(V1)}]);true`);
    const m0 = await mid(V1), top0 = (await portW(V1, 'plus')).y, d0 = await depth();
    await ev("document.querySelector('#act-flip-v').click();true");
    assert.equal(await depth(), d0 + 1);
    const c1 = await comp(V1); assert.deepEqual([c1.rotation, c1.mirror], [180, true]);
    assert.ok((await portW(V1, 'plus')).y > top0, 'plus is now at the bottom');
    assert.deepEqual(await mid(V1), m0, 'flipped about the centre');
    for (const q of await ev(`${H}.doc.ports("V1").map(p=>p.position)`)) assert.ok(q.x % 10 === 0 && q.y % 10 === 0, 'pins on the grid');
    await focusSvg(); await key('M', 'KeyM', 77, SHIFT);
    assert.equal(await depth(), d0 + 2);
    const c2 = await comp(V1); assert.deepEqual([c2.rotation, c2.mirror], [0, false]);
    assert.deepEqual(await mid(V1), m0);
    await key('M', 'KeyM', 77, SHIFT); await key('z', 'KeyZ', 90, CTRL);
    assert.deepEqual([(await comp(V1)).rotation, (await comp(V1)).mirror], [0, false], 'undo is a single step');
    await key('m', 'KeyM', 77, 0, 'm'); assert.equal((await comp(V1)).mirror, true); assert.equal((await comp(V1)).rotation, 0, 'M is the horizontal mirror');
    await key('z', 'KeyZ', 90, CTRL);
    // context menu entry
    const v = await ev(`${H}.doc.getComponent('V1').position`);
    await click(await client(v.x + 20, v.y + 30), {button: 'right', buttons: 2});
    await wait(() => ev("!!document.querySelector('.eev-menu-item[data-action=flip-vertical]')"), 'menu item');
    assert.match(await ev("document.querySelector('.eev-menu-item[data-action=flip-vertical]').textContent"), /Flip vertically\s*Shift\+M/);
    await ev("document.querySelector('.eev-menu-item[data-action=flip-vertical]').click();true");
    assert.equal((await comp(V1)).rotation, 180);
    assert.match(await attr('#act-flip-v', 'title'), /Shift\+M/);
  });
  let R1, R2;
  await step('placement ghost rotates and flips about its centre; the centre stays under the cursor and placement uses it', async () => {
    await resetFresh();
    await click(await palBtn('resistor')); await focusSvg();
    const p = await client(255, 105), snapped = {x: 260, y: 110}; await mouse('mouseMoved', p, {buttons: 0});
    const check = async (label) => {
      const g = await ev(`${H}.view.getGhost()`);
      assert.deepEqual(g.pivot, snapped, label + ' ' + JSON.stringify(g));
      const box = await ev("(()=>{const r=document.querySelector('.eev-ghost').getBoundingClientRect();return {x:r.x+r.width/2,y:r.y+r.height/2}})()");
      const c = await client(snapped.x, snapped.y);
      assert.ok(Math.abs(box.x - c.x) < 6 && Math.abs(box.y - c.y) < 6, `${label}: ghost box centre ${JSON.stringify(box)} vs cursor ${JSON.stringify(c)}`);
    };
    await check('r0');
    for (const n of [90, 180, 270]) { await key('r', 'KeyR', 82, 0, 'r'); await check('r' + n); }
    await key('M', 'KeyM', 77, SHIFT); await check('flipV');
    assert.equal(await ev(`${H}.view.getGhost().mirror`), true);
    await key('m', 'KeyM', 77, 0, 'm'); await check('mirror');
    await key('r', 'KeyR', 82, 0, 'r'); await check('rot after flips');
    const g = await ev(`${H}.view.getGhost()`);
    await click(p);
    R1 = (await state()).components[0].id;
    assert.deepEqual(await mid(R1), snapped, 'placed component has its centre at the snapped cursor');
    const c = await comp(R1); assert.deepEqual([c.rotation, c.mirror], [g.rotation, g.mirror]);
    await key('Escape', 'Escape', 27);
  });
  await step('rotate the selection about its centre (button and R); one undo entry; centre unchanged; selection box follows', async () => {
    const m0 = await mid(R1), d0 = await depth();
    await ev(`${H}.view.selectComponents(['R1']);true`);
    await ev("document.querySelector('#act-rotate').click();true");
    assert.equal(await depth(), d0 + 1); assert.deepEqual(await mid(R1), m0);
    assert.equal(await ev(`${H}.view.getScene().components[0].bbox.w`), 20, 'rotated bbox is 20 wide (new symbol bbox)');
    await focusSvg(); await key('r', 'KeyR', 82, 0, 'r');
    assert.deepEqual(await mid(R1), m0); assert.equal(await depth(), d0 + 2);
    const sel = await ev("(()=>{const r=document.querySelector('.eev-sel-box');return {x:+r.getAttribute('x'),y:+r.getAttribute('y'),w:+r.getAttribute('width'),h:+r.getAttribute('height')}})()");
    assert.ok(Math.abs(sel.x + sel.w / 2 - m0.x) <= 1 && Math.abs(sel.y + sel.h / 2 - m0.y) <= 1, 'selection box centred on the pivot ' + JSON.stringify(sel));
    await key('z', 'KeyZ', 90, CTRL); await key('z', 'KeyZ', 90, CTRL); assert.deepEqual(await mid(R1), m0);
  });
  await step('net labels: palette entry, name prompt in the inspector, two islands joined by labels, netlist and OP', async () => {
    await resetFresh();
    assert.equal((await ev("document.querySelector('.ce-pal[data-type=netlabel] > span').textContent")).trim(), 'Net label');
    const add = addC, P = PP;
    const V = await add({type: 'vsource', position: {x: 60, y: 60}, params: {dc: 6}}); R1 = await add({type: 'resistor', position: {x: 140, y: 60}}); const G1 = await add({type: 'ground', position: {x: 50, y: 170}});
    R2 = await add({type: 'resistor', position: {x: 160, y: 220}}); const G2 = await add({type: 'ground', position: {x: 250, y: 280}});
    assert.ok(await conn(P(V, 'plus'), P(R1, 'a'))); assert.ok(await conn(P(V, 'minus'), P(G1, 'gnd'))); assert.ok(await conn(P(R2, 'b'), P(G2, 'gnd')));
    // place the first label through the UI: prompts for the name
    await click(await palBtn('netlabel')); await focusSvg();
    const at = await client(280, 70); await mouse('mouseMoved', at, {buttons: 0}); await click(at);
    await wait(() => ev("!!document.querySelector('.eev-inspector:not([hidden]) input[data-param=name]')"), 'label inspector');
    assert.equal(await ev("document.activeElement.matches('.eev-inspector input')"), false, 'sticky label placement does not steal focus');
    assert.equal(await ev(`${H}.view.getTool()`), 'insert', 'label insertion is sticky');
    assert.equal(await ev("document.querySelector('.eev-inspector input[data-param=name]').value"), 'N1', 'first label gets a free default name');
    await key('Escape', 'Escape', 27); assert.equal(await ev(`${H}.view.getTool()`), 'select');
    assert.equal(await ev("document.querySelector('.eev-inspector .eev-inspector-title').textContent.includes('LBL')"), false, 'internal id never shown');
    assert.ok(await ev("document.querySelectorAll('.eev-inspector [data-field=designator]').length") === 0, 'a label has no designator field');
    const lid = (await state()).components.find((c) => c.type === 'netlabel').id;
    assert.match(await ev("document.querySelector('#netlist-diag').textContent"), /without a wire/i, 'floating label diagnostic');
    await setField('.eev-inspector input[data-param=name]', 'a b'); await submit();
    assert.match(await ev("document.querySelector('.eev-inspector .eev-field-error').textContent"), /Invalid label name/);
    assert.equal((await comp(lid)).params.name, 'N1');
    await setField('.eev-inspector input[data-param=name]', 'OUT'); const d0 = await depth(); await submit();
    assert.equal((await comp(lid)).params.name, 'OUT'); assert.equal(await depth(), d0 + 1);
    { const lt = await labelTexts(); assert.ok(lt.includes(`${R1} 1 kΩ`) && !lt.some((x) => /LBL/.test(x)), 'no text for the net label id: ' + lt.join('|')); }
    assert.ok(await ev("[...document.querySelectorAll('.eev-comp[data-type=netlabel] text')].some(t=>t.textContent==='OUT')"), 'flag draws its name');
    assert.ok(await conn(P(R1, 'b'), P(lid, 'p')));
    // the second label (rotated 180: flag points away from R2) via the model, same name different case
    const l2 = await add({type: 'netlabel', position: {x: 120, y: 230}, rotation: 180, params: {name: 'out'}});
    assert.ok(await conn(P(l2, 'p'), P(R2, 'a')));
    const n = await netlist();
    assert.match(n, new RegExp(`^${R1} \\S+ OUT 1k$`, 'm'), n); assert.match(n, new RegExp(`^${R2} OUT 0 1k$`, 'm'), n);
    assert.equal(await ev("document.querySelectorAll('#netlist-diag li').length"), 0, 'no diagnostics when labels agree');
    await ev("document.querySelector('#run-op').click();true"); await wait(() => ev("document.querySelector('#op-result').dataset.result!==undefined||!!document.querySelector('#op-result .ce-err')"), 'op result');
    const res = JSON.parse(await ev("document.querySelector('#op-result').dataset.result"));
    assert.ok(Object.values(res).some((v) => Math.abs(v - 3) < 1e-6), JSON.stringify(res));
    // conflicting label on the same net -> translated diagnostic; gnd -> hint
    const d1 = await depth(); const l3 = await add({type: 'netlabel', position: {x: 300, y: 250}, params: {name: 'FOO'}}); assert.ok(l3);
    assert.ok(await conn(P(l3, 'p'), P(R2, 'a')));
    const diag = await ev("document.querySelector('#netlist-diag').textContent");
    assert.match(diag, /Different labels on the same net/); assert.match(diag, /OUT/); assert.match(diag, /FOO/);
    assert.equal(await ev("document.querySelectorAll('#netlist-diag li[data-code=label-conflict]').length"), 1);
    await ev(`${H}.stack.setParam(${JSON.stringify(l3)},'name','gnd');true`);
    assert.match(await ev("document.querySelector('#netlist-diag').textContent"), /ordinary node, not ground/);
    while ((await depth()) > d1) await ev(`${H}.stack.undo();true`);
    assert.equal(await ev("document.querySelectorAll('#netlist-diag li').length"), 0);
  });
  await step('inspector Name: rename R1 -> R10 (wires follow, one undo); refused: R10 -> C1 (designator), R10 -> R2 (duplicate), with translated messages', async () => {
    await ev(`${H}.view.selectComponents([${JSON.stringify(R1)}]);${H}.view.editParams(${JSON.stringify(R1)});true`);
    assert.equal(await ev("document.querySelector('.eev-inspector [data-field=designator]').value"), 'R1');
    assert.equal(await ev("document.querySelector('.eev-inspector .eev-field input').dataset.field"), 'designator', 'Name is the first field');
    const wires0 = (await state()).wires.length, d0 = await depth();
    await setField('.eev-inspector [data-field=designator]', 'R10'); await submit();
    assert.equal(await comp('R1'), null); assert.ok(await comp('R10')); assert.equal(await depth(), d0 + 1); assert.equal((await state()).wires.length, wires0);
    assert.deepEqual(await ev(`${H}.view.getSelection()`), ['c:R10']); assert.equal(await ev(`${H}.view.inspector.componentId`), 'R10');
    assert.match(await netlist(), /^R10 \S+ OUT 1k$/m);
    await setField('.eev-inspector [data-field=designator]', 'C1'); await submit();
    assert.ok(await comp('R10')); assert.equal(await comp('C1'), null); assert.equal(await depth(), d0 + 1);
    const msg = await ev("document.querySelector('.eev-inspector [data-field=designator]').closest('.eev-field').querySelector('.eev-field-error').textContent");
    assert.match(msg, /not a valid name for Resistor.*SPICE letter/i, msg);
    assert.equal(await ev("document.querySelector('.eev-inspector [data-field=designator]').getAttribute('aria-invalid')"), 'true');
    assert.deepEqual(await ev(`${H}.view.getSelection()`), ['c:R10'], 'selection kept after a refusal');
    await setField('.eev-inspector [data-field=designator]', 'r2'); await submit();
    assert.match(await ev("document.querySelector('.eev-inspector [data-field=designator]').closest('.eev-field').querySelector('.eev-field-error').textContent"), /already exists/);
    assert.ok(await comp('R10')); assert.equal(await depth(), d0 + 1);
    // name + value + visibility in ONE undo entry
    await setField('.eev-inspector [data-field=designator]', 'R7'); await setField('.eev-inspector input[data-param=value]', '2.2k'); await setCheck('.eev-inspector [data-field=show-value]', false);
    await submit();
    assert.equal(await depth(), d0 + 3, 'the show-value box applied at once (one step); name + value on Apply (one step)'); const c = await comp('R7'); assert.equal(c.params.value, 2200); assert.deepEqual(c.display, {name: true, value: false});
    await focusSvg(); await key('z', 'KeyZ', 90, CTRL);   // name + value (Apply) ...
    assert.equal(await comp('R7'), null); await key('z', 'KeyZ', 90, CTRL);   // ... then the show-value box
    const c0 = await comp('R10'); assert.equal(c0.params.value, 1000); assert.equal(c0.display, undefined); assert.equal(await comp('R7'), null);
    assert.equal(await ev(`${H}.view.inspector.componentId`), null, 'inspector closes when its component vanishes');
  });
  await step('Show name / Show value checkboxes hide the schematic text; undo restores it', async () => {
    await ev(`${H}.view.selectComponents(['R2']);${H}.view.editParams('R2');true`);
    assert.ok((await labelTexts()).includes('R2 1 kΩ'));
    assert.equal(await ev("document.querySelector('.eev-inspector [data-field=show-name]').checked&&document.querySelector('.eev-inspector [data-field=show-value]').checked"), true);
    const d0 = await depth();
    await setCheck('.eev-inspector [data-field=show-value]', false); await submit();
    assert.equal(await depth(), d0 + 1); assert.ok((await labelTexts()).includes('R2') && !(await labelTexts()).includes('R2 1 kΩ'));
    await setCheck('.eev-inspector [data-field=show-name]', false); await submit();
    assert.ok(!(await labelTexts()).some((t) => t.startsWith('R2')), 'no text at all');
    assert.equal(await ev(`${H}.doc.getComponent('R2').display.name`), false);
    await focusSvg(); await ev(`${H}.stack.undo();${H}.stack.undo();true`);
    assert.ok((await labelTexts()).includes('R2 1 kΩ')); assert.equal(await ev(`${H}.doc.getComponent('R2').display===undefined`), true);
    // scene for the screenshot: one value hidden, a vertical diode flipped top-bottom
    await ev(`${H}.stack.setDisplay('R2',{value:false});true`);
    await ev(`${H}.stack.addComponent({type:'diode',position:{x:260,y:250},rotation:90});true`);
    const dd = (await state()).components.find((c) => c.type === 'diode').id;
    await ev(`${H}.stack.flipVertical([${JSON.stringify(dd)}]);true`);
    assert.deepEqual([(await comp(dd)).rotation, (await comp(dd)).mirror], [90, true], 'vertical diode flipped');
    await ev(`(()=>{const w=${H}.doc.state.wires.find(w=>w.from.componentId==='R2'&&w.from.portId==='b'||w.to.componentId==='R2'&&w.to.portId==='b');${H}.stack.removeWire(w.id);return true})()`);
    assert.ok(await conn(PP(dd, 'cathode'), PP('R2', 'b'))); assert.ok(await conn(PP(dd, 'anode'), PP('GND2', 'gnd')));
    await ev("document.querySelector('#run-op').click();true"); await wait(() => ev("document.querySelector('#op-result').dataset.result!==undefined||!!document.querySelector('#op-result .ce-err')"), 'op result');
    assert.ok(await ev("document.querySelector('#op-result').dataset.result"), 'OP solves the two-island circuit: ' + await ev("document.querySelector('#op-result').textContent"));
    await ev(`${H}.stack.moveComponents(['GND2'],0,40);${H}.view.setSelection([]);${H}.view.fit();true`);
    if (arg('screenshot-labels')) { await mouse('mouseMoved', {x: 5, y: 5}, {buttons: 0}); await sleep(120); const r = await cdp('Page.captureScreenshot', {format: 'png'}); await writeFile(arg('screenshot-labels'), Buffer.from(r.data, 'base64')); }
  });
  await step('auto-route is free of lead-axis constraints: orthogonal, short, no forced stub (wire tool, connect() and the hover preview)', async () => {
    await resetFresh();
    await ev(`${H}.stack.addComponent({type:'vsource',position:{x:100,y:100}});${H}.stack.addComponent({type:'resistor',position:{x:200,y:60}});${H}.stack.addComponent({type:'resistor',position:{x:200,y:180},rotation:90});true`);
    await wireTool();
    await click(await cl(await portW('V1', 'plus'))); await click(await cl(await portW('R1', 'a')));
    let w = (await state()).wires; assert.equal(w.length, 1);
    let pts = await wpts(w[0].id); assert.ok(ortho(pts)); assert.ok(pts.length - 2 <= 2, 'at most two bends ' + JSON.stringify(pts));
    await selectTool();
    assert.ok(await ev(`${H}.view.connect({componentId:'V1',portId:'minus'},{componentId:'R2',portId:'b'})`));
    w = (await state()).wires; pts = await wpts(w[1].id); assert.ok(ortho(pts)); assert.ok(pts.length - 2 <= 2, 'connect(): ' + JSON.stringify(pts));
    await wireTool();
    await click(await cl(await portW('R1', 'b')));
    await mouse('mouseMoved', await cl(await portW('R2', 'a')), {buttons: 0});
    const pv = await ev("document.querySelector('.eev-wire-preview').getAttribute('points')");
    const pp = pv.split(' ').map((q) => { const [x, y] = q.split(',').map(Number); return {x, y}; });
    assert.ok(ortho(pp), 'preview is orthogonal ' + pv);
    await key('Escape', 'Escape', 27); await selectTool();
  });
  await step('auto-route to an offset ground has at most one bend ', async () => {
    await resetFresh();
    await ev(`${H}.stack.addComponent({type:'vsource',position:{x:100,y:100}});${H}.stack.addComponent({type:'ground',position:{x:60,y:220}});${H}.stack.addComponent({type:'diode',position:{x:200,y:100},rotation:90});${H}.stack.addComponent({type:'ground',position:{x:240,y:230}});true`);
    assert.ok(await ev(`${H}.view.connect({componentId:'V1',portId:'minus'},{componentId:'GND1',portId:'gnd'})`));
    assert.ok(await ev(`${H}.view.connect({componentId:'D1',portId:'cathode'},{componentId:'GND2',portId:'gnd'})`));
    for (const w of (await state()).wires) {
      const pts = await wpts(w.id), bends = pts.length - 2;
      assert.ok(ortho(pts) && bends <= 1, `${w.id}: ${bends} bends ${JSON.stringify(pts)}`);
    }
  });
  await step('a component dropped with a pin on a wire joins it (wire split, junction, one undo entry); undo restores', async () => {
    await resetFresh();
    const R1 = await addC({type: 'resistor', position: {x: 100, y: 100}}), R2 = await addC({type: 'resistor', position: {x: 300, y: 100}});
    assert.ok(await ev(`${H}.view.connect({componentId:'${R1}',portId:'b'},{componentId:'${R2}',portId:'a'})`));
    const wb = await state(); assert.equal(wb.wires.length, 1);
    const e = (await state()).wires[0]; void e;
    const pts = await wpts(wb.wires[0].id); const y = pts[0].y;
    const depth = await ev(`${H}.stack.undoDepth`);
    await click(await palBtn('resistor')); await focusSvg();
    await ev(`${H}.view.getGhost()`);
    await ev(`${H}.view.rotate();true`);                    // vertical: only one pin can sit on the horizontal wire
    const at = await client(200, y + 30); await mouse('mouseMoved', at, {buttons: 0}); await click(at);   // vertical resistor, pivot 30 below the wire: its top pin lands on it
    const s = await state();
    assert.equal(s.components.length, 3);
    assert.equal(s.junctions.length, 1, 'a junction was created at the pin');
    assert.equal(s.wires.length, 2, 'the wire was split; no wire was added');
    assert.equal(await ev(`${H}.stack.undoDepth`), depth + 1, 'insertion + join are one undo entry');
    await key('z', 'KeyZ', 90, CTRL);
    const u = await state(); assert.equal(u.components.length, 2); assert.equal(u.wires.length, 1); assert.equal(u.junctions.length, 0);
  });
  await step('text tool (T): a tap writes a note in place, Enter turns it into a component, a double-click edits it, Esc cancels, empty text removes it, the eraser erases it, cards are untouched', async () => {
    await resetFresh();
    const R1 = await addC({type: 'resistor', position: {x: 100, y: 100}});
    const cards = async () => (await netlist()).split('\n').filter((l) => !l.startsWith('*') && !l.startsWith('.') && l.trim() && !/^EEVL/.test(l)).join('\n');
    const dbl = async (p) => { await click(p); await ev(`${H}.view.svg.dispatchEvent(new MouseEvent('dblclick',{bubbles:true,clientX:${p.x},clientY:${p.y}}));true`); };   // CDP does not synthesise dblclick
    const notes = async () => (await state()).components.filter((c) => c.type === 'note');
    const before = await cards();
    await focusSvg(); await key('t', 'KeyT', 84, 0, 't');
    assert.equal(await ev(`${H}.view.getTool()`), 'text'); assert.equal(await attr('#tool-text', 'aria-pressed'), 'true');
    await click(await client(200, 180));
    await wait(() => ev("!!document.querySelector('.eev-note-editor')"), 'inline editor');
    assert.equal(await ev("document.activeElement.classList.contains('eev-note-editor')"), true, 'editor focused');
    await cdp('Input.insertText', {text: 'Vout = 2,5 V'});
    await key('Enter', 'Enter', 13, 0, '\r');
    await wait(async () => (await notes()).length === 1, 'note created');
    let note = (await notes())[0];
    assert.deepEqual([note.params.text, note.position], ['Vout = 2,5 V', {x: 200, y: 180}]);
    assert.equal(await ev("!!document.querySelector('.eev-note-editor')"), false, 'editor closed');
    assert.equal(await ev(`${H}.view.getTool()`), 'select', 'text tool is one-shot');
    assert.deepEqual(await ev(`${H}.view.getSelection()`), ['c:' + note.id], 'new note selected');
    assert.equal(await ev("[...document.querySelectorAll('.eev-comp[data-type=note] .eev-note-content')].some(t=>t.textContent.includes('Vout = 2,5 V'))"), true, 'drawn');
    assert.equal(await cards(), before, 'the note adds no card');
    assert.match(await netlist(), new RegExp('^\\* @note ' + note.id + ' 200 180 r0 16 \\S+$', 'm'));
    assert.equal(await ev("document.querySelector('#palette [data-type=note]')"), null, 'not in the palette');
    // double-click edits in place; the whole text is selected, so typing replaces it
    const at = await client(206, 190);
    await dbl(at);
    await wait(() => ev("!!document.querySelector('.eev-note-editor')"), 'editor on double-click');
    assert.equal(await ev("document.querySelector('.eev-note-editor').value"), 'Vout = 2,5 V');
    await cdp('Input.insertText', {text: 'Filtro RC'}); await key('Enter', 'Enter', 13, 0, '\r');
    assert.equal((await notes())[0].params.text, 'Filtro RC');
    await key('z', 'KeyZ', 90, CTRL); assert.equal((await notes())[0].params.text, 'Vout = 2,5 V', 'one undo entry');
    // moves like a component
    await focusSvg(); await sleep(150);
    await drag(at, await client(246, 220));
    note = (await notes())[0];
    assert.deepEqual(note.position, {x: 240, y: 210});
    // Escape cancels a new note; Shift+Enter makes a second line
    await focusSvg(); await key('t', 'KeyT', 84, 0, 't');
    await click(await client(120, 240));
    await wait(() => ev("!!document.querySelector('.eev-note-editor')"), 'editor 2');
    await cdp('Input.insertText', {text: 'x'}); await key('Escape', 'Escape', 27);
    assert.equal((await notes()).length, 1, 'Esc cancelled');
    await focusSvg(); await key('t', 'KeyT', 84, 0, 't'); await click(await client(120, 240));
    await wait(() => ev("!!document.querySelector('.eev-note-editor')"), 'editor 3');
    await cdp('Input.insertText', {text: 'linha 1'}); await cdp('Input.insertText', {text: '\nlinha 2'});   // (Shift+Enter = a new line in the editor)
    await key('Enter', 'Enter', 13, 0, '\r');
    const two = (await notes()).find((c) => c.id !== note.id);
    assert.equal(two.params.text, 'linha 1\nlinha 2');
    assert.equal(await cards(), before);
    // emptying the text removes the note; the eraser erases the other one
    await dbl(await client(126, 250));
    await wait(() => ev("!!document.querySelector('.eev-note-editor')"), 'editor 4');
    await ev("(()=>{const e=document.querySelector('.eev-note-editor');e.value='';e.dispatchEvent(new Event('input'));return true})()"); await key('Enter', 'Enter', 13, 0, '\r');
    assert.equal((await notes()).length, 1, 'empty text removed the note');
    await focusSvg(); await key('e', 'KeyE', 69, 0, 'e'); const at3 = await client(246, 220); await mouse('mouseMoved', at3, {buttons: 0}); await click(at3);
    assert.equal((await notes()).length, 0, 'eraser erased the note');
    void R1;
    await key('v', 'KeyV', 86, 0, 'v');
  });
  await step('eraser tool (E): tap a wire or a component to erase it, the tool stays active, undo restores, Escape/V returns to Select', async () => {
    await resetFresh();
    const R1 = await addC({type: 'resistor', position: {x: 100, y: 100}}), R2 = await addC({type: 'resistor', position: {x: 300, y: 100}});
    assert.ok(await ev(`${H}.view.connect({componentId:'${R1}',portId:'b'},{componentId:'${R2}',portId:'a'})`));
    await focusSvg(); await key('e', 'KeyE', 69, 0, 'e');
    assert.equal(await ev(`${H}.view.getTool()`), 'erase'); assert.equal(await attr('#tool-erase', 'aria-pressed'), 'true');
    const w = (await state()).wires[0], pts = await wpts(w.id);
    const mid = await client((pts[0].x + pts.at(-1).x) / 2, pts[0].y);
    await mouse('mouseMoved', mid, {buttons: 0}); await click(mid);
    assert.equal((await state()).wires.length, 0, 'wire erased');
    const bb = await ev(`(()=>{const c=${H}.view.getScene().components.find(c=>c.id==='${R2}');return {x:c.bbox.x+c.bbox.w/2,y:c.bbox.y+c.bbox.h/2}})()`);
    const at = await client(bb.x, bb.y); await mouse('mouseMoved', at, {buttons: 0}); await click(at);
    assert.deepEqual((await state()).components.map((c) => c.id), [R1], 'component erased');
    assert.equal(await ev(`${H}.view.getTool()`), 'erase');
    await key('z', 'KeyZ', 90, CTRL); await key('z', 'KeyZ', 90, CTRL);
    const u = await state(); assert.equal(u.components.length, 2); assert.equal(u.wires.length, 1);
    await key('v', 'KeyV', 86, 0, 'v'); assert.equal(await ev(`${H}.view.getTool()`), 'select');
  });
  await step('sticky net label placement: two labels with the same name join the nets; focus stays on the canvas', async () => {
    await resetFresh();
    const R = await addC({type: 'resistor', position: {x: 100, y: 100}}), R2b = await addC({type: 'resistor', position: {x: 100, y: 200}});
    await click(await palBtn('netlabel')); await focusSvg();
    const a = await client(220, 110); await mouse('mouseMoved', a, {buttons: 0}); await click(a);
    const b = await client(220, 210); await mouse('mouseMoved', b, {buttons: 0}); await click(b);
    assert.equal(await ev(`${H}.view.getTool()`), 'insert');
    const labels = (await state()).components.filter((c) => c.type === 'netlabel');
    assert.equal(labels.length, 2); assert.equal(labels[0].params.name, labels[1].params.name, 'second label repeats the name');
    assert.equal(await ev("document.activeElement.matches('.eev-inspector input')"), false);
    await key('Escape', 'Escape', 27);
    assert.ok(await conn(PP(R, 'b'), PP(labels[0].id, 'p'))); assert.ok(await conn(PP(R2b, 'a'), PP(labels[1].id, 'p')));
    const n = await netlist();
    assert.match(n, new RegExp(`^${R} \\S+ ${labels[0].params.name.toLowerCase()} 1k$`, 'im'), n);
    assert.equal(await ev(`${H}.doc.nets().filter(n=>n.ports.some(p=>p.componentId==='${R}'&&p.portId==='b')&&n.ports.some(p=>p.componentId==='${R2b}'&&p.portId==='a')).length`), 1, 'the two resistor pins share one net');
  });
  await step('choices apply at once (icons, lists, checkboxes, steppers): one undo step each, validating only that field; typed fields wait for Apply and survive the rebuild', async () => {
    await resetFresh();
    const R = await addC({type: 'resistor', position: {x: 100, y: 100}});
    await ev(`${H}.view.selectComponents(['${R}']);${H}.view.editParams('${R}');true`);
    const d0 = await depth(), active = () => ev("document.activeElement?.dataset?.field ?? document.activeElement?.dataset?.param ?? null");
    await setField('.eev-inspector input[data-param=value]', '3k');   // typed, not applied
    await ev("document.querySelector('.eev-inspector .eev-kind-opt[data-choice=\"rectangle\"]').focus();document.querySelector('.eev-inspector .eev-kind-opt[data-choice=\"rectangle\"]').click();true");
    assert.equal((await comp(R)).params.symbolStyle, 'rectangle', 'the symbol icon applies at once'); assert.equal(await depth(), d0 + 1);
    assert.equal((await comp(R)).params.value, 1000, 'the typed value is not applied by a choice');
    assert.equal(await ev("document.querySelector('.eev-inspector input[data-param=value]').value"), '3k', 'the typed text survives the rebuild');
    assert.equal(await active(), 'icon:symbolStyle:rectangle', 'focus stays on the chosen icon');
    // list: the label position
    await ev("(()=>{const s=document.querySelector('.eev-inspector [data-field=label-pos]');s.value=s.options[1].value;s.dispatchEvent(new Event('change',{bubbles:true}));return true;})()");
    assert.notEqual((await comp(R)).display?.pos ?? 'auto', 'auto', 'the label position applies at once'); assert.equal(await depth(), d0 + 2);
    assert.equal(await ev("document.querySelector('.eev-inspector input[data-param=value]').value"), '3k');
    // arrows on the icon row choose (and keep the focus on the new icon)
    await ev("document.querySelector('.eev-inspector .eev-kind-opt[data-choice=\"rectangle\"]').focus();true");
    await key('ArrowLeft', 'ArrowLeft', 37);
    assert.equal((await comp(R)).params.symbolStyle, 'zigzag'); assert.equal(await depth(), d0 + 3); assert.equal(await active(), 'icon:symbolStyle:zigzag');
    // Apply still applies what was typed, in one step
    await submit();
    assert.equal((await comp(R)).params.value, 3000); assert.equal(await depth(), d0 + 4);
    // integer: − / + apply at once (one step per click); typing waits
    const S = await addC({type: 'math_sum', position: {x: 300, y: 100}});
    await ev(`${H}.view.selectComponents(['${S}']);${H}.view.editParams('${S}');true`);
    const d1 = await depth(), n = async () => (await comp(S)).params.inputs;
    const n0 = await n();
    const plus = "document.querySelector('.eev-inspector [data-field=\"step-up:inputs\"]')";
    await ev(`${plus}.focus();${plus}.click();true`);   // a Sum needs one sign per input: the step is refused with the reason, the stepped value stays in the field for Apply
    assert.equal(await n(), n0, 'a refused step is not applied'); assert.equal(await depth(), d1);
    assert.equal(await ev("document.querySelector('.eev-inspector input[data-param=inputs]').value"), String(n0 + 1), 'the stepped value waits in the field');
    assert.match(await ev("document.querySelector('.eev-inspector [data-param=signs]').closest('.eev-field').querySelector('.eev-field-error').textContent"), /sign/i);
    await setField('.eev-inspector input[data-param=signs]', '+++'); await submit();
    assert.equal(await n(), n0 + 1); assert.equal(await depth(), d1 + 1, 'signs and inputs together on Apply');
    // a step that is accepted applies at once: a Product (no signs) with one more input
    const P = await addC({type: 'math_product', position: {x: 300, y: 200}});
    await ev(`${H}.view.selectComponents(['${P}']);${H}.view.editParams('${P}');true`);
    const d2 = await depth(), m0 = (await comp(P)).params.inputs;
    const plusP = "document.querySelector('.eev-inspector [data-field=\"step-up:inputs\"]')";
    await ev(`${plusP}.focus();${plusP}.click();true`);
    assert.equal((await comp(P)).params.inputs, m0 + 1, '+ applies at once'); assert.equal(await depth(), d2 + 1); assert.equal(await active(), 'step-up:inputs', 'focus stays on the + button');
    await setField('.eev-inspector input[data-param=inputs]', String(m0 + 3));
    assert.equal((await comp(P)).params.inputs, m0 + 1, 'typing in the integer field waits for Apply'); await submit();
    assert.equal((await comp(P)).params.inputs, m0 + 3);
    await ev(`${H}.view.undo();${H}.view.undo();true`);   // one step at a time
    assert.equal((await comp(P)).params.inputs, m0);
  });
  await step('a style that needs a signal name (voltmeter name, ammeter arrow) is chosen with the name still empty; only OK asks for the name', async () => {
    await resetFresh();
    const VM = await addC({type: 'voltmeter', position: {x: 100, y: 100}}), AM = await addC({type: 'ammeter', position: {x: 200, y: 100}}), VM2 = await addC({type: 'voltmeter', position: {x: 300, y: 100}});
    const okBtn = () => ev("document.querySelector('.eev-inspector button.eev-primary[type=submit]').click();true");
    for (const [id, style] of [[VM, 'name'], [VM2, 'signs'], [AM, 'arrow']]) {
      await ev(`${H}.view.selectComponents(['${id}']);${H}.view.editParams('${id}');true`);
      const d0 = await depth();
      await ev(`document.querySelector('.eev-inspector .eev-kind-opt[data-choice="${style}"]').click();true`);
      assert.equal((await comp(id)).params.symbolStyle, style, `${style}: the icon is applied although the name is empty`); assert.equal(await depth(), d0 + 1);
      assert.equal((await comp(id)).params.name, '');
      await okBtn();
      assert.ok(await ev("!!document.querySelector('.eev-inspector [data-param=name]')?.offsetParent"), `${style}: OK keeps the window open asking for the name`);
      assert.equal(await ev("document.querySelector('.eev-inspector [data-param=name]').getAttribute('aria-invalid')"), 'true');
      await setField('.eev-inspector input[data-param=name]', 'sig' + style[0]);
      await okBtn();
      assert.equal((await comp(id)).params.name, 'sig' + style[0], `${style}: with the name, OK applies`);
    }
  });
  await step('undo while focus is inside the inspector refreshes its checkbox and value, keeping the focused field', async () => {
    await resetFresh();
    const R = await addC({type: 'resistor', position: {x: 100, y: 100}});
    await ev(`${H}.view.selectComponents(['${R}']);${H}.view.editParams('${R}');true`);
    await setField('.eev-inspector input[data-param=value]', '2k'); await setCheck('.eev-inspector [data-field=show-value]', false); await submit();
    assert.equal((await comp(R)).params.value, 2000);
    await ev("document.querySelector('.eev-inspector [data-field=show-value]').focus();true");
    await ev(`${H}.view.undo();true`);   // the value (Apply)
    await ev(`${H}.view.undo();true`);   // the show-value box applied at once
    assert.equal(await ev("document.querySelector('.eev-inspector [data-field=show-value]').checked"), true, 'checkbox follows the undo');
    assert.equal(await ev("document.querySelector('.eev-inspector input[data-param=value]').value"), '1k', 'value follows the undo');
    assert.equal(await ev("document.activeElement?.dataset?.field"), 'show-value', 'focus restored to the same field');
    await ev("document.querySelector('.eev-inspector input[data-param=value]').focus();true");
    await setField('.eev-inspector input[data-param=value]', '3k');
    await ev(`${H}.stack.setDisplay('${R}',{name:false});true`);
    assert.equal(await ev("document.querySelector('.eev-inspector [data-field=show-name]').checked"), false, 'other field refreshed');
    assert.equal(await ev("document.querySelector('.eev-inspector input[data-param=value]').value"), '3k', 'unapplied edit in an unchanged field is kept');
    assert.equal(await ev("document.activeElement?.dataset?.param"), 'value');
  });
  await step('select tool: clicking a pin starts click-click wiring; press-drag from a pin traces; free wire end starts a wire; Esc cancels', async () => {
    await resetFresh();
    await ev(`${H}.stack.addComponent({type:'resistor',position:{x:100,y:100}});${H}.stack.addComponent({type:'resistor',position:{x:240,y:100}});${H}.stack.addComponent({type:'resistor',position:{x:240,y:220}});true`);
    await selectTool();
    await click(await cl(await portW('R1', 'b')));
    assert.equal(await ev(`${H}.view.isWiring()`), true, 'click on a pin starts wiring in the select tool');
    await mouse('mouseMoved', await cl(await portW('R2', 'a')), {buttons: 0});
    assert.ok(await ev("!!document.querySelector('.eev-wire-preview')"), 'rubber band');
    await click(await cl(await portW('R2', 'a')));
    assert.equal(await ev(`${H}.view.isWiring()`), false); assert.equal((await state()).wires.length, 1);
    assert.equal(await ev(`${H}.view.getTool()`), 'select');
    await click(await cl(await portW('R1', 'a'))); await key('Escape', 'Escape', 27);
    assert.equal(await ev(`${H}.view.isWiring()`), false); assert.equal((await state()).wires.length, 1);
    await drag(await cl(await portW('R2', 'b')), await cl(await portW('R3', 'a')));
    assert.equal((await state()).wires.length, 2, 'press-drag from a pin makes a wire');
    // free wire end: wire from R3.b to a free point, then press that end
    const e0 = await portW('R3', 'b');
    await ev(`${H}.stack.addWire({from:{componentId:'R3',portId:'b'},to:{point:{x:${e0.x + 40},y:${e0.y}}},vertices:[]});true`);
    await click(await client(e0.x + 40, e0.y));
    assert.equal(await ev(`${H}.view.isWiring()`), true, 'free wire end starts a wire');
    await key('Escape', 'Escape', 27);
    // body drag still moves
    const p0 = (await comp('R1')).position;
    await drag(await client(p0.x + 30, p0.y + 10), await client(p0.x + 30, p0.y + 50));
    assert.notDeepEqual((await comp('R1')).position, p0, 'grabbing the body still moves the component');
  });
  await step('freehand trace from a pin follows the drawn direction (no forced stub) and ends on the target pin', async () => {
    await resetFresh();
    await ev(`${H}.stack.addComponent({type:'vsource',position:{x:100,y:100}});${H}.stack.addComponent({type:'ground',position:{x:60,y:240}});true`);
    await selectTool();
    const a = await portW('V1', 'minus'), b = await portW('GND1', 'gnd');
    const pa = await cl(a), pb = await cl(b);
    await mouse('mouseMoved', pa, {buttons: 0}); await mouse('mousePressed', pa);
    const via = [{x: pa.x - 25, y: pa.y + 4}, {x: pa.x - 40, y: pa.y + 40}, {x: pb.x - 5, y: pb.y - 25}, pb];
    for (const q of via) await mouse('mouseMoved', q, {buttons: 1});
    await mouse('mouseReleased', pb);
    const w = (await state()).wires; assert.equal(w.length, 1, 'trace made a wire');
    const pts = await wpts(w[0].id); assert.ok(ortho(pts));
    assert.deepEqual(pts[0], a); assert.deepEqual(pts.at(-1), b);
  });
  await step('net label pin lead; a label pin on R1.b joins one node without a wire and hides both pin circles', async () => {
    await resetFresh();
    const R = await addC({type: 'resistor', position: {x: 100, y: 100}});
    const rb = await portW(R, 'b');
    const L = await addC({type: 'netlabel', position: {x: rb.x, y: rb.y}, params: {name: 'OUT'}});
    assert.deepEqual(await portW(L, 'p'), rb);
    const lp = await ev(`${H}.view.svg.querySelector('.eev-comp[data-type=netlabel] path')?.getAttribute('d')`);
    assert.match(lp, /^M0 0H10$/, 'lead line from the pin to the flag: ' + lp);
    assert.match(await netlist(), new RegExp(`^${R} \\S+ OUT 1k$`, 'm'));
    assert.equal(await ev("document.querySelector('#netlist-diag')?.textContent.includes('without a wire')"), false);
    await ev(`${H}.view.setSelection([]);true`);
    const pins = await ev(`[...${H}.view.svg.querySelectorAll('.eev-port')].map(e=>e.dataset.port)`);
    assert.ok(!pins.includes(`${R}.b`) && !pins.includes(`${L}.p`), 'connected pins are not drawn ' + JSON.stringify(pins));
    assert.ok(pins.includes(`${R}.a`), 'unconnected pins still are');
  });
  // ---- editable netlist panel (two-way sync) ----
  const NL = `${H}.netlist`;
  const nlText = () => ev(`${NL}.getText()`);
  const nlFull = () => ev(`${NL}.getFullText()`);
  const nlLine = async (re) => { const i = (await nlText()).split('\n').findIndex((l) => re.test(l)); assert.ok(i >= 0, `line ${re} in\n` + await nlText()); return i + 1; };
  const nlSelect = (line, c1, c2) => ev(`${NL}.editor.select(${line},${c1},${c2 ?? c1});true`);
  /** Replace the first occurrence of `from` on the line matching `re` by typing (real input events into CodeMirror). */
  const nlReplace = async (re, from, to) => {
    const line = await nlLine(re), text = (await nlText()).split('\n')[line - 1], c = text.indexOf(from) + 1;
    assert.ok(c > 0, `"${from}" not in "${text}"`);
    await nlSelect(line, c, c + from.length);
    await cdp('Input.insertText', {text: to});
    return line;
  };
  const status = () => ev("document.querySelector('#netlist-status').dataset.state");
  const statusText = () => ev("document.querySelector('#netlist-status').textContent");
  const compCount = () => ev(`${H}.doc.state.components.length`);
  let RA = 'R1', RB = 'R2';   // ids of the example's resistors (counters keep growing across the earlier steps)
  const rx = (id) => new RegExp('^' + id + ' ');
  const resetExample = async () => {
    await ev(`${H}.view.svg.focus();${H}.loadExample();true`);
    [RA, RB] = (await state()).components.filter((c) => c.type === 'resistor').map((c) => c.id);
    await wait(async () => (await status()) === 'ok' && (await nlText()).includes(`\n${RB} `), 'text refreshed');
  };
  const dragR1 = async (dx, dy) => { const p = await ev(`${H}.doc.getComponent('${RA}').position`); await drag(await client(p.x + 20, p.y + 10), await client(p.x + 20 + dx, p.y + 10 + dy)); };

  await step('netlist panel: the Netlist tab of the left column, CodeMirror editor labelled for assistive tech, layout toggle on top', async () => {
    await ev("document.querySelector('#ltab-netlist').click();true");
    assert.equal(await ev("document.querySelector('#ltab-netlist').getAttribute('aria-label')"), 'Netlist');
    assert.equal(await ev("document.querySelector('#palette-title').textContent"), 'Netlist');
    assert.equal(await ev("document.querySelector('#netlist-body').hidden"), false);
    assert.equal(await ev(`${NL}.editor.kind`), 'codemirror');
    assert.match(await ev("document.querySelector('#netlist-editor').shadowRoot.querySelector('.cm-content').getAttribute('aria-label')"), /SPICE netlist editor/);
    assert.equal(await ev("document.querySelector('#netlist-editor').shadowRoot.querySelector('.cm-content').getAttribute('role')"), 'textbox');
    assert.equal(await ev("document.querySelector('#netlist-body #netlist-layout')?.checked"), true);
    assert.match(await ev("document.querySelector('#netlist-body label').textContent"), /Show layout comments/);
    assert.equal(await ev("document.querySelector('#netlist-errors').getAttribute('role')"), 'list');
    await resetExample();
    const t = await nlText();
    assert.match(t, /^V\d+ N001 0 DC 5$/m); assert.match(t, new RegExp('^\\* @pos ' + RA + ' ', 'm')); assert.match(t, /^\* @wire W\d+ /m);
  });
  await step('text -> diagram: edit R1 value in the text; label updates; ONE canvas undo restores, then redo', async () => {
    await resetExample();
    const before = await state(), depth = await ev(`${H}.stack.undoDepth`);
    await nlReplace(rx(RA), '1k', '4.7k');
    await wait(async () => (await ev(`${H}.doc.getComponent('${RA}').params.value`)) === 4700, 'applied after the debounce');
    assert.equal(await ev(`${H}.stack.undoDepth`), depth + 1);
    assert.ok(await ev("[...document.querySelectorAll('.eev-label')].some(e=>/4\\.7 k/.test(e.textContent))"), 'schematic label shows 4.7k');
    assert.deepEqual((await state()).wires, before.wires, 'wires untouched');
    await ev(`${H}.view.svg.focus();true`);
    await key('z', 'KeyZ', 90, CTRL);
    assert.deepEqual(await state(), before);
    assert.match(await nlText(), new RegExp(`^${RA} N001 N002 1k$`, 'm'), 'global undo refreshes the text');
    await key('y', 'KeyY', 89, CTRL);
    assert.equal(await ev(`${H}.doc.getComponent('${RA}').params.value`), 4700);
    assert.match(await nlText(), new RegExp(`^${RA} N001 N002 4\\.7k$`, 'm'));
  });
  await step('text -> diagram: a new card R9 N001 0 2k appears connected (one undo entry)', async () => {
    await resetExample();
    const n = await compCount(), depth = await ev(`${H}.stack.undoDepth`);
    const endLine = await nlLine(/^\.end$/);
    await nlSelect(endLine, 1);
    await cdp('Input.insertText', {text: 'R9 N001 0 2k'}); await key('Enter', 'Enter', 13, 0, '\r');
    await wait(async () => (await state()).components.some((c) => c.id === 'R9'), 'R9 added');
    assert.equal(await ev(`${H}.stack.undoDepth`), depth + 1);
    const s = await state();
    assert.ok(s.wires.some((w) => w.from.componentId === 'R9' || w.to.componentId === 'R9'), 'R9 has a wire');
    // the regenerated text (focus leaves the editor) has R9 on N001 and ground, with its layout
    await ev(`${H}.view.svg.focus();true`);
    await wait(async () => /^\* @pos R9 /m.test(await nlText()), 'canonical text with the layout of R9');
    assert.match(await nlText(), /^R9 N001 0 2k$/m);
    await key('z', 'KeyZ', 90, CTRL);
    assert.equal(await compCount(), n);       // R9 and the ground the text implied (node 0) go in one step
    assert.doesNotMatch(await nlText(), /R9/);
  });
  const PLOT = "[...document.querySelectorAll('#fig-host .js-plotly-plot')].find(p=>p.offsetParent)";
  await step('simulation panel: type list + fields + Play (AC Bode, transient waveforms), fields saved as netlist cards both ways, invalid fields flagged, an edit clears the figure', async () => {
    await resetExample();
    const setField = (id, v) => ev(`(()=>{const e=document.querySelector('${id}');e.value=${JSON.stringify(v)};e.dispatchEvent(new Event('change',{bubbles:true}));return true})()`);
    const setType = (t) => setField('#sim-type', t);
    const vis = (sel) => ev(`!document.querySelector('${sel}').hidden`);
    assert.equal(await ev("document.querySelector('#sim-type').value"), 'op');
    assert.equal(await vis('#sim-tran') || await vis('#sim-ac'), false, 'operating point has no extra fields');
    await setType('tran'); assert.equal(await vis('#sim-tran'), true); assert.equal(await vis('#sim-ac'), false);
    await setType('ac'); assert.equal(await vis('#sim-ac'), true); assert.equal(await vis('#sim-tran'), false);
    const V = await nlLine(/^V\d+ /); const vline = (await nlText()).split('\n')[V - 1];
    await nlReplace(/^V\d+ /, vline.includes('DC 5') ? 'DC 5' : 'DC', 'DC 5 AC 1 0');
    await wait(async () => (await ev(`${H}.doc.state.components.find(c=>c.type==='vsource').params.mode`)) === 'ac', 'source became AC');
    // invalid field: flagged, nothing written, nothing runs
    await setField('#sim-ac-fstart', 'abc');
    assert.equal(await ev("document.querySelector('#sim-ac-fstart').getAttribute('aria-invalid')"), 'true');
    assert.equal(await ev("document.querySelector('#sim-ac-fstart-err').hidden"), false);
    await setField('#sim-ac-fstart', '10'); await setField('#sim-ac-fstop', '100k'); await setField('#sim-ac-points', '10');
    assert.equal(await ev("document.querySelector('#sim-ac-fstart').hasAttribute('aria-invalid')"), false);
    await wait(async () => /^\.ac dec 10 10 100k$/m.test(await nlText()), 'the AC fields became the .ac card');
    // the figures hold only what is measured: nothing marked -> a warning that explains how, then V across the resistor
    await ev("document.querySelector('#run-op').click();true");
    await wait(() => ev("!!document.querySelector('#an-status .ce-warn')"), 'warning: nothing is measured');
    assert.equal(await ev("document.querySelector('#an-status').dataset.result===undefined"), true, 'nothing was plotted');
    await ev(`${H}.stack.setParam(${H}.doc.state.components.find(c=>c.type==='resistor').id,'measureV',true);true`);
    await ev("document.querySelector('#run-op').click();true");
    await wait(() => ev(`document.querySelector('#an-status').dataset.result!==undefined&&!!${PLOT}&&${PLOT}.querySelectorAll('.scatterlayer .trace').length>=2`), 'Bode drawn', 30000);
    const bode = JSON.parse(await ev("document.querySelector('#an-status').dataset.result"));
    assert.equal(bode.kind, 'ac'); assert.ok(bode.points >= 40, JSON.stringify(bode));
    assert.equal(await ev(`${PLOT}.querySelectorAll('.scatterlayer .trace').length>=2`), true, 'magnitude and phase traces');
    assert.equal(await ev(`${PLOT}.layout.xaxis.type`), 'log');
    await wait(() => ev(`${PLOT}.layout.xaxis.minor?.dtick === 'D1' && ${PLOT}.layout.xaxis.tickmode === 'array'`), 'log engineering ticks and minor grid');
    assert.equal(await ev(`${PLOT}._fullLayout.xaxis.minor.showgrid`), true, 'log minor grid remains visible');
    if (arg('screenshot-bode')) { const r = await cdp('Page.captureScreenshot', {format: 'png'}); await writeFile(arg('screenshot-bode'), Buffer.from(r.data, 'base64')); }
    assert.equal(await ev("document.querySelector('#sim-config').getAttribute('aria-label')"), 'Set up the simulation (type and parameters): Frequency response (AC)', 'toolbar names the chosen type');
    assert.equal(await ev("document.querySelector('#sim-config').dataset.shown"), 'ac');
    await setType('tran');
    await setField('#sim-tran-tstop', '1m'); await setField('#sim-tran-tstep', '10u');
    await wait(async () => /^\.tran 10u 1m$/m.test(await nlText()), 'the transient fields became the .tran card');
    // save step: a bare number is in µs; it becomes .options tsave and an empty field removes the card
    await setField('#sim-tran-tsave', '100');
    await wait(async () => /^\.options tsave=100u$/m.test(await nlText()), 'the save step became the .options card');
    assert.equal(await ev("document.querySelector('#sim-tran-tsave').value"), '100', 'the field stays in µs');
    await setField('#sim-tran-tsave', '');
    await wait(async () => !/tsave/.test(await nlText()), 'an empty save step removes the card');
    await ev("document.querySelector('#run-op').click();true");
    await wait(() => ev(`JSON.parse(document.querySelector('#an-status').dataset.result||'{}').kind==='tran'&&${PLOT}.layout.xaxis.type==='linear'`), 'waveforms drawn', 30000);
    assert.equal(await ev(`${PLOT}.layout.xaxis.type`), 'linear');
    if (arg('screenshot-tran')) { const r = await cdp('Page.captureScreenshot', {format: 'png'}); await writeFile(arg('screenshot-tran'), Buffer.from(r.data, 'base64')); }
    // text -> fields: typing a card in the netlist updates the form
    await nlReplace(/^\.tran /, '10u 1m', '20u 2m');
    await wait(() => ev("document.querySelector('#sim-tran-tstop').value==='0.002'&&document.querySelector('#sim-tran-tstep').value==='2e-5'"), 'the .tran card typed in the netlist filled the fields');
    await ev(`${H}.stack.setParam('${RA}','value',2200);true`);
    assert.equal(await ev("document.querySelector('#an-status').childElementCount===0"), true, 'an edit clears the status');
    assert.equal(await ev("document.querySelectorAll('#fig-host .s-fig-tab').length"), 2, 'figures stay as tabs (Bode and waveforms), like the EEVL Scripts');
    // the figure tools are the EEVL Scripts': expand to the full window, then back
    await ev("document.querySelector('#fig-expand').click();true");
    await wait(() => ev("!!document.querySelector('.s-fig-overlay .s-figs-panel')"), 'figure expanded');
    assert.equal(await ev("document.querySelector('#fig-expand').getAttribute('aria-expanded')"), 'true');
    const ov = await ev("(()=>{const p=[...document.querySelectorAll('.s-fig-overlay .s-fig-plot')].find(e=>e.offsetParent);const r=p.getBoundingClientRect();return {w:r.width,h:r.height}})()"); assert.ok(ov.w > 600 && ov.h > 300, 'expanded figure is large ' + JSON.stringify(ov));
    assert.ok(await ev("document.querySelectorAll('.s-fig-overlay .s-fig-tools .s-fig-btn').length")>=4, 'EEVL Scripts toolbar in the expanded view');
    await ev("document.querySelector('#fig-expand').click();true");
    await wait(() => ev("!document.querySelector('.s-fig-overlay')"), 'figure restored');
    // the operating point is still the default Play
    await setType('op'); await ev("document.querySelector('#run-op').click();true");
    await wait(() => ev("document.querySelector('#op-result').dataset.result!==undefined||!!document.querySelector('#op-result table')"), 'operating point computed', 30000);
  });
  await step('controlled constant DDT: import and simulate', () => isolatedProject(async () => {
    const text='controlled DDT\nV1 drive 0 DC 0 AC 1\nRin drive in 1k\nG1 out 0 VALUE {1u*ddt(V(in))}\nR1 out 0 1k\n.ac lin 2 100 200\n.end\n';
    const opened=await ev(`${H}.openNetlistText(${JSON.stringify(text)},'ddt-controlled.cir')`);
    assert.equal(opened.ok,true,JSON.stringify(opened));
    const generated=await netlist();assert.match(generated,/F_eevl_ddt_1/i);assert.match(generated,/C_eevl_ddt_1/i);
    await ev("(()=>{const e=document.querySelector('#sim-type');e.value='op';e.dispatchEvent(new Event('change',{bubbles:true}));document.querySelector('#run-op').click();return true})()");
    await wait(()=>ev("document.querySelector('#op-result').dataset.result!==undefined||!!document.querySelector('#op-result .ce-err')"),'controlled DDT operating point',30000);
    assert.equal(await ev("!!document.querySelector('#op-result .ce-err')"),false,await ev("document.querySelector('#op-result').textContent"));
    const result=JSON.parse(await ev("document.querySelector('#op-result').dataset.result"));
    assert.ok(Object.values(result).every(v=>Math.abs(v)<1e-8),JSON.stringify(result));
    await ev(`${H}.stack.setParam('R1','measureV',true);true`);
    await ev("(()=>{const e=document.querySelector('#sim-type');e.value='ac';e.dispatchEvent(new Event('change',{bubbles:true}));document.querySelector('#run-op').click();return true})()");
    await wait(()=>ev("JSON.parse(document.querySelector('#an-status').dataset.result||'{}').kind==='ac'||!!document.querySelector('#an-status .ce-err')"),'controlled DDT AC',30000);
    assert.equal(await ev("!!document.querySelector('#an-status .ce-err')"),false,await ev("document.querySelector('#an-status').textContent"));
    await ev("(()=>{const e=document.querySelector('#sim-type');e.value='tran';e.dispatchEvent(new Event('change',{bubbles:true}));const u=document.querySelector('#sim-tran-uic');u.checked=true;u.dispatchEvent(new Event('change',{bubbles:true}));document.querySelector('#run-op').click();return true})()");
    await wait(()=>ev("!!document.querySelector('#an-status .ce-err')"),'controlled DDT UIC refusal',30000);
    const uicError=await ev("document.querySelector('#an-status .ce-err').textContent");assert.match(uicError,/UIC/);assert.match(uicError,/DDT/);

  }));
  await step('constant DDT: import and simulate', () => isolatedProject(async () => {
    const text='DDT capacitor\nV1 in 0 DC 1 AC 1\nR1 in out 1k\nG1 out 0 VALUE {1u*ddt(V(out))}\n.op\n.end\n';
    const opened=await ev(`${H}.openNetlistText(${JSON.stringify(text)},'ddt-constant.cir')`);
    assert.equal(opened.ok,true,JSON.stringify(opened.diagnostics));
    await wait(()=>ev(`${H}.doc.state.components.some(c=>c.id==='C_eevl_ddt_G1')`),'equivalent capacitor is drawn');
    const generated=await netlist();assert.match(generated,/C_eevl_ddt_G1/i);
    await ev("(()=>{const e=document.querySelector('#sim-type');e.value='op';e.dispatchEvent(new Event('change',{bubbles:true}));document.querySelector('#run-op').click();return true})()");
    await wait(()=>ev("document.querySelector('#op-result').dataset.result!==undefined||!!document.querySelector('#op-result .ce-err')"),'DDT operating point',30000);
    assert.equal(await ev("!!document.querySelector('#op-result .ce-err')"),false,await ev("document.querySelector('#op-result').textContent"));
    const result=JSON.parse(await ev("document.querySelector('#op-result').dataset.result"));
    assert.ok(Object.values(result).some(v=>Math.abs(v-1)<1e-8),JSON.stringify(result));
  }));
  await step('G VALUE parallel devices: import and simulate', () => isolatedProject(async () => {
    const text='G parallel\nV1 in 0 1\nG1 0 out VALUE {1m*V(in)} Rpar=1k Cpar=1u\nR1 out 0 1k\n.op\n.end\n';
    const opened=await ev(`${H}.openNetlistText(${JSON.stringify(text)},'gparallel.cir')`);
    assert.equal(opened.ok,true,JSON.stringify(opened.diagnostics));
    await ev("(()=>{const e=document.querySelector('#sim-type');e.value='op';e.dispatchEvent(new Event('change',{bubbles:true}));document.querySelector('#run-op').click();return true})()");
    await wait(()=>ev("document.querySelector('#op-result').dataset.result!==undefined||!!document.querySelector('#op-result .ce-err')"),'G parallel operating point',30000);
    assert.equal(await ev("!!document.querySelector('#op-result .ce-err')"),false,await ev("document.querySelector('#op-result').textContent"));
    const result=JSON.parse(await ev("document.querySelector('#op-result').dataset.result"));
    assert.ok(Object.values(result).some(v=>Math.abs(v-0.5)<1e-8),JSON.stringify(result));
  }));
  await step('E/G current probes: import and simulate', () => isolatedProject(async () => {
    const text='EG current probes\nV1 in 0 2\nR1 in 0 1k\nE1 a 0 VALUE {-1000*I(V1)}\nG1 0 b VALUE={I(R1)}\nRa a 0 1k\nRb b 0 1k\n.op\n.end\n';
    const opened=await ev(`${H}.openNetlistText(${JSON.stringify(text)},'eg-probes.cir')`);
    assert.equal(opened.ok,true,JSON.stringify(opened.diagnostics));assert.ok(opened.warnings?.length,JSON.stringify(opened));
    await ev("(()=>{const e=document.querySelector('#sim-type');e.value='op';e.dispatchEvent(new Event('change',{bubbles:true}));document.querySelector('#run-op').click();return true})()");
    await wait(()=>ev("document.querySelector('#op-result').dataset.result!==undefined||!!document.querySelector('#op-result .ce-err')"),'EG probes operating point',30000);
    assert.equal(await ev("!!document.querySelector('#op-result .ce-err')"),false,await ev("document.querySelector('#op-result').textContent"));
    assert.equal(await ev("!!document.querySelector('#op-result [data-code=behavioral-b-resistor-approximation]')"),true);
    const result=JSON.parse(await ev("document.querySelector('#op-result').dataset.result"));
    assert.ok(Object.values(result).filter(v=>Math.abs(v-2)<1e-8).length>=2,JSON.stringify(result));
  }));
  await step('E/G VALUE without equals: import and simulate', () => isolatedProject(async () => {
    const text='VALUE syntax\nV1 in 0 1\nE1 a 0 VALUE {if(0.25,1,2)*V(in)}\nG1 0 b VALUE {1m*V(in)}\nR1 a 0 1k\nR2 b 0 1k\n.op\n.end\n';
    const opened=await ev(`${H}.openNetlistText(${JSON.stringify(text)},'value-no-equals.cir')`);
    assert.equal(opened.ok,true,JSON.stringify(opened.diagnostics));
    const generated=await netlist();assert.match(generated,/VALUE=\{/i);
    await ev("(()=>{const e=document.querySelector('#sim-type');e.value='op';e.dispatchEvent(new Event('change',{bubbles:true}));document.querySelector('#run-op').click();return true})()");
    await wait(()=>ev("document.querySelector('#op-result').dataset.result!==undefined||!!document.querySelector('#op-result .ce-err')"),'VALUE operating point',30000);
    assert.equal(await ev("!!document.querySelector('#op-result .ce-err')"),false,await ev("document.querySelector('#op-result').textContent"));
    const result=JSON.parse(await ev("document.querySelector('#op-result').dataset.result"));
    assert.ok(Object.values(result).some(v=>Math.abs(v-2)<1e-8),JSON.stringify(result));
  }));
  await step('B expanded expression above 16k: import and simulate', () => isolatedProject(async () => {
    const pairs=Array.from({length:61},(_,i)=>`${i/2},${(i*1.23456789).toFixed(8)}`).join(',');
    const repeated=Array.from({length:30},()=> 'curve(x)').join('+');
    const text=`large expression\n.func curve(x) {table(x,${pairs})}\n.func sum(x) {${repeated}}\nV1 in 0 12.25\nB1 out 0 V=sum(V(in))\nR1 out 0 1k\n.op\n.end\n`;
    const opened=await ev(`${H}.openNetlistText(${JSON.stringify(text)},'large-expression.cir')`);
    assert.equal(opened.ok,true,JSON.stringify(opened.diagnostics));
    const generated=await netlist();assert.ok(generated.length>16504);
    await ev("(()=>{const e=document.querySelector('#sim-type');e.value='op';e.dispatchEvent(new Event('change',{bubbles:true}));document.querySelector('#run-op').click();return true})()");
    await wait(()=>ev("document.querySelector('#op-result').dataset.result!==undefined||!!document.querySelector('#op-result .ce-err')"),'large expression operating point',30000);
    assert.equal(await ev("!!document.querySelector('#op-result .ce-err')"),false,await ev("document.querySelector('#op-result').textContent"));
    const result=JSON.parse(await ev("document.querySelector('#op-result').dataset.result"));
    assert.ok(Object.values(result).some(v=>Math.abs(v-30*24.5*1.23456789)<1e-6),JSON.stringify(result));
  }));
  await step('B long TABLE: import and simulate', () => isolatedProject(async () => {
    const pairs=Array.from({length:61},(_,i)=>`${i/2},${(i*1.23456789).toFixed(8)}*y`).join(',');
    const text=`long table\n.func curve(x,y) {table(x,${pairs})}\nVx x 0 12.25\nVy y 0 2\nB1 out 0 V=curve(V(x),V(y))\nR1 out 0 1k\n.op\n.end\n`;
    const opened=await ev(`${H}.openNetlistText(${JSON.stringify(text)},'longtable.cir')`);
    assert.equal(opened.ok,true,JSON.stringify(opened.diagnostics));
    assert.ok(opened.warnings?.length,JSON.stringify(opened));
    await ev("(()=>{const e=document.querySelector('#sim-type');e.value='op';e.dispatchEvent(new Event('change',{bubbles:true}));document.querySelector('#run-op').click();return true})()");
    await wait(()=>ev("document.querySelector('#op-result').dataset.result!==undefined||!!document.querySelector('#op-result .ce-err')"),'long TABLE operating point',30000);
    assert.equal(await ev("!!document.querySelector('#op-result .ce-err')"),false,await ev("document.querySelector('#op-result').textContent"));
    assert.equal(await ev("!!document.querySelector('#op-result [data-code=behavioral-table-approximation]')"),true);
    const result=JSON.parse(await ev("document.querySelector('#op-result').dataset.result"));
    assert.ok(Object.values(result).some(v=>Math.abs(v-24.5*1.23456789*2)<1e-6),JSON.stringify(result));
  }));
  await step('B TABLE dynamic values: import and simulate', () => isolatedProject(async () => {
    const text='B TABLE values\nVx x 0 0.25\nVy y 0 2\n.func curve(a,b) {table(a,0,b,1,2*b,2,3*b)}\nB1 out 0 V=curve(V(x),V(y))\nR1 out 0 1k\n.op\n.end\n';
    const opened=await ev(`${H}.openNetlistText(${JSON.stringify(text)},'btable.cir')`);
    assert.equal(opened.ok,true,JSON.stringify(opened.diagnostics));
    assert.ok(opened.warnings?.length,JSON.stringify(opened));
    await ev("(()=>{const e=document.querySelector('#sim-type');e.value='op';e.dispatchEvent(new Event('change',{bubbles:true}));document.querySelector('#run-op').click();return true})()");
    await wait(()=>ev("document.querySelector('#op-result').dataset.result!==undefined||!!document.querySelector('#op-result .ce-err')"),'B TABLE operating point',30000);
    assert.equal(await ev("!!document.querySelector('#op-result .ce-err')"),false,await ev("document.querySelector('#op-result').textContent"));
    assert.equal(await ev("!!document.querySelector('#op-result [data-code=behavioral-table-approximation]')"),true);
    const result=JSON.parse(await ev("document.querySelector('#op-result').dataset.result"));
    assert.ok(Object.values(result).some(v=>Math.abs(v-2.5)<1e-8),JSON.stringify(result));
  }));
  await step('B soft limits: import and simulate', () => isolatedProject(async () => {
    const text='B soft limits\nV1 in 0 0.5\nB1 out 0 V=dnlim(V(in),0,1)\nR1 out 0 1k\nB2 out2 0 V=uplim(V(in),0.25,0)\nR2 out2 0 1k\n.op\n.end\n';
    const opened=await ev(`${H}.openNetlistText(${JSON.stringify(text)},'bsoft.cir')`);
    assert.equal(opened.ok,true,JSON.stringify(opened.diagnostics));
    assert.match(await netlist(),/dnlim\s*\(/i);
    await ev("(()=>{const e=document.querySelector('#sim-type');e.value='op';e.dispatchEvent(new Event('change',{bubbles:true}));document.querySelector('#run-op').click();return true})()");
    await wait(()=>ev("document.querySelector('#op-result').dataset.result!==undefined||!!document.querySelector('#op-result .ce-err')"),'B soft operating point',30000);
    assert.equal(await ev("!!document.querySelector('#op-result .ce-err')"),false,await ev("document.querySelector('#op-result').textContent"));
    const result=JSON.parse(await ev("document.querySelector('#op-result').dataset.result"));
    assert.ok(Object.values(result).some(v=>Math.abs(v-Math.exp(-0.5))<1e-8),JSON.stringify(result));
    assert.ok(Object.values(result).some(v=>Math.abs(v-0.25)<1e-8),JSON.stringify(result));
  }));
  await step('B IF: import and simulate LTspice threshold', () => isolatedProject(async () => {
    const text='B IF\n.func choose(x) {if(x,2,3)}\nV1 in 0 0.5\nB1 out 0 V=choose(V(in))\nR1 out 0 1k\n.op\n.end\n';
    const opened=await ev(`${H}.openNetlistText(${JSON.stringify(text)},'bif.cir')`);
    assert.equal(opened.ok,true,JSON.stringify(opened.diagnostics));
    const generated=await netlist();assert.match(generated,/>=\s*0\.5/);
    await ev("(()=>{const e=document.querySelector('#sim-type');e.value='op';e.dispatchEvent(new Event('change',{bubbles:true}));document.querySelector('#run-op').click();return true})()");
    await wait(()=>ev("document.querySelector('#op-result').dataset.result!==undefined||!!document.querySelector('#op-result .ce-err')"),'B IF operating point',30000);
    assert.equal(await ev("!!document.querySelector('#op-result .ce-err')"),false,await ev("document.querySelector('#op-result').textContent"));
    const result=JSON.parse(await ev("document.querySelector('#op-result').dataset.result"));
    assert.ok(Object.values(result).some(v=>Math.abs(v-2)<1e-8),JSON.stringify(result));
  }));
  await step('B resistor current: import, draw and simulate', async () => {
    const text='B resistor current\nV1 in 0 DC 2 AC 1\nR1 in 0 1k\nB1 out 0 V=1k*V(in)*I(R1)\nR2 out 0 1k\n.ac lin 2 1k 2k\n.end\n';
    const opened=await ev(`${H}.openNetlistText(${JSON.stringify(text)},'bresistor.cir')`);
    assert.equal(opened.ok,true,JSON.stringify(opened.diagnostics));
    assert.ok(opened.warnings?.length,JSON.stringify(opened));
    await wait(()=>ev(`${H}.doc.state.components.some(c=>c.id==='H_eevl_bprobe_1')`),'the resistor current probe is drawn');
    assert.equal(await ev(`${H}.doc.state.components.find(c=>c.id==='H_eevl_bprobe_1')?.params.signal`),'I(R1)');
    await wait(()=>ev("!!document.querySelector('#netlist-diag [data-code=behavioral-b-resistor-approximation]')"),'resistor approximation is visible in netlist diagnostics');
    const generated=await netlist();assert.match(generated,/EEVL_IR\s*\(/i);
    await ev("(()=>{const e=document.querySelector('#sim-type');e.value='op';e.dispatchEvent(new Event('change',{bubbles:true}));document.querySelector('#run-op').click();return true})()");
    await wait(()=>ev("document.querySelector('#op-result').dataset.result!==undefined||!!document.querySelector('#op-result .ce-err')"),'resistor current operating point',30000);
    assert.equal(await ev("!!document.querySelector('#op-result .ce-err')"),false,await ev("document.querySelector('#op-result').textContent"));
    assert.equal(await ev("!!document.querySelector('#op-result [data-code=behavioral-b-resistor-approximation]')"),true);
    const result=JSON.parse(await ev("document.querySelector('#op-result').dataset.result"));
    assert.ok(Object.values(result).some(v=>Math.abs(v-4)<1e-8),JSON.stringify(result));
    await ev(`${H}.stack.setParam('R2','measureV',true);true`);
    await ev("(()=>{const e=document.querySelector('#sim-type');e.value='ac';e.dispatchEvent(new Event('change',{bubbles:true}));document.querySelector('#run-op').click();return true})()");
    await wait(()=>ev("JSON.parse(document.querySelector('#an-status').dataset.result||'{}').kind==='ac'||!!document.querySelector('#an-status .ce-err')"),'resistor current AC',30000);
    assert.equal(await ev("!!document.querySelector('#an-status .ce-err')"),false,await ev("document.querySelector('#an-status').textContent"));
    assert.equal(await ev("!!document.querySelector('#an-status [data-code=behavioral-b-resistor-approximation]')"),true);
  });
  await step('SPICE func in Laplace: import and simulate', async () => {
    const text='func Laplace\n.func lowpass(x) {3/(1+x/10)}\nV1 in 0 DC 2\nE1 out 0 LAPLACE {V(in)} = {lowpass(s)}\nR1 out 0 1k\n.op\n.end\n';
    const opened=await ev(`${H}.openNetlistText(${JSON.stringify(text)},'func-laplace.cir')`);
    assert.equal(opened.ok,true,JSON.stringify(opened));
    await ev("(()=>{const e=document.querySelector('#sim-type');e.value='op';e.dispatchEvent(new Event('change',{bubbles:true}));document.querySelector('#run-op').click();return true})()");
    await wait(()=>ev("document.querySelector('#op-result').dataset.result!==undefined||!!document.querySelector('#op-result .ce-err')"),'func Laplace operating point',30000);
    assert.equal(await ev("!!document.querySelector('#op-result .ce-err')"),false,await ev("document.querySelector('#op-result').textContent"));
    const result=JSON.parse(await ev("document.querySelector('#op-result').dataset.result"));
    assert.ok(Object.values(result).some(v=>Math.abs(v-6)<1e-8),JSON.stringify(result));
  });
  await step('SPICE func: import and simulate a parameterized behavioral source', async () => {
    const text = 'func browser\n.param k=3\n.func gain(x) {x*k}\nV1 in 0 DC 2\nB1 out 0 V=gain(V(in))\nR1 out 0 1k\n.op\n.end\n';
    const opened=await ev(`${H}.openNetlistText(${JSON.stringify(text)},'func.cir')`);
    assert.equal(opened.ok,true,JSON.stringify(opened));
    await ev("(()=>{const e=document.querySelector('#sim-type');e.value='op';e.dispatchEvent(new Event('change',{bubbles:true}));document.querySelector('#run-op').click();return true})()");
    await wait(()=>ev("document.querySelector('#op-result').dataset.result!==undefined||!!document.querySelector('#op-result .ce-err')"),'func operating point',30000);
    assert.equal(await ev("!!document.querySelector('#op-result .ce-err')"),false,await ev("document.querySelector('#op-result').textContent"));
    const result=JSON.parse(await ev("document.querySelector('#op-result').dataset.result"));
    assert.ok(Object.values(result).some(v=>Math.abs(v-6)<1e-8),JSON.stringify(result));
  });
  await step('B current probe: import, draw and simulate a measured voltage-source current', async () => {
    const text = 'B probe\nV1 a 0 DC 1\nR1 a 0 1k\nB1 o 0 V=1k*I(V1)\nR2 o 0 1k\n.op\n.end\n';
    assert.equal((await ev(`${H}.openNetlistText(${JSON.stringify(text)},'bprobe.cir')`)).ok, true);
    await wait(() => ev(`${H}.doc.state.components.some(c=>c.id==='H_eevl_bprobe_1'&&c.params.signal==='I(V1)')`), 'the current probe is drawn');
    assert.match(await netlist(), /^H_eevl_bprobe_1 \S+ 0 VIP_V1 1$/m);
    await ev("(()=>{const e=document.querySelector('#sim-type');e.value='op';e.dispatchEvent(new Event('change',{bubbles:true}));document.querySelector('#run-op').click();return true})()");
    await wait(() => ev("document.querySelector('#op-result').dataset.result!==undefined||!!document.querySelector('#op-result .ce-err')"), 'B probe operating point', 30000);
    assert.equal(await ev("!!document.querySelector('#op-result .ce-err')"), false, await ev("document.querySelector('#op-result').textContent"));
    const result=JSON.parse(await ev("document.querySelector('#op-result').dataset.result"));
    assert.ok(Object.values(result).some(v=>Math.abs(v+1)<1e-8),JSON.stringify(result));
  });
  await step('B behavioral current: import with Rpar and Cpar and simulate', async () => {
    const text = 'B current\nV1 in 0 DC 1\nB1 0 out I=2m*V(in) Rpar=2k Cpar=1u\nR1 out 0 2k\n.op\n.end\n';
    assert.equal((await ev(`${H}.openNetlistText(${JSON.stringify(text)},'bcurrent.cir')`)).ok, true);
    await wait(() => ev(`${H}.doc.state.components.some(c=>c.id==='G_eevl_B1')`), 'behavioral current source is drawn');
    assert.match(await netlist(), /^G_eevl_B1 \S+ \S+ VALUE=/im);
    await ev("(()=>{const e=document.querySelector('#sim-type');e.value='op';e.dispatchEvent(new Event('change',{bubbles:true}));document.querySelector('#run-op').click();return true})()");
    await wait(() => ev("document.querySelector('#op-result').dataset.result!==undefined||!!document.querySelector('#op-result .ce-err')"), 'B current operating point', 30000);
    assert.equal(await ev("!!document.querySelector('#op-result .ce-err')"), false, await ev("document.querySelector('#op-result').textContent"));
    const result=JSON.parse(await ev("document.querySelector('#op-result').dataset.result"));
    assert.ok(Object.values(result).some(v=>Math.abs(v-2)<1e-8),JSON.stringify(result));
  });
  await step('transient of a bridge rectifier fed by a floating source finishes (no "timestep too small") and the measured voltage reaches the figures and the Workspace', async () => {
    const text = 'bridge\nV1 N001 N002 SIN(0 311 60 0 0 0)\nC1 N003 0 1m\nR1 N003 0 1k\nD6 N001 N003 D6_m\nD7 0 N002 D7_m\nD8 0 N001 D8_m\nD9 N002 N003 D9_m\n'
      + '.model D6_m D(EEVLSIMPLE=1 VF=700m RON=1)\n.model D7_m D(EEVLSIMPLE=1 VF=700m RON=1)\n.model D8_m D(EEVLSIMPLE=1 VF=700m RON=1)\n.model D9_m D(EEVLSIMPLE=1 VF=700m RON=1)\n.tran 1u 10m\n.end\n';
    assert.equal((await ev(`${H}.openNetlistText(${JSON.stringify(text)},'bridge.cir')`)).ok, true);
    await wait(() => ev(`${H}.doc.state.components.some(c=>c.id==='R1')`), 'the bridge is drawn');
    await ev(`${H}.stack.setParam('R1','measureV',true);true`);
    await ev("(()=>{const e=document.querySelector('#sim-type');e.value='tran';e.dispatchEvent(new Event('change',{bubbles:true}));return true})()");
    await ev("document.querySelector('#run-op').click();true");
    await wait(() => ev(`JSON.parse(document.querySelector('#an-status').dataset.result||'{}').kind==='tran'||!!document.querySelector('#an-status .ce-err')`), 'transient finished', 60000);
    assert.equal(await ev("!!document.querySelector('#an-status .ce-err')"), false, await ev("document.querySelector('#an-status')?.textContent"));
    assert.equal(JSON.parse(await ev("document.querySelector('#an-status').dataset.result")).kind, 'tran');
    await wait(() => ev("document.querySelectorAll('#ws-body tr[data-group=result]').length>0"), 'the measured voltage is a Workspace row');
    const rows = await ev("[...document.querySelectorAll('#ws-body tr[data-group=result]')].map((r)=>[...r.children].map((c)=>c.textContent).join('|'))");
    assert.ok(rows.some((r) => /^t\|/.test(r)) && rows.some((r) => /^V\(.*\)\|[^|]+\|matrix \d+x1\|\d+×1\|double$/.test(r)), JSON.stringify(rows));
  });
  await step('AC of a behavioral block: Bode from the operating-point gain; exactly on a Limiter bound the panel explains the non-differentiable point', async () => {
    const text = 'beh ac\nV1 a 0 DC 0.2 AC 1\nR1 a 0 1k\nE1 o 0 VALUE={limit(v(a),(-0.5),0.5)}\n* @block E1 math_limiter lo=-0.5 hi=0.5\nRL o 0 1k\n.ac dec 5 10 1k\n.end\n';
    const r = await ev(`${H}.openNetlistText(${JSON.stringify(text)},'beh.cir')`); assert.equal(r.ok, true);
    await wait(() => ev(`${H}.doc.state.components.some(c=>c.id==='E1'&&c.type==='math_limiter')`), 'the Limiter block is drawn');
    await ev(`${H}.stack.setParam('RL','measureV',true);true`);
    await ev("(()=>{const e=document.querySelector('#sim-type');e.value='ac';e.dispatchEvent(new Event('change',{bubbles:true}));return true})()");
    await ev("document.querySelector('#run-op').click();true");
    await wait(() => ev(`JSON.parse(document.querySelector('#an-status').dataset.result||'{}').kind==='ac'&&!!${PLOT}`), 'Bode of the block drawn', 30000);
    await ev(`${H}.stack.setParam('V1','dc',0.5);true`);   // the input now sits exactly on hi = 0.5
    await ev("document.querySelector('#run-op').click();true");
    await wait(() => ev("!!document.querySelector('#an-status .ce-err')"), 'error shown', 30000);
    const msg = await ev("document.querySelector('#an-status .ce-err').textContent");
    assert.match(msg, /^AC undefined: behavioral source E1 \(line \d+\)/, msg);
    assert.match(msg, /LIMIT: 0.5 ≈ 0.5/, msg);   // SPICE notation, as the other numbers of the panel
    assert.match(msg, /V\(a\) = 0.5/, msg);
  });
  await step('Delay block and smooth logic: Padé warning in the Inspector, vs field, SR latch example drawn and simulated', async () => {
    const capture = async (path) => { const r = await cdp('Page.captureScreenshot', {format: 'png'}); await writeFile(path, Buffer.from(r.data, 'base64')); };
    const {blockCard} = await import('../assets/js/editor/domains/analog-blocks.js');
    const text = `delay\nV1 a 0 PULSE(0 1 0 1n 1n 1 2)\n${blockCard('math_delay', 'E1', ['o', 'a'], {T: 1e-3, form: 'pade2'})}\n* @block E1 math_delay T=0.001 form=pade2\nRL o 0 1k\n.tran 10u 5m\n.end\n`;
    assert.equal((await ev(`${H}.openNetlistText(${JSON.stringify(text)},'delay.cir')`)).ok, true);
    await wait(() => ev(`${H}.doc.state.components.some(c=>c.id==='E1'&&c.type==='math_delay')`), 'the Delay block is drawn').catch(async (e) => { throw new Error(e.message + ' ' + await ev(`JSON.stringify(${H}.doc.state.components.map(c=>c.id+':'+c.type))`)); });
    await ev(`${H}.view.fit();${H}.view.selectComponents(['E1']);${H}.view.inspector.show('E1');true`); await sleep(250);
    const hint = await ev("[...document.querySelectorAll('.eev-inspector select[data-param=form]')].map(s=>s.closest('.eev-field').querySelector('.eev-field-hint')?.textContent)[0]||''");
    assert.match(hint, /Padé/); assert.match(hint, /−1/);
    if (arg('screenshot-delay')) { await capture(arg('screenshot-delay').replace(/\.png$/, '-inspector.png')); await ev(`${H}.view.inspector.hide();${H}.view.selectComponents([]);true`); await sleep(150); await capture(arg('screenshot-delay')); await ev(`${H}.view.selectComponents(['E1']);${H}.view.inspector.show('E1');true`); await sleep(250); }
    await ev("(()=>{const s=document.querySelector('.eev-inspector select[data-param=form]');s.value='lag1';s.dispatchEvent(new Event('change'));return true})()"); await sleep(120);
    assert.match(await ev("document.querySelector('.eev-inspector select[data-param=form]').closest('.eev-field').querySelector('.eev-field-hint').textContent"), /ln 2/);
    const sr = (await import('../experiments/circuit-editor/examples.js')).EXAMPLES.find((e) => e.id === 'logic-sr-latch').text;
    assert.equal((await ev(`${H}.openNetlistText(${JSON.stringify(sr)},'sr.cir')`)).ok, true);
    await wait(() => ev(`${H}.doc.state.components.filter(c=>c.type==='logic_nor').length===2&&${H}.doc.state.components.filter(c=>c.type==='math_delay').length===2`), 'the SR latch is drawn with gates and delays');
    await ev(`${H}.view.fit();${H}.view.selectComponents(['E1']);${H}.view.inspector.show('E1');true`); await sleep(250);
    assert.equal(await ev("!!document.querySelector('.eev-inspector input[data-param=vs]')"), true, 'vs field in the Inspector');
    assert.match(await ev("document.querySelector('.eev-inspector input[data-param=vs]').closest('.eev-field').querySelector('.eev-field-hint').textContent"), /tanh/);
    await ev("(()=>{const e=document.querySelector('#sim-type');e.value='tran';e.dispatchEvent(new Event('change',{bubbles:true}));return true})()");
    await ev("document.querySelector('#run-op').click();true");
    await wait(() => ev(`JSON.parse(document.querySelector('#an-status').dataset.result||'{}').kind==='tran'&&!!${PLOT}`), 'latch waveforms drawn', 60000);
    await ev(`${H}.view.inspector.hide();${H}.view.selectComponents([]);true`); await sleep(200);
    if (arg('screenshot-latch')) await capture(arg('screenshot-latch'));
  });
  await step('Latch and Flip-flop blocks: two Logic palette items, kind chosen in the Inspector (ports change, wires kept), block examples simulated', async () => {
    const capture = async (path) => { const r = await cdp('Page.captureScreenshot', {format: 'png'}); await writeFile(path, Buffer.from(r.data, 'base64')); };
    const dir = arg('screenshot-seq');   // directory for seq-*.png
    assert.deepEqual(await ev("[...document.querySelectorAll('.ce-pal[data-group=logic]')].map(b=>b.dataset.type).filter(t=>/latch|flipflop/.test(t))"), ['logic_latch', 'logic_flipflop']);
    assert.equal(await ev("document.querySelector('.ce-pal[data-type=logic_flipflop] > span').textContent"), 'Flip-flop');
    if (dir) { await ev("document.querySelector('.ce-pal[data-type=logic_latch]').scrollIntoView({block:'center'});true"); await sleep(150); await capture(`${dir}/seq-palette.png`); }
    // one of each configuration on the canvas (kind, falling edge, PRE / CLR, hidden Q̄)
    const all = 'seq\n* configurations\n.end\n';
    const openedSeq=await ev(`${H}.openNetlistText(${JSON.stringify(all)},'seq.cir')`);
    assert.equal(openedSeq.ok,true,JSON.stringify(openedSeq));
    await ev(`(()=>{const c=${H}.doc.state.components.map(c=>c.id);if(c.length)${H}.stack.removeComponent(c);return true})()`);   // a clean sheet for the screenshot
    const add = (type, x, y, params) => ev(`${H}.stack.addComponent({type:'${type}',position:{x:${x},y:${y}},params:${JSON.stringify(params)}})`);
    const ids = [await add('logic_latch', 100, 100, {kind: 'sr'}), await add('logic_latch', 260, 100, {kind: 'd'}), await add('logic_latch', 420, 100, {kind: 'sr', qn: false}),
      await add('logic_flipflop', 100, 300, {kind: 'd'}), await add('logic_flipflop', 260, 300, {kind: 'jk', edge: 'falling'}), await add('logic_flipflop', 420, 300, {kind: 't', preset: true, clear: true})];
    assert.equal(ids.length, 6);
    await ev(`${H}.view.fit();true`); await sleep(200);
    assert.equal(await ev("[...document.querySelectorAll('[data-block=latch],[data-block=flipflop]')].filter(e=>!e.closest('.ce-pal')).length"), 6, 'six sequential symbols drawn');
    if (dir) await capture(`${dir}/seq-canvas.png`);
    // the Inspector: kind select with the transition-function hint; changing it changes the ports and keeps CLK
    await ev(`${H}.view.selectComponents(['${ids[3]}']);${H}.view.inspector.show('${ids[3]}');true`); await sleep(250);
    assert.deepEqual(await ev("[...document.querySelectorAll('.eev-inspector select[data-param=kind] option')].map(o=>o.value)"), ['d', 'jk', 't']);
    assert.match(await ev("document.querySelector('.eev-inspector select[data-param=kind]').closest('.eev-field').querySelector('.eev-field-hint').textContent"), /D flip-flop/);
    assert.equal(await ev("document.querySelector('label[for$=-kind]').textContent"), 'Type');
    if (dir) await capture(`${dir}/seq-inspector.png`);
    await ev("(()=>{const s=document.querySelector('.eev-inspector select[data-param=kind]');s.value='jk';s.dispatchEvent(new Event('change'));return true})()"); await sleep(120);
    assert.match(await ev("document.querySelector('.eev-inspector select[data-param=kind]').closest('.eev-field').querySelector('.eev-field-hint').textContent"), /toggles/);
    await ev(`${H}.view.inspector.hide();${H}.view.selectComponents([]);true`);
    // the block examples: drawn as ONE block each, simulated (waveforms)
    for (const [id, type] of [['logic-latch-block', 'logic_latch'], ['logic-flipflop-block', 'logic_flipflop']]) {
      const text = (await import('../experiments/circuit-editor/examples.js')).EXAMPLES.find((e) => e.id === id).text;
      assert.equal((await ev(`${H}.openNetlistText(${JSON.stringify(text)},'${id}.cir')`)).ok, true);
      await wait(() => ev(`${H}.doc.state.components.filter(c=>c.type==='${type}').length===1`), `${id}: one ${type} block`);
      await ev("(()=>{const e=document.querySelector('#sim-type');e.value='tran';e.dispatchEvent(new Event('change',{bubbles:true}));return true})()");
      await ev("document.querySelector('#run-op').click();true");
      await wait(() => ev(`JSON.parse(document.querySelector('#an-status').dataset.result||'{}').kind==='tran'&&!!${PLOT}`), `${id} waveforms drawn`, 60000);
      const names = await ev(`(${PLOT}.data||[]).map(t=>t.name).join(' ')`);
      assert.ok(!/eevl/i.test(names), 'no internal subcircuit node in the figure: ' + names);
      await ev(`${H}.view.fit();true`); await sleep(250);
      if (dir) await capture(`${dir}/seq-${id}.png`);
    }
  });
  await step('typo: diagram unchanged, status and list name the error at the right line; clicking the link moves the caret; fixing applies', async () => {
    await resetExample();
    const before = await state(), line = await nlReplace(rx(RB), '2k', 'x2');
    await wait(async () => (await status()) === 'error', 'error shown');
    assert.deepEqual(await state(), before, 'diagram keeps the last valid circuit');
    assert.match(await statusText(), /^1 error — the diagram keeps the last valid circuit$/);
    const li = await ev("[...document.querySelectorAll('#netlist-errors li')].map(l=>({t:l.textContent,line:l.querySelector('a')?.dataset.line}))");
    assert.equal(li.length, 1); assert.equal(Number(li[0].line), line, JSON.stringify(li));
    assert.match(li[0].t, /Invalid number: x2/);
    assert.ok(await ev("!!document.querySelector('#netlist-editor').shadowRoot.querySelector('.cm-lintRange-error, .cm-lint-marker-error')"), 'marker in the editor');
    // link: moves the caret to the line (mouse) ...
    await ev(`${NL}.editor.select(1,1);document.querySelector('#netlist-errors a').click();true`);
    assert.equal(await ev(`(()=>{const v=${NL}.editor.view;return v.state.doc.lineAt(v.state.selection.main.head).number})()`), line);
    // ... and by keyboard
    await ev(`${NL}.editor.select(1,1);document.querySelector('#netlist-errors a').focus();true`);
    await key('Enter', 'Enter', 13, 0, '\r');
    assert.equal(await ev(`(()=>{const v=${NL}.editor.view;return v.state.doc.lineAt(v.state.selection.main.head).number})()`), line);
    await nlReplace(rx(RB), 'x2', '3k');
    await wait(async () => (await ev(`${H}.doc.getComponent('${RB}').params.value`)) === 3000, 'fix applied');
    assert.equal(await ev("document.querySelector('#netlist-errors').hidden"), true);
    assert.equal(await ev("document.querySelectorAll('#netlist-errors li').length"), 0);
  });
  await step('Ctrl+Enter applies immediately (before the debounce)', async () => {
    await resetExample();
    await nlReplace(rx(RA), '1k', '2k');
    await key('Enter', 'Enter', 13, CTRL);
    await wait(async () => (await ev(`${H}.doc.getComponent('${RA}').params.value`)) === 2000, 'applied by Ctrl+Enter', 250);
    assert.equal(await status(), 'applied');
  });
  await step('text editor has its own undo; the canvas history is not touched by it', async () => {
    await resetExample();
    const depth = await ev(`${H}.stack.undoDepth`);
    await nlReplace(rx(RA), '1k', 'k1');       // invalid: never applied
    await ev(`${NL}.editor.focus();true`); await key('z', 'KeyZ', 90, CTRL);
    assert.match(await nlText(), new RegExp(`^${RA} N001 N002 1k$`, 'm'), 'Ctrl+Z inside the text undid the typing');
    assert.equal(await ev(`${H}.stack.undoDepth`), depth);
    await wait(async () => (await status()) === 'ok', 'back in sync');
  });
  await step('diagram -> text: dragging a component updates @pos; scroll and caret line are kept', async () => {
    await resetExample();
    await ev("(()=>{const e=document.querySelector('#netlist-editor');e.style.flex='0 0 120px';e.style.minHeight='0';return true})()");   // the left column is tall: make the editor small enough to scroll
    const pos0 = (await nlText()).match(new RegExp('^\\* @pos ' + RA + ' .*$', 'm'))[0];
    const line = await nlLine(rx(RB));
    await wait(() => ev(`(()=>{const d=${NL}.editor.view.scrollDOM; return d.scrollHeight - d.clientHeight > 40})()`), 'the text editor has measured its content (it can scroll)');   // CodeMirror measures after layout: on a slow runner scrollTop would still clamp to 0
    // CodeMirror may re-measure and clamp scrollTop to 0 right after it is set (slow runner): set it again until it sticks, and only then read it
    await wait(() => ev(`(()=>{const e=${NL}.editor; e.view.scrollDOM.scrollTop=30; e.select(${line},3); return e.view.scrollDOM.scrollTop>0})()`), 'the editor keeps a scroll position');
    const sc0 = await ev(`${NL}.editor.view.scrollDOM.scrollTop`);
    assert.ok(sc0 > 0, 'editor is scrollable');
    await dragR1(40, 20);
    await wait(async () => !(await nlText()).includes(pos0), '@pos R1 changed in the text');
    assert.match(await nlText(), new RegExp('^\\* @pos ' + RA + ' ', 'm'));
    assert.ok(Math.abs((await ev(`${NL}.editor.view.scrollDOM.scrollTop`)) - sc0) <= 1, 'scroll kept');
    const l1 = await ev(`(()=>{const v=${NL}.editor.view;return v.state.doc.lineAt(v.state.selection.main.head).number})()`);
    assert.equal(l1, await nlLine(rx(RB)), 'caret stays on the R2 line');
    assert.equal(await status(), 'ok');
  });
  await step('diagram changed with unapplied erroneous text: text is never overwritten; banner offers Reload / Keep editing', async () => {
    await resetExample();
    await nlReplace(rx(RB), '2k', 'x2');
    await wait(async () => (await status()) === 'error', 'error');
    const typed = await nlText();
    await dragR1(40, 20);
    await wait(async () => !(await ev("document.querySelector('#netlist-banner').hidden")), 'banner');
    assert.equal(await nlText(), typed, 'text untouched');
    assert.match(await ev("document.querySelector('#netlist-banner').textContent"), /The diagram changed/);
    assert.deepEqual(await ev("[...document.querySelectorAll('#netlist-banner button')].map(b=>b.textContent)"), ['Reload text', 'Keep editing']);
    await ev("document.querySelector('#netlist-keep').click();true");
    assert.equal(await ev("document.querySelector('#netlist-banner').hidden"), true);
    assert.equal(await nlText(), typed);
    await dragR1(-40, -20);
    await wait(async () => !(await ev("document.querySelector('#netlist-banner').hidden")), 'banner again');
    await ev("document.querySelector('#netlist-reload').click();true");
    assert.equal(await ev("document.querySelector('#netlist-banner').hidden"), true);
    assert.doesNotMatch(await nlText(), /x2/);
    assert.equal(await status(), 'ok');
    assert.equal(await ev("document.querySelectorAll('#netlist-errors li').length"), 0);
  });
  await step('hidden layout comments: toggle hides @ lines, keeps them in the document; an edit and a new card keep wires and positions', async () => {
    await resetExample();
    const s0 = await state();
    await ev("document.querySelector('#netlist-layout').click();true");
    assert.doesNotMatch(await nlText(), /@/);
    assert.match(await nlFull(), /^\* @wire W\d+ /m);
    assert.equal(await ev("localStorage.getItem('eevl-circuit-editor-netlist-layout')"), '0');
    await nlReplace(rx(RB), '2k', '3k');
    await wait(async () => (await ev(`${H}.doc.getComponent('${RB}').params.value`)) === 3000, 'applied with comments hidden');
    let s1 = await state();
    assert.deepEqual(s1.wires, s0.wires, 'wires preserved');
    assert.deepEqual(s1.components.map((c) => [c.id, c.position, c.rotation]), s0.components.map((c) => [c.id, c.position, c.rotation]));
    assert.doesNotMatch(await nlText(), /@/);
    // a new card while hidden: appears, existing geometry untouched
    const endLine = await nlLine(/^\.end$/);
    await nlSelect(endLine, 1);
    await cdp('Input.insertText', {text: 'R8 N002 0 1k'}); await key('Enter', 'Enter', 13, 0, '\r');
    await wait(async () => (await state()).components.some((c) => c.id === 'R8'), 'R8 added');
    const s2 = await state();
    for (const w of s1.wires) assert.deepEqual(s2.wires.find((x) => x.id === w.id), w, 'wire ' + w.id + ' preserved');
    assert.ok(s2.wires.some((w) => w.from.componentId === 'R8' || w.to.componentId === 'R8'));
    // layout shown again: the new component's layout is in the text
    await ev("document.querySelector('#netlist-layout').click();true");
    assert.match(await nlText(), /^\* @pos R8 /m);
    assert.equal(await ev("localStorage.getItem('eevl-circuit-editor-netlist-layout')"), '1');
    // errors in hidden mode are reported on visible lines
    await ev("document.querySelector('#netlist-layout').click();true");
    await nlReplace(/^R8 /, '1k', 'z1');
    await wait(async () => (await status()) === 'error', 'error in hidden mode');
    assert.equal(Number(await ev("document.querySelector('#netlist-errors a').dataset.line")), await nlLine(/^R8 /));
    await nlReplace(/^R8 /, 'z1', '1k');
    await wait(async () => (await status()) === 'ok' || (await status()) === 'applied', 'fixed');
    await ev("document.querySelector('#netlist-layout').click();true");
  });
  await step('named nodes survive: renaming N002 to out in the text keeps "out" after the diagram regenerates the text', async () => {
    await resetExample();
    await nlReplace(rx(RA), 'N002', 'out'); await nlReplace(rx(RB), 'N002', 'out');
    await wait(async () => (await ev(`${H}.doc.state.components.some(c=>c.type==='netlabel'&&c.params.name==='out')`)), 'label added');
    assert.equal(await ev(`${H}.doc.state.components.filter(c=>c.type==='netlabel').length`), 1);
    await dragR1(0, 20);                                    // a diagram change regenerates the text
    await wait(async () => new RegExp(`^${RA} N001 out 1k$`, 'm').test(await nlText()) && new RegExp(`^${RB} out 0 2k$`, 'm').test(await nlText()), 'out kept in regenerated text');
    assert.match(await nlText(), /^\* @label LBL\d+ out /m);
    await ev(`${H}.view.svg.focus();${H}.stack.undo();${H}.stack.undo();true`);
    await wait(async () => new RegExp(`^${RA} N001 N002 1k$`, 'm').test(await nlText()), 'undo restores automatic names');
  });
  await step('keyboard only: Tab reaches the editor; Tab leaves it (no trap); diagnostics links are focusable', async () => {
    await resetExample();
    await ev("document.querySelector('#netlist-layout').focus();true");
    await key('Tab', 'Tab', 9);
    assert.equal(await ev("document.activeElement.id"), 'netlist-editor');
    assert.equal(await ev("document.activeElement.shadowRoot.activeElement.classList.contains('cm-content')"), true);
    await key('Tab', 'Tab', 9);
    assert.notEqual(await ev("document.activeElement.id"), 'netlist-editor', 'Tab leaves the editor');
    await ev(`${NL}.editor.focus();true`);
    await key('End', 'End', 35, CTRL);
    await key('ArrowUp', 'ArrowUp', 38);
    await cdp('Input.insertText', {text: 'zz'});
    await wait(async () => (await status()) === 'error', 'error from keyboard typing');
    await ev(`${NL}.editor.focus();true`);
    await key('z', 'KeyZ', 90, CTRL);
    await wait(async () => (await status()) === 'ok', 'undo in the text clears the error');
  });
  const shot = async (path) => { const r = await cdp('Page.captureScreenshot', {format: 'png'}); await writeFile(path, Buffer.from(r.data, 'base64')); };
  // ---- phone layout (EEVL Scripts pattern): 390x844 portrait and 844x390 landscape with touch emulation, then back to desktop ----
  const shotDir = arg('mobile-shots');
  const mshot = async (name) => { if (shotDir) await shot(`${shotDir}/${name}.png`); };
  const setViewport = async (w, h, mobile) => {
    await cdp('Emulation.setDeviceMetricsOverride', {width: w, height: h, deviceScaleFactor: mobile ? 3 : 1, mobile});
    await cdp('Emulation.setTouchEmulationEnabled', {enabled: mobile, maxTouchPoints: 5});
    await sleep(300);
  };
  const touchEv = (type, pts) => cdp('Input.dispatchTouchEvent', {type, touchPoints: pts.map((p, i) => ({x: p.x, y: p.y, id: i + 1}))});
  const tapP = async (p) => { await touchEv('touchStart', [p]); await touchEv('touchEnd', []); await sleep(60); };
  const tapSel = async (sel) => { const r = await rect(sel); assert.ok(r.w > 0 && r.h > 0, sel + ' is not visible'); await tapP({x: r.cx, y: r.cy}); };
  const tapWorld = async (x, y) => tapP(await client(x, y));
  const noOverflow = () => ev('document.documentElement.scrollWidth<=window.innerWidth+1&&document.body.scrollWidth<=window.innerWidth+1');
  const vis = (sel) => ev(`(()=>{const e=document.querySelector(${JSON.stringify(sel)});if(!e)return false;const r=e.getBoundingClientRect(),c=getComputedStyle(e);return r.width>0&&r.height>0&&c.display!=='none'&&c.visibility!=='hidden'})()`);
  const panelOf = () => ev(`document.querySelector('#ce-layout').dataset.panel`);
  const resetExampleEmpty = () => ev(`${H}.stack.transaction('clear',(s)=>{const ids=s.state.components.map((c)=>c.id);if(ids.length)s.removeComponent(ids)});true`);
  await focusEl('#split-left'); await key('ArrowRight', 'ArrowRight', 39); await key('ArrowRight', 'ArrowRight', 39);
  const savedSizes = await ev(`${H}.shell.sizes()`);
  const deskLeft = Math.round((await rect('#panel-components')).w);
  await setViewport(390, 844, true);
  await cdp('Page.reload');
  await wait(() => ev("document.documentElement.dataset.ready==='1'"), 'page ready on phone');
  await sleep(200);

  await ev("document.querySelector('#ltab-parts').click();true");
  await step('phone 390x844: one compact top bar, full-bleed canvas, bottom tab bar, 100dvh, no horizontal overflow, no desktop chrome', async () => {
    assert.ok(await noOverflow(), 'no horizontal overflow');
    const top = await rect('.ce-top'), nav = await rect('.ce-nav'), c = await rect('#canvas'), tb = await rect('.ce-toolbar');
    assert.ok(top.h <= 56, 'top bar compact: ' + top.h);
    assert.ok(c.x === 0 && Math.round(c.w) === 390, 'canvas full-bleed width: ' + c.w);
    assert.ok(Math.abs(nav.y + nav.h - 844) <= 1, 'tab bar sits at the bottom edge');
    assert.ok(Math.abs((await rect('.ce-top')).y) < 1 && c.y >= tb.y + tb.h - 1, 'order: top bar, toolbar, canvas');
    assert.ok(Math.abs(c.y + c.h + nav.h - 844) <= 1, 'canvas fills the area between toolbar and tab bar: ' + (c.y + c.h));
    assert.equal(await ev('getComputedStyle(document.body).overflow'), 'hidden');
    assert.equal(await ev("Math.round(document.body.getBoundingClientRect().height)"), 844, '100dvh');
    assert.equal(await panelOf(), 'canvas');
    for (const sel of ['.ce-foot', '#split-console', '#split-left', '#collapse-left', '#panel-components', '#dock-right', '#panel-workspace', '#ce-prefs']) assert.equal(await vis(sel), false, sel + ' hidden in the canvas view');
    assert.equal(await ev('getComputedStyle(document.querySelector("#canvas .eev-svg")).touchAction'), 'none');
    assert.match(await ev('document.querySelector("meta[name=viewport]").content'), /viewport-fit=cover/);
  });
  await step('phone toolbar: select, wire, eraser and fit stay accessible; zoom and transforms stay hidden', async () => {
    for (const id of ['tool-select', 'tool-wire', 'tool-erase', 'act-fit']) {
      const r = await rect('#' + id);
      assert.ok(r.w >= 40 && r.h >= 44, `${id} ${r.w}x${r.h}`);
      assert.ok(r.x >= 0 && r.x + r.w <= 390, id + ' inside the viewport');
    }
    for (const id of ['act-mirror', 'act-flip-v', 'act-zoom-out', 'act-zoom-in', 'act-example']) assert.equal(await vis('#' + id), false, id + ' not in the bar');
    assert.equal(await ev('document.querySelector("#act-zoom-in").closest("#ce-menu-pop")===null'), true);
    const m = await rect('#ce-menu-btn'); assert.ok(m.w >= 40 && m.h >= 44);
    assert.equal(await attr('#ce-menu-btn', 'aria-haspopup'), 'menu');
  });
  await step('phone tabs: Components, Netlist, Operating point are views of the bottom tab bar (the shared EEVL Scripts tab bar, 5 tabs); one at a time, no overflow, canvas size kept', async () => {
    const c0 = await rect('#canvas');
    const views = {parts: '#palette-body', netlist: '#netlist-body', op: '#dock-right', console: '#panel-console'};   // Components and Netlist are tabs of the same left column
    assert.equal(await ev('document.querySelectorAll(".ce-tab").length'), 5);
    assert.equal(await ev('[...document.querySelectorAll(".ce-tab")].every((t)=>t.classList.contains("ui-tab"))&&document.querySelector(".ce-nav").classList.contains("ui-tabbar")'), true, 'shared tab bar classes');
    assert.ok((await rect('.ce-tab')).h >= 48 && await ev("getComputedStyle(document.querySelector('.ce-nav')).paddingBottom") !== undefined);
    assert.equal(await attr('.ce-nav', 'role'), 'tablist');
    for (const [name, sel] of Object.entries(views)) {
      await tapSel('#tab-' + name);
      assert.equal(await panelOf(), name);
      assert.equal(await attr('#tab-' + name, 'aria-selected'), 'true');
      assert.equal(await attr('#tab-canvas', 'aria-selected'), 'false');
      assert.equal(await vis(sel), true, sel + ' shown');
      for (const other of Object.values(views).filter((x) => x !== sel)) assert.equal(await vis(other), false, other + ' hidden while ' + name);
      assert.equal(await vis('#canvas'), false, 'canvas hidden behind the view');
      const r = await rect(sel); assert.ok(r.w >= 389 && r.x === 0, sel + ' full width');
      assert.ok(await noOverflow(), 'no overflow in ' + name);
      if (arg('screenshot-phone')) { const r = await cdp('Page.captureScreenshot', {format: 'png'}); await writeFile(arg('screenshot-phone') + '-' + name + '.png', Buffer.from(r.data, 'base64')); }
    }
    // keyboard: ArrowRight/Left move between tabs
    await tapSel('#tab-console'); await focusEl('#tab-console'); await key('ArrowRight', 'ArrowRight', 39);
    assert.equal(await panelOf(), 'canvas');
    const c1 = await rect('#canvas');
    assert.deepEqual([c1.w, c1.h], [c0.w, c0.h]);
  });
  await step('phone: dragging after arming a part moves the lifted ghost; lifting places it; the nudge pad shows for a selected component and moves it one grid cell', async () => {
    await resetExampleEmpty();
    await tapSel('#tab-parts');
    const r = await rect('.ce-pal[data-type=resistor]'); await tapP({x: r.cx, y: r.cy});
    assert.equal(await ev(`${H}.view.getTool()`), 'insert');
    {   // the waiting ghost starts high and centred, bold (highlight box), with the Place bar and the pad on screen
      const gb = await ev("(()=>{const r=document.querySelector('.eev-ghost').getBoundingClientRect();return {cx:r.x+r.width/2,cy:r.y+r.height/2}})()"), cv = await rect('#canvas');
      assert.ok(Math.abs(gb.cx - cv.cx) < 24 && gb.cy < cv.y + cv.h * 0.45 && gb.cy > cv.y, 'ghost high and centred: ' + JSON.stringify([gb, cv]));
      assert.equal(await ev("document.querySelector('.eev-ghost').classList.contains('eev-ghost-hot')&&!!document.querySelector('.eev-ghost-box')"), true, 'highlighted');
      assert.equal(await ev("document.querySelector('#placebar').hidden"), false);
    }
    const p0 = await client(200, 200), p1 = await client(300, 200);
    await touchEv('touchStart', [{x: p0.x, y: p0.y + 64}]);
    await touchEv('touchMove', [{x: p1.x, y: p1.y + 64}]);
    const g = await ev(`${H}.view.getGhost()`);
    assert.ok(Math.abs(g.pivot.x - 300) <= 10 && Math.abs(g.pivot.y - 200) <= 10, 'ghost follows the finger, lifted: ' + JSON.stringify(g));
    assert.equal((await state()).components.length, 0, 'nothing placed until the finger lifts');
    await touchEv('touchEnd', []); await sleep(80);
    assert.equal((await state()).components.length, 0, 'lifting only positions the ghost; Place confirms');
    await sleep(400); { const f = await rect('#placebar'); await tapP({x: f.x + 2, y: f.y + 2}); const n = await rect('#nudge'); await tapP({x: n.x + 2, y: n.y + 2}); }   // first touch after new UI shows is swallowed under CDP
    await tapSel('#place-rotate');
    assert.equal((await ev(`${H}.view.getGhost()`)).rotation, 90, 'rotated while still a ghost');
    const gp = (await ev(`${H}.view.getGhost()`)).pivot; await tapSel('#nudge-right');
    assert.equal((await ev(`${H}.view.getGhost()`)).pivot.x, gp.x + 10, 'the pad nudges the ghost one cell');
    assert.equal((await state()).components.length, 0);
    await tapSel('#place-ok'); await sleep(80);
    const s = await state(); assert.equal(s.components.length, 1); assert.equal(s.components[0].rotation, 90, 'placed rotated');
    assert.equal(await ev("document.querySelector('#placebar').hidden"), true, 'bar gone after placing');
    const id = s.components[0].id, pos0 = s.components[0].position;
    assert.equal(await ev("document.querySelector('#nudge').hidden"), false, 'nudge pad visible on the phone with a selected component');
    for (const sel of ['#nudge-up', '#nudge-down', '#nudge-left', '#nudge-right']) { const b = await rect(sel); assert.ok(b.w >= 44 && b.h >= 44, sel); }
    await sleep(400);   // let the freshly shown pad settle (CDP hit-testing)
    // the first touch after the pad appears is swallowed by Chrome under CDP (pointer events arrive, no click): prime it on the pad frame
    { const f = await rect('#nudge'); await tapP({x: f.x + 2, y: f.y + 2}); }
    await tapSel('#nudge-right'); await tapSel('#nudge-down');
    const pos1 = (await state()).components.find((c) => c.id === id).position;
    assert.deepEqual({x: pos1.x - pos0.x, y: pos1.y - pos0.y}, {x: 10, y: 10});
    assert.ok(await noOverflow(), 'no horizontal overflow with the pad');
    assert.equal(await ev(`${H}.view.getTool()`), 'select', 'on the phone a part is armed for ONE placement only');
    // eraser: the trash is replaced by a tool; pick it, then tap components (and wires) to erase them
    assert.equal(await vis('#act-delete'), false, 'no trash button on the phone');
    await tapSel('#tool-erase');
    assert.equal(await ev(`${H}.view.getTool()`), 'erase'); assert.equal(await attr('#tool-erase', 'aria-pressed'), 'true');
    assert.equal(await ev("document.querySelector('#nudge').hidden"), true, 'nudge pad hidden outside the Select tool');
    const cc = await state(), pc = cc.components[0].position;
    const body = await ev(`(()=>{const c=${H}.view.getScene().components.find(c=>c.id==='${id}');return {x:c.bbox.x+c.bbox.w/2,y:c.bbox.y+c.bbox.h/2}})()`);
    void pc; await tapP(await client(body.x, body.y));
    assert.equal((await state()).components.length, 0, 'tapping the component with the eraser removes it');
    assert.equal(await ev(`${H}.view.getTool()`), 'erase', 'the eraser stays active');
    await key('z', 'KeyZ', 90, CTRL);
    assert.equal((await state()).components.length, 1, 'undo restores it');
    await tapSel('#tool-select'); assert.equal(await ev(`${H}.view.getTool()`), 'select');
  });
  await step('phone: palette strip filters; tapping a component arms placement and returns to the canvas; tap places R, V and ground', async () => {
    await resetExampleEmpty();
    for (const [type, x, y] of [['resistor', 250, 100], ['vsource', 100, 110], ['ground', 180, 220]]) {
      await tapSel('#tab-parts');
      assert.equal(await panelOf(), 'parts');
      const r = await rect(`.ce-pal[data-type=${type}]`); assert.ok(r.h >= 60 && r.w >= 60);
      await tapP({x: r.cx, y: r.cy});
      assert.equal(await panelOf(), 'canvas', 'back on the canvas');
      assert.equal(await ev(`${H}.view.getTool()`), 'insert');
      // touch placement: the ghost rides 64 px above the finger, so the finger is put 64 px below the wanted spot
      const c0 = await client(x, y); await tapP({x: c0.x, y: c0.y + 64});
      await sleep(450); { const f = await rect('#placebar'); await tapP({x: f.x + 2, y: f.y + 2}); }
      await tapSel('#place-ok');
    }
    const s = await state(); assert.deepEqual(s.components.map((c) => c.type), ['resistor', 'vsource', 'ground']);
    assert.ok(s.components.every((c) => c.position.x % 10 === 0 && c.position.y % 10 === 0));
    {
      const r0 = s.components[0], want = await ev(`${H}.view.getGhost?.()?.type ?? null`); void want;
      const near = (a, b) => Math.abs(a - b) <= 20;
      assert.ok(near(r0.position.x, 250 - 20) || near(r0.position.x, 250) || near(r0.position.x, 250 - 30), 'resistor landed where the lifted ghost was: ' + JSON.stringify(r0.position));
      assert.ok(near(r0.position.y, 100 - 10) || near(r0.position.y, 100) || near(r0.position.y, 90), 'and not 64 px lower');
    }
    await tapSel('#tool-select');
    assert.equal(await ev(`${H}.view.getTool()`), 'select');
    await tapSel('#tab-parts');
    assert.ok((await rect('#palette-search')).h >= 44 && await ev("parseFloat(getComputedStyle(document.querySelector('#palette-search')).fontSize)>=16"), 'search field is 16px (no iOS zoom)');
    await tapSel('#tab-canvas');
  });
  await step('phone: tap-tap wiring on the canvas (Wire tool), refuses nothing it should accept; one finger pans, two fingers pinch-zoom', async () => {
    const [R, V, G] = (await state()).components.map((c) => c.id);
    await tapSel('#tool-wire');
    assert.equal(await attr('#tool-wire', 'aria-pressed'), 'true');
    const a = await portClient(V, 'plus'), b = await portClient(R, 'a');
    await tapP(a); assert.equal(await ev(`${H}.view.isWiring()`), true);
    await sleep(350);
    await tapP(b);
    assert.equal((await state()).wires.length, 1);
    await tapP(await portClient(R, 'b')); await sleep(350); await tapP(await portClient(G, 'gnd'));
    await tapP(await portClient(V, 'minus')); await sleep(350); await tapP(await portClient(G, 'gnd'));
    assert.equal((await state()).wires.length, 3);
    await tapSel('#tool-select');
    // one-finger pan on empty canvas
    const vb0 = await ev(`${H}.view.svg.getAttribute('viewBox')`).then((v) => v.split(' ').map(Number));
    const cr = await rect('#canvas'), p0 = {x: cr.x + cr.w - 60, y: cr.y + 120};   // top right: the nudge pad lives at the bottom right
    await touchEv('touchStart', [p0]);
    for (let i = 1; i <= 6; i++) await touchEv('touchMove', [{x: p0.x - 8 * i, y: p0.y - 6 * i}]);
    await touchEv('touchEnd', []); await sleep(80);
    const vb1 = (await ev(`${H}.view.svg.getAttribute('viewBox')`)).split(' ').map(Number);
    assert.ok(vb1[0] > vb0[0] && vb1[1] > vb0[1] && Math.abs(vb1[2] - vb0[2]) < 1e-6, 'panned, zoom unchanged: ' + vb0 + ' -> ' + vb1);
    // pinch: two fingers moving apart zoom in
    const mid = {x: cr.cx, y: cr.cy};
    await touchEv('touchStart', [{x: mid.x - 30, y: mid.y}, {x: mid.x + 30, y: mid.y}]);
    for (let i = 1; i <= 6; i++) await touchEv('touchMove', [{x: mid.x - 30 - 12 * i, y: mid.y}, {x: mid.x + 30 + 12 * i, y: mid.y}]);
    await touchEv('touchEnd', []); await sleep(80);
    const vb2 = (await ev(`${H}.view.svg.getAttribute('viewBox')`)).split(' ').map(Number);
    assert.ok(vb2[2] < vb1[2] * 0.7, 'pinch zoomed in: ' + vb1[2] + ' -> ' + vb2[2]);
    assert.equal(await panelOf(), 'canvas'); assert.ok(await noOverflow()); assert.equal(await ev('window.scrollY'), 0, 'page did not scroll');
    await ev(`${H}.view.fit();true`);
  });
  await step('phone: long-press -> Edit parameters opens the inspector as a sheet over the canvas; Apply and Close reachable without scrolling; apply is one undo entry', async () => {
    const R = (await state()).components.find((c) => c.type === 'resistor');
    await ev(`${H}.view.fit();true`);
    const p = await client(R.position.x + 20, R.position.y + 10);
    await touchEv('touchStart', [p]); await sleep(750); await touchEv('touchEnd', []);
    await wait(() => ev("!!document.querySelector('.eev-menu')"), 'long-press menu');
    const item = await rect('.eev-menu-item[data-action=params]'); assert.ok(item.h >= 40, 'menu item touch size');
    await tapP({x: item.cx, y: item.cy});
    await wait(() => ev("!!document.querySelector('.eev-inspector:not([hidden]) input[data-param=value]')"), 'inspector');
    assert.equal(await panelOf(), 'canvas', 'sheet stays over the canvas');
    assert.equal(await attr('#ce-layout', 'data-sheet'), 'open');
    const sheet = await rect('.ce-insp-win'), nav = await rect('.ce-nav'), field = await rect('input[data-param=value]');
    assert.equal(await ev("getComputedStyle(document.querySelector('.ce-insp-win')).position"), 'fixed');
    assert.ok(sheet.y + sheet.h <= nav.y + 1 && sheet.h < 844 * 0.7 && sheet.y > 100, 'sheet above the tab bar, canvas still visible above it');
    for (const sel of ['.eev-inspector button[data-action=apply]', '.eev-actions [data-action=close]', 'input[data-param=value]']) {
      const r = await rect(sel); assert.ok(r.y >= sheet.y - 1 && r.y + r.h <= sheet.y + sheet.h + 1 && r.h >= 44 - 1, sel + ' inside the sheet without scrolling ' + JSON.stringify(r));
    }
    assert.ok(await ev("parseFloat(getComputedStyle(document.querySelector('input[data-param=value]')).fontSize)>=16"), 'field font >= 16px');
    const depth = await ev(`${H}.stack.undoDepth`);
    await tapSel('input[data-param=value]');
    await ev("document.querySelector('input[data-param=value]').select();true");
    await cdp('Input.insertText', {text: '4.7k'});
    await mshot('editor-mobile-inspector');
    await tapSel('.eev-inspector button[data-action=apply]');
    assert.equal(await ev(`${H}.doc.getComponent('${R.id}').params.value`), 4700);
    assert.equal(await ev(`${H}.stack.undoDepth`), depth + 1);
    await tapSel('.eev-actions [data-action=close]');
    assert.equal(await vis('.ce-insp-win'), false, 'sheet closed');
    assert.equal(await attr('#ce-layout', 'data-sheet'), '');
    assert.equal(await ev("document.querySelector('#ce-layout').querySelectorAll('[data-target=inspector]').length"), 0, 'no Inspector tab');
  });
  await step('phone: tapping a component shows a Properties button right below that opens the inspector (no long press, no menu)', async () => {
    const R = (await state()).components.find((c) => c.type === 'resistor');
    await ev(`${H}.view.fit();true`);
    const p = await client(R.position.x + 20, R.position.y + 10);
    await tapP(p);
    await wait(() => vis('#propbar'), 'properties button');
    const b = await rect('#prop-open'); assert.ok(b.h >= 40, 'touch size');
    await tapSel('#prop-open');
    await wait(() => ev("!!document.querySelector('.eev-inspector:not([hidden]) input[data-param=value]')"), 'inspector from the button');
    assert.equal(await vis('#propbar'), false, 'the button gives way to the sheet');
    await tapSel('.eev-actions [data-action=close]');
  });
  await step('phone: long-press a component -> Copy / Duplicate, long-press the empty canvas -> Paste (touch-sized menu items, one undo entry each)', async () => {
    await ev(`${H}.view.setTool('select');${H}.view.fit();true`); await sleep(100);
    const count = async () => (await state()).components.length;
    const n0 = await count(), R = (await state()).components.find((c) => c.type === 'resistor');
    const p = await client(R.position.x + 20, R.position.y + 10);
    await touchEv('touchStart', [p]); await sleep(750); await touchEv('touchEnd', []);
    await wait(() => ev("!!document.querySelector('.eev-menu')"), 'long-press menu on a component');
    const acts = JSON.parse(await ev("JSON.stringify([...document.querySelectorAll('.eev-menu-item:not([disabled])')].map(b=>b.dataset.action))"));
    assert.ok(acts.includes('copy') && acts.includes('duplicate'), acts.join());
    const dup = await rect('.eev-menu-item[data-action=duplicate]'); assert.ok(dup.h >= 40, 'touch size ' + dup.h);
    const d0 = await ev(`${H}.stack.undoDepth`);
    await tapP({x: dup.cx, y: dup.cy}); await sleep(150);
    assert.equal(await count(), n0 + 1, 'duplicate adds the copy'); assert.equal(await ev(`${H}.stack.undoDepth`), d0 + 1);
    // the clipboard now holds the component: the empty canvas menu offers Paste
    const sv = await ev(`(()=>{const r=${H}.view.svg.getBoundingClientRect();return {x:r.x+10,y:r.y+10}})()`), empty = sv;
    await touchEv('touchStart', [empty]); await sleep(750); await touchEv('touchEnd', []);
    await wait(() => ev("!!document.querySelector('.eev-menu')"), 'long-press menu on the canvas');
    const paste = await rect('.eev-menu-item[data-action=paste]'); assert.ok(paste.h >= 40);
    assert.equal(await ev("document.querySelector('.eev-menu-item[data-action=paste]').disabled"), false, 'Paste enabled');
    await tapP({x: paste.cx, y: paste.cy}); await sleep(150);
    assert.equal(await count(), n0 + 2, 'paste adds another copy');
    await ev(`${H}.stack.undo();${H}.stack.undo();true`); assert.equal(await count(), n0);
  });
  await step('phone: netlist view edits the text (CodeMirror >= 16px) and the diagram follows', async () => {
    await tapSel('#tab-netlist');
    const nlBox = await rect('#netlist-editor'); assert.ok(nlBox.w >= 360 && nlBox.h >= 160, JSON.stringify(nlBox));
    assert.ok(await ev("parseFloat(getComputedStyle(document.querySelector('#netlist-editor').shadowRoot.querySelector('.cm-content')).fontSize)>=16"), 'CodeMirror font >= 16px');
    const R = (await state()).components.find((c) => c.type === 'resistor').id;
    await mshot('editor-mobile-netlist');
    await nlReplace(new RegExp('^' + R + ' '), '4.7k', '3.3k');
    await wait(async () => (await ev(`${H}.doc.getComponent('${R}').params.value`)) === 3300, 'text -> diagram on the phone');
    assert.ok(await noOverflow());
    await tapSel('#tab-canvas');
  });
  await step('phone overflow menu: undo and redo, settings, Escape and focus', async () => {
    await tapSel('#ce-menu-btn');
    assert.equal(await attr('#ce-menu-btn', 'aria-expanded'), 'true');
    const pop = await rect('#ce-menu-pop'); assert.ok(pop.x >= 0 && pop.x + pop.w <= 390 && pop.y + pop.h <= 844);
    for (const id of ['act-undo','act-redo']) { const r=await rect('#'+id); assert.ok(r.w > 0 && r.h >= 40, id); }
    for (const id of ['act-mirror','act-flip-v','act-zoom-out','act-zoom-in']) assert.equal(await vis('#'+id), false, id);
    await key('Escape', 'Escape', 27);
    assert.equal(await attr('#ce-menu-btn', 'aria-expanded'), 'false');
    assert.equal(await ev('document.activeElement.id'), 'ce-menu-btn');
    await ev("document.querySelector('.canvas-settings > button').click();true");
    assert.equal(await ev("document.querySelector('.canvas-settings-pop').hidden"), false);
    await ev("(()=>{const s=document.querySelector('#language');s.value='es';s.dispatchEvent(new Event('change',{bubbles:true}))})()");
    assert.equal(await ev("document.querySelector('#tab-parts').textContent"), 'Piezas');
    await ev("(()=>{const s=document.querySelector('#language');s.value='en';s.dispatchEvent(new Event('change',{bubbles:true}))})()");
    assert.equal(await ev("document.querySelector('#tab-parts').textContent"), 'Parts');
    await ev("(()=>{const s=document.querySelector('#theme');s.value='dark';s.dispatchEvent(new Event('change',{bubbles:true}))})()");
    assert.equal(await ev('document.documentElement.dataset.theme'), 'dark');
    await ev("(()=>{const s=document.querySelector('#theme');s.value='light';s.dispatchEvent(new Event('change',{bubbles:true}));document.querySelector('.canvas-settings > button').click()})()");
  });
  await step('phone screenshots: canvas with the example, Components', async () => {
    await ev(`${H}.view.fit();${H}.view.selectComponents([]);true`); await sleep(150);
    await mshot('editor-mobile-canvas');
    await tapSel('#tab-parts'); await sleep(100);
    await mshot('editor-mobile-components');
    await tapSel('#tab-canvas');
  });
  await step('phone landscape 844x390: same layout, canvas still usable, inspector sheet docks to the right with Apply/Close visible', async () => {
    await setViewport(844, 390, true);
    assert.ok(await noOverflow(), 'no horizontal overflow');
    const nav = await rect('.ce-nav'), c = await rect('#canvas'), top = await rect('.ce-top');
    assert.ok(Math.abs(nav.y + nav.h - 390) <= 1 && nav.h <= 48, 'tab bar at the bottom');
    assert.ok(c.w >= 843 && c.h >= 170, 'canvas ' + c.w + 'x' + c.h);
    assert.ok(top.h <= 52);
    for (const id of ['tool-select', 'tool-wire', 'tool-erase', 'act-fit']) { const r = await rect('#' + id); assert.ok(r.w >= 40 && r.h >= 44 && r.y + r.h <= 390, id); }
    await ev(`${H}.view.fit();${H}.view.editParams('${(await state()).components.find((x) => x.type === 'resistor').id}');true`);
    await wait(() => ev("!!document.querySelector('.eev-inspector:not([hidden]) input[data-param=value]')"), 'inspector (landscape)');
    const sh = await rect('.ce-insp-win'); assert.ok(sh.x >= 844 * 0.4 && sh.x + sh.w <= 845 && sh.h >= 300, 'docked right: ' + JSON.stringify(sh));
    for (const sel of ['.eev-inspector button[data-action=apply]', '.eev-actions [data-action=close]']) { const r = await rect(sel); assert.ok(r.y >= sh.y && r.y + r.h <= sh.y + sh.h + 1 && r.x >= sh.x, sel + ' reachable: ' + JSON.stringify(r)); }
    await mshot('editor-mobile-landscape');
    await tapSel('.eev-actions [data-action=close]');
    assert.equal(await vis('.ce-insp-win'), false);
    for (const t of ['parts', 'netlist', 'op']) { await tapSel('#tab-' + t); assert.equal(await panelOf(), t); assert.ok(await noOverflow(), t); }
    await tapSel('#tab-canvas');
  });
  await step('back to 1366x900 desktop without reload: desktop layout and saved panel sizes return, controls go home', async () => {
    await setViewport(1366, 900, false);
    assert.equal(await vis('.ce-nav'), false); assert.equal(await vis('#ce-menu-btn'), true);
    assert.equal(await ev("!!document.querySelector('.canvas-settings #ce-prefs #language') && !!document.querySelector('.canvas-settings #ce-prefs #theme')"), true);
    for (const id of ['tool-select','tool-wire','tool-erase','tool-drawing','sim-config','run-op']) assert.equal(await vis('#'+id), true, id);
    await ev(`${H}.view.setSelection([]);true`); await sleep(100);   // rotate / mirror / flip are offered only while placing or with a selection
    for (const id of ['act-mirror','act-flip-v','act-zoom-out','act-zoom-in']) assert.equal(await vis('#'+id), false, id);
    for (const sel of ['#panel-components', '#dock-right', '#panel-workspace', '#split-left', '#split-right', '.ce-foot']) assert.equal(await vis(sel), true, sel + ' visible on desktop');
    assert.equal(Math.round((await rect('#panel-components')).w), deskLeft, 'saved Components width');
    assert.deepEqual(await ev(`${H}.shell.sizes()`), savedSizes);
    const r = await rect('#panel-components'), c = await rect('#canvas'), d = await rect('#dock-right');
    assert.ok(r.x < c.x && c.x < d.x, 'three columns');
    assert.equal(await attr('#ce-layout', 'data-sheet'), '');
    assert.ok(await ev("document.documentElement.scrollWidth<=window.innerWidth+1"));
  });
  await step('MOSFET + op-amp: placed from the palette types, drawn as vector symbols, wired and solved (common source, triode analytic)', async () => {
    await resetFresh();
    const A = (t, x, y, params = {}) => ev(`${H}.stack.addComponent({type:${JSON.stringify(t)},position:{x:${x},y:${y}},params:${JSON.stringify(params)}});true`);
    await A('vsource', 60, 120, {dc: 5}); await A('resistor', 160, 60, {value: 10000}); await A('n_channel_e_mosfet_transistor', 260, 140);
    await A('vsource', 60, 260, {dc: 2}); await A('ground', 100, 360); await A('opamp_no_power', 420, 140, {gain: 10}); await A('resistor', 520, 200, {value: 1000});
    const P2 = (c, p) => `{componentId:${JSON.stringify(c)},portId:${JSON.stringify(p)}}`;
    const W = (a, b) => ev(`${H}.stack.addWire({from:${a},to:${b}});true`);
    await W(P2('V1', 'plus'), P2('R1', 'a')); await W(P2('R1', 'b'), P2('M1', 'top1')); await W(P2('V2', 'plus'), P2('M1', 'left1'));
    await W(P2('M1', 'bottom1'), P2('GND1', 'gnd')); await W(P2('V1', 'minus'), P2('GND1', 'gnd')); await W(P2('V2', 'minus'), P2('GND1', 'gnd'));
    await W(P2('R1', 'b'), P2('E1', 'left1')); await W(P2('E1', 'left2'), P2('GND1', 'gnd')); await W(P2('E1', 'right1'), P2('R2', 'a')); await W(P2('R2', 'b'), P2('GND1', 'gnd'));
    await ev(`${H}.view.fit();true`); await sleep(150);
    const kinds = await ev("[...document.querySelectorAll('.eev-comp[data-type=n_channel_e_mosfet_transistor] path,.eev-comp[data-type=opamp_no_power] path')].length");
    assert.ok(kinds >= 6, 'vector symbols drawn as paths: ' + kinds);
    assert.equal(await ev("document.querySelectorAll('.eev-comp[data-type=opamp_no_power] image,.eev-comp[data-type=n_channel_e_mosfet_transistor] image').length"), 0, 'no <image> for simulatable symbols');
    await ev("document.querySelector('#run-op').click();true");
    await wait(() => ev("document.querySelector('#op-result').dataset.result!==undefined||!!document.querySelector('#op-result .ce-err')"), 'op result');
    const v = JSON.parse((await ev("document.querySelector('#op-result').dataset.result||'null'")) ?? 'null');
    assert.ok(v, 'OP solved: ' + await ev("document.querySelector('#op-result').textContent"));
    const vd = Object.values(v).find((x) => Math.abs(x - (11 - Math.sqrt(21)) / 10) < 1e-6);
    assert.ok(vd !== undefined, 'drain voltage is the triode analytic solution: ' + JSON.stringify(v));
    assert.ok(Object.values(v).some((x) => Math.abs(x - 10 * vd) < 1e-5), 'op-amp output = gain x input');
  });
  await step('BJT: NPN and PNP drawn as vector symbols, fixed-bias stage solved (Ic = BF Ib)', async () => {
    await resetFresh();
    const A = (t, x, y, params = {}) => ev(`${H}.stack.addComponent({type:${JSON.stringify(t)},position:{x:${x},y:${y}},params:${JSON.stringify(params)}});true`);
    await A('vsource', 60, 120, {dc: 10}); await A('resistor', 160, 60, {value: 930000}); await A('resistor', 260, 60, {value: 2000});
    await A('npn_bipolar_transistor', 260, 180); await A('ground', 100, 340); await A('pnp_bipolar_transistor', 420, 180);
    const P2 = (c, p) => `{componentId:${JSON.stringify(c)},portId:${JSON.stringify(p)}}`;
    const W = (a, b) => ev(`${H}.stack.addWire({from:${a},to:${b}});true`);
    await W(P2('V1', 'plus'), P2('R1', 'a')); await W(P2('V1', 'plus'), P2('R2', 'a')); await W(P2('R1', 'b'), P2('Q1', 'left1')); await W(P2('R2', 'b'), P2('Q1', 'top1'));
    await W(P2('Q1', 'bottom1'), P2('GND1', 'gnd')); await W(P2('V1', 'minus'), P2('GND1', 'gnd'));
    await ev(`${H}.view.fit();true`); await sleep(150);
    assert.ok(await ev("document.querySelectorAll('.eev-comp[data-type=npn_bipolar_transistor] circle,.eev-comp[data-type=pnp_bipolar_transistor] circle').length") >= 2, 'BJT bodies drawn as circles');
    assert.equal(await ev("document.querySelectorAll('.eev-comp[data-type=npn_bipolar_transistor] image,.eev-comp[data-type=pnp_bipolar_transistor] image').length"), 0);
    // the unconnected PNP is left floating on purpose: removing it keeps the OP solvable
    await ev(`${H}.stack.removeComponent('Q2');true`);
    await ev("document.querySelector('#run-op').click();true");
    await wait(() => ev("document.querySelector('#op-result').dataset.result!==undefined||!!document.querySelector('#op-result .ce-err')"), 'op result');
    const v = JSON.parse((await ev("document.querySelector('#op-result').dataset.result||'null'")) ?? 'null');
    assert.ok(v, 'OP solved: ' + await ev("document.querySelector('#op-result').textContent"));
    const vals = Object.values(v), vb = vals.find((x) => x > 0.6 && x < 0.72), vc = vals.find((x) => x > 1 && x < 9.5);
    assert.ok(vb !== undefined && vc !== undefined, JSON.stringify(v));
    const ib = (10 - vb) / 930000, ic = (10 - vc) / 2000;
    assert.ok(Math.abs(ic / ib - 100) < 1.5, 'Ic/Ib ~ BF: ' + ic / ib);
  });
  await step('BJT model selector follows the source inspector and preserves values when saved and reopened', async () => {
    await resetFresh();
    assert.equal(await ev(`${H}.openExample('bjt-bias').ok`), true);
    const field = (name) => `document.querySelector('.eev-inspector:not([hidden]) [data-param="${name}"]')`;
    const model = field('bjtModel');
    const source = field('mode');
    const params = () => ev(`${H}.doc.getComponent('Q1').params`);
    const apply = "document.querySelector('.eev-inspector:not([hidden]) button[data-action=apply]').click()";
    const enter = (name, value) => ev(`(() => {
      const input = ${field(name)};
      input.value = ${JSON.stringify(value)};
      input.dispatchEvent(new Event('input', {bubbles: true}));
    })()`);
    const shape = (selector) => ev(`(() => {
      const select = ${selector};
      return [select.tagName, select.parentElement.className, select.closest('.eev-field').className];
    })()`);
    const visible = (names) => ev(`[
      ${names.map((name) => `!${field(name)}.closest('.eev-field').hidden`).join(',')}
    ]`).then((flags) => names.filter((_, index) => flags[index]));
    const checkFields = async (active) => {
      assert.deepEqual(await visible(['is', 'bf', 'br']), ['is', 'bf', 'br']);
      assert.deepEqual(await visible(['vaf', 'var', 'ikf', 'ikr', 'cje', 'tf']), active);
    };

    await ev(`${H}.view.editParams('V1')`);
    const sourceShape = await shape(source);
    await ev(`${H}.view.editParams('Q1')`);
    assert.deepEqual(await shape(model), sourceShape);
    assert.equal(await ev(`${model}.labels[0].textContent`), 'Modeling level');
    assert.deepEqual((await ev(`[...${model}.options].map(o => o.value)`)).slice(0,2), ['ebers-moll', 'gummel-poon']);
    assert.equal(await ev(`${model}.value`), 'ebers-moll');
    await checkFields(['cje', 'tf']);
    await enter('cje', '2p');
    await ev(apply);

    await ev(`${H}.view.editParams('Q1');${model}.focus()`);
    assert.equal(await ev(`${model} === document.activeElement`), true);
    await key('ArrowDown', 'ArrowDown', 40);
    assert.equal(await ev(`${model}.value`), 'gummel-poon');
    await checkFields(['vaf', 'var', 'ikf', 'ikr', 'cje', 'tf']);
    assert.equal((await params()).bjtModel, 'gummel-poon', 'the model level (a list) applies at once; typed fields still wait for Apply');
    await enter('vaf', '75');
    await ev(apply);
    assert.equal((await params()).bjtModel, 'gummel-poon');
    assert.equal((await params()).vaf, 75);

    const saved = await saveAsText();
    assert.match(saved, /^\.model Q1_m NPN\(LEVEL=1 .*VAF=75 .*CJE=2p\)$/m);
    await resetFresh();
    await ev(`(() => {
      const transfer = new DataTransfer();
      transfer.items.add(new File([${JSON.stringify(saved)}], 'bjt-model.cir', {type: 'text/plain'}));
      const input = document.querySelector('#file-input');
      input.files = transfer.files;
      input.dispatchEvent(new Event('change', {bubbles: true}));
    })()`);
    await wait(() => ev(`${H}.doc.getComponent('Q1')?.params.bjtModel === 'gummel-poon'`), 'saved BJT opened');
    assert.equal((await params()).vaf, 75);
    await ev(`${H}.view.editParams('Q1');${model}.focus()`);
    await key('Home', 'Home', 36);
    await checkFields(['cje', 'tf']);
    assert.equal(await ev(`${field('cje')}.value`), '2p');
    await ev(apply);
    assert.equal((await params()).bjtModel, 'ebers-moll');
    assert.equal((await params()).vaf, 75);
  });
  await step('Grounded DC + meters: one-pin source (T / circle), the circle sticks for the next ones, readings beside the meters, letters stay upright when rotated', async () => {
    await resetFresh();
    const A = (t, x, y, extra = '') => ev(`${H}.stack.addComponent({type:${JSON.stringify(t)},position:{x:${x},y:${y}}${extra}});true`);
    const P2 = (c, p) => `{componentId:${JSON.stringify(c)},portId:${JSON.stringify(p)}}`;
    const W = (a, b) => ev(`${H}.stack.addWire({from:${a},to:${b}});true`);
    await A('vgnd', 60, 160); await A('resistor', 140, 160); await A('ammeter', 240, 160); await A('resistor', 340, 160); await A('ground', 420, 220);
    await A('voltmeter', 200, 60); await A('voltmeter', 380, 60, ',rotation:90,params:{symbolStyle:"differential"}');   // one voltmeter type: grounded (default) and differential
    const ids = JSON.parse(await ev(`JSON.stringify(${H}.doc.state.components.map(c=>c.id))`));
    assert.deepEqual(ids.slice(0, 3), ['V1', 'R1', 'VAM1'], 'meters get their own name series: ' + ids);
    await W(P2('V1', 'p'), P2('R1', 'a')); await W(P2('R1', 'b'), P2('VAM1', 'p')); await W(P2('VAM1', 'n'), P2('R2', 'a')); await W(P2('R2', 'b'), P2('GND1', 'gnd'));
    await W(P2('RVM1', 'p'), P2('R1', 'b')); await W(P2('RVM2', 'p'), P2('R2', 'a')); await W(P2('RVM2', 'n'), P2('R2', 'b'));
    await ev(`${H}.view.fit();true`); await sleep(200);
    const net = await ev(`${H}.getNetlist()`);
    assert.match(net, /^V1 \S+ 0 DC 12$/m); assert.match(net, /^VAM1 \S+ \S+ DC 0$/m); assert.match(net, /^RVM1 \S+ 0 1t$/m); assert.match(net, /^RVM2 \S+ \S+ 1t$/m); assert.match(net, /^\* @kind V1 vgnd$/m);
    // the small circle by default; the T (chosen in the properties) is kept for the next ones
    assert.equal(await ev("document.querySelectorAll('.eev-comp[data-type=vgnd] circle').length"), 1, 'circle figure');
    await ev(`${H}.stack.setParam('V1','style','tee');true`); await sleep(80);
    assert.equal(await ev("document.querySelectorAll('.eev-comp[data-type=vgnd] circle').length"), 0, 'T figure');
    assert.match(await ev(`${H}.getNetlist()`), /^\* @kind V1 vgnd style=tee$/m);
    await ev(`${H}.view.setTool('insert',{type:'vgnd',keep:false});true`); await sleep(80);
    assert.equal((await ev(`${H}.view.getGhost()`)).type, 'vgnd');
    assert.equal(await ev("document.querySelectorAll('.eev-ghost circle').length"), 0, 'the ghost already has the chosen figure (T)');
    await ev(`${H}.view.setTool('select');true`);
    // readings on the meters after the operating point
    await ev("document.querySelector('#run-op').click();true");
    await wait(() => ev("[...document.querySelectorAll('.eev-label')].some(l=>l.textContent==='6mA')"), 'meter readings');
    const texts = JSON.parse(await ev("JSON.stringify([...document.querySelectorAll('.eev-label')].map(l=>l.textContent))"));
    assert.ok(texts.includes('6mA') && texts.filter((t) => t === '6V').length >= 2 && texts.includes('V1') && texts.includes('12 V'), JSON.stringify(texts));   // the source shows name and value like any component
    await ev(`${H}.stack.setParam('R1','value',2000);true`); await sleep(120);
    assert.ok(!JSON.parse(await ev("JSON.stringify([...document.querySelectorAll('.eev-label')].map(l=>l.textContent))")).includes('6mA'), 'an edit clears the readings');
    await ev("document.querySelector('#run-op').click();true");
    await wait(() => ev("[...document.querySelectorAll('.eev-label')].some(l=>l.textContent==='4mA')"), 'new readings');
    // the letters never rotate: the voltmeter is turned 90 degrees and its V keeps an identity-like screen matrix
    const m = JSON.parse(await ev("(()=>{const t=document.querySelector('.eev-comp[data-id=RVM2] text[data-role=letter]');const c=t.getScreenCTM();return JSON.stringify({a:c.a,b:c.b,c:c.c,d:c.d})})()"));
    assert.ok(m.a > 0 && m.d > 0 && Math.abs(m.b) < 1e-6 && Math.abs(m.c) < 1e-6, 'upright letter: ' + JSON.stringify(m));
    // AC / transient: the figure holds the meters' signals, voltages and currents in separate figures
    await ev("document.querySelector('#sim-config').click();true"); await sleep(120);
    await ev("(()=>{const s=document.querySelector('#sim-type');s.value='tran';s.dispatchEvent(new Event('change'));true})()");
    await ev("document.querySelector('#sim-done').click();document.querySelector('#run-op').click();true");
    await wait(() => ev("JSON.parse(document.querySelector('#an-status').dataset.result||'null')?.signals?.length>0"), 'transient run');
    const sig = JSON.parse(await ev("document.querySelector('#an-status').dataset.result")).signals;
    assert.deepEqual([...sig].sort(), ['RVM1', 'RVM2', 'VAM1'], 'signals are the meters');
    if (arg('screenshot-meters')) await shot(arg('screenshot-meters'));
  });
  await step('Controlled sources (pin u): voltage and current sources controlled by the node voltage on u, diamonds from the shared symbol, @kind in the netlist, solved with meter readings', async () => {
    await resetFresh();
    const A = (t, x, y, extra = '') => ev(`${H}.stack.addComponent({type:${JSON.stringify(t)},position:{x:${x},y:${y}}${extra}});true`);
    const P2 = (c, p) => `{componentId:${JSON.stringify(c)},portId:${JSON.stringify(p)}}`;
    const W = (a, b) => ev(`${H}.stack.addWire({from:${a},to:${b}});true`);
    await A('vgnd', 40, 200); await A('vcontrolled', 160, 120); await A('resistor', 300, 140); await A('icontrolled', 160, 300); await A('resistor', 300, 330); await A('ground', 40, 420);
    await A('voltmeter', 420, 120); await A('voltmeter', 420, 300);   // grounded voltmeters (the default)
    const ids = JSON.parse(await ev(`JSON.stringify(${H}.doc.state.components.map(c=>c.id))`));
    assert.deepEqual(ids.slice(0, 6), ['V1', 'E1', 'R1', 'G1', 'R2', 'GND1'], ids.join());
    await ev(`${H}.stack.setParam('E1','gain',2);${H}.stack.setParam('G1','gain',1e-3);true`);
    await W(P2('V1', 'p'), P2('E1', 'u')); await W(P2('E1', 'n'), P2('GND1', 'gnd')); await W(P2('E1', 'p'), P2('R1', 'a')); await W(P2('R1', 'b'), P2('GND1', 'gnd'));
    await W(P2('V1', 'p'), P2('G1', 'u')); await W(P2('G1', 'p'), P2('GND1', 'gnd')); await W(P2('G1', 'n'), P2('R2', 'a')); await W(P2('R2', 'b'), P2('GND1', 'gnd'));
    await W(P2('RVM1', 'p'), P2('E1', 'p')); await W(P2('RVM2', 'p'), P2('G1', 'n'));
    await ev(`${H}.view.fit();true`); await sleep(200);
    const net = await ev(`${H}.getNetlist()`);
    assert.match(net, /^E1 \S+ 0 \S+ 0 2$/m); assert.match(net, /^G1 0 \S+ \S+ 0 1m$/m); assert.match(net, /^\* @kind E1 vcontrolled$/m);
    assert.equal(await ev("document.querySelectorAll('.eev-comp[data-type=vcontrolled] path').length>0&&document.querySelectorAll('.eev-comp[data-type=icontrolled] path').length>0"), true, 'diamond symbols');
    await ev("(()=>{const s=document.querySelector('#sim-type');s.value='op';s.dispatchEvent(new Event('change'));document.querySelector('#run-op').click();true})()");
    try { await wait(() => ev("[...document.querySelectorAll('.eev-label')].some(l=>l.textContent==='24V')"), 'E reading', 6000); }
    catch (e) { throw new Error(e.message + ' :: ' + await ev("[...document.querySelectorAll('.eev-label')].map(l=>l.textContent)+' | '+document.body.innerText.slice(-400).replace(/\\n/g,' / ')")); }
    const texts = JSON.parse(await ev("JSON.stringify([...document.querySelectorAll('.eev-label')].map(l=>l.textContent))"));
    assert.ok(texts.filter((t) => t === '12V').length >= 1 && texts.includes('V1') && texts.includes('24V'), JSON.stringify(texts));   // V1 itself, the G load (12 mA x 1 k) and the E output
    // text round trip: re-applying the netlist text keeps both sources, the pin style and the gains
    const pick = `JSON.stringify(${H}.doc.state.components.filter(c=>c.type==='vcontrolled'||c.type==='icontrolled').map(c=>[c.id,c.type,c.params]))`;
    const before = JSON.parse(await ev(pick));
    const r = await ev(`${H}.openNetlistText(${H}.getNetlist(),'rt.cir')`); assert.equal(r.ok, true);
    assert.deepEqual(JSON.parse(await ev(pick)), before);
    if (arg('screenshot-controlled')) await shot(arg('screenshot-controlled'));
  });
  await step('Controlled sources (written signal): the gain and the ammeter name beside the diamond, F straight on the ammeter, solved with the meter reading', async () => {
    await resetFresh();
    const A = (t, x, y, extra = '') => ev(`${H}.stack.addComponent({type:${JSON.stringify(t)},position:{x:${x},y:${y}}${extra}});true`);
    const P2 = (c, p) => `{componentId:${JSON.stringify(c)},portId:${JSON.stringify(p)}}`;
    const W = (a, b) => ev(`${H}.stack.addWire({from:${a},to:${b}});true`);
    await A('vsource', 40, 120); await A('resistor', 140, 100); await A('ammeter', 260, 200, ",params:{symbolStyle:'arrow',name:'ia'}"); await A('ground', 40, 420);
    await A('icontrolled', 400, 120, ",params:{symbolStyle:'name',signal:'ia',gain:2}"); await A('resistor', 520, 220); await A('voltmeter', 620, 260);
    await W(P2('V1', 'plus'), P2('R1', 'a')); await W(P2('R1', 'b'), P2('VAM1', 'p')); await W(P2('VAM1', 'n'), P2('GND1', 'gnd')); await W(P2('V1', 'minus'), P2('GND1', 'gnd'));
    await W(P2('G1', 'p'), P2('GND1', 'gnd')); await W(P2('G1', 'n'), P2('R2', 'a')); await W(P2('R2', 'b'), P2('GND1', 'gnd')); await W(P2('RVM1', 'p'), P2('R2', 'a'));
    await ev(`${H}.view.fit();true`); await sleep(200);
    const net = await ev(`${H}.getNetlist()`);
    assert.match(net, /^FG1 0 \S+ VAM1 2$/m); assert.match(net, /^\* @kind G1 icontrolled style=name signal=ia$/m);
    assert.equal(await ev("[...document.querySelectorAll('.eev-comp[data-type=icontrolled] text')].some(t=>t.textContent==='2 ia')"), true, 'gain and signal written beside the diamond (a space only)');
    await ev("(()=>{const s=document.querySelector('#sim-type');s.value='op';s.dispatchEvent(new Event('change'));document.querySelector('#run-op').click();true})()");
    await wait(() => ev("[...document.querySelectorAll('.eev-label')].some(l=>l.textContent==='24V')"), 'F reading', 8000);   // 12 mA through the ammeter; 2 x 12 mA through 1 k
    const r = await ev(`${H}.openNetlistText(${H}.getNetlist(),'rt.cir')`); assert.equal(r.ok, true);
    assert.deepEqual(JSON.parse(await ev(`JSON.stringify(${H}.doc.state.components.filter(c=>c.type==='icontrolled').map(c=>[c.params.symbolStyle,c.params.signal,c.params.gain]))`)), [['name', 'ia', 2]]);
  });
  await step('Labels layout: a vertical component stacks name / value / shown parameters at its side, the checkboxes sit beside the fields, the position selector moves them', async () => {
    await resetFresh();
    await ev(`${H}.stack.addComponent({type:'capacitor',position:{x:200,y:200}});true`);
    await ev(`${H}.stack.setParam('C1','ic','0');${H}.stack.setDisplay('C1',{params:{ic:true}});true`); await sleep(150);
    const readLabels = async () => JSON.parse(await ev("JSON.stringify([...document.querySelectorAll('.eev-label')].map(l=>[l.textContent,l.getAttribute('data-side'),+l.getAttribute('y')]))"));
    const flat = await readLabels();   // horizontal: name and value share a line, the next item starts a new one
    assert.deepEqual(flat.map((l) => l[0]), ['C1', '1e-5 F', 'ic=0']);
    await ev(`${H}.stack.rotate('C1',90);true`); await sleep(150);
    const lines = await readLabels();
    assert.deepEqual(lines.map((l) => l[0]), ['C1', '1e-5 F', 'ic=0']);
    assert.ok(lines.length === 3 && lines[0][2] < lines[1][2] && lines[1][2] < lines[2][2] && new Set(lines.map((l) => l[1])).size === 1, JSON.stringify(lines));
    await ev(`${H}.stack.setDisplay('C1',{pos:'left'});true`); await sleep(150);
    assert.deepEqual(JSON.parse(await ev("JSON.stringify([...new Set([...document.querySelectorAll('.eev-label')].map(l=>l.getAttribute('data-side')))])")), ['left']);
    await ev(`${H}.view.inspector.show('C1');true`); await sleep(200);
    // no checkboxes at the bottom: name and value checkboxes live inside their field line
    assert.equal(await ev("!!document.querySelector('.eev-inspector .eev-input-line [data-field=show-name]')&&!!document.querySelector('.eev-inspector .eev-input-line [data-field=show-value]')&&!document.querySelector('.eev-inspector .eev-check [data-field=show-name]')"), true);
    assert.equal(await ev("document.querySelector('.eev-inspector [data-field=label-pos]').value"), 'left');
  });
  await step('Transformer: number of windings (2-6) from a list, configuration mode list, invert polarity, wires follow the conversion', async () => {
    await setViewport(1366, 900, false);
    await resetFresh();
    await ev(`${H}.stack.addComponent({type:'transformer',position:{x:200,y:200}});${H}.stack.addComponent({type:'resistor',position:{x:420,y:200}});true`);
    await ev(`${H}.stack.addWire({from:{componentId:'K1',portId:'s1'},to:{componentId:'R1',portId:'a'}});true`);
    await ev(`${H}.view.selectComponents(['K1']);${H}.view.inspector.show('K1');true`); await sleep(250);
    // ONE menu (button + list) with a miniature and a name per kind: transformer 2-6 windings, 2-4 separate coupled inductors, common-mode choke
    const menu = JSON.parse(await ev("JSON.stringify([...document.querySelectorAll('.eev-inspector .eev-kind-item')].map(b=>[b.dataset.choice,b.querySelectorAll('svg path,svg circle').length>0,b.getAttribute('aria-selected'),b.textContent.trim()]))"));
    assert.deepEqual(menu.map((x) => x[0]), ['t:transformer', 't:transformer3', 't:transformer4', 't:transformer5', 't:transformer6', 's:2', 's:3', 's:4', 'choke']);
    assert.ok(menu.every((x) => x[1]), 'every kind has a drawn miniature'); assert.deepEqual(menu.map((x) => x[2]), ['true', 'false', 'false', 'false', 'false', 'false', 'false', 'false', 'false']);
    assert.ok(menu.every((x) => x[3].length > 3), 'every kind has its name');
    assert.equal(await ev("document.querySelector('.eev-inspector .eev-kind-list').hidden"), true, 'the list opens on demand');
    await ev("document.querySelector('.eev-inspector .eev-kind-btn').click();true"); await sleep(100);
    assert.equal(await ev("document.querySelector('.eev-inspector .eev-kind-list').hidden"), false);
    await ev("document.querySelector('.eev-inspector .eev-kind-item[data-choice=\"t:transformer3\"]').click();true"); await sleep(250);
    assert.equal(await ev(`${H}.doc.getComponent('K1').type`), 'transformer3');
    assert.equal(await ev("document.querySelector('.eev-inspector .eev-kind-item[data-choice=\"t:transformer3\"]').getAttribute('aria-selected')"), 'true');
    await ev("document.querySelector('.eev-inspector .eev-kind-item[data-choice=\"t:transformer\"]').click();true"); await sleep(250);
    assert.equal(await ev(`${H}.doc.getComponent('K1').type`), 'transformer');
    // configuration mode: the leakage / magnetizing fields replace the inductances
    const fld = (n) => `document.querySelector('.eev-inspector input[data-param=${n}]')`;
    const setField = (n, v) => ev(`(()=>{const i=${fld(n)};i.value=${JSON.stringify(v)};i.dispatchEvent(new Event('input',{bubbles:true}));true})()`);
    // coupled form: k and the mutual inductance (M = k sqrt(L1 L2)) follow each other while typing, before Apply
    assert.equal(await ev(`!!${fld('l1')}&&!${fld('mut')}.closest('.eev-field').hidden&&${fld('lm')}.closest('.eev-field').hidden&&${fld('n2')}.closest('.eev-field').hidden`), true);
    await setField('k', '0.5'); assert.equal(await ev(`${fld('mut')}.value`), '0.005');
    await setField('mut', '2m'); assert.equal(await ev(`${fld('k')}.value`), '0.2');
    await setField('mut', '20m'); assert.match(await ev(`${fld('mut')}.closest('.eev-field').querySelector('.eev-field-error').textContent`), /M /);
    await setField('mut', '5m');
    // switching the form fills the other form's fields from the first one (L2 = 10m, k = 0.5, Lm = 5m -> n2 = 1, Ll = 5m)
    await ev("(()=>{const s=document.querySelector('.eev-inspector select[data-param=mode]');s.value='leakage';s.dispatchEvent(new Event('change'));true})()"); await sleep(150);
    assert.equal(await ev(`${fld('lm')}.value+'|'+${fld('ll1')}.value+'|'+${fld('n2')}.value`), '0.005|0.005|1');
    await setField('n2', '2'); await setField('ll2', '4m');
    await ev("(()=>{const s=document.querySelector('.eev-inspector select[data-param=mode]');s.value='coupled';s.dispatchEvent(new Event('change'));true})()"); await sleep(150);
    assert.equal(await ev(`${fld('l2')}.value+'|'+${fld('k')}.value`), '0.024|' + await ev(`${fld('k')}.value`));   // L2 = Ll2 + Lm n2^2 = 4m + 20m
    await ev("(()=>{const s=document.querySelector('.eev-inspector select[data-param=mode]');s.value='leakage';s.dispatchEvent(new Event('change'));true})()"); await sleep(150);
    assert.equal(await ev("!document.querySelector('.eev-inspector input[data-param=lm]').closest('.eev-field').hidden&&document.querySelector('.eev-inspector input[data-param=l1]').closest('.eev-field').hidden"), true);
    // property window: every visible label fits on one line, even for the longest (leakage mode) transformer fields
    for (const lang of ['pt-BR', 'es', 'en']) {
      await ev(`(()=>{const s=document.querySelector('#language');s.value='${lang}';s.dispatchEvent(new Event('change',{bubbles:true}))})()`); await sleep(250);
      await ev(`${H}.view.selectComponents(['K1']);${H}.view.inspector.show('K1');true`); await sleep(250);
      const wrapped = JSON.parse(await ev("JSON.stringify([...document.querySelectorAll('.ce-insp-win .eev-field>label')].filter(l=>l.offsetParent&&l.getBoundingClientRect().height>26).map(l=>l.textContent))"));
      assert.deepEqual(wrapped, [], `${lang}: labels wrapped onto two lines: ` + wrapped.join(' | '));
      if (arg('screenshot-inspector') && lang === 'pt-BR') await shot(arg('screenshot-inspector'));
    }
    // invert polarity: the secondary dot moves to the other terminal
    const dotY = async () => JSON.parse(await ev("JSON.stringify([...document.querySelectorAll('.eev-comp[data-id=K1] circle')].map(c=>+c.getAttribute('cy')))"));
    assert.deepEqual(await dotY(), [15, 15]);
    await ev(`${H}.stack.setParam('K1','invert',true);true`); await sleep(150);
    assert.deepEqual(await dotY(), [15, 45]);
    // common-mode choke: core "Z" from the list, symbol turned 90 degrees (windings horizontal), the Z stays upright on the sheet
    await ev(`${H}.view.inspector.hide();${H}.stack.setParam('K1','core','z');${H}.stack.rotate(['K1'],90);true`); await sleep(200);
    assert.equal(await ev(`${H}.doc.getComponent('K1').rotation`), 90);
    const zBox = JSON.parse(await ev("JSON.stringify((()=>{const p=[...document.querySelectorAll('.eev-comp[data-id=K1] path')].find(x=>/^M[\\d. -]+L/.test(x.getAttribute('d')||''));if(!p)return null;const b=p.getBoundingClientRect();return [b.width,b.height]})())"));
    assert.ok(zBox && zBox[0] > zBox[1], 'the Z is wider than tall on the sheet: ' + JSON.stringify(zBox));
    if (arg('screenshot-choke')) { await ev(`${H}.view.fit();true`); await shot(arg('screenshot-choke')); }
    await ev(`${H}.stack.rotate(['K1'],270);${H}.stack.setParam('K1','core','bars');${H}.view.selectComponents(['K1']);${H}.view.inspector.show('K1');true`); await sleep(200);
    // labels by place: winding info beside its winding, k above the bars, name below
    await ev(`${H}.stack.setParam('K1','mode','coupled');${H}.stack.setDisplay('K1',{value:true,params:{r1:true,r2:true}});true`); await sleep(200);
    const lab = JSON.parse(await ev("JSON.stringify([...document.querySelectorAll('.eev-label')].map(l=>[l.getAttribute('data-slot'),l.getAttribute('data-side'),l.textContent]))"));
    const slot = (k) => lab.filter((l) => l[0] === k).map((l) => l[2]);
    assert.deepEqual(slot('top'), [lab.find((l) => l[0] === 'top')[2]]); assert.match(slot('top')[0], /^k=/);
    assert.deepEqual(slot('w1').map((x) => x.split('=')[0]), ['L1', 'r1']); assert.ok(lab.filter((l) => l[0] === 'w1').every((l) => l[1] === 'left'));
    assert.deepEqual(slot('w2').map((x) => x.split('=')[0]), ['L2', 'r2']); assert.ok(lab.filter((l) => l[0] === 'w2').every((l) => l[1] === 'right'));
    assert.deepEqual(slot('name'), ['K1']);
    // explicit position: back to one grouped block
    await ev(`${H}.stack.setDisplay('K1',{pos:'bottom'});true`); await sleep(150);
    assert.equal(await ev("document.querySelectorAll('.eev-label[data-slot]').length"), 0);
    await ev(`${H}.stack.setDisplay('K1',{pos:'auto',value:false,params:{r1:false,r2:false}});true`); await sleep(100);
    // 4 windings: new type, 8 ports, the wire follows its port
    await ev("document.querySelector('.eev-inspector .eev-kind-item[data-choice=\\\"t:transformer4\\\"]').click();true"); await sleep(250);
    assert.equal(await ev(`${H}.doc.getComponent('K1').type`), 'transformer4');
    assert.equal(await ev(`${H}.doc.ports('K1').length`), 8);
    assert.deepEqual(JSON.parse(await ev(`JSON.stringify(${H}.doc.state.wires.map(w=>w.from.portId))`)), ['w2a']);
    assert.equal(await ev("document.querySelector('.eev-inspector .eev-kind-item[aria-selected=true]').dataset.choice"), 't:transformer4');
    // the netlist: 6 K cards, 4 windings, round trip through the text keeps the symbol
    const net = await ev(`${H}.getNetlist()`);
    assert.equal((net.match(/^K1(_\d\d)? /gm) || []).length, 6);
    const r = await ev(`${H}.openNetlistText(${H}.getNetlist(),'rt.cir')`); assert.equal(r.ok, true);
    assert.equal(await ev(`${H}.doc.getComponent('K1').type`), 'transformer4');
  });
  await step('Coupled inductors: two independent windings (own rotation / mirror), dashed link with k that a checkbox hides, K card in the netlist', async () => {
    await setViewport(1366, 900, false);
    await resetFresh();
    await ev(`${H}.stack.addComponent({type:'cinductor',position:{x:200,y:200}});${H}.stack.addComponent({type:'cinductor',position:{x:420,y:260},rotation:90,mirror:true});true`);
    await ev(`${H}.stack.setParam('L1','partner','L2');${H}.stack.setParam('L1','k',0.8);true`); await sleep(200);
    const link = () => ev("(()=>{const l=document.querySelector('.eev-link:not(.eev-thumb *)');const t=document.querySelector('.eev-link-label');return l?[l.getAttribute('d'),t&&t.textContent].join('|'):null})()");
    const before = await link();
    assert.ok(before && before.endsWith('|k=0.8'), 'dashed link with k: ' + before);
    // moving one winding moves one end of the link only
    await ev(`${H}.stack.moveComponents(['L2'],6,0);true`); await sleep(150);
    assert.match(await ev(`${H}.getNetlist()`), /^KL1_L2 L1 L2 800m$/m);
    // the checkbox of the property window hides the line and the k
    await ev(`${H}.view.selectComponents(['L1']);${H}.view.inspector.show('L1');true`); await sleep(250);
    assert.equal(await ev("!!document.querySelector('.eev-inspector input[data-param=showLink]')&&!document.querySelector('.eev-inspector [data-param=partner]')"), true, 'the group form replaces the per-inductor L, k and partner fields');
    await ev("(()=>{const c=document.querySelector('.eev-inspector input[data-param=showLink]');c.checked=false;c.dispatchEvent(new Event('change',{bubbles:true}));true})()");
    await ev("document.querySelector('.eev-inspector button[data-action=apply]').click();true"); await sleep(250);
    assert.equal(await link(), null, 'line hidden');
    assert.equal(await ev(`${H}.doc.getComponent('L2').rotation+'|'+${H}.doc.getComponent('L2').mirror`), '90|true');
    // the transformer's option list also offers 2, 3 and 4 separate coupled inductors (miniature + click)
    await resetFresh();
    await ev(`${H}.stack.addComponent({type:'transformer',position:{x:200,y:200}});${H}.view.selectComponents(['K1']);${H}.view.inspector.show('K1');true`); await sleep(250);
    assert.deepEqual(JSON.parse(await ev("JSON.stringify([...document.querySelectorAll('.eev-inspector .eev-kind-item')].filter(b=>/^(s:|choke)/.test(b.dataset.choice)).map(b=>[b.dataset.choice,b.querySelectorAll('svg path').length>0,b.querySelectorAll('svg .eev-link').length]))")), [['s:2', true, 1], ['s:3', true, 2], ['s:4', true, 3], ['choke', true, 1]]);
    if (arg('screenshot-split')) await shot(arg('screenshot-split'));
    await ev("document.querySelector('.eev-inspector .eev-kind-item[data-choice=\"s:4\"]').click();true"); await sleep(300);
    assert.equal(await ev(`${H}.doc.state.components.filter(c=>c.type==='cinductor').length`), 4);
    assert.equal(await ev(`${H}.doc.getComponent('K1')==null&&document.querySelectorAll('.eev-link:not(.eev-thumb *)').length`), 3, 'only the links between neighbours at first: no crossing arcs');
    if (arg('screenshot-split-after')) { await ev(`${H}.view.fit();true`); await shot(arg('screenshot-split-after')); }
    assert.equal((await ev(`${H}.getNetlist()`)).match(/^KL\d_L\d /gm).length, 6);
    // the inspector follows: the same menu (now on "4 coupled inductors") and the fields of the equivalent transformer, plus one placement row per inductor
    assert.equal(await ev("document.querySelector('.eev-inspector .eev-kind-item[aria-selected=true]').dataset.choice"), 's:4');
    assert.equal(await ev("['l1','l2','l3','l4','k','lm','mode'].every(n=>!!document.querySelector('.eev-inspector [data-param='+n+']'))&&document.querySelectorAll('.eev-inspector .eev-place-row').length"), 4);
    await ev(`${H}.stack.undo();true`); await sleep(200);
    assert.equal(await ev(`${H}.doc.getComponent('K1').type`), 'transformer');
    await ev(`${H}.stack.redo();true`); await sleep(200);
    await ev(`${H}.stack.setParam('L1','showFar',true);${H}.stack.setParam('L2','showFar',true);true`); await sleep(150);
    assert.equal(await ev("document.querySelectorAll('.eev-link:not(.eev-thumb *)').length"), 6, 'the checkbox brings the arcs back');
    await ev(`${H}.stack.setParam('L1','showFar',false);${H}.stack.setParam('L2','showFar',false);true`); await sleep(150);
    // choke preset: two separate horizontal windings, the Z between their bars; winding 2 moves on its own and the Z follows
    await resetFresh();
    await ev(`${H}.stack.addComponent({type:'transformer',position:{x:200,y:200}});${H}.view.selectComponents(['K1']);${H}.view.inspector.show('K1');true`); await sleep(250);
    await ev("document.querySelector('.eev-inspector .eev-kind-item[data-choice=choke]').click();true"); await sleep(300);
    assert.equal(await ev(`${H}.doc.state.components.map(c=>c.type+':'+c.rotation+':'+c.mirror+':'+c.params.linkStyle).join(',')`), 'cinductor:90:false:z,cinductor:90:true:z');
    const zPath = () => ev("document.querySelector('.eev-link-z')?.getAttribute('d')||null");
    const z0 = await zPath(); assert.match(z0, /^M[\d. -]+H[\d. -]+L[\d. -]+H[\d. -]+$/, 'a Z: ' + z0);
    await ev(`${H}.stack.moveComponents(['L2'],6,4);true`); await sleep(150);
    assert.notEqual(await zPath(), z0, 'the Z follows winding 2');
    await ev(`${H}.stack.moveComponents(['L2'],-6,-4);${H}.view.setSelection([]);${H}.view.fit();true`); await sleep(200);
    if (arg('screenshot-choke2')) await shot(arg('screenshot-choke2'));
    if (arg('screenshot-cinductor')) { await ev(`${H}.stack.setParam('L1','showLink',true);${H}.view.inspector.hide();true`); await sleep(150); await shot(arg('screenshot-cinductor')); }
  });
  await step('Coupled group: same menu and fields as the transformer, form switch with live conversion, placement per inductor, back to a transformer', async () => {
    await setViewport(1366, 900, false);
    await resetFresh();
    await ev(`${H}.stack.addComponent({type:'transformer',position:{x:200,y:200}});${H}.stack.addComponent({type:'resistor',position:{x:420,y:200}});true`);
    await ev(`${H}.stack.addWire({from:{componentId:'K1',portId:'s1'},to:{componentId:'R1',portId:'a'}});${H}.stack.convertComponentType('K1','transformer3');true`);
    await ev(`${H}.view.selectComponents(['K1']);${H}.view.inspector.show('K1');true`); await sleep(250);
    await ev("document.querySelector('.eev-inspector .eev-kind-item[data-choice=\\\"s:3\\\"]').click();true"); await sleep(300);
    const fld = (n) => `document.querySelector('.eev-inspector [data-param=${n}]')`;
    const setField = (n, v) => ev(`(()=>{const i=${fld(n)};i.value=${JSON.stringify(v)};i.dispatchEvent(new Event('input',{bubbles:true}));true})()`);
    const setMode = (v) => ev(`(()=>{const i=${fld('mode')};i.value=${JSON.stringify(v)};i.dispatchEvent(new Event('change',{bubbles:true}));true})()`);
    const apply = async () => { await ev("document.querySelector('.eev-inspector button[data-action=apply]').click();true"); await sleep(250); };
    const sel = async (id) => { await ev(`${H}.view.selectComponents(['${id}']);${H}.view.inspector.show('${id}');true`); await sleep(250); };
    const cp = (id, k) => ev(`${H}.doc.getComponent('${id}').params.${k}`);
    // the menu is the same one and now rests on "3 coupled inductors"; any of the inductors opens the same form
    await sel('L2');
    assert.equal(await ev("document.querySelector('.eev-inspector .eev-kind-item[aria-selected=true]').dataset.choice"), 's:3');
    assert.equal(await ev(`${fld('l3')}.value`), '0.01'); assert.equal(await ev(`${fld('mode')}.value`), 'coupled');
    if (arg('screenshot-group')) { await ev(`${H}.view.fit();true`); await shot(arg('screenshot-group')); await ev("document.querySelector('.eev-inspector .eev-kind-btn').click();true"); await sleep(120); await shot(arg('screenshot-group').replace(/\.png$/, '-menu.png')); await ev("document.querySelector('.eev-inspector .eev-kind-btn').click();true"); }
    // coupled -> leakage: the other form is filled at once (lm = k L1, ll = (1-k) L, n from L)
    await setMode('leakage');
    assert.equal(await ev(`${fld('lm')}.value+'|'+${fld('ll1')}.value+'|'+${fld('n2')}.value+'|'+${fld('l1')}.closest('.eev-field').hidden`), '0.0099|1e-4|1|true');
    await setField('ll1', '200u'); await apply();
    assert.ok(Math.abs(await cp('L1', 'value') - 0.0101) < 1e-9 && (await cp('L2', 'value')) === 0.01, 'leakage form typed: L1 = ll1 + lm');
    assert.equal(await cp('L3', 'form'), 'leakage');
    // leakage -> coupled with nothing typed: the stored L stays exactly as it is
    await sel('L1'); await setMode('coupled');
    assert.match(await ev(`${fld('l1')}.value`), /^0\.0101$/);
    await apply(); assert.equal(await cp('L1', 'value'), 0.0101); assert.equal(await cp('L1', 'form'), 'coupled');
    // a field typed in the coupled form reaches every inductor: k is shared, L is each one's
    await sel('L1'); await setField('l2', '40m'); await setField('k', '0.5'); assert.match(await ev(`${fld('mut')}.value`), /^0\.01004|^10\.049/); await apply();   // M = 0.5 sqrt(10.1m 40m)
    assert.equal(await cp('L2', 'value'), 0.04); assert.equal(await cp('L3', 'k'), 0.5);
    // each inductor has its own rotation and mirror field
    await sel('L1');
    await ev(`(()=>{const r=document.querySelector('[data-field="place-rot-L2"]');r.value='180';r.dispatchEvent(new Event('change',{bubbles:true}));const m=document.querySelector('[data-field="place-mirror-L3"]');m.checked=true;m.dispatchEvent(new Event('change',{bubbles:true}));true})()`);
    await apply();
    assert.equal(await ev(`${H}.doc.getComponent('L2').rotation+'|'+${H}.doc.getComponent('L2').mirror+'|'+${H}.doc.getComponent('L3').mirror+'|'+${H}.doc.getComponent('L1').rotation`), '180|false|true|0');
    // back to a transformer from the same menu: one component, the wire stays on its winding, the numbers come along
    await ev("document.querySelector('.eev-inspector .eev-kind-btn').click();true"); await sleep(100);
    await ev("document.querySelector('.eev-inspector .eev-kind-item[data-choice=\\\"t:transformer3\\\"]').click();true"); await sleep(300);
    assert.equal(await ev(`${H}.doc.state.components.filter(c=>c.type==='transformer3').length+'|'+${H}.doc.state.components.filter(c=>c.type==='cinductor').length`), '1|0');
    assert.equal(await ev(`(()=>{const t=${H}.doc.state.components.find(c=>c.type==='transformer3');const w=${H}.doc.state.wires[0];return [t.params.l2,t.params.k,[w.from,w.to].some(e=>e.componentId===t.id&&e.portId==='w2a')].join('|')})()`), '0.04|0.5|true');
    assert.equal(await ev("document.querySelector('.eev-inspector .eev-kind-item[aria-selected=true]').dataset.choice"), 't:transformer3', 'the menu is still there after joining');
    await ev(`${H}.stack.undo();true`); await sleep(200);
    assert.equal(await ev(`${H}.doc.state.components.filter(c=>c.type==='cinductor').length`), 3, 'one undo restores the separate inductors');
  });
  await step('Voltage-controlled switch (S): four pins, SW model card, solved in the operating point, text round trip', async () => {
    await resetFresh();
    const A = (t, x, y) => ev(`${H}.stack.addComponent({type:${JSON.stringify(t)},position:{x:${x},y:${y}}});true`);
    const P2 = (c, p) => `{componentId:${JSON.stringify(c)},portId:${JSON.stringify(p)}}`;
    const W = (a, b) => ev(`${H}.stack.addWire({from:${a},to:${b}});true`);
    await A('vsource', 40, 120); await A('vsource', 40, 300); await A('switch', 260, 160); await A('resistor', 400, 280); await A('ground', 40, 420); await A('voltmeter', 500, 260);
    await ev(`${H}.stack.setParam('V2','dc',5);${H}.stack.setParam('S1','vt',2.5);${H}.stack.setParam('S1','ron',1);true`);
    await W(P2('V1', 'plus'), P2('S1', 'p')); await W(P2('S1', 'n'), P2('R1', 'a')); await W(P2('R1', 'b'), P2('GND1', 'gnd')); await W(P2('RVM1', 'p'), P2('R1', 'a'));
    await W(P2('V2', 'plus'), P2('S1', 'cp')); await W(P2('S1', 'cn'), P2('GND1', 'gnd'));
    await W(P2('V1', 'minus'), P2('GND1', 'gnd')); await W(P2('V2', 'minus'), P2('GND1', 'gnd'));
    await ev(`${H}.view.fit();true`); await sleep(200);
    const net = await ev(`${H}.getNetlist()`);
    assert.match(net, /^S1 \S+ \S+ \S+ 0 S1_m$/m); assert.match(net, /^\.model S1_m SW\(VT=2\.5 VH=0 RON=1 ROFF=1meg\)$/m);
    await ev("(()=>{const s=document.querySelector('#sim-type');s.value='op';s.dispatchEvent(new Event('change'));document.querySelector('#run-op').click();true})()");
    await wait(() => ev("[...document.querySelectorAll('.eev-label')].some(l=>/^11\\.99/.test(l.textContent))"), 'switch reading', 8000);   // 12 V through RON = 1 and 1 k
    const r = await ev(`${H}.openNetlistText(${H}.getNetlist(),'rt.cir')`); assert.equal(r.ok, true);
    assert.deepEqual(JSON.parse(await ev(`JSON.stringify(${H}.doc.state.components.filter(c=>c.type==='switch').map(c=>c.params))`)), [{control: 'two', signal: '', vt: 2.5, vh: 0, ron: 1, roff: 1e6}]);
  });
  await step('Labels: sources do not print the mode, the display flags rule, parameters can be shown beside the symbol', async () => {
    await resetFresh();
    await ev(`${H}.stack.addComponent({type:'vgnd',position:{x:200,y:200}});true`);
    const id = 'V1';
    await ev(`${H}.stack.setParam(${JSON.stringify(id)},'mode','sin');true`); await sleep(150);
    const labels = () => ev("JSON.stringify([...document.querySelectorAll('.eev-label')].map(l=>l.textContent))").then(JSON.parse);
    assert.ok(!(await labels()).some((t) => /SIN/i.test(t)), 'no mode name');
    assert.ok((await labels()).some((t) => t.includes(id)), 'name shown by default');
    await ev(`${H}.stack.setDisplay(${JSON.stringify(id)},{name:false});true`); await sleep(100);
    assert.ok(!(await labels()).some((t) => t.includes(id)), 'name hidden by the checkbox');
    await ev(`${H}.stack.setDisplay(${JSON.stringify(id)},{name:true,params:{freq:true}});true`); await sleep(100);
    assert.ok((await labels()).some((t) => /freq=/.test(t)), 'freq shown beside the symbol: ' + (await labels()));
  });
  await step('Example library: the selector opens each example as one undo entry, sets its analysis, and the circuit runs', async () => {
    await resetFresh();
    const opts = JSON.parse(await ev("JSON.stringify([...document.querySelectorAll('#example-select option')].map(o=>o.value))"));
    assert.ok(opts.length >= 7 && opts[0] === '', opts.join());
    const d0 = await ev(`${H}.stack.undoDepth`);
    await ev("(()=>{const s=document.querySelector('#example-select');s.value='rc-lowpass';s.dispatchEvent(new Event('change'));true})()");
    await wait(async () => (await state()).components.some((c) => c.type === 'capacitor'), 'example opened');
    assert.equal(await ev("document.querySelector('#sim-type').value"), 'ac'); assert.equal(await ev(`${H}.stack.undoDepth`), d0 + 1);
    assert.equal(await ev("document.querySelector('#example-select').value"), '', 'the selector returns to its title');
    await ev("document.querySelector('#run-op').click();true");
    await wait(() => ev("JSON.parse(document.querySelector('#an-status').dataset.result||'null')?.signals?.includes('V(C1)')"), 'AC run of the example plots the marked V(C1)');
    await ev("(()=>{const s=document.querySelector('#example-select');s.value='divider-meters';s.dispatchEvent(new Event('change'));true})()");
    await wait(async () => (await state()).components.some((c) => c.type === 'ammeter'), 'meters example');
    assert.equal(await ev("document.querySelector('#sim-type').value"), 'op');
    await ev("document.querySelector('#run-op').click();true");
    await wait(() => ev("[...document.querySelectorAll('.eev-label')].some(l=>l.textContent==='4mA')"), 'ammeter reading from the example');
    // each example opens in its own tab: undo empties it (it never goes back to the previous tab's circuit)
    await ev(`${H}.stack.undo();true`); assert.equal((await state()).components.length, 0, 'undo leaves the example tab blank');
  });
  await step('Opening an example or a file starts a clean tab: the drawing of the open tab is not carried and stays in its own tab', async () => {
    await resetFresh();
    const pts = JSON.stringify(JSON.stringify([{x: 0, y: 0}, {x: 40, y: 30}]));
    const draw = async () => {
      await ev(`${H}.stack.addComponent({type:'resistor',position:{x:400,y:400},params:{value:4700}});true`);
      await ev(`${H}.stack.addComponent({type:'drawing',position:{x:500,y:300},params:{kind:'box',points:${pts}}});true`);
      await ev(`${H}.stack.addComponent({type:'note',position:{x:520,y:260},params:{}});true`);
      await ev(`${H}.stack.addJunction({position:{x:600,y:600}});true`);
    };
    const drawn = (st) => st.components.some((c) => c.type === 'drawing') || st.components.some((c) => c.type === 'note') || st.junctions.some((j) => j.position.x === 600 && j.position.y === 600) || st.components.some((c) => c.type === 'resistor' && c.params.value === 4700);
    await draw();
    const sketch = await ev(`${H}.projectTabs.activeId`), sketchState = await state();
    assert.ok(drawn(sketchState), 'the sketch is drawn');
    for (const [label, open, ready] of [
      ['example selector', "(()=>{const s=document.querySelector('#example-select');s.value='rc-lowpass';s.dispatchEvent(new Event('change'));true})()", (st) => st.components.some((c) => c.type === 'capacitor')],
      ['Example button', "document.querySelector('#act-example').click();true", (st) => st.components.filter((c) => c.type === 'resistor').length === 2],
      ['file open', `${H}.openNetlistText('* t\\nV1 1 0 1\\nR9 1 0 1k\\n.end\\n','t.cir');true`, (st) => st.components.some((c) => c.id === 'R9')],
    ]) {
      await ev(`${H}.projectTabs.switchTo(${sketch});true`);
      assert.deepEqual((await state()).components, sketchState.components, label + ': sketch intact before opening');
      await ev(open);
      await wait(async () => ready(await state()), label + ' opened');
      assert.notEqual(await ev(`${H}.projectTabs.activeId`), sketch, label + ' opens in another tab');
      const st = await state();
      assert.equal(drawn(st), false, label + ': nothing of the sketch is carried over: ' + JSON.stringify(st.components.map((c) => c.type)));
      assert.ok(await ev(`${H}.stack.undoDepth`) <= 1, label + ': the history starts at the opened circuit');
      await ev(`${H}.stack.undo();true`); assert.equal(drawn(await state()), false, label + ': undo does not bring the sketch back');
    }
    await ev(`${H}.projectTabs.switchTo(${sketch});true`);
    assert.deepEqual((await state()).components, sketchState.components, 'the sketch stays in its own tab');
  });
  await step('Ctrl+V pastes the component just copied, not an older image of the system clipboard; an image copied AFTER wins', async () => {
    await resetFresh();
    await ev(`${H}.stack.addComponent({type:'resistor',position:{x:100,y:100},params:{}});window.__imgs=0;${H}.view.setClipboardImageHandler(()=>{window.__imgs++});${H}.view.setSelection(['c:R1']);${H}.view.fit();${H}.view.svg.focus();true`); await sleep(80);
    const fakePaste = () => ev("(()=>{const dt=new DataTransfer();dt.items.add(new File([new Uint8Array([1,2,3])],'old.png',{type:'image/png'}));window.__editorTestHook.view.svg.dispatchEvent(new ClipboardEvent('paste',{clipboardData:dt,bubbles:true,cancelable:true}));return true})()");
    const count = () => ev(`${H}.doc.state.components.length`);
    // the marker could not be written (no permission): the editor's own copy wins over the old image
    await ev("navigator.clipboard.writeText = () => Promise.reject(new Error('denied'));true");
    await key('c', 'KeyC', 67, CTRL); await sleep(60);
    await fakePaste(); await sleep(80);
    assert.equal(await count(), 2, 'component pasted');
    assert.equal(await ev('window.__imgs'), 0, 'the old image was not pasted');
    // the marker was written: an image on the clipboard is a newer copy and is pasted as an image
    await ev("navigator.clipboard.writeText = () => Promise.resolve();true");
    await ev(`${H}.view.setSelection(['c:R1']);${H}.view.svg.focus();true`);
    await key('c', 'KeyC', 67, CTRL); await sleep(60);
    await fakePaste(); await sleep(80);
    assert.equal(await ev('window.__imgs'), 1, 'newer image pasted');
    assert.equal(await count(), 2);
  });
  await step('Ctrl+V replicates exactly the LAST Ctrl+C: the whole selection (wires with junctions and free ends too); copying nothing empties the clipboard', async () => {
    await resetFresh();
    const A = (t, x, y) => ev(`${H}.stack.addComponent({type:${JSON.stringify(t)},position:{x:${x},y:${y}},params:{}});true`);
    await A('resistor', 100, 100); await A('capacitor', 200, 100);
    await ev(`${H}.stack.addJunction({position:{x:300,y:200}});${H}.stack.addWire({from:{junctionId:'J1'},to:{point:{x:400,y:200}}});true`);
    await ev(`${H}.view.fit();${H}.view.svg.focus();true`); await sleep(100);
    const st2 = async () => { const st = await state(); return [st.components.map((c) => c.type).join(','), st.wires.length, st.junctions.length]; };
    // an older copy (R1) is replaced by the newer one (C1)
    await ev(`${H}.view.setSelection(['c:R1']);${H}.view.svg.focus();true`); await key('c', 'KeyC', 67, CTRL); await sleep(40);
    await ev(`${H}.view.setSelection(['c:C1']);${H}.view.svg.focus();true`); await key('c', 'KeyC', 67, CTRL); await sleep(40);
    await key('v', 'KeyV', 86, CTRL); await sleep(80);
    assert.equal((await st2())[0], 'resistor,capacitor,capacitor', 'pastes the last copy (capacitor), not the older resistor');
    // a selected wire that ends on a junction and a free point is copied whole, with its junction
    const w0 = await st2();
    await ev(`${H}.view.setSelection(['w:W1']);${H}.view.svg.focus();true`); await key('c', 'KeyC', 67, CTRL); await sleep(40);
    await key('v', 'KeyV', 86, CTRL); await sleep(80);
    const w1 = await st2();
    assert.equal(w1[1], w0[1] + 1, 'wire pasted'); assert.equal(w1[2], w0[2] + 1, 'its junction pasted'); assert.equal(w1[0], w0[0], 'no component pasted');
    // Ctrl+C with nothing selected: the old copy must not come back
    await ev(`${H}.view.setSelection([]);${H}.view.svg.focus();true`); await key('c', 'KeyC', 67, CTRL); await sleep(40);
    await key('v', 'KeyV', 86, CTRL); await sleep(80);
    assert.deepEqual(await st2(), w1, 'nothing pasted after copying nothing');
  });
  await step('Copy / paste / duplicate / cut: Ctrl+C, Ctrl+V, Ctrl+D, Ctrl+X copy components with their joining wires under fresh names, one undo entry each', async () => {
    await resetFresh();
    const A = (t, x, y) => ev(`${H}.stack.addComponent({type:${JSON.stringify(t)},position:{x:${x},y:${y}},params:{}});true`);
    const P2 = (c, p) => `{componentId:${JSON.stringify(c)},portId:${JSON.stringify(p)}}`;
    const W = (a, b) => ev(`${H}.stack.addWire({from:${a},to:${b}});true`);
    await A('resistor', 100, 100); await A('capacitor', 200, 100); await A('ground', 200, 200);
    await W(P2('R1', 'b'), P2('C1', 'a')); await W(P2('C1', 'b'), P2('GND1', 'gnd'));
    await ev(`${H}.stack.setParam('R1','value',2200);true`);
    await ev(`${H}.view.fit();${H}.view.svg.focus();true`); await sleep(100);
    const n = async () => { const st = await state(); return [st.components.length, st.wires.length]; };
    assert.deepEqual(await n(), [3, 2]);
    await key('a', 'KeyA', 65, CTRL); await key('c', 'KeyC', 67, CTRL);
    const d0 = await ev(`${H}.stack.undoDepth`);
    await key('v', 'KeyV', 86, CTRL); await sleep(100);
    assert.deepEqual(await n(), [6, 4]); assert.equal(await ev(`${H}.stack.undoDepth`), d0 + 1, 'one undo entry for the paste');
    const st = await state(); const ids = st.components.map((c) => c.id);
    assert.equal(new Set(ids).size, 6); assert.ok(ids.includes('R2') && ids.includes('C2') && ids.includes('GND2'), ids.join());
    assert.equal(st.components.find((c) => c.id === 'R2').params.value, 2200); assert.deepEqual(st.components.find((c) => c.id === 'R2').position, {x: st.components.find((c) => c.id === 'R1').position.x + 20, y: st.components.find((c) => c.id === 'R1').position.y + 20});
    assert.equal(await ev(`(()=>{const w=${H}.doc.state.wires.find(w=>w.from.componentId==='R2');return !!w&&w.to.componentId==='C2'})()`), true, 'the copied wire joins the copies');
    await key('v', 'KeyV', 86, CTRL); await sleep(100); assert.deepEqual(await n(), [9, 6]);
    assert.equal(await ev(`${H}.doc.getComponent('R3').position.x-${H}.doc.getComponent('R1').position.x`), 40, 'each paste moves two more grid steps');
    await key('z', 'KeyZ', 90, CTRL); assert.deepEqual(await n(), [6, 4]);
    // duplicate the pasted selection (the copies are selected after a paste) and cut
    await ev(`${H}.view.selectComponents(['R2','C2','GND2']);true`); await key('d', 'KeyD', 68, CTRL); await sleep(100); assert.deepEqual(await n(), [9, 6]);
    await key('x', 'KeyX', 88, CTRL); await sleep(100); assert.deepEqual(await n(), [6, 4]);
    await key('v', 'KeyV', 86, CTRL); await sleep(100); assert.deepEqual(await n(), [9, 6], 'cut keeps the clipboard');
    await ev(`${H}.view.svg.dispatchEvent(new MouseEvent('contextmenu',{bubbles:true,clientX:5,clientY:5,button:2}));true`); await sleep(100);
    assert.ok(await ev("[...document.querySelectorAll('.eev-menu-item')].some(b=>b.dataset.action==='paste'&&!b.disabled)"), 'canvas menu offers Paste once something is copied');
    await key('Escape', 'Escape', 27);
  });
  await step('Copy / paste of EVERY object type: one selected object is copied and pasted alone (type, parameters), also drawings and notes inside a group', async () => {
    await resetFresh();
    const types = await ev(`${H}.registry.typeNames({includeHidden:false})`);
    const bad = [];
    for (const type of types) {
      await resetFresh();
      const ok = await ev(`(()=>{try{${H}.stack.addComponent({type:${JSON.stringify(type)},position:{x:200,y:200},params:{}});return true}catch(e){return String(e.message)}})()`);
      if (ok !== true) continue;   // types that cannot be added bare are not user-copyable here
      await ev(`${H}.view.fit();${H}.view.svg.focus();${H}.view.selectComponents([${H}.doc.state.components[0].id]);true`); await sleep(30);
      await key('c', 'KeyC', 67, CTRL); await key('v', 'KeyV', 86, CTRL); await sleep(50);
      const after = await ev(`${H}.doc.state.components.map(c=>c.type)`);
      if (after.length !== 2 || after[0] !== type || after[1] !== type) bad.push(type + ':' + after.join('+'));
    }
    assert.deepEqual(bad, [], 'copy/paste of a single object');
    // a note grouped with a drawing: the group is the selection unit, so both are copied together; a note that is NOT in the group is copied alone
    await resetFresh();
    await ev(`${H}.stack.addComponent({type:'note',position:{x:100,y:100},params:{}});${H}.stack.addComponent({type:'note',position:{x:300,y:100},params:{}});true`);
    await ev(`${H}.view.fit();${H}.view.svg.focus();${H}.view.selectComponents(['TXT2']);true`); await sleep(30);
    await key('c', 'KeyC', 67, CTRL); await key('v', 'KeyV', 86, CTRL); await sleep(50);
    assert.equal(await ev(`${H}.doc.state.components.length`), 3, 'one note copied alone');
    // focus on the page (not the canvas): the shortcuts still work
    await ev(`document.activeElement?.blur();${H}.view.selectComponents(['TXT2']);true`); await sleep(30);
    assert.equal(await ev('document.activeElement===document.body'), true, 'focus on the page');
    await key('c', 'KeyC', 67, CTRL); await key('v', 'KeyV', 86, CTRL); await sleep(50);
    assert.equal(await ev(`${H}.doc.state.components.length`), 4, 'Ctrl+C / Ctrl+V with the focus on the page');
  });
  await step('selection bar: copy (duplicates next to it) and trash (deletes) sit after the flip button', async () => {
    await resetFresh();
    await ev(`${H}.stack.addComponent({type:'resistor',position:{x:200,y:200},rotation:0,params:{}});${H}.view.setSelection(['c:R1']);true`); await sleep(80);
    assert.deepEqual(await ev("[...document.querySelectorAll('#selbar > button')].filter((b) => !b.hidden).map((b) => b.id)"), ['sel-rotate', 'sel-rot45', 'sel-mirror', 'sel-flip-v', 'sel-duplicate', 'sel-delete']);
    assert.equal(await ev("getComputedStyle(document.querySelector('#selbar')).display"), 'none', 'the floating bar is for phones only: hidden on the desktop');
    await cdp('Emulation.setDeviceMetricsOverride', {width: 480, height: 800, deviceScaleFactor: 1, mobile: true}); await sleep(120);
    assert.equal(await ev("getComputedStyle(document.querySelector('#selbar')).display"), 'flex', 'bar visible on a phone');
    const bottomAt = async (w) => { await cdp('Emulation.setDeviceMetricsOverride', {width: w, height: 800, deviceScaleFactor: 1, mobile: true}); await sleep(120); return ev("parseFloat(getComputedStyle(document.querySelector('#selbar')).bottom)"); };
    assert.ok(await bottomAt(460) < 100, 'a wide phone: the bar sits low, beside the nudge pad');
    assert.ok(await bottomAt(380) >= 100, 'a narrow phone: the bar rides above the nudge pad');
    await cdp('Emulation.setDeviceMetricsOverride', {width: 480, height: 800, deviceScaleFactor: 1, mobile: true}); await sleep(120);
    await cdp('Emulation.setDeviceMetricsOverride', {width: 1366, height: 900, deviceScaleFactor: 1, mobile: false}); await sleep(120);
    await ev("document.querySelector('#sel-duplicate').click();true"); await sleep(80);
    assert.equal((await state()).components.length, 2, 'duplicated');
    await ev("document.querySelector('#sel-delete').click();true"); await sleep(80);
    assert.equal((await state()).components.length, 1, 'trash deletes the (duplicated) selection');
    await ev(`${H}.view.setSelection(['c:R1']);true`); await sleep(40);
    await ev("document.querySelector('#sel-delete').click();true"); await sleep(60);
    assert.equal((await state()).components.length, 0);
  });
  await step('45° while placing: Shift+R tilts the ghost of R / L / C / diode (not other types), the next Shift+R straightens it, the component is placed tilted; the phone placement bar has its 45° button', async () => {
    await resetFresh();
    await ev(`${H}.view.setTool('insert',{type:'resistor',keep:false});${H}.view.svg.focus();true`); await sleep(60);
    await key('R', 'KeyR', 82, SHIFT); await sleep(40);
    assert.equal(await ev(`${H}.view.getGhost().tilt`), true, 'ghost tilted by Shift+R');
    assert.equal(await ev("!!document.querySelector('.eev-ghost[data-tilt=true]')"), true, 'tilted ghost drawn');
    // the tilted ghost already shows the FINAL pins: the resistor's lead is cut at the pin (clip), the capacitor's lead stretched to it
    assert.equal(await ev("!!document.querySelector('.eev-ghost[data-tilt=true] clipPath')"), true, 'resistor ghost: lead cut at the grid pin');
    await ev(`${H}.view.setTool('select');${H}.view.setTool('insert',{type:'capacitor',keep:false});${H}.view.svg.focus();true`); await sleep(60);
    await key('R', 'KeyR', 82, SHIFT); await sleep(40);
    assert.equal(await ev("!!document.querySelector('.eev-ghost[data-tilt=true] .eev-tilt-leads path')"), true, 'capacitor ghost: lead stretched to the grid pin');
    await ev(`${H}.view.setTool('select');${H}.view.setTool('insert',{type:'resistor',keep:false});${H}.view.svg.focus();true`); await sleep(60);
    await key('R', 'KeyR', 82, SHIFT); await sleep(40);
    await key('R', 'KeyR', 82, SHIFT); await sleep(40);
    assert.equal(await ev(`${H}.view.getGhost().tilt`), false); assert.equal(await ev(`${H}.view.getGhost().rotation`), 90, '0 -> 45 -> 90');
    await key('R', 'KeyR', 82, SHIFT); await sleep(40);
    await ev(`${H}.view.placeAt?.({x:200,y:200});true`);
    await ev(`${H}.view.svg.dispatchEvent(new PointerEvent('pointerdown',{bubbles:true,clientX:300,clientY:300,pointerType:'mouse',button:0,pointerId:1}));${H}.view.svg.dispatchEvent(new PointerEvent('pointerup',{bubbles:true,clientX:300,clientY:300,pointerType:'mouse',button:0,pointerId:1}));true`); await sleep(100);
    assert.equal(await ev(`${H}.doc.getComponent('R1')?.tilt`), true, 'placed tilted');
    // texts of a tilted component go on the two diagonal sides of the body (upper-right / lower-left for "\\", upper-left / lower-right for "/")
    const side = (id) => ev(`document.querySelector('.eev-label[data-owner=${id}]')?.getAttribute('data-side')`);
    assert.match(await side('R1'), /^(ul|lr)$/, 'a / body (90° + 45°): texts upper-left (or lower-right)');
    await ev(`${H}.stack.addComponent({type:'resistor',position:{x:400,y:400},rotation:0,tilt:true,params:{}});true`); await sleep(80);
    assert.match(await side('R2'), /^(ur|ll)$/, 'a \\ body (0° + 45°): texts upper-right (or lower-left)');
    await ev(`${H}.view.setTool('insert',{type:'vgnd',keep:false});true`); await sleep(40);
    await key('R', 'KeyR', 82, SHIFT); await sleep(40);
    assert.equal(await ev(`${H}.view.getGhost().tilt`), false, 'other types never tilt');
    await ev(`${H}.view.setTool('select');${H}.view.setTool('insert',{type:'capacitor',keep:false,confirm:true});true`); await sleep(80);
    assert.equal(await ev("document.querySelector('#place-rot45').hidden"), false, 'phone placement bar: 45° button for a capacitor');
    await ev("document.querySelector('#place-rot45').click();true"); await sleep(40);
    assert.equal(await ev(`${H}.view.getGhost().tilt`), true, 'the button tilts the ghost');
    await ev(`${H}.view.setTool('select');${H}.view.setTool('insert',{type:'vgnd',keep:false,confirm:true});true`); await sleep(80);
    assert.equal(await ev("document.querySelector('#place-rot45').hidden"), true, 'hidden for other types');
    await ev(`${H}.view.setTool('select');true`);
  });
  await step('Zener: a diode with BV > 0 gets the bent-bar symbol, keeps BV/IBV in the netlist and clamps in the operating point', async () => {
    await resetFresh();
    await ev(`${H}.openExample('zener-regulator');true`); await sleep(200);
    assert.match(await ev(`${H}.getNetlist()`), /^\.model D1_m D\(IS=10f N=1 BV=5\.1 IBV=5m\)$/m);
    assert.equal(await ev("[...document.querySelectorAll('.eev-comp[data-type=diode] path')].some(p=>p.getAttribute('d')==='M18 0L21 3M21 17L24 20')"), true, 'Zener bar');
    await ev("(()=>{const s=document.querySelector('#sim-type');s.value='op';s.dispatchEvent(new Event('change'));document.querySelector('#run-op').click();true})()");
    try { await wait(() => ev("[...document.querySelectorAll('.eev-label')].some(l=>/^5\\.1\\d*V$/.test(l.textContent))"), 'probe reads the clamp voltage', 6000); }
    catch (e) { throw new Error(e.message + ' :: ' + await ev("[...document.querySelectorAll('.eev-label')].map(l=>l.textContent).join('|')") + ' ## ' + await ev(`${H}.getNetlist()`) + ' ## ' + await ev("document.body.innerText.replace(/\\n/g,' / ').slice(-300)")); }
    await ev(`${H}.stack.setParam('D1','bv',0);true`); await sleep(150);
    assert.equal(await ev("[...document.querySelectorAll('.eev-comp[data-type=diode] path')].some(p=>p.getAttribute('d')==='M18 0L21 3M21 17L24 20')"), false, 'plain diode again');
  });
  await step('DC sweep: type in the setup window, source list, .dc card in the netlist, figure vs the swept source, errors shown on the field', async () => {
    await resetFresh();
    const A = (t, x, y) => ev(`${H}.stack.addComponent({type:${JSON.stringify(t)},position:{x:${x},y:${y}}});true`);
    const P2 = (c, p) => `{componentId:${JSON.stringify(c)},portId:${JSON.stringify(p)}}`;
    const W = (a, b) => ev(`${H}.stack.addWire({from:${a},to:${b}});true`);
    await A('vsource', 60, 120); await A('resistor', 160, 60); await A('diode', 260, 60); await A('ground', 330, 160);
    await W(P2('V1', 'plus'), P2('R1', 'a')); await W(P2('R1', 'b'), P2('D1', 'anode')); await W(P2('D1', 'cathode'), P2('GND1', 'gnd')); await W(P2('V1', 'minus'), P2('GND1', 'gnd'));
    await ev(`${H}.view.fit();true`); await sleep(150);
    await ev("document.querySelector('#sim-config').click();true"); await sleep(120);
    await ev("(()=>{const s=document.querySelector('#sim-type');s.value='dc';s.dispatchEvent(new Event('change'));true})()");
    assert.equal(await ev("document.querySelector('#sim-dc').hidden"), false);
    assert.deepEqual(JSON.parse(await ev("JSON.stringify([...document.querySelectorAll('#sim-dc-source option')].map(o=>o.value))")), ['V1']);
    const set = (id, v) => ev(`(()=>{const e=document.querySelector(${JSON.stringify(id)});e.value=${JSON.stringify(v)};e.dispatchEvent(new Event('change',{bubbles:true}));true})()`);
    await set('#sim-dc-start', '0'); await set('#sim-dc-stop', '5'); await set('#sim-dc-step', '0');
    await ev("document.querySelector('#sim-done').click();document.querySelector('#run-op').click();true"); await sleep(200);
    assert.equal(await ev("document.querySelector('#sim-dc-step').getAttribute('aria-invalid')"), 'true', 'zero step is flagged on its field');
    assert.equal(await ev("!!JSON.parse(document.querySelector('#an-status').dataset.result||'null')"), false, 'nothing ran');
    await ev("document.querySelector('#sim-config').click();true"); await sleep(120);
    await set('#sim-dc-step', '0.5');
    await ev(`${H}.stack.setParam(${H}.doc.state.components.find(c=>c.type==='resistor').id,'measureV',true);true`);
    await ev("document.querySelector('#sim-done').click();document.querySelector('#run-op').click();true");
    await wait(() => ev("JSON.parse(document.querySelector('#an-status').dataset.result||'null')?.kind==='dc'"), 'dc sweep run');
    const res = JSON.parse(await ev("document.querySelector('#an-status').dataset.result"));
    assert.equal(res.points, 11); assert.equal(res.signals.length, 1, JSON.stringify(res));   // only what is marked: V across the first resistor
    assert.match(await ev(`${H}.getNetlist()`), /^\.dc V1 0 5 500m$/m);
    assert.match(await ev("document.querySelector('#sim-config').getAttribute('aria-label')"), /DC sweep/);
    assert.ok(await ev("document.querySelectorAll('#fig-host .js-plotly-plot, #fig-host svg, #fig-host canvas').length") > 0, 'figure drawn');
    // text -> diagram: editing the card in the netlist text updates the form
    await ev(`${H}.results.setType('op');true`);
  });
  await step('files: Save netlist (with layout), Open restores the drawing as one undo entry, a bad file changes nothing, Export gives a clean SVG', async () => {
    await resetFresh();
    const A = (t, x, y) => ev(`${H}.stack.addComponent({type:${JSON.stringify(t)},position:{x:${x},y:${y}}});true`);
    const P2 = (c, p) => `{componentId:${JSON.stringify(c)},portId:${JSON.stringify(p)}}`;
    const W = (a, b) => ev(`${H}.stack.addWire({from:${a},to:${b}});true`);
    await A('vsource', 60, 120); await A('resistor', 160, 60); await A('capacitor', 260, 60); await A('ground', 330, 160);
    await W(P2('V1', 'plus'), P2('R1', 'a')); await W(P2('R1', 'b'), P2('C1', 'a')); await W(P2('C1', 'b'), P2('GND1', 'gnd')); await W(P2('V1', 'minus'), P2('GND1', 'gnd'));
    await ev(`${H}.view.fit();true`); await sleep(150);
    await ev("window.__dl=null;window.__blobs={};const oc=URL.createObjectURL.bind(URL);URL.createObjectURL=(b)=>{const u=oc(b);window.__blobs[u]=b;return u};const o=HTMLAnchorElement.prototype.click;HTMLAnchorElement.prototype.click=function(){if(this.download){window.__dl={name:this.download,href:this.href};return}return o.call(this)};true");
    const saved = await saveAsText();
    assert.match(saved, /^V1 \S+ 0 DC 12$/m); assert.match(saved, /^\* @wire /m);
    await resetFresh();
    assert.equal((await state()).components.length, 0);
    await ev(`(()=>{const dt=new DataTransfer();dt.items.add(new File([${JSON.stringify(saved)}],'saved.cir',{type:'text/plain'}));const i=document.querySelector('#file-input');i.files=dt.files;i.dispatchEvent(new Event('change',{bubbles:true}));true})()`);
    await wait(async () => (await state()).components.length === 4, 'file opened');
    assert.equal((await state()).wires.length, 4, 'wires restored from the layout comments');
    assert.match(await ev("document.querySelector('#canvas .eev-status').textContent"), /Opened: saved\.cir/);
    const d1 = await ev(`${H}.stack.undoDepth`); await ev(`${H}.stack.undo();true`);
    assert.equal((await state()).components.length, 0, 'one undo entry'); assert.equal(await ev(`${H}.stack.undoDepth`), d1 - 1);
    await ev(`${H}.stack.redo();true`); assert.equal((await state()).components.length, 4);
    const asc = 'Version 4\nSHEET 1 200 200\nWIRE 0 16 80 16\nFLAG 0 16 input\nFLAG 0 96 0\nFLAG 80 96 0\nSYMBOL voltage 0 0 R0\nSYMATTR InstName V1\nSYMATTR Value 5\nSYMBOL res 64 0 R0\nSYMATTR InstName R1\nSYMATTR Value 1k\nTEXT 40 160 Left 2 !.tran 0 1m 0 10u\n';
    await resetFresh();
    assert.equal((await state()).components.length, 0, 'cleared before ASC import');
    const imported = await ev(`${H}.openNetlistText(${JSON.stringify(asc)},'lab.asc')`);
    assert.equal(imported.ok, true, imported.message);
    assert.equal((await state()).components.filter((c) => ['vsource','resistor'].includes(c.type)).length, 2, 'source and resistor imported');
    assert.match(await ev(`${H}.getNetlist()`), /^V1 input 0 DC 5$/m);
    assert.match(await ev(`${H}.getNetlist()`), /^R1 input 0 1k$/m);
    await ev(`${H}.stack.undo();true`); assert.equal((await state()).components.length, 0, '.asc import is one undo entry');
    await resetFresh();
    await ev(`${H}.openNetlistText(${JSON.stringify(saved)},'saved.cir')`);
    const before = await ev(`${H}.getNetlist()`);
    const bad = await ev(`${H}.openNetlistText('t\\nR1 a b zzz\\n.end\\n','bad.cir')`);
    assert.equal(bad.ok, false); assert.match(await ev("document.querySelector('#canvas .eev-status').textContent"), /Could not open bad\.cir/);
    assert.equal(await ev(`${H}.getNetlist()`), before);
    // The project menu exports the whole canvas; inspect the downloaded SVG.
    await ev("window.__dl=null;document.querySelector('#ce-menu-btn').click();document.querySelector('.canvas-export-row').open=true;document.querySelector('#export-svg-all').click();true");
    await wait(()=>ev('window.__dl!==null'),'SVG export downloaded');
    const ex = JSON.parse(await ev("JSON.stringify(window.__dl)")); assert.match(ex.name, /\.svg$/);
    const svg = await ev(`window.__blobs[${JSON.stringify(ex.href)}].text()`);
    assert.match(svg, /<svg/); assert.match(svg, /<style>/); assert.match(svg, /viewBox="/);
    assert.equal(await ev(`(()=>{const d=new DOMParser().parseFromString(${JSON.stringify(svg)},'image/svg+xml');return d.querySelectorAll('.eev-ports,.eev-grid,.eev-sel-box,.eev-overlay,script').length})()`), 0, 'export contains no editor controls');
    assert.equal(await ev(`(()=>{const d=new DOMParser().parseFromString(${JSON.stringify(svg)},'image/svg+xml');return !d.querySelector('parsererror')&&d.querySelectorAll('.eev-comp').length})()`), 4);
  });
  await step('measurement: R/C/L properties have the three boxes; the polarity dot shows on hover or when asked; a node is measured through its label (wire menu); I(R1) and V(N1) are plotted', async () => {
    await resetFresh();
    await ev(`${H}.openNetlistText('t\\nV1 N001 0 PULSE(0 5 0 1u 1u 2m 4m)\\nR1 N001 N002 1k\\nC1 N002 0 1u\\n.end\\n')`);
    await wait(async () => (await state()).components.some((c) => c.type === 'capacitor'), 'circuit opened');
    const dotOpacity = (id) => ev(`getComputedStyle(document.querySelector('.eev-comp[data-id=${id}] .eev-polarity')).opacity`);
    assert.equal(await dotOpacity('R1'), '0', 'the polarity dot is hidden by default');
    await ev(`${H}.stack.setParam('R1','showPolarity',true);true`);
    assert.equal(await dotOpacity('R1'), '1', 'Show polarity shows it all the time');
    await ev(`${H}.stack.setParam('R1','showPolarity',false);true`);
    // hover shows it
    const cap = (await state()).components.find((c) => c.id === 'C1'), bb = await ev(`(()=>{const r=document.querySelector('.eev-comp[data-id=C1]').getBoundingClientRect();return {x:r.x+r.width/2,y:r.y+r.height/2}})()`);
    await mouse('mouseMoved', bb, {buttons: 0}); await sleep(150);
    assert.equal(await dotOpacity('C1'), '1', 'hovering a component shows its polarity dot');
    await mouse('mouseMoved', {x: 5, y: 5}, {buttons: 0});
    // inspector: three checkboxes, off
    await ev(`${H}.view.selectComponents(['R1']);${H}.view.editParams('R1');true`);
    await wait(() => ev("!!document.querySelector('.eev-inspector:not([hidden]) input[data-param=measureV]')"), 'inspector with the measurement boxes');
    assert.deepEqual(await ev("['measureV','measureI','showPolarity'].map(k=>document.querySelector('.eev-inspector input[data-param='+k+']')?.checked)"), [false, false, false]);
    await ev("document.querySelector('.eev-inspector-x')?.click();true"); await sleep(150);
    // wire menu -> node name and measurement: creates N1 with Measure voltage on, one undo entry
    const depth = await ev(`${H}.stack.undoDepth`), s0 = await state();
    const w = s0.wires.find((q) => q.from.componentId === 'R1' || q.to.componentId === 'R1');
    const pts = await ev(`${H}.doc.wirePoints('${w.id}')`);
    const k = pts.findIndex((p, i) => i > 0 && (p.x !== pts[i - 1].x || p.y !== pts[i - 1].y));
    const m = await client((pts[k].x + pts[k - 1].x) / 2, (pts[k].y + pts[k - 1].y) / 2);
    await click(m); await rightClick(m); await wait(() => ev("!!document.querySelector('.eev-menu')"), 'wire menu');
    await ev("document.querySelector('.eev-menu-item[data-action=node-probe]').click();true");
    await wait(async () => (await state()).components.some((c) => c.type === 'netlabel' && c.params.measureV === true), 'a labelled, measured node');
    assert.equal(await ev(`${H}.stack.undoDepth`), depth + 1);
    const lbl = (await state()).components.find((c) => c.type === 'netlabel' && c.params.measureV === true);
    assert.equal(await ev(`${H}.doc.nets().filter(n=>n.labels.some(l=>l.componentId==='${lbl.id}')).length`), 1);
    // I(R1) and V(label) are what the transient figure plots
    await ev(`${H}.stack.setParam('R1','measureI',true);true`);
    await ev("(()=>{const s=document.querySelector('#sim-type');s.value='tran';s.dispatchEvent(new Event('change',{bubbles:true}));true})()");
    await ev("document.querySelector('#run-op').click();true");
    await wait(() => ev("JSON.parse(document.querySelector('#an-status').dataset.result||'null')?.kind==='tran'"), 'transient run', 30000);
    const sig = JSON.parse(await ev("document.querySelector('#an-status').dataset.result")).signals;
    assert.deepEqual([...sig].sort(), ['I(R1)', `V(${lbl.params.name})`].sort());
    await undoK(); await undoK();
  });
  await step('folder column: tab beside Components, a folder (in-memory stand-in for the picker) feeds .include/.lib; library lists its subcircuits, a click inserts one as one undo entry, a circuit file with .include opens', async () => {
    await cdp('Emulation.setDeviceMetricsOverride', {width: 1366, height: 900, deviceScaleFactor: 1, mobile: false});
    await resetFresh();
    await ev(`(()=>{
      class FFile{constructor(n,t){this.kind='file';this.name=n;this.text=t}async getFile(){return new File([this.text],this.name)}}
      class FDir{constructor(n,ch){this.kind='directory';this.name=n;this.c=new Map(ch.map((h)=>[h.name,h]))}async*entries(){for(const e of this.c)yield e}async queryPermission(){return 'granted'}async requestPermission(){return 'granted'}}
      const lib='.model dfast D(IS=1e-12)\\n.subckt divider in out gnd params: rtop=1k\\nR1 in out {rtop}\\nR2 out gnd {rtop}\\n.ends\\n.subckt buffer a b\\nR1 a b 10\\n.ends\\n.model qfast NPN(IS=2e-14 BF=250)\\n.model mfast NMOS(VTO=1.5 KP=3e-5)\\n';
      const circuit='bench\\nV1 vin 0 DC 10\\n.include "parts.lib"\\nX1 vin mid 0 divider rtop=2k\\nR9 mid 0 1meg\\n.end\\n';
      window.__root=new FDir('proj',[new FFile('parts.lib',lib),new FFile('bench.cir',circuit),new FFile('notes.md','# hi'),new FDir('sub',[new FFile('more.lib','.subckt more p q\\nR1 p q 1\\n.ends\\n')])]);
      return true})()`);
    await ev("document.querySelector('#ltab-parts').click();true");
    // the tab exists, Components is selected first, the folder body is hidden
    assert.equal(await ev("document.querySelector('#ltab-parts').getAttribute('aria-selected')"), 'true');
    assert.equal(await ev("document.querySelector('#folder-body').hidden"), true);
    await ev("document.querySelector('#ltab-folder').click();true");
    assert.equal(await ev("document.querySelector('#palette-body').hidden"), true);
    assert.equal(await ev("document.querySelector('#folder-body').hidden"), false);
    assert.match(await ev("document.querySelector('#palette-title').textContent"), /^(Pasta|Folder|Carpeta)$/);
    assert.equal(await ev("document.querySelector('#folder-tree').hidden"), true);
    await ev(`${H}.folder.adopt(window.__root)`);
    await wait(async () => (await ev("document.querySelectorAll('#folder-tree .ce-ffile').length")) === 2, 'files listed');
    assert.deepEqual(JSON.parse(await ev("JSON.stringify([...document.querySelectorAll('#folder-tree .ce-ffile')].map((b)=>b.dataset.path+':'+b.dataset.kind))")), ['bench.cir:circuit', 'parts.lib:library']);   // notes.md is not a netlist
    assert.match(await ev("document.querySelector('#folder-status').textContent"), /3 (arquivo|netlist|archivo)/);
    // the library lists its subcircuits (not the nested ones), pins in the tooltip
    await ev("document.querySelector('#folder-tree .ce-ffile[data-path=\"parts.lib\"]').click();true");
    await wait(async () => (await ev("document.querySelectorAll('#folder-tree .ce-fsub').length")) === 2, 'subcircuits listed');
    if (arg('screenshot-folder')) await shot(arg('screenshot-folder'));
    assert.match(await ev("document.querySelector('#folder-tree .ce-fsub[data-sub=divider]').title"), /(pinos|pins|pines): in out gnd.*rtop=1k/);
    // a click inserts one instance: .include + X card applied as ONE undo entry; the diagram holds the flat subcircuit
    const depth0 = await ev(`${H}.stack.undoDepth`);
    await ev("document.querySelector('#folder-tree .ce-fsub[data-sub=divider]').click();true");
    await wait(async () => (await ev(`${H}.doc.state.components.some((c)=>c.id==='R1_X1')`)), 'instance expanded');
    assert.equal(await ev(`${H}.stack.undoDepth`), depth0 + 1);
    assert.match(await ev("document.querySelector('#folder-status').textContent"), /X1 \(divider\)/);
    await ev(`${H}.stack.undo();true`);
    assert.equal(await ev(`${H}.doc.state.components.some((c)=>c.id==='R1_X1')`), false);
    // "Buscar na pasta": the dialog lists the models and subcircuits of the whole folder, filters them, and a pick inserts it as ONE undo entry
    await ev("document.querySelector('#ltab-parts').click();true");
    await ev("document.querySelector('#palette-folder-search').click();true");
    await wait(() => ev("document.querySelector('.ce-fsearch')?.open === true"), 'folder search dialog open');
    const items = () => ev("JSON.stringify([...document.querySelectorAll('#fsearch-list .ce-fsearch-item')].map((b)=>b.dataset.kind+':'+b.dataset.name).sort())");
    assert.deepEqual(JSON.parse(await items()), ['D:dfast', 'NMOS:mfast', 'NPN:qfast', 'SUBCKT:buffer', 'SUBCKT:divider', 'SUBCKT:more']);
    await ev("(()=>{const q=document.querySelector('#fsearch-query');q.value='div';q.dispatchEvent(new Event('input',{bubbles:true}));return true})()");
    assert.deepEqual(JSON.parse(await items()), ['SUBCKT:divider']);
    await ev("(()=>{const q=document.querySelector('#fsearch-query');q.value='';q.dispatchEvent(new Event('input',{bubbles:true}));const k=document.querySelector('#fsearch-kind');k.value='D';k.dispatchEvent(new Event('change',{bubbles:true}));return true})()");
    assert.deepEqual(JSON.parse(await items()), ['D:dfast']);
    const depth1 = await ev(`${H}.stack.undoDepth`);
    await ev("document.querySelector('#fsearch-list .ce-fsearch-item[data-name=dfast]').click();true");
    await wait(() => ev(`${H}.doc.state.components.some((c)=>c.type==='diode')`), 'diode with the folder model inserted');
    assert.equal(await ev(`${H}.stack.undoDepth`), depth1 + 1, 'one undo entry');
    assert.equal(await ev("document.querySelector('.ce-fsearch')?.open === true"), false, 'dialog closed after the pick');
    await ev(`${H}.stack.undo();true`);
    assert.equal(await ev(`${H}.doc.state.components.some((c)=>c.type==='diode')`), false);
    // a subcircuit picked in the dialog is placed as the "Subcircuito SPICE" black box (one undo entry), with a pin-side table in its inspector
    await ev("document.querySelector('#palette-folder-search').click();true");
    await wait(() => ev("document.querySelector('.ce-fsearch')?.open === true"), 'folder search dialog open again');
    await ev("(()=>{const k=document.querySelector('#fsearch-kind');k.value='';k.dispatchEvent(new Event('change',{bubbles:true}));const q=document.querySelector('#fsearch-query');q.value='div';q.dispatchEvent(new Event('input',{bubbles:true}));return true})()");
    const depthB = await ev(`${H}.stack.undoDepth`);
    await ev("document.querySelector('#fsearch-list .ce-fsearch-item[data-name=divider]').click();true");
    await wait(() => ev(`${H}.doc.state.components.some((c)=>c.type==='spice_subckt')`), 'subcircuit block inserted');
    assert.equal(await ev(`${H}.stack.undoDepth`), depthB + 1, 'one undo entry');
    assert.equal(await ev(`${H}.doc.state.components.some((c)=>c.id==='R1_X1')`), false, 'not flattened');
    const blk = () => ev(`(()=>{const c=${H}.doc.state.components.find((x)=>x.type==='spice_subckt');return JSON.stringify({id:c.id,pins:c.params.pins,sub:c.params.subckt,file:c.params.libraryFile})})()`).then(JSON.parse);
    const b0 = await blk();
    assert.deepEqual([b0.pins, b0.sub, b0.file], ['in:l,out:r,gnd:b', 'divider', 'parts.lib']);
    await ev(`${H}.view.inspector.show(${JSON.stringify(b0.id)});true`);
    await wait(() => ev("!!document.querySelector('[data-pin-side=out]')"), 'pin table in the inspector');
    await ev("(()=>{const s=document.querySelector('[data-pin-side=out]');s.value='l';s.dispatchEvent(new Event('change',{bubbles:true}));return true})()");
    await wait(async () => (await blk()).pins === 'in:l,out:l,gnd:b', 'pin side changed from the table');
    assert.equal(await ev(`${H}.doc.state.components.find((x)=>x.type==='spice_subckt').params.pins`), 'in:l,out:l,gnd:b');
    assert.match(await ev(`${H}.netlist.getFullText()`), /spice_subckt subckt=divider pins=in:l,out:l,gnd:b/);
    await ev(`${H}.stack.undo();${H}.stack.undo();true`);
    assert.equal(await ev(`${H}.doc.state.components.some((c)=>c.type==='spice_subckt')`), false);
    // the diode inspector has the same search, filtered to diodes: the pick sets the folder model level and the model
    await ev(`${H}.stack.addComponent({type:'diode',position:{x:300,y:300}});true`);
    const did = await ev(`${H}.doc.state.components.find((c)=>c.type==='diode').id`);
    await ev(`${H}.view.editParams(${JSON.stringify(did)});true`);
    const findBtn = "[...document.querySelectorAll('.eev-inspector button')].find((b)=>/(Buscar na pasta|Search the folder|Buscar en la carpeta)/.test(b.textContent))";
    assert.equal(await ev(`!!(${findBtn})`), true, 'diode: Search the folder button');
    await ev(`(${findBtn}).click();true`);
    await wait(() => ev("document.querySelector('.ce-fsearch')?.open === true"), 'dialog from the diode');
    assert.equal(await ev("document.querySelector('#fsearch-kind').disabled"), true, 'kind fixed to diodes');
    assert.deepEqual(JSON.parse(await items()), ['D:dfast']);
    // the diode style icons: the automatic and the standard style draw the same symbol, so one of them is shown (never two alike)
    assert.deepEqual(await ev("[...document.querySelectorAll('.eev-inspector [data-choice]')].map((b)=>b.dataset.choice).filter((c)=>/diode|schottky|zener|tvs/.test(c))"), ['automatic-diode', 'schottky', 'zener', 'tvs'], 'diode style icons without a duplicate');
    await ev("document.querySelector('#fsearch-list .ce-fsearch-item[data-name=dfast]').click();true");
    // the pick goes into the component at once (no Apply needed)
    await wait(() => ev(`${H}.doc.getComponent(${JSON.stringify(did)}).params.libraryModel === 'dfast' && ${H}.doc.getComponent(${JSON.stringify(did)}).params.modelLevel === 'folder-diode'`), 'diode: pick applied at once');
    assert.equal(await ev("document.querySelector('.eev-inspector [data-param=modelLevel]').value"), 'folder-diode');
    assert.equal(await ev("document.querySelector('.eev-inspector [data-field=folder-diode-selection]').selectedOptions[0].textContent.startsWith('dfast')"), true);
    await ev(`${H}.view.setSelection([]);true`);
    await ev(`${H}.stack.removeComponent(${JSON.stringify(did)});true`);
    // BJT and MOSFET have the same "model from the folder" level: the inspector lists only models of their type; Apply keeps the file reference
    for (const [type, kind, name, level, field] of [['npn_bipolar_transistor', 'NPN', 'qfast', 'folder-bjt', 'bjtModel'], ['n_channel_e_mosfet_transistor', 'NMOS', 'mfast', 'folder-mos', 'modelLevel']]) {
      await ev(`${H}.stack.addComponent({type:${JSON.stringify(type)},position:{x:300,y:300}});true`);
      const tid = await ev(`${H}.doc.state.components.find((c)=>c.type===${JSON.stringify(type)}).id`);
      await ev(`${H}.view.editParams(${JSON.stringify(tid)});true`);
      assert.equal(await ev(`!!(${findBtn})`), true, `${type}: Search the folder button`);
      await ev(`(${findBtn}).click();true`);
      await wait(() => ev("document.querySelector('.ce-fsearch')?.open === true"), `dialog from ${type}`);
      assert.deepEqual(JSON.parse(await items()), [`${kind}:${name}`], `${type}: only models of its type`);
      await ev(`document.querySelector('#fsearch-list .ce-fsearch-item[data-name=${name}]').click();true`);
      await wait(() => ev(`${H}.doc.getComponent(${JSON.stringify(tid)}).params.libraryModel === ${JSON.stringify(name)}`), `${type}: library model applied at once by the pick`);
      assert.equal(await ev(`document.querySelector('.eev-inspector [data-param=${field}]').value`), level);
      assert.equal(await ev("document.querySelector('.eev-inspector [data-field=folder-diode-selection]').selectedOptions[0].textContent.startsWith('" + name + "')"), true);
      await ev(`${H}.view.setSelection([]);true`);
      await ev(`${H}.stack.removeComponent(${JSON.stringify(tid)});true`);
    }
    // inserting a BJT model from the palette dialog gives a part that already uses it
    await ev("document.querySelector('#palette-folder-search').click();true");
    await wait(() => ev("document.querySelector('.ce-fsearch')?.open === true"), 'dialog for the BJT');
    await ev("document.querySelector('#fsearch-list .ce-fsearch-item[data-name=qfast]').click();true");
    await wait(() => ev(`${H}.doc.state.components.some((c)=>c.type==='npn_bipolar_transistor' && c.params.bjtModel==='folder-bjt' && c.params.libraryModel==='qfast')`), 'inserted BJT uses the folder model');
    await ev(`${H}.stack.undo();true`);
    // a circuit file that .includes the library opens through the folder's files
    await ev("document.querySelector('#folder-tree .ce-ffile[data-path=\"bench.cir\"]').click();true");
    await wait(async () => (await ev(`${H}.doc.state.components.some((c)=>c.id==='R1_X1')`)), 'bench opened');
    assert.equal(await ev(`${H}.doc.state.components.find((c)=>c.id==='R1_X1').params.value`), 2000);
    assert.equal(await ev("document.querySelector('#folder-tree .ce-ffile[aria-current=true]').dataset.path"), 'bench.cir');
    // the operating point of the opened circuit (voltage divider 2k/2k from 10 V with 1 Meg load)
    await ev(`${H}.runOperatingPoint()`);
    await wait(async () => (await ev("document.querySelector('#op-result')?.dataset.result")), 'op result');
    const v = JSON.parse(await ev("document.querySelector('#op-result').dataset.result"));
    assert.ok(Object.values(v).some((x) => x > 4.99 && x < 5.0), JSON.stringify(v));
    // without a folder the same text is an explicit error (never silently ignored)
    await ev(`${H}.folder.adopt({kind:'directory',name:'empty',entries:async function*(){}})`);
    assert.deepEqual(await ev(`${H}.openNetlistText('t\\nV1 a 0 1\\n.include "zz.lib"\\nX1 a 0 foo\\n.end\\n').ok`), false);
    await ev("document.querySelector('#ltab-parts').click();true");
    assert.equal(await ev("document.querySelector('#palette-body').hidden"), false);
    assert.match(await ev("document.querySelector('#palette-title').textContent"), /^(Componentes|Components|Componentes)$/);
  });

  await step('.step / .meas / .ic / .nodeset typed in the netlist: kept in the document, a transient with a .step draws one curve per value and tabulates the .meas of each, the operating point gets one column per value, errors name the line', async () => {
    await cdp('Emulation.setDeviceMetricsOverride', {width: 1366, height: 900, deviceScaleFactor: 1, mobile: false});
    await resetFresh();
    const text = 'rc steps\nV1 in 0 PULSE(0 5 0 1n 1n 1 2)\nR1 in out 1k\nC1 out 0 1u\n.step C1 1u 3u 1u\n.meas tran t63 WHEN v(out)=3.1606 RISE=1\n.meas tran vmax MAX v(out)\n.nodeset v(out)=0.1\n.tran 10u 6m\n.end\n';
    assert.equal(await ev(`${H}.openNetlistText(${JSON.stringify(text)}).ok`), true);
    // the directives are part of the document: they come back in the regenerated netlist text, in order
    const full = await ev(`${H}.netlist.getFullText()`);
    for (const card of ['.step C1 1u 3u 1u', '.meas tran t63 WHEN v(out)=3.1606 RISE=1', '.meas tran vmax MAX v(out)', '.nodeset v(out)=0.1']) assert.ok(full.includes(card), card + '\n' + full);
    await ev(`${H}.stack.setParam('C1','measureV',true);true`);
    await ev("(()=>{const s=document.querySelector('#sim-type');s.value='tran';s.dispatchEvent(new Event('change'));true})()");
    await ev("document.querySelector('#run-op').click();true");
    await wait(() => ev("JSON.parse(document.querySelector('#an-status').dataset.result||'null')?.kind==='tran'"), 'tran run');
    const tag = JSON.parse(await ev("JSON.stringify([...document.querySelectorAll('#an-status .ce-measures th')].map((t)=>t.textContent))"));
    assert.equal(tag.length, 4); assert.match(tag[1], /^C1=1e-6/); assert.match(tag[3], /^C1=3e-6/);
    const rows = JSON.parse(await ev("JSON.stringify([...document.querySelectorAll('#an-status .ce-measures tr')].slice(1).map((r)=>[...r.children].map((c)=>c.textContent)))"));
    assert.deepEqual(rows.map((r) => r[0]), ['t63', 'vmax']);
    const unit = (v) => parseFloat(v) * ({m: 1, u: 1e-3, n: 1e-6}[v.trim().slice(-1)] ?? 1e3);   // ms; a bare number is in seconds
    const t63 = rows[0].slice(1).map((v) => (/[munkM]$/.test(v) ? unit(v) : parseFloat(v) * 1e3));   // R*C = 1, 2, 3 ms
    assert.ok(Math.abs(t63[0] - 1) < 0.05 && Math.abs(t63[1] - 2) < 0.1 && Math.abs(t63[2] - 3) < 0.15, JSON.stringify(rows[0]));
    assert.equal(await ev(`${H}.results.last.spec.axes[0].traces.length`), 3);   // one signal x three steps
    assert.deepEqual(JSON.parse(await ev(`JSON.stringify(${H}.results.last.spec.axes[0].traces.map((t)=>t.name))`)).map((n) => n.replace(/^.*\[|\]$/g, '')), ['C1=1e-6', 'C1=2e-6', 'C1=3e-6']);
    // the final script gets the same runs as one matrix per signal (a column per step) and the vector of the stepped values
    assert.deepEqual(await ev(`(()=>{const s=${H}.results.last.signals;return {t:s.t instanceof Float64Array,cols:Object.values(s).filter((v)=>v&&v.columns).map((v)=>v.columns.length),step:Array.from(s.C1)}})()`), {t: true, cols: [3], step: [1e-6, 2e-6, 3e-6]});
    // the operating point with a .step: one column per value
    await ev("(()=>{const s=document.querySelector('#sim-type');s.value='op';s.dispatchEvent(new Event('change'));true})()");
    await ev("document.querySelector('#run-op').click();true");
    await wait(() => ev("!!document.querySelector('#op-result')?.dataset.result"), 'op run');
    assert.equal(await ev("document.querySelectorAll('#ws-head th').length"), 7);
    // a wrong directive is an error on its own line and the document stays as it was
    const before = JSON.stringify(await ev(`${H}.doc.state.meta`));
    assert.equal(await ev(`${H}.openNetlistText('t\\nV1 a 0 1\\nR1 a 0 1k\\n.meas tran m BOGUS v(a)\\n.end\\n').ok`), false);
    assert.equal(JSON.stringify(await ev(`${H}.doc.state.meta`)), before);
  });

  await step('folder save: Save over the opened file, Save as asks for a name (subfolder allowed, overwrite asks, invalid names refused), the saved file is listed and reopens the drawing', async () => {
    await cdp('Emulation.setDeviceMetricsOverride', {width: 1366, height: 900, deviceScaleFactor: 1, mobile: false});
    await resetFresh();
    await ev(`(()=>{
      class FFile{constructor(n,t=''){this.kind='file';this.name=n;this.text=t}async getFile(){return new File([this.text],this.name)}async createWritable(){const f=this;let d='';return {write:async(x)=>{d=typeof x==='string'?x:await x.text()},close:async()=>{f.text=d},abort:async()=>{}}}}
      class FDir{constructor(n,ch=[]){this.kind='directory';this.name=n;this.c=new Map(ch.map((h)=>[h.name,h]))}async*entries(){for(const e of this.c)yield e}async queryPermission(){return 'granted'}async requestPermission(){return 'granted'}
        async getDirectoryHandle(n,o){if(!this.c.has(n)){if(!o?.create)throw new Error('nf');this.c.set(n,new FDir(n))}return this.c.get(n)}
        async getFileHandle(n,o){if(!this.c.has(n)){if(!o?.create)throw new Error('nf');this.c.set(n,new FFile(n))}return this.c.get(n)}}
      window.__root=new FDir('proj');window.__ask=[];window.__answers=[];window.__confirm=true;
      window.prompt=(m,d)=>{window.__ask.push(d);return window.__answers.shift()??null};window.confirm=()=>window.__confirm;
      return true})()`);
    const A = (t, x, y) => ev(`${H}.stack.addComponent({type:${JSON.stringify(t)},position:{x:${x},y:${y}}});true`);
    const P2 = (c, p) => `{componentId:${JSON.stringify(c)},portId:${JSON.stringify(p)}}`;
    const W = (a, b) => ev(`${H}.stack.addWire({from:${a},to:${b}});true`);
    await A('vsource', 60, 120); await A('resistor', 160, 60); await A('ground', 330, 160);
    await W(P2('V1', 'plus'), P2('R1', 'a')); await W(P2('R1', 'b'), P2('GND1', 'gnd')); await W(P2('V1', 'minus'), P2('GND1', 'gnd'));
    await ev("document.querySelector('#ltab-folder').click();true");
    await ev(`${H}.folder.adopt(window.__root)`);
    assert.equal(await ev("document.querySelector('#folder-save').hidden"), false);
    // Save with nothing opened from the folder asks for a name; a subfolder in the name is created
    await ev("window.__answers=['filters/lp'];document.querySelector('#folder-save').click();true");
    await wait(() => ev("window.__root.c.has('filters')&&window.__root.c.get('filters').c.has('lp.cir')"), 'file written');
    const text = await ev("window.__root.c.get('filters').c.get('lp.cir').text");
    assert.match(text, /^[^\n]+\nV1 /m); assert.match(text, /\n\.end\s*$/); assert.ok(/@pos|@wire/.test(text), 'layout comments kept');
    assert.match(await ev("document.querySelector('#folder-status').textContent"), /filters\/lp\.cir/);
    // the file is listed (expand the folder) and is now the opened one: a second Save overwrites it without asking
    await ev("document.querySelector('#folder-tree .ce-fdir[data-path=filters]').click();true");
    await wait(() => ev("!!document.querySelector('#folder-tree .ce-ffile[data-path=\"filters/lp.cir\"]')"), 'listed');
    await ev(`${H}.stack.setParam('R1','value',2200);true`);
    await ev("window.__ask=[];document.querySelector('#folder-save').click();true");
    await wait(() => ev("window.__root.c.get('filters').c.get('lp.cir').text.includes('R1 ')&&window.__root.c.get('filters').c.get('lp.cir').text.includes('2.2k')"), 'overwritten');
    assert.equal(await ev("window.__ask.length"), 0, 'no prompt: it saves over the opened file');
    // Save as: asks, a name that exists asks again to replace (declined = nothing changes), an invalid name is refused
    const keep = await ev("window.__root.c.get('filters').c.get('lp.cir').text");
    await ev("window.__confirm=false;window.__answers=['filters/lp.cir'];document.querySelector('#folder-saveas').click();true"); await sleep(250);
    assert.equal(await ev("window.__root.c.get('filters').c.get('lp.cir').text"), keep);
    await ev("window.__answers=['bad:name'];document.querySelector('#folder-saveas').click();true"); await sleep(150);
    assert.match(await ev("document.querySelector('#folder-status').textContent"), /bad:name/);
    assert.equal(await ev("window.__root.c.size"), 1, 'only the filters folder');
    await ev("window.__answers=['copy2'];document.querySelector('#folder-saveas').click();true");
    await wait(() => ev("window.__root.c.has('copy2.cir')"), 'save as');
    // the saved file reopens the drawing (one undo entry) through the folder
    await resetFresh();
    await ev("document.querySelector('#folder-refresh').click();true");
    await wait(() => ev("!!document.querySelector('#folder-tree .ce-ffile[data-path=\"copy2.cir\"]')"), 'copy listed');
    await ev("document.querySelector('#folder-tree .ce-ffile[data-path=\"copy2.cir\"]').click();true");
    await wait(() => ev(`${H}.doc.state.components.some((c)=>c.id==='R1')`), 'reopened');
    assert.equal(await ev(`${H}.doc.state.components.find((c)=>c.id==='R1').params.value`), 2200);
  });

  await step('left tabs are icons only in the order Folder, Components, Netlist, Scripts; the Scripts tab holds the initial and final script (hidden notes with a role, not drawn on the canvas), the text round-trips, copy skips them', async () => {
    await resetFresh();
    assert.deepEqual(await ev("[...document.querySelectorAll('.ce-ltabs .ce-ltab')].map((b)=>b.id)"), ['ltab-folder', 'ltab-parts', 'ltab-netlist', 'ltab-scripts']);
    assert.deepEqual(await ev("[...document.querySelectorAll('.ce-ltabs .ce-ltab')].map((b)=>[b.textContent.trim(), !!b.querySelector('svg'), !!b.title, !!b.getAttribute('aria-label')])"), [['', true, true, true], ['', true, true, true], ['', true, true, true], ['', true, true, true]]);
    assert.equal(await ev("document.querySelector('#palette-script-init')"), null, 'no script buttons in the palette any more');
    const roleCount = (role) => ev(`${H}.doc.state.components.filter((c)=>c.params?.role==='${role}').length`);
    await ev("document.querySelector('#ltab-scripts').click();true");
    assert.equal(await ev("document.querySelector('#scripts-body').hidden"), false);
    assert.equal(await roleCount('init'), 0);
    await ev(`${H}.view.setScriptText('init','Rl = 2000;\\nf0 = 1e3;');true`);
    assert.equal(await roleCount('init'), 1);
    assert.equal(await ev(`${H}.view.scriptText('init')`), 'Rl = 2000;\nf0 = 1e3;');
    assert.equal(await ev("document.querySelectorAll('#canvas .eev-comp[data-type=note]').length"), 0, 'the script note is not drawn on the canvas');
    await ev(`${H}.view.setScriptText('init','Rl = 2200;');true`);
    assert.equal(await roleCount('init'), 1, 'a second write edits the same block');
    await ev(`${H}.view.setScriptText('post','plot(t, t);');true`);
    assert.equal(await roleCount('post'), 1);
    await ev(`${H}.view.selectComponents(${H}.doc.state.components.map((c)=>c.id));true`);
    await key('d', 'KeyD', 68, CTRL);
    assert.equal(await roleCount('init'), 1, 'Ctrl+D does not duplicate a script');
    const text = await ev(`${H}.netlist.getFullText()`);
    assert.match(text, /@note \S+ [-\d.]+ [-\d.]+ r0 14 Rl_%3D_2200%3B\S*/);
    assert.equal((text.match(/"role"|%22role%22/g) ?? []).length >= 2, true, 'both roles in the text');
    // undo goes back to the previous text and the tab follows
    await key('z', 'KeyZ', 90, CTRL);
  });

  await step('Scripts tab ▶: the initial script runs in a Worker and lists the variables, shows the error with its line, the final script ▶ is disabled before a simulation', async () => {
    await resetFresh();
    await ev("document.querySelector('#ltab-scripts').click();true");
    await ev(`${H}.view.setScriptText('init','Rl = 2000;\\nf0 = 1e3;\\nk = Rl/2;');true`);
    await ev("document.querySelector('#script-run-init').click();true");
    await wait(() => ev("document.querySelector('#script-out-init').textContent.includes('k = 1000')"), 'variables listed');
    assert.match(await ev("document.querySelector('#script-out-init').textContent"), /Rl = 2000[\s\S]*f0 = 1000/);
    // the same variables are rows of the Workspace table (upper right), with size and class
    assert.deepEqual(await ev("[...document.querySelectorAll('#ws-body tr[data-group=script]')].map((r)=>[...r.children].map((c)=>c.textContent).join('|'))"), ['Rl|Initial|2000|1×1|double', 'f0|Initial|1000|1×1|double', 'k|Initial|1000|1×1|double']);
    assert.equal(await ev("document.querySelector('#ws-table').hidden"), false);
    // an undefined variable: error with the line
    await ev(`${H}.view.setScriptText('init','a = 1;\\nb = zzz + 1;');true`);
    await ev("document.querySelector('#script-run-init').click();true");
    await wait(() => ev("document.querySelector('#script-out-init').dataset.state==='error'"), 'error shown');
    assert.match(await ev("document.querySelector('#script-out-init').textContent"), /zzz|line 2|linha 2/i);
    // the final script: ▶ disabled until there is a simulation result
    assert.equal(await ev("document.querySelector('#script-run-post').disabled"), true);
  });

  await step('workspace panel: the operating point lists V(node) rows (right column, over the figures); an edit clears them, the script variables stay', async () => {
    await resetExample();
    assert.ok((await rect('#panel-workspace')).y < (await rect('#fig-host')).y, 'workspace above the figures');
    assert.ok((await rect('#panel-workspace')).x > (await rect('#canvas')).x + (await rect('#canvas')).w - 2, 'workspace in the right column');
    assert.ok((await rect('#panel-components')).x < (await rect('#canvas')).x, 'inputs (components / folder / netlist) in the left column');
    await ev("document.querySelector('#run-op').click();true");
    await wait(() => ev("document.querySelector('#op-result').dataset.result!==undefined"), 'operating point');
    const names = await ev("[...document.querySelectorAll('#ws-body tr[data-group=result] th')].map((t)=>t.textContent)");
    assert.ok(names.length >= 2 && names.every((n) => /^V\(|^Vd\(|^Id\(/.test(n)), JSON.stringify(names));
    assert.deepEqual(await ev("[...document.querySelectorAll('#ws-head th')].map((t)=>t.textContent)"), ['Name', 'Type', 'Value', 'Size', 'Class']);
    await ev(`${H}.stack.setParam('R1','value',4700);true`);
    await wait(() => ev("document.querySelectorAll('#ws-body tr[data-group=result]').length===0"), 'an edit clears the results');
  });

  await step('expressions in value fields: R1 = Rl/2 over the initial script, the solver gets the evaluated number, the row R1.value shows it, a plain number drops the expression, an undefined variable is an error', async () => {
    await resetExample();
    await ev(`${H}.view.setScriptText('init','Rl = 2000;');true`);
    await ev(`${H}.stack.setParam('${RA}','exprs',JSON.stringify({value:'Rl/2'}));true`);
    assert.match(await ev(`${H}.netlist.getFullText()`), new RegExp(`@params ${RA} [^\\n]*exprs=`), 'the expression is kept in the text');
    await ev("document.querySelector('#run-op').click();true");
    await wait(() => ev(`[...document.querySelectorAll('#ws-body tr')].some((r)=>r.children[0].textContent==='${RA}.value')`), 'expression row');
    assert.equal(await ev(`[...document.querySelectorAll('#ws-body tr')].find((r)=>r.children[0].textContent==='${RA}.value').children[2].textContent`), '1k');
    // an undefined variable stops the simulation with its name
    await ev(`${H}.stack.setParam('${RA}','exprs',JSON.stringify({value:'Rzz/2'}));true`);
    await ev("document.querySelector('#run-op').click();true");
    await wait(() => ev("/Rzz/.test(document.querySelector('#op-result').textContent)"), 'error names the variable');
    // clearing the expression goes back to the stored number
    await ev(`${H}.stack.setParam('${RA}','exprs','');true`);
    await ev("document.querySelector('#run-op').click();true");
    await wait(() => ev("document.querySelector('#op-result').dataset.result!==undefined && !/Rzz/.test(document.querySelector('#op-result').textContent)"), 'plain run again');
  });

  await step('final script: ▶ stays disabled until a simulation, then runs over the signals (t and one vector per measured signal), lists what it defined as Workspace rows and draws its plot as a new figure; an edit disables it again', async () => {
    await resetExample();
    await ev(`${H}.view.setScriptText('post','n = length(t);');true`);
    await ev("document.querySelector('#ltab-scripts').click();true");
    assert.equal(await ev("document.querySelector('#script-run-post').disabled"), true, '▶ disabled before a simulation');
    await ev(`${H}.stack.setParam('${RA}','measureV',true);true`);
    await ev("(()=>{const e=document.querySelector('#sim-type');e.value='tran';e.dispatchEvent(new Event('change',{bubbles:true}));return true})()");
    await ev("document.querySelector('#run-op').click();true");
    await wait(() => ev("JSON.parse(document.querySelector('#an-status').dataset.result||'{}').kind==='tran'"), 'transient drawn', 30000);
    const shown = await ev("JSON.parse(document.querySelector('#an-status').dataset.result).signals");
    assert.ok(shown.length >= 1, 'the example has a measured signal');
    const id = shown[0].replace(/[^A-Za-z0-9_]/g, '_');
    await ev(`${H}.view.setScriptText('post','n = length(t);\\npk = max(${id});\\nplot(t, ${id});');true`);
    // setParam is an edit: it clears the results, so simulate again and select the block without editing
    await ev("document.querySelector('#run-op').click();true");
    await wait(() => ev("JSON.parse(document.querySelector('#an-status').dataset.result||'{}').kind==='tran'"), 'transient again', 30000);
    const tabs = await ev("document.querySelectorAll('#fig-host .s-fig-tab').length");
    await wait(() => ev("!document.querySelector('#script-run-post').disabled"), '▶ enabled after the simulation');
    await ev("document.querySelector('#script-run-post').click();true");
    await wait(() => ev("document.querySelector('#script-out-post').dataset.state==='ok'"), 'final ran (or error: ' + 'see out)', 20000);
    assert.match(await ev("document.querySelector('#script-out-post').textContent"), /n = \d+[\s\S]*pk = /);
    assert.deepEqual(await ev("[...document.querySelectorAll('#ws-body tr[data-group=final] th')].map((t)=>t.textContent)"), ['n', 'pk']);
    await wait(() => ev(`document.querySelectorAll('#fig-host .s-fig-tab').length===${tabs + 1}`), 'the plot became a new figure tab');
    // an edit: results and the final variables go, ▶ is disabled again
    await ev(`${H}.stack.setParam('${RA}','value',3300);true`);
    await wait(() => ev("document.querySelectorAll('#ws-body tr[data-group=final]').length===0"), 'final rows cleared');
  });

  await step('editing the final script after a simulation keeps the results and the Workspace variables, so ▶ final still runs (only the drawing, the netlist and the initial script invalidate them)', async () => {
    await resetExample();
    await ev(`${H}.view.setScriptText('init','k = 2;');true`);
    await ev(`${H}.stack.setParam('${RA}','measureV',true);true`);
    await ev("document.querySelector('#ltab-scripts').click();true");
    await ev("(()=>{const e=document.querySelector('#sim-type');e.value='tran';e.dispatchEvent(new Event('change',{bubbles:true}));return true})()");
    await ev("document.querySelector('#run-op').click();true");
    await wait(() => ev("JSON.parse(document.querySelector('#an-status').dataset.result||'{}').kind==='tran'"), 'transient drawn', 30000);
    const rows = await ev("document.querySelectorAll('#ws-body tr').length");
    assert.ok(rows > 0, 'the Workspace lists the simulation');
    await ev(`${H}.view.setScriptText('post','m = k * 3;');true`);   // the person types
    await wait(() => ev("!document.querySelector('#script-run-post').disabled"), '▶ final stays enabled after editing the final script');
    assert.equal(await ev("document.querySelectorAll('#ws-body tr').length"), rows, 'the Workspace rows stay');
    await ev("document.querySelector('#script-run-post').click();true");
    await wait(() => ev("document.querySelectorAll('#ws-body tr[data-group=final]').length===1"), 'final ran: its variable is a row', 20000);
    assert.deepEqual(await ev("[...document.querySelectorAll('#ws-body tr[data-group=final] th')].map((t)=>t.textContent)"), ['m']);
    // the initial script is part of the simulation: editing it does invalidate
    await ev(`${H}.view.setScriptText('init','k = 5;');true`);
    await wait(() => ev("document.querySelector('#script-run-post').disabled"), '▶ final disabled after editing the initial script');
  });
  await step('final script over the operating point: ▶ enables after the OP, the script sees one scalar per node voltage', async () => {
    await resetExample();
    await ev(`${H}.view.setScriptText('post','s = 0;');true`);
    await ev("document.querySelector('#ltab-scripts').click();true");
    assert.equal(await ev("document.querySelector('#script-run-post').disabled"), true, '▶ disabled before the OP');
    await ev("(()=>{const e=document.querySelector('#sim-type');e.value='op';e.dispatchEvent(new Event('change',{bubbles:true}));return true})()");
    await ev("document.querySelector('#run-op').click();true");
    await wait(() => ev("document.querySelector('#op-result').dataset.result!==undefined"), 'operating point', 30000);
    const nodeRow = await ev("[...document.querySelectorAll('#ws-body tr[data-group=result] th')].map((t)=>t.textContent).find((n)=>/^V\\(/.test(n))");
    const id = nodeRow.replace(/[^A-Za-z0-9_]/g, '_');
    await ev(`${H}.view.setScriptText('post','s = ${id} * 2;');true`);
    await ev("document.querySelector('#run-op').click();true");
    await wait(() => ev("document.querySelector('#op-result').dataset.result!==undefined"), 'operating point again', 30000);
    await wait(() => ev("!document.querySelector('#script-run-post').disabled"), '▶ enabled after the OP');
    await ev("document.querySelector('#script-run-post').click();true");
    await wait(() => ev("document.querySelectorAll('#ws-body tr[data-group=final]').length===1"), 'final ran: its variable is a row', 20000);
    assert.deepEqual(await ev("[...document.querySelectorAll('#ws-body tr[data-group=final] th')].map((t)=>t.textContent)"), ['s']);
  });

  await step('palette categories are collapsible (Basic open, the others closed), the search opens the ones with matches, the state is remembered', async () => {
    await resetFresh();
    await ev("document.querySelector('#ltab-parts').click();true");
    const cats = await ev("[...document.querySelectorAll('#palette .fs-cat')].map((s)=>[s.dataset.cat, s.querySelector('.fs-cat-btn').getAttribute('aria-expanded')])");
    assert.equal(cats[0][0], 'basic'); assert.equal(cats[0][1], 'true');
    assert.ok(cats.slice(1).every(([, open]) => open === 'false'), JSON.stringify(cats));
    await ev("document.querySelector('#cats-toggle').click();true");
    assert.ok(await ev("[...document.querySelectorAll('#palette .fs-cat')].every((s)=>s.querySelector('.fs-cat-btn').getAttribute('aria-expanded')==='false')"), 'with one open the toggle closes all');
    await ev("document.querySelector('#cats-toggle').click();true");
    assert.ok(await ev("[...document.querySelectorAll('#palette .fs-cat')].every((s)=>s.querySelector('.fs-cat-btn').getAttribute('aria-expanded')==='true')"), 'with all closed the toggle opens all');
    await ev("document.querySelector('#palette .fs-cat-btn').click();true");
    assert.equal(await ev("document.querySelector('#palette .fs-cat-btn').getAttribute('aria-expanded')"), 'false');
    assert.equal(await ev("document.querySelector('#palette .fs-cat .ce-palette-list').hidden"), true);
    await ev("document.querySelector('#palette .fs-cat-btn').click();true");
  });

  await step('Workspace right-click menu: Plot draws a figure, "write the plot in the final script" appends the lines to the final script and opens the Scripts tab', async () => {
    await resetExample();
    await ev(`${H}.stack.setParam('${RA}','measureV',true);true`);
    await ev("(()=>{const e=document.querySelector('#sim-type');e.value='tran';e.dispatchEvent(new Event('change',{bubbles:true}));return true})()");
    await ev("document.querySelector('#run-op').click();true");
    await wait(() => ev("JSON.parse(document.querySelector('#an-status').dataset.result||'{}').kind==='tran'"), 'transient drawn', 30000);
    await wait(() => ev("document.querySelectorAll('#ws-body tr[data-group=result]').length>0"), 'result rows');
    const row = "[...document.querySelectorAll('#ws-body tr[data-group=result]')].find((r)=>/^V[(]/.test(r.dataset.name))";
    const tabs = await ev("document.querySelectorAll('#fig-host .s-fig-tab').length");
    await ev(`(()=>{const r=${row};const b=r.getBoundingClientRect();r.dispatchEvent(new MouseEvent('contextmenu',{bubbles:true,cancelable:true,clientX:b.left+10,clientY:b.top+5}));return true})()`);
    assert.deepEqual(await ev("[...document.querySelectorAll('.ce-ctx .ce-ctx-item')].map((b)=>b.dataset.id)"), ['origin', 'plot', 'write']);
    await ev("document.querySelector('.ce-ctx [data-id=plot]').click();true");
    await wait(() => ev(`document.querySelectorAll('#fig-host .s-fig-tab').length===${tabs + 1}`), 'the plot became a figure tab', 20000);
    assert.equal(await ev("!!document.querySelector('.ce-ctx')"), false, 'menu closed');
    await ev(`(()=>{const r=${row};const b=r.getBoundingClientRect();r.dispatchEvent(new MouseEvent('contextmenu',{bubbles:true,cancelable:true,clientX:b.left+10,clientY:b.top+5}));return true})()`);
    await ev("document.querySelector('.ce-ctx [data-id=write]').click();true");
    assert.match(await ev(`${H}.view.scriptText('post')`), /figure;\nplot\(t, V_\w+\);\ntitle\('V\(/);
    assert.equal(await ev("document.querySelector('#scripts-body').hidden"), false, 'Scripts tab opened');
  });

  await step('wires stay on the grid: pulling wires between the pins of a diode bridge (pin to pin, to a free point) and dragging their segments never leaves a vertex off the grid', async () => {
    await resetFresh();
    const place = (type, x, y, rotation = 0) => ev(`${H}.stack.addComponent({type:'${type}',position:{x:${x},y:${y}},rotation:${rotation}})`);
    const D = [];
    for (const [x, y, r] of [[200, 100, 45], [300, 100, 0], [200, 200, 0], [300, 200, 90]]) D.push(await place('diode', x, y, r % 90 ? 0 : r));
    const V = await place('vsource', 100, 150), R = await place('resistor', 400, 150, 90), G = await place('ground', 400, 260);
    const off = () => ev(`(()=>{const bad=[];for(const w of ${H}.doc.state.wires){for(const p of ${H}.doc.wirePoints(w.id)){if(p.x%10||p.y%10)bad.push([w.id,p.x,p.y]);}}return bad})()`);
    const ports = () => ev(`(()=>{const o=[];for(const c of ${H}.doc.state.components)for(const p of ${H}.doc.ports(c.id))o.push({c:c.id,p:p.id,x:p.position.x,y:p.position.y});return o})()`);
    const all = await ports();
    const pick = (i) => all[i % all.length];
    for (let i = 0; i < 14; i++) {
      const a = pick(i * 3), b = pick(i * 5 + 2);
      const ca = await client(a.x, a.y), cb = i % 3 === 0 ? await client(a.x + 53 + i, a.y + 37 + 3 * i) : await client(b.x, b.y);
      await drag(ca, cb);
      const bad = await off();
      assert.deepEqual(bad, [], `off grid after pull ${i}`);
    }
    // drag segments / vertices of every wire
    for (const w of await ev(`${H}.doc.state.wires.map((w)=>w.id)`)) {
      const pts = await ev(`${H}.doc.wirePoints('${w}')`);
      for (let k = 0; k + 1 < pts.length; k++) {
        const m = {x: (pts[k].x + pts[k + 1].x) / 2, y: (pts[k].y + pts[k + 1].y) / 2};
        const c0 = await client(m.x, m.y), c1 = await client(m.x + 27, m.y + 33);
        await drag(c0, c1);
        const bad = await off();
        assert.deepEqual(bad, [], `off grid after dragging a segment of ${w}`);
      }
    }
    assert.deepEqual(await off(), []);
  });

  await step('a wire dragged over a component body goes around it and returns to its route', async () => {
    await resetFresh();
    const place = (type, x, y, rotation = 0) => ev(`${H}.stack.addComponent({type:'${type}',position:{x:${x},y:${y}},rotation:${rotation}})`);
    const A = await place('resistor', 100, 100), B = await place('resistor', 400, 100), X = await place('vsource', 250, 200);
    const pa = await ev(`${H}.doc.ports('${A}').map((p)=>({id:p.id,x:p.position.x,y:p.position.y}))`), pb = await ev(`${H}.doc.ports('${B}').map((p)=>({id:p.id,x:p.position.x,y:p.position.y}))`);
    const a = pa.sort((u, v) => v.x - u.x)[0], b = pb.sort((u, v) => u.x - v.x)[0];
    await drag(await client(a.x, a.y), await client(b.x, b.y));
    const crossings = () => ev(`(()=>{const sc=${H}.view.getScene(),bad=[];for(const w of sc.wires)for(let i=1;i<w.points.length;i++){const p=w.points[i-1],q=w.points[i];for(const c of sc.components){const b=c.bbox,x0=b.x+3,x1=b.x+b.w-3,y0=b.y+3,y1=b.y+b.h-3;if(Math.max(Math.min(p.x,q.x),x0)<Math.min(Math.max(p.x,q.x),x1)&&Math.max(Math.min(p.y,q.y),y0)<Math.min(Math.max(p.y,q.y),y1)||(p.x===q.x&&p.x>x0&&p.x<x1&&Math.min(p.y,q.y)<y1&&Math.max(p.y,q.y)>y0)||(p.y===q.y&&p.y>y0&&p.y<y1&&Math.min(p.x,q.x)<x1&&Math.max(p.x,q.x)>x0))bad.push([w.id,c.id])}}return bad})()`);
    const wid = await ev(`${H}.doc.state.wires[0].id`);
    const pts = await ev(`${H}.doc.wirePoints('${wid}')`);
    const k = pts.findIndex((p, i) => i > 0 && p.y === pts[i - 1].y && Math.abs(p.x - pts[i - 1].x) >= 60);
    assert.ok(k > 0, 'a horizontal segment to drag');
    const m = {x: (pts[k].x + pts[k - 1].x) / 2, y: pts[k].y};
    await drag(await client(m.x, m.y), await client(m.x, m.y + 100));
    assert.deepEqual(await crossings(), [], 'no wire runs through a component body');
    const end = await ev(`${H}.doc.wirePoints('${wid}')`);
    assert.deepEqual([end[0], end[end.length - 1]], [pts[0], pts[pts.length - 1]], 'ends stay attached');
  });

  await step('no console errors, no CSP violations', async () => { assert.deepEqual(consoleErrors, []); });

  // ---- screenshots ----
  if (arg('screenshot-wiring')) {
    await mouse('mouseMoved', {x: 5, y: 5}, {buttons: 0});
    await ev(`${H}.view.fit();true`); await sleep(100);
    await shot(arg('screenshot-wiring'));
    if (arg('screenshot-hover')) {
      await ev(`${H}.view.setTool('wire');true`);
      const w0 = await wpts((await state()).wires[0].id);
      const k0 = w0.findIndex((p, i) => i > 0 && p.y === w0[i - 1].y && Math.abs(p.x - w0[i - 1].x) >= 20);
      const hp = await client((w0[k0].x + w0[k0 - 1].x) / 2 + 3, w0[k0].y + 2);
      await mouse('mouseMoved', hp, {buttons: 0}); await sleep(80);
      await shot(arg('screenshot-hover'));
    }
  }
  if (arg('screenshot')) {
    await ev(`${H}.stack.undo();${H}.stack.undo();true`);
    await ev("(()=>{const c=document.querySelector('#show-visual');c.checked=false;c.dispatchEvent(new Event('change'));})()");
    await ev(`${H}.loadExample();${H}.view.fit();true`);
    await ev(`${H}.view.selectComponents(['R2']);true`);
    if (arg('screenshot2')) await shot(arg('screenshot2'));
    await ev(`${H}.view.editParams('R2');document.querySelector('#run-op').click();true`);
    await sleep(150);
    await shot(arg('screenshot'));
    if (arg('screenshot-narrow')) {
      await cdp('Emulation.setDeviceMetricsOverride', {width: 480, height: 1100, deviceScaleFactor: 1, mobile: false});
      await sleep(200);
      await ev(`${H}.view.fit();true`); await sleep(100);
      await shot(arg('screenshot-narrow'));
    }
  }
  if (arg('screenshot-netlist')) {      // editable netlist with a named node and one error diagnostic
    await ev("document.querySelector('#netlist-layout').checked&&document.querySelector('#netlist-layout').click();true");
    await ev("document.querySelector('#netlist-layout').checked||document.querySelector('#netlist-layout').click();true");
    await resetExample();
    await nlReplace(rx(RA), 'N002', 'out'); await nlReplace(rx(RB), 'N002', 'out');
    await wait(async () => ev(`${H}.doc.state.components.some(c=>c.type==='netlabel')`), 'label');
    await click({x: 700, y: 60});                       // blur: the text is regenerated with the label and its layout
    await ev("document.querySelector('#ce-layout').style.setProperty('--ce-h-netlist','470px');true");
    await ev(`${H}.view.fit();true`);
    await nlReplace(rx(RB), '2k', '2x2');
    await wait(async () => (await status()) === 'error', 'error');
    const el = await nlLine(rx(RB));
    await ev(`${NL}.editor.view.scrollDOM.scrollTop=0;${NL}.editor.goToLine(${el}, 1);true`);
    await sleep(250);
    await shot(arg('screenshot-netlist'));
  }
  failed = results.some(([ok]) => !ok);
  console.log(`Browser: ${(await json('/json/version')).Browser}; ${results.filter(([ok]) => ok).length}/${results.length} passed`);
} catch (e) { failed = true; console.error(e); }
finally { socket?.close(); child.kill(); server.close(); await sleep(200); await rm(profile, {recursive: true, force: true}).catch(() => {}); }
process.exit(failed ? 1 : 0);
