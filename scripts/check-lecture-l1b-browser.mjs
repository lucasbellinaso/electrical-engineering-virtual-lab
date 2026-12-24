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

  // Boxes joined by arrows are a diagram. In the lesson it is a line of text, that the editor draws.
  const parts = async body => {
    const { lesson, report } = await convert(page2(`<section class="slide"><h2>D</h2>${body}</section>`));
    return [lesson.slides[0].objects.map(({ content }) => `${content.children[0]?.tag ?? content.tag} ${textOf(content)}`), codes(report).filter(code => !['style', 'script'].includes(code))];
  };
  const box = (...items) => items.map(item => `<div class="node">${item}</div>`).join('<span class="arrow">→</span>');
  for (const [body, objects, reported] of [
    [`<div class="diagram">${box('Alice<br><span class="small">mensagem</span>', 'Cifra com a<br><b>pública</b>', 'João')}</div><ul><li>depois</li></ul>`, ['p Alice (mensagem) → Cifra com a pública → João', 'ul depois'], ['diagram-line']],
    [`<div>${box('A', 'B')}</div>`, ['p A → B'], ['diagram-line']],
    [`<p>${'Longo. '.repeat(20)}</p>${box('A', 'B')} --&gt; <p>C</p><p>D</p>`, [`p ${'Longo. '.repeat(20).trim()}`, 'p A → B --> C', 'p D'], ['diagram-line']],
    ['<figure class="fluxo-diagrama"><h4>Título</h4><div><h5>A</h5><p>faz</p></div><div class="seta">HTTP ↓</div><div>B</div><figcaption>Legenda</figcaption></figure>', ['h3 Título', 'p A (faz) HTTP ↓ B', 'p Legenda'], ['diagram-line']],
    ['<div class="diagram"><div>A</div><span>chave</span><div>B</div></div>', ['p A · chave · B'], ['diagram-line']],
    ['<div class="row"><div>A</div><i class="icon-arrow-left"></i><div>B</div></div>', ['p A ← B'], ['diagram-line']],
    // A sentence, ordinary blocks, long texts and what has more than text are what they were.
    ['<p>A → B</p><div><b>A</b> → <b>B</b></div>', ['p A → B', 'p A → B'], []],
    ['<div class="flow"><p>A</p><p>B</p></div>', ['p A', 'p B'], []],
    [`<div>A</div><div>→</div><div>${'b '.repeat(60)}</div>`, ['p A', 'p →', `p ${'b '.repeat(60).trim()}`], []],
    ['<div class="diagram"><div><ul><li>A</li></ul></div><div>→</div><div>B</div></div>', ['ul A', 'p →', 'p B'], []],
    ['<nav><a>←</a><a>1</a><a>→</a></nav><div class="diagram"><div>A</div><div>→</div><div hidden>B</div></div>', ['p A', 'p →'], ['control', 'hidden']],
  ]) assert.deepEqual(await parts(body), [objects, reported], body);
  const linked = await convert(page2('<section class="slide"><h2>D</h2><div id="a">A <a href="#b">ver</a></div><div>→</div><div id="b">B <a href="#x">z</a></div><p><a href="#a">volta</a></p></section>'));
  assert.deepEqual([linked.html.match(/href="#diagrama-1"/g).length, codes(linked.report)], [2, ['diagram-line', 'link']]);

  const openEditor = async () => {
    await page.navigate('/experiments/lecture-l2/');
    await page.wait(() => ev("document.querySelectorAll('#slide-list li').length === 1"), 'Editor de novo aberto');
  };
  // An answer that the page keeps closed goes to the reading text of the slide. What else is closed stays on the slide, and the report says so.
  const closing = '.answer,.solucao{display:none}.answer.show{display:block}.card .resp{display:none}.tab{display:none}.tab.active{display:block}.note2{max-height:0;overflow:hidden}@media print{.tela{display:none}}.slide{display:none}.slide.on{display:block}';
  const quiz = async (body, css = closing) => {
    const { lesson, report, error } = await convert(`<html lang="pt-BR"><head><title>T</title><style>${css}</style></head><body><section class="slide"><h2>D</h2>${body}</section></body></html>`);
    assert.equal(error, undefined, body);
    const blocksOf = content => ['div', 'aside'].includes(content.tag) ? content.children.map(child => `${child.tag} ${textOf(child)}`).join(' | ') : `${content.tag} ${textOf(content)}`;
    return [lesson.slides[0].objects.map(({ content, show }) => `${show ?? (content.tag === 'aside' ? 'nota' : 'slide')}: ${blocksOf(content)}`), codes(report).filter(code => !['style', 'control'].includes(code))];
  };
  for (const [body, objects, reported] of [
    ['<div class="quiz"><strong>Verifique:</strong> basta cifrar?<br><button>Ver resposta</button><div class="answer" id="a2">Não. <b>Autentique</b>.</div></div><p>Fim</p>',
      ['slide: p Verifique: basta cifrar?', 'slide: p Fim', 'reading: p Resposta: Não. Autentique.'], ['reading']],
    ['<div><b>Questão 1:</b> x?<div class="answer">Um</div></div><div><b>Questão 2:</b> y?<div class="solucao"><p>Dois</p><ul><li>a</li></ul></div></div>',
      ['slide: p Questão 1: x?', 'slide: p Questão 2: y?', 'reading: p Questão 1 — resposta: Um | p Questão 2 — resposta: Dois | ul a'], ['reading', 'reading']],
    ['<ol><li>Um? <span class="answer">A</span></li><li>Dois<div class="card"><p class="resp">B</p></div></li><li>Três? <b hidden>Resposta: C</b></li></ol>',
      ['slide: ol Um?DoisBTrês?', 'reading: p Resposta 1: A | p 3. Resposta: C'], ['closed-shown', 'reading', 'reading']],
    ['<details><summary>Por quê?</summary>Porque sim.</details><details><summary>Mostrar a solução</summary><pre>a = 1\n b</pre></details><details><summary>Dica</summary>texto</details>',
      ['slide: h3 Por quê?', 'slide: h3 Dica', 'slide: p texto', 'reading: p Por quê? Porque sim. | p Resposta 2: a = 1 b'], ['reading', 'reading']],
    ['<p>2 + 2? <button>Ver</button> <span style="color:red; display : none">4</span></p>', ['slide: p 2 + 2?', 'reading: p Resposta: 4'], ['reading']],
    // Tabs, panels, steps, rules with a condition and part of a sentence stay. So does an answer with a table, or alone on the slide.
    ['<div class="tab active">Um</div><div class="tab">Dois</div><p class="tela">Três</p><p class="note2">Quatro</p>', ['slide: p Um', 'slide: p Dois', 'slide: p Três', 'slide: p Quatro'], ['closed-shown', 'closed-shown']],
    ['<p>A soma é <b class="answer">42</b>.</p><p class="answer fragment">Passo</p>', ['slide: p A soma é 42.', 'slide: p Passo'], ['closed-shown']],
    ['<p>x</p><div class="answer"><p>Veja</p><table><tr><td>1</td></tr></table></div>', ['slide: p x', 'slide: p Veja', 'slide: table 1'], ['closed-shown']],
    // An answer closed by what is around it. The other contents of a closed panel stay, also with a question before a paragraph.
    ['<p>a?</p><p>b</p><div class="tab"><div class="explicacao">c</div></div>', ['slide: p a?', 'slide: p b', 'reading: p c'], ['reading']],
    ['<div class="tab active">Um</div><div class="tab"><p>Qual?</p><button>Ver</button><div class="answer">R</div></div>', ['slide: p Um', 'slide: p Qual?', 'reading: p Resposta: R'], ['closed-shown', 'reading']],
    ['<div class="tab"><p>Por quê?</p><p>Texto</p><p class="gabarito">R</p></div>', ['slide: p Por quê?', 'slide: p Texto', 'reading: p Resposta: R'], ['closed-shown', 'reading']],
    ['<div class="answer">Só isto</div>', ['slide: p Só isto'], ['closed-shown']],
    ['<div class="answer show">Aberta</div><p>x</p><div hidden>Outro</div>', ['slide: p Aberta', 'slide: p x'], ['hidden']],
    ['<p>x?</p><aside class="notes" hidden>nota</aside><div class="speaker-note answer">fala</div>', ['slide: p x?', 'nota: p nota', 'nota: p fala'], ['speaker-note', 'speaker-note']],
  ]) assert.deepEqual((await quiz(body)).map((part, index) => index ? part.sort() : part), [objects, reported.sort()], body);
  // The rule that wins is the one of the browser: by weight, then by order, and !important over all.
  for (const [css, shown] of [['.answer{display:none}.answer{display:block}', true], ['#k{display:none}.answer{display:block}', false], ['.answer{display:none!important}#k{display:block}', false],
    ['.q > .answer{display:none}', false], ['.r .answer{display:none}', true], ['.answer:not(.show){display:none}', false], ['@media screen{.answer{display:none}}', false], ['@media only screen{.answer{display:none}}', false], ['@media print{.answer{display:none}}', true],
    ['.answer{display:none}@media screen{.answer{display:block}}', true], ['.answer{display:none}@media print{.answer{display:block}}', false], ['.answer{max-height:0}', true], ['.answer{max-height:0;overflow:hidden}', false],
    ['.answer{max-height:0;overflow:hidden}#k{overflow:visible}', true], ['.answer{max-height:0;overflow:hidden}#k{max-height:none}', true], ['@import "a.css";.answer{display:none}', false]]) {
    const [objects] = await quiz('<div class="q"><p>a</p><div class="answer" id="k">b</div></div>', css);
    assert.equal(objects.at(-1).startsWith('slide'), shown, css);
  }
  // A comma inside of a selector, an address with a semicolon and a selector that the browser does not know do not stop the import.
  for (const css of ['.answer[data-label="a,b"]{display:none}', ".x[title='(,'],.answer[data-label='a,b']{display:none}", '.z, .answer, .w{display:none}', ':is(.z,.answer):not(.a,.b){display:none}', '.a\\,b,.answer{display:none}',
    '.answer:foo{display:block}.answer{display:none}', '@import url("https://a.example/css2?family=Inter:wght@400;700&display=swap");.answer{display:none}', '</style><style>.answer{display:none}</style><style>.x{']) {
    assert.deepEqual(await quiz('<p>a?</p><div class="answer" data-label="a,b">b</div>', css), [['slide: p a?', 'reading: p Resposta: b'], ['reading']], css);
  }
  // Style sheets made at random: what the importer takes as closed is what the browser does not show.
  const unlike = await ev(`(() => {
    let seed = 803;
    const next = limit => (seed = seed * 48271 % 2147483647) % limit;
    const pick = list => list[next(list.length)];
    const simple = () => pick(['.answer', '#k', 'div', '.q', '[data-label]', '[data-label="a,b"]', "[data-label='x)']", '.no', '.aula', 'body', 'section', '*', '[title="}"]', ':not(.no)', ':not(.q, #k)', ':is(.no, .answer)', ':is(#k, i)', ':where(#k)', ':nth-child(2)', '.r\\\\,s', ':first-child', '::before', ':hover']);
    const compound = () => { const parts = Array.from({ length: 1 + next(2) }, simple); return parts.sort((a, b) => /^[a-z*]/.test(b) - /^[a-z*]/.test(a)).filter((part, index) => !index || !/^[a-z*]/.test(part)).join(''); };
    const selector = () => Array.from({ length: 1 + next(2) }, compound).join(pick([' ', ' > ', ' + ', ' ~ ']));
    const rule = () => Array.from({ length: 1 + next(3) }, selector).join(pick([',', ' , '])) + '{' + pick(['display:none', 'display:none', 'display:block', 'display:flex', 'color:red', 'display:none!important', 'display:block!important', 'max-height:0;overflow:hidden']) + '}';
    const frame = document.body.appendChild(document.createElement('iframe'));
    const { contentDocument: page, contentWindow: view } = frame;
    page.body.className = 'aula';
    const body = '<section class="slide"><div class="q r,s"><p title="}">a?</p><div class="answer" id="k" data-label="a,b">b</div></div></section>';
    const found = [];
    let closed = 0;
    for (let round = 0; round < 4000 && found.length < 5; round++) {
      const css = Array.from({ length: 1 + next(6) }, () => pick([rule, rule, rule, () => '@media screen{' + rule() + '}', () => '@media print{' + rule() + '}'])()).join('');
      const sheet = new view.CSSStyleSheet();
      sheet.replaceSync(css);
      page.adoptedStyleSheets = [sheet];
      page.body.innerHTML = body;
      // The answer is also closed when what is around it is. The slide does not count: a presentation closes all but one.
      const hidden = ['#k', '.q'].map(name => view.getComputedStyle(page.querySelector(name))).some(style => style.display === 'none' || (style.maxHeight === '0px' && style.overflowY === 'hidden'));
      const result = window.convert('<html><head><style>' + css + '</style></head><body class="aula">' + body + '</body></html>');
      const mine = result.error ?? result.lesson.slides[0].objects.some(({ show }) => show === 'reading');
      closed += hidden;
      if (mine !== hidden) found.push([css, hidden, mine]);
    }
    frame.remove();
    return { found, closed };
  })()`);
  assert.deepEqual(unlike.found, []);
  assert.ok(unlike.closed > 500 && unlike.closed < 3500, `${unlike.closed} fechadas`);
  // A rule for some sizes of the screen does not decide, but the report says what it would close.
  assert.deepEqual(await quiz('<p>a?</p><div class="answer">b</div><div class="tab">c</div>', '@media (min-width:600px){.answer,.tab{display:none}}'), [['slide: p a?', 'slide: p b', 'slide: p c'], ['closed-sometimes']]);
  const jump = await convert(page2('<section class="slide"><h2>D</h2><p>a? <a href="#k">ver</a></p><div id="k" class="answer" hidden>b</div></section>'));
  assert.match(jump.html, /<a href="#leitura-1">ver<\/a>[\s\S]*<div data-role="text" data-show="reading" id="leitura-1">\s*<p><strong>Answer:<\/strong> b<\/p>/);
  // In the presentation a link to the answer stays on the slide and does not show it. In the reading it goes to the answer.
  const lecture = await ev(`import('/assets/js/lecture/page.js').then(({ buildLecturePage }) => buildLecturePage(${JSON.stringify(jump.lesson)}, { equations: [] }))`);
  await page.cdp('Page.navigate', { url: pathToFileURL(await write('resposta.html', lecture)).href });
  await page.wait(() => ev("!!document.querySelector('.lecture-bar')"), 'Aula com resposta');
  const seen = () => ev("[document.documentElement.hasAttribute('data-lecture-reading'), !document.querySelector('main > section').hidden, document.querySelector('#leitura-1').getClientRects().length > 0]");
  for (const reading of [false, true]) {
    if (reading) await click('[data-mode]');
    await click('main a[href="#leitura-1"]');
    await page.sleep(300);
    assert.deepEqual(await seen(), [reading, true, reading]);
  }
  await openEditor();
  console.log('OK: respostas fechadas vão para o texto de leitura, com a questão de cada uma; abas e painéis continuam no slide; 4.000 folhas de estilo ao acaso lidas como no navegador.');

  // Slides made at random, drawn with the sizes of the page and then presented: every word is there, nothing covers another object, every
  // text fits in its box and no box leaves the slide.
  for (const size of [21, 28]) {
    await openEditor();
    const { html, words, drawn, fitting } = await ev(`(async () => {
      const [{ importLectureHtml }, { drawLectureDiagrams }, { openContentRuler }, { createLectureMath }, { resolveLectureTheme }, { buildLecturePage }] = await Promise.all(['/assets/js/lecture/import.js', '/assets/js/lecture/diagram.js',
        '/experiments/lecture-l2/content-ruler.js', '/assets/js/lecture/math.js', '/assets/js/lecture/theme.js', '/assets/js/lecture/page.js'].map(name => import(name)));
      let seed = ${size};
      const next = limit => (seed = seed * 48271 % 2147483647) % limit;
      const pick = list => list[next(list.length)];
      let word = 0;
      const text = longest => Array.from({ length: 1 + next(longest) }, () => 'w' + word++ + 'q' + 'a'.repeat(next(9))).join(' ');
      const diagram = () => {
        const sign = pick(['→', '→', '←', '↔', '↓', '']);
        const kind = () => pick([() => '<div class="node">' + text(3) + '</div>', () => '<div class="node">' + text(2) + '<br><small>' + text(4) + '</small></div>', () => '<div class="node">' + text(1) + ' \\\\(x^2\\\\)</div>',
          () => sign ? '<div><h4>' + text(1) + '</h4><p>' + text(3) + '</p></div>' : '<span class="key">' + text(2) + '</span>'])();
        return '<div class="diagram"><div>' + text(2) + '</div>' + Array.from({ length: 1 + next(8) }, () => (sign ? '<div class="arrow">' + sign + (next(3) ? '' : ' ' + text(4).slice(0, 38)) + '</div>' : ' ') + kind()).join('') + '</div>';
      };
      const other = () => pick([() => '<p>' + text(40) + '</p>', () => '<ul><li>' + text(5) + '</li><li>' + text(5) + '</li></ul>', () => '<pre>' + text(3) + '</pre>', () => '<p>\\\\[ \\\\frac{a}{b} \\\\]</p>',
        () => '<table><tr><td>' + text(2) + '</td><td>' + text(2) + '</td></tr></table>', () => '<h3>' + text(3) + '</h3>', diagram])();
      const some = () => Array.from({ length: next(3) }, other).join('');
      const source = Array.from({ length: 80 }, () => '<section class="slide"><h2>' + text(6) + '</h2>' + some() + diagram() + some() + '</section>').join('');
      const math = createLectureMath(document);
      const read = importLectureHtml('<body>' + source);
      const { lesson, report } = await drawLectureDiagrams(read, slide => openContentRuler(slide, resolveLectureTheme([{ size: ${size} }]), { label: name => name, math }));
      lesson.theme = { size: ${size} };
      return { html: buildLecturePage(lesson, { equations: await math.all(lesson) }), words: [...new Set(source.match(/w\\d+q/g))], drawn: report.filter(({ code }) => /^diagram(-tall)?$/.test(code)).length,
        fitting: [...new Set(report.filter(({ code }) => code === 'diagram').map(({ slide }) => slide))] };
    })()`);
    assert.deepEqual(words.filter(item => !html.includes(item)), [], 'Palavras perdidas');
    assert.ok(drawn > 50, `${drawn} desenhos`);
    await page.cdp('Page.navigate', { url: pathToFileURL(await write(`diagramas-${size}.html`, html)).href });
    await page.wait(() => ev("!!document.querySelector('.lecture-bar')"), 'Diagramas na apresentação');
    assert.deepEqual(await ev(`(async () => {
      const problems = [];
      const slides = [...document.querySelectorAll('main > section')];
      for (const [index, slide] of slides.entries()) {
        await new Promise(done => requestAnimationFrame(() => setTimeout(done)));
        const boxes = [...slide.querySelectorAll('.stage-object:not(.object-ghost)')].map(element => {
          const content = element.querySelector('.object-content');
          const shape = content.querySelector(':scope > [data-shape]');
          const [outside, inside] = [element, shape?.querySelector('.shape-label') ?? content.firstElementChild].map(item => item.getBoundingClientRect());
          const arrow = shape?.dataset.shape === 'arrow';
          const words = arrow && shape.querySelector('.shape-label') ? inside : null;
          // The words of an arrow are higher than its line, but not wider.
          return { id: content.firstElementChild.id, arrow, outside, words, spills: words ? inside.left < outside.left - 1 || inside.right > outside.right + 1
            : !arrow && (inside.left < outside.left - 1 || inside.right > outside.right + 1 || inside.top < outside.top - 1 || inside.bottom > outside.bottom + 1 || content.scrollHeight > content.clientHeight + 1) };
        });
        const sheet = slide.querySelector('.sheet').getBoundingClientRect();
        const say = (name, ...ids) => problems.push([index + 1, name, ...ids]);
        if (!sheet.width) say('slide fechado');
        // What the report gives as a diagram, without the notice of a tall slide, fits on the screen.
        if (${JSON.stringify(fitting)}.includes(index) && slide.querySelector('.sheet').offsetHeight > 540) say('slide mais alto que a tela');
        for (const { id, outside, spills } of boxes) {
          if (spills) say('texto fora da caixa', id);
          if (outside.left < sheet.left || outside.right > sheet.right || outside.bottom > sheet.bottom) say('fora do slide', id);
        }
        const solid = boxes.filter(({ arrow, words }) => !arrow || words).map(({ id, outside, words }) => ({ id, place: words ?? outside }));
        solid.forEach((a, at) => solid.slice(at + 1).forEach(b => {
          const [x, y] = [['right', 'left'], ['bottom', 'top']].map(([end, start]) => Math.min(a.place[end], b.place[end]) - Math.max(a.place[start], b.place[start]));
          if (x > 1 && y > 1) say('sobreposição', a.id, b.id);
        }));
        document.querySelector('[data-next]').click();
      }
      return problems.slice(0, 12);
    })()`), [], `Fonte de ${size}`);
    console.log(`OK: 80 slides ao acaso com diagramas, fonte de ${size}: ${drawn} desenhados, sem sobreposição, sem palavra perdida e sem texto fora da caixa.`);
  }
  await openEditor();

  // In the editor: the report says what became a drawing, a click takes the whole drawing, and the saved lesson opens as it was.
  await setFile(await write('rede.html', page2(`<section class="slide"><h2>Rede</h2><p>Antes</p><div class="diagram">${box('A', 'B', 'C')}</div><p>Depois</p></section><section class="slide"><h2>Foto</h2><img src="a.png" alt="x"><div class="diagram">${box('D', 'E')}</div></section>`)));
  await page.wait(() => ev("document.querySelector('#import-dialog').open"), 'Relatório dos diagramas');
  assert.deepEqual(await ev("[...document.querySelectorAll('#import-report li')].map(item => item.dataset.code).filter(code => /diagram/.test(code))"), ['diagram', 'diagram-line']);
  await click('#import-accept');
  await page.wait(() => ev("document.querySelectorAll('#slide-list li').length === 2"), 'Aula com diagrama');
  const places = () => ev("Object.fromEntries([...document.querySelectorAll('#blocks .stage-object[data-object]')].map(element => [element.dataset.object, [element.offsetLeft, element.offsetTop]]))");
  const drawing = ['diagrama-1', 'seta-1', 'forma-1', 'seta-2', 'forma-2'];
  const start = await places();
  assert.deepEqual(Object.keys(start), ['texto-1', ...drawing, 'texto-2']);
  await ev("document.querySelector('[data-object=\"forma-1\"]').click()");
  assert.deepEqual(await ev("[...document.querySelectorAll('#blocks .stage-object[data-selected]')].map(element => element.dataset.object)"), drawing);
  await ev("document.querySelector('[data-object=\"forma-1\"]').focus()");
  await page.cdp('Input.dispatchKeyEvent', { type: 'keyDown', key: 'ArrowRight', code: 'ArrowRight', windowsVirtualKeyCode: 39 });
  await page.cdp('Input.dispatchKeyEvent', { type: 'keyUp', key: 'ArrowRight', code: 'ArrowRight', windowsVirtualKeyCode: 39 });
  const moved = await places();
  const step = moved['diagrama-1'][0] - start['diagrama-1'][0];
  assert.ok(step > 0);
  assert.deepEqual(moved, Object.fromEntries(Object.entries(start).map(([id, [x, y]]) => [id, [x + (drawing.includes(id) ? step : 0), y]])));
  await click('#undo');
  assert.deepEqual(await places(), start);
  // What is added goes below everything, in one step of the history: the flow of this slide does not know where the drawing is.
  const lowest = await ev("Math.max(...[...document.querySelectorAll('#blocks .stage-object[data-object]')].map(element => element.offsetTop + element.offsetHeight))");
  for (const kind of ['text', 'equation', 'code']) {
    await click(`#add-${kind}`);
    const added = await page.wait(() => ev(`(() => { const element = document.querySelector('#blocks .stage-object[data-selected][data-positioned]'); return element && element.offsetTop; })()`), `Objeto novo: ${kind}`);
    assert.equal(added, lowest + 10, kind);
    await click('#undo');
    assert.deepEqual(await places(), start, kind);
  }
  await click('#save-lesson');
  const network = await page.wait(() => readFile(join(folder, 'rede-lecture.html'), 'utf8'), 'Aula com diagrama salva');
  assert.match(network, /<p>D → E<\/p>/);
  await setFile(await write('rede-de-novo.html', network));
  await page.wait(() => ev("document.querySelector('#file-name').textContent === 'rede-de-novo.html'"), 'Reabertura da aula com diagrama');
  assert.deepEqual(await places(), start);
  console.log('OK: no editor, o desenho importado é selecionado e movido inteiro, um objeto novo não o cobre, e tudo volta igual depois de salvar.');
  await openEditor();
  await ev(`Promise.all(['import', 'document', 'html'].map(name => import('/assets/js/lecture/' + name + '.js'))).then(([a, b, c]) => {
    window.convert = source => { try { const result = a.importLectureHtml(source); const html = b.serializeLecture(result.lesson); c.parseLectureHtml(html); return { ...result, html }; }
      catch (error) { return { error: error.code ?? error.stack }; } };
  })`);

  // Pages made at random: each word is in the lesson or in the report.
  const lostWords = await ev(`(() => {
    let seed = 11;
    const next = limit => (seed = seed * 48271 % 2147483647) % limit;
    const tags = ['div', 'p', 'span', 'b', 'a', 'ul', 'li', 'table', 'tr', 'td', 'th', 'pre', 'code', 'h2', 'h3', 'blockquote', 'figure', 'figcaption', 'section', 'nav',
      'button', 'aside', 'details', 'summary', 'dl', 'dd', 'label', 'form', 'header', 'footer', 'article', 'caption', 'svg', 'iframe', 'video', 'custom-tag', 'ol', 'sup', 'math', 'select', 'option', 'noscript'];
    const extra = ['', '', '', ' hidden', ' class="slide"', ' class="note"', ' class="answer" hidden', ' class="tab" style="display:none"', ' id="x"', ' id="A b"', ' href="#x"', ' href="https://a.example/"', ' colspan="3"', ' rowspan="2"', ' data-role="speaker-note"', ' style="color:red"'];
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
    const loud = `<html lang="pt"><head><title>T</title><link rel="stylesheet" href="${site}/css"><link rel="preload" as="image" href="${site}/preload"><style>@import "${site}/import";body{background:url(${site}/background)}.answer{display:none;background:url(${site}/answer)}</style><script src="${site}/script"></script></head>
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
