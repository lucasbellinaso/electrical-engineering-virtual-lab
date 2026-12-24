import assert from 'node:assert/strict';
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { launchPage } from './lib/browser-page.mjs';

const artifacts = fileURLToPath(new URL('../artifacts/', import.meta.url));
await mkdir(artifacts, { recursive: true });
const folder = await mkdtemp(join(artifacts, 'lecture-l4-shapes-'));
const single = process.env.EDITOR_FILE ? pathToFileURL(process.env.EDITOR_FILE).href + '?example=sistemas-arquivos' : null;
let page;
try {
  page = await launchPage({ shots: process.env.SHOTS });
  const { ev } = page;
  await page.size(1440, 940);
  await page.cdp('Page.setDownloadBehavior', { behavior: 'allow', downloadPath: folder });
  if (single) await page.cdp('Page.navigate', { url: single });
  else await page.navigate('/experiments/lecture-l2/?example=sistemas-arquivos');
  await page.wait(() => ev("document.querySelectorAll('#slide-list li').length === 3"), 'Editor');
  const click = selector => ev(`document.querySelector(${JSON.stringify(selector)}).click()`);
  const set = (selector, value, type = 'change') => ev(`(() => {
    const input = document.querySelector(${JSON.stringify(selector)});
    input.value = ${JSON.stringify(value)};
    input.dispatchEvent(new Event(${JSON.stringify(type)}, { bubbles: true }));
  })()`);
  const field = name => `[data-field="${name}"]`;
  const css = (selector, name) => ev(`getComputedStyle(document.querySelector(${JSON.stringify(selector)})).getPropertyValue(${JSON.stringify(name)})`);
  const center = selector => ev(`(() => { const r = document.querySelector(${JSON.stringify(selector)}).getBoundingClientRect(); return { x: r.x + r.width / 2, y: r.y + r.height / 2 }; })()`);
  const scale = () => ev("document.querySelector('#sheet').getBoundingClientRect().width / 960");
  const drag = async (selector, dx, dy, modifiers = 0) => {
    const from = await center(selector);
    const k = await scale();
    const mouse = (type, x, y) => page.cdp('Input.dispatchMouseEvent', { type, x, y, modifiers, button: 'left', buttons: type === 'mouseReleased' ? 0 : 1, clickCount: 1 });
    await mouse('mousePressed', from.x, from.y);
    await mouse('mouseMoved', from.x + dx * k / 2, from.y + dy * k / 2);
    await mouse('mouseMoved', from.x + dx * k, from.y + dy * k);
    await mouse('mouseReleased', from.x + dx * k, from.y + dy * k);
  };
  const press = async (key, code) => {
    for (const type of ['keyDown', 'keyUp']) await page.cdp('Input.dispatchKeyEvent', { type, key, code: key, windowsVirtualKeyCode: code });
  };
  const layout = async () => Object.fromEntries(await ev("['x', 'y', 'width', 'height'].map(name => [name, Number(document.querySelector('[data-field=\"' + name + '\"]').value)])"));
  const setFile = async (selector, file) => {
    const { root } = await page.cdp('DOM.getDocument');
    const { nodeId } = await page.cdp('DOM.querySelector', { nodeId: root.nodeId, selector });
    await page.cdp('DOM.setFileInputFiles', { nodeId, files: [file] });
  };

  await click('#new-lesson');
  await click('#add-text');
  const textTop = (await center('[data-object="texto-1"]')).y;
  await click('#add-shape'); await click('[data-choice="rectangle"]');
  assert.equal((await center('[data-object="texto-1"]')).y, textTop, 'A forma não ocupa espaço no fluxo');
  assert.equal(await ev("document.activeElement.dataset.object"), 'forma-1');
  await press('ArrowRight', 39);
  assert.equal((await layout()).x, 281);
  await click('#undo');
  await set(field('fill'), 'accent');
  await set(field('text-1'), 'Cliente **NFS** $\\tau$', 'input');
  await page.wait(() => ev("!!document.querySelector('[data-object=\"forma-1\"] .shape-label svg')"), 'Equação no rótulo');
  assert.equal(await css('[data-object="forma-1"] .shape-label', 'color'), await css('#sheet', 'background-color'));
  // Beyond the reach of the center of the slide, where the side would align.
  await drag('.selection [data-resize="se"]', 40, 32);
  assert.deepEqual(await layout(), { x: 280, y: 120, width: 260, height: 128 });
  assert.equal(await ev("document.querySelector('[data-object=\"forma-1\"] [data-shape] > svg').getAttribute('width')"), '260');
  await click('#add-shape'); await click('[data-choice="rectangle"]');
  await set(field('shape'), 'ellipse');
  await set(field('x'), '620');
  await set(field('y'), '300');
  await click('[data-choice="stroke-style"] [data-value="dashed"]');
  await set(field('text-1'), 'Servidor', 'input');
  assert.equal(await ev("document.querySelector('[data-object=\"forma-2\"] ellipse').getAttribute('stroke-dasharray')"), '9 6');

  // The handles of a block arrow change its shaft and its head, by dragging, by the keyboard and in the properties.
  await click('#add-shape'); await click('[data-choice="block-arrow-right"]');
  const arrow = () => ev("(() => { const shape = [...document.querySelectorAll('.stage-object [data-shape=\\\"block-arrow\\\"]')].at(-1); return [shape.getAttribute('data-shaft'), shape.getAttribute('data-head'), shape.querySelector('path').getAttribute('d')]; })()");
  const [, , before] = await arrow();
  await drag('.selection [data-adjust="shaft"]', 0, -12);
  let [shaft, head, path] = await arrow();
  assert.ok(Number(shaft) > .5 && head === null && path !== before, `${shaft} ${head}`);
  await drag('.selection [data-adjust="head"]', -30, 0);
  [, head] = await arrow();
  assert.ok(Number(head) > .6, head);
  await ev("document.querySelector('.selection [data-adjust=\"head\"]').focus()");
  await press('ArrowRight', 39);
  assert.ok(Number((await arrow())[1]) < Number(head));
  assert.equal(await ev("document.activeElement.dataset.adjust"), 'head');
  assert.equal(await ev("document.querySelector('[data-field=\"shaft\"]').value"), String(Math.round(Number(shaft) * 100)));
  await set(field('shaft'), '20', 'input');
  assert.equal((await arrow())[0], '0.2');
  await click('[data-choice="stroke-width"] [data-value="8"]');
  assert.equal(await ev("document.querySelector('[data-field=\"stroke-width\"]').value"), '8');
  if (process.env.SHOTS) (await import('node:fs')).writeFileSync(`${process.env.SHOTS}/setas.png`, Buffer.from((await page.cdp('Page.captureScreenshot')).data, 'base64'));
  // The whole arrow goes away with the steps of the history, and the rest of this check does not see it.
  for (let step = 0; step < 6; step++) await click('#undo');
  assert.equal(await ev("document.querySelectorAll('.stage-object [data-shape=\"block-arrow\"]').length"), 0);

  await click('#add-arrow'); await click('[data-choice="arrow"]');
  assert.deepEqual(await layout(), { x: 328, y: 168, width: 220, height: 16 });
  await set(field('x'), '410');
  await set(field('y'), '228');
  // The end crosses to the left and up, and the direction follows it.
  await drag('.selection [data-end]', -300, -88);
  assert.deepEqual(await layout(), { x: 330, y: 148, width: 80, height: 88 });
  assert.equal(await ev("document.querySelector('[data-object=\"seta-1\"] [data-shape]').dataset.direction"), 'left-up');
  await click('#undo');
  // With Alt the end stays free, also near a side where it would hold on.
  await drag('.selection [data-end]', 0, 104, 1);
  assert.deepEqual(await layout(), { x: 410, y: 236, width: 220, height: 104 });
  await ev("document.querySelector('.selection [data-end]').focus()");
  await press('ArrowDown', 40);
  assert.equal((await layout()).height, 105);
  assert.equal(await ev("document.activeElement.hasAttribute('data-end')"), true);
  await press('ArrowUp', 38);
  await click('[data-choice="arrow-end"] [data-value="closed"]');
  await set(field('description'), 'Do cliente ao servidor', 'input');
  // The stage draws the tip exactly at the grip.
  const tip = await ev(`(() => { const path = document.querySelector('[data-object="seta-1"] svg path'), [, x, y] = / L (\\S+) (\\S+) L/.exec(path.getAttribute('d'));
    const point = new DOMPoint(Number(x), Number(y)).matrixTransform(path.getScreenCTM()); return { x: point.x, y: point.y }; })()`);
  const grip = await center('.selection [data-end]');
  assert.ok(Math.hypot(tip.x - grip.x, tip.y - grip.y) < 1, JSON.stringify({ tip, grip }));
  // Inside an unfilled shape the object below can be selected. On its line, the shape is.
  await click('#add-shape'); await click('[data-choice="rectangle"]');
  // In a new slide the text starts below the space of the title, and not at zero.
  const textY = await ev("document.querySelector('[data-object=\"texto-1\"]').offsetTop");
  for (const [name, value] of [['x', 0], ['y', textY], ['width', 300], ['height', 60]]) await set(field(name), String(value));
  await click('[data-object="forma-2"]');
  const at = await ev("(() => { const r = document.querySelector('[data-object=\"forma-3\"]').getBoundingClientRect(); return { inside: [r.x + 60, r.y + 20], line: [r.x + 150, r.bottom - 2] }; })()");
  const hit = ([x, y]) => ev(`document.elementFromPoint(${x}, ${y}).closest('[data-object]').dataset.object`);
  assert.equal(await hit(at.inside), 'texto-1');
  assert.equal(await hit(at.line), 'forma-3');
  console.log('OK: formas e setas por ponteiro e teclado, direção, rótulo, estilo e seleção do que está abaixo.');

  // The shape is a text box: a double click inside an unfilled shape that was selected writes in it, with paragraphs and lists.
  const click2 = async (x, y, count) => { for (const type of ['mousePressed', 'mouseReleased']) await page.cdp('Input.dispatchMouseEvent', { type, x, y, button: 'left', buttons: type === 'mousePressed' ? 1 : 0, clickCount: count }); };
  const key = async (name, code) => { for (const type of ['keyDown', 'keyUp']) await page.cdp('Input.dispatchKeyEvent', { type, key: name, code: name, windowsVirtualKeyCode: code, ...(name === 'Enter' && type === 'keyDown' ? { text: '\r' } : {}) }); };
  await click('#add-shape'); await click('[data-choice="rectangle"]');
  for (const [name, value] of [['x', 600], ['y', 400], ['width', 300], ['height', 120]]) await set(field(name), String(value));
  const middle = await center('[data-object="forma-4"]');
  await click2(middle.x, middle.y, 1);
  await click2(middle.x, middle.y, 2);
  await page.wait(() => ev("document.activeElement.classList.contains('rich-edit')"), 'Texto da forma aberto com duplo clique no interior');
  await page.cdp('Input.insertText', { text: 'Título' });
  await key('Enter', 13);
  await click('#add-list');
  await page.cdp('Input.insertText', { text: 'um' });
  await key('Enter', 13);
  await page.cdp('Input.insertText', { text: 'dois' });
  await key('Escape', 27);
  await page.wait(() => ev("!!document.querySelector('[data-object=\"forma-4\"] .shape-label ul li:nth-child(2)')"), 'Lista na forma');
  assert.equal(await ev("document.querySelector('[data-object=\"forma-4\"] .shape-label').localName"), 'div');
  assert.equal(await ev("document.querySelector('[data-object=\"forma-4\"] .shape-label').innerText.replace(/\\s+/g, ' ')"), 'Título um dois');
  await page.shot('forma-com-lista');
  await click('#undo');
  console.log('OK: texto da forma como caixa de texto, com duplo clique no interior da forma vazia.');

  const malicious = join(folder, 'circuito.svg');
  await writeFile(malicious, `<?xml version="1.0"?><!DOCTYPE svg [<!ENTITY a "x">]>
<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" viewBox="0 0 200 100" onload="parent.hacked=1">
<script>parent.hacked=1</script><image href="https://example.com/a.png" width="9" height="9"/><a xlink:href="javascript:alert(1)"><circle cx="50" cy="50" r="40" fill="#c2255c" onclick="alert(1)"/></a><text x="100" y="50">Ω ç</text></svg>`);
  await setFile('#image-file', malicious);
  await page.wait(() => ev("document.querySelector('[data-object=\"imagem-1\"] img')?.naturalWidth === 200"), 'SVG como imagem');
  const source = await ev("document.querySelector('[data-object=\"imagem-1\"] img').src");
  const clean = Buffer.from(source.split(',')[1], 'base64').toString('utf8');
  assert.doesNotMatch(clean, /script|onload|onclick|https:\/\/example|DOCTYPE|ENTITY/i);
  assert.match(clean, /Ω ç/);
  assert.equal(await ev('window.hacked'), undefined);
  assert.match(await ev("document.querySelector('#status').textContent"), /SVG/);
  await writeFile(malicious, '<html><body>nada</body></html>');
  await setFile('#image-file', malicious);
  await page.wait(() => ev("document.querySelector('#status').dataset.error === 'true'"), 'SVG recusado');
  await click('[data-object="imagem-1"]');
  for (const [name, value] of [['x', 40], ['y', 250], ['width', 240], ['height', 130]]) await set(field(name), String(value));
  console.log('OK: SVG limpo, sem execução, e arquivo inválido recusado.');

  const drawn = async () => {
    const boxes = await ev(`(() => {
      const sheet = document.querySelector('section:not([hidden]) .sheet, #sheet'), origin = sheet.getBoundingClientRect(), k = origin.width / 960;
      return [...sheet.querySelectorAll('[data-shape] > svg > :not([data-hit]), .shape-label')].flatMap(x => { const r = x.getBoundingClientRect(); return [(r.x - origin.x) / k, (r.y - origin.y) / k, r.width / k, r.height / k]; });
    })()`);
    return boxes;
  };
  await click('#theme');
  await set('#theme-base', 'eevl-dark');
  assert.equal(await css('[data-object="seta-1"] path', 'stroke'), 'rgb(120, 190, 238)');
  const inEditor = await drawn();
  await page.shot('l4b-editor');
  await click('#save-lesson');
  const file = join(folder, 'aula.html');
  const saved = await page.wait(() => readFile(file, 'utf8'), 'Aula salva');
  assert.match(saved, /<div aria-label="Do cliente ao servidor" data-arrow-end="closed" data-direction="right-down"[^>]* data-shape="arrow" id="seta-1"><\/div>/);
  assert.doesNotMatch(/<main[\s\S]*<\/main>/.exec(saved)[0], /<svg|data-stroke="accent"| style=/);
  await page.cdp('Page.navigate', { url: pathToFileURL(file).href });
  await page.wait(() => ev("location.protocol === 'file:' && !!document.querySelector('.lecture-bar')"), 'Apresentação');
  const inPlayer = await drawn();
  assert.equal(inPlayer.length, inEditor.length);
  inPlayer.forEach((value, index) => assert.ok(Math.abs(value - inEditor[index]) <= 1, `Forma no arquivo: ${value} e ${inEditor[index]}`));
  assert.equal(await css('#seta-1 path', 'stroke'), 'rgb(120, 190, 238)');
  assert.deepEqual(await ev("[document.querySelector('#seta-1').getAttribute('role'), document.querySelector('#forma-1').getAttribute('role'), document.querySelector('#forma-2').textContent]"), ['img', null, 'Servidor']);
  await page.shot('l4b-aula');
  const { data } = await page.cdp('Page.printToPDF', { preferCSSPageSize: true, printBackground: true });
  const pdf = Buffer.from(data, 'base64');
  assert.equal((pdf.toString('latin1').match(/\/Type\s*\/Page\b/g) ?? []).length, 1);
  if (process.env.SHOTS) await writeFile(join(process.env.SHOTS, 'l4b.pdf'), pdf);
  await page.size(390, 844, true);
  await page.wait(async () => Math.abs((await ev("document.querySelector('.sheet').getBoundingClientRect().width")) - 390) < 1, 'Slide com formas em escala no celular');
  assert.equal(await ev("document.documentElement.hasAttribute('data-lecture-flow')"), false);
  await page.size(1440, 940);

  if (single) await page.cdp('Page.navigate', { url: single });
  else await page.navigate('/experiments/lecture-l2/?example=sistemas-arquivos');
  await page.wait(() => ev("document.querySelectorAll('#slide-list li').length === 3"), 'Editor');
  await setFile('#lesson-file', file);
  await page.wait(() => ev("!!document.querySelector('[data-object=\"seta-1\"]')"), 'Aula reaberta');
  // The served editor loads KaTeX on demand: the label has its final size when the equation is drawn.
  await page.wait(() => ev("!!document.querySelector('[data-object=\"forma-1\"] .shape-label code[data-drawn]')"), 'Equação do rótulo redesenhada');
  const again = await drawn();
  assert.equal(again.length, inEditor.length);
  again.forEach((value, index) => assert.ok(Math.abs(value - inEditor[index]) <= 1, `Forma reaberta: ${value} e ${inEditor[index]}`));
  assert.deepEqual(page.runtimeErrors.filter(text => !text.includes('favicon.ico')), []);
  console.log('OK: arquivo com as mesmas formas, tema, PDF, celular e reabertura.');
} finally {
  await page?.close();
  await rm(folder, { recursive: true, force: true });
}
