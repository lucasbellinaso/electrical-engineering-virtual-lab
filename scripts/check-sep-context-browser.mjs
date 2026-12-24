// Real-browser check of the SEP context (docs/SEP-REGION-CANVAS.md, stage A4): active region by the last interaction, contextual library, unifilar symbol,
// drag preview, transfer on drop (join, leave, refuse, ambiguous), undo.
// Usage: CHROME=/usr/bin/google-chrome EEVL_CHROME_NO_SANDBOX=1 node scripts/check-sep-context-browser.mjs [--shots=<dir>]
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


  // setup: one region at (40,40) 480x320 in the default (steady, power-flow); a resistor and a vsine inside, a cpl_dc and a resistor outside
  await ev(`${T}.view.setTool('select');true`);
  await ev(`(()=>{const s=${T}.stack;
    s.addComponent({id:'SEP1',type:'sep_region',position:{x:40,y:40},params:{width:480,height:320}});
    const a=s.addComponent({type:'resistor',position:{x:120,y:200}}), b=s.addComponent({type:'vsine',position:{x:240,y:200}});
    s.setParam('SEP1','members',JSON.stringify([a,b]));
    s.addComponent({id:'OUT1',type:'cpl_dc',position:{x:700,y:200}}); s.addComponent({id:'OUT2',type:'resistor',position:{x:700,y:100}});return true})()`);
  await ev(`${T}.view.setViewBox({x:0,y:0,w:1000,h:520});true`); await sleep(150);

  // 1. no active region at the start: conventional library (cpl_dc enabled), SEP items show their reasons
  assert.equal(await ev(`${T}.view.getActiveRegion()`), null);
  assert.equal(await ev(`document.querySelector('.ce-pal[data-type="cpl_dc"]').getAttribute('aria-disabled')==='true'`), false);
  assert.match(await ev(`document.getElementById('sep-context').textContent`), /convencional/);
  assert.equal(await ev(`!!document.querySelector('.fs-cat[data-cat="sep"] .fs-sub')`), true, 'SEP groups');
  assert.equal(await ev(`document.querySelector('.fs-cat[data-cat="sep"] .ce-pal[data-type="sep_region"]').getAttribute('aria-disabled')==='true'`), false);
  assert.equal(await ev(`document.querySelectorAll('.eev-comp[data-type="resistor"] [data-unifilar]').length`), 0);

  // 2. clicking a member component makes its region active: the library updates by itself (no global selector)
  await click(120 + 10, 200 + 10);
  assert.equal(await ev(`${T}.view.getActiveRegion()`), 'SEP1');
  assert.match(await ev(`document.getElementById('sep-context').textContent`), /região SEP1/);
  assert.equal(await ev(`document.querySelector('.ce-pal[data-type="diode"]').getAttribute('aria-disabled')==='true'`), true, 'diode (família sem variante válida em fluxo de potência) fica indisponível');
  assert.equal(await ev(`document.querySelector('.fs-cat[data-cat="sep"] .ce-pal[data-type="sep_region"]').getAttribute('aria-disabled')==='true'`), true, 'no nesting');
  for (const t of ['mosfet', 'diode', 'igbt', 'thyristor']) assert.equal(await ev(`document.querySelector('.ce-pal[data-type="${t}"]').getAttribute('aria-disabled')==='true'`), true, `${t}: dispositivo de chaveamento só na região EMT`);
  assert.equal(await ev(`document.querySelector('.ce-pal[data-type="switch"]').getAttribute('aria-disabled')==='true'`), false, 'chave habilitada na região de fluxo');
  assert.equal(await ev(`document.querySelector('.ce-pal[data-type="transformer3ph"]').getAttribute('aria-disabled')==='true'`), false, 'transformador habilitado na região de fluxo');
  for (const t of ['transformer', 'opamp', 'vcontrolled', 'vdc', 'pwm']) assert.equal(await ev(`document.querySelector('.ce-pal[data-type="${t}"]').getAttribute('aria-disabled')==='true'`), true, `${t}: não é de SEP, cinza na região de fluxo`);
  for (const t of ['resistor', 'vsine', 'voltmeter', 'induction_motor']) assert.equal(await ev(`document.querySelector('.ce-pal[data-type="${t}"]').getAttribute('aria-disabled')==='true'`), false, `${t}: de SEP, habilitado`);
  assert.ok(await ev(`document.querySelector('.ce-pal[data-type="transformer3ph"] svg').viewBox.baseVal.height < 140`), 'a miniatura do transformador trifásico usa o símbolo unifilar da região (compacto), e não o convencional de seis pinos (altura 172)');
  // a classificação e a miniatura valem também depois de reconstruir a paleta sem mudar a região (troca de idioma)
  for (const lang of ['en', 'es', 'pt-BR']) {
    await ev(`(()=>{const s=document.querySelector('#language');s.value=${JSON.stringify(lang)};s.dispatchEvent(new Event('change'));return true})()`); await sleep(250);
    for (const t of ['opamp', 'vdc', 'pwm', 'transformer']) {
      assert.deepEqual(await ev(`(()=>{const b=document.querySelector('.ce-pal[data-type="${t}"]');return [b.getAttribute('aria-disabled'), b.dataset.reasonText.length>10]})()`), ['true', true], `${t} segue cinza com o motivo (${lang})`);
    }
    assert.ok(await ev(`document.querySelector('.ce-pal[data-type="transformer3ph"] svg').viewBox.baseVal.height < 140`), `miniatura unifilar do transformador trifásico (${lang})`);
  }
  assert.equal(await ev(`${T}.doc.getComponent('SEP1').params.drawing`), 'uni', 'Desenho padrão da região: unifilar');
  assert.equal(await ev(`document.querySelectorAll('.ce-pal[data-type="vsine"]').length`), 1, 'sem duplicatas: a fonte aparece só na categoria original');
  assert.deepEqual(await ev(`[...document.querySelectorAll('.fs-cat[data-cat="sep"] .ce-pal[data-type]:not([data-type=""]):not([data-type="sep_region"])')].map((b)=>b.dataset.type)`), ['busbar', 'mux', 'equivalent_grid', 'sep_shunt_current', 'sep_shunt_voltage', 'line', 'phase_tap', 'transformer3ph', 'voltage_regulator', 'fault', 'sep_phasor_meter'], 'a categoria SEP lista só a região e os itens exclusivos (os demais são futuros, sem tipo)');
  assert.ok((await ev(`document.querySelector('.ce-pal[data-type="diode"]').title`)).length > 5, 'reason as title');
  // o botão da família cpl_dc segue habilitado: a variante trifásica vale no fluxo de potência; a miniatura e a ferramenta a usam
  assert.equal(await ev(`document.querySelector('.ce-pal[data-type="cpl_dc"]').getAttribute('aria-disabled')==='true'`), false, 'família com variante compatível');
  assert.equal(await ev(`document.querySelector('.ce-pal[data-type="cpl_dc"]').dataset.armType`), 'cpl_ac3');
  await ev(`document.querySelector('.ce-pal[data-type="cpl_dc"]').click();true`);
  assert.equal(await ev(`${T}.view.getTool()`), 'insert');
  await click(300, 300);
  const placed = await ev(`${T}.doc.state.components.filter(c=>/^cpl_ac/.test(c.type)).map(c=>c.type)`);
  assert.deepEqual(placed, ['cpl_ac3'], 'inseriu a variante trifásica dentro da região');
  // fluxo de potência em ABC: a variante trifásica também é inserida na região
  await ev(`${T}.stack.setParam('SEP1','representation','abc');true`); await sleep(100);
  await ev(`${T}.view.setTool('insert',{type:'cpl_ac3',keep:false});true`); await click(420, 150);
  assert.deepEqual(await ev(`${T}.doc.state.components.filter(c=>/^cpl_ac/.test(c.type)).map(c=>c.type).sort()`), ['cpl_ac3', 'cpl_ac3'], 'cpl_ac3 inserido em fluxo de potência ABC');
  assert.ok((await members('SEP1')).length >= 4, 'a carga trifásica é membro da região');
  await ev(`${T}.stack.setParam('SEP1','representation','positive');true`); await sleep(100);
  await ev(`${T}.view.setTool('select');true`);
  // the member is drawn with the unifilar symbol, the non-member is not
  assert.equal(await ev(`document.querySelectorAll('#canvas [data-unifilar="source"]').length`), 1);
  assert.equal(await ev(`!!document.querySelector('.ce-pal[data-type="vsine"] svg [data-sym="vsine3p"] [data-pin="S"]')`), true, 'miniatura da fonte com a variante trifásica e a porta agrupada do contexto');
  // L2c: o item indisponível continua no lugar e focável (aria-disabled, não `disabled`), explica o motivo ao ser ativado e não arma a inserção
  assert.equal(await ev(`document.querySelector('.ce-pal[data-type="diode"]').disabled`), false, 'botão focável');
  assert.ok((await ev(`document.querySelector('.ce-pal[data-type="diode"]').getAttribute('aria-description')`)).length > 5, 'motivo para tecnologias assistivas');
  const posBefore = await ev(`(()=>{const r=document.querySelector('.ce-pal[data-type="diode"]').getBoundingClientRect();return [r.x,r.y,r.width,r.height]})()`);
  await ev(`document.querySelector('.ce-pal[data-type="diode"]').click();true`);
  assert.equal(await ev(`${T}.view.getTool?.() ?? 'select'`), 'select', 'a inserção não foi armada');
  assert.match(await ev(`document.getElementById('run-status').textContent`), /análise/);
  // a mudança de representação da região ativa também atualiza a paleta (a chave de atualização inclui a representação)
  await ev(`${T}.stack.setParam('SEP1','representation','abc');true`); await sleep(100);
  assert.deepEqual(await ev(`(()=>{const r=document.querySelector('.ce-pal[data-type="diode"]').getBoundingClientRect();return [r.x,r.y,r.width,r.height]})()`), posBefore, 'posição do botão não muda com o contexto');
  await ev(`${T}.stack.setParam('SEP1','representation','positive');true`); await sleep(100);
  await shot('sep-6-contexto-regiao');

  // Conversores: uma só entrada na categoria SEP, igual dentro e fora da região (Agrupar/Separar, habilitado)
  assert.equal(await ev(`[...document.querySelectorAll('.fs-cat[data-cat="sep"] .ce-pal span')].filter((n)=>n.textContent==='Conversores').length`), 1, 'Conversores aparece uma só vez dentro da região');
  assert.equal(await ev(`document.querySelector('.fs-cat[data-cat="sep"] .ce-pal[data-sep-item]:has(span)')&&[...document.querySelectorAll('.fs-cat[data-cat="sep"] .ce-pal')].find((n)=>n.textContent==='Conversores').getAttribute('aria-disabled')`), null, 'habilitado, mesmo lugar');

  // 3. clicking on the empty background outside every region restores the conventional context
  await click(600, 460);
  assert.equal(await ev(`${T}.view.getActiveRegion()`), null);
  assert.equal(await ev(`document.querySelector('.ce-pal[data-type="cpl_dc"]').getAttribute('aria-disabled')==='true'`), false);
  assert.equal(await ev(`!!document.querySelector('.ce-pal[data-type="vsine"] svg [data-unifilar]')`), false, 'miniatura convencional fora da região');
  assert.equal(await ev(`[...document.querySelectorAll('.fs-cat[data-cat="sep"] .ce-pal span')].filter((n)=>n.textContent==='Conversores').length`), 1, 'Conversores aparece uma só vez fora da região');
  await shot('sep-7-contexto-convencional');

  // 4. hovering does not change the context (only a click does)
  await click(120 + 10, 200 + 10);
  const over = await toClient(700 + 10, 200 + 10); await mouse('mouseMoved', over, {buttons: 0});
  assert.equal(await ev(`${T}.view.getActiveRegion()`), 'SEP1');

  // 5. drag preview: over the region a plain resistor is accepted; the preview class shows while dragging, the member list changes on release
  const o2 = await comp('OUT2');
  { const a = await toClient(o2.x + 10, o2.y + 10), b = await toClient(300, 130);
    await mouse('mouseMoved', a); await mouse('mousePressed', a);
    for (let i = 1; i <= 8; i++) await mouse('mouseMoved', {x: a.x + (b.x - a.x) * i / 8, y: a.y + (b.y - a.y) * i / 8});
    assert.equal(await ev(`!!document.querySelector('.eev-drop-ok')`), true, 'preview highlights the destination');
    await shot('sep-8-previa-arraste');
    await mouse('mouseReleased', b); await sleep(100); }
  assert.ok((await members('SEP1')).includes('OUT2'), 'dropped inside: member');
  assert.equal(await ev(`${T}.view.getActiveRegion()`), 'SEP1', 'o contexto ativo passa a ser o do destino');
  assert.equal(await ev(`!!document.querySelector('.eev-drop-ok')`), false, 'preview cleared');

  // 5b. Esc cancels the drag: the preview (highlight and destination symbol) is gone and the component stays where it was
  await ev(`${T}.stack.addComponent({id:'OUT3',type:'vsine3p',position:{x:700,y:300}});true`); await sleep(100);
  const o3 = await comp('OUT3');
  { const a = await toClient(o3.x + 20, o3.y + 20), b = await toClient(300, 300);
    await mouse('mouseMoved', a); await mouse('mousePressed', a);
    for (let i = 1; i <= 8; i++) await mouse('mouseMoved', {x: a.x + (b.x - a.x) * i / 8, y: a.y + (b.y - a.y) * i / 8});
    assert.equal(await ev(`!!document.querySelector('.eev-drop-ok')`), true, 'preview before Esc');
    assert.equal(await ev(`!!document.querySelector('.eev-comp[data-id="OUT3"] [data-unifilar]')`), true, 'o símbolo já é o do destino');
    await cdp('Input.dispatchKeyEvent', {type: 'keyDown', key: 'Escape', code: 'Escape', windowsVirtualKeyCode: 27});
    await cdp('Input.dispatchKeyEvent', {type: 'keyUp', key: 'Escape', code: 'Escape', windowsVirtualKeyCode: 27});
    await sleep(80);
    assert.equal(await ev(`!!document.querySelector('.eev-drop-ok, .eev-drop-bad')`), false, 'preview cleared by Esc');
    assert.equal(await ev(`!!document.querySelector('.eev-comp[data-id="OUT3"] [data-unifilar]')`), false, 'símbolo convencional de volta');
    await mouse('mouseReleased', b); await sleep(100); }
  const o3b = await comp('OUT3');
  assert.deepEqual([o3b.x, o3b.y], [o3.x, o3.y], 'Esc: componente no lugar');
  assert.equal((await members('SEP1')).includes('OUT3'), false);

  // 6. an incompatible component is refused: the move is cancelled and the component returns
  const oc = await comp('OUT1');
  { const a = await toClient(oc.x + 10, oc.y + 10), b = await toClient(300, 290);
    await mouse('mouseMoved', a); await mouse('mousePressed', a);
    for (let i = 1; i <= 8; i++) await mouse('mouseMoved', {x: a.x + (b.x - a.x) * i / 8, y: a.y + (b.y - a.y) * i / 8});
    assert.equal(await ev(`!!document.querySelector('.eev-drop-bad')`), true, 'preview warns');
    await mouse('mouseReleased', b); await sleep(100); }
  const ocAfter = await comp('OUT1');
  assert.deepEqual([ocAfter.x, ocAfter.y], [oc.x, oc.y], 'refused: back where it was');
  assert.equal((await members('SEP1')).includes('OUT1'), false);

  // 7. dragging a member out of the region removes the association; undo brings it back
  const m2 = await comp('OUT2');
  { const a = await toClient(m2.x + 10, m2.y + 10), b = await toClient(m2.x + 560, m2.y + 10);
    await mouse('mouseMoved', a); await mouse('mousePressed', a);
    for (let i = 1; i <= 8; i++) await mouse('mouseMoved', {x: a.x + (b.x - a.x) * i / 8, y: a.y + (b.y - a.y) * i / 8});
    await mouse('mouseReleased', b); await sleep(100); }
  assert.equal((await members('SEP1')).includes('OUT2'), false, 'left the region');
  assert.equal(await ev(`${T}.view.getActiveRegion()`), null, 'saiu: contexto convencional');
  await ev(`${T}.stack.undo();true`);   // UM passo desfaz o movimento e a associação
  assert.ok((await members('SEP1')).includes('OUT2'), 'um undo restaura a associação');
  const back = await comp('OUT2'); assert.deepEqual([back.x, back.y], [m2.x, m2.y], 'um undo restaura a posição');

  // 7c. multi-terminal symbols inside the region: one lead per side, shaft and signals drawn apart (screenshot for the visual review)
  await ev(`(()=>{const s=${T}.stack;const m=JSON.parse(${T}.doc.getComponent('SEP1').params.members);
    const a=s.addComponent({type:'pmsm',position:{x:330,y:70}}), b=s.addComponent({type:'transformer3ph',position:{x:420,y:130}}), c=s.addComponent({type:'cpl_ac1',position:{x:310,y:200}});
    s.setParam('SEP1','members',JSON.stringify([...m,a,b,c]));return true})()`);
  await sleep(150);
  assert.equal(await ev(`document.querySelectorAll('#canvas [data-unifilar="machine"] .fs-uni-shaft').length`), 1);
  assert.equal(await ev(`document.querySelectorAll('#canvas [data-unifilar="machine"] .fs-uni-signal').length`), 1);
  assert.equal(await ev(`document.querySelectorAll('#canvas [data-unifilar="transformer"] .fs-uni-lead').length`), 8, 'um fio por pino, sem barramento');
  assert.equal(await ev(`document.querySelectorAll('#canvas [data-unifilar] .fs-uni-lead[data-uni-pin]').length > 0`), true);
  await shot('sep-9-simbolos-unifilares');

  // L2b: com a ferramenta armada antes (ou fora da paleta), soltar um incompatível dentro da região é recusado e o documento não muda
  const nBefore = (await ids('cpl_dc')).length, undoBefore = await ev(`${T}.doc.state.components.length`);
  await ev(`${T}.view.setTool('insert',{type:'cpl_dc',keep:false});true`); await click(300, 300);
  assert.equal((await ids('cpl_dc')).length, nBefore, 'cpl_dc não foi inserido na região de fluxo de potência');
  assert.equal(await ev(`${T}.doc.state.components.length`), undoBefore);
  assert.match(await ev(`document.getElementById('run-status').textContent`), /análise/);
  await ev(`${T}.view.setTool('select');true`);

  // 8. removing the active region clears the context
  await ev(`${T}.stack.removeComponent(['SEP1']);true`); await sleep(100);
  assert.equal(await ev(`${T}.view.getActiveRegion()`), null);
  assert.equal(await ev(`document.querySelector('.ce-pal[data-type="cpl_dc"]').getAttribute('aria-disabled')==='true'`), false);

  assert.deepEqual(runtimeErrors.filter((e) => !/favicon/i.test(String(e))), [], 'no console errors');
  console.log('SEP context browser check: ok');
} catch (e) {
  await shot('falha-contexto').catch(() => {});
  console.error(e); process.exitCode = 1;
} finally { await page.close(); }
