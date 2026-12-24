// Find and replace in the editor: by Ctrl+H, over every slide, with the occurrence painted.
import assert from 'node:assert/strict';
import { launchPage } from './lib/browser-page.mjs';

let page;
try {
  page = await launchPage({ shots: process.env.SHOTS });
  const { ev } = page;
  await page.size(1440, 900);
  await page.navigate('/experiments/lecture-l2/');
  await page.wait(() => ev("document.querySelectorAll('#slide-list li').length === 1"), 'Editor');
  const click = selector => ev(`document.querySelector(${JSON.stringify(selector)}).click()`);
  const press = async (key, code, keyCode, modifiers = 0) => {
    for (const type of ['rawKeyDown', 'keyUp']) await page.cdp('Input.dispatchKeyEvent', { type, key, code, windowsVirtualKeyCode: keyCode, modifiers });
  };
  const type = async (field, text) => {
    await ev(`(() => { const x = document.querySelectorAll('.find-panel input[type=text]')[${field}]; x.focus(); x.select(); })()`);
    await page.cdp('Input.insertText', { text });
  };
  const count = () => ev("document.querySelector('.find-count').textContent");
  const titles = () => ev("[...document.querySelectorAll('#slide-list .slide-caption')].map(x => x.textContent)");
  const title = async text => ev(`(() => { const x = document.querySelector('#slide-title'); x.focus(); x.value = ${JSON.stringify(text)}; x.dispatchEvent(new Event('input', { bubbles: true })); x.blur(); })()`);

  await title('Circuito um');
  await click('#add-blank');
  await title('Circuito dois');
  await click('#slide-list [data-slide]');
  await press('h', 'KeyH', 72, 2);
  assert.equal(await ev("document.querySelector('.find-panel').hidden"), false);
  assert.equal(await ev("document.querySelector('[data-find=all]').disabled"), true);
  await type(0, 'circuito');
  assert.equal(await count(), '2');
  await press('Enter', 'Enter', 13);
  await press('Enter', 'Enter', 13);
  assert.equal(await count(), '2/2');
  assert.match(await ev("document.querySelector('#current-title').textContent"), /dois/);
  assert.equal(await ev("CSS.highlights.get('lecture-find')?.size"), 1);
  await page.shot('find');
  console.log('OK: Ctrl+H, contagem, próximo leva ao slide e pinta o trecho.');

  await type(1, 'Rede');
  await click('[data-find="one"]');
  assert.deepEqual(await titles(), ['1 · Circuito um', '2 · Rede dois']);
  await click('#undo');
  await click('[data-find="all"]');
  assert.deepEqual(await titles(), ['1 · Rede um', '2 · Rede dois']);
  assert.match(await count(), /2/);
  await click('#undo');
  assert.deepEqual(await titles(), ['1 · Circuito um', '2 · Circuito dois']);
  console.log('OK: substituir um ou todos, um passo do histórico.');

  await ev("document.querySelector('.find-panel input').focus()");
  await press('Escape', 'Escape', 27);
  assert.equal(await ev("document.querySelector('.find-panel').hidden"), true);
  assert.equal(await ev("CSS.highlights.has('lecture-find')"), false);
  // Lines are apart: the end of one and the start of the next are not a word, also in the painted place.
  await click('#add-text');
  await page.wait(() => ev("!!document.querySelector('.stage-object[data-selected]')"), 'Caixa');
  await ev("document.querySelector('.stage-object[data-selected]').focus()");
  for (const type of ['keyDown', 'keyUp']) await page.cdp('Input.dispatchKeyEvent', { type, key: 'Enter', code: 'Enter', windowsVirtualKeyCode: 13, ...(type === 'keyDown' ? { text: '\r' } : {}) });
  await page.wait(() => ev("document.activeElement.className === 'rich-edit'"), 'Cursor');
  for (const character of 'ab\rcd\rbc') {
    if (character === '\r') for (const type of ['keyDown', 'keyUp']) await page.cdp('Input.dispatchKeyEvent', { type, key: 'Enter', code: 'Enter', windowsVirtualKeyCode: 13, ...(type === 'keyDown' ? { text: '\r' } : {}) });
    else await page.cdp('Input.dispatchKeyEvent', { type: 'char', text: character });
  }
  await press('Escape', 'Escape', 27);
  await page.wait(() => ev("document.querySelector('.rich-layer').hidden"), 'Texto fechado');
  await press('h', 'KeyH', 72, 2);
  await type(0, 'bc');
  assert.equal(await count(), '1');
  await press('Enter', 'Enter', 13);
  assert.equal(await ev("(() => { const [range] = CSS.highlights.get('lecture-find'); return range.startContainer.textContent + ':' + range.toString(); })()"), 'bc:bc');
  assert.deepEqual(page.runtimeErrors, []);
  console.log('OK: Esc fecha.');
} finally {
  await page?.close();
}
