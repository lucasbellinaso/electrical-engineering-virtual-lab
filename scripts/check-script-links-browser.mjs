// Real-browser check of scripts opened from a link in EEVL Scripts (docs/SCRIPT-STUDIO.md, "Scripts por link e dados do trabalho"): ?script=<link>, a content
// that does not match, the dialog, sharing, the data of the work written as an edit, Cite, and phone size. The answers of raw.githubusercontent.com are given here.
// Usage: CHROME=/usr/bin/google-chrome EEVL_CHROME_NO_SANDBOX=1 node scripts/check-script-links-browser.mjs [--shots=<dir>]
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {launchPage, sleep} from './lib/browser-page.mjs';

const page = await launchPage({shots: process.argv.find((a) => a.startsWith('--shots='))?.slice(8)});
const {ev, wait, size, shot, cdp, runtimeErrors} = page, J = JSON.stringify;
const RAW = `https://raw.githubusercontent.com/ana/pesquisa/${'a'.repeat(40)}/figura.m`, TEXT = '% @title Resposta ao degrau\n% @author Ana Souza; institution=UFSM\n% @publication title=Um artigo; year=2027; doi=10.1234/abc\nx = 1:3;\ndisp(sum(x));\n';
const sha = createHash('sha256').update(TEXT).digest('hex'), MODEL = RAW.replace('figura.m', 'x.evlm');
const stub = `(()=>{const F=window.__files=${J({[RAW]: TEXT, [MODEL]: 'evlm 1'})},real=window.fetch;window.__asked=[];window.fetch=async(u,o)=>{if(!/^https:\\/\\/(raw|gist)\\./.test(String(u)))return real(u,o);window.__asked.push([String(u),o.credentials,o.referrerPolicy]);const t=F[u];return new Response(t??'',{status:t===undefined?404:200})}})()`;
const open = async (query) => { await page.navigate(`/experiments/scripts/index.html${query}`); await wait(() => ev("document.body?.dataset.ready==='1'||!!document.documentElement.dataset.error"), 'ready'); assert.equal(await ev("document.documentElement.dataset.error||''"), ''); };
const tabs = () => ev("[...document.querySelectorAll('[role=tab][data-tab-id],.s-file-tab')].map(t=>t.textContent.trim())"), message = () => ev("document.querySelector('#announce').textContent");
const text = () => ev("(()=>{const h=[...document.querySelectorAll('*')].find(e=>e.shadowRoot?.querySelector('.cm-content'));return [...h.shadowRoot.querySelectorAll('.cm-line')].map(l=>l.textContent).join('\\n')})()");
const item = async (id) => { await wait(() => ev("!document.querySelector('.fs-link-win')"), 'the window before it closed');
  // the menu closes when the page scrolls, and the window that has just closed may still scroll it: opened again, as a person would
  await wait(() => ev("!!document.querySelector('[role=menuitem]')||(document.querySelector('#files-menu-btn').click(),false)"), 'menu'); const label = {link: 'Abrir de link…', share: 'Compartilhar script…', work: 'Dados do trabalho…'}[id]; await ev(`[...document.querySelectorAll('[role=menuitem]')].find(b=>b.textContent.includes(${J(label)})).click()`); await wait(() => ev("!!document.querySelector('.fs-link-win[open]')"), 'window ' + id); };
const cite = async () => { await ev("document.querySelector('.eevl-cite-btn').click()"); await wait(() => ev("!!document.querySelector('dialog.eevl-cite')"), 'cite'); const r = await ev("[...document.querySelectorAll('dialog.eevl-cite [data-part]')].map(p=>[p.dataset.part,p.textContent])"); await ev("document.querySelector('dialog.eevl-cite [data-close]').click()"); return r; };
try {
  await size(1366, 850); await cdp('Page.addScriptToEvaluateOnNewDocument', {source: `try{localStorage.setItem('eevl-language','pt-BR')}catch{};${stub}`});
  await open(`?script=${encodeURIComponent(`${RAW}#sha256=${sha}`)}`); await wait(async () => /Script aberto: figura\.m, de ana\/pesquisa, com o conteúdo conferido/.test(await message()), 'opened'); await shot('aberto');
  assert.equal(await text(), TEXT.trimEnd() + '\n'); assert.deepEqual(await ev('window.__asked'), [[RAW, 'omit', 'no-referrer']]); assert.ok(!/^6$/m.test(await ev("document.querySelector('#console')?.textContent??''")), 'nothing runs by itself');
  const before = (await tabs()).length; await open(`?script=${encodeURIComponent(`${RAW}#sha256=${sha}`)}`); await wait(async () => /Script aberto/.test(await message()), 'again'); assert.equal((await tabs()).length, before, 'a reload does not open another copy');
  // the session of the browser brings the script back, protected, and nothing of it has run: the output, the Workspace and the state are the ones of a page just opened
  await sleep(1500); await open(''); await sleep(400); assert.equal((await tabs()).length, before); assert.ok(await ev("!document.querySelector('#research-bar').hidden")); assert.deepEqual(await ev("[document.querySelector('#console').textContent.trim(),document.querySelectorAll('#ws-body tr').length,/concluído|erro/i.test(document.querySelector('#st-state').textContent)]"), ['', 0, false]);
  const parts = await cite(); assert.deepEqual(parts.map(([p]) => p), ['paper', 'script', 'simulator']); assert.match(parts[0][1], /Um artigo/); assert.match(parts[1][1], /SOUZA, Ana\. Resposta ao degrau\. Script para o EEVL Scripts.*\?script=/s);
  console.log('PASS  ?script= opens the pinned script, once, without running it, and Cite shows the work');

  await open(`?script=${encodeURIComponent(`${RAW}#sha256=${'0'.repeat(64)}`)}`); await wait(() => ev("!!document.querySelector('.fs-link-win[open]')"), 'refused'); assert.match(await ev("document.querySelector('#open-link-status').textContent"), /sha256 diferente/);
  await ev(`(()=>{document.querySelector('#open-link').value=${J(MODEL)};document.querySelector('.fs-link-win [data-act=open]').click()})()`); await wait(async () => /\.m ou \.evls/.test(await ev("document.querySelector('#open-link-status').textContent")), 'another file'); await shot('recusado');
  await ev("document.querySelector('.fs-link-win [data-act=cancel]').click()"); await item('link'); await ev(`(()=>{document.querySelector('#open-link').value=${J(RAW.replace('raw.githubusercontent.com/ana/pesquisa/', 'github.com/ana/pesquisa/blob/'))};document.querySelector('.fs-link-win [data-act=open]').click()})()`);
  await wait(async () => /Script aberto: figura/.test(await message()), 'page of GitHub');
  console.log('PASS  another content and another kind of file: the reason; the address of the page of GitHub works');

  await item('share'); assert.equal(await ev("document.querySelector('#share-link').value"), RAW); await ev("document.querySelector('.fs-link-win [data-act=check]').click()"); await wait(() => ev("!document.querySelector('.fs-share-out').hidden"), 'checked'); await shot('compartilhar');
  const notes = await ev("[...document.querySelectorAll('.fs-share-notes li')].map(l=>l.dataset.kind)"); assert.deepEqual(notes, ['ok', 'ok', 'ok']);
  assert.equal(new URL(await ev("document.querySelector('#share-out').value")).searchParams.get('script'), `${RAW}#sha256=${sha}`); await ev("document.querySelector('.fs-link-win [data-act=close]').click()");
  await ev("document.querySelector('#research-bar [data-act=copy]').click()"); await wait(async () => /^% cópia de/.test(await text()), 'a free copy'); const COPY = await text(); assert.ok(COPY.endsWith(TEXT));   // the script of the link is protected: its data are written in a copy
  await size(390, 760); await sleep(400); await item('work'); await shot('dados');
  assert.equal(await ev("document.querySelector('#work-authors').value"), 'Ana Souza; UFSM'); assert.ok(await ev("(()=>{const r=document.querySelector('.fs-link-win').getBoundingClientRect(),f=document.querySelector('.fs-link-form');return r.left>=0&&r.right<=innerWidth&&r.bottom<=innerHeight&&f.scrollWidth<=f.clientWidth+1})()"));
  await ev("(()=>{document.querySelector('#work-version').value='2.0.0';document.querySelector('.fs-link-win [data-act=save]').click()})()"); await wait(async () => /@version 2\.0\.0/.test(await text()), 'written');
  assert.equal((await text()).replace('% @version 2.0.0\n', ''), COPY); assert.match(await message(), /gravados no script/);
  await size(1366, 850); await ev("(()=>{const h=[...document.querySelectorAll('*')].find(e=>e.shadowRoot?.querySelector('.cm-content'));h.shadowRoot.querySelector('.cm-content').focus();return true})()");
  for (const type of ['keyDown', 'keyUp']) await cdp('Input.dispatchKeyEvent', {type, key: 'z', code: 'KeyZ', windowsVirtualKeyCode: 90, modifiers: 2}); await sleep(200); assert.equal(await text(), COPY, 'an edit: Ctrl+Z takes it back');
  // a Gist: the script and its function are pinned and checked, and the table the function reads is not
  const hex = (t) => createHash('sha256').update(t).digest('hex'), G = 'https://gist.githubusercontent.com/ana/12ab/raw/', GIST = `${G}${'c'.repeat(40)}/com.m`, FN = "function y = f()\ny = readmatrix('b.csv');\nend\n", CSV = '3\n';
  const put = (files) => ev(`(Object.assign(window.__files,${J(files)}),true)`), share = async () => { await ev(`(()=>{const i=document.querySelector('#share-link');i.value=${J(GIST)};i.dispatchEvent(new Event('input'));i.form.requestSubmit();return true})()`); await sleep(100); await wait(() => ev("!document.querySelector('.fs-share-out').hidden"), 'the Gist checked'); return ev("({pin:!!document.querySelector('#share-pin'),notes:[...document.querySelectorAll('.fs-share-notes li')].map(l=>l.textContent).join('|')})"); };
  const main = (more = '') => `% @file f.m sha256=${hex(FN)}\n${more}y = f();\n`; await put({[GIST]: main(), [`${G}f.m`]: FN, [`${G}b.csv`]: CSV});
  await item('link'); await ev(`(()=>{document.querySelector('#open-link').value=${J(`${GIST}#sha256=${hex(main())}`)};document.querySelector('.fs-link-win [data-act=open]').click()})()`); await wait(async () => /com\.m.*podem mudar/.test(await message()), 'said when it opens');
  const result = async (want) => { await ev("document.querySelector('#run').click()"); await wait(() => ev(`[...document.querySelectorAll('#ws-body tr[data-name=y] .s-ws-val')].some(c=>c.textContent==='${want}')`), `y = ${want}`); }; await result(3); await put({[`${G}b.csv`]: '8\n'}); await result(8);
  await item('share'); let g = await share(); assert.equal(g.pin, false); assert.match(g.notes, /A versão não é fixa/); assert.doesNotMatch(g.notes, /Versão fixa/);
  await put({[GIST]: main(`% @file b.csv sha256=${hex(CSV)}\n`), [`${G}b.csv`]: CSV}); g = await share(); assert.equal(g.pin, true, 'everything it reads is checked'); assert.match(g.notes, /Versão fixa/); await ev("document.querySelector('.fs-link-win [data-act=close]').click()");
  assert.deepEqual(runtimeErrors, []); console.log('PASS  sharing, and the data of the work written in the comments as an edit');
} catch (e) { console.error('FAIL ', e); process.exitCode = 1; } finally { await page.close(); }
