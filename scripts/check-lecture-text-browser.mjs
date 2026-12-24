// Text edited on the slide as it looks: marks, lists, cells, equations, paste, history and touch.
import assert from 'node:assert/strict';
import { mkdir, mkdtemp, readFile, rm } from 'node:fs/promises';
import { join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { launchPage } from './lib/browser-page.mjs';

const artifacts = fileURLToPath(new URL('../artifacts/', import.meta.url));
await mkdir(artifacts, { recursive: true });
const folder = await mkdtemp(join(artifacts, 'lecture-text-'));
const [ALT, CTRL, SHIFT] = [1, 2, 8];
let page;
try {
  page = await launchPage({ shots: process.env.SHOTS });
  const { ev } = page;
  await page.cdp('Page.setDownloadBehavior', { behavior: 'allow', downloadPath: folder });
  const open = async (query = '') => {
    // Leaving with changes asks for confirmation, and the answer of the navigation waits for it.
    void page.cdp('Page.navigate', { url: 'about:blank' }).catch(() => {});
    await page.sleep(300);
    await page.cdp('Page.handleJavaScriptDialog', { accept: true }).catch(() => {});
    await page.wait(() => ev("location.href === 'about:blank'"), 'Página anterior fechada');
    await page.navigate(`/experiments/lecture-l2/${query}`);
    await page.wait(() => ev(`document.querySelectorAll('#slide-list li').length === ${query ? 3 : 1}`), 'Editor');
    await language('pt-BR');
  };
  const language = value => ev(`(() => { const x = document.querySelector('#language'); x.value = '${value}'; x.dispatchEvent(new Event('change', { bubbles: true })); })()`);
  const click = selector => ev(`document.querySelector(${JSON.stringify(selector)}).click()`);
  const codes = { Escape: 27, Enter: 13, Tab: 9, Backspace: 8, Delete: 46, End: 35, Home: 36, ArrowLeft: 37, ArrowRight: 39 };
  const press = async (key, modifiers = 0, times = 1) => {
    const letter = key.length === 1;
    const code = letter ? /\d/.test(key) ? `Digit${key}` : `Key${key.toUpperCase()}` : key;
    const text = key === 'Enter' ? '\r' : letter && !(modifiers & ~SHIFT) ? key : undefined;
    for (let count = 0; count < times; count++) for (const type of [text ? 'keyDown' : 'rawKeyDown', 'keyUp']) {
      await page.cdp('Input.dispatchKeyEvent', { type, key: modifiers & SHIFT && letter ? key.toUpperCase() : key, code, windowsVirtualKeyCode: codes[key] ?? key.toUpperCase().charCodeAt(0), modifiers, ...(text && type === 'keyDown' ? { text } : {}) });
    }
  };
  // One character at a time, as in a keyboard.
  const type = async text => { for (const character of text) await page.cdp('Input.dispatchKeyEvent', { type: 'char', text: character }); };
  const mouse = async (at, clicks = 1) => {
    for (let clickCount = 1; clickCount <= clicks; clickCount++) for (const kind of ['mousePressed', 'mouseReleased']) {
      await page.cdp('Input.dispatchMouseEvent', { type: kind, ...at, button: 'left', clickCount, buttons: kind === 'mousePressed' ? 1 : 0 });
      if (kind === 'mousePressed') await page.sleep(90);
    }
  };
  /** Center of a word, or of an element, in the window. */
  const pointOf = (selector, word) => ev(`(() => {
    const root = document.querySelector(${JSON.stringify(selector)});
    let box = root;
    if (${JSON.stringify(word ?? null)}) {
      const walker = document.createTreeWalker(root, 4);
      while (walker.nextNode()) {
        const at = walker.currentNode.data.indexOf(${JSON.stringify(word ?? '')});
        if (at === -1) continue;
        box = document.createRange();
        box.setStart(walker.currentNode, at);
        box.setEnd(walker.currentNode, at + ${word?.length ?? 0});
        break;
      }
    }
    const r = box.getBoundingClientRect();
    return { x: r.x + r.width / 2, y: r.y + r.height / 2 };
  })()`);
  const html = selector => ev(`(() => { const x = document.querySelector(${JSON.stringify(selector)}).cloneNode(true); for (const m of x.querySelectorAll('[data-math]')) m.replaceChildren('$'); return x.innerHTML.replace(/ (data-|contenteditable|title)[a-z-]*="[^"]*"/g, ''); })()`);
  const field = () => ev("document.querySelector('[data-field=\"text-1\"]').value");
  const editing = () => ev("document.activeElement.className");
  const chosen = () => ev('getSelection().toString()');
  const select = async (word, selector = '.rich-edit') => {
    assert.equal(await ev(`(() => {
      const walker = document.createTreeWalker(document.querySelector(${JSON.stringify(selector)}), 4);
      while (walker.nextNode()) {
        const at = walker.currentNode.data.indexOf(${JSON.stringify(word)});
        if (at !== -1) { getSelection().setBaseAndExtent(walker.currentNode, at, walker.currentNode, at + ${word.length}); return true; }
      }
    })()`), true, word);
    await ev('new Promise(done => setTimeout(done, 20))');
  };
  const focus = id => ev(`document.querySelector('[data-object="${id}"]').focus()`);
  const pressed = () => ev("[...document.querySelectorAll('.rich-bar :is([data-mark], [data-list])[aria-pressed=\"true\"]')].map(x => x.dataset.mark ?? x.dataset.list).join()");
  const paste = text => ev(`(() => {
    const clipboardData = new DataTransfer();
    clipboardData.setData('text/plain', ${JSON.stringify(text)});
    clipboardData.setData('text/html', '<b onclick="alert(1)">formatado</b><img src=x onerror="window.hacked=1">');
    document.activeElement.dispatchEvent(new ClipboardEvent('paste', { clipboardData, bubbles: true, cancelable: true }));
  })()`);

  await page.size(1366, 768);
  await open();
  // The cause of the italic that did not work: a space inside of the signs, and a second click that made it bold.
  await click('#add-text');
  const side = '[data-field="text-1"]';
  await ev(`(() => { const x = document.querySelector('${side}'); x.value = 'O ganho total'; x.dispatchEvent(new Event('input')); x.setSelectionRange(2, 8); })()`);
  await click('[data-format="em"]');
  assert.equal(await html('[data-object="texto-1"] p'), 'O <em>ganho</em> total');
  assert.equal(await ev("getComputedStyle(document.querySelector('[data-object=\"texto-1\"] em')).fontStyle"), 'italic');
  await click('[data-format="em"]');
  assert.equal(await field(), 'O ganho total');
  await press('u', CTRL);
  await press('5', ALT | SHIFT);
  assert.equal(await field(), 'O ++~~ganho~~++ total');
  assert.equal(await html('[data-object="texto-1"] p'), 'O <u><s>ganho</s></u> total');
  await click('#undo');
  await click('#undo');

  // On the slide, a double click takes the word, and nothing moves.
  const before = await pointOf('[data-object="texto-1"] p', 'ganho');
  await mouse(before, 2);
  assert.equal(await editing(), 'rich-edit');
  assert.equal(await chosen(), 'ganho');
  const after = await pointOf('.rich-edit', 'ganho');
  assert.ok(Math.abs(before.x - after.x) < 1 && Math.abs(before.y - after.y) < 1, JSON.stringify([before, after]));
  await press('i', CTRL);
  assert.equal(await html('[data-object="texto-1"] p'), 'O <em>ganho</em> total');
  assert.equal(await ev("document.querySelector('.rich-edit').textContent"), 'O ganho total');
  assert.equal(await ev("getComputedStyle(document.querySelector('.rich-edit em')).fontStyle"), 'italic');
  assert.equal(await pressed(), 'em');
  await press('b', CTRL);
  await press('u', CTRL);
  await press('x', CTRL | SHIFT);
  assert.equal(await pressed(), 'strong,em,u,s');
  assert.equal(await chosen(), 'ganho');
  await page.shot('texto-marcas');
  assert.equal(await field(), 'O ***++~~ganho~~++*** total');
  for (const name of ['strong', 'u', 's']) await mouse(await pointOf(`.rich-bar [data-mark="${name}"]`));
  assert.equal(await editing(), 'rich-edit');
  assert.equal(await html('[data-object="texto-1"] p'), 'O <em>ganho</em> total');
  // A selection with the space after the word, as Windows makes.
  await select(' total');
  await press('b', CTRL);
  assert.equal(await field(), 'O *ganho* **total**');
  await press('z', CTRL);
  assert.equal(await field(), 'O *ganho* total');
  await press('y', CTRL);
  assert.equal(await field(), 'O *ganho* **total**');
  // Marks turned on and off while typing.
  await press('End');
  await press('b', CTRL);
  await type(' e ');
  await press('i', CTRL);
  await type('novo');
  await press('i', CTRL);
  await type(' fim');
  assert.equal(await field(), 'O *ganho* **total** e *novo* fim');
  await press('Enter');
  await type('b');
  await press('Backspace', 0, 2);
  await press('Backspace', CTRL);
  assert.equal(await field(), 'O *ganho* **total** e *novo* ');
  await press('Escape');
  assert.equal(await ev("document.querySelector('.rich-layer').hidden && document.activeElement.dataset.object"), 'texto-1');
  await click('#undo');
  assert.equal(await field(), 'O ganho total');
  await click('#redo');
  console.log('OK: itálico, negrito, sublinhado e tachado no painel e no slide, sem marcas à vista, com histórico.');

  // Equation, code and link inside of a text.
  await ev(`(() => { const x = document.querySelector('${side}'); x.value = 'Seja $\\\\tau = RC$ e \`ls -l\` em [guia](https://example.com/a).'; x.dispatchEvent(new Event('input')); })()`);
  await page.wait(() => ev("!!document.querySelector('[data-object=\"texto-1\"] svg')"), 'Equação');
  await focus('texto-1');
  await press('Enter');
  assert.equal(await chosen().then(text => text.startsWith('Seja')), true);
  assert.equal(await ev("!!document.querySelector('.rich-edit code[data-math] svg')"), true);
  await press('i', CTRL);
  assert.equal(await field(), '*Seja $\\tau = RC$ e `ls -l` em [guia](https://example.com/a).*');
  await press('i', CTRL);
  await press('End');
  await type(' Fim $x^2$!');
  assert.equal(await field(), 'Seja $\\tau = RC$ e `ls -l` em [guia](https://example.com/a). Fim $x^2$!');
  await page.wait(() => ev("document.querySelectorAll('.rich-edit code[data-math] svg').length === 2"), 'Equação digitada');
  await type(' Custa R$5 ou R$10');
  assert.equal(await field().then(text => text.endsWith('Custa R$5 ou R$10')), true);
  // The code opens as text with its signs, and the arrow leaves it.
  await mouse(await pointOf('.rich-edit code:not([data-math])'));
  assert.equal(await ev("document.querySelectorAll('.rich-edit [data-chosen]').length"), 1);
  await press('Enter');
  assert.equal(await ev("document.querySelector('.rich-edit [data-raw]').textContent"), '`ls -l`');
  assert.equal(await chosen(), 'ls -l');
  await type('ls -a');
  await press('ArrowRight', 0, 2);
  assert.equal(await ev("document.querySelector('.rich-edit [data-raw]')"), null);
  assert.match(await field(), / e `ls -a` em /);
  // The equation opens in its own field, below the drawing.
  await mouse(await pointOf('.rich-edit [data-math]'));
  await page.shot('texto-equacao-escolhida');
  await press('Enter');
  assert.equal(await editing(), 'inline-edit is-code');
  await press('a', CTRL);
  await type('\\tau = L/R');
  await page.shot('texto-equacao-aberta');
  assert.match(await field(), /^Seja \$\\tau = L\/R\$ e /);
  await press('Enter');
  assert.equal(await editing(), 'rich-edit');
  await type('!');
  assert.match(await field(), /^Seja \$\\tau = L\/R\$! e `ls -[la]` em \[guia\]\(https:\/\/example\.com\/a\)/);
  await press('Backspace', 0, 2);
  assert.match(await field(), /^Seja  e `ls -[la]`/);
  await press('z', CTRL, 2);
  assert.match(await field(), /^Seja \$\\tau = L\/R\$/);
  // Paste: only the plain text.
  await press('End', CTRL);
  await paste(' <i>colado</i>\n**linha**');
  assert.match(await field(), /R\$10 <i>colado<\/i>\n\\\*\\\*linha\\\*\\\*$/);
  assert.equal(await ev("window.hacked === undefined && !document.querySelector('.rich-edit img, .rich-edit b, #blocks img')"), true);
  await press('Escape');
  console.log('OK: equação, código e link preservados; equação digitada e aberta no lugar; colagem só com texto.');

  // A list of three levels typed on the slide.
  // Without a selected box, the button starts another one.
  await ev("(() => { const x = document.querySelector('#workspace'); x.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true })); x.click(); })()");
  await click('#add-list');
  await focus('texto-2');
  await press('Enter');
  await type('Fonte');
  await press('Enter');
  await press('Tab');
  await type('Tensão');
  await press('Enter');
  await press('Tab');
  await press('Tab');
  await type('pico');
  await press('Enter');
  await press('Enter');
  await type('Corrente');
  await press('Enter');
  await press('Enter');
  await type('Carga');
  const items = '- Fonte\n  - Tensão\n    - pico\n  - Corrente\n- Carga';
  assert.equal(await field(), items);
  assert.equal(await ev("document.querySelectorAll('.rich-edit > ul > li > ul > li > ul > li').length"), 1);
  await press('Tab', SHIFT);
  assert.equal(await field(), items);
  await press('Home');
  await press('Backspace');
  assert.equal(await field(), items.replace('\n- Carga', '\nCarga'));
  await press('Backspace');
  assert.equal(await field(), items.replace('\n- Carga', 'Carga'));
  await press('Enter');
  assert.equal(await field(), items.replace('- Carga', '  - Carga'));
  await press('Tab', SHIFT);
  await select('Corrente');
  await mouse(await pointOf('.rich-bar [data-list="indent"]'));
  assert.equal(await field(), items.replace('  - Corrente', '    - Corrente'));
  await mouse(await pointOf('.rich-bar [data-list="outdent"]'));
  await press('b', CTRL);
  await mouse(await pointOf('.rich-bar [data-list="ol"]'));
  assert.equal(await field(), items.replace('- Corrente', '1. **Corrente**'));
  await page.shot('texto-lista');
  // The text on the slide and the one being edited have the same place.
  const [real, shown] = [await pointOf('[data-object="texto-2"]', 'pico'), await pointOf('.rich-edit', 'pico')];
  assert.ok(Math.abs(real.x - shown.x) < 1 && Math.abs(real.y - shown.y) < 1, JSON.stringify([real, shown]));
  // Select across items and delete.
  await ev(`(() => { const x = [...document.querySelectorAll('.rich-edit li')]; getSelection().setBaseAndExtent(x[1].firstChild, 3, x[3].querySelector('strong').firstChild, 3); })()`);
  await press('Delete');
  assert.equal(await field(), '- Fonte\n  - Ten**rente**\n- Carga');
  await press('z', CTRL);
  await press('Escape');
  assert.equal(await field(), items.replace('- Corrente', '1. **Corrente**'));
  console.log('OK: lista de três níveis com Enter, Tab, Shift+Tab, Backspace e botões.');

  await click('#save-lesson');
  const file = join(folder, 'aula.html');
  const saved = await page.wait(() => readFile(file, 'utf8'), 'Aula salva');
  assert.match(saved, /<ol>\s*<li><strong>Corrente<\/strong><\/li>/);
  assert.doesNotMatch(/<main[\s\S]*<\/main>/.exec(saved)[0], /contenteditable|data-(?:atom|raw|link|editing)|<svg|style=/);
  await page.cdp('Page.navigate', { url: pathToFileURL(file).href });
  await page.wait(() => ev("!!document.querySelector('.lecture-bar')"), 'Aula no navegador');
  assert.equal(await ev("document.querySelector('main li li li').textContent"), 'pico');
  // Each level of the list is visibly smaller than the one above, as in PowerPoint and Google Slides.
  const sizes = await ev("['main li', 'main li li', 'main li li li'].map(x => parseFloat(getComputedStyle(document.querySelector(x)).fontSize))");
  assert.ok(sizes[1] < sizes[0] * 0.9 && sizes[2] < sizes[1] * 0.9, `tamanho por nível: ${sizes}`);

  // A cell of the table, a heading of the table and a label in the example.
  await open('?example=sistemas-arquivos');
  await ev("document.querySelector('.slide-choice[data-slide]:not([aria-current])').click()");
  const found = await ev("(() => { for (const x of document.querySelectorAll('#slide-list .slide-choice')) { x.click(); if (document.querySelector('#blocks td')) return true; } })()");
  assert.equal(found, true);
  const word = await ev("document.querySelector('#blocks td').textContent.trim().match(/[\\p{L}\\d]+/u)[0]");
  await mouse(await pointOf('#blocks td', word), 2);
  assert.equal(await chosen(), word);
  await page.shot('texto-celula');
  await press('u', CTRL);
  assert.match(await html('#blocks td'), new RegExp(`<u>${word}</u>`));
  await press('Escape');
  await mouse(await pointOf('#blocks th'), 2);
  await press('5', ALT | SHIFT);
  assert.match(await html('#blocks th'), /<s>/);
  await press('Escape');
  await click('#add-shape'); await click('[data-choice="rectangle"]');
  await press('Enter');
  await type('Servidor');
  await press('a', CTRL);
  await press('i', CTRL);
  assert.equal(await field(), '*Servidor*');
  await page.shot('texto-forma');
  await press('Escape');
  // Code and an equation alone keep the text field.
  await click('#add-code');
  await focus('codigo-1');
  await press('Enter');
  assert.equal(await editing(), 'inline-edit is-code');
  await press('Escape');
  await click('#add-equation');
  await focus('equacao-1');
  await press('Enter');
  assert.equal(await editing(), 'inline-edit is-code');
  await press('Escape');
  for (const [name, signs] of [['en', 'BIUab'], ['es', 'NKSab'], ['pt-BR', 'NISab']]) {
    await language(name);
    await click('#add-text');
    await focus(await ev("document.querySelector('.stage-object[data-selected]').dataset.object"));
    await press('Enter');
    assert.equal(await ev("[...document.querySelectorAll('.rich-bar [data-mark]')].map(x => x.textContent).join('')"), signs);
    assert.equal(await ev("[...document.querySelectorAll('.rich-bar button')].every(x => x.title && x.getAttribute('aria-label') === x.title)"), true);
    await press('Escape');
  }
  console.log('OK: célula, cabeçalho, rótulo de forma, código, equação isolada e botões em três idiomas.');

  // An input method writes several letters before it confirms them, as on Android.
  await focus(await ev("document.querySelector('.stage-object[data-selected]').dataset.object"));
  await press('Enter');
  await press('b', CTRL, 0);
  await type('a');
  await press('b', CTRL);
  await page.cdp('Input.imeSetComposition', { text: 'ca', selectionStart: 2, selectionEnd: 2 });
  await page.cdp('Input.imeSetComposition', { text: 'carga', selectionStart: 5, selectionEnd: 5 });
  await page.cdp('Input.insertText', { text: 'carga' });
  await page.wait(async () => await field() === 'a**carga**', 'Composição com negrito');
  await press('Escape');

  // Phone: double tap, buttons with the size of the window and typing.
  await page.size(390, 844, true);
  await page.cdp('Emulation.setTouchEmulationEnabled', { enabled: true, maxTouchPoints: 1 });
  await open();
  await click('#add-text');
  await click('#toggle-inspector');
  await focus('texto-1');
  await press('Enter');
  const tap = async at => {
    await page.cdp('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [at] });
    await page.cdp('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
    await page.sleep(80);
  };
  const size = await ev("(() => { const r = document.querySelector('.rich-bar [data-mark=\"em\"]').getBoundingClientRect(); return [r.width, r.height, r.x, r.right]; })()");
  assert.ok(size[0] >= 40 && size[1] >= 40 && size[2] >= 0 && size[3] <= 390, String(size));
  await tap(await pointOf('.rich-bar [data-mark="em"]'));
  assert.equal(await editing(), 'rich-edit');
  assert.equal(await html('[data-object="texto-1"] p'), '<em>Escreva aqui.</em>');
  await page.shot('texto-celular');
  await press('Escape');
  assert.deepEqual(page.runtimeErrors.filter(text => !text.includes('favicon.ico')), []);
  console.log('OK: composição de teclado virtual e barra com toque.');
} finally {
  await page?.close();
  await rm(folder, { recursive: true, force: true });
}
