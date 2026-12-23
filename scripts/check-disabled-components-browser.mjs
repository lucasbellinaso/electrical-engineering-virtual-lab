// Real-browser check of disabling components in FastSim and EEVL Spice (docs/VISUAL-EDITOR.md, "Desabilitar um componente"): the option of the right-click menu
// follows the selection, the component and its label get much lighter, the run leaves it out, and it is undone, copied, saved and enabled again.
// Usage: CHROME=/usr/bin/google-chrome EEVL_CHROME_NO_SANDBOX=1 node scripts/check-disabled-components-browser.mjs [--shots=<dir>]
import assert from 'node:assert/strict';
import {launchPage, sleep} from './lib/browser-page.mjs';

const page = await launchPage({shots: process.argv.find((a) => a.startsWith('--shots='))?.slice(8)});
const {ev, wait, size, shot, cdp, runtimeErrors} = page, J = JSON.stringify;
const FAST = "evlm 1\nmodel t\nnetlist\nG = ground(p=gnd)\nV1 = vdc(p=a, n=gnd, V=10)\nR1 = resistor(p=a, n=o, R=1)\nR2 = resistor(p=o, n=gnd, R=1)\nR3 = resistor(p=o, n=gnd, R=1)\nVM = voltmeter(p=o, n=gnd, v=vo)\nPB = probe(u=vo, name='vo')\nend\nsimulation = transient(tStop=1e-3, dt=1e-5)\nend\n";
const SPICE = 't\nV1 a 0 DC 10\nR1 a o 1\nR2 o 0 1\nR3 o 0 1\n.op\n.end\n';
async function check(app, url, T, open, text) {
  await page.navigate(url);
  await wait(() => ev("document.documentElement.dataset.ready==='1'"), `${app} ready`);
  await ev("(()=>{const s=document.querySelector('#language');s.value='pt-BR';s.dispatchEvent(new Event('change'));return true})()");
  await ev(open); await wait(() => ev(`!!${T}.doc.getComponent('R3')`), `${app} circuit`); await sleep(300);
  const off = () => ev(`${T}.doc.state.components.filter(c=>c.disabled).map(c=>c.id)`);
  const at = (id) => ev(`(()=>{const r=document.querySelector('.eev-comp[data-id=${id}]').getBoundingClientRect();return {x:r.x+r.width/2,y:r.y+r.height/2}})()`);
  const rightClick = async (p) => { for (const type of ['mouseMoved', 'mousePressed', 'mouseReleased']) await cdp('Input.dispatchMouseEvent', {type, x: p.x, y: p.y, button: 'right', buttons: type === 'mousePressed' ? 2 : 0, clickCount: 1}); await sleep(150); };
  const offered = () => ev("[...document.querySelectorAll('.eev-menu [data-action=disable],.eev-menu [data-action=enable]')].map(b=>b.textContent)");
  const pick = async (a) => { await ev(`document.querySelector('.eev-menu [data-action=${a}]').click()`); await sleep(150); };
  await ev(`(${T}.view.setSelection([]),true)`);
  await rightClick(await at('R3'));
  assert.deepEqual(await offered(), ['Desabilitar na simulação']); await shot(`${app}-menu`); await pick('disable');
  assert.deepEqual(await off(), ['R3']);
  assert.equal(await ev("document.querySelector('.eev-comp[data-id=R3]').getAttribute('opacity')"), '0.25');
  assert.deepEqual(await ev("[...document.querySelectorAll('.eev-labels [data-owner=R3]')].map(l=>l.getAttribute('opacity'))").then((x) => [...new Set(x)]), ['0.25']);
  assert.equal(await ev("document.querySelector('.eev-comp[data-id=R2]').getAttribute('opacity')"), null);
  await ev(`(${T}.view.setSelection([]),true)`); await shot(`${app}-claro`);
  await rightClick(await at('R3')); assert.deepEqual(await offered(), ['Habilitar na simulação']); await ev("document.dispatchEvent(new KeyboardEvent('keydown',{key:'Escape',bubbles:true}))");
  await ev(`(${T}.view.selectComponents(['R2','R3']),true)`); await rightClick(await at('R2'));
  assert.deepEqual(await offered(), ['Desabilitar na simulação', 'Habilitar na simulação'], 'a mixed selection offers both'); await pick('enable');
  assert.deepEqual(await off(), []); await ev(`(${T}.stack.undo(),true)`); assert.deepEqual(await off(), ['R3'], 'undone');
  await text(off);
  console.log(`PASS  ${app}: the menu follows the selection, the component gets lighter, the run leaves it out and the text keeps it`);
}
try {
  await size(1366, 850);
  const F = 'window.__fastSimTest', S = 'window.__editorTestHook';
  await check('fastsim', '/experiments/fast-sim/index.html?test=1', F, `${F}.openModelText(${J(FAST)},'t.evlm').ok`, async (off) => {
    await ev(`(window.__fastSimLastResult=null,document.querySelector('#run-sim').click(),true)`); await wait(() => ev('!!window.__fastSimLastResult?.signals?.vo'), 'run');
    assert.ok(Math.abs(await ev('window.__fastSimLastResult.signals.vo.at(-1)') - 5) < 1e-6);
    const text = await ev(`${F}.evlmDoc.text`); assert.match(text, /R3 = resistor\([^)]*disabled=true\)/);
    await ev(`${F}.openModelText(${J(text)},'u.evlm').ok`); await sleep(200); assert.deepEqual(await off(), ['R3']);
  });
  await check('spice', '/experiments/circuit-editor/index.html?test=1', S, `(${S}.openNetlistText(${J(SPICE)},'t.cir'),true)`, async (off) => {
    const text = await ev(`${S}.getNetlist()`); assert.match(text, /^\* @off R3 /m); assert.ok(!/^R3 /m.test(text));
    await ev(`(${S}.openNetlistText(${J(text)},'u.cir'),true)`); await sleep(300); assert.deepEqual(await off(), ['R3']);
  });
  assert.deepEqual(runtimeErrors, []);
  console.log('PASS  no console errors');
} catch (e) { console.error('FAIL ', e); process.exitCode = 1; } finally { await page.close(); }
