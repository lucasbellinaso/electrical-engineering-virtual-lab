// Real-browser check of the SEP "Conversores" item (plan 6.4): one palette button, inside and outside the region, that inserts an identified ABC bundle (Agrupar); the inspector's
// type menu swaps it for Separar (undoable), keeping the conductor set.
// Usage: CHROME=/usr/bin/google-chrome EEVL_CHROME_NO_SANDBOX=1 node scripts/check-sep-converters-browser.mjs
import assert from 'node:assert/strict';
import {launchPage, sleep} from './lib/browser-page.mjs';

const page = await launchPage({});
const {ev, wait, size, cdp, runtimeErrors} = page;
const T = 'window.__fastSimTest', J = JSON.stringify;
const click = (sel) => ev(`(()=>{const n=document.querySelector(${J(sel)});if(!n)throw Error('no '+${J(sel)});n.click();return true})()`);
const mouse = (type, p) => cdp('Input.dispatchMouseEvent', {type, x: p.x, y: p.y, button: 'left', buttons: type === 'mouseReleased' ? 0 : 1, clickCount: 1});
const toClient = (x, y) => ev(`(()=>{const s=${T}.view.svg;const m=s.getScreenCTM();return {x:m.a*${x}+m.e,y:m.d*${y}+m.f}})()`);
const tap = async (x, y) => { const p = await toClient(x, y); await mouse('mouseMoved', p); await mouse('mousePressed', p); await mouse('mouseReleased', p); await sleep(100); };
const btn = '.ce-pal[data-sep-id="converters"]';
const state = () => ev(`(()=>{const l=[...document.querySelectorAll(${J(btn)})];return {n:l.length,off:l[0]?.getAttribute('aria-disabled')==='true',name:l[0]?.dataset.type}})()`);
const mine = () => ev(`${T}.doc.state.components.filter(c=>c.type==='mux'||c.type==='demux')`);
const thumb = () => ev(`document.querySelector('.ce-pal[data-sep-id="converters"] svg').innerHTML.length`);
try {
  await size(1500, 900);
  await page.navigate('/experiments/fast-sim/index.html?clear=1&test=1');
  await wait(() => ev(`document.documentElement.dataset.ready==='1' || !!document.documentElement.dataset.error`), 'ready');
  await ev(`localStorage.setItem('eevl-language','pt-BR');true`);
  await page.navigate('/experiments/fast-sim/index.html?test=1');
  await wait(() => ev(`document.documentElement.dataset.ready==='1' || !!document.documentElement.dataset.error`), 'ready (pt-BR)');
  await ev(`${T}.view.setViewBox({x:0,y:0,w:1000,h:520});true`); await sleep(150);
  let st = await state(); assert.deepEqual(st, {n: 1, off: false, name: 'mux'}, 'um único botão, habilitado fora da região');
  assert.match(await ev(`document.querySelector(${J(btn)}).textContent`), /Conversores/);
  assert.notEqual(await thumb(), await ev(`document.querySelector('.ce-pal[data-type="mux"]:not([data-sep-id]) svg').innerHTML.length`), 'a miniatura mostra o objeto inserido (feixe ABC), não o Agrupar padrão');
  await click(btn); await sleep(100); await tap(200, 200);
  let list = await mine(); assert.equal(list.length, 1); assert.equal(list[0].type, 'mux');
  assert.equal(list[0].params.conductors, 'ABC'); assert.equal(list[0].params.n, 3);
  // type menu -> Separar, then undo
  await ev(`${T}.view.setTool('select');true`); await tap(list[0].position.x + 15, list[0].position.y + 30);
  { const d = await toClient(list[0].position.x + 15, list[0].position.y + 30); await cdp('Input.dispatchMouseEvent', {type: 'mousePressed', x: d.x, y: d.y, button: 'left', buttons: 1, clickCount: 2}); await cdp('Input.dispatchMouseEvent', {type: 'mouseReleased', x: d.x, y: d.y, button: 'left', buttons: 0, clickCount: 2}); await sleep(300); }
  assert.ok(await ev(`document.querySelectorAll('.eev-inspector .eev-kind-opt[data-choice]').length===4`), 'menu de tipo no inspetor');
  // three distinct conductors really wired: A, B and C must keep their wires (u1..u3 -> y1..y3) through the conversion and back
  const id = list[0].id;
  const rs = await ev(`(()=>{const s=${T}.stack;const r=[0,1,2].map((i)=>s.addComponent({type:'resistor',position:{x:40,y:300+i*60}}));r.forEach((c,i)=>s.addWire({from:{componentId:${J(id)},portId:'u'+(i+1)},to:{componentId:c,portId:'p'}}));return r})()`);
  const wiring = () => ev(`${T}.doc.state.wires.filter((w)=>w.from.componentId===${J(id)}||w.to.componentId===${J(id)}).map((w)=>{const m=w.from.componentId===${J(id)}?w.from:w.to,o=w.from.componentId===${J(id)}?w.to:w.from;return [o.componentId,m.portId]}).sort()`);
  assert.deepEqual(await wiring(), rs.map((c, i) => [c, 'u' + (i + 1)]).sort(), 'ligado antes');
  await ev(`${T}.stack.convertComponentType(${J(id)},'demux');true`);
  list = (await mine()).filter((c) => c.id === id); assert.equal(list[0].type, 'demux'); assert.equal(list[0].params.conductors, 'ABC', 'conjunto preservado');
  assert.deepEqual(await wiring(), rs.map((c, i) => [c, 'y' + (i + 1)]).sort(), 'A, B e C não permutaram: u<i> vira y<i>');
  await ev(`${T}.stack.undo();true`); list = (await mine()).filter((c) => c.id === id); assert.equal(list[0].type, 'mux', 'desfazer volta ao tipo anterior');
  assert.deepEqual(await wiring(), rs.map((c, i) => [c, 'u' + (i + 1)]).sort(), 'desfazer restaura a topologia');
  // Ordem das fases: terceiro tipo do menu; o feixe fica ligado (y -> u), os fios dos condutores saem, e o bloco se desenha sem erro
  await ev(`${T}.stack.convertComponentType(${J(id)},'phase_order');true`);
  list = (await mine()).filter((c) => c.id === id); assert.equal(list.length, 0, 'phase_order não é mux nem demux');
  const po = await ev(`${T}.doc.getComponent(${J(id)})`);
  assert.equal(po.type, 'phase_order'); assert.equal(po.params.order, 'ACB');
  assert.equal(await ev(`document.querySelectorAll('[data-id=${J(id)}] .fs-bar').length`), 1, 'o símbolo da barra é desenhado');
  await ev(`${T}.stack.undo();true`); list = (await mine()).filter((c) => c.id === id); assert.equal(list[0].type, 'mux', 'desfazer volta ao Agrupar');
  assert.deepEqual(await wiring(), rs.map((c, i) => [c, 'u' + (i + 1)]).sort(), 'desfazer restaura os três condutores');
  // Seletor de fase: quarto tipo; a fase padrão é A, o símbolo se desenha e desfazer volta ao Agrupar
  await ev(`${T}.stack.convertComponentType(${J(id)},'phase_select');true`);
  const ps = await ev(`${T}.doc.getComponent(${J(id)})`);
  assert.equal(ps.type, 'phase_select'); assert.equal(ps.params.phase, 'A');
  assert.equal(await ev(`document.querySelectorAll('[data-id=${J(id)}] .fs-bar').length`), 1, 'o símbolo do seletor é desenhado');
  await ev(`${T}.stack.undo();true`); list = (await mine()).filter((c) => c.id === id); assert.equal(list[0].type, 'mux', 'desfazer volta ao Agrupar');
  // inside a region the same button stays enabled
  await ev(`(()=>{const s=${T}.stack;s.addComponent({id:'SEP1',type:'sep_region',position:{x:400,y:40},params:{width:480,height:320}});const a=s.addComponent({type:'resistor',position:{x:480,y:200}});s.setParam('SEP1','members',JSON.stringify([a]));return true})()`);
  await ev(`document.querySelector('.eev-inspector')?.setAttribute('hidden','');true`); await ev(`${T}.view.setTool('select');true`); await ev(`${T}.view.setViewBox({x:0,y:0,w:1000,h:520});true`); await sleep(250); await tap(490, 210); assert.equal(await ev(`${T}.view.getActiveRegion()`), 'SEP1');
  st = await state(); assert.deepEqual(st, {n: 1, off: false, name: 'mux'}, 'habilitado dentro da região');
  assert.deepEqual([...runtimeErrors], [], 'sem erros de execução');
  console.log('SEP converters browser check: ok');
} finally { await page.close(); }
