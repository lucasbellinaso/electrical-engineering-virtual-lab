// Real-browser check of the groups of components of FastSim (docs/FAST-SIM.md, "Grupos de componentes"): put in a group by the context menu, a group out of the
// simulation, scenarios that swap one group for another, all simulated, undo, a protected model and the .evlm.
// Usage: CHROME=/usr/bin/google-chrome EEVL_CHROME_NO_SANDBOX=1 node scripts/check-component-groups-browser.mjs [--shots=<dir>]
import assert from 'node:assert/strict';
import {launchPage, sleep} from './lib/browser-page.mjs';

const shots = process.argv.find((a) => a.startsWith('--shots='))?.slice(8);
const page = await launchPage({shots});
const {ev, wait, size, shot, runtimeErrors} = page;
const T = 'window.__fastSimTest', J = JSON.stringify;
const MODEL = `evlm 1
model controles
  netlist
    S = ground(p=gnd)
    V = vdc(p=x, n=gnd, V=12)
    Ra = resistor(p=x, n=y, R=1)
    Rb = resistor(p=x, n=y, R=3)
    Rc = resistor(p=x, n=y, R=3)
    RL = resistor(p=y, n=gnd, R=1)
  end
  probes
    vy = probe(net=RL.p)
  end
  simulation = transient(tStop=1e-3, dt=1e-5)
end
`;
const click = (sel) => ev(`(()=>{const b=document.querySelector(${J(sel)});if(!b||b.disabled)throw new Error('no button '+${J(sel)});b.click();return true})()`);
const type = (sel, v) => ev(`(()=>{const i=document.querySelector(${J(sel)});i.value=${J(v)};i.dispatchEvent(new Event('input',{bubbles:true}));return true})()`);
const settle = () => sleep(90), status = () => ev("document.querySelector('#run-status').textContent");
const off = () => ev(`${T}.doc.state.components.filter(c=>c.disabled).map(c=>c.id).sort()`);
const groups = () => ev(`Object.fromEntries(${T}.doc.state.components.filter(c=>c.group).map(c=>[c.id,c.group]))`);
const menu = async (ids, item) => {
  await ev(`(()=>{${T}.view.selectComponents(${J(ids)});const g=document.querySelector('[data-comp="${ids[0]}"]')??document.querySelector('.eev-comp.eev-selected');const r=g.getBoundingClientRect();g.dispatchEvent(new MouseEvent('contextmenu',{bubbles:true,cancelable:true,clientX:r.x+r.width/2,clientY:r.y+r.height/2}));return true})()`);
  await settle(); await click('.eev-menu [data-action=fs-group]'); await settle(); if (item === null) return;
  await ev(`(()=>{const b=[...document.querySelectorAll('.eev-submenu button')].find(b=>b.textContent===${J(item)});if(!b)throw new Error([...document.querySelectorAll('.eev-submenu button')].map(b=>b.textContent).join('|'));b.click();return true})()`); await settle();
};
const name = async (text) => { await type('[data-act=rename-text]', text); await ev("document.querySelector('[data-act=rename-text]').dispatchEvent(new KeyboardEvent('keydown',{key:'Enter',bubbles:true,cancelable:true}))"); await settle(); };
const toggle = async (group) => { await click(`[data-group=${J(group)}] input[type=checkbox]`); await settle(); };
const addAs = async (label) => { await type('#scn-label', label); await click('#scn-add'); await settle(); };
const open = async (scn) => { await click(`.fs-scn[data-name=${scn}] [data-act=open]`); await settle(); };
const last = async () => { await ev(`${T}.runSimulation()`); await wait(async () => /concluída/.test(await status()), 'run'); return ev("window.__fastSimLastResult.signals.vy.at(-1)"); };
try {
  await size(1366, 850);
  await page.cdp('Page.addScriptToEvaluateOnNewDocument', {source: "try{localStorage.setItem('eevl-language','pt-BR')}catch{}"});
  await page.navigate('/experiments/fast-sim/index.html?test=1');
  await wait(() => ev("document.documentElement.dataset.ready==='1'"), 'ready');
  await ev(`${T}.openModelText(${J(MODEL)},'controles.evlm')`); await settle();

  await menu(['Ra'], null); await shot('menu'); await ev("document.querySelector('[data-action=fs-group-new]').click()"); await settle();
  assert.equal(await ev("document.activeElement.dataset.act"), 'rename-text', 'the name is open to be typed'); await name('PI');
  await menu(['Rb', 'Rc'], 'Novo grupo…'); await name('MRAC'); assert.deepEqual(await groups(), {Ra: 'PI', Rb: 'MRAC', Rc: 'MRAC'});
  await menu(['Rc'], 'Tirar do grupo'); assert.deepEqual(await groups(), {Ra: 'PI', Rb: 'MRAC'}); await menu(['Rc'], 'Pôr em «MRAC»'); assert.deepEqual(await groups(), {Ra: 'PI', Rb: 'MRAC', Rc: 'MRAC'});
  await click('[data-group=MRAC] [data-act=select]'); assert.equal(await ev(`${T}.view.getSelection().length`), 2);
  await click('[data-group=MRAC] [data-act=rename]'); await name('PI'); assert.match(await status(), /Já existe um grupo/); assert.equal((await groups()).Rb, 'MRAC');
  console.log('PASS  groups by the context menu and in the list');

  await toggle('MRAC'); assert.deepEqual(await off(), ['Rb', 'Rc']); await addAs('Com PI');
  await toggle('MRAC'); await toggle('PI'); assert.deepEqual(await off(), ['Ra']); await addAs('MRAC'); await shot('cenarios');
  const text = await ev(`${T}.modelEvlmText()`);
  assert.match(text, /com_pi = scenario\(label='Com PI', values=\{\}, disabled=\['MRAC'\]\)/); assert.match(text, /mrac = scenario\(label='MRAC', values=\{\}, disabled=\['PI'\]\)/); assert.match(text, /Rb = resistor\(.*group='MRAC'\)/);
  await open('com_pi'); assert.deepEqual(await off(), ['Rb', 'Rc']); const pi = await last(); assert.ok(Math.abs(pi - 6) < 1e-6, String(pi));
  await open('mrac'); assert.deepEqual(await off(), ['Ra']); const mrac = await last(); assert.ok(Math.abs(mrac - 4.8) < 1e-6, String(mrac));
  await click('#scn-run-all'); await wait(async () => /cenários simulados|Não terminaram/.test(await status()), 'all ran', 40000); assert.match(await status(), /2 cenários simulados/);
  assert.deepEqual(Object.fromEntries(await ev(`${T}.savedRuns.list().map(r=>[r.name,Math.round(r.series.find(s=>s.label==='vy').y.at(-1)*1e6)/1e6])`)), {'Com PI': 6, MRAC: 4.8}); assert.deepEqual(await off(), ['Ra']);
  await shot('comparar');
  console.log('PASS  scenarios that swap a group for another, alone and all together');

  // a new name of the group is followed by the scenarios, and so is its undo; a group undone leaves the components named
  const listed = () => ev(`${T}.model.scenarios.map(s=>s.disabled??[])`);
  await click('[data-group=MRAC] [data-act=rename]'); await name('Adaptativo'); assert.deepEqual(await listed(), [['Adaptativo'], ['PI']]);
  await ev(`${T}.stack.undo()`); await settle(); assert.deepEqual(await listed(), [['MRAC'], ['PI']]);
  await click('[data-group=MRAC] [data-act=remove]'); await settle(); assert.deepEqual((await listed())[0].sort(), ['Rb', 'Rc']); await ev(`${T}.stack.undo()`); await settle(); await open('com_pi'); assert.deepEqual(await off(), ['Rb', 'Rc']);
  // a component by itself
  await ev(`${T}.stack.setDisabled(['RL'],true)`); await settle(); await addAs('Sem carga'); assert.deepEqual((await listed()).map((x) => x.slice().sort()), [['MRAC'], ['PI'], ['MRAC', 'RL']]);
  await open('mrac'); assert.deepEqual(await off(), ['Ra']);
  // the file read again
  const again = await ev(`${T}.modelEvlmText()`); await ev(`${T}.openModelText(${J(again)},'outra.evlm')`); await settle(); assert.deepEqual(await listed(), [['MRAC'], ['PI'], ['MRAC', 'RL']]);
  console.log('PASS  names followed, undo, a component by itself, the file');

  // protected: the scenarios of the author open and run; the groups are shown and cannot be changed
  await ev(`(${T}.toggleOwnLock(),true)`); await settle();
  assert.equal(await ev(`${T}.scenarioState().locked`), true); await open('com_pi'); assert.deepEqual(await off(), ['Rb', 'Rc']); assert.ok(Math.abs(await last() - 6) < 1e-6);
  await open('mrac'); assert.ok(Math.abs(await last() - 4.8) < 1e-6); assert.equal(await ev("document.querySelector('[data-group=PI] input').disabled"), true); await shot('protegido');
  console.log('PASS  a protected model');
  assert.deepEqual(runtimeErrors, []);
} catch (e) { console.log(await status().catch(() => '')); await shot('falha').catch(() => {}); throw e; } finally { await page.close(); }
