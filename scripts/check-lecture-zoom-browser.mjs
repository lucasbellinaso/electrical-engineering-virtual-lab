// Zoom of the slide in the editor: buttons, keys and Ctrl with the wheel, with objects still handled where they are seen.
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
  const width = () => ev("Math.round(document.querySelector('#sheet').getBoundingClientRect().width)");
  const shown = () => ev("document.querySelector('#zoom-fit').textContent");
  const fitting = () => ev("document.querySelector('#zoom-fit').getAttribute('aria-pressed')");

  const start = await width();
  assert.equal(await shown(), `${Math.round(start / 9.6)}%`);
  assert.equal(await fitting(), 'true');
  await click('#zoom-in');
  assert.ok(await width() > start);
  assert.equal(await fitting(), 'false');
  for (let times = 0; times < 10; times++) await click('#zoom-in');
  assert.deepEqual([await width(), await shown()], [2880, '300%']);
  assert.ok(await ev("(() => { const x = document.querySelector('#workspace'); return x.scrollWidth > x.clientWidth && x.scrollLeft > 0; })()"), 'rola, e fica no meio');
  // The point of the slide in the middle stays there, also off center.
  const middle = () => ev(`(() => {
    const workspace = document.querySelector('#workspace');
    const view = workspace.getBoundingClientRect();
    const sheet = document.querySelector('#sheet').getBoundingClientRect();
    const scale = sheet.width / document.querySelector('#sheet').offsetWidth;
    return [(view.left + workspace.clientWidth / 2 - sheet.left) / scale, (view.top + workspace.clientHeight / 2 - sheet.top) / scale];
  })()`);
  await click('#zoom-out');
  await ev("(() => { const x = document.querySelector('#workspace'); x.scrollLeft = (x.scrollWidth - x.clientWidth) * .8; x.scrollTop = (x.scrollHeight - x.clientHeight) * .7; })()");
  const seen = await middle();
  await click('#zoom-in');
  const kept = await middle();
  seen.forEach((value, index) => assert.ok(Math.abs(value - kept[index]) <= 3, JSON.stringify([seen, kept])));
  await click('#zoom-fit');
  // The scroll bars leave after the slide gets small, and the window has its whole size again.
  await page.wait(async () => await width() === start, 'De volta ao ajuste');
  assert.equal(await fitting(), 'true');
  await press('=', 'Equal', 187, 3);
  assert.ok(await width() > start);
  await press('-', 'Minus', 189, 3);
  await press('-', 'Minus', 189, 3);
  assert.ok(await width() < start);
  await press('0', 'Digit0', 48, 3);
  await page.wait(async () => await width() === start, 'Ajuste pelo teclado');
  const at = await ev("(() => { const r = document.querySelector('#sheet').getBoundingClientRect(); return { x: r.x + r.width / 2, y: r.y + r.height / 2 }; })()");
  await page.cdp('Input.dispatchMouseEvent', { type: 'mouseWheel', ...at, deltaX: 0, deltaY: -120, modifiers: 2 });
  await page.wait(async () => await width() > start, 'Ctrl e roda');
  console.log('OK: zoom pelos botões, pelo teclado e por Ctrl com a roda, com a volta ao ajuste.');

  // At another scale a drag moves the object as far as the pointer goes.
  await click('#zoom-fit');
  await click('#zoom-out');
  const scale = await width() / 960;
  await click('#add-shape');
  await click('.shape-choice[data-choice="rectangle"]');
  await page.wait(() => ev("!!document.querySelector('.stage-object[data-object=forma-1]')"), 'Forma');
  const box = () => ev("(() => { const r = document.querySelector('.stage-object[data-object=forma-1]').getBoundingClientRect(); return { x: r.x, y: r.y, w: r.width }; })()");
  const before = await box();
  assert.ok(before.w / scale > 100, JSON.stringify([before, scale]));
  // Away from the grips, which are in the middle and at the ends of each side.
  const from = { x: before.x + before.w / 4, y: before.y + 1 };
  await page.cdp('Input.dispatchMouseEvent', { type: 'mousePressed', ...from, button: 'left', clickCount: 1, buttons: 1 });
  for (const step of [20, 40, 60]) await page.cdp('Input.dispatchMouseEvent', { type: 'mouseMoved', x: from.x + step, y: from.y + step, button: 'left', buttons: 1, modifiers: 1 });
  await page.cdp('Input.dispatchMouseEvent', { type: 'mouseReleased', x: from.x + 60, y: from.y + 60, button: 'left', clickCount: 1 });
  const after = await box();
  assert.ok(Math.abs(after.x - before.x - 60) <= 2 && Math.abs(after.y - before.y - 60) <= 2, JSON.stringify([before, after]));
  if (process.env.SHOTS) await page.shot('zoom');
  assert.deepEqual(page.runtimeErrors, []);
  console.log('OK: em outra escala, o arraste acompanha o ponteiro.');
} finally {
  await page?.close();
}
