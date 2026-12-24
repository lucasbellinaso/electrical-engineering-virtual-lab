// Format painter: from the button above the slide, by the keys and by the right button.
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
  const mouse = async (at, button = 'left') => {
    for (const type of ['mousePressed', 'mouseReleased']) await page.cdp('Input.dispatchMouseEvent', { type, ...at, button, clickCount: 1, buttons: type === 'mousePressed' ? button === 'left' ? 1 : 2 : 0 });
  };
  const SHAPES = '.stage-object[data-object^=forma]';
  const looks = () => ev(`[...document.querySelectorAll('${SHAPES} [data-shape]')].map(x => [x.getAttribute('data-fill') ?? '-', x.getAttribute('data-stroke-width') ?? '-'].join(' '))`);
  const edge = index => ev(`(() => { const r = document.querySelectorAll('${SHAPES}')[${index}].getBoundingClientRect(); return { x: r.x + r.width / 2, y: r.y + 2 }; })()`);
  const focusShape = async index => mouse(await edge(index));
  const choose = async (context, value) => {
    await click(`#context-bar [data-context="${context}"]`);
    await click(`.context-menu [data-value="${value}"]`);
  };

  await click('#add-shape');
  await page.wait(() => ev("!!document.querySelector('.shape-choice[data-choice=rectangle]')"), 'Galeria');
  await click('.shape-gallery [data-choice="rectangle"]');
  await page.wait(async () => (await looks()).length === 1, 'Forma');
  // Above the title of the cover, and two more beside it, all apart.
  for (let times = 0; times < 14; times++) await press('ArrowUp', 'ArrowUp', 38, 8);
  for (let times = 0; times < 20; times++) await press('ArrowLeft', 'ArrowLeft', 37, 8);
  // The only object of the slide has no layer to change: the bar does not offer it.
  assert.equal(await ev("document.querySelectorAll('#context-bar [data-context^=order-]').length"), 0);
  for (let count = 2; count <= 3; count++) {
    await press('d', 'KeyD', 68, 2);
    await page.wait(async () => (await looks()).length === count, 'Cópia');
    for (let times = 0; times < 24; times++) await press('ArrowRight', 'ArrowRight', 39, 8);
  }
  await focusShape(0);
  await choose('fill', 'accent');
  await choose('stroke-width', '8');
  assert.deepEqual(await looks(), ['accent 8', '- -', '- -']);

  await mouse(await ev("(() => { const r = document.querySelector('#sheet').getBoundingClientRect(); return { x: r.right - 12, y: r.bottom - 12 }; })()"));
  await page.wait(() => ev("!document.querySelector('.stage-object[data-selected]')"), 'Nada selecionado');
  assert.equal(await ev("document.querySelectorAll('#context-bar [data-context=painter]').length"), 0, 'sem seleção, sem pincel');
  await focusShape(0);
  await click('#context-bar [data-context="painter"]');
  assert.equal(await ev("document.querySelector('#context-bar [data-context=painter]').getAttribute('aria-pressed')"), 'true');
  assert.equal(await ev(`getComputedStyle(document.querySelector('${SHAPES}')).cursor`), 'copy');
  if (process.env.SHOTS) await page.shot('pincel');
  const before = await edge(1);
  await mouse(before);
  assert.deepEqual(await looks(), ['accent 8', 'accent 8', '- -']);
  assert.deepEqual(await edge(1), before, 'o objeto pintado não se move');
  assert.equal(await ev("document.querySelector('#sheet').hasAttribute('data-painting')"), false, 'uma pintura por vez');
  await click('#undo');
  assert.deepEqual(await looks(), ['accent 8', '- -', '- -']);
  console.log('OK: o pincel copia a aparência para o objeto clicado, em um passo do histórico.');

  // Escape puts the brush down.
  await focusShape(0);
  await click('#context-bar [data-context="painter"]');
  await press('Escape', 'Escape', 27);
  assert.equal(await ev("document.querySelector('#sheet').hasAttribute('data-painting')"), false);
  // By the keys, to two objects at once.
  await focusShape(0);
  await press('c', 'KeyC', 67, 3);
  await focusShape(1);
  await press('v', 'KeyV', 86, 3);
  assert.deepEqual(await looks(), ['accent 8', 'accent 8', '- -']);
  // By the right button.
  await mouse(await edge(2), 'right');
  await page.wait(() => ev("!!document.querySelector('.s-ctx-item')"), 'Menu');
  await ev("[...document.querySelectorAll('.s-ctx-item')].find(node => /Paste format|Colar formatação/.test(node.textContent)).click()");
  await page.wait(async () => (await looks())[2] === 'accent 8', 'Colada pelo menu');
  assert.deepEqual(page.runtimeErrors, []);
  console.log('OK: Escape solta o pincel; os atalhos e o botão direito copiam e colam a formatação.');
} finally {
  await page?.close();
}
