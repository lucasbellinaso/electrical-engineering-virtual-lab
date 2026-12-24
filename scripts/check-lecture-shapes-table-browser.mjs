// Gallery of shapes and tables, with the mouse, the finger and the keyboard of a person.
import assert from 'node:assert/strict';
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { launchPage } from './lib/browser-page.mjs';

const artifacts = fileURLToPath(new URL('../artifacts/', import.meta.url));
await mkdir(artifacts, { recursive: true });
const folder = await mkdtemp(join(artifacts, 'lecture-shapes-table-'));
const [ALT, CTRL, SHIFT] = [1, 2, 8];
let page;
try {
  page = await launchPage({ shots: process.env.SHOTS });
  const { ev } = page;
  await page.cdp('Page.setDownloadBehavior', { behavior: 'allow', downloadPath: folder });
  await page.size(1366, 900);
  await page.navigate('/experiments/lecture-l2/');
  await page.wait(() => ev("document.querySelectorAll('#slide-list li').length === 1 && !!document.querySelector('#add-table .tool-icon')"), 'Editor');
  await ev('window.confirm = () => true');
  const language = value => ev(`(() => { const x = document.querySelector('#language'); x.value = '${value}'; x.dispatchEvent(new Event('change', { bubbles: true })); })()`);
  await language('pt-BR');

  const settle = () => ev('new Promise(done => requestAnimationFrame(() => requestAnimationFrame(done)))');
  const rect = selector => ev(`(() => { const r = document.querySelector(${JSON.stringify(selector)}).getBoundingClientRect(); return { x: r.x, y: r.y, width: r.width, height: r.height, right: r.right, bottom: r.bottom }; })()`);
  const center = async selector => { const r = await rect(selector); return { x: r.x + r.width / 2, y: r.y + r.height / 2 }; };
  const spot = async (x, y) => { const r = await rect('#sheet'); return { x: r.x + x * r.width / 960, y: r.y + y * r.width / 960 }; };
  const event = (type, at, button = 'left', clickCount = 1, modifiers = 0) => page.cdp('Input.dispatchMouseEvent', { type, ...at, modifiers, clickCount, button, buttons: type === 'mouseReleased' ? 0 : button === 'right' ? 2 : 1 });
  const hover = async at => { await page.cdp('Input.dispatchMouseEvent', { type: 'mouseMoved', ...(typeof at === 'string' ? await center(at) : at), button: 'none', buttons: 0 }); await settle(); };
  const mouse = async (at, { button = 'left', clicks = 1, modifiers = 0 } = {}) => {
    if (typeof at === 'string') { await ev(`document.querySelector(${JSON.stringify(at)}).scrollIntoView({ block: 'nearest' })`); at = await center(at); }
    await hover(at);
    for (let count = 1; count <= clicks; count++) {
      await event('mousePressed', at, button, count, modifiers);
      await page.sleep(90);
      await event('mouseReleased', at, button, count, modifiers);
    }
    await settle();
  };
  const drag = async (from, dx, dy, hold, modifiers = 0) => {
    const k = (await rect('#sheet')).width / 960;
    if (typeof from === 'string') from = await center(from);
    await hover(from);
    await event('mousePressed', from, 'left', 1, modifiers);
    await page.sleep(90);
    for (const part of [.3, .7, 1]) await event('mouseMoved', { x: from.x + dx * k * part, y: from.y + dy * k * part }, 'left', 1, modifiers);
    if (hold) await hold();
    await event('mouseReleased', { x: from.x + dx * k, y: from.y + dy * k }, 'left', 1, modifiers);
    await settle();
  };
  const codes = { Escape: 27, Enter: 13, Tab: 9, Delete: 46, End: 35, Home: 36, ArrowUp: 38, ArrowDown: 40, ArrowLeft: 37, ArrowRight: 39 };
  const press = async (key, modifiers = 0) => {
    const text = key === 'Enter' ? '\r' : undefined;
    for (const type of [text ? 'keyDown' : 'rawKeyDown', 'keyUp']) {
      await page.cdp('Input.dispatchKeyEvent', { type, key, code: key.length === 1 ? `Key${key.toUpperCase()}` : key, windowsVirtualKeyCode: codes[key] ?? key.toUpperCase().charCodeAt(0), modifiers, ...(text && type === 'keyDown' ? { text } : {}) });
    }
    await settle();
  };
  const type = async text => { for (const character of text) await page.cdp('Input.dispatchKeyEvent', { type: 'char', text: character }); await settle(); };
  const set = (name, value, kind = 'change') => ev(`(() => { const x = document.querySelector('[data-field="${name}"]'); x.value = '${value}'; x.dispatchEvent(new Event('${kind}', { bubbles: true })); })()`);
  const css = (selector, name) => ev(`getComputedStyle(document.querySelector(${JSON.stringify(selector)})).getPropertyValue('${name}')`);
  const undo = () => mouse('#undo');
  const count = selector => ev(`document.querySelectorAll(${JSON.stringify(selector)}).length`);
  const focused = () => ev('document.activeElement.id || document.activeElement.dataset.object || document.activeElement.className');
  const near = (value, expected, message, tolerance = 1) => assert.ok(Math.abs(value - expected) <= tolerance, `${message}: ${value}, esperado ${expected}`);
  const errors = () => page.runtimeErrors.filter(text => !text.includes('favicon.ico'));
  const free = async () => { await mouse('#add-blank'); };

  // Gallery of shapes: below the button, in groups, with a name for each one.
  await free();
  await mouse('#add-shape');
  const [button, panel] = [await rect('#add-shape'), await rect('.shape-gallery')];
  assert.ok(panel.y >= button.bottom - 1 && panel.x <= button.right && panel.right >= button.x, 'A galeria abre abaixo do botão');
  assert.equal(await ev("document.querySelector('#add-shape').getAttribute('aria-expanded')"), 'true');
  assert.deepEqual(await ev("[...document.querySelectorAll('.shape-row')].map(x => [x.getAttribute('aria-label'), x.children.length])"), [['Básicas', 4], ['Quadriláteros', 5], ['Triângulos', 8], ['Setas em bloco', 15], ['Linhas e conectores', 3]]);
  const names = await ev("[...document.querySelectorAll('.shape-choice')].map(x => x.getAttribute('aria-label'))");
  assert.equal(new Set(names).size, names.length);
  for (const name of ['Retângulo', 'Retângulo com cantos arredondados', 'Círculo', 'Losango', 'Triângulo: para cima', 'Seta em bloco: para baixo e à esquerda']) assert.ok(names.includes(name), name);
  assert.equal(await css('.shape-choice svg > [data-hit]', 'stroke'), 'none');
  await page.shot('formas-galeria');
  // The button closes it, and so do Escape and a click outside.
  await mouse('#add-shape');
  assert.deepEqual([await count('.shape-gallery'), await count('.stage-object')], [0, 0]);
  await mouse('#add-shape'); await press('Escape');
  assert.deepEqual([await count('.shape-gallery'), await focused()], [0, 'add-shape']);
  // Only with the keyboard: Enter, arrows, Enter.
  await press('Enter');
  await press('ArrowDown'); await press('ArrowRight');
  assert.equal(await ev('document.activeElement.dataset.choice'), 'parallelogram-right');
  await press('Home'); await press('ArrowRight'); await press('Enter');
  assert.deepEqual([await focused(), await ev("document.querySelector('[data-object=\"forma-1\"] [data-shape]').dataset.cornerRadius")], ['forma-1', '16']);
  await undo();
  assert.equal(await count('.stage-object'), 0, 'Um passo de desfazer');

  // Every shape of the gallery, with one click each, in a grid.
  const all = await (async () => { await mouse('#add-shape'); const list = await ev("[...document.querySelectorAll('.shape-choice')].map(x => x.dataset.choice)"); await press('Escape'); return list; })();
  const placed = [];
  for (const [index, id] of all.entries()) {
    await mouse('#add-shape');
    await mouse(`[data-choice="${id}"]`);
    const own = await ev("document.querySelector('.stage-object[data-selected]').dataset.object");
    placed.push(own);
    const line = own.startsWith('seta');
    for (const [name, value] of [['width', line ? 110 : 116], ['height', line ? 16 : 76], ['x', 10 + index % 7 * 126], ['y', 4 + Math.floor(index / 7) * 84]]) await set(name, value);
    if (!line) { await set('fill', index % 3 ? 'surface' : 'accent'); await set('text-1', `${index + 1}`, 'input'); }
  }
  assert.equal(new Set(placed).size, all.length);
  // Each label is inside its shape, whatever the shape.
  const outside = () => ev(`[...document.querySelectorAll('.stage-object .shape-label')].filter(label => {
    const shape = label.parentElement.querySelector(':scope > svg > [data-hit]'), r = label.getBoundingClientRect(), m = shape.getScreenCTM().inverse();
    return shape.isPointInFill && [[r.x + 2, r.y + r.height * .3], [r.right - 2, r.y + r.height * .3], [r.x + 2, r.bottom - r.height * .3], [r.right - 2, r.bottom - r.height * .3]]
      .some(([x, y]) => !shape.isPointInFill(new DOMPoint(x, y).matrixTransform(m)));
  }).map(label => label.textContent)`);
  assert.deepEqual(await outside(), []);
  await page.shot('formas-todas');
  console.log(`OK: galeria com ${all.length} formas, por mouse e teclado, com nome, texto dentro da forma e um passo de desfazer.`);

  // Shift and Ctrl, as in the drawings of the Canvas.
  await free();
  const field = async name => Number(await ev(`document.querySelector('[data-field="${name}"]').value`));
  const own = async () => [await field('x'), await field('y'), await field('width'), await field('height')];
  await mouse('#add-shape'); await mouse('[data-choice="ellipse"]');
  await drag('.selection [data-resize="se"]', 90, 12, null, SHIFT);
  assert.equal(await field('width'), await field('height'), 'Shift: círculo');
  assert.ok(await field('width') > 260);
  await undo();
  await drag('.selection [data-resize="s"]', 0, 43, null, SHIFT | ALT);
  assert.equal(await field('width'), await field('height'), 'Shift em um lado');
  await undo();
  // Ctrl: the sides go to multiples of 10 from the corner of the slide, where the rulers have their zero.
  const zero = await ev("(() => { const s = document.querySelector('#sheet').getBoundingClientRect(), b = document.querySelector('#blocks').getBoundingClientRect(), k = s.width / 960; return [(b.x - s.x) / k, (b.y - s.y) / k]; })()");
  const inGrid = (values, message) => values.forEach(value => near(Math.abs(value - Math.round(value / 10) * 10), 0, `${message} (${values})`, .05));
  const edge = await (async () => { const r = await rect('.selection'); return { x: r.x + r.width * .25, y: r.y }; })();
  await drag(edge, 37, 26, null, CTRL | ALT);
  let [x, y, width, height] = await own();
  inGrid([x + zero[0], y + zero[1]], 'Ctrl ao mover');
  assert.equal(await count('.s-ctx'), 0, 'Ctrl e arrastar não abre o menu');
  await undo();
  await drag('.selection [data-resize="se"]', 33, 27, null, CTRL | ALT);
  [x, y, width, height] = await own();
  inGrid([x + width + zero[0], y + height + zero[1]], 'Ctrl ao redimensionar');
  await undo();
  // On a Mac, Ctrl with the button opens the menu: nothing is dragged then.
  const before0 = await own();
  const middle = await center('.selection [data-resize="se"]');
  await hover(middle);
  await event('mousePressed', middle, 'left', 1, CTRL);
  await ev(`document.elementFromPoint(${middle.x}, ${middle.y}).dispatchEvent(new PointerEvent('contextmenu', { bubbles: true, cancelable: true, ctrlKey: true, button: 0, clientX: ${middle.x}, clientY: ${middle.y}, pointerType: 'mouse' }))`);
  await event('mouseMoved', { x: middle.x + 60, y: middle.y + 60 }, 'left', 1, CTRL);
  await event('mouseReleased', { x: middle.x + 60, y: middle.y + 60 }, 'left', 1, CTRL);
  await press('Escape');
  assert.deepEqual(await own(), before0);
  // The end of an arrow: eight directions with Shift, the grid with Ctrl.
  await mouse('#add-arrow');
  for (const [dx, dy, expected] of [[-110, 97, 'right-down'], [-10, 13, 'right'], [-215, 120, 'down'], [-120, -80, 'right-up']]) {
    await drag('.selection [data-end]', dx, dy, null, SHIFT | ALT);
    const [, , w, h] = await own();
    assert.equal(await ev("document.querySelector('.stage-object[data-selected] [data-shape]').dataset.direction ?? 'right'"), expected);
    if (expected.includes('-')) near(w, h, `45 graus, ${expected}`, .05);
    if (expected === 'right-down') await page.shot('seta-45');
    await undo();
  }
  await drag('.selection [data-end]', -33, 58, null, CTRL | ALT);
  [x, y, width, height] = await own();
  inGrid([x + width + zero[0], y + height + zero[1]], 'Ctrl na ponta');
  assert.deepEqual(errors(), []);
  console.log('OK: Shift deixa a forma quadrada e a seta em 45 graus, e Ctrl usa a grade do slide, sem abrir o menu.');

  // One block arrow: text with a double click, resize, turn, colors and another shape.
  await free();
  await mouse('#add-shape'); await mouse('[data-choice="block-arrow-right"]');
  const arrow = '[data-object^="forma-"][data-selected]';
  const inside = await center(arrow);
  await mouse(inside, { clicks: 2 });
  await page.wait(() => ev("document.activeElement.classList.contains('rich-edit')"), 'Texto da seta aberto');
  await type('Energia');
  await press('Escape');
  const path = () => ev("document.querySelector('.stage-object[data-selected] svg > path').getAttribute('d')");
  const before = await path();
  await drag('.selection [data-resize="se"]', 100, 40);
  assert.notEqual(await path(), before);
  near(await ev("document.querySelector('[data-field=\"width\"]').value"), 280, 'Largura', 4);
  await undo();
  assert.equal(await path(), before);
  await drag('.selection [data-rotate]', 160, 120);
  assert.notEqual(await ev("document.querySelector('[data-field=\"rotation\"]').value"), '0');
  await undo();
  await set('fill', 'accent'); await set('stroke', 'heading');
  // Opacity is dragged from 0 to 100%: the steps of one drag are one step of the history.
  const opacity = () => ev("[document.querySelector('[data-field=\"opacity\"]').type, document.querySelector('[data-field=\"opacity\"] ~ .range-value').textContent, document.querySelector('.stage-object[data-selected] svg').style.opacity]");
  await set('opacity', '70', 'input'); await set('opacity', '40', 'input'); await set('opacity', '40');
  assert.deepEqual(await opacity(), ['range', '40%', '0.4']);
  await page.shot('forma-opacidade');
  await mouse('#undo');
  assert.deepEqual(await opacity(), ['range', '100%', '1']);
  await mouse('#redo');
  assert.deepEqual(await opacity(), ['range', '40%', '0.4']);
  await set('opacity', '100', 'input'); await set('opacity', '100');
  assert.equal(await css('.stage-object[data-selected] .shape-label', 'color'), await css('#sheet', 'background-color'));
  await set('direction', 'left');
  assert.match(await path(), /^M (?!1\.5 )/);
  await set('shape', 'double-arrow');
  assert.deepEqual(await ev("(() => { const { dataset } = document.querySelector('.stage-object[data-selected] [data-shape]'); return [dataset.shape, dataset.direction ?? null, dataset.fill]; })()"), ['double-arrow', null, 'accent']);
  assert.deepEqual(await ev("[...document.querySelector('[data-field=\"direction\"]').options].map(x => x.text)"), ['horizontal', 'vertical']);
  await set('shape', 'triangle');
  assert.equal(await ev("document.querySelector('.stage-object[data-selected] .shape-label').textContent"), 'Energia');
  // Outside the triangle but in its box, the click goes to what is below. The text opens only inside.
  const box = await rect('.stage-object[data-selected]');
  assert.equal(await ev(`document.elementFromPoint(${box.x + 6}, ${box.y + 6}).closest('[data-object]')`), null);
  await undo(); await undo();
  // The connector is still there, with its own button.
  await mouse('#add-arrow');
  assert.deepEqual(await ev("(() => { const { dataset } = document.querySelector('.stage-object[data-selected] [data-shape]'); return [dataset.shape, !!document.querySelector('.selection [data-end]:not([hidden])')]; })()"), ['arrow', true]);
  // From the right button, where the menu was.
  const at = await spot(700, 420);
  await mouse(at, { button: 'right' });
  await mouse('.s-ctx [data-id="shape"]');
  const near2 = await rect('.shape-gallery');
  assert.ok(near2.x <= at.x + 1 && near2.right >= at.x - 1, 'Galeria no lugar do menu');
  await mouse('[data-choice="diamond"]');
  assert.equal(await count('[data-shape="diamond"]'), 1);
  assert.deepEqual(errors(), []);
  console.log('OK: seta em bloco com texto, tamanho, giro, cores, direção e troca de forma; conector mantido; galeria no botão direito.');

  // Table: the size is chosen with the mouse over the grid.
  await mouse('#choose-layout'); await mouse('.layout-choice[data-layout="title-content"]');
  await mouse('#add-table');
  await hover('.table-grid > [data-rows="3"][data-columns="4"]');
  assert.deepEqual([await ev("document.querySelector('.table-size .floating-title').textContent"), await count('.table-grid > [data-inside]')], ['3 linhas × 4 colunas', 12]);
  await page.shot('tabela-grade');
  await mouse('.table-grid > [data-rows="3"][data-columns="4"]');
  const table = '.stage-object[data-selected] table';
  const cell = (row, column) => `${table} tr:nth-child(${row < 1 ? 1 : row}) > :nth-child(${column})`;
  const texts = () => ev(`[...document.querySelectorAll('${table} tr')].map(row => [...row.cells].map(x => x.textContent).join('|'))`);
  assert.deepEqual([await count(`${table} thead th`), await count(`${table} tbody td`)], [4, 8]);
  // The first cell is open. Tab goes on, and Shift+Tab goes back.
  assert.equal(await ev("document.activeElement.classList.contains('rich-edit')"), true);
  assert.equal(await count('.rich-bar [data-list]'), 0, 'Uma célula não tem listas');
  for (const word of ['Grandeza', 'Símbolo', 'Valor', 'Unidade', 'Tensão', '$V$', '12', 'V', 'Corrente', '$I$', '2', 'A']) { await type(word); if (word !== 'A') await press('Tab'); }
  assert.equal((await texts())[2].split('|')[0], 'Corrente');
  await press('Tab', SHIFT); await type('2,0');
  await press('Tab');
  // After the last cell, a new row, which is one step of the history.
  await press('Tab');
  assert.equal((await texts()).length, 4);
  await type('Potência');
  await press('Escape');
  assert.deepEqual([(await texts())[3], (await texts())[2].split('|')[2]], ['Potência|||', '2,0']);
  await undo();
  assert.equal((await texts())[3], '|||');
  await undo();
  assert.equal((await texts()).length, 3);
  await mouse('#redo'); await mouse('#redo');
  console.log('OK: tabela pelo tamanho na grade, Tab entre as células e linha nova no fim.');

  // Format: fill of a row, alignment of a column, marks in a cell and borders.
  await mouse(`${table} tbody tr:nth-child(1) > td:nth-child(3)`);
  await page.shot('tabela-painel');
  await set('table-part', 'row');
  await set('table-fill', 'accent');
  assert.deepEqual(await ev(`[...document.querySelectorAll('${table} tbody tr:nth-child(1) > td')].map(x => x.dataset.fill)`), Array(4).fill('accent'));
  assert.equal(await css(`${table} tbody tr:nth-child(1) > td`, 'color'), await css('#sheet', 'background-color'));
  await undo();
  assert.equal(await count(`${table} [data-fill]`), 0, 'A linha é um passo');
  await set('table-fill', 'custom');
  await set('table-fill-custom', '#ffe08a', 'input');
  assert.equal(await css(`${table} tbody tr:nth-child(1) > td`, 'background-color'), 'rgb(255, 224, 138)');
  await set('table-part', 'column');
  await mouse('#object-properties [data-align-choice="right"]');
  assert.equal(await count(`${table} [data-align="right"]`), 4);
  await set('table-part', 'cell');
  await mouse(`${table} tbody tr:nth-child(2) > td:nth-child(1)`, { clicks: 2 });
  await press('a', CTRL); await press('b', CTRL);
  assert.equal(await count(`${table} td strong`), 1);
  // With the text open, the properties answer to the first click.
  await mouse('[data-table="menu-row-below"]');
  assert.equal((await texts()).length, 5);
  assert.equal(await count('.rich-edit:not([hidden]) p, .rich-layer:not([hidden])'), 0);
  await mouse('[data-table="menu-row-delete"]');
  assert.equal((await texts()).length, 4);
  await mouse('[data-field="table-heading"]');
  assert.deepEqual([await count(`${table} thead`), await count(`${table} td`)], [0, 16]);
  await mouse('[data-field="table-heading"]');
  assert.equal(await count(`${table} thead th[scope="col"]`), 4);
  const widths = side => ev(`['${table} thead th:first-child', '${table} tbody td:first-child'].map(x => getComputedStyle(document.querySelector(x)).getPropertyValue('border-${side}-width'))`);
  await set('table-borders', 'horizontal');
  assert.deepEqual([await widths('left'), await widths('top')], [['0px', '0px'], ['1px', '1px']]);
  await set('table-borders', 'none');
  assert.deepEqual([await widths('left'), await widths('top')], [['0px', '0px'], ['0px', '0px']]);
  await set('table-borders', 'rules'); await set('table-stroke', 'text'); await set('table-stroke-width', '2');
  assert.deepEqual([await css(`${table} thead`, 'border-bottom-width'), await css(table, 'border-top-color')], ['2px', await css('#sheet', 'color')]);

  // Columns: dragged by the line between them, with one step; Escape gives up.
  const sizes = () => ev(`[...document.querySelectorAll('${table} thead th')].map(x => x.offsetWidth)`);
  await mouse(`${table} tbody tr:nth-child(1) > td:nth-child(1)`);
  const start = await sizes();
  // Not at the middle of the line, where it can cross the one of a row.
  const line = async index => { const r = await rect(`.table-grip[data-axis="x"][data-index="${index}"]`); return { x: r.x + r.width / 2, y: r.y + 14 }; };
  await drag(await line(0), 80, 0, () => page.shot('tabela-coluna'));
  const moved = await sizes();
  near(moved[0], start[0] + 80, 'Primeira coluna', 4); near(moved[1], start[1] - 80, 'Segunda coluna', 4); near(moved[3], start[3], 'Última coluna', 2);
  await undo();
  assert.equal(await ev(`document.querySelector('${table}').dataset.columns ?? null`), null);
  await drag(await line(0), 80, 0, () => press('Escape'));
  assert.deepEqual([await sizes(), await count(`${table} colgroup`)], [start, 0]);
  await drag(await line(0), -900, 0);
  near((await sizes())[0], 24, 'Largura mínima', 2);
  await mouse('[data-table="table-equal"]');
  const equal = await sizes();
  assert.ok(Math.max(...equal) - Math.min(...equal) <= 1, equal.join());
  await set('table-width', '40');
  const wide = await sizes();
  near(wide[0] / wide.reduce((a, b) => a + b), .4, 'Largura pelo teclado', .01);
  // Another column keeps the total.
  await mouse('[data-table="menu-column-right"]');
  assert.equal((await ev(`document.querySelector('${table}').dataset.columns`)).split(' ').length, 5);
  await undo();
  assert.deepEqual(errors(), []);
  console.log('OK: cor de fundo, alinhamento, texto, cabeçalho, bordas, linhas e larguras, com um passo em cada ação.');

  // Several cells: with the mouse, with Shift and a click, and with Shift and the arrows. The format is for all of them.
  const chosen = () => ev(`[...document.querySelectorAll('${table} [data-cell-selected]')].map(x => x.textContent.replace(/\\s+/g, ' ').trim())`);
  const body = (row, column) => `${table} tbody tr:nth-child(${row}) > :nth-child(${column})`;
  const across = async (from, to, hold) => { const [a, b] = [await center(from), await center(to)]; const k = (await rect('#sheet')).width / 960; await drag(a, (b.x - a.x) / k, (b.y - a.y) / k, hold); };
  const place = await own();
  await across(body(1, 3), body(2, 4), () => page.shot('tabela-selecao'));
  assert.deepEqual(await chosen(), ['12', 'V', '2,0', 'A']);
  assert.deepEqual(await own(), place, 'Arrastar células não move a tabela');
  assert.equal(await ev("document.querySelector('[data-field=\"table-part\"]').selectedOptions[0].text"), '4 células selecionadas');
  assert.equal(await count('#object-properties [data-cell-input]'), 0);
  await mouse(body(2, 1)); await mouse(body(3, 3), { modifiers: SHIFT });
  assert.equal((await chosen()).length, 6);
  await mouse(body(1, 1));
  await press('ArrowRight', SHIFT); await press('ArrowDown', SHIFT);
  assert.equal((await chosen()).length, 4);
  await press('ArrowLeft', SHIFT);
  assert.equal((await chosen()).length, 2);
  await press('ArrowRight');
  assert.equal((await chosen()).length, 1);
  await mouse(body(3, 2)); await mouse(body(3, 4), { modifiers: SHIFT });
  await set('table-fill', 'surface');
  await mouse('#object-properties [data-align-choice="center"]');
  await set('table-fill', 'theme');
  await undo();
  assert.deepEqual(await ev(`[...document.querySelectorAll('${table} tbody tr:nth-child(3) > td')].map(x => [x.dataset.fill ?? '', x.dataset.align ?? ''])`), [['', ''], ['surface', 'center'], ['surface', 'center'], ['surface', 'center']]);
  assert.equal((await chosen()).length, 3, 'A seleção continua depois de formatar');

  // Merge: the texts stay, one below the other. One step to undo, and split gives the cells back.
  const structure = () => ev(`[...document.querySelectorAll('${table} tr')].map(row => [...row.cells].map(x => (x.textContent || '-') + (x.colSpan > 1 ? 'c' + x.colSpan : '') + (x.rowSpan > 1 ? 'r' + x.rowSpan : '')).join('|'))`);
  const original = await structure();
  await across(body(1, 3), body(2, 4));
  await mouse('[data-table="menu-cells-join"]');
  assert.equal((await structure())[1].split('|').at(-1), '12V2,0Ac2r2');
  assert.equal(await count(`${body(1, 3)} br`), 3);
  assert.equal((await chosen()).length, 1);
  await undo();
  assert.deepEqual(await structure(), original, 'Um passo de desfazer');
  await mouse('#redo');
  // From the right button, over the chosen cells: across the heading it is not possible.
  await across(`${table} thead th:nth-child(1)`, body(1, 1));
  assert.equal(await ev("document.querySelector('[data-table=\"menu-cells-join\"]').disabled"), true);
  await across(body(2, 1), body(3, 1));
  await mouse(body(3, 1), { button: 'right' });
  assert.equal((await chosen()).length, 2, 'O botão direito mantém a seleção');
  await page.shot('tabela-menu');
  await mouse('.s-ctx [data-id="cells-join"]');
  assert.match((await structure())[2], /^CorrentePotênciar2/);
  // A joined cell crossed by a new row or column grows, and it comes whole to a selection.
  await mouse(body(1, 1));
  await mouse('[data-table="menu-row-below"]');
  assert.match((await structure())[1], /c2r3$/);
  await undo();
  await mouse(`${table} thead th:nth-child(3)`);
  await mouse('[data-table="menu-column-right"]');
  assert.match((await structure())[1], /c3r2$/);
  await mouse('[data-table="menu-column-delete"]');
  assert.match((await structure())[1], /c2r2$/);
  await undo(); await undo();
  await across(body(1, 2), `${table} tbody tr:nth-child(1) > td:nth-child(3)`);
  assert.equal((await chosen()).length, 3);
  // Tab goes by the cells that exist.
  await mouse(body(1, 2), { clicks: 2 });
  await press('Tab');
  assert.equal(await ev(`document.querySelector('${table} [data-cell-selected]').rowSpan`), 2);
  await press('Tab'); await press('Tab');
  assert.equal((await chosen())[0], 'I');
  await press('Escape');
  // The line between two columns is not over the joined cell that hides it.
  const joined = await rect(`${table} [rowspan="2"][colspan="2"]`);
  assert.equal(await ev(`(() => { const at = [...document.querySelectorAll('.table-grip[data-axis="x"][data-index="2"]')].map(x => x.getBoundingClientRect()); return at.some(r => r.y < ${joined.y + joined.height / 2} && r.bottom > ${joined.y + joined.height / 2}); })()`), false);
  const wides = await sizes();
  await drag(await line(2), 40, 0);
  near((await sizes())[2], wides[2] + 40, 'Coluna sob a mesclagem', 4);
  await undo();
  console.log('OK: várias células por mouse, Shift e setas; mesclar e desfazer com os textos, linhas, colunas e Tab.');

  // Heights: of a row by its line, of the table by its border, and in the properties. The text is never cut.
  const rowsNow = () => ev(`[...document.querySelectorAll('${table} tr')].map(x => x.offsetHeight)`);
  const start2 = await rowsNow();
  await mouse(`${table} thead th:nth-child(1)`);
  await drag('.table-grip[data-axis="y"][data-index="1"]', 0, 48, () => page.shot('tabela-linha'));
  let now = await rowsNow();
  near(now[1], start2[1] + 48, 'Altura da linha', 4); near(now[0], start2[0], 'Outra linha', 1);
  await undo();
  assert.deepEqual(await rowsNow(), start2);
  await drag('.table-grip[data-axis="y"][data-index="0"]', 0, -300);
  near((await rowsNow())[0], start2[0], 'O texto cabe', 1);
  await set('table-height', '80');
  near((await rowsNow())[0], 80, 'Altura no painel', 1);
  const full = await field('height');
  await drag('.selection [data-resize="s"]', 0, 100, null, ALT);
  near(await field('height'), full + 100, 'Altura da tabela', 3);
  now = await rowsNow();
  assert.ok(now[0] > 90 && now[1] > start2[1], now.join());
  near(await ev(`document.querySelector('.selection').offsetHeight`), await field('height'), 'Contorno na tabela', 1);
  await drag('.selection [data-resize="s"]', 0, -900, null, ALT);
  assert.equal(await ev(`[...document.querySelectorAll('${table} :is(th, td)')].every(x => x.scrollHeight <= x.offsetHeight + 1)`), true, 'Nenhum texto cortado');
  await undo();
  assert.deepEqual(await rowsNow(), now);
  // The top moves and the bottom stays.
  const low = (await rect('.selection')).bottom;
  await drag('.selection [data-resize="n"]', 0, 30, null, ALT);
  near((await rect('.selection')).bottom, low, 'Lado de baixo fixo', 1.5);
  await undo();
  await mouse(body(1, 1));
  for (const [name, side] of [['valign-top', 'top'], ['valign-bottom', 'bottom']]) {
    await mouse(`[data-table="${name}"]`);
    assert.equal(await css(body(1, 1), 'vertical-align'), side);
    // The text that is open is in the same place.
    const text = () => ev(`(() => { const range = document.createRange(), x = document.querySelector('.rich-edit').textContent ? document.querySelector('.rich-edit') : document.querySelector('${body(1, 1)}'); range.selectNodeContents(x); return range.getBoundingClientRect().y; })()`);
    const seen = await text();
    await mouse(body(1, 1), { clicks: 2 });
    near(await text(), seen, `Texto aberto, ${side}`, 1.5);
    await press('Escape');
  }
  await page.shot('tabela-editor');
  // Delete takes the text of the chosen cells, and the whole table only when it is what is chosen.
  await mouse(body(1, 1)); await press('Delete');
  assert.match((await structure())[1], /^-/);
  await undo();
  await mouse(body(1, 1));
  await press('Escape');
  assert.equal((await chosen()).length, 0);
  await press('Delete');
  assert.equal(await count('#blocks table'), 0);
  await undo();
  await mouse('#blocks tbody td');
  assert.deepEqual(errors(), []);
  console.log('OK: altura das linhas e da tabela, alinhamento vertical e Delete.');

  // Saved, presented, printed and opened again with the same look.
  const look = scope => ev(`(() => {
    const sheet = document.querySelector('${scope}'), origin = sheet.getBoundingClientRect(), k = origin.width / 960;
    return [...sheet.querySelectorAll('table :is(th, td)')].map(x => { const r = x.getBoundingClientRect(), s = getComputedStyle(x);
      return [Math.round((r.x - origin.x) / k), Math.round((r.y - origin.y) / k), Math.round(r.width / k), Math.round(r.height / k), x.colSpan, x.rowSpan, s.backgroundColor, s.color, s.textAlign, s.verticalAlign, s.borderTopWidth]; });
  })()`);
  await mouse(await spot(930, 520));
  await page.wait(() => ev("[...document.querySelectorAll('#blocks code[data-math]')].every(x => 'drawn' in x.dataset)"), 'Equações');
  const inEditor = await look('#sheet');
  const same = (actual, message) => {
    assert.equal(actual.length, inEditor.length, message);
    actual.forEach((values, index) => values.forEach((value, part) => {
      if (typeof value === 'number') near(value, inEditor[index][part], `${message}, célula ${index}`, 1.5);
      else assert.equal(value, inEditor[index][part], `${message}, célula ${index}`);
    }));
  };
  await mouse('#present');
  await page.wait(() => ev("!!document.querySelector('#presentation iframe')?.contentDocument.querySelector('section:not([hidden]) table')"), 'Apresentação no editor');
  await page.sleep(200);
  await page.shot('tabela-apresentacao');
  assert.equal(await ev("document.querySelector('#presentation iframe').contentDocument.querySelectorAll('section:not([hidden]) col').length"), 4);
  await mouse(await ev("(() => { const f = document.querySelector('#presentation iframe'), a = f.getBoundingClientRect(), r = f.contentDocument.querySelector('[data-back]').getBoundingClientRect(); return { x: a.x + r.x + r.width / 2, y: a.y + r.y + r.height / 2 }; })()"));
  await mouse('#save-lesson');
  const file = join(folder, 'aula.html');
  const saved = await page.wait(() => readFile(file, 'utf8'), 'Aula salva');
  assert.doesNotMatch(/<main[\s\S]*<\/main>/.exec(saved)[0], / style=|<svg|<colgroup/);
  assert.match(saved, /<table data-area="content" data-borders="rules" data-columns="[\d. ]+" data-layout[^>]* data-stroke="text" data-stroke-width="2"/);
  await page.cdp('Page.navigate', { url: pathToFileURL(file).href });
  await page.wait(() => ev("location.protocol === 'file:' && !!document.querySelector('.lecture-bar')"), 'Apresentação');
  const go = async id => { await ev(`location.hash = '${id}'`); await settle(); await settle(); };
  await go(await ev("document.querySelector('table').closest('section').id"));
  same(await look('section:not([hidden]) .sheet'), 'Arquivo');
  await go(await ev("document.querySelector('[data-shape]').closest('section').id"));
  assert.equal(await count('section:not([hidden]) [data-shape] > svg'), all.length);
  await page.shot('formas-apresentacao');
  assert.deepEqual(errors(), [], 'Sem violação da CSP');
  const { data } = await page.cdp('Page.printToPDF', { preferCSSPageSize: true, printBackground: true });
  const pdf = Buffer.from(data, 'base64');
  assert.equal((pdf.toString('latin1').match(/\/Type\s*\/Page\b/g) ?? []).length, 5);
  if (process.env.SHOTS) await writeFile(join(process.env.SHOTS, 'formas-tabela.pdf'), pdf);

  await page.navigate('/experiments/lecture-l2/');
  await page.wait(() => ev("document.querySelectorAll('#slide-list li').length === 1 && !!document.querySelector('#add-table .tool-icon')"), 'Editor');
  const { root } = await page.cdp('DOM.getDocument');
  const { nodeId } = await page.cdp('DOM.querySelector', { nodeId: root.nodeId, selector: '#lesson-file' });
  await page.cdp('DOM.setFileInputFiles', { nodeId, files: [file] });
  await page.wait(() => ev("document.querySelectorAll('#slide-list li').length > 3"), 'Aula reaberta');
  await mouse('#slide-list li:last-child button');
  await page.wait(() => ev("[...document.querySelectorAll('#blocks code[data-math]')].every(x => 'drawn' in x.dataset)"), 'Equações');
  same(await look('#sheet'), 'Reabertura');
  console.log('OK: mesma tabela e mesmas formas na apresentação, no arquivo, no PDF e na reabertura, sob a CSP.');

  // The keyboard chooses the size too.
  await mouse('#add-blank');
  await ev("document.querySelector('#add-table').focus()");
  await press('Enter');
  await press('ArrowRight'); await press('ArrowDown'); await press('ArrowDown'); await press('Enter');
  assert.deepEqual([await count(`${table} tr`), await count(`${table} thead th`), await count('#blocks table')], [3, 2, 1]);
  await press('Escape');
  await press('Enter');
  assert.equal(await ev("document.activeElement.classList.contains('rich-edit')"), true, 'Enter na tabela escreve na célula');
  await press('Escape');

  // Width of the toolbar: nothing is cut between the compact layout and a tablet.
  for (const width of [901, 930, 960, 961, 1010, 1011, 1024, 1140, 1190, 1191, 1280]) {
    await page.size(width, 768);
    await settle();
    const wide = await ev("[document.documentElement.scrollWidth, Math.max(...[...document.querySelectorAll('#toolbar .tool')].map(x => x.getBoundingClientRect().right)), document.querySelector('#toolbar').scrollWidth - document.querySelector('#toolbar').clientWidth]");
    assert.ok(wide[0] <= width && wide[1] <= width && wide[2] <= 0, `Barra em ${width} px: ${wide}`);
    if (width === 901) await page.shot('barra-901');
  }

  // Phone: from the menu to insert, with the finger that goes over the grid.
  await page.size(390, 844, true);
  await page.cdp('Emulation.setTouchEmulationEnabled', { enabled: true });
  await settle();
  const touch = (type, at) => page.cdp('Input.dispatchTouchEvent', { type, touchPoints: at ? [at] : [] });
  const tap = async selector => { await ev(`document.querySelector(${JSON.stringify(selector)}).scrollIntoView({ block: 'nearest' })`); await touch('touchStart', await center(selector)); await page.sleep(90); await touch('touchEnd'); await page.sleep(60); await settle(); };
  await tap('#insert-menu'); await tap('#add-shape');
  const sheet = await rect('.shape-gallery');
  assert.ok(sheet.x >= 0 && sheet.right <= 390 && sheet.bottom <= 844, JSON.stringify(sheet));
  assert.equal(await ev("document.querySelector('#insert-menu').getAttribute('aria-expanded')"), 'false');
  await page.shot('formas-celular');
  await tap('[data-choice="diamond"]');
  assert.equal(await count('#blocks [data-shape="diamond"]'), 1);
  const tables = await count('#blocks table');
  await tap('#insert-menu'); await tap('#add-table');
  const grid = await rect('.table-size');
  assert.ok(grid.x >= 0 && grid.right <= 390, JSON.stringify(grid));
  await touch('touchStart', await center('.table-grid > [data-rows="1"][data-columns="1"]'));
  await page.sleep(90);
  await touch('touchMove', await center('.table-grid > [data-rows="2"][data-columns="2"]'));
  await touch('touchMove', await center('.table-grid > [data-rows="4"][data-columns="3"]'));
  await page.sleep(60); await settle();
  assert.equal(await ev("document.querySelector('.table-size .floating-title').textContent"), '4 linhas × 3 colunas');
  await page.shot('tabela-celular');
  await touch('touchEnd');
  await page.sleep(60); await settle();
  assert.deepEqual([await count('#blocks table'), await count(`${table} :is(th, td)`)], [tables + 1, 12]);
  // Several cells with the finger: the handle in the corner of the chosen one.
  await press('Escape');
  await tap('#toggle-inspector');
  await ev(`document.querySelector('${table}').scrollIntoView({ block: 'center' })`);
  await tap(`${table} tbody tr:nth-child(1) > td:nth-child(1)`);
  await tap('#toggle-inspector');
  await touch('touchStart', await center('.cell-handle'));
  await page.sleep(90);
  await touch('touchMove', await center(`${table} tbody tr:nth-child(1) > td:nth-child(2)`));
  await touch('touchMove', await center(`${table} tbody tr:nth-child(2) > td:nth-child(2)`));
  await page.sleep(60); await settle();
  await page.shot('tabela-selecao-celular');
  await touch('touchEnd');
  await page.sleep(60); await settle();
  assert.equal(await count(`${table} [data-cell-selected]`), 4, 'Seleção com o dedo');
  for (const value of ['en', 'es']) {
    await language(value);
    await tap('#insert-menu'); await tap('#add-shape');
    assert.ok((await ev("[...document.querySelectorAll('.shape-choice, .shape-group')].map(x => x.getAttribute('aria-label') ?? x.textContent)")).every(name => name.trim() && !name.includes('undefined')), value);
    await press('Escape');
  }
  assert.deepEqual(errors(), []);
  console.log('OK: tamanho pelo teclado e pelo toque, barra de 901 a 1280 px, celular e três idiomas.');
} finally {
  await page?.close();
  await rm(folder, { recursive: true, force: true });
}
