// One text box with paragraphs, bullets and numbers together: typed on the slide, changed by every button, in the panel, saved and presented.
import assert from 'node:assert/strict';
import { mkdir, mkdtemp, readFile, rm } from 'node:fs/promises';
import { join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { launchPage } from './lib/browser-page.mjs';

const artifacts = fileURLToPath(new URL('../artifacts/', import.meta.url));
await mkdir(artifacts, { recursive: true });
const folder = await mkdtemp(join(artifacts, 'lecture-box-'));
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
  const objects = () => ev("[...document.querySelectorAll('.stage-object[data-object]')].map(x => x.dataset.object).join()");
  const editing = () => ev("document.activeElement.className === 'rich-edit'");
  const on = () => ev("[...document.querySelectorAll('#add-list, #add-numbered')].map(x => x.getAttribute('aria-pressed') === 'true' ? x.id : '').join('')");
  /** Tags of the blocks of the box, on the slide and in the text that is open. */
  const tags = selector => ev(`[...document.querySelector('${selector}').children].map(x => x.localName).join()`);
  const go = async (line, end = true) => {
    await ev(`(() => { const x = document.querySelectorAll('.rich-edit :is(p, h3, li)')[${line}]; const walker = document.createTreeWalker(x, 4); const text = walker.nextNode(); getSelection().collapse(text ?? x, text && ${end} ? text.data.length : 0); })()`);
    await page.sleep(30);
  };

  // The request of the author: introduction, three bullets, conclusion and a numbered list, in one box.
  await click('#add-blank');
  await click('#add-text');
  assert.equal(await objects(), 'texto-1');
  await ev("document.querySelector('[data-object=\"texto-1\"]').focus()");
  await press('Enter');
  await type('Todo circuito RC tem:');
  await press('Enter');
  await mouse('#add-list');
  assert.equal(await editing(), true, 'O botão da barra superior não fecha a edição');
  assert.equal(await on(), 'add-list');
  await type('uma fonte');
  await press('Enter');
  await type('um resistor');
  await press('Enter');
  await press('Tab');
  await type('em ohms');
  await press('Enter');
  await press('Tab', SHIFT);
  await type('um capacitor');
  await press('Enter', 0, 2);
  assert.equal(await on(), '');
  await type('Para medir:');
  await press('Enter');
  await type('1. ligue a fonte');
  await press('Enter');
  await type('meça');
  await press('Enter', 0, 2);
  await type('Fim.');
  const mixture = 'Todo circuito RC tem:\n- uma fonte\n- um resistor\n  - em ohms\n- um capacitor\nPara medir:\n1. ligue a fonte\n2. meça\nFim.';
  assert.equal(await field(), mixture);
  assert.equal(await objects(), 'texto-1');
  assert.equal(await tags('[data-object="texto-1"] [data-role="text"]'), 'p,ul,p,ol,p');
  assert.equal(await tags('.rich-edit'), 'p,ul,p,ol,p');
  // The text that is open is exactly over the one of the slide.
  const boxes = await ev(`['[data-object="texto-1"] [data-role="text"]', '.rich-edit'].map(x => [...document.querySelector(x).querySelectorAll('p, li')].map(y => { const r = y.getBoundingClientRect(); return [r.x, r.y]; }).flat())`);
  boxes[0].forEach((value, index) => assert.ok(Math.abs(value - boxes[1][index]) < 1, JSON.stringify(boxes)));
  await page.shot('caixa-edicao');
  console.log('OK: introdução, marcadores com dois níveis, parágrafos e numeração digitados em uma só caixa.');

  // Each button and key on the lines of the caret or of the selection.
  await go(0);
  await press('8', CTRL | SHIFT);
  assert.equal(await field(), mixture.replace('Todo', '- Todo'));
  await press('7', CTRL | SHIFT);
  assert.equal(await field(), mixture.replace('Todo', '1. Todo'));
  await mouse('.rich-bar [data-list="ol"]');
  assert.equal(await field(), mixture);
  await ev("(() => { const x = document.querySelectorAll('.rich-edit :is(p, li)'); getSelection().setBaseAndExtent(x[1].firstChild, 2, x[4].firstChild, 2); })()");
  await page.sleep(30);
  await mouse('#add-numbered');
  assert.equal(await field(), mixture.replace('- uma', '1. uma').replace('- um r', '2. um r').replace('- em', '1. em').replace('- um c', '3. um c'));
  await press('b', CTRL);
  await press('z', CTRL, 2);
  assert.equal(await field(), mixture);
  // Backspace at the start of an item takes the marker, and only then joins the lines.
  await go(4, false);
  await press('Backspace');
  assert.equal(await field(), mixture.replace('- um c', 'um c'));
  await press('Backspace');
  assert.equal(await field(), mixture.replace('\n- um c', 'um c'));
  await press('z', CTRL, 2);
  assert.equal(await field(), mixture);
  // Shift+Enter is a line break inside of the item.
  await go(1);
  await press('Enter', SHIFT);
  await type('real');
  assert.equal(await field(), mixture.replace('uma fonte', 'uma fonte\\\nreal'));
  await press('Backspace', 0, 5);
  assert.equal(await field(), mixture);
  // Typed markers: "- " starts a list, and Undo gives the characters back. A cell and a negative number do not change.
  await go(8);
  await press('Enter');
  await type('- ');
  assert.equal(await field(), `${mixture}\n- `);
  await press('z', CTRL);
  assert.equal(await field(), `${mixture}\n\\- `);
  await press('Backspace', 0, 2);
  await type('-5 V');
  assert.equal(await field(), `${mixture}\n-5 V`);
  await press('Escape');
  assert.equal(await ev("document.activeElement.dataset.object"), 'texto-1');
  // The whole session is one step of the history of the lesson.
  await click('#undo');
  assert.equal(await field(), 'Escreva aqui.');
  await click('#redo');
  assert.equal(await field(), `${mixture}\n-5 V`);
  console.log('OK: botões, Ctrl+Shift+7 e 8, Backspace, Shift+Enter, marcadores digitados e histórico.');

  // The selected box, without opening it: every line, in one step. No other object appears.
  const all = async () => (await field()).split('\n').map(line => /^ *(-|\d+\.)(?= )/.exec(line)?.[1][0].replace(/\d/, '1') ?? 'p').join('');
  await ev("document.querySelector('[data-object=\"texto-1\"]').focus()");
  await press('8', CTRL | SHIFT);
  assert.deepEqual([await all(), await on(), await objects()], ['----------', 'add-list', 'texto-1']);
  await click('#undo');
  assert.equal(await all(), 'p----p11pp');
  await mouse('#add-numbered');
  assert.match(await all(), /^1+$/);
  assert.equal(await ev("document.querySelector('[data-field=\"kind\"]').value"), 'ol');
  await click('#undo');
  assert.equal(await ev("document.querySelector('[data-field=\"kind\"]').selectedOptions[0].textContent"), 'Vários tipos');
  await ev("document.querySelector('[data-object=\"texto-1\"]').dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true, clientX: 600, clientY: 200, button: 2 }))");
  const menu = await ev("[...document.querySelectorAll('[role=menuitemcheckbox]')].map(x => x.textContent + x.getAttribute('aria-checked')).join()");
  assert.match(menu, /Marcadores.*Ctrl\+Shift\+8.*false.*Numeração.*Ctrl\+Shift\+7.*false/);
  await page.shot('caixa-menu');
  await ev("document.querySelectorAll('[role=menuitemcheckbox]')[0].click()");
  assert.deepEqual([await all(), await objects()], ['----------', 'texto-1']);
  await click('#undo');
  console.log('OK: caixa selecionada muda inteira pela barra, pelo teclado e pelo menu, sem criar objeto.');

  // Side panel: the mixture as text, with its own buttons and keys.
  const caret = (line, column = 99) => ev(`(() => { const x = document.querySelector('[data-field="text-1"]'); const lines = x.value.split('\\n'); x.focus(); const at = lines.slice(0, ${line}).join('\\n').length + (${line} ? 1 : 0) + Math.min(${column}, lines[${line}].length); x.setSelectionRange(at, at); })()`);
  await caret(5);
  await mouse('.text-tools [data-list="ul"]');
  assert.equal(await field(), `${mixture}\n-5 V`.replace('Para', '- Para'));
  await press('Enter');
  await type('novo **item**');
  await press('Tab');
  await press('Enter', 0, 3);
  await type('texto');
  assert.equal(await field(), `${mixture}\n-5 V`.replace('Para medir:', '- Para medir:\n  - novo **item**\ntexto'));
  assert.equal(await tags('[data-object="texto-1"] [data-role="text"]'), 'p,ul,p,ol,p,p');
  await page.shot('caixa-painel');
  const written = await field();
  await ev('document.activeElement.blur()');
  await ev("document.querySelector('#slide-title').focus()");
  await click('[data-object="texto-1"]');
  assert.equal(await field(), written);
  console.log('OK: painel com a mistura, botões e teclas nas linhas do cursor, com ida e volta.');

  // Without a box, the button starts one with a bullet. In a layout it goes to the free area.
  await click('#choose-layout');
  await click('.layout-choice[data-layout="title-content"]');
  await ev("document.querySelector('#workspace').focus()");
  await click('#add-list');
  assert.equal(await editing(), true);
  await type('Primeiro');
  await press('Enter', 0, 2);
  await type('Conclusão');
  await press('Escape');
  assert.equal(await field(), '- Primeiro\nConclusão');
  const area = await ev("(() => { const x = document.querySelector('.stage-object[data-selected]'); return [x.dataset.object, document.querySelectorAll('.stage-object').length]; })()");
  assert.deepEqual(area, ['conteudo-1', 1]);
  await click('#change-layout');
  await click('.layout-choice[data-layout="two-columns"]');
  assert.equal(await ev("[...document.querySelectorAll('.stage-object[data-object]')].map(x => x.querySelector('[data-role]').children.length).join()"), '2,1');
  await click('#undo');
  await press('c', CTRL);
  await ev("document.querySelector('[data-object=\"conteudo-1\"]').focus()");
  await press('d', CTRL);
  assert.equal(await field(), '- Primeiro\nConclusão');
  assert.equal(await ev("document.querySelectorAll('.stage-object[data-object]').length"), 2);
  await click('#undo');
  // The text of a shape is a text box too, with lists.
  await click('#add-shape'); await click('[data-choice="rectangle"]');
  await press('Enter');
  assert.equal(await ev("document.querySelectorAll('.rich-bar [data-list]').length"), 4);
  await type('- a');
  await press('Enter');
  await type('b');
  assert.equal(await field(), '- a\n- b');
  await press('Escape');
  await click('#undo');
  await click('#undo');
  // Miniature, file and presentation show the same blocks.
  const place = root => `[...${root}.querySelectorAll('[data-role="text"] > *')].map(x => x.localName).join()`;
  assert.equal(await ev(place("document.querySelectorAll('#slide-list .thumb')[1].shadowRoot")), 'p,ul,p,ol,p,p');
  await page.shot('caixa-layout');
  await click('#save-lesson');
  const file = join(folder, 'aula.html');
  const saved = await page.wait(() => readFile(file, 'utf8'), 'Aula salva');
  const main = /<main[\s\S]*<\/main>/.exec(saved)[0];
  assert.match(main, /<div data-role="text" id="texto-1">\s*<p>Todo circuito RC tem:<\/p>\s*<ul>\s*<li>uma fonte<\/li>/);
  assert.doesNotMatch(main, /style=|contenteditable/);
  await click('#present');
  await page.wait(() => ev("!!document.querySelector('iframe')"), 'Apresentação');
  await page.sleep(500);
  await page.shot('caixa-apresentacao');
  await page.cdp('Page.navigate', { url: 'about:blank' }).catch(() => {});
  await page.cdp('Page.handleJavaScriptDialog', { accept: true }).catch(() => {});
  await page.cdp('Page.navigate', { url: `${pathToFileURL(file).href}#texto-1` });
  await page.wait(() => ev("!!document.querySelector('.lecture-bar')"), 'Aula no navegador');
  assert.equal(await ev(place("document.querySelector('#texto-1').parentElement")), 'p,ul,p,ol,p,p');
  assert.equal(await ev("getComputedStyle(document.querySelector('#texto-1 li')).listStyleType"), 'disc');
  await page.shot('caixa-arquivo');
  await page.navigate('/experiments/lecture-l2/');
  await page.wait(() => ev("document.querySelectorAll('#slide-list li').length === 1"), 'Editor');
  const { root } = await page.cdp('DOM.getDocument');
  const { nodeId } = await page.cdp('DOM.querySelector', { nodeId: root.nodeId, selector: '#lesson-file' });
  await page.cdp('DOM.setFileInputFiles', { nodeId, files: [file] });
  await page.wait(() => ev("document.querySelectorAll('#slide-list li').length === 3"), 'Aula reaberta');
  await ev("document.querySelectorAll('.slide-choice')[1].click()");
  await click('[data-object="texto-1"]');
  assert.equal(await field(), written);
  for (const [name, text] of [['en', 'Bullets'], ['es', 'Viñetas'], ['pt-BR', 'Marcadores']]) {
    await language(name);
    assert.equal(await ev("document.querySelector('#add-list .tool-name').textContent"), text);
  }
  // An address typed in a box or in a shape is a link, which the editor does not follow and the presentation opens apart.
  await click('#add-blank');
  await click('#add-text');
  await ev("document.querySelector('[data-object^=\"texto-\"][data-selected]').focus()");
  await press('Enter');
  await type('Veja www.eevl.org.');
  await press('Escape');
  await click('#add-shape'); await click('[data-choice="rectangle"]');
  await press('Enter');
  await type('https://a.org/x_y');
  await press('Escape');
  // The first cell of a new table is already open.
  await click('#add-blank');
  await mouse('#add-table');
  await mouse('.table-grid > [data-rows="2"][data-columns="2"]');
  await type('www.c.org');
  await press('Escape');
  assert.equal(await ev("[...document.querySelectorAll('#workspace .stage-object th [data-link]')].map(x => x.textContent).join()"), 'www.c.org');
  await ev("document.querySelectorAll('.slide-choice')[2].click()");
  // On the slide of the editor a link is only its look.
  assert.equal(await ev("[...document.querySelectorAll('#workspace .stage-object [data-link]')].map(x => x.textContent).join(' ')"), 'www.eevl.org https://a.org/x_y');
  assert.equal(await ev("document.querySelectorAll('#workspace .stage-object a').length"), 0);
  await click('#present');
  await page.wait(() => ev("!!document.querySelector('#presentation iframe')?.contentDocument.querySelector('.lecture-bar')"), 'Links apresentados');
  assert.deepEqual(await ev(`[...document.querySelector('#presentation iframe').contentDocument.querySelectorAll('section:not([hidden]) .stage-object:not(.object-ghost) a')].map(x => {
    const r = x.getBoundingClientRect(), hit = x.ownerDocument.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2);
    return [x.target, hit === x];
  })`), [['_blank', true], ['_blank', true]]);
  await page.shot('caixa-links');
  assert.equal(await ev("document.querySelector('#presentation iframe').contentDocument.querySelector('th a')?.getAttribute('href')"), 'https://www.c.org');
  assert.deepEqual(page.runtimeErrors.filter(text => !text.includes('favicon.ico')), []);
  console.log('OK: caixa em layout, miniatura, arquivo, apresentação e reabertura.');
} finally {
  await page?.close();
  await rm(folder, { recursive: true, force: true });
}
