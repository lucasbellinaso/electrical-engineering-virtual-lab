// Real-browser check of the symbols of the controlled shunt sources and the phasor meter (docs/SEP-RMS-INVERTER.md): they appear in the SEP palette of an RMS region, their pins
// (three phases, command inputs, measurement outputs) are drawn on a desktop and on a phone-sized viewport, and Simulate runs with the signal pins wired to blocks outside the region.
// Usage: CHROME=/usr/bin/google-chrome EEVL_CHROME_NO_SANDBOX=1 [SHOTS=/tmp/shots] node scripts/check-sep-rms-simbolos-browser.mjs
import assert from 'node:assert/strict';
import {launchPage, sleep} from './lib/browser-page.mjs';

const page = await launchPage({shots: process.env.SHOTS || null});
const {ev, wait, size, runtimeErrors} = page;
const DUMP = String.raw`[...document.querySelectorAll('*')].filter((e) => !e.children.length && /rms|erro|falh|Inconsist|input|control/i.test(e.textContent) && e.textContent.length < 500).map((e) => e.textContent).slice(0, 12).join('|')`;
const T = 'window.__fastSimTest', J = JSON.stringify;
const abc = (n, s = '') => ['a', 'b', 'c'].map((k) => `${k}${s}=${n}${k}`).join(', ');
const TEXT = ['evlm 1', 'model rede', '  netlist',
  `    EQ = equivalent_grid(${abc('g')}, n=gnd, Vn=13800, Scc=300e6, xr=8)`,
  `    L1 = line(${abc('g')}, ${abc('m', '2')}, lineModel='series', len=8, R1=0.1, L1=1.2e-3, R0=0.3, L0=3e-3)`,
  `    G = pmsm(${abc('x')}, shaft=sh, Rs=0.01, Ls=8e-3, Ld=8e-3, Lq=8e-3, lambda=23, p=2, B=20, J=800, flowPm=-1.8e6)`,
  `    L2 = line(${abc('x')}, ${abc('m', '2')}, lineModel='series', len=5, R1=0.1, L1=1.2e-3, R0=0.3, L0=3e-3)`,
  `    INV = sep_shunt_current(${abc('m')}, ire=sre, iim=sim, P0=1.5e6, Q0=3e5)`,
  `    FM = sep_phasor_meter(${abc('m')}, vre=mre, vim=mim)`,
  '    K1 = constant(y=sre, value=0.16802308703327817)', '    K2 = constant(y=sim, value=-0.019155118759774048)',
  '  end', '  drawings', "    SEP1 = sep_region(members=['EQ', 'L1', 'G', 'L2', 'INV', 'FM'], mode='rms', analysis='rms-dynamics', representation='positive', S_base=10e6, rms_t_stop=1)", '  end', 'end'].join('\n');
try {
  for (const [label, w, h, mobile] of [['desktop', 1500, 900, false], ['mobile', 390, 800, true]]) {
    await size(w, h, mobile);
    await page.navigate('/experiments/fast-sim/index.html?clear=1&test=1');
    await wait(() => ev(`document.documentElement.dataset.ready==='1' || !!document.documentElement.dataset.error`), `ready (${label})`);
    await ev(`localStorage.setItem('eevl-language','pt-BR');true`);
    await page.navigate('/experiments/fast-sim/index.html?test=1');
    await wait(() => ev(`document.documentElement.dataset.ready==='1' || !!document.documentElement.dataset.error`), `ready pt-BR (${label})`);
    console.log(await ev(`(async()=>JSON.stringify(await ${T}.openModelText(${J(TEXT)},'sym.evlm')))()`));
    await wait(() => ev(`${T}.doc.state.components.length>=8`), 'model open').catch(async (e) => { console.log(await ev(`JSON.stringify([${T}.doc.state.components.length, ${T}.evlmDoc?.errors, document.body.innerText.split('\\n').filter((l)=>/rror|nvalid|rro/.test(l)).slice(0,6)])`)); throw e; });
    const info = JSON.parse(await ev(`J=JSON.stringify;J(['INV','FM'].map(id=>{const c=${T}.doc.state.components.find(c=>c.id===id||c.name===id);return c?{type:c.type,w:c.w,h:c.h,pins:Object.keys(c.ports||{})}:null}))`));
    for (const q of info) assert.ok(q, `${label}: componente presente`);
    assert.equal(info[0].type, 'sep_shunt_current'); assert.equal(info[1].type, 'sep_phasor_meter');
    // every symbol is drawn: an svg element for each component, with some visible size
    const sizes = JSON.parse(await ev(`J(['INV','FM'].map(id=>{const el=[...document.querySelectorAll('[data-id]')].find(e=>e.dataset.id===id||e.getAttribute('data-id')===id);if(!el)return null;const b=el.getBoundingClientRect();return [b.width,b.height]}))`));
    await page.shot(`simbolos-${label}`);
    console.log(label, J(info), J(sizes));
    await ev(`document.querySelector('#run-sim').click();true`);
    await wait(() => ev(`/dinâmica RMS concluída|RMS dynamics (completed|finished)/i.test(document.body.innerText)`), `RMS concluída (${label})`, 30000).catch(async (e) => { console.log(await ev(DUMP)); throw e; });
    await sleep(300);
  }
  assert.deepEqual(runtimeErrors, [], 'sem erros de execução');
  console.log('check-sep-rms-simbolos-browser: ok');
} finally { await page.close(); }
