// The lesson as a SCORM activity: the menu of the editor, the .zip, and the page of it in an LMS of a few lines, in a frame, as Moodle does.
// What the real Moodle does is scripts/benchmarks/lecture-scorm/moodle.mjs. See docs/EEVL-LECTURE-SCORM.md.
import assert from 'node:assert/strict';
import http from 'node:http';
import { launchPage, sleep } from './lib/browser-page.mjs';
import { exportScorm, openLesson } from './lib/lecture-scorm.mjs';

const ID = 'cd'.repeat(16), KEY = `eevl-lecture-answers/1/${ID}`;
const statement = '<div data-part="statement"><p>Enunciado.</p></div>', solution = '<div data-part="solution" hidden><p>Explicação.</p></div>';
const slide = (id, content, attrs = '') => `<section${attrs} id="s-${id}"><h2>${id}</h2>${content}</section>`;
const LESSON = `<!doctype html>\n<html lang="pt-BR">\n<head>\n<meta charset="utf-8">\n<title>Aula &amp; nota</title>\n</head>\n<body>\n<main data-eevl-lecture-version="1" data-lesson-id="${ID}" lang="pt-BR">\n<h1>Aula &amp; nota</h1>
${[slide('inicio', '<div data-role="text" id="texto"><p>Com uma equação: <code data-math="inline">x^2</code>.</p></div>'),
  slide('escolha', `<div data-role="question" data-question="choice" data-weight="3" data-penalty="50" id="escolha">${statement}<ol data-part="options"><li data-grade="100"><p>certa</p></li><li><p>errada</p></li></ol>${solution}</div>`),
  slide('calculada', `<div data-role="question" data-question="calculated" id="calculada"><div data-part="statement"><p>Dobro de <span data-parameter="x"></span>?</p></div><ul data-part="parameters" hidden><li data-name="x" data-min="1" data-max="50" data-step="1"></li></ul>
    <pre data-part="script" hidden><code>function y = resposta(x)\n  y = 2*x;\nend</code></pre><ul data-part="answers" hidden><li data-name="y" data-tolerance="0.01"></li></ul></div>`),
  slide('dissertativa', `<div data-role="question" data-question="essay" id="dissertativa">${statement}${solution}</div>`),
  slide('oculto', `<div data-role="question" data-question="truefalse" data-answer="true" id="oculta">${statement}</div>`, ' data-skip="true"')].join('\n')}\n</main>\n</body>\n</html>`;

// The window of the LMS keeps the attempt in its own localStorage, apart by the address: ?attempt=1. `deaf` is a server that lost the session.
const player = `<!doctype html><meta charset="utf-8"><title>LMS</title><iframe id="scorm_object" style="width:100%;height:95vh;border:0" allow="fullscreen"></iframe><script>
const name = 'lms' + location.search, values = JSON.parse(localStorage.getItem(name) ?? 'null') ?? { 'cmi.core.student_id': '7', 'cmi.core.student_name': 'Ana Silva', 'cmi.core.lesson_status': 'not attempted', 'cmi.core.credit': 'credit', 'cmi.core.lesson_mode': 'normal' };
let waiting = {}; const seen = { ...values };
const put = () => { Object.assign(values, waiting); waiting = {}; localStorage.setItem(name, JSON.stringify(values)); return 'true'; };
window.API = { LMSInitialize: () => String(!location.search.includes('closed')), LMSGetLastError: () => '0', LMSGetValue: name => seen[name] ?? '', LMSCommit: put, LMSFinish: put,
  LMSSetValue: (name, value) => { if (name === 'cmi.suspend_data' && value.length > 4096) return 'false'; seen[name] = waiting[name] = value; return 'true'; } };
document.querySelector('iframe').src = '/pluginfile.php/31/mod_scorm/content/1/index.html';
</script>`;
let lesson = '', deaf = false;
const server = http.createServer((request, response) => {
  if (request.url.startsWith('/player')) { response.writeHead(200, { 'content-type': 'text/html' }); response.end(player); return; }
  if (request.method === 'HEAD' && deaf) { response.writeHead(303, { location: '/login' }); response.end(); return; }
  response.writeHead(request.url === '/login' ? 404 : 200, { 'content-type': 'text/html' });
  response.end(request.method === 'HEAD' ? '' : lesson);
});
await new Promise(done => { server.listen(0, '127.0.0.1', done); });
const site = `http://127.0.0.1:${server.address().port}`;

const page = await launchPage({ shots: process.env.SHOTS }), { ev, wait, cdp } = page;
const inside = expression => ev(`((window) => { const document = window.document; return (${expression}); })(document.querySelector('#scorm_object').contentWindow)`);
const enter = async (search = '?attempt=1') => {
  await cdp('Page.navigate', { url: 'about:blank' });
  await wait(() => ev("location.href === 'about:blank'"), 'Saída');
  await cdp('Page.navigate', { url: `${site}/player${search}` });
  await wait(() => inside("!!document.querySelector('.lecture-bar') && !!document.querySelector('.lecture-scorm')").catch(() => false), 'Aula no LMS');
  await sleep(400);
};
const values = async (search = '?attempt=1') => JSON.parse(await ev(`localStorage.getItem('lms${search}')`));
const notice = () => inside("(item => [item.dataset.scormNotice, item.firstChild.textContent])(document.querySelector('.lecture-scorm'))");
const press = (id, name) => inside(`([...document.querySelectorAll('#${id} .question-tools > button')].find(button => !button.hidden && button.textContent === ${JSON.stringify(name)}).click(), 1)`);
const until = (state, text) => wait(async () => { const [now, words] = await notice(); return now === state && words.includes(text); }, `Aviso: ${text}`);

try {
  await page.size(1280, 900);
  await openLesson(page, LESSON);
  const { summary, report, files } = await exportScorm(page, async () => { await page.shot('scorm-janela'); });
  assert.match(summary, /^aula-moodle\.zip, [\d,]+ MB\./);
  assert.match(report, /Questões que valem nota: 2\./);
  assert.match(report, /Dissertativas: 1\./);
  assert.deepEqual(Object.keys(files), ['imsmanifest.xml', 'index.html']);
  assert.match(files['imsmanifest.xml'], /<title>Aula &amp; nota<\/title>/);
  assert.equal(await ev(`(new DOMParser().parseFromString(${JSON.stringify(files['imsmanifest.xml'])}, 'application/xml').querySelector('parsererror, resource')?.getAttribute('href'))`), 'index.html');
  assert.match(await ev("document.querySelector('#status').textContent"), /^aula-moodle\.zip baixado\./);
  // Giving up downloads nothing.
  const count = await ev('window.savedFiles.length');
  await ev("(document.querySelector('#scorm-export').click(), 1)");
  await wait(() => ev("document.querySelector('#scorm-dialog').open"), 'Janela de novo');
  await ev("(document.querySelector('#scorm-cancel').click(), 1)");
  await sleep(200);
  assert.deepEqual(await ev("[window.savedFiles.length, document.querySelector('#scorm-dialog').open, document.querySelector('#status').textContent]"), [count, false, 'Exportação cancelada. A aula não mudou.']);
  // The page of the package is a lesson that the editor opens.
  assert.deepEqual(await ev(`(async () => { const { parseLectureHtml } = await import('/assets/js/lecture/html.js'); const { title, slides } = parseLectureHtml(${JSON.stringify(files['index.html'])}); return [title, slides.length]; })()`), ['Aula & nota', 5]);
  console.log('OK: o menu gera o pacote, com o manifesto e a página, e diz antes o que vai nele.');

  lesson = files['index.html'];
  await enter();
  assert.deepEqual(await notice(), ['ready', 'Conectado ao Moodle como Ana Silva.']);
  await page.shot('scorm-aula');
  await inside("(window.location.hash = '#s-escolha', document.querySelectorAll('#escolha input')[1].click(), 1)"); await press('escolha', 'Conferir');
  await until('saved', 'nota 0 de 100 (1 de 2 questões)');
  await press('escolha', 'Recomeçar');
  await inside("(document.querySelectorAll('#escolha input')[0].click(), 1)"); await press('escolha', 'Conferir');
  await until('saved', 'nota 37,5 de 100');
  await inside(`(() => { const field = document.querySelector('#calculada input[type=text]'); field.value = String(2 * Number(document.querySelector('#calculada [data-parameter]').textContent)); field.dispatchEvent(new window.Event('input')); return 1; })()`);
  await inside("(window.location.hash = '#s-calculada', 1)");
  await sleep(300);
  await press('calculada', 'Conferir');
  await wait(async () => (await values())['cmi.core.score.raw'] === '62.5', 'Questão calculada', 30000);
  const kept = await values();
  assert.deepEqual([kept['cmi.core.lesson_status'], kept['cmi.interactions.0.weighting'], kept['cmi.interactions.2.result']], ['completed', '3', 'neutral']);
  const number = await inside("document.querySelector('#calculada [data-parameter]').textContent");
  console.log('OK: peso, desconto e questão com script chegam ao registro; a dissertativa fica sem correção, e a do slide oculto não conta.');

  // Coming back: the same values, the answers and the slide. Nothing of it is in the storage that all the students of the computer have.
  await enter();
  assert.deepEqual([await inside('window.location.hash'), await inside("document.querySelector('#calculada [data-parameter]').textContent"), await inside("document.querySelectorAll('#escolha input')[0].checked")], ['#s-calculada', number, true]);
  assert.match((await notice())[1], /Nota até agora: 62,5 de 100/);
  assert.deepEqual(await ev("Object.keys(localStorage).filter(name => name.startsWith('eevl-'))"), []);
  console.log('OK: ao reabrir voltam o slide, as respostas e os valores sorteados, sem usar o armazenamento comum.');

  // The server does not know the student anymore, and then another attempt.
  await enter('?attempt=2');
  assert.equal(await inside("document.querySelectorAll('#escolha input:checked').length"), 0);
  deaf = true;
  await inside("(document.querySelectorAll('#escolha input')[0].click(), 1)"); await press('escolha', 'Conferir');
  await until('failed', 'guardadas nesta aba');
  await inside("(window.location.hash = '#s-escolha', 1)");
  await page.shot('scorm-falha');
  deaf = false;
  await inside("(document.querySelector('.lecture-scorm button').click(), 1)");
  await until('saved', 'nota 75 de 100');
  console.log('OK: uma falha é dita, com o que fazer, e Tentar de novo registra.');

  // What was checked last is still known after another opening: changed, and then as it was, it is not another mistake.
  await enter('?attempt=3');
  const choose = async at => { await inside(`(document.querySelectorAll('#escolha input')[${at}].click(), 1)`); };
  await choose(1); await press('escolha', 'Conferir');
  await until('saved', 'nota 0 de 100');
  await enter('?attempt=3');
  await choose(0); await choose(1); await press('escolha', 'Conferir');
  assert.equal(await inside("document.querySelector('#escolha .question-message').textContent"), 'Errado.');
  await choose(0); await press('escolha', 'Conferir');
  await until('saved', 'nota 37,5 de 100');
  console.log('OK: a mesma resposta não conta duas vezes, também depois de reabrir.');

  // Without a session, with what another student left there.
  await ev(`(localStorage.setItem(${JSON.stringify(KEY)}, '{"escolha":{}}'), 1)`);
  await enter('?closed');
  assert.equal((await notice())[0], 'closed');
  await inside("(document.querySelectorAll('#escolha input')[0].click(), 1)"); await press('escolha', 'Conferir');
  assert.deepEqual([await inside("document.querySelector('#escolha .question-message').textContent"), await ev(`localStorage.getItem(${JSON.stringify(KEY)})`)], ['Certo.', '{"escolha":{}}']);
  console.log('OK: sem sessão a aula avisa, e não lê nem muda o armazenamento comum.');

  // The notice is not for paper, and the page has no style nor script out of its policy.
  await cdp('Emulation.setEmulatedMedia', { media: 'print' });
  assert.equal(await inside("window.getComputedStyle(document.querySelector('.lecture-scorm')).display"), 'none');
  assert.deepEqual(page.runtimeErrors.filter(text => !/\/login/.test(text)), []);
} finally { await page.close(); server.close(); }
