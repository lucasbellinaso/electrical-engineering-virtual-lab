// Real-browser check of the contextual insertion (Etapa C4): R inserted near the TOP EDGE of a single-line region becomes the three-phase bank,
// the target, type and profile are decided once by the grid point under the cursor (the pivot only positions): the ghost centre stays under the cursor,
// the placed part is a member of the region with view 'uni', also after rotating.
// Usage: CHROME=/usr/bin/google-chrome EEVL_CHROME_NO_SANDBOX=1 node scripts/check-sep-insert-context-browser.mjs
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
  await ev(`${T}.stack.addComponent({id:'SEP1',type:'sep_region',position:{x:40,y:40},params:{width:760,height:440,mode:'emt',representation:'single',analysis:'transient'}});${T}.view.setViewBox({x:0,y:0,w:1000,h:520});true`);
  await sleep(150);
  await click(500, 450);
  assert.equal(await ev(`${T}.view.getActiveRegion()`), 'SEP1');
  // 30 px below the region top, far from the sides: the bank (60x100, vertical pivot 50) has its origin 20 px outside the region
  const X = 300, Y = 70;
  for (const rot of [0, 90]) {
    await ev(`document.querySelector('.ce-pal[data-type="resistor"]').click();true`);
    if (rot) await ev(`${T}.view.rotate();true`);
    await move(X, Y);
    const g = await ev(`${T}.view.getGhost()`);
    assert.equal(g.type, 'resistor3ph', `giro ${rot}: o tipo do fantasma é o banco`);
    assert.deepEqual([g.pivot.x, g.pivot.y], [X, Y], `giro ${rot}: o centro (pivô) fica sob o cursor`);
    await click(X, Y);
    const c = await ev(`JSON.stringify(${T}.doc.state.components.filter((c)=>c.type==='resistor3ph').pop())`);
    const comp = JSON.parse(c);
    assert.equal(comp.params.view, 'uni', `giro ${rot}: perfil unifilar`);
    assert.ok(JSON.parse(await ev(`${T}.doc.getComponent('SEP1').params.members`)).includes(comp.id), `giro ${rot}: vinculado à região`);
    assert.equal(await ev(`${T}.doc.state.components.filter((c)=>c.type==='resistor').length`), 0, 'nenhum resistor simples');
    await ev(`${T}.view.setTool('select');true`);
    await click(500, 450);
    await ev(`${T}.stack.removeComponent?.('${comp.id}');true`);
  }
  assert.deepEqual(runtimeErrors, [], 'sem erros de execução');
  console.log('SEP insert context browser check: ok');
} finally { await page.close?.(); }
