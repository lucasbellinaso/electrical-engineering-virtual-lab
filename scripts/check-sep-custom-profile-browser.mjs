// Real-browser check of the SEP profile a custom component declares (docs/SEP-REGION-CANVAS.md, "Perfil SEP declarado"): without it the submodel is greyed in the active region; inside the submodel the
// "SEP profile" fieldset declares analyses and representations (checked against the parts); back in the root the component is enabled for those and can be placed in the region.
// Usage: CHROME=/usr/bin/google-chrome EEVL_CHROME_NO_SANDBOX=1 node scripts/check-sep-custom-profile-browser.mjs
import assert from 'node:assert/strict';
import {launchPage, sleep} from './lib/browser-page.mjs';

const page = await launchPage({});
const {ev, wait, size, cdp, runtimeErrors} = page;
const T = 'window.__fastSimTest', J = JSON.stringify;
const PORTS = 'ports\np = electrical()\nn = electrical()\nend\n';
const MAIN = `evlm 1\nmodel t\nnetlist\nG = ground(p=gnd)\nV1 = vdc(p=a, n=gnd, V=10)\nX = cel(p=a, n=gnd)\nend\nsimulation = transient(tStop=1e-3, dt=1e-5)\nmodel cel\n${PORTS}netlist\nR1 = resistor(p=p, n=n, R=10)\nend\nend\nend\n`;
const click = (sel) => ev(`(()=>{const n=document.querySelector(${J(sel)});if(!n)throw Error('no '+${J(sel)});n.click();return true})()`);
const mouse = (type, p) => cdp('Input.dispatchMouseEvent', {type, x: p.x, y: p.y, button: 'left', buttons: type === 'mouseReleased' ? 0 : 1, clickCount: 1});
const toClient = (x, y) => ev(`(()=>{const s=${T}.view.svg;const m=s.getScreenCTM();return {x:m.a*${x}+m.e,y:m.d*${y}+m.f}})()`);
const tap = async (x, y) => { const p = await toClient(x, y); await mouse('mouseMoved', p); await mouse('mousePressed', p); await mouse('mouseReleased', p); await sleep(100); };
const sub = `.ce-pal[data-type="sub.cel"]`;
const subState = () => ev(`(()=>{const b=document.querySelector(${J(sub)});return b?{off:b.getAttribute('aria-disabled')==='true',reason:b.dataset.reasonText??''}:null})()`);
const check = (kind, v, on) => ev(`(()=>{const c=document.querySelector('[data-sep-kind=${kind}][value=${J(v)}]');if(!c)throw Error('no checkbox ${v}');if(c.checked!==${on}){c.checked=${on};c.dispatchEvent(new Event('change',{bubbles:true}))}return true})()`);
const status = () => ev(`document.querySelector('[data-sep-status]').dataset.state`);
try {
  await size(1500, 900);
  await page.navigate('/experiments/fast-sim/index.html?clear=1&test=1');
  await wait(() => ev(`document.documentElement.dataset.ready==='1' || !!document.documentElement.dataset.error`), 'ready');
  await ev(`localStorage.setItem('eevl-language','pt-BR');true`);
  await page.navigate('/experiments/fast-sim/index.html?test=1');
  await wait(() => ev(`document.documentElement.dataset.ready==='1' || !!document.documentElement.dataset.error`), 'ready (pt-BR)');
  await ev(`${T}.openModelText(${J(MAIN)},'t.evlm')`);
  await wait(() => ev(`!!${T}.model.submodels.cel`), 'model open');
  // a region with a resistor member, made active by clicking the member
  await ev(`${T}.view.setTool('select');true`);
  await ev(`(()=>{const s=${T}.stack;s.addComponent({id:'SEP1',type:'sep_region',position:{x:40,y:40},params:{width:480,height:320}});
    const a=s.addComponent({type:'resistor',position:{x:120,y:200}});s.setParam('SEP1','members',JSON.stringify([a]));return true})()`);
  await ev(`${T}.view.setViewBox({x:0,y:0,w:1000,h:520});true`); await sleep(150);
  await tap(130, 210);
  assert.equal(await ev(`${T}.view.getActiveRegion()`), 'SEP1');
  let st = await subState(); assert.equal(st.off, true, 'sem declaração: cinza na região'); assert.match(st.reason, /perfil SEP/);

  // inside the submodel: declare the profile
  await click('#tab-model'); await click('.fs-sublist li[data-key=cel] [data-act=open]');
  await wait(() => ev(`!!document.querySelector('[data-sep-profile]')`), 'perfil SEP no painel');
  assert.equal(await status(), 'none', 'sem declaração');
  await check('analyses', 'power-flow', true);
  assert.equal(await status(), 'error', 'só análise: ainda incompleto');
  await check('representations', 'positive', true);
  assert.equal(await status(), 'error', 'resistor monofásico em sequência positiva: o solucionador de fluxo recusa (flow-unsupported)');
  await check('representations', 'abc', true); await check('representations', 'positive', false);
  assert.equal(await status(), 'ok', 'por fase o solucionador aceita o resistor monofásico');
  // back to the root: the palette button follows the declaration
  await click('#crumb .fs-crumb-btn[data-depth="0"]'); await sleep(250);
  await ev(`${T}.stack.setParam('SEP1','representation','abc');true`); await sleep(250);
  await tap(130, 210);
  assert.equal(await ev(`${T}.view.getActiveRegion()`), 'SEP1');
  st = await subState(); assert.equal(st.off, false, 'com declaração conferida: habilitado na região (fluxo de potência, abc)');
  assert.deepEqual(await ev(`${T}.model.submodels.cel.sep`), {analyses: ['power-flow'], representations: ['abc']});
  await click(sub); await sleep(100);
  assert.equal(await ev(`${T}.view.getTool()`), 'insert', 'a inserção é armada');
  const count = () => ev(`${T}.doc.state.components.filter(c=>c.type==='sub.cel').length`), before = await count();
  await tap(300, 250);
  assert.equal(await count(), before + 1, 'inserido');
  assert.equal(await ev(`JSON.parse(${T}.doc.getComponent('SEP1').params.members).length`), 2, 'virou membro da região');

  // outside the declared combination the reason says so
  await ev(`${T}.stack.setParam('SEP1','analysis','short-circuit');true`); await sleep(250);
  st = await subState(); assert.equal(st.off, true, 'short-circuit não foi declarado'); assert.match(st.reason, /análise/i);
  assert.deepEqual(runtimeErrors, [], 'sem erros no console');
  console.log('SEP custom component profile browser check: ok');
} finally { await page.close?.(); }
process.exit(0);
