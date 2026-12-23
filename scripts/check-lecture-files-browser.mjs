// Files tab of the lesson editor: the shared folder panel, drag to the slide, copies and links, with the mouse and the keyboard of a person.
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { launchPage } from './lib/browser-page.mjs';

const page = await launchPage({ shots: process.env.SHOTS });
const { ev } = page;
const root = new URL('../', import.meta.url);
const model = await readFile(new URL('experiments/fast-sim/examples/rl-pi.evlm', root), 'utf8');
const netlist = 'RC\nV1 in 0 SIN(0 10 60)\nR1 in out 1k\nC1 out 0 1u\n.tran 1m 50m\n.end\n';
const svg = (color, extra = '') => `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 300 200" width="300" height="200">${extra}<rect width="300" height="200" fill="${color}"/></svg>`;
try {
  await page.size(1366, 768);
  // The checks do not answer the windows of the system: the picker gives a real handle of the private file system of the browser.
  await page.cdp('Page.addScriptToEvaluateOnNewDocument', { source: `window.showDirectoryPicker = async () => {
      let dir = await navigator.storage.getDirectory();
      if (window.__other) dir = await dir.getDirectoryHandle('outra');
      return dir.getDirectoryHandle('Aula 1');
    };
    FileSystemHandle.prototype.queryPermission ??= async () => 'granted'; FileSystemHandle.prototype.requestPermission ??= async () => 'granted';` });
  await page.navigate('/experiments/lecture-l2/');
  const start = async () => {
    await page.wait(() => ev("document.querySelectorAll('#slide-list li').length > 0 && !!document.querySelector('#folder-pick')"), 'Editor');
    await ev('window.confirm = () => true');
    await ev(`(() => { const x = document.querySelector('#language'); x.value = 'pt-BR'; x.dispatchEvent(new Event('change', { bubbles: true })); })()`);
  };
  await start();
  const settle = () => ev('new Promise(done => requestAnimationFrame(() => requestAnimationFrame(done)))');
  const center = selector => ev(`(() => { const r = document.querySelector(${JSON.stringify(selector)}).getBoundingClientRect(); return { x: r.x + r.width / 2, y: r.y + r.height / 2 }; })()`);
  const click = async (at, button = 'left') => {
    if (typeof at === 'string') at = await center(at);
    for (const type of ['mousePressed', 'mouseReleased']) await page.cdp('Input.dispatchMouseEvent', { type, ...at, button, clickCount: 1 });
    await settle();
  };
  const press = async (key, modifiers = 0) => {
    const code = { Escape: 27, Enter: 13, ArrowRight: 39, ArrowLeft: 37, ArrowDown: 40, Delete: 46, z: 90 }[key];
    const text = key === 'Enter' ? '\r' : undefined;
    for (const type of [text ? 'keyDown' : 'rawKeyDown', 'keyUp']) await page.cdp('Input.dispatchKeyEvent', { type, key, code: key.length === 1 ? 'KeyZ' : key, windowsVirtualKeyCode: code, modifiers, ...(text && type === 'keyDown' ? { text } : {}) });
    await settle();
  };
  const objects = () => ev("[...document.querySelectorAll('#blocks [data-object]')].filter(x => !x.dataset.placeholder).map(x => x.dataset.object)");
  const undo = () => click('#undo');
  const status = () => ev("document.querySelector('#status').textContent");
  const file = name => `#folder-tree [data-path="${name}"].ce-fitem`;
  /** Drag of the browser itself, from a row to a point of the slide in units of the slide. */
  const spot = (x, y) => ev(`(() => { const r = document.querySelector('#sheet').getBoundingClientRect(), k = r.width / 960; return { x: r.x + ${x} * k, y: r.y + ${y} * k }; })()`);
  const drag = async (from, x, y) => {
    const a = await center(from), b = await spot(x, y);
    await page.cdp('Input.dispatchMouseEvent', { type: 'mousePressed', ...a, button: 'left', clickCount: 1, buttons: 1 });
    for (const part of [.05, .3, .7, 1, 1]) {
      await page.cdp('Input.dispatchMouseEvent', { type: 'mouseMoved', x: a.x + (b.x - a.x) * part, y: a.y + (b.y - a.y) * part, button: 'left', buttons: 1 });
      await page.sleep(60);
    }
    await page.cdp('Input.dispatchMouseEvent', { type: 'mouseReleased', ...b, button: 'left', clickCount: 1 });
    await settle();
  };
  const appears = (count, label) => page.wait(async () => (await objects()).length === count, label);
  /** The lesson as it is saved. */
  const saved = async () => {
    await ev("window.__saved = null; URL.createObjectURL = blob => { window.__saved = blob; return 'blob:x'; }; HTMLAnchorElement.prototype.click = function () {}; true");
    await click('#save-lesson');
    await page.wait(() => ev('!!window.__saved'), 'Aula salva');
    return ev('window.__saved.text()');
  };

  const write = (path, text) => ev(`(async () => {
    let dir = await (await navigator.storage.getDirectory()).getDirectoryHandle('Aula 1', { create: true });
    const names = ${JSON.stringify(path)}.split('/'), leaf = names.pop();
    for (const name of names) dir = await dir.getDirectoryHandle(name, { create: true });
    const stream = await (await dir.getFileHandle(leaf, { create: true })).createWritable();
    await stream.write(${JSON.stringify(text)}); await stream.close(); return true; })()`);
  await write('modelo.evlm', model);
  await write('rc.cir', netlist);
  await write('dados.csv', '\uFEFFTempo;Tensão\n0,1;"1,5"\n0,2;3,25\n');
  await write('grande.csv', Array.from({ length: 40 }, (_, at) => `${at},1`).join('\n'));
  await write('conta.m', 'x = 1:3;\r\ny = x.^2 < 5;\r\n');
  await write('quebrado.evlm', 'evlm 1.0\nmodel x\n');
  await write('leia.pdf', 'x');
  await write('figuras/onda.svg', svg('#1756a0', '<script>alert(1)</script>'));
  // Tabs.
  assert.equal(await ev("document.querySelector('#rail-files').hidden"), true, 'A coluna começa nos slides');
  await ev("document.querySelector('#tab-slides').focus()");
  await press('ArrowRight');
  assert.deepEqual(await ev("[document.activeElement.id, document.querySelector('#rail-files').hidden, document.querySelector('#rail-slides').hidden]"), ['tab-files', false, true], 'As setas trocam de aba');
  assert.deepEqual(await ev("['folder-save', 'folder-saveas', 'folder-save-session', 'folder-refresh', 'folder-other', 'folder-session'].map(id => { const x = document.getElementById(id); return !!x && x.offsetWidth > 0; })"),
    [false, false, false, false, false, false], 'O painel só oferece arquivos');

  // Open the folder with the button of the panel.
  await click('#folder-pick');
  await page.wait(() => ev("!!document.querySelector('#folder-tree [data-path=\"modelo.evlm\"]')"), 'Lista de arquivos');
  assert.deepEqual(await ev("[...document.querySelectorAll('#folder-tree .ce-fitem')].map(x => x.dataset.path)"), ['figuras', 'conta.m', 'dados.csv', 'grande.csv', 'modelo.evlm', 'quebrado.evlm', 'rc.cir'], 'Só entram arquivos que o slide aceita');
  await page.shot('files-tab');

  // An image is previewed before it goes to the slide, from the icons of its row and from its menu; other files have no preview.
  await click('#folder-tree [data-path="figuras"].ce-fdir');
  await page.wait(() => ev(`!!document.querySelector(${JSON.stringify(file('figuras/onda.svg'))})`), 'Subpasta');
  const row = path => `.ce-frow[data-path="${path}"] .eevl-directory-action`;
  const icons = path => ev(`[...document.querySelectorAll(${JSON.stringify(row(path))})].map(x => x.getAttribute('aria-label').split(' ')[0])`);
  assert.deepEqual(await icons('figuras/onda.svg'), ['Visualizar', 'Renomear', 'Duplicar', 'Excluir']);
  assert.deepEqual(await icons('dados.csv'), ['Renomear', 'Duplicar', 'Excluir']);
  // A headless browser has no hover: the icons are clicked in the page, and they show with the pointer only where there is one.
  const at = await center(file('figuras/onda.svg'));
  await page.cdp('Input.dispatchMouseEvent', { type: 'mouseMoved', ...at });
  await settle();
  if (await ev("matchMedia('(hover: hover)').matches")) assert.ok(await ev(`document.querySelector(${JSON.stringify(row('figuras/onda.svg'))}).offsetWidth > 0`), 'Os ícones aparecem com o mouse em cima');
  await page.shot('files-icons');
  await ev(`document.querySelector(${JSON.stringify(row('figuras/onda.svg'))}).click()`);
  const shown = () => page.wait(() => ev("!!document.querySelector('.eevl-image-viewer[open] img[src]')?.naturalWidth"), 'Pré-visualização');
  await shown();
  await page.shot('files-preview');
  await press('Escape');
  await click(file('figuras/onda.svg'));
  await click('.ce-ctx [data-id="file-preview"]');
  await shown();
  await press('Escape');
  assert.deepEqual(await objects(), [], 'Visualizar não muda o slide');
  await click('#folder-tree [data-path="figuras"].ce-fdir');
  await page.wait(() => ev(`!document.querySelector(${JSON.stringify(file('figuras/onda.svg'))})`), 'Subpasta fechada');

  // Drag an image: it is a copy, where it was dropped, in one step.
  await click('#tab-slides'); await click('#add-blank'); await click('#tab-files');
  await click('#folder-tree [data-path="figuras"].ce-fdir');
  await page.wait(() => ev(`!!document.querySelector(${JSON.stringify(file('figuras/onda.svg'))})`), 'Subpasta');
  await drag(file('figuras/onda.svg'), 480, 270);
  await appears(1, 'Imagem arrastada');
  const box = await ev(`(() => { const s = document.querySelector('#sheet').getBoundingClientRect(), k = s.width / 960, r = document.querySelector('#blocks [data-object]').getBoundingClientRect(); return [(r.x + r.width / 2 - s.x) / k, (r.y + r.height / 2 - s.y) / k, r.width / k].map(Math.round); })()`);
  assert.ok(Math.abs(box[0] - 480) < 3 && Math.abs(box[1] - 270) < 3 && Math.abs(box[2] - 320) < 3, `A imagem fica onde foi solta: ${box}`);
  assert.ok(!(await ev("atob(document.querySelector('#blocks [data-object=\"imagem-1\"] img').src.split(',')[1])")).includes('script'), 'O SVG perde o script');
  assert.equal(await ev("!!document.querySelector('[data-file=\"file-update\"]')"), false, 'Uma cópia não tem vínculo');
  await undo();
  assert.deepEqual(await objects(), [], 'Um desfazer retira a imagem');

  // Table and code: also one step each, with the height of their lines.
  await drag(file('dados.csv'), 480, 200);
  await appears(1, 'Tabela');
  assert.deepEqual(await ev("[...document.querySelectorAll('#blocks :is(th, td)')].map(x => x.localName + x.textContent)"), ['thTempo', 'thTensão', 'td0,1', 'td1,5', 'td0,2', 'td3,25'], 'A tabela mantém os campos do arquivo');
  assert.ok(await ev("(() => { const x = document.querySelector('#blocks .object-content'); return x.scrollHeight <= x.clientHeight + 1; })()"), 'A tabela cabe na sua caixa');
  await drag(file('conta.m'), 480, 420);
  await appears(2, 'Código');
  assert.equal(await ev("document.querySelector('#blocks pre').textContent"), 'x = 1:3;\ny = x.^2 < 5;', 'O script entra como texto');
  await undo(); await undo();
  assert.deepEqual(await objects(), [], 'Um desfazer para cada arquivo');
  await drag(file('grande.csv'), 480, 270);
  await page.wait(async () => /30 linhas/.test(await status()), 'Aviso de tabela grande');
  await drag(file('quebrado.evlm'), 480, 270);
  await click('.ce-ctx [data-id="file-copy"]');
  await page.wait(async () => /quebrado\.evlm\. \d+:/.test(await status()), 'Erro do modelo, com a linha');
  assert.deepEqual(await objects(), [], 'Um arquivo com erro não muda o slide');

  // A simulation asks: copy or linked.
  await drag(file('modelo.evlm'), 300, 200);
  assert.deepEqual(await ev("[...document.querySelectorAll('.ce-ctx-item')].map(x => x.textContent)"), ['Inserir cópia', 'Inserir vinculado ao arquivo'], 'A simulação pergunta');
  await page.shot('files-choice');
  await click('.ce-ctx [data-id="file-link"]');
  await appears(1, 'Circuito do FastSim');
  assert.match(await ev("document.querySelector('#object-properties').textContent"), /Arquivo vinculado.*Aula 1\/modelo\.evlm/, 'As propriedades mostram o arquivo');
  const drawing = () => ev("decodeURIComponent(escape(atob(document.querySelector('#blocks [data-object=\"imagem-1\"] img').src.split(',')[1])))");
  assert.ok((await drawing()).includes('data-id="AM1"') && !(await drawing()).includes('data-tex-pending'), 'O desenho do circuito está completo');
  // The keyboard: the same choices on the row.
  await ev(`document.querySelector(${JSON.stringify(file('rc.cir'))}).focus()`);
  await press('Enter');
  await press('Escape');
  assert.equal(await ev('document.activeElement.dataset.path'), 'rc.cir', 'Escape devolve o foco ao arquivo');
  await press('Enter');
  await press('Enter');
  await appears(2, 'Circuito do Spice pelo teclado');
  await page.shot('files-slide');

  // The file changes: the linked object follows, the copy does not, in one step, and an undo is respected.
  const alt = 'Circuito RL com controle';
  await click('#blocks [data-object="imagem-1"]');
  await ev(`(() => { const x = document.querySelector('[data-field="alt"]'); x.value = ${JSON.stringify(alt)}; x.dispatchEvent(new Event('input', { bubbles: true })); x.blur(); })()`);
  const before = await ev("['imagem-1', 'imagem-2'].map(id => document.querySelector(`#blocks [data-object=\"${id}\"] img`).src)");
  const changed = model.replaceAll('AM1', 'MED1');
  assert.notEqual(changed, model);
  await write('modelo.evlm', changed);
  await write('rc.cir', netlist.replaceAll('R1', 'R9'));
  await page.sleep(2100);
  const focus = async () => { await ev("window.dispatchEvent(new Event('focus'))"); await page.sleep(1200); };
  await focus();
  await page.wait(async () => (await drawing()).includes('data-id="MED1"'), 'Atualização do vinculado');
  const after = await ev("['imagem-1', 'imagem-2'].map(id => document.querySelector(`#blocks [data-object=\"${id}\"] img`)).map(x => [x.src, x.alt])");
  assert.equal(after[0][1], alt, 'A descrição escrita continua');
  assert.ok(after[1][0] === before[1], 'A cópia não muda');
  assert.match(await status(), /Atualizado do arquivo vinculado: 1/);
  await undo();
  assert.ok(await ev("document.querySelector('#blocks [data-object=\"imagem-1\"] img').src") === before[0], 'Desfazer devolve o desenho anterior');
  await page.sleep(2100); await focus();
  assert.ok(await ev("document.querySelector('#blocks [data-object=\"imagem-1\"] img').src") === before[0], 'O que foi desfeito não volta sozinho');
  await click('#blocks [data-object="imagem-1"]');
  await click('[data-file="file-update"]');
  await page.wait(async () => (await drawing()).includes('data-id="MED1"'), 'Atualizar agora');

  // The saved lesson carries the drawing and opens again with the link.
  const html = await saved();
  assert.match(html, /data-file="Aula 1\/modelo\.evlm" data-file-from="folder" data-file-hash="[0-9a-f]{64}"/, 'O vínculo está no arquivo da aula');
  assert.equal((html.match(/<img [^>]*src="data:image\/svg\+xml;base64,/g) ?? []).length, 2, 'A aula leva os dois desenhos');
  await write('modelo.evlm', model);
  await ev(`(() => { const data = new DataTransfer(); data.items.add(new File([${JSON.stringify(html)}], 'aula.html', { type: 'text/html' })); const x = document.querySelector('#lesson-file'); x.files = data.files; x.dispatchEvent(new Event('change')); })()`);
  await page.wait(async () => /Atualizado do arquivo vinculado/.test(await status()), 'A aula reaberta busca o arquivo mais novo');
  await click('#tab-slides'); await click('#slide-list li:last-child .slide-choice'); await click('#tab-files');
  assert.ok((await drawing()).includes('data-id="AM1"'), 'A aula reaberta tem o circuito atual');
  await click('#blocks [data-object="imagem-1"]');
  await click('[data-file="file-unlink"]');
  assert.ok(!(await saved()).includes('data-file='), 'Desvincular tira o vínculo e mantém o desenho');

  // Models that FastSim keeps in the browser.
  await ev(`import('/assets/js/project-sessions.js?v=1.1.136').then(({ createSessionStore }) => createSessionStore(indexedDB, 'eevl-fast-sim-files').write('file:planta.evlm', ${JSON.stringify(model)}))`);
  await focus();
  await page.wait(() => ev("!!document.querySelector('[data-session=\"planta.evlm\"]')"), 'Modelo do FastSim no navegador');
  await click('[data-session="planta.evlm"]');
  await click('.ce-ctx [data-id="file-link"]');
  await appears(3, 'Modelo do navegador');
  assert.match(await ev("document.querySelector('#object-properties').textContent"), /FastSim, neste navegador: planta\.evlm/);

  // Files dropped from the computer are one step, whatever the number, and never replace the page.
  await ev(`(() => { const data = new DataTransfer(); for (const [name, color] of [['a.svg', 'red'], ['b.svg', 'green']]) data.items.add(new File([${JSON.stringify(svg('COLOR'))}.replace('COLOR', color)], name, { type: 'image/svg+xml' }));
    const at = document.querySelector('#workspace').getBoundingClientRect(); const target = document.querySelector('#blocks');
    target.dispatchEvent(new DragEvent('drop', { bubbles: true, cancelable: true, dataTransfer: data, clientX: at.x + 300, clientY: at.y + 300 })); })()`);
  await appears(5, 'Arquivos do computador');
  await undo();
  assert.equal((await objects()).length, 3, 'Um desfazer retira os dois');

  // A drop on the empty area of the layout fills it.
  await click('#tab-slides'); await click('#choose-layout');
  await ev("[...document.querySelectorAll('.layout-choice')].find(x => x.textContent.includes('Título e conteúdo')).click()");
  await settle(); await click('#tab-files');
  const place = await ev("(() => { const r = document.querySelector('#blocks [data-placeholder=\"content\"]').getBoundingClientRect(), s = document.querySelector('#sheet').getBoundingClientRect(), k = s.width / 960; return { x: (r.x + r.width / 2 - s.x) / k, y: (r.y + r.height / 3 - s.y) / k }; })()");
  const area = await ev("document.querySelector('#blocks [data-placeholder=\"content\"]').dataset.object");
  await drag(file('dados.csv'), place.x, place.y);
  await page.wait(() => ev("!!document.querySelector('#blocks table')"), 'Tabela na área');
  assert.equal(await ev("document.querySelector('#blocks [data-object]:has(table)').dataset.object"), area, 'A área livre recebe o arquivo');

  // The column of the slides keeps its own commands after the tabs change.
  await click('#tab-slides');
  const slides = () => ev("document.querySelectorAll('#slide-list li').length");
  const count = await slides();
  await click('#add-after');
  assert.equal(await slides(), count + 1, 'O botão + insere um slide');
  await ev("document.querySelector('#slide-list [aria-current]').focus()");
  await press('Delete');
  assert.equal(await slides(), count, 'Delete exclui o slide da coluna');
  await click('#tab-files');
  await ev(`document.querySelector(${JSON.stringify(file('dados.csv'))}).focus()`);
  await press('Delete');
  assert.deepEqual([await slides(), await ev(`!!document.querySelector(${JSON.stringify(file('dados.csv'))})`)], [count, true], 'Delete em um arquivo não exclui slide nem arquivo');

  for (const [language, tab] of [['en', 'Files'], ['es', 'Archivos']]) {
    await ev(`(() => { const x = document.querySelector('#language'); x.value = '${language}'; x.dispatchEvent(new Event('change', { bubbles: true })); })()`);
    assert.equal(await ev("document.querySelector('#tab-files').textContent"), tab);
    assert.ok(!/folder\.|file-/.test(await ev("document.querySelector('#rail-files').innerText + document.querySelector('#folder-pick').title")), 'Textos traduzidos');
  }
  await ev(`(() => { const x = document.querySelector('#language'); x.value = 'pt-BR'; x.dispatchEvent(new Event('change', { bubbles: true })); })()`);
  // A circuit follows a change in a library alone.
  await click('#tab-slides'); await click('#add-blank'); await click('#tab-files');
  await write('divisor.lib', 'R2 out 0 5k\n');
  await write('divisor.cir', 'Divisor\nV1 in 0 10\nR1 in out 1k\n.include divisor.lib\n.end\n');
  await click('#folder-refresh');
  await page.wait(() => ev(`!!document.querySelector(${JSON.stringify(file('divisor.cir'))})`), 'Circuito com biblioteca');
  await click(file('divisor.cir'));
  await click('.ce-ctx [data-id="file-link"]');
  await appears(1, 'Circuito com biblioteca no slide');
  const divider = () => ev("decodeURIComponent(escape(atob(document.querySelector('#blocks img').src.split(',')[1])))");
  assert.ok((await divider()).includes('>5 kΩ<'), 'A biblioteca entra no desenho');
  await write('divisor.lib', 'R2 out 0 7k\n');
  await page.sleep(2100); await focus();
  await page.wait(async () => (await divider()).includes('>7 kΩ<'), 'Só a biblioteca mudou');

  // Another folder of the same name only changes the slide after a confirmation.
  await ev(`(async () => {
    const top = await (await navigator.storage.getDirectory()).getDirectoryHandle('outra', { create: true });
    const dir = await top.getDirectoryHandle('Aula 1', { create: true });
    const stream = await (await dir.getFileHandle('divisor.cir', { create: true })).createWritable();
    await stream.write('Outro\\nV1 in 0 10\\nR1 in 0 9k\\n.end\\n'); await stream.close(); return true; })()`);
  await ev("window.__asked = 0; window.confirm = () => { window.__asked++; return false; }; window.__other = true");
  await click('#folder-pick');
  await page.wait(async () => /não foram alterados/.test(await status()), 'Recusa mantém o slide');
  assert.deepEqual([await ev('window.__asked'), (await divider()).includes('>7 kΩ<')], [1, true]);
  await click('#blocks [data-object]:has(img)');
  await ev('window.confirm = () => true');
  await click('[data-file="file-update"]');
  await page.wait(async () => (await divider()).includes('>9 kΩ<'), 'Confirmada, a outra pasta atualiza');
  await ev('window.__other = false');

  assert.deepEqual(page.runtimeErrors, [], 'Sem erros no console');
  console.log('Lecture, arquivos: painel, arraste, cópia, vínculo, FastSim, Spice, tabela, código e idiomas verificados.');
} finally { await page.close(); }
