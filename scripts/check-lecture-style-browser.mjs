// Font, size and alignment of a text: part of it, the whole object, a cell, a shape and the title, in the editor and in the saved file.
import assert from 'node:assert/strict';
import { mkdir, mkdtemp, readFile, rm } from 'node:fs/promises';
import { join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { launchPage } from './lib/browser-page.mjs';

const artifacts = fileURLToPath(new URL('../artifacts/', import.meta.url));
await mkdir(artifacts, { recursive: true });
const folder = await mkdtemp(join(artifacts, 'lecture-style-'));
const [CTRL, SHIFT] = [2, 8];
let page;
try {
  page = await launchPage({ shots: process.env.SHOTS });
  const { ev } = page;
  await page.cdp('Page.setDownloadBehavior', { behavior: 'allow', downloadPath: folder });
  await page.size(1366, 768);
  await page.navigate('/experiments/lecture-l2/');
  await page.wait(() => ev("document.querySelectorAll('#slide-list li').length === 1"), 'Editor');
  const language = value => ev(`(() => { const x = document.querySelector('#language'); x.value = '${value}'; x.dispatchEvent(new Event('change', { bubbles: true })); })()`);
  await language('pt-BR');
  const click = selector => ev(`document.querySelector(${JSON.stringify(selector)}).click()`);
  const codes = { Escape: 27, Enter: 13, Tab: 9, Backspace: 8, Delete: 46, End: 35, Home: 36, ArrowUp: 38, ArrowDown: 40, ArrowLeft: 37, ArrowRight: 39 };
  const press = async (key, modifiers = 0, times = 1) => {
    const digit = /^\d$/.test(key);
    const letter = key.length === 1;
    const text = key === 'Enter' ? '\r' : undefined;
    for (let count = 0; count < times; count++) for (const type of [text ? 'keyDown' : 'rawKeyDown', 'keyUp']) {
      await page.cdp('Input.dispatchKeyEvent', { type, key: digit && modifiers & SHIFT ? { 7: '&', 8: '*' }[key] : key, code: digit ? `Digit${key}` : letter ? `Key${key.toUpperCase()}` : key,
        windowsVirtualKeyCode: codes[key] ?? key.toUpperCase().charCodeAt(0), modifiers, ...(text && type === 'keyDown' ? { text } : {}) });
    }
  };
  const type = async text => { for (const character of text) await page.cdp('Input.dispatchKeyEvent', { type: 'char', text: character }); };
  const mouse = async (selector, clicks = 1) => {
    const at = await ev(`(() => { const r = document.querySelector(${JSON.stringify(selector)}).getBoundingClientRect(); return { x: r.x + r.width / 2, y: r.y + r.height / 2 }; })()`);
    for (let clickCount = 1; clickCount <= clicks; clickCount++) for (const kind of ['mousePressed', 'mouseReleased']) {
      await page.cdp('Input.dispatchMouseEvent', { type: kind, ...at, button: 'left', clickCount, buttons: kind === 'mousePressed' ? 1 : 0 });
      if (kind === 'mousePressed') await page.sleep(90);
    }
    await page.sleep(30);
  };
  const field = () => ev("document.querySelector('[data-field=\"text-1\"]').value");
  const choose = (selector, value) => ev(`(() => { const x = document.querySelector('${selector}'); x.focus(); x.value = '${value}'; x.dispatchEvent(new Event('change', { bubbles: true })); })()`);
  const chosen = selector => ev(`document.querySelector('${selector}').value`);
  const css = (selector, name) => ev(`getComputedStyle(document.querySelector(${JSON.stringify(selector)}))[${JSON.stringify(name)}]`);
  const editing = () => ev("document.activeElement.className === 'rich-edit'");
  const select = async word => {
    await ev(`(() => { const walker = document.createTreeWalker(document.querySelector('.rich-edit'), 4);
      while (walker.nextNode()) { const at = walker.currentNode.data.indexOf('${word}'); if (at !== -1) { getSelection().setBaseAndExtent(walker.currentNode, at, walker.currentNode, at + ${word.length}); return; } } })()`);
    await page.sleep(30);
  };
  const pressed = root => ev(`[...document.querySelectorAll('${root} [data-align-choice][aria-pressed=true]')].map(x => x.dataset.alignChoice).join()`);
  const [FONT, SIZE] = ['.rich-bar [data-font-choice="font"]', '.rich-bar [data-font-choice="size"]'];

  await click('#add-blank');
  await click('#add-text');
  await ev("document.querySelector('[data-object=\"texto-1\"]').focus()");
  await press('Enter');
  await type('Lei de Ohm');
  await press('Enter');
  await type('- tensão');
  await press('Enter');
  await type('corrente');
  assert.deepEqual([await chosen(FONT), await chosen(SIZE), await pressed('.rich-bar')], ['theme', 'theme', 'left']);
  await select('Ohm');
  await choose(FONT, 'georgia');
  assert.deepEqual([await editing(), await ev('getSelection().toString()')], [true, 'Ohm']);
  await choose(SIZE, '40');
  await press('b', CTRL);
  assert.equal(await field(), 'Lei de [**Ohm**]{font=georgia size=40}\n- tensão\n- corrente');
  assert.deepEqual([await css('[data-object="texto-1"] span', 'fontSize'), await css('.rich-edit [data-size]', 'fontSize')], ['40px', '40px']);
  assert.match(await css('.rich-edit span', 'fontFamily'), /^Georgia/);
  assert.deepEqual([await chosen(FONT), await chosen(SIZE)], ['georgia', '40']);
  // Chosen with the caret, for what is typed next.
  await press('End');
  await choose(SIZE, '12');
  await type(' (1827)');
  assert.match(await field(), /size=40\} \[\(1827\)\]\{font=georgia size=12\}\n|size=12/);
  await press('z', CTRL);
  await press('a', CTRL);
  await page.sleep(50);
  assert.deepEqual([await chosen(FONT), await chosen(SIZE)], ['', '']);
  await choose(SIZE, 'theme');
  assert.equal(await field(), 'Lei de [**Ohm**]{font=georgia}\n- tensão\n- corrente');
  await press('z', CTRL);
  // Alignment of the chosen lines, with the markers beside the text.
  await select('Lei');
  await press('e', CTRL | SHIFT);
  assert.equal(await pressed('.rich-bar'), 'center');
  await ev("(() => { const x = document.querySelectorAll('.rich-edit li'); getSelection().setBaseAndExtent(x[0].firstChild, 1, x[1].firstChild, 2); })()");
  await page.sleep(30);
  await mouse('.rich-bar [data-align-choice="right"]');
  const styled = 'Lei de [**Ohm**]{font=georgia size=40} {align=center}\n- tensão {align=right}\n- corrente {align=right}';
  assert.equal(await field(), styled);
  assert.deepEqual([await css('[data-object="texto-1"] li', 'textAlign'), await css('[data-object="texto-1"] li', 'listStylePosition')], ['right', 'inside']);
  await page.shot('estilo-edicao');
  await press('Escape');
  await click('#undo');
  assert.equal(await field(), 'Escreva aqui.');
  await click('#redo');
  assert.equal(await field(), styled);
  console.log('OK: fonte, tamanho e alinhamento no texto aberto, com uma ação no histórico.');

  // The selected box: everything, kept once in the object. The markers follow the size.
  await choose('#object-properties [data-font-choice="size"]', '28');
  await choose('#object-properties [data-font-choice="font"]', 'courier-new');
  assert.equal(await field(), styled.replace('[**Ohm**]{font=georgia size=40}', '**Ohm**'));
  assert.deepEqual([await css('[data-object="texto-1"] li', 'fontSize'), await chosen('#object-properties [data-font-choice="size"]')], ['28px', '28']);
  await ev("document.querySelector('[data-object=\"texto-1\"]').focus()");
  await press('j', CTRL | SHIFT);
  assert.equal(await field(), 'Lei de **Ohm** {align=justify}\n- tensão {align=justify}\n- corrente {align=justify}');
  await click('#undo');
  // In the panel, on the selected part and on the lines of the field.
  await ev("(() => { const x = document.querySelector('[data-field=\"text-1\"]'); x.focus(); x.setSelectionRange(0, 3); })()");
  await choose('#object-properties [data-font-choice="size"]', '60');
  await mouse('#object-properties [data-align-choice="left"]');
  assert.match(await field(), /^\[Lei\]\{size=60\} de \*\*Ohm\*\* \{align=left\}\n- tensão \{align=right\}/);
  await page.shot('estilo-painel');

  // A shape, the title and a cell.
  await click('#add-shape'); await click('[data-choice="rectangle"]');
  await press('Enter');
  await type('Fonte');
  assert.equal(await pressed('.rich-bar'), 'center');
  await press('l', CTRL | SHIFT);
  assert.equal(await pressed('.rich-bar'), 'left');
  await press('a', CTRL);
  await page.sleep(50);
  await choose(SIZE, '16');
  await press('Escape');
  assert.deepEqual([await css('[data-object="forma-1"] [data-shape]', 'fontSize'), await css('[data-object="forma-1"] .shape-label > p', 'textAlign')], ['16px', 'left']);
  await ev("(() => { const x = document.querySelector('#slide-title'); x.value = 'Circuitos'; x.dispatchEvent(new Event('input')); })()");
  await click('#current-title');
  await choose('#object-properties [data-font-choice="size"]', '54');
  await choose('#object-properties [data-font-choice="font"]', 'times-new-roman');
  await mouse('#object-properties [data-align-choice="center"]');
  await ev("document.querySelector('#current-title').focus()");
  await press('r', CTRL | SHIFT);
  assert.deepEqual([await css('#current-title', 'fontSize'), await css('#current-title', 'textAlign')], ['54px', 'right']);
  await press('Enter');
  assert.deepEqual([await css('.inline-edit', 'fontSize'), await css('.inline-edit', 'textAlign')], ['54px', 'right']);
  await press('e', CTRL | SHIFT);
  await press('Escape');
  assert.equal(await css('#current-title', 'textAlign'), 'center');
  await page.shot('estilo-titulo');
  const thumb = "document.querySelectorAll('#slide-list .thumb')[1].shadowRoot";
  assert.deepEqual(await ev(`[getComputedStyle(${thumb}.querySelector('.sheet-title')).fontSize, getComputedStyle(${thumb}.querySelector('[data-role] span')).fontSize]`), ['54px', '60px']);
  await click('#save-lesson');
  const file = join(folder, 'aula.html');
  const saved = await page.wait(() => readFile(file, 'utf8'), 'Aula salva');
  const main = /<main[\s\S]*<\/main>/.exec(saved)[0];
  assert.match(main, /<h2 data-align="center" data-font="times-new-roman"[^>]* data-size="54">Circuitos<\/h2>/);
  assert.match(main, /<div data-font="courier-new" data-role="text" data-size="28" id="texto-1">\s*<p data-align="left"><span data-size="60">Lei<\/span>/);
  assert.doesNotMatch(main, /style=/);
  await page.cdp('Page.navigate', { url: 'about:blank' }).catch(() => {});
  await page.cdp('Page.handleJavaScriptDialog', { accept: true }).catch(() => {});
  await page.cdp('Page.navigate', { url: `${pathToFileURL(file).href}#texto-1` });
  await page.wait(() => ev("!!document.querySelector('.lecture-bar')"), 'Aula no navegador');
  assert.deepEqual([await css('#texto-1 span', 'fontSize'), await css('#texto-1 li', 'textAlign'), await css('section:not([hidden]) h2', 'textAlign'), await css('#forma-1', 'fontSize')], ['60px', 'right', 'center', '16px']);
  assert.match(await css('#texto-1 li', 'fontFamily'), /^"Courier New"/);
  await page.shot('estilo-arquivo');

  await page.navigate('/experiments/lecture-l2/?example=sistemas-arquivos');
  await page.wait(() => ev("document.querySelectorAll('#slide-list li').length === 3 && !!document.querySelector('#blocks td')"), 'Exemplo');
  await language('pt-BR');
  const cell = '#blocks tbody tr:first-child > :nth-child(2)';
  await mouse(cell, 2);
  await press('a', CTRL);
  await page.sleep(50);
  await choose(SIZE, '12');
  await press('e', CTRL | SHIFT);
  await press('Escape');
  assert.deepEqual([await css(cell, 'fontSize'), await css(cell, 'textAlign'), await css('#blocks tbody tr:first-child > :nth-child(3)', 'textAlign')], ['12px', 'center', 'start']);
  await ev("document.querySelector('#blocks [data-object=\"mapa-nfs\"]').focus()");
  await ev("document.querySelector('#workspace').click()");
  for (const [name, text] of [['en', 'From theme'], ['es', 'Del tema'], ['pt-BR', 'Do tema']]) {
    await language(name);
    await click('#blocks caption, #blocks [data-object="mapa-nfs"]');
    assert.equal(await ev("document.querySelector('#object-properties [data-font-choice] option[value=theme]').textContent"), text);
  }
  await page.size(390, 844, true);
  await ev("document.querySelector('#blocks [data-object=\"nota-caminhos\"]').focus()");
  await press('Enter');
  const bar = await ev("(() => { const r = document.querySelector('.rich-bar').getBoundingClientRect(); return [r.left, r.right]; })()");
  assert.ok(bar[0] >= 0 && bar[1] <= 391, String(bar));
  await page.shot('estilo-celular');
  assert.deepEqual(page.runtimeErrors.filter(text => !text.includes('favicon.ico')), []);
  console.log('OK: caixa inteira, painel, forma, título, célula, miniatura e arquivo, sem estilo na marcação.');
} finally {
  await page?.close();
  await rm(folder, { recursive: true, force: true });
}
