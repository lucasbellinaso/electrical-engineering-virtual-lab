// Slide layouts in EEVL Lecture: gallery, empty areas, change of layout, title as an object, presentation, print and file.
import assert from 'node:assert/strict';
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { LECTURE_LAYOUTS } from '../assets/js/lecture/layouts.js';
import { launchPage } from './lib/browser-page.mjs';

const artifacts = fileURLToPath(new URL('../artifacts/', import.meta.url));
await mkdir(artifacts, { recursive: true });
const folder = await mkdtemp(join(artifacts, 'lecture-layouts-'));
const single = process.env.EDITOR_FILE ? pathToFileURL(process.env.EDITOR_FILE).href : null;
const NAMES = Object.keys(LECTURE_LAYOUTS);
const CTRL = 2;
// Any help text of the empty areas: it may only exist in the editor.
const PROMPTS = /Clique para|Subtítulo \(opcional\)|Click to|Haga clic/;
let page;
try {
  page = await launchPage({ shots: process.env.SHOTS });
  const { ev } = page;
  await page.size(1440, 940);
  await page.cdp('Page.setDownloadBehavior', { behavior: 'allow', downloadPath: folder });
  const set = (selector, value, type = 'change') => ev(`(() => { const x = document.querySelector(${JSON.stringify(selector)}); x.value = ${JSON.stringify(String(value))}; x.dispatchEvent(new Event(${JSON.stringify(type)}, { bubbles: true })); })()`);
  const open = async (query = '') => {
    await page.cdp('Page.navigate', { url: 'about:blank' });
    if (single) await page.cdp('Page.navigate', { url: single + query });
    else await page.navigate(`/experiments/lecture-l2/${query}`);
    await page.wait(() => ev(`document.querySelectorAll('#slide-list li').length === ${query ? 3 : 1}`), 'Editor');
    await ev("window.confirm = () => true; { const add = window.addEventListener; window.addEventListener = (type, ...rest) => { if (type !== 'beforeunload') add.call(window, type, ...rest); }; }");
    await set('#language', 'pt-BR');
  };
  const click = selector => ev(`document.querySelector(${JSON.stringify(selector)}).click()`);
  const settle = () => ev('new Promise(done => requestAnimationFrame(() => requestAnimationFrame(done)))');
  const center = selector => ev(`(() => { const r = document.querySelector(${JSON.stringify(selector)}).getBoundingClientRect(); return { x: r.x + r.width / 2, y: r.y + r.height / 2 }; })()`);
  const mouse = (type, at, button = 'left', clickCount = 1) => page.cdp('Input.dispatchMouseEvent', { type, ...at, button, clickCount, buttons: type === 'mouseReleased' ? 0 : button === 'right' ? 2 : 1 });
  const point = async (at, button) => {
    if (typeof at === 'string') at = await center(at);
    await mouse('mousePressed', at, button);
    await page.sleep(90);
    await mouse('mouseReleased', at, button);
    await settle();
  };
  const drag = async (at, dx, dy) => {
    if (typeof at === 'string') at = await center(at);
    await mouse('mousePressed', at);
    for (const part of [.3, .7, 1]) await mouse('mouseMoved', { x: at.x + dx * part, y: at.y + dy * part });
    await mouse('mouseReleased', { x: at.x + dx, y: at.y + dy });
    await settle();
  };
  const press = async (key, code, modifiers = 0) => {
    for (const type of ['keyDown', 'keyUp']) await page.cdp('Input.dispatchKeyEvent', { type, key, code: key, windowsVirtualKeyCode: code, modifiers, ...(key === 'Enter' && type === 'keyDown' ? { text: '\r' } : {}) });
  };
  const escape = () => press('Escape', 27);
  const type = text => page.cdp('Input.insertText', { text });
  const slides = () => ev("[...document.querySelectorAll('#slide-list [data-slide]')].map(x => x.dataset.slide)");
  const current = () => ev("document.querySelector('#slide-list [aria-current]').dataset.slide");
  // Boxes in slide units, as they are seen.
  const BOXES = selector => `(() => { const s = document.querySelector('#sheet').getBoundingClientRect(), k = s.width / 960; return [...document.querySelectorAll(${JSON.stringify(selector)})].filter(x => !x.hidden).map(x => { const r = x.getBoundingClientRect(); return [r.x - s.x, r.y - s.y, r.width, r.height].map(v => Math.round(v / k)); }); })()`;
  const boxes = selector => ev(BOXES(selector));
  const empties = () => ev("[...document.querySelectorAll('#blocks [data-placeholder]')].map(x => x.dataset.placeholder)");
  const contents = () => ev("[...document.querySelectorAll('#blocks .stage-object:not(.object-ghost, [data-placeholder])')].map(x => x.dataset.object + ':' + x.textContent)");
  const layoutName = () => ev("document.querySelector('#change-layout').textContent.split(': ')[1]");
  const choose = async id => { await click(`.layout-choice[data-layout="${id}"]`); await settle(); };
  const boxOf = ({ x, y, width, height }) => [x, y, width, height];
  const near = (a, b, tolerance = 1) => assert.ok(a.length === b.length && a.every((v, at) => Math.abs(v - b[at]) <= tolerance), JSON.stringify([a, b]));
  const setFile = async (selector, file) => {
    const { root } = await page.cdp('DOM.getDocument');
    const { nodeId } = await page.cdp('DOM.querySelector', { nodeId: root.nodeId, selector });
    await page.cdp('DOM.setFileInputFiles', { nodeId, files: [file] });
  };
  const save = async name => {
    await rm(join(folder, name), { force: true });
    await click('#save-lesson');
    return page.wait(async () => { const text = await readFile(join(folder, name), 'utf8'); return text.endsWith('</html>\n') && text; }, 'Aula salva');
  };

  // A new lesson starts with the cover. The main button follows with content.
  await open();
  assert.equal(await layoutName(), 'Capa');
  assert.deepEqual([await empties(), await ev("document.querySelector('#current-title').dataset.prompt.length > 0")], [['subtitle'], true]);
  await page.shot('layouts-capa-vazia');

  // Gallery: names, miniatures drawn from the catalog, keyboard and insertion after the selected slide.
  await click('#choose-layout');
  assert.deepEqual(await ev("[...document.querySelectorAll('.layout-choice')].map(x => x.textContent)"), ['Capa', 'Somente título', 'Título e conteúdo', 'Duas colunas', 'Comparação', 'Em branco']);
  assert.deepEqual(await ev("[...document.querySelectorAll('.layout-choice')].map(x => [...x.querySelectorAll('.layout-area')].map(r => ['x', 'y', 'width', 'height'].map(n => Number(r.getAttribute(n)))))"),
    NAMES.map(id => [LECTURE_LAYOUTS[id].title, ...LECTURE_LAYOUTS[id].areas.map(({ box }) => box)].filter(Boolean).map(boxOf)));
  assert.equal(await ev("(() => { const b = document.querySelector('.layout-choice'), name = b.querySelector('span').getBoundingClientRect(), svg = b.querySelector('svg').getBoundingClientRect(); return name.top >= svg.bottom && svg.width > 80; })()"), true);
  await page.shot('layouts-galeria');
  await press('ArrowRight', 39);
  await press('ArrowDown', 40);
  assert.equal(await ev('document.activeElement.dataset.layout'), 'comparison');
  await escape();
  assert.deepEqual(await ev("[document.activeElement.id, document.querySelector('.layout-gallery'), document.activeElement.getAttribute('aria-expanded')]"), ['choose-layout', null, 'false']);
  for (const [at, id] of NAMES.entries()) {
    await click('[data-slide="slide-1"]');
    await click('#choose-layout');
    await choose(id);
    assert.equal((await slides())[1], `slide-${at + 2}`, 'Depois do slide selecionado');
    assert.equal(await current(), `slide-${at + 2}`);
    const { title, areas } = LECTURE_LAYOUTS[id];
    assert.deepEqual(await empties(), areas.map(({ role }) => role));
    const seen = await boxes('#blocks [data-placeholder]');
    areas.forEach(({ box }, index) => near(seen[index], boxOf(box)));
    const [own] = await boxes('#current-title');
    if (title) near(own, boxOf(title));
    else assert.equal(own, undefined);
    await settle();
    await page.shot(`layouts-${id}`);
  }
  console.log('OK: capa inicial, galeria com nomes e miniaturas do catálogo, teclado e inserção dos seis layouts depois do slide selecionado.');

  // Quick insertion: the last layout used, and a blank slide in one click.
  await click('#choose-layout');
  await choose('two-columns');
  assert.match(await ev("document.querySelector('#add-slide').title"), /Duas colunas/);
  await click('#add-slide');
  assert.deepEqual([await layoutName(), await ev('document.activeElement.id')], ['Duas colunas', 'slide-title']);
  await click('#add-blank');
  assert.deepEqual([await layoutName(), await empties(), await contents()], ['Em branco', [], []]);
  await click('#add-slide');
  assert.equal(await layoutName(), 'Em branco');
  await open();
  await click('#add-slide');
  assert.equal(await layoutName(), 'Título e conteúdo');
  console.log('OK: inserção rápida do último layout e de slide em branco.');

  // Empty areas: one click to write, contents by button, and nothing left when nothing is written.
  await type('Circuito RC');
  assert.equal(await ev("document.querySelector('#current-title').textContent"), 'Circuito RC');
  await point({ ...(await center('#blocks [data-placeholder]')), y: (await center('#blocks [data-placeholder]')).y - 100 });
  assert.equal(await ev('document.activeElement.className'), 'rich-edit');
  await page.shot('layouts-area-editando');
  await escape();
  assert.deepEqual([await empties(), await ev("document.querySelector('#undo').disabled")], [['content'], false]);
  await point({ ...(await center('#blocks [data-placeholder]')), y: (await center('#blocks [data-placeholder]')).y - 100 });
  await type('Constante de tempo');
  await escape();
  assert.deepEqual([await empties(), await contents()], [[], ['conteudo-1:Constante de tempo']]);
  await click('#undo');
  assert.deepEqual(await empties(), ['content']);
  await point('#blocks [data-offer="list"]');
  assert.equal(await ev('document.activeElement.className'), 'rich-edit');
  await type('Primeiro');
  await press('Enter', 13);
  await type('Segundo');
  await escape();
  assert.equal(await ev("[...document.querySelectorAll('#blocks .stage-object:not(.object-ghost) ul > li')].map(x => x.textContent).join()"), 'Primeiro,Segundo');
  await click('#choose-layout');
  await choose('two-columns');
  await point('#blocks [data-offer="equation"]');
  await page.wait(() => ev("!!document.querySelector('[data-object=\"conteudo-2\"] svg')"), 'Equação na área');
  const png = join(folder, 'curva.png');
  await writeFile(png, Buffer.from(await ev("(() => { const c = document.createElement('canvas'); c.width = 400; c.height = 300; const x = c.getContext('2d'); x.fillStyle = '#cfe3f7'; x.fillRect(0, 0, 400, 300); x.strokeStyle = '#1756a0'; x.lineWidth = 6; x.beginPath(); x.moveTo(20, 280); x.quadraticCurveTo(80, 40, 380, 40); x.stroke(); return c.toDataURL().split(',')[1]; })()"), 'base64'));
  await setFile('#image-file', png);
  await page.wait(() => ev("document.querySelector('[data-object=\"conteudo-3\"] img')?.naturalWidth === 400"), 'Imagem na área livre');
  near((await boxes('[data-object="conteudo-3"]'))[0], boxOf(LECTURE_LAYOUTS['two-columns'].areas[1].box));
  assert.deepEqual(await empties(), []);
  await set('#slide-title', 'Resposta no tempo', 'input');
  await page.shot('layouts-preenchido');
  assert.equal(await ev("document.querySelector('#sheet').offsetHeight"), 540, 'Duas colunas cheias cabem no slide');
  // Without a free area, the insertion is the usual one.
  await click('#add-text');
  assert.equal((await contents()).at(-1), 'texto-1:Escreva aqui.');
  await click('#undo');
  console.log('OK: áreas preenchidas com texto, lista, equação e imagem; sem texto, a área continua vazia.');

  // Free editing: move, resize, duplicate, delete; areas and title too.
  await click('#choose-layout');
  await choose('comparison');
  const [before] = await boxes('[data-placeholder="content"]');
  const area = await ev("document.querySelector('[data-placeholder=\"content\"]').dataset.object");
  await drag({ ...(await center(`[data-object="${area}"]`)), y: (await center(`[data-object="${area}"]`)).y + 90 }, 40, -30);
  const [moved] = await boxes(`[data-object="${area}"]`);
  assert.ok(moved[0] > before[0] + 20 && moved[1] < before[1] - 15, JSON.stringify([before, moved]));
  await drag('.selection [data-resize="se"]', -60, -40);
  assert.ok((await boxes(`[data-object="${area}"]`))[0][2] < before[2] - 30);
  await press('d', 68, CTRL);
  assert.equal((await empties()).length, 5);
  await press('Delete', 46);
  assert.equal((await empties()).length, 4);
  await ev(`document.querySelector('[data-object="${area}"]').focus()`);
  await press('Delete', 46);
  assert.deepEqual(await empties(), ['heading', 'heading', 'content']);
  await set('#slide-title', 'Título livre', 'input');
  const [titleBefore] = await boxes('#current-title');
  await drag('#current-title', 0, 200);
  const [titleMoved] = await boxes('#current-title');
  assert.ok(titleMoved[1] > titleBefore[1] + 150, JSON.stringify([titleBefore, titleMoved]));
  await drag('.selection [data-resize="e"]', -200, 0);
  assert.ok((await boxes('#current-title'))[0][2] < titleBefore[2] - 150);
  await press('d', 68, CTRL);
  assert.equal((await contents()).at(-1), 'titulo-1:Título livre');
  await press('Delete', 46);
  await point('#current-title', 'right');
  assert.equal(await ev("[...document.querySelectorAll('.s-ctx [data-id]')].filter(x => ['edit', 'delete', 'duplicate', 'front', 'automatic'].includes(x.dataset.id)).every(x => !x.hasAttribute('aria-disabled') || x.dataset.id === 'front')"), true);
  await click('.s-ctx [data-id="automatic"]');
  near((await boxes('#current-title'))[0], titleBefore);
  await press('Delete', 46);
  assert.equal(await ev("document.querySelector('#current-title').hidden"), true);
  await set('#slide-title', 'De volta', 'input');
  near((await boxes('#current-title'))[0], titleBefore);
  await click('#undo');
  await click('#undo');
  assert.equal(await ev("document.querySelector('#current-title').textContent"), 'Título livre');
  console.log('OK: áreas e título movidos, redimensionados, duplicados e excluídos.');

  // Change of layout: nothing is lost, one step in the history.
  await open();
  await click('#choose-layout');
  await choose('comparison');
  await set('#slide-title', 'RC e RL', 'input');
  for (const [index, text] of ['Circuito RC', 'τ = RC', 'Circuito RL', 'τ = L/R'].entries()) {
    await ev("document.querySelector('[data-placeholder]').focus()");
    await press('Enter', 13);
    await type(text);
    await escape();
    assert.equal((await contents()).length, index + 1);
  }
  await click('#add-shape'); await click('[data-choice="rectangle"]');
  const all = (await contents()).toSorted();
  const shapeBox = await boxes('[data-object="forma-1"]');
  const start = await boxes('#blocks .stage-object:not(.object-ghost)');
  await page.shot('layouts-troca-antes');
  for (const id of NAMES) {
    await click('#change-layout');
    assert.equal(await ev("document.querySelector('.layout-choice[aria-checked=true]').dataset.layout"), 'comparison');
    await choose(id);
    assert.deepEqual((await contents()).toSorted(), all, id);
    assert.deepEqual(await boxes('[data-object="forma-1"]'), shapeBox);
    assert.equal(await ev("document.querySelector('#current-title').textContent"), 'RC e RL');
    await page.shot(`layouts-troca-${id}`);
    if (id === 'comparison') continue;
    const now = await boxes('#blocks .stage-object:not(.object-ghost)');
    await click('#undo');
    assert.deepEqual(await boxes('#blocks .stage-object:not(.object-ghost)'), start, `${id}: um passo`);
    await click('#redo');
    assert.deepEqual(await boxes('#blocks .stage-object:not(.object-ghost)'), now);
    await click('#undo');
  }
  // Through a layout without columns, saved and opened again, each content goes back to its column.
  await click('#change-layout');
  await choose('cover');
  assert.match(await save('aula.html'), /data-column="1"/);
  const [reshaped, count] = [await current(), (await slides()).length];
  await open();
  await setFile('#lesson-file', join(folder, 'aula.html'));
  await page.wait(async () => (await slides()).length === count, 'Aula com colunas reaberta');
  await click(`[data-slide="${reshaped}"]`);
  assert.deepEqual([await layoutName(), (await contents()).length], ['Capa', all.length]);
  await click('#change-layout');
  await choose('comparison');
  assert.deepEqual(await boxes('#blocks .stage-object:not(.object-ghost)'), start);
  // From the menus of the slide and of the miniature.
  const spot = await ev("(() => { const r = document.querySelector('#sheet').getBoundingClientRect(); return { x: r.right - 8, y: r.bottom - 8 }; })()");
  await point(spot, 'right');
  await click('.s-ctx [data-id="layout"]');
  await choose('two-columns');
  assert.equal(await layoutName(), 'Duas colunas');
  await point('[data-slide="slide-1"]', 'right');
  await click('.s-ctx [data-id="choose-slide"]');
  await choose('title-only');
  assert.deepEqual([(await slides())[1], await layoutName()], [await current(), 'Somente título']);
  await point('[data-slide="slide-1"]', 'right');
  await click('.s-ctx [data-id="blank-slide"]');
  assert.equal(await layoutName(), 'Em branco');
  console.log('OK: troca de layout sem perda, em um passo do histórico, pelo painel e pelos menus.');

  // Files made before the layouts.
  await open('?example=sistemas-arquivos');
  assert.equal(await layoutName(), 'posição automática');
  const old = await save('sistemas-arquivos.html');
  assert.doesNotMatch(old.match(/<main[\s\S]*<\/main>/)[0], /data-area|<section[^>]* data-layout=|<h2 /);
  const oldTitle = await boxes('#current-title');
  const oldObjects = await boxes('#blocks .stage-object');
  await drag('#current-title', 0, 40);
  // The title leaves the flow, and the objects do not move.
  const objectsNow = await boxes('#blocks .stage-object:not(.object-ghost)');
  oldObjects.forEach((box, index) => near(objectsNow[index], box));
  assert.ok((await boxes('#current-title'))[0][1] > oldTitle[0][1] + 25);
  await click('#undo');
  assert.deepEqual(await boxes('#current-title'), oldTitle);
  const words = "[...document.querySelectorAll('#blocks .stage-object:not(.object-ghost)')].map(x => x.dataset.object).sort().join()";
  const names = await ev(words);
  await click('#change-layout');
  await choose('two-columns');
  for (const name of names.split(',')) assert.ok(await ev(`!!document.querySelector('[data-object="${name}"]')`), name);
  await page.shot('layouts-aula-antiga');
  await click('#undo');
  assert.deepEqual(await boxes('#blocks .stage-object'), oldObjects);
  console.log('OK: aula anterior sem mudança no arquivo, com título móvel e troca de layout.');

  // Presentation, file, print and reading: no empty area anywhere.
  await open();
  await set('#slide-title', 'Resposta de circuitos', 'input');
  for (const id of NAMES.slice(1)) { await click('#choose-layout'); await choose(id); }
  await click('[data-slide="slide-3"]');
  await set('#slide-title', 'Só o conteúdo', 'input');
  await click('#add-text');
  await type('Corpo');
  await escape();
  const inside = "[...document.querySelectorAll('#slide-list .thumb')].map(x => x.shadowRoot.textContent)";
  assert.doesNotMatch((await ev(inside)).join(), PROMPTS);
  await click('[data-slide="slide-1"]');
  await click('#present');
  await page.wait(() => ev("!!document.querySelector('#presentation iframe')?.contentDocument.querySelector('[data-back]')"), 'Apresentação');
  const clean = "[...document.querySelectorAll('[data-area][hidden], h2[hidden]')].every(x => x.getClientRects().length === 0 && !x.closest('.stage-object')) && document.querySelectorAll('.area-offers, [data-prompt]').length === 0";
  const inFrame = code => ev(`(document => ${code})(document.querySelector('#presentation iframe').contentDocument)`);
  assert.equal(await inFrame(clean), true);
  assert.doesNotMatch(await inFrame('document.body.textContent'), PROMPTS);
  await page.shot('layouts-apresentar-capa');
  assert.equal(await inFrame("[...document.querySelectorAll('.lecture-bar option')].map(x => x.textContent).join('|')"),
    '1. Resposta de circuitos|2. Slide 2|3. Só o conteúdo|4. Slide 4|5. Slide 5|6. Slide 6');
  for (let at = 0; at < 5; at++) await press('ArrowRight', 39);
  assert.equal(await inFrame("document.querySelector('.lecture-position').textContent + document.activeElement.getAttribute('aria-label')"), '6 / 6Slide 6');
  await page.shot('layouts-apresentar-vazio');
  await inFrame("document.querySelector('[data-back]').click()");
  const saved = await save('aula.html');
  assert.doesNotMatch(saved, PROMPTS);
  const file = join(folder, 'aula.html');
  await page.cdp('Page.navigate', { url: pathToFileURL(file).href });
  await page.wait(() => ev("!!document.querySelector('.lecture-bar')"), 'Aula no navegador');
  assert.equal(await ev(clean), true);
  near(await ev("(() => { const s = document.querySelector('.sheet').getBoundingClientRect(), r = document.querySelector('.sheet-title').getBoundingClientRect(), k = s.width / 960; return [r.x - s.x, r.y - s.y, r.width, r.height].map(v => v / k); })()"), boxOf(LECTURE_LAYOUTS.cover.title));
  await page.cdp('Emulation.setEmulatedMedia', { media: 'print' });
  assert.equal(await ev(clean), true);
  await page.cdp('Emulation.setEmulatedMedia', { media: '' });
  const { data } = await page.cdp('Page.printToPDF', { preferCSSPageSize: true, printBackground: true });
  const pdf = Buffer.from(data, 'base64');
  if (process.env.SHOTS) await writeFile(join(process.env.SHOTS, 'layouts.pdf'), pdf);
  assert.equal(pdf.toString('latin1').match(/\/Type\s*\/Page\b/g).length, 6);
  await page.size(390, 844, true);
  await settle();
  assert.equal(await ev("document.documentElement.hasAttribute('data-lecture-flow') && document.documentElement.scrollWidth <= innerWidth && getComputedStyle(document.querySelector('.sheet-title')).position"), 'relative');
  await page.shot('layouts-aluno-celular');
  await page.size(1440, 940);
  await open();
  await setFile('#lesson-file', file);
  await page.wait(() => ev("document.querySelectorAll('#slide-list li').length === 6"), 'Aula reaberta');
  assert.deepEqual([await layoutName(), await empties()], ['Capa', ['subtitle']]);
  await click('[data-slide="slide-5"]');
  assert.deepEqual([await layoutName(), await empties()], ['Comparação', ['heading', 'content', 'heading', 'content']]);
  const main = html => html.match(/<main[\s\S]*<\/main>/)[0];
  assert.equal(main(await save('aula.html')), main(saved));
  console.log('OK: apresentação, impressão, miniaturas e arquivo sem áreas vazias; aula reaberta igual.');

  // The same layout in another theme.
  const layoutBoxes = await boxes('#sheet .sheet-title, #blocks .stage-object');
  await click('#theme');
  await set('#theme-base', 'board');
  assert.deepEqual(await boxes('#sheet .sheet-title, #blocks .stage-object'), layoutBoxes);
  await page.shot('layouts-tema-lousa');
  await click('#toggle-inspector'); await click('#toggle-inspector');

  // Languages and narrow screen.
  for (const [name, wanted] of [['en', ['Cover', 'Title only', 'Title and content', 'Two columns', 'Comparison', 'Blank']], ['es', ['Portada', 'Solo título', 'Título y contenido', 'Dos columnas', 'Comparación', 'En blanco']]]) {
    await set('#language', name);
    await click('#choose-layout');
    assert.deepEqual(await ev("[...document.querySelectorAll('.layout-choice')].map(x => x.textContent)"), wanted);
    await escape();
    assert.equal(await ev("[...document.querySelectorAll('[data-prompt]')].every(x => x.dataset.prompt && x.dataset.prompt !== 'undefined')"), true);
  }
  await set('#language', 'pt-BR');
  await page.size(390, 844, true);
  await settle();
  await page.shot('layouts-celular');
  await click('#toggle-rail');
  await click('#choose-layout');
  assert.equal(await ev("(() => { const r = document.querySelector('.layout-gallery').getBoundingClientRect(); return r.x >= 0 && r.y >= 0 && r.right <= innerWidth && r.bottom <= innerHeight && document.documentElement.scrollWidth === innerWidth; })()"), true);
  await page.shot('layouts-galeria-celular');
  assert.deepEqual(page.runtimeErrors, []);
  console.log('OK: outro tema com as mesmas posições, três idiomas e tela estreita.');
} finally {
  await page?.close();
  await rm(folder, { recursive: true, force: true });
}
