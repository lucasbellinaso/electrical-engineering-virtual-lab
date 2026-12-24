// Real-browser check of the analysis of who reads a model (docs/FAST-SIM.md, "Minha análise"): shown in a protected model, over the author's result, with its own
// figures and variables, errors apart, the original untouched, kept by project tab and in a copy; and an output script that fails keeps the signals.
// Usage: CHROME=/usr/bin/google-chrome EEVL_CHROME_NO_SANDBOX=1 node scripts/check-fastsim-reader-browser.mjs [--shots=<dir>]
import assert from 'node:assert/strict';
import {launchPage, sleep} from './lib/browser-page.mjs';

const page = await launchPage({shots: process.argv.find((a) => a.startsWith('--shots='))?.slice(8)});
const {ev, wait, size, shot, runtimeErrors} = page, T = 'window.__fastSimTest', J = JSON.stringify;
const TEXT = "evlm 1\nmodel pesquisa\n  parameters\n    G = param(10, open=true)\n  end\n  netlist\n    S = ground(p=gnd)\n    V = vdc(p=x, n=gnd, V=G)\n    R = resistor(p=x, n=gnd, R=2)\n  end\n  probes\n    vx = probe(net=V.p)\n  end\n  simulation = transient(tStop=1e-3, dt=1e-5)\n  ```evls post\n  m = mean(vx);\n  figure(1); plot(t, vx); title('do autor');\n  ```\nend\n";
const status = () => ev("document.querySelector('#run-status').textContent"), tab = (id) => ev(`document.querySelector('#${id}').click()`);
const editor = () => ev(`${T}.getScript()`);
const type = (text) => ev(`(()=>{${T}.setScript(${J(text)});return true})()`);
const run = async () => { await ev("(document.querySelector('#run-status').textContent='',true)"); await ev(`${T}.runSimulation()`); await wait(async () => /concluída|parou/.test(await status()), 'run'); await idle(); };
const idle = async () => { await sleep(60); await wait(() => ev(`!${T}.reader.busy`), 'the analysis'); };
const figs = () => ev("[...document.querySelectorAll('.s-fig-tab')].map(b=>b.textContent)"), rows = () => ev("[...document.querySelectorAll('tr[data-group=reader]')].map(r=>[r.dataset.name,r.children[2].textContent])");
try {
  await size(1366, 850); await page.cdp('Page.addScriptToEvaluateOnNewDocument', {source: "try{localStorage.setItem('eevl-language','pt-BR')}catch{}"});
  await page.navigate('/experiments/fast-sim/index.html?test=1'); await wait(() => ev("document.documentElement.dataset.ready==='1'"), 'ready');
  assert.equal(await ev("document.querySelector('#stab-reader').hidden"), true, 'a free model has its own output script');
  await ev(`${T}.openModelText(${J(TEXT)},'pesquisa.evlm',null,null,{kind:'link',origin:'https://example.org/pesquisa.evlm'})`); await tab('tab-scripts'); await tab('stab-reader'); await sleep(100);
  assert.equal(await ev("document.querySelector('#stab-reader').hidden"), false); assert.equal(await ev("document.querySelector('#script-run').disabled"), true, 'nothing to read before a run');
  assert.equal(await ev("(()=>{const b=document.querySelector('#stab-reader').getBoundingClientRect(),p=document.querySelector('#pane-scripts').getBoundingClientRect();return b.right<=p.right+1&&b.width>60})()"), true, 'the tab is not cut');
  await type("dobro = 2*m; m = 0; figure(1); plot(t, vx/2); title('minha');"); await run(); await shot('analise');
  assert.deepEqual(await figs(), ['Figura 1', 'Figura A1']); assert.deepEqual(await rows(), [['dobro', '20'], ['m (alterada por você)', '0']]);
  assert.equal(await ev("[...document.querySelectorAll('tr[data-name=m]')].map(r=>r.children[2].textContent).join()"), '10', "the author's value stays");
  assert.ok(!(await ev(`${T}.modelEvlmText()`)).includes('dobro'), 'nothing of it goes to the model');
  console.log('PASS  the analysis has its own figures and variables; the original does not change');

  await type('x = nada(1);'); await ev("document.querySelector('#script-run').click()"); await idle(); assert.match(await ev("document.querySelector('#script-run-status').textContent"), /Minha análise parou.*nada/); assert.deepEqual(await figs(), ['Figura 1']);
  await tab('stab-post'); assert.match(await editor(), /do autor/); await tab('stab-reader'); assert.match(await editor(), /nada/); await type('triplo = 3*m;');
  await ev(`${T}.openModelText('evlm 1\\nmodel outro\\nend\\n','outro.evlm')`); await sleep(100); assert.equal(await ev("document.querySelector('#stab-reader').hidden"), true); assert.equal(await ev(`${T}.reader.code`), '');
  await ev("[...document.querySelectorAll('#doc-tabs [role=tab]')].find(t=>/pesquisa/.test(t.textContent)).click()"); await sleep(200); await idle(); assert.equal(await ev(`${T}.reader.code`), 'triplo = 3*m;'); assert.deepEqual(await rows(), [['triplo', '30']]);
  assert.match(await ev(`${T}.buildModel().scripts.post`), /do autor/);
  await ev("document.querySelector('#lock-copy').click()"); await sleep(300); await idle(); assert.equal(await ev(`${T}.reader.code`), 'triplo = 3*m;', 'goes with the copy'); assert.equal(await ev("document.querySelector('#stab-reader').hidden"), false);
  console.log('PASS  errors apart, one for each project, and it goes with a copy');

  await ev(`${T}.openModelText(${J(TEXT.replace("m = mean(vx);", 'm = mean(vx); z = quebrou(1);'))},'falha.evlm')`); await run(); await shot('script-final-parou');
  assert.match(await status(), /simulação terminou, mas o script final parou.*quebrou/); assert.equal(await ev('window.__fastSimLastResult.signals.vx.at(-1)'), 10); assert.equal(await ev("!!document.querySelector('tr[data-name=vx]')"), true);
  // a figure of the author with a large number is still the author's
  await ev(`${T}.openModelText(${J(TEXT.replace('figure(1);', 'figure(1001);'))},'figura.evlm',null,null,{kind:'link',origin:'https://example.org/figura.evlm'})`); await tab('tab-scripts'); await tab('stab-reader'); await type("figure(1); plot(t, vx); close all; figure(1); plot(t, 2*vx);"); await run(); assert.deepEqual(await figs(), ['Figura 1001', 'Figura A1']);
  await type('x = 1;'); await run(); assert.deepEqual(await figs(), ['Figura 1001']);
  // a draw that is not the same each time: the analysis reads the one of the result on screen
  await ev(`${T}.openModelText(${J(TEXT.replace('m = mean(vx);', "rng('shuffle'); m = mean(vx) + rand();"))},'sorteio.evlm',null,null,{kind:'link',origin:'https://example.org/sorteio.evlm'})`); await tab('tab-scripts'); await tab('stab-reader'); await type('copia = m;'); await run(); const drawn = await ev("[...document.querySelectorAll('tr[data-name=m]')][0].children[2].textContent"); assert.deepEqual(await rows(), [['copia', drawn]]); await ev("document.querySelector('#script-run').click()"); await idle(); assert.deepEqual(await rows(), [['copia', drawn]]);
  assert.deepEqual(runtimeErrors, []); console.log('PASS  an output script that fails keeps the signals');
} catch (e) { console.error('FAIL ', e); process.exitCode = 1; } finally { await page.close(); }
