// The package of the editor in a real Moodle, on this computer (moodle/install.sh). Development only.
//   node scripts/benchmarks/lecture-scorm/moodle.mjs <moodle folder> [address]
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { launchPage, sleep } from '../../lib/browser-page.mjs';
import { buildScorm } from './build.mjs';

const [moodle, site = 'http://localhost:8085'] = process.argv.slice(2);
assert.ok(moodle, 'Diga a pasta do Moodle.');
const php = (name, ...args) => JSON.parse(execFileSync('php', ['-d', 'max_input_vars=5000', fileURLToPath(new URL(`moodle/${name}.php`, import.meta.url)), moodle, ...args.map(String)], { encoding: 'utf8' }));
const folder = await mkdtemp(join(tmpdir(), 'eevl-scorm-')), file = join(folder, 'aula.zip');
await writeFile(file, await buildScorm());
// Everything that a lesson can have and that the first one has not: questions with a script, an algorithm, an application inside the lesson, and a narration.
const guide = await readFile(new URL('../../../docs/EEVL-LECTURE-AI.md', import.meta.url), 'utf8'), program = /<div data-role="question" data-question="algorithm"[^]*?\n<\/div>\n/.exec(guide)[0];
// Silence: frames of 24 ms, MPEG-2 layer III, 8 kbit/s, 24 kHz, mono.
const silence = Buffer.concat(Array.from({ length: 50 }, () => Buffer.from([0xff, 0xf3, 0x14, 0xc4, ...Array(20).fill(0)]))).toString('base64');
const app = 'https://lucasbellinaso.github.io/electrical-engineering-virtual-lab/simulators/digital-communications/entropy-coding/index.html';
const wide = join(folder, 'completa.html'), full = join(folder, 'completa.zip');
await writeFile(wide, `<!doctype html>\n<html lang="pt-BR">\n<head>\n<meta charset="utf-8">\n<title>Aula completa</title>\n</head>\n<body>\n<main data-eevl-lecture-version="1" data-lesson-id="${'e1'.repeat(16)}" lang="pt-BR">\n<h1>Aula completa</h1>
<section id="fala"><h2>Fala</h2><div data-role="text" id="texto"><p>Texto.</p></div><aside data-role="narration" hidden><p>Primeira fala.</p><audio preload="none" src="data:audio/mpeg;base64,${silence}"></audio></aside></section>
<section id="simula"><h2>Aplicativo</h2><div data-app="entropy-coding" data-app-view="compact" data-app-from="lesson" id="aplicativo"><a href="${app}">Codificação de entropia</a></div></section>
<section id="calculo"><h2>Calculada</h2><div data-role="question" data-question="calculated" data-weight="3" id="calculada"><div data-part="statement"><p>Dobro de <span data-parameter="x"></span>?</p></div><ul data-part="parameters" hidden><li data-name="x" data-min="1" data-max="50" data-step="1"></li></ul>
<pre data-part="script" hidden><code>function y = resposta(x)\n  y = 2*x;\nend</code></pre><ul data-part="answers" hidden><li data-name="y" data-tolerance="0.01"></li></ul></div></section>
<section id="programa"><h2>Algoritmo</h2>${program}</section>\n</main>\n</body>\n</html>`);
await writeFile(full, await buildScorm(wide));
// More questions than the grades of them can fit in 4096 characters.
const crowd = Array.from({ length: 110 }, (_, index) => `questao-${index + 1}`), many = join(folder, 'muitas.html'), manyZip = join(folder, 'muitas.zip');
await writeFile(many, `<!doctype html>\n<html lang="pt-BR">\n<head>\n<meta charset="utf-8">\n<title>Muitas questões</title>\n</head>\n<body>\n<main data-eevl-lecture-version="1" data-lesson-id="${'e2'.repeat(16)}" lang="pt-BR">\n<h1>Muitas questões</h1>
${crowd.map(id => `<section id="s-${id}"><h2>${id}</h2><div data-role="question" data-question="truefalse" data-answer="true" id="${id}"><div data-part="statement"><p>Enunciado.</p></div></div></section>`).join('\n')}\n</main>\n</body>\n</html>`);
await writeFile(manyZip, await buildScorm(many));
const activity = php('course', `Aula RC ${Date.now()}`, file).cmid, popup = php('course', `Aula RC em janela ${Date.now()}`, file, 1).cmid;
/** The same package again, in two other activities. */
const [twin, other] = [2, 3].map(count => php('course', `Aula RC ${count} ${Date.now()}`, file).cmid);
const complete = php('course', `Aula completa ${Date.now()}`, full).cmid;
const crowded = php('course', `Muitas questões ${Date.now()}`, manyZip).cmid;

const RIGHT = 'function r = resposta(valor, passos)\n  r = valor;\n  while passos > 0\n    r = r - (r^2 - valor)/(2*r);\n    passos = passos - 1;\n  end\nend';
const page = await launchPage({ shots: process.env.SHOTS ?? null, args: ['--mute-audio'] }), { wait, shot } = page;
/** A page that does not answer is a defect to find, and not a test that never ends. */
const timed = (run, label) => {
  let timer;
  return Promise.race([run, new Promise((_done, fail) => { timer = setTimeout(() => fail(new Error(`Sem resposta: ${label.slice(0, 200)}`)), 20000); })]).finally(() => clearTimeout(timer));
};
const ev = expression => timed(page.ev(expression), expression), cdp = (method, params) => timed(page.cdp(method, params), `${method} ${JSON.stringify(params ?? {})}`);
/** The window of the lesson: in the frame of the player, or in the one of the window that Moodle opened. */
let place = "document.querySelector('#scorm_object').contentWindow";
const inside = expression => ev(`((window) => { const document = window.document, localStorage = window.localStorage; return (${expression}); })(${place})`);
const state = async (user, module = activity) => { const { attempts, grade } = php('state', module)[user]; return { attempts, grade, last: Object.values(attempts).at(-1) }; };
const go = async address => { await cdp('Page.navigate', { url: 'about:blank' }); await wait(() => ev("location.href === 'about:blank'"), 'Saída'); await cdp('Page.navigate', { url: address }); await wait(() => ev("location.href !== 'about:blank' && document.readyState === 'complete'"), address, 60000); };
const login = async user => {
  // The last record of the lesson before goes with the cookies of its student.
  await cdp('Page.navigate', { url: 'about:blank' }); await sleep(1000);
  await cdp('Network.clearBrowserCookies');
  await go(`${site}/login/index.php`);
  await ev(`(document.querySelector('#username').value = '${user}', document.querySelector('#password').value = 'aluno', document.querySelector('#loginbtn').click(), 1)`);
  await wait(() => ev("!!document.querySelector('#user-menu-toggle, .usermenu .userbutton')"), `Entrada de ${user}`, 30000);
};
const notice = () => inside("(item => [item.dataset.scormNotice, item.firstChild.textContent])(document.querySelector('[data-scorm-notice]'))");
const loaded = () => wait(() => inside("!!document.querySelector('.lecture-bar') && !!document.querySelector('[data-scorm-notice]')").catch(() => false), 'Aula no Moodle', 60000);
const enter = async ({ module = activity, again = false } = {}) => {
  await go(`${site}/mod/scorm/view.php?id=${module}`);
  if (again) await ev("(document.querySelector('#scormviewform [name=newattempt][type=checkbox]').checked = true, 1)");
  await ev("((document.querySelector('#scormviewform [name=mode][value=normal]') ?? document.querySelector('#scormviewform [type=submit]')).click(), 1)");
  await loaded();
};
const slide = async id => { await inside(`(document.querySelector('[data-next]'), window.location.hash = '#${id}', 1)`); await sleep(300); };
const texts = (id, values) => inside(`(() => { const fields = [...document.querySelectorAll('#${id} input:not([type=radio])')]; ${JSON.stringify(values)}.forEach((value, at) => { fields[at].value = value; fields[at].dispatchEvent(new window.Event('input', { bubbles: true })); fields[at].dispatchEvent(new window.Event('change', { bubbles: true })); }); return fields.length; })()`);
const option = (id, at) => inside(`(document.querySelectorAll('#${id} input[type=radio]')[${at}].click(), 1)`);
const check = async id => { await inside(`(document.querySelector('#${id} .question-check').click(), 1)`); await sleep(1200); };
const verdict = id => inside(`document.querySelector('#${id} .question-message').textContent.trim()`);

try {
  await page.size(1280, 900);
  await cdp('Network.enable');
  console.log(`${(await cdp('Browser.getVersion')).product}, Moodle ${execFileSync('php', ['-r', `define('MOODLE_INTERNAL', 1); define('MATURITY_STABLE', 200); include '${moodle}/version.php'; echo $release;`], { encoding: 'utf8' })}, ${execFileSync('git', ['-c', 'safe.directory=*', '-C', moodle, 'rev-parse', 'HEAD'], { encoding: 'utf8' }).trim()}`);

  await login('ana');
  await enter();
  assert.deepEqual(await notice(), ['ready', 'Conectado ao Moodle como Ana Silva.']);
  await texts('questao-corte', ['1,6']);
  await inside("(select => { select.selectedIndex = 1; select.dispatchEvent(new window.Event('change', { bubbles: true })); return 1; })(document.querySelector('#questao-corte select'))");
  await check('questao-corte');
  assert.deepEqual(await notice(), ['saved', 'Registrado no Moodle: nota 33,33 de 100 (1 de 3 questões).']);
  let ana = await state('ana');
  assert.deepEqual([ana.grade, ana.last['cmi.core.lesson_status'], Object.keys(ana.attempts).length], [33.33, 'incomplete', 1]);
  await shot('moodle-nota');
  console.log('OK: a nota da primeira questão chega ao livro de notas:', ana.grade);

  await texts('questao-lacunas', ['20', '45']);
  await check('questao-lacunas');
  ana = await state('ana');
  assert.equal(ana.grade, 50);
  console.log('OK: resposta parcialmente certa, nota', ana.grade);

  // What is only written, without a check, is kept too.
  await option('questao-tipo', 1);
  await go(`${site}/my/`);
  await enter();
  assert.match((await notice())[1], /Nota até agora: 50 de 100/);
  assert.deepEqual([await verdict('questao-corte'), await inside("document.querySelector('#questao-corte input').value"), await inside("document.querySelectorAll('#questao-tipo input')[1].checked")], ['Certo.', '1,6', true]);
  ana = await state('ana');
  assert.deepEqual([Object.keys(ana.attempts).length, ana.last['cmi.core.session_time'] !== undefined || ana.last['cmi.core.total_time'] !== undefined], [1, true]);
  console.log('OK: sair e voltar continua a mesma tentativa, com as respostas; suspend_data tem', ana.last['cmi.suspend_data'].length, 'caracteres');

  // Another student, in the same browser.
  await login('beto');
  await enter();
  assert.deepEqual(await notice(), ['ready', 'Conectado ao Moodle como Beto Souza.']);
  assert.deepEqual([await inside("document.querySelector('#questao-corte input').value"), await inside("document.querySelectorAll('#questao-tipo input:checked').length"), (await state('beto')).grade], ['', 0, null]);
  assert.equal(await ev("Object.keys(localStorage).filter(name => name.startsWith('eevl-')).length"), 0);
  console.log('OK: outro aluno no mesmo navegador não vê as respostas do primeiro.');

  await login('ana');
  const beto = await state('beto');
  assert.deepEqual([beto.grade, beto.last['cmi.core.lesson_status']], [null, 'incomplete']);
  console.log('OK: quem só abre e sai fica sem nota, e a atividade não consta como terminada.');
  await enter();
  await option('questao-tipo', 0); await check('questao-tipo');
  await texts('questao-lacunas', ['20', '-90']); await check('questao-lacunas');
  ana = await state('ana');
  assert.deepEqual([ana.grade, ana.last['cmi.core.lesson_status']], [100, 'completed']);
  console.log('OK: terminada, nota', ana.grade, 'e situação', ana.last['cmi.core.lesson_status']);
  await go(`${site}/my/`);
  await enter();
  const back = await notice();
  console.log('Reaberta depois de terminada:', back.join(' · '));
  assert.equal(back[0], 'review');
  assert.equal(await verdict('questao-tipo'), 'Certo.');

  await enter({ again: true });
  assert.equal(await inside("document.querySelector('#questao-corte input').value"), '', 'A segunda tentativa começa vazia');
  await option('questao-tipo', 2); await check('questao-tipo');
  ana = await state('ana');
  assert.deepEqual([Object.keys(ana.attempts).length, ana.attempts[1]['cmi.core.score.raw'], ana.last['cmi.core.score.raw'], ana.grade], [2, '100', '0', 100]);
  console.log('OK: segunda tentativa com nota 0; o livro fica com a maior,', ana.grade);

  // Full screen, with a click of the mouse, and an answer there.
  const at = await ev(`(() => { const frame = document.querySelector('#scorm_object'); frame.scrollIntoView({ block: 'end' }); const outer = frame.getBoundingClientRect(), box = frame.contentDocument.querySelector('[data-fullscreen]').getBoundingClientRect(); return { x: outer.x + box.x + box.width / 2, y: outer.y + box.y + box.height / 2 }; })()`);
  for (const type of ['mousePressed', 'mouseReleased']) await cdp('Input.dispatchMouseEvent', { type, ...at, button: 'left', clickCount: 1 });
  await wait(() => inside('!!document.fullscreenElement'), 'Tela cheia', 5000);
  await texts('questao-lacunas', ['20', '-90']); await check('questao-lacunas');
  assert.deepEqual([await inside('!!document.fullscreenElement'), (await state('ana')).last['cmi.core.score.raw']], [true, '33.33']);
  await shot('moodle-tela-cheia');
  await inside('document.exitFullscreen().then(() => 1)');
  console.log('OK: tela cheia dentro da atividade, e a nota continua a ser registrada.');

  // Without the network, and then with it again.
  await cdp('Network.emulateNetworkConditions', { offline: true, latency: 0, downloadThroughput: -1, uploadThroughput: -1 });
  await texts('questao-corte', ['1591']); await check('questao-corte');
  assert.equal((await notice())[0], 'failed', JSON.stringify(await notice()));
  assert.equal((await state('ana')).last['cmi.core.score.raw'], '33.33');
  await shot('moodle-falha');
  await cdp('Network.emulateNetworkConditions', { offline: false, latency: 0, downloadThroughput: -1, uploadThroughput: -1 });
  await inside("(document.querySelector('[data-scorm-notice] button').click(), 1)"); await sleep(1000);
  assert.deepEqual([(await notice())[0], (await state('ana')).last['cmi.core.score.raw']], ['saved', '66.67']);
  console.log('OK: sem rede a aula avisa que o registro falhou, e Tentar de novo o envia.');

  // The session of Moodle ended while the lesson was open. The student enters again, in the same tab.
  await cdp('Network.clearBrowserCookies');
  await texts('questao-lacunas', ['20', '-80']); await sleep(2500);
  assert.equal((await notice())[0], 'failed');
  const before = (await state('ana')).last;
  await login('ana');
  await enter();
  await wait(async () => (await notice())[0] === 'saved', 'Registro do que ficou na aba');
  assert.equal(await inside("[...document.querySelectorAll('#questao-lacunas input')].at(-1).value"), '-80');
  ana = await state('ana');
  assert.notEqual(ana.last['cmi.suspend_data'], before['cmi.suspend_data']);
  assert.deepEqual([Object.keys(ana.attempts).length, ana.last['cmi.core.score.raw']], [2, '66.67']);
  console.log('OK: com a sessão encerrada a aula avisa; ao entrar de novo, o que ficou na aba é registrado.');

  // Another entrance in Moodle, with this lesson still open: the server answers, and refuses the key of the old session.
  await login('beto');
  await enter();
  await cdp('Network.clearBrowserCookies');
  await ev(`(async () => { const page = await (await fetch('/login/index.php')).text(), token = /name="logintoken" value="([^"]+)"/.exec(page)[1];
    await fetch('/login/index.php', { method: 'POST', body: new URLSearchParams({ logintoken: token, username: 'beto', password: 'aluno' }) }); return 1; })()`);
  await option('questao-tipo', 0); await check('questao-tipo'); await sleep(1000);
  assert.deepEqual([(await notice())[0], (await state('beto')).grade], ['lost', null]);
  await go(`${site}/my/`);
  await enter();
  await wait(async () => (await notice())[0] === 'saved', 'Registro depois de recusado');
  assert.equal((await state('beto')).grade, 33.33);
  console.log('OK: um registro recusado pelo Moodle é feito ao reabrir a atividade.');

  // More than the 4096 characters of SCORM 1.2. A Moodle as it is installed takes up to 64000; one that keeps to the standard refuses.
  const long = `ação ${'9'.repeat(5000)}`, field = "document.querySelector('#questao-corte input').value";
  await texts('questao-corte', [long]); await sleep(2500);
  assert.deepEqual([(await notice())[0], (await state('beto')).grade, (await state('beto')).last['cmi.suspend_data'].length > 5000], ['saved', 33.33, true]);
  await go(`${site}/my/`);
  await enter();
  assert.equal(await inside(field), long);
  console.log('OK: o Moodle com a configuração padrão guarda mais de 4.096 caracteres.');
  const strict = value => execFileSync('php', [join(moodle, 'admin/cli/cfg.php'), '--component=scorm', '--name=scormstandard', `--set=${value}`]);
  strict(1);
  try {
    await go(`${site}/my/`);
    await enter();
    await texts('questao-corte', [`${long}9`]); await sleep(2500);
    assert.deepEqual([(await notice())[0], (await state('beto')).grade, (await state('beto')).last['cmi.suspend_data'].length <= 4096], ['cut', 33.33, true]);
    await go(`${site}/my/`);
    await enter();
    assert.equal(await inside(field), `${long}9`);
    await texts('questao-corte', ['1591']); await check('questao-corte');
    assert.deepEqual([(await notice())[0], (await state('beto')).grade], ['saved', 66.67]);
  } finally { strict(0); }
  console.log('OK: com os limites do padrão, a resposta longa fica na aba, e a nota é registrada.');

  // Something of a finished attempt waits in the tab, and the student asks for another one.
  await texts('questao-lacunas', ['20', '-90']); await check('questao-lacunas');
  assert.equal((await state('beto')).last['cmi.core.lesson_status'], 'completed');
  await cdp('Network.clearBrowserCookies');
  const waits = () => inside("Object.keys(window.sessionStorage).some(name => name.startsWith('eevl-lecture-scorm/'))");
  await inside("([...document.querySelectorAll('#questao-tipo button')].find(button => button.textContent === 'Recomeçar').click(), 1)"); await sleep(1500);
  assert.equal(await waits(), true);
  await login('beto');
  await enter({ again: true });
  let beto2 = await state('beto');
  assert.deepEqual([await inside("document.querySelector('#questao-corte input').value"), await inside("document.querySelectorAll('#questao-tipo input:checked').length"), Object.keys(beto2.attempts).length, beto2.last['cmi.core.score.raw'], beto2.grade], ['', 0, 2, undefined, 100]);
  console.log('OK: o que ficou na aba não passa para outra tentativa.');

  // The session ends before the first answer of an activity, and the student goes to another one, with the same package.
  // (Without the network of the page Chrome still sends the beacon of who leaves, and Moodle records it.)
  await login('ana');
  await enter({ module: twin });
  await wait(async () => (await state('ana', twin)).last?.['cmi.suspend_data'], 'Nome da tentativa no Moodle');
  await cdp('Network.clearBrowserCookies');
  await option('questao-tipo', 0); await check('questao-tipo');
  assert.equal((await notice())[0], 'failed');
  await login('ana');
  await enter({ module: other });
  assert.deepEqual([await inside("document.querySelectorAll('#questao-tipo input:checked').length"), (await state('ana', other)).grade, (await state('ana', twin)).grade], [0, null, null]);
  await enter({ module: twin });
  await wait(async () => (await state('ana', twin)).grade === 33.33, 'Registro na atividade de origem');
  console.log('OK: o que ficou na aba não passa para outra atividade com o mesmo pacote, e volta para a de origem.');

  // Starting again what was right: it is for practice, and the grade stays.
  await texts('questao-corte', ['1591']); await check('questao-corte');
  assert.equal((await state('ana', twin)).grade, 66.67);
  for (const id of ['questao-corte', 'questao-tipo']) await inside(`([...document.querySelectorAll('#${id} button')].find(button => button.textContent === 'Recomeçar').click(), 1)`);
  await sleep(2500);
  await go(`${site}/my/`);
  await enter({ module: twin });
  assert.deepEqual([await inside("document.querySelector('#questao-corte input').value"), await inside("document.querySelectorAll('#questao-tipo input:checked').length")], ['', 0]);
  await option('questao-tipo', 2); await check('questao-tipo');
  ana = await state('ana', twin);
  assert.deepEqual([ana.last['cmi.core.score.raw'], ana.grade], ['66.67', 66.67]);
  console.log('OK: recomeçar limpa as respostas, também no Moodle, e a nota fica em', ana.grade);

  // The other lesson.
  await enter({ module: complete });
  await inside("(document.querySelector('[data-narration]').click(), 1)");
  await wait(() => inside("document.querySelector('main > section:not([hidden])').id === 'simula'"), 'A fala passa ao segundo slide', 20000);
  await wait(() => inside("!!document.querySelector('#aplicativo iframe')?.contentDocument || !!document.querySelector('#aplicativo iframe')"), 'Aplicativo');
  await sleep(1500);
  await shot('moodle-aplicativo');
  await slide('calculada');
  await texts('calculada', [String(2 * Number(await inside("document.querySelector('#calculada [data-parameter]').textContent")))]); await check('calculada');
  await wait(async () => (await state('ana', complete)).grade === 75, 'Questão com script', 30000);
  await slide('questao-algoritmo');
  await inside(`(() => { const x = document.querySelector('#questao-algoritmo textarea'); x.value = ${JSON.stringify(RIGHT)}; x.dispatchEvent(new window.Event('input')); return 1; })()`);
  await check('questao-algoritmo');
  await wait(async () => (await state('ana', complete)).grade === 100, 'Algoritmo', 30000);
  ana = await state('ana', complete);
  await shot('moodle-algoritmo');
  await go(`${site}/my/`);
  assert.deepEqual([ana.last['cmi.core.lesson_status'], (await state('ana', complete)).last['cmi.core.lesson_location']], ['completed', 'programa']);
  console.log('OK: narração, aplicativo dentro da aula, questão com script e algoritmo; suspend_data tem', ana.last['cmi.suspend_data'].length, 'caracteres.');

  // Not even the grades fit, and the student goes on in another browser: here, a tab that kept nothing.
  strict(1);
  try {
    await enter({ module: crowded });
    const right = ids => inside(`(${JSON.stringify(ids)}.forEach(id => { const item = document.querySelector('#' + id); item.querySelector('input').click(); [...item.querySelectorAll('.question-tools > button')].find(button => button.textContent === 'Conferir').click(); }), 1)`);
    await right(crowd.slice(0, 99));
    await wait(async () => (await state('ana', crowded)).grade === 90, 'Nota de 99 questões', 30000);
    assert.equal((await notice())[0], 'cut');
    await go(`${site}/my/`);
    await ev('(sessionStorage.clear(), 1)');
    await enter({ module: crowded });
    assert.match((await notice())[1], /Nota até agora: 90 de 100\. O detalhe das questões respondidas antes não coube/);
    await inside("(document.querySelectorAll('#questao-1 input')[1].click(), 1)"); await check('questao-1');
    ana = await state('ana', crowded);
    assert.deepEqual([ana.grade, ana.last['cmi.core.score.raw'], ana.last['cmi.interactions_0.result'], ana.last['cmi.interactions_98.result']], [90, '90', 'correct', 'correct']);
    await right(crowd);
    await wait(async () => (await state('ana', crowded)).grade === 100, 'Nota de todas', 30000);
    assert.equal((await state('ana', crowded)).last['cmi.core.lesson_status'], 'completed');
  } finally { strict(0); }
  console.log('OK: com 110 questões e os limites do padrão, a nota e os resultados ficam no Moodle em outro navegador, e a aula termina.');

  // A session that does not open: what is in localStorage is of anybody.
  const { identifier } = await cdp('Page.addScriptToEvaluateOnNewDocument', { source: "if (location.pathname.endsWith('/player.php')) { let api; Object.defineProperty(window, 'API', { configurable: true, get: () => api, set: value => { value.LMSInitialize = () => 'false'; api = value; } }); }" });
  await ev(`(localStorage.setItem('eevl-lecture-answers/1/' + ${JSON.stringify(/data-lesson-id="([0-9a-f]+)"/.exec(await readFile(new URL('aula.html', import.meta.url), 'utf8'))[1])}, JSON.stringify({ 'questao-tipo': { hash: 'x', answer: 1 } })), 1)`);
  const common = await ev('JSON.stringify(localStorage)');
  await enter({ module: twin });
  assert.equal((await notice())[0], 'closed');
  await option('questao-tipo', 0); await check('questao-tipo');
  assert.deepEqual([await verdict('questao-tipo'), await ev("JSON.stringify(Object.fromEntries(Object.entries(localStorage).filter(([name]) => name.startsWith('eevl-'))))"), (await state('ana', twin)).grade], ['Certo.', JSON.stringify(Object.fromEntries(Object.entries(JSON.parse(common)).filter(([name]) => name.startsWith('eevl-')))), 66.67]);
  await ev("(Object.keys(localStorage).filter(name => name.startsWith('eevl-')).forEach(name => localStorage.removeItem(name)), 1)");
  await cdp('Page.removeScriptToEvaluateOnNewDocument', { identifier });
  console.log('OK: se o Moodle não abre a sessão, a aula avisa e não usa o armazenamento comum do navegador.');

  // In a window of its own.
  await login('beto');
  await go(`${site}/mod/scorm/view.php?id=${popup}`);
  await ev("(() => { const make = window.open; window.open = (...args) => (window.lesson = make.apply(window, args)); return 1; })()");
  const button = await ev("(() => { const box = document.querySelector('#scormviewform [name=mode][value=normal]').getBoundingClientRect(); return { x: box.x + box.width / 2, y: box.y + box.height / 2 }; })()");
  for (const type of ['mousePressed', 'mouseReleased']) await cdp('Input.dispatchMouseEvent', { type, ...button, button: 'left', clickCount: 1 });
  place = "(lesson.document.querySelector('#scorm_object')?.contentWindow ?? lesson)";
  await loaded();
  await option('questao-tipo', 0); await check('questao-tipo');
  assert.equal((await state('beto', popup)).grade, 33.33);
  console.log('OK: em janela nova, a nota também chega:', (await state('beto', popup)).grade);
  // The teacher.
  await cdp('Page.navigate', { url: 'about:blank' }); await sleep(1000);
  await cdp('Network.clearBrowserCookies');
  await go(`${site}/login/index.php`);
  await ev(`(document.querySelector('#username').value = 'admin', document.querySelector('#password').value = ${JSON.stringify(process.env.MOODLE_ADMIN ?? 'Local-test-1')}, document.querySelector('#loginbtn').click(), 1)`);
  await sleep(3000);
  await go(`${site}/mod/scorm/report.php?id=${activity}&mode=interactions`);
  await shot('moodle-professor');

  // The same page out of Moodle: an ordinary lesson.
  const alone = join(folder, 'index.html');
  await writeFile(alone, execFileSync('unzip', ['-p', file, 'index.html'], { maxBuffer: 1e8 }));
  await go(pathToFileURL(alone).href);
  place = 'window';
  await loaded();
  assert.deepEqual(await notice(), ['outside', 'Aula fora do Moodle: a nota não será registrada.']);
  await option('questao-tipo', 0); await check('questao-tipo');
  assert.deepEqual([await verdict('questao-tipo'), await ev("Object.keys(localStorage).some(name => name.startsWith('eevl-lecture-answers/'))")], ['Certo.', true]);
  console.log('OK: fora do Moodle é uma aula comum, com o aviso.');
  // Who each message of the console is from: the page of Moodle, its files, or the lesson.
  const origin = text => (/mathjax|ERR_INTERNET_DISCONNECTED/i.test(text) ? null : /pluginfile\.php|index\.html/.test(text) ? 'aula' : /localhost:\d+\/(?:lib|theme|mod|course|my|login)\//.test(text) ? 'Moodle' : 'sem origem');
  const messages = [...new Set(page.runtimeErrors.map(text => [origin(text), text.split('\n').slice(0, 2).join(' ').replace(/\s+/g, ' ').slice(0, 220)]).filter(([from]) => from).map(item => item.join(': ')))];
  console.log('Mensagens no console:', messages.length, messages);
  assert.deepEqual(messages.filter(text => text.startsWith('aula')), []);
} finally { await page.close(); await rm(folder, { recursive: true, force: true }); }
