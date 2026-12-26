// State of an application in the address: the link of the compact view opens the ordinary page with the same values and results.
import assert from 'node:assert/strict';
import {readAppState} from '../assets/js/app-state.js';
import * as streaming from '../simulators/digital-communications/adaptive-streaming/model.js';
import * as dctModel from '../simulators/signal-processing/image-compression-dct/model.js';
import {launchPage} from './lib/browser-page.mjs';

const SANDBOX = 'allow-scripts allow-same-origin allow-forms allow-modals allow-downloads allow-popups allow-popups-to-escape-sandbox';
const set = (selector, value, type = 'input') => `(() => { const x = document.querySelector(${JSON.stringify(selector)}); if (${type === 'check'}) x.click(); else { x.value = ${JSON.stringify(value)}; x.dispatchEvent(new Event('${type}', {bubbles: true})); } })()`;
/** Chooses a block of the image. */
const pick = "(() => { const c = document.querySelector('#canvas-original'), b = c.getBoundingClientRect(); c.dispatchEvent(new MouseEvent('click', {bubbles: true, clientX: b.left + b.width * .7, clientY: b.top + b.height * .2})); })()";
const press = selector => `document.querySelector(${JSON.stringify(selector)}).click()`;
const apps = [
  {
    path: 'simulators/digital-communications/entropy-coding/index.html',
    results: ['#metrics', '#code-rows', '#stream', '#comparison-content'],
    cases: {
      texto: [set('#message', 'teoria da informação: “ação” & <b>π</b>')],
      fonte: [press('[data-preset="skewed"]'), set('[data-row="0"][data-field="probability"]', '3'), set('[data-row="1"][data-field="symbol"]', '<é'), press('#add-symbol'), set('#length', '730'), press('#new-realization')],
    },
    invalid: [set('#message', ''), set('#seed', '-4')], error: '#error-box',
  },
  {
    path: 'simulators/digital-communications/adaptive-streaming/index.html',
    results: ['#metrics-rows', '#trace-note', '#timeline-content', '#qoe-content'],
    cases: {
      movel: [press('[data-preset="mobile"]'), set('#mean-slider', '4.2'), press('input[name="show"][value="bba"]'), set('#segment', '6', 'change'), press('input[name="ladder"][value="fine"]')],
    },
    invalid: [set('#duration', '7')], error: '#error-box',
  },
  {
    path: 'simulators/digital-communications/digital-modulation/index.html',
    results: ['#constellation', '#m-ber', '#ber-chart', '#ber-table', '#sample-detail'],
    cases: {
      fase: [press('[data-preset="qam64Phase"]'), set('#ebn0-slider', '14.5'), press('#toggle-labels'), press('#toggle-compare'), press('#new-noise'), press('#sample-buttons button:nth-child(4)')],
    },
    invalid: [set('#symbols-input', '7')], error: '#error-box',
  },
  {
    path: 'simulators/signal-processing/image-compression-dct/index.html',
    results: ['#metrics', '#inspector-title', '#grid-levels', '#symbols'],
    cases: {
      bordas: [press('[data-preset="ringing"]'), set('#quality-slider', '37'), press('input[name="table"][value="uniform"]'), pick],
    },
    invalid: [set('#quality-number', '0')], error: '#error-box',
  },
];

const page = await launchPage({shots: process.env.SHOTS});
const {ev} = page;
const link = () => ev("document.querySelector('.lesson-parts a').href");
const decode = (id, model, address) => readAppState({id, version: 1, check: model.checkState}, new URL(address).hash);
const note = () => ev("document.querySelector('#app-state-note')?.textContent ?? null");
const ready = () => page.wait(() => ev("document.querySelector('h1')?.textContent.length > 3 && !!document.querySelector('.experiments [aria-pressed]')"), 'Aplicativo');
/** Everything that the reader sees of the values and of the results. The compact view may show the controls in another order. */
const seen = ({results}) => ev(`({
  form: [...document.querySelectorAll('#parameters :is(input, select, textarea)')].filter(x => x.type !== 'file' && !x.closest('[hidden]')).map(x => [x.id || x.name + x.value, /radio|checkbox/.test(x.type) ? x.checked : x.value].join(' = ')).sort(),
  preset: document.querySelector('.experiments [aria-pressed="true"]')?.dataset.preset ?? '',
  results: ${JSON.stringify(results)}.map(x => document.querySelector(x).textContent),
})`);
const settle = async () => { await page.sleep(450); };

try {
  await page.size(1100, 700);
  await page.navigate('/locales/es.json');
  await page.wait(() => ev("location.pathname === '/locales/es.json'"), 'Endereço do site');
  await ev("localStorage.setItem('eevl-language', 'pt-BR')");
  for (const app of apps) {
    const name = app.path.split('/').at(-2);
    for (const [label, steps] of Object.entries(app.cases)) {
      await page.navigate(`/${app.path}?lesson=1&lang=pt-BR&theme=light`);
      await page.wait(() => ev("!!document.querySelector('.lesson-parts a')?.hash"), `${name} compacto`);
      assert.equal(await ev("document.querySelector('.lesson-parts a').textContent"), 'Simulador completo ↗');
      const first = await link();
      for (const step of steps.slice(0, -1)) await ev(step);
      // The link is right in the same instant as the last change, with nothing to wait for.
      const address = await ev(`(${steps.at(-1)}, document.querySelector('.lesson-parts a').href)`);
      await settle();
      const before = await seen(app);
      const short = await link();
      assert.ok(short.length < address.length);
      assert.notEqual(address, first);
      assert.equal(new URL(address).search, '', 'nada vai na parte do endereço que chega ao servidor');
      await page.shot(`estado-${name}-${label}-compacto`);

      // A value that is not accepted changes neither the results nor the link.
      for (const step of app.invalid) await ev(step);
      await settle();
      assert.equal(await ev(`document.querySelector('${app.error}').hidden`), false);
      assert.equal(await link(), short);

      for (const url of [address, short]) {
        await page.navigate('/locales/es.json');
        await page.wait(() => ev("location.pathname === '/locales/es.json'"), 'Outra página');
        await page.cdp('Page.navigate', {url});
        await ready();
        await page.wait(note, `${name}: aviso`);
        await settle();
        assert.equal(await note(), 'Aberto com os valores que estavam na aula.');
        assert.deepEqual(await seen(app), before, `${name} ${label}`);
      }
      assert.equal(await ev("!!document.querySelector('.lesson-parts')"), false);
      await page.shot(`estado-${name}-${label}-completo`);

      // A reload opens the same values, and the note follows the language.
      await page.cdp('Page.reload');
      await page.sleep(300);
      await ready();
      await page.wait(note, `${name}: aviso`);
      await settle();
      assert.deepEqual(await seen(app), before, `${name} ${label}: recarga`);
      await ev("(() => { const x = document.querySelector('#language'); x.value = 'en'; x.dispatchEvent(new Event('change', {bubbles: true})); })()");
      await page.wait(() => note().then(value => value === 'Opened with the values that were in the lesson.'), 'Aviso em inglês');
      await ev("(() => { const x = document.querySelector('#language'); x.value = 'pt-BR'; x.dispatchEvent(new Event('change', {bubbles: true})); })()");
      await page.wait(() => note().then(value => value.startsWith('Aberto')), 'Aviso em português');
    }

    // Without a state there is no note. An address that is not accepted says so, and the page works with its first values.
    await page.navigate(`/${app.path}?x=1`);
    await ready();
    await settle();
    const initial = await seen(app);
    assert.equal(await note(), null);
    for (const [hash, text] of [['#lecture-state=1.AAAA', /não aceita/], ['#lecture-state=9.abc', /outra versão/]]) {
      await page.navigate(`/${app.path}?x=2${hash}`);
      await ready();
      await page.wait(note, `${name}: recusa`);
      await settle();
      assert.match(await note(), text);
      assert.deepEqual(await seen(app), initial);
    }
    console.log(`OK: ${name} abre a página completa com os valores, os resultados e o experimento do modo compacto; endereço inválido é recusado com aviso.`);
  }

  // An image that was sent stays in the lesson, and the page says so.
  const dct = apps.at(-1);
  await page.navigate(`/${dct.path}?lesson=1&lang=pt-BR&theme=light`);
  await page.wait(() => ev("!!document.querySelector('.lesson-parts a')?.hash"), 'DCT compacto');
  await ev(`(async () => { const c = document.createElement('canvas'); c.width = c.height = 64; const g = c.getContext('2d'); g.fillStyle = '#fff'; g.fillRect(0, 0, 64, 64); g.fillStyle = '#357'; g.fillRect(9, 5, 30, 41);
    const data = new DataTransfer(); data.items.add(new File([await new Promise(r => c.toBlob(r))], 'foto.png', {type: 'image/png'}));
    const x = document.querySelector('#upload'); x.files = data.files; x.dispatchEvent(new Event('change', {bubbles: true})); })()`);
  // The image is ready after the event of the file: the link follows it, without another action of the reader.
  const sent = await page.wait(() => ev("!document.querySelector('#custom-choice').hidden && document.querySelector('.lesson-parts a').href"), 'Imagem enviada');
  assert.equal((await decode('image-compression-dct', dctModel, sent)).image, 'custom');
  await page.cdp('Page.navigate', {url: sent});
  await ready();
  await page.wait(note, 'DCT completo');
  assert.deepEqual(await ev("[document.querySelector('#image-left').hidden, document.querySelector('#image-left').textContent, document.querySelector('#quality-number').value]"),
    [false, 'A imagem enviada na aula não vem junto. Para continuar com ela, envie-a de novo aqui.', '75']);
  await page.shot('estado-imagem-enviada');
  console.log('OK: a imagem enviada na aula não vai no endereço, e a página completa avisa.');

  // In a slide, a click and the keyboard open another tab, out of the sandbox, with the present state, even while the compression is held.
  const {identifier} = await page.cdp('Page.addScriptToEvaluateOnNewDocument', {source: `for (const name of ['CompressionStream', 'DecompressionStream']) {
    const Real = globalThis[name], free = new Promise(done => { globalThis['free' + name] = done; });
    globalThis[name] = class { constructor(format) {
      const gate = new TransformStream({async transform(chunk, controller) { await free; controller.enqueue(chunk); }});
      this.writable = gate.writable; this.readable = gate.readable.pipeThrough(new Real(format));
    } };
  }`});
  await page.navigate(`/locales/es.json`);
  await page.wait(() => ev("location.pathname === '/locales/es.json'"), 'Página da aula');
  await ev(`(() => { const f = document.createElement('iframe'); f.setAttribute('sandbox', '${SANDBOX}'); f.style.cssText = 'position:fixed;inset:0;width:874px;height:420px;background:#fff'; f.src = '/${apps[1].path}?lesson=1&lang=pt-BR&theme=light'; document.body.append(f); })()`);
  await page.wait(() => ev("!!document.querySelector('iframe').contentDocument.querySelector('.lesson-parts a')?.hash"), 'Quadro');
  const inside = expression => ev(`(document => ${expression})(document.querySelector('iframe').contentDocument)`);
  const opened = async known => {
    const found = await page.wait(async () => (await page.cdp('Target.getTargets')).targetInfos.find(item => item.type === 'page' && item.url.includes('#lecture-state=') && !known.includes(item.targetId)), 'Outra aba');
    assert.ok(found.url.includes(apps[1].path) && !found.url.includes('lesson=1'));
    return {id: found.targetId, state: await decode('adaptive-streaming', streaming, found.url)};
  };
  const [x, y] = await inside("(b => [b.left + b.width / 2, b.top + b.height / 2])(document.querySelector('.lesson-parts a').getBoundingClientRect())");
  await inside("document.querySelector('[data-preset=\"gapped\"]').click()");
  for (const type of ['mouseMoved', 'mousePressed', 'mouseReleased']) await page.cdp('Input.dispatchMouseEvent', {type, x, y, button: type === 'mouseMoved' ? 'none' : 'left', clickCount: 1});
  const clicked = await opened([]);
  assert.deepEqual([clicked.state.ladder, clicked.state.preset], ['gapped', 'gapped']);
  await page.cdp('Page.bringToFront');
  await inside("(document.querySelector('.lesson-parts a').focus(), (box => { box.value = '7.5'; box.dispatchEvent(new Event('input', {bubbles: true})); })(document.querySelector('#mean-slider')))");
  for (const type of ['keyDown', 'keyUp']) await page.cdp('Input.dispatchKeyEvent', {type, key: 'Enter', code: 'Enter', windowsVirtualKeyCode: 13, ...(type === 'keyDown' ? {text: '\r'} : {})});
  const typed = await opened([clicked.id]);
  assert.equal(typed.state.meanMbps, 7.5);
  // Two changes and then the compression of both: the link keeps the last one.
  const held = await inside("document.querySelector('.lesson-parts a').href");
  assert.match(held, /#lecture-state=0\./);
  await ev("document.querySelector('iframe').contentWindow.freeCompressionStream()");
  const freed = await page.wait(() => inside("(href => href.includes('#lecture-state=1.') && href)(document.querySelector('.lesson-parts a').href)"), 'Forma curta');
  assert.deepEqual(await decode('adaptive-streaming', streaming, freed), typed.state);
  assert.equal(await inside("document.location.search.includes('lesson=1')"), true, 'o slide continua com o aplicativo');
  console.log('OK: no slide, o clique e o teclado abrem outra aba com o estado atual, sem esperar a compactação, e a aula continua como estava.');

  // Two addresses in a row: the first one, that takes longer to read, does not come over the second.
  const second = `#lecture-state=0.${Buffer.from(JSON.stringify({app: 'adaptive-streaming', version: 1, state: {...typed.state, meanMbps: 1.5}})).toString('base64url')}`;
  await page.navigate(`/${apps[1].path}`);
  await ready();
  await ev(`(() => { location.hash = ${JSON.stringify(new URL(freed).hash)}; setTimeout(() => { location.hash = ${JSON.stringify(second)}; }, 50); })()`);
  await page.wait(() => ev("document.querySelector('#mean-number').value === '1.5'"), 'Segundo endereço');
  await ev('freeDecompressionStream()');
  await settle();
  assert.equal(await ev("document.querySelector('#mean-number').value"), '1.5');
  await page.cdp('Page.removeScriptToEvaluateOnNewDocument', {identifier});
  // The address loses its state: the values stay, and the note about them leaves.
  assert.ok(await note());
  await ev("location.hash = '#main'");
  await page.wait(async () => await note() === null, 'Aviso retirado');
  assert.equal(await ev("document.querySelector('#mean-number').value"), '1.5');
  await ev(`location.hash = ${JSON.stringify(second)}`);
  await page.wait(note, 'Aviso de volta');
  console.log('OK: com dois endereços seguidos, vale o último, mesmo que o primeiro demore mais, e o aviso sai quando o endereço deixa de ter valores.');

  // The page of the DCT writes the refused quality in the console.
  assert.deepEqual(page.runtimeErrors.filter(message => !/favicon\.ico|^RangeError: QUALITY/.test(message)), []);
} finally { await page.close(); }
