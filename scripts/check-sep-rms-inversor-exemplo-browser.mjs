// Real-browser check of the menu example "Inversor com PLL e controle de P e Q" (docs/SEP-RMS-INVERTER.md): it opens from the examples, the diagram has the inverter, the phasor meter and the control blocks,
// and Simulate runs the RMS dynamics through the voltage sag on a desktop and on a phone-sized viewport.
// Usage: CHROME=/usr/bin/google-chrome EEVL_CHROME_NO_SANDBOX=1 [SHOTS=/tmp/shots] node scripts/check-sep-rms-inversor-exemplo-browser.mjs
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {launchPage, sleep} from './lib/browser-page.mjs';

const text = await readFile(new URL('../experiments/fast-sim/examples/inverter-pll-pq.evlm', import.meta.url), 'utf8');
const page = await launchPage({shots: process.env.SHOTS || null});
const {ev, wait, size, runtimeErrors} = page;
const T = 'window.__fastSimTest', J = JSON.stringify;
try {
  for (const [label, w, h, mobile] of [['desktop', 1500, 900, false], ['mobile', 390, 800, true]]) {
    await size(w, h, mobile);
    await page.navigate('/experiments/fast-sim/index.html?clear=1&test=1');
    await wait(() => ev(`document.documentElement.dataset.ready==='1' || !!document.documentElement.dataset.error`), `ready (${label})`);
    await ev(`localStorage.setItem('eevl-language','pt-BR');true`);
    await page.navigate('/experiments/fast-sim/index.html?test=1');
    await wait(() => ev(`document.documentElement.dataset.ready==='1' || !!document.documentElement.dataset.error`), `ready pt-BR (${label})`);
    await ev(`(async()=>JSON.stringify(await ${T}.openModelText(${J(text)},'inverter-pll-pq.evlm')))()`);
    await wait(() => ev(`${T}.doc.state.components.length>=12`), `modelo aberto (${label})`);
    const types = JSON.parse(await ev(`JSON.stringify(${T}.doc.state.components.map((c)=>c.type))`));
    for (const t of ['sep_shunt_current', 'sep_phasor_meter', 'sep_region', 'fault', 'wfsm']) assert.ok(types.includes(t), `${label}: ${t} no diagrama`);
    if (!mobile) await page.cdp('Emulation.setDeviceMetricsOverride', {width: w, height: h, deviceScaleFactor: 2, mobile: false});   // sharper picture of the drawing
    await page.shot(`exemplo-inversor-${label}`);
    await ev(`document.querySelector('#run-sim').click();true`);
    await wait(() => ev(`/dinâmica RMS concluída/i.test(document.body.innerText)`), `RMS concluída (${label})`, 60000);
    await sleep(300);
    await page.shot(`exemplo-inversor-resultado-${label}`);
    if (!mobile) for (const n of [1, 2, 3]) {   // the figures of the run, one picture each
      await ev(`[...document.querySelectorAll('button,[role=tab]')].find((b) => b.textContent.trim() === 'Figura ${n}')?.click(); true`);
      await sleep(400); await page.shot(`exemplo-inversor-figura${n}-${label}`);
    }
    if (!mobile) await page.cdp('Emulation.setDeviceMetricsOverride', {width: w, height: h, deviceScaleFactor: 1, mobile: false});
  }
  assert.deepEqual(runtimeErrors, [], 'sem erros de execução');
  console.log('check-sep-rms-inversor-exemplo-browser: ok');
} finally { await page.close(); }
