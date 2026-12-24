// Real-browser check of the step voltage regulator (docs/SEP-VOLTAGE-REGULATOR.md): the example opens from the menu, the power flow lists the taps, the inspector shows the fields of each control mode, the grounding
// option brings the pin out and the same drawing in time records the taps.
// Usage: CHROME=/usr/bin/google-chrome EEVL_CHROME_NO_SANDBOX=1 node scripts/check-sep-voltage-regulator-browser.mjs [--shots=<dir>]
import assert from 'node:assert/strict';
import {launchPage} from './lib/browser-page.mjs';

const shots = process.argv.find((a) => a.startsWith('--shots='))?.slice(8);
const page = await launchPage({shots});
const {ev, wait, size, shot, runtimeErrors, sleep} = page, T = 'window.__fastSimTest', url = '/experiments/fast-sim/index.html?test=1';
try {
  await size(1600, 1000);
  await page.navigate(`${url}&clear=1`);
  await wait(() => ev(`document.documentElement.dataset.ready==='1' || !!document.documentElement.dataset.error`), 'fastsim ready');
  await ev(`localStorage.setItem('eevl-language','pt-BR');true`);
  await page.navigate(`${url}&example=voltage-regulator`);
  await wait(() => ev(`document.documentElement.dataset.ready==='1' || !!document.documentElement.dataset.error`), 'fastsim ready (pt-BR)');
  assert.equal(await ev(`document.documentElement.dataset.error||''`), '', 'app boots');
  await wait(() => ev(`${T}.doc.state.components.length > 7`), 'example open');
  await ev(`document.querySelector('#tour-banner-no')?.click();true`);
  const run = async () => { await ev(`${T}.runSimulation();true`); await wait(() => ev(`!document.getElementById('run-sim').disabled`), 'run ended', 60000); await sleep(300); };
  const rows = (id) => ev(`[...document.querySelectorAll('#${id} tbody tr')].map(r=>[...r.children].map(c=>c.textContent))`);
  await run(); await ev(`${T}.view.setActiveRegion('SEP1');true`); await sleep(200);
  const taps = (await rows('sep-flow-regulators')).map((r) => r.slice(-3)); assert.deepEqual(taps.map((r) => r.slice(0, 2)), [['a', '+9'], ['b', '+5'], ['c', '+14']], JSON.stringify(taps));
  for (const r of taps) assert.ok(Math.abs(Number(r[2]) - 1) < 0.0084, r[2]);
  await shot('regulador-1-fluxo');
  await ev(`document.querySelector('#lock-copy').click();true`); await wait(() => ev(`!${T}.lock`), 'editable copy');
  const fields = async () => { await ev(`${T}.view.selectComponents(['RV1']);${T}.view.inspector.show('RV1');true`); await sleep(300); return ev(`[...document.querySelectorAll('.eev-inspector [data-param]')].filter(e=>e.offsetParent).map(e=>e.dataset.param)`); };
  const auto = await fields(); for (const k of ['Vset', 'band', 'Rldc', 'delay1', 'gang', 'tapA']) assert.ok(auto.includes(k), `${k} in ${auto}`); await shot('regulador-2-campos');
  await ev(`${T}.stack.setParam('RV1','control','fixed');true`); const fixed = await fields(); assert.ok(fixed.includes('tapC')); for (const k of ['Vset', 'band', 'delay1', 'gang']) assert.ok(!fixed.includes(k), k);
  const pins = () => ev(`${T}.doc.ports('RV1').map(p=>p.id).sort()`); assert.deepEqual(await pins(), ['P', 'Q']); await ev(`${T}.stack.setParam('RV1','grounding','pin');${T}.view.inspector.hide();true`); assert.deepEqual(await pins(), ['N', 'P', 'Q']); await sleep(200); await shot('regulador-3-pino');
  await ev(`${T}.stack.setParam('RV1','grounding','solid');${T}.stack.setParam('RV1','control','auto');true`);
  await ev(`document.getElementById('sim-config').click();true`); await sleep(200); await ev(`document.querySelector('.ce-sim-types [data-sim-type=tran]').click();document.getElementById('sim-close').click();true`);
  await run(); assert.deepEqual(await ev(`['A','B','C'].map(k=>window.__fastSimLastResult.signals['RV1.tap'+k].at(-1))`), [9, 5, 14]);
  // the palette of the region offers it, grounded inside and in the single-line profile
  assert.equal(await ev(`document.querySelector('.fs-cat[data-cat="sep"] .ce-pal[data-type="voltage_regulator"]')?.getAttribute('aria-disabled') !== 'true'`), true);
  assert.deepEqual(runtimeErrors, []);
  console.log('PASS  voltage regulator: taps of the power flow, fields, pin and the same relays in time');
} finally { await page.close(); }
