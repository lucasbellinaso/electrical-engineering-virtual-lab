import assert from 'node:assert/strict';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { launchPage } from './lib/browser-page.mjs';

let page;
try {
  page = await launchPage({ shots: process.env.SHOTS });
  const { ev } = page;
  await page.size(1440, 940);
  await page.navigate('/experiments/lecture-l2/?example=sistemas-arquivos');
  await page.wait(() => ev("document.querySelectorAll('#slide-list li').length === 3"), 'Editor');
  const offered = () => ev("[...document.querySelectorAll('#context-bar [data-context]')].map(x => x.dataset.context)");
  const click = selector => ev(`document.querySelector(${JSON.stringify(selector)}).click()`);
  // What is drawn on the slide for the selected shape.
  const drawn = expression => ev(`(() => { const svg = document.querySelector('.stage-object[data-selected] [data-shape] svg'); const first = svg.firstElementChild; return ${expression}; })()`);
  const fill = () => drawn('first.style.fill');
  const choose = (context, value) => { return click(`#context-bar [data-context="${context}"]`).then(() => click(`.context-menu [data-value="${value}"]`)); };
  const top = () => ev("Math.round(document.querySelector('#sheet').getBoundingClientRect().top)");
  const before = await top();

  await click('#add-shape');
  await click('.shape-gallery [data-choice="rectangle"]');
  await page.wait(() => ev("!!document.querySelector('#context-bar [data-context=\"fill\"]')"), 'Barra da forma');
  assert.equal(await top(), before, 'o slide não se move ao selecionar');
  assert.deepEqual(await offered(), ['painter', 'stroke', 'fill', 'stroke-width', 'stroke-style', 'opacity', 'appear', 'order-front', 'order-forward', 'order-backward', 'order-back']);
  await choose('fill', 'accent');
  assert.equal(await fill(), 'var(--lecture-accent)');
  assert.equal(await ev("document.activeElement.dataset.context"), 'fill');
  assert.equal(await ev("!!document.querySelector('.floating')"), false);
  await choose('stroke-width', '8');
  assert.equal(await drawn("first.getAttribute('stroke-width')"), '8');
  await choose('stroke-style', 'dashed');
  assert.ok(await drawn("first.getAttribute('stroke-dasharray') || first.style.strokeDasharray"));
  await choose('opacity', '0.5');
  assert.equal(await drawn('svg.style.opacity'), '0.5');
  await click('#context-bar [data-context="fill"]');
  if (page.shot && process.env.SHOTS) await page.shot('barra-forma');
  await click('#context-bar [data-context="fill"]');
  assert.equal(await ev("!!document.querySelector('.floating')"), false, 'o mesmo botão fecha');
  await click('#undo');
  assert.equal(await drawn('svg.style.opacity'), '1');
  console.log('OK: a forma oferece cor, preenchimento, traço e opacidade desenhados, um passo do histórico por escolha, sem mover o slide.');

  await click('#add-arrow');
  await click('.shape-gallery [data-choice="arrow"]');
  await page.wait(() => ev("!!document.querySelector('#context-bar [data-context=\"arrow-end\"]')"), 'Barra da seta');
  assert.equal((await offered()).includes('fill'), false);
  await choose('arrow-start', 'dot');
  assert.equal(await ev(`document.querySelector('#object-properties [data-choice="arrow-start"] [data-value="dot"]').getAttribute('aria-pressed')`), 'true');
  console.log('OK: a linha oferece as pontas e não o preenchimento.');

  await click('#add-code');
  await page.wait(() => ev("!!document.querySelector('#context-bar [data-context=\"language\"]')"), 'Barra do código');
  await ev("(() => { const x = document.querySelector('#context-bar [data-context=\"language\"]'); x.value = 'python'; x.dispatchEvent(new Event('change', { bubbles: true })); })()");
  assert.equal(await ev("document.querySelector('.stage-object[data-selected] pre').dataset.language"), 'python');
  assert.equal(await ev("document.querySelector('[data-field=\"language\"]').value"), 'python');

  await click('#add-text');
  await page.wait(() => ev("!!document.querySelector('#context-bar')"), 'Caixa');
  if (await ev("['box', 'text'].includes(document.querySelector('#toolbar').dataset.writing)")) {
    await ev("document.activeElement.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }))");
  }
  await page.wait(() => ev("!!document.querySelector('#context-bar [data-context=\"align-right\"]')"), 'Barra do texto');
  await click('#context-bar [data-context="align-right"]');
  assert.equal(await ev("document.querySelector('#context-bar [data-context=\"align-right\"]').getAttribute('aria-pressed')"), 'true');
  await ev("(() => { const x = document.querySelector('#context-bar [data-context=\"size\"]'); x.value = '32'; x.dispatchEvent(new Event('change', { bubbles: true })); })()");
  assert.equal(await ev("document.querySelector('#context-bar [data-context=\"size\"]').value"), '32');
  if (process.env.SHOTS) await page.shot('barra-texto');
  console.log('OK: código e texto têm a sua barra, com os mesmos valores das propriedades.');

  // Real keys and a real mouse, from here on.
  await page.size(1440, 940);
  const codes = { Enter: 13, Escape: 27, ArrowRight: 39, ArrowDown: 40 };
  const press = async (key, modifiers = 0) => {
    for (const type of ['keyDown', 'keyUp']) await page.cdp('Input.dispatchKeyEvent', { type, key, code: key, windowsVirtualKeyCode: codes[key], modifiers, ...(key === 'Enter' && type === 'keyDown' ? { text: '\r' } : {}) });
  };
  const mouse = async (selector, modifiers = 0) => {
    const at = await ev(`(() => { const r = document.querySelector(${JSON.stringify(selector)}).getBoundingClientRect(); return { x: r.x + Math.min(30, r.width / 2), y: r.y + r.height / 2 }; })()`);
    for (const type of ['mousePressed', 'mouseReleased']) await page.cdp('Input.dispatchMouseEvent', { type, ...at, button: 'left', buttons: type === 'mousePressed' ? 1 : 0, clickCount: 1, modifiers });
  };
  const focused = () => ev('document.activeElement.dataset.context ?? document.activeElement.dataset.value ?? document.activeElement.type');

  // The question of leaving the lesson without saving would stop the check.
  await ev('window.confirm = () => true');
  await click('#new-lesson');
  const place = (x, y) => ev(`(() => { for (const [key, value] of [['x', ${x}], ['y', ${y}]]) { const input = document.querySelector('#object-properties [data-field="' + key + '"]'); input.value = value; input.dispatchEvent(new Event('change', { bubbles: true })); } })()`);
  await click('#add-shape');
  await click('.shape-gallery [data-choice="rectangle"]');
  await place(60, 60);
  const shapeId = await ev("document.querySelector('.stage-object[data-selected]').dataset.object");
  await ev("document.querySelector('#context-bar [data-context=\"fill\"]').focus()");
  await press('Enter');
  assert.equal(await focused(), 'none', 'o menu abre no valor atual');
  await press('ArrowRight');
  await press('Enter');
  assert.equal(await fill(), 'var(--lecture-background)');
  assert.equal(await focused(), 'fill', 'o foco volta ao botão');
  await press('Enter');
  for (let i = 0; i < 4 && await focused() !== 'color'; i++) await press('ArrowDown');
  assert.equal(await focused(), 'color', 'a cor livre é alcançada pelo teclado');
  await ev("(() => { const x = document.activeElement; x.value = '#228844'; x.dispatchEvent(new Event('change', { bubbles: true })); })()");
  assert.equal(await fill(), 'rgb(34, 136, 68)');
  assert.equal(await ev("document.querySelector('#context-bar [data-context=\"fill\"]').title.endsWith(': #228844')"), true);
  await mouse('#context-bar [data-context="stroke-width"]');
  await mouse('.context-menu [data-value="12"]');
  assert.equal(await drawn("first.getAttribute('stroke-width')"), '12');
  console.log('OK: menus por teclado e por mouse, com o foco de volta, e a cor livre.');

  await click('#add-text');
  await press('Escape');
  await ev("document.querySelector('#context-bar [data-context=\"align-center\"]').focus()");
  await press('Enter');
  assert.equal(await focused(), 'align-center', 'o foco fica no botão depois de refazer a barra');
  await ev("(() => { const x = document.querySelector('#context-bar [data-context=\"size\"]'); x.focus(); x.value = '24'; x.dispatchEvent(new Event('change', { bubbles: true })); })()");
  assert.equal(await focused(), 'size');

  // Two objects: the order applies to both.
  await place(60, 320);
  const textId = await ev("document.querySelector('.stage-object[data-selected]').dataset.object");
  await mouse(`.stage-object[data-object="${shapeId}"]`, 8);
  await page.wait(() => ev("document.querySelectorAll('.stage-object[data-selected]').length === 2"), 'Dois objetos');
  // Whether `a` is drawn over `b`: by its layer and, in the same layer, by coming later.
  const over = (a, b) => ev(`(() => { const [a, b] = ['${a}', '${b}'].map(id => document.querySelector('.stage-object[data-object="' + id + '"]'));
    const by = Number(a.style.zIndex) - Number(b.style.zIndex); return by ? by > 0 : !!(b.compareDocumentPosition(a) & 4); })()`);
  assert.deepEqual((await offered()).filter(name => !name.startsWith('order-')), ['align']);
  await click('#add-shape');
  await click('.shape-gallery [data-choice="rectangle"]');
  await place(220, 60);
  const topId = await ev("document.querySelector('.stage-object[data-selected]').dataset.object");
  await ev("document.querySelector('#context-bar [data-context=\"order-back\"]').focus()");
  await press('Enter');
  assert.match(await focused(), /^order-(front|forward)$/, 'com o botão desativado, o foco vai a outro de ordem');
  assert.equal(await over(shapeId, topId), true);
  await ev(`document.querySelector('.stage-object[data-object="${topId}"]').focus()`);
  await mouse(`.stage-object[data-object="${shapeId}"]`);
  await mouse(`.stage-object[data-object="${textId}"]`, 8);
  await page.wait(() => ev("document.querySelectorAll('.stage-object[data-selected]').length === 2"), 'Dois objetos');
  await click('#context-bar [data-context="order-back"]');
  assert.deepEqual([await over(topId, shapeId), await over(topId, textId)], [true, true], 'os dois vão para trás juntos');
  console.log('OK: foco mantido e ordem de vários objetos.');

  // A cell of a table takes the alignment alone.
  await click('#new-lesson');
  await mouse('#add-table');
  await mouse('.table-grid > [data-rows="3"][data-columns="3"]');
  await press('Escape');
  const table = '.stage-object[data-selected] table';
  await mouse(`${table} tbody tr:nth-child(1) > td:nth-child(2)`);
  await page.wait(() => ev("!!document.querySelector('[data-cell-selected]')"), 'Célula');
  await click('#context-bar [data-context="align-right"]');
  assert.equal(await ev(`[...document.querySelectorAll('${table} th, ${table} td')].filter(x => getComputedStyle(x).textAlign === 'right').length`), 1);
  console.log('OK: a célula escolhida é alinhada sozinha.');

  // An image has the crop.
  const data = await ev("(() => { const c = document.createElement('canvas'); c.width = 80; c.height = 40; c.getContext('2d').fillRect(0, 0, 40, 40); return c.toDataURL('image/png').split(',')[1]; })()");
  const folder = await mkdtemp(join(tmpdir(), 'lecture-bar-'));
  await writeFile(join(folder, 'foto.png'), Buffer.from(data, 'base64'));
  const { root } = await page.cdp('DOM.getDocument');
  const { nodeId } = await page.cdp('DOM.querySelector', { nodeId: root.nodeId, selector: '#image-file' });
  await page.cdp('DOM.setFileInputFiles', { nodeId, files: [join(folder, 'foto.png')] });
  await page.wait(() => ev("!!document.querySelector('#context-bar [data-context=\"crop\"]')"), 'Recorte na barra');
  await click('#context-bar [data-context="crop"]');
  assert.equal(await ev("!!document.querySelector('dialog[open]')"), true);
  await press('Escape');
  await rm(folder, { recursive: true, force: true });
  console.log('OK: a imagem abre o recorte pela barra.');

  // A narrow window: the bar rolls with the wheel and with the focus, and no button is cut in height.
  await page.size(960, 800);
  await page.size(910, 800);
  await click('#add-text');
  await press('Escape');
  const overflow = () => ev("(() => { const b = document.querySelector('#context-bar'); return [b.scrollWidth - b.clientWidth, b.scrollLeft]; })()");
  assert.ok((await overflow())[0] > 0, 'a barra do texto não cabe a 910 px');
  const box = await ev("(() => { const r = document.querySelector('#context-bar').getBoundingClientRect(); return { x: r.x + 20, y: r.y + 10 }; })()");
  await page.cdp('Input.dispatchMouseEvent', { type: 'mouseWheel', ...box, deltaX: 0, deltaY: 120 });
  await page.wait(async () => (await overflow())[1] > 0, 'Rolagem com a roda');
  await ev("document.querySelector('#context-bar [data-context=\"order-back\"]').focus()");
  assert.equal(await ev("(() => { const [b, x] = [document.querySelector('#context-bar'), document.activeElement].map(e => e.getBoundingClientRect()); return x.right <= b.right + 1 && x.top >= b.top && x.bottom <= b.bottom; })()"), true);
  console.log('OK: em janela estreita a barra rola e os botões ficam inteiros.');

  await page.size(390, 800);
  assert.equal(await ev("getComputedStyle(document.querySelector('#context-bar')).display"), 'none');
  assert.deepEqual(page.runtimeErrors, []);
  console.log('OK: em tela estreita ficam as propriedades, sem erros.');
} finally {
  await page?.close();
}
