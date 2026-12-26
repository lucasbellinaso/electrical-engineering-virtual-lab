// Applications inside the file of a lesson: the choice in the editor, the saved file without internet, and the same results as on the site.
import assert from 'node:assert/strict';
import { mkdir, mkdtemp, readdir, readFile, rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { EEVL_SITE } from '../assets/js/lecture/app.js';
import { launchPage } from './lib/browser-page.mjs';

const repository = new URL('../', import.meta.url);
const artifacts = fileURLToPath(new URL('artifacts/', repository));
await mkdir(artifacts, { recursive: true });
const folder = await mkdtemp(join(artifacts, 'lecture-embedded-'));
const downloads = join(folder, 'downloads');
await mkdir(downloads);
const apps = JSON.parse(await readFile(new URL('data/simulators.json', repository), 'utf8')).filter(app => app.lessonFile);
/** What the reader does in each application, besides the presets. The last one is not accepted. */
const set = (selector, value) => `(() => { const x = document.querySelector(${JSON.stringify(selector)}); x.value = ${JSON.stringify(value)}; x.dispatchEvent(new Event('input', { bubbles: true })); })()`;
const press = selector => `document.querySelector(${JSON.stringify(selector)}).click()`;
const STEPS = {
  'entropy-coding': { changes: [set('#message', 'teoria da informação: “ação” & <b>π</b>'), `${press('[data-preset="skewed"]')}, ${press('#add-symbol')}, ${press('#new-realization')}`], invalid: set('#seed', '-4'), error: '#error-box', download: { button: '#export-csv', file: 'eevl-entropy-coding.csv', content: /^\uFEFF?# EEVL entropy coding\n[\s\S]*codeword,length\n[\s\S]*\n/ } },
  'adaptive-streaming': { changes: [set('#mean-slider', '4.2'), `${press('input[name="show"][value="bba"]')}, ${press('input[name="ladder"][value="fine"]')}`], invalid: set('#duration', '7'), error: '#error-box' },
  'digital-modulation': {
    changes: [set('#ebn0-slider', '5.5'), `${press('#toggle-compare')}, ${press('#toggle-boundaries')}`, `${set('#phase-input', '-12.5')}, ${press('#new-noise')}`, press('#sample-buttons button:nth-child(4)'), press('input[value="8-PSK"]'), `${press('#iq-adjust')}, ${press('#ber-adjust')}`],
    invalid: set('#symbols-input', '7'), error: '#error-box', download: { button: '#export-csv', file: 'eevl-qpsk-awgn.csv', content: /^modulation,ebN0_dB,[^\n]*\n(QPSK,[^\n]*\n){12}QPSK,24,[^\n]*$/ },
  },
  'image-compression-dct': {
    changes: [set('#quality-slider', '37'), press('input[name="table"][value="uniform"]'),
      "(() => { const c = document.querySelector('#canvas-original'); document.querySelectorAll('[data-part]').forEach(x => { x.hidden = false; }); const b = c.getBoundingClientRect(); c.dispatchEvent(new MouseEvent('click', { bubbles: true, clientX: b.left + b.width * .7, clientY: b.top + b.height * .2 })); })()",
      // An image of the reader, of a single colour: it comes back without error, and the curve has no point.
      `(async () => { const c = document.createElement('canvas'); c.width = c.height = 64; const g = c.getContext('2d'); g.fillStyle = '#808080'; g.fillRect(0, 0, 64, 64); const data = new DataTransfer();
        data.items.add(new File([await new Promise(done => c.toBlob(done))], 'cinza.png', { type: 'image/png' })); const x = document.querySelector('#upload'); x.files = data.files; x.dispatchEvent(new Event('change', { bubbles: true })); })()`],
    invalid: set('#quality-number', '0'), error: '#error-box', logs: /^RangeError: QUALITY/, busy: 'Calculando a curva' },
};
const LIMIT = 240; // KB that an application may add to the lesson

let page;
try {
  page = await launchPage({ shots: process.env.SHOTS });
  const { ev } = page;
  await page.size(1366, 768);
  await page.cdp('Page.setDownloadBehavior', { behavior: 'allow', downloadPath: downloads });
  const click = selector => ev(press(selector));
  const status = () => ev("document.querySelector('#status').textContent");
  const editor = async (language = 'pt-BR') => {
    await page.navigate('/locales/es.json');
    await page.wait(() => ev("location.pathname === '/locales/es.json'"), 'Outra página');
    await page.navigate('/experiments/lecture-l2/');
    await page.wait(() => ev("document.querySelectorAll('#slide-list li').length === 1 && !!document.querySelector('#add-app .tool-icon')"), 'Editor');
    await ev(`(() => { window.confirm = () => true; const x = document.querySelector('#language'); x.value = '${language}'; x.dispatchEvent(new Event('change', { bubbles: true })); document.querySelector('#new-lesson').click(); })()`);
  };
  const add = async id => {
    await click('#add-app');
    await page.wait(() => ev("document.querySelector('#app-dialog').open"), 'Galeria');
    await click(`.app-choice[data-id="${id}"]`);
    await page.wait(() => ev("!!document.querySelector('[data-app-inside]') && !document.querySelector('#app-dialog').open"), 'Propriedades');
  };
  const offered = () => ev("!document.querySelector('[data-app-inside]').closest('label').hidden");
  /**
   * The text of a file that the page gave, which leaves the folder. While a download goes on, the browser puts other names there, and an
   * empty file in the place of the final one: only the file with its own name and content counts.
   */
  const downloaded = async (name, content) => {
    const file = join(downloads, name);
    let text = '';
    try {
      await page.wait(async () => { text = await readFile(file, 'utf8'); return content.test(text); }, `Arquivo ${name}`);
    } catch (error) { throw new Error(`${error.message}\nNa pasta: ${(await readdir(downloads)).join(', ') || 'nada'}`); }
    await rm(file);
    return text;
  };
  const save = async name => {
    const file = await ev("document.querySelector('#file-name').textContent");
    await click('#save-lesson');
    const html = await downloaded(file, /^<!doctype html>[\s\S]*<\/html>\s*$/i);
    const path = join(folder, name);
    await writeFile(path, html);
    return { path, html };
  };
  const open = async path => {
    const { root } = await page.cdp('DOM.getDocument');
    const { nodeId } = await page.cdp('DOM.querySelector', { nodeId: root.nodeId, selector: '#lesson-file' });
    await page.cdp('DOM.setFileInputFiles', { nodeId, files: [path] });
  };
  const policy = html => /Content-Security-Policy" content="([^"]+)"/.exec(html)[1];
  const packages = html => [...html.matchAll(/<template data-eevl-lecture-app="([^"]+)"/g)].map(match => match[1]);
  const offline = on => page.cdp('Network.emulateNetworkConditions', { offline: on, latency: 0, downloadThroughput: on ? 0 : -1, uploadThroughput: on ? 0 : -1 });
  /** The lesson as the student opens it: a file, with no internet. */
  const present = async path => {
    await page.cdp('Page.navigate', { url: pathToFileURL(path).href });
    await page.wait(() => ev("document.querySelector('[data-app]')?.dataset.appState === 'open'"), 'Aplicativo aberto');
    const frame = await page.frame();
    await page.wait(() => frame.ev("document.querySelectorAll('.lesson-parts button').length > 0"), 'Aplicativo pronto');
    return frame;
  };
  /** All that the application shows, in every part: texts, values, colours given by the code, geometry of the charts and images. Without the equations, which are drawings in the lesson, and the authors, that a slide does not show. */
  const texts = target => target.ev(`(() => { const main = document.querySelector('main').cloneNode(true); main.querySelectorAll('.katex, .lesson-equation').forEach(x => x.replaceWith('∎')); main.querySelector('.simulator-authors')?.remove(); return main.textContent.replace(/\\s+/g, ' ')
    + [...document.querySelectorAll('main :is(input, textarea, select)')].map(x => x.type === 'radio' || x.type === 'checkbox' ? x.checked : x.value).join('|')
    + [...document.querySelectorAll('main [style]:not(.katex *)')].map(x => x.getAttribute('style')).join('|')
    + [...document.querySelectorAll('main svg:not(.lesson-equation, .katex *) :not(.lesson-equation, .lesson-equation *, .katex *)')].flatMap(x => ['d', 'x', 'y', 'cx', 'cy', 'width', 'height', 'transform'].filter(name => x.hasAttribute(name)).map(name => x.getAttribute(name))).join(' ')
    + [...document.querySelectorAll('main canvas')].map(x => x.toDataURL()).join('|'); })()`);
  /** After what the application does on its own, as a longer calculation. */
  const settled = async (target, busy) => {
    let last = '', now;
    for (let turn = 0; turn < 60; turn++) {
      await page.sleep(200);
      now = await texts(target);
      if (now === last && !(busy && now.includes(busy))) return now;
      last = now;
    }
    throw new Error('O aplicativo não parou de mudar.');
  };

  await page.cdp('Network.enable');
  for (const app of apps) {
    const { changes, invalid, error, download, logs, busy } = STEPS[app.id];
    await editor();
    await add(app.id);
    await page.wait(offered, 'Opção de guardar na aula');
    assert.equal(await ev("document.querySelector('[data-app-inside]').checked"), false, 'o padrão continua a ser o site');
    await click('[data-app-inside]');
    const size = Number(await page.wait(() => ev("/(\\d+) KB/.exec(document.querySelector('.inspector').textContent)?.[1]"), 'Tamanho'));
    assert.match(await ev("document.querySelector('#blocks [data-app]').dataset.hint"), /sem internet$/);
    assert.ok(size > 20 && size < LIMIT, `${app.id}: ${size} KB`);
    await page.shot(`embutido-${app.id}-editor`);
    // The full view does not go in the lesson: the choice leaves with the compact one, and undo brings both back.
    await click('[data-app-compact]');
    await page.wait(async () => !await offered(), 'Página inteira');
    await click('#undo');
    await page.wait(() => ev("document.querySelector('[data-app-inside]')?.checked && !document.querySelector('[data-app-inside]').closest('label').hidden"), 'Desfazer');

    const { path, html } = await save(`${app.id}.html`);
    assert.match(await status(), /^(Salvo|HTML gerado)/);
    const [element] = /<div data-app="[^>]*><a [^>]*>/.exec(html);
    for (const part of [`data-app="${app.id}"`, 'data-app-view="compact"', 'data-app-from="lesson"', `href="${EEVL_SITE}${app.path}"`]) assert.ok(element.includes(part), element);
    assert.deepEqual(packages(html), [app.id]);
    assert.doesNotMatch(policy(html), /https?:|unsafe|\*/, 'a aula não alcança nenhum site');
    assert.ok(!/katex\.|@font-face/i.test(html), 'sem a biblioteca de equações nem fontes');

    // The same as on the site, in every preset, after changes and with a value that is not accepted.
    const sequence = [...await (async () => {
      await page.navigate(`/${app.path}?lesson=1&lang=pt-BR&theme=light`);
      await page.wait(() => ev("document.querySelectorAll('.lesson-parts button').length > 0"), 'Site');
      return ev("[...document.querySelectorAll('[data-preset]')].map(x => x.dataset.preset)");
    })().then(presets => presets.map(name => press(`[data-preset="${name}"]`))), ...changes, invalid];
    const results = async target => {
      const all = [];
      for (const step of sequence) { await target.ev(step); all.push(await settled(target, busy)); }
      return all;
    };
    const equations = target => target.ev("document.querySelectorAll('main :is(.katex, .lesson-equation)').length");
    const expected = await results(page);
    const drawn = await equations(page);
    assert.equal(await ev(`document.querySelector('${error}').hidden`), false);

    await offline(true);
    page.runtimeErrors.length = 0;
    const frame = await present(path);
    await page.shot(`embutido-${app.id}-aula`);
    for (const [index, result] of (await results(frame)).entries()) {
      const at = [...result].findIndex((character, place) => character !== expected[index][place]);
      assert.ok(result === expected[index], `${sequence[index]}\n${result.slice(Math.max(0, at - 80), at + 80)}\n${expected[index].slice(Math.max(0, at - 80), at + 80)}`);
      assert.ok(!/NaN|undefined/.test(result.split('data:image')[0]), sequence[index]);
    }
    assert.equal(await equations(frame), drawn);
    assert.equal(await frame.ev("document.querySelectorAll('.lesson-equation-missing').length"), 0);
    // Each equation has the size of its drawing, whatever the rules of the application for its own drawings are.
    const sizes = await frame.ev(`(() => { document.querySelectorAll('[data-part]').forEach(x => { x.hidden = false; }); return [...document.querySelectorAll('svg.lesson-equation')].filter(x => x.getClientRects().length)
      .map(x => { const b = x.getBoundingClientRect(), v = x.viewBox.baseVal, s = x.closest('foreignObject') ? b.width / v.width / parseFloat(getComputedStyle(x).fontSize) : 0; return [b.width / b.height / (v.width / v.height), b.height, s]; }); })()`);
    assert.ok(sizes.length > 5);
    for (const [ratio, height] of sizes) assert.ok(Math.abs(ratio - 1) < .02 && height > 4 && height < 130, `${ratio} ${height}`);
    assert.deepEqual(page.runtimeErrors.filter(message => !logs?.test(message)), []);
    console.log(`OK: ${app.id} vai dentro da aula, com ${size} KB, e dá sem internet os mesmos resultados do site em ${sequence.length} situações.`);

    // Apart from the lesson: it neither reads nor changes it.
    assert.equal(await ev("document.querySelector('.app-frame').contentDocument"), null);
    assert.deepEqual(await frame.ev("[() => parent.document.title, () => localStorage.length, () => { top.location = 'https://example.com/'; }].map(action => { try { action(); return 'ok'; } catch (error) { return error.name; } })"), ['SecurityError', 'SecurityError', 'SecurityError']);
    page.runtimeErrors.length = 0;
    if (download) {
      await frame.ev(press('[data-preset]'));
      await page.sleep(300);
      await frame.ev(press(download.button));
      await downloaded(download.file, download.content);
    }
    // The link goes to the site, with the values that are on the slide.
    const address = await frame.ev("document.querySelector('.lesson-parts a').href");
    assert.ok(address.startsWith(`${EEVL_SITE}${app.path}#lecture-state=`), address);
    assert.equal(await frame.ev("[...document.querySelectorAll('main a')].every(a => a.href.startsWith('https://') && a.target === '_blank')"), true);
    await page.navigate('/locales/es.json');
    await offline(false);
    await page.navigate(`/${app.path}${new URL(address).hash}`);
    await page.wait(() => ev("document.querySelector('#app-state-note')?.textContent.startsWith('Aberto')"), 'Página completa');
    console.log(`OK: ${app.id} fica separado da aula${download ? ', baixa o seu arquivo' : ''} e leva os valores para a página completa.`);

    // On paper the application is as it was left, and the lesson opens again in the editor with the same choice.
    await present(path);
    const { data } = await page.cdp('Page.printToPDF', { preferCSSPageSize: true, printBackground: true });
    assert.ok(data.length > 60000, `${data.length}`);
    await editor();
    await open(path);
    await page.wait(() => ev("!!document.querySelector('#blocks [data-app]')"), 'Aula reaberta');
    const again = await save(`${app.id}-2.html`);
    assert.ok(again.html === html, 'a aula salva de novo mudou');
    console.log(`OK: ${app.id} sai na impressão, e a aula reaberta e salva de novo é o mesmo arquivo.`);
  }

  // One package for the same application twice, in the language and with the light or dark background of the lesson.
  const [app] = apps;
  await editor('es');
  for (const slide of [1, 2]) {
    if (slide > 1) await click('#add-slide');
    await add(app.id);
    await page.wait(offered, 'Opção de guardar na aula');
    await click('[data-app-inside]');
    await page.wait(() => ev("document.querySelector('[data-app-inside]')?.checked"), 'Guardado');
  }
  const twice = await save('duas.html');
  assert.deepEqual(packages(twice.html), [app.id]);
  assert.equal(twice.html.match(/data-app-from="lesson"/g).length, 2);
  const spanish = await present(twice.path);
  assert.equal(await spanish.ev("document.querySelector('.lesson-parts a').textContent"), 'Simulador completo ↗');
  assert.equal(await spanish.ev('document.documentElement.lang'), 'es');
  assert.equal(await spanish.ev("document.querySelector('.lesson-equation-missing')"), null);
  assert.equal(await spanish.ev('document.documentElement.dataset.theme'), 'light');
  await ev("document.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true }))");
  await page.wait(() => ev("[...document.querySelectorAll('[data-app]')].every(x => x.dataset.appState === 'open')"), 'Os dois abertos');
  const board = join(folder, 'quadro.html');
  await writeFile(board, twice.html.replace('<main ', '<main data-theme-base="board" '));
  await editor();
  await open(board);
  await page.wait(() => ev("document.querySelectorAll('#slide-list li').length === 2"), 'Aula escura');
  const dark = await present((await save('escura.html')).path);
  assert.equal(await dark.ev('document.documentElement.dataset.theme'), 'dark');
  await page.shot('embutido-escuro');
  console.log('OK: a aula com o aplicativo em dois slides leva um só pacote, no idioma e com o fundo da aula.');

  // Without the package, the lesson is saved, says so, and the application opens from the site.
  await editor();
  await page.cdp('Network.setBlockedURLs', { urls: ['*/data/lecture-apps/*'] });
  await add(app.id);
  await page.wait(offered, 'Opção de guardar na aula');
  await click('[data-app-inside]');
  await page.wait(() => ev("/Não foi possível carregar/.test(document.querySelector('.inspector').textContent)"), 'Aviso nas propriedades');
  const without = await save('sem-pacote.html');
  assert.match(await status(), new RegExp(`sem guardar nela: ${app.title['pt-BR']}`));
  assert.deepEqual(packages(without.html), []);
  assert.ok(policy(without.html).includes(`frame-src ${EEVL_SITE}`));
  assert.ok(without.html.includes('data-app-from="lesson"'));
  // It works again as soon as the site answers.
  await page.cdp('Network.setBlockedURLs', { urls: [] });
  const back = await save('com-pacote.html');
  assert.deepEqual(packages(back.html), [app.id]);
  console.log('OK: sem o pacote, a aula é salva com aviso e o aplicativo abre do site; a gravação seguinte tenta de novo.');
} catch (error) {
  // In GitHub the reason goes with the result, for who cannot open the log.
  if (process.env.GITHUB_ACTIONS) console.log(`::error::${String(error.stack).slice(0, 1500).replaceAll('%', '%25').replaceAll('\r', '%0D').replaceAll('\n', '%0A')}`);
  throw error;
} finally {
  await page?.close();
  await rm(folder, { recursive: true, force: true });
}
