import assert from 'node:assert/strict';
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { launchPage } from './lib/browser-page.mjs';

const artifacts = fileURLToPath(new URL('../artifacts/', import.meta.url));
await mkdir(artifacts, { recursive: true });
const folder = await mkdtemp(join(artifacts, 'lecture-l4c-'));
const single = process.env.EDITOR_FILE ? pathToFileURL(process.env.EDITOR_FILE).href + '?example=sistemas-arquivos' : null;
const COLORS = { red: [224, 49, 49], green: [47, 158, 68], blue: [25, 113, 194], yellow: [240, 180, 0] };
let page;
try {
  page = await launchPage({ shots: process.env.SHOTS });
  const { ev } = page;
  await page.size(1440, 940);
  await page.cdp('Page.setDownloadBehavior', { behavior: 'allow', downloadPath: folder });
  const editor = async () => {
    if (single) await page.cdp('Page.navigate', { url: single });
    else await page.navigate('/experiments/lecture-l2/?example=sistemas-arquivos');
    await page.wait(() => ev("document.querySelectorAll('#slide-list li').length === 3"), 'Editor');
  };
  const click = selector => ev(`document.querySelector(${JSON.stringify(selector)}).click()`);
  const set = (selector, value, type = 'change') => ev(`(() => { const x = document.querySelector(${JSON.stringify(selector)}); x.value = ${JSON.stringify(value)}; x.dispatchEvent(new Event(${JSON.stringify(type)}, { bubbles: true })); })()`);
  // The miniatures draw the slide inside a shadow root.
  const thumbCrop = '.thumb >>> .crop-frame';
  const find = selector => selector === thumbCrop ? "[...document.querySelectorAll('#slide-list .thumb')].map(x => x.shadowRoot.querySelector('.crop-frame')).find(Boolean)"
    : `document.querySelector(${JSON.stringify(selector)})`;
  const rect = selector => ev(`(() => { const r = ${find(selector)}.getBoundingClientRect(); return { x: r.x, y: r.y, width: r.width, height: r.height }; })()`);
  // In slide units, read in one step: the scale of the stage changes with the scrollbar of the page.
  const onSlide = selector => ev(`(() => {
    const [box, sheet] = [${JSON.stringify(selector)}, '#sheet, section:not([hidden]) .sheet'].map(x => document.querySelector(x).getBoundingClientRect());
    const scale = sheet.width / 960;
    return { x: (box.x - sheet.x) / scale, y: (box.y - sheet.y) / scale, width: box.width / scale, height: box.height / scale };
  })()`);
  const setFile = async (selector, file) => {
    const { root } = await page.cdp('DOM.getDocument');
    const { nodeId } = await page.cdp('DOM.querySelector', { nodeId: root.nodeId, selector });
    await page.cdp('DOM.setFileInputFiles', { nodeId, files: [file] });
  };
  // Color of the screen at fractions of an element.
  const colors = async (selector, points) => {
    await ev('new Promise(done => requestAnimationFrame(() => requestAnimationFrame(done)))');
    const box = await rect(selector);
    const { data } = await page.cdp('Page.captureScreenshot', { format: 'png' });
    return ev(`(async () => { const image = new Image(); image.src = 'data:image/png;base64,${data}'; await image.decode();
      const canvas = document.createElement('canvas'); canvas.width = image.width; canvas.height = image.height;
      const context = canvas.getContext('2d'); context.drawImage(image, 0, 0);
      return ${JSON.stringify(points)}.map(([x, y]) => [...context.getImageData(Math.round(${box.x} + x * ${box.width}), Math.round(${box.y} + y * ${box.height}), 1, 1).data].slice(0, 3)); })()`);
  };
  const same = async (selector, expected, message) => {
    const names = await colors(selector, expected.map(([x, y]) => [x, y]));
    names.forEach((color, index) => {
      const wanted = COLORS[expected[index][2]] ?? expected[index][2];
      assert.ok(color.every((value, channel) => Math.abs(value - wanted[channel]) <= 12), `${message} em ${expected[index].slice(0, 2)}: ${color}, esperado ${expected[index][2]}`);
    });
  };
  const drag = async (selector, dx, dy) => {
    const box = await rect(selector);
    const [x, y] = [box.x + box.width / 2, box.y + box.height / 2];
    for (const [type, px, py] of [['mousePressed', x, y], ['mouseMoved', x + dx / 2, y + dy / 2], ['mouseMoved', x + dx, y + dy], ['mouseReleased', x + dx, y + dy]]) {
      await page.cdp('Input.dispatchMouseEvent', { type, x: px, y: py, button: 'left', buttons: type === 'mouseReleased' ? 0 : 1, clickCount: 1 });
    }
  };
  const press = async (key, code, modifiers = 0) => { for (const type of ['keyDown', 'keyUp']) await page.cdp('Input.dispatchKeyEvent', { type, key, code: key, windowsVirtualKeyCode: code, modifiers }); };

  await editor();
  // Red, green / blue, yellow. Quadrants of 200 x 100.
  const quadrants = type => ev(`(() => { const c = document.createElement('canvas'); c.width = 400; c.height = 200; const g = c.getContext('2d');
    ${JSON.stringify(Object.values(COLORS))}.forEach((color, i) => { g.fillStyle = 'rgb(' + color + ')'; g.fillRect(i % 2 * 200, Math.floor(i / 2) * 100, 200, 100); });
    return c.toDataURL('${type}', 1).split(',')[1]; })()`);
  const photo = join(folder, 'foto.jpg');
  await writeFile(photo, Buffer.from(await quadrants('image/jpeg'), 'base64'));
  await click('#new-lesson');
  await setFile('#image-file', photo);
  await page.wait(() => ev("document.querySelector('[data-object=\"imagem-1\"] img')?.naturalWidth === 400"), 'Foto');
  const original = await ev("document.querySelector('[data-object=\"imagem-1\"] img').src");
  const frame = '[data-object="imagem-1"] .crop-frame';

  await click('[data-crop="crop-open"]');
  assert.equal(await ev("document.querySelector('#crop-dialog').open"), true);
  const stage = await rect('#crop-base');
  await drag('[data-handle="w"]', stage.width * .5, 0);
  await drag('[data-handle="s"]', 0, -stage.height * .5);
  assert.deepEqual(await ev("['x', 'y', 'width', 'height'].map(name => Math.round(Number(document.querySelector('#crop-' + name).value)))"), [50, 0, 50, 50]);
  await page.shot('l4c-janela');
  await click('#crop-apply');
  await page.wait(() => ev(`document.querySelector('${frame}')?.style.getPropertyValue('--crop-ratio') === '2'`), 'Recorte aplicado');
  assert.deepEqual(await rect(frame).then(({ width, height }) => Math.round(width / height * 100)), 200);
  await same(frame, [[.03, .05, 'green'], [.97, .05, 'green'], [.03, .95, 'green'], [.97, .95, 'green']], 'Quadrante recortado');
  // The miniature is a few pixels wide: sample away from its blended edges.
  await same(thumbCrop, [[.25, .25, 'green'], [.75, .75, 'green']], 'Miniatura');
  assert.equal(await ev("document.querySelector('[data-object=\"imagem-1\"] img').src"), original);

  // Adjusted later: the area moves to the center, by keyboard.
  await click('[data-crop="crop-open"]');
  await ev("document.querySelector('[data-handle=\"move\"]').focus()");
  for (let step = 0; step < 5; step++) { await press('ArrowLeft', 37, 8); await press('ArrowDown', 40, 8); }
  await click('#crop-apply');
  await same(frame, [[.2, .2, 'red'], [.8, .2, 'green'], [.2, .8, 'blue'], [.8, .8, 'yellow']], 'Recorte reajustado');
  console.log('OK: recorte por ponteiro e teclado, reajuste, miniatura e original intacto.');

  // Placed on the slide: the same pixels stay at the same place when the whole image returns.
  for (const [name, value] of [['x', 300], ['y', 120], ['width', 220], ['height', 110]]) await set(`[data-field="${name}"]`, String(value));
  const before = await onSlide(frame);
  await click('[data-crop="crop-remove"]');
  await page.wait(() => ev("!document.querySelector('[data-object=\"imagem-1\"] .crop-frame')"), 'Imagem inteira');
  const whole = await onSlide('[data-object="imagem-1"] img');
  assert.ok(Math.abs(whole.x + whole.width / 4 - before.x) <= 1.5 && Math.abs(whole.y + whole.height / 4 - before.y) <= 1.5 && Math.abs(whole.width / 2 - before.width) <= 1.5);
  await click('#undo');
  await click('[data-object="imagem-1"]');
  await click('[data-crop="crop-open"]');
  await set('#crop-shape', 'ellipse');
  await click('#crop-apply');
  const background = (await colors('#sheet', [[.5, .98]]))[0];
  await same(frame, [[.02, .04, background], [.95, .9, background], [.3, .3, 'red'], [.7, .7, 'yellow']], 'Elipse');
  await click('[data-crop="crop-open"]');
  await set('#crop-shape', 'polygon');
  await ev("document.querySelector('[data-handle=\"2\"]').focus()");
  await press('Delete', 46);
  assert.equal(await ev("document.querySelectorAll('.crop-handle').length"), 3);
  await click('#crop-add-point');
  assert.equal(await ev("document.querySelectorAll('.crop-handle').length"), 4);
  await ev("document.querySelector('[data-handle=\"2\"]').focus()");
  await press('Delete', 46);
  await page.shot('l4c-poligono');
  await click('#crop-apply');
  // Triangle: top left, top right, bottom left.
  const triangle = [[.1, .1, 'red'], [.7, .1, 'green'], [.1, .7, 'blue'], [.9, .9, background], [.75, .6, background]];
  await same(frame, triangle, 'Polígono');
  console.log('OK: elipse, polígono com pontos por teclado e posição preservada no slide.');

  await click('#save-lesson');
  const file = join(folder, 'aula.html');
  const saved = await page.wait(() => readFile(file, 'utf8'), 'Aula salva');
  assert.match(saved, /data-crop="25 25 50 50" data-crop-points="0 0, 100 0, 0 100" data-crop-shape="polygon"/);
  assert.ok(saved.includes(original));
  const inEditor = await onSlide(frame);
  await page.cdp('Page.navigate', { url: pathToFileURL(file).href });
  await page.wait(() => ev("location.protocol === 'file:' && !!document.querySelector('.lecture-bar') && !!document.querySelector('#imagem-1')?.parentElement.style.getPropertyValue('--crop-ratio')"), 'Apresentação');
  const shown = await onSlide('section .crop-frame:has(#imagem-1)');
  for (const name of ['x', 'y', 'width', 'height']) assert.ok(Math.abs(shown[name] - inEditor[name]) <= 1.5, `Posição no arquivo, ${name}: ${shown[name]} e ${inEditor[name]}`);
  await same('.crop-frame:has(#imagem-1)', triangle, 'Apresentação');
  await page.shot('l4c-aula');
  const { data } = await page.cdp('Page.printToPDF', { preferCSSPageSize: true, printBackground: true });
  assert.equal((Buffer.from(data, 'base64').toString('latin1').match(/\/Type\s*\/Page\b/g) ?? []).length, 1);
  if (process.env.SHOTS) await writeFile(join(process.env.SHOTS, 'l4c.pdf'), Buffer.from(data, 'base64'));
  await page.cdp('Emulation.setEmulatedMedia', { media: 'print' });
  await same('.crop-frame:has(#imagem-1)', triangle, 'Impressão');
  await page.cdp('Emulation.setEmulatedMedia', { media: '' });
  await page.size(390, 844, true);
  await page.wait(() => ev("document.documentElement.hasAttribute('data-lecture-flow')"), 'Celular');
  await same('.crop-frame:has(#imagem-1)', triangle, 'Celular');
  await page.size(1440, 940);
  console.log('OK: mesmo recorte na apresentação, na impressão e no celular.');

  // Discard: the file has no trace of the hidden part.
  await editor();
  await ev('window.confirm = () => true');
  await setFile('#lesson-file', file);
  await page.wait(() => ev(`!!document.querySelector('${frame}')?.style.getPropertyValue('--crop-ratio')`), 'Aula reaberta');
  await same(frame, triangle, 'Reabertura');
  await click('[data-object="imagem-1"]');
  await click('[data-crop="crop-open"]');
  await set('#crop-shape', 'box');
  await set('#crop-x', '0');
  await set('#crop-y', '0');
  await click('#crop-apply');
  const place = await onSlide(frame);
  await click('[data-crop="crop-discard"]');
  await page.wait(() => ev("document.querySelector('[data-object=\"imagem-1\"] img')?.naturalWidth === 200 && !document.querySelector('[data-object=\"imagem-1\"] .crop-frame')"), 'Área descartada');
  const flat = await onSlide('[data-object="imagem-1"] img');
  for (const name of ['x', 'y', 'width', 'height']) assert.ok(Math.abs(flat[name] - place[name]) <= 1.5, `${name}: ${flat[name]} e ${place[name]}`);
  assert.match(await ev("document.querySelector('[data-object=\"imagem-1\"] img').src.slice(0, 23)"), /^data:image\/jpeg;base64,/);
  await same('[data-object="imagem-1"] img', [[.05, .05, 'red'], [.95, .95, 'red']], 'Imagem descartada');
  await rm(file);
  await click('#save-lesson');
  const discarded = await page.wait(() => readFile(file, 'utf8'), 'Aula sem a área cortada');
  const main = /<main[\s\S]*<\/main>/.exec(discarded)[0];
  assert.doesNotMatch(main, /data-crop/);
  // The header with the color profile of the browser is the same in both. The picture is not.
  assert.ok(!discarded.includes(original.slice(700, 1000)));
  const sources = [...discarded.matchAll(/src="(data:image[^"]+)"/g)].map(match => match[1]);
  assert.equal(sources.length, 1);
  assert.deepEqual(await ev(`(async () => { const image = new Image(); image.src = '${sources[0]}'; await image.decode(); return [image.naturalWidth, image.naturalHeight]; })()`), [200, 100]);
  await click('#undo');
  await page.wait(() => ev(`!!document.querySelector('${frame}')`), 'Descarte desfeito');

  // SVG in the flow: becomes a sharp bitmap with the same size and transparency.
  await click('#new-lesson');
  const vector = join(folder, 'circulo.svg');
  await writeFile(vector, '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 200 200"><rect width="100" height="200" fill="rgb(224,49,49)"/><rect x="100" width="100" height="200" fill="rgb(25,113,194)"/></svg>');
  await setFile('#image-file', vector);
  await page.wait(() => ev("document.querySelector('[data-object=\"imagem-1\"] img')?.naturalWidth === 200"), 'SVG');
  await click('[data-crop="crop-open"]');
  await set('#crop-shape', 'ellipse');
  await click('#crop-apply');
  await page.wait(() => ev(`!!document.querySelector('${frame}')?.style.getPropertyValue('--crop-ratio')`), 'SVG recortado');
  const circle = [[.03, .03, background], [.3, .5, 'red'], [.7, .5, 'blue'], [.95, .92, background]];
  await same(frame, circle, 'SVG recortado');
  const flow = await onSlide(frame);
  await click('[data-crop="crop-discard"]');
  await page.wait(() => ev("document.querySelector('[data-object=\"imagem-1\"] img')?.naturalWidth === 1600"), 'SVG em pontos');
  const bitmap = await onSlide('[data-object="imagem-1"] img');
  for (const name of ['x', 'y', 'width', 'height']) assert.ok(Math.abs(flow[name] - bitmap[name]) <= 1.5, `${name}: ${flow[name]} e ${bitmap[name]}`);
  await same('[data-object="imagem-1"] img', circle, 'SVG em pontos');
  assert.deepEqual(page.runtimeErrors.filter(text => !text.includes('favicon.ico')), []);
  console.log('OK: área cortada descartada do arquivo, desfazer, SVG e nenhuma violação da CSP.');
} finally {
  await page?.close();
  await rm(folder, { recursive: true, force: true });
}
