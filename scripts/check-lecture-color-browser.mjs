// Text color and highlighter: chosen in the bar of the text being written and in the bar above the slide.
import assert from 'node:assert/strict';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { buildLecturePage } from '../assets/js/lecture/page.js';
import { blankLecture } from '../assets/js/lecture/editor-state.js';
import { launchPage } from './lib/browser-page.mjs';

const folder = await mkdtemp(join(tmpdir(), 'lecture-color-'));
let page;
try {
  page = await launchPage({ shots: process.env.SHOTS });
  const { ev } = page;
  await page.size(1440, 900);
  await page.navigate('/experiments/lecture-l2/');
  await page.wait(() => ev("document.querySelectorAll('#slide-list li').length === 1"), 'Editor');
  const click = selector => ev(`document.querySelector(${JSON.stringify(selector)}).click()`);
  const style = (selector, name) => ev(`getComputedStyle(document.querySelector(${JSON.stringify(selector)})).${name}`);
  const select = word => ev(`(() => {
    const walker = document.createTreeWalker(document.querySelector('.rich-edit'), 4);
    while (walker.nextNode()) {
      const at = walker.currentNode.data.indexOf('${word}');
      if (at !== -1) { getSelection().setBaseAndExtent(walker.currentNode, at, walker.currentNode, at + ${word.length}); return true; }
    }
  })()`);

  await click('#add-text');
  await page.wait(() => ev("!!document.querySelector('.stage-object[data-selected]')"), 'Caixa nova');
  await ev("document.querySelector('.stage-object[data-selected]').focus()");
  for (const kind of ['keyDown', 'keyUp']) await page.cdp('Input.dispatchKeyEvent', { type: kind, key: 'Enter', code: 'Enter', windowsVirtualKeyCode: 13, ...(kind === 'keyDown' ? { text: '\r' } : {}) });
  await page.wait(() => ev("document.activeElement.className === 'rich-edit'"), 'Cursor no texto');
  for (const character of 'tensao de fase') await page.cdp('Input.dispatchKeyEvent', { type: 'char', text: character });
  assert.equal(await select('tensao'), true);
  await click('.rich-bar [data-ink-choice="color"]');
  assert.equal(await ev("document.querySelector('.ink-panel').hidden"), false);
  if (process.env.SHOTS) await page.shot('cor-do-texto');
  await click('.rich-bar .ink-panel [data-ink="red"]');
  assert.equal(await style('.rich-edit [data-color="red"]', 'color'), 'rgb(211, 47, 47)');
  assert.equal(await ev('getSelection().toString()'), 'tensao', 'a seleção continua');
  assert.equal(await ev("document.querySelector('.ink-panel').hidden"), true);
  await click('.rich-bar [data-ink-choice="highlight"]');
  await click('.rich-bar .ink-panel [data-ink="yellow"]');
  assert.equal(await style('.rich-edit [data-highlight="yellow"]', 'backgroundColor'), 'rgb(255, 241, 118)');
  await click('.rich-bar [data-ink-choice="highlight"]');
  await click('.rich-bar .ink-panel [data-ink="theme"]');
  assert.equal(await ev("!!document.querySelector('.rich-edit [data-highlight]')"), false, 'o marca-texto sai');
  assert.equal(await ev("!!document.querySelector('.rich-edit [data-color=\"red\"]')"), true);
  console.log('OK: cor e marca-texto no trecho selecionado, sem perder a seleção.');

  await ev("document.querySelector('.rich-edit').focus()");
  for (const kind of ['rawKeyDown', 'keyUp']) await page.cdp('Input.dispatchKeyEvent', { type: kind, key: 'Escape', code: 'Escape', windowsVirtualKeyCode: 27 });
  await page.wait(() => ev("document.querySelector('.rich-layer').hidden"), 'Texto fechado');
  assert.equal(await style('.stage-object [data-color="red"]', 'color'), 'rgb(211, 47, 47)');
  await click('#context-bar [data-context="text-color"]');
  await click('.context-menu [data-value="blue"]');
  assert.equal(await ev("!!document.querySelector('.stage-object [data-color=\"red\"]')"), false, 'a cor da caixa toma o lugar da do trecho');
  assert.equal(await style('.stage-object [data-color="blue"]', 'color'), 'rgb(30, 111, 208)');
  await click('#undo');
  assert.equal(await ev("!!document.querySelector('.stage-object [data-color=\"red\"]')"), true);
  console.log('OK: a barra de cima pinta a caixa toda, em um passo do histórico.');

  // In an empty box, the highlighter chosen before the first letter is of what is written.
  await page.cdp('Page.bringToFront');
  await click('#add-text');
  await ev("[...document.querySelectorAll('.stage-object[data-selected]')].at(-1).focus()");
  for (const kind of ['keyDown', 'keyUp']) await page.cdp('Input.dispatchKeyEvent', { type: kind, key: 'Enter', code: 'Enter', windowsVirtualKeyCode: 13, ...(kind === 'keyDown' ? { text: '\r' } : {}) });
  await page.wait(() => ev("document.activeElement.className === 'rich-edit'"), 'Cursor na caixa vazia');
  await click('.rich-bar [data-ink-choice="highlight"]');
  await click('.rich-bar .ink-panel [data-ink="pink"]');
  for (const character of 'nova') await page.cdp('Input.dispatchKeyEvent', { type: 'char', text: character });
  assert.equal(await ev("document.querySelector('.rich-edit [data-highlight=\"pink\"]')?.textContent"), 'nova');
  console.log('OK: o marca-texto escolhido antes de escrever vale para o que se escreve.');

  // The text of a filled shape: the colour that goes with the fill, until one is chosen. The choice is undone, saved and opened again.
  const label = ".stage-object:has([data-shape]) .shape-label", automatic = 'rgb(17, 17, 17)', chosen = 'rgb(211, 47, 47)';
  const shaped = blankLecture('pt-BR', 'Forma', 'Início');
  shaped.slides[0].objects.push({ id: 'forma', layout: { x: 100, y: 100, width: 200, height: 80, layer: 0 }, content: { tag: 'div', attrs: { 'data-shape': 'box', 'data-fill': '#5fa8ff' }, children: ['texto'] } });
  const source = join(folder, 'forma.html');
  await writeFile(source, buildLecturePage(shaped));
  await page.cdp('Page.setDownloadBehavior', { behavior: 'allow', downloadPath: folder });
  await ev('(window.confirm = () => true, window.showSaveFilePicker = undefined, 1)');
  const openFile = async () => {
    const { root } = await page.cdp('DOM.getDocument'), { nodeId } = await page.cdp('DOM.querySelector', { nodeId: root.nodeId, selector: '#lesson-file' });
    await page.cdp('DOM.setFileInputFiles', { nodeId, files: [source] });
  };
  await openFile();
  await page.wait(() => ev(`document.querySelector('${label}')?.textContent === 'texto'`), 'Aula com a forma');
  assert.equal(await style(label, 'color'), automatic);
  await ev("document.querySelector('.stage-object:has([data-shape])').focus()");
  await page.wait(() => ev("!!document.querySelector('#context-bar [data-context=\"text-color\"]')"), 'Barra da forma');
  await click('#context-bar [data-context="text-color"]');
  await click('.context-menu [data-value="red"]');
  assert.equal(await style(label, 'color'), chosen);
  await click('#undo');
  assert.equal(await style(label, 'color'), automatic);
  await click('#redo');
  assert.equal(await style(label, 'color'), chosen);
  await rm(source);
  await click('#save-lesson');
  const written = await page.wait(() => readFile(source, 'utf8').then(text => text.includes('</html>') && text), 'Aula salva');
  assert.match(written, /<div[^>]* data-color="red"[^>]*>texto<\/div>/);
  await click('#new-lesson');
  await page.wait(() => ev(`!document.querySelector('${label}')`), 'Aula nova');
  await openFile();
  await page.wait(() => ev(`!!document.querySelector('${label}')`), 'Aula reaberta');
  assert.equal(await style(label, 'color'), chosen);
  console.log('OK: a cor escolhida para o texto da forma vale no slide, no desfazer e ao reabrir; sem escolha, ela segue o preenchimento.');

  // The saved file paints by itself, also in a dark theme.
  const lesson = blankLecture('pt-BR', 'Aula', 'Início');
  lesson.theme = { base: 'eevl-dark' };
  lesson.slides[0].objects.push({ id: 'caixa', content: { tag: 'div', attrs: { 'data-role': 'text' }, children: [{ tag: 'p', attrs: {}, children: [
    { tag: 'span', attrs: { 'data-highlight': 'green' }, children: ['claro'] }, ' e ', { tag: 'span', attrs: { 'data-color': 'orange' }, children: ['laranja'] },
  ] }] } });
  // Links in text of two colors, one inside the other, in both orders of the list of colors, and over a highlighter.
  const link = id => ({ tag: 'a', attrs: { href: `https://example.com/${id}` }, children: [id] });
  const span = (attrs, child) => ({ tag: 'span', attrs, children: [child] });
  for (const [id, outer, inner] of [['azul-vermelho', 'blue', { 'data-color': 'red' }], ['vermelho-azul', 'red', { 'data-color': 'blue' }], ['branco-marcado', 'white', { 'data-highlight': 'yellow' }]]) {
    lesson.slides[0].objects.push({ id, content: { tag: 'div', attrs: { 'data-role': 'text', 'data-color': outer }, children: [{ tag: 'p', attrs: {}, children: [span(inner, link(id))] }] } });
  }
  // The text of a filled shape: the colour that goes with the fill, or the chosen one.
  const layout = y => ({ x: 0, y, width: 200, height: 60, layer: 0 });
  for (const [id, y, color] of [['forma-automatica', 300, {}], ['forma-escolhida', 380, { 'data-color': 'white' }]]) {
    lesson.slides[0].objects.push({ id, layout: layout(y), content: { tag: 'div', attrs: { 'data-shape': 'box', 'data-fill': '#5fa8ff', ...color }, children: ['texto'] } });
  }
  const file = join(folder, 'cores.html');
  await writeFile(file, buildLecturePage(lesson));
  await page.cdp('Page.handleJavaScriptDialog', { accept: true }).catch(() => {});
  await ev('window.onbeforeunload = null');
  void page.cdp('Page.navigate', { url: pathToFileURL(file).href }).catch(() => {});
  await page.sleep(500);
  await page.cdp('Page.handleJavaScriptDialog', { accept: true }).catch(() => {});
  await page.wait(() => ev("!!document.querySelector('.sheet [data-highlight]')"), 'Apresentação');
  assert.equal(await style('.sheet [data-highlight]', 'color'), 'rgb(17, 17, 17)', 'texto escuro sobre o marca-texto');
  assert.equal(await style('.sheet [data-color="orange"]', 'color'), 'rgb(217, 104, 11)');
  const linkColor = id => style(`.sheet a[href$="/${id}"]`, 'color');
  assert.equal(await linkColor('azul-vermelho'), 'rgb(211, 47, 47)');
  assert.equal(await linkColor('vermelho-azul'), 'rgb(30, 111, 208)');
  assert.equal(await linkColor('branco-marcado'), 'rgb(17, 17, 17)', 'legível sobre o marca-texto, mesmo em caixa branca');
  assert.equal(await style('#forma-automatica .shape-label', 'color'), 'rgb(17, 17, 17)');
  assert.equal(await style('#forma-escolhida .shape-label', 'color'), 'rgb(255, 255, 255)');
  assert.deepEqual(page.runtimeErrors, []);
  console.log('OK: o arquivo salvo mostra as cores, com texto legível sobre o marca-texto.');
} finally {
  await page?.close();
  await rm(folder, { recursive: true, force: true });
}
