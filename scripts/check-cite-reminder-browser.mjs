// Real-browser check of the citation request (assets/js/cite-button.js): saving a figure shows it once per visit, without taking the focus or
// blocking, and it opens the panel with the references. Usage: CHROME=... EEVL_CHROME_NO_SANDBOX=1 node scripts/check-cite-reminder-browser.mjs [--shots=<dir>]
import assert from 'node:assert/strict';
import {launchPage} from './lib/browser-page.mjs';

const shots = process.argv.find((a) => a.startsWith('--shots='))?.slice(8);
const page = await launchPage({shots});
const {ev, wait, size, shot, runtimeErrors} = page;
const T = 'window.__fastSimTest', count = () => ev("document.querySelectorAll('.eevl-cite-remind').length");
const MODEL = 'evlm 1\nmodel t\nnetlist\nG = ground(p=gnd)\nV = vdc(p=x, n=gnd, V=1)\nR = resistor(p=x, n=gnd, R=1)\nend\n```evls post\nplot(0:5, (0:5).^2);\n```\nsimulation = transient(tStop=1e-3, dt=1e-5)\nend\n';
/** Saves the active figure as SVG, as its menu does. */
const save = () => ev(`${T}.figures.exportSvg().then(u=>!!u,()=>false)`);
try {
  await size(390, 780, true);
  await page.navigate('/experiments/fast-sim/index.html?test=1');
  await wait(() => ev("document.documentElement.dataset.ready==='1' && !!document.querySelector('.eevl-cite-btn')"), 'ready');
  await ev("(()=>{const s=document.querySelector('#language');s.value='pt-BR';s.dispatchEvent(new Event('change'));return true})()");
  assert.equal(await count(), 0, 'nothing before an export');
  await ev(`${T}.openModelText(${JSON.stringify(MODEL)},'t.evlm')`);
  await wait(() => ev(`${T}.model.name==='t'`), 'open');
  await ev(`${T}.runSimulation()`);
  await wait(() => ev("/finalizada|concluída|terminada|\\d ms/.test(document.querySelector('#run-status').textContent)"), 'run');
  await wait(save, 'the figure is saved');
  assert.equal(await count(), 1);
  assert.match(await ev("document.querySelector('.eevl-cite-remind').textContent"), /Cite o EEVL/);
  assert.equal(await ev("document.querySelector('.eevl-cite-remind').contains(document.activeElement)"), false, 'the focus stays');
  const box = await ev("(()=>{const r=document.querySelector('.eevl-cite-remind').getBoundingClientRect();return [r.left,r.right,r.bottom,innerWidth,innerHeight]})()");
  assert.ok(box[0] >= 0 && box[1] <= box[3] && box[2] <= box[4], `inside the phone screen: ${box}`);
  await shot('lembrete');
  await ev("(document.querySelector('.eevl-cite-remind button').click(),true)");
  assert.equal(await count(), 0);
  assert.match(await ev("document.querySelector('dialog.eevl-cite[open]').textContent"), /trabalho acadêmico[\s\S]*ABNT[\s\S]*BibTeX/);
  await shot('painel');
  await ev("(document.querySelector('dialog.eevl-cite').close(),true)");
  assert.equal(await save(), true);
  assert.equal(await count(), 0, 'once per visit');
  console.log('PASS  the request shows once after an export and opens the references');
  assert.deepEqual(runtimeErrors, []);
  console.log('PASS  no console errors');
} catch (e) { console.error('FAIL ', e); process.exitCode = 1; } finally { await page.close(); }
