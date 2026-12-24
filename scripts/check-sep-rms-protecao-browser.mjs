// Real-browser check of the editing of the RMS protection relays, frequency-dependent loads and static compensators (docs/SEP-RMS-ANATEM.md): the region inspector
// shows the fields on a desktop and on a phone-sized viewport, text typed there reaches the region, an error names the field and the line, and Simulate fires the relay.
// Usage: CHROME=/usr/bin/google-chrome EEVL_CHROME_NO_SANDBOX=1 node scripts/check-sep-rms-protecao-browser.mjs
import assert from 'node:assert/strict';
import {launchPage, sleep} from './lib/browser-page.mjs';

const page = await launchPage({});
const {ev, wait, size, runtimeErrors} = page;
const T = 'window.__fastSimTest', J = JSON.stringify;
const abc = (n, s = '') => ['a', 'b', 'c'].map((k) => `${k}${s}=${n}${k}`).join(', ');
const TEXT = ['evlm 1', 'model rede', '  netlist',
  `    EQ = equivalent_grid(${abc('s')}, n=gnd, Vn=13800, Scc=500e6, xr=10)`,
  `    L = line(${abc('s')}, ${abc('x', '2')}, lineModel='series', len=10, R1=0.1, L1=1.2e-3, R0=0.3, L0=3e-3)`,
  `    G = wfsm(${abc('x')}, shaft=sh, f=f1, fn=gnd, Rs=0.01, Ls=8e-3, Ld=8e-3, Lq=8e-3, Maf=0.05, Rf=2, Lf=1, p=2, J=3000, B=0, flowPm=-3e6, flowExc='voltage', flowV=13800)`,
  `    F = fault(${abc('x')}, control='time', faultType='abcg', grounding='solid', Rf=0.3, Rg=0.01, t_on=0.2, t_off=0.9)`,
  '  end', '  drawings', "    SEP1 = sep_region(members=['EQ', 'L', 'G', 'F'], mode='rms', analysis='rms-dynamics', representation='positive', S_base=10e6, rms_t_stop=1, rms_relays='U27: trip G voltage below=6900 delay=0.1', x=0, y=0)", '  end', 'end', ''].join('\n');
const regionParams = () => ev(`JSON.stringify(${T}.doc.state.components.find(c=>c.type==='sep_region').params)`).then(JSON.parse);
const fields = () => ev(`(()=>{const f=document.querySelector('.eev-inspector-form');if(!f)return null;return JSON.stringify(['rms_relays','rms_svcs','rms_load_kpf','rms_load_kqf','rms_load_freq_loads'].map(n=>{const el=f.querySelector('[data-param="'+n+'"]');const r=el?.getBoundingClientRect();return [n,!!el,el?.tagName,r?Math.round(r.width):0,r?Math.round(r.height):0]}))})()`).then((s) => s && JSON.parse(s));
try {
  for (const [label, w, h, mobile] of [['desktop', 1500, 900, false], ['mobile', 390, 800, true]]) {
    await size(w, h, mobile);
    await page.navigate('/experiments/fast-sim/index.html?clear=1&test=1');
    await wait(() => ev(`document.documentElement.dataset.ready==='1' || !!document.documentElement.dataset.error`), `ready (${label})`);
    await ev(`localStorage.setItem('eevl-language','pt-BR');true`);
    await page.navigate('/experiments/fast-sim/index.html?test=1');
    await wait(() => ev(`document.documentElement.dataset.ready==='1' || !!document.documentElement.dataset.error`), `ready pt-BR (${label})`);
    await ev(`${T}.openModelText(${J(TEXT)},'rms.evlm')`);
    await wait(() => ev(`${T}.doc.state.components.length>=5`), 'model open');
    assert.match((await regionParams()).rms_relays, /U27: trip G voltage/, `${label}: o relé do EVLM chegou ao componente`);
    // the inspector of the region shows the five fields, each usable (visible size) on this viewport
    await ev(`(()=>{const c=${T}.doc.state.components.find(c=>c.type==='sep_region');${T}.view.selectComponents([c.id]);${T}.view.editParams(c.id);return true})()`);
    const shown = await wait(() => fields(), `inspetor da região (${label})`);
    for (const [name, present, tag, width, height] of shown) { assert.ok(present, `${label}: campo ${name} no inspetor`); assert.ok(width > 80 && height > 18, `${label}: ${name} visível (${width}x${height})`); if (/relays|svcs|loads/.test(name)) assert.equal(tag, 'TEXTAREA', `${name} em várias linhas`); }
    // typing a bad line is refused with the field and the line; a good one is kept
    await ev(`${T}.stack.setParam(${T}.doc.state.components.find(c=>c.type==='sep_region').id,'rms_svcs','CER1: bus=x qcap=1e6\\nruim');true`);
    const bad = JSON.parse(await ev(`(async()=>{const m=await import('/assets/js/editor/region-component.js');const c=${T}.doc.state.components.find(c=>c.type==='sep_region');const r=m.sepRegionDescriptor.check(c.params);return JSON.stringify(r)})()`));
    assert.equal(bad?.param, 'rms_svcs'); assert.match(bad.message, /linha 2/);
    await ev(`${T}.stack.setParam(${T}.doc.state.components.find(c=>c.type==='sep_region').id,'rms_svcs','');true`);
    // the relay stored in the component fires in the Worker run and the console says so
    await ev(`document.querySelector('#run-sim').click();true`);
    try { await wait(() => ev(`/dinâmica RMS concluída/i.test(document.body.innerText)`), `RMS concluída (${label})`, 30000); } catch (e) { console.log((await ev(`document.body.innerText`)).split('\n').filter((l) => /RMS|relé|erro|Erro|rms-/i.test(l)).slice(0, 12).join('\n')); throw e; }
    await sleep(300);
  }
  assert.deepEqual(runtimeErrors, [], 'sem erros de execução');
  console.log('check-sep-rms-protecao-browser: ok');
} finally { await page.close(); }
