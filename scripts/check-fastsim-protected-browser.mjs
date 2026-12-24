// Real-browser check of the protected mode (docs/FAST-SIM.md, "Modo protegido"): every way of changing the model leaves it as it was, what the author
// released can change, the reader's probes come and go, and the copy is free. Compares the model, not the buttons.
// Usage: CHROME=/usr/bin/google-chrome EEVL_CHROME_NO_SANDBOX=1 node scripts/check-fastsim-protected-browser.mjs [--shots=<dir>]
import assert from 'node:assert/strict';
import {launchPage, sleep} from './lib/browser-page.mjs';

const shots = process.argv.find((a) => a.startsWith('--shots='))?.slice(8);
const page = await launchPage({shots});
const {ev, wait, size, shot, cdp, runtimeErrors} = page;
const T = 'window.__fastSimTest', J = JSON.stringify;
const MODEL = `evlm 1
model t
  parameters
    k = param(3, min=1, max=9, open=true, label='Ganho')
    r = param(1)
  end
  \`\`\`evls init
  g = 2*k;
  \`\`\`
  netlist
    G = ground(p=gnd)
    V = vdc(p=x, n=gnd, V=g)
    R1 = resistor(p=x, n=y, R=r)
    X = box(p=y, n=gnd)
    L1 = inductor(p=y, n=gnd, L=1e-3)
  end
  probes
    vx = probe(net=R1.p)
  end
  simulation = transient(tStop=1e-3, dt=1e-5)
  model box
  ports
    p = electrical()
    n = electrical()
  end
  netlist
    R2 = resistor(p=p, n=n, R=1)
  end
  end
end
`;
const LINK = {kind: 'link', origin: 'https://raw.githubusercontent.com/ana/pesquisa/0123456789abcdef0123456789abcdef01234567/t.evlm', sha256: 'ab'.repeat(32)};
/** Everything that is the author's: the model without the reader's probes and the values of the released parameters. */
const author = () => ev(`(()=>{const m=structuredClone(${T}.buildModel());m.probes=m.probes.filter(p=>p.name==='vx');for(const p of Object.values(m.parameters))if(p.open)delete p.value;return JSON.stringify(m)})()`);
const status = () => ev("document.querySelector('#run-status').textContent");
const key = async (k, modifiers = 0) => { for (const type of ['rawKeyDown', 'keyUp']) await cdp('Input.dispatchKeyEvent', {type, key: k, code: k.length === 1 ? `Key${k.toUpperCase()}` : k, windowsVirtualKeyCode: {Delete: 46, ArrowRight: 39}[k] ?? k.toUpperCase().charCodeAt(0), modifiers}); };
const cell = (name) => `[...document.querySelectorAll('#pane-model .fs-table tr')].find(r=>r.querySelector('[data-col=name]')?.value===${J(name)}).querySelector('td [data-col=value]')`;
const type = (sel, v) => ev(`(()=>{const i=${sel};i.value=${J(v)};i.dispatchEvent(new Event('input'));i.dispatchEvent(new Event('change'));return true})()`);
const quiet = (code) => ev(`(()=>{try{${code}}catch(e){if(e.code!=='protected')throw e}return true})()`);
async function run() {
  await ev("(document.querySelector('#run-status').textContent='',true)"); await ev(`${T}.runSimulation()`);
  await wait(async () => /finished in|Simulation error|Invalid model/.test(await status()), 'end of the run'); assert.match(await status(), /finished in/);
  const signals = await ev("Object.entries(window.__fastSimLastResult.signals).map(([n,v])=>[n,+Array.from(v).at(-1).toFixed(9)])");
  assert.ok(signals.length, 'recorded signals: ' + (await ev("document.querySelector('#dock-right').textContent.slice(0,900)")));
  return signals;
}
try {
  await size(1366, 850);
  await page.navigate('/experiments/fast-sim/index.html?test=1');
  await wait(() => ev("document.documentElement.dataset.ready==='1'"), 'ready');
  await ev("(()=>{const s=document.querySelector('#language');s.value='en';s.dispatchEvent(new Event('change'));return true})()");
  assert.equal(await ev("document.querySelector('#lock-bar').hidden"), true, 'a new project is free');
  await ev(`${T}.openModelText(${J(MODEL)},'t.evlm',undefined,undefined,${J(LINK)})`);
  await wait(() => ev(`${T}.model.name==='t'`), 'open').catch(async (e) => { throw Error(`${e.message}: ${await status()}`); }); await sleep(150);
  const before = await author(), original = await run();
  assert.match(await ev("document.querySelector('#lock-bar').textContent"), /released \(1\)/);
  const state = async (want) => { await wait(async () => (await ev("document.querySelector('.fs-lock-state').dataset.state")) === want, `state ${want}`); };
  await state('original'); await shot('protegido');

  // diagram: commands, keyboard, mouse, clipboard, undo
  for (const c of ["moveComponents(['R1'],10,0)", "rotate(['R1'],90)", "mirror(['R1'])", "setParam('R1','R','9')", "removeComponents?.(['R1'])", "addComponent({type:'resistor',position:{x:0,y:0}})", 'undo()', 'redo()']) await quiet(`${T}.stack.${c}`);
  assert.equal(await author(), before, 'commands');
  await ev(`(${T}.view.setSelection(['c:R1']),${T}.view.svg.focus(),true)`);
  for (const [k, m] of [['Delete'], ['r'], ['ArrowRight'], ['d', 2], ['x', 2], ['c', 2], ['v', 2], ['z', 2], ['y', 2]]) { await key(k, m ?? 0); await sleep(30); }
  assert.equal(await author(), before, 'keyboard');
  const at = await ev("(()=>{const r=[...document.querySelectorAll('#canvas .eev-comp')].find(n=>(n.dataset.id??n.dataset.component)==='R1').getBoundingClientRect();return [r.left+r.width/2,r.top+r.height/2]})()");
  for (const [t, x, y] of [['mousePressed', 0, 0], ['mouseMoved', 20, 30], ['mouseMoved', 60, 70], ['mouseReleased', 60, 70]]) await cdp('Input.dispatchMouseEvent', {type: t, x: at[0] + x, y: at[1] + y, button: 'left', buttons: 1, clickCount: 1});
  assert.equal(await author(), before, 'drag');
  assert.match(await ev("document.querySelector('#canvas').textContent"), /protected; use Make a copy/, 'the reason, and not "Moved"');
  assert.equal(await ev(`${T}.stack.inTransaction`), false);

  // tables, scripts, text, settings, submodels
  assert.deepEqual(await ev(`[${cell('r')}.readOnly,${cell('k')}.readOnly,document.querySelector('#fs-model-name').readOnly,document.querySelector('#sim-tStop').disabled,document.querySelector('#sim-integration').disabled]`), [true, false, true, true, true]);
  assert.deepEqual(await ev("[...document.querySelectorAll('.fs-add,.fs-del,#fs-sub-new,#fs-sub-from-sel,.fs-release,[data-act=rename],[data-act=delete]')].filter(b=>!b.hidden).length"), 0);
  await quiet(`${T}.createSubmodel('novo')`); await quiet(`${T}.renameSub('box','outro')`); await quiet(`${T}.deleteSub('box')`);
  await ev(`(${T}.textEditor.setText(${J(MODEL.replace('R=r', 'R=7'))}),${T}.applyText(),true)`);
  assert.equal(await author(), before, 'text and submodels');
  await ev(`(${T}.openSub('box'),true)`);
  await quiet(`${T}.stack.setParam('R2','R','5')`);
  await ev(`(${T}.goToDepth(0),true)`);
  assert.equal(await author(), before, 'inside a submodel');
  console.log('PASS  no way of editing changes a protected model');

  // what the reader can do
  await ev(`(${T}.view.setSelection([]),true)`);
  assert.deepEqual(await run(), original, 'the same signals');
  await type(cell('k'), '4');
  const changed = await run(); await state('modified');
  assert.notDeepEqual(changed, original); assert.equal(await author(), before, 'only the released value');
  await type(cell('k'), '12'); await ev(`${T}.runSimulation()`); await wait(async () => /Invalid model/.test(await status()), 'the limits of the author hold'); await type(cell('k'), '4');
  const flag = (name) => ev(`(document.querySelector('.fs-probe[data-name="${name}"]').dispatchEvent(new MouseEvent('click',{bubbles:true})),true)`);
  await flag('vx');
  assert.ok(await ev(`${T}.model.probes.some(p=>p.name==='vx')`), "the author's probe stays");
  await ev(`(${T}.addReaderProbe('X.p'),true)`);
  const mine = await ev(`${T}.model.probes.at(-1)`), withMine = await run();
  await state('modified probes'); assert.deepEqual(mine.vars, ['v'], 'no current: it would need a sensor in series');
  assert.equal(withMine.length, changed.length + 1, JSON.stringify({mine, changed, withMine, text: await ev(`${T}.evlmDoc.text`)})); assert.deepEqual(withMine.filter(([n]) => n === 'vx'), changed.filter(([n]) => n === 'vx'), 'the probe of the reader changes no signal');
  await flag(mine.name); assert.equal(await ev(`${T}.model.probes.length`), 1);
  // the current of an inductor is read inside the engine: it can be measured, and changes nothing
  await ev(`(${T}.addReaderProbe('L1.p'),true)`);
  const coil = await ev(`${T}.model.probes.at(-1)`), withCoil = await run();
  assert.deepEqual(coil.vars, ['v', 'i']);
  assert.ok(withCoil.find(([n]) => n === `${coil.name}_i`)[1] > 0, JSON.stringify(withCoil));
  assert.deepEqual(withCoil.filter(([n]) => !n.startsWith(`${coil.name}_`)), changed); assert.equal(await author(), before);
  await flag(coil.name); assert.equal(await ev(`${T}.model.probes.length`), 1);
  // a value typed wrong stops the copy instead of being lost in it
  const open = await ev(`${T}.projectTabs.count`);
  await type(cell('k'), 'abc'); await ev("(document.querySelector('#lock-copy').click(),true)");
  assert.equal(await ev(`${T}.projectTabs.count`), open); assert.match(await status(), /Invalid model/);
  await ev("(document.querySelector('#lock-restore').click(),true)");
  assert.equal(await ev(`${cell('k')}.value`), '3'); assert.deepEqual(await run(), original); await state('original');
  console.log('PASS  released values change within their limits, and Restore brings the original back');

  // copy, and the original in its tab
  await ev("(document.querySelector('#lock-copy').click(),true)");
  assert.equal(await ev(`${T}.lock`), null); assert.equal(await ev("document.querySelector('#lock-bar').hidden"), true);
  assert.match(await ev(`${T}.evlmDoc.text`), /^evlm 1\n% Copy of https:\/\/raw\.githubusercontent\.com\/ana\/pesquisa\/\w+\/t\.evlm sha256=(ab)+\n/);
  await ev(`(${T}.stack.setParam('R1','R','9'),true)`);
  assert.notDeepEqual(await run(), [], 'the copy runs'); assert.notEqual(await author(), before);
  assert.equal(await ev("document.querySelector('#sim-tStop').disabled"), false);
  const tabs = await ev(`${T}.projectTabs.list().map(t=>[t.id,t.name])`); assert.equal(tabs.at(-1)[1], 't (copy)');
  await ev(`(${T}.projectTabs.switchTo(${tabs.at(-2)[0]}),true)`);
  assert.equal(await ev(`${T}.lock.kind`), 'link'); assert.equal(await author(), before, 'the original is as it was');
  await quiet(`${T}.stack.setParam('R1','R','9')`); assert.equal(await author(), before, 'and still protected');
  // a copy made with a submodel open says it too
  await ev(`(${T}.openSub('box'),document.querySelector('#lock-copy').click(),true)`);
  assert.match(await ev(`${T}.evlmDoc.text`), /^evlm 1\n% Copy of https:\S+ sha256=(ab)+\n/); assert.equal(await author(), before);
  assert.deepEqual(await run(), original, 'and is the same model');
  console.log('PASS  the copy is free and says where it came from; the original stays protected');

  // the owner: release in the table, lock and unlock
  await ev(`(${T}.projectTabs.switchTo(${tabs.at(-1)[0]}),true)`);
  await ev("(()=>{const b=[...document.querySelectorAll('.fs-release-row input')];b[1].click();return true})()");
  await ev("(()=>{const b=[...document.querySelectorAll('.fs-release-row input')];b[2].click();return true})()");
  await run();
  assert.match(await ev(`${T}.evlmDoc.text`), /r = param\(1, open=true\)/); assert.match(await ev(`${T}.evlmDoc.text`), /transient\(.*open=true\)/);
  await ev("(document.querySelector('#menu-lock').click(),true)");
  assert.equal(await ev(`${T}.lock.kind`), 'own'); assert.equal(await ev("document.querySelector('#sim-tStop').disabled"), false, 'released settings');
  await quiet(`${T}.stack.setParam('R1','R','3')`); assert.equal(await ev(`${T}.doc.getComponent('R1').params.R`), '9');
  await ev("(document.querySelector('#lock-unlock').click(),true)");
  await ev(`(${T}.stack.setParam('R1','R','3'),true)`); assert.equal(await ev(`${T}.doc.getComponent('R1').params.R`), '3');
  console.log('PASS  the owner releases, locks and unlocks');

  // the reference of the example that goes with a paper: a press of the mouse, or a touch, opens it once, in a protected model too
  await ev(`${T}.openExample('pv-boost-mrac')`); await wait(() => ev("!!document.querySelector('.eev-note-link')"), 'links in the notes'); await sleep(300);
  await ev("(window.__opened=[],window.open=(a)=>{window.__opened.push(a);return null},document.addEventListener('click',(e)=>{if(e.target.closest?.('a[data-eevl-link]')&&!e.defaultPrevented)window.__opened.push('again')}),true)");
  const DOI = 'https://doi.org/10.1109/OJIA.2026.3687471', link = await ev("(()=>{const b=[...document.querySelectorAll('.eev-note-link')].find(a=>a.textContent.startsWith('https://doi.org')).getBoundingClientRect();return {x:b.x+b.width/2,y:b.y+b.height/2,h:b.height}})()");
  assert.ok(link.h > 12, `height of the link: ${link.h}`);
  for (const type of ['mousePressed', 'mouseReleased']) await page.cdp('Input.dispatchMouseEvent', {type, x: link.x, y: link.y, button: 'left', buttons: type === 'mousePressed' ? 1 : 0, clickCount: 1});
  await sleep(150); assert.deepEqual(await ev('window.__opened.splice(0)'), [DOI], 'mouse');
  await page.cdp('Input.dispatchTouchEvent', {type: 'touchStart', touchPoints: [{x: link.x, y: link.y}]}); await page.cdp('Input.dispatchTouchEvent', {type: 'touchEnd', touchPoints: []});
  await sleep(500); assert.deepEqual(await ev('window.__opened.splice(0)'), [DOI], 'touch');
  console.log('PASS  a link in a note opens, once, by mouse and by touch');

  await ev(`${T}.openExample('rl-pi')`); await wait(() => ev(`${T}.lock?.kind==='example'`), 'examples open protected');
  await run(); await size(390, 780, true); await sleep(200); await shot('celular');
  assert.ok(await ev("(()=>{const r=document.querySelector('#lock-bar').getBoundingClientRect();return r.left>=0&&r.right<=innerWidth})()"));
  assert.deepEqual(runtimeErrors, []);
  console.log('PASS  examples, phone size and no console errors');
} catch (e) { console.error('FAIL ', e); process.exitCode = 1; } finally { await page.close(); }
