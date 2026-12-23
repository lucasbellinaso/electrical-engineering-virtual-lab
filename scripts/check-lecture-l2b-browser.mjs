import assert from 'node:assert/strict';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { launchPage } from './lib/browser-page.mjs';

const folder = await mkdtemp(join(tmpdir(), 'eevl-lecture-l2b-'));
let page;
try {
  page = await launchPage();
  await page.size(1440, 1000);
  await page.cdp('Page.setDownloadBehavior', { behavior: 'allow', downloadPath: folder });
  const open = async () => {
    await page.navigate('/experiments/lecture-l2/?example=sistemas-arquivos');
    await page.wait(() => page.ev("document.querySelectorAll('#slide-list li').length === 3"), 'Aula de referência carregada');
  };
  const click = selector => page.ev(`document.querySelector(${JSON.stringify(selector)}).click()`);
  const set = (selector, value, type = 'change') => page.ev(`(() => {
    const input = document.querySelector(${JSON.stringify(selector)});
    input.value = ${JSON.stringify(value)};
    input.dispatchEvent(new Event(${JSON.stringify(type)}, { bubbles: true }));
  })()`);
  const css = (selector, property) => page.ev(`getComputedStyle(document.querySelector(${JSON.stringify(selector)})).getPropertyValue(${JSON.stringify(property)})`);
  const text = selector => page.ev(`document.querySelector(${JSON.stringify(selector)}).textContent`);
  const setFile = async (selector, file) => {
    const { root } = await page.cdp('DOM.getDocument');
    const { nodeId } = await page.cdp('DOM.querySelector', { nodeId: root.nodeId, selector });
    await page.cdp('DOM.setFileInputFiles', { nodeId, files: [file] });
  };
  const LIGHT = 'rgb(255, 255, 255)', DARK = 'rgb(16, 28, 37)', PAPER = 'rgb(251, 247, 238)', BOARD = 'rgb(23, 58, 47)';

  await open();
  const content = await text('#blocks');
  assert.equal(await css('#sheet', 'background-color'), LIGHT);
  await click('#theme');
  await set('#theme-base', 'eevl-dark');
  assert.equal(await css('#sheet', 'background-color'), DARK);
  assert.equal(await css('[data-object="mapa-nfs"] th', 'background-color'), 'rgb(28, 48, 62)');
  assert.equal(await text('#blocks'), content);
  assert.equal(await page.ev(`[...document.querySelectorAll('#slide-list .thumb')].every(x => getComputedStyle(x).backgroundColor === '${DARK}')`), true);
  await set('[data-theme="accent"]', '#ffcc66', 'input');
  await set('[data-theme="accent"]', '#ffdd77', 'input');
  await set('[data-theme="accent"]', '#ffdd77');
  await set('[data-theme="size"]', '24');
  assert.equal(await css('#sheet', 'font-size'), '24px');
  await click('#undo');
  assert.equal(await css('#sheet', 'font-size'), '21px');
  await click('#undo');
  assert.equal(await css('#sheet', '--lecture-accent'), '#78beee');
  await click('#redo');
  assert.equal(await css('#sheet', '--lecture-accent'), '#ffdd77');
  await set('[data-theme="text"]', '#203040', 'input');
  assert.equal(await page.ev("document.querySelector('#theme-contrast').dataset.low"), 'true');
  await click('#undo');
  assert.equal(await page.ev("document.querySelector('#theme-contrast').dataset.low"), 'false');
  console.log('OK: tema da aula aplicado ao palco e às miniaturas, ajustes, histórico e aviso de contraste.');

  await click('#slide-list li:nth-child(2) button');
  await set('#theme-scope', 'slide');
  await set('#theme-base', 'paper');
  assert.equal(await css('#sheet', 'background-color'), PAPER);
  assert.match(await css('#sheet', 'font-family'), /Georgia/);
  await click('#slide-list li:nth-child(3) button');
  assert.equal(await css('#sheet', 'background-color'), DARK);
  await click('#save-lesson');
  const file = join(folder, 'sistemas-arquivos.html');
  const saved = await page.wait(() => readFile(file, 'utf8'), 'HTML salvo');
  assert.match(saved, /data-theme-base="eevl-dark" data-theme-accent="#ffdd77"/);
  assert.match(saved, /<section id="[a-z-]+" data-theme-base="paper">/);
  assert.doesNotMatch(saved, / style=/);
  await open();
  assert.equal(await css('#sheet', 'background-color'), LIGHT);
  await setFile('#lesson-file', file);
  await page.wait(async () => await css('#sheet', 'background-color') === DARK, 'Tema da aula reaberta');
  console.log('OK: tema do slide, gravação em atributos e reabertura.');

  await click('#theme');
  await click('#theme-export');
  const themeFile = join(folder, 'tema.eevl-theme.json');
  assert.equal(JSON.parse(await page.wait(() => readFile(themeFile, 'utf8'), 'Tema exportado')).theme.accent, '#ffdd77');
  await open();
  await click('#theme');
  await set('#theme-person', 'board');
  assert.equal(await css('#sheet', 'background-color'), BOARD);
  await setFile('#theme-file', themeFile);
  await page.wait(async () => await css('#sheet', 'background-color') === DARK, 'Tema do professor importado');
  await open();
  assert.equal(await css('#sheet', 'background-color'), DARK);
  await click('#new-lesson');
  await click('#save-lesson');
  const fresh = await page.wait(() => readFile(join(folder, 'aula.html'), 'utf8'), 'Aula nova salva');
  assert.match(fresh, /<main [^>]*data-theme-base="eevl-dark" data-theme-accent="#ffdd77"/);
  await click('#theme');
  await click('#theme-clear-course');
  await set('#theme-person', 'board');
  await click('#reference');
  await page.wait(() => page.ev("document.querySelectorAll('#slide-list li').length === 3"), 'Aula sem tema');
  await set('#theme-scope', 'slide');
  await set('[data-theme="size"]', '26');
  await rm(file);
  await click('#save-lesson');
  assert.match(await page.wait(() => readFile(file, 'utf8'), 'Ajuste de slide salvo'), /<section id="[a-z-]+" data-theme-base="board" data-theme-size="26">/);
  await set('#theme-person', '');
  console.log('OK: padrão pessoal, tema do professor importado e copiado para a aula nova.');

  for (const language of ['en', 'es', 'pt-BR']) {
    await set('#language', language);
    assert.equal(await page.ev("[...document.querySelectorAll('#theme-panel [data-label], #theme-panel option')].every(x => x.textContent && !x.textContent.startsWith('theme-'))"), true);
  }
  await page.size(390, 844, true);
  assert.equal(await page.ev('document.documentElement.scrollWidth === innerWidth'), true);
  assert.deepEqual(page.runtimeErrors, []);
  console.log('OK: três idiomas, tela estreita e nenhuma violação da CSP.');

  await page.size(1280, 900);
  const local = join(folder, 'local.html');
  await writeFile(local, saved);
  const url = pathToFileURL(local).href;
  await page.cdp('Page.navigate', { url });
  await page.wait(() => page.ev(`location.href === ${JSON.stringify(url)} && document.readyState === 'complete'`), 'Aula aberta direto no navegador');
  assert.equal(await css('main > section:nth-of-type(1)', 'background-color'), DARK);
  assert.equal(await css('main > section:nth-of-type(2)', 'background-color'), PAPER);
  assert.equal(await css('#nota-professor', 'display'), 'none');
  if (process.env.SHOTS) {
    const { data } = await page.cdp('Page.captureScreenshot', { format: 'png' });
    await writeFile(join(process.env.SHOTS, 'arquivo.png'), Buffer.from(data, 'base64'));
  }
  console.log('OK: o arquivo salvo mostra o tema sem o editor, com a nota docente oculta.');
} finally {
  await page?.close();
  await rm(folder, { recursive: true, force: true });
}
