// Real-browser check of the symbol view of a submodel (docs/FAST-SIM.md, "Símbolo no Canvas"): open it, draw, write, drag a pin and the frame, undo, refuse a
// component, go back to the circuit and to the model, save, change tab, dark theme, protected model and a phone-sized page.
// Usage: CHROME=/usr/bin/google-chrome EEVL_CHROME_NO_SANDBOX=1 node scripts/check-fastsim-symbol-edit-browser.mjs [--shots=<dir>]
import assert from 'node:assert/strict';
import {launchPage, sleep} from './lib/browser-page.mjs';

const page = await launchPage({shots: process.argv.find((a) => a.startsWith('--shots='))?.slice(8)});
const {ev, wait, size, shot, cdp, runtimeErrors} = page, T = 'window.__fastSimTest', J = JSON.stringify;
const MAIN = `evlm 1\nmodel t\nnetlist\nG = ground(p=gnd)\nV1 = vdc(p=a, n=gnd, V=10)\nX = buck(vi=a, ref=gnd, vo=o)\nR1 = resistor(p=o, n=gnd, R=1)\nend\nsimulation = transient(tStop=1e-3, dt=1e-5)\nmodel buck\nports\nvi = electrical()\nref = electrical()\nvo = electrical()\nend\nnetlist\nR1 = resistor(p=vi, n=vo, R=1)\nR2 = resistor(p=vo, n=ref, R=9)\nend\nend\nend\n`;
const mouse = (type, p) => cdp('Input.dispatchMouseEvent', {type, x: p.x, y: p.y, button: 'left', buttons: type === 'mouseReleased' ? 0 : 1, clickCount: 1});
const client = (x, y) => ev(`(()=>{const m=document.querySelector('#canvas svg.eev-svg').getScreenCTM();return {x:m.a*${x}+m.e,y:m.d*${y}+m.f}})()`);
async function drag(from, to) {
  const a = await client(...from), b = await client(...to);
  await mouse('mouseMoved', a); await mouse('mousePressed', a);
  for (let i = 1; i <= 8; i++) await mouse('mouseMoved', {x: a.x + (b.x - a.x) * i / 8, y: a.y + (b.y - a.y) * i / 8});
  await mouse('mouseReleased', b); await sleep(120);
}
const click = (sel) => ev(`(()=>{const b=document.querySelector(${J(sel)});if(!b)throw Error('no '+${J(sel)});b.click();return true})()`);
const symbol = () => ev(`${T}.doc.state.meta.symbol`), kinds = () => ev(`${T}.doc.state.components.map(c=>c.params.kind??c.type)`);
const status = () => ev("document.querySelector('.ce-status,#status')?.textContent ?? ''");
const drawnInX = () => ev("[...document.querySelectorAll('#canvas .eev-comp')].find(n=>n.dataset.id==='X'||n.dataset.component==='X')?.querySelectorAll('[data-symbol-drawing]').length ?? -1");
try {
  await size(1366, 850);
  await page.navigate('/experiments/fast-sim/index.html?test=1');
  await wait(() => ev("document.documentElement.dataset.ready==='1'"), 'ready');
  await ev("(()=>{const s=document.querySelector('#language');s.value='pt-BR';s.dispatchEvent(new Event('change'));return true})()");
  await ev(`${T}.openModelText(${J(MAIN)},'t.evlm')`); await wait(() => ev(`!!${T}.model.submodels.buck`), 'open'); await sleep(200);
  await click('[data-act=open]'); await sleep(200);
  const circuit = await ev(`${T}.doc.state.components.map(c=>c.id).sort()`);
  await click('#crumb [data-symbol=true]'); await sleep(200);
  assert.equal(await ev("document.querySelectorAll('#canvas [data-pin-handle]').length"), 3);
  assert.equal(await ev("document.querySelectorAll('#palette .ce-pal').length"), 0, 'no components to place');
  console.log('PASS  the symbol of a submodel opens in the same Canvas, with its frame and pins');

  await ev(`${T}.view.setTool('line')`); await drag([20, 30], [60, 30]); await ev(`${T}.view.setTool('select')`);
  assert.deepEqual(await kinds(), ['line']);
  assert.deepEqual(await ev(`(({color,strokeWidth})=>({color,strokeWidth}))(${T}.doc.state.components[0].params)`), {color: 'currentColor', strokeWidth: 1.5});
  await ev(`(${T}.view.setSelection([]),true)`);
  await drag([80, 60], [140, 100]);
  assert.deepEqual(await ev(`[${T}.doc.state.meta.symbol.width,${T}.doc.state.meta.symbol.height]`), [140, 100]);
  await drag([0, 40], [70, 100]);   // vo, from the left side to the bottom
  assert.equal((await symbol()).ports.find((p) => p.id === 'vo').side, 'b');
  assert.equal(await ev("document.querySelector('.fs-exttable [data-port=vo] select').value"), 'b', 'the table follows');
  await shot('simbolo');
  await ev(`(${T}.stack.undo(),true)`); assert.equal((await symbol()).ports.length, 0, 'one undo for the pin');
  await ev(`(${T}.stack.undo(),true)`); assert.equal((await symbol()).width, undefined, 'and one for the size');
  assert.deepEqual(await kinds(), ['line']);
  await ev(`(${T}.stack.redo(),${T}.stack.redo(),true)`);
  await ev("(()=>{const i=document.querySelector('#fs-ext-label');i.value='Buck';i.dispatchEvent(new Event('change'));return true})()");
  assert.equal((await symbol()).label, 'Buck');
  console.log('PASS  lines take the ink of the symbol; size, pins and title change by hand and are undone');

  const refused = (code) => ev(`(()=>{try{${code};return ''}catch(e){return e.message}})()`);
  assert.match(await refused(`${T}.stack.addComponent({type:'resistor',position:{x:0,y:0}})`), /só desenhos e textos/);
  assert.deepEqual(await kinds(), ['line'], 'a component is refused');
  const one = "{type:'drawing',position:{x:0,y:0},params:{kind:'line'}}";
  assert.match(await refused(`${T}.stack.transaction('x',()=>{for(let i=0;i<200;i++)${T}.stack.addComponent(${one})})`), /no máximo 200/);
  assert.deepEqual(await kinds(), ['line'], 'one too many: nothing of the group stays');
  console.log('PASS  only drawings enter a symbol');

  // another project tab and back
  await ev(`(${T}.openModelText(${J(MAIN.replace('model t', 'model u'))},'u.evlm'),true)`); await sleep(200);
  assert.equal(await ev("document.querySelector('.fs-symbol-frame').childElementCount"), 0);
  assert.equal(await ev(`${T}.openModelText('evlm 1\\nmodel e\\nend\\n','e.evlm').ok`), true, 'a model without that submodel opens too');
  await ev(`(${T}.projectTabs.switchTo(${T}.projectTabs.list()[0].id),true)`);
  await sleep(300);
  assert.deepEqual([await kinds(), (await symbol())?.label], [['line'], 'Buck'], 'the tab comes back in the symbol');
  console.log('PASS  a project tab keeps its symbol view');

  await click('#crumb [data-symbol=false]'); await sleep(200);
  assert.deepEqual(await ev(`${T}.doc.state.components.map(c=>c.id).sort()`), circuit, 'the circuit is as it was');
  assert.equal(await ev("document.querySelector('.fs-symbol-handles').childElementCount"), 0);
  await click('#crumb [data-depth="0"]'); await sleep(300);
  assert.equal(await drawnInX(), 1); await shot('modelo');
  const text = await ev(`${T}.modelEvlmText()`);
  assert.match(text, /symbol = box\(width=140, height=100, label='Buck'\)/); assert.match(text, /vo = pin\(side=bottom, order=1\)/); assert.match(text, /= line\(points=\[0 0; 40 0\]/); assert.ok(!text.includes('currentColor'));
  console.log('PASS  the instance shows it and the text has it');

  await click('#menu-lock'); await click('[data-act=open]'); await sleep(200); await click('#crumb [data-symbol=true]'); await sleep(200);
  assert.equal(await ev("document.querySelectorAll('#canvas [data-pin-handle],#canvas [data-frame]').length"), 0);
  assert.equal(await ev("document.querySelector('#fs-ext-width').readOnly"), true);
  assert.deepEqual(await kinds(), ['line']); await click('#menu-lock'); await sleep(100);
  assert.equal(await ev("document.querySelectorAll('#canvas [data-pin-handle]').length"), 3);
  console.log('PASS  a protected model shows its symbol and does not change it');

  await ev("(()=>{const s=document.querySelector('#theme');s.value='dark';s.dispatchEvent(new Event('change'));return true})()"); await size(390, 780); await sleep(300); await shot('celular');
  const sw = await ev("(()=>{const r=document.querySelector('.fs-symbol-switch').getBoundingClientRect();return {l:r.left,r:r.right,h:r.height}})()");
  assert.ok(sw.l >= 0 && sw.r <= 390 && sw.h >= 44, J(sw));
  assert.deepEqual(runtimeErrors, []);
  console.log('PASS  it fits a phone, and no console errors');
} catch (e) { console.error('FAIL ', e, 'status:', await status().catch(() => '')); process.exitCode = 1; } finally { await page.close(); }
