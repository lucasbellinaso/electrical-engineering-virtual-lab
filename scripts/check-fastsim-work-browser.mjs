// Real-browser check of the data of the work (docs/FAST-SIM.md, "Dados do trabalho"): Cite in three parts in a protected example, the window that
// writes authors, version, license and publication in the model, its refusals, the text it leaves, and phone size.
// Usage: CHROME=/usr/bin/google-chrome EEVL_CHROME_NO_SANDBOX=1 node scripts/check-fastsim-work-browser.mjs [--shots=<dir>]
import assert from 'node:assert/strict';
import {launchPage} from './lib/browser-page.mjs';

const page = await launchPage({shots: process.argv.find((a) => a.startsWith('--shots='))?.slice(8)});
const {ev, wait, size, shot, cdp, runtimeErrors} = page, T = 'window.__fastSimTest', J = JSON.stringify;
const cite = async () => {
  await ev("document.querySelector('.eevl-cite-btn').click()"); await wait(() => ev("!!document.querySelector('dialog.eevl-cite')"), 'cite');
  return ev("(()=>{const d=document.querySelector('dialog.eevl-cite');return {parts:[...d.querySelectorAll('[data-part]')].map(p=>[p.dataset.part,p.textContent]),text:d.textContent,wide:d.scrollWidth>d.clientWidth+1}})()");
};
const closeCite = () => ev("document.querySelector('dialog.eevl-cite [data-close]').click()");
const fill = (values) => ev(`(()=>{const v=${J(values)};for(const k in v)document.getElementById('work-'+k).value=v[k];document.querySelector('.fs-work-win [data-act=save]').click()})()`);
const count = (text, part) => text.split(part).length - 1;
try {
  await size(1366, 850);
  await cdp('Page.addScriptToEvaluateOnNewDocument', {source: "try{localStorage.setItem('eevl-language','pt-BR')}catch{}"});
  await page.navigate('/experiments/fast-sim/index.html?test=1');
  await wait(() => ev("document.documentElement.dataset.ready==='1'"), 'fastsim ready'); await wait(() => ev("!!document.querySelector('.eevl-cite-btn')"), 'cite button');
  let c = await cite(); assert.deepEqual(c.parts, [], 'nothing said by the model: the dialog of always'); await closeCite();

  await ev(`${T}.openExample('pv-boost-mrac')`);
  c = await cite(); await shot('cite-paper.png');
  assert.deepEqual(c.parts.map(([p]) => p), ['paper', 'model', 'simulator']);
  assert.match(c.parts[0][1], /vol\. 7, pp\. 547-562, 2026/); assert.match(c.parts[1][1], /LIMA, Andrei C\..*\/examples\/pv-boost-mrac\//s); assert.match(c.parts[2][1], /EEVL/);
  assert.ok(!c.text.includes('Componentes deste circuito'), 'the paper is not repeated among the components'); assert.equal(c.wide, false);
  await closeCite();
  assert.match(await ev("document.querySelector('#lock-bar').textContent"), /Andrei C\. Lima et al\./); assert.equal(await ev("document.querySelector('#menu-work').hidden"), true);
  console.log('PASS  Cite shows the paper, the model and EEVL, each once');

  await ev(`${T}.openExample('rl-pi')`); await ev("document.querySelector('#lock-copy').click()"); await wait(() => ev("document.querySelector('#lock-bar').hidden"), 'copy');
  const open = async () => { await ev("document.querySelector('#menu-work').click()"); await wait(() => ev("!!document.querySelector('.fs-work-win[open]')"), 'window'); };
  await open(); await fill({authors: 'Ana Souza; UFSM; 0000-0002-1825-0098'});
  assert.match(await ev("document.querySelector('.fs-work-win [role=status]').textContent"), /ORCID inválido/); assert.equal(await ev('document.activeElement.id'), 'work-authors');
  await fill({title: 'Meu <b>modelo</b>', authors: "Ana Souza; UFSM; 0000-0002-1825-0097\nJoão D'Ávila", version: '1.2.0', license: 'CC-BY-4.0', paperTitle: 'Um título', year: '2027', venue: 'Revista', doi: 'https://doi.org/10.1234/abc'});
  await wait(() => ev("!document.querySelector('.fs-work-win')"), 'closed');
  c = await cite(); await shot('cite-own.png'); assert.deepEqual(c.parts.map(([p]) => p), ['paper', 'model', 'simulator']);
  assert.match(c.parts[1][1], /SOUZA, Ana; D'ÁVILA, João\. Meu <b>modelo<\/b>\. Versão 1\.2\.0\./); assert.match(c.parts[1][1], /CC-BY-4\.0/); assert.equal(count(c.parts[0][1], 'https://doi.org/10.1234/abc') >= 1, true);
  await closeCite();
  const text = await ev(`${T}.modelEvlmText()`);
  assert.match(text, /person\('Ana Souza', institution='UFSM', orcid='0000-0002-1825-0097'\), 'João D''Ávila'/); assert.match(text, /pt_BR='Meu <b>modelo<\/b>'/); assert.match(text, /license = 'CC-BY-4\.0'/); assert.match(text, /doi='10\.1234\/abc'/);
  await size(390, 760); await open(); await shot('work-phone.png');
  const box = await ev("(()=>{const d=document.querySelector('.fs-work-win'),r=d.getBoundingClientRect(),f=d.querySelector('form');return {l:r.left,r:r.right,b:r.bottom,wide:f.scrollWidth>f.clientWidth+1,name:document.getElementById('work-authors').value,h:document.getElementById('work-authors').clientHeight}})()");
  assert.ok(box.l >= 0 && box.r <= 390 && box.b <= 760 && !box.wide && box.h >= 40, J(box)); assert.match(box.name, /^Ana Souza; UFSM; 0000-0002-1825-0097\nJoão/);
  await fill({title: '', authors: '', version: '', license: '', paperTitle: '', year: '', venue: '', doi: ''}); await wait(() => ev("!document.querySelector('.fs-work-win')"), 'closed');
  assert.ok(!/authors =|license =|publication =/.test(await ev(`${T}.modelEvlmText()`)), 'an empty field is not written');
  assert.deepEqual(runtimeErrors, []);
  console.log('PASS  the window writes the lines, refuses a wrong ORCID, fits a phone, and empties them');
} catch (e) { console.error('FAIL ', e); process.exitCode = 1; } finally { await page.close(); }
