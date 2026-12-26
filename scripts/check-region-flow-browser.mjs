// Real-browser check of the power flow of a drawn SEP region (docs/SEP-FLOW-CANVAS.md, stage D): Operating point solves the region, the results are annotations of the
// diagram and tables of the panel, display changes do not solve again, and an edit hides them until the next solution.
// Usage: CHROME=/usr/bin/google-chrome EEVL_CHROME_NO_SANDBOX=1 node scripts/check-region-flow-browser.mjs [--shots=<dir>]
import assert from 'node:assert/strict';
import {portsOf} from '../assets/js/editor/document.js';
import {createFastSimRegistry} from '../assets/js/fastsim/submodel.js';
import {launchPage} from './lib/browser-page.mjs';

const shots = process.argv.find((a) => a.startsWith('--shots='))?.slice(8);
const page = await launchPage({shots});
const {ev, wait, size, shot, runtimeErrors, sleep} = page, T = 'window.__fastSimTest';
// EQ1 (69 kV) – BB1 – Δ–Y transformer – BB2 – line – BB3 with a constant power load and a capacitor bank, drawn as a one-line diagram
const reg = createFastSimRegistry(), str = (o) => Object.fromEntries(Object.entries(o).map(([k, v]) => [k, String(v)]));
const comp = (id, type, x, y, params = {}, o = {}) => ({id, type, domainId: reg.getType(type).domainId, position: {x, y}, rotation: 0, mirror: false, ...o,
  params: {...Object.fromEntries(Object.entries(reg.getType(type).params).map(([k, p]) => [k, p.default])), ...params}});
const pinOf = reg.getType('ground').ports[0].offset, ground = (id, x, y) => comp(id, 'ground', x - pinOf.x, y - pinOf.y);
const uni = (o) => ({...str(o), view: 'uni'}), bar = {rotation: 90};
const components = [comp('EQ1', 'equivalent_grid', 100, 190, uni({Vn: 69000, Scc: 1e9, xr: 10})), ground('G1', 130, 270), comp('BB1', 'busbar', 260, 200, {}, bar),
  comp('T1', 'transformer3ph', 320, 170, uni({conn1: 'D', conn2: 'Y', n1: 69000, n2: 7967.434, r1: 3.6, ll1: 0.11, r2: 0.05, ll2: 1.5e-3, lm: 200})), ground('G2', 400, 270), comp('BB2', 'busbar', 540, 200, {}, bar),
  comp('LN1', 'line', 620, 170, uni({lineModel: 'series', len: 5, R1: 0.12, L1: 1e-3, R0: 0.35, L0: 3e-3})), comp('BB3', 'busbar', 820, 200, {}, bar),
  comp('CP1', 'cpl_ac3', 1010, 150, uni({P: 4e6, Q: 1.5e6, Imax: 1000}), {mirror: true}), comp('TH', 'ramp', 1080, 150, {slope: '376.991118'}),
  comp('C1', 'capacitor3ph', 930, 330, uni({input: 'power', Qn: 1e6, Vn: 13800, fnom: 60}))];
components.push(comp('SEP1', 'sep_region', 60, 90, {members: JSON.stringify(components.map((c) => c.id)), V_base: 69e3, anchor: 'EQ1.a', S_base: 10e6, width: 1160, height: 400}));
const portsAt = (id) => portsOf(reg, components.find((c) => c.id === id));
const wires = [['EQ1.S', 'BB1.U2b'], ['BB1.U2t', 'T1.H'], ['T1.X', 'BB2.U2b'], ['BB2.U2t', 'LN1.P'], ['LN1.Q', 'BB3.U2b'], ['BB3.U2t', 'CP1.S'], ['BB3.U6t', 'C1.P'], ['TH.y', 'CP1.theta']].map((pair, k) => {
  const [from, to] = pair.map((r) => ({componentId: r.split('.')[0], portId: r.split('.')[1]})), [a, b] = [from, to].map((e) => { const p = portsAt(e.componentId).find((q) => q.id === e.portId); assert.ok(p, JSON.stringify(e)); return p.position; });
  return {id: `W${k + 1}`, from, to, vertices: a.x === b.x || a.y === b.y ? [] : [{x: a.x + 40, y: a.y}, {x: a.x + 40, y: b.y}]};
});
const MODEL = JSON.stringify({format: 'eevl-fastsim-model', version: 1, name: 'fluxo', simulation: {tStop: 0.05, dt: 2e-5},
  diagram: {format: 'eevl-editor-document', version: 4, domain: 'fastsim', components, junctions: [], wires, meta: {}, counters: {component: {}, wire: 0, junction: 0}}});
const FAULTED = (() => {
  const m = JSON.parse(MODEL), d = m.diagram, flt = comp('FLT1', 'fault', 700, 330, uni({faultType: 'ag', Rf: 0.1, Rg: 0.5})), at = (id) => portsOf(reg, flt).find((p) => p.id === id).position;
  d.components.push(flt, ground('G3', at('Fn').x, at('Fn').y));
  const region = d.components.find((c) => c.type === 'sep_region'); Object.assign(region.params, {members: JSON.stringify([...JSON.parse(region.params.members), 'FLT1', 'G3']), representation: 'abc', analysis: 'short-circuit', show_flow: true});
  const f = at('F');
  d.wires.push({id: 'W9', from: {componentId: 'BB3', portId: 'U6b'}, to: {componentId: 'FLT1', portId: 'F'}, vertices: []});
  const t4 = portsAt('BB3').find((p) => p.id === 'U6b').position; d.wires.at(-1).vertices = [{x: t4.x, y: 290}, {x: f.x - 20, y: 290}, {x: f.x - 20, y: f.y}];
  return JSON.stringify(m);
})();
// the capacitor bank behind a three-pole switch with a constant command
const SWITCHED = (() => {
  const m = JSON.parse(MODEL), d = m.diagram, p = portsAt('C1').find((q) => q.id === 'P').position, sw = comp('SW1', 'switch', p.x - 80, p.y - 20, uni({poles: '3'})), at = (id) => portsOf(reg, sw).find((q) => q.id === id).position, k = comp('CMD', 'constant', 0, 0, {value: '1'});
  const y = portsOf(reg, k).find((q) => q.id === 'y').position; k.position = {x: at('g').x - y.x - 40, y: at('g').y - y.y - 30}; const from = {x: at('g').x - 40, y: at('g').y - 30};
  d.components.push(sw, k); const region = d.components.find((c) => c.type === 'sep_region'), t3 = portsAt('BB3').find((q) => q.id === 'U6t').position, w = d.wires.find((q) => q.to.componentId === 'C1');
  Object.assign(region.params, {members: JSON.stringify([...JSON.parse(region.params.members), 'SW1', 'CMD']), show_flow: true});
  Object.assign(w, {to: {componentId: 'SW1', portId: 'P'}, vertices: [{x: t3.x, y: at('P').y}]});
  d.wires.push({id: 'W9', from: {componentId: 'SW1', portId: 'Q'}, to: {componentId: 'C1', portId: 'P'}, vertices: []}, {id: 'W10', from: {componentId: 'CMD', portId: 'y'}, to: {componentId: 'SW1', portId: 'g'}, vertices: [{x: at('g').x, y: from.y}]});
  return JSON.stringify(m);
})();
// a synchronous generator in the place of the capacitor bank, with the drawn fault
const GENERATOR = (() => {
  const m = JSON.parse(FAULTED), d = m.diagram, k = d.components.findIndex((c) => c.id === 'C1'), region = d.components.find((c) => c.type === 'sep_region');
  const g = comp('GS1', 'wfsm', 930, 330, uni({Rs: 0.2, Ls: 0.15, Maf: 0.2, Rf: 0.5, Lf: 0.5, p: 2, flowPm: -2e6, flowIf: 180})), w = d.wires.find((q) => q.to.componentId === 'C1'), t3 = portsAt('BB3').find((q) => q.id === 'U6t').position;
  d.components[k] = g; region.params.members = JSON.stringify(JSON.parse(region.params.members).map((id) => (id === 'C1' ? 'GS1' : id)));
  Object.assign(w, {to: {componentId: 'GS1', portId: 'S'}, vertices: [{x: t3.x, y: portsOf(reg, g).find((q) => q.id === 'S').position.y}]});
  return JSON.stringify(m);
})();
try {
  await size(1700, 950);
  await page.navigate('/experiments/fast-sim/index.html?clear=1&test=1');
  await wait(() => ev(`document.documentElement.dataset.ready==='1' || !!document.documentElement.dataset.error`), 'fastsim ready');
  await ev(`localStorage.setItem('eevl-language','pt-BR');true`);
  await page.navigate('/experiments/fast-sim/index.html?test=1');
  await wait(() => ev(`document.documentElement.dataset.ready==='1' || !!document.documentElement.dataset.error`), 'fastsim ready (pt-BR)');
  assert.equal(await ev(`document.documentElement.dataset.error||''`), '', 'app boots');
  const status = () => ev(`document.getElementById('run-status').textContent`);
  const type = (t) => ev(`document.querySelector('.ce-sim-types [data-sim-type=${t}]').click();document.getElementById('sim-type').value`);
  const run = async () => { await ev(`${T}.runSimulation();true`); await wait(() => ev(`!document.getElementById('run-sim').disabled`), 'run ended', 30000); await sleep(200); };
  const labels = () => ev(`[...document.querySelectorAll('.fs-flow-label')].map(g=>[g.dataset.flow,[...g.querySelectorAll('text')].map(t=>t.textContent).join(' ')])`);
  const rows = (id) => ev(`[...document.querySelectorAll('#${'${id}'} tbody tr')].map(r=>[...r.children].map(c=>c.textContent))`.replace('${id}', id));
  const state = () => ev(`document.querySelector('.fs-flow-state')?.dataset.state ?? ''`);

  // nobody chose the type yet: Simulate solves the operating point only while the drawing has nothing else; a time-domain part added to it, or another tab, goes back to the simulation in time
  const chosen = () => ev(`document.getElementById('sim-type').value`), circuit = () => ev(`(()=>{const s=${T}.stack,add=(id,type,x,y,params={})=>s.addComponent({id,type,position:{x,y},params});
    add('V9','vdc',100,700,{V:'10'});add('R9','resistor',300,700);add('G9','ground',200,800);const at=(c,p)=>${T}.doc.ports(c).find((q)=>q.id===p).position,w=(a,p,b,q)=>{const A=at(a,p),B=at(b,q);s.addWire({from:{componentId:a,portId:p},to:{componentId:b,portId:q},vertices:A.x===B.x||A.y===B.y?[]:[{x:B.x,y:A.y}]});};
    w('V9','p','R9','p');w('V9','n','G9','p');w('R9','n','G9','p');return true})()`);
  await ev(`${T}.openModelText(${JSON.stringify(MODEL)}, 'fluxo.json');true`); await sleep(800); assert.equal(await chosen(), 'tran'); await run(); assert.equal(await chosen(), 'op'); assert.match(await status(), /Fluxo de potência concluído/);
  await circuit(); await run(); assert.equal(await chosen(), 'tran', await status()); assert.doesNotMatch(await status(), /Fluxo de potência/);
  await ev(`${T}.openModelText(${JSON.stringify(MODEL)}, 'fluxo.json');true`); await sleep(800); await run(); assert.equal(await chosen(), 'op');
  await ev(`document.querySelector('.eev-tab-add').click();true`); await sleep(500); assert.equal(await ev(`${T}.doc.state.components.length`), 0); await circuit(); await run(); assert.equal(await chosen(), 'tran', await status()); assert.match(await status(), /Simulação concluída/);
  const names = await ev(`[...document.querySelectorAll('.eev-tab')].map((t)=>t.textContent)`), flowTab = names.findLastIndex((n) => n.includes('fluxo')); assert.ok(flowTab >= 0, names.join());
  await ev(`document.querySelectorAll('.eev-tab')[${flowTab}].click();true`); await sleep(800); await run(); assert.equal(await chosen(), 'op', await status());
  await ev(`document.querySelectorAll('.eev-tab')[${names.length - 1}].click();true`); await sleep(500);

  // without a region the operating point is not offered
  await ev(`document.getElementById('sim-config').click();true`); await sleep(200);
  assert.equal(await type('op'), 'tran', 'no region: the operating point cannot be chosen');
  assert.match(await ev(`document.querySelector('.ce-sim-types [data-sim-type=op]').title`), /Regiões SEP/);

  await ev(`${T}.openModelText(${JSON.stringify(MODEL)}, 'fluxo.json');true`); await sleep(800);
  assert.equal(await type('op'), 'op');
  assert.equal(await ev(`document.getElementById('sim-tStop').offsetParent === null`), true, 'the time options are hidden');
  await ev(`document.getElementById('sim-close').click();true`);
  await run();
  assert.match(await status(), /Fluxo de potência concluído/);
  await ev(`${T}.view.setActiveRegion('SEP1');true`); await sleep(200);
  assert.equal(await state(), 'ok');
  const buses = await rows('sep-flow-buses');
  assert.deepEqual(buses.map((b) => b[0]).sort(), ['BB1', 'BB2', 'BB3'], JSON.stringify(buses));
  assert.deepEqual(await labels(), [], 'show_flow is off: nothing on the diagram');
  // showing, units and visibility only redraw
  await ev(`document.getElementById('sep-flow-show_flow').click();true`); await sleep(300);
  const shown = await labels();
  assert.equal(shown.length, 3 + 7, JSON.stringify(shown));
  assert.match(shown.find(([k]) => k === 'CP1.1')[1], /^4 MW 1\.5 Mvar$/);
  assert.match(shown.find(([, t]) => /kV/.test(t))[1], /^\d+(\.\d+)? kV ∠ −?\d+\.\d°$/);
  await shot('flow-1');
  await ev(`${T}.stack.setParam('SEP1','unit_voltage','pu');true`); await sleep(300);
  assert.ok((await labels()).filter(([, t]) => /^[01]\.\d{3} pu ∠/.test(t)).length === 3); assert.equal(await state(), 'ok', 'a change of unit keeps the result');
  await ev(`document.getElementById('sep-flow-show_flow_branches').click();true`); await sleep(300);
  assert.equal((await labels()).length, 3, 'buses only');
  await ev(`${T}.stack.moveComponents(['C1'],0,20);true`); await sleep(300);
  assert.equal(await state(), 'ok', 'moving a symbol keeps the result');
  // an electrical edit hides the values; undoing it brings them back
  await ev(`${T}.stack.setParam('CP1','P','5e6');true`); await sleep(300);
  assert.equal(await state(), 'stale'); assert.deepEqual(await labels(), []); assert.match(await ev(`document.querySelector('.fs-flow-stale')?.textContent ?? ''`), /desatualizado/);
  await shot('flow-2-desatualizado');
  await ev(`${T}.stack.undo();true`); await sleep(300);
  assert.equal(await state(), 'ok'); assert.equal((await labels()).length, 3);
  // a solution that does not exist is never shown as valid
  await ev(`${T}.stack.setParam('CP1','P','500e6');true`); await run();
  assert.equal(await state(), 'failed'); assert.deepEqual(await labels(), []); assert.match(await status(), /sem solução válida em SEP1/);
  assert.match(await ev(`document.querySelector('#sep-flow .fs-bases-messages').textContent`), /Erro: .*não convergiu/);
  await ev(`${T}.stack.undo();document.getElementById('sep-flow-show_flow_branches').click();true`); await run();
  assert.equal(await state(), 'ok');
  await ev(`document.documentElement.dataset.theme='dark';true`); await sleep(200); await shot('flow-3-escuro');
  // ABC with an unbalanced load, then the same result per sequence: the numbers come from tests/sep-flow-canvas-abc.test.mjs, here only the interface is checked
  await ev(`document.documentElement.dataset.theme='light';for (const [k,v] of [['unit_voltage','kV'],['representation','abc']]) ${T}.stack.setParam('SEP1',k,v);for (const [k,v] of [['perphase',true],['Pa','2e6'],['Pb','1e6'],['Pc','1e6'],['Qa','8e5'],['Qb','3e5'],['Qc','4e5']]) ${T}.stack.setParam('CP1',k,v);true`);
  assert.equal(await state(), 'stale'); await run();
  assert.equal(await state(), 'ok', await ev(`document.getElementById('sep-flow').textContent`));
  const phase = await rows('sep-flow-buses'); assert.equal(phase.length, 9); assert.deepEqual(phase.map((r) => r.at(-4)).slice(0, 3), ['a', 'b', 'c']);
  assert.equal((await rows('sep-flow-unbalance')).length, 3); assert.equal((await rows('sep-flow-terminals')).length, 21);
  assert.match((await labels()).find(([k]) => k === 'EQ1.a')?.[1] ?? '', /^a: .* b: .* c: /); await shot('flow-4-abc');
  await ev(`${T}.stack.setParam('SEP1','representation','012');true`); await run();
  assert.deepEqual((await rows('sep-flow-buses')).map((r) => r.at(-4)).slice(0, 3), ['0', '1', '2']); await shot('flow-5-012');
  // radial sweep (docs/SEP-RADIAL-SWEEP.md): the same table as Newton; the choice makes the result outdated
  await ev(`${T}.stack.setParam('SEP1','representation','positive');true`); await run(); const newton = await rows('sep-flow-buses');
  await ev(`${T}.stack.setParam('SEP1','flow_method','sweep');true`); assert.equal(await state(), 'stale'); await run();
  assert.equal(await state(), 'ok', await ev(`document.getElementById('sep-flow').textContent`)); assert.match(await ev(`document.querySelector('.fs-flow-state').textContent`), /^Varredura radial: convergiu em \d+ iterações/);
  assert.deepEqual(await rows('sep-flow-buses'), newton); await ev(`${T}.view.select?.(['SEP1']);true`); await sleep(200); await shot('flow-5b-varredura');
  await ev(`${T}.stack.setParam('SEP1','flow_method','newton');true`);
  // short circuit (docs/SEP-SHORT-CIRCUIT.md): the levels need no fault; a drawn fault adds its currents and the labels show the currents of the terminals
  await ev(`${T}.stack.setParam('SEP1','representation','abc');${T}.stack.setParam('SEP1','analysis','short-circuit');true`); assert.equal(await state(), 'stale'); await run();
  assert.equal(await state(), 'ok', await ev(`document.getElementById('sep-flow').textContent`)); assert.match(await status(), /Curto-circuito concluído/);
  assert.equal(await ev(`document.querySelector('#sep-flow > summary').textContent`), 'Curto-circuito da região');
  assert.equal((await rows('sep-flow-levels')).length, 3); assert.deepEqual(await rows('sep-flow-faults'), []); assert.match(await ev(`document.querySelector('#sep-flow .fs-bases-messages').textContent`), /Nenhuma falta/);
  await ev(`${T}.openModelText(${JSON.stringify(FAULTED)}, 'curto.json');true`); await sleep(800); await type('op'); await run(); await ev(`${T}.view.setActiveRegion('SEP1');true`); await sleep(300);
  assert.equal(await state(), 'ok', await ev(`document.getElementById('sep-flow').textContent`));
  const currents = await rows('sep-flow-faults'); assert.deepEqual(currents.map((r) => r.at(-3)), ['a', 'b', 'c', 'Terra']); assert.equal(currents[1].at(-2), '0'); assert.equal(currents[0].at(-2), currents[3].at(-2));
  assert.ok(Number(currents[0].at(-2)) > 0.5, JSON.stringify(currents)); assert.match((await labels()).find(([k]) => k === 'FLT1.1')?.[1] ?? '', /^a: [\d.]+ kA b: 0 kA c: 0 kA$/); await shot('flow-6-curto');
  await ev(`document.getElementById('sep-flow').scrollIntoView();true`); await sleep(200); await shot('flow-7-curto-painel');
  // switch (docs/SEP-FLOW-CANVAS.md): the state of a constant command, then the chosen one
  await ev(`${T}.openModelText(${JSON.stringify(SWITCHED)}, 'chave.json');true`); await sleep(800); await type('op'); await run(); await ev(`${T}.view.setActiveRegion('SEP1');true`); await sleep(300);
  assert.equal(await state(), 'ok', await ev(`document.getElementById('sep-flow').textContent`));
  const contact = async () => (await rows('sep-flow-terminals')).filter((r) => r[0].startsWith('SW1')), shut = await contact(); assert.equal(shut.length, 2); assert.equal(shut[0][0], 'SW1 (fechada)'); assert.ok((await labels()).some(([k]) => k === 'SW1.1')); await shot('flow-8-chave');
  await ev(`${T}.stack.setParam('SW1','flowState','open');true`); assert.equal(await state(), 'stale'); await run(); const open = await contact(); assert.equal(open[0][0], 'SW1 (aberta)'); assert.deepEqual(open[0].slice(2), ['0', '0', '0']);
  assert.ok(!(await labels()).some(([k]) => k.startsWith('SW1'))); await ev(`${T}.view.select?.(['SW1']);true`); await sleep(200); await shot('flow-9-chave-aberta');
  // machine (docs/SEP-MACHINES.md): the load angle and its own line of the balance in the flow; its current in the short circuit
  await ev(`${T}.openModelText(${JSON.stringify(GENERATOR)}, 'gerador.json');true`); await sleep(800); await type('op'); await ev(`${T}.stack.setParam('SEP1','analysis','power-flow');true`); await run(); await ev(`${T}.view.setActiveRegion('SEP1');true`); await sleep(300);
  assert.equal(await state(), 'ok', await ev(`document.getElementById('sep-flow').textContent`));
  const generator = async () => (await rows('sep-flow-terminals')).find((r) => r[0].startsWith('GS1')); assert.match((await generator())[0], /^GS1 \(ângulo de carga −[\d.]+°\)/); assert.deepEqual((await rows('sep-flow-totals')).map((r) => r[0]), ['Fontes', 'Cargas e derivações', 'Máquinas', 'Perdas nos ramos']); await shot('flow-10-gerador');
  await ev(`${T}.stack.setParam('SEP1','analysis','short-circuit');true`); await run(); assert.equal(await state(), 'ok', await ev(`document.getElementById('sep-flow').textContent`)); assert.match((await labels()).find(([k]) => k === 'GS1.1')?.[1] ?? '', /^a: 0\.[\d]+ kA/); await shot('flow-11-gerador-curto');
  await ev(`document.getElementById('sep-flow').scrollIntoView();true`); await sleep(200); await shot('flow-12-gerador-painel');
  // the same drawing in time from the steady state (docs/SEP-EMT-START.md): the option of the dialog, the reason when it cannot be applied, and the frequency when it is
  await ev(`${T}.openModelText(${JSON.stringify(MODEL)}, 'partida.json');true`); await sleep(800); await type('tran');
  assert.equal(await ev(`document.getElementById('sim-steadyStart').checked`), false); await ev(`document.getElementById('sim-steadyStart').click();true`); assert.equal(await ev(`${T}.model.simulation.steadyStart`), true);
  assert.equal(await ev(`document.querySelector('label[for="sim-steadyStart"]')?.textContent.trim() ?? document.getElementById('sim-steadyStart').closest('label').textContent.trim()`), 'Partir do regime permanente');
  const said = () => ev(`document.body.textContent.match(/(aviso: )?partida em regime[^\\n]{0,90}/g)?.at(-1) ?? ''`);
  await run(); assert.match(await said(), /aviso: partida em regime não aplicada: a carga CP1 usa ângulo externo/);
  await ev(`${T}.stack.setParam('CP1','angle','int');${T}.stack.setParam('CP1','Vn','13800');true`); await run(); assert.match(await said(), /^partida em regime permanente: 60 Hz/, await status()); await shot('flow-13-partida');
  assert.deepEqual(runtimeErrors, []);
  console.log('Region power flow in the browser: ok');
} finally { await page.close(); }
