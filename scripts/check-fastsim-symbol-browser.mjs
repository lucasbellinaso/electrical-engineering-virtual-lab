// Real-browser check of a block's own symbol (docs/evlm/README.md, `external`): drawn in the Canvas and in the palette of a library, in the ink of the
// theme, rotated with upright text, stretched with the instance, and exported as vectors. Numbers only: no markup of the file reaches the page.
// Usage: CHROME=/usr/bin/google-chrome EEVL_CHROME_NO_SANDBOX=1 node scripts/check-fastsim-symbol-browser.mjs [--shots=<dir>]
import assert from 'node:assert/strict';
import {launchPage, sleep} from './lib/browser-page.mjs';

const shots = process.argv.find((a) => a.startsWith('--shots='))?.slice(8);
const page = await launchPage({shots});
const {ev, wait, size, shot, runtimeErrors} = page;
const T = 'window.__fastSimTest', J = JSON.stringify;
const PORTS = 'ports\nvi = electrical()\nref = electrical()\nvo = electrical()\nend\nnetlist\nR1 = resistor(p=vi, n=vo, R=1)\nR2 = resistor(p=vo, n=ref, R=9)\nend\n';
const BUCK = `model buck\n${PORTS}external\nsymbol = box(width=120, height=80)\nvi = pin(side='left', order=1)\nref = pin(side='left', order=2)\nvo = pin(side='right', order=1)\nW1 = line(points=[36 20; 44 20])\nS1 = line(points=[44 20; 58 11])\nW2 = line(points=[60 20; 84 20])\nD1 = pen(points=[66 48; 72 36; 78 48; 66 48])\nD2 = line(points=[66 36; 78 36])\nW3 = line(points=[72 20; 72 60])\nW4 = line(points=[36 60; 100 60], color='#d11a2a', strokeWidth=2)\nT1 = note(text='<b>L</b>', size=11, x=86, y=8)\nend\nend\n`;
const MAIN = `evlm 1\nmodel t\nnetlist\nG = ground(p=gnd)\nV1 = vdc(p=a, n=gnd, V=10)\nX = buck(vi=a, ref=gnd, vo=o)\nY = plain(vi=a, ref=gnd, vo=o2)\nR1 = resistor(p=o, n=gnd, R=1)\nR3 = resistor(p=o2, n=gnd, R=1)\nend\nsimulation = transient(tStop=1e-3, dt=1e-5)\n${BUCK}model plain\n${PORTS}end\nend\n`;
const X = (body) => ev(`(()=>{const c=[...document.querySelectorAll('#canvas .eev-comp')].find(n=>n.dataset.id==='X'||n.dataset.component==='X');if(!c)throw Error('no X');${body}})()`);
try {
  await size(1366, 850);
  await page.navigate('/experiments/fast-sim/index.html?test=1');
  await wait(() => ev("document.documentElement.dataset.ready==='1'"), 'ready');
  await ev("(()=>{const s=document.querySelector('#language');s.value='pt-BR';s.dispatchEvent(new Event('change'));return true})()");
  await ev(`${T}.openModelText(${J(MAIN)},'t.evlm')`);
  await wait(() => ev(`!!${T}.model.submodels.buck`), 'open'); await sleep(200);
  assert.equal(await X("return c.querySelectorAll('[data-symbol-drawing]').length"), 8);
  assert.equal(await X("return c.querySelectorAll('b,foreignObject,script').length"), 0, 'text is text');
  assert.match(await X("return c.querySelector('[data-symbol-drawing=T1]').textContent"), /<b>L<\/b>/);
  const stroke = (id) => X(`return getComputedStyle(c.querySelector('[data-symbol-drawing=${id}] line,[data-symbol-drawing=${id}] polyline')).stroke`), ink = () => X("return getComputedStyle(c).color");
  assert.equal(await stroke('W1'), await ink(), 'no colour: the ink of the symbol'); assert.equal(await stroke('W4'), 'rgb(209, 26, 42)');
  await shot('claro');
  const light = await ink();
  await ev("(()=>{const s=document.querySelector('#theme');s.value='dark';s.dispatchEvent(new Event('change'));return true})()"); await sleep(100);
  assert.notEqual(await ink(), light); assert.equal(await stroke('W1'), await ink(), 'and in the dark theme'); await shot('escuro');
  await ev("(()=>{const s=document.querySelector('#theme');s.value='light';s.dispatchEvent(new Event('change'));return true})()");
  console.log('PASS  the drawing shows with the theme ink, its own colours and text as text');

  const box = () => X("const r=c.querySelector('[data-symbol-drawing=W4]').getBoundingClientRect(),t=c.querySelector('[data-symbol-drawing=T1]').getBoundingClientRect();return {w:r.width,h:r.height,tw:t.width,th:t.height}");
  const flat = await box(); assert.ok(flat.w > flat.h * 3, J(flat));
  await ev(`${T}.stack.rotate(['X'], 90)`); await sleep(100);
  const up = await box(); assert.ok(up.h > up.w * 3, J(up)); assert.ok(up.tw > up.th, `text upright ${J(up)}`); await shot('girado');
  await ev(`${T}.stack.rotate(['X'], 270)`); await sleep(100);
  await ev(`${T}.stack.setParam('X','symbolCols',9)`); await sleep(100);
  const wide = await box(); assert.ok(Math.abs(wide.w / flat.w - 1.5) < 0.1, `${wide.w} of ${flat.w}`);
  await shot('largo');
  console.log('PASS  it turns with upright text and stretches with the instance');
  assert.deepEqual(runtimeErrors, []);
  console.log('PASS  no console errors');
} catch (e) { console.error('FAIL ', e); process.exitCode = 1; } finally { await page.close(); }
