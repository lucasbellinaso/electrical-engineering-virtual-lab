import assert from 'node:assert/strict';
import { launchPage } from './lib/browser-page.mjs';

const page = await launchPage();
try {
  await page.navigate('/experiments/lecture-l1/sistemas-arquivos.html');
  await page.wait(() => page.ev("!!document.querySelector('main[data-eevl-lecture-version]')"), 'Aula nativa L1');
  const result = await page.ev(`(async () => {
    const { parseLectureHtml } = await import('/assets/js/lecture/html.js');
    const { serializeLecture } = await import('/assets/js/lecture/document.js');
    const source = await (await fetch(location.href)).text();
    const before = parseLectureHtml(source);
    const exampleCanonical = serializeLecture(before) === source;
    const initialCode = before.slides[1].objects.filter(x => x.content.tag === 'pre').map(x => x.content);
    const find = (lesson, id) => lesson.slides.flatMap(s => s.objects).find(x => x.id === id).content;
    const tableCell = lesson => find(lesson, 'mapa-nfs').children.find(x => x.tag === 'tbody').children[0].children[2];
    tableCell(before).children = ['Configuração de referência & logs'];
    before.slides[0].objects[0].layout = { x: 40, y: 65.5, width: 480, height: 280, layer: 1 };
    const saved = serializeLecture(before);
    const byAi = saved.replace('Qual alteração desapareceu?', 'Que valor o operador B perdeu?');
    const reopened = parseLectureHtml(byAi);
    const canonical = serializeLecture(reopened);
    const same = serializeLecture(parseLectureHtml(canonical)) === canonical;
    const uneditedCode = JSON.stringify(initialCode) === JSON.stringify(reopened.slides[1].objects.filter(x => x.content.tag === 'pre').map(x => x.content));
    const diagnostics = [
      saved.replace('data-eevl-lecture-version="1"', 'data-eevl-lecture-version="8"'),
      saved.replace('id="nota-professor"', 'id="alcance"'),
      saved.replace('href="https://ubuntu.com/server/docs/how-to/networking/install-nfs/"', 'href="#faltando"'),
      saved.replace('id="alcance">', 'id="alcance" class="externo">'),
      saved.replace('<body>', '<body><figure><p>Conteúdo fora da aula</p></figure>'),
      saved.replace(' data-layout-x="40"', ''),
    ].map(input => { try { parseLectureHtml(input); return 'aceito'; } catch (error) { return error.code; } });
    return {
      title: reopened.title,
      author: reopened.author,
      ids: reopened.slides.map(s => s.id),
      layout: reopened.slides[0].objects[0].layout,
      paragraph: find(reopened, 'conferir-arquivo').children[0].children.at(-1),
      editedCell: tableCell(reopened).children[0],
      note: find(reopened, 'nota-professor').children[0].children[0],
      noteHidden: canonical.includes('id="nota-professor" hidden'),
      links: find(reopened, 'consultar-manuais').children[1].children.flatMap(item => item.children).filter(x => x.tag === 'a').length,
      same, exampleCanonical, uneditedCode, diagnostics,
    };
  })()`);
  assert.equal(result.title, 'Sistemas de arquivos distribuídos');
  assert.equal(result.author, 'Bruno Boessio Vizzotto');
  assert.deepEqual(result.ids, ['mapa-do-experimento', 'atualizacao-perdida', 'referencias-e-alcance']);
  assert.deepEqual(result.layout, { x: 40, y: 65.5, width: 480, height: 280, layer: 1 });
  assert.match(result.paragraph, /Que valor o operador B perdeu\?/);
  assert.equal(result.editedCell, 'Configuração de referência & logs');
  assert.match(result.note, /^Os comandos foram revisados/);
  assert.equal(result.noteHidden, true);
  assert.equal(result.links, 3);
  assert.equal(result.same, true);
  assert.equal(result.exampleCanonical, true);
  assert.equal(result.uneditedCode, true);
  assert.deepEqual(result.diagnostics, [
    'unsupported-version', 'duplicate-id', 'broken-reference', 'unsupported-attribute', 'unsupported-element',
    'invalid-layout',
  ]);
  assert.deepEqual(page.runtimeErrors.filter(text => !text.includes('favicon.ico')), []);
  console.log('OK: edição do modelo, alteração externa no HTML, reabertura, serialização estável e diagnósticos do L1.');

  const local = new URL('../experiments/lecture-l1/sistemas-arquivos.html', import.meta.url).href;
  await page.cdp('Network.enable');
  await page.cdp('Network.emulateNetworkConditions', { offline: true, latency: 0, downloadThroughput: -1, uploadThroughput: -1 });
  await page.cdp('Page.navigate', { url: local });
  await page.wait(() => page.ev(`location.href === ${JSON.stringify(local)} && !!document.querySelector('h1')`), 'Aula local sem rede');
  assert.equal(await page.ev("document.querySelectorAll('main > section:not([hidden])').length"), 3);
  assert.equal(await page.ev("getComputedStyle(document.querySelector('#nota-professor')).display"), 'none');
  console.log('OK: HTML local sem rede, com três slides legíveis e a nota docente oculta.');
} finally {
  await page.close();
}
