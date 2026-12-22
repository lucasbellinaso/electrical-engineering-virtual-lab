// Real-browser check of opening a model from a link (docs/FAST-SIM.md, "Abrir por link"): ?model=<link>, the dialog, a pinned content that
// does not match, a digest left out of the link, the open project kept, nothing run before Simulate, phone size and no CSP violation.
// The answers of raw.githubusercontent.com are given by this script (Fetch domain), so the page's own CSP and fetch options are what is tested.
// Usage: CHROME=/usr/bin/google-chrome EEVL_CHROME_NO_SANDBOX=1 node scripts/check-fastsim-link-browser.mjs [--shots=<dir>]
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {launchPage} from './lib/browser-page.mjs';

const shots = process.argv.find((a) => a.startsWith('--shots='))?.slice(8);
const page = await launchPage({shots});
const {ev, wait, size, shot, cdp, runtimeErrors} = page;
const T = 'window.__fastSimTest', J = JSON.stringify, RAW = `https://raw.githubusercontent.com/ana/pesquisa/${'a'.repeat(40)}/research.evlm`;
const TEXT = "evlm 1\nmodel research\nparameters\nR = param(10)\nend\nnetlist\nG = ground(p=gnd)\nV1 = vdc(p=a, n=gnd, V=10)\nR1 = resistor(p=a, n=gnd, R=R)\nend\nsimulation = transient(tStop=1e-3, dt=1e-5)\nend\n";
const sha = createHash('sha256').update(TEXT).digest('hex');
const FILES = {[RAW]: [200, TEXT], [RAW.replace('research', 'pagina')]: [200, '<!doctype html><title>x</title>']};
const stub = `(()=>{const F=${J(FILES)},real=window.fetch;window.__asked=[];window.fetch=async(u,o)=>{if(!String(u).startsWith('https://raw.'))return real(u,o);window.__asked.push([String(u),o.credentials,o.referrerPolicy]);const f=F[u];const r=new Response(f?f[1]:'404',{status:f?f[0]:404});Object.defineProperty(r,'url',{value:String(u)});return r}})()`;
const open = async (query) => {
  await page.navigate(`/experiments/fast-sim/index.html?test=1${query}`);
  await wait(() => ev("document.documentElement.dataset.ready==='1' || !!document.documentElement.dataset.error"), 'fastsim ready');
  assert.equal(await ev("document.documentElement.dataset.error||''"), '', 'app boots');
};
const ids = () => ev(`${T}.doc.state.components.map(c=>c.id).sort()`), tabs = () => ev("document.querySelectorAll('#doc-tabs [role=tab]').length");
const dialog = () => ev("(()=>{const d=document.querySelector('.fs-link-win');return d?.open?{link:d.querySelector('input').value,status:d.querySelector('[role=status]').textContent}:null})()");
const q = (link) => `&model=${encodeURIComponent(link)}`;
try {
  await size(1366, 850);
  await cdp('Page.addScriptToEvaluateOnNewDocument', {source: `try{localStorage.setItem('eevl-language','pt-BR')}catch{};${stub}`});

  await open(q(`${RAW}#sha256=${sha}`));
  assert.ok((await ids()).includes('R1'), 'the model of the link is open');
  assert.deepEqual(await ev('window.__asked'), [[RAW, 'omit', 'no-referrer']]);
  assert.match(await ev("document.querySelector('#dock-right').textContent"), /Execute a simulação/, 'nothing runs before Simulate');
  assert.match(await ev("document.querySelector('#run-status').textContent"), /ana\/pesquisa, com o conteúdo conferido/);
  assert.equal(await dialog(), null);
  await shot('aberto');
  console.log('PASS  ?model= opens the pinned model, privately, without running it');

  await open(q(`${RAW}#sha256=${'0'.repeat(64)}`));
  assert.match((await dialog()).status, /sha256 diferente/); assert.ok(!(await ids()).includes('R1'));
  await open(`&model=${RAW}#sha256=${sha}`);
  assert.match((await dialog()).status, /incompleto/); assert.deepEqual(await ev('window.__asked'), [], 'nothing is downloaded');
  await open(q('https://evil.example/a.evlm'));
  assert.match((await dialog()).status, /Só links de/);
  await open(q(RAW.replace('research', 'outro')));
  assert.match((await dialog()).status, /404/);
  await shot('erro');
  console.log('PASS  another content, a cut link, another site and a missing file: the reason, and no model');

  await open('');
  await ev(`${T}.openModelText(${J(TEXT.replace('R1 =', 'MEU ='))},'meu.evlm')`);
  const before = await tabs();
  await ev("document.querySelector('#menu-open-link').click()");
  assert.equal(await ev('document.activeElement.id'), 'open-link', 'the focus goes to the address');
  const send = (v) => ev(`(()=>{const i=document.querySelector('#open-link');i.value=${J(v)};i.form.requestSubmit();return true})()`);
  await send(RAW.replace('research', 'pagina'));
  await wait(async () => /não leva a um arquivo/.test((await dialog())?.status ?? ''), 'a page is not a model');
  await send(RAW.replace('raw.githubusercontent.com/ana/pesquisa/', 'github.com/ana/pesquisa/blob/'));
  await wait(async () => (await dialog()) === null, 'dialog closed');
  assert.ok((await ids()).includes('R1')); assert.equal(await tabs(), before + 1, 'a tab of its own');
  await ev("document.querySelectorAll('#doc-tabs [role=tab]')[0].click()");
  await wait(async () => (await ids()).includes('MEU'), 'the open project is kept');
  console.log('PASS  dialog: the page of GitHub, a tab of its own, the open project kept');

  await size(390, 780);
  await ev("document.querySelector('#menu-open-link').click()");
  const box = await ev("(()=>{const r=document.querySelector('.fs-link-win').getBoundingClientRect();return [r.left>=0,r.right<=innerWidth,r.bottom<=innerHeight]})()");
  assert.deepEqual(box, [true, true, true], 'fits the phone'); await shot('celular');
  assert.deepEqual(runtimeErrors, []);
  console.log('PASS  phone size; no console error or CSP violation');
} catch (e) { console.error('FAIL ', e); process.exitCode = 1; } finally { await page.close(); }
