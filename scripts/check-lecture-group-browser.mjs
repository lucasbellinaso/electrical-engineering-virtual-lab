// Selection of several objects and groups in EEVL Lecture: pointer, keyboard, menus, panel, file and touch.
import assert from 'node:assert/strict';
import { mkdir, mkdtemp, readdir, readFile, rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { launchPage } from './lib/browser-page.mjs';

const artifacts = fileURLToPath(new URL('../artifacts/', import.meta.url));
await mkdir(artifacts, { recursive: true });
const folder = await mkdtemp(join(artifacts, 'lecture-group-'));
const single = process.env.EDITOR_FILE ? pathToFileURL(process.env.EDITOR_FILE).href : null;
const SHIFT = 8, CTRL = 2, ALT = 1;
let page;
try {
  page = await launchPage({ shots: process.env.SHOTS });
  const { ev } = page;
  await page.size(1440, 940);
  await page.cdp('Page.setDownloadBehavior', { behavior: 'allow', downloadPath: folder });
  const open = async (query = '') => {
    await page.cdp('Page.navigate', { url: 'about:blank' });
    if (single) await page.cdp('Page.navigate', { url: single + query });
    else await page.navigate(`/experiments/lecture-l2/${query}`);
    await page.wait(() => ev(`document.querySelectorAll('#slide-list li').length === ${query ? 3 : 1}`), 'Editor');
    await ev(`window.confirm = () => true; { const add = window.addEventListener; window.addEventListener = (type, ...rest) => { if (type !== 'beforeunload') add.call(window, type, ...rest); }; }
      window.violations = []; document.addEventListener('securitypolicyviolation', event => window.violations.push(event.violatedDirective))`);
    await set('#language', 'pt-BR');
  };
  const set = (selector, value, type = 'change') => ev(`(() => { const x = document.querySelector(${JSON.stringify(selector)}); x.value = ${JSON.stringify(String(value))}; x.dispatchEvent(new Event(${JSON.stringify(type)}, { bubbles: true })); })()`);
  const place = async values => { for (const [name, value] of Object.entries(values)) await set(`[data-field="${name}"]`, value); };
  const click = selector => ev(`document.querySelector(${JSON.stringify(selector)}).click()`);
  const settle = () => ev('new Promise(done => requestAnimationFrame(() => requestAnimationFrame(done)))');
  const rect = selector => ev(`(() => { const r = document.querySelector(${JSON.stringify(selector)}).getBoundingClientRect(); return { x: r.x, y: r.y, width: r.width, height: r.height }; })()`);
  const center = async selector => { const r = await rect(selector); return { x: r.x + r.width / 2, y: r.y + r.height / 2 }; };
  const scale = async () => (await rect('#sheet')).width / 960;
  const spot = async (x, y) => { const [r, k] = [await rect('#sheet'), await scale()]; return { x: r.x + x * k, y: r.y + y * k }; };
  const mouse = (type, at, modifiers = 0, clickCount = 1, button = 'left') => page.cdp('Input.dispatchMouseEvent', { type, ...at, modifiers, clickCount, button, buttons: type === 'mouseReleased' ? 0 : button === 'right' ? 2 : 1 });
  const tap = async (at, modifiers = 0, times = 1) => {
    if (typeof at === 'string') at = await center(at);
    for (let count = 1; count <= times; count++) { await mouse('mousePressed', at, modifiers, count); await mouse('mouseReleased', at, modifiers, count); }
    await settle();
  };
  const drag = async (from, dx, dy, { modifiers = 0, hold } = {}) => {
    if (typeof from === 'string') from = await center(from);
    const k = await scale();
    const to = part => ({ x: from.x + dx * k * part, y: from.y + dy * k * part });
    await mouse('mousePressed', from, modifiers);
    for (const part of [.3, .7, 1]) await mouse('mouseMoved', to(part), modifiers);
    if (hold) await hold();
    await mouse('mouseReleased', to(1), modifiers);
    await settle();
  };
  const codes = { Delete: 46, Escape: 27, ArrowRight: 39, ArrowDown: 40, Enter: 13, Tab: 9 };
  const press = async (key, modifiers = 0, commands) => {
    for (const type of ['rawKeyDown', 'keyUp']) await page.cdp('Input.dispatchKeyEvent', { type, key, code: key.length === 1 ? `Key${key.toUpperCase()}` : key, windowsVirtualKeyCode: codes[key] ?? key.toUpperCase().charCodeAt(0), modifiers, ...(commands && type === 'rawKeyDown' ? { commands } : {}) });
    await settle();
  };
  const at = id => `[data-object="${id}"]`;
  const selected = () => ev("[...document.querySelectorAll('#sheet [data-selected]')].map(x => x.dataset.object).sort().join(' ')");
  const box = id => ev(`(() => { const x = document.querySelector('[data-object="${id}"]'); return [x.offsetLeft, x.offsetTop, x.offsetWidth, x.offsetHeight].join(' '); })()`);
  const boxes = async (...ids) => { const found = []; for (const id of ids) found.push(await box(id)); return found; };
  const objects = () => ev("[...document.querySelectorAll('#blocks .stage-object:not(.object-ghost, [data-placeholder])')].map(x => x.dataset.object).join(' ')");
  const grips = () => ev("[...document.querySelectorAll('.selection .grip')].filter(x => x.offsetWidth).map(x => x.dataset.resize ?? Object.keys(x.dataset)[0]).sort().join(' ')");
  const menuAt = async target => {
    const point = typeof target === 'string' ? await center(target) : target;
    await mouse('mousePressed', point, 0, 1, 'right'); await page.sleep(90); await mouse('mouseReleased', point, 0, 1, 'right');
    return ev("[...document.querySelectorAll('.s-ctx [data-id]')].map(x => x.dataset.id + (x.hasAttribute('aria-disabled') ? '-' : ''))");
  };
  const choose = async id => { const point = await center(`.s-ctx [data-id="${id}"]`); await mouse('mousePressed', point); await page.sleep(90); await mouse('mouseReleased', point); await settle(); };
  const undo = () => press('z', CTRL);
  const shape = async values => { await click('#add-shape'); await click('[data-choice="rectangle"]'); await set('[data-field="fill"]', 'surface'); await place(values); };
  // A blank slide: the coordinates of the objects start at (43, 38).
  const board = async () => {
    await open();
    await click('#add-blank');
    await shape({ x: 57, y: 62, width: 100, height: 60 });
    await shape({ x: 257, y: 62, width: 100, height: 60 });
    await shape({ x: 457, y: 262, width: 100, height: 60 });
    await tap(await spot(800, 60));
  };
  const START = ['57 62 100 60', '257 62 100 60', '457 262 100 60'];
  const [A, B, C] = ['forma-1', 'forma-2', 'forma-3'];

  await board();
  assert.deepEqual([await selected(), await boxes(A, B, C)], ['', START]);
  await tap(at(A));
  await tap(at(B), SHIFT);
  assert.equal(await selected(), `${A} ${B}`);
  assert.equal(await grips(), 'ne nw se sw');
  await tap(at(A), SHIFT);
  assert.equal(await selected(), B, 'Shift+clique também tira');
  await tap(at(A), SHIFT);
  // Drag by one of them; the box of both follows the guides, and it is one step of the history.
  await drag(at(B), 40, 20, { modifiers: ALT, hold: () => page.shot('grupo-arraste') });
  assert.deepEqual([await boxes(A, B, C), await selected()], [['97 82 100 60', '297 82 100 60', START[2]], `${A} ${B}`]);
  await undo();
  assert.deepEqual(await boxes(A, B, C), START);
  await drag(at(A), 40, 7, { modifiers: ALT | SHIFT });
  assert.deepEqual(await boxes(A, B), ['97 62 100 60', '297 62 100 60'], 'Shift mantém a horizontal');
  await undo();
  // The grid is of the slide: the left of the box goes to a multiple of 10, and the distance between them stays.
  await drag(at(A), 14, 15, { modifiers: ALT | CTRL });
  assert.deepEqual(await boxes(A, B), ['67 72 100 60', '267 72 100 60'], 'Ctrl usa a grade do slide');
  await undo();
  await drag(at(A), 60, 60, { modifiers: ALT, hold: () => press('Escape') });
  assert.deepEqual([await boxes(A, B, C), await selected()], [START, `${A} ${B}`]);
  await press('ArrowRight', SHIFT);
  await press('ArrowDown');
  assert.deepEqual(await boxes(A, B, C), ['69 63 100 60', '269 63 100 60', START[2]]);
  await undo(); await undo();
  assert.deepEqual(await boxes(A, B, C), START);
  await tap(at(A));
  assert.equal(await selected(), A, 'Um clique em um dos selecionados fica só com ele');
  console.log('OK: Shift+clique, arraste, Shift, Ctrl, Escape e setas em vários objetos, com um passo para cada ação.');

  // Rectangle from an empty place. The line has both ends inside, and a frame around the rectangle stays.
  await tap(await spot(800, 60));
  await drag(await spot(60, 60), 380, 200, { hold: () => page.shot('grupo-retangulo') });
  assert.equal(await selected(), `${A} ${B}`);
  assert.equal(await ev("document.querySelector('.marquee')"), null);
  await drag(await spot(480, 280), 200, 150, { modifiers: SHIFT });
  assert.equal(await selected(), `${A} ${B} ${C}`);
  await drag(await spot(700, 60), 50, 50);
  assert.equal(await selected(), '', 'Retângulo vazio tira a seleção');
  await drag(await spot(60, 60), 380, 200, { hold: () => press('Escape') });
  assert.equal(await selected(), '');
  await press('a', CTRL);
  assert.deepEqual([await selected(), await ev('document.activeElement.dataset.object')], [`${A} ${B} ${C}`, A]);
  await press('Delete');
  assert.equal(await objects(), '');
  await undo();
  assert.equal(await objects(), `${A} ${B} ${C}`);
  await press('a', CTRL);
  await press('d', CTRL);
  assert.deepEqual([await selected(), await boxes('forma-4', 'forma-6')], ['forma-4 forma-5 forma-6', ['73 78 100 60', '473 278 100 60']]);
  await press('x', CTRL, ['cut']);
  assert.equal(await objects(), `${A} ${B} ${C}`);
  await click('#add-blank');
  await ev("document.querySelector('#workspace').focus()");
  await press('v', CTRL, ['paste']);
  assert.equal((await selected()).split(' ').length, 3);
  const [pasted] = (await objects()).split(' ');
  assert.equal(await box(pasted), '73 78 100 60');
  console.log('OK: retângulo de seleção, Ctrl+A, excluir, duplicar, recortar e colar em outro slide.');

  // Groups: menu with icons, keys and panel.
  await board();
  assert.deepEqual((await menuAt(at(A))).filter(id => id.includes('group')), []);
  await press('Escape');
  await tap(at(A)); await tap(at(B), SHIFT);
  assert.deepEqual(await menuAt(at(B)), ['cut', 'copy', 'paste-', 'duplicate', 'delete', 'group', 'front', 'forward', 'backward-', 'back-', 'align', 'center-x', 'center-y', 'show-in-reading', 'properties']);
  const iconsOf = root => ev(`['group', 'ungroup'].map(id => document.querySelector('${root}'.replace('*', id))?.getAttribute('d'))`);
  const icons = await iconsOf('.s-ctx [data-id="*"] .s-ctx-icon path');
  assert.ok(icons[0] && !icons[1], 'Sem grupo, o menu não oferece desagrupar');
  await page.shot('grupo-menu');
  await choose('group');
  assert.ok(await ev("(() => { const x = document.querySelector('.inspector'); return x.scrollWidth <= x.clientWidth; })()"), 'O painel não rola para o lado');
  const drawn = await iconsOf('#object-properties [data-group="*"] path');
  assert.equal(drawn[0], icons[0]);
  assert.ok(drawn[1] && drawn[0] !== drawn[1]);
  assert.deepEqual(await ev("['group', 'ungroup'].map(id => document.querySelector(`#object-properties [data-group=${id}]`).getClientRects().length > 0)"), [false, true], 'No painel, só o que serve');
  await page.shot('grupo-painel');
  await tap(await spot(800, 60));
  await tap(at(A));
  assert.equal(await selected(), `${A} ${B}`, 'Um clique escolhe o grupo');
  await tap(at(A));
  assert.equal(await selected(), A, 'O segundo clique entra no objeto');
  assert.equal(await ev("document.querySelector('.group-edge').hidden"), false);
  await page.shot('grupo-membro');
  await tap(at(B));
  assert.equal(await selected(), B, 'Dentro do grupo, um clique vai de um objeto a outro');
  await drag(at(B), 0, 40, { modifiers: ALT });
  assert.deepEqual([await boxes(A, B), await selected()], [[START[0], '257 102 100 60'], B]);
  await undo();
  await press('Escape');
  assert.equal(await selected(), `${A} ${B}`);
  await tap(at(C));
  await drag(at(A), 40, 40, { modifiers: ALT });
  assert.deepEqual([await boxes(A, B, C), await selected()], [['97 102 100 60', '297 102 100 60', START[2]], `${A} ${B}`], 'A primeira pressão já arrasta o grupo');
  await undo();
  // A double click writes in the object, inside of the group.
  await tap(await spot(800, 60));
  await tap(at(B), 0, 2);
  assert.equal(await ev("document.activeElement.className"), 'rich-edit');
  // While the text is open, Ctrl+A is of the text. A rectangle from an empty place closes it and keeps what was written.
  await press('a', CTRL);
  assert.equal(await ev("document.activeElement.className"), 'rich-edit');
  await page.cdp('Input.insertText', { text: 'dentro' });
  await drag(await spot(700, 400), -250, -120);
  assert.deepEqual([await selected(), await ev("document.querySelector('.rich-edit').offsetWidth")], [C, 0]);
  assert.equal(await ev(`document.querySelector('${at(B)}').innerText.trim()`), 'dentro');
  // One more object: one group, not one inside the other.
  await tap(await spot(800, 60));
  await tap(at(A)); await tap(at(C), SHIFT);
  assert.equal(await selected(), `${A} ${B} ${C}`);
  await press('g', CTRL);
  await tap(await spot(800, 60)); await tap(at(C));
  assert.equal(await selected(), `${A} ${B} ${C}`);
  await press('g', CTRL | SHIFT);
  await tap(await spot(800, 60)); await tap(at(A));
  assert.equal(await selected(), A);
  await undo();
  assert.equal(await selected(), A);
  await tap(await spot(800, 60)); await tap(at(A));
  assert.equal(await selected(), `${A} ${B} ${C}`, 'Desfazer devolve o grupo');
  // Copies of a group are another group. Without all but one of its objects, a group ends.
  await press('d', CTRL);
  await tap(await spot(800, 60)); await tap(at('forma-4'));
  assert.equal(await selected(), 'forma-4 forma-5 forma-6');
  await tap(at('forma-4')); await press('Delete');
  await tap(at('forma-5')); await tap(at('forma-5')); await press('Delete');
  await tap(at('forma-6'));
  assert.equal(await ev("document.querySelector('#object-properties [data-group]')"), null);
  await press('Delete');
  console.log('OK: agrupar e desagrupar no menu, nas teclas e no painel, com os mesmos ícones; clique no grupo e no objeto, edição e cópia.');

  // Resize in proportion, with the opposite corner fixed, by the pointer and by the keyboard.
  await board();
  await tap(at(A)); await tap(at(B), SHIFT); await press('g', CTRL);
  await drag('.selection [data-resize="se"]', 300, 60, { modifiers: ALT });
  assert.deepEqual(await boxes(A, B, C), ['57 62 200 120', '457 62 200 120', START[2]]);
  await undo();
  await drag('.selection [data-resize="nw"]', 75, 15, { modifiers: ALT });
  assert.deepEqual(await boxes(A, B), ['132 77 75 45', '282 77 75 45']);
  await undo();
  await ev("document.querySelector('.selection [data-resize=\"se\"]').focus()");
  await press('ArrowRight', SHIFT);
  assert.deepEqual([await boxes(A, B), await ev('document.activeElement.dataset.resize')], [['57 62 104 62', '265 62 104 62'], 'se']);
  await undo();
  await set('[data-field="x"]', 100);
  assert.deepEqual(await boxes(A, B), ['100 62 100 60', '300 62 100 60']);
  await menuAt(at(A)); await choose('center-x');
  assert.deepEqual(await boxes(A, B), ['287 62 100 60', '487 62 100 60']);
  // Depth: the group passes to the front together.
  // The same order is in the panel, with one button for each step.
  assert.equal(await ev("[...document.querySelectorAll('#object-properties [data-order]')].map(x => x.dataset.order).join()"), 'front,forward,backward,back');
  await menuAt(at(A)); await choose('front');
  const layers = await ev(`['${A}', '${B}', '${C}'].map(id => Number(document.querySelector('[data-object="' + id + '"]').style.zIndex))`);
  assert.ok(layers[0] > layers[2] && layers[1] >= layers[0], layers.join());
  console.log('OK: redimensionamento na proporção, campos X e Y, centralização e ordem do grupo.');

  // A table and a text of the flow. The table in a group is dragged by its cells, and entered to choose them.
  await open('?example=sistemas-arquivos');
  const table = 'mapa-nfs';
  await ev(`document.querySelector('#slide-list [data-slide]:nth-child(1)')`);
  for (let index = 0; index < 3 && !await ev(`!!document.querySelector('${at(table)}')`); index++) await ev(`document.querySelectorAll('#slide-list [data-slide]')[${index}].click()`);
  const cell = `${at(table)} tbody tr:nth-child(2) td:nth-child(2)`;
  await tap(cell);
  await drag(cell, 0, 40);
  assert.equal(await ev("document.querySelectorAll('[data-cell-selected]').length > 1"), true, 'Sozinha, a tabela escolhe células');
  await tap(cell); await tap(`${at(table)} tbody tr:nth-child(1) td:nth-child(2)`, SHIFT);
  assert.equal(await ev("document.querySelectorAll('[data-cell-selected]').length"), 2, 'Shift+clique continua nas células');
  await click('#add-arrow'); await click('[data-choice="arrow"]');
  await place({ x: 700, y: 10, width: 120 });
  await tap(cell, SHIFT);
  assert.equal(await selected(), `${table} seta-1`);
  await press('g', CTRL);
  assert.equal(await ev("document.querySelector('#status').textContent"), '');
  const before = await boxes(table, 'seta-1');
  await drag(cell, 40, 40, { modifiers: ALT });
  const shifted = (value, dx, dy) => value.split(' ').map((n, index) => String(Number(n) + [dx, dy, 0, 0][index])).join(' ');
  assert.deepEqual(await boxes(table, 'seta-1'), before.map(value => shifted(value, 40, 40)));
  await undo();
  await drag('.selection [data-resize="se"]', 0, 60, { modifiers: ALT });
  const grown = (await box(table)).split(' ').map(Number);
  const old = before[0].split(' ').map(Number);
  assert.ok(grown[2] > old[2] && grown[3] > old[3], `${grown} ${old}`);
  await page.shot('grupo-tabela');
  await undo();
  // Made small, the rows stop at their text: the outline of the group follows what is drawn, not only the proportion.
  await drag('.selection [data-resize="se"]', -600, -300, { modifiers: ALT });
  const fit = await ev(`(() => { const r = s => document.querySelector(s).getBoundingClientRect();
    const [t, x, o] = [r('${at(table)} table'), r('${at(table)}'), r('.selection')];
    return { rows: t.bottom - x.bottom, outline: t.bottom - o.bottom, right: t.right - o.right }; })()`);
  assert.ok(fit.rows <= 1 && fit.outline <= 1 && fit.right <= 1, JSON.stringify(fit));
  await undo();
  await tap(cell);
  assert.equal(await selected(), table);
  assert.equal(await ev("document.querySelectorAll('[data-cell-selected]').length"), 1);
  await press('Escape'); await press('Escape');
  assert.equal(await selected(), `${table} seta-1`, 'Escape: célula, tabela e grupo');

  // The title moves with the others, but does not enter a group.
  await press('a', CTRL);
  assert.ok((await selected()).startsWith('@title '));
  await press('g', CTRL);
  assert.equal(await ev("document.querySelector('#status').dataset.error"), 'true');
  const all = (await selected()).split(' ');
  const places = async () => Object.fromEntries(await Promise.all(all.map(async id => { const [r, s] = [await rect(at(id)), await rect('#sheet')]; return [id, [r.x - s.x, r.y - s.y]]; })));
  const [was, k] = [await places(), await scale()];
  await press('ArrowDown', SHIFT);
  const now = await places();
  for (const id of all) assert.ok(Math.abs(now[id][1] - was[id][1] - 12 * k) < 1.6 && Math.abs(now[id][0] - was[id][0]) < .6, `${id}: ${was[id]} ${now[id]}`);
  await undo();
  assert.deepEqual(await places(), was);
  console.log('OK: tabela no grupo, células por dentro, e o título que se move junto sem entrar no grupo.');

  // The group is in the file, and comes back with it. The page of the student does not change.
  await click('#save-lesson');
  const file = join(folder, 'sistemas-arquivos.html');
  await page.wait(async () => (await readFile(file, 'utf8')).includes('</html>'), 'Arquivo');
  const html = await readFile(file, 'utf8');
  assert.equal(html.match(/ data-group="grupo-1"/g).length, 2);
  await page.cdp('Page.navigate', { url: 'about:blank' });
  await open();
  const { root } = await page.cdp('DOM.getDocument');
  const { nodeId } = await page.cdp('DOM.querySelector', { nodeId: root.nodeId, selector: '#lesson-file' });
  await page.cdp('DOM.setFileInputFiles', { nodeId, files: [file] });
  await page.wait(() => ev("document.querySelectorAll('#slide-list li').length === 3"), 'Aula reaberta');
  for (let index = 0; index < 3 && !await ev(`!!document.querySelector('${at(table)}')`); index++) await ev(`document.querySelectorAll('#slide-list [data-slide]')[${index}].click()`);
  await tap(at('seta-1'));
  assert.equal(await selected(), `${table} seta-1`);
  assert.deepEqual(await ev('window.violations'), []);
  console.log('OK: grupo salvo e reaberto, sem violação da CSP.');

  // An object already called "titulo", copied together with the title: the copy of the title has an id of its own.
  await open();
  await shape({ x: 57, y: 162, width: 100, height: 60 });
  // A download of the same name gets a number: the new file is the one that was not there.
  const had = new Set(await readdir(folder));
  await click('#save-lesson');
  let saved = '';
  await page.wait(async () => {
    const found = (await readdir(folder)).find(name => !had.has(name) && name.endsWith('.html'));
    return (saved = found ? await readFile(join(folder, found), 'utf8') : '').includes('</html>');
  }, 'Arquivo');
  assert.ok(saved.includes('id="forma-1"'));
  const named = join(folder, 'titulo.html');
  await writeFile(named, saved.replaceAll('id="forma-1"', 'id="titulo"').replace(' hidden></h2>', '>Assunto</h2>'));
  await open();
  const input = await page.cdp('DOM.getDocument').then(({ root: top }) => page.cdp('DOM.querySelector', { nodeId: top.nodeId, selector: '#lesson-file' }));
  await page.cdp('DOM.setFileInputFiles', { nodeId: input.nodeId, files: [named] });
  await page.wait(() => ev(`!!document.querySelector('${at('titulo')}')`), 'Aula com o objeto "titulo"');
  const count = () => ev("document.querySelectorAll('#blocks .stage-object:not(.object-ghost, [data-placeholder], [data-object=\\\"@title\\\"])').length");
  const own = await count();
  await ev("document.querySelector('#workspace').focus()");
  await press('a', CTRL);
  await press('d', CTRL);
  assert.equal(await count(), own * 2 + 1, 'Duplicar o título com o objeto "titulo"');
  await undo();
  await press('a', CTRL);
  await press('c', CTRL, ['copy']);
  await press('v', CTRL, ['paste']);
  assert.equal(await count(), own * 2 + 1, 'Copiar e colar');
  await undo();
  await press('a', CTRL);
  await press('x', CTRL, ['cut']);
  await press('v', CTRL, ['paste']);
  assert.equal(await count(), own + 1, 'Recortar e colar');
  await undo(); await undo();
  assert.equal(await count(), own);
  console.log('OK: duplicar, copiar, recortar e colar o título junto com um objeto "titulo".');

  // Touch: the first touch chooses, the next drags, and the menu adds more objects.
  await board();
  await page.cdp('Emulation.setTouchEmulationEnabled', { enabled: true, maxTouchPoints: 1 });
  const touch = (type, point) => page.cdp('Input.dispatchTouchEvent', { type, touchPoints: point ? [point] : [] });
  const finger = async (target, dx = 0, dy = 0) => {
    const from = typeof target === 'string' ? await center(target) : target;
    await touch('touchStart', from);
    if (dx || dy) for (const part of [.3, .7, 1]) await touch('touchMove', { x: from.x + dx * part, y: from.y + dy * part });
    // A finger that stops before it leaves: after a fast one, Chrome drops the next touch.
    if (dx || dy) await page.sleep(200);
    await touch('touchEnd');
    await page.sleep(60); await settle();
  };
  await finger(at(A));
  assert.equal(await selected(), A);
  await touch('touchStart', await center(at(A)));
  await page.wait(() => ev("!!document.querySelector('.s-ctx')"), 'Menu por toque longo');
  await touch('touchEnd');
  assert.equal(await ev("!!document.querySelector('.s-ctx [data-id=\"pick-more\"]')"), true);
  await page.sleep(300);
  await finger('.s-ctx [data-id="pick-more"]');
  await finger(at(B));
  await finger(at(C));
  assert.equal(await selected(), `${A} ${B} ${C}`);
  await finger(at(C));
  assert.equal(await selected(), `${A} ${B}`);
  await finger(at(A), 40, 40);
  const moved = await boxes(A, B, C);
  assert.ok(moved[0] !== START[0] && moved[1] !== START[1] && moved[2] === START[2], moved.join());
  await finger(at(C));
  assert.equal(await selected(), C, 'Depois de mover, um toque volta a escolher um só');
  await finger(await spot(800, 60));
  assert.equal(await selected(), '');

  // Narrow screen and languages.
  await tap(at(A)); await tap(at(B), SHIFT);
  await page.size(390, 844, true);
  await page.shot('grupo-celular');
  assert.equal(await ev('document.documentElement.scrollWidth <= innerWidth'), true);
  await page.size(1440, 940);
  for (const [language, words] of [['en', ['Group', 'Ungroup']], ['es', ['Agrupar', 'Desagrupar']]]) {
    await set('#language', language);
    assert.deepEqual(await ev("[...document.querySelectorAll('#object-properties [data-group]')].map(x => x.textContent)"), words);
  }
  assert.deepEqual(page.runtimeErrors, []);
  console.log('OK: toque com seleção de vários pelo menu, celular e três idiomas.');
} catch (error) {
  await page?.shot('grupo-erro');
  throw error;
} finally {
  await page?.close();
  await rm(folder, { recursive: true, force: true });
}
