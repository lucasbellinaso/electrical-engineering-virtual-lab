// Real-browser check of the region-only items with a model (docs/SEP-REGION-CANVAS.md, stage C5): the palette enables busbar, grid, line and fault with an EMT region active,
// a click inserts each one with the single-line profile as a member, a click outside is refused, the wired feeder simulates.
// Usage: CHROME=/usr/bin/google-chrome EEVL_CHROME_NO_SANDBOX=1 node scripts/check-sep-library-browser.mjs [--shots=<dir>]
import assert from 'node:assert/strict';
import {launchPage} from './lib/browser-page.mjs';

const shots = process.argv.find((a) => a.startsWith('--shots='))?.slice(8);
const page = await launchPage({shots});
const {ev, wait, size, shot, cdp, runtimeErrors, sleep} = page;
const T = 'window.__fastSimTest';
const ready = () => wait(() => ev(`document.documentElement.dataset.ready==='1' || !!document.documentElement.dataset.error`), 'fastsim ready');
try {
  await size(1700, 900);
  await page.navigate('/experiments/fast-sim/index.html?clear=1&test=1'); await ready();
  await ev(`localStorage.setItem('eevl-language','pt-BR');true`);
  await page.navigate('/experiments/fast-sim/index.html?test=1'); await ready();
  assert.equal(await ev(`document.documentElement.dataset.error||''`), '', 'app boots');
  const click = async (x, y) => {
    const p = await ev(`(()=>{const m=${T}.view.svg.getScreenCTM();return {x:m.a*${x}+m.e,y:m.d*${y}+m.f}})()`);
    for (const type of ['mouseMoved', 'mousePressed', 'mouseReleased']) await cdp('Input.dispatchMouseEvent', {type, ...p, button: 'left', buttons: type === 'mousePressed' ? 1 : 0, clickCount: 1});
    await sleep(80);
  };
  const button = (type) => `document.querySelector('.fs-cat[data-cat="sep"] .ce-pal[data-type="${type}"]')`;
  const ITEMS = ['busbar', 'equivalent_grid', 'line', 'fault'];

  await ev(`${T}.stack.addComponent({id:'SEP1',type:'sep_region',position:{x:40,y:40},params:{width:760,height:440,mode:'emt',representation:'single',analysis:'transient'}});${T}.view.setViewBox({x:0,y:0,w:1000,h:520});true`);
  await sleep(150);
  // a região criada fica ativa ao nascer (D2 da #643, em ritmo que varia com a máquina): sai dela clicando fora e espera o estado, em vez de presumir inativa por um atraso fixo
  await click(900, 450);
  await wait(async () => (await ev(`${T}.view.getActiveRegion()`)) === null, 'região inativa depois de clicar fora');
  await wait(() => ev(`${button('busbar')}.getAttribute('aria-disabled')==='true'`), 'paleta desabilitada fora da região');
  for (const t of ITEMS) assert.equal(await ev(`${button(t)}.getAttribute('aria-disabled')==='true'`), true, `${t}: sem região ativa fica desabilitado`);
  await click(500, 450);
  assert.equal(await ev(`${T}.view.getActiveRegion()`), 'SEP1');
  for (const t of ITEMS) assert.equal(await ev(`${button(t)}.getAttribute('aria-disabled')==='true'`), false, `${t}: habilitado na região EMT`);

  const at = {equivalent_grid: [120, 200], busbar: [280, 200], line: [440, 200], fault: [700, 200]}, id = {};
  for (const t of ITEMS) {
    await ev(`${button(t)}.click();true`); await click(...at[t]);
    id[t] = await ev(`${T}.doc.state.components.find((c)=>c.type==='${t}')?.id??null`);
    assert.ok(id[t], `${t} inserido`);
    assert.ok(JSON.parse(await ev(`${T}.doc.getComponent('SEP1').params.members`)).includes(id[t]), `${t} é membro`);
    if (t !== 'busbar') assert.equal(await ev(`${T}.doc.getComponent('${id[t]}').params.view`), 'uni', t);
    await ev(`${T}.view.setTool('select');true`);
  }
  await click(500, 450);
  const count = await ev(`${T}.doc.state.components.length`);
  await ev(`${button('line')}.click();true`); await click(920, 300);
  assert.equal(await ev(`${T}.doc.state.components.length`), count, 'fora da região a inserção é recusada');
  assert.equal(await ev(`document.body.innerText.includes('Este item só pode ser usado dentro de uma Região SEP.')&&!document.body.innerText.includes('Ligação recusada')`), true, 'o motivo aparece, sem falar em ligação');
  await ev(`${T}.view.setTool('select');true`);

  // alimentador: rede -> barra -> linha -> falta, com os retornos à terra
  await ev(`(()=>{const s=${T}.stack,G=(x,y)=>s.addComponent({type:'ground',position:{x,y}});
    const w=(a,p,b,q)=>{const pa=${T}.doc.ports(a).find((r)=>r.id===p).position,pb=${T}.doc.ports(b).find((r)=>r.id===q).position;s.addWire({from:{componentId:a,portId:p},to:{componentId:b,portId:q},vertices:pa.x===pb.x||pa.y===pb.y?[]:[{x:pa.x,y:pb.y}]});};
    w('${id.equivalent_grid}','S','${id.busbar}','T1');w('${id.busbar}','T4','${id.line}','P');w('${id.line}','Q','${id.fault}','F');
    const g1=G(100,320),g2=G(420,320),g3=G(680,320);w('${id.equivalent_grid}','Sn',g1,'p');w('${id.line}','G',g2,'p');w('${id.fault}','Fn',g3,'p');return true})()`);
  await sleep(200);
  if (shots) { await ev(`document.querySelector('.fs-cat[data-cat="sep"]').scrollIntoView();true`); await shot('sep-library-uni'); }
  await ev("window.__fastSimLastResult=null;document.querySelector('#run-sim').click();true");
  await wait(() => ev(`!document.querySelector('#run-sim').disabled && !!window.__fastSimLastResult`), 'alimentador unifilar simulado');
  const pins = () => ev(`${button('line')}.querySelectorAll('[data-pin]').length`);
  assert.equal(await pins(), 3, 'miniatura unifilar da linha: P, Q e G');
  await ev(`${T}.stack.setParam('SEP1','representation','abc');${T}.stack.setParam('SEP1','drawing','conv');true`); await sleep(100);
  assert.equal(await pins(), 7, 'Desenho multifilar (ABC): a miniatura passa a ter um pino por fase');
  if (shots) { await ev(`document.querySelector('.fs-cat[data-cat="sep"]').scrollIntoView();true`); await shot('sep-library-palette-abc'); }
  assert.deepEqual(runtimeErrors, [], 'sem erros de execução');
  console.log('SEP library browser check: ok');
} finally { await page.close?.(); }
