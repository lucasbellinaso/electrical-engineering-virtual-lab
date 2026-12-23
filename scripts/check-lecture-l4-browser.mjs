import assert from 'node:assert/strict';
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { launchPage } from './lib/browser-page.mjs';

const artifacts = fileURLToPath(new URL('../artifacts/', import.meta.url));
await mkdir(artifacts, { recursive: true });
const folder = await mkdtemp(join(artifacts, 'lecture-l4-'));
// EDITOR_FILE checks the single-file editor of build-lecture-l2-offline.mjs instead of the served one.
const single = process.env.EDITOR_FILE ? pathToFileURL(process.env.EDITOR_FILE).href + '?example=sistemas-arquivos' : null;
let page;
try {
  page = await launchPage({ shots: process.env.SHOTS });
  const { ev } = page;
  await page.size(1440, 940);
  await page.cdp('Page.setDownloadBehavior', { behavior: 'allow', downloadPath: folder });
  const editor = async () => {
    if (single) await page.cdp('Page.navigate', { url: single });
    else await page.navigate('/experiments/lecture-l2/?example=sistemas-arquivos');
    await page.wait(() => ev("document.querySelectorAll('#slide-list li').length === 3"), 'Editor');
    await ev("(() => { const x = document.querySelector('#language'); x.value = 'pt-BR'; x.dispatchEvent(new Event('change', { bubbles: true })); })()");
  };
  const click = selector => ev(`document.querySelector(${JSON.stringify(selector)}).click()`);
  const field = name => `[data-field="${name}"]`;
  const set = (selector, value, type = 'input') => ev(`(() => {
    const input = document.querySelector(${JSON.stringify(selector)});
    input.value = ${JSON.stringify(value)};
    input.dispatchEvent(new Event(${JSON.stringify(type)}, { bubbles: true }));
  })()`);
  const setFile = async (selector, file) => {
    const { root } = await page.cdp('DOM.getDocument');
    const { nodeId } = await page.cdp('DOM.querySelector', { nodeId: root.nodeId, selector });
    await page.cdp('DOM.setFileInputFiles', { nodeId, files: [file] });
  };
  const html = selector => ev(`document.querySelector(${JSON.stringify(selector)}).innerHTML`);
  const drawn = (selector, count) => page.wait(() => ev(`document.querySelectorAll(${JSON.stringify(`${selector} code[data-drawn] > svg path`)}).length > 0
    && document.querySelectorAll(${JSON.stringify(`${selector} code[data-math][data-drawn]`)}).length === ${count}`), `${count} equações desenhadas em ${selector}`);

  await editor();
  await click('#new-lesson');
  await click('#add-text');
  await set(field('text-1'), 'constante de tempo');
  await ev(`document.querySelector('${field('text-1')}').setSelectionRange(0, 9)`);
  await click('[data-format="strong"]');
  assert.equal(await html('[data-object="texto-1"] p'), '<strong>constante</strong> de tempo');
  await set(field('text-1'), '**Ganho** de H~2~O com $\\tau = RC$ e [guia](https://example.com/a).\n<img src=x onerror="window.hacked=1">');
  await drawn('[data-object="texto-1"]', 1);
  assert.equal(await ev("document.querySelector('[data-object=\"texto-1\"] sub').textContent"), '2');
  assert.equal(await ev("document.querySelector('#blocks img') === null && window.hacked === undefined"), true);
  await ev(`(() => { const x = document.querySelector('${field('text-1')}'); x.focus(); x.setSelectionRange(2, 7); })()`);
  await page.cdp('Input.dispatchKeyEvent', { type: 'keyDown', key: 'i', code: 'KeyI', windowsVirtualKeyCode: 73, modifiers: 2 });
  await page.cdp('Input.dispatchKeyEvent', { type: 'keyUp', key: 'i', code: 'KeyI', windowsVirtualKeyCode: 73, modifiers: 2 });
  assert.match(await html('[data-object="texto-1"] p'), /^<strong><em>Ganho<\/em><\/strong> de/);
  await click('#undo');
  assert.match(await html('[data-object="texto-1"] p'), /^<strong>Ganho<\/strong> de/);

  await click('#add-text');
  await set(field('kind'), 'ul', 'change');
  await set(field('text-1'), '- primeiro\n- *segundo*\n- $x^2$');
  await drawn('[data-object="texto-2"]', 1);
  assert.equal(await ev("document.querySelectorAll('[data-object=\"texto-2\"] ul > li').length"), 3);
  console.log('OK: formatação por botões, atalho e Markdown, listas e HTML mostrado como texto.');

  await click('#add-equation');
  await drawn('[data-object="equacao-1"]', 1);
  await set(field('text-1'), '$$\\frac{V_s}{R}\\left(1 - e^{-t/\\tau}\\right$$');
  await page.wait(() => ev("!document.querySelector('.math-error').hidden && document.querySelector('[data-object=\"equacao-1\"] [data-math-error]') !== null"), 'Aviso de equação inválida');
  const matrix = '$$\\begin{bmatrix} \\dot V_1 \\\\ \\dot V_2 \\end{bmatrix} = \\sqrt{\\frac{L}{C}}\\sum_{k=1}^{n} \\int_0^T i_k\\,\\mathrm{d}t$$';
  await set(field('text-1'), matrix);
  await drawn('[data-object="equacao-1"]', 1);
  assert.equal(await ev("document.querySelector('.math-error').hidden"), true);
  await click('#theme');
  await set('#theme-base', 'board', 'change');
  await drawn('[data-object="equacao-1"]', 1);
  const colors = () => ev(`(() => { const x = document.querySelector('code[data-math="display"] path'); return [getComputedStyle(x).fill, getComputedStyle(x.closest('.sheet')).color]; })()`);
  const [ink, text] = await colors();
  assert.equal(ink, text);
  // A moved equation: its invisible copy keeps the same space.
  await click('[data-object="equacao-1"]');
  await set(field('y'), '260', 'change');
  await drawn('#blocks', 4);
  assert.equal(await ev("[...document.querySelectorAll('#blocks svg')].every(x => !x.hasAttribute('style') || !/fill|color/.test(x.getAttribute('style')))"), true);
  const size = () => ev(`[...document.querySelectorAll('section:not([hidden]) .sheet, #sheet')].flatMap(sheet => {
    const scale = sheet.getBoundingClientRect().width / 960, origin = sheet.getBoundingClientRect();
    return [...sheet.querySelectorAll('svg')].flatMap(x => { const r = x.getBoundingClientRect(); return [(r.x - origin.x) / scale, (r.y - origin.y) / scale, r.width / scale, r.height / scale]; });
  })`);
  const inEditor = await size();
  await page.shot('l4-editor');
  await click('#save-lesson');
  const file = join(folder, 'aula.html');
  const saved = await page.wait(() => readFile(file, 'utf8'), 'Aula salva');
  assert.ok(saved.includes(matrix.slice(2, -2).replaceAll('&', '&amp;')));
  assert.equal(saved.match(/<svg [^>]*data-math=/g).length, 3);
  assert.doesNotMatch(saved, /katex|<img|foreignObject/i);
  console.log(`OK: equações no palco, erro indicado, cor do tema e arquivo de ${Math.round(saved.length / 1024)} KB sem KaTeX.`);

  await page.cdp('Network.enable');
  await page.cdp('Network.emulateNetworkConditions', { offline: true, latency: 0, downloadThroughput: -1, uploadThroughput: -1 });
  const open = async path => {
    await page.cdp('Page.navigate', { url: pathToFileURL(path).href });
    await page.wait(() => ev(`location.pathname.endsWith(${JSON.stringify(path.split(/[\\/]/).at(-1))}) && !!document.querySelector('.lecture-bar')`), 'Apresentação');
  };
  await open(file);
  await drawn('main', 4);
  const inPlayer = await size();
  assert.equal(inPlayer.length, inEditor.length);
  inPlayer.forEach((value, index) => assert.ok(Math.abs(value - inEditor[index]) <= 1, `Equação no arquivo: ${value} e ${inEditor[index]}`));
  assert.deepEqual(await ev("(() => { const x = document.querySelector('main a'); return [x.href, x.target, x.rel]; })()"), ['https://example.com/a', '_blank', 'noopener']);
  assert.equal(await ev("document.querySelector('main code[data-math=inline] svg').getAttribute('role') + document.querySelector('main code[data-math=inline] svg').getAttribute('aria-label')"), 'img\\tau = RC');
  assert.deepEqual(await colors().then(([a, b]) => a === b), true);
  await page.shot('l4-aula');

  // An assistant changes the LaTeX in the markup: no stale drawing, and the editor draws it again.
  const edited = join(folder, 'editada.html');
  await writeFile(edited, saved.replace('>\\tau = RC<', '>\\tau = L/R<'));
  await open(edited);
  assert.equal(await ev("document.querySelector('main code[data-math=inline]:not([data-drawn])').textContent"), '\\tau = L/R');
  await page.cdp('Network.emulateNetworkConditions', { offline: false, latency: 0, downloadThroughput: -1, uploadThroughput: -1 });
  await editor();
  await setFile('#lesson-file', edited);
  await page.wait(() => ev("document.querySelector('[data-object=\"texto-1\"] svg')?.getAttribute('aria-label') === '\\\\tau = L/R'"), 'Equação redesenhada');
  await click('[data-object="texto-1"]');
  assert.match(await ev(`document.querySelector('${field('text-1')}').value`), /com \$\\tau = L\/R\$ e \[guia\]\(https:\/\/example\.com\/a\)\.\n<img/);
  assert.equal(await ev("document.querySelector('#dirty-state').textContent"), 'Sem alterações');
  assert.deepEqual(page.runtimeErrors.filter(text => !text.includes('favicon.ico')), []);
  console.log('OK: aula offline com equações iguais às do editor, links em nova aba e LaTeX preservado após edição externa.');
} finally {
  await page?.close();
  await rm(folder, { recursive: true, force: true });
}
