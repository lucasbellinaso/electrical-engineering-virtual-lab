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
const MAIN = RAW.replace('a'.repeat(40), 'main'), WITH_FILE = MAIN.replace('research', 'arquivo');
const BROKEN = TEXT.replace('R1 = resistor(', 'R1 = resistr('), DEPENDS = TEXT.replace('R = param(10)', "R = param(10)\nL = param(component('cargas/rl.evlm'))"), at = (u, n) => u.replace('research', n);
const FILES = {[at(RAW, 'erro')]: [200, BROKEN], [at(MAIN, 'erro')]: [200, BROKEN], [at(RAW, 'arquivo')]: [200, DEPENDS], [RAW]: [200, TEXT], [MAIN]: [200, TEXT], [WITH_FILE]: [200, TEXT.replace('R = param(10)', "R = param(10)\nL = param(component('cargas/rl.evlm'))")], [RAW.replace('research', 'pagina')]: [200, '<!doctype html><title>x</title>']};
// a model in a folder that uses a file of another folder: the same from the link and from the open folder
const LOAD = "evlm 1\nmodel carga\nparameters\nR = param(5)\nend\nports\np = electrical()\nn = electrical()\nend\nnetlist\nR1 = resistor(p=p, n=n, R=R)\nend\nsimulation = transient(tStop=1, dt=1e-3)\nend\n";
const TOGETHER = "evlm 1\nmodel com\nparameters\nCarga = param(component('../cargas/carga.evlm', R=4))\nend\nnetlist\nG = ground(p=gnd)\nV1 = vdc(p=s, n=gnd, V=10)\nAM = ammeter(p=s, n=a, i=i)\nZ1 = Carga(p=a, n=gnd)\nend\nsimulation = transient(tStop=1e-3, dt=1e-5)\nend\n";
const COM = at(RAW, 'modelos/com'); Object.assign(FILES, {[COM]: [200, TOGETHER], [at(RAW, 'cargas/carga')]: [200, LOAD]});
// without network (status 0: the stub throws, as fetch does offline): a library and a text file by link that do not come, and the model that still opens
const LIB = at(RAW, 'ganhos').replace(/\.evlm$/, '.evlib'), LIMIT = at(RAW, 'limit').replace(/\.evlm$/, '.h'), OFFLINE = at(RAW, 'remoto');
const REMOTE = `evlm 1\nmodel remoto\n  lib = library('${LIB}')\n  files\n    h = remote('${LIMIT}', name='limit.h')\n  end\n  netlist\n    G = ground(p=gnd)\n    V1 = vdc(p=a, n=gnd, V=10)\n    R1 = resistor(p=a, n=gnd, R=10)\n  end\n  simulation = transient(tStop=1e-3, dt=1e-5)\nend\n`;
Object.assign(FILES, {[OFFLINE]: [200, REMOTE], [LIB]: [0, ''], [LIMIT]: [0, '']});
const stub = `(()=>{const F=window.__files=${J(FILES)},real=window.fetch;window.__asked=[];window.fetch=async(u,o)=>{if(!/^https:\\/\\/(raw|gist)\\./.test(String(u)))return real(u,o);window.__asked.push([String(u),o.credentials,o.referrerPolicy]);const f=F[u];if(f&&f[0]===0)throw new TypeError('Failed to fetch');const r=new Response(f?f[1]:'404',{status:f?f[0]:404});Object.defineProperty(r,'url',{value:String(u)});return r}})()`;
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

  // sharing: the published file is read, compared with the open model, and the link opens it again
  await open('');
  await ev(`${T}.openModelText(${J(TEXT)},'research.evlm')`);
  await ev("(()=>{window.__copied=[];Object.defineProperty(navigator,'clipboard',{configurable:true,value:{writeText:async t=>{window.__copied.push(t)}}});document.querySelector('#menu-share-link').click()})()");
  const check = async (v) => { await ev(`(()=>{const i=document.querySelector('#share-link');i.value=${J(v)};i.dispatchEvent(new Event('input'));i.form.requestSubmit();return true})()`);
    await wait(() => ev("!document.querySelector('.fs-share-out').hidden || !!document.querySelector('#share-link-status.is-error')"), 'checked');
    return ev("({notes:[...document.querySelectorAll('.fs-share-notes li')].map(l=>[l.dataset.kind,l.textContent]),out:document.querySelector('#share-out')?.value??'',pin:!!document.querySelector('#share-pin'),error:document.querySelector('#share-link-status').textContent})"); };
  const copy = async (what) => { await ev(`document.querySelector('[data-act=copy-${what}]').click()`); await wait(() => ev('window.__copied.length>0'), 'copied'); return ev('window.__copied.pop()'); };
  const written = await ev(`${T}.evlmDoc.text`);
  const fixed = await check(RAW.replace('raw.githubusercontent.com/ana/pesquisa/', 'github.com/ana/pesquisa/blob/'));
  assert.deepEqual(fixed.notes.map((n) => n[0]), ['ok', 'ok', 'ok', 'warn', 'warn'], J(fixed)); assert.match(fixed.notes[3][1], /não diz quem são os autores/); assert.match(fixed.notes[4][1], /não diz com que versão/); assert.match(fixed.notes[1][1], /mesmo modelo/); assert.match(fixed.notes[2][1], /commit aaaaaaa/);
  assert.equal(await ev(`${T}.evlmDoc.text`), written, 'checking does not write in the open document');
  await shot('compartilhar');
  const link = await copy('link');
  assert.equal(new URL(link).searchParams.get('model'), `${RAW}#sha256=${sha}`);
  assert.match(await copy('readme'), /^\[Abrir «research» no EEVL FastSim\]\(http/); assert.match(await copy('article'), new RegExp(`commit ${'a'.repeat(40)}\\)\\. SHA-256: ${sha}`));
  await ev("(()=>{const p=document.querySelector('#share-pin');p.click();return true})()");
  assert.equal(new URL(await copy('link')).searchParams.get('model'), RAW, 'without the digest');
  const moving = await check(MAIN);
  assert.equal(moving.pin, false, 'a content that may change is not pinned'); assert.equal(moving.notes[2][0], 'warn'); assert.match(moving.notes[2][1], /«main».*tecla Y/);
  assert.match((await check(WITH_FILE)).notes[0][1], /cargas\/rl\.evlm/);
  assert.match((await check(RAW.replace('research', 'pagina'))).error, /não leva a um arquivo/);
  // the text for a paper claims a simulation only when the file was checked to simulate, in the three languages and with both kinds of address
  const language = (l) => ev(`(()=>{const s=document.querySelector('#language');s.value=${J(l)};s.dispatchEvent(new Event('change'));return true})()`);
  for (const [l, simulates, opens] of [['en', /can be simulated/, /can be opened/], ['es', /se puede simular/, /se puede abrir/], ['pt-BR', /pode ser simulado/, /pode ser aberto/]]) {
    await language(l); await ev("document.querySelector('.fs-link-win [data-act=close]').click()"); await ev("document.querySelector('#menu-share-link').click()");
    for (const base of [RAW, MAIN]) {
      assert.deepEqual((await check(base)).notes[0][0], 'ok'); assert.match(await copy('article'), simulates);
      for (const name of ['erro', 'arquivo']) {
        const r = await check(at(base, name)), text = await copy('article');
        assert.equal(r.notes[0][0], 'warn', `${l} ${name}`); assert.match(text, opens); assert.doesNotMatch(text, simulates); assert.equal(text.includes('a'.repeat(40) + ')'), base === RAW, text);
      }
    }
  }
  await ev("document.querySelector('.fs-link-win [data-act=close]').click()");
  await ev(`${T}.openModelText(${J(TEXT.replace('param(10)', 'param(20)'))},'outro.evlm')`);
  await ev("document.querySelector('#menu-share-link').click()");
  const other = await check(RAW); assert.deepEqual(other.notes[1][0], 'warn', J(other)); assert.match(other.notes[1][1], /diferente do modelo aberto/);
  await page.navigate(new URL(link).pathname + new URL(link).search + '&test=1');
  await wait(async () => { try { return (await ids()).includes('R1'); } catch { return false; } }, 'the shared link opens the model');
  console.log('PASS  share: fixed and current addresses, same or different model, texts, and the link opens the model again');

  // files beside the model
  await open(q(COM)); assert.match(await ev("document.querySelector('#run-status').textContent"), /Arquivos ao lado dele juntados ao modelo: 1/);
  assert.deepEqual((await ev('window.__asked')).map((x) => x[0]), [COM, at(RAW, 'cargas/carga')], 'same repository and commit');
  const simulated = async () => { await ev("document.querySelector('#run-sim').click()"); await wait(() => ev("!!window.__fastSimLastResult?.signals?.AM"), 'simulated', 20000); return ev("[...window.__fastSimLastResult.signals.AM].at(-1)"); };
  const byLink = {text: await ev(`${T}.evlmDoc.text`), i: await simulated()}; assert.equal(byLink.i, 2.5);
  await open(''); await ev(`(async()=>{const r=await (await navigator.storage.getDirectory()).getDirectoryHandle('deps-'+Date.now(),{create:true}),w=async(d,f,t)=>{const h=await (await (await r.getDirectoryHandle(d,{create:true})).getFileHandle(f,{create:true})).createWritable();await h.write(t);await h.close()};await w('modelos','com.evlm',${J(TOGETHER)});await w('cargas','carga.evlm',${J(LOAD)});window.__root=r;await ${T}.folder.adopt(r);document.querySelector('.ce-frow[data-path=modelos] button').click();return true})()`);
  await wait(() => ev("!!document.querySelector('.ce-frow[data-path=\"modelos/com.evlm\"]')"), 'the folder'); await ev("document.querySelector('.ce-frow[data-path=\"modelos/com.evlm\"] button').click()"); await wait(async () => (await ids()).includes('Z1'), 'opened from the folder');
  assert.equal(await ev(`${T}.evlmDoc.text`), byLink.text, 'the same text from the folder'); assert.equal(await simulated(), byLink.i); assert.equal(await ev(`${T}.folder.current()`), null, 'Save does not write over the file of the folder'); assert.match(await ev("document.querySelector('#doc-tabs [role=tab][aria-selected=true]').textContent"), /com_completo/);
  await open(''); await ev("(()=>{Object.defineProperty(navigator,'clipboard',{configurable:true,value:{writeText:async()=>{}}});document.querySelector('#menu-share-link').click()})()"); assert.deepEqual((await check(COM)).notes.slice(0, 2).map((n) => n[0]), ['ok', 'ok']);
  // a Gist pins one file: the main one is the same, its sha256 is right, and what is beside it changed
  const GIST = `https://gist.githubusercontent.com/ana/12ab/raw/${'c'.repeat(40)}/com.evlm`, SIDE = 'https://gist.githubusercontent.com/ana/12ab/raw/carga.evlm', MAIN_TEXT = TOGETHER.replace('../cargas/', ''), pinned = `${GIST}#sha256=${createHash('sha256').update(MAIN_TEXT).digest('hex')}`;
  const read = []; for (const R of [5, 9]) { await page.navigate('/experiments/fast-sim/index.html?test=1'); await wait(() => ev("document.documentElement.dataset.ready==='1'"), 'ready'); await ev(`(Object.assign(window.__files,${J({[GIST]: [200, MAIN_TEXT], [SIDE]: [200, LOAD.replace('param(5)', `param(${R})`)]})}),document.querySelector('#menu-open-link').click(),true)`); await send(pinned); await wait(async () => (await ids()).includes('Z1'), 'the Gist'); assert.match(await ev("document.querySelector('#run-status').textContent"), /não foram conferidos e podem mudar/); read.push(await ev(`${T}.evlmDoc.text`)); }
  assert.notEqual(read[0], read[1]); await ev("(()=>{Object.defineProperty(navigator,'clipboard',{configurable:true,value:{writeText:async()=>{}}});document.querySelector('#menu-share-link').click()})()"); const gist = await check(GIST);
  assert.equal(gist.pin, false); assert.ok(gist.notes.some(([k, t]) => k === 'warn' && /A versão não é fixa/.test(t)), J(gist)); assert.ok(!gist.notes.some(([, t]) => /Versão fixa/.test(t)));
  // the file beside it is not there yet: not fixed either, because it may appear
  await ev(`(delete window.__files[${J(SIDE)}],true)`); const absent = await check(GIST); assert.equal(absent.pin, false); assert.ok(absent.notes.some(([k, t]) => k === 'warn' && /não foram encontrados.*carga\.evlm/.test(t)), J(absent)); assert.ok(absent.notes.some(([, t]) => /A versão não é fixa/.test(t))); assert.ok(!absent.notes.some(([, t]) => /Versão fixa/.test(t)));
  await ev(`(window.__files[${J(SIDE)}]=[200,${J(LOAD)}],true)`); const appeared = await check(GIST); assert.equal(appeared.pin, false); assert.ok(appeared.notes.some(([k, t]) => k === 'ok' && /mesmo repositório/.test(t))); assert.ok(appeared.notes.some(([, t]) => /A versão não é fixa/.test(t)));
  console.log('PASS  files beside the model: the same model from the link and from the folder');

  // remote(...) and library(...) by link without network (docs/evlm/README.md, etapa 15): the model opens and the page names what did not come
  await open(q(OFFLINE));
  assert.ok((await ids()).includes('R1'), 'the model opens without the files by link');
  const asked = (await ev('window.__asked')).map((x) => x[0]); assert.ok(asked.includes(LIB) && asked.includes(LIMIT), `the page tried both links: ${asked}`);
  const offline = await ev("document.querySelector('#run-status').textContent");
  assert.match(offline, /Não foram encontrados:/, offline); assert.ok(offline.includes(LIB) && offline.includes('limit.h'), offline);
  assert.doesNotMatch(await ev(`${T}.evlmDoc.text`), /```c file=limit\.h/, 'no fence is written for a file that did not come');
  console.log('PASS  without network: a library and a file by link that do not come are named, and the model opens');

  // the tested version: recorded only after a run of the model as it is, then shown by the share window, the text for a paper and the protected model
  await open(''); await ev(`${T}.openModelText(${J(TEXT)},'research.evlm')`);
  const press = () => ev("(document.querySelector('#menu-tested').click(),true)"), said = () => ev("document.querySelector('#run-status').textContent"), recorded = () => ev(`${T}.model.tested??null`);
  await press(); assert.match(await said(), /Simule o modelo/); assert.equal(await recorded(), null);
  await ev(`${T}.runSimulation()`); await wait(async () => /concluída|Erro|inválido/i.test(await said()), 'end of the run');
  await press(); assert.match(await said(), /testado com o EEVL 1\.0\.0/); assert.match((await recorded()).date, /^\d{4}-\d\d-\d\d$/);
  const kept = await ev(`${T}.modelEvlmText()`);
  assert.match(kept, /tested = eevl\(version='1\.0\.0', date='/); assert.match(kept, /integration=tustin/); assert.match(kept, /eventCacheLimit=8192/);
  for (const [text, kind, about] of [[kept, 'ok', /com todos os ajustes/], [kept.replace(', eventCacheLimit=8192', ''), 'warn', /eventCacheLimit/]]) {
    await ev(`(window.__files[${J(RAW)}]=[200,${J(text)}],true)`);
    await ev("document.querySelector('#menu-share-link').click()"); const r = await check(RAW);
    assert.deepEqual(r.notes.at(-1)[0], kind, J(r)); assert.match(r.notes.at(-1)[1], about);
    await ev("document.querySelector('.fs-link-win [data-act=close]').click()");
  }
  await ev(`${T}.openModelText(${J(kept.replace("version='1.0.0'", "version='0.9.0'"))},'antigo.evlm',null,null,{kind:'link',origin:${J(RAW)}})`);
  assert.match(await ev("document.querySelector('.fs-lock-bar').textContent"), /Testado com o EEVL 0\.9\.0.*não foi publicada; esta página é a 1\.0\.0/); assert.equal(await ev("document.querySelector('#menu-tested').hidden"), true);
  console.log('PASS  tested version: only after a run, every setting written, shown when sharing and when protected');

  await size(390, 780);
  await ev("document.querySelector('#menu-open-link').click()");
  const box = await ev("(()=>{const r=document.querySelector('.fs-link-win').getBoundingClientRect();return [r.left>=0,r.right<=innerWidth,r.bottom<=innerHeight]})()");
  assert.deepEqual(box, [true, true, true], 'fits the phone'); await shot('celular');
  await ev("document.querySelector('.fs-link-win [data-act=cancel]').click()"); await ev("document.querySelector('#menu-share-link').click()"); await check(MAIN);
  assert.deepEqual(await ev("(()=>{const d=document.querySelector('.fs-link-win'),r=d.getBoundingClientRect();return [r.left>=0,r.right<=innerWidth,r.bottom<=innerHeight,d.scrollWidth<=d.clientWidth]})()"), [true, true, true, true], 'the share dialog fits the phone'); await shot('compartilhar-celular');
  assert.deepEqual(runtimeErrors, []);
  console.log('PASS  phone size; no console error or CSP violation');
} catch (e) { console.error('FAIL ', e); process.exitCode = 1; } finally { await page.close(); }
