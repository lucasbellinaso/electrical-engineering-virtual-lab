import assert from 'node:assert/strict';
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { basename, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { buildLecturePage } from '../assets/js/lecture/page.js';
import { simulatedViews } from '../experiments/lecture-l3/simulated-views.js';
import { launchPage } from './lib/browser-page.mjs';

const artifacts = fileURLToPath(new URL('../artifacts/', import.meta.url));
await mkdir(artifacts, { recursive: true });
const folder = await mkdtemp(join(artifacts, 'lecture-l3-'));
let page;
try {
  page = await launchPage();
  const { ev } = page;
  const css = (selector, property) => ev(`getComputedStyle(document.querySelector(${JSON.stringify(selector)})).getPropertyValue(${JSON.stringify(property)})`);
  const active = () => ev("document.querySelector('main > section:not([hidden])').id");
  const codes = { ArrowLeft: 37, ArrowRight: 39, PageUp: 33, PageDown: 34, Home: 36, End: 35, ' ': 32, Tab: 9 };
  const key = async name => {
    const event = { key: name, code: name === ' ' ? 'Space' : name, windowsVirtualKeyCode: codes[name], ...(name === ' ' ? { text: ' ' } : {}) };
    await page.cdp('Input.dispatchKeyEvent', { type: 'keyDown', ...event });
    await page.cdp('Input.dispatchKeyEvent', { type: 'keyUp', ...event, text: undefined });
  };
  const open = async url => {
    await page.cdp('Page.navigate', { url: 'about:blank' });
    await page.cdp('Page.navigate', { url });
    await page.wait(() => ev(`location.href.split('#')[0] === ${JSON.stringify(url.split('#')[0])} && document.readyState === 'complete' && 'lecturePlayer' in document.documentElement.dataset`), `Aula em ${url}`);
  };
  const settle = () => ev('new Promise(done => requestAnimationFrame(() => requestAnimationFrame(done)))');
  // Box of each object in slide units, relative to the sheet.
  const boxes = () => ev(`(() => {
    const sheet = document.querySelector('section:not([hidden]) .sheet, #sheet');
    const origin = sheet.getBoundingClientRect(), scale = origin.width / 960;
    return [...sheet.querySelectorAll('.stage-object:not(.object-ghost)')].filter(x => !x.querySelector('aside')).map(x => {
      const box = x.getBoundingClientRect();
      return [box.x - origin.x, box.y - origin.y, box.width, box.height].map(value => value / scale);
    });
  })()`);
  const near = (actual, expected, tolerance, message) => {
    assert.equal(actual.length, expected.length, message);
    actual.flat().forEach((value, index) => assert.ok(Math.abs(value - expected.flat()[index]) <= tolerance, `${message}: ${value} e ${expected.flat()[index]}`));
  };

  const pages = async () => {
    const { data } = await page.cdp('Page.printToPDF', { preferCSSPageSize: true, printBackground: true });
    return (Buffer.from(data, 'base64').toString('latin1').match(/\/Type\s*\/Page\b/g) ?? []).length;
  };

  // Edit in the editor, save, and compare the slide with the file opened on its own.
  await page.size(1440, 940);
  await page.cdp('Page.setDownloadBehavior', { behavior: 'allow', downloadPath: folder });
  await page.navigate('/experiments/lecture-l2/?example=sistemas-arquivos');
  await page.wait(() => ev("document.querySelectorAll('#slide-list li').length === 3"), 'Editor');
  await ev(`(() => {
    document.querySelector('[data-object] :is(p)').click();
    for (const [name, value] of [['x', 300], ['y', 380], ['width', 420], ['height', 130]]) {
      const input = document.querySelector('[data-field="' + name + '"]');
      input.value = value;
      input.dispatchEvent(new Event('change', { bubbles: true }));
    }
  })()`);
  const editorBoxes = await boxes();
  await ev("document.querySelector('[data-slide=\"atualizacao-perdida\"]').click()");
  const editorTall = await boxes();
  await ev("document.querySelector('#save-lesson').click()");
  const file = join(folder, 'sistemas-arquivos.html');
  await page.wait(() => readFile(file, 'utf8'), 'Aula salva');
  const local = pathToFileURL(file).href;
  await page.cdp('Network.enable');
  await page.cdp('Network.emulateNetworkConditions', { offline: true, latency: 0, downloadThroughput: -1, uploadThroughput: -1 });
  await page.size(1280, 780);
  await open(local);
  assert.equal(await active(), 'mapa-do-experimento');
  near(await boxes(), editorBoxes, 1, 'Posições iguais às do editor');
  assert.equal(await css('.object-ghost', 'visibility'), 'hidden');
  assert.equal(await ev("new Set([...document.querySelectorAll('[id]')].map(x => x.id)).size === document.querySelectorAll('[id]').length"), true);
  await key('ArrowRight');
  assert.equal(await active(), 'atualizacao-perdida');
  near(await boxes(), editorTall, 1, 'Slide alto igual ao do editor');
  assert.equal(await ev("getComputedStyle(document.querySelector('#nota-professor')).display"), 'none');
  assert.equal(await ev("document.querySelector('.inspector, #save-lesson')"), null);
  console.log('OK: aula do editor aberta por file://, sem rede e com as mesmas posições.');

  assert.equal(await ev("document.activeElement.localName"), 'h2');
  assert.notEqual(await css(':focus', 'outline-style'), 'none');
  assert.equal(await ev('location.hash'), '#atualizacao-perdida');
  // The slide is taller than the screen: the page keys read it to the end first.
  await key('PageDown');
  assert.equal(await active(), 'atualizacao-perdida');
  assert.ok(await ev("document.querySelector('section:not([hidden])').scrollTop") > 0);
  await ev("document.querySelector('section:not([hidden])').scrollTop = 1e6");
  await key('PageDown');
  assert.equal(await active(), 'referencias-e-alcance');
  await key('ArrowRight');
  assert.equal(await active(), 'referencias-e-alcance');
  await key('Home');
  assert.equal(await active(), 'mapa-do-experimento');
  await ev("document.querySelector('[data-next]').focus()");
  await key(' ');
  assert.equal(await active(), 'atualizacao-perdida');
  assert.equal(await ev("document.activeElement === document.querySelector('[data-next]')"), true);
  assert.match(await ev("document.querySelector('[role=status]').textContent"), /^Slide 2 de 3: Duas edições/);
  await key('ArrowLeft');
  assert.equal(await active(), 'mapa-do-experimento');
  await ev("document.querySelector('.lecture-bar select').focus()");
  await key('ArrowRight');
  assert.equal(await ev("document.activeElement.localName"), 'select');
  await ev("location.hash = '#conferir-arquivo'");
  await page.wait(async () => await active() === 'atualizacao-perdida', 'Link para objeto de outro slide');
  assert.equal(await ev('document.activeElement.id'), 'conferir-arquivo');
  await open(`${local}#referencias-e-alcance`);
  assert.equal(await active(), 'referencias-e-alcance');
  console.log('OK: teclado, passador, foco, anúncio, links internos e abertura num slide.');

  await page.cdp('Emulation.setTouchEmulationEnabled', { enabled: true, maxTouchPoints: 1 });
  const swipe = async (from, to) => {
    await page.cdp('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [from] });
    for (const step of [.3, .6, 1]) await page.cdp('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x: from.x + (to.x - from.x) * step, y: from.y + (to.y - from.y) * step }] });
    await page.cdp('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
    await settle();
  };
  for (const [width, height, flow] of [[844, 390, false], [390, 844, true]]) {
    await page.size(width, height, true);
    await open(local);
    await settle();
    assert.equal(await ev("document.documentElement.hasAttribute('data-lecture-flow')"), flow);
    assert.equal(await ev("document.documentElement.scrollWidth <= innerWidth && [...document.querySelectorAll('section:not([hidden])')].every(x => x.scrollWidth <= x.clientWidth)"), true, `Largura ${width}`);
    await swipe({ x: width * .8, y: 200 }, { x: width * .2, y: 210 });
    assert.equal(await active(), 'atualizacao-perdida');
    await swipe({ x: width * .5, y: 300 }, { x: width * .45, y: 120 });
    assert.equal(await active(), 'atualizacao-perdida');
    await swipe({ x: width * .2, y: 200 }, { x: width * .8, y: 200 });
    assert.equal(await active(), 'mapa-do-experimento');
  }
  assert.equal(await css('section:not([hidden]) .sheet', 'font-size'), '21px');
  assert.equal(await css('[data-positioned]', 'position'), 'relative');
  await page.cdp('Emulation.setTouchEmulationEnabled', { enabled: false });
  console.log('OK: toque, celular deitado em escala e celular em pé com texto refluído.');

  // Simulated session, with two views in different slides and one of them on a canvas.
  const paragraph = text => ({ tag: 'div', attrs: { 'data-role': 'text' }, children: [{ tag: 'p', attrs: {}, children: [text] }] });
  const lesson = { version: 1, lang: 'pt-BR', title: 'Sessão simulada', theme: { base: 'eevl-dark' }, slides: [
    { id: 'parametros', title: 'Parâmetro', objects: [{ id: 'controle', content: paragraph('Controle da simulação.') }] },
    { id: 'resultado', title: 'Resposta', objects: [{ id: 'curva', content: paragraph('Curva da simulação.'), layout: { x: 120, y: 60, width: 430, height: 260, layer: 1 } }] },
    { id: 'fim', title: 'Fim', objects: [{ id: 'figura', content: { tag: 'img', attrs: { src: 'pixel.png', alt: 'Ponto' }, children: [] } }] },
  ] };
  await writeFile(join(folder, 'sessao.html'), buildLecturePage(lesson, { views: String(simulatedViews) }));
  await writeFile(join(folder, 'pixel.png'), Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+aP1sAAAAASUVORK5CYII=', 'base64'));
  await page.size(1280, 780);
  await open(pathToFileURL(join(folder, 'sessao.html')).href);
  assert.equal(await ev("document.querySelector('#curva [data-snapshot]') !== null && lectureSession.runs"), 1);
  await ev("(() => { const input = document.querySelector('#controle input'); input.focus(); })()");
  await key('ArrowRight');
  assert.equal(await active(), 'parametros');
  assert.equal(await ev('lectureSession.tau'), 3);
  // Print with the control active and the curve not visited yet. Every view must show the current session.
  await ev(`(() => {
    const input = document.querySelector('#controle input');
    window.printed = null;
    window.kept = input;
    addEventListener('beforeprint', () => { window.printed = [...document.querySelectorAll('[data-snapshot]')].map(x => x.dataset.snapshot + ' ' + x.textContent); });
  })()`);
  const before = await ev('({ runs: lectureSession.runs, listeners: lectureSession.listeners.size, slide: location.hash })');
  assert.equal(await pages(), 3);
  assert.deepEqual(await ev('window.printed'), ['controle τ = 3 s', 'curva τ = 3 s']);
  assert.deepEqual(await ev('({ runs: lectureSession.runs, listeners: lectureSession.listeners.size, slide: location.hash })'), before);
  assert.equal(await active(), 'parametros');
  assert.equal(await ev("document.activeElement === window.kept && window.kept.isConnected && window.kept.value === '3'"), true);
  assert.equal(await ev("document.querySelectorAll('#parametros [data-snapshot]').length"), 0);
  // The same with print media on: the snapshot replaces the live control on paper only.
  await ev("dispatchEvent(new Event('beforeprint'))");
  assert.notEqual(await css('#controle', 'display'), 'none');
  assert.equal(await css('[data-lecture-copy]', 'display'), 'none');
  await page.cdp('Emulation.setEmulatedMedia', { media: 'print' });
  assert.equal(await css('#controle', 'display'), 'none');
  assert.notEqual(await css('[data-lecture-copy]', 'display'), 'none');
  await page.cdp('Emulation.setEmulatedMedia', { media: '' });
  await ev("dispatchEvent(new Event('afterprint'))");
  assert.equal(await ev("document.querySelector('[data-lecture-copy], [data-lecture-live]')"), null);
  assert.equal(await ev("document.activeElement === window.kept"), true);
  await ev("document.activeElement.blur()");
  await key('ArrowRight');
  assert.equal(await ev("document.querySelector('#curva output').textContent"), 'τ = 3 s');
  assert.equal(await ev("document.querySelector('#controle [data-snapshot]').textContent"), 'τ = 3 s');
  const sharp = async () => {
    await settle();
    const { scale, width, box } = await ev(`(() => { const canvas = document.querySelector('canvas'), box = canvas.getBoundingClientRect();
      return { scale: box.width / 400, width: canvas.width, box: { x: box.x, y: box.y } }; })()`);
    assert.ok(Math.abs(width - 400 * scale) <= 1, `Canvas com um pixel por pixel da tela: ${width} e ${400 * scale}`);
    await page.cdp('Input.dispatchMouseEvent', { type: 'mouseMoved', x: box.x + 100 * scale, y: box.y + 50 * scale });
    const [x, y] = (await ev("document.querySelector('canvas').dataset.point")).split(',').map(Number);
    assert.ok(Math.abs(x - 100) <= 1 && Math.abs(y - 50) <= 1, `Ponteiro em ${x}, ${y}`);
    return scale;
  };
  const large = await sharp();
  await page.size(800, 500);
  const small = await sharp();
  assert.ok(large > 1.2 && small < .9, `Escalas ${large} e ${small}`);
  await page.size(1280, 780);
  await ev("document.querySelector('[data-fullscreen]').click()");
  await page.wait(() => ev('!!document.fullscreenElement'), 'Tela cheia');
  assert.equal(await css('.lecture-bar', 'position'), 'fixed');
  assert.equal(await ev("document.querySelector('[data-fullscreen]').title"), 'Sair da tela cheia');
  await sharp();
  await ev('document.exitFullscreen()');
  await page.wait(() => ev('!document.fullscreenElement'), 'Fim da tela cheia');
  await ev("document.querySelector('[data-previous]').click()");
  assert.equal(await ev("document.querySelector('#controle input').value"), '3');
  assert.equal(await ev('lectureSession.listeners.size'), 1);
  assert.equal(await ev("(() => { const input = document.querySelector('#controle input'); input.value = 5; input.dispatchEvent(new Event('input')); return document.querySelector('#controle output').textContent; })()"), ' 5');
  await ev("document.querySelector('[data-next]').click()");
  assert.equal(await ev("document.querySelector('#curva output').textContent"), 'τ = 5 s');
  console.log('OK: impressão com vista ativa, sessão preservada entre slides, vistas liberadas, Canvas nítido e ponteiro correto em duas escalas e em tela cheia.');

  await ev("document.querySelector('[data-next]').click()");
  await page.wait(() => ev("document.querySelector('#figura').naturalWidth === 1"), 'Imagem vinculada local');
  const runs = await ev('lectureSession.runs');
  assert.equal(await pages(), 3);
  assert.equal(await ev('lectureSession.runs'), runs);
  assert.equal(await ev("document.querySelectorAll('[data-snapshot]').length"), 2);
  await open(local);
  assert.equal(await pages(), 3, 'Slides mais altos que a página também ocupam uma página');
  console.log('OK: PDF com uma página por slide e instantâneos, sem nova simulação.');

  await page.cdp('Network.emulateNetworkConditions', { offline: false, latency: 0, downloadThroughput: -1, uploadThroughput: -1 });
  await open(`http://127.0.0.1:${page.port}/artifacts/${basename(folder)}/sistemas-arquivos.html`);
  assert.equal(await active(), 'mapa-do-experimento');
  assert.deepEqual(page.runtimeErrors.filter(text => !text.includes('favicon.ico')), []);
  await page.cdp('Emulation.setScriptExecutionDisabled', { value: true });
  await page.cdp('Page.navigate', { url: `${local}?estatica` });
  await page.wait(async () => (await page.cdp('DOM.getDocument')).root.documentURL === `${local}?estatica`, 'Sem JavaScript');
  await page.cdp('Emulation.setScriptExecutionDisabled', { value: false });
  assert.equal(await ev("[...document.querySelectorAll('main > section')].filter(x => x.getBoundingClientRect().height > 0).length"), 3);
  assert.equal(await ev("document.querySelector('nav')"), null);
  console.log('OK: HTTP sem violações da CSP e leitura em sequência sem JavaScript.');
} finally {
  await page?.close();
  await rm(folder, { recursive: true, force: true });
}
