// Real-browser check of the SEP bases panel (docs/SEP-BASES.md, stage B3): the panel follows the active region, shows zones with Vb/Zb/Ib,
// edits phases, anchor, manual bases and decisions as undoable operations, reports problems in text, and follows the language.
// Usage: CHROME=/usr/bin/google-chrome EEVL_CHROME_NO_SANDBOX=1 node scripts/check-sep-bases-browser.mjs [--shots=<dir>]
import assert from 'node:assert/strict';
import {launchPage} from './lib/browser-page.mjs';

const shots = process.argv.find((a) => a.startsWith('--shots='))?.slice(8);
const page = await launchPage({shots});
const {ev, wait, size, shot, runtimeErrors, sleep} = page;
const T = 'window.__fastSimTest';
const TEXT = ['evlm 1', 'model rede', '  netlist',
  '    G = vdc(p=a, n=gnd, V=1)', '    L1 = resistor(p=a, n=b, R=1)', '    T1 = transformer3ph(A=b, B=b, C=b, a=c, b=c, c=c, n1=230, n2=69)', '    R2 = resistor(p=c, n=gnd, R=1)', '  end',
  '  drawings', "    SEP1 = sep_region(members=['G', 'L1', 'T1', 'R2'], V_base=230e3, S_base=100e6, width=700, height=300, x=0, y=0)", '  end', 'end', ''].join('\n');
try {
  await size(1700, 900);
  await page.navigate('/experiments/fast-sim/index.html?clear=1&test=1');
  await wait(() => ev(`document.documentElement.dataset.ready==='1' || !!document.documentElement.dataset.error`), 'fastsim ready');
  await ev(`localStorage.setItem('eevl-language','pt-BR');true`);
  await page.navigate('/experiments/fast-sim/index.html?test=1');
  await wait(() => ev(`document.documentElement.dataset.ready==='1' || !!document.documentElement.dataset.error`), 'fastsim ready (pt-BR)');
  assert.equal(await ev(`document.documentElement.dataset.error||''`), '', 'app boots');
  const hidden = () => ev(`document.getElementById('sep-bases').hidden`);
  const param = (n) => ev(`${T}.doc.getComponent('SEP1').params[${JSON.stringify(n)}]`);
  const zones = () => ev(`[...document.querySelectorAll('#sep-bases-body .fs-bases-zones tbody tr')].map(r=>[...r.children].map(c=>c.textContent))`);
  const open = async () => { await ev(`(()=>{const d=document.getElementById('sep-bases');d.open=true;d.dispatchEvent(new Event('toggle'));return true})()`); await sleep(120); };
  const pick = async (selector, value) => { await ev(`(()=>{const s=document.querySelector(${JSON.stringify(selector)});s.value=${JSON.stringify(value)};s.dispatchEvent(new Event('change',{bubbles:true}));return true})()`); await sleep(120); };

  await ev(`${T}.openModelText(${JSON.stringify(TEXT)}, 'bases.evlm');true`); await sleep(600);
  assert.equal(await ev(`${T}.doc.state.components.some(c=>c.type==='sep_region')`), true, 'region loaded');
  // 1. without an active region the panel is hidden; selecting a member shows it
  assert.equal(await hidden(), true);
  await ev(`${T}.view.setActiveRegion('SEP1');true`); await sleep(150);
  assert.equal(await hidden(), false, 'panel shows for the active region');
  await open();
  assert.match(await ev(`document.querySelector('#sep-bases-body .fs-bases-title').textContent`), /região SEP1/);
  assert.match(await ev(`document.getElementById('sep-bases-body').textContent`), /Escolha uma barra inicial/, 'nothing declared yet');
  // 2. anchor: choose a bus pin, zones appear with Vb, Zb and Ib (230/69 kV)
  const options = await ev(`[...document.querySelectorAll('#sep-bases-body select[id$="-anchor"] option')].map(o=>o.value)`);
  assert.ok(options.includes('G.p') && options.includes('R2.p'), options.join());
  await pick('#sep-bases-body select[id$="-anchor"]', 'G.p');
  assert.equal(await param('anchor'), 'G.p');
  const z = await zones();
  assert.equal(z.length, 2, JSON.stringify(z));
  assert.ok(z.some((r) => r[2] === '230 kV' && r[3] === '529 Ω' && /^251\.0/.test(r[4])), JSON.stringify(z));
  assert.ok(z.some((r) => r[2] === '69 kV' && r[3] === '47.61 Ω' && /^836\.7/.test(r[4])), JSON.stringify(z));
  // 2b. the buses of the region carry their Vb on the canvas (one label per bus), and the labels follow the declaration
  await sleep(150);
  const labels = () => ev(`[...document.querySelectorAll('#canvas .fs-base-labels .fs-base-label')].map(t=>t.textContent).sort()`);
  assert.deepEqual(await labels(), ['Vb 230 kV', 'Vb 230 kV', 'Vb 69 kV'], 'Vb labels on the buses: ' + JSON.stringify(await labels()));
  assert.equal(await ev(`getComputedStyle(document.querySelector('.fs-base-labels')).pointerEvents`), 'none', 'labels never take the mouse');
  await ev(`${T}.stack.setParam('SEP1','bases',JSON.stringify(['R2.p=69000']));true`); await sleep(200);
  assert.deepEqual(await labels(), ['Vb 230 kV', 'Vb 230 kV', 'Vb 69 kV'], 'a manual base keeps the labels');
  await ev(`${T}.stack.undo();true`); await sleep(150);
  // 3. phases: single-phase drops the square root of three in Ib
  await pick('#sep-bases-body select[id$="-phases"]', 'single');
  assert.equal(await param('phases'), 'single');
  assert.ok((await zones()).some((r) => r[2] === '230 kV' && /^434\.78/.test(r[4])), 'single-phase Ib');
  // 4. a manual base that differs from the nominal ratio is a warning in text (W208 semantics), and Ctrl+Z restores the previous state
  await ev(`${T}.stack.setParam('SEP1','bases',JSON.stringify(['R2.p=60000']));true`); await sleep(150);
  assert.match(await ev(`document.querySelector('#sep-bases-body .fs-bases-messages')?.textContent||''`), /Aviso: .*relação residual/);
  await ev(`${T}.stack.undo();true`); await sleep(150);
  assert.equal(await ev(`document.querySelector('#sep-bases-body .fs-bases-messages')?.textContent||''`), '');
  // 5. adding a manual base from the panel is one operation
  await ev(`(()=>{const f=[...document.querySelectorAll('#sep-bases-body .fs-bases-list')][0];f.querySelector('button').click();return true})()`); await sleep(150);
  assert.equal(JSON.parse(await param('bases')).length, 1);
  await ev(`${T}.stack.undo();true`); await sleep(100);
  assert.equal(await param('bases'), '[]');
  // 5b. per-unit conversions (B4): registering applies the SI value and records the origin in ONE undo step; edits and base changes are flagged in text
  const compParam = (id, n) => ev(`${T}.doc.getComponent(${JSON.stringify(id)}).params[${JSON.stringify(n)}]`);
  const convRows = () => ev(`[...document.querySelectorAll('#sep-bases-body .fs-conv-table tbody tr')].map(r=>({ref:r.dataset.ref,status:r.dataset.status,text:r.textContent}))`);
  await pick('#sep-bases-body select[id$="-conv-target"]', 'L1');
  await ev(`(()=>{const i=document.querySelector('#sep-bases-body input[id$="-conv-value"]');i.value='0.05';i.dispatchEvent(new Event('input',{bubbles:true}));return true})()`);
  await ev(`document.querySelector('#sep-bases-body button[id$="-conv-apply"]').click();true`); await sleep(200);
  assert.ok(Math.abs(Number(await compParam('L1', 'R')) - 26.45) < 1e-6, 'R = 0.05 pu x 529 ohm: ' + await compParam('L1', 'R') + ' ' + JSON.stringify(runtimeErrors));
  assert.deepEqual(JSON.parse(await param('conversions')), ['L1.R=0.05pu@100000000/230000']);
  let rows = await convRows();
  assert.equal(rows.length, 1); assert.equal(rows[0].status, 'consistent'); assert.match(rows[0].text, /0\.05 pu @ 100 MVA \/ 230 kV/);
  await ev(`${T}.stack.setParam('L1','R','30');true`); await sleep(200);
  assert.equal((await convRows())[0].status, 'edited', 'manual edit after the conversion is flagged');
  await ev(`${T}.stack.undo();true`); await sleep(200);
  assert.equal((await convRows())[0].status, 'consistent');
  await ev(`${T}.stack.undo();true`); await sleep(200);
  assert.equal(Number(await compParam('L1', 'R')), 1, 'one undo reverts the parameter and the record together');
  assert.equal(await param('conversions'), '[]');
  await ev(`${T}.stack.redo();true`); await sleep(200);
  assert.equal((await convRows()).length, 1);
  await ev(`${T}.stack.setParam('SEP1','S_base',50e6);true`); await sleep(200);
  assert.equal((await convRows())[0].status, 'base-changed', 'changing the region base flags the record');
  await ev(`document.querySelector('#sep-bases-body .fs-conv-table button[aria-label^="Rebasear"]').click();true`); await sleep(200);
  assert.deepEqual(JSON.parse(await param('conversions')), ['L1.R=0.025pu@50000000/230000'], 'physical rebase: 0.05 pu on 100 MVA = 0.025 pu on 50 MVA');
  assert.ok(Math.abs(Number(await compParam('L1', 'R')) - 26.45) < 1e-6, 'physical rebase keeps the parameter');
  assert.equal((await convRows())[0].status, 'consistent');
  await ev(`document.querySelector('#sep-bases-body .fs-conv-table button[aria-label^="Remover"]').click();true`); await sleep(200);
  assert.equal(await param('conversions'), '[]'); assert.ok(Math.abs(Number(await compParam('L1', 'R')) - 26.45) < 1e-6, 'removing the record keeps the SI parameter');
  // 5c. B5: a value written in pu in the field stays as written; the panel and the editor keep working
  await ev(`${T}.stack.setParam('L1','R','0.05pu');true`); await sleep(250);
  assert.equal(await compParam('L1', 'R'), '0.05pu', 'the field keeps what was written');
  assert.match(await ev(`document.getElementById('sep-bases-body').textContent`), /Conversões para pu/, 'the panel still renders with a pu field');
  await ev(`${T}.stack.setParam('L1','R','1');true`); await sleep(150);
  // 6. an error is shown as text, with the bus names
  await pick('#sep-bases-body select[id$="-anchor"]', '');
  await ev(`${T}.stack.setParam('SEP1','anchor','X.p');true`); await sleep(150);
  assert.match(await ev(`document.querySelector('#sep-bases-body .fs-bases-messages')?.textContent||''`), /Erro: .*X\.p/);
  await ev(`${T}.stack.setParam('SEP1','anchor','G.p');true`); await sleep(100);
  // 7. language follows
  await ev(`(()=>{const s=document.getElementById('language');s.value='en';s.dispatchEvent(new Event('change',{bubbles:true}));return true})()`); await sleep(300);
  assert.match(await ev(`document.querySelector('#sep-bases-body .fs-bases-title').textContent`), /Bases and zones · region SEP1/);
  assert.match(await ev(`document.querySelector('#sep-bases summary').textContent`), /Bases and zones/);
  // 8. the region header on the canvas shows the base voltage and the single-phase mark
  assert.match(await ev(`document.querySelector('[data-region="SEP1"] .eev-region-summary').textContent`), /230 kV · 1φ/);
  await ev(`document.getElementById('sep-bases').scrollIntoView();true`); await shot('bases-painel');
  assert.deepEqual((await labels()).length > 0, true);
  // 9. removing the region hides the panel and its labels
  await ev(`${T}.stack.removeComponent(['SEP1']);true`); await sleep(150);
  assert.equal(await hidden(), true);
  assert.deepEqual(await labels(), [], 'no labels without the region');
  assert.deepEqual(runtimeErrors.filter((e) => !/favicon/i.test(String(e))), [], 'no console errors');
  console.log('SEP bases browser check: ok');
} catch (e) {
  await shot('falha-bases').catch(() => {});
  console.error(e); process.exitCode = 1;
} finally { await page.close(); }
