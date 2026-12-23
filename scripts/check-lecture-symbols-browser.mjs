// Special characters: at the caret of a text, of the title and of the fields, at the end of a selected box and in a new one.
import assert from 'node:assert/strict';
import { mkdir, rm } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { launchPage } from './lib/browser-page.mjs';

const artifacts = fileURLToPath(new URL('../artifacts/', import.meta.url));
await mkdir(artifacts, { recursive: true });
const CTRL = 2;
let page;
try {
  page = await launchPage({ shots: process.env.SHOTS });
  const { ev } = page;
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
  const symbol = async ch => {
    await ev(`document.querySelector('.symbol-palette [data-symbol="${ch}"]').scrollIntoView({ block: 'nearest' })`);
    await mouse(`.symbol-palette [data-symbol="${ch}"]`);
  };
  const shown = () => ev("!document.querySelector('.symbol-palette').hidden");

  const palette = async () => { if (!await shown()) await mouse('#add-symbols'); };

  // The button is at the left of the equation, with the letter pi.
  assert.equal(await ev("document.querySelector('#add-symbols').nextElementSibling.id + document.querySelector('#add-symbols .tool-glyph').textContent"), 'add-equationπ');
  await click('#add-blank');
  // Without a selection, a new text box. The next ones go to its end.
  await mouse('#add-symbols');
  assert.equal(await shown(), true);
  await symbol('Δ');
  await symbol('π');
  assert.deepEqual([await field(), await ev("document.querySelectorAll('.stage-object[data-object]').length")], ['Δπ', 1]);
  await click('#undo');
  assert.equal(await field(), 'Δ');
  await page.shot('simbolos-paleta');

  // In the open text: at the caret and over the selection, without leaving it.
  await ev("document.querySelector('[data-object=\"texto-1\"]').focus()");
  await press('Escape');
  assert.equal(await shown(), false);
  await press('Enter');
  await type('ângulo ');
  await press('b', CTRL);
  await mouse('.rich-bar [data-symbols]');
  assert.equal(await editing(), true);
  await symbol('θ');
  await symbol('≤');
  await press('b', CTRL);
  await type(' 45');
  await symbol('°');
  assert.equal(await field(), 'ângulo **θ≤** 45°');
  await press('Backspace');
  await press('a', CTRL);
  await page.sleep(50);
  await symbol('Ω');
  assert.equal(await field(), 'Ω');
  await press('z', CTRL);
  assert.equal(await field(), 'ângulo **θ≤** 45');
  assert.equal(await editing(), true);
  // With the keyboard: the arrows walk, Enter inserts and gives the focus back.
  await press('Escape', 0, 2);
  await press('Enter');
  await press('End');
  await ev("document.querySelector('.rich-bar [data-symbols]').click()");
  assert.equal(await ev('document.activeElement.dataset.symbol'), 'α');
  await press('ArrowRight', 0, 2);
  await press('ArrowDown');
  await press('ArrowUp');
  assert.equal(await ev('document.activeElement.dataset.symbol'), 'γ');
  assert.match(await ev("document.querySelector('.symbol-name').textContent"), /gama/);
  await press('Enter');
  assert.deepEqual([await editing(), await shown()], [true, false]);
  await type('!');
  assert.equal(await field(), 'ângulo **θ≤** 45γ!');
  await press('Escape');
  // The LaTeX of an equation, the field of the panel, a shape, the title and a cell.
  await ev("(() => { const x = document.querySelector('[data-field=\"text-1\"]'); x.focus(); x.setSelectionRange(0, 6); })()");
  await palette();
  await symbol('∠');
  assert.equal(await field(), '∠ **θ≤** 45γ!');
  await click('#add-shape'); await click('[data-choice="rectangle"]');
  await palette();
  await symbol('∿');
  assert.equal(await ev("document.querySelector('[data-object=\"forma-1\"] [data-shape]').textContent.trim()"), '∿');
  await ev("document.querySelector('#slide-title').focus()");
  await type('Filtro ');
  await palette();
  await symbol('ω');
  assert.equal(await ev("document.querySelector('#current-title').textContent"), 'Filtro ω');
  await press('Escape');
  await mouse('#current-title', 2);
  await press('End');
  await palette();
  await symbol('∞');
  assert.equal(await ev("document.activeElement.className"), 'inline-edit');
  await press('Escape');
  assert.deepEqual([await shown(), await ev('document.activeElement.className')], [false, 'inline-edit'], 'Escape fecha primeiro os caracteres');
  await press('Escape');
  assert.equal(await ev("document.querySelector('#current-title').textContent"), 'Filtro ω∞');
  console.log('OK: caracteres no cursor do texto, dos campos e do título, no fim do objeto e em caixa nova, com teclado e um passo no histórico.');

  // Leaving with changes asks for confirmation, and the answer of the navigation waits for it.
  void page.cdp('Page.navigate', { url: 'about:blank' }).catch(() => {});
  await page.sleep(300);
  await page.cdp('Page.handleJavaScriptDialog', { accept: true }).catch(() => {});
  await page.wait(() => ev("location.href === 'about:blank'"), 'Página anterior fechada');
  await page.navigate('/experiments/lecture-l2/?example=sistemas-arquivos');
  await page.wait(() => ev("document.querySelectorAll('#slide-list li').length === 3 && !!document.querySelector('#blocks td')"), 'Exemplo');
  await language('pt-BR');
  await mouse('#blocks td', 2);
  await press('End');
  await palette();
  await symbol('µ');
  assert.match(await ev("document.querySelector('#blocks td').textContent"), /µ$/);
  await press('Escape');
  for (const [name, text] of [['en', 'plus or minus'], ['es', 'más o menos'], ['pt-BR', 'mais ou menos']]) {
    await language(name);
    await mouse('#add-symbols');
    assert.equal(await ev("document.querySelector('[data-symbol=\"±\"]').getAttribute('aria-label')"), text);
    await mouse('#add-symbols');
  }
  await page.size(390, 844, true);
  await ev("document.querySelector('#blocks [data-object=\"nota-caminhos\"]').focus()");
  await press('Enter');
  await mouse('.rich-bar [data-symbols]');
  const box = await ev("(() => { const r = document.querySelector('.symbol-palette').getBoundingClientRect(); return [r.left, r.top, r.right, r.bottom]; })()");
  assert.ok(box[0] >= 0 && box[1] >= 0 && box[2] <= 390 && box[3] <= 844, String(box));
  await page.shot('simbolos-celular');
  await symbol('α');
  assert.equal(await editing(), true);
  assert.deepEqual(page.runtimeErrors.filter(text => !text.includes('favicon.ico')), []);
  console.log('OK: célula, três idiomas e tela estreita.');
} finally {
  await page?.close();
}
