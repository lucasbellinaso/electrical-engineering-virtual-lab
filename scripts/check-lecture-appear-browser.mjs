// What appears one click at a time: chosen in the editor, followed by the keys and by the bar in the saved file.
import assert from 'node:assert/strict';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { buildLecturePage } from '../assets/js/lecture/page.js';
import { blankLecture } from '../assets/js/lecture/editor-state.js';
import { launchPage } from './lib/browser-page.mjs';

const folder = await mkdtemp(join(tmpdir(), 'lecture-appear-'));
let page;
try {
  page = await launchPage({ shots: process.env.SHOTS });
  const { ev } = page;
  await page.size(1440, 900);
  await page.navigate('/experiments/lecture-l2/');
  await page.wait(() => ev("document.querySelectorAll('#slide-list li').length === 1"), 'Editor');
  const click = selector => ev(`document.querySelector(${JSON.stringify(selector)}).click()`);
  const press = async (key, code, keyCode) => {
    for (const type of ['rawKeyDown', 'keyUp']) await page.cdp('Input.dispatchKeyEvent', { type, key, code, windowsVirtualKeyCode: keyCode });
  };

  await click('#add-shape');
  await click('.shape-choice[data-choice="rectangle"]');
  await page.wait(() => ev("!!document.querySelector('#context-bar [data-context=appear]')"), 'Escolha na barra');
  await click('#context-bar [data-context="appear"]');
  assert.deepEqual(await ev("[...document.querySelectorAll('.context-menu [data-value]')].map(x => x.dataset.value)"), ['none', 'object'], 'uma forma vem inteira');
  await click('.context-menu [data-value="object"]');
  assert.match(await ev("document.querySelector('#context-bar [data-context=appear]').title"), /click|clique/i);
  await click('#undo');
  assert.match(await ev("document.querySelector('#context-bar [data-context=appear]').title"), /slide/i);
  console.log('OK: a escolha fica na barra, em um passo do histórico.');

  const lesson = blankLecture('pt-BR', 'Aula', 'Início');
  const line = text => ({ tag: 'li', attrs: {}, children: [text] });
  lesson.slides[0].objects.push(
    { id: 'lista', appear: 'items', content: { tag: 'div', attrs: { 'data-role': 'text' }, children: [{ tag: 'p', attrs: {}, children: ['um'] }, { tag: 'ul', attrs: {}, children: [line('dois'), line('tres')] }] } },
    { id: 'forma', appear: 'object', layout: { x: 600, y: 200, width: 120, height: 80, layer: 0 }, content: { tag: 'div', attrs: { 'data-shape': 'box' }, children: ['quatro'] } });
  const second = structuredClone(lesson.slides[0]);
  Object.assign(second, { id: 'outro', title: 'Outro', objects: [] });
  delete second.section;
  lesson.slides.push(second);
  const html = buildLecturePage(lesson);
  assert.deepEqual(html.match(/ data-appear="[a-z]+"/g), [' data-appear="items"', ' data-appear="object"']);
  const file = join(folder, 'passos.html');
  await writeFile(file, html);
  await ev('window.onbeforeunload = null');
  void page.cdp('Page.navigate', { url: pathToFileURL(file).href }).catch(() => {});
  await page.sleep(500);
  await page.cdp('Page.handleJavaScriptDialog', { accept: true }).catch(() => {});
  await page.wait(() => ev("!!document.querySelector('.sheet [data-appear]')"), 'Apresentação');
  /** The slide seen and, in the first one, the words that are seen. */
  const seen = () => ev(`[[...document.querySelectorAll('main > section')].findIndex(x => !x.hidden),
    ['um', 'dois', 'tres', 'quatro'].filter(word => { const x = [...document.querySelectorAll('main > section:first-of-type :is(p, li, .shape-label)')].find(node => node.closest('.object-ghost') === null && node.textContent === word); return x && getComputedStyle(x).visibility === 'visible'; }).join(' ')]`);
  const next = () => press('PageDown', 'PageDown', 34);
  const back = () => press('PageUp', 'PageUp', 33);
  assert.deepEqual(await seen(), [0, '']);
  for (const words of ['um', 'um dois', 'um dois tres', 'um dois tres quatro']) {
    await next();
    assert.deepEqual(await seen(), [0, words]);
  }
  await next();
  assert.equal((await seen())[0], 1);
  await back();
  assert.deepEqual(await seen(), [0, 'um dois tres quatro'], 'na volta, o slide vem completo');
  await back();
  assert.deepEqual(await seen(), [0, 'um dois tres']);
  await press('Home', 'Home', 36);
  await click('[data-next]');
  assert.deepEqual(await seen(), [0, 'um dois tres quatro'].map((value, at) => at ? 'um dois tres quatro' : value), 'ir ao slide atual não apaga');
  console.log('OK: um clique por item, depois a forma, depois o próximo slide, e o caminho de volta.');

  await click('[data-mode]');
  assert.deepEqual(await seen().then(([, words]) => words.includes('um dois tres')), true, 'a leitura mostra tudo');
  await click('[data-mode]');
  await page.cdp('Emulation.setEmulatedMedia', { media: 'print' });
  assert.equal(await ev("[...document.querySelectorAll('[data-lecture-waiting]')].every(x => getComputedStyle(x).visibility === 'visible')"), true);
  await page.cdp('Emulation.setEmulatedMedia', { media: '' });
  assert.deepEqual(page.runtimeErrors, []);
  console.log('OK: a leitura e o papel mostram tudo.');
} finally {
  await page?.close();
  await rm(folder, { recursive: true, force: true });
}
