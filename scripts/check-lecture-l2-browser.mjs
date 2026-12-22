import assert from 'node:assert/strict';
import { mkdtemp, readFile, writeFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { launchPage } from './lib/browser-page.mjs';

const folder = await mkdtemp(join(tmpdir(), 'eevl-lecture-l2-'));
let page;
try {
  page = await launchPage();
  await page.size(1440, 940);
  await page.navigate('/experiments/lecture-l2/?example=sistemas-arquivos');
  await page.wait(() => page.ev("document.querySelectorAll('#slide-list li').length === 3"), 'Aula de referência carregada');
  const click = selector => page.ev(`document.querySelector(${JSON.stringify(selector)}).click()`);
  const set = (selector, value, type = 'input') => page.ev(`(() => {
    const input = document.querySelector(${JSON.stringify(selector)});
    input.value = ${JSON.stringify(value)};
    input.dispatchEvent(new Event(${JSON.stringify(type)}, { bubbles: true }));
  })()`);
  const field = selector => page.ev(`document.querySelector(${JSON.stringify(selector)}).value`);
  const setFile = async (selector, file) => {
    const { root } = await page.cdp('DOM.getDocument');
    const { nodeId } = await page.cdp('DOM.querySelector', { nodeId: root.nodeId, selector });
    await page.cdp('DOM.setFileInputFiles', { nodeId, files: [file] });
  };
  const drag = async (selector, dx, dy) => {
    const start = await page.ev(`(() => {
      const target = document.querySelector(${JSON.stringify(selector)});
      target.scrollIntoView({block:'center'});
      const rect = target.getBoundingClientRect();
      return {x: rect.x + rect.width / 2, y: rect.y + rect.height / 2};
    })()`);
    const end = { x: start.x + dx, y: start.y + dy };
    await page.cdp('Input.dispatchMouseEvent', { type: 'mousePressed', ...start, button: 'left', buttons: 1, clickCount: 1 });
    await page.cdp('Input.dispatchMouseEvent', { type: 'mouseMoved', ...end, button: 'left', buttons: 1 });
    await page.cdp('Input.dispatchMouseEvent', { type: 'mouseReleased', ...end, button: 'left' });
  };

  await click('[data-object="mapa-nfs"] tbody td:nth-child(3)');
  await set('[data-cell-input]', 'Configuração revisada no L2');
  assert.equal(await page.ev("document.querySelector('[data-cell-selected]').textContent"), 'Configuração revisada no L2');
  await click('[data-slide="atualizacao-perdida"]');
  await click('[data-object="conferir-arquivo"]');
  assert.match(await field('[data-field="text-1"]'), /^\*\*4 — No cliente:\*\* /);
  await set('[data-field="text-1"]', '**4 — No cliente:** Leia o arquivo e explique o limite perdido.');
  assert.match(await page.ev("document.querySelector('[data-object=conferir-arquivo]').textContent"), /limite perdido/);
  const y = Number(await field('[data-field="y"]'));
  await drag('[data-object="conferir-arquivo"] [data-move]', 20, 26);
  const moved = Number(await field('[data-field="y"]'));
  assert.ok(moved > y);
  const width = Number(await field('[data-field="width"]'));
  await drag('[data-object="conferir-arquivo"] [data-resize]', -90, 16);
  const resized = Number(await field('[data-field="width"]'));
  assert.ok(resized < width);
  await click('#undo');
  assert.equal(Number(await field('[data-field="width"]')), width);
  await click('#redo');
  assert.equal(Number(await field('[data-field="width"]')), resized);
  const x = Number(await field('[data-field="x"]'));
  await page.ev("document.querySelector('[data-object=conferir-arquivo]').focus()");
  await page.cdp('Input.dispatchKeyEvent', { type: 'keyDown', key: 'ArrowRight', code: 'ArrowRight', windowsVirtualKeyCode: 39, modifiers: 8 });
  await page.cdp('Input.dispatchKeyEvent', { type: 'keyUp', key: 'ArrowRight', code: 'ArrowRight', windowsVirtualKeyCode: 39, modifiers: 8 });
  assert.equal(Number(await field('[data-field="x"]')), x + 12);

  await page.cdp('Page.setDownloadBehavior', { behavior: 'allow', downloadPath: folder });
  await click('#save-lesson');
  const file = join(folder, 'sistemas-arquivos.html');
  const saved = await page.wait(() => readFile(file, 'utf8'), 'HTML salvo pelo editor');
  assert.match(saved, /Configuração revisada no L2/);
  assert.match(saved, /limite perdido/);
  assert.match(saved, /<pre id="sobrescrever-arquivo"><code>/);
  assert.match(saved, /id="nota-professor" hidden/);
  await setFile('#lesson-file', file);
  await page.wait(() => page.ev("document.querySelector('[data-object=mapa-nfs] tbody td:nth-child(3)')?.textContent === 'Configuração revisada no L2'"), 'HTML reaberto no editor');
  await click('[data-slide="atualizacao-perdida"]');
  await click('[data-object="conferir-arquivo"]');
  assert.equal(Number(await field('[data-field="y"]')), moved);
  assert.equal(Number(await field('[data-field="width"]')), resized);
  console.log('OK: célula, texto, movimento, tamanho e histórico persistiram no HTML reaberto.');

  await click('#new-lesson');
  await click('#add-slide');
  await click('#add-slide');
  assert.equal(await page.ev("document.querySelectorAll('#slide-list li').length"), 3);
  await click('#organize');
  assert.equal(await page.ev("document.querySelector('#slide-grid').open && document.querySelectorAll('#grid-list li').length === 3"), true);
  await click('#grid-list li:nth-child(3) [data-direction="-1"]');
  await click('#close-grid');
  assert.equal(await page.ev("document.querySelectorAll('#slide-list li')[1].querySelector('button').dataset.slide"), 'slide-3');
  await click('#add-text');
  assert.ok(await page.ev("document.querySelector('[data-object=texto-1] p')"));
  const png = join(folder, 'pixel.png');
  await writeFile(png, Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+aP1sAAAAASUVORK5CYII=', 'base64'));
  await setFile('#image-file', png);
  await page.wait(() => page.ev("document.querySelector('[data-object=imagem-1] img')?.naturalWidth === 1"), 'Imagem incorporada');
  await set('[data-field="alt"]', 'Imagem para validação');
  assert.equal(await page.ev("document.querySelector('[data-object=imagem-1] img').alt"), 'Imagem para validação');
  await set('#language', 'es', 'change');
  assert.equal(await page.ev("document.querySelector('#save-lesson').textContent"), 'Guardar HTML');
  await set('#language', 'en', 'change');
  assert.equal(await page.ev("document.querySelector('#save-lesson').textContent"), 'Save HTML');
  await page.size(390, 844, true);
  assert.equal(await page.ev('document.documentElement.scrollWidth === innerWidth'), true);
  assert.deepEqual(page.runtimeErrors, []);
  console.log('OK: criação e ordem dos slides, texto, imagem, idiomas e layout em tela estreita.');

  await page.size(1280, 900);
  await setFile('#lesson-file', fileURLToPath(new URL('../experiments/lecture-l2/resposta-rc.html', import.meta.url)));
  await page.wait(() => page.ev("document.querySelector('[data-object=curva-rc] img')?.naturalWidth === 590"), 'Segunda aula, com imagem e equação');
  assert.match(await page.ev("document.querySelector('[data-object=expressao] code').textContent"), /v_C\(t\)/);
  await click('#save-lesson');
  const rc = await page.wait(() => readFile(join(folder, 'resposta-rc.html'), 'utf8'), 'Segunda aula salva');
  assert.match(rc, /<code data-math="inline">v_C\(t\)/);
  assert.match(rc, /src="data:image\/png;base64,/);
  assert.deepEqual(page.runtimeErrors, []);
  console.log('OK: a segunda aula abre e volta a salvar a imagem incorporada e o LaTeX.');
} finally {
  await page?.close();
  await rm(folder, { recursive: true, force: true });
}
