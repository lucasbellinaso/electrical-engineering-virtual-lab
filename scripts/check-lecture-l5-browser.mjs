import assert from 'node:assert/strict';
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import http from 'node:http';
import { inflateSync } from 'node:zlib';
import { extname, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { lectureAppContent } from '../assets/js/lecture/app.js';
import { LECTURE_LAYOUTS } from '../assets/js/lecture/layouts.js';
import { buildLecturePage } from '../assets/js/lecture/page.js';
import { lectureTextBox } from '../assets/js/lecture/text.js';
import { LECTURE_IMAGE_FRAME as FRAME } from '../assets/js/lecture/placement.js';
import { launchPage } from './lib/browser-page.mjs';

const repository = new URL('../', import.meta.url);
const artifacts = fileURLToPath(new URL('artifacts/', repository));
await mkdir(artifacts, { recursive: true });
const folder = await mkdtemp(join(artifacts, 'lecture-l5-'));
const apps = JSON.parse(await readFile(new URL('data/simulators.json', repository), 'utf8'));
const entropy = apps.find(app => app.id === 'entropy-coding');

// Copy of the site that can go out of the air.
let online = true;
const hits = [];
const reports = [];
const queries = new Map();
let prying = false;
let busy = false;
let painted = false;
const ticks = { frame: 0, timer: 0 };
const types = { '.html': 'text/html', '.js': 'text/javascript', '.mjs': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.svg': 'image/svg+xml', '.woff2': 'font/woff2' };
const server = http.createServer(async (request, response) => {
  if (!online) { request.socket.destroy(); return; }
  const { pathname, search } = new URL(request.url, 'http://x');
  hits.push(pathname);
  if (search) queries.set(pathname, search);
  if (pathname === '/tick') { ticks[search.slice(1)]++; response.writeHead(204).end(); return; }
  // An application that never stops drawing nor counting.
  if (busy && pathname.endsWith('/entropy-coding/index.html')) {
    response.writeHead(200, { 'content-type': 'text/html' }).end(`<script>let count = 0; (function draw() { if (++count % 6 === 0) fetch('/tick?frame'); requestAnimationFrame(draw); })(); setInterval(() => fetch('/tick?timer'), 100);</script>`);
    return;
  }
  // An application that changes from green to pink: the paper must have the last state.
  if (painted && pathname.endsWith('/entropy-coding/index.html')) {
    response.writeHead(200, { 'content-type': 'text/html' }).end(`<style>* { print-color-adjust: exact; } div { height: 200px; }</style><div style="background: #00ff80"></div><script>setTimeout(() => { document.querySelector('div').style.background = '#ff0080'; }, 300);</script>`);
    return;
  }
  if (pathname === '/report') { reports.push(decodeURIComponent(search)); response.writeHead(204).end(); return; }
  // An application that tries to leave its frame.
  if (prying && pathname.endsWith('/entropy-coding/index.html')) {
    response.writeHead(200, { 'content-type': 'text/html' }).end(`<script>const attempt = (name, action) => { let result; try { action(); result = 'ok'; } catch (error) { result = error.name; } fetch('/report?' + name + '=' + result); };
      attempt('read', () => parent.document.title); attempt('replace', () => { top.location = 'https://example.com/'; }); attempt('store', () => localStorage.setItem('a', '1'));</script>`);
    return;
  }
  try {
    const body = await readFile(new URL(`.${pathname}`, repository));
    response.writeHead(200, { 'content-type': types[extname(pathname)] ?? 'application/octet-stream' }).end(body);
  }
  catch { response.writeHead(404).end(); }
});
await new Promise(done => server.listen(0, '127.0.0.1', done));
const site = `http://127.0.0.1:${server.address().port}/`;
let page;
try {
  page = await launchPage({ shots: process.env.SHOTS });
  const { ev } = page;
  await page.size(1366, 768);
  await page.cdp('Page.setDownloadBehavior', { behavior: 'allow', downloadPath: folder });
  const editor = async () => {
    await page.navigate('/experiments/lecture-l2/');
    await page.wait(() => ev("document.querySelectorAll('#slide-list li').length === 1 && !!document.querySelector('#add-app .tool-icon')"), 'Editor');
    await ev("(() => { const x = document.querySelector('#language'); x.value = 'pt-BR'; x.dispatchEvent(new Event('change', { bubbles: true })); document.querySelector('#new-lesson').click(); })()");
  };
  const click = selector => ev(`document.querySelector(${JSON.stringify(selector)}).click()`);
  const set = (selector, value, type = 'input') => ev(`(() => { const x = document.querySelector(${JSON.stringify(selector)}); x.value = ${JSON.stringify(value)}; x.dispatchEvent(new Event(${JSON.stringify(type)}, { bubbles: true })); })()`);
  const text = selector => ev(`document.querySelector(${JSON.stringify(selector)}).textContent`);
  const setFile = async file => {
    const { root } = await page.cdp('DOM.getDocument');
    const { nodeId } = await page.cdp('DOM.querySelector', { nodeId: root.nodeId, selector: '#lesson-file' });
    await page.cdp('DOM.setFileInputFiles', { nodeId, files: [file] });
  };

  await editor();
  await click('#add-app');
  await page.wait(() => ev("document.querySelector('#app-dialog').open"), 'Galeria');
  const available = apps.filter(app => app.status === 'available').length;
  assert.equal(await ev("document.querySelectorAll('#app-list li').length"), available);
  await set('#app-search', 'codificacao entropia');
  const found = await ev("[...document.querySelectorAll('.app-choice')].map(x => x.dataset.id)");
  assert.ok(found.includes('entropy-coding') && found.length < 5, found.join());
  await page.shot('l5-galeria');
  await click('[data-id="entropy-coding"]');
  assert.equal(await text('[data-object="aplicativo-1"] [data-app] [data-link]'), entropy.title['pt-BR']);
  assert.equal(await ev("document.querySelector('#blocks iframe')"), null);
  await page.shot('l5-editor');
  // The compact view is a choice.
  await page.wait(() => ev("document.querySelector('[data-app-compact]')?.closest('label').hidden === false"), 'Opção do modo compacto');
  assert.equal(await ev("document.querySelector('[data-app-compact]').checked"), true);
  await click('[data-app-compact]');
  await page.wait(() => ev("document.querySelector('[data-app-compact]')?.checked === false"), 'Página inteira');
  await click('#undo');
  // An address of the site becomes the application. Another one, a link.
  await click('#add-app');
  await page.wait(() => ev("document.querySelector('#app-dialog').open"), 'Galeria');
  await set('#app-address', 'javascript:alert(1)');
  await click('#app-link-form [type=submit]');
  assert.equal(await ev("document.querySelector('#app-dialog').open"), true);
  await set('#app-address', 'https://phet.colorado.edu/pt_BR/simulations/ohms-law');
  await set('#app-name', 'Lei de Ohm (PhET)');
  await click('#app-link-form [type=submit]');
  assert.equal(await text('[data-object="link-1"] p'), 'Lei de Ohm (PhET)');
  // In a slide with a layout the application takes the empty area, from the button of the area or from the toolbar.
  await click('#add-slide');
  await click('#blocks [data-offer="app"]');
  await page.wait(() => ev("document.querySelector('#app-dialog').open"), 'Galeria pela área');
  await click('#app-cancel');
  assert.equal(await ev("document.querySelectorAll('#blocks [data-placeholder]').length"), 1);
  await click('#blocks [data-offer="app"]');
  await page.wait(() => ev("document.querySelector('#app-dialog').open"), 'Galeria pela área');
  await set('#app-address', 'https://lucasbellinaso.github.io/electrical-engineering-virtual-lab/simulators/electrical-circuits/rl-rc/');
  await click('#app-link-form [type=submit]');
  const placed = "document.querySelector('[data-object=\"conteudo-1\"] [data-app]')";
  assert.equal(await ev(`${placed}.dataset.app`), 'rc-rl-first-order');
  assert.equal(await ev("document.querySelectorAll('#blocks [data-placeholder]').length"), 0);
  const { box } = LECTURE_LAYOUTS['title-content'].areas[0];
  const size = selector => ev(`(k => (r => [r.width / k, r.height / k].map(Math.round))(document.querySelector(${JSON.stringify(selector)}).getBoundingClientRect()))(document.querySelector('#sheet').getBoundingClientRect().width / 960)`);
  const [width, height] = await size('[data-object="conteudo-1"] [data-app]');
  assert.ok(Math.abs(width + FRAME.width - box.width) < 2 && Math.abs(height + FRAME.height - box.height) < 2, `Aplicativo com ${width} x ${height} na área`);
  await page.shot('l5-area');
  await click('[data-change]');
  await page.wait(() => ev("document.querySelector('#app-dialog').open"), 'Troca');
  await click('[data-id="buck-steady"]');
  assert.equal(await ev(`${placed}.dataset.app`), 'buck-steady');
  await page.sleep(100);
  assert.equal(await ev("document.querySelector('[data-app-compact]').closest('label').hidden"), true);
  await click('#undo');
  console.log('OK: galeria com busca, endereço do EEVL como aplicativo, externo como link, área do layout e troca.');

  // The commands of the editor on an application.
  const menu = async selector => {
    const at = await ev(`(r => ({ x: r.x + r.width / 2, y: r.y + r.height / 2 }))(document.querySelector(${JSON.stringify(selector)}).getBoundingClientRect())`);
    for (const type of ['mousePressed', 'mouseReleased']) await page.cdp('Input.dispatchMouseEvent', { type, ...at, button: 'right', clickCount: 1, buttons: type === 'mousePressed' ? 2 : 0 });
    await page.wait(() => ev("!!document.querySelector('.s-ctx [data-id]')"), 'Menu');
    return ev("[...document.querySelectorAll('.s-ctx [data-id]')].map(x => x.dataset.id)");
  };
  const press = async (key, code, modifiers = 0) => {
    for (const type of ['keyDown', 'keyUp']) await page.cdp('Input.dispatchKeyEvent', { type, key, code: key, windowsVirtualKeyCode: code, modifiers, ...(key === 'Enter' && type === 'keyDown' ? { text: '\r' } : {}) });
  };
  const actions = await menu('[data-object="conteudo-1"]');
  assert.deepEqual([actions.includes('change-app'), actions.includes('edit')], [true, false]);
  await page.shot('l5-menu');
  await click('.s-ctx [data-id="change-app"]');
  await page.wait(() => ev("document.querySelector('#app-dialog').open"), 'Troca pelo menu');
  await click('#app-cancel');
  // Enter opens the same choice. Escape leaves the application as it was.
  await ev("document.querySelector('[data-object=\"conteudo-1\"]').focus()");
  await press('Enter', 13);
  await page.wait(() => ev("document.querySelector('#app-dialog').open"), 'Troca por Enter');
  await press('Escape', 27);
  await page.wait(() => ev("!document.querySelector('#app-dialog').open"), 'Galeria fechada');
  assert.equal(await ev(`${placed}.dataset.app`), 'rc-rl-first-order');
  // The miniature shows the box and the title, and no frame.
  const mini = "document.querySelector('#slide-list [aria-current] .thumb').shadowRoot";
  assert.equal(await ev(`${mini}.querySelector('[data-app]').textContent`), await text('[data-object="conteudo-1"] [data-link]'));
  assert.equal(await ev(`${mini}.querySelector('iframe')`), null);
  // A copy, and the change to two columns: each application goes to its area.
  await ev("document.querySelector('[data-object=\"conteudo-1\"]').focus()");
  await press('d', 68, 2);
  await click('#change-layout');
  await click('.layout-choice[data-layout="two-columns"]');
  const columns = LECTURE_LAYOUTS['two-columns'].areas.map(area => area.box.width);
  assert.deepEqual((await Promise.all(['conteudo-1', 'conteudo-2'].map(id => size(`[data-object="${id}"] [data-app]`)))).map(([value], index) => Math.abs(value + FRAME.width - columns[index]) < 2), [true, true]);
  await page.shot('l5-colunas');
  await click('#undo');
  await click('#undo');
  // Turned by the field, as any object.
  await click('[data-object="conteudo-1"]');
  await set('[data-field=rotation]', '5', 'change');
  assert.equal(await ev("document.querySelector('[data-object=\"conteudo-1\"]').style.rotate"), '5deg');
  console.log('OK: aplicativo com menu, Enter, miniatura, cópia, duas colunas e rotação.');

  // Preview with the applications beside the editor.
  await click('#slide-list li:first-child button');
  await click('#present');
  const inFrame = code => ev(`(page => ${code})(document.querySelector('#presentation iframe').contentDocument)`);
  await page.wait(() => inFrame("page.querySelector('#aplicativo-1')?.dataset.appState === 'open'"), 'Aplicativo na prévia', 30000);
  const inApp = code => inFrame(`(app => ${code})(page.querySelector('.app-frame').contentDocument)`);
  await page.wait(() => inApp("!!app.querySelector('.lesson-parts')"), 'Modo compacto');
  assert.deepEqual(await inApp("[app.documentElement.lang, app.documentElement.dataset.theme, app.querySelector('.sim-header').getClientRects().length]"), ['pt-BR', 'light', 0]);
  await inFrame("page.querySelector('[data-next]').click()");
  await page.wait(() => inFrame("page.querySelector('#conteudo-1')?.dataset.appState === 'open'"), 'Aplicativo girado na prévia', 30000);
  assert.equal(await inFrame("page.querySelector('#conteudo-1').closest('.stage-object').style.rotate"), '5deg');
  await page.sleep(1200);
  await page.shot('l5-previa');
  await inFrame("page.querySelector('[data-back]').click()");
  await click('#save-lesson');
  const saved = await page.wait(() => readFile(join(folder, 'aula.html'), 'utf8'), 'Aula salva');
  assert.match(saved, /<div data-app="entropy-coding" data-app-view="compact" id="aplicativo-1"><a href="https:\/\/lucasbellinaso\.github\.io\/[^"]+\/entropy-coding\/index\.html">/);
  assert.match(saved, /<div data-app="rc-rl-first-order" data-area="content" [^>]*data-layout-rotation="5"[^>]* id="conteudo-1">/);
  assert.match(saved, /<a href="https:\/\/phet\.colorado\.edu\/pt_BR\/simulations\/ohms-law">Lei de Ohm \(PhET\)<\/a>/);
  assert.doesNotMatch(/<main[\s\S]*<\/main>/.exec(saved)[0], /<iframe/);
  assert.doesNotMatch(saved, /127\.0\.0\.1/);
  console.log('OK: aplicativo funciona na prévia, e o arquivo guarda só o link.');

  // The file of the student, against the copy of the site.
  const text2 = lectureTextBox([{ tag: 'p', attrs: {}, children: ['Texto.'] }]);
  const lesson = { version: 1, lang: 'pt-BR', title: 'Aplicativos', slides: [
    { id: 'um', title: 'Entropia', objects: [{ id: 'app-1', content: lectureAppContent(entropy, 'pt-BR'), layout: { x: 0, y: 0, width: 874, height: 420, layer: 0 } }] },
    { id: 'dois', title: 'Texto', objects: [{ id: 'texto', content: text2 }] },
    { id: 'tres', title: 'RC', objects: [{ id: 'app-2', content: lectureAppContent(apps.find(app => app.id === 'rc-rl-first-order'), 'pt-BR') }] },
  ] };
  const file = join(folder, 'aluno.html');
  await writeFile(file, buildLecturePage(lesson, { site }));
  const open = async () => {
    await page.cdp('Page.navigate', { url: 'about:blank' });
    await page.cdp('Page.navigate', { url: pathToFileURL(file).href });
    await page.wait(() => ev("!!document.querySelector('.lecture-bar')"), 'Aula');
  };
  const state = id => ev(`document.querySelector('#${id}').dataset.appState ?? ''`);
  online = false;
  await open();
  await page.wait(async () => await state('app-1') === 'failed', 'Aviso sem internet');
  assert.match(await text('#app-1 .app-status'), /precisa de internet/);
  assert.equal(await ev("document.querySelector('#app-1 a').target"), '_blank');
  assert.equal(await ev("document.querySelector('iframe')"), null);
  await page.shot('l5-sem-rede');
  online = true;
  await click('#app-1 .app-status button');
  await page.wait(async () => await state('app-1') === 'open', 'Nova tentativa', 30000);
  assert.equal(hits.filter(path => path.endsWith('/entropy-coding/index.html')).length, 1);
  assert.equal(await state('app-2'), '');
  assert.equal(await ev("document.querySelectorAll('.app-frame').length"), 1);
  await page.sleep(1500);
  await page.shot('l5-aula');
  // The same frame, with the same page, is there when the slide returns.
  await ev("(window.kept = document.querySelector('#app-1 .app-frame')).dataset.kept = ''");
  await click('[data-next]');
  assert.equal(await ev('kept.offsetWidth'), 0);
  await click('[data-previous]');
  assert.equal(await ev("document.querySelector('#app-1 .app-frame') === kept && kept.offsetWidth > 0"), true);
  assert.equal(hits.filter(path => path.endsWith('/entropy-coding/index.html')).length, 1);
  await ev("document.querySelector('[data-next]').click(); document.querySelector('[data-next]').click()");
  await page.wait(async () => await state('app-2') === 'open', 'Segundo aplicativo', 30000);
  // Only the application that declares the compact view receives parameters.
  assert.deepEqual([...queries].filter(([path]) => path.endsWith('.html')).map(([path, query]) => [path.split('/').at(-2), query]), [['entropy-coding', '?lesson=1&lang=pt-BR&theme=light']]);
  const { data } = await page.cdp('Page.printToPDF', { preferCSSPageSize: true, printBackground: true });
  assert.equal((Buffer.from(data, 'base64').toString('latin1').match(/\/Type\s*\/Page\b/g) ?? []).length, 3);
  await page.cdp('Emulation.setEmulatedMedia', { media: 'print' });
  // On paper the open application takes the place of its title and address.
  assert.deepEqual(await ev("['.app-frame', 'a'].map(part => getComputedStyle(document.querySelector('#app-2 ' + part)).visibility)"), ['visible', 'hidden']);
  await page.cdp('Emulation.setEmulatedMedia', { media: '' });
  await page.size(390, 844, true);
  await page.wait(() => ev("document.documentElement.hasAttribute('data-lecture-flow')"), 'Celular');
  assert.equal(await ev("(r => r.width <= innerWidth && r.height > 400)(document.querySelector('#app-2').getBoundingClientRect())"), true);
  await page.size(1366, 768);
  console.log('OK: aula do aluno com aviso sem internet, nova tentativa, estado preservado, impressão e celular.');

  // A lesson written outside of the editor can ask for the compact view of an application without it, or mix two of them.
  const asking = (id, address) => ({ tag: 'div', attrs: { 'data-app': id, 'data-app-view': 'compact' }, children: lectureAppContent(apps.find(app => app.id === address), 'pt-BR').children });
  await writeFile(file, buildLecturePage({ ...lesson, slides: [['dft-spectrum', 'dft-spectrum'], ['entropy-coding', 'dft-spectrum'], ['entropy-coding', 'entropy-coding']]
    .map(([id, address], index) => ({ id: `s${index}`, title: 'A', objects: [{ id: `app-${index + 1}`, content: asking(id, address) }] })) }, { site }));
  await open();
  const sources = [];
  for (const id of ['app-1', 'app-2', 'app-3']) {
    await page.wait(async () => await state(id) === 'open', id, 30000);
    sources.push(await ev(`document.querySelector('#${id} .app-frame').getAttribute('src').split('/').slice(-2).join('/')`));
    await click('[data-next]');
  }
  assert.deepEqual(sources, ['dft-spectrum/index.html', 'dft-spectrum/index.html', 'entropy-coding/index.html?lesson=1&lang=pt-BR&theme=light']);
  await writeFile(file, buildLecturePage(lesson, { site }));
  console.log('OK: o modo compacto só é pedido a quem o oferece, mesmo que a aula diga outra coisa.');

  // The PDF has the state of an application that was opened, also from a slide that is not on the stage, and the address of the others.
  painted = true;
  await open();
  await page.wait(async () => await state('app-1') === 'open', 'Aplicativo para imprimir');
  await page.sleep(600);
  await click('[data-next]');
  const paper = Buffer.from((await page.cdp('Page.printToPDF', { preferCSSPageSize: true, printBackground: true })).data, 'base64');
  const drawing = [...paper.toString('latin1').matchAll(/stream\r?\n([\s\S]*?)\r?\nendstream/g)].map(([, body]) => {
    try { return inflateSync(Buffer.from(body, 'latin1')).toString('latin1'); } catch { return ''; }
  }).join('\n');
  assert.deepEqual([/\b1 0 \.50\d* rg/.test(drawing), /\b0 1 \.50\d* rg/.test(drawing)], [true, false]);
  await page.cdp('Emulation.setEmulatedMedia', { media: 'print' });
  assert.equal(await ev("getComputedStyle(document.querySelector('#app-2 a')).visibility + document.querySelectorAll('#app-2 .app-frame').length"), 'visible0');
  await page.cdp('Emulation.setEmulatedMedia', { media: '' });
  painted = false;
  console.log('OK: o PDF mostra o último estado do aplicativo aberto; o que não foi aberto fica com título e endereço.');

  // Off the stage the browser stops an application that draws all the time, and it goes on when the slide returns.
  busy = true;
  await open();
  await page.wait(async () => await state('app-1') === 'open', 'Aplicativo que não para');
  const during = async () => { await page.sleep(700); Object.assign(ticks, { frame: 0, timer: 0 }); await page.sleep(2000); return { ...ticks }; };
  const onStage = await during();
  await click('[data-next]');
  const offStage = await during();
  await click('[data-previous]');
  const back = await during();
  assert.ok(onStage.frame > 5 && onStage.timer > 8 && offStage.frame === 0 && offStage.timer <= 3 && back.frame > 5 && back.timer > 8, JSON.stringify({ onStage, offStage, back }));
  busy = false;
  console.log('OK: fora do palco, desenho parado e temporizadores no mínimo; ao voltar, o aplicativo continua.');

  prying = true;
  await open();
  await page.wait(() => reports.length === 3, 'Aplicativo que tenta sair do quadro');
  await page.sleep(500);
  assert.deepEqual(reports.sort(), ['?read=SecurityError', '?replace=SecurityError', '?store=ok']);
  assert.equal(await ev('location.href'), pathToFileURL(file).href);
  prying = false;
  console.log('OK: aplicativo não lê nem substitui a aula, e mantém o próprio armazenamento.');

  // Import: addresses of the site become applications, the others stay as links.
  await editor();
  const base = 'https://lucasbellinaso.github.io/electrical-engineering-virtual-lab/simulators/';
  const source = join(folder, 'antiga.html');
  await writeFile(source, `<!doctype html><html lang="pt-BR"><title>Antiga</title><section class="slide"><h2>A</h2><iframe src="${base}digital-communications/entropy-coding/?text=ABC" title="Experimento da turma"></iframe>
    <p><a href="${base}electrical-circuits/rl-rc/index.html">Abra o laboratório</a></p><p>Veja também o <a href="${base}power-electronics/buck/">Buck</a> em casa.</p>
    <iframe src="https://www.falstad.com/circuit/circuitjs.html" title="Falstad"></iframe></section></html>`);
  await setFile(source);
  await page.wait(() => ev("document.querySelector('#import-dialog').open"), 'Relatório');
  assert.equal(await ev("document.querySelectorAll('#import-report [data-code=app]').length"), 2);
  assert.match(await text('#import-report [data-code=placeholder]'), /Falstad/);
  assert.match(await text('#import-report [data-code=app-address]'), /text=ABC/);
  await click('#import-accept');
  await page.wait(() => ev("document.querySelectorAll('#blocks [data-app]').length === 2"), 'Aplicativos importados');
  assert.deepEqual(await ev("[...document.querySelectorAll('#blocks [data-app]')].map(x => x.dataset.app)"), ['entropy-coding', 'rc-rl-first-order']);
  // The words of the author are the titles.
  assert.deepEqual(await ev("[...document.querySelectorAll('#blocks [data-app] [data-link]')].map(x => x.textContent)"), ['Experimento da turma', 'Abra o laboratório']);
  assert.equal(await ev("document.querySelectorAll('#blocks p [data-link]').length"), 2);
  // An identifier that does not match the address, as an assistant could write, is pointed out. So is a compact view that does not exist.
  await click('#undo').catch(() => {});
  const mismatch = join(folder, 'trocado.html');
  await writeFile(mismatch, saved.replace('data-app="entropy-coding"', 'data-app="buck-steady"'));
  await ev("window.confirm = () => true");
  await setFile(mismatch);
  await page.wait(() => ev("!!document.querySelector('[data-app=\"buck-steady\"]')"), 'Aula com troca');
  await click('[data-object="aplicativo-1"]');
  await page.wait(() => ev("document.querySelector('#object-properties .math-error')?.hidden === false"), 'Aviso de catálogo');
  await writeFile(mismatch, saved.replace('data-app="rc-rl-first-order"', 'data-app="rc-rl-first-order" data-app-view="compact"'));
  await setFile(mismatch);
  await page.wait(() => ev("document.querySelector('#slide-list [data-slide=\"slide-2\"]') && !document.querySelector('[data-app=\"buck-steady\"]')"), 'Aula com modo inexistente');
  await click('#slide-list [data-slide="slide-2"]');
  await click('[data-object="conteudo-1"]');
  await page.wait(() => ev("/não tem modo compacto/.test(document.querySelector('[data-app-compact]')?.closest('label:not([hidden])')?.textContent ?? '')"), 'Aviso do modo compacto');
  await click('[data-app-compact]');
  await page.wait(() => ev("document.querySelector('[data-app-compact]')?.closest('label').hidden === true"), 'Pedido retirado');
  assert.deepEqual(page.runtimeErrors.filter(message => !/favicon\.ico|ERR_EMPTY_RESPONSE|ERR_CONNECTION/.test(message)), []);
  console.log('OK: importação reconhece os aplicativos do EEVL, externos viram link e identificador trocado é avisado.');
} finally {
  await page?.close();
  server.closeAllConnections();
  server.close();
  await rm(folder, { recursive: true, force: true });
}
