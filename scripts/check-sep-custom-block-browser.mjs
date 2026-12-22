// Real-browser check of D5 (docs/SEP-REGION-CANVAS.md, "Perfil SEP declarado"): a library component (no SEP declaration) is greyed in the palette while a SEP region is active,
// refuses with the reason on click and changes nothing in the document or in the submodels; outside the region it is normal again.
// Usage: CHROME=/usr/bin/google-chrome EEVL_CHROME_NO_SANDBOX=1 node scripts/check-sep-custom-block-browser.mjs
import assert from 'node:assert/strict';
import {launchPage, sleep} from './lib/browser-page.mjs';

const page = await launchPage({});
const {ev, wait, size, cdp, runtimeErrors} = page;
const T = 'window.__fastSimTest', J = JSON.stringify;
const PORTS = 'ports\np = electrical()\nn = electrical()\nend\n';
const MAIN = `evlm 1\nmodel t\nnetlist\nG = ground(p=gnd)\nV1 = vdc(p=a, n=gnd, V=10)\nX = cel(p=a, n=gnd)\nend\nsimulation = transient(tStop=1e-3, dt=1e-5)\nmodel cel\n${PORTS}netlist\nR1 = resistor(p=p, n=n, R=10)\nend\nend\nend\n`;
const click = (sel) => ev(`(()=>{const n=document.querySelector(${J(sel)});if(!n)throw Error('no '+${J(sel)});n.click();return true})()`);
const type = (sel, v) => ev(`(()=>{const n=document.querySelector(${J(sel)});n.focus();n.value=${J(v)};n.dispatchEvent(new Event('input',{bubbles:true}));return true})()`);
const mouse = (type, p) => cdp('Input.dispatchMouseEvent', {type, x: p.x, y: p.y, button: 'left', buttons: type === 'mouseReleased' ? 0 : 1, clickCount: 1});
const toClient = (x, y) => ev(`(()=>{const s=${T}.view.svg;const m=s.getScreenCTM();return {x:m.a*${x}+m.e,y:m.d*${y}+m.f}})()`);
const tap = async (x, y) => { const p = await toClient(x, y); await mouse('mouseMoved', p); await mouse('mousePressed', p); await mouse('mouseReleased', p); await sleep(80); };
const libBtn = `.fs-lib .ce-pal[data-library]`;
const state = () => ev(`(()=>{const b=document.querySelector(${J(libBtn)});return {off:b.getAttribute('aria-disabled')==='true',title:b.title,reason:b.dataset.reasonText??''}})()`);
try {
  await size(1500, 900);
  await page.navigate('/experiments/fast-sim/index.html?clear=1&test=1');
  await wait(() => ev(`document.documentElement.dataset.ready==='1' || !!document.documentElement.dataset.error`), 'ready');
  await ev(`localStorage.setItem('eevl-language','pt-BR');true`);
  await page.navigate('/experiments/fast-sim/index.html?test=1');
  await wait(() => ev(`document.documentElement.dataset.ready==='1' || !!document.documentElement.dataset.error`), 'ready (pt-BR)');
  await ev(`${T}.openModelText(${J(MAIN)},'t.evlm')`);
  await wait(() => ev(`!!${T}.model.submodels.cel`), 'model open');
  await click('#tab-model'); await click('.fs-sublist li[data-key=cel] [data-act=library]');
  await wait(() => ev(`document.querySelector('#library-add').open`), 'add dialog');
  await type('#lib-add-name', 'Célula'); await type('#lib-add-new', 'Minhas');
  await click('[data-act=add-ok]'); await wait(() => ev(`!document.querySelector('#library-add').open`), 'added');
  await wait(() => ev(`!!document.querySelector(${J(libBtn)})`), 'library button');
  assert.equal((await state()).off, false, 'sem região ativa: o componente de biblioteca está habilitado');

  // region with a resistor member; clicking the member makes the region active
  await ev(`${T}.view.setTool('select');true`);
  await ev(`(()=>{const s=${T}.stack;s.addComponent({id:'SEP1',type:'sep_region',position:{x:40,y:40},params:{width:480,height:320}});
    const a=s.addComponent({type:'resistor',position:{x:120,y:200}});s.setParam('SEP1','members',JSON.stringify([a]));return true})()`);
  await ev(`${T}.view.setViewBox({x:0,y:0,w:1000,h:520});true`); await sleep(150);
  await tap(130, 210);
  assert.equal(await ev(`${T}.view.getActiveRegion()`), 'SEP1');
  const on = await state();
  assert.equal(on.off, true, 'região ativa: cinza'); assert.match(on.title, /perfil SEP/); assert.equal(on.title, on.reason, 'tooltip = motivo');

  // click: the reason is said and nothing changes (document and submodels)
  const snap = () => ev(`JSON.stringify([${T}.doc.state, Object.keys(${T}.model.submodels)])`);
  const before = await snap();
  await click(libBtn); await sleep(150);
  assert.equal(await snap(), before, 'a recusa não altera o documento nem os submodelos');
  assert.match(await ev(`document.body.innerText`), /perfil SEP/, 'o motivo é dito');
  assert.notEqual(await ev(`${T}.view.getTool()`), 'insert', 'nenhuma inserção armada');

  // o submodelo local (sub.*) e o botão da biblioteca seguem cinza depois de reconstruir a paleta sem mudar a região (troca de idioma)
  const sub = `.ce-pal[data-type="sub.cel"]`;
  const subState = () => ev(`(()=>{const b=document.querySelector(${J(sub)});return b?{off:b.getAttribute('aria-disabled')==='true',reason:b.dataset.reasonText??''}:null})()`);
  const rebuilt = async (l) => { await ev(`(()=>{const s=document.querySelector('#language');s.value=${J(l)};s.dispatchEvent(new Event('change'));return true})()`); await sleep(250); };
  assert.equal((await subState()).off, true, 'submodelo local: cinza com a região ativa');
  for (const l of ['en', 'es', 'pt-BR']) {
    await rebuilt(l);
    const st = await subState(); assert.equal(st.off, true, `submodelo local segue cinza depois de reconstruir a paleta (${l})`); assert.ok(st.reason.length > 10, 'motivo traduzido');
    assert.equal((await state()).off, true, `botão da biblioteca segue cinza (${l})`);
  }
  const docBefore = await snap(); await click(sub); await sleep(120);
  assert.notEqual(await ev(`${T}.view.getTool()`), 'insert', 'o submodelo local recusado não arma a ferramenta'); assert.equal(await snap(), docBefore, 'nem altera o documento');

  // outside the region (click on empty canvas far from it) the button is normal again
  await tap(900, 480);
  assert.equal(await ev(`${T}.view.getActiveRegion()`), null);
  assert.equal((await state()).off, false, 'fora da região: habilitado de novo');
  assert.equal((await subState()).off, false, 'fora da região: o submodelo local volta ao normal');
  await rebuilt('en'); assert.equal((await subState()).off, false, 'e continua normal depois de reconstruir a paleta'); assert.equal((await state()).off, false);
  assert.deepEqual(runtimeErrors, [], 'sem erros no console');
  console.log('SEP custom component block browser check: ok');
} finally { await page.close?.(); }
process.exit(0);
