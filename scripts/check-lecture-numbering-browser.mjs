// Numbering of slides, sections and equations, cross references and bibliography, with the keyboard and the mouse of a person.
import assert from 'node:assert/strict';
import { mkdir, mkdtemp, readFile, rm } from 'node:fs/promises';
import { join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { launchPage } from './lib/browser-page.mjs';

const artifacts = fileURLToPath(new URL('../artifacts/', import.meta.url));
await mkdir(artifacts, { recursive: true });
const folder = await mkdtemp(join(artifacts, 'lecture-numbering-'));
const CTRL = 2;
let page;
try {
  page = await launchPage({ shots: process.env.SHOTS });
  const { ev } = page;
  await page.cdp('Page.setDownloadBehavior', { behavior: 'allow', downloadPath: folder });
  await page.size(1366, 768);
  await page.navigate('/experiments/lecture-l2/');
  await page.wait(() => ev("document.querySelectorAll('#slide-list li').length === 1"), 'Editor');
  const language = value => ev(`(() => { const x = document.querySelector('#language'); x.value = '${value}'; x.dispatchEvent(new Event('change', { bubbles: true })); })()`);
  await language('pt-BR');
  const click = selector => ev(`document.querySelector(${JSON.stringify(selector)}).click()`);
  const codes = { Escape: 27, Enter: 13, Tab: 9, Backspace: 8, Delete: 46, End: 35, Home: 36, ArrowUp: 38, ArrowDown: 40, ArrowLeft: 37, ArrowRight: 39 };
  const press = async (key, modifiers = 0, times = 1) => {
    const letter = key.length === 1;
    const text = key === 'Enter' ? '\r' : undefined;
    const commands = modifiers === CTRL ? { c: ['copy'], x: ['cut'], v: ['paste'], a: ['selectAll'] }[key] : undefined;
    for (let count = 0; count < times; count++) for (const type of [text ? 'keyDown' : 'rawKeyDown', 'keyUp']) {
      await page.cdp('Input.dispatchKeyEvent', { type, key, code: key === '=' ? 'Equal' : letter ? `Key${key.toUpperCase()}` : key,
        windowsVirtualKeyCode: codes[key] ?? key.toUpperCase().charCodeAt(0), modifiers, ...(text && type === 'keyDown' ? { text } : {}), ...(commands && type !== 'keyUp' ? { commands } : {}) });
    }
  };
  const type = async text => { for (const character of text) await page.cdp('Input.dispatchKeyEvent', { type: 'char', text: character }); };
  const mouse = async (selector, clicks = 1) => {
    const at = await ev(`(() => { const x = document.querySelector(${JSON.stringify(selector)}); x.scrollIntoView({ block: 'nearest' }); const r = x.getBoundingClientRect(); return { x: r.x + r.width / 2, y: r.y + r.height / 2 }; })()`);
    for (let clickCount = 1; clickCount <= clicks; clickCount++) for (const kind of ['mousePressed', 'mouseReleased']) {
      await page.cdp('Input.dispatchMouseEvent', { type: kind, ...at, button: 'left', clickCount, buttons: kind === 'mousePressed' ? 1 : 0 });
      if (kind === 'mousePressed') await page.sleep(90);
    }
    await page.sleep(40);
  };
  const choose = (selector, value) => ev(`(() => { const x = document.querySelector('${selector}'); x.value = '${value}'; x.dispatchEvent(new Event('change', { bubbles: true })); })()`);
  const texts = selector => ev(`[...document.querySelectorAll(${JSON.stringify(selector)})].map(x => x.textContent)`);
  const refs = () => texts('#blocks [data-object] [data-ref]');
  const numbers = () => ev("[...document.querySelectorAll('#blocks [data-object] [data-number]')].map(x => x.dataset.number)");
  const count = selector => ev(`document.querySelectorAll(${JSON.stringify(selector)}).length`);
  const slide = number => mouse(`#slide-list li:nth-child(${number}) .slide-choice`);
  const thumb = (number, code) => ev(`(root => ${code})(document.querySelectorAll('#slide-list .thumb')[${number - 1}].shadowRoot)`);
  const status = () => ev("document.querySelector('#status').textContent");

  // A new lesson takes the language of the interface.
  await click('#new-lesson');

  // An equation inside of the text, numbered by the box below its LaTeX.
  await click('#add-slide');
  await click('#slide-title');
  await type('Lei de Ohm');
  await mouse('[data-offer="text"]');
  await type('A tensão é $$v = R\\,i$$');
  await type('no resistor. ');
  // The first drawing loads the fonts, and moves the lines below it.
  await page.wait(() => count('.rich-edit [data-math] svg'), 'Equação desenhada');
  await mouse('.rich-edit [data-math]', 2);
  assert.equal(await ev("document.querySelector('.math-edit:not(.is-lone) input').checked"), false, 'Desmarcada por padrão');
  await mouse('.math-edit:not(.is-lone) .math-number');
  assert.equal(await ev("document.activeElement.matches('.math-edit textarea')"), true);
  assert.equal(await ev("document.querySelector('.rich-edit [data-math]').dataset.number"), '(1)');
  await page.shot('numeracao-equacao');
  await press('Enter');
  assert.deepEqual(await numbers(), ['(1)']);
  // The reference, at the caret, with the button of the bar and the keyboard in the window.
  await press('End', CTRL);
  await type('Ver');
  await mouse('.rich-bar [data-reference-insert]');
  assert.equal(await ev("document.activeElement.id"), 'reference-search');
  await page.wait(() => count('#reference-list code svg'), 'Equação na lista');
  await page.shot('numeracao-referencia');
  await mouse('#reference-list [data-kind="equation"] button');
  await type(', no ');
  await mouse('.rich-bar [data-reference-insert]');
  await type('ohm');
  await press('Enter');
  await type('.');
  assert.match(await ev("document.querySelector('.rich-edit').textContent"), /Ver \(1\), no slide\u00a02\.$/);
  await press('Escape');
  assert.deepEqual(await refs(), ['(1)', '2']);
  await click('#undo');
  assert.deepEqual([await refs(), await count('#blocks [data-object] [data-math]')], [[], 0], 'O texto aberto é um passo');
  await click('#redo');
  console.log('OK: equação numerada pelo editor de LaTeX e referências inseridas no cursor.');

  // An equation alone, before the first one: everything is counted again, on the slide and in the miniatures.
  await slide(1);
  await click('#add-slide');
  await click('#slide-title');
  await type('Potência');
  await click('#add-equation');
  await mouse('#blocks [data-object] [data-math]', 2);
  assert.equal(await ev("document.activeElement.matches('.inline-edit')"), true);
  await press('a', CTRL);
  await type('p = v\\,i');
  await mouse('.is-lone .math-number');
  await page.shot('numeracao-equacao-solta');
  await type(' + 0');
  await press('Escape');
  assert.deepEqual(await numbers(), ['(1)']);
  assert.equal(await ev("document.querySelector('[data-field=\"text-1\"]').value"), '$$p = v\\,i + 0$$ {#eq-2}');
  assert.deepEqual(await thumb(3, "[...root.querySelectorAll('[data-ref]')].map(x => x.textContent)"), ['(2)', '3']);
  await page.wait(() => ev("document.querySelector('#blocks [data-object] [data-math] svg')"), 'Desenho');
  const place = await ev(`(() => { const x = document.querySelector('#blocks [data-object] [data-number]'), a = x.getBoundingClientRect(), b = x.querySelector('svg').getBoundingClientRect();
    return { center: Math.abs(a.x + a.width / 2 - b.x - b.width / 2), free: a.right - b.right }; })()`);
  assert.ok(place.center < 1.5 && place.free > 100, JSON.stringify(place));
  await slide(3);
  assert.deepEqual([await refs(), await numbers()], [['(2)', '3'], ['(2)']]);
  console.log('OK: equação solta numerada, centralizada, e as outras renumeradas.');

  // The window: number of the slides, sections and equations by section. Each change is one step.
  await mouse('#numbering');
  await mouse('#number-slides');
  await choose('#number-format', 'n/total');
  await mouse('#number-cover');
  await mouse('#add-section');
  assert.equal(await ev("getSelection().toString() || document.activeElement.value"), 'Nova seção');
  await type('Circuitos');
  await mouse('#add-section');
  await type('Energia');
  await press('Tab');
  // The second one took the next free slide, after the last: the cover. It goes to the slide of the power.
  await choose('#section-list li:nth-child(1) select', 'slide-3');
  assert.deepEqual(await ev("[...document.querySelectorAll('#section-list input')].map(x => x.value)"), ['Energia', 'Circuitos']);
  await choose('#number-equations', 'section');
  await page.shot('numeracao-janela');
  await mouse('#numbering-close');
  assert.deepEqual(await texts('#slide-list .section-name'), ['1 · Energia', '2 · Circuitos']);
  assert.deepEqual([await refs(), await numbers()], [['(2.1)', '3'], ['(2.1)']]);
  assert.equal(await ev("document.querySelector('#sheet').dataset.slideNumber"), '3/3');
  assert.deepEqual(await Promise.all([1, 2, 3].map(at => thumb(at, "root.querySelector('.sheet').dataset.slideNumber ?? null"))), [null, '2/3', '3/3']);
  await press('z', CTRL);
  assert.deepEqual(await numbers(), ['(2)']);
  await press('y', CTRL);
  // A reference to a section, with the text closed.
  await mouse('[data-object="conteudo-1"]');
  await mouse('#add-reference');
  await mouse('#reference-list [data-kind="section"] button');
  assert.deepEqual(await refs(), ['(2.1)', '3', '1']);
  assert.match(await ev("document.querySelector('[data-object=\"conteudo-1\"]').textContent"), /seção\u00a01$/);
  await page.shot('numeracao-slide');
  // Moved slides: the numbers follow, the ids do not change.
  await ev("document.querySelector('#slide-list li:nth-child(3) .slide-choice').focus()");
  await press('ArrowUp', CTRL);
  assert.deepEqual([await refs(), await texts('#slide-list .section-name')], [['(1.1)', '2', '2'], ['1 · Circuitos', '2 · Energia']]);
  await click('#undo');
  console.log('OK: número do slide, seções, contagem por seção e referências que acompanham as mudanças.');

  // Without the target: ??, a notice, and the way back.
  await slide(2);
  await ev('window.confirm = () => true');
  await click('#delete-slide');
  assert.match(await status(), /sem alvo/, 'A exclusão avisa');
  await page.sleep(50);
  assert.deepEqual(await texts('#slide-list .section-name'), ['1 · Circuitos'], 'A seção tinha só o slide excluído');
  assert.equal(await ev("document.querySelector('#broken-references').textContent"), '1 referência sem alvo');
  await slide(1);
  await mouse('#broken-references');
  assert.deepEqual(await refs(), ['(1.1)', '2', '??']);
  assert.equal(await ev("getComputedStyle(document.querySelector('#blocks [data-missing]')).backgroundColor"), 'rgb(255, 210, 63)');
  await page.shot('numeracao-sem-alvo');
  await click('#undo');
  assert.equal(await ev("document.querySelector('#broken-references').hidden"), true);
  // Unchecked, the equation has no number. Checked again, the reference comes back.
  await slide(3);
  await mouse('#blocks [data-math]', 2);
  await mouse('.math-edit:not(.is-lone) .math-number');
  assert.equal(await ev("document.querySelector('.rich-edit [data-ref]').textContent"), '??');
  await mouse('.math-edit:not(.is-lone) .math-number');
  assert.equal(await ev("document.querySelector('.rich-edit [data-ref]').textContent"), '(2.1)');
  await press('Enter');
  // Everything cut and pasted twice: the first one is the same equation, the second another one.
  await press('a', CTRL);
  await press('x', CTRL);
  await press('v', CTRL);
  await press('v', CTRL);
  await press('Escape');
  assert.deepEqual([await numbers(), await refs()], [['(2.1)', '(2.2)'], ['(2.1)', '3', '1', '(2.2)', '3', '1']]);
  await click('#undo');
  // The copy of a slide has equations of its own, and its references point to them.
  await ev("document.querySelector('#slide-list li:nth-child(3) .slide-choice').focus()");
  await ev("document.querySelector('#slide-list li:nth-child(3) .slide-choice').dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true, clientX: 60, clientY: 300 }))");
  await ev("[...document.querySelectorAll('.s-ctx-item')].find(x => x.textContent.includes('Duplicar')).click()");
  await page.wait(() => ev("document.querySelectorAll('#slide-list li').length === 4"), 'Cópia');
  assert.deepEqual([await numbers(), await refs()], [['(2.2)'], ['(2.2)', '4', '1']]);
  // So has the copy of an object.
  await slide(2);
  await mouse('#blocks [data-object]');
  await press('d', CTRL);
  assert.deepEqual(await numbers(), ['(1.1)', '(1.2)']);
  await press('z', CTRL);
  console.log('OK: ?? com aviso e volta; copiar, colar e duplicar com identificadores próprios.');

  // Sources: the form, with its mistakes explained, and BibTeX.
  await mouse('#numbering');
  await mouse('#tab-sources');
  const fields = { authors: 'Autor Fictício; Outra Autora', title: 'Livro de exemplo', venue: 'Editora de teste', year: '2020', link: 'javascript:alert(1)' };
  for (const [name, value] of Object.entries(fields)) { await mouse(`#source-${name}`); await type(value); }
  await press('Enter');
  assert.match(await ev("document.querySelector('#source-note').textContent"), /http:\/\/ ou https:\/\//);
  await mouse('#source-link', 3);
  await type('10.1000/exemplo');
  await press('Enter');
  await mouse('#panel-sources summary');
  await mouse('#bibtex-text');
  const entries = Array.from({ length: 24 }, (_, at) => `@article{k${at}, author = {Sobrenome${at}, Nome and Silva, Jo{\\~a}o}, title = {Artigo fict{\\'\\i}cio de teste n{\\'u}mero ${at} com um t{\\'\\i}tulo comprido o bastante para ocupar mais de uma linha na lista}, journal = {Revista de Teste}, volume = ${at + 1}, pages = {1--9}, year = 2021, url = {https://example.org/artigos/um-caminho-bem-comprido-para-quebrar-linha/${at}}}`);
  await page.cdp('Input.insertText', { text: `${entries.join('\n')}\n@book{ruim, author = {Alguém}}` });
  await mouse('#bibtex-import');
  assert.match(await ev("document.querySelector('#source-note').textContent"), /adicionadas: 24\. Incompletas ou sem título: ruim\./);
  assert.equal(await count('#source-list li'), 25);
  await page.shot('numeracao-fontes');
  await mouse('#numbering-close');
  // One citation makes the slide of the references.
  await slide(1);
  await click('#add-blank');
  await click('#add-text');
  await ev("document.querySelector('#blocks [data-object]').focus()");
  await press('Enter');
  await press('a', CTRL);
  await type('Conforme');
  await mouse('.rich-bar [data-reference-insert]');
  await type('numero 7');
  await press('Enter');
  await type(' e');
  await mouse('.rich-bar [data-reference-insert]');
  await type('livro de');
  await press('Enter');
  await press('Escape');
  assert.deepEqual(await refs(), ['[1]', '[2]']);
  assert.equal(await count('#slide-list li'), 6);
  await slide(6);
  assert.equal(await ev("document.querySelector('#current-title').textContent"), 'Referências');
  assert.match((await texts('#blocks [data-generated] > p'))[1], /^\[2\] Autor Fictício e Outra Autora, “Livro de exemplo”, Editora de teste, 2020\. doi: 10\.1000\/exemplo$/);
  await page.shot('numeracao-referencias');
  await press('z', CTRL);
  assert.equal(await count('#slide-list li'), 5, 'A citação e o slide são um passo');
  await press('y', CTRL);
  // A click selects a reference and another one changes its target. Escape gives the text back as it was.
  await slide(4);
  await mouse('#blocks [data-object]', 2);
  const picking = () => ev("document.querySelector('#reference-dialog').open");
  const before = await ev("document.querySelector('.rich-edit').textContent");
  await mouse('.rich-edit [data-ref="slide-2"]');
  await page.sleep(500);
  assert.deepEqual([await picking(), await count('.rich-edit [data-ref="slide-2"][data-chosen]')], [false, 1], 'O primeiro clique escolhe');
  await mouse('.rich-edit [data-ref="slide-2"]');
  assert.equal(await ev("document.querySelector('#reference-list [aria-current]').dataset.target"), 'slide-2');
  await press('Escape');
  await page.sleep(100);
  assert.deepEqual([await ev("document.activeElement.className"), await count('.rich-edit [data-ref="slide-2"][data-chosen]')], ['rich-edit', 1]);
  // It is still chosen: a double click opens the window, and its second half does not choose what is under the pointer.
  const spot = await ev("(() => { const r = document.querySelector('.rich-edit [data-ref=\"slide-2\"]').getBoundingClientRect(); return { x: r.x + r.width / 2, y: r.y + r.height / 2 }; })()");
  for (const clickCount of [1, 2]) for (const kind of ['mousePressed', 'mouseReleased']) {
    await page.cdp('Input.dispatchMouseEvent', { type: kind, ...spot, button: 'left', clickCount, buttons: kind === 'mousePressed' ? 1 : 0 });
    if (kind === 'mousePressed') await page.sleep(60);
  }
  assert.deepEqual([await picking(), await ev("document.querySelector('.rich-edit').textContent")], [true, before]);
  await mouse('#reference-search');
  await type('potencia 3');
  await press('Enter');
  assert.equal(await ev("document.activeElement.className"), 'rich-edit');
  assert.match(await ev("document.querySelector('.rich-edit').textContent"), /no slide\u00a03\. seção\u00a01/);
  await press('Escape');
  await click('#undo');
  // The order of the first citation, when the citations change places.
  await slide(2);
  await mouse('#blocks [data-object]', 2);
  await press('Home', CTRL);
  await mouse('.rich-bar [data-reference-insert]');
  await type('numero 9 ');
  await press('Enter');
  await press('Escape');
  assert.deepEqual(await refs(), ['[1]', '[2]', '[3]']);
  // All of them: more than one slide, without a text beyond its box.
  await mouse('#blocks [data-object]', 2);
  await press('End', CTRL);
  for (let at = 0; at < 24; at++) {
    await mouse('.rich-bar [data-reference-insert]');
    await mouse(`#reference-list [data-kind="source"] button:nth-of-type(${at + 1})`);
  }
  await press('Escape');
  const pages = await count('#slide-list li') - 5;
  assert.ok(pages > 1, String(pages));
  const shown = [];
  for (let at = 0; at < pages; at++) {
    await slide(6 + at);
    shown.push(...await texts('#blocks [data-generated] > p'));
    const room = await ev("(() => { const x = document.querySelector('#blocks [data-object]:has([data-generated]) > .object-content'); return x.clientHeight - x.scrollHeight; })()");
    assert.ok(room >= 0, `Página ${at + 1}: ${room}`);
  }
  assert.deepEqual(shown.map(text => /^\[\d+\]/.exec(text)[0]), Array.from({ length: shown.length }, (_, at) => `[${at + 1}]`));
  assert.ok(shown.length >= 24);
  // The list is not a text to be edited: it opens the window. Removed, it stays away until it is asked for.
  await mouse('#blocks [data-generated]', 2);
  assert.equal(await ev("document.querySelector('#numbering-dialog').open && !document.querySelector('#panel-sources').hidden"), true);
  await mouse('#show-references');
  assert.equal(await count('#slide-list li'), 5);
  await mouse('#show-references');
  assert.equal(await count('#slide-list li'), 5 + pages);
  await mouse('#numbering-close');
  console.log(`OK: fontes pelo formulário e por BibTeX, citações em ordem e ${pages} slides de referências sem texto fora da área.`);

  // Presentation: the references go to their target.
  await slide(4);
  await press('F5', 8);
  const inside = code => ev(`(d => ${code})(document.querySelector('#presentation iframe').contentDocument)`);
  const position = () => inside("d.querySelector('.lecture-position').textContent");
  await page.wait(() => ev("!!document.querySelector('#presentation iframe')?.contentDocument.querySelector('.lecture-bar')"), 'Apresentação');
  const total = 5 + pages;
  assert.equal(await position(), `4 / ${total}`);
  await page.sleep(200);
  await page.shot('numeracao-apresentacao');
  assert.equal(await inside("d.querySelector('section:not([hidden]) .sheet').dataset.slideNumber"), `4/${total}`);
  assert.deepEqual(await inside("[...d.querySelectorAll('optgroup')].map(x => x.label)"), ['1 · Energia', '2 · Circuitos']);
  await inside("d.querySelector('section:not([hidden]) a[data-ref=\"secao-2\"]').click()");
  assert.equal(await position(), `3 / ${total}`);
  await press('Escape');

  await click('#save-lesson');
  const file = join(folder, 'aula.html');
  const saved = await page.wait(() => readFile(file, 'utf8'), 'Aula salva');
  const ids = [...saved.matchAll(/\sid="([^"]+)"/g)].map(([, id]) => id);
  assert.equal(new Set(ids).size, ids.length, 'Identificadores repetidos');
  assert.doesNotMatch(saved.slice(saved.indexOf('<main')).split('</main>')[0], /\sstyle=|javascript:/);
  assert.match(saved, /<a data-ref="eq-1" href="#eq-1">\(2\.1\)<\/a>/);
  assert.match(saved, /<a data-ref="fonte-1" href="https:\/\/doi\.org\/10\.1000\/exemplo">\[\d+\]<\/a>/);
  await page.cdp('Page.navigate', { url: 'about:blank' }).catch(() => {});
  await page.cdp('Page.handleJavaScriptDialog', { accept: true }).catch(() => {});
  await page.cdp('Page.navigate', { url: `${pathToFileURL(file).href}#slide-2` });
  await page.wait(() => ev("document.querySelector('.lecture-position')?.textContent"), 'Aula no navegador');
  await mouse('section:not([hidden]) a[data-ref="eq-1"]');
  assert.equal(await ev("document.activeElement.id"), 'eq-1');
  await page.shot('numeracao-arquivo');
  // Paper: a page for each slide, with its number and the numbers of the equations.
  const { data } = await page.cdp('Page.printToPDF', { preferCSSPageSize: true, printBackground: true });
  const pdf = Buffer.from(data, 'base64').toString('latin1');
  assert.equal(pdf.match(/\/Type\s*\/Page\b/g).length, total);
  if (process.env.SHOTS) await (await import('node:fs/promises')).writeFile(join(process.env.SHOTS, 'numeracao.pdf'), Buffer.from(data, 'base64'));

  // Back in the editor, nothing changes. The languages of the window.
  await page.navigate('/experiments/lecture-l2/');
  await page.wait(() => ev("document.querySelectorAll('#slide-list li').length === 1"), 'Editor');
  const { root } = await page.cdp('DOM.getDocument');
  const { nodeId } = await page.cdp('DOM.querySelector', { nodeId: root.nodeId, selector: '#lesson-file' });
  await page.cdp('DOM.setFileInputFiles', { nodeId, files: [file] });
  await page.wait(() => ev(`document.querySelectorAll('#slide-list li').length === ${total}`), 'Aula reaberta');
  await rm(file);
  await click('#save-lesson');
  assert.equal(await page.wait(() => readFile(file, 'utf8'), 'Aula salva de novo'), saved);
  // Written by hand: the numbers of the file are not trusted, the list of references is made, and a wide equation keeps its number.
  const open = async (body, attributes = '') => {
    await ev(`(() => { const data = new DataTransfer(); data.items.add(new File([${JSON.stringify(`<!doctype html><html lang="pt-BR"><head><meta charset="utf-8"><title>x</title></head><body><main data-eevl-lecture-version="1" lang="pt-BR"${attributes}><h1>Manual</h1>${body}</main></body></html>`)}], 'manual.html', { type: 'text/html' }));
      const x = document.querySelector('#lesson-file'); x.files = data.files; x.dispatchEvent(new Event('change', { bubbles: true })); })()`);
    await page.sleep(200);
  };
  const wide = Array.from({ length: 24 }, (_, at) => `\\frac{a_{${at}}}{b}`).join('+');
  await open(`<section id="a"><h2>A</h2><div data-role="text" id="t"><p>Ver <a data-ref="e" href="javascript:alert(1)">(99)</a> e <a data-ref="f"></a> <code id="e" data-number="(99)" data-math="display">${wide}</code></p></div></section>
    <p data-role="source" hidden id="f" data-title="Fonte manual"></p>`, ' data-number-slides="n"');
  assert.equal(await count('#slide-list li'), 2);
  assert.deepEqual([await refs(), await numbers()], [['(1)', '[1]'], ['(1)']]);
  await page.wait(() => ev("document.querySelector('#blocks [data-number] svg')"), 'Equação larga');
  const gap = await ev("(() => { const x = document.querySelector('#blocks [data-number]'); return x.getBoundingClientRect().right - x.querySelector('svg').getBoundingClientRect().right; })()");
  assert.ok(gap > 18, `Número sobre a equação: ${gap}`);
  await page.shot('numeracao-larga');
  const kept = await ev("document.querySelector('#lesson-title').value");
  for (const [body, attributes] of [
    ['<section id="a"><h2>A</h2><div data-role="text" id="t"><p><code id="a" data-math="display">x</code></p></div></section>', ''],
    ['<section id="a"><h2>A</h2><div data-role="text" id="t"><p><a data-ref="e" onclick="x()">1</a></p></div></section>', ''],
    ['<section id="a" data-section="s"><h2>A</h2></section>', ''],
    ['<section id="a"><h2>A</h2></section><p data-role="source" id="f" data-title="x" data-link="javascript:alert(1)"></p>', ''],
    ['<section id="a"><h2>A</h2></section>', ' data-number-slides="roman"'],
  ]) {
    await open(body.replace('<h2>A', '<h2>Recusado'), attributes);
    assert.equal(await ev("document.querySelector('#status').dataset.error"), 'true', body);
    assert.equal(await ev("document.querySelector('#slide-title').value"), 'A');
  }
  assert.equal(kept, 'Manual');
  for (const code of ['en', 'es']) {
    await language(code);
    await click('#numbering');
    assert.equal(await ev("[...document.querySelectorAll('#numbering-dialog [data-label]')].every(x => x.textContent)"), true);
    await click('#numbering-close');
  }
  await language('pt-BR');
  await page.size(390, 844, true);
  await page.sleep(100);
  await click('#numbering');
  assert.ok(await ev("(() => { const x = document.querySelector('#numbering-dialog'); return x.scrollWidth <= x.clientWidth + 1; })()"));
  await page.shot('numeracao-celular');
  await click('#numbering-close');
  for (const width of [902, 1024]) {
    await page.size(width, 768);
    await page.sleep(100);
    assert.ok(await ev("document.documentElement.scrollWidth <= innerWidth"), `Barra em ${width}`);
  }
  await page.shot('numeracao-tablet');
  assert.deepEqual(page.runtimeErrors.filter(text => !text.includes('favicon.ico')), []);
  console.log('OK: apresentação, arquivo, impressão, reabertura, idiomas e telas menores.');
} finally {
  await page?.close();
  await rm(folder, { recursive: true, force: true });
}
