// Real-browser check of a script opened from a link (docs/SCRIPT-STUDIO.md, "Script protegido e análise própria"): it cannot be edited, runs alone, and the analysis of who
// reads it starts from its Workspace, with its own figures, whose variables are marked; the Workspace comes back, a copy is free, and a reload keeps the protection.
// Usage: CHROME=/usr/bin/google-chrome EEVL_CHROME_NO_SANDBOX=1 node scripts/check-script-research-browser.mjs [--shots=<dir>]
import assert from 'node:assert/strict';
import {launchPage, sleep} from './lib/browser-page.mjs';

const page = await launchPage({shots: process.argv.find((a) => a.startsWith('--shots='))?.slice(8)});
const {ev, wait, size, shot, cdp, runtimeErrors} = page, J = JSON.stringify;
const RAW = `https://raw.githubusercontent.com/ana/pesquisa/${'a'.repeat(40)}/figura.m`, TEXT = "x = 1:4;\nm = mean(x);\nr = rand();\nfigure(1); plot(x); title('do autor');\n";
const RICH = RAW.replace('figura', 'rico'), RICH_TEXT = "s = struct('a', struct('b', 2));\nc = {1, 3};\nt = 'x';\nfigure(1001); plot(1:2);\n";
const WITH = RAW.replace('figura', 'exemplos/com'), BESIDE = {[WITH]: "% @file dobro.m\nd = readmatrix('dados/a.csv');\ne = dobro(d(1));\n", [WITH.replace('com.m', 'dobro.m')]: 'function y = dobro(x)\ny = 2*x;\nend\n', [WITH.replace('com.m', 'dados/a.csv')]: '21,4\n'};
const stub = `(()=>{const B=${J(BESIDE)};const real=window.fetch;window.__asked=[];window.fetch=async(u,o)=>B[u]?(window.__asked.push(String(u)),new Response(B[u])):String(u).startsWith('https://raw.')?new Response(String(u)===${J(RICH)}?${J(RICH_TEXT)}:${J(TEXT)}):real(u,o)})()`;
const open = async (query = '') => { await page.navigate(`/experiments/scripts/index.html${query}`); await wait(() => ev("document.body?.dataset.ready==='1'"), 'ready'); };
const editor = "([...document.querySelectorAll('*')].find(e=>e.shadowRoot?.querySelector('.cm-content')).shadowRoot)", text = () => ev(`[...${editor}.querySelectorAll('.cm-line')].map(l=>l.textContent).join('\\n')`);
const type = async (t) => { await ev(`(${editor}.querySelector('.cm-content').focus(),true)`); await cdp('Input.insertText', {text: t}); await sleep(120); };
const act = (name) => ev(`document.querySelector('#research-bar [data-act=${name}]').click()`), bar = () => ev("document.querySelector('#research-bar').hidden?'':document.querySelector('#research-bar span').textContent");
const status = () => ev("document.querySelector('#st-state').textContent"), idle = async (name) => { await sleep(150); await wait(async () => !(await ev("document.querySelector('#run').disabled")), name, 20000); await sleep(250); };
const run = async (name) => { await ev("document.querySelector('#run').click()"); await idle(name); }, command = async (c) => { await ev(`(()=>{const i=document.querySelector('#cmd');i.value=${J(c)};i.dispatchEvent(new Event('input',{bubbles:true}));document.querySelector('#cmd-run').click()})()`); await idle(c); };
const vars = () => ev("Object.fromEntries([...document.querySelectorAll('#ws-body tr[data-name]')].map(r=>[r.dataset.name,[r.querySelector('.s-ws-val').textContent,r.dataset.owner??'']]))"), figs = () => ev("[...document.querySelectorAll('.s-fig-tab')].map(b=>b.textContent.trim())");
try {
  await size(1366, 850); await cdp('Page.addScriptToEvaluateOnNewDocument', {source: `try{localStorage.setItem('eevl-language','pt-BR')}catch{};${stub}`});
  await open(`?script=${encodeURIComponent(RAW)}`); await wait(async () => /protegido/.test(await bar()), 'protected');
  await type('y = 2;'); assert.equal(await text(), TEXT, 'typing changes nothing'); await ev("document.querySelector('#fmt-indent')?.click()"); assert.equal(await text(), TEXT);
  await run('original'); await wait(async () => (await vars()).m?.[1] === 'author', "the author's Workspace"); await shot('original'); let v = await vars(); assert.deepEqual([v.m, Object.keys(v).sort()], [['2.5000', 'author'], ['m', 'r', 'x']]); const seed = v.r[0]; assert.deepEqual(await figs(), ['Figura 1']);
  console.log('PASS  protected: it runs and cannot be edited');

  await act('analysis'); await wait(async () => /começa do Workspace que o original deixou/.test(await bar()), 'analysis');
  await ev(`(${editor}.querySelector('.cm-content').focus(),true)`); await cdp('Input.dispatchKeyEvent', {type: 'keyDown', key: 'End', code: 'End', windowsVirtualKeyCode: 35, modifiers: 2}); await type("\nx(2) = 99; dobro = 2*m; figure(1); plot(x); title('minha'); s = rand();"); await run('analysis'); await wait(async () => (await vars()).dobro?.[1] === 'reader', 'reader variables'); await shot('analise');
  v = await vars(); assert.deepEqual([v.x[1], v.dobro, v.m, v.r[1]], ['changed', ['5', 'reader'], ['2.5000', 'author'], 'author']); assert.deepEqual(await figs(), ['Figura 1', 'Figura A1']);
  await run('analysis again'); await wait(async () => (await vars()).dobro?.[1] === 'reader', 'again'); v = await vars(); assert.deepEqual([v.dobro, v.x[1]], [['5', 'reader'], 'changed'], 'it always starts from what the original left');
  await command('m = 0;'); assert.deepEqual((await vars()).m, ['0', 'changed']); await command('close all'); assert.deepEqual(await figs(), ['Figura 1'], "the author's figure stays");
  await act('restore'); await wait(async () => (await vars()).m?.[1] === 'author', 'restored'); v = await vars(); assert.deepEqual(Object.keys(v).sort(), ['m', 'r', 'x']); assert.equal(v.m[0], '2.5000');
  console.log('PASS  the analysis has its own variables and figures, and the Workspace comes back');

  await act('both'); await idle('both'); await wait(async () => (await vars()).dobro?.[1] === 'reader', 'both ran'); v = await vars(); assert.equal(v.r[0], seed, 'the original runs alone: the same random numbers');
  await act('original'); await act('copy'); await wait(async () => (await bar()) === '', 'copy'); assert.match(await text(), /^% cópia de https:\/\/raw\.githubusercontent\.com\/ana\/pesquisa/); await type('z = 1;'); assert.match(await text(), /z = 1;/);
  await run('copy'); v = await vars(); assert.ok(Object.values(v).every(([, o]) => o === ''), 'another script: no marks');
  await sleep(1500); await open(); await ev("[...document.querySelectorAll('.s-ftab')].find(b=>b.textContent.startsWith('figura')&&!/\\(|2/.test(b.textContent)).click()"); await wait(async () => /protegido/.test(await bar()), 'after a reload'); await type('w = 1;'); assert.equal(await text(), TEXT);
  await size(390, 760); await sleep(400); await shot('celular'); assert.ok(await ev("(()=>{const r=document.querySelector('#research-bar').getBoundingClientRect();return r.left>=0&&r.right<=innerWidth+1})()"));
  // structures and cells, a figure of the author with a large number, and another tab opened while the original runs
  await open(`?script=${encodeURIComponent(RICH)}`); await wait(async () => /protegido/.test(await bar()), 'rich');
  await ev("(document.querySelector('#run').click(),[...document.querySelectorAll('.s-ftab')].find(b=>b.textContent.includes('exemplo')).click(),true)"); await idle('ran in the back'); assert.equal(await bar(), ''); await ev("[...document.querySelectorAll('.s-ftab')].find(b=>b.textContent.includes('rico')).click()");
  await wait(async () => (await vars()).s?.[1] === 'author' && (await vars()).c?.[1] === 'author', 'the Workspace of the original'); assert.deepEqual(await figs(), ['Figura 1001']);
  await command('s.a.b = 9; c{2} = 7;'); v = await vars(); assert.deepEqual([v.s[1], v.c[1], v.t[1]], ['changed', 'changed', 'author']); await command('figure(1001); plot(1:3);'); assert.deepEqual(await figs(), ['Figura 1001', 'Figura A1001']); await command('close all'); assert.deepEqual(await figs(), ['Figura 1001']);
  await act('restore'); await wait(async () => (await vars()).s?.[1] === 'author', 'structures back'); await command('q = s.a.b + c{2};'); assert.equal((await vars()).q[0], '5');
  // files beside the script: data and a function of another file, from the same commit
  await size(1366, 850); await open(`?script=${encodeURIComponent(WITH)}`); await wait(async () => /protegido/.test(await bar()), 'with files'); await run('with files'); await wait(async () => (await vars()).e?.[0] === '42', 'the function and the data'); assert.deepEqual((await ev('window.__asked')).sort(), Object.keys(BESIDE).sort());
  await act('analysis'); await type("\nk = readmatrix('dados/a.csv');"); await run('analysis with files'); await wait(async () => (await vars()).k?.[1] === 'reader', 'the analysis reads them too');
  assert.deepEqual(runtimeErrors, []); console.log('PASS  both in order, a free copy, the protection after a reload, and the files beside the script');
} catch (e) { console.error('FAIL ', e); await shot('falha').catch(() => {}); process.exitCode = 1; } finally { await page.close(); }
