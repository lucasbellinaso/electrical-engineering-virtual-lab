import assert from 'node:assert/strict';
import { mkdir, mkdtemp, readFile, rm } from 'node:fs/promises';
import { join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { launchPage } from './lib/browser-page.mjs';

const artifacts = fileURLToPath(new URL('../artifacts/', import.meta.url));
await mkdir(artifacts, { recursive: true });
const folder = await mkdtemp(join(artifacts, 'lecture-usability-'));
const single = process.env.EDITOR_FILE ? pathToFileURL(process.env.EDITOR_FILE).href : null;
let page;
try {
  page = await launchPage({ shots: process.env.SHOTS });
  const { ev } = page;
  await page.cdp('Page.setDownloadBehavior', { behavior: 'allow', downloadPath: folder });
  const open = async (example = false) => {
    await page.cdp('Page.navigate', { url: 'about:blank' });
    const query = example ? '?example=sistemas-arquivos' : '';
    if (single) await page.cdp('Page.navigate', { url: single + query });
    else await page.navigate(`/experiments/lecture-l2/${query}`);
    await page.wait(() => ev(`document.querySelectorAll('#slide-list li').length === ${example ? 3 : 1}`), 'Editor');
    await ev("(() => { const x = document.querySelector('#language'); x.value = 'pt-BR'; x.dispatchEvent(new Event('change', { bubbles: true })); })()");
  };
  const click = selector => ev(`document.querySelector(${JSON.stringify(selector)}).click()`);
  const rect = selector => ev(`(() => { const r = document.querySelector(${JSON.stringify(selector)}).getBoundingClientRect(); return { x: r.x, y: r.y, right: r.right, bottom: r.bottom, width: r.width, height: r.height }; })()`);
  const css = (selector, name) => ev(`getComputedStyle(document.querySelector(${JSON.stringify(selector)})).getPropertyValue(${JSON.stringify(name)})`);
  const settle = () => ev('new Promise(done => requestAnimationFrame(() => requestAnimationFrame(done)))');
  const codes = { Escape: 27, Enter: 13, Tab: 9, ArrowRight: 39, ArrowLeft: 37, F5: 116, b: 66, m: 77, 2: 50, '.': 190, z: 90, Delete: 46 };
  const press = async (key, modifiers = 0) => {
    for (const type of ['keyDown', 'keyUp']) await page.cdp('Input.dispatchKeyEvent', { type, key, code: key, windowsVirtualKeyCode: codes[key], modifiers, ...(key === 'Enter' && type === 'keyDown' ? { text: '\r' } : {}) });
  };
  const type = text => page.cdp('Input.insertText', { text });
  const doubleClick = async selector => {
    const box = await rect(selector);
    const at = { x: box.x + Math.min(40, box.width / 2), y: box.y + box.height / 2, button: 'left' };
    for (const clickCount of [1, 2]) for (const kind of ['mousePressed', 'mouseReleased']) {
      await page.cdp('Input.dispatchMouseEvent', { type: kind, ...at, clickCount, buttons: kind === 'mousePressed' ? 1 : 0 });
      if (kind === 'mousePressed') await page.sleep(90);
    }
  };
  const visible = selector => ev(`(() => { const x = document.querySelector(${JSON.stringify(selector)}), r = x.getBoundingClientRect(); return r.width > 0 && r.x >= 0 && r.right <= innerWidth + .5 && r.y >= 0 && r.bottom <= innerHeight + .5; })()`);

  // Desktop: one line, icons with an accessible name, whole slide.
  await page.size(1366, 768);
  await open();
  assert.equal(await ev("document.querySelector('#file-name').textContent + document.querySelector('#dirty-state').textContent"), 'aula.htmlSem alterações');
  const bar = await rect('.toolbar');
  assert.ok(bar.height <= 56, `Barra com ${bar.height} px`);
  const tools = ['toggle-rail', 'new-lesson', 'open-lesson', 'save-lesson', 'undo', 'redo', 'add-text', 'add-list', 'add-numbered', 'add-symbols', 'add-equation', 'add-reference', 'add-code', 'add-image',
    'add-table', 'add-shape', 'add-arrow', 'add-app', 'theme', 'numbering', 'organize', 'more-menu', 'read', 'present', 'toggle-inspector'];
  for (const id of tools) assert.equal(await visible(`#${id}`), true, id);
  for (const language of ['en', 'es', 'pt-BR']) {
    await ev(`(() => { const x = document.querySelector('#language'); x.value = '${language}'; x.dispatchEvent(new Event('change', { bubbles: true })); })()`);
    const { nodes } = await page.cdp('Accessibility.getFullAXTree');
    const names = nodes.filter(node => node.role?.value === 'button' && !node.ignored).map(node => node.name.value);
    assert.ok(names.includes({ en: 'Add equation', es: 'Agregar ecuación', 'pt-BR': 'Adicionar equação' }[language]), names.join(', '));
    assert.ok(names.every(name => name.trim()), `Botão sem nome em ${language}`);
  }
  await ev("document.querySelector('#new-lesson').focus()");
  await press('Tab');
  assert.equal(await ev('document.activeElement.id'), 'open-lesson');
  assert.equal(await css('#open-lesson .tool-name', 'opacity'), '1');
  await press('Escape');
  assert.equal(await css('#open-lesson .tool-name', 'opacity'), '0');
  const inside = async () => {
    const [sheet, workspace] = [await rect('#sheet'), await rect('#workspace')];
    return sheet.x >= workspace.x && sheet.right <= workspace.right + .5 && sheet.y >= workspace.y && sheet.bottom <= workspace.bottom + .5
      && await ev('document.documentElement.scrollHeight <= innerHeight && document.documentElement.scrollWidth <= innerWidth');
  };
  assert.equal(await inside(), true);
  const narrow = (await rect('#sheet')).width;
  await click('#toggle-rail');
  await click('#toggle-inspector');
  await settle();
  assert.ok((await rect('#sheet')).width > narrow);
  assert.equal(await inside(), true);
  await click('#toggle-rail');
  await click('#toggle-inspector');
  console.log('OK: barra em uma linha a 1366 px, nomes e dicas em três idiomas, painéis recolhíveis e slide inteiro.');

  // Edit on the slide.
  await doubleClick('#current-title');
  await type('Circuito RC');
  await press('Enter');
  assert.equal(await ev("document.querySelector('#current-title').textContent + '|' + document.querySelector('#slide-title').value"), 'Circuito RC|Circuito RC');
  await click('#add-text');
  await doubleClick('[data-object="texto-1"]');
  // The text is edited as it looks. The Markdown stays in the side panel.
  assert.equal(await ev('document.activeElement.className'), 'rich-edit');
  await type('Carga do ');
  await press('b', 2);
  await type('capacitor');
  assert.equal(await ev("document.querySelector('.rich-edit').textContent"), 'Carga do capacitor');
  await press('Escape');
  assert.equal(await ev("document.querySelector('[data-object=\"texto-1\"] p').innerHTML"), 'Carga do <strong>capacitor</strong>');
  assert.equal(await ev("document.activeElement.dataset.object + document.querySelector('[data-field=\"text-1\"]').value"), 'texto-1Carga do **capacitor**');
  await click('#undo');
  assert.notEqual(await ev("document.querySelector('[data-object=\"texto-1\"] p').textContent"), 'Carga do capacitor');
  await click('#redo');
  await click('#add-equation');
  await page.wait(() => ev("!!document.querySelector('[data-object=\"equacao-1\"] svg')"), 'Equação');
  await ev("document.querySelector('[data-object=\"equacao-1\"]').focus()");
  await press('Enter');
  assert.equal(await ev("document.querySelector('.inline-edit').value"), 'v(t) = V_0\\, e^{-t/\\tau}');
  assert.ok((await rect('.inline-edit')).y >= (await rect('[data-object="equacao-1"]')).bottom - 1);
  await type('\\tau = RC');
  await page.wait(() => ev("document.querySelector('[data-object=\"equacao-1\"] svg')?.getAttribute('aria-label') === '\\\\tau = RC'"), 'Equação editada no slide');
  const below = async () => {
    const [box, drawing] = [await rect('.inline-edit'), await rect('[data-object="equacao-1"] svg')];
    return box.y >= drawing.bottom - 1;
  };
  await page.wait(below, 'Campo abaixo da equação desenhada');
  await ev("document.querySelector('.inline-edit').select()");
  await type('\\sum_{k=1}^{n} \\frac{\\dfrac{a}{b}}{\\dfrac{c}{d}}');
  await page.wait(() => ev("document.querySelector('[data-object=\"equacao-1\"] svg')?.getAttribute('aria-label').startsWith('\\\\sum')"), 'Equação alta');
  await page.wait(below, 'Campo abaixo da equação alta');
  assert.match(await ev("document.querySelector('[data-field=\"text-1\"]').value"), /^\$\$\\sum/);
  await page.shot('us-equacao');
  await ev("document.querySelector('.inline-edit').select()");
  await type('\\tau = RC');
  await press('Escape');
  assert.equal(await ev("document.querySelector('[data-field=\"text-1\"]').value"), '$$\\tau = RC$$');
  console.log('OK: título, texto e equação editados no slide, por duplo clique e por teclado.');

  // Present the pending changes and return.
  await click('#add-blank');
  await click('#add-equation');
  await page.wait(() => ev("!!document.querySelector('[data-object=\"equacao-2\"] svg')"), 'Segunda equação');
  const inFrame = code => ev(`(page => ${code})(document.querySelector('#presentation iframe').contentDocument)`);
  await ev('document.activeElement.blur()');
  // F5 starts at the first slide, Shift+F5 at the current one. In it: blank screen, number and Enter, F5 again.
  const slide = () => inFrame("page.querySelector('main > section:not([hidden])').id");
  const started = () => page.wait(() => ev("!!document.querySelector('#presentation iframe')?.contentDocument.querySelector('[data-back]')"), 'Apresentação');
  await press('F5');
  await started();
  assert.equal(await slide(), 'slide-1');
  await press('.');
  assert.equal(await inFrame("page.querySelectorAll('.lecture-blank').length"), 1);
  await press('Escape');
  assert.equal(await inFrame("page.querySelectorAll('.lecture-blank').length"), 0);
  assert.equal(await ev("document.querySelector('#presentation').open"), true);
  // The blank screen also covers the lesson in full screen.
  const full = await ev("(() => { const f = document.querySelector('#presentation iframe'), a = f.getBoundingClientRect(), b = f.contentDocument.querySelector('[data-fullscreen]').getBoundingClientRect(); return { x: a.x + b.x + b.width / 2, y: a.y + b.y + b.height / 2 }; })()");
  for (const kind of ['mousePressed', 'mouseReleased']) {
    await page.cdp('Input.dispatchMouseEvent', { type: kind, ...full, button: 'left', clickCount: 1, buttons: kind === 'mousePressed' ? 1 : 0 });
    if (kind === 'mousePressed') await page.sleep(90);
  }
  await page.wait(() => inFrame('!!page.fullscreenElement'), 'Tela cheia');
  await press('.');
  assert.equal(await inFrame("page.elementFromPoint(page.documentElement.clientWidth / 2, page.documentElement.clientHeight / 2).className"), 'lecture-blank');
  await press('.');
  assert.equal(await inFrame("page.querySelectorAll('.lecture-blank').length"), 0);
  await inFrame('page.exitFullscreen()');
  await page.wait(() => inFrame('!page.fullscreenElement'), 'Fim da tela cheia');
  await press('2'); await press('Enter');
  assert.equal(await slide(), 'slide-2');
  await press('F5');
  assert.equal(await slide(), 'slide-1');
  await press('Escape');
  await press('m', 2);
  assert.equal(await ev("document.querySelectorAll('#slide-list li').length"), 3);
  await ev('document.activeElement.blur()');
  await press('z', 2);
  // The button below the column adds; Delete on a slide of the column asks before it removes.
  const slides = () => ev("document.querySelectorAll('#slide-list li').length");
  await click('#add-after');
  assert.equal(await slides(), 3);
  await ev("window.answer = false; window.asked = 0; window.confirm = () => { window.asked++; return window.answer; }; document.querySelector('#slide-list [aria-current]').focus()");
  await press('Delete');
  assert.deepEqual([await slides(), await ev('window.asked')], [3, 1]);
  await ev('window.answer = true');
  await press('Delete');
  assert.deepEqual([await slides(), await ev("!!document.activeElement.closest('#slide-list [data-slide]')")], [2, true]);
  await ev("document.querySelectorAll('#slide-list [data-slide]')[1].click()");
  await press('F5', 8);
  await started();
  assert.equal(await inFrame("page.querySelector('main > section:not([hidden])').id + page.compatMode"), 'slide-2CSS1Compat');
  assert.equal(await inFrame("page.querySelectorAll('main > section:not([hidden]) code[data-drawn] svg').length"), 1);
  await press('ArrowLeft');
  assert.equal(await inFrame("page.querySelector('main > section:not([hidden]) .sheet-title').textContent"), 'Circuito RC');
  assert.equal(await inFrame("page.querySelector('main > section:not([hidden]) svg').getAttribute('aria-label')"), '\\tau = RC');
  await page.shot('us-apresentar');
  await press('Escape');
  assert.equal(await ev("document.querySelector('#presentation').open"), false);
  assert.equal(await ev("document.querySelector('#current-title').textContent + '|' + document.querySelector('#dirty-state').textContent + '|' + document.activeElement.id"), 'Circuito RC|Alterações pendentes|present');
  assert.equal(await ev("document.querySelector('#undo').disabled"), false);

  await click('#save-lesson');
  const file = join(folder, 'aula.html');
  const saved = await page.wait(() => readFile(file, 'utf8'), 'Aula salva');
  assert.match(saved, /<h2 data-layout-height="[^>]*>Circuito RC<\/h2>/);
  await page.cdp('Page.navigate', { url: pathToFileURL(file).href });
  await page.wait(() => ev("!!document.querySelector('.lecture-bar')"), 'Aula no navegador');
  assert.equal(await ev("document.querySelector('main section svg').getAttribute('aria-label')"), '\\tau = RC');
  assert.equal(await ev("document.querySelector('[data-back]')"), null);
  await open();
  const { root } = await page.cdp('DOM.getDocument');
  const { nodeId } = await page.cdp('DOM.querySelector', { nodeId: root.nodeId, selector: '#lesson-file' });
  await page.cdp('DOM.setFileInputFiles', { nodeId, files: [file] });
  await page.wait(() => ev("document.querySelector('#current-title').textContent === 'Circuito RC' && !!document.querySelector('[data-object=\"equacao-1\"] svg')"), 'Aula reaberta');
  console.log('OK: apresentação com alterações pendentes, retorno ao slide e equação no editor, na apresentação e no HTML reaberto.');

  // The presentation of the example: links stay inside, table with the colors of the theme.
  await open(true);
  await ev("(() => { document.querySelector('#theme').click(); const x = document.querySelector('#theme-base'); x.value = 'board'; x.dispatchEvent(new Event('change')); })()");
  await click('#present');
  await page.wait(() => ev("!!document.querySelector('#presentation iframe')?.contentDocument.querySelector('[data-back]')"), 'Exemplo apresentado');
  assert.equal(await inFrame("page.defaultView.getComputedStyle(page.querySelector('td')).color"), 'rgb(242, 245, 236)');
  assert.equal(await inFrame("page.defaultView.getComputedStyle(page.querySelector('#nota-professor')).display"), 'none');
  await inFrame("page.querySelector('[data-back]').click()");
  assert.equal(await ev("document.querySelector('#presentation iframe')"), null);

  // Leaving with changes asks for confirmation: undo the theme first.
  await click('#undo');
  assert.equal(await ev("document.querySelector('#dirty-state').textContent"), 'Sem alterações');

  // Phone: whole slide at the start, every command within reach.
  await page.size(390, 844, true);
  await page.cdp('Emulation.setTouchEmulationEnabled', { enabled: true, maxTouchPoints: 1 });
  await open(true);
  await settle();
  assert.equal(await inside(), true);
  const top = (await rect('#sheet')).y;
  assert.ok(top < 130, `Slide a ${top} px`);
  assert.equal(await ev("document.querySelector('#rail').hidden && document.querySelector('#inspector').hidden"), true);
  for (const id of ['toggle-rail', 'save-lesson', 'undo', 'redo', 'insert-menu', 'more-menu', 'present', 'toggle-inspector']) {
    assert.equal(await visible(`#${id}`), true, id);
    const box = await rect(`#${id}`);
    assert.ok(box.width >= 40 && box.height >= 44, `${id}: ${box.width} x ${box.height}`);
  }
  for (const [menu, ids] of [['insert-menu', ['add-text', 'add-list', 'add-numbered', 'add-symbols', 'add-equation', 'add-reference', 'add-code', 'add-image', 'add-table', 'add-shape', 'add-arrow', 'add-app']], ['more-menu', ['new-lesson', 'open-lesson', 'theme', 'numbering', 'organize', 'read', 'reference']]]) {
    await click(`#${menu}`);
    assert.equal(await ev(`document.querySelector('#${menu}').getAttribute('aria-expanded')`), 'true');
    for (const id of ids) {
      assert.equal(await visible(`#${id}`), true, `${menu}: ${id}`);
      assert.equal(await css(`#${id} .tool-name`, 'position'), 'static');
    }
    await page.shot(`us-${menu}`);
    await press('Escape');
    assert.equal(await ev(`document.querySelector('#${menu}').getAttribute('aria-expanded') + document.activeElement.id`), `false${menu}`);
  }
  // A long press shows the name and does not run the action.
  const save = await rect('#toggle-rail');
  const at = [{ x: save.x + save.width / 2, y: save.y + save.height / 2 }];
  await page.cdp('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: at });
  await page.wait(async () => await css('#toggle-rail .tool-name', 'opacity') === '1', 'Dica por toque longo');
  await page.cdp('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
  await settle();
  assert.equal(await ev("document.querySelector('#rail').hidden"), true);
  await page.cdp('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: at });
  await page.cdp('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
  await page.wait(() => ev("!document.querySelector('#rail').hidden"), 'Toque curto abre as miniaturas');
  await click('[data-object="mapa-nfs"]');
  assert.equal(await ev("document.querySelector('#rail').hidden && !document.querySelector('#inspector').hidden"), true);
  await settle();
  const [sheet, workspace] = [await rect('#sheet'), await rect('#workspace')];
  assert.ok(sheet.right <= workspace.right && sheet.y >= workspace.y && workspace.height > 200);
  await page.cdp('Emulation.setTouchEmulationEnabled', { enabled: false });
  // Back to a wide window: the actions return to the bar, in the same order.
  await page.size(1366, 768);
  await page.wait(() => visible('#new-lesson'), 'Barra larga');
  assert.deepEqual(await ev("[...document.querySelectorAll('#toolbar .tool')].filter(x => x.offsetWidth).map(x => x.id)"), tools);
  assert.deepEqual(page.runtimeErrors.filter(text => !text.includes('favicon.ico')), []);
  console.log('OK: celular com slide inteiro, menus com nome, toque longo e painéis; volta à barra larga.');
} finally {
  await page?.close();
  await rm(folder, { recursive: true, force: true });
}
