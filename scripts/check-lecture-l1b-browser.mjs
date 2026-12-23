import assert from 'node:assert/strict';
import http from 'node:http';
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { launchPage } from './lib/browser-page.mjs';

const artifacts = fileURLToPath(new URL('../artifacts/', import.meta.url));
const fixtures = new URL('../tests/fixtures/eevl-lecture/', import.meta.url);
await mkdir(artifacts, { recursive: true });
const folder = await mkdtemp(join(artifacts, 'lecture-l1b-'));
const original = await readFile(new URL('amostra_original.html', fixtures), 'utf8');
// The proposal of the PR 537 came before the native format and used the same mark. Without it, it is HTML from outside.
const claiming = await readFile(new URL('amostra_lecture_proposta.html', fixtures), 'utf8');
const proposed = claiming.replace(' data-eevl-lecture-version="1"', '');
let page;
try {
  page = await launchPage({ shots: process.env.SHOTS });
  const { ev } = page;
  await page.size(1366, 768);
  await page.cdp('Page.setDownloadBehavior', { behavior: 'allow', downloadPath: folder });
  await page.navigate('/experiments/lecture-l2/');
  await page.wait(() => ev("document.querySelectorAll('#slide-list li').length === 1"), 'Editor');
  await ev("(() => { const x = document.querySelector('#language'); x.value = 'pt-BR'; x.dispatchEvent(new Event('change', { bubbles: true })); })()");
  await ev(`Promise.all(['import', 'document', 'html'].map(name => import('/assets/js/lecture/' + name + '.js'))).then(([a, b, c]) => {
    window.convert = source => { try { const result = a.importLectureHtml(source); const html = b.serializeLecture(result.lesson); c.parseLectureHtml(html); return { ...result, html }; }
      catch (error) { return { error: error.code ?? error.stack }; } };
  })`);
  const convert = source => ev(`window.convert(${JSON.stringify(source)})`);
  const click = selector => ev(`document.querySelector(${JSON.stringify(selector)}).click()`);
  const setFile = async file => {
    const { root } = await page.cdp('DOM.getDocument');
    const { nodeId } = await page.cdp('DOM.querySelector', { nodeId: root.nodeId, selector: '#lesson-file' });
    await page.cdp('DOM.setFileInputFiles', { nodeId, files: [file] });
  };
  const write = async (name, text) => { const file = join(folder, name); await writeFile(file, text); return file; };
  const textOf = content => typeof content === 'string' ? content : content.children.map(textOf).join('');
  const codes = report => report.map(item => item.code);

  // The lesson of the PR 537: both forms become the same lesson.
  const [first, second] = [await convert(original), await convert(proposed)];
  // The original has no slide ids: they come from the titles.
  assert.deepEqual(first.lesson.slides.map(slide => slide.id), ['mapa-do-experimento', 'duas-edicoes-uma-atualizacao-perdida', 'referencias-tecnicas-e-alcance']);
  assert.deepEqual(second.lesson.slides.map(slide => slide.id), ['mapa-do-experimento', 'atualizacao-perdida', 'referencias-e-alcance']);
  const withoutIds = html => html.replace(/<section id="[^"]+"/g, '<section');
  assert.equal(withoutIds(first.html), withoutIds(second.html));
  const { lesson } = first;
  const [table] = lesson.slides[0].objects.map(object => object.content);
  assert.deepEqual(table.children[0].children[0].children.map(textOf), ['Papel', 'Caminho', 'Função']);
  assert.deepEqual(table.children[1].children.map(row => row.children.length), [3, 3, 3, 3, 3]);
  const reference = await ev(`(() => { const page = new DOMParser().parseFromString(${JSON.stringify(original)}, 'text/html');
    return { code: [...page.querySelectorAll('pre')].map(x => x.textContent), links: [...page.querySelectorAll('.slide a')].map(x => [x.textContent, x.getAttribute('href')]), note: page.querySelector('.note').textContent }; })()`);
  const code = lesson.slides[1].objects.filter(object => object.content.tag === 'pre').map(object => textOf(object.content));
  assert.equal(code.length, 4);
  assert.deepEqual(code, reference.code);
  const links = [];
  const walk = content => { if (typeof content === 'string') return; if (content.tag === 'a') links.push([textOf(content), content.attrs.href]); content.children.forEach(walk); };
  lesson.slides[2].objects.forEach(object => walk(object.content));
  assert.deepEqual(links, reference.links);
  const note = lesson.slides[2].objects.at(-1).content;
  assert.deepEqual([note.tag, textOf(note)], ['aside', reference.note]);
  assert.deepEqual(first.report.filter(item => item.lost).map(item => item.code).sort(), ['control', 'script', 'style', 'text', 'text']);
  assert.deepEqual(codes(second.report), ['speaker-note']);
  assert.notEqual(proposed, claiming);
  assert.equal((await convert(claiming)).error, 'native-lesson');
  assert.equal((await convert(claiming.replace('data-eevl-lecture-version="1"', 'data-eevl-lecture-version="99"'))).error, 'unsupported-version');
  assert.equal((await convert(proposed.replace('data-slide-id="atualizacao-perdida"', 'data-slide-id="mapa-do-experimento"'))).error, 'duplicate-id');
  console.log('OK: as duas amostras da PR 537 geram a mesma aula, com tabela, comandos, links e nota.');

  // Import, edit, save, reopen, and again.
  let file = await write('aula-original.html', original);
  await setFile(file);
  await page.wait(() => ev("document.querySelector('#import-dialog').open"), 'Relatório');
  assert.match(await ev("document.querySelector('#import-summary').textContent"), /^aula-original\.html: 3 slides, \d+ objetos/);
  assert.match(await ev("document.querySelector('[data-code=text]').textContent"), /Engenharia de Telecomunicações/);
  await page.shot('l1b-relatorio');
  await click('#import-cancel');
  assert.equal(await ev("document.querySelectorAll('#slide-list li').length"), 1);
  await setFile(file);
  await page.wait(() => ev("document.querySelector('#import-dialog').open"), 'Relatório de novo');
  await click('#import-accept');
  await page.wait(() => ev("document.querySelectorAll('#slide-list li').length === 3"), 'Aula importada');
  assert.equal(await ev("document.querySelector('#file-name').textContent + document.querySelector('#dirty-state').textContent"), 'aula-original-lecture.htmlAlterações pendentes');
  await page.shot('l1b-importada');
  const main = html => /<main[\s\S]*<\/main>/.exec(html)[0];
  let expected = main(first.html);
  let current = 'Dados originais compartilhados';
  for (const cycle of [1, 2, 3]) {
    const next = `Configuração de referência ${cycle}`;
    await ev("[...document.querySelectorAll('#blocks td')][2].click()");
    await ev(`(() => { const x = document.querySelector('[data-cell-input]'); x.value = ${JSON.stringify(next)}; x.dispatchEvent(new Event('input', { bubbles: true })); })()`);
    await click('#save-lesson');
    const saved = await page.wait(() => readFile(join(folder, 'aula-original-lecture.html'), 'utf8'), `Ciclo ${cycle}`);
    expected = expected.replace(`<td>${current}</td>`, `<td>${next}</td>`);
    assert.equal(main(saved), expected, `Ciclo ${cycle}`);
    current = next;
    await rm(join(folder, 'aula-original-lecture.html'));
    file = await write(`ciclo-${cycle}.html`, saved);
    await setFile(file);
    await page.wait(() => ev(`document.querySelector('#file-name').textContent === 'ciclo-${cycle}.html'`), 'Reabertura sem importação');
    assert.equal(await ev("document.querySelector('#import-dialog').open"), false);
    // The next save uses the name of the open file.
    await setFile(await write('aula-original-lecture.html', saved));
    await page.wait(() => ev("document.querySelector('#file-name').textContent === 'aula-original-lecture.html'"), 'Arquivo do ciclo');
    await rm(join(folder, 'aula-original-lecture.html'));
  }
  assert.equal(await readFile(join(folder, 'aula-original.html'), 'utf8'), original);
  await page.cdp('Page.navigate', { url: pathToFileURL(file).href });
  await page.wait(() => ev("!!document.querySelector('.lecture-bar')"), 'Aula no navegador');
  assert.equal(await ev("document.querySelector('#referencias-tecnicas-e-alcance aside').textContent.trim()"), reference.note);
  assert.equal(await ev("getComputedStyle(document.querySelector('#referencias-tecnicas-e-alcance aside')).display"), 'none');
  assert.deepEqual(await ev("[...document.querySelectorAll('pre')].map(x => x.textContent)"), reference.code);
  console.log('OK: três ciclos de importar, editar, salvar e reabrir sem perda, com a nota fora da projeção.');

  await page.navigate('/experiments/lecture-l2/');
  await page.wait(() => ev("document.querySelectorAll('#slide-list li').length === 1"), 'Editor');
  await ev(`Promise.all(['import', 'document', 'html'].map(name => import('/assets/js/lecture/' + name + '.js'))).then(([a, b, c]) => {
    window.convert = source => { try { const result = a.importLectureHtml(source); const html = b.serializeLecture(result.lesson); c.parseLectureHtml(html); return { ...result, html }; }
      catch (error) { return { error: error.code ?? error.stack }; } };
  })`);
  const page2 = body => `<!doctype html><html lang="en"><head><title>T</title></head><body>${body}</body></html>`;

  // Hostile page: nothing runs. What is requested is counted at the end, by a server.
  const hostile = await convert(page2(`<section class="slide"><h2 onclick="hacked=1">A</h2><script>window.hacked=1</script><img src="https://evil.example/a.png" onerror="window.hacked=1" alt="foto">
    <img src=x onerror="window.hacked=1"><iframe src="https://evil.example/quadro" srcdoc="<script>parent.hacked=1</script>"></iframe><a href="javascript:hacked=1">clique</a>
    <svg viewBox="0 0 9 9" onload="hacked=1"><script>hacked=1</script><circle r="4"/></svg><form action="https://evil.example"><input value="x">campo</form><video src="https://evil.example/v.mp4" autoplay></video></section>`));
  assert.equal(await ev('window.hacked'), undefined);
  assert.doesNotMatch(hostile.html, /onerror|onload|onclick|javascript:|<script|<iframe|<form|src="https/i);
  for (const wanted of ['script', 'placeholder', 'link', 'form', 'svg-cleaned']) assert.ok(codes(hostile.report).includes(wanted), wanted);
  assert.match(hostile.html, /<a href="https:\/\/evil\.example\/quadro">\[Embedded page\]<\/a>/);

  // Structures of other tools.
  const reveal = await convert(page2(`<div class="reveal"><div class="slides"><section><h2>Um</h2><p>a</p><aside class="notes">fala</aside></section>
    <section><section><h2>Dois</h2><p>b <a href="#/tres">ir</a></p></section><section id="tres"><h3>Três</h3><p>c</p></section></section></div></div>`));
  assert.deepEqual(reveal.lesson.slides.map(slide => [slide.id, slide.title]), [['um', 'Um'], ['dois', 'Dois'], ['tres', 'Três']]);
  assert.equal(reveal.lesson.slides[0].objects[1].content.tag, 'aside');
  const article = await convert(page2(`<main><h1>Curso</h1><p>Abertura</p><h2 id="s-a">A</h2><p>1 <a href="#s-b">ver B</a></p><h2 id="s-b">B</h2><div><p>2</p></div></main>`));
  assert.deepEqual(article.lesson.slides.map(slide => slide.title), ['A', 'B']);
  assert.equal(article.lesson.title, 'Curso');
  assert.match(article.html, /<a href="#b">ver B<\/a>/);
  assert.ok(article.report.some(item => item.code === 'text' && item.detail === 'Abertura'));
  const mixed = await convert(page2(`<section class="slide"><h2>M</h2>
    <p>Seja \\(\\tau = RC\\) e <span class="katex"><math><semantics><mi>x</mi><annotation encoding="application/x-tex">x^2</annotation></semantics></math><span>x2</span></span>.</p><script type="math/tex; mode=display">\\int f</script>
    <ul><li>um<ul><li>dois</li></ul></li><li><p>três</p><p>quatro</p></li></ul>
    <table><tr><th colspan="2">Junto</th></tr><tr><td rowspan="2">alto</td><td>x</td></tr><tr><td><ul><li>i</li><li>j</li></ul></td></tr></table><table><tr><td>s</td><td rowspan="2">t</td></tr><tr><td colspan="2">sobreposta</td></tr></table>
    <figure><img src="fig/a.png" alt="A"><figcaption>Legenda <b>forte</b> <ins>nova</ins> <strike>velha</strike></figcaption></figure><figure><pre>int  a;\n  b</pre><figcaption>Listagem</figcaption></figure>
    <details><summary>Dica</summary>texto solto <em>aqui</em></details><blockquote>cita</blockquote><dl><dt>termo</dt><dd>definição</dd></dl></section>`));
  assert.equal(mixed.error, undefined);
  assert.match(mixed.html, /Seja <code data-math="inline">\\tau = RC<\/code> e <code data-math="inline">x\^2<\/code>\./);
  assert.match(mixed.html, /<code data-math="display">\\int f<\/code>/);
  assert.match(mixed.html, /<li>um<ul>\s*<li>dois<\/li>\s*<\/ul><\/li>\s*<li>três<br>quatro<\/li>/);
  // The paragraph and the list after it are one text box.
  assert.match(mixed.html, /\\int f<\/code><\/p>\s*<ul>\s*<li>um/);
  assert.match(mixed.html, /<td>• i<br>• j<\/td>/);
  // The joined cells stay joined. Only what goes over another one is adjusted, and reported.
  assert.match(mixed.html, /<th colspan="2">Junto<\/th>/);
  assert.match(mixed.html, /<td rowspan="2">alto<\/td>/);
  assert.match(mixed.html, /<td>sobreposta<\/td>/);
  assert.equal(codes(mixed.report).filter(code => code === 'table-span').length, 1);
  assert.match(mixed.html, /<pre[^>]*><code>int  a;\n  b<\/code><\/pre>/);
  assert.match(mixed.html, /<figcaption>Legenda <strong>forte<\/strong> <u>nova<\/u> <s>velha<\/s><\/figcaption>/);
  assert.ok(['table-span', 'image-linked'].every(wanted => codes(mixed.report).includes(wanted)));
  console.log('OK: página hostil sem execução, Reveal.js, página contínua, equações, tabelas e listas.');

  // Pages made at random: each word is in the lesson or in the report.
  const lostWords = await ev(`(() => {
    let seed = 11;
    const next = limit => (seed = seed * 48271 % 2147483647) % limit;
    const tags = ['div', 'p', 'span', 'b', 'a', 'ul', 'li', 'table', 'tr', 'td', 'th', 'pre', 'code', 'h2', 'h3', 'blockquote', 'figure', 'figcaption', 'section', 'nav',
      'button', 'aside', 'details', 'summary', 'dl', 'dd', 'label', 'form', 'header', 'footer', 'article', 'caption', 'svg', 'iframe', 'video', 'custom-tag', 'ol', 'sup', 'math', 'select', 'option', 'noscript'];
    const extra = ['', '', '', ' hidden', ' class="slide"', ' class="note"', ' id="x"', ' id="A b"', ' href="#x"', ' href="https://a.example/"', ' colspan="3"', ' rowspan="2"', ' data-role="speaker-note"', ' style="color:red"'];
    let word = 0;
    const tree = depth => Array.from({ length: 1 + next(3) }, () => {
      if (!depth || !next(3)) return ' w' + word++ + 'q ';
      const tag = tags[next(tags.length)];
      return '<' + tag + extra[next(extra.length)] + '>' + tree(depth - 1) + '</' + tag + '>';
    }).join('');
    const problems = [];
    for (let round = 0; round < 1500 && problems.length < 5; round++) {
      word = 0;
      const source = '<body>' + (next(2) ? tree(5) : '<section class="slide"><h2>t</h2>' + tree(4) + '</section><section class="slide">' + tree(4) + '</section>');
      const result = window.convert(source);
      if (result.error) { problems.push([result.error, source]); continue; }
      const visible = new DOMParser().parseFromString(source, 'text/html').body.textContent.match(/w\\d+q/g) ?? [];
      const known = result.html + JSON.stringify(result.report);
      // A long excerpt is cut in the report: what is after the cut counts as reported.
      const cut = result.report.some(item => item.detail.endsWith('…'));
      const missing = visible.filter(item => !known.includes(item));
      if (missing.length && !cut) problems.push([missing.join(), source, JSON.stringify(result.report)]);
    }
    return problems;
  })()`);
  assert.deepEqual(lostWords, []);
  console.log('OK: 1.500 páginas geradas ao acaso, sem falha e sem texto perdido em silêncio.');

  // Lang and title come from the page, also with quotes, comments and other titles around.
  const frame = await convert(`<!-- <html lang="xx"> --><!doctype html><html class='a>b' lang='es'><head><title>Mi clase</title></head><body style="color:red"><section class="slide"><h2>A</h2><svg viewBox="0 0 1 1"><title>dibujo</title><circle r="1"/></svg><p>x</p></section></body></html>`);
  assert.deepEqual([frame.lesson.lang, frame.lesson.title, codes(frame.report).includes('style')], ['es', 'Mi clase', true]);

  // A page with more nodes than a call can have arguments.
  assert.equal(await ev(`(() => { const result = window.convert('<h1>T</h1><h2>A</h2>' + '<i>x</i> '.repeat(200000)); return result.error ?? result.lesson.slides.length; })()`), 1);

  // A server counts what is asked for, in a page without CSP. The same source, mounted, shows that it does count.
  const asked = [];
  let site = '';
  const sentinel = http.createServer(async (request, response) => {
    const { pathname } = new URL(request.url, 'http://x');
    response.setHeader('access-control-allow-origin', '*');
    if (pathname === '/') { response.writeHead(200, { 'content-type': 'text/html' }).end('<!doctype html><title>sentinela</title>'); return; }
    if (pathname.startsWith('/assets/')) {
      const body = await readFile(new URL(`..${pathname}`, import.meta.url)).catch(() => null);
      response.writeHead(body ? 200 : 404, { 'content-type': 'text/javascript' }).end(body);
      return;
    }
    if (pathname !== '/favicon.ico') asked.push(pathname);
    response.writeHead(204).end();
  });
  await new Promise(done => sentinel.listen(0, '127.0.0.1', done));
  try {
    site = `http://127.0.0.1:${sentinel.address().port}`;
    const loud = `<html lang="pt"><head><title>T</title><link rel="stylesheet" href="${site}/css"><link rel="preload" as="image" href="${site}/preload"><style>@import "${site}/import";body{background:url(${site}/background)}</style><script src="${site}/script"></script></head>
      <body><section class="slide"><h2>A</h2><img src="${site}/img" srcset="${site}/srcset 2x"><picture><source srcset="${site}/picture"><img src="${site}/img2"></picture><iframe src="${site}/iframe"></iframe><p style="background:url(${site}/inline)">x</p>
      <video poster="${site}/poster" src="${site}/video"></video><audio src="${site}/audio" preload="auto"></audio><object data="${site}/object"></object><embed src="${site}/embed"><svg viewBox="0 0 1 1"><image href="${site}/svg" width="1" height="1"/></svg></section></body></html>`;
    await page.cdp('Page.navigate', { url: `${site}/` });
    await page.wait(() => ev("document.title === 'sentinela'"), 'Página sem CSP');
    const slidesRead = await ev(`import('/assets/js/lecture/import.js').then(module => { window.loud = ${JSON.stringify(loud).replaceAll('<', '\\u003c')}; window.read = module.importLectureHtml(window.loud); return window.read.lesson.slides.length; })`);
    assert.equal(slidesRead, 1);
    await page.sleep(1500);
    assert.deepEqual(asked, []);
    // The tags that a fragment drops are read as the browser reads them, compared with a parsed document.
    const outer = await ev(`import('/assets/js/lecture/html.js').then(({ readOuterTags, declaresLecture }) => {
      const mark = 'data-eevl-lecture-version="1"';
      const pages = ['<html lang=a ' + mark + '><body class=b>x', '<HTML LANG="a"><HEAD ' + mark + '></HEAD><BODY ' + mark + ' title="a>b">x', '<!-- <body ' + mark + '> --><html><body>x',
        '<html><head><script>const a = "<body ' + mark + '>";<\\/script><style>/*<html ' + mark + '>*/</style><title><body ' + mark + '></title></head><body id=k>x', '<html><body><p title="<body ' + mark + '>">x</p><textarea><body ' + mark + '></textarea>',
        "<html class='a' lang='x'><body a='1'>x<body a='2' b=3><html lang='y' dir=ltr>", '<html><body><template><body ' + mark + '></template>x', '<html><body data-x = "1" ' + mark + '/>x', '<body ' + mark, '<p>1 < 2 <b>x</b><body c=d>', 'texto', '</textarea><head a=1>x', '<p>x<head ' + mark + '>', '<!--><body ' + mark + '>', '<!x <body ' + mark + '>', '<body d><body = e>', '<html lang=a"b><body style="color:red">x',
        '<html><head><template><svg><title/></svg></template></head><body ' + mark + '><h1>A</h1><h2>B</h2>', '<body><svg><title/><style/><script/></svg><body ' + mark + '>', '<body><svg><title>a</title><desc><title><body ' + mark + '></title></desc></svg>x',
        '<body><svg><html ' + mark + '></svg>x', '<body><math><mi><title><body ' + mark + '></title></mi></math>', '<body><svg><body ' + mark + '><title/>', '<body><svg><![CDATA[<body ' + mark + '>]]></svg>', '<head><title><body ' + mark + '></title></head><body>x'];
      const list = element => [...element.attributes].map(({ name, value }) => name + '=' + value).sort().join();
      return pages.map(source => {
        const page = new DOMParser().parseFromString(source, 'text/html');
        const read = readOuterTags(source);
        const [mine, browser] = [read, { html: page.documentElement, head: page.head, body: page.body }].map(tags => ['html', 'head', 'body'].map(name => list(tags[name])).join('|'));
        return mine === browser && declaresLecture(source) === !!page.querySelector('[data-eevl-lecture-version]') ? null : [source, mine, browser];
      }).filter(Boolean);
    })`);
    assert.deepEqual(outer, []);
    // An empty SVG title does not hide the mark after it: the importer refuses the unknown version.
    const hidden = '<html><head><template><svg><title/></svg></template></head><body data-eevl-lecture-version="2"><h1>A</h1><h2>B</h2>';
    assert.deepEqual(await ev(`Promise.all([import('/assets/js/lecture/html.js'), import('/assets/js/lecture/import.js')]).then(([html, { importLectureHtml }]) => {
      const source = ${JSON.stringify(hidden)};
      try { importLectureHtml(source, window); return [html.declaresLecture(source), 'converted']; } catch (error) { return [html.declaresLecture(source), error.code]; }
    })`), [true, 'unsupported-version']);
    // And 20,000 broken pages made at random.
    const different = await ev(`import('/assets/js/lecture/html.js').then(({ readOuterTags }) => {
      let seed = 20261222;
      const next = limit => { seed ^= seed << 13; seed ^= seed >>> 17; seed ^= seed << 5; return (seed >>> 0) % limit; };
      const pieces = ['<html', '<body', '<head', '>', '>', ' a=1', ' b="x>y"', " c='<body d>'", ' m', ' z=q/', ' =', '/', '<!--', '-->', '<script>', '<\\/script>', '<style>', '</style>', '<title>', '</title>', '<textarea>', '</textarea>', '<p>', '</p>', '</body>', '</html>', 'x', ' ', '<', '"', "'", '<div', '<template>', '</template>', '<svg>', '</svg>', '<title/>', '<style/>', '<foreignObject>', '</foreignObject>', '<math>', '</math>', '<mi>'];
      const list = element => [...element.attributes].map(({ name, value }) => name + '=' + value).sort().join();
      const found = [];
      for (let round = 0; round < 20000 && found.length < 5; round++) {
        const source = Array.from({ length: 1 + next(12) }, () => pieces[next(pieces.length)]).join('');
        const page = new DOMParser().parseFromString(source, 'text/html');
        const read = readOuterTags(source);
        const [mine, browser] = [read, { html: page.documentElement, head: page.head, body: page.body }].map(tags => ['html', 'head', 'body'].map(name => list(tags[name])).join('|'));
        if (mine !== browser) found.push([source, mine, browser]);
      }
      return found;
    })`);
    assert.deepEqual(different, []);
    await ev('document.body.innerHTML = window.loud; 0');
    await page.wait(() => ['/css', '/img', '/iframe', '/svg', '/background'].every(path => asked.includes(path)), 'Controle do servidor');
  } finally {
    sentinel.closeAllConnections();
    sentinel.close();
  }
  console.log('OK: etiquetas html, head e body lidas como no navegador, em casos escolhidos e 20.000 ao acaso.');
  console.log('OK: nenhum pedido de rede durante nem depois da importação, contado por um servidor; a mesma página montada faz pedidos.');

  await page.navigate('/experiments/lecture-l2/');
  await page.wait(() => ev("document.querySelectorAll('#slide-list li').length === 1 && !!document.querySelector('#undo .tool-icon')"), 'Editor de novo');
  await ev("(() => { const x = document.querySelector('#language'); x.value = 'pt-BR'; x.dispatchEvent(new Event('change', { bubbles: true })); })()");
  await setFile(await write('valida.html', first.html));
  await page.wait(() => ev("document.querySelector('#file-name').textContent === 'valida.html'"), 'Aula válida');

  // A lesson of the convention with a mistake is explained, not converted, and the open lesson stays.
  const opened = () => ev("document.querySelector('#file-name').textContent + [...document.querySelectorAll('#slide-list li')].map(x => x.textContent).join() + document.querySelector('#blocks').innerHTML");
  const before = await opened();
  const themed = first.html.replace('data-eevl-lecture-version="1"', 'data-eevl-lecture-version="1" data-theme-base="board"');
  for (const [name, source, message] of [
    ['atributo', themed.replace('<section id="mapa-do-experimento"', '<section data-slide-id="mapa" id="mapa-do-experimento"'), /data-slide-id/],
    ['objeto', themed.replace('</h2>', '</h2><div data-role="text" id="novo" class="x"><p>y</p></div>'), /class/],
    ['elemento', themed.replace('</h2>', '</h2><video id="novo" src="a.mp4"></video>').replace(/<section id=/g, '<section data-slide-id="b" id='), /data-slide-id|video/],
    ['proposta', claiming, /./],
    ['duas', `${themed}<main></main>`, /main/],
    // An empty SVG title does not hide the tags after it.
    ['svg', '<html><head><template><svg><title/></svg></template></head><body data-eevl-lecture-version="2"><h1>A</h1><h2>B</h2>', /main com data-eevl-lecture-version/],
    // The mark moved from the main to a tag that the fragment drops.
    ...['html', 'head', 'body'].map(tag => [tag, themed.replace(' data-eevl-lecture-version="1"', '').replace(new RegExp(`<${tag}(?=[ >])`), `<${tag} data-eevl-lecture-version="1"`), /main com data-eevl-lecture-version/]),
  ]) {
    const path = await write(`erro-${name}.html`, source);
    await ev("document.querySelector('#status').dataset.error = 'false'");
    await setFile(path);
    await page.wait(() => ev("document.querySelector('#status').dataset.error === 'true'"), `Erro explicado: ${name}`);
    assert.match(await ev("document.querySelector('#status').textContent"), message, name);
    assert.equal(await ev("document.querySelector('#import-dialog').open"), false, name);
    assert.equal(await opened(), before, name);
    assert.equal(await readFile(path, 'utf8'), source, name);
  }
  const broken = first.html.replace('<section id="duas-edicoes-uma-atualizacao-perdida">', '<section id="mapa-do-experimento">');
  await setFile(await write('erro.html', broken));
  await page.wait(() => ev("document.querySelector('#status').dataset.error === 'true'"), 'Erro explicado');
  assert.match(await ev("document.querySelector('#status').textContent"), /mapa-do-experimento/);
  assert.equal(await ev("document.querySelector('#import-dialog').open"), false);
  // Chrome logs each style attribute read in a page that forbids inline styles, even in an inert fragment. Nothing is applied.
  const styleNotice = text => /^Applying inline style violates/.test(text) && /\/assets\/js\/lecture\/(?:import|html)\.js$/.test(text.trim());
  assert.deepEqual(page.runtimeErrors.filter(text => !text.includes('favicon.ico') && !text.includes(site) && !styleNotice(text)), []);
  console.log('OK: aula nativa com erro é explicada, sem conversão, e nenhum outro erro no console.');
} finally {
  await page?.close();
  await rm(folder, { recursive: true, force: true });
}
