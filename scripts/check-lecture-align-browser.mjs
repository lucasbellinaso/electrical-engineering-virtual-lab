// Several objects aligned with each other and spread with the same space, from the bar above the slide and the right button.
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
  const boxes = () => ev(`[...document.querySelectorAll('.stage-object[data-object^="forma"]')].map(element => { const r = element.getBoundingClientRect(); return { x: Math.round(r.x), y: Math.round(r.y), w: Math.round(r.width), h: Math.round(r.height) }; })`);
  const press = async (key, code, keyCode, modifiers = 0) => {
    for (const type of ['rawKeyDown', 'keyUp']) await page.cdp('Input.dispatchKeyEvent', { type, key, code, windowsVirtualKeyCode: keyCode, modifiers });
  };

  // Three copies of a square, each one moved by the arrows.
  await click('#add-shape');
  await page.wait(() => ev("!!document.querySelector('.shape-choice[data-choice=\\\"rectangle\\\"]')"), 'Galeria');
  await click('.shape-choice[data-choice="rectangle"]');
  await page.wait(async () => (await boxes()).length === 1, 'Primeira forma');
  for (const [times, count] of [[14, 2], [22, 3]]) {
    await press('d', 'KeyD', 68, 2);
    await page.wait(async () => (await boxes()).length === count, 'Cópia');
    for (let at = 0; at < times; at++) await press('ArrowRight', 'ArrowRight', 39, 8);
  }
  const start = await boxes();
  await press('a', 'KeyA', 65, 2);
  await page.wait(() => ev("!!document.querySelector('#context-bar [data-context=\"align\"]')"), 'Botão de alinhar');
  const run = async where => {
    await click('#context-bar [data-context="align"]');
    await click(`.context-menu [data-value="${where}"]`);
    return boxes();
  };
  await click('#context-bar [data-context="align"]');
  if (process.env.SHOTS) await page.shot('alinhar');
  assert.equal(await ev("document.querySelectorAll('.context-menu [data-value]').length"), 8);
  await click('#context-bar [data-context="align"]');

  const top = await run('top');
  assert.equal(new Set(top.map(({ y }) => y)).size, 1, JSON.stringify(top));
  assert.deepEqual(top.map(({ x }) => x), start.map(({ x }) => x));
  assert.equal(await ev("document.activeElement.dataset.context"), 'align', 'o foco volta ao botão');
  const spread = await run('distribute-x');
  const sorted = [...spread].sort((a, b) => a.x - b.x);
  assert.ok(Math.abs((sorted[1].x - sorted[0].x - sorted[0].w) - (sorted[2].x - sorted[1].x - sorted[1].w)) <= 1, JSON.stringify(sorted));
  const left = await run('left');
  assert.equal(new Set(left.map(({ x }) => x)).size, 1);
  await click('#undo');
  assert.deepEqual(await boxes(), spread, 'um passo do histórico');
  console.log('OK: alinhar e distribuir pela barra de cima, com o teclado e o histórico.');

  // By the right button, the same options open.
  await ev("document.querySelector('.stage-object[data-object^=forma]').focus()");
  await press('a', 'KeyA', 65, 2);
  await page.wait(() => ev("!!document.querySelector('#context-bar [data-context=align]')"), 'Seleção de volta');
  // Down, away from the title of the cover, which is over the middle of the slide.
  for (let times = 0; times < 20; times++) await press('ArrowDown', 'ArrowDown', 40, 8);
  const at = await ev("(() => { const r = document.querySelector('.stage-object[data-object^=forma]').getBoundingClientRect(); return { x: r.x + r.width / 2, y: r.y + 2 }; })()");
  for (const type of ['mousePressed', 'mouseReleased']) await page.cdp('Input.dispatchMouseEvent', { type, ...at, button: 'right', clickCount: 1, buttons: type === 'mousePressed' ? 2 : 0 });
  await page.wait(() => ev("!!document.querySelector('.s-ctx-item')"), 'Menu');
  assert.equal(await ev("(() => { const item = [...document.querySelectorAll('.s-ctx-item')].find(node => node.textContent.includes('Align and distribute') || node.textContent.includes('Alinhar e distribuir')); item?.click(); return !!item; })()"), true);
  await page.wait(() => ev("document.querySelectorAll('.context-menu [data-value]').length === 8"), 'Opções de alinhar');
  await press('Escape', 'Escape', 27);
  console.log('OK: o menu do botão direito abre as mesmas opções.');

  // A narrow window has no bar above the slide: the options open at the selection, and give the focus back to it.
  await page.size(800, 900);
  await page.sleep(500);
  await ev("document.querySelector('.stage-object[data-object^=forma]').focus()");
  await press('a', 'KeyA', 65, 2);
  const target = await ev("(() => { const r = document.querySelector('.stage-object[data-object^=forma]').getBoundingClientRect(); return { x: r.x + r.width / 2, y: r.y + 2 }; })()");
  for (const type of ['mousePressed', 'mouseReleased']) await page.cdp('Input.dispatchMouseEvent', { type, ...target, button: 'right', clickCount: 1, buttons: type === 'mousePressed' ? 2 : 0 });
  await page.wait(() => ev("!!document.querySelector('.s-ctx-item')"), 'Menu estreito');
  await ev("[...document.querySelectorAll('.s-ctx-item')].find(node => /Align and distribute|Alinhar e distribuir/.test(node.textContent)).click()");
  await page.wait(() => ev("!!document.querySelector('.context-menu [data-value]')"), 'Opções na janela estreita');
  const [menu, shape] = await ev("['.context-menu', '.stage-object[data-object^=forma]'].map(selector => { const r = document.querySelector(selector).getBoundingClientRect(); return { x: r.x, y: r.y }; })");
  assert.ok(Math.abs(menu.x - shape.x) < 260 && menu.y > shape.y, JSON.stringify([menu, shape]));
  await press('Escape', 'Escape', 27);
  assert.equal(await ev("document.activeElement.dataset.object?.startsWith('forma')"), true);
  assert.deepEqual(page.runtimeErrors, []);
  console.log('OK: na janela estreita, as opções abrem junto da seleção e o foco volta a ela.');
} finally {
  await page?.close();
}
