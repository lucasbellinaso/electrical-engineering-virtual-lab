// Space between the lines and place of the text in the height of its box, from the bar above the slide.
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
  const press = async (key, code, keyCode, text) => {
    for (const type of [text ? 'keyDown' : 'rawKeyDown', 'keyUp']) await page.cdp('Input.dispatchKeyEvent', { type, key, code, windowsVirtualKeyCode: keyCode, ...(text && type === 'keyDown' ? { text } : {}) });
  };
  const BOX = '.stage-object[data-selected] [data-role="text"]';
  /** Where the first letters are, from the top of the object, and the distance between the first two lines. */
  const lines = (selector = BOX) => ev(`(() => {
    const root = document.querySelector('${selector}');
    const tops = [...root.querySelectorAll('p')].map(p => p.getBoundingClientRect().y);
    const frame = root.closest('.stage-object').getBoundingClientRect();
    return { top: Math.round(tops[0] - frame.y), step: Math.round(tops[1] - tops[0]), height: Math.round(frame.height) };
  })()`);
  const choose = async (context, value) => {
    await click(`#context-bar [data-context="${context}"]`);
    await click(`.context-menu [data-value="${value}"]`);
  };

  await click('#add-text');
  await page.wait(() => ev("!!document.querySelector('.stage-object[data-selected]')"), 'Caixa');
  await ev("document.querySelector('.stage-object[data-selected]').focus()");
  await press('Enter', 'Enter', 13, '\r');
  await page.wait(() => ev("document.activeElement.className === 'rich-edit'"), 'Cursor');
  for (const character of 'um\rdois') {
    if (character === '\r') await press('Enter', 'Enter', 13, '\r');
    else await page.cdp('Input.dispatchKeyEvent', { type: 'char', text: character });
  }
  await press('Escape', 'Escape', 27);
  await page.wait(() => ev("document.querySelector('.rich-layer').hidden"), 'Texto fechado');
  // A box taller than its text.
  await ev("(() => { const field = document.querySelector('#properties [data-field=\"height\"], [data-field=\"height\"]'); field.value = '240'; field.dispatchEvent(new Event('change', { bubbles: true })); })()");
  const start = await lines();
  assert.ok(start.height > 200, JSON.stringify(start));

  await choose('spacing', '2');
  const wide = await lines();
  assert.ok(wide.step > start.step * 1.2, JSON.stringify([start, wide]));
  await choose('valign', 'middle');
  const middle = await lines();
  await choose('valign', 'bottom');
  const bottom = await lines();
  assert.ok(middle.top > wide.top + 30 && bottom.top > middle.top + 30, JSON.stringify([wide, middle, bottom]));
  if (process.env.SHOTS) await page.shot('entrelinhas');
  console.log('OK: espaço entre linhas e posição na altura mudam o que se vê.');

  // The text being written stays where the text is.
  const before = await ev(`(() => { const r = document.querySelector('${BOX} p').getBoundingClientRect(); return [r.x, r.y, r.height]; })()`);
  await ev("document.querySelector('.stage-object[data-selected]').focus()");
  await press('Enter', 'Enter', 13, '\r');
  await page.wait(() => ev("!document.querySelector('.rich-layer').hidden"), 'Aberto');
  const editing = await ev("(() => { const r = document.querySelector('.rich-edit p').getBoundingClientRect(); return [r.x, r.y, r.height]; })()");
  editing.forEach((value, index) => assert.ok(Math.abs(value - before[index]) <= 2, JSON.stringify([before, editing])));
  await press('Escape', 'Escape', 27);
  await click('#undo');
  assert.equal((await lines()).top, middle.top, 'um passo do histórico por escolha');
  await choose('valign', 'top');
  await choose('spacing', 'theme');
  assert.equal(await ev(`document.querySelector('${BOX}').getAttributeNames().filter(name => name === 'data-spacing' || name === 'data-valign').length`), 0);
  // In a narrow window the bar gives way to the properties, which have the same two choices.
  await page.size(420, 800);
  const field = name => `#object-properties [data-field="${name}"], #properties [data-field="${name}"]`;
  const top = (await lines()).top;
  await ev(`(() => { const x = document.querySelector('${field('valign')}'); x.value = 'bottom'; x.dispatchEvent(new Event('change', { bubbles: true })); })()`);
  assert.ok((await lines()).top > top + 30);
  // A text taller than its box starts at the top of it, also while it is written.
  await ev(`(() => { const x = document.querySelector('[data-field="height"]'); x.value = '30'; x.dispatchEvent(new Event('change', { bubbles: true })); })()`);
  const first = () => ev(`document.querySelector('${BOX} p').getBoundingClientRect().y - document.querySelector('.stage-object[data-selected]').getBoundingClientRect().y`);
  assert.ok(Math.abs(await first()) < 20, String(await first()));
  assert.deepEqual(page.runtimeErrors, []);
  console.log('OK: o texto aberto fica no mesmo lugar, o desfazer volta um passo e o padrão não é gravado.');
} finally {
  await page?.close();
}
