// Reading mode of EEVL Lecture in a real Chrome: writing the text in the editor, and the saved lesson as slides and as continuous text.
// Uso: CHROME=/caminho/do/chrome node scripts/check-lecture-reading-browser.mjs   (SHOTS=pasta guarda as telas)
import assert from 'node:assert/strict';
import { mkdir, mkdtemp, readFile, readdir, rm, writeFile } from 'node:fs/promises';
import http from 'node:http';
import { basename, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { validateLecture } from '../assets/js/lecture/document.js';
import { buildLecturePage } from '../assets/js/lecture/page.js';
import { launchPage } from './lib/browser-page.mjs';

const artifacts = fileURLToPath(new URL('../artifacts/', import.meta.url));
await mkdir(artifacts, { recursive: true });
const folder = await mkdtemp(join(artifacts, 'lecture-reading-'));

const node = (tag, children = [], attrs = {}) => ({ tag, attrs, children });
const paragraph = (...children) => node('p', children);
const box = (...blocks) => node('div', blocks, { 'data-role': 'text' });
const text = (...children) => box(paragraph(...children));
const shape = (kind, label = '', attrs = {}) => node('div', label ? [label] : [], { 'data-shape': kind, ...attrs });
const equation = id => node('code', ['v = R\\,i'], { 'data-math': 'display', id, 'data-number': '' });
const reference = id => node('a', [], { 'data-ref': id });
const at = (x, y, width, height, layer = 0, more = {}) => ({ x, y, width, height, layer, ...more });
const svg = `data:image/svg+xml;base64,${btoa('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 600 300" width="600" height="300"><rect width="600" height="300" fill="#103050"/></svg>')}`;
const TITLE = at(0, -18, 874, 92);
const slide = (id, title, objects, more = {}) => ({ id, title, objects, layout: 'title-content', ...(title ? { titleLayout: TITLE } : {}), ...more });
const lesson = {
  version: 1, lang: 'pt-BR', title: 'Circuitos', numbering: { slides: 'n/total' }, images: [{ id: 'fundo-1', src: svg }],
  slides: [
    slide('capa', 'Resposta de circuitos', [{ id: 'subtitulo-1', area: 'subtitle', layout: at(87, 220, 700, 84), content: text('Circuitos I') }], { layout: 'cover', titleLayout: at(37, 58, 800, 150) }),
    slide('carga', 'Carga', [
      { id: 'topicos', layout: at(0, 86, 430, 376), show: 'slides', content: text('Tópico curto') },
      { id: 'embaixo', layout: at(0, 300, 430, 60), content: text('Embaixo ', equation('eq-2')) },
      { id: 'curva', layout: at(460, 110, 400, 200), content: node('img', [], { src: svg, alt: 'Curva' }) },
      { id: 'leitura-1', show: 'reading', content: box(paragraph('Explicação longa, ver ', reference('eq-2'), '.'), paragraph(equation('eq-3'))) },
    ], { section: { id: 'secao-1', title: 'Degrau' } }),
    slide('blocos', 'Blocos', [
      { id: 'ao-lado', layout: at(560, 90, 314, 340), content: text('Texto ao lado do diagrama, que não faz parte dele e ver ', reference('eq-3')) },
      { id: 'fonte', layout: at(10, 150, 150, 80, 1), group: 'grupo-1', content: shape('box', 'Fonte') },
      { id: 'filtro', layout: at(330, 150, 150, 80, 1), content: shape('box', 'Filtro') },
      { id: 'seta', layout: at(170, 182, 150, 16, 1), content: shape('arrow') },
      { id: 'longe', layout: at(10, 380, 100, 40, 1), group: 'grupo-1', content: text('No grupo') },
      { id: 'enfase', layout: at(20, 300, 200, 60, 1), show: 'slides', content: shape('ellipse', 'Atenção') },
    ], { layout: 'title-only' }),
    slide('blocos-2', 'Blocos', [{ id: 'grande', layout: at(0, 86, 874, 200), content: { ...text('Continua no slide seguinte'), attrs: { 'data-role': 'text', 'data-size': '40' } } }]),
    slide('foto', 'Sobre a foto', [{ id: 'claro', layout: at(0, 86, 874, 100), content: text('Só dá para ler sobre a imagem') }], { theme: { text: '#ffffff', heading: '#ffffff', image: 'fundo-1' } }),
    { id: 'antigo', title: 'Sem layout', objects: [{ id: 'fluxo', content: text('Texto no fluxo') }, { id: 'seta-2', layout: at(100, 10, 200, 60, 2), content: shape('arrow') }] },
    slide('app', 'Aplicativo', [{ id: 'aplicativo-1', layout: at(0, 86, 874, 376), content: node('div', [node('a', ['Codificação de entropia'],
      { href: 'https://lucasbellinaso.github.io/electrical-engineering-virtual-lab/simulators/digital-communications/entropy-coding/index.html' })], { 'data-app': 'entropy-coding', 'data-app-view': 'compact' }) }]),
  ],
};
validateLecture(lesson);

// Linked pictures that arrive late: until then the page does not know their size.
const linked = { version: 1, lang: 'pt-BR', title: 'Fotos', slides: [
  { id: 'fluxo', title: 'No fluxo', objects: [{ id: 'foto-1', content: node('img', [], { src: 'foto.svg', alt: '' }) }, { id: 'abaixo', content: text('Abaixo da foto') }, { id: 'seta-1', layout: at(300, 40, 200, 16, 1), content: shape('arrow') }] },
  slide('legenda', 'Com legenda', [{ id: 'foto-2', layout: at(0, 90, 500, 330), content: node('figure', [node('img', [], { src: 'foto.svg', alt: '' }), node('figcaption', ['Legenda'])]) }, { id: 'seta-2', layout: at(200, 200, 300, 16, 1), content: shape('arrow') }]),
  // When the picture arrives, the arrow touches it, and the drawing takes the application of the same group.
  slide('vizinho', 'Aplicativo ao lado', [
    { id: 'foto-3', layout: at(0, 90, 420, 330), group: 'grupo-1', content: node('figure', [node('img', [], { src: 'foto.svg', alt: '' }), node('figcaption', ['Legenda'])]) },
    { id: 'aplicativo-2', layout: at(500, 90, 360, 330), group: 'grupo-1', content: node('div', [node('a', ['Codificação de entropia'],
      { href: 'https://lucasbellinaso.github.io/electrical-engineering-virtual-lab/simulators/digital-communications/entropy-coding/index.html' })], { 'data-app': 'entropy-coding' }) },
    { id: 'seta-3', layout: at(150, 180, 100, 16, 1), content: shape('arrow') },
  ]),
  slide('dois', 'Dois aplicativos', [
    { id: 'foto-4', layout: at(0, 90, 420, 330), group: 'grupo-1', content: node('figure', [node('img', [], { src: 'foto.svg', alt: '' }), node('figcaption', ['Legenda'])]) },
    ...['aplicativo-3', 'aplicativo-4'].map((id, index) => ({ id, layout: at(500, 90 + 180 * index, 360, 160), group: 'grupo-1', content: node('div', [node('a', ['Codificação de entropia'],
      { href: 'https://lucasbellinaso.github.io/electrical-engineering-virtual-lab/simulators/digital-communications/entropy-coding/index.html' })], { 'data-app': 'entropy-coding' }) })),
    { id: 'seta-4', layout: at(150, 180, 100, 16, 1), content: shape('arrow') },
  ]),
  slide('fim', 'Fim', [{ id: 'ultimo', layout: at(0, 90, 500, 60), content: text('Último') }]),
] };
validateLecture(linked);
let release = null;
const server = http.createServer(async (request, response) => {
  if (request.url.startsWith('/aula.html')) { response.writeHead(200, { 'content-type': 'text/html' }).end(buildLecturePage(linked, { site: `http://127.0.0.1:${page.port}/` })); return; }
  if (request.url !== '/foto.svg') { response.writeHead(404).end(); return; }
  if (release) await release.wait;
  response.writeHead(200, { 'content-type': 'image/svg+xml', 'cache-control': 'no-store' }).end('<svg xmlns="http://www.w3.org/2000/svg" width="400" height="260"><rect width="400" height="260" fill="#103050"/></svg>');
});
await new Promise(done => server.listen(0, '127.0.0.1', done));
const hold = () => { release = {}; release.wait = new Promise(done => { release.go = done; }); };

let page;
try {
  page = await launchPage({ shots: process.env.SHOTS });
  const { ev } = page;
  const settle = () => ev('new Promise(done => requestAnimationFrame(() => requestAnimationFrame(done)))');
  const click = selector => ev(`document.querySelector(${JSON.stringify(selector)}).click()`);
  const press = async (key, more = {}) => {
    for (const type of ['keyDown', 'keyUp']) await page.cdp('Input.dispatchKeyEvent', { type, key, code: key, ...more });
    await settle();
  };
  await page.size(1366, 768);
  await page.cdp('Page.setDownloadBehavior', { behavior: 'allow', downloadPath: folder });

  // Editor: the text is written beside the notes, and a topic is left only on the slide.
  await page.navigate('/experiments/lecture-l2/');
  await page.wait(() => ev("document.querySelectorAll('#slide-list li').length === 1"), 'Editor');
  await ev("(() => { const x = document.querySelector('#language'); x.value = 'pt-BR'; x.dispatchEvent(new Event('change', { bubbles: true })); document.querySelector('#new-lesson').click(); document.querySelector('#add-slide').click(); })()");
  const type = (selector, value) => ev(`(() => { const x = document.querySelector(${JSON.stringify(selector)}); x.focus(); x.value = ${JSON.stringify(value)}; x.dispatchEvent(new Event('input', { bubbles: true })); })()`);
  await type('#slide-title', 'Lei de Ohm');
  assert.deepEqual(await ev("['tab-notes', 'tab-reading'].map(id => document.getElementById(id).getAttribute('aria-selected'))"), ['true', 'false']);
  await type('#notes-field', 'Falar devagar');
  await ev("document.querySelector('#tab-notes').focus()");
  await press('ArrowRight');
  assert.deepEqual(await ev("[document.activeElement.id, document.querySelector('#notes-field').value, document.querySelector('#notes-field').getAttribute('aria-label'), document.querySelector('#tab-notes').hasAttribute('data-written')]"),
    ['tab-reading', '', 'Texto de leitura', true]);
  await type('#notes-field', 'A corrente é proporcional à tensão:\n$$v = R\\,i$$ {#eq-1}\n- um **item**');
  await type('#slide-title', 'Lei de Ohm.');
  assert.equal(await ev("document.querySelector('#blocks').textContent.includes('proporcional')"), false, 'O texto de leitura não fica no slide');
  await click('#add-text');
  await page.wait(() => ev("!!document.querySelector('.rich-edit')"), 'Texto do slide');
  await page.cdp('Input.insertText', { text: 'Tópico da fala' });
  await press('Escape');
  await settle();
  await page.shot('leitura-editor');
  assert.equal(await ev("document.querySelector('[data-field=show]').checked"), true);
  await click('[data-field=show]');
  assert.deepEqual(await ev("[document.querySelector('[data-field=show]').checked, document.activeElement.dataset.field]"), [false, 'show']);
  await click('#undo');
  await ev("document.querySelector('.stage-object').click()");
  assert.equal(await ev("document.querySelector('[data-field=show]').checked"), true, 'Desfazer');
  // The same choice in the menu of the object.
  await ev("document.querySelector('.stage-object').focus()");
  await press('F10', { modifiers: 8, windowsVirtualKeyCode: 121 });
  await page.wait(() => ev("!!document.querySelector('[role=menu]')"), 'Menu');
  assert.equal(await ev("(() => { const item = [...document.querySelectorAll('[role^=menuitem]')].find(x => x.textContent.includes('Mostrar na leitura')); const on = item.getAttribute('aria-checked'); item.click(); return on; })()"), 'true');
  assert.equal(await ev("document.querySelector('[data-field=show]').checked"), false);
  // The same choice for several objects at once: a mixture is shown as such, and the first change brings all of them back.
  await click('#add-arrow');
  await ev("document.querySelector('#workspace').focus()");
  await press('a', { modifiers: 2, windowsVirtualKeyCode: 65 });
  const choice = () => ev("(() => { const x = document.querySelector('[data-field=show]'); return [x.checked, x.indeterminate]; })()");
  assert.deepEqual(await choice(), [false, true]);
  await click('[data-field=show]');
  assert.deepEqual(await choice(), [true, false]);
  await click('[data-field=show]');
  assert.deepEqual(await choice(), [false, false]);
  await click('#undo'); await click('#undo'); await click('#undo');
  // Before or after what is on the slide.
  assert.equal(await ev("document.querySelector('#reading-first').checked"), false);

  const preview = expression => ev(`(() => { const page = document.querySelector('#presentation iframe').contentDocument; const seen = x => [...page.querySelectorAll(x)].some(y => y.getClientRects().length); return ${expression}; })()`);
  await click('#read');
  await page.wait(() => ev("document.querySelector('#presentation').open"), 'Prévia');
  await settle();
  assert.deepEqual(await preview("[page.documentElement.hasAttribute('data-lecture-reading'), page.querySelector('.lecture-position').textContent, seen('[id^=leitura]'), seen('[id^=conteudo]'), seen('aside'), page.querySelector('[data-mode]').textContent]"),
    [true, '2 / 2', true, false, false, 'Slides']);
  await preview("page.querySelector('[data-mode]').click()");
  await settle();
  assert.deepEqual(await preview("[seen('[id^=leitura]'), seen('[id^=conteudo]'), seen('aside'), page.querySelector('.lecture-position').textContent]"), [false, true, false, '2 / 2']);
  await preview("page.querySelector('[data-back]').click()");
  assert.equal(await ev('document.activeElement.id'), 'read');
  await click('#save-lesson');
  const file = await page.wait(async () => (await readdir(folder)).find(name => name.endsWith('.html')), 'Arquivo');
  const saved = await readFile(join(folder, file), 'utf8');
  assert.match(saved, /<div data-role="text" data-show="reading" id="leitura-1">/);
  assert.match(saved, /data-show="slides"/);
  const reopened = await ev(`Promise.all(['html', 'document'].map(name => import('/assets/js/lecture/' + name + '.js'))).then(([html, format]) => {
    const lesson = html.parseLectureHtml(${JSON.stringify(saved)}); const text = format.serializeLecture(lesson);
    return [lesson.slides[1].objects.map(({ show }) => show ?? null).sort(), format.serializeLecture(html.parseLectureHtml(text)) === text]; })`);
  assert.deepEqual(reopened, [[null, 'reading', 'slides'], true]);
  console.log('OK: texto de leitura escrito ao lado das anotações, objeto só para a fala, prévia, histórico e arquivo.');

  // The saved lesson, beside a copy of the site for the application.
  const site = `http://127.0.0.1:${page.port}/`;
  await writeFile(join(folder, 'aula.html'), buildLecturePage(lesson, { site }));
  const address = `/artifacts/${basename(folder)}/aula.html`;
  const seen = selector => ev(`[...document.querySelectorAll(${JSON.stringify(selector)})].some(x => x.getClientRects().length)`);
  const top = selector => ev(`document.querySelector(${JSON.stringify(selector)}).getBoundingClientRect().top`);
  const open = async suffix => {
    await page.cdp('Page.navigate', { url: 'about:blank' });
    await page.navigate(address + suffix);
    await page.wait(() => ev("document.documentElement.hasAttribute('data-lecture-player')"), 'Aula');
    await ev("window.broken = []; document.addEventListener('securitypolicyviolation', event => window.broken.push(event.violatedDirective + ' ' + event.blockedURI))");
    await settle();
  };
  await open('');
  assert.deepEqual([await seen('#leitura-1'), await ev("document.querySelector('[data-mode]').textContent")], [false, 'Leitura']);
  await open('#carga');
  assert.deepEqual([await seen('#topicos'), await seen('#leitura-1'), await seen('.reading-section')], [true, false, false]);
  await click('[data-mode]');
  await settle();
  assert.deepEqual([await seen('#topicos'), await seen('#leitura-1'), await ev("document.querySelector('.lecture-position').textContent")], [false, true, '2 / 7'], 'A leitura abre no mesmo slide');
  assert.ok(Math.abs(await top('#carga')) < 2);
  await page.shot('leitura-aula');

  // Everything in one column, in the order in which the slide is read. What a drawing needs stays together.
  assert.ok(await top('#curva') < await top('#embaixo') && await top('#embaixo') < await top('#leitura-1'), 'Ordem visual');
  assert.deepEqual(await ev("[...document.querySelectorAll('code[data-number]')].map(x => [x.id, x.dataset.number]).sort()"), [['eq-2', '(1)'], ['eq-3', '(2)']]);
  assert.deepEqual(await ev("[...document.querySelectorAll('#blocos .drawing')].map(x => [...x.querySelectorAll('[id]')].map(y => y.id))"), [['fonte', 'filtro', 'seta', 'longe']], 'O que se tocam, e o resto do grupo');
  assert.deepEqual([await seen('#enfase'), await ev("document.querySelector('#ao-lado').closest('.drawing')")], [false, null]);
  const [drawing, ...parts] = await ev("['#blocos .drawing', '#fonte', '#filtro'].map(x => { const r = document.querySelector(x).getBoundingClientRect(); return [r.left, r.top, r.right, r.bottom]; })");
  for (const part of parts) assert.ok(part[0] >= drawing[0] && part[1] >= drawing[1] && part[2] <= drawing[2] && part[3] <= drawing[3], 'O desenho cabe na sua caixa');
  assert.equal(await ev("document.querySelectorAll('#antigo .drawing #fluxo, #antigo .drawing #seta-2').length"), 2, 'Sem posição, o slide inteiro é o desenho');
  assert.deepEqual([await seen('main > h1'), await seen('#capa h2'), await seen('#blocos h2'), await seen('#blocos-2 h2')], [true, true, true, false]);
  assert.ok((await ev("document.querySelector('main > h1').getBoundingClientRect().height")) <= 1, 'A capa já tem o título da aula');
  assert.equal(await ev("getComputedStyle(document.querySelector('#grande p')).fontSize === getComputedStyle(document.querySelector('#ao-lado p')).fontSize"), true, 'O tamanho do slide não vale na leitura');
  assert.deepEqual(await ev("['#foto', '#carga'].map(x => getComputedStyle(document.querySelector(x + ' .sheet')).backgroundImage !== 'none')"), [true, false], 'A imagem fica só onde o texto depende dela');

  // The bar and the scroll follow each other.
  await click('[data-next]');
  await settle();
  assert.deepEqual([await ev("document.querySelector('.lecture-position').textContent"), Math.round(await top('#blocos')), await ev('location.hash')], ['3 / 7', 0, '#blocos']);
  await ev("document.querySelector('main').scrollTop = 0");
  await page.wait(() => ev("document.querySelector('.lecture-position').textContent === '1 / 7' && location.hash === '#capa'"), 'Posição ao rolar');
  // The keys scroll the page, and do not change the slide.
  await ev("document.querySelector('main').focus()");
  await press('PageDown', { windowsVirtualKeyCode: 34 });
  await page.wait(() => ev("document.querySelector('main').scrollTop > 100"), 'PageDown rola');
  // A reference goes to its target. On the slides, one that is only in the reading goes to its slide.
  await click('#ao-lado a[data-ref]');
  await page.wait(() => ev("document.activeElement.id === 'eq-3'"), 'Referência na leitura');
  // The scroll writes the address of the slide, and can do it before the page is told about the link.
  await ev("(() => { document.querySelector('main').focus(); location.hash = '#blocos'; })()");
  await settle();
  await ev("(() => { location.hash = '#eq-3'; history.replaceState(null, '', '#blocos'); })()");
  await page.wait(() => ev("document.activeElement.id === 'eq-3'"), 'Endereço trocado pela rolagem');
  await ev("document.querySelector('#blocos').scrollIntoView()");
  await page.wait(() => ev("document.querySelector('.lecture-position').textContent === '3 / 7'"), 'Terceiro slide');
  await click('[data-mode]');
  await settle();
  assert.deepEqual([await seen('#fonte'), await seen('#capa'), await ev("document.querySelector('.lecture-position').textContent")], [true, false, '3 / 7']);
  await click('#ao-lado a[data-ref]');
  await page.wait(() => ev("document.querySelector('.lecture-position').textContent === '2 / 7' && document.activeElement.matches('#carga h2')"), 'Referência nos slides');
  assert.deepEqual(await ev('window.broken'), []);
  console.log('OK: a mesma aula em slides e em texto corrido, com ordem, desenhos, navegação e referências.');

  // An application opens when it comes near, and is the same one in both modes.
  await open('?mode=reading');
  assert.equal(await ev("document.documentElement.hasAttribute('data-lecture-reading')"), true);
  assert.equal(await ev("document.querySelector('.app-frame')"), null, 'O aplicativo só abre perto da tela');
  await ev("document.querySelector('#app').scrollIntoView()");
  await page.wait(() => ev("document.querySelector('[data-app]').dataset.appState === 'open'"), 'Aplicativo');
  await ev("document.querySelector('.app-frame').contentWindow.kept = true");
  await click('[data-mode]');
  await settle();
  assert.deepEqual(await ev("[document.querySelector('.app-frame').contentWindow.kept, document.querySelector('.lecture-position').textContent]"), [true, '7 / 7'], 'O aplicativo não recomeça');
  await click('[data-mode]');
  await settle();

  // A drawing takes the size of a picture that arrives late, whatever is on the screen at that time.
  const drawings = () => ev("[...document.querySelectorAll('.drawing')].map(x => [x.style.width, x.style.height, [...x.querySelectorAll('[id]')].map(y => y.id).join(' ')])");
  const visit = async suffix => {
    await page.cdp('Page.navigate', { url: 'about:blank' });
    await page.cdp('Page.navigate', { url: `http://127.0.0.1:${server.address().port}/aula.html${suffix}` });
    await page.wait(() => ev("location.pathname === '/aula.html' && document.documentElement.hasAttribute('data-lecture-player')"), 'Aula com fotos');
  };
  const arrived = async () => {
    await page.wait(() => ev("[...document.images].every(x => x.naturalWidth === 400)"), 'Fotos');
    await settle();
    await settle();
  };
  await visit('?mode=reading');
  await arrived();
  const whole = await drawings();
  assert.deepEqual(whole.map(([, , parts]) => parts), ['foto-1 abaixo seta-1', 'foto-2 seta-2', 'foto-3 aplicativo-2 seta-3', 'foto-4 aplicativo-3 aplicativo-4 seta-4']);
  assert.ok(parseFloat(whole[0][1]) > 200 && parseFloat(whole[1][1]) > 280, JSON.stringify(whole));
  for (const suffix of ['?mode=reading#fim', '#legenda']) {
    hold();
    await visit(suffix);
    await settle();
    assert.ok(parseFloat((await drawings())[0][1] || '0') < 100, 'A foto ainda não chegou');
    const before = await ev("document.querySelector('.lecture-position').textContent");
    release.go();
    await arrived();
    if (suffix[0] === '#') {
      assert.deepEqual(await ev("[document.querySelector('#fluxo').hidden, document.querySelector('#legenda').hidden, document.querySelector('.lecture-position').textContent]"), [true, false, before], 'Os slides não mudam');
      await click('[data-mode]');
      await settle();
    } else assert.equal(await ev("document.querySelector('.lecture-position').textContent"), before);
    // The slide with two applications is checked below.
    assert.deepEqual((await drawings()).slice(0, 3), whole.slice(0, 3), `Foto atrasada: ${suffix}`);
  }
  // An application that is open does not start again when a picture brings it to a drawing, on the slides and in the reading.
  // Two of them cannot be brought to the same drawing: then the drawings stay as they were.
  for (const [suffix, at, arrow, after] of [['#vizinho', 2, 'seta-3', whole[2][2]], ['?mode=reading#vizinho', 2, 'seta-3', whole[2][2]], ['#dois', 3, 'seta-4', 'seta-4']]) {
    hold();
    await visit(suffix);
    await page.wait(() => ev(`[...document.querySelectorAll('${suffix.replace(/.*#/, '#')} [data-app]')].every(x => x.dataset.appState === 'open')`), 'Aplicativo ao lado');
    assert.equal((await drawings())[at][2], arrow, 'Sem a foto, a seta está solta');
    // Its page is of another origin: a second load says that it started again. The ones of the next slides can still be opening.
    await ev("(() => { window.restarts = []; for (const frame of document.querySelectorAll('.app-frame')) { const first = frame.parentNode.dataset.appState !== 'open'; let count = 0; frame.addEventListener('load', () => { if (count++ || !first) window.restarts.push(frame.parentNode.id); }); } })()");
    release.go();
    await arrived();
    await page.sleep(1500);
    assert.deepEqual([(await drawings())[at][2], await ev('window.restarts')], [after, []], `Aplicativo aberto: ${suffix}`);
  }
  release = null;
  // Without the observer, the applications open with the reading.
  const { identifier } = await page.cdp('Page.addScriptToEvaluateOnNewDocument', { source: 'delete window.IntersectionObserver;' });
  await open('?mode=reading');
  await page.wait(() => ev("document.querySelector('[data-app]').dataset.appState === 'open'"), 'Aplicativo sem o observador');
  await page.cdp('Page.removeScriptToEvaluateOnNewDocument', { identifier });
  await open('?mode=reading');
  console.log('OK: foto que chega atrasada e aplicativo sem IntersectionObserver.');

  // Paper: pages of text in A4. The slides keep their own format.
  const print = async () => Buffer.from((await page.cdp('Page.printToPDF', { preferCSSPageSize: true, printBackground: true })).data, 'base64');
  const sizes = pdf => [...pdf.toString('latin1').matchAll(/\/MediaBox\s*\[0 0 ([\d.]+) ([\d.]+)\]/g)].map(([, width, height]) => [Math.round(width), Math.round(height)]);
  const paper = await print();
  if (process.env.SHOTS) await writeFile(join(process.env.SHOTS, 'leitura.pdf'), paper);
  assert.ok(sizes(paper).length >= 2 && sizes(paper).length < 7 && sizes(paper).every(([width, height]) => Math.abs(width - 595) <= 1 && Math.abs(height - 842) <= 1), JSON.stringify(sizes(paper)));
  await click('[data-mode]');
  await settle();
  assert.deepEqual(sizes(await print()), Array(7).fill([720, 405]));

  // Phone: nothing is wider than the screen, in both modes.
  await page.size(390, 844, true);
  const overflow = () => ev("[document.documentElement.scrollWidth, document.querySelector('main').scrollWidth, document.querySelector('.lecture-bar').scrollWidth].map(x => x <= 390)");
  await open('');
  assert.deepEqual(await overflow(), [true, true, true]);
  await open('?mode=reading#blocos');
  await page.wait(() => ev("document.querySelector('.lecture-position').textContent === '3 / 7'"), 'Endereço do slide');
  assert.deepEqual(await overflow(), [true, true, true]);
  assert.ok(await ev("document.querySelector('#blocos .drawing').getBoundingClientRect().right <= 390"));
  await page.shot('leitura-celular');
  assert.deepEqual(await ev('window.broken'), []);
  assert.deepEqual(page.runtimeErrors.filter(error => !/favicon/.test(error)), []);
  console.log('OK: aplicativo mantido na troca, papel A4 na leitura, celular e nenhuma violação da CSP.');
} finally {
  await page?.close();
  server.close();
  server.closeAllConnections();
  await rm(folder, { recursive: true, force: true });
}
