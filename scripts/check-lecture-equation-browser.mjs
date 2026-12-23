// Equations inside of a text: typed between dollars, opened by a double click and inserted by the button, in the line or centered.
import assert from 'node:assert/strict';
import { mkdir, mkdtemp, readFile, rm } from 'node:fs/promises';
import { join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { launchPage } from './lib/browser-page.mjs';

const artifacts = fileURLToPath(new URL('../artifacts/', import.meta.url));
await mkdir(artifacts, { recursive: true });
const folder = await mkdtemp(join(artifacts, 'lecture-equation-'));
const [ALT, CTRL] = [1, 2];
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
      const letter = key.length === 1;
    const text = key === 'Enter' ? '\r' : undefined;
    for (let count = 0; count < times; count++) for (const type of [text ? 'keyDown' : 'rawKeyDown', 'keyUp']) {
      await page.cdp('Input.dispatchKeyEvent', { type, key: key, code: key === '=' ? 'Equal' : letter ? `Key${key.toUpperCase()}` : key,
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
  const css = (selector, name) => ev(`getComputedStyle(document.querySelector(${JSON.stringify(selector)}))[${JSON.stringify(name)}]`);
  const editing = () => ev("document.activeElement.className === 'rich-edit'");
  const select = async word => {
    await ev(`(() => { const walker = document.createTreeWalker(document.querySelector('.rich-edit'), 4);
      while (walker.nextNode()) { const at = walker.currentNode.data.indexOf('${word}'); if (at !== -1) { getSelection().setBaseAndExtent(walker.currentNode, at, walker.currentNode, at + ${word.length}); return; } } })()`);
    await page.sleep(30);
  };
  const latex = () => ev("(() => { const x = document.querySelector('.math-edit'); return !x.hidden && x.contains(document.activeElement) && document.activeElement.matches('textarea') ? document.activeElement.value : null; })()");
  const drawn = (selector, count) => page.wait(() => ev(`document.querySelectorAll('${selector} [data-math] svg').length === ${count}`), `${count} equações em ${selector}`);

  await click('#add-blank');
  await click('#add-text');
  await ev("document.querySelector('[data-object=\"texto-1\"]').focus()");
  await press('Enter');
  // Prices stay as text. The second dollar of an equation draws it, and Undo gives the text back.
  await type('De R$ 10 a R$ 20, com \\$5 e $5, e $\\tau = RC$');
  assert.equal(await field(), 'De R$ 10 a R$ 20, com $5 e $5, e $\\tau = RC$');
  await drawn('.rich-edit', 1);
  await press('z', CTRL);
  assert.equal(await ev("document.querySelectorAll('.rich-edit [data-math]').length"), 0);
  assert.equal(await ev("document.querySelector('.rich-edit').textContent"), 'De R$ 10 a R$ 20, com $5 e $5, e $\\tau = RC$');
  await press('y', CTRL);
  await type('.');
  // A centered equation, between two paragraphs of the same box.
  await press('Enter');
  await type('$$v = R\\,i$$');
  await press('Enter');
  await type('- item $x$');
  const text = 'De R$ 10 a R$ 20, com $5 e $5, e $\\tau = RC$.\n$$v = R\\,i$$\n- item $x$';
  assert.equal(await field(), text);
  await drawn('.rich-edit', 3);
  await drawn('[data-object="texto-1"]', 3);
  const middle = await ev("(() => { const [a, b] = ['.rich-edit code[data-math=display] svg', '.rich-edit'].map(x => document.querySelector(x).getBoundingClientRect()); return Math.abs(a.x + a.width / 2 - b.x - b.width / 2); })()");
  assert.ok(middle < 1.5, String(middle));
  await page.shot('equacao-texto');
  await press('Escape');
  console.log('OK: $…$ e $$…$$ digitados viram equação, dinheiro continua texto, com desfazer.');

  // A double click opens the LaTeX, with the text closed or open. Enter and Escape go back to the text.
  await mouse('[data-object="texto-1"] li [data-math]', 2);
  assert.equal(await latex(), 'x');
  await type('\\frac{1}{');
  await page.wait(() => ev("document.querySelector('.math-problem').textContent.length > 20"), 'Erro da equação');
  await page.shot('equacao-erro');
  await press('Escape');
  assert.equal(await editing(), true);
  assert.equal(await field(), text.replace('$x$', '$\\frac{1}{$'), 'O LaTeX com erro continua no texto');
  await mouse('.rich-edit li [data-math]', 2);
  assert.equal(await latex(), '\\frac{1}{');
  await press('a', CTRL);
  await type('\\frac{1}{RC}');
  await press('Enter');
  await type(' fim');
  assert.equal(await field(), text.replace('$x$', '$\\frac{1}{RC}$ fim'));
  await press('z', CTRL, 2);
  assert.equal(await field(), text.replace('$x$', '$\\frac{1}{$'));
  await press('y', CTRL);
  // Two separate clicks: the first one chooses the equation, wherever it is pressed, and the next one opens it.
  for (const target of ['.rich-edit p [data-math="inline"]', '.rich-edit p [data-math="display"]']) {
    await page.sleep(600);
    await mouse(target);
    await page.sleep(600);
    assert.deepEqual([await latex(), await ev(`document.querySelector('${target}').hasAttribute('data-chosen')`)], [null, true]);
    await mouse(target);
    assert.notEqual(await latex(), null, target);
    await press('Escape');
  }
  // From the line to the center, and back.
  await mouse('.rich-edit p [data-math="inline"]', 2);
  await mouse('.math-edit [data-math-mode="display"]');
  assert.equal(await latex(), '\\tau = RC');
  assert.match(await field(), /e \$\$\\tau = RC\$\$\.\n/);
  await page.shot('equacao-editor');
  await mouse('.math-edit [data-math-mode="inline"]');
  await press('Enter');
  assert.equal(await field(), text.replace('$x$', '$\\frac{1}{RC}$'));
  console.log('OK: duplo clique abre o LaTeX, com erro explicado, troca entre linha e centro e volta ao texto.');

  // The button and Alt+= at the caret, over a selection, and without LaTeX.
  await select('item');
  await mouse('.rich-bar [data-math-insert]');
  assert.equal(await latex(), 'item');
  await press('a', CTRL);
  await type('i_C');
  await press('Enter');
  assert.match(await field(), /\n- \$i_C\$ \$\\frac/);
  await press('=', ALT);
  assert.equal(await latex(), '');
  await press('Escape');
  assert.match(await field(), /\n- \$i_C\$ \$\\frac/);
  await press('=', ALT);
  await type('+1');
  await press('Escape');
  await press('Escape');
  assert.match(await field(), /\n- \$i_C\$\$\+1\$|\n- \$i_C\$\\\|\$\+1\$/);
  const written = await field();
  await click('#undo');
  await click('#redo');
  assert.equal(await field(), written);
  // A label of a shape takes one too.
  await click('#add-shape'); await click('[data-choice="rectangle"]');
  await press('Enter');
  await type('Ganho ');
  await press('=', ALT);
  await type('A_v');
  await press('Enter');
  await press('Escape');
  assert.equal(await field(), 'Ganho $A_v$');
  await drawn('#slide-list li:nth-child(2)', 0);
  await page.wait(() => ev("document.querySelectorAll('#slide-list .thumb')[1].shadowRoot.querySelectorAll('[data-math] svg').length === 6"), 'Miniatura');
  await click('#save-lesson');
  const file = join(folder, 'aula.html');
  const saved = await page.wait(() => readFile(file, 'utf8'), 'Aula salva');
  assert.match(saved, /<p><code data-math="display">v = R\\,i<\/code><\/p>/);
  await page.cdp('Page.navigate', { url: 'about:blank' }).catch(() => {});
  await page.cdp('Page.handleJavaScriptDialog', { accept: true }).catch(() => {});
  await page.cdp('Page.navigate', { url: `${pathToFileURL(file).href}#texto-1` });
  await page.wait(() => ev("document.querySelectorAll('main [data-math][data-drawn] svg').length === 6"), 'Aula no navegador');
  await page.shot('equacao-arquivo');
  assert.deepEqual(page.runtimeErrors.filter(text => !text.includes('favicon.ico')), []);
  console.log('OK: botão e Alt+=, forma, miniatura e arquivo.');
} finally {
  await page?.close();
  await rm(folder, { recursive: true, force: true });
}
