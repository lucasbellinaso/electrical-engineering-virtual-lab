import assert from 'node:assert/strict';
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { launchPage } from './lib/browser-page.mjs';

const artifacts = fileURLToPath(new URL('../artifacts/', import.meta.url));
await mkdir(artifacts, { recursive: true });
const folder = await mkdtemp(join(artifacts, 'lecture-gestures-'));
const single = process.env.EDITOR_FILE ? pathToFileURL(process.env.EDITOR_FILE).href : null;
const SHIFT = 8, ALT = 1;
let page;
try {
  page = await launchPage({ shots: process.env.SHOTS });
  const { ev } = page;
  await page.size(1440, 940);
  await page.cdp('Page.setDownloadBehavior', { behavior: 'allow', downloadPath: folder });
  const open = async (query = '') => {
    if (single) await page.cdp('Page.navigate', { url: single + query });
    else await page.navigate(`/experiments/lecture-l2/${query}`);
    await page.wait(() => ev(`document.querySelectorAll('#slide-list li').length === ${query ? 3 : 1}`), 'Editor');
    await ev('window.confirm = () => true');
  };
  const click = selector => ev(`document.querySelector(${JSON.stringify(selector)}).click()`);
  const set = (selector, value, type = 'change') => ev(`(() => { const x = document.querySelector(${JSON.stringify(selector)}); x.value = ${JSON.stringify(String(value))}; x.dispatchEvent(new Event(${JSON.stringify(type)}, { bubbles: true })); })()`);
  const place = async values => { for (const [name, value] of Object.entries(values)) await set(`[data-field="${name}"]`, value); };
  const layout = () => ev("Object.fromEntries(['x', 'y', 'width', 'height', 'rotation'].map(name => [name, Number(document.querySelector(`[data-field=\"${name}\"]`)?.value)]))");
  const rect = selector => ev(`(() => { const r = document.querySelector(${JSON.stringify(selector)}).getBoundingClientRect(); return { x: r.x, y: r.y, width: r.width, height: r.height }; })()`);
  const center = async selector => { const r = await rect(selector); return { x: r.x + r.width / 2, y: r.y + r.height / 2 }; };
  const scale = async () => (await rect('#sheet')).width / 960;
  const mouse = (type, { x, y }, modifiers = 0, clickCount = 1) => page.cdp('Input.dispatchMouseEvent', { type, x, y, modifiers, clickCount, button: 'left', buttons: type === 'mouseReleased' ? 0 : 1 });
  const touch = (type, at) => page.cdp('Input.dispatchTouchEvent', { type, touchPoints: at ? [at] : [] });
  /** Drags by slide units. Returns to the caller before the release when `hold` is given. */
  const drag = async (from, dx, dy, { modifiers = 0, hold } = {}) => {
    const start = typeof from === 'string' ? await center(from) : from;
    const k = await scale();
    await mouse('mousePressed', start, modifiers);
    for (const part of [.3, .7, 1]) await mouse('mouseMoved', { x: start.x + dx * k * part, y: start.y + dy * k * part }, modifiers);
    if (hold) await hold();
    await mouse('mouseReleased', { x: start.x + dx * k, y: start.y + dy * k }, modifiers);
  };
  const press = async (key, code, modifiers = 0) => { for (const type of ['keyDown', 'keyUp']) await page.cdp('Input.dispatchKeyEvent', { type, key, code: key, windowsVirtualKeyCode: code, modifiers }); };
  const hit = ({ x, y }) => ev(`document.elementFromPoint(${x}, ${y})?.closest('[data-object]')?.dataset.object ?? null`);
  const near = (actual, expected, message, tolerance = .6) => {
    for (const [name, value] of Object.entries(expected)) assert.ok(Math.abs(actual[name] - value) <= tolerance, `${message}: ${name} = ${actual[name]}, esperado ${value}`);
  };
  const selected = () => ev("document.querySelector('.stage-object[data-selected]')?.dataset.object ?? null");
  const history = () => ev("[document.querySelector('#undo').disabled, document.querySelector('#redo').disabled]");
  // A corner of the object on the screen, in slide units. The rotated box is not enough for this.
  const corner = async (id, sx, sy) => ev(`(() => { const element = document.querySelector('[data-object="${id}"]'), sheet = document.querySelector('#sheet').getBoundingClientRect(), k = sheet.width / 960;
    const [w, h] = [element.offsetWidth, element.offsetHeight], r = element.getBoundingClientRect(), a = (parseFloat(element.style.rotate) || 0) * Math.PI / 180;
    const [x, y] = [${sx} * w / 2, ${sy} * h / 2];
    return { x: (r.x + r.width / 2 - sheet.x) / k + x * Math.cos(a) - y * Math.sin(a), y: (r.y + r.height / 2 - sheet.y) / k + x * Math.sin(a) + y * Math.cos(a) }; })()`);

  // The first press on an object that is not selected already drags it.
  await open();
  await click('#add-text');
  await click('#add-shape'); await click('[data-choice="rectangle"]');
  await place({ x: 500, y: 200, width: 200, height: 100 });
  await set('[data-field="fill"]', 'surface');
  await mouse('mousePressed', { x: (await rect('#sheet')).x + 300, y: (await rect('#sheet')).y + 500 });
  await mouse('mouseReleased', { x: (await rect('#sheet')).x + 300, y: (await rect('#sheet')).y + 500 });
  assert.equal(await selected(), null, 'Clique fora tira a seleção');
  assert.equal(await ev("document.querySelectorAll('[data-move], .selection').length"), 0);
  assert.equal(await ev("getComputedStyle(document.querySelector('[data-object=\"texto-1\"]')).cursor"), 'move');
  await drag('[data-object="forma-1"]', 40, 60, { modifiers: ALT });
  assert.equal(await selected(), 'forma-1');
  near(await layout(), { x: 540, y: 260, width: 200, height: 100 }, 'Primeira pressão', 1);
  assert.equal(await ev('document.activeElement.dataset.object'), 'forma-1');
  await click('#undo');
  near(await layout(), { x: 500, y: 200 }, 'Um desfazer por gesto');
  assert.deepEqual(await history(), [false, false]);
  // A text in the flow keeps its natural size, and a small movement is a click.
  await drag('[data-object="texto-1"]', 2, 1);
  assert.equal(await selected(), 'texto-1');
  assert.deepEqual(await history(), [false, false]);
  await drag('[data-object="texto-1"]', 0, 120, { modifiers: ALT });
  assert.ok((await layout()).y > 100);
  // Above the slide it stops at the edge.
  await drag('[data-object="texto-1"]', -300, -480, { modifiers: ALT });
  const [box, sheet] = [await rect('[data-object="texto-1"]'), await rect('#sheet')];
  assert.ok(Math.abs(box.x - sheet.x) <= 1 && Math.abs(box.y - sheet.y) <= 1, JSON.stringify({ box, sheet }));
  // Escape gives up.
  const before = await layout();
  await drag('[data-object="texto-1"]', 100, 200, { hold: () => press('Escape', 27) });
  assert.deepEqual(await layout(), before);
  // The band around the border drags too.
  await click('[data-object="forma-1"]');
  const side = await rect('[data-object="forma-1"]');
  await drag({ x: side.x + side.width * .25, y: side.y - 5 }, 0, 80, { modifiers: ALT });
  near(await layout(), { x: 500, y: 280 }, 'Pelo contorno', 1);
  await click('#undo');
  // Shift keeps the direction.
  await drag('[data-object="forma-1"]', 12, 90, { modifiers: SHIFT | ALT });
  near(await layout(), { x: 500, y: 290 }, 'Shift', 1);
  await click('#undo');
  console.log('OK: arrastar pelo corpo na primeira pressão, limiar do clique, contorno, Shift, Escape, limite do slide e desfazer único.');

  // Resize with the eight handles: the opposite side does not move.
  const original = { x: 500, y: 200, width: 200, height: 100 };
  await click('[data-object="forma-1"]');
  assert.equal(await ev("[...document.querySelectorAll('.selection [data-resize]')].filter(x => x.offsetWidth).length"), 8);
  await page.shot('gestos-selecao');
  for (const [handle, dx, dy, expected] of [
    ['se', 40, 20, { x: 500, y: 200, width: 240, height: 120 }], ['nw', -40, -20, { x: 460, y: 180, width: 240, height: 120 }],
    ['ne', 40, -20, { x: 500, y: 180, width: 240, height: 120 }], ['sw', -40, 20, { x: 460, y: 200, width: 240, height: 120 }],
    ['n', 40, -20, { x: 500, y: 180, width: 200, height: 120 }], ['s', 40, 20, { x: 500, y: 200, width: 200, height: 120 }],
    ['w', -40, 20, { x: 460, y: 200, width: 240, height: 100 }], ['e', 40, 20, { x: 500, y: 200, width: 240, height: 100 }],
    ['w', 400, 0, { x: 660, y: 200, width: 40, height: 100 }],
  ]) {
    await drag(`.selection [data-resize="${handle}"]`, dx, dy);
    near(await layout(), expected, `Alça ${handle}`, .01);
    await click('#undo');
    near(await layout(), original, `Desfazer ${handle}`, .01);
  }
  await drag('.selection [data-resize="se"]', 80, 0, { modifiers: SHIFT });
  const kept = await layout();
  // As in the Canvas: the shape gets as wide as it is tall.
  assert.ok(kept.width > 230 && kept.width === kept.height, JSON.stringify(kept));
  await click('#undo');
  await ev("document.querySelector('.selection [data-resize=\"se\"]').focus()");
  await press('ArrowRight', 39);
  await press('ArrowDown', 40, SHIFT);
  near(await layout(), { width: 201, height: 112 }, 'Tamanho pelo teclado', .01);
  assert.equal(await ev('document.activeElement.dataset.resize'), 'se');
  await click('#undo');
  await click('#undo');

  // Rotate.
  const pivot = await center('[data-object="forma-1"]');
  const turnTo = async (degrees, modifiers = 0) => {
    const from = await center('.selection [data-rotate]');
    const radius = Math.hypot(from.x - pivot.x, from.y - pivot.y);
    const at = angle => ({ x: pivot.x + radius * Math.sin(angle * Math.PI / 180), y: pivot.y - radius * Math.cos(angle * Math.PI / 180) });
    await mouse('mousePressed', from, modifiers);
    for (const part of [.4, 1]) await mouse('mouseMoved', at(degrees * part), modifiers);
    await mouse('mouseReleased', at(degrees), modifiers);
  };
  await turnTo(38, SHIFT);
  near(await layout(), { ...original, rotation: 45 }, 'Shift encaixa em 15°', .01);
  await click('#undo');
  near(await layout(), { rotation: 0 }, 'Desfazer o giro');
  await turnTo(30);
  near(await layout(), { ...original, rotation: 30 }, 'Giro livre', 1.01);
  await place({ rotation: 30 });
  await page.shot('gestos-girado');
  // The opposite corner or side of a rotated object stays on the screen.
  for (const [handle, sx, sy] of [['se', -1, -1], ['nw', 1, 1], ['ne', -1, 1], ['e', -1, 0], ['n', 0, 1]]) {
    const fixed = await corner('forma-1', sx, sy);
    await drag(`.selection [data-resize="${handle}"]`, 60 * -sx, 50 * -sy);
    const size = await layout();
    assert.ok(size.width !== 200 || size.height !== 100, handle);
    near(await corner('forma-1', sx, sy), fixed, `Lado oposto com ${handle}`, 1);
    await click('#undo');
  }
  // The handle follows the pointer in the direction of the side.
  const grip = await center('.selection [data-resize="e"]');
  await drag('.selection [data-resize="e"]', 80 * Math.cos(Math.PI / 6), 80 * Math.sin(Math.PI / 6));
  const after = await center('.selection [data-resize="e"]');
  assert.ok(Math.abs(Math.hypot(after.x - grip.x, after.y - grip.y) / await scale() - 80) < 3);
  await click('#undo');
  await ev("document.querySelector('.selection [data-rotate]').focus()");
  await press('ArrowRight', 39);
  assert.equal((await layout()).rotation, 31);
  await press('ArrowRight', 39, SHIFT);
  assert.equal((await layout()).rotation, 45);
  assert.equal(await ev("document.activeElement.hasAttribute('data-rotate')"), true);
  await place({ rotation: -15 });
  assert.equal((await layout()).rotation, 345);
  await place({ rotation: 30 });
  await drag('[data-object="forma-1"]', 0, 40, { modifiers: ALT });
  near(await layout(), { x: 500, y: 240, rotation: 30 }, 'Arrastar girado', 1);
  console.log('OK: oito alças com o lado oposto fixo, proporção, giro com encaixe, teclado e redimensionamento de objeto girado.');

  // An image keeps its proportion in the corners; Shift frees it.
  const png = join(folder, 'foto.svg');
  await writeFile(png, '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 240 120" width="240" height="120"><rect width="240" height="120" fill="#e8590c"/><path d="M20 100L60 30L100 100" fill="#fff"/></svg>');
  const { root } = await page.cdp('DOM.getDocument');
  const { nodeId } = await page.cdp('DOM.querySelector', { nodeId: root.nodeId, selector: '#image-file' });
  await page.cdp('DOM.setFileInputFiles', { nodeId, files: [png] });
  await page.wait(() => ev("document.querySelector('[data-object=\"imagem-1\"] img')?.naturalWidth === 240"), 'Imagem');
  const flow = await rect('[data-object="imagem-1"] img');
  await page.wait(async () => Math.abs((await rect('.selection')).width - flow.width - 20 * await scale()) < 1, 'Seleção do tamanho da imagem');
  await drag('.selection [data-resize="se"]', 100, 0);
  const image = await layout();
  assert.ok(image.width > 300 && Math.abs((image.width - 20) / (image.height - 10) - 2) < .02, JSON.stringify(image));
  assert.ok(Math.abs((await rect('[data-object="imagem-1"] img')).x - flow.x) < 1, 'A imagem não salta ao sair do fluxo');
  await drag('.selection [data-resize="se"]', 0, 60, { modifiers: SHIFT });
  near(await layout(), { width: image.width, height: image.height + 60 }, 'Shift na imagem', 2.1);
  await click('#undo');
  await ev("document.querySelector('.selection [data-resize=\"se\"]').focus()");
  await press('ArrowDown', 40, SHIFT);
  const bigger = await layout();
  assert.ok(bigger.height > image.height + 11 && Math.abs((bigger.width - 20) / (bigger.height - 10) - 2) < .02, JSON.stringify(bigger));

  // Guides: center of the slide and sides of the other objects. Alt turns them off.
  await place({ x: 60, y: 150, width: 260, height: 130, rotation: 0 });
  const middle = 480 - (await ev("document.querySelector('.blocks').offsetLeft"));
  const guides = () => ev("[...document.querySelectorAll('.guide')].map(x => x.dataset.axis + Math.round(parseFloat(x.style.left)))");
  const target = middle - 130 - 60;
  await drag('[data-object="imagem-1"]', target + 3, 0, { hold: async () => { assert.ok((await guides()).includes(`x${middle}`), JSON.stringify(await guides())); await page.shot('gestos-guia'); } });
  near(await layout(), { x: middle - 130 }, 'Guia do centro', .1);
  assert.deepEqual(await guides(), []);
  await click('#undo');
  await drag('[data-object="imagem-1"]', target + 3, 0, { modifiers: ALT, hold: async () => assert.deepEqual(await guides(), []) });
  near(await layout(), { x: middle - 127 }, 'Alt sem guia', 1);
  await click('#undo');
  console.log('OK: proporção da imagem, Shift, guias de alinhamento e Alt.');

  // Rotated objects in the file, the presentation, print and the reopened lesson.
  await place({ rotation: 90 });
  const corners = () => ev(`(() => { const sheet = document.querySelector('section:not([hidden]) .sheet, #sheet').getBoundingClientRect(), k = sheet.width / 960;
    return ['forma-1', 'imagem-1'].map(id => (document.querySelector('[data-object="' + id + '"]') ?? document.getElementById(id).closest('.stage-object')).getBoundingClientRect()).flatMap(r => [(r.x - sheet.x) / k, (r.y - sheet.y) / k, r.width / k, r.height / k]); })()`);
  const inEditor = await corners();
  await click('#save-lesson');
  const file = join(folder, 'aula.html');
  const saved = await page.wait(() => readFile(file, 'utf8'), 'Aula salva');
  assert.match(saved, /data-layout-rotation="30"/);
  assert.match(saved, /data-layout-rotation="90"/);
  assert.doesNotMatch(/<main[\s\S]*<\/main>/.exec(saved)[0], / style=|data-layout-rotation="0"/);
  await page.cdp('Page.navigate', { url: pathToFileURL(file).href });
  await page.wait(() => ev("location.protocol === 'file:' && !!document.querySelector('.lecture-bar')"), 'Apresentação');
  const compare = (values, message) => values.forEach((value, index) => assert.ok(Math.abs(value - inEditor[index]) <= 1, `${message}: ${value} e ${inEditor[index]}`));
  compare(await corners(), 'Apresentação');
  await page.shot('gestos-aula');
  const { data } = await page.cdp('Page.printToPDF', { preferCSSPageSize: true, printBackground: true });
  assert.equal((Buffer.from(data, 'base64').toString('latin1').match(/\/Type\s*\/Page\b/g) ?? []).length, 1);
  if (process.env.SHOTS) await writeFile(join(process.env.SHOTS, 'gestos.pdf'), Buffer.from(data, 'base64'));
  await page.size(390, 844, true);
  await page.wait(async () => Math.abs((await rect('.sheet')).width - 390) < 1, 'Slide em escala no celular');
  compare(await corners(), 'Celular');

  // Touch: a finger drags the selected object only.
  await page.cdp('Emulation.setTouchEmulationEnabled', { enabled: true, maxTouchPoints: 1 });
  await open();
  const input = await page.cdp('DOM.getDocument');
  const lesson = await page.cdp('DOM.querySelector', { nodeId: input.root.nodeId, selector: '#lesson-file' });
  await page.cdp('DOM.setFileInputFiles', { nodeId: lesson.nodeId, files: [file] });
  await page.wait(() => ev("document.querySelector('[data-object=\"imagem-1\"] img')?.naturalWidth === 240"), 'Aula reaberta');
  compare(await corners(), 'Reabertura');
  assert.equal(await selected(), null);
  const swipe = async (from, dx, dy) => {
    await touch('touchStart', from);
    for (const part of [.2, .5, 1]) await touch('touchMove', { x: from.x + dx * part, y: from.y + dy * part });
    await touch('touchEnd');
  };
  const where = await rect('[data-object="forma-1"]');
  await swipe(await center('[data-object="forma-1"]'), 40, 30);
  near(await rect('[data-object="forma-1"]'), where, 'Dedo sobre objeto não selecionado', .1);
  assert.equal(await ev("getComputedStyle(document.querySelector('[data-object=\"forma-1\"] rect')).touchAction"), 'auto');
  const tap = await center('[data-object="forma-1"]');
  await touch('touchStart', tap);
  await touch('touchEnd');
  await page.wait(async () => await selected() === 'forma-1', 'Toque seleciona');
  await page.sleep(100);
  assert.equal(await ev("getComputedStyle(document.querySelector('[data-object=\"forma-1\"] rect')).touchAction"), 'none');
  await page.shot('gestos-celular');
  let now = await layout();
  const k = await scale();
  await swipe(await center('[data-object="forma-1"]'), -50, 40);
  let next = await layout();
  assert.ok(Math.abs(next.x - now.x + 50 / k) < 14 && Math.abs(next.y - now.y - 40 / k) < 14, JSON.stringify({ now, next, k }));
  now = next;
  // The finger does not need to be exactly on the handle.
  const handle = await center('.selection [data-resize="se"]');
  await swipe({ x: handle.x + 6, y: handle.y + 6 }, 30, 30);
  next = await layout();
  assert.ok(next.width > now.width + 20, JSON.stringify({ now, next }));
  await click('#undo');
  await swipe(await center('.selection [data-rotate]'), 60, 60);
  assert.ok(Math.abs((await layout()).rotation - 30) > 20);
  await click('#undo');
  // Without changes the page can be left without a question.
  await click('#undo');
  assert.deepEqual(await history(), [true, false]);
  await page.cdp('Emulation.setTouchEmulationEnabled', { enabled: false });
  console.log('OK: rotação igual no arquivo, na apresentação, no PDF, no celular e na reabertura; toque no objeto selecionado e nas alças.');

  // What a click did before still works.
  await page.size(1440, 940);
  await open('?example=sistemas-arquivos');
  const cell = '[data-object="mapa-nfs"] tbody td:nth-child(3)';
  for (const type of ['mousePressed', 'mouseReleased']) { await mouse(type, await center(cell)); await page.sleep(90); }
  assert.equal(await ev(`document.querySelector('${cell}').hasAttribute('data-cell-selected')`), true);
  for (const count of [1, 2]) for (const type of ['mousePressed', 'mouseReleased']) { await mouse(type, await center(cell), 0, count); await page.sleep(90); }
  // A cell is edited formatted on the slide.
  assert.equal(await ev("document.querySelector('.rich-layer').hidden"), false);
  await press('Escape', 27);
  assert.deepEqual(await history(), [true, true]);
  // Dragging from a cell chooses the cells and leaves the table where it is. The border moves it.
  await drag('[data-object="mapa-nfs"] tbody tr:nth-child(2) td:nth-child(2)', 0, 60, { modifiers: ALT });
  assert.equal(await ev("document.querySelector('[data-object=\"mapa-nfs\"]').hasAttribute('data-positioned')"), false);
  assert.ok(await ev("document.querySelectorAll('[data-object=\"mapa-nfs\"] [data-cell-selected]').length") > 1);
  const border = await ev("(() => { const r = document.querySelector('.selection').getBoundingClientRect(); return { x: r.x + r.width / 4, y: r.y }; })()");
  await drag(border, 0, 60, { modifiers: ALT });
  assert.equal(await ev("document.querySelector('[data-object=\"mapa-nfs\"]').hasAttribute('data-positioned')"), true);
  assert.equal(await selected(), 'mapa-nfs');
  await click('#undo');
  // A line has only its two ends.
  await click('#new-lesson');
  await click('#add-arrow');
  assert.deepEqual(await ev("[...document.querySelectorAll('.selection .grip')].filter(x => x.offsetWidth).map(x => ['start', 'end'].find(name => name in x.dataset))"), ['start', 'end']);
  assert.equal(await ev("document.querySelector('[data-field=\"rotation\"]')"), null);
  const arrow = await layout();
  await drag('[data-object="seta-1"]', 0, 100, { modifiers: ALT });
  near({ ...await layout() }, { x: arrow.x, y: arrow.y + 100, width: arrow.width }, 'Seta pelo corpo', 1);
  // The inside of a shape without fill leaves the object below within reach, and its line is easy to press.
  await click('#add-shape'); await click('[data-choice="rectangle"]');
  const shape = await rect('[data-object="forma-1"]');
  assert.equal(await hit({ x: shape.x + shape.width / 4, y: shape.y + 6 }), 'forma-1');
  assert.notEqual(await hit({ x: shape.x + shape.width / 2, y: shape.y + shape.height / 2 }), 'forma-1');
  assert.deepEqual(page.runtimeErrors.filter(text => !text.includes('favicon.ico')), []);
  console.log('OK: célula por clique, edição por duplo clique, tabela arrastada pela célula, setas com duas pontas e nenhuma violação da CSP.');
} finally {
  await page?.close();
  await rm(folder, { recursive: true, force: true });
}
