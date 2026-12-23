// Real-browser check of the RMS dynamics of a SEP region (docs/SEP-RMS-CANVAS.md): a region in RMS mode with a grid, a line, a synchronous machine and a
// timed fault; Simulate runs the RMS in the Worker (Tustin by default, ode45 on request) and shows the figures per quantity.
// Usage: CHROME=/usr/bin/google-chrome EEVL_CHROME_NO_SANDBOX=1 node scripts/check-sep-rms-browser.mjs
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
  `    F = fault(${abc('x')}, control='time', faultType='abc', grounding='solid', Rf=2, Rg=0.01, t_on=0.2, t_off=0.26)`,
  ...(process.env.RMS_AVR === '0' ? [] : [
    '    VM = voltmeter(p=xa, n=gnd, v=vt)', '    VR = constant(y=vref, value=7967.4)', '    E = sum(u1=vref, u2=vt, y=err, signs=\'+-\')', '    KA = gain(u=err, y=ka, K=0.05)',
    '    F0 = constant(y=vf0, value=1)', '    S = sum(u1=vf0, u2=ka, y=vf, signs=\'++\')', '    VC = vcontrolled(p=f1, n=gnd, u=vf, gain=1)']),
  '  end', '  drawings', "    SEP1 = sep_region(members=['EQ', 'L', 'G', 'F'], mode='rms', analysis='rms-dynamics', representation='positive', S_base=10e6, rms_t_stop=1, x=0, y=0)", '  end', 'end', ''].join('\n');
const click = (sel) => ev(`(()=>{const n=document.querySelector(${J(sel)});if(!n)throw Error('no '+${J(sel)});n.click();return true})()`);
try {
  await size(1500, 900);
  await page.navigate('/experiments/fast-sim/index.html?clear=1&test=1');
  await wait(() => ev(`document.documentElement.dataset.ready==='1' || !!document.documentElement.dataset.error`), 'ready');
  await ev(`localStorage.setItem('eevl-language','pt-BR');true`);
  await page.navigate('/experiments/fast-sim/index.html?test=1');
  await wait(() => ev(`document.documentElement.dataset.ready==='1' || !!document.documentElement.dataset.error`), 'ready (pt-BR)');
  await ev(`${T}.openModelText(${J(TEXT)},'rms.evlm')`);
  await wait(() => ev(`${T}.doc.state.components.length>=5`), 'model open');
  const region = await ev(`JSON.stringify(${T}.doc.state.components.find(c=>c.type==='sep_region')?.params)`);
  assert.match(region, /"analysis":"rms-dynamics"/); assert.match(region, /"rms_method":"trapezoidal"/);
  // AVR drawn outside the region: the first start says which field voltage the power flow demands; the constant is set to it
  const first = JSON.parse(await ev(`(async()=>{const R=await import('/assets/js/fastsim/runner.js');const S=await import('/assets/js/fastsim/sep-rms.js');const rg=await import('/assets/js/editor/region-component.js');
    const comps=await R.resolveComponents(${T}.buildModel(),{},{});const res=S.solveRegionRms(comps,rg.regionsOfState(${T}.doc.state).regions[0],{});return JSON.stringify(res.diagnostics)})()`));
  const need = first.find((d) => d.code === 'rms-control-init-command');
  assert.ok(need, 'a partida diz a tensão de campo que o fluxo exige: ' + JSON.stringify(first));
  await ev(`(()=>{const c=${T}.doc.state.components.find(c=>c.id==='F0');${T}.stack.setParam(c.id,'value',${J(String(need.expected))});const v=${T}.doc.state.components.find(c=>c.id==='VR');${T}.stack.setParam(v.id,'value','7967.434');return true})()`);
  for (const method of ['trapezoidal', 'ode45']) {
    await ev(`(()=>{const c=${T}.doc.state.components.find(c=>c.type==='sep_region');${T}.stack.setParam(c.id,'rms_method',${J(method)});return true})()`);
    await click('#run-sim');
    try { await wait(() => ev(`/dinâmica RMS concluída/i.test(document.body.innerText)`), `RMS (${method}) concluída`); }
    catch (e) { console.log(await ev(`[...document.querySelectorAll('#panel-console li, #panel-console .ce-console-line, #panel-console pre, #panel-console p')].map(n=>n.textContent).join('\\n')`)); console.log('status:', await ev(`document.querySelector('#run-sim').disabled+' '+(document.querySelector('[role=status]')?.textContent??'')`)); throw e; }
    const titles = JSON.parse(await ev(`(()=>{const f=${T}.figures.exportState().figures;return JSON.stringify((Array.isArray(f)?f:Object.values(f)).map(x=>x?.title??x?.spec?.title??x?.spec?.axes?.[0]?.title))})()`));
    assert.equal(titles.length, 4, `${method}: quatro figuras (${titles})`);
    assert.match(titles.join('|'), /Ângulo do rotor.*Frequência do rotor.*Potência elétrica.*Tensão/, `${method}: uma figura por grandeza`);
    if (process.env.RMS_SHOT && method === 'trapezoidal') { await sleep(2500); const shot = await page.cdp('Page.captureScreenshot', {format: 'png'}); (await import('node:fs')).writeFileSync(process.env.RMS_SHOT, Buffer.from(shot.data, 'base64')); }
    await sleep(300);
  }
  assert.deepEqual(runtimeErrors, [], 'sem erros de execução');
  console.log('check-sep-rms-browser: ok');
} finally { await page.close(); }
