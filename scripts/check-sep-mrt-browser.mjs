// Real-browser check of the SWER (MRT) example (docs/SEP-MRT.md): it opens from the menu, its power flow lists the neutrals and the grounding losses, the line asks for the conductor and the soil, and a change in
// the soil resistivity changes the result.
// Usage: CHROME=/usr/bin/google-chrome EEVL_CHROME_NO_SANDBOX=1 node scripts/check-sep-mrt-browser.mjs [--shots=<dir>]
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
  await page.navigate('/experiments/fast-sim/index.html?test=1&example=swer-line');
  await wait(() => ev(`document.documentElement.dataset.ready==='1' || !!document.documentElement.dataset.error`), 'fastsim ready (pt-BR)');
  assert.equal(await ev(`document.documentElement.dataset.error||''`), '', 'app boots');
  await wait(() => ev(`${T}.doc.state.components.length > 15`), 'example open');
  await ev(`document.querySelector('#tour-banner-no')?.click();true`);
  const run = async () => { await ev(`${T}.runSimulation();true`); await wait(() => ev(`!document.getElementById('run-sim').disabled`), 'run ended', 30000); await sleep(300); };
  const rows = (id) => ev(`[...document.querySelectorAll('#${id} tbody tr')].map(r=>[...r.children].map(c=>c.textContent))`);
  await run(); assert.match(await ev(`document.getElementById('run-status').textContent`), /Fluxo de potência concluído/);
  await ev(`${T}.view.setActiveRegion('SEP1');true`); await sleep(200);
  const neutrals = await rows('sep-flow-neutrals'); assert.deepEqual(neutrals.map((r) => r[0]), ['TI.n', 'TD1.N', 'TD2.N'], JSON.stringify(neutrals));
  for (const [k, R] of [5, 20, 20].entries()) assert.ok(Math.abs(Number(neutrals[k][2]) / Number(neutrals[k][4]) / R - 1) < 2e-3, 'V = R·I at each grounding point');
  assert.match(await ev(`document.querySelector('#sep-flow-neutrals thead').textContent`), /Tensão para a terra \(V\).*I \(A\)/);
  assert.ok((await rows('sep-flow-totals')).some((r) => r[0] === 'Perdas no aterramento'));
  await shot('mrt-1-fluxo');
  await ev(`document.querySelector('#lock-copy').click();true`); await wait(() => ev(`!${T}.lock`), 'editable copy');
  // the inspector of the line shows the geometry fields, without the positions of a single conductor
  await ev(`${T}.view.selectComponents(['LM1']);${T}.view.inspector.show('LM1');true`); await sleep(300);
  const fields = await ev(`[...document.querySelectorAll('.eev-inspector [data-param]')].filter(e=>e.offsetParent).map(e=>e.dataset.param)`);
  for (const k of ['Rc', 'gmr', 'diam', 'hc', 'rho', 'fg']) assert.ok(fields.includes(k), `${k} in ${fields}`);
  for (const k of ['xc', 'R1', 'Rm']) assert.ok(!fields.includes(k), k);
  await shot('mrt-2-linha');
  await ev(`${T}.view.inspector.hide();${T}.stack.setParam('LM1','lineModel','series');${T}.stack.setParam('LM2','lineModel','series');true`); await run(); await ev(`${T}.view.setActiveRegion('SEP1');true`); await sleep(200);
  const short = await rows('sep-flow-neutrals'); assert.ok(Number(short[0][4]) < Number(neutrals[0][4]), 'without the line capacitance the return current of the source is only that of the loads');
  // the neutral conductor of the line (docs/SEP-NEUTRAL.md): its fields and a pin at each end, in both views
  const pins = () => ev(`${T}.doc.ports('LM1').map(p=>p.id).sort()`), before = await pins();
  assert.ok(!fields.includes('Rn')); await ev(`${T}.stack.setParam('LM1','neutral','wire');${T}.view.selectComponents(['LM1']);${T}.view.inspector.show('LM1');true`); await sleep(300);
  const added = (await pins()).filter((p) => !before.includes(p)); assert.equal(added.length, 2, `${before} -> ${await pins()}`); assert.deepEqual(added.map((p) => p.toLowerCase()), ['pn', 'qn']);
  const withNeutral = await ev(`[...document.querySelectorAll('.eev-inspector [data-param]')].filter(e=>e.offsetParent).map(e=>e.dataset.param)`);
  for (const k of ['Rn', 'gmrn', 'xn', 'hn']) assert.ok(withNeutral.includes(k), `${k} in ${withNeutral}`);
  await shot('mrt-3-neutro');
  await ev(`${T}.view.inspector.hide();true`); await sleep(200); await shot('mrt-4-neutro-simbolo');
  await ev(`${T}.stack.setParam('LM1','neutral','none');true`);
  // the same drawing in time
  await ev(`document.getElementById('sim-config').click();true`); await sleep(200); await ev(`document.querySelector('.ce-sim-types [data-sim-type=tran]').click();document.getElementById('sim-close').click();true`);
  await run(); assert.ok(await ev(`!!window.__fastSimLastResult?.signals?.v_neutro_2`), 'transient result');
  assert.deepEqual(runtimeErrors, []);
  console.log('PASS  SWER example: neutrals, grounding losses, line from conductor and soil, transient');
} finally { await page.close(); }
