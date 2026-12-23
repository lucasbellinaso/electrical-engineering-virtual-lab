// Rulers, guides, alignment and notes of the presenter, with the mouse, the finger and the keyboard of a person.
import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { promisify } from 'node:util';
import { launchPage } from './lib/browser-page.mjs';

const artifacts = fileURLToPath(new URL('../artifacts/', import.meta.url));
await mkdir(artifacts, { recursive: true });
const folder = await mkdtemp(join(artifacts, 'lecture-guides-'));
const [ALT, CTRL, SHIFT] = [1, 2, 8];
let page;
try {
  page = await launchPage({ shots: process.env.SHOTS });
  const { ev } = page;
  await page.cdp('Page.setDownloadBehavior', { behavior: 'allow', downloadPath: folder });
  await page.size(1366, 768);
  await page.navigate('/experiments/lecture-l2/');
  const ready = () => page.wait(() => ev("document.querySelectorAll('#slide-list li').length === 1 && !!document.querySelector('.ruler-scale path')"), 'Editor');
  await ready();
  await ev('window.confirm = () => true');
  const language = value => ev(`(() => { const x = document.querySelector('#language'); x.value = '${value}'; x.dispatchEvent(new Event('change', { bubbles: true })); })()`);
  await language('pt-BR');

  const settle = () => ev('new Promise(done => requestAnimationFrame(() => requestAnimationFrame(done)))');
  const rect = selector => ev(`(() => { const r = document.querySelector(${JSON.stringify(selector)}).getBoundingClientRect(); return { x: r.x, y: r.y, width: r.width, height: r.height, right: r.right, bottom: r.bottom }; })()`);
  const center = async selector => { const r = await rect(selector); return { x: r.x + r.width / 2, y: r.y + r.height / 2 }; };
  /** A point of the slide on the screen, from the units of the rulers. */
  const spot = async (x, y) => { const r = await rect('#sheet'); return { x: r.x + x * r.width / 960, y: r.y + y * r.width / 960 }; };
  const event = (type, at, modifiers = 0, button = 'left', clickCount = 1) => page.cdp('Input.dispatchMouseEvent', { type, ...at, modifiers, clickCount, button: type === 'mouseMoved' ? 'none' : button, buttons: type === 'mousePressed' ? button === 'right' ? 2 : 1 : 0 });
  const mouse = async (at, { button = 'left', clicks = 1 } = {}) => {
    if (typeof at === 'string') at = await center(at);
    for (let count = 1; count <= clicks; count++) {
      await event('mousePressed', at, 0, button, count);
      await page.sleep(90);
      await event('mouseReleased', at, 0, button, count);
    }
    await settle();
  };
  const drag = async (from, to, { modifiers = 0, hold } = {}) => {
    if (typeof from === 'string') from = await center(from);
    if (typeof to === 'function') to = to(from);
    await event('mousePressed', from, modifiers);
    await page.sleep(90);
    for (const part of [.3, .7, 1]) await page.cdp('Input.dispatchMouseEvent', { type: 'mouseMoved', x: from.x + (to.x - from.x) * part, y: from.y + (to.y - from.y) * part, modifiers, button: 'left', buttons: 1 });
    if (hold) { await settle(); await hold(); }
    await event('mouseReleased', to, modifiers);
    await settle();
  };
  /** Drags an object or a handle by slide units. */
  const shift = async (from, dx, dy, options) => { const k = (await rect('#sheet')).width / 960; await drag(from, at => ({ x: at.x + dx * k, y: at.y + dy * k }), options); };
  const codes = { Escape: 27, Enter: 13, Tab: 9, Delete: 46, End: 35, Home: 36, ArrowUp: 38, ArrowDown: 40, ArrowLeft: 37, ArrowRight: 39, ContextMenu: 93 };
  const press = async (key, modifiers = 0) => {
    const text = key === 'Enter' ? '\r' : undefined;
    for (const type of [text ? 'keyDown' : 'rawKeyDown', 'keyUp']) {
      await page.cdp('Input.dispatchKeyEvent', { type, key, code: key.length === 1 ? `Key${key.toUpperCase()}` : key, windowsVirtualKeyCode: codes[key] ?? key.toUpperCase().charCodeAt(0), modifiers, ...(text && type === 'keyDown' ? { text } : {}) });
    }
    await settle();
  };
  const type = async text => { for (const character of text) await page.cdp('Input.dispatchKeyEvent', { type: 'char', text: character }); await settle(); };
  const guides = () => ev("[...document.querySelectorAll('.slide-guide')].map(x => x.dataset.guide + x.getAttribute('aria-valuetext'))");
  const lines = () => ev(`(() => { const s = document.querySelector('#sheet').getBoundingClientRect(), k = s.width / 960;
    return [...document.querySelectorAll('.guide')].map(x => { const r = x.getBoundingClientRect(), axis = x.dataset.axis; return axis + Math.round((r[axis] - s[axis]) / k); }).sort(); })()`);
  /** Box of an object in the units of the rulers. */
  const box = id => ev(`(() => { const s = document.querySelector('#sheet').getBoundingClientRect(), k = s.width / 960, r = document.querySelector('[data-object="${id}"]').getBoundingClientRect();
    return { left: (r.x - s.x) / k, top: (r.y - s.y) / k, right: (r.right - s.x) / k, bottom: (r.bottom - s.y) / k }; })()`);
  const near = (value, expected, message, tolerance = .1) => assert.ok(Math.abs(value - expected) <= tolerance, `${message}: ${value}, esperado ${expected}`);
  const canUndo = () => ev("!document.querySelector('#undo').disabled");
  const undo = () => mouse('#undo');
  const redo = () => mouse('#redo');
  const more = async id => { await mouse('#more-menu'); await mouse(`#${id}`); };
  const focused = () => ev('document.activeElement.id || document.activeElement.className');
  const set = (name, value) => ev(`(() => { const x = document.querySelector('[data-field="${name}"]'); x.value = '${value}'; x.dispatchEvent(new Event('change', { bubbles: true })); })()`);
  const setFile = async file => {
    const { root } = await page.cdp('DOM.getDocument');
    const { nodeId } = await page.cdp('DOM.querySelector', { nodeId: root.nodeId, selector: '#lesson-file' });
    await page.cdp('DOM.setFileInputFiles', { nodeId, files: [file] });
  };

  // Rulers: the zero and the numbers are at their places of the slide.
  const numbers = axis => ev(`[...document.querySelectorAll('#ruler-${axis} text')].map(x => Number(x.textContent))`);
  assert.deepEqual((await numbers('x')).slice(0, 3), [0, 50, 100]);
  assert.equal((await numbers('y')).at(-1), 500);
  const aligned = async () => {
    const [scaleX, scaleY, sheet] = [await rect('#ruler-x .ruler-scale'), await rect('#ruler-y .ruler-scale'), await rect('#sheet')];
    near(scaleX.x, sheet.x, 'Zero horizontal', 1);
    near(scaleY.y, sheet.y, 'Zero vertical', 1);
    near(scaleX.width, sheet.width, 'Comprimento horizontal', 2);
    near(scaleY.height, sheet.height, 'Comprimento vertical', 2);
  };
  await aligned();
  await event('mouseMoved', await spot(300, 200));
  await settle();
  const pointer = () => ev("['x', 'y'].map(axis => { const x = document.querySelector(`#ruler-${axis} .ruler-pointer`); return x.hidden ? null : Number(x.dataset.at); })");
  assert.deepEqual(await pointer(), [300, 200]);
  near((await rect('#ruler-x .ruler-pointer')).x, (await spot(300, 0)).x, 'Marca do ponteiro', 1);
  await event('mouseMoved', { x: 700, y: 20 });
  assert.deepEqual(await pointer(), [null, null]);
  // The extension of the selected object, also while it moves.
  await mouse('#add-shape'); await mouse('[data-choice="rectangle"]');
  await set('x', 57); await set('y', 62); await set('width', 200); await set('height', 100);
  await settle();
  const extent = async () => {
    const [x, y, sheet] = [await rect('#ruler-x .ruler-range'), await rect('#ruler-y .ruler-range'), await rect('#sheet')];
    const k = sheet.width / 960;
    return [(x.x - sheet.x) / k, (x.right - sheet.x) / k, (y.y - sheet.y) / k, (y.bottom - sheet.y) / k].map(Math.round);
  };
  assert.deepEqual(await extent(), [100, 300, 100, 200]);
  await shift('.selection [data-resize="e"]', 130, 0, { modifiers: ALT, hold: async () => assert.deepEqual(await extent(), [100, 430, 100, 200]) });
  await page.shot('guias-reguas');
  await undo();
  await mouse(await spot(900, 520));
  assert.equal(await ev("document.querySelector('#ruler-x .ruler-range').hidden"), true);
  console.log('OK: réguas com zero no canto do slide, posição do ponteiro e extensão da seleção.');

  // Guides: each ruler gives the ones that are parallel to it.
  await drag(await center('#ruler-y'), await spot(200, 300), { hold: async () => {
    assert.equal(await ev("document.querySelector('.guide-tip').textContent"), '200');
    await page.shot('guias-criando');
  } });
  assert.deepEqual(await guides(), ['x200']);
  assert.equal(await focused(), 'slide-guide');
  await drag(await center('#ruler-x'), await spot(400, 350));
  assert.deepEqual(await guides(), ['x200', 'y350']);
  await undo();
  assert.deepEqual(await guides(), ['x200'], 'Um desfazer por guia');
  await redo();
  // A click on a ruler makes nothing, and Escape gives up.
  await undo(); await redo();
  await mouse(await center('#ruler-x'));
  await drag(await center('#ruler-y'), await spot(500, 300), { hold: () => press('Escape') });
  assert.deepEqual(await guides(), ['x200', 'y350']);
  // It is moved by its line, over a free part of the slide, and by its mark in the ruler. Near the center it goes to the center.
  await drag(await spot(200, 480), await spot(642, 480));
  assert.deepEqual(await guides(), ['x642', 'y350']);
  const along = async at => ({ x: (await spot(at, 0)).x, y: (await center('#ruler-x')).y });
  await drag('.ruler-guide[data-guide="x"]', await along(484));
  assert.deepEqual(await guides(), ['x480', 'y350']);
  await undo();
  await drag('.ruler-guide[data-guide="x"]', await along(484), { modifiers: ALT });
  assert.deepEqual(await guides(), ['x484', 'y350']);
  await undo();
  await drag('.ruler-guide[data-guide="x"]', await along(484));
  // Back to the ruler, it is removed. One step brings it back.
  await drag(await spot(480, 480), await (async () => ({ x: (await center('#ruler-y')).x, y: (await spot(0, 480)).y }))(), { hold: async () => {
    assert.equal(await ev("document.querySelector('.guide-tip').textContent"), 'Solte para excluir');
  } });
  assert.deepEqual(await guides(), ['y350']);
  await undo();
  assert.deepEqual(await guides(), ['x480', 'y350']);
  await drag(await spot(860, 350), await (async () => ({ x: (await spot(860, 0)).x, y: (await center('#ruler-x')).y }))());
  assert.deepEqual(await guides(), ['x480']);
  await undo();
  // Keyboard.
  await ev("document.querySelector('.slide-guide[data-guide=\"y\"]').focus()");
  await press('ArrowDown'); await press('ArrowUp', SHIFT);
  assert.deepEqual([await guides(), await focused()], [['x480', 'y339'], 'slide-guide']);
  await press('ArrowRight');
  assert.deepEqual(await guides(), ['x480', 'y339']);
  await press('Delete');
  assert.deepEqual([await guides(), await focused(), (await ev("document.querySelectorAll('.stage-object').length")) > 0], [['x480'], 'workspace', true]);
  await undo(); await undo(); await undo();
  assert.deepEqual(await guides(), ['x480', 'y350']);
  console.log('OK: guias criadas, movidas e removidas com o mouse e o teclado, com um passo de desfazer em cada ação.');

  // Menu of the right button on a guide, on a ruler and on the slide.
  const items = () => ev("[...document.querySelectorAll('.s-ctx [data-id]')].map(x => x.dataset.id)");
  const choose = id => mouse(`.s-ctx [data-id="${id}"]`);
  await mouse(await spot(480, 500), { button: 'right' });
  assert.deepEqual(await items(), ['remove-guide', 'add-guide-x', 'add-guide-y', 'clear-guides', 'rulers', 'guides']);
  await page.shot('guias-menu');
  await choose('remove-guide');
  assert.deepEqual(await guides(), ['y350']);
  await mouse('.ruler-guide[data-guide="y"]', { button: 'right' });
  await choose('add-guide-x');
  assert.deepEqual([await guides(), await focused()], [['x480', 'y350'], 'slide-guide']);
  await press('ContextMenu');
  assert.equal((await items())[0], 'remove-guide');
  await press('Escape');
  await mouse(await along(120), { button: 'right' });
  assert.equal((await items())[0], 'add-guide-x');
  await choose('clear-guides');
  assert.deepEqual(await guides(), []);
  await undo();
  // Hidden guides stay in the lesson. They come back when another one is made.
  await mouse(await spot(900, 500), { button: 'right' });
  await choose('guides');
  assert.deepEqual([await guides(), await ev("document.querySelectorAll('.ruler-guide').length")], [[], 0]);
  await drag(await center('#ruler-y'), await spot(700, 300));
  assert.deepEqual(await guides(), ['x480', 'x700', 'y350']);
  await undo();
  // Without the rulers the slide takes their room.
  const width = (await rect('#workspace')).width;
  await more('show-rulers');
  assert.deepEqual([await ev("getComputedStyle(document.querySelector('#ruler-x')).display"), (await rect('#workspace')).width], ['none', width + 20]);
  await more('show-rulers');
  await aligned();
  console.log('OK: menus da guia, da régua e do slide; mostrar e ocultar.');

  // Alignment of an object with the guides, the slide and another object.
  await more('clear-guides');
  await drag(await center('#ruler-y'), await spot(333, 300));
  await drag(await center('#ruler-x'), await spot(300, 411));
  const shape = 'forma-1';
  const fill = () => ev("(() => { const x = document.querySelector('[data-field=\"fill\"]'); x.value = 'surface'; x.dispatchEvent(new Event('change', { bubbles: true })); })()");
  const object = `[data-object="${shape}"]`;
  await mouse(await spot(101, 150));
  await fill();
  await shift(object, 135, 208, { hold: async () => { assert.deepEqual(await lines(), ['x333', 'y411']); await page.shot('guias-encaixe'); } });
  let at = await box(shape);
  near((at.left + at.right) / 2, 333, 'Centro na guia');
  near(at.bottom, 411, 'Lado inferior na guia');
  assert.deepEqual(await lines(), []);
  await undo();
  assert.deepEqual(await extent(), [100, 300, 100, 200]);
  // Alt turns it off, also in the middle of the gesture.
  await shift(object, 135, 208, { modifiers: ALT, hold: async () => assert.deepEqual(await lines(), []) });
  near((await box(shape)).left, 235, 'Alt', 1);
  await undo();
  // The edges and the center of the slide.
  await shift(object, -96, 119, { hold: async () => assert.deepEqual(await lines(), ['x0', 'y270']) });
  at = await box(shape);
  near(at.left, 0, 'Borda esquerda'); near((at.top + at.bottom) / 2, 270, 'Centro vertical');
  await undo();
  await shift(object, 656, 336, { hold: async () => assert.deepEqual(await lines(), ['x960', 'y540']) });
  at = await box(shape);
  near(at.right, 960, 'Borda direita'); near(at.bottom, 540, 'Borda inferior');
  await undo();
  // Resize: the side that moves goes to the guide, and the opposite one stays.
  await shift('.selection [data-resize="se"]', 29, 208, { hold: async () => assert.deepEqual(await lines(), ['x333', 'y411']) });
  at = await box(shape);
  for (const [side, value] of [['left', 100], ['top', 100], ['right', 333], ['bottom', 411]]) near(at[side], value, `Redimensionar: ${side}`);
  await undo();
  await shift('.selection [data-resize="se"]', 29, 208, { modifiers: ALT, hold: async () => assert.deepEqual(await lines(), []) });
  near((await box(shape)).right, 329, 'Redimensionar com Alt', 1);
  await undo();
  // Hidden guides do not attract.
  await more('show-guides');
  await shift('.selection [data-resize="e"]', 29, 0, { hold: async () => assert.deepEqual(await lines(), []) });
  near((await box(shape)).right, 328, 'Guias ocultas');
  await undo();
  await more('show-guides');
  // Another object, and the end of an arrow.
  await mouse('#add-arrow');
  const arrow = await box('seta-1');
  await shift('.selection [data-end]', 302 - arrow.right, 2, { hold: async () => assert.deepEqual(await lines(), [`x300`, `y${Math.round((arrow.top + arrow.bottom) / 2)}`]) });
  near(Math.min((await box('seta-1')).left, 300), (await box('seta-1')).left, 'Ponta da seta');
  near((await box('seta-1')).left, 300, 'Ponta da seta no lado da forma');
  await undo(); await undo();
  assert.deepEqual(page.runtimeErrors.filter(text => !text.includes('favicon.ico')), []);
  console.log('OK: encaixe nas guias, nas bordas e no centro do slide e em outros objetos, ao mover e redimensionar; Alt desliga.');

  // The same guides in every slide. An object over a guide is still at hand.
  await mouse('#add-slide');
  assert.deepEqual(await guides(), ['x333', 'y411']);
  assert.equal(await ev(`(() => { const s = document.querySelector('#sheet').getBoundingClientRect(), k = s.width / 960; return document.elementFromPoint(s.x + 333 * k, s.y + 80 * k).closest('[data-object]')?.dataset.object; })()`), '@title');

  // Notes: one field below the slide, for each slide, and one step of the history for each edit.
  const note = () => ev("document.querySelector('#notes-field').value");
  assert.equal(await ev("document.querySelector('#notes-field').placeholder"), 'Clique para adicionar anotações do apresentador');
  const [sheet, field] = [await rect('#sheet'), await rect('#notes-field')];
  assert.ok(field.y >= sheet.bottom, 'O campo fica abaixo do slide');
  await mouse('#slide-list li:first-child button');
  await mouse('#notes-field');
  await type('Perguntar sobre **RC** e $\\tau$.');
  await press('Enter');
  await type('- primeiro item');
  await press('Enter');
  await type('segundo');
  const written = 'Perguntar sobre **RC** e $\\tau$.\n- primeiro item\n- segundo';
  assert.equal(await note(), written);
  await press('Delete');
  assert.equal(await ev("document.querySelectorAll('.stage-object:not([data-placeholder])').length"), 1, 'As teclas do campo não mexem no slide');
  await undo();
  assert.equal(await note(), '');
  await redo();
  assert.equal(await note(), written);
  // Ctrl+B is of the field.
  await mouse('#notes-field');
  await press('End', CTRL);
  await press('b', CTRL);
  assert.match(await note(), /\*\*[^*]+\*\*$/);
  await undo();
  assert.equal(await note(), written);
  // The slide does not show them. Another slide has its own.
  assert.equal(await ev("document.querySelector('#sheet').textContent.includes('Perguntar') || [...document.querySelectorAll('.thumb')].some(x => x.shadowRoot.textContent.includes('Perguntar'))"), false);
  await mouse('#slide-list li:nth-child(2) button');
  assert.equal(await note(), '');
  await mouse('#notes-field');
  await type('Nota do segundo');
  await mouse('#slide-list li:first-child button');
  assert.equal(await note(), written);
  await page.shot('guias-notas');
  // A copy of the slide takes them.
  await mouse('#slide-list li:first-child button', { button: 'right' });
  await choose('duplicate-slide');
  assert.deepEqual([await ev("document.querySelectorAll('#slide-list li').length"), await note()], [3, written]);
  await mouse('#notes-field');
  await press('End', CTRL);
  await type(' da copia');
  await mouse('#slide-list li:first-child button');
  assert.equal(await note(), written);
  // Special characters go to the field in use.
  await mouse('#notes-field');
  await press('End', CTRL);
  await mouse('#add-symbols');
  await mouse('[data-symbol="Ω"]');
  await press('Escape');
  assert.equal(await note(), `${written}Ω`);
  await undo();
  // Height, with the pointer and with the keyboard, and kept for the next time.
  const before = (await rect('#notes-panel')).height;
  await drag('#split-notes', from => ({ x: from.x, y: from.y - 90 }));
  near((await rect('#notes-panel')).height, before + 90, 'Altura', 1.5);
  await aligned();
  await press('ArrowDown');
  assert.ok((await rect('#notes-panel')).height < before + 90);
  const chosen = (await rect('#notes-panel')).height;
  await more('show-notes');
  assert.equal(await ev("document.querySelector('#notes-panel').hidden"), true);
  await more('show-notes');
  assert.deepEqual([(await rect('#notes-panel')).height, await focused()], [chosen, 'notes-field']);
  console.log('OK: anotações por slide, com um passo de desfazer por edição, cópia com o slide, atalhos e altura ajustável.');

  // The file keeps the guides and the notes. The presentation, the page of the student and the PDF do not show them.
  const hiddenIn = selector => ev(`(() => { const page = ${selector}; const seen = [...page.querySelectorAll('aside, .slide-guide, .slide-guide-line, .ruler, .guide')].filter(x => x.getClientRects().length);
    return !seen.length && !page.body.innerText.includes('Perguntar'); })()`);
  await mouse('#present');
  await page.wait(() => ev("!!document.querySelector('#presentation iframe')?.contentDocument.querySelector('.lecture-bar')"), 'Apresentação');
  assert.equal(await hiddenIn("document.querySelector('#presentation iframe').contentDocument"), true);
  await page.shot('guias-apresentacao');
  await press('Escape');
  await page.wait(() => ev("!document.querySelector('#presentation').open"), 'Volta ao editor');
  await press('s', CTRL);
  const file = join(folder, 'aula.html');
  const saved = await page.wait(() => readFile(file, 'utf8'), 'Aula salva');
  assert.match(saved, /<main[^>]* data-guides-x="333" data-guides-y="411"/);
  assert.equal(saved.match(/<aside data-role="speaker-note" id="nota-\d" hidden>/g).length, 3);
  await page.cdp('Page.navigate', { url: pathToFileURL(file).href });
  await page.wait(() => ev("location.protocol === 'file:' && !!document.querySelector('.lecture-bar')"), 'Arquivo');
  assert.equal(await hiddenIn('document'), true);
  const { data } = await page.cdp('Page.printToPDF', { preferCSSPageSize: true, printBackground: true });
  const pdf = join(folder, 'aula.pdf');
  await writeFile(pdf, Buffer.from(data, 'base64'));
  assert.equal((Buffer.from(data, 'base64').toString('latin1').match(/\/Type\s*\/Page\b/g) ?? []).length, 3);
  const text = await promisify(execFile)('pdftotext', [pdf, '-']).then(({ stdout }) => stdout, error => { if (error.code !== 'ENOENT') throw error; return null; });
  if (text === null) console.log('Aviso: sem pdftotext, o texto do PDF não foi conferido.');
  else assert.doesNotMatch(text, /Perguntar|segundo/);
  if (process.env.SHOTS) await writeFile(join(process.env.SHOTS, 'guias.pdf'), Buffer.from(data, 'base64'));
  assert.deepEqual(page.runtimeErrors.filter(message => !message.includes('favicon.ico')), []);

  await page.navigate('/experiments/lecture-l2/');
  await ready();
  // The height of the notes is of the browser. The guides are of the lesson.
  await ev('window.confirm = () => true');
  near((await rect('#notes-panel')).height, chosen, 'Altura guardada');
  assert.deepEqual(await guides(), []);
  await setFile(file);
  await page.wait(async () => (await guides()).length === 2, 'Aula reaberta');
  assert.deepEqual([await guides(), await note(), await canUndo()], [['x333', 'y411'], written, false]);
  // Several notes in a slide are joined, and a structure without marks waits for a decision.
  const other = join(folder, 'outra.html');
  await writeFile(other, `<main data-eevl-lecture-version="1" lang="pt-BR"><h1>Aula</h1><section id="um"><h2>Um</h2><aside data-role="speaker-note" id="n1" hidden><p>A</p></aside><aside data-role="speaker-note" id="n2" hidden><p>B</p></aside></section>
    <section id="dois"><h2>Dois</h2><aside data-role="speaker-note" id="n3" hidden><ul><li><p>C</p><p>D</p></li></ul></aside></section></main>`);
  await setFile(other);
  await page.wait(async () => await note() === 'A\nB', 'Notas juntas');
  await mouse('#slide-list li:nth-child(2) button');
  assert.deepEqual([await ev("document.querySelector('#notes-field').readOnly"), await ev("document.querySelector('#notes-convert').offsetWidth > 0")], [true, true]);
  await page.shot('guias-notas-estrutura');
  await mouse('#notes-convert');
  await type('!');
  assert.deepEqual([await ev("document.querySelector('#notes-field').readOnly"), await ev("document.querySelector('#notes-convert').offsetWidth > 0")], [false, false]);
  assert.ok(/^C\nD!$|^!C\nD$/.test(await note()));
  console.log('OK: guias e notas no arquivo; fora da apresentação, da página do aluno e do PDF.');

  // Other languages, and no text left without a translation.
  for (const [code, wanted] of [['en', 'Speaker notes'], ['es', 'Notas del orador']]) {
    await language(code);
    assert.deepEqual([await ev("document.querySelector('#notes-field').getAttribute('aria-label')"), await ev("document.querySelector('#show-notes').textContent.trim()")], [wanted, wanted]);
  }
  await language('pt-BR');

  // Without changes the page can be left without a question.
  await setFile(file);
  await page.wait(async () => (await guides()).length === 2 && !await canUndo(), 'Aula sem alterações');

  // Phone: the slide fits whole, the notes are below it and a finger moves a guide.
  await ev("localStorage.removeItem('eevl-lecture-notes'); localStorage.removeItem('eevl-lecture-rulers'); localStorage.removeItem('eevl-lecture-notes-height')");
  await page.cdp('Emulation.setTouchEmulationEnabled', { enabled: true, maxTouchPoints: 1 });
  await page.size(390, 844, true);
  await page.navigate('/experiments/lecture-l2/');
  await page.wait(() => ev("document.querySelectorAll('#slide-list li').length === 1"), 'Editor no celular');
  await setFile(file);
  await page.wait(async () => (await guides()).length === 2, 'Aula no celular');
  await settle();
  const phone = [await rect('#sheet'), await rect('#workspace'), await rect('#notes-panel')];
  assert.ok(phone[0].x >= 0 && phone[0].right <= 390 && phone[0].bottom <= phone[1].bottom && phone[2].y >= phone[1].bottom && phone[2].bottom <= 844, JSON.stringify(phone));
  assert.equal(await ev("(() => { const x = document.querySelector('#workspace'); return x.scrollWidth <= x.clientWidth && x.scrollHeight <= x.clientHeight && document.documentElement.scrollWidth <= innerWidth; })()"), true);
  assert.equal(await ev("getComputedStyle(document.querySelector('#ruler-x')).display"), 'none');
  const touch = (name, point) => page.cdp('Input.dispatchTouchEvent', { type: name, touchPoints: point ? [point] : [] });
  const swipe = async (from, to) => {
    await touch('touchStart', from);
    for (const part of [.3, .7, 1]) await touch('touchMove', { x: from.x + (to.x - from.x) * part, y: from.y + (to.y - from.y) * part });
    await touch('touchEnd');
    await settle();
  };
  // Beside the line, within the reach of a finger.
  const from = await spot(333, 500);
  await swipe({ x: from.x + 6, y: from.y }, await spot(600, 500));
  assert.equal((await guides())[0], 'x600');
  await ev("document.querySelector('#show-rulers').click()");
  await settle();
  await aligned();
  await swipe(await center('#ruler-y'), await spot(800, 300));
  assert.deepEqual(await guides(), ['x600', 'x800', 'y411']);
  await page.shot('guias-celular');
  // Lying down there is no room for the notes: they stay in the menu.
  await page.size(844, 390, true);
  await page.wait(() => ev("document.querySelector('#notes-panel').hidden"), 'Celular deitado');
  assert.ok((await rect('#sheet')).height > 100);
  await page.shot('guias-celular-deitado');
  await page.size(390, 844, true);
  await page.wait(() => ev("!document.querySelector('#notes-panel').hidden"), 'Celular em pé');
  assert.deepEqual(page.runtimeErrors.filter(message => !message.includes('favicon.ico')), []);
  console.log('OK: três idiomas e celular, com o slide inteiro, o dedo nas guias e as notas abaixo.');
} finally {
  await page?.close();
  await rm(folder, { recursive: true, force: true });
}
