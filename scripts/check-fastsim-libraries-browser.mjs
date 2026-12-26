// Real-browser check of the component libraries of FastSim (docs/EVLIB.md): a submodel made in the editor goes to a new library, shows as a
// palette category, is placed in another circuit (only that component is copied), survives a reload, is exported and installed again, and the
// circuit simulates and reopens without the library. Keyboard, phone size, the three languages and no console errors or CSP violations.
// Usage: CHROME=/usr/bin/google-chrome EEVL_CHROME_NO_SANDBOX=1 node scripts/check-fastsim-libraries-browser.mjs [--shots=<dir>]
import assert from 'node:assert/strict';
import {launchPage, sleep} from './lib/browser-page.mjs';

const shots = process.argv.find((a) => a.startsWith('--shots='))?.slice(8);
const page = await launchPage({shots});
const {ev, wait, size, shot, cdp, runtimeErrors} = page;
const T = 'window.__fastSimTest', J = JSON.stringify;
const PORTS = 'ports\np = electrical()\nn = electrical()\nend\n';
const comp = (name, R) => `model ${name}\n${PORTS}netlist\nX1 = celula(p=p, n=n)\nend\nmodel celula\n${PORTS}netlist\nR1 = resistor(p=p, n=n, R=${R})\nend\nend\nend\n`;
const MAIN = `evlm 1\nmodel t\nnetlist\nG = ground(p=gnd)\nV1 = vdc(p=a, n=gnd, V=10)\nAM = ammeter(p=a, n=b, i=ia)\nX = buck(p=b, n=c)\nY = boost(p=c, n=gnd)\nend\nsimulation = transient(tStop=1e-3, dt=1e-5)\n${comp('buck', 10)}${comp('boost', 40)}end\n`;
const click = (sel) => ev(`(()=>{const n=document.querySelector(${J(sel)});if(!n)throw Error('no '+${J(sel)});n.click();return true})()`);
const type = (sel, v) => ev(`(()=>{const n=document.querySelector(${J(sel)});n.focus();n.value=${J(v)};n.dispatchEvent(new Event('input',{bubbles:true}));return true})()`);
const key = async (k, code = k) => { for (const t of ['keyDown', 'keyUp']) await cdp('Input.dispatchKeyEvent', {type: t, key: k, code, windowsVirtualKeyCode: {Enter: 13, Escape: 27, Tab: 9}[k], ...(k === 'Enter' && t === 'keyDown' ? {text: '\r'} : {})}); };
const cats = () => ev(`[...document.querySelectorAll('.fs-lib')].map(s=>[s.querySelector('.fs-cat-name').textContent,[...s.querySelectorAll('.ce-pal')].map(b=>b.querySelector(':scope>span').textContent)])`);
const subs = () => ev(`Object.keys(${T}.model.submodels)`);
const open = async (query = '?test=1') => {
  await page.navigate(`/experiments/fast-sim/index.html${query}`);
  await wait(() => ev(`document.documentElement.dataset.ready==='1' || !!document.documentElement.dataset.error`), 'fastsim ready');
  assert.equal(await ev(`document.documentElement.dataset.error||''`), '', 'app boots');
};
const language = async (l) => { await ev(`(()=>{const s=document.querySelector('#language');s.value=${J(l)};s.dispatchEvent(new Event('change'));return true})()`); await sleep(100); };
/** Clicks an empty spot of the diagram (with the insertion armed). */
const tapCanvas = async (dx = 0, dy = 0) => {
  const p = await ev(`(()=>{const r=${T}.view.svg.getBoundingClientRect();return {x:r.left+r.width/2,y:r.top+r.height/2}})()`);
  for (const t of ['mouseMoved', 'mousePressed', 'mouseReleased']) await cdp('Input.dispatchMouseEvent', {type: t, x: p.x + dx, y: p.y + dy, button: t === 'mouseMoved' ? 'none' : 'left', clickCount: t === 'mouseMoved' ? 0 : 1});
};
/** Contents of what the page downloads: the blob is read instead of saved. */
const captureDownloads = () => ev(`(()=>{window.__dl=[];const o=URL.createObjectURL;URL.createObjectURL=(b)=>{const u=o.call(URL,b);b.text().then(t=>window.__dl.push(t));return u};HTMLAnchorElement.prototype.click=function(){window.__dlName=this.download};return true})()`);
try {
  await size(1366, 850);
  await open(); await language('pt-BR');
  assert.deepEqual(await cats(), [], 'no library, no category');
  await ev(`${T}.openModelText(${J(MAIN)},'t.evlm')`);
  await wait(() => ev(`!!${T}.model.submodels.buck`), 'model open');

  // 1) a submodel goes to a new library, from its row in the Model tab
  await click('#tab-model');
  await click('.fs-sublist li[data-key=buck] [data-act=library]');
  await wait(() => ev(`document.querySelector('#library-add').open`), 'add dialog');
  assert.equal(await ev(`document.activeElement.id`), 'lib-add-new', 'no library yet: the focus asks for its name');
  assert.equal(await ev(`document.querySelector('#lib-add-name').value`), 'buck');
  await click('[data-act=add-ok]');
  assert.match(await ev(`document.querySelector('#lib-add-error').textContent`), /nome da nova biblioteca/);
  await type('#lib-add-name', 'Buck síncrono'); await type('#lib-add-new', 'Conversores <b>meus</b>');
  await shot('add');
  await key('Enter');
  await wait(() => ev(`!document.querySelector('#library-add').open`), 'added');
  assert.deepEqual(await cats(), [['Conversores <b>meus</b>', ['Buck síncrono']]], 'the category shows at once, with the name as text');
  assert.equal(await ev(`document.querySelectorAll('.fs-lib b').length`), 0);
  await click('.fs-sublist li[data-key=boost] [data-act=library]');
  await type('#lib-add-name', 'Boost'); await click('[data-act=add-ok]');
  await wait(() => ev(`!document.querySelector('#library-add').open`), 'second one added');
  assert.deepEqual((await cats())[0][1], ['Buck síncrono', 'Boost']);
  // the same name asks before replacing
  await click('.fs-sublist li[data-key=boost] [data-act=library]');
  await type('#lib-add-name', 'Boost'); await click('[data-act=add-ok]');
  assert.match(await ev(`document.querySelector('#lib-add-error').textContent`), /Já há um componente/);
  await click('[data-act=add-cancel]');
  console.log('PASS  «Adicionar à biblioteca»: new library, second component, name already used');

  // 2) after a reload and in another circuit: placing copies that component only
  await open(); await wait(async () => (await cats()).length === 1, 'library kept after a reload');
  await click('#tab-components');
  assert.deepEqual(await subs(), []);
  const item = '.fs-lib [data-component=Buck_sincrono]';
  assert.equal(await ev(`document.querySelectorAll('.fs-lib .ce-pal svg').length`), 0, 'nothing is read or drawn far from the view');
  await ev(`document.querySelector('.fs-lib').scrollIntoView();true`);
  await wait(() => ev(`!!document.querySelector(${J(item + ' svg')})`), 'preview drawn when it comes into view');
  await click(item);
  assert.deepEqual(await subs(), ['celula', 'Buck_sincrono']);
  await ev(`${T}.view.setTool('select');true`);
  assert.deepEqual(await subs(), [], 'given up before placing: nothing stays');
  await click(item); await tapCanvas();
  await wait(() => ev(`${T}.doc.state.components.some(c=>c.type==='sub.Buck_sincrono')`), 'placed');
  await ev(`${T}.view.setTool('select');true`);
  assert.deepEqual(await subs(), ['celula', 'Buck_sincrono'], 'only this component and what is inside it');
  assert.equal(await ev(`${T}.model.submodels.Buck_sincrono.provenance.library`), 'user.conversores_b_meus_b');
  await ev(`${T}.stack.undo();${T}.stack.redo();true`);
  assert.equal(await ev(`${T}.doc.state.components.filter(c=>c.type==='sub.Buck_sincrono').length`), 1, 'undo and redo');
  await click(item); await tapCanvas(0, 160); await ev(`${T}.view.setTool('select');true`);
  assert.deepEqual(await subs(), ['celula', 'Buck_sincrono'], 'the second one uses the same copy');
  await shot('placed');
  await type('#palette-search', 'sincrono');
  assert.equal(await ev(`[...document.querySelectorAll('.fs-lib .ce-pal')].filter(b=>!b.hidden).length`), 1, 'the palette search finds it without accents');
  await type('#palette-search', '');
  console.log('PASS  palette: category kept, preview, copy of one component, given up, undo and redo, reuse, search');

  // 3) manager: keyboard, rename, reorder, hide, export, delete, install
  await ev(`document.querySelector('#palette-libraries').focus();true`); await key('Enter');
  await wait(() => ev(`document.querySelector('#library-dialog').open`), 'manager open');
  await click('.lib-item summary'); await sleep(50);
  await click('[data-component=Boost] [data-act=up]');
  await wait(async () => (await cats())[0][1][0] === 'Boost', 'reordered');
  assert.equal(await ev(`!!document.activeElement.closest('[data-component=Boost]')`), true, 'the focus stays on the component moved');
  await click('[data-component=Boost] [data-act=rename]');
  assert.equal(await ev(`document.activeElement.id`), 'lib-rename');
  await type('#lib-rename', 'Elevador'); await key('Enter');
  await wait(async () => (await cats())[0][1][0] === 'Elevador', 'renamed');
  await click('.lib-item [data-act=rename]'); await key('Escape');
  assert.equal(await ev(`document.querySelector('#library-dialog').open && !document.querySelector('#lib-rename')`), true, 'Esc leaves the field, not the window');
  await click('.lib-item [data-act=details]');
  assert.equal(await ev(`document.activeElement.id`), 'lib-d-authors');
  await type('#lib-d-authors', 'Joana Silva\n<i>José</i>'); await type('#lib-d-license', 'CC-BY-4.0'); await type('#lib-d-description', "Conversores d'aula");
  await shot('details');
  await click('[data-act=details-save]'); await wait(() => ev(`document.querySelector('.lib-item').textContent.includes('Joana Silva, <i>José</i> · CC-BY-4.0')`), 'authors and license shown as text');
  assert.equal(await ev(`document.activeElement.dataset.act`), 'details', 'the focus returns to the button');
  await shot('manager');
  assert.doesNotMatch(await ev(`document.querySelector('#library-dialog').textContent`), /null|undefined|lib\./);
  await click('[data-act=enabled]'); await wait(async () => (await cats()).length === 0, 'hidden from the palette');
  await click('[data-act=enabled]'); await wait(async () => (await cats()).length === 1, 'shown again');
  await captureDownloads();
  await click('.lib-item [data-act=export]');
  const file = await wait(() => ev(`window.__dl[0]`), 'exported');
  assert.match(file, /^evlib 1\nlibrary /); assert.match(file, /authors = \['Joana Silva', '<i>José<\/i>'\]\n  license = 'CC-BY-4\.0'/); assert.match(await ev(`window.__dlName`), /\.evlib$/);
  await click('.lib-item [data-act=delete]'); assert.equal((await cats()).length, 1, 'asks first');
  await click('[data-act=delete-yes]'); await wait(async () => (await cats()).length === 0, 'deleted');
  assert.deepEqual(await subs(), ['celula', 'Buck_sincrono'], 'the circuit does not change');
  const offer = (text, name = 'x.evlib') => ev(`${T}.openModelText(${J(text)},${J(name)});true`);
  await offer(file); await wait(() => ev(`!!document.querySelector('.lib-file')`), 'summary before installing');
  assert.equal((await cats()).length, 0, 'nothing is installed by itself');
  await shot('install');
  await click('[data-act=file-install]'); await wait(async () => (await cats()).length === 1, 'installed');
  assert.deepEqual((await cats())[0][1], ['Elevador', 'Buck síncrono']);
  await offer(file.replace('R=10', 'R=12')); await wait(() => ev(`!!document.querySelector('[data-act=file-copy]')`), 'same id, other content: asks');
  await click('[data-act=file-copy]'); await wait(async () => (await cats()).length === 2, 'both kept');
  await offer('evlib 1\nlibrary a\nend\n'); assert.match(await ev(`document.querySelector('.lib-file').textContent`), /Linha 2: Falta um id/);
  await offer(`evlib 1\nlibrary a\nid = 'x.y'\nversion = '1.0.0'\ntitle = text(en='<img src=x onerror=alert(1)>')\nmodel q\n${PORTS}netlist\nQ = bloco_futuro(p=p, n=n)\nend\nend\nend\n`);
  assert.match(await ev(`document.querySelector('.lib-file').textContent`), /não funcionam nesta versão.*q/);
  assert.equal(await ev(`document.querySelectorAll('#library-dialog img').length`), 0, 'texts of a library are text');
  await click('[data-act=file-install]'); await wait(async () => (await cats()).length === 3, 'installed');
  await ev(`document.querySelector('#library-dialog').close();true`);
  await ev(`document.querySelector('.fs-lib [data-component=q]').scrollIntoView();true`);
  await wait(() => ev(`document.querySelector('[data-library="x.y"] , .fs-lib [data-component=q]')?.disabled===true`), 'a component this FastSim cannot use is disabled');
  console.log('PASS  manager: keyboard, reorder, rename, hide, export, delete, install, conflict, bad file, unusable component');

  // 4) the circuit with components of the library: saved, reopened and simulated
  await ev(`${T}.openModelText(${J(MAIN.replace(comp('buck', 10), '').replace(comp('boost', 40), '').replace('X = buck(p=b, n=c)', 'X = resistor(p=b, n=c, R=10)').replace('Y = boost(p=c, n=gnd)', 'Y = resistor(p=c, n=gnd, R=40)'))},'u.evlm')`);
  await wait(() => ev(`${T}.doc.state.components.some(c=>c.id==='Y')`), 'second circuit');
  await click('.fs-lib [data-component=Buck_sincrono]'); await tapCanvas(250, 200); await ev(`${T}.view.setTool('select');true`);
  await wait(() => ev(`${T}.doc.state.components.some(c=>c.type==='sub.Buck_sincrono')`), 'placed in the second circuit');
  const saved = await ev(`${T}.printEvlmModel(${T}.buildModel()).text`);
  // the copy as saved, with an instance in the place of the resistor X
  const text = `evlm 1\nmodel u\nnetlist\nG = ground(p=gnd)\nV1 = vdc(p=a, n=gnd, V=10)\nAM = ammeter(p=a, n=b, i=ia)\nX = Buck_sincrono(p=b, n=c)\nY = resistor(p=c, n=gnd, R=40)\nend\nsimulation = transient(tStop=1e-3, dt=1e-5)\n${saved.slice(saved.indexOf('\n  model ') + 1)}`;
  assert.match(text, /Buck_sincrono\(/); assert.match(text, /provenance = source\(\s*library=/);
  assert.match(text, /authors='Joana Silva; <i>José<\/i>',\s*license='CC-BY-4\.0'/, 'the credit goes with the copy');
  await ev(`${T}.openModelText(${J(text)},'v.evlm')`); await sleep(200);
  await ev(`${T}.runSimulation();true`);
  await wait(() => ev(`!!${T}.wsPanel && document.querySelector('#ws-table')?.textContent.includes('AM')`), 'simulated', 30000);
  console.log('PASS  a circuit with a library component is saved, reopened and simulated');

  // 5) a component with types to choose from: the whole text is copied, each instance chooses, and it goes back to a library
  {
    const two = (r) => `model v\n${PORTS}parameters\ntipo = param('a', choices=['a', 'b'], label='Tipo')\nend\nvariants tipo\ncase 'a'\nnetlist\nR1 = resistor(p=p, n=n, R=1)\nend\ncase 'b'\nnetlist\nX1 = peca(p=p, n=n)\nend\nend\nmodel peca\n${PORTS}netlist\nR1 = resistor(p=p, n=n, R=${r})\nend\nend\nend\n`;
    const file = (r, version) => `evlib 1\nlibrary t\nid = 'x.t'\nversion = '${version}'\n${two(r)}end\n`, choices = '.fs-lib [data-component=v]';
    const install = async (text, act) => { await ev(`${T}.openModelText(${J(text)},'t.evlib');true`); await wait(() => ev(`!!document.querySelector('[data-act=${act}]')`), act); assert.doesNotMatch(await ev(`document.querySelector('.lib-file').textContent`), /não funcionam/); await click(`[data-act=${act}]`); await wait(() => ev(`!document.querySelector('.lib-file')`), 'installed'); await ev(`document.querySelector('#library-dialog').close();true`); };
    const start = `evlm 1\nmodel u\nnetlist\nG = ground(p=gnd)\nV1 = vdc(p=a, n=gnd, V=10)\nAM = ammeter(p=a, n=b, i=ia)\nX = resistor(p=b, n=gnd, R=40)\nend\nsimulation = transient(tStop=1e-3, dt=1e-5)\nend\n`;
    await install(file(5, '1.0.0'), 'file-install');
    // a new diagram, that nobody wrote as text: it goes on being edited after the copy, and all of it is saved
    await open(); await wait(async () => (await cats()).some((c) => c[1].includes('v')), 'library kept');
    const part = async (sel, dx, dy) => { await click(sel); await tapCanvas(dx, dy); await ev(`${T}.view.setTool('select');true`); }, R = '.ce-pal[data-type=resistor]';
    await part(R, -200, 150); await click(choices); await ev(`${T}.view.setTool('select');true`); assert.doesNotMatch(await ev(`${T}.modelEvlmText()`), /model v/, 'given up');
    await part(choices, 0, 150); await part(R, 200, 150);
    const drawn = await ev(`${T}.modelEvlmText()`); assert.match(drawn, /case 'b'/); assert.match(drawn, /= v\(/);
    assert.equal(await ev(`${T}.createEvlmDocument(${J('')}+${T}.modelEvlmText()).view.model.netlist?.components?.length??${T}.createEvlmDocument(${T}.modelEvlmText()).view.model.diagram.components.length`), await ev(`${T}.doc.state.components.length`), 'every part is in the text');
    await ev(`${T}.openModelText(${J(start)},'u.evlm')`); await wait(async () => (await subs()).length === 0, 'plain circuit');
    await click(choices); assert.deepEqual(await subs(), ['v', 'peca']);
    await ev(`${T}.view.setTool('select');true`); assert.deepEqual(await subs(), [], 'given up: the copy leaves');
    assert.doesNotMatch(await ev(`${T}.modelEvlmText()`), /model v/, 'and its text too');
    await click(choices); await tapCanvas(0, 160); await ev(`${T}.view.setTool('select');true`);
    const inst = `${T}.doc.state.components.find(c=>c.type==='sub.v')`;
    await wait(() => ev(`!!${inst}`), 'placed');
    await ev(`(()=>{const c=${inst};${T}.view.selectComponents([c.id]);${T}.view.inspector.show(c.id);return true})()`); await sleep(100); await shot('choices');
    // the instance chooses the type in its properties, and the text says it
    await ev(`(()=>{const s=document.querySelector('.eev-inspector [data-param=tipo]');s.value="'b'";s.dispatchEvent(new Event('change',{bubbles:true}));return true})()`); await click('.eev-inspector [data-action=ok]');
    const text = await ev(`${T}.modelEvlmText()`); assert.match(text, /X1 = v\(tipo='b'\)/); assert.match(text, /case 'a'[\s\S]*case 'b'[\s\S]*model peca/); assert.match(text, /provenance = source\(library='x\.t'/);
    // saved, reopened without the library in the way, and simulated: 10 V over 5 ohm in parallel with 40 ohm
    await ev(`${T}.openModelText(${J(text.replace("X1 = v(tipo='b')", "X1 = v(p=b, n=gnd, tipo='b')"))},'w.evlm')`); await wait(() => ev(`!!${inst}`), 'reopened');
    const amps = async () => { await ev(`window.__fastSimLastResult=null;${T}.runSimulation();true`); await wait(() => ev('!!window.__fastSimLastResult?.signals?.AM'), 'simulated', 30000); return ev('[...window.__fastSimLastResult.signals.AM].at(-1)'); };
    assert.ok(Math.abs(await amps() - 2.25) < 1e-6, 'the chosen type is the one simulated');
    // from the circuit to another library, with every type, and the newer version of the first one updates the copy
    await click('#tab-model'); await click('.fs-sublist li[data-key=v] [data-act=library]'); await type('#lib-add-name', 'Com tipos'); await click('[data-act=add-ok]'); await wait(() => ev(`!document.querySelector('#library-add').open`), 'added with its types');
    assert.equal(await ev(`${T}.libraries.entries.flatMap(e=>e.library?.components??[]).filter(c=>c.name==='Com_tipos'&&/case 'b'/.test(c.text)).length`), 1);
    await install(file(8, '1.1.0'), 'file-replace');
    await ev(`(()=>{const c=${inst};${T}.view.selectComponents([c.id]);${T}.view.inspector.show(c.id);return true})()`); await click('.eev-inspector [data-act=update]'); await click('.eev-inspector [data-act=update-yes]');
    assert.equal(await ev(`${T}.model.submodels.v.provenance.version`), '1.1.0'); assert.ok(Math.abs(await amps() - 1.5) < 1e-6, 'updated, with the same choice');
    await ev(`${T}.view.inspector.hide();true`); await click('#tab-components'); await click('#palette-libraries'); await click('.lib-item[data-library="x.t"] [data-act=delete]'); await click('[data-act=delete-yes]'); await wait(async () => !(await cats()).some((c) => c[1].includes('v')), 'removed'); await ev(`document.querySelector('#library-dialog').close();true`);
    console.log('PASS  a component with types: copied whole, given up, chosen in the properties, simulated, back to a library, updated');
  }

  // groups of EEVL itself: hidden from the palette only
  {
    
    const group = '.fs-cat[data-cat=thermal]', shown = () => ev(`!document.querySelector(${J(group)}).hidden`), first = await ev(`document.querySelector(${J(group + ' .ce-pal span')}).textContent`);
    const types = await ev(`${T}.registry.typeNames().length`);
    await click('#palette-libraries'); await ev(`document.querySelector('.lib-groups').open=true;true`); await sleep(50);
    assert.equal(await ev(`[...document.querySelectorAll('[data-group-id]')].every(b=>b.checked)`), true, 'everything on at first');
    await click('[data-group-id=thermal]'); assert.equal(await shown(), false); assert.equal(await ev(`document.activeElement.dataset.groupId`), 'thermal', 'the focus stays');
    await shot('groups'); await ev(`document.querySelector('#library-dialog').close();true`);
    assert.equal(await ev(`${T}.registry.typeNames().length`), types, 'no type leaves the simulator');
    await open(); assert.equal(await shown(), false, 'remembered'); 
    await type('#palette-search', first); assert.equal(await shown(), true, 'the search finds it'); await shot('group-search');
    await click(group + ' .fs-cat-off button'); await type('#palette-search', ''); assert.equal(await shown(), true, 'back for good');
    assert.equal(await ev(`document.querySelectorAll('.fs-cat-off').length`), 0);
    console.log('PASS  a group of EEVL leaves the palette and comes back; the search still finds it');
  }

  // properties of the copy: where it came from; the guide opens at its page
  {
    const k = await ev(`(()=>{const c=${T}.doc.state.components.find(c=>c.type==='sub.Buck_sincrono');if(!c)return '';${T}.view.selectComponents([c.id]);${T}.view.inspector.show(c.id);return c.id})()`);
    if (!k) {
      await click('.fs-lib [data-component=Buck_sincrono]'); await tapCanvas(0, 120); await ev(`${T}.view.setTool('select');(()=>{const c=${T}.doc.state.components.find(c=>c.type==='sub.Buck_sincrono');${T}.view.selectComponents([c.id]);${T}.view.inspector.show(c.id)})();true`);
    }
    await wait(() => ev(`/Buck_sincrono, da biblioteca/.test(document.querySelector('.eev-inspector [data-origin]')?.textContent)`), 'provenance in the properties');
    await shot('fs-inspector'); await ev(`${T}.view.inspector.hide();true`);
    // a component proposed in a work: written in the library, carried by the copy, in the properties and in the Cite panel
    const cited = `evlib 1\nlibrary c\nid = 'x.c'\nversion = '1.0.0'\nmodel pll_x\nreferences = works('SILVA, J. PLL. 2020. DOI: 10.1234/pll.')\n${PORTS}netlist\nR1 = resistor(p=p, n=n, R=1)\nend\nend\nend\n`;
    const works = async () => { await ev(`document.querySelector('.eevl-cite-btn').click();true`); const t = await ev(`document.querySelector('dialog.eevl-cite .works')?.textContent??''`); await ev(`document.querySelector('dialog.eevl-cite').close();true`); return t; };
    assert.equal(await works(), '', 'nothing to cite yet');
    await ev(`${T}.openModelText(${J(cited)},'c.evlib');true`); await wait(() => ev(`!!document.querySelector('[data-act=file-install]')`), 'summary'); await click('[data-act=file-install]');
    await wait(async () => (await cats()).length === 4, 'installed'); await ev(`document.querySelector('#library-dialog').close();true`);
    await click('.fs-lib [data-component=pll_x]'); await tapCanvas(0, -120); await ev(`${T}.view.setTool('select');true`);
    assert.match(await works(), /pll_x[\s\S]*SILVA, J\. PLL/);
    const again = await ev(`${T}.printEvlmModel(${T}.buildModel()).text`); assert.match(again, /references = works\('SILVA, J\. PLL\. 2020\. DOI: 10\.1234\/pll\.'\)/);
    await ev(`${T}.openModelText(${J(again)},'r.evlm');true`); await sleep(300);
    assert.match(await works(), /pll_x/, 'saved and reopened: still cited');
    // the library changes: the copy is offered the new one and changes only when confirmed; the instance stays
    const R = () => ev(`(()=>{const s=${T}.buildModel().submodels.pll_x;return [s.diagram.components.find(c=>c.type==='resistor').params.R, s.provenance.version]})()`), before = await R();
    const show = () => ev(`(()=>{const c=${T}.doc.state.components.find(c=>c.type==='sub.pll_x');${T}.view.selectComponents([c.id]);${T}.view.inspector.show(c.id);return !!document.querySelector('.eev-inspector [data-update]')})()`);
    assert.equal(await show(), false, 'nothing newer');
    await ev(`${T}.openModelText(${J(cited.replace("'1.0.0'", "'1.1.0'").replace('R=1)', 'R=7)'))},'c.evlib');true`); await wait(() => ev(`!!document.querySelector('[data-act=file-replace]')`), 'conflict'); await click('[data-act=file-replace]'); await wait(() => ev(`!document.querySelector('.lib-file')`), 'replaced'); await ev(`document.querySelector('#library-dialog').close();true`);
    assert.equal(await show(), true, 'offered'); assert.deepEqual(await R(), before, 'nothing changes by itself');
    await click('.eev-inspector [data-act=update]'); await click('.eev-inspector [data-act=update-yes]');
    const after = await R(); assert.equal(String(after[0]), '7'); assert.equal(after[1], '1.1.0'); assert.equal(await ev(`${T}.doc.state.components.filter(c=>c.type==='sub.pll_x').length`), 1); assert.equal(await show(), false, 'up to date');
    await ev(`${T}.view.inspector.hide();true`);
    await click('#palette-libraries'); await click('.lib-item[data-library="x.c"] [data-act=delete]'); await click('[data-act=delete-yes]'); await wait(async () => (await cats()).length === 3, 'removed');
    assert.match(await works(), /pll_x/, 'without the library too');
    const guide = await ev(`document.querySelector('.lib-hint a')?.getAttribute('href')`); assert.equal(guide, 'help.html#u-libraries');
    await page.navigate('/experiments/fast-sim/help.html#u-libraries'); await wait(() => ev(`!!document.getElementById('u-libraries')`), 'guide page');
    assert.match(await ev(`document.getElementById('u-libraries').textContent`), /minha biblioteca/); await shot('guide');
    runtimeErrors.splice(0, runtimeErrors.length, ...runtimeErrors.filter((e) => !/^Applying inline style violates/.test(e)));   // KaTeX on the help page, on every article of it
    await open(); await wait(async () => (await cats()).length === 3, 'back');
    console.log('PASS  properties of the copy and the guide');
  }

  // 5) languages and phone
  for (const [l, title] of [['en', 'Component libraries'], ['es', 'Bibliotecas de componentes']]) {
    await language(l); await click('#palette-libraries'); assert.equal(await ev(`document.querySelector('#library-title').textContent`), title);
    assert.doesNotMatch(await ev(`document.querySelector('#library-dialog').textContent`), /lib\./); await ev(`document.querySelector('#library-dialog').close();true`);
  }
  await language('pt-BR');
  await size(390, 844, true); await open(); await wait(async () => (await cats()).length === 3, 'libraries on the phone');
  await click('#tab-parts'); await sleep(200); await shot('phone-palette');
  await click('#palette-libraries'); await ev(`for(const d of document.querySelectorAll('.lib-item details'))d.open=true;true`); await sleep(150); await shot('phone-manager');
  const fit = await ev(`(()=>{const d=document.querySelector('#library-dialog'),r=d.getBoundingClientRect();return {l:r.left,r:r.right,w:innerWidth,over:d.scrollWidth-d.clientWidth,small:[...d.querySelectorAll('button')].filter(b=>b.offsetParent&&b.getBoundingClientRect().height<43.5).map(b=>b.textContent)}})()`);
  assert.ok(fit.l >= 0 && fit.r <= fit.w && fit.over <= 0, J(fit)); assert.deepEqual(fit.small, [], 'touch targets of 44 px');
  console.log('PASS  en, es and pt-BR; phone: the window fits and the targets are 44 px');
  // 6) a component with its own palette icon (icon = box(...) and view='icon'): the palette shows the icon; the Canvas, the symbol without the icon's drawings
  {
    await size(1366, 850, true); await sleep(200);
    const ic = `model ic\n${PORTS}netlist\nR1 = resistor(p=p, n=n, R=1)\nend\nexternal\nsymbol = box(width=100, height=60)\nicon = box(width=40, height=40)\nL1 = line(points=[10 30; 90 30])\nI1 = line(points=[5 20; 35 20], view='icon')\nI2 = glyph('diode', x=5, y=5, view='icon')\nend\nend\n`;
    await ev(`${T}.openModelText(${J(`evlib 1\nlibrary icones\nid = 'x.icones'\nversion = '1.0.0'\n${ic}end\n`)},'i.evlib');true`);
    await wait(() => ev(`!!document.querySelector('[data-act=file-install]')`), 'summary'); await click('[data-act=file-install]');
    await wait(() => ev(`!document.querySelector('.lib-file')`), 'installed'); await ev(`document.querySelector('#library-dialog').close();true`);
    const btn = ".fs-lib [data-component=ic]";
    await ev(`(document.querySelector(${J(btn)}).scrollIntoView({block:'center'}),true)`);
    await wait(() => ev(`!!document.querySelector(${J(btn + ' svg')})`), 'the preview is drawn');
    assert.equal(await ev(`document.querySelector(${J(btn)}).querySelectorAll('[data-sym=submodel-icon]').length`), 1, 'the icon, not the symbol made small');
    assert.equal(await ev(`[...document.querySelector(${J(btn)}).querySelectorAll('[data-symbol-drawing]')].map(n=>n.dataset.symbolDrawing).join()`), 'I1,I2');
    await shot('icone-paleta');
    await click(btn); await tapCanvas(150, 150); await ev(`${T}.view.setTool('select');true`);
    await wait(() => ev(`${T}.doc.state.components.some(c=>c.type==='sub.ic')`), 'placed');
    const id = await ev(`${T}.doc.state.components.find(c=>c.type==='sub.ic').id`);
    assert.equal(await ev(`[...document.querySelector('#canvas [data-id=${J(id)}],#canvas [data-component=${J(id)}]').querySelectorAll('[data-symbol-drawing]')].map(n=>n.dataset.symbolDrawing).join()`), 'L1', 'the Canvas draws the symbol only');
    console.log('PASS  a component with its own icon: the palette shows it, the Canvas does not');
  }
  assert.deepEqual(runtimeErrors, []);
  console.log('PASS  no console errors');
} finally { await page.close(); }
