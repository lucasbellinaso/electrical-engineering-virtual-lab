// Real-browser check of the component libraries of EEVL Spice (docs/EVLIB.md, section 4): a circuit drawn with net labels becomes a component of a
// new library, shows as a palette category, is placed in another circuit with its definition, survives the netlist round trip and undo, simulates,
// and goes back to a library from the inspector. FastSim components of the same library stay out of this palette. Phone size, languages, no errors.
// Usage: CHROME=/usr/bin/google-chrome EEVL_CHROME_NO_SANDBOX=1 node scripts/check-spice-libraries-browser.mjs [--shots=<dir>]
import assert from 'node:assert/strict';
import {launchPage, sleep} from './lib/browser-page.mjs';

const shots = process.argv.find((a) => a.startsWith('--shots='))?.slice(8);
const page = await launchPage({shots});
const {ev, wait, size, shot, cdp, runtimeErrors} = page;
const T = 'window.__editorTestHook', J = JSON.stringify;
const click = (sel) => ev(`(()=>{const n=document.querySelector(${J(sel)});if(!n)throw Error('no '+${J(sel)});n.click();return true})()`);
const type = (sel, v) => ev(`(()=>{const n=document.querySelector(${J(sel)});n.focus();n.value=${J(v)};n.dispatchEvent(new Event('input',{bubbles:true}));return true})()`);
const cats = () => ev(`[...document.querySelectorAll('.fs-lib')].map(s=>[s.querySelector('.fs-cat-name').textContent,[...s.querySelectorAll('.ce-pal')].map(b=>b.querySelector(':scope>span').textContent)])`);
const blocks = () => ev(`${T}.doc.state.components.filter(c=>c.type==='spice_subckt').map(c=>c.params.subckt)`);
const language = async (l) => { await ev(`(()=>{const s=document.querySelector('#language');s.value=${J(l)};s.dispatchEvent(new Event('change'));return true})()`); await sleep(100); };
const open = async () => {
  await page.navigate('/experiments/circuit-editor/index.html?test=1');
  await wait(() => ev(`document.documentElement.dataset.ready==='1' || !!document.documentElement.dataset.error`), 'spice ready');
  assert.equal(await ev(`document.documentElement.dataset.error||''`), '', 'app boots');
};
const tapCanvas = async (dx = 0, dy = 0) => {
  const p = await ev(`(()=>{const r=${T}.view.svg.getBoundingClientRect();return {x:r.left+r.width/2,y:r.top+r.height/2}})()`);
  for (const t of ['mouseMoved', 'mousePressed', 'mouseReleased']) await cdp('Input.dispatchMouseEvent', {type: t, x: p.x + dx, y: p.y + dy, button: t === 'mouseMoved' ? 'none' : 'left', clickCount: t === 'mouseMoved' ? 0 : 1});
};
const added = () => wait(() => ev(`!document.querySelector('#library-add').open`), 'added');
const DIVIDER = 'divider\nR1 vin saida 3k\nR2 saida 0 1k\n.op\n.end\n';
const FASTSIM = "model so_fastsim\nports\np = electrical()\nn = electrical()\nend\nnetlist\nR1 = resistor(p=p, n=n, R=1)\nend\nend\n";
try {
  await size(1366, 850); await open(); await language('pt-BR');
  assert.deepEqual(await cats(), []);

  await wait(() => ev(`!!document.querySelector('.eevl-cite-btn')`), 'Cite button'); await ev(`document.querySelector('.eevl-cite-btn').click();true`);
  assert.equal(await ev(`!!document.querySelector('dialog.eevl-cite')&&!document.querySelector('.works')`), true, 'no component with a work: the panel is the usual one'); await ev(`document.querySelector('dialog.eevl-cite').close();true`);

  // 1) the circuit on the canvas becomes a component
  await ev(`${T}.openNetlistText(${J(DIVIDER)},'d.cir');true`); await wait(() => ev(`${T}.doc.state.components.length>3`), 'divider open');
  await click('#palette-libraries'); await wait(() => ev(`document.querySelector('#library-dialog').open`), 'manager');
  assert.match(await ev(`document.querySelector('[data-act=add-open]').textContent`), /Adicionar este circuito/);
  await click('[data-act=add-open]');
  await type('#lib-add-name', 'Divisor 1/4'); await type('#lib-add-new', 'Minhas <b>peças</b>'); await shot('add');
  await click('[data-act=add-ok]'); await added();
  assert.deepEqual(await cats(), [['Minhas <b>peças</b>', ['Divisor 1/4']]]); assert.equal(await ev(`document.querySelectorAll('.fs-lib b').length`), 0);
  console.log('PASS  a circuit with labels becomes a component of a new library');

  // 2) placed in another circuit, after a reload
  await open(); await wait(async () => (await cats()).length === 1, 'kept after a reload');
  const item = '.fs-lib [data-component=Divisor_1_4]';
  await ev(`document.querySelector(${J(item)}).scrollIntoView();true`); await wait(() => ev(`!!document.querySelector(${J(item + ' svg')})`), 'preview');
  await click(item); assert.equal(await ev(`document.querySelector(${J(item)}).getAttribute('aria-pressed')`), 'true');
  await ev(`${T}.view.setTool('select');true`); assert.deepEqual(await blocks(), [], 'given up: nothing stays');
  await click('.ce-pal[data-type=spice_subckt]'); await tapCanvas(-200, -150); await ev(`${T}.view.setTool('select');true`);
  assert.deepEqual(await blocks(), ['SUBCKT'], 'the ordinary block is not affected'); await ev(`${T}.stack.undo();true`);
  await click(item); await tapCanvas(-120, 0); await tapCanvas(160, 0); await ev(`${T}.view.setTool('select');true`);
  assert.deepEqual(await blocks(), ['Divisor_1_4', 'Divisor_1_4']);
  await ev(`${T}.stack.undo();${T}.stack.undo();true`); assert.deepEqual(await blocks(), []); await ev(`${T}.stack.redo();${T}.stack.redo();true`);
  const text = await ev(`${T}.netlist.getFullText()`);
  assert.equal(text.match(/^\.subckt Divisor_1_4 vin saida$/gm)?.length, 1, 'one definition for the two'); assert.doesNotMatch(text, /\.include/);
  await shot('placed');
  await ev(`${T}.openNetlistText(${J(text)},'again.cir');true`); await sleep(200);
  assert.deepEqual(await blocks(), ['Divisor_1_4', 'Divisor_1_4'], 'the saved file opens without the library');
  console.log('PASS  palette: preview, give up, two copies with one definition, undo and redo, saved and reopened');

  // 3) inspector: provenance and back to a library
  await ev(`(()=>{const c=${T}.doc.state.components.find(c=>c.type==='spice_subckt');${T}.view.selectComponents([c.id]);${T}.view.inspector.show(c.id);return true})()`);
  await wait(() => ev(`!!document.querySelector('[data-origin]')`), 'provenance in the inspector'); await shot('inspector');
  assert.equal(await ev(`[...document.querySelectorAll('.eev-inspector input')].some(i=>/subckt Div|"library"/.test(i.value))`), false, 'what the block carries is not a field');
  assert.match(await ev(`document.querySelector('[data-origin]').textContent`), /Divisor_1_4, da biblioteca Minhas <b>peças<\/b> \(1\.1\.0\)/);
  await click('.eev-inspector [data-act=to-library]'); await wait(() => ev(`document.querySelector('#library-add').open`), 'add dialog');
  await type('#lib-add-name', 'Copia'); await click('[data-act=add-ok]'); await added();
  assert.deepEqual((await cats())[0][1], ['Divisor 1/4', 'Copia']);

  // 4) simulation: 12 V on the divider
  const sim = `t\nV1 a 0 DC 12\nX1 a b Divisor_1_4\nRL b 0 1g\n${/^\.subckt Divisor_1_4[\s\S]*?^\.ends.*$/m.exec(text)[0]}\n* @block X1 spice_subckt subckt=Divisor_1_4 pins=vin:l,saida:r\n.op\n.end\n`;
  await ev(`${T}.openNetlistText(${J(sim)},'sim.cir');true`); await sleep(200);
  assert.deepEqual(await blocks(), ['Divisor_1_4']);
  await ev(`${T}.runOperatingPoint();true`);
  await wait(() => ev(`[...document.querySelectorAll('tr')].some(r=>/V\\(b\\)/.test(r.textContent)&&/2\\.99999|\\b3\\b/.test(r.textContent))`), 'V(b) = 3 V', 20000);
  console.log('PASS  inspector: provenance and «Adicionar à biblioteca»; the circuit simulates');

  // 5) a library with a FastSim component and a bad one
  const lib = `evlib 1\nlibrary mista\nid = 'x.mista'\nversion = '1.0.0'\n${FASTSIM}model ruim\n\`\`\`spice\n.subckt a p n\n.include "x"\nR1 p n 1\n.ends\n\`\`\`\nend\nmodel boa\n\`\`\`spice\n.subckt a p n\nR1 p n 1\n.ends\n\`\`\`\nend\nend\n`;
  await ev(`${T}.openNetlistText(${J(lib)},'m.evlib');true`); await wait(() => ev(`!!document.querySelector('.lib-file')`), 'summary');
  const summary = await ev(`document.querySelector('.lib-file').textContent`);
  assert.match(summary, /Só para o FastSim, fora desta paleta: so_fastsim/); assert.match(summary, /não funcionam nesta versão do EEVL Spice: ruim/);
  await shot('install'); await click('[data-act=file-install]'); await wait(async () => (await cats()).length === 2, 'installed');
  assert.deepEqual((await cats())[1], ['mista', ['ruim', 'boa']]);
  await ev(`document.querySelector('#library-dialog').close();document.querySelector('.fs-lib [data-component=ruim]').scrollIntoView();true`);
  await wait(() => ev(`document.querySelector('.fs-lib [data-component=ruim]').disabled`), 'the bad one is disabled');
  assert.match(await ev(`document.querySelector('.fs-lib [data-component=ruim]').title`), /\.include não pode ficar/);
  for (const [l, title] of [['en', 'Component libraries'], ['es', 'Bibliotecas de componentes'], ['pt-BR', 'Bibliotecas de componentes']]) {
    await language(l); await click('#palette-libraries'); assert.equal(await ev(`document.querySelector('#library-title').textContent`), title);
    assert.doesNotMatch(await ev(`document.querySelector('#library-dialog').textContent`), /lib\.|undefined|null/); await ev(`document.querySelector('#library-dialog').close();true`);
  }
  // the same libraries in FastSim: only the component with a model for it
  await page.navigate('/experiments/fast-sim/index.html?test=1'); await wait(() => ev(`document.documentElement.dataset.ready==='1'`), 'fastsim ready');
  await wait(async () => (await cats()).length === 1, 'the library with a FastSim component'); assert.deepEqual(await cats(), [['mista', ['so_fastsim']]]);
  console.log('PASS  each simulator lists the components with a model for it; languages');

  // groups of EEVL itself: hidden from the palette only
  {
    await size(1366, 850); await open();
    const group = '.fs-cat[data-cat=logic]', shown = () => ev(`!document.querySelector(${J(group)}).hidden`), first = await ev(`document.querySelector(${J(group + ' .ce-pal span')}).textContent`);
    const types = await ev(`${T}.registry.typeNames().length`);
    await click('#palette-libraries'); await ev(`document.querySelector('.lib-groups').open=true;true`); await sleep(50);
    assert.equal(await ev(`[...document.querySelectorAll('[data-group-id]')].every(b=>b.checked)`), true, 'everything on at first');
    await click('[data-group-id=logic]'); assert.equal(await shown(), false); assert.equal(await ev(`document.activeElement.dataset.groupId`), 'logic', 'the focus stays');
    await shot('groups'); await ev(`document.querySelector('#library-dialog').close();true`);
    assert.equal(await ev(`${T}.registry.typeNames().length`), types, 'no type leaves the simulator');
    await open(); assert.equal(await shown(), false, 'remembered'); 
    await type('#palette-search', first); assert.equal(await shown(), true, 'the search finds it'); await shot('group-search');
    await click(group + ' .fs-cat-off button'); await type('#palette-search', ''); assert.equal(await shown(), true, 'back for good');
    assert.equal(await ev(`document.querySelectorAll('.fs-cat-off').length`), 0);
    console.log('PASS  a group of EEVL leaves the palette and comes back; the search still finds it');
  }

  // from a link: the page may reach the three origins only, and what arrives is confirmed like a file (the answer is simulated; no network)
  {
    const blocked = (url) => ev(`new Promise(ok=>{const h=(e)=>{if(e.blockedURI.startsWith(${J(url)}))ok(true)};document.addEventListener('securitypolicyviolation',h);fetch(${J(url)}).catch(()=>{}).then(()=>setTimeout(()=>ok(false),300))})`);
    assert.equal(await blocked('https://example.com'), true, 'the CSP refuses another origin');
    runtimeErrors.splice(0, runtimeErrors.length, ...runtimeErrors.filter((e) => !/example\.com/.test(e)));
    const linked = `evlib 1\nlibrary web\nid = 'x.web'\nversion = '1.0.0'\nmodel r1\n\`\`\`spice\n.subckt a p n\nR1 p n 1\n.ends\n\`\`\`\nend\nend\n`;
    await ev(`(()=>{const f=window.fetch;window.__asked=[];window.fetch=(u,o)=>{if(!String(u).startsWith('https://raw.'))return f(u,o);window.__asked.push(String(u));return Promise.resolve(String(u).includes('nope')?new Response('',{status:404}):new Response(${J(linked)}))};return true})()`);
    const before = (await cats()).length;
    await click('#palette-libraries'); await click('[data-act=link]'); assert.equal(await ev(`document.activeElement.id`), 'lib-link');
    const status = () => ev(`document.querySelector('.lib-status').textContent`);
    await type('#lib-link', 'https://example.com/a.evlib'); await click('[data-act=link-get]'); await wait(async () => /Só links de raw/.test(await status()), 'another origin refused');
    await type('#lib-link', 'https://github.com/ana/bibs/blob/main/nope.evlib'); await click('[data-act=link-get]'); await wait(async () => /404/.test(await status()), 'missing file');
    await shot('link');
    await type('#lib-link', 'https://github.com/ana/bibs/blob/main/web.evlib'); await click('[data-act=link-get]'); await wait(() => ev(`!!document.querySelector('.lib-file')`), 'summary first');
    assert.equal((await cats()).length, before, 'nothing installed by itself');
    assert.deepEqual(await ev('window.__asked'), ['https://raw.githubusercontent.com/ana/bibs/main/nope.evlib', 'https://raw.githubusercontent.com/ana/bibs/main/web.evlib']);
    await click('[data-act=file-install]'); await wait(async () => (await cats()).length === before + 1, 'installed');
    await click('.lib-item[data-library="x.web"] [data-act=delete]'); await click('[data-act=delete-yes]'); await wait(async () => (await cats()).length === before, 'removed');
    await ev(`document.querySelector('#library-dialog').close();true`);
    console.log('PASS  from a link: origins, errors, summary before installing');
  }

  // description of a component: manager, palette tooltip, properties of the placed block; and the link to the guide
  {
    await click('#palette-libraries'); await ev(`for(const d of document.querySelectorAll('.lib-item details'))d.open=true;true`); await sleep(50);
    await click('[data-component=Divisor_1_4] [data-act=about]'); assert.equal(await ev(`document.activeElement.id`), 'lib-about');
    await type('#lib-about', 'Divide por <b>quatro</b>'); await type('#lib-works', 'SILVA, J. <i>Divisor</i>. 2020. DOI: 10.1234/ex.1.'); await click('[data-act=about-save]');
    await wait(() => ev(`document.querySelector('[data-component=Divisor_1_4] [data-about]')?.textContent==='Divide por <b>quatro</b>'`), 'description kept as text');
    assert.match(await ev(`document.querySelector('.lib-hint a').getAttribute('href')`), /help\.html#u-libraries$/); await shot('about');
    await ev(`document.querySelector('#library-dialog').close();true`);
    assert.match(await ev(`document.querySelector(${J(item)}).title`), /^Divide por <b>quatro<\/b>\n/);
    await click(item); await tapCanvas(150, 150); await ev(`${T}.view.setTool('select');(()=>{const c=${T}.doc.state.components.filter(c=>c.type==='spice_subckt').at(-1);${T}.view.selectComponents([c.id]);${T}.view.inspector.show(c.id)})();true`);
    await wait(() => ev(`document.querySelector('.eev-inspector [data-about]')?.textContent==='Divide por <b>quatro</b>'`), 'description in the properties');
    assert.match(await ev(`document.querySelector('.eev-inspector [data-work]').textContent`), /^Ao usar, cite: SILVA, J\. <i>Divisor/);
    await ev(`${T}.view.inspector.hide();document.querySelector('.eevl-cite-btn').click();true`);
    await wait(() => ev(`!!document.querySelector('dialog.eevl-cite .works')`), 'the work in the Cite panel');
    assert.match(await ev(`document.querySelector('.works').textContent`), /Divisor_1_4.*<i>Divisor<\/i>/s); assert.equal(await ev(`document.querySelectorAll('.works i').length`), 0);
    assert.equal(await ev(`document.querySelector('.works a').href`), 'https://doi.org/10.1234/ex.1'); await shot('cite');
    await ev(`document.querySelector('dialog.eevl-cite').close();true`);
    console.log('PASS  description: manager, tooltip and properties');
  }

  // the library changes: the copies are offered the new one, change only when confirmed, as one undoable step, with the wires kept
  {
    const lib = (k, pins = 'a b') => `evlib 1\nlibrary u\nid = 'x.u'\nversion = '${k}.0.0'\nmodel rr\n\`\`\`spice\n.subckt rr ${pins} params: r=1k\nR1 ${pins} {r*${k}}\n.ends\n\`\`\`\nend\nend\n`;
    const install = async (text, act) => { await ev(`${T}.openNetlistText(${J(text)},'u.evlib');true`); await wait(() => ev(`!!document.querySelector('[data-act=${act}]')`), act); await click(`[data-act=${act}]`); await wait(() => ev(`!document.querySelector('.lib-file')`), 'installed'); await ev(`document.querySelector('#library-dialog').close();true`); };
    const show = () => ev(`(()=>{const c=${T}.doc.state.components.find(c=>c.params.subckt==='rr');${T}.view.selectComponents([c.id]);${T}.view.inspector.show(c.id);return !!document.querySelector('.eev-inspector [data-update]')})()`);
    const defs = () => ev(`${T}.doc.state.components.filter(c=>c.params.subckt==='rr').map(c=>/r\\*(\\d)/.exec(c.params.definition)[1]+' '+c.params.sparams)`);
    await install(lib(1), 'file-install');
    await click('.fs-lib [data-component=rr]'); await tapCanvas(-150, -150); await tapCanvas(120, -150); await ev(`${T}.view.setTool('select');true`);
    await ev(`(()=>{const [a,b]=${T}.doc.state.components.filter(c=>c.params.subckt==='rr');${T}.view.connect({componentId:a.id,portId:'p2'},{componentId:b.id,portId:'p1'});${T}.stack.setParam(b.id,'sparams','r=5k');return true})()`);
    const wires = await ev(`${T}.doc.state.wires.length`); assert.equal(await show(), false, 'nothing newer');
    await install(lib(2), 'file-replace'); assert.equal(await show(), true, 'offered'); assert.deepEqual(await defs(), ['1 r=1k', '1 r=5k'], 'nothing changes by itself');
    await click('.eev-inspector [data-act=update]'); assert.equal(await ev(`document.activeElement.dataset.act`), 'update-yes'); assert.deepEqual(await defs(), ['1 r=1k', '1 r=5k'], 'asks first'); await shot('update');
    await click('.eev-inspector [data-act=update-yes]'); assert.deepEqual(await defs(), ['2 r=1k', '2 r=5k'], 'both copies, values kept'); assert.equal(await ev(`${T}.doc.state.wires.length`), wires);
    assert.equal(await show(), false, 'up to date'); await ev(`${T}.stack.undo();true`); assert.deepEqual(await defs(), ['1 r=1k', '1 r=5k'], 'one undo'); await ev(`${T}.stack.redo();true`);
    await install(lib(3, 'a c'), 'file-replace'); await show(); await click('.eev-inspector [data-act=update]'); await click('.eev-inspector [data-act=update-yes]');
    assert.deepEqual(await defs(), ['2 r=1k', '2 r=5k']); assert.match(await ev(`document.querySelector('#canvas .eev-status').textContent`), /não foi atualizado.*pinos b/);
    await ev(`${T}.view.inspector.hide();true`); await click('#palette-libraries'); await click('.lib-item[data-library="x.u"] [data-act=delete]'); await click('[data-act=delete-yes]'); await wait(() => ev(`!document.querySelector('.lib-item[data-library="x.u"]')`), 'removed'); await ev(`document.querySelector('#library-dialog').close();true`);
    console.log('PASS  update of the copies: offered, confirmed, undone, refused when a pin is gone');
  }

  // 6) phone
  await size(390, 844, true); await open(); await wait(async () => (await cats()).length === 2, 'libraries on the phone');
  await ev(`document.querySelector('.ce-tab[data-target=parts]').click();true`); await sleep(200); await shot('phone-palette');
  await click('#palette-libraries'); await ev(`for(const d of document.querySelectorAll('.lib-item details'))d.open=true;true`); await sleep(150); await shot('phone-manager');
  const fit = await ev(`(()=>{const d=document.querySelector('#library-dialog'),r=d.getBoundingClientRect();return {l:r.left,r:r.right,w:innerWidth,over:d.scrollWidth-d.clientWidth,small:[...d.querySelectorAll('button')].filter(b=>b.offsetParent&&b.getBoundingClientRect().height<43.5).map(b=>b.textContent)}})()`);
  assert.ok(fit.l >= 0 && fit.r <= fit.w && fit.over <= 0, J(fit)); assert.deepEqual(fit.small, []);
  await ev(`document.querySelector('#library-dialog').close();true`);
  await click(item); await wait(() => ev(`${T}.view.isConfirming()`), 'the phone positions it first'); await shot('phone-place');
  console.log('PASS  phone'); assert.deepEqual(runtimeErrors, []); console.log('PASS  no console errors');
} finally { await page.close(); }
