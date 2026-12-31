// The lesson in a SCORM activity (assets/js/lecture/scorm.js) with an LMS of a few lines, that repeats what the real Moodle showed. No browser here:
// the saved page is scripts/check-lecture-scorm-browser.mjs, and the one in a Moodle is scripts/benchmarks/lecture-scorm/moodle.mjs.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { LECTURE_VERSION } from '../assets/js/lecture/document.js';
import { buildLecturePage } from '../assets/js/lecture/page.js';
import { createLectureScore } from '../assets/js/lecture/question-score.js';
import { lectureScorm, lectureScormManifest, lectureScormZip } from '../assets/js/lecture/scorm.js';

const LESSON = 'ab'.repeat(16), ANSWERS = `eevl-lecture-answers/1/${LESSON}`;
const score = createLectureScore();
const settle = async () => { for (let turn = 0; turn < 20; turn++) await new Promise(done => { setImmediate(done); }); };

/** One attempt of one activity, as Moodle keeps it. */
const attempt = (student = '7', more = {}) => ({ 'cmi.core.student_id': student, 'cmi.core.student_name': 'Ana', 'cmi.core.lesson_status': 'not attempted', 'cmi.core.credit': 'credit', 'cmi.core.lesson_mode': 'normal', ...more });
/** What the student of a browser has: the network, and the two storages, that all the lessons of a site divide. */
const browser = () => {
  const area = (data = new Map()) => ({ data, getItem: name => data.get(name) ?? null, setItem: (name, value) => data.set(name, String(value)), removeItem: name => data.delete(name) });
  return { online: true, head: null, sessionStorage: area(), localStorage: area() };
};

/** `values`: the attempt in the server. Moodle takes a value as sent before it is, never sends it again, and says "true" when it used sendBeacon. */
function lms(values, tab, { opens = () => 'true', refuses = () => false, room = 4096, truncates = false, lacks = () => false } = {}) {
  let waiting = {};
  const seen = { ...values };
  return {
    LMSInitialize: () => opens(), LMSGetLastError: () => '0', LMSGetValue: name => seen[name] ?? '',
    LMSSetValue(name, value) {
      if (lacks(name) || (name === 'cmi.suspend_data' && value.length > room && !truncates)) return 'false';
      seen[name] = waiting[name] = name === 'cmi.suspend_data' ? value.slice(0, room) : value;
      return 'true';
    },
    LMSCommit(_empty, above) { const sent = waiting; waiting = {}; if (!tab.online) return above.navigator.sendBeacon() && 'true'; if (refuses()) return 'false'; Object.assign(values, sent); return 'true'; },
    LMSFinish() { if (tab.online && !refuses()) Object.assign(values, waiting); waiting = {}; return 'true'; },
  };
}

/** Opens the lesson. `api` is null out of an LMS. `questions`: [[id, weight]]. It does what the engine and the questions do: keeps, and says the result. */
async function enter(tab, api, { path = '/pluginfile.php/31/mod_scorm/content/1/index.html', framed = !!api, blocked = null, lang = 'pt-BR', questions = [['a', 1], ['b', 1]], slides = ['s1', 's2', 's3'] } = {}) {
  const made = [], timers = new Map(), listeners = {}, told = {};
  let count = 0;
  const element = () => ({ dataset: {}, hidden: false, textContent: '', classList: { add() {}, remove() {} }, setAttribute() {}, append() {}, addEventListener() {} });
  const main = { lang, dataset: { lessonId: LESSON }, addEventListener: (type, listener) => { told[type] = listener; } };
  const window = {
    location: { href: `http://moodle${path}`, pathname: path, hash: '', reload() {} }, console: { warn() {} }, opener: null, sessionStorage: tab.sessionStorage, localStorage: tab.localStorage,
    history: { replaceState: (_state, _title, hash) => { window.location.hash = hash; } },
    document: { querySelector: () => main, createElement: () => { const item = element(); made.push(item); return item; }, body: { append() {} }, getElementById: id => (slides.includes(id) ? { closest: () => ({}) } : null) },
    // The timers only run when the test says so, but for the ones of zero.
    setTimeout: (run, time) => { count += 1; timers.set(count, { run, time }); if (!time) { const own = count; setImmediate(() => { if (timers.delete(own)) run(); }); } return count; },
    clearTimeout: id => timers.delete(id), addEventListener: (type, listener) => { listeners[type] = listener; },
  };
  if (blocked) for (const name of ['sessionStorage', ...(blocked.get ? ['localStorage'] : [])]) Object.defineProperty(window, name, { configurable: true, ...blocked });
  const above = { API: undefined, navigator: { sendBeacon: () => true }, AbortController, fetch: (...args) => (tab.head ? tab.head(...args) : tab.online ? Promise.resolve({ ok: true, redirected: false }) : Promise.reject(new Error('offline'))) };
  if (api) above.API = { ...api, LMSCommit: empty => api.LMSCommit(empty, above) };
  above.parent = above;
  window.parent = framed ? above : window;
  const session = lectureScorm(window), storage = session.storage ?? window.localStorage;
  const all = () => JSON.parse(storage.getItem(ANSWERS) ?? '{}');
  const record = id => score.read({ ...all()[id]?.grade, hash: 'v' }, 'v');
  const put = (id, entry, { hash: _hash, ...grade } = record(id)) => storage.setItem(ANSWERS, JSON.stringify({ ...all(), [id]: { hash: 'v', seed: 1, tries: 0, answer: null, seen: null, checked: false, done: false, ...entry, ...(grade.tried ? { grade } : {}) } }));
  const result = () => score.total(questions.map(([id, weight]) => ({ id, type: 'truefalse', weight, record: record(id) })));
  const tell = () => told['eevl-lecture-result']?.({ detail: result() });
  const slide = index => told['eevl-lecture-slide']?.({ detail: { id: slides[index], index, count: slides.length } });
  slide(Math.max(0, slides.indexOf(window.location.hash.slice(1))));
  if (questions.length) tell();
  await settle();
  const [notice, words] = made;
  return {
    session, window, notice: () => [notice.dataset.scormNotice, words.textContent], answers: () => Object.fromEntries(Object.entries(all()).filter(([, { answer }]) => answer !== null)), grades: () => Object.fromEntries(Object.entries(all()).map(([id, { grade }]) => [id, grade])), entries: all, result,
    async type(id, answer) { put(id, { answer }); await settle(); },
    async check(id, right, answer = right, rules = {}) {
      put(id, { tries: 1, answer, seen: 'z', checked: true, done: right }, score.check(record(id), { state: right ? 'correct' : 'incorrect', grade: right ? 100 : 0 }, rules));
      tell();
      await settle();
    },
    async restart(id) { put(id, {}); await settle(); },
    async slide(index) { slide(index); await settle(); },
    /** The timers of up to `limit` ms. */
    async pass(limit) { for (const [id, { run, time }] of [...timers]) if (time <= limit && timers.delete(id)) run(); await settle(); },
    async leave() { listeners.pagehide?.(); await settle(); },
  };
}
const waits = tab => [...tab.sessionStorage.data.keys()].filter(name => name.startsWith('eevl-lecture-scorm/')).length;
const RAW = 'cmi.core.score.raw', STATUS = 'cmi.core.lesson_status', DATA = 'cmi.suspend_data';

test('a nota chega ao registro, e a tentativa continua ao reabrir', async () => {
  const tab = browser(), server = attempt();
  let page = await enter(tab, lms(server, tab));
  assert.deepEqual(page.notice(), ['ready', 'Conectado ao Moodle como Ana.']);
  assert.deepEqual([server[RAW], server[STATUS], JSON.parse(server[DATA]).turn], [undefined, 'incomplete', 0], 'Quem só abre fica sem nota, e a tentativa já tem nome');
  await page.check('a', true);
  assert.deepEqual([page.notice(), server[RAW]], [['saved', 'Registrado no Moodle: nota 50 de 100 (1 de 2 questões).'], '50']);
  assert.deepEqual(['id', 'type', 'weighting', 'result'].map(name => server[`cmi.interactions.0.${name}`]), ['a', 'true-false', '1', 'correct']);
  await page.type('b', 'só escrita');
  await page.pass(1500);
  const entries = page.entries();
  await page.leave();
  page = await enter(tab, lms(server, tab));
  assert.deepEqual([page.entries(), waits(tab)], [{ ...entries, a: { ...entries.a, seen: null } }, 0]);
  assert.match(page.notice()[1], /Nota até agora: 50 de 100/);
  await page.check('b', true);
  assert.deepEqual([server[RAW], server[STATUS], server['cmi.core.exit']], ['100', 'completed', '']);
});

test('recomeçar não muda a nota registrada, e os erros continuam lá', async () => {
  const tab = browser(), server = attempt();
  let page = await enter(tab, lms(server, tab));
  await page.check('a', true); await page.check('b', false);
  await page.restart('a'); await page.restart('b');
  await page.pass(1500);
  assert.deepEqual([page.answers(), server[RAW]], [{}, '50']);
  await page.leave();
  page = await enter(tab, lms(server, tab));
  assert.deepEqual([page.answers(), page.grades().b.errors, page.result().score], [{}, 1, 50]);
});

test('o que ficou na aba volta para a mesma tentativa, e para nenhuma outra', async () => {
  const tab = browser(), first = attempt(), second = attempt(), other = attempt();
  let page = await enter(tab, lms(first, tab));
  tab.online = false;
  await page.check('a', true);
  assert.equal(page.notice()[0], 'failed');
  assert.match(page.notice()[1], /guardadas nesta aba/);
  await page.leave();
  tab.online = true;
  // Another attempt, and the same package in another activity: both begin with nothing.
  for (const server of [second, other]) {
    page = await enter(tab, lms(server, tab), { path: server === other ? '/pluginfile.php/99/mod_scorm/content/1/index.html' : undefined });
    assert.deepEqual([page.answers(), server[RAW]], [{}, undefined]);
    await page.leave();
  }
  page = await enter(tab, lms(first, tab));
  assert.deepEqual([page.answers().a.done, first[RAW], waits(tab), page.notice()[0]], [true, '50', 0, 'saved']);
});

test('sem o nome da tentativa no Moodle nada fica na aba, e a aula avisa', async () => {
  const tab = browser(), first = attempt(), second = attempt();
  tab.online = false;
  let page = await enter(tab, lms(first, tab));
  await page.check('a', true);
  assert.equal(page.notice()[0], 'failed');
  assert.match(page.notice()[1], /só estão nesta página/);
  await page.leave();
  assert.equal(waits(tab), 0);
  tab.online = true;
  page = await enter(tab, lms(second, tab));
  assert.deepEqual([page.answers(), second[RAW]], [{}, undefined]);
});

test('cabem 40 questões em 4.096 caracteres', async () => {
  // As the page writes them: versions, seeds and digests of the size that they have.
  const entry = index => ({ hash: 'ivp8y24xo8', seed: 3668840452, tries: 2, answer: { text: `1591,${index}`, unit: 'Hz' }, seen: '26nmu0cy4pg', checked: true, done: true, grade: { best: 100, errors: 1, tried: true, closed: true } });
  const tab = browser(), server = attempt(), entries = Object.fromEntries(Array.from({ length: 40 }, (_, index) => [`questao-${index + 1}`, entry(index)]));
  let page = await enter(tab, lms(server, tab));
  page.session.storage.setItem(ANSWERS, JSON.stringify(entries));
  await page.pass(1500);
  assert.ok(server[DATA].length <= 4096 && !server[DATA].includes('"cut"'), String(server[DATA].length));
  page = await enter(tab, lms(server, tab));
  assert.deepEqual(page.entries()['questao-40'], { ...entry(39), seen: null });
});

test('quando não cabe, saem só as respostas mais longas; as notas vão todas, e o resto fica na aba', async () => {
  for (const options of [{}, { truncates: true }]) {
    const tab = browser(), server = attempt(), code = 'x = 1;\n'.repeat(900);
    let page = await enter(tab, lms(server, tab, options));
    await page.check('a', true); await page.check('b', false, code);
    assert.deepEqual([page.notice()[0], server[RAW], server[DATA].length <= 4096, waits(tab)], ['cut', '50', true, 1]);
    assert.match(page.notice()[1], /ficam só nesta aba/);
    await page.leave();
    page = await enter(tab, lms(server, tab, options));
    assert.deepEqual([page.answers().b.answer, page.grades().b.errors], [code, 1]);
    // In another computer the answer is not there, and the grade is.
    page = await enter(browser(), lms(server, tab, options));
    assert.deepEqual([page.answers().b, page.answers().a.done, page.grades().b.errors, page.result().score], [undefined, true, 1, 50]);
  }
  // Some LMSs have more room.
  const tab = browser(), server = attempt();
  const page = await enter(tab, lms(server, tab, { room: 64000 }));
  await page.check('a', true, 'x'.repeat(9000));
  assert.deepEqual([page.notice()[0], server[DATA].length > 9000, waits(tab)], ['saved', true, 0]);
});

const MANY = Array.from({ length: 200 }, (_, index) => [`questao-de-nome-comprido-${index + 1}`, 1]);
const results = server => MANY.map((_, index) => server[`cmi.interactions.${index}.result`]);

test('nem as notas cabem: em outro navegador, a nota, a conclusão e os resultados que o Moodle tem ficam', async () => {
  const tab = browser(), server = attempt();
  let page = await enter(tab, lms(server, tab), { questions: MANY });
  for (const [id] of MANY) await page.check(id, true);
  assert.deepEqual([server[RAW], server[STATUS], JSON.parse(server[DATA]).questions, page.notice()[0]], ['100', 'completed', [], 'cut']);
  assert.match(page.notice()[1], /nota 100 de 100 .*A nota está no Moodle\. O que não cabe nele é o detalhe de cada questão: fica só nesta aba\./);
  await page.leave();
  // The same attempt, not in review, with nothing in the tab. Right, wrong, and then once more: now what there is of the answers fits.
  for (const [[id], right] of [[MANY[0], true], [MANY[1], false], [MANY[2], false]]) {
    const other = browser();
    page = await enter(other, lms(server, other), { questions: MANY });
    assert.match(page.notice()[1], /Nota até agora: 100 de 100\. O detalhe das questões respondidas antes não coube/);
    await page.check(id, right);
    assert.deepEqual([server[RAW], server[STATUS], server['cmi.core.exit'], results(server).every(result => result === 'correct')], ['100', 'completed', '', true]);
    assert.equal(page.notice()[1], 'Registrado no Moodle: nota 100 de 100.');
    await page.leave();
    assert.deepEqual([server[RAW], server[STATUS]], ['100', 'completed']);
  }
  assert.deepEqual(JSON.parse(server[DATA]).gone, [100, 1]);
  // In the tab that has everything nothing is missing.
  const complete = attempt();
  page = await enter(tab, lms(complete, tab), { questions: MANY });
  for (const [id] of MANY) await page.check(id, true);
  await page.leave();
  page = await enter(tab, lms(complete, tab), { questions: MANY });
  assert.deepEqual([page.result().score, page.notice()[1]], [100, 'Conectado ao Moodle como Ana. Nota até agora: 100 de 100.']);
});

test('nem as notas cabem, antes do fim: não termina sem o aluno terminar, e o que é novo e certo entra', async () => {
  const tab = browser(), server = attempt(), other = browser();
  let page = await enter(tab, lms(server, tab), { questions: MANY });
  for (const [id] of MANY.slice(0, 120)) await page.check(id, true);
  await page.check(MANY[120][0], false);
  assert.deepEqual([server[RAW], server[STATUS]], ['60', 'incomplete']);
  await page.leave();
  page = await enter(other, lms(server, other), { questions: MANY });
  await page.check(MANY[0][0], false); await page.check(MANY[150][0], true);
  const now = results(server);
  assert.deepEqual([server[RAW], server[STATUS], now[0], now[119], now[120], now[150], now[199]], ['60', 'incomplete', 'correct', 'correct', 'wrong', 'correct', 'neutral']);
  // Everything again: what is worked out goes over what was kept, and the lesson ends.
  for (const [id] of MANY) await page.check(id, true);
  assert.deepEqual([server[RAW], server[STATUS]], ['100', 'completed']);
});

test('no Moodle sem sessão, nada é lido nem gravado no armazenamento comum', async () => {
  const old = JSON.stringify({ a: { hash: 'v', answer: true } });
  const cases = [[{ opens: () => 'false' }], [{ opens: () => { throw new Error('API'); } }], [null, { framed: true }], [null, { framed: false }]];
  for (const [options, place] of cases) {
    const tab = browser();
    tab.localStorage.setItem(ANSWERS, old);
    const page = await enter(tab, options && lms(attempt(), tab, options), place);
    assert.equal(page.notice()[0], 'closed');
    assert.deepEqual(page.answers(), {});
    await page.check('b', true);
    assert.deepEqual([Object.keys(page.answers()), [...tab.localStorage.data], waits(tab)], [['b'], [[ANSWERS, old]], 0]);
  }
  // Out of an LMS it is an ordinary lesson.
  const tab = browser();
  tab.localStorage.setItem(ANSWERS, old);
  const page = await enter(tab, null, { path: '/aula.html' });
  assert.deepEqual([page.notice()[0], page.session.storage, page.answers().a.answer], ['outside', null, true]);
});

test('armazenamento bloqueado: a sessão e a nota continuam, e a aula diz que não há como recuperar', async () => {
  const denied = () => { throw new DOMException('The operation is insecure.', 'SecurityError'); };
  // The property itself, no storage at all, and only the methods.
  for (const blocked of [{ get: denied }, { value: undefined }, { value: null }, { value: { getItem: denied, setItem: denied, removeItem: denied } }]) {
    const tab = browser(), server = attempt();
    let page = await enter(tab, lms(server, tab), { blocked });
    assert.equal(page.notice()[0], 'ready');
    await page.check('a', true);
    assert.deepEqual([page.notice()[0], server[RAW]], ['saved', '50']);
    tab.online = false;
    await page.check('b', true);
    assert.equal(page.notice()[0], 'failed');
    assert.match(page.notice()[1], /Não saia da aula: suas respostas só estão nesta página/);
    await page.leave();
    tab.online = true;
    page = await enter(tab, lms(server, tab), { blocked });
    assert.deepEqual(Object.keys(page.answers()), ['a']);
    page = await enter(tab, lms(attempt(), tab, { opens: () => 'false' }), { blocked });
    await page.check('b', true);
    assert.deepEqual([page.notice()[0], Object.keys(page.answers())], ['closed', ['b']]);
  }
});

test('sem identificação do aluno a nota é registrada, e nada fica na aba', async () => {
  const tab = browser(), server = attempt('');
  tab.localStorage.setItem(ANSWERS, '{"a":{}}');
  const page = await enter(tab, lms(server, tab));
  assert.deepEqual(page.answers(), {});
  await page.check('b', true);
  assert.equal(server[RAW], '50');
  tab.online = false;
  await page.check('a', true);
  assert.deepEqual([page.notice()[0], waits(tab), tab.localStorage.data.size], ['failed', 0, 1]);
});

test('registro recusado, e servidor que não responde', async () => {
  const tab = browser(), server = attempt();
  let refused = false;
  let page = await enter(tab, lms(server, tab, { refuses: () => refused }));
  refused = true;
  await page.check('a', true);
  assert.deepEqual([page.notice()[0], server[RAW], waits(tab)], ['lost', undefined, 1]);
  await page.leave();
  refused = false;
  let stopped = false;
  tab.head = (_address, { signal }) => { signal.addEventListener('abort', () => { stopped = true; }); return new Promise(() => {}); };
  page = await enter(tab, lms(server, tab));
  await page.pass(10000);
  assert.deepEqual([page.notice()[0], stopped, page.answers().a.done], ['failed', true, true]);
  tab.head = null;
  await page.pass(20000);
  assert.deepEqual([page.notice()[0], server[RAW]], ['saved', '50']);
});

test('sem questão que valha nota, a atividade termina no último slide', async () => {
  for (const questions of [[], [['treino', 0]]]) {
    const tab = browser(), server = attempt();
    let page = await enter(tab, lms(server, tab), { questions });
    await page.slide(1);
    assert.equal(server[STATUS], 'incomplete');
    await page.slide(2);
    assert.deepEqual([server[STATUS], server[RAW], page.notice()], ['completed', undefined, ['saved', 'Registrado no Moodle: aula concluída.']]);
    await page.slide(0);
    await page.leave();
    // Open again without the review of Moodle, it stays completed.
    page = await enter(tab, lms(server, tab), { questions });
    if (questions.length) await page.check('treino', false);
    await page.leave();
    assert.deepEqual([server[STATUS], server[RAW]], ['completed', undefined]);
  }
  // With a grade, the last slide is not the end.
  const tab = browser(), server = attempt(), page = await enter(tab, lms(server, tab));
  await page.slide(2);
  assert.equal(server[STATUS], 'incomplete');
});

test('a aula reabre no slide em que o aluno estava', async () => {
  const tab = browser(), server = attempt();
  let page = await enter(tab, lms(server, tab));
  await page.slide(1);
  await page.leave();
  assert.equal(server['cmi.core.lesson_location'], 's2');
  page = await enter(tab, lms(server, tab));
  assert.equal(page.window.location.hash, '#s2');
  // The lesson was changed, and that slide is not there anymore.
  page = await enter(tab, lms({ ...server, 'cmi.core.lesson_location': 'outro' }, tab));
  assert.equal(page.window.location.hash, '');
});

test('um LMS que falha não impede a aula de abrir', async () => {
  const fails = () => { throw new Error('LMS'); };
  for (const broken of [{ LMSGetValue: fails }, { LMSSetValue: fails }, { LMSCommit: fails }, { LMSGetValue: fails, LMSSetValue: fails, LMSCommit: fails, LMSFinish: fails }]) {
    const tab = browser(), page = await enter(tab, { ...lms(attempt(), tab), ...broken });
    await page.check('a', true);
    await page.leave();
    assert.deepEqual([page.answers().a.done, page.notice()[0]], [true, 'lost'], Object.keys(broken).join());
  }
});

test('interações recusadas, ou que falham, não seguram a nota; o que é obrigatório continua sendo conferido', async () => {
  const optional = name => name.startsWith('cmi.interactions');
  // All of them, only one field, and only one question.
  for (const [matches, throws] of [[optional, false], [optional, true], [name => optional(name) && name.endsWith('.result'), true], [name => name.startsWith('cmi.interactions.0.'), true]]) {
    const tab = browser(), server = attempt(), api = lms(server, tab), set = api.LMSSetValue;
    api.LMSSetValue = (name, value) => { if (!matches(name)) return set(name, value); if (throws) throw new Error('unsupported interactions'); return 'false'; };
    const page = await enter(tab, api);
    await page.check('a', true);
    assert.deepEqual([server[RAW], server[STATUS], page.notice()], ['50', 'incomplete', ['saved', 'Registrado no Moodle: nota 50 de 100 (1 de 2 questões).']]);
    await page.check('b', true);
    assert.deepEqual([server[RAW], server[STATUS], server['cmi.interactions.0.result']], ['100', 'completed', undefined]);
    assert.equal(server['cmi.interactions.1.result'], matches('cmi.interactions.1.result') ? undefined : 'correct');
  }
  // The grade itself: said as not recorded, whether it is refused or fails.
  for (const throws of [false, true]) {
    const tab = browser(), server = attempt(), api = lms(server, tab), set = api.LMSSetValue;
    api.LMSSetValue = (name, value) => { if (name !== RAW) return set(name, value); if (throws) throw new Error('raw'); return 'false'; };
    const page = await enter(tab, api);
    await page.check('a', true);
    assert.deepEqual([page.notice()[0], server[RAW], waits(tab)], ['lost', undefined, 1]);
  }
});

/** An LMS with a limit of its own, that judges when the attempt is left. */
const judge = (server, limit) => { if (server[RAW] !== undefined) server[STATUS] = Number(server[RAW]) >= limit ? 'passed' : 'failed'; };

test('o "passed" do LMS fica, também quando o aluno treina ou ainda não terminou', async () => {
  for (const [limit, first] of [[100, ['a', 'b']], [50, ['a']]]) {
    const tab = browser(), server = attempt();
    let page = await enter(tab, lms(server, tab));
    for (const id of first) await page.check(id, true);
    await page.leave();
    judge(server, limit);
    assert.equal(server[STATUS], 'passed');
    page = await enter(tab, lms(server, tab));
    await page.type('a', 'treino');
    await page.pass(1500);
    await page.check('b', false);
    assert.deepEqual([server[RAW], server[STATUS], server['cmi.core.exit']], [String(first.length * 50), 'passed', first.length === 2 ? '' : 'suspend']);
    await page.leave();
    assert.equal(server[STATUS], 'passed');
  }
});

test('o "failed" do LMS fica até a nota melhorar, e aí é o LMS que julga de novo', async () => {
  const tab = browser(), server = attempt();
  let page = await enter(tab, lms(server, tab));
  await page.check('a', true); await page.check('b', false);
  await page.leave();
  judge(server, 60);
  assert.deepEqual([server[RAW], server[STATUS]], ['50', 'failed']);
  page = await enter(tab, lms(server, tab));
  await page.type('b', 'treino');
  await page.pass(1500);
  assert.equal(server[STATUS], 'failed');
  await page.check('b', true);
  assert.deepEqual([server[RAW], server[STATUS]], ['100', 'completed'], 'A aula não se dá por aprovada');
  await page.leave();
  judge(server, 60);
  assert.equal(server[STATUS], 'passed');
});

test('nem as notas cabem, e o LMS julga: a conclusão é a da aula, e não a do limite dele', async () => {
  for (const [count, status] of [[200, 'completed'], [120, 'incomplete']]) {
    const tab = browser(), other = browser(), server = attempt();
    let page = await enter(tab, lms(server, tab), { questions: MANY });
    for (const [index, [id]] of MANY.slice(0, count).entries()) await page.check(id, index >= 100, undefined, { attempts: 1 });
    await page.leave();
    const had = server[RAW];
    judge(server, 90);
    assert.deepEqual([server[STATUS], JSON.parse(server[DATA]).cut, JSON.parse(server[DATA]).gone], ['failed', 2, [Number(had), count === 200 ? 1 : 0]]);
    page = await enter(other, lms(server, other), { questions: MANY });
    await page.check(MANY[0][0], true);
    assert.deepEqual([server[RAW], server[STATUS]], [had, 'failed']);
    for (const [id] of MANY.slice(0, 150)) await page.check(id, true);
    assert.deepEqual([server[RAW], server[STATUS]], ['75', status]);
  }
});

test('revisão, LMS sem interações, e idiomas', async () => {
  const tab = browser(), server = attempt('7', { 'cmi.core.lesson_mode': 'review', [RAW]: '80', [STATUS]: 'completed' }), before = { ...server };
  let page = await enter(tab, lms(server, tab));
  await page.check('a', true); await page.pass(20000); await page.leave();
  assert.deepEqual([page.notice()[0], server, waits(tab)], ['review', before, 0]);
  const plain = attempt();
  page = await enter(tab, lms(plain, tab, { lacks: name => name.startsWith('cmi.interactions') }), { lang: 'en' });
  await page.check('a', true);
  assert.deepEqual([page.notice(), plain[RAW]], [['saved', 'Recorded in Moodle: grade 50 of 100 (1 of 2 questions).'], '50']);
  page = await enter(tab, lms(attempt(), tab), { lang: 'es' });
  assert.equal(page.notice()[1], 'Conectado a Moodle como Ana.');
});

const lesson = { version: LECTURE_VERSION, lang: 'pt-BR', title: 'R & C <1>', lessonId: LESSON, slides: [{ id: 's1', title: 'Um', objects: [{ id: 'q', content: { tag: 'div',
  attrs: { 'data-role': 'question', 'data-question': 'truefalse', 'data-answer': 'true' }, children: [{ tag: 'div', attrs: { 'data-part': 'statement' }, children: [{ tag: 'p', attrs: {}, children: ['Enunciado.'] }] }] } }] }] };

test('o pacote tem o manifesto e a página, e a aula comum não muda', () => {
  const page = buildLecturePage(lesson, { scorm: true }), plain = buildLecturePage(lesson);
  assert.ok(page.includes('.lecture-scorm {') && page.includes('storage: session.storage') && !plain.includes('lecture-scorm') && !plain.includes('session.storage'));
  // One script and the two styles that the lesson has, all in the policy: it is not more open than the one of the ordinary page.
  const policy = html => /Content-Security-Policy" content="([^"]+)"/.exec(html)[1].replace(/'sha256-[^']+'/g, 'hash');
  assert.equal(policy(page), policy(plain));
  const zip = lectureScormZip(lesson, page), text = new TextDecoder().decode(zip);
  assert.deepEqual([...text.matchAll(/PK\u0001\u0002[\s\S]*?(imsmanifest\.xml|index\.html)/g)].map(([, name]) => name), ['imsmanifest.xml', 'index.html']);
  const manifest = lectureScormManifest(lesson);
  assert.match(manifest, /<title>R &amp; C &lt;1&gt;<\/title>/);
  assert.match(manifest, new RegExp(`identifier="eevl-${LESSON}"`));
});
