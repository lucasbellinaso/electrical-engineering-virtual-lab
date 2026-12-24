// An arrow whose ends hold on to shapes, and follows them.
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
  const rect = selector => ev(`(() => { const r = document.querySelector(${JSON.stringify(selector)}).getBoundingClientRect(); return { x: r.x, y: r.y, width: r.width, height: r.height }; })()`);
  const settle = () => ev('new Promise(done => requestAnimationFrame(() => requestAnimationFrame(done)))');
  const mouse = (type, at) => page.cdp('Input.dispatchMouseEvent', { type, ...at, button: 'left', clickCount: 1, buttons: type === 'mouseReleased' ? 0 : 1 });
  const drag = async (from, to, during) => {
    await mouse('mousePressed', from);
    await page.sleep(60);
    for (const part of [.5, 1]) await mouse('mouseMoved', { x: from.x + (to.x - from.x) * part, y: from.y + (to.y - from.y) * part });
    await during?.();
    await mouse('mouseReleased', to);
    await settle();
  };
  const add = async (menu, choice) => {
    await click(menu);
    await page.wait(() => ev(`!!document.querySelector('.shape-choice[data-choice="${choice}"]')`), 'Galeria');
    await click(`.shape-choice[data-choice="${choice}"]`);
    await settle();
  };
  const shapes = () => ev("[...document.querySelectorAll('#blocks .stage-object:not(.object-ghost)[data-object^=forma]')].map(x => x.dataset.object)");
  const object = id => `#blocks .stage-object[data-object="${id}"]:not(.object-ghost)`;
  /** A point of a side of an object, on the screen. */
  const side = async (id, name) => {
    const r = await rect(object(id));
    const [x, y] = { left: [0, .5], right: [1, .5], top: [.5, 0] }[name];
    return { x: r.x + r.width * x, y: r.y + r.height * y };
  };
  /** Where an end of the arrow is: its handle, with the arrow selected. */
  const end = async kind => { const r = await rect(`.selection [data-${kind}]`); return { x: r.x + r.width / 2, y: r.y + r.height / 2 }; };
  const near = (a, b, text) => assert.ok(Math.hypot(a.x - b.x, a.y - b.y) < 3, `${text}: ${JSON.stringify([a, b])}`);
  // By its middle line: the box of an arrow has more room than the line.
  let arrow;
  const selectArrow = () => ev(`document.querySelector('${object(arrow)}').focus()`);
  const move = async (id, dx, dy) => {
    const r = await rect(object(id));
    // Away from the middle of the side, where a selected object has a handle that resizes.
    const from = { x: r.x + r.width / 4, y: r.y };
    await drag(from, { x: from.x + dx, y: from.y + dy });
  };

  await add('#add-shape', 'rectangle');
  const [first] = await shapes();
  await move(first, -250, -60);
  await add('#add-shape', 'rectangle');
  const second = (await shapes()).find(id => id !== first);
  await move(second, 200, 120);
  await add('#add-arrow', 'arrow');
  arrow = await ev("document.querySelector('.stage-object[data-selected]').dataset.object");

  await drag(await end('start'), { x: (await side(first, 'right')).x + 5, y: (await side(first, 'right')).y + 4 }, async () => {
    assert.ok(await ev("document.querySelectorAll('.anchor-dot').length >= 4 && !!document.querySelector('.anchor-dot[data-taken]')"), 'pontos de encaixe');
  });
  assert.equal(await ev("document.querySelectorAll('.anchor-dot').length"), 0);
  await selectArrow();
  await drag(await end('end'), await side(second, 'left'));
  await selectArrow();
  near(await end('start'), await side(first, 'right'), 'começo preso');
  near(await end('end'), await side(second, 'left'), 'fim preso');
  console.log('OK: as pontas se prendem aos lados das formas.');

  await move(first, 40, 150);
  await selectArrow();
  near(await end('start'), await side(first, 'right'), 'segue a primeira');
  near(await end('end'), await side(second, 'left'), 'a outra ponta fica');
  await page.shot('connect');
  await click('#undo');
  await settle();
  await selectArrow();
  near(await end('start'), await side(first, 'right'), 'desfazer');
  console.log('OK: a seta acompanha a forma, e o desfazer volta os dois.');

  const loose = await end('end');
  await drag(loose, { x: loose.x - 60, y: loose.y - 90 });
  await selectArrow();
  const before = await end('end');
  await move(second, 30, 40);
  await selectArrow();
  near(await end('end'), before, 'ponta solta não segue');
  console.log('OK: arrastar a ponta para longe solta.');
  assert.deepEqual(page.runtimeErrors, []);
} finally {
  await page?.close();
}
