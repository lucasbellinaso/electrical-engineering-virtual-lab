// Context menus, keys of the objects and background of the slides in EEVL Lecture.
import assert from 'node:assert/strict';
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { launchPage } from './lib/browser-page.mjs';

const artifacts = fileURLToPath(new URL('../artifacts/', import.meta.url));
await mkdir(artifacts, { recursive: true });
const folder = await mkdtemp(join(artifacts, 'lecture-menu-'));
const single = process.env.EDITOR_FILE ? pathToFileURL(process.env.EDITOR_FILE).href : null;
const SHIFT = 8, CTRL = 2;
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
    // The browser question about pending changes would stop the next navigation.
    await ev("window.confirm = () => true; { const add = window.addEventListener; window.addEventListener = (type, ...rest) => { if (type !== 'beforeunload') add.call(window, type, ...rest); }; }");
    await language('pt-BR');
  };
  const set = (selector, value, type = 'change') => ev(`(() => { const x = document.querySelector(${JSON.stringify(selector)}); x.value = ${JSON.stringify(String(value))}; x.dispatchEvent(new Event(${JSON.stringify(type)}, { bubbles: true })); })()`);
  const language = value => set('#language', value);
  const click = selector => ev(`document.querySelector(${JSON.stringify(selector)}).click()`);
  const center = selector => ev(`(() => { const r = document.querySelector(${JSON.stringify(selector)}).getBoundingClientRect(); return { x: r.x + r.width / 2, y: r.y + r.height / 2 }; })()`);
  const settle = () => ev('new Promise(done => requestAnimationFrame(() => requestAnimationFrame(done)))');
  const mouse = (type, at, button = 'left') => page.cdp('Input.dispatchMouseEvent', { type, ...at, button, clickCount: 1, buttons: type === 'mouseReleased' ? 0 : button === 'right' ? 2 : 1 });
  const press = async (key, code, modifiers = 0, commands) => {
    for (const type of ['rawKeyDown', 'keyUp']) await page.cdp('Input.dispatchKeyEvent', { type, key, code: key, windowsVirtualKeyCode: code, modifiers, ...(commands && type === 'rawKeyDown' ? { commands } : {}) });
  };
  const keys = { copy: () => press('c', 67, CTRL, ['copy']), cut: () => press('x', 88, CTRL, ['cut']), paste: () => press('v', 86, CTRL, ['paste']),
    duplicate: () => press('d', 68, CTRL), remove: () => press('Delete', 46), undo: () => press('z', 90, CTRL) };
  const items = () => ev("[...document.querySelectorAll('.s-ctx [data-id]')].map(x => x.dataset.id + (x.hasAttribute('aria-disabled') ? '-' : ''))");
  const menuAt = async at => {
    if (typeof at === 'string') at = await center(at);
    await mouse('mousePressed', at, 'right');
    await page.sleep(90);
    await mouse('mouseReleased', at, 'right');
    return items();
  };
  const choose = async id => {
    const at = await center(`.s-ctx [data-id="${id}"]`);
    await mouse('mousePressed', at);
    await page.sleep(90);
    await mouse('mouseReleased', at);
    await settle();
    assert.equal(await ev("document.querySelector('.s-ctx')"), null);
  };
  // The empty areas of the layout are not content. check-lecture-layouts-browser.mjs covers them.
  const objects = () => ev("[...document.querySelectorAll('#blocks .stage-object:not(.object-ghost, [data-placeholder])')].map(x => x.dataset.object)");
  const slides = () => ev("[...document.querySelectorAll('#slide-list [data-slide]')].map(x => x.dataset.slide)");
  const current = () => ev("document.querySelector('#slide-list [aria-current]').dataset.slide");
  const selected = () => ev("document.querySelector('.stage-object[data-selected]')?.dataset.object ?? null");
  const focused = () => ev("document.activeElement.dataset.object ?? (document.activeElement.id || document.activeElement.localName)");
  const field = name => ev(`Number(document.querySelector('[data-field="${name}"]').value)`);
  const layer = id => ev(`document.querySelector('[data-object="${id}"]').style.zIndex`);
  // A point of the slide without objects, in slide units.
  const spot = (x, y) => ev(`(() => { const r = document.querySelector('#sheet').getBoundingClientRect(), k = r.width / 960; return { x: r.x + ${x} * k, y: r.y + ${y} * k }; })()`);
  const setFile = async (selector, file) => {
    const { root } = await page.cdp('DOM.getDocument');
    const { nodeId } = await page.cdp('DOM.querySelector', { nodeId: root.nodeId, selector });
    await page.cdp('DOM.setFileInputFiles', { nodeId, files: [file] });
  };

  // Object: menu, copies and history.
  await open();
  await click('#add-text');
  await click('#add-shape'); await click('[data-choice="rectangle"]');
  // Without a fill, the inside of a shape is not part of it.
  await set('[data-field="fill"]', 'surface');
  assert.deepEqual(await menuAt('[data-object="texto-1"] p'), ['edit', 'reference', 'cut', 'copy', 'paste-', 'duplicate', 'copy-format', 'delete', 'ul', 'ol', 'front', 'forward', 'backward-', 'back-',
    'center-x', 'center-y', 'appear-object', 'show-in-reading', 'properties']);
  assert.equal(await selected(), 'texto-1');
  await page.shot('menu-objeto');
  await choose('duplicate');
  assert.deepEqual([await objects(), await selected(), await focused()], [['texto-1', 'texto-2', 'forma-1'], 'texto-2', 'texto-2']);
  await keys.undo();
  assert.deepEqual(await objects(), ['texto-1', 'forma-1']);
  await menuAt('[data-object="forma-1"]');
  await choose('duplicate');
  assert.deepEqual([await selected(), await field('x'), await field('y')], ['forma-2', 296, 136]);
  await menuAt('[data-object="forma-2"]');
  await choose('delete');
  assert.deepEqual([await objects(), await focused()], [['texto-1', 'forma-1'], 'workspace']);
  await menuAt('[data-object="forma-1"]');
  await choose('copy');
  assert.equal((await menuAt(await spot(480, 480))).includes('paste'), true);
  await choose('paste');
  assert.deepEqual(await objects(), ['texto-1', 'forma-1', 'forma-2']);
  await menuAt('[data-object="texto-1"] p');
  await choose('edit');
  assert.equal(await ev('document.activeElement.className'), 'rich-edit');
  console.log('OK: menu do objeto com editar, copiar, colar, duplicar e excluir, um passo no histórico para cada ação.');

  // While a text is edited, the menu and the keys of the browser stay.
  assert.deepEqual(await menuAt('.rich-edit'), []);
  await page.cdp('Input.insertText', { text: 'Texto em edição' });
  await press('Delete', 46);
  await keys.duplicate();
  assert.equal((await objects()).length, 3);
  await press('Escape', 27);
  await ev("document.querySelector('#slide-title').focus()");
  await press('Delete', 46);
  await keys.copy();
  await keys.duplicate();
  assert.equal((await objects()).length, 3);

  // The keys of the selected object, through the clipboard of the system.
  const shape = await center('[data-object="forma-1"]');
  await mouse('mousePressed', shape); await page.sleep(90); await mouse('mouseReleased', shape);
  const [picked, x] = [await selected(), await field('x')];
  await keys.duplicate();
  assert.equal((await objects()).length, 4);
  await keys.remove();
  assert.deepEqual([(await objects()).length, await focused()], [3, 'workspace']);
  await ev(`document.querySelector('[data-object="${picked}"]').focus()`);
  await keys.cut();
  assert.equal((await objects()).length, 2);
  await keys.undo();
  assert.equal((await objects()).length, 3);
  await click('#add-blank');
  // With the focus on a thumbnail or on the toolbar the keys change nothing.
  for (const outside of ['#slide-list button', '#add-slide']) {
    await ev(`document.querySelector('${outside}').focus()`);
    await keys.paste();
    await ev(`(() => { const data = new DataTransfer(); data.setData('text/plain', 'fora'); document.activeElement.dispatchEvent(new ClipboardEvent('paste', { clipboardData: data, bubbles: true, cancelable: true })); })()`);
    assert.equal((await objects()).length, 0);
  }
  await ev('document.activeElement.blur()');
  await keys.paste();
  assert.equal((await objects()).length, 1);
  assert.equal(await field('x'), x);
  await ev(`(() => { const data = new DataTransfer(); data.setData('text/plain', 'Linha 1\\nLinha <b>2</b>'); document.dispatchEvent(new ClipboardEvent('paste', { clipboardData: data, bubbles: true, cancelable: true })); })()`);
  assert.equal(await ev("document.querySelector('[data-object^=\"texto-\"] [data-role]').innerHTML"), '<p>Linha 1</p><p>Linha &lt;b&gt;2&lt;/b&gt;</p>');
  await ev(`(() => { const data = new DataTransfer(); data.setData('application/x-eevl-lecture-object', JSON.stringify({ objects: [{ id: 'x', content: { tag: 'script', attrs: {}, children: ['alert(1)'] } }] })); document.dispatchEvent(new ClipboardEvent('paste', { clipboardData: data, bubbles: true, cancelable: true })); })()`);
  assert.equal((await objects()).length, 2);
  assert.equal(await ev("document.querySelector('#status').dataset.error"), 'true');
  // An image of another program, with its own item in the menu.
  await ev(`(async () => { const c = document.createElement('canvas'); c.width = 200; c.height = 120; c.getContext('2d').fillRect(0, 0, 200, 120);
    const data = new DataTransfer(); data.items.add(new File([await new Promise(done => c.toBlob(done))], 'a.png', { type: 'image/png' }));
    document.activeElement.blur(); document.dispatchEvent(new ClipboardEvent('paste', { clipboardData: data, bubbles: true, cancelable: true })); })()`);
  await page.wait(() => ev("document.querySelector('[data-object=\"imagem-1\"] img')?.offsetWidth === 200"), 'Imagem colada');
  assert.deepEqual((await menuAt('[data-object="imagem-1"] img')).filter(id => ['edit', 'crop'].includes(id)), ['crop']);
  await choose('crop');
  assert.equal(await ev("document.querySelector('#crop-dialog').open"), true);
  await click('#crop-cancel');
  console.log('OK: Ctrl+C, X, V e D e Delete no objeto, sem efeito nos campos; colagem de texto puro e recusa de conteúdo fora do formato.');

  // Depth and place.
  await open();
  await click('#add-text');
  await click('#add-shape'); await click('[data-choice="rectangle"]');
  await click('#add-shape'); await click('[data-choice="rectangle"]');
  const top = async () => ev(`document.querySelector('[data-object="forma-1"]').style.zIndex + ' ' + document.querySelector('[data-object="forma-2"]').style.zIndex`);
  await set('[data-field="fill"]', 'surface');
  await menuAt('[data-object="forma-2"]');
  await choose('back');
  assert.deepEqual([await top(), await layer('texto-1')], ['1 0', '1']);
  assert.equal(await ev("document.querySelector('[data-object=\"texto-1\"]').hasAttribute('data-positioned')"), true);
  await click('#undo');
  assert.deepEqual([await top(), await layer('texto-1')], ['0 0', '']);
  await menuAt('[data-object="forma-2"]');
  await choose('backward');
  assert.deepEqual([await top(), await layer('texto-1')], ['1 0', '']);
  await menuAt('[data-object="forma-2"]');
  await choose('front');
  assert.equal(await top(), '1 1');
  await menuAt('[data-object="forma-2"]');
  await choose('center-x');
  await menuAt('[data-object="forma-2"]');
  await choose('center-y');
  const [own, sheet] = [await center('[data-object="forma-2"]'), await center('#sheet')];
  assert.ok(Math.hypot(own.x - sheet.x, own.y - sheet.y) < 1.5, JSON.stringify([own, sheet]));
  const place = "(() => { const r = document.querySelector('[data-object=\"texto-1\"]').getBoundingClientRect(); return [r.x, r.y, r.width].map(Math.round).join(); })()";
  const before = await ev(place);
  await menuAt('[data-object="texto-1"] p');
  await choose('center-y');
  assert.notEqual(await ev(place), before);
  // The shape is over the middle of the text now.
  const text1 = await center('[data-object="texto-1"] p');
  await menuAt({ x: text1.x - 300, y: text1.y });
  await choose('automatic');
  assert.equal(await ev(place), before);
  console.log('OK: ordem em profundidade, centralização e volta à posição automática.');

  // Slide and miniatures.
  assert.deepEqual(await menuAt(await spot(900, 500)), ['paste-', 'text', 'list', 'numbered', 'equation', 'reference', 'code', 'image', 'table', 'shape', 'arrow', 'app',
    'new-slide', 'choose-slide', 'blank-slide', 'duplicate-slide', 'delete-slide-', 'layout', 'background', 'skip-slide', 'numbering', 'theme', 'rulers', 'guides']);
  assert.equal(await selected(), null);
  await page.shot('menu-slide');
  await choose('numbered');
  assert.equal(await ev("document.querySelectorAll('[data-object=\"texto-2\"] ol').length"), 1);
  await menuAt(await spot(900, 500));
  await choose('duplicate-slide');
  assert.deepEqual([await slides(), await current(), await objects()], [['slide-1', 'slide-2'], 'slide-2', ['texto-3', 'forma-3', 'forma-4', 'texto-4']]);
  assert.deepEqual(await menuAt('[data-slide="slide-1"]'), ['new-slide', 'choose-slide', 'blank-slide', 'cut', 'copy', 'paste-', 'duplicate-slide', 'slide-up-', 'slide-down', 'layout', 'background', 'section', 'skip-slide', 'delete-slide']);
  await page.shot('menu-miniatura');
  assert.equal(await current(), 'slide-1');
  await choose('new-slide');
  assert.deepEqual([await slides(), await current()], [['slide-1', 'slide-3', 'slide-2'], 'slide-3']);
  await menuAt('[data-slide="slide-3"]');
  await choose('slide-down');
  assert.deepEqual(await slides(), ['slide-1', 'slide-2', 'slide-3']);
  await menuAt('[data-slide="slide-2"]');
  await choose('delete-slide');
  assert.deepEqual(await slides(), ['slide-1', 'slide-3']);
  await menuAt(await spot(900, 500));
  await choose('theme');
  assert.deepEqual([await ev("document.querySelector('#theme-panel').hidden"), await focused()], [false, 'theme-base']);
  console.log('OK: menus do slide e da miniatura.');

  // Keyboard and touch.
  await click('[data-slide="slide-1"]');
  await ev("document.querySelector('[data-object=\"forma-1\"]').focus()");
  await press('F10', 121, SHIFT);
  assert.equal(await ev('document.activeElement.dataset.id'), 'edit');
  await press('End', 35);
  assert.equal(await ev('document.activeElement.dataset.id'), 'properties');
  await press('Escape', 27);
  assert.deepEqual([await items(), await focused()], [[], 'forma-1']);
  await ev("document.querySelector('#workspace').focus()");
  await press('ContextMenu', 93);
  assert.equal((await items()).at(-1), 'guides');
  await press('Escape', 27);
  await page.cdp('Emulation.setTouchEmulationEnabled', { enabled: true, maxTouchPoints: 1 });
  const hold = async (selector, time) => {
    const at = await center(selector);
    await page.cdp('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [at] });
    await page.sleep(time);
    await page.cdp('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
    await settle();
  };
  await hold('[data-object="texto-1"] p', 700);
  assert.deepEqual([(await items())[0], await selected()], ['edit', 'texto-1']);
  await press('Escape', 27);
  await hold('#slide-list [data-slide="slide-3"]', 700);
  assert.deepEqual([(await items())[0], await current(), await slides()], ['new-slide', 'slide-3', ['slide-1', 'slide-3']]);
  await press('Escape', 27);
  await page.cdp('Emulation.setTouchEmulationEnabled', { enabled: false });
  console.log('OK: tecla de menu, Shift+F10, Escape com foco de volta e toque longo.');

  // Table.
  await open('?example=sistemas-arquivos');
  const cells = () => ev("[...document.querySelectorAll('#blocks table tr')].map(row => row.children.length).join()");
  const was = (await cells()).split(',').map(Number);
  assert.equal((await menuAt('#blocks tbody tr:nth-child(1) td')).includes('row-below'), true);
  await page.shot('menu-tabela');
  await choose('row-below');
  assert.equal(await cells(), [...was, was[1]].join());
  assert.ok(await ev("document.querySelector('#blocks tbody tr:nth-child(2) [data-cell-selected]')?.offsetHeight > 20"));
  await menuAt('#blocks tbody tr:nth-child(2) td');
  await choose('column-right');
  assert.equal(await cells(), [...was, was[1]].map(count => count + 1).join());
  await click('#undo');
  await click('#undo');
  assert.equal(await cells(), was.join());
  await menuAt('#blocks tbody tr:nth-child(1) td');
  await choose('row-delete');
  assert.equal(await cells(), was.slice(1).join());
  console.log('OK: linhas e colunas da tabela.');

  // Background: color and image, one slide or all.
  await open();
  await click('#add-text');
  await click('#add-slide');
  await click('#add-slide');
  await click('[data-slide="slide-1"]');
  const color = () => ev("getComputedStyle(document.querySelector('#sheet')).backgroundColor");
  const image = () => ev("getComputedStyle(document.querySelector('#sheet')).backgroundImage.slice(0, 20)");
  const thumbs = () => ev("[...document.querySelectorAll('#slide-list .thumb')].map(x => { const s = getComputedStyle(x.shadowRoot.querySelector('.sheet')); return s.backgroundImage === 'none' ? s.backgroundColor : 'imagem'; })");
  // The margin of the slide, outside of the areas of its layout.
  const background = async () => { await menuAt(await spot(935, 525)); await choose('background'); assert.equal(await ev("document.querySelector('#background-dialog').open"), true); };
  const WHITE = 'rgb(255, 255, 255)', YELLOW = 'rgb(255, 246, 214)', NAVY = 'rgb(22, 53, 83)';
  await background();
  assert.equal(await ev("[...document.querySelectorAll('.swatch')].every(x => x.title && x.title !== 'undefined') && document.querySelectorAll('.swatch').length"), 24);
  assert.equal(await ev("document.querySelector('#background-remove').getAttribute('aria-pressed')"), 'true');
  await click('.swatch[data-color="#163553"]');
  assert.match(await ev("document.querySelector('#background-note').textContent"), /pouco legível/);
  await page.shot('menu-fundo-cor');
  await click('#background-slide');
  assert.deepEqual([await color(), await thumbs()], [NAVY, [NAVY, WHITE, WHITE]]);
  await background();
  await click('.swatch[data-color="#fff6d6"]');
  await click('#background-all');
  assert.deepEqual(await thumbs(), [YELLOW, YELLOW, YELLOW]);
  await click('#undo');
  assert.deepEqual(await thumbs(), [NAVY, WHITE, WHITE]);
  await click('#redo');

  // A large photo is reduced. The drawing is made in the browser, so the repository has no binary file for this.
  const photo = join(folder, 'foto.png');
  const drawn = await ev(`(() => { const c = document.createElement('canvas'); c.width = 2600; c.height = 1500; const x = c.getContext('2d');
    const g = x.createLinearGradient(0, 0, 2600, 1500); g.addColorStop(0, '#dff3f1'); g.addColorStop(1, '#7fb4e8'); x.fillStyle = g; x.fillRect(0, 0, 2600, 1500);
    const d = x.getImageData(0, 0, 2600, 1500); let seed = 7; for (let i = 0; i < d.data.length; i += 4) { seed = seed * 16807 % 2147483647; d.data[i] += seed % 12 - 6; } x.putImageData(d, 0, 0);
    return c.toDataURL('image/png').split(',')[1]; })()`);
  await writeFile(photo, Buffer.from(drawn, 'base64'));
  assert.ok(drawn.length > 1.4 * 1024 * 1024);
  await background();
  await setFile('#background-file', photo);
  await page.wait(() => ev("document.querySelector('#background-choose').getAttribute('aria-pressed') === 'true'"), 'Imagem escolhida');
  assert.match(await ev("document.querySelector('#background-note').textContent"), /reduzida/);
  await page.shot('menu-fundo-imagem');
  await click('#background-all');
  assert.deepEqual([await image(), await thumbs()], ['url("data:image/webp', ['imagem', 'imagem', 'imagem']]);
  await click('[data-slide="slide-3"]');
  await background();
  await click('#background-remove');
  await click('#background-slide');
  assert.deepEqual(await thumbs(), ['imagem', 'imagem', WHITE]);
  // A new base theme keeps the image.
  await click('[data-slide="slide-1"]');
  await click('#theme');
  await set('#theme-base', 'paper');
  assert.deepEqual((await thumbs()).slice(0, 2), ['imagem', 'imagem']);
  await click('#undo');
  // An SVG is cleaned, and another file is refused.
  const vector = join(folder, 'fundo.svg');
  await writeFile(vector, '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 16 9" onload="alert(1)"><script>alert(2)</script><rect width="16" height="9" fill="#e4f3e2"/></svg>');
  await click('[data-slide="slide-2"]');
  await background();
  await setFile('#background-file', photo.replace('foto.png', 'fundo.svg'));
  await page.wait(() => ev("/SVG/.test(document.querySelector('#background-note').textContent)"), 'SVG limpo');
  await click('#background-slide');
  assert.equal(await image(), 'url("data:image/svg+');
  assert.doesNotMatch(await ev("atob(getComputedStyle(document.querySelector('#sheet')).backgroundImage.split(',')[1].slice(0, -2))"), /script|onload/);
  const text = join(folder, 'nota.txt');
  await writeFile(text, 'texto');
  await background();
  await setFile('#background-file', text);
  await page.wait(() => ev("/PNG, JPEG/.test(document.querySelector('#background-note').textContent)"), 'Arquivo recusado');
  await click('#background-cancel');
  await page.shot('menu-fundo-editor');

  // Presentation, saved file, print and reading.
  const stage = "[...document.querySelectorAll('main > section')].map(x => { const s = getComputedStyle(x.querySelector('.sheet')); return s.backgroundImage === 'none' ? s.backgroundColor : s.backgroundImage.slice(5, 20); })";
  const expected = ['data:image/webp', 'data:image/svg+', WHITE];
  await click('#present');
  await page.wait(() => ev("!!document.querySelector('#presentation iframe')?.contentDocument.querySelector('[data-back]')"), 'Apresentação');
  assert.deepEqual(await ev(`(document => ${stage})(document.querySelector('#presentation iframe').contentDocument)`), expected);
  await page.shot('menu-fundo-apresentar');
  await ev("document.querySelector('#presentation iframe').contentDocument.querySelector('[data-back]').click()");
  await click('#save-lesson');
  const file = join(folder, 'aula.html');
  const saved = await page.wait(() => readFile(file, 'utf8'), 'Aula salva');
  assert.equal(saved.match(/data:image\/webp;base64/g).length, 1);
  assert.ok(saved.length < drawn.length, `${saved.length}`);
  await page.cdp('Page.navigate', { url: pathToFileURL(file).href });
  await page.wait(() => ev("!!document.querySelector('.lecture-bar')"), 'Aula no navegador');
  assert.deepEqual(await ev(stage), expected);
  assert.equal(await ev("document.querySelectorAll('.stage-object img').length"), 0);
  await page.shot('menu-fundo-aluno');
  const { data } = await page.cdp('Page.printToPDF', { preferCSSPageSize: true, printBackground: true });
  const pdf = Buffer.from(data, 'base64');
  if (process.env.SHOTS) await writeFile(join(process.env.SHOTS, 'menu-fundo.pdf'), pdf);
  assert.equal(pdf.toString('latin1').match(/\/Type\s*\/Page\b/g).length, 3);
  assert.match(pdf.toString('latin1'), /\/Subtype\s*\/Image/);
  await open();
  await setFile('#lesson-file', file);
  await page.wait(() => ev("document.querySelectorAll('#slide-list li').length === 3"), 'Aula reaberta');
  assert.deepEqual(await thumbs(), ['imagem', 'imagem', WHITE]);
  // An image that nobody uses leaves the file.
  await background();
  await click('.swatch[data-color="#ffffff"]');
  await click('#background-all');
  await rm(file);
  await click('#save-lesson');
  assert.doesNotMatch(await page.wait(() => readFile(file, 'utf8'), 'Aula salva de novo'), /data:image|<img /);
  console.log('OK: fundo de cor e de imagem no editor, nas miniaturas, na apresentação, na impressão e no arquivo reaberto.');

  // Languages and narrow screen.
  for (const [name, wanted] of [['en', 'Background…'], ['es', 'Fondo…'], ['pt-BR', 'Plano de fundo…']]) {
    await language(name);
    await menuAt(await spot(900, 500));
    assert.equal(await ev("document.querySelector('.s-ctx [data-id=\"background\"]').textContent"), wanted);
    await press('Escape', 27);
  }
  await page.size(390, 844, true);
  await settle();
  await menuAt('[data-object="texto-1"] p');
  assert.equal(await ev("(() => { const r = document.querySelector('.s-ctx').getBoundingClientRect(); return r.x >= 0 && r.y >= 0 && r.right <= innerWidth && r.bottom <= innerHeight; })()"), true);
  await page.shot('menu-celular');
  await press('Escape', 27);
  await click('#open-background');
  assert.equal(await ev("(() => { const d = document.querySelector('#background-dialog'); return d.scrollWidth <= d.clientWidth && document.documentElement.scrollWidth === innerWidth; })()"), true);
  await page.shot('menu-fundo-celular');
  assert.deepEqual(page.runtimeErrors, []);
  console.log('OK: três idiomas e tela estreita.');

  // With the text tools out of the bar, an equation and a reference are still reached from the menu of the slide, on any screen.
  for (const [width, height, mobile] of [[1440, 940, false], [390, 844, true]]) {
    await page.size(width, height, mobile);
    await open();
    await settle();
    assert.equal(await ev("document.querySelector('#add-equation').getClientRects().length"), 0);
    const sheet = () => ev("(() => { const r = document.querySelector('#sheet').getBoundingClientRect(); return { x: r.x + r.width * .9, y: r.y + r.height * .9 }; })()");
    const before = (await objects()).length;
    assert.ok((await menuAt(await sheet())).includes('equation'));
    await choose('equation');
    await page.wait(async () => (await objects()).length === before + 1, `Equação pelo menu a ${width} px`);
    // On a narrow screen the properties of the new equation cover the slide.
    if (mobile) await ev("document.querySelector('#inspector').hidden || document.querySelector('#toggle-inspector').click()");
    await settle();
    assert.ok((await menuAt(await sheet())).includes('reference'));
    await choose('reference');
    assert.equal(await ev("!!document.querySelector('dialog[open] #reference-search')"), true, `Referência pelo menu a ${width} px`);
    await press('Escape', 27);
  }
  assert.deepEqual(page.runtimeErrors, []);
  console.log('OK: equação e referência pelo menu do slide, com a barra sem as ferramentas de texto.');
} finally {
  await page?.close();
  await rm(folder, { recursive: true, force: true });
}
