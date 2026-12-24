// The instructions for an AI (docs/EEVL-LECTURE-AI.md) against the real editor: what they say that is accepted, fits or is refused.
import assert from 'node:assert/strict';
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { lectureAiGuide } from '../experiments/lecture-l2/ai-guide.js';
import { launchPage } from './lib/browser-page.mjs';

const repository = new URL('../', import.meta.url);
const artifacts = fileURLToPath(new URL('artifacts/', repository));
await mkdir(artifacts, { recursive: true });
const folder = await mkdtemp(join(artifacts, 'lecture-ai-'));
const apps = JSON.parse(await readFile(new URL('data/simulators.json', repository), 'utf8')).filter(app => app.status === 'available');
const guide = lectureAiGuide(await readFile(new URL('docs/EEVL-LECTURE-AI.md', repository), 'utf8'), apps);
const said = text => { assert.ok(guide.includes(text), `O guia mudou: ${text}`); return text; };
const row = name => {
  const line = guide.split('\n').find(item => item.startsWith(`| ${name}`));
  assert.ok(line, `O guia mudou: ${name}`);
  return line.split('|').map(item => item.trim());
};

const model = guide.slice(guide.indexOf('<!doctype html>'), guide.indexOf('</html>') + 8);
const wrap = (slides, sources = '') => `<!doctype html>
<html lang="pt-BR"><head><meta charset="utf-8"><title>T</title></head><body>
<main data-eevl-lecture-version="1" lang="pt-BR"><h1>T</h1>${slides}${sources}</main></body></html>`;
const at = (x, y, width, height) => `data-layout-x="${x}" data-layout-y="${y}" data-layout-width="${width}" data-layout-height="${height}" data-layout-layer="0"`;
const slide = (id, content, layout = '', title = 'Título') => `<section id="${id}"${layout && ` data-layout="${layout}"`}><h2>${title}</h2>${content}</section>`;
const textBox = (id, content, extra = '') => `<div data-role="text" id="${id}" ${extra}>${content}</div>`;
const form = (id, kind, place, content = '', extra = '') => `<div id="${id}" data-shape="${kind}" data-group="desenho-1" ${extra} ${place}>${content}</div>`;
const WORDS = 'a tensão no capacitor não muda de repente e por isso o circuito demora a responder a uma mudança brusca na entrada quanto maior a constante de tempo mais devagar a tensão chega ao valor final '.repeat(12);
const letters = count => WORDS.slice(0, count).trim();

const page = await launchPage({ shots: process.env.SHOTS });
try {
  const { ev } = page;
  await page.cdp('Page.setDownloadBehavior', { behavior: 'allow', downloadPath: folder });
  const status = () => ev("document.querySelector('#status').textContent");
  const start = async () => {
    await page.size(1366, 768);
    await page.navigate('/experiments/lecture-l2/');
    await page.wait(() => ev("document.querySelectorAll('#slide-list li').length === 1"), 'Editor');
    await ev("(() => { const x = document.querySelector('#language'); x.value = 'pt-BR'; x.dispatchEvent(new Event('change', { bubbles: true })); window.confirm = () => true; })()");
  };
  let serial = 0;
  /** Opens a lesson and returns its name, or the message of the editor when it is refused. */
  const open = async source => {
    const name = `aula-${++serial}.html`;
    const file = join(folder, name);
    await writeFile(file, source);
    await ev("document.querySelector('#status').dataset.error = ''");
    const { root } = await page.cdp('DOM.getDocument');
    const { nodeId } = await page.cdp('DOM.querySelector', { nodeId: root.nodeId, selector: '#lesson-file' });
    await page.cdp('DOM.setFileInputFiles', { nodeId, files: [file] });
    await page.wait(() => ev(`document.querySelector('#file-name').textContent === '${name}' || document.querySelector('#status').dataset.error === 'true'`), 'Aula');
    return await ev("document.querySelector('#status').dataset.error") === 'true' ? { error: await status() } : { name, file };
  };
  /** Saves the lesson and says what does not fit in each slide of the presentation. */
  const present = async source => {
    await start();
    const { name, file, error } = await open(source);
    assert.equal(error, undefined);
    await rm(file);
    await ev("document.querySelector('#save-lesson').click()");
    await page.wait(() => readFile(file, 'utf8').then(text => text.endsWith('</html>\n')), `Arquivo ${name}`);
    await page.cdp('Page.navigate', { url: pathToFileURL(file).href });
    await page.wait(() => ev("!!document.querySelector('.lecture-bar')"), 'Apresentação');
    const problems = [];
    const count = await ev("document.querySelectorAll('main > section').length");
    for (let index = 0; index < count; index++) {
      problems.push(...await ev(`(() => {
        const section = document.querySelectorAll('main > section')[${index}];
        const problems = [];
        const sheet = section.querySelector('.sheet');
        if (sheet.offsetHeight > 541) problems.push(section.id + ': altura ' + sheet.offsetHeight);
        for (const object of section.querySelectorAll('.stage-object:not(.object-ghost)')) {
          if (!object.offsetParent) continue;
          const body = object.querySelector('.object-content');
          const element = body.firstElementChild;
          const kind = element.dataset.shape;
          if (!kind) { if (body.scrollHeight > body.clientHeight + 1 || body.scrollWidth > body.clientWidth + 1) problems.push(element.id + ': ' + body.scrollHeight + ' em ' + body.clientHeight); continue; }
          const label = element.querySelector('.shape-label');
          if (!label?.textContent.trim()) continue;
          const range = document.createRange();
          range.selectNodeContents(label);
          const [text, box] = [range.getBoundingClientRect(), object.getBoundingClientRect()];
          const [x, y] = [text.width / box.width, text.height / box.height];
          if (kind === 'diamond' ? x + y > 1 : x > 1 || y > 1) problems.push(element.id + ': texto ' + x.toFixed(2) + ' × ' + y.toFixed(2));
        }
        return problems;
      })()`));
      await page.shot(`${name.slice(0, -5)}-${index + 1}`);
      await ev("document.querySelector('[data-next]').click()");
    }
    return problems;
  };

  assert.deepEqual(await present(model), []);
  assert.deepEqual(await ev(`[document.querySelectorAll('main > section').length, document.querySelector('#ideia-leitura a').textContent, document.querySelectorAll('code[data-math]:not([data-drawn])').length,
    [...document.querySelectorAll('main > section')].filter(section => !section.querySelector('[data-show="reading"], [data-layout="cover"]')).length]`), [6, '(1)', 0, 0]);
  console.log('OK: o modelo do guia abre no editor, cabe nos slides, tem leitura em cada um e numera a equação citada.');

  // The room of each kind of slide.
  const paragraph = count => `<p>${letters(count)}</p>`;
  const items = (count, size) => `<ul>${`<li>${letters(size)}</li>`.repeat(count)}</ul>`;
  const column = right => `data-area="content" ${at(right ? 449 : 0, 86, 425, 376)}`;
  said('45 letras em uma linha');
  said('Duas linhas de 45 letras');
  said('10 linhas de 80 letras ao todo, **ou** uma tabela com 6 linhas curtas, **ou** 11 linhas de código. Uma equação em destaque ocupa 3 linhas');
  said('350 letras, ou 9 itens curtos');
  said('Altura de 30 por linha, mais 12. Na largura 874, 80 letras por linha; na largura 425, 36');
  said('35 letras, contando o nome em negrito');
  const code = Array.from({ length: 11 }, (_, index) => `linha_${index} = ${'x'.repeat(40)}`).join('\n');
  const places = [[874, 80], [425, 36]].flatMap(([width, size]) => [1, 3, 6].map(lines => slide(`p-${width}-${lines}`, textBox(`t-${width}-${lines}`, paragraph(size * lines), at(0, 86, width, 30 * lines + 12)), 'title-only')));
  assert.deepEqual(await present(wrap([
    slide('capa', textBox('subtitulo', paragraph(90), `data-area="subtitle" ${at(87, 220, 700, 84)}`), 'cover', letters(45)),
    slide('texto', textBox('texto-1', paragraph(400)) + textBox('texto-2', items(5, 78))),
    slide('formula', textBox('formula-1', items(7, 78)) + textBox('formula-2', '<p><code data-math="display">H = \\frac{1}{1 + j\\omega RC}</code></p>')),
    slide('tabela', `<table id="tabela-1"><thead><tr><th scope="col">Grandeza</th><th scope="col">Valor</th></tr></thead><tbody>${'<tr><td>Resistência</td><td>1 kΩ</td></tr>'.repeat(6)}</tbody></table>`),
    slide('codigo', `<pre id="codigo-1"><code>${code}</code></pre>`),
    slide('colunas', textBox('coluna-1', paragraph(350), column(false)) + textBox('coluna-2', items(9, 25), column(true)), 'two-columns'),
    ...places,
    slide('caixa', form('caixa-1', 'box', at(0, 110, 220, 96), `<strong>${letters(13)}</strong><br>${letters(22)}`), 'title-only'),
    slide('titulo', textBox('titulo-1', '<p>x</p>'), '', letters(45)),
  ].join(''))), []);
  assert.equal(await ev("document.querySelector('#titulo .sheet-title').offsetHeight < 50"), true);
  console.log('OK: o que o guia diz que cabe em cada tipo de slide cabe na apresentação.');

  // The drawings, with the very numbers of the guide.
  const numbers = text => [...text.matchAll(/\d+/g)].map(([value]) => Number(value));
  const after = (text, name) => numbers(text.slice(text.indexOf(name) + name.length))[0];
  const inLine = [['Duas caixas em linha', 35, 220], ['Três caixas em linha', 35, 220], ['Quatro caixas em linha', 25, 172]].map(([name, size, expected], serial) => {
    const [, , boxes, arrows] = row(name);
    const [xs, width] = [numbers(boxes.split('largura')[0]), after(boxes, 'largura')];
    const [starts, length] = [numbers(arrows.split('largura')[0]), after(arrows, 'largura')];
    assert.equal(width, expected);
    assert.equal(starts.length, xs.length - 1);
    xs.forEach((x, index) => {
      assert.ok(x >= 0 && x + width <= 874, name);
      if (index) assert.ok(starts[index - 1] - (xs[index - 1] + width) >= 6 && x - (starts[index - 1] + length) >= 6, `${name}: folga das setas`);
    });
    return slide(`linha-${serial}`, [110, 290].flatMap((y, line) => [
      ...xs.map((x, index) => form(`caixa-${serial}-${line}-${index}`, 'box', at(x, y, width, 96), `<strong>${letters(10)}</strong><br>${letters(size - 10)}`)),
      ...starts.map((x, index) => form(`seta-${serial}-${line}-${index}`, 'arrow', at(x, y + 40, length, 16), '', 'aria-label="liga"')),
    ]).join(''), 'title-only');
  });
  const [, , steps, links] = row('Sequência vertical');
  const [x, width, height, ys] = [after(steps, '`x`'), after(steps, 'largura'), after(steps, 'altura'), numbers(steps.split('`y`')[1])];
  const [arrowX, arrowWidth, arrowHeight, arrowYs] = [after(links, '`x`'), after(links, 'largura'), after(links, 'altura'), numbers(links.split('`y`')[1].split('altura')[0])];
  assert.equal(arrowX + arrowWidth / 2, x + width / 2);
  assert.ok(ys.at(-1) + height <= 462 && arrowYs.every((y, index) => y - (ys[index] + height) >= 4 && ys[index + 1] - (y + arrowHeight) >= 4));
  said('em que só cabem 12 letras');
  said('Cabem 14 letras na seta de 174 e 5 na de 87');
  const sequence = slide('vertical', [
    ...ys.map((y, index) => form(`etapa-${index}`, index === 1 ? 'diamond' : 'box', at(x, y, width, height), index === 1 ? 'tensão maior' : letters(30))),
    ...arrowYs.map((y, index) => form(`desce-${index}`, 'arrow', at(arrowX, y, arrowWidth, arrowHeight), '', 'data-direction="down" aria-label="liga"')),
  ].join(''), 'title-only');
  const labels = slide('rotulos', [
    form('origem', 'ellipse', at(120, 110, 220, 96), 'Origem'), form('destino', 'parallelogram', at(534, 110, 220, 96), 'Destino'), form('ligacao', 'arrow', at(350, 150, 174, 16), '', 'aria-label="liga"'),
    textBox('rotulo-1', '<p>chave pública.</p>', `data-group="desenho-1" ${at(350, 110, 174, 40)}`), textBox('rotulo-2', '<p>5 bit</p>', at(230, 300, 87, 40)),
  ].join(''), 'title-only');
  assert.deepEqual(await present(wrap([...inLine, sequence, labels].join(''))), []);
  await page.cdp('Page.navigate', { url: `${await ev('location.href.split("#")[0]')}?mode=reading` });
  await page.wait(() => ev("document.documentElement.hasAttribute('data-lecture-reading')"), 'Leitura');
  assert.deepEqual(await ev("[...document.querySelectorAll('main > section')].map(section => section.querySelectorAll('.drawing').length)"), [1, 1, 1, 1, 1]);
  console.log('OK: os desenhos com as medidas do guia ficam no slide, com o texto dentro das formas, e viram uma figura na leitura.');

  // The block of the guide with a source.
  const source = /<p data-role="source"[^>]*><\/p>/.exec(guide)[0];
  const cite = said('<a data-ref="fonte-1" href="#fonte-1"></a>');
  assert.deepEqual(await present(wrap(slide('citacao', textBox('citacao-1', `<p>Conforme ${cite}.</p>`)).replace('<section', '<section data-section="parte-1" data-section-title="Nome da parte"'), source)), []);
  assert.deepEqual(await ev("[document.querySelector('#citacao-1').textContent.trim(), [...document.querySelectorAll('h2')].map(x => x.textContent)]"), ['Conforme [1].', ['Título', 'Referências']]);
  console.log('OK: uma fonte escrita como no guia é citada, e o editor cria a lista de referências.');

  // Common mistakes: the message is the one of the guide, and the place is counted from zero.
  await start();
  const good = slide('um', textBox('texto-1', '<p>x</p>')) + slide('dois', textBox('texto-2', '<p>x</p>'));
  const mistakes = [
    ['Elemento não aceito nesta posição', '<p id="texto-3">x</p>'], ['Elemento não aceito nesta posição', '<section id="x"></section>'],
    ['Atributo não aceito', textBox('texto-3', '<p>x</p>', 'class="x"')], ['Atributo não aceito', textBox('texto-3', '<p style="color: red">x</p>')],
    ['Identificador repetido', textBox('texto-1', '<p>x</p>')], ['Referência não encontrada', textBox('texto-3', '<p><a href="#nada">x</a></p>')],
    ['O texto de leitura é uma caixa de texto sem posição no slide', textBox('texto-3', '<p>x</p>', `data-show="reading" ${at(0, 0, 100, 100)}`)],
  ];
  for (const [message, content] of mistakes) {
    said(`| ${message} |`);
    const { error } = await open(wrap(good + slide('tres', textBox('certo', '<p>x</p>') + content)));
    assert.ok(error?.includes(message) && error.includes(said('aula.slides[2].objects[1]')), `${message}: ${error}`);
  }
  await page.shot('recusada');
  assert.equal(await ev("document.querySelectorAll('#slide-list li').length"), 1);
  console.log('OK: os erros comuns são recusados com a mensagem e o lugar que o guia explica, e a aula aberta não muda.');

  // The command of the More menu, on a phone too.
  await page.cdp('Page.bringToFront');
  await page.cdp('Emulation.setFocusEmulationEnabled', { enabled: true });
  for (const [width, mobile] of [[1366, false], [390, true]]) {
    await page.size(width, 800, mobile);
    await page.cdp('Browser.grantPermissions', { permissions: ['clipboardReadWrite', 'clipboardSanitizedWrite'] });
    await ev("navigator.clipboard.writeText('antes')");
    await ev("document.querySelector('#more-menu').click()");
    assert.equal(await ev("(() => { const { width, height } = document.querySelector('#ai-guide').getBoundingClientRect(); return width > 0 && height > 0; })()"), true);
    await page.shot(`menu-${width}`);
    await ev("document.querySelector('#ai-guide').click()");
    await page.wait(() => status().then(text => text.startsWith('Instruções copiadas')), 'Cópia');
    // The message of the copy before may still be there: what counts is what arrives in the clipboard.
    await page.wait(() => ev('navigator.clipboard.readText()').then(text => text !== 'antes'), 'Área de transferência');
    assert.equal((await ev('navigator.clipboard.readText()')).replace(/\r\n/g, '\n'), guide);
    await page.shot(`copiado-${width}`);
  }
  // Where the browser refuses, the same text comes as a file.
  await ev("Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { write: () => Promise.reject(new Error('não')) } }); document.querySelector('#ai-guide').click()");
  await page.wait(() => status().then(text => text.startsWith('O navegador não deixou copiar')), 'Arquivo');
  await page.wait(() => readFile(join(folder, 'instrucoes-ia-eevl-lecture.md'), 'utf8').then(text => text === guide), 'Instruções baixadas');
  // Without the site, the message says so.
  await ev("window.fetch = () => Promise.reject(new Error('sem rede')); document.querySelector('#ai-guide').click()");
  await page.wait(() => status().then(text => text.startsWith('Não foi possível carregar as instruções')), 'Aviso');
  console.log('OK: Instruções para IA copia o guia com o catálogo, também em tela de celular, ou baixa um arquivo.');

  assert.deepEqual(page.runtimeErrors.filter(text => !/favicon|logoEEVL\.svg|inline style/.test(text)), []);
} finally {
  await page.close();
  await rm(folder, { recursive: true, force: true });
}
