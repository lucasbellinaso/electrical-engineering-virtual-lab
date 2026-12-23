// Real-browser check of the SEP transformer (palette item with a preset): disabled outside a region; inside a single-line region it places a transformer3ph
// in the unifilar profile with the nameplate form (inputMode = plate) and the electrical values already derived from the nameplate defaults.
// Usage: CHROME=/usr/bin/google-chrome EEVL_CHROME_NO_SANDBOX=1 node scripts/check-sep-transformer-browser.mjs
import assert from 'node:assert/strict';
import {launchPage} from './lib/browser-page.mjs';

const page = await launchPage({});
const {ev, wait, size, cdp, runtimeErrors, sleep} = page;
const T = 'window.__fastSimTest';
const ready = () => wait(() => ev(`document.documentElement.dataset.ready==='1' || !!document.documentElement.dataset.error`), 'fastsim ready');
try {
  await size(1700, 900);
  await page.navigate('/experiments/fast-sim/index.html?clear=1&test=1'); await ready();
  await ev(`localStorage.setItem('eevl-language','pt-BR');true`);
  await page.navigate('/experiments/fast-sim/index.html?test=1'); await ready();
  assert.equal(await ev(`document.documentElement.dataset.error||''`), '', 'app boots');
  const toClient = (x, y) => ev(`(()=>{const m=${T}.view.svg.getScreenCTM();return {x:m.a*${x}+m.e,y:m.d*${y}+m.f}})()`);
  const move = async (x, y) => { await cdp('Input.dispatchMouseEvent', {type: 'mouseMoved', ...(await toClient(x, y)), button: 'none', buttons: 0}); await sleep(60); };
  const click = async (x, y) => { const p = await toClient(x, y); for (const type of ['mouseMoved', 'mousePressed', 'mouseReleased']) await cdp('Input.dispatchMouseEvent', {type, ...p, button: 'left', buttons: type === 'mousePressed' ? 1 : 0, clickCount: 1}); await sleep(80); };
  const item = `.ce-pal[data-sep-item][data-preset]`;
  assert.equal(await ev(`document.querySelector('${item}')?.getAttribute('aria-disabled')`), 'true', 'fora de região o item fica desabilitado');
  await ev(`${T}.stack.addComponent({id:'SEP1',type:'sep_region',position:{x:40,y:40},params:{width:760,height:440,mode:'emt',representation:'single',analysis:'transient'}});${T}.view.setViewBox({x:0,y:0,w:1000,h:520});true`);
  await sleep(150);
  await click(500, 450);
  assert.equal(await ev(`${T}.view.getActiveRegion()`), 'SEP1');
  await sleep(200);
  assert.notEqual(await ev(`document.querySelector('${item}')?.getAttribute('aria-disabled')`), 'true', 'dentro da região o item é habilitado');
  await ev(`document.querySelector('${item}').click();true`);
  await move(300, 200); await click(300, 200);
  const comp = JSON.parse(await ev(`JSON.stringify(${T}.doc.state.components.filter((c)=>c.type==='transformer3ph').pop())`));
  assert.equal(comp.params.view, 'uni', 'perfil unifilar');
  assert.equal(comp.params.inputMode, 'plate', 'forma de placa');
  // ligações padrão Y–Y: n2 = (13,8 kV/√3) / (69 kV/√3) = 0,2 exatamente (a tolerância é só a do texto de 12 dígitos)
  assert.equal(comp.params.conn1 ?? 'Y', 'Y'); assert.equal(comp.params.conn2 ?? 'Y', 'Y');
  assert.ok(Math.abs(Number(comp.params.n2) - 13800 / 69000) < 1e-9, `n2 derivado da placa: ${comp.params.n2}`);
  assert.equal(comp.params.lm, '0', 'i0 = 0: sem ramo de magnetização');
  assert.ok(JSON.parse(await ev(`${T}.doc.getComponent('SEP1').params.members`)).includes(comp.id), 'vinculado à região');
  // solto fora da região o item é recusado (não vira, em silêncio, o transformador comum)
  const before = await ev(`${T}.doc.state.components.filter((c)=>c.type==='transformer3ph').length`);
  await ev(`document.querySelector('${item}').click();true`);
  await move(850, 500); await click(850, 500);
  assert.equal(await ev(`${T}.doc.state.components.filter((c)=>c.type==='transformer3ph').length`), before, 'fora da região nada é inserido');
  assert.deepEqual(runtimeErrors, [], 'sem erros de execução');
  console.log('SEP transformer browser check: ok');
} finally { await page.close?.(); }
