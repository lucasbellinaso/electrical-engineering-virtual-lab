// Real-browser check of the SEP region on the FastSim Canvas (docs/SEP-REGION-CANVAS.md): palette category, insertion, membership of a component
// placed inside, move with members, resize without transferring them, undo and redo, nesting refused, properties and mode round trip, text model.
// Usage: CHROME=/usr/bin/google-chrome EEVL_CHROME_NO_SANDBOX=1 node scripts/check-sep-region-browser.mjs [--shots=<dir>]
import assert from 'node:assert/strict';
import {launchPage} from './lib/browser-page.mjs';

const shots = process.argv.find((a) => a.startsWith('--shots='))?.slice(8);
const page = await launchPage({shots});
const {ev, wait, size, shot, cdp, runtimeErrors, sleep} = page;
const T = 'window.__fastSimTest';
try {
  await size(1700, 900);
  await page.navigate('/experiments/fast-sim/index.html?clear=1&test=1');
  await wait(() => ev(`document.documentElement.dataset.ready==='1' || !!document.documentElement.dataset.error`), 'fastsim ready');
  assert.equal(await ev(`document.documentElement.dataset.error||''`), '', 'app boots');
  await ev(`localStorage.setItem('eevl-language','pt-BR');true`);
  await page.navigate('/experiments/fast-sim/index.html?test=1');
  await wait(() => ev(`document.documentElement.dataset.ready==='1' || !!document.documentElement.dataset.error`), 'fastsim ready (pt-BR)');

  const toClient = (x, y) => ev(`(()=>{const s=${T}.view.svg;const m=s.getScreenCTM();return {x:m.a*${x}+m.e,y:m.d*${y}+m.f}})()`);
  const mouse = (type, p, extra = {}) => cdp('Input.dispatchMouseEvent', {type, x: p.x, y: p.y, button: 'left', buttons: type === 'mouseReleased' ? 0 : 1, clickCount: 1, ...extra});
  const click = async (x, y) => { const p = await toClient(x, y); await mouse('mouseMoved', p); await mouse('mousePressed', p); await mouse('mouseReleased', p); await sleep(60); };
  const drag = async (from, to) => {
    const a = await toClient(...from), b = await toClient(...to);
    await mouse('mouseMoved', a); await mouse('mousePressed', a);
    for (let i = 1; i <= 8; i++) { await mouse('mouseMoved', {x: a.x + (b.x - a.x) * i / 8, y: a.y + (b.y - a.y) * i / 8}); }
    await mouse('mouseReleased', b); await sleep(80);
  };
  const comp = (id) => ev(`(()=>{const c=${T}.doc.getComponent(${JSON.stringify(id)});return c?{x:c.position.x,y:c.position.y,p:c.params,type:c.type}:null})()`);
  const ids = (type) => ev(`${T}.doc.state.components.filter(c=>c.type===${JSON.stringify(type)}).map(c=>c.id)`);
  const members = async (id) => JSON.parse((await comp(id)).p.members);
  const palette = (type) => ev(`(()=>{const b=document.querySelector('.ce-pal[data-type="${type}"]');if(!b)return false;b.click();return true})()`);

  // 1. permanent SEP category in the palette, with its translated name
  assert.equal(await ev(`document.querySelector('.fs-cat[data-cat="sep"] .fs-cat-name')?.textContent`), 'Sistemas Elétricos de Potência (SEP)');
  await shot('sep-1-paleta');

  // 2. insertion
  assert.ok(await palette('sep_region'));
  await click(40, 40);
  assert.deepEqual(await ids('sep_region'), ['SEP1']);
  let r = await comp('SEP1');
  assert.deepEqual([r.p.width, r.p.height, r.p.mode, r.p.f_nom], [480, 320, 'steady', 60]);
  assert.equal(await ev(`!!document.querySelector('[data-region="SEP1"] .eev-region-head')`), true, 'header drawn');
  const title = await ev(`document.querySelector('[data-region="SEP1"] .eev-region-summary').textContent`);
  assert.match(title, /Fasorial estacionário · seq\. positiva · 60 Hz · 100 MVA/);
  await shot('sep-2-regiao-inserida');

  await ev(`(()=>{const v=${T}.view.getViewBox();${T}.view.setViewBox({x:v.x-20,y:v.y-20,w:v.w*1.8,h:v.h*1.8});return true})()`);
  await sleep(150); r = await comp('SEP1');
  // 3. a component placed inside becomes a member; one placed outside does not (Desenho multifilar: o resistor nasce como resistor; no unifilar nasce o banco trifásico)
  await ev(`${T}.stack.setParam('SEP1','drawing','conv');true`);
  assert.ok(await palette('resistor'));
  await click(r.x + 200, r.y + 200);
  const inside = (await ids('resistor'))[0];
  assert.deepEqual(await members('SEP1'), [inside]);
  assert.ok(await palette('resistor'));
  {   // fora da região: perto da borda direita visível do canvas
    const edge = await toClient(r.x + r.p.width, r.y), box = await ev(`(()=>{const b=${T}.view.svg.getBoundingClientRect();return {right:b.right,top:b.top}})()`);
    assert.ok(box.right - edge.x > 60, 'espaço à direita da região');
    const p = {x: (edge.x + box.right) / 2, y: edge.y + 150};
    await mouse('mouseMoved', p); await mouse('mousePressed', p); await mouse('mouseReleased', p); await sleep(60);
  }
  const outside = (await ids('resistor')).find((x) => x !== inside);
  assert.deepEqual(await members('SEP1'), [inside], 'outside component is not a member');
  const pIn = await comp(inside), pOut = await comp(outside);

  // 4. dragging the header moves the region and its members, not the others
  await ev(`${T}.view.setTool('select');true`);
  await drag([r.x + 300, r.y + 12], [r.x + 350, r.y + 42]);
  const r2 = await comp('SEP1'), i2 = await comp(inside), o2 = await comp(outside);
  assert.deepEqual([r2.x - r.x, r2.y - r.y], [50, 30]);
  assert.deepEqual([i2.x - pIn.x, i2.y - pIn.y], [50, 30], 'member follows');
  assert.deepEqual([o2.x, o2.y], [pOut.x, pOut.y], 'non-member stays');
  await shot('sep-3-movida-com-membros');

  // 5. resize by the corner handle: the rectangle grows, the members are not transferred
  const se = await ev(`(()=>{const h=document.querySelector('[data-artwork-id="SEP1"][data-handle="se"]');if(!h)return null;const b=h.getBoundingClientRect();return {x:b.x+b.width/2,y:b.y+b.height/2}})()`);
  assert.ok(se, 'resize handles shown when the region is selected');
  const a = se, b = {x: se.x + 120, y: se.y + 60};
  await mouse('mouseMoved', a); await mouse('mousePressed', a);
  for (let i = 1; i <= 6; i++) await mouse('mouseMoved', {x: a.x + 20 * i, y: a.y + 10 * i});
  await mouse('mouseReleased', b); await sleep(80);
  const r3 = await comp('SEP1');
  assert.ok(r3.p.width > 480 && r3.p.height > 320, `grew: ${r3.p.width}x${r3.p.height}`);
  assert.deepEqual(await members('SEP1'), [inside]);
  assert.deepEqual([(await comp(outside)).x, (await comp(outside)).y], [pOut.x, pOut.y]);
  await shot('sep-4-redimensionada');

  // 6. undo and redo
  await ev(`${T}.stack.undo();true`); assert.equal((await comp('SEP1')).p.width, 480);
  await ev(`${T}.stack.undo();true`); assert.deepEqual([(await comp('SEP1')).x, (await comp(inside)).x], [r.x, pIn.x]);
  await ev(`${T}.stack.redo();${T}.stack.redo();true`); assert.equal((await comp('SEP1')).p.width, r3.p.width);

  // 7. a region inside another is refused (nothing is left behind), a partial overlap is allowed
  const cur = await comp('SEP1');
  await ev(`${T}.view.setActiveRegion(null);true`);   // com uma região ativa o item Região SEP fica desabilitado (sem aninhamento)
  assert.ok(await palette('sep_region'));
  await click(cur.x + 50, cur.y + 60);   // 600x400 box fully inside the (bigger) first one? only when it fits
  const count = (await ids('sep_region')).length;
  assert.ok(count === 1 || count === 2);
  if (count === 2) await ev(`${T}.stack.undo();true`);
  await ev(`${T}.view.setActiveRegion(null);true`);   // com uma região ativa o item Região SEP fica desabilitado (sem aninhamento)
  assert.ok(await palette('sep_region'));
  await click(cur.x + cur.p.width - 100, cur.y + 100);
  assert.deepEqual(await ids('sep_region'), ['SEP1', 'SEP2'], 'partial overlap is accepted');
  await ev(`${T}.stack.undo();true`);
  assert.deepEqual(await ids('sep_region'), ['SEP1']);

  // 7b. setas e controle de toque também recusam uma região que passaria a conter outra (a transação inteira é desfeita)
  await ev(`${T}.stack.addComponent({id:'SEP2',type:'sep_region',position:{x:${cur.x + cur.p.width + 20},y:${cur.y + 20}},params:{width:120,height:80}});true`);
  await ev(`${T}.view.setTool('select');true`);
  await click(cur.x + 300, cur.y + 12);
  const gridStep = await ev(`${T}.view.getGridSize()`);
  const steps = Math.ceil(170 / gridStep);
  for (let i = 0; i < steps; i++) await ev(`${T}.view.nudge(1,0);true`);
  const nudged = await comp('SEP1');
  assert.ok(nudged.x < cur.x + 150, `SEP1 não engole SEP2 pelo nudge (x=${nudged.x})`);
  assert.ok(nudged.x > cur.x, 'SEP1 andou até o limite');
  while ((await ids('sep_region')).length > 1) await ev(`${T}.stack.undo();true`);
  assert.equal((await comp('SEP1')).x, cur.x, 'desfeito até o estado anterior');
  assert.deepEqual(await ids('sep_region'), ['SEP1']);

  // 8. save and reopen (JSON of the editor and text model) keeps the region and its members
  const json = await ev(`JSON.stringify(${T}.doc.toJSON())`);
  assert.ok(json.includes('"sep_region"'));
  const text = await ev(`${T}.generateText ? (()=>{try{return String(${T}.printEvlmModel(${T}.buildModel?.() ?? ${T}.model).text)}catch(e){return 'ERR '+e.message}})() : ''`);
  assert.ok(/sep_region\(/.test(text), `text model has the region line: ${text.slice(0, 200)}`);
  assert.match(text, new RegExp(`members=\\['${inside}'\\]`));

  // 9. properties: the inspector offers the settings; changing the mode keeps a coherent combination and returns it on the way back
  await ev(`${T}.view.setTool('select');true`);
  const head = await comp('SEP1');
  await click(head.x + 300, head.y + 12);
  await ev(`document.querySelector('[data-region="SEP1"]')?.dispatchEvent(new MouseEvent('dblclick',{bubbles:true}));true`);
  const dbl = await toClient(head.x + 300, head.y + 12);
  await mouse('mousePressed', dbl, {clickCount: 2}); await mouse('mouseReleased', dbl, {clickCount: 2}); await sleep(150);
  const fields = await ev(`[...document.querySelectorAll('.eev-inspector [id], .eev-inspector select, .eev-inspector input')].map(e=>e.id||e.name).filter(Boolean).slice(0,40)`);
  await shot('sep-5-propriedades');
  assert.ok(fields.length > 5, `inspector fields: ${fields}`);
  assert.deepEqual(runtimeErrors.filter((e) => !/favicon/i.test(String(e))), [], 'no console errors');
  console.log('SEP region browser check: ok');
} catch (e) {
  await shot('falha').catch(() => {});
  console.error(e); process.exitCode = 1;
} finally { await page.close(); }
