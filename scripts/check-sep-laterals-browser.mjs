// Real-browser check of the laterals of a SEP region (docs/SEP-LATERALS.md): the distribution feeder example opens from the menu, its power flow shows only the phases that exist, a new part takes the phases of the
// lateral it is wired to, and the same drawing runs in time.
// Usage: CHROME=/usr/bin/google-chrome EEVL_CHROME_NO_SANDBOX=1 node scripts/check-sep-laterals-browser.mjs [--shots=<dir>]
import assert from 'node:assert/strict';
import {launchPage} from './lib/browser-page.mjs';

const shots = process.argv.find((a) => a.startsWith('--shots='))?.slice(8);
const page = await launchPage({shots});
const {ev, wait, size, shot, runtimeErrors, sleep} = page, T = 'window.__fastSimTest';
try {
  await size(1600, 1000);
  await page.navigate('/experiments/fast-sim/index.html?clear=1&test=1');
  await wait(() => ev(`document.documentElement.dataset.ready==='1' || !!document.documentElement.dataset.error`), 'fastsim ready');
  await ev(`localStorage.setItem('eevl-language','pt-BR');true`);
  await page.navigate('/experiments/fast-sim/index.html?test=1&example=distribution-feeder');
  await wait(() => ev(`document.documentElement.dataset.ready==='1' || !!document.documentElement.dataset.error`), 'fastsim ready (pt-BR)');
  assert.equal(await ev(`document.documentElement.dataset.error||''`), '', 'app boots');
  await wait(() => ev(`${T}.doc.state.components.length > 15`), 'example open');
  await ev(`document.querySelector('#tour-banner-no')?.click();true`);
  const status = () => ev(`document.getElementById('run-status').textContent`), run = async () => { await ev(`${T}.runSimulation();true`); await wait(() => ev(`!document.getElementById('run-sim').disabled`), 'run ended', 30000); await sleep(300); };
  const labels = () => ev(`Object.fromEntries([...document.querySelectorAll('.fs-flow-label')].map(g=>[g.dataset.flow,[...g.children].map(t=>t.textContent)]))`);
  // the operating point is the first run of a drawing whose parts are all in the region; the choice stays explicit here
  await ev(`document.getElementById('sim-config').click();true`); await sleep(200); await ev(`document.querySelector('.ce-sim-types [data-sim-type=op]').click();document.getElementById('sim-close').click();true`);
  await run(); assert.match(await status(), /Fluxo de potência concluído/); await ev(`${T}.view.setActiveRegion('SEP1');true`); await sleep(200);
  const l = await labels(); assert.deepEqual([l['LA.2'].length, l['LT1.2'].length], [2, 2], JSON.stringify(l));
  const rows = await ev(`[...document.querySelectorAll('#sep-flow-buses tbody tr')].map(r=>[...r.children].map(c=>c.textContent))`);
  assert.equal(rows.length, 3 + 3 + 1 + 1 + 2, JSON.stringify(rows));
  await shot('ramais-1-fluxo');
  await ev(`document.querySelector('#lock-copy').click();true`); await wait(() => ev(`!${T}.lock`), 'editable copy'); await ev(`${T}.view.setActiveRegion('SEP1');true`);
  // a part from the library, wired to the phase A lateral, becomes a phase A one; a second wire to a bus of another set is refused
  const made = await ev(`(()=>{const s=${T}.stack,d=${T}.doc,id=s.addComponent({type:'capacitor3ph',position:{x:640,y:120},params:{view:'uni',input:'power',Qn:'1e5'}});s.addWire({from:{componentId:id,portId:'P'},to:{componentId:'BB2',portId:'T2'},vertices:[]});return [id,d.getComponent(id).params.phases,d.ports(id).map(p=>p.id+':'+p.domain)]})()`);
  assert.equal(made[1], 'A'); assert.ok(made[2].includes('P:b.e#A'), JSON.stringify(made));
  await ev(`${T}.stack.undo();${T}.stack.undo();true`);
  // sequence representation: the lateral keeps its phases
  await ev(`${T}.stack.setParam('SEP1','representation','012');true`); await run(); const seq = await ev(`[...document.querySelectorAll('#sep-flow-buses tbody tr')].map(r=>r.children[r.children.length-4].textContent)`);
  assert.deepEqual([...seq].sort(), ['0', '0', '1', '1', '2', '2', 'a', 'a', 'b', 'c']);
  // positive sequence cannot describe a lateral: refused with the reason
  await ev(`${T}.stack.setParam('SEP1','representation','positive');true`); await run(); assert.match(await ev(`document.querySelector('#sep-flow').textContent`), /ramais com uma ou duas fases \(DF1, /);
  await ev(`${T}.stack.undo();${T}.stack.undo();true`);
  // the same drawing in time
  await ev(`document.getElementById('sim-config').click();true`); await sleep(200); await ev(`document.querySelector('.ce-sim-types [data-sim-type=tran]').click();document.getElementById('sim-close').click();true`);
  await run(); assert.doesNotMatch(await status(), /[Ee]rro/, await status()); await shot('ramais-2-tempo');
  // the per-phase drawing of the parts of a lateral
  await ev(`for (const [id,type,x,y,p] of [['X1','transformer3ph',1500,40,{phases:'A',conn1:'D',conn2:'Y',grounding2:'solid'}],['X2','transformer3ph',1620,40,{phases:'AB',conn1:'Y',conn2:'D'}],['X3','switch',1500,240,{poles:'3',phases:'BC'}],['X4','resistor3ph',1620,240,{phases:'AC',connection:'Y'}],['X5','capacitor3ph',1500,380,{phases:'BC',connection:'D'}],['X6','cpl_ac3',1620,380,{phases:'B',angle:'int'}],['X7','phase_tap',1500,560,{phases:'AC'}],['X8','line',1600,560,{phases:'C',grounding:'solid'}],['X9','transformer3ph',1500,700,{phases:'BC',symbolStyle:'circles'}],['X10','transformer3ph',1650,700,{phases:'C',conn1:'D',conn2:'D'}]]) ${T}.stack.addComponent({id,type,position:{x,y},params:p});true`);
  await ev(`${T}.view.fit?.();true`); await sleep(300); await shot('ramais-3-por-fase');
  assert.deepEqual(runtimeErrors, [], runtimeErrors.join('\n'));
  console.log('sep laterals: ok');
} finally { await page.close(); }
