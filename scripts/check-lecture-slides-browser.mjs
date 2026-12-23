// Several slides of the column in EEVL Lecture: choose, move together, copy, cut, paste, duplicate and remove.
import assert from 'node:assert/strict';
import { mkdir, mkdtemp, rm } from 'node:fs/promises';
import { join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { launchPage } from './lib/browser-page.mjs';

const artifacts = fileURLToPath(new URL('../artifacts/', import.meta.url));
await mkdir(artifacts, { recursive: true });
const folder = await mkdtemp(join(artifacts, 'lecture-slides-'));
const single = process.env.EDITOR_FILE ? pathToFileURL(process.env.EDITOR_FILE).href : null;
const SHIFT = 8, CTRL = 2, ALT = 1;
let page;
try {
  page = await launchPage({ shots: process.env.SHOTS });
  const { ev } = page;
  await page.size(1440, 940);
  await page.cdp('Page.setDownloadBehavior', { behavior: 'allow', downloadPath: folder });
  const open = async (query = '') => {
    await page.cdp('Page.navigate', { url: 'about:blank' });
    if (single) await page.cdp('Page.navigate', { url: single + query });
    else await page.navigate(`/experiments/lecture-l2/${query}`);
    await page.wait(() => ev(`document.querySelectorAll('#slide-list li').length === ${query ? 3 : 1}`), 'Editor');
    await ev(`window.confirm = () => true; { const add = window.addEventListener; window.addEventListener = (type, ...rest) => { if (type !== 'beforeunload') add.call(window, type, ...rest); }; }
      window.violations = []; document.addEventListener('securitypolicyviolation', event => window.violations.push(event.violatedDirective))`);
    await set('#language', 'pt-BR');
  };
  const set = (selector, value, type = 'change') => ev(`(() => { const x = document.querySelector(${JSON.stringify(selector)}); x.value = ${JSON.stringify(String(value))}; x.dispatchEvent(new Event(${JSON.stringify(type)}, { bubbles: true })); })()`);
  const place = async values => { for (const [name, value] of Object.entries(values)) await set(`[data-field="${name}"]`, value); };
  const click = selector => ev(`document.querySelector(${JSON.stringify(selector)}).click()`);
  const settle = () => ev('new Promise(done => requestAnimationFrame(() => requestAnimationFrame(done)))');
  const rect = selector => ev(`(() => { const r = document.querySelector(${JSON.stringify(selector)}).getBoundingClientRect(); return { x: r.x, y: r.y, width: r.width, height: r.height }; })()`);
  const center = async selector => { const r = await rect(selector); return { x: r.x + r.width / 2, y: r.y + r.height / 2 }; };
  const scale = async () => (await rect('#sheet')).width / 960;
  const spot = async (x, y) => { const [r, k] = [await rect('#sheet'), await scale()]; return { x: r.x + x * k, y: r.y + y * k }; };
  const mouse = (type, at, modifiers = 0, clickCount = 1, button = 'left') => page.cdp('Input.dispatchMouseEvent', { type, ...at, modifiers, clickCount, button, buttons: type === 'mouseReleased' ? 0 : button === 'right' ? 2 : 1 });
  const tap = async (at, modifiers = 0, times = 1) => {
    if (typeof at === 'string') at = await center(at);
    for (let count = 1; count <= times; count++) { await mouse('mousePressed', at, modifiers, count); await mouse('mouseReleased', at, modifiers, count); }
    await settle();
  };
  const drag = async (from, dx, dy, { modifiers = 0, hold } = {}) => {
    if (typeof from === 'string') from = await center(from);
    const k = await scale();
    const to = part => ({ x: from.x + dx * k * part, y: from.y + dy * k * part });
    await mouse('mousePressed', from, modifiers);
    for (const part of [.3, .7, 1]) await mouse('mouseMoved', to(part), modifiers);
    if (hold) await hold();
    await mouse('mouseReleased', to(1), modifiers);
    await settle();
  };
  const codes = { Delete: 46, Escape: 27, ArrowRight: 39, ArrowDown: 40, Enter: 13, Tab: 9 };
  const press = async (key, modifiers = 0, commands) => {
    for (const type of ['rawKeyDown', 'keyUp']) await page.cdp('Input.dispatchKeyEvent', { type, key, code: key.length === 1 ? `Key${key.toUpperCase()}` : key, windowsVirtualKeyCode: codes[key] ?? key.toUpperCase().charCodeAt(0), modifiers, ...(commands && type === 'rawKeyDown' ? { commands } : {}) });
    await settle();
  };
  await open();
  for (let count = 0; count < 4; count++) await click('#add-blank');
  await settle();
  // Each slide is named by its id: the titles are not needed.
  const order = () => ev("[...document.querySelectorAll('#slide-list .slide-choice')].map(x => x.dataset.slide).join(' ')");
  const marked = () => ev("[...document.querySelectorAll('#slide-list [data-selected]')].map(x => x.dataset.slide).join(' ')");
  const current = () => ev("document.querySelector('#slide-list [aria-current]').dataset.slide");
  const thumb = id => `#slide-list [data-slide="${id}"]`;
  const [a, b, c, d, e] = (await order()).split(' ');
  const list = (...ids) => ids.join(' ');
  const undo = async () => { await click('#undo'); await settle(); };

  await tap(thumb(b));
  await tap(thumb(d), SHIFT);
  assert.deepEqual([await marked(), await current()], [list(b, c, d), d], 'Shift marca o intervalo');
  await tap(thumb(c), CTRL);
  assert.equal(await marked(), list(b, d), 'Ctrl desmarca um');
  await tap(thumb(c), CTRL);
  assert.equal(await marked(), list(b, c, d), 'Ctrl marca um');
  await page.shot('slides-chosen');

  // Keys: move together, and back.
  await press('ArrowDown', CTRL);
  assert.equal(await order(), list(a, e, b, c, d), 'Ctrl+seta move o bloco');
  assert.equal(await marked(), list(b, c, d));
  await undo();
  assert.equal(await order(), list(a, b, c, d, e), 'Um passo de desfazer');

  // Drag of one chosen slide takes the others.
  await tap(thumb(b));
  await tap(thumb(c), SHIFT);
  const [from, to] = [await center(thumb(c)), await rect(thumb(e))];
  await mouse('mousePressed', from);
  for (const part of [.3, .7, 1]) await mouse('mouseMoved', { x: from.x, y: from.y + (to.y + to.height - 4 - from.y) * part });
  await mouse('mouseReleased', { x: from.x, y: to.y + to.height - 4 });
  await settle();
  assert.equal(await order(), list(a, d, e, b, c), 'Arrastar leva o bloco');
  await undo();

  // Duplicate, and the copies are the chosen ones.
  await tap(thumb(b));
  await tap(thumb(c), SHIFT);
  await press('d', CTRL);
  const copied = (await order()).split(' ');
  assert.equal(copied.length, 7);
  assert.deepEqual([copied.slice(0, 3), copied.slice(5)], [[a, b, c], [d, e]]);
  assert.equal(await marked(), list(copied[3], copied[4]));
  await undo();

  // Remove several, with a question.
  await tap(thumb(b));
  await tap(thumb(c), SHIFT);
  await ev('window.asked = []; window.confirm = text => { window.asked.push(text); return false; }');
  await press('Delete');
  assert.match(await ev('window.asked[0]'), /Excluir 2 slides/);
  assert.equal(await order(), list(a, b, c, d, e), 'Recusar mantém');
  await ev('window.confirm = () => true');
  await press('Delete');
  assert.equal(await order(), list(a, d, e));
  await undo();
  assert.equal(await order(), list(a, b, c, d, e));

  // Cut and paste keep the ids.
  await tap(thumb(b));
  await tap(thumb(c), SHIFT);
  await press('x', CTRL, ['cut']);
  assert.equal(await order(), list(a, d, e), 'Recortar');
  await tap(thumb(e));
  await press('v', CTRL, ['paste']);
  assert.equal(await order(), list(a, d, e, b, c), 'Colar depois do atual');
  assert.equal(await marked(), list(b, c));
  await press('c', CTRL, ['copy']);
  await press('v', CTRL, ['paste']);
  assert.equal((await order()).split(' ').length, 7, 'Copiar e colar');
  await undo(); await undo(); await undo();
  assert.equal(await order(), list(a, b, c, d, e));

  // A browser that refuses the copy: the cut slides still come back with Ctrl+V.
  // The clipboard of the system still holds another slide, copied before.
  await tap(thumb(a));
  await press('c', CTRL, ['copy']);
  await ev('window.copying = document.execCommand; document.execCommand = () => false');
  await tap(thumb(b));
  await tap(thumb(c), SHIFT);
  const chosenAt = await center(thumb(c));
  await mouse('mousePressed', chosenAt, 0, 1, 'right');
  await page.sleep(90);
  await mouse('mouseReleased', chosenAt, 0, 1, 'right');
  await page.wait(() => ev("!!document.querySelector('.s-ctx')"), 'Menu');
  await click('.s-ctx [data-id="cut"]');
  await settle();
  assert.equal(await order(), list(a, d, e));
  await tap(thumb(e));
  await press('v', CTRL, ['paste']);
  assert.equal(await order(), list(a, d, e, b, c), 'Colar sem a área de transferência');
  await ev('document.execCommand = window.copying');
  await undo(); await undo();
  assert.equal(await order(), list(a, b, c, d, e));

  // Content that is not of slides changes nothing and raises nothing.
  await tap(thumb(a));
  await press('c', CTRL, ['copy']);
  for (const bad of ['{', '{"slides":[null],"images":[]}', '{"slides":[{"id":"x"}],"images":[null]}', '{"slides":[{"id":"x","title":1,"objects":[{}]}],"images":[]}']) {
    await ev(`(() => { const data = new DataTransfer(); data.setData('application/x-eevl-lecture-slides', ${JSON.stringify(bad)}); document.activeElement.dispatchEvent(new ClipboardEvent('paste', { clipboardData: data, bubbles: true, cancelable: true })); })()`);
    await settle();
    assert.equal(await order(), list(a, b, c, d, e), bad);
  }

  // Ctrl+A, then the lesson keeps one slide.
  await tap(thumb(a));
  await press('a', CTRL);
  assert.equal(await marked(), list(a, b, c, d, e));
  assert.equal(await ev("document.querySelector('#delete-slide').disabled"), true, 'Não exclui todos');
  await press('Escape');
  assert.equal(await marked(), '', 'Esc termina');

  // Menu of a chosen miniature: it is for all of them.
  await tap(thumb(b));
  await tap(thumb(d), SHIFT);
  const over = await center(thumb(c));
  await mouse('mousePressed', over, 0, 1, 'right');
  await page.sleep(90);
  await mouse('mouseReleased', over, 0, 1, 'right');
  await page.wait(() => ev("!!document.querySelector('.s-ctx')"), 'Menu');
  assert.equal(await marked(), list(b, c, d));
  await page.shot('slides-menu');
  await click('.s-ctx [data-id="duplicate-slides"]');
  await settle();
  assert.equal((await order()).split(' ').length, 8, 'Menu duplica os três');
  await undo();

  assert.deepEqual(await ev('window.violations'), [], 'CSP');
  assert.deepEqual(page.runtimeErrors, [], 'Sem erros no console');
  console.log('Lecture, slides: seleção múltipla, mover, duplicar, copiar, recortar, excluir e menu verificados.');
} finally {
  await page?.close();
  await rm(folder, { recursive: true, force: true });
}
