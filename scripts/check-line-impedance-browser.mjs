// Real-browser check of the line impedance (docs/SEP-REGION-CANVAS.md): a double click on the grouped wire of a SEP region asks for R and X, the value is drawn on the wire and counts in the power
// flow, an empty form leaves the plain connector, and the inspector takes the impedance back out.
// Usage: CHROME=/usr/bin/google-chrome EEVL_CHROME_NO_SANDBOX=1 node scripts/check-line-impedance-browser.mjs [--shots=<dir>]
import assert from 'node:assert/strict';
import {writeFile} from 'node:fs/promises';
import {join} from 'node:path';
import {portsOf} from '../assets/js/editor/document.js';
import {createFastSimRegistry} from '../assets/js/fastsim/submodel.js';
import {launchPage} from './lib/browser-page.mjs';

const shots = process.argv.find((a) => a.startsWith('--shots='))?.slice(8);
const page = await launchPage({shots});
const {ev, wait, size, shot, runtimeErrors, sleep} = page, T = 'window.__fastSimTest';
const reg = createFastSimRegistry(), uni = (o) => ({...Object.fromEntries(Object.entries(o).map(([k, v]) => [k, String(v)])), view: 'uni'});
const comp = (id, type, x, y, params = {}, o = {}) => ({id, type, domainId: reg.getType(type).domainId, position: {x, y}, rotation: 0, mirror: false, ...o,
  params: {...Object.fromEntries(Object.entries(reg.getType(type).params).map(([k, p]) => [k, p.default])), ...params}});
const pin = reg.getType('ground').ports[0].offset, ground = (id, x, y) => comp(id, 'ground', x - pin.x, y - pin.y);
// EQ1 – TR1 – BB1 – R1: the grouped wire between the transformer and the busbar is the one of the report
const components = [comp('EQ1', 'equivalent_grid', 100, 190, uni({Vn: 69000, Scc: 1e9, xr: 10})), ground('G1', 130, 270),
  comp('TR1', 'transformer3ph', 220, 170, uni({conn1: 'D', conn2: 'Y', n1: 69000, n2: 7967.434, r1: 3.6, ll1: 0.11, r2: 0.05, ll2: 1.5e-3, lm: 200})), ground('G2', 300, 270), comp('BB1', 'busbar', 460, 200, {}, {rotation: 90}),
  comp('R1', 'resistor3ph', 640, 170, uni({R: 40}))];
components.push(comp('SEP1', 'sep_region', 60, 90, {members: JSON.stringify(components.map((c) => c.id)), V_base: 69e3, anchor: 'EQ1.a', S_base: 10e6, width: 760, height: 320, mode: 'steady', representation: 'positive', analysis: 'power-flow'}));
const at = (r) => portsOf(reg, components.find((c) => c.id === r.split('.')[0])).find((p) => p.id === r.split('.')[1]).position;
const wires = [['EQ1.S', 'TR1.H'], ['TR1.X', 'BB1.U2b'], ['BB1.U2t', 'R1.P']].map(([p, q], k) => {
  const [a, b] = [at(p), at(q)], e = (r) => ({componentId: r.split('.')[0], portId: r.split('.')[1]}), mx = a.x + Math.round((b.x - a.x) / 20) * 10;
  return {id: `W${k + 1}`, from: e(p), to: e(q), vertices: a.y === b.y ? [] : [{x: mx, y: a.y}, {x: mx, y: b.y}]};
});
const MODEL = JSON.stringify({format: 'eevl-fastsim-model', version: 1, name: 'linha', simulation: {tStop: 0.05, dt: 2e-5},
  diagram: {format: 'eevl-editor-document', version: 4, domain: 'fastsim', components, junctions: [], wires, meta: {}, counters: {component: {}, wire: 0, junction: 0}}});
try {
  await size(1500, 900);
  await page.navigate('/experiments/fast-sim/index.html?clear=1&test=1');
  await wait(() => ev(`document.documentElement.dataset.ready==='1' || !!document.documentElement.dataset.error`), 'fastsim ready');
  await ev(`localStorage.setItem('eevl-language','pt-BR');true`);
  await page.navigate('/experiments/fast-sim/index.html?test=1');
  await wait(() => ev(`document.documentElement.dataset.ready==='1' || !!document.documentElement.dataset.error`), 'fastsim ready (pt-BR)');
  assert.equal(await ev(`document.documentElement.dataset.error||''`), '', 'app boots');
  await ev(`document.querySelector('#tour-banner-no')?.click();${T}.openModelText(${JSON.stringify(MODEL)}, 'linha.json');true`); await sleep(800);
  const status = () => ev(`document.getElementById('run-status').textContent`);
  /** Real mouse events on the middle of the wire. */
  const click = async (wire, n) => {
    const p = JSON.parse(await ev(`(()=>{const e=document.querySelector('.eev-wire[data-id=${wire}]'),q=e.getPointAtLength(e.getTotalLength()/2).matrixTransform(e.getScreenCTM());return JSON.stringify({x:q.x,y:q.y});})()`));
    for (let k = 1; k <= n; k++) for (const type of ['mousePressed', 'mouseReleased']) await page.cdp('Input.dispatchMouseEvent', {type, x: p.x, y: p.y, button: 'left', clickCount: k});
    await sleep(250);
  };
  const fill = (o) => ev(`for (const [k,v] of Object.entries(${JSON.stringify(o)})) document.getElementById('limp-'+k).value=v;document.querySelector('.fs-limp form').requestSubmit();true`);
  const lines = () => ev(`${T}.doc.state.components.filter(c=>c.type==='line').map(c=>c.id)`);
  const voltage = async () => {
    await ev(`document.querySelector('.ce-sim-types [data-sim-type=op]').click();${T}.runSimulation();true`); await wait(() => ev(`!document.getElementById('run-sim').disabled`), 'run ended', 30000); await sleep(300);
    await ev(`${T}.view.setActiveRegion('SEP1');true`); await sleep(200);
    return ev(`[...document.querySelectorAll('#sep-flow-buses tbody tr')].map(r=>[...r.children].map(c=>c.textContent))`);
  };
  await click('W2', 1); assert.match(await status(), /Clique duplo para informar a impedância/);
  const plain = await voltage();
  // empty form: nothing changes
  await click('W2', 2); assert.equal(await ev(`!!document.querySelector('.fs-limp[open]')`), true, 'double click opens the window');
  assert.match(await ev(`document.getElementById('limp-base').textContent`), /Vb = 13\.8 kV, Zb = 19\.044 Ω/);
  await shot('janela'); await fill({}); await sleep(200);
  assert.deepEqual(await lines(), []); assert.match(await status(), /conector comum/);
  // refused values keep the window open
  await click('W2', 2); await fill({R1t: '-1'}); assert.match(await ev(`document.getElementById('limp-error').textContent`), /maior ou igual a zero/);
  await fill({R1t: '0,02', X1t: '0.1', unit: 'pu'}); await sleep(400);
  const [id] = await lines(); assert.ok(id, await status());
  assert.deepEqual(await ev(`['R1t','X1t'].map(k=>${T}.doc.getComponent('${id}').params[k])`), ['0.02pu', '0.1pu']);
  assert.ok((await ev(`JSON.parse(${T}.doc.getComponent('SEP1').params.members)`)).includes(id));
  assert.match(await ev(`document.querySelector('#canvas').textContent`), /0\.02 \+ j0\.1 pu/);
  await shot('sem-fluxo');
  // only a stretch of the line: one path with the look of the wire, the value (no name) below it; the value, the stretch and the wire beside it all lead to the same impedance
  const drawn = () => ev(`(()=>{const g=document.querySelector('.eev-comp[data-id=${id}]'),p=[...g.querySelectorAll('path')],l=[...document.querySelectorAll('.eev-label[data-owner=${id}]')],w=document.querySelector('.eev-wire[data-id='+${T}.doc.state.wires.find(w=>[w.from,w.to].some(e=>e.componentId==='${id}')).id+']');
    return {paths:p.map(q=>q.getAttribute('d')),labels:l.map(q=>[q.textContent,q.dataset.side]),color:getComputedStyle(p[0]).stroke,wire:getComputedStyle(w).stroke,width:getComputedStyle(p[0]).strokeWidth,wireWidth:getComputedStyle(w).strokeWidth};})()`);
  await ev(`${T}.view.setSelection([]);true`); await sleep(100);
  const d = await drawn(); assert.deepEqual([d.paths, d.labels], [['M0 10H40'], [['0.02 + j0.1 pu', 'top']]]); assert.deepEqual([d.color, d.width], [d.wire, d.wireWidth], 'same look as the wire');
  await shot('linha');
  const middleOf = (sel) => ev(`(()=>{const r=document.querySelector('${sel}').getBoundingClientRect();return {x:r.x+r.width/2,y:r.y+r.height/2};})()`);
  const press = async (p, n) => { for (let k = 1; k <= n; k++) for (const type of ['mousePressed', 'mouseReleased']) await page.cdp('Input.dispatchMouseEvent', {type, ...p, button: 'left', clickCount: k}); await sleep(250); };
  const selected = () => ev(`[...document.querySelectorAll('.eev-comp.eev-selected')].map(e=>e.dataset.id)`);
  for (const sel of [`.eev-label[data-owner=${id}]`, `.eev-comp[data-id=${id}]`]) {
    await ev(`${T}.view.setSelection([]);true`); await press(await middleOf(sel), 1); assert.deepEqual(await selected(), [id], sel);
    await press(await middleOf(sel), 2); assert.equal(await ev(`!!document.querySelector('[data-field=line-ideal]')`), true, `${sel}: double click edits`);
  }
  await ev(`${T}.view.setSelection([]);true`); const near = await ev(`${T}.doc.state.wires.find(w=>[w.from,w.to].some(e=>e.componentId==='${id}')).id`);
  await click(near, 2); assert.deepEqual([await selected(), await lines(), await ev(`!!document.querySelector('.fs-limp[open]')`)], [[id], [id], false], 'the wire beside it opens the same impedance');
  const loaded = await voltage(); assert.notDeepEqual(loaded, plain, 'the impedance counts in the flow'); assert.ok(loaded.length > plain.length, 'the two ends are now different buses');
  await ev(`${T}.stack.setParam('SEP1','show_flow',true);true`); await sleep(300); await shot('impedancia-desktop');
  await ev(`${T}.view.setSelection([]);true`); await sleep(100); { const c = await drawn(); assert.equal(c.color, c.wire, 'with the voltage colours of the flow the stretch still looks like the wire beside it'); } await shot('linha-fluxo');
  await ev(`document.documentElement.dataset.theme='dark';true`); await sleep(200); await shot('impedancia-escuro'); await ev(`document.documentElement.dataset.theme='light';true`);
  const text = await ev(`${T}.printEvlmModel(${T}.buildModel()).text ?? ${T}.printEvlmModel(${T}.buildModel())`); assert.match(String(text), /lineModel=impedance/);
  // back to the plain connector, from the inspector
  await ev(`${T}.view.editParams('${id}');true`); await sleep(200); await shot('inspetor');
  await ev(`document.querySelector('[data-field=line-ideal]').click();true`); await sleep(300);
  assert.deepEqual(await lines(), []); assert.equal(await ev(`${T}.doc.state.wires.length`), 3);
  assert.deepEqual(await voltage(), plain, 'the plain connector gives the first result again');
  await ev(`${T}.stack.undo();true`); assert.deepEqual(await lines(), [id]); await ev(`${T}.stack.undo();${T}.stack.undo();true`); assert.deepEqual(await lines(), [], 'one undo for show_flow, one for the insertion');
  // the text opens again as the same drawing
  await ev(`${T}.openModelText(${JSON.stringify(String(text))}, 'linha.evlm');true`); await sleep(800);
  assert.deepEqual(await ev(`${T}.doc.state.components.filter(c=>c.type==='line').map(c=>[c.id,c.params.lineModel,c.params.R1t,c.params.X1t,c.params.view])`), [[id, 'impedance', '0.02pu', '0.1pu', 'uni']]);
  assert.deepEqual(await voltage(), loaded, 'the reopened text gives the same flow');
  assert.deepEqual((await drawn()).labels, [['0.02 + j0.1 pu', 'top']], 'the same drawing after reopening the text');
  // phone: a tap on the value selects the impedance and offers its properties
  await size(390, 800); await sleep(400); await ev(`${T}.view.fit?.();${T}.view.setSelection([]);true`); await sleep(300);
  const tap = async (p) => { await page.cdp('Input.dispatchTouchEvent', {type: 'touchStart', touchPoints: [p]}); await page.cdp('Input.dispatchTouchEvent', {type: 'touchEnd', touchPoints: []}); await sleep(300); };
  for (const sel of [`.eev-label[data-owner=${id}]`, `.eev-comp[data-id=${id}]`]) {
    await ev(`${T}.view.setSelection([]);true`); await tap(await middleOf(sel)); assert.deepEqual(await selected(), [id], `tap on ${sel}`); assert.equal(await ev(`document.getElementById('propbar').hidden`), false);
  }
  await shot('linha-celular');
  // a neighbour with its pin under the value: a drag from that pin still starts a wire, by touch and by mouse, near and far; the middle of the value still picks the line
  const value = () => ev(`(()=>{const b=document.querySelector('.eev-label[data-owner=${id}]').getBBox();return {x:b.x,y:b.y,w:b.width,h:b.height};})()`), pinAt = () => ev(`${T}.doc.ports('R9')[0].position`);
  const screen = ({x, y}) => ev(`(()=>{const q=new DOMPoint(${x},${y}).matrixTransform(document.querySelector('.eev-wire').getScreenCTM());return {x:q.x,y:q.y};})()`);
  await ev(`${T}.stack.setDisplay('${id}',{pos:'bottom'});true`); const v0 = await value(), off = portsOf(reg, comp('R9', 'resistor3ph', 0, 0, uni({R: 40})))[0].position;
  await ev(`${T}.stack.addComponent({type:'resistor3ph',id:'R9',position:{x:${Math.floor((v0.x + v0.w - 2) / 10) * 10 - off.x},y:${Math.round((v0.y + v0.h / 2) / 10) * 10 - off.y}},params:${JSON.stringify(uni({R: 40}))}});true`); await sleep(200);
  const touchTo = (type, ...touchPoints) => page.cdp('Input.dispatchTouchEvent', {type, touchPoints}), mouse = (type, p, o = {}) => page.cdp('Input.dispatchMouseEvent', {type, ...p, button: 'left', ...o});
  for (const [w, h, touch, zoom] of [[390, 800, true, 1], [390, 800, true, 3], [1500, 900, false, 1], [1500, 900, false, 0.4]]) {
    const label = `${touch ? 'touch' : 'mouse'}, zoom ${zoom}`;
    await size(w, h); await sleep(300); await ev(`${T}.view.fit();${T}.view.zoomBy(${zoom});${T}.view.setSelection([]);true`); await sleep(200);
    const v = await value(), at9 = await pinAt(); assert.ok(at9.x >= v.x && at9.x <= v.x + v.w && at9.y >= v.y && at9.y <= v.y + v.h, 'the pin is under the value');
    const p = await screen(at9), steps = [20, 45].map((d) => ({x: p.x, y: p.y + d}));
    if (touch) { await touchTo('touchStart', p); for (const q of steps) await touchTo('touchMove', q); } else { await mouse('mousePressed', p, {clickCount: 1}); for (const q of steps) await mouse('mouseMoved', q, {buttons: 1}); }
    await sleep(100); assert.equal(await ev(`(document.querySelector('.eev-wire-preview')?.getAttribute('d')??document.querySelector('.eev-wire-preview')?.getAttribute('points')??'')!==''`), true, `${label}: the pin starts a wire`); await shot(`vizinho-${touch ? 'toque' : 'mouse'}-${zoom}`);
    if (touch) await touchTo('touchEnd'); else await mouse('mouseReleased', steps[1], {clickCount: 1});
    for (const type of ['keyDown', 'keyUp']) await page.cdp('Input.dispatchKeyEvent', {type, key: 'Escape', code: 'Escape', windowsVirtualKeyCode: 27});
    await sleep(500); await ev(`${T}.view.setSelection([]);true`);
    const m = await screen({x: v.x + v.w / 2, y: v.y + v.h / 2}); if (touch) await tap(m); else await press(m, 1);
    assert.deepEqual(await selected(), [id], `${label}: the middle of the value picks the line`);
  }
  await size(1500, 900); await sleep(300);
  // the exported SVG keeps the look of the wire and the value; a line standing up is picked by its value (beside it) and by its middle
  const svg = await ev(`import('/assets/js/editor/view/canvas-export.js?v=1.1.183').then(m=>m.canvasSvg(${T}.view))`); assert.match(svg, /0\.02 \+ j0\.1 pu/);
  assert.match(svg, /\.fs-line-run\{color:#6b5b95\}/, 'the export carries the colour of the grouped wire'); if (shots) await writeFile(join(shots, 'exportado.svg'), svg);
  await ev(`${T}.stack.removeComponent(['R9']);${T}.stack.setDisplay('${id}',{pos:'auto'});${T}.stack.addComponent({type:'line',id:'LV',position:{x:560,y:330},rotation:90,params:{view:'uni',lineModel:'impedance',R1t:'0.03pu',X1t:'0.2pu'}});${T}.view.fit();true`); await sleep(300);
  assert.equal(await ev(`document.querySelector('.eev-label[data-owner=LV]').dataset.side`), 'right');
  for (const sel of ['.eev-label[data-owner=LV]', '.eev-comp[data-id=LV]']) { await ev(`${T}.view.setSelection([]);true`); await press(await middleOf(sel), 1); assert.deepEqual(await selected(), ['LV'], sel); }
  await shot('vertical');
  await ev(`${T}.openModelText(${JSON.stringify(MODEL)}, 'linha2.json');true`); await sleep(800);
  // phone: the button of the selected item opens the same window
  await size(390, 800); await sleep(400); await ev(`${T}.view.fit?.();${T}.view.setSelection(['w:W2']);true`); await sleep(300);
  assert.equal(await ev(`document.getElementById('propbar').hidden`), false); await ev(`document.getElementById('prop-open').click();true`); await sleep(300);
  assert.equal(await ev(`(()=>{const r=document.querySelector('.fs-limp').getBoundingClientRect();return r.left>=0&&r.right<=innerWidth&&r.bottom<=innerHeight;})()`), true); await shot('celular');
  assert.deepEqual(runtimeErrors, []);
  console.log('Line impedance in the browser: ok');
} finally { await page.close(); }
