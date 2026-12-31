// The lesson as a SCORM 1.2 activity, for Moodle: the .zip, and what the saved page has more than an ordinary one. See docs/EEVL-LECTURE-SCORM.md.
import { zipStore } from '../zip-store.js';

/** Of the notice. The page of the lesson gets these rules with its own. */
export const LECTURE_SCORM_RULES = `.lecture-scorm { position: fixed; z-index: 6; top: 8px; right: 8px; max-width: min(26rem, calc(100vw - 16px)); padding: 6px 12px; border-radius: 6px; background: #17365a; color: #f3f8ff; font: 14px/1.4 system-ui, sans-serif; box-shadow: 0 2px 10px #0006; transition: opacity .4s; }
.lecture-scorm.is-quiet { opacity: 0; pointer-events: none; }
.lecture-scorm button { margin-inline-start: 10px; min-height: 36px; padding: 0 12px; font: inherit; color: inherit; background: transparent; border: 1px solid #7494b6; border-radius: 6px; cursor: pointer; }
.lecture-scorm button:focus-visible { outline: 3px solid #9fdcff; outline-offset: 2px; }
.lecture-scorm [hidden] { display: none; }
@media (prefers-reduced-motion: reduce) { .lecture-scorm { transition: none; } }
@media print { .lecture-scorm { display: none !important; } }`;

/**
 * Its source goes in the page, before the presentation engine: it must not use anything outside its own body. Returns { storage }, for the questions:
 * what they use in the place of localStorage, or null for localStorage itself.
 *
 * In a Moodle, every student of the same computer has the same localStorage, and the answers of one would open for the other. So, inside an LMS, the
 * questions receive another storage: it begins with what the LMS kept for this student and attempt, and its changes go to the LMS. If the LMS gives no
 * session, it lasts as long as the page. Only a page out of an LMS is an ordinary lesson.
 *
 * The grade is the one of `eevl-lecture-result` (question-score.js). Nothing is checked here.
 */
export function lectureScorm(window) {
  const { document } = window;
  const main = document.querySelector('main[data-eevl-lecture-version]');
  const TEXTS = {
    pt: { retry: 'Tentar de novo', outside: 'Aula fora do Moodle: a nota não será registrada.', closed: 'O Moodle não abriu a sessão. A nota não será registrada, e as respostas só duram enquanto esta página estiver aberta.',
      ready: 'Conectado ao Moodle.', named: 'Conectado ao Moodle como {name}.', sofar: 'Nota até agora: {grade} de 100.', review: 'Visualização ou revisão: o que você mudar agora não altera a nota.',
      saved: 'Registrado no Moodle: nota {grade} de 100 ({answered} de {counted} questões).', done: 'Registrado no Moodle: aula concluída.', kept: 'Respostas guardadas no Moodle.',
      tab: 'As respostas mais longas não cabem no Moodle: ficam só nesta aba.', page: 'As respostas mais longas não cabem no Moodle: duram só até você sair desta página.',
      tabAll: 'A nota está no Moodle. O que não cabe nele é o detalhe de cada questão: fica só nesta aba.', pageAll: 'A nota está no Moodle. O que não cabe nele é o detalhe de cada questão: dura só até você sair desta página.',
      gone: 'O detalhe das questões respondidas antes não coube no Moodle, e elas aparecem em branco. A nota já registrada não diminui.', best: 'Registrado no Moodle: nota {grade} de 100.',
      failed: 'O Moodle não respondeu, e o registro não foi feito.', failedTab: 'Suas respostas estão guardadas nesta aba. Se a sua sessão acabou, entre de novo e reabra a atividade nesta aba.', failedPage: 'Não saia da aula: suas respostas só estão nesta página.',
      lost: 'O Moodle não confirmou o registro. Suas respostas estão guardadas nesta aba. Saia da atividade e abra de novo, nesta aba, para registrar.',
      refused: 'O Moodle não registrou esta tentativa. Saia da atividade e abra de novo antes de responder: o que for respondido agora se perde ao sair.' },
    en: { retry: 'Try again', outside: 'Lesson out of Moodle: the grade will not be recorded.', closed: 'Moodle did not open the session. The grade will not be recorded, and the answers last only while this page is open.',
      ready: 'Connected to Moodle.', named: 'Connected to Moodle as {name}.', sofar: 'Grade so far: {grade} of 100.', review: 'Preview or review: what you change now does not change the grade.',
      saved: 'Recorded in Moodle: grade {grade} of 100 ({answered} of {counted} questions).', done: 'Recorded in Moodle: lesson completed.', kept: 'Answers kept in Moodle.',
      tab: 'The longest answers do not fit in Moodle: they stay only in this tab.', page: 'The longest answers do not fit in Moodle: they last only until you leave this page.',
      tabAll: 'The grade is in Moodle. What does not fit there is the detail of each question: it stays only in this tab.', pageAll: 'The grade is in Moodle. What does not fit there is the detail of each question: it lasts only until you leave this page.',
      gone: 'The detail of the questions answered before did not fit in Moodle, and they appear blank. The grade already recorded does not go down.', best: 'Recorded in Moodle: grade {grade} of 100.',
      failed: 'Moodle did not answer, and nothing was recorded.', failedTab: 'Your answers are kept in this tab. If your session is over, log in again and reopen the activity in this tab.', failedPage: 'Do not leave the lesson: your answers are only in this page.',
      lost: 'Moodle did not confirm the record. Your answers are kept in this tab. Leave the activity and open it again, in this tab, to record them.',
      refused: 'Moodle did not record this attempt. Leave the activity and open it again before you answer: what you answer now is lost when you leave.' },
    es: { retry: 'Intentar de nuevo', outside: 'Lección fuera de Moodle: la nota no se registrará.', closed: 'Moodle no abrió la sesión. La nota no se registrará, y las respuestas duran solo mientras esta página esté abierta.',
      ready: 'Conectado a Moodle.', named: 'Conectado a Moodle como {name}.', sofar: 'Nota hasta ahora: {grade} de 100.', review: 'Vista previa o revisión: lo que cambie ahora no altera la nota.',
      saved: 'Registrado en Moodle: nota {grade} de 100 ({answered} de {counted} preguntas).', done: 'Registrado en Moodle: lección terminada.', kept: 'Respuestas guardadas en Moodle.',
      tab: 'Las respuestas más largas no caben en Moodle: quedan solo en esta pestaña.', page: 'Las respuestas más largas no caben en Moodle: duran solo hasta que salga de esta página.',
      tabAll: 'La nota está en Moodle. Lo que no cabe allí es el detalle de cada pregunta: queda solo en esta pestaña.', pageAll: 'La nota está en Moodle. Lo que no cabe allí es el detalle de cada pregunta: dura solo hasta que salga de esta página.',
      gone: 'El detalle de las preguntas respondidas antes no cupo en Moodle, y aparecen en blanco. La nota ya registrada no baja.', best: 'Registrado en Moodle: nota {grade} de 100.',
      failed: 'Moodle no respondió, y no se registró nada.', failedTab: 'Sus respuestas están guardadas en esta pestaña. Si su sesión terminó, entre de nuevo y vuelva a abrir la actividad en esta pestaña.', failedPage: 'No salga de la lección: sus respuestas solo están en esta página.',
      lost: 'Moodle no confirmó el registro. Sus respuestas están guardadas en esta pestaña. Salga de la actividad y ábrala de nuevo, en esta pestaña, para registrarlas.',
      refused: 'Moodle no registró este intento. Salga de la actividad y ábrala de nuevo antes de responder: lo que responda ahora se pierde al salir.' },
  };
  const language = main.lang.split('-')[0], texts = TEXTS[language] ?? TEXTS.en;
  const fill = (key, values = {}) => texts[key].replace(/\{(\w+)\}/g, (_all, name) => values[name]);
  const decimal = value => (TEXTS[language] && language !== 'en' ? String(value).replace('.', ',') : String(value));

  const notice = document.createElement('div'), words = document.createElement('span'), retry = document.createElement('button');
  notice.className = 'lecture-scorm';
  notice.setAttribute('role', 'status');
  retry.type = 'button';
  retry.textContent = texts.retry;
  retry.hidden = true;
  notice.append(words, retry);
  document.body.append(notice);
  let hiding = 0;
  /** `state` is what a check reads. A failure stays on the screen. */
  function say(state, ...sentences) {
    window.clearTimeout(hiding);
    notice.dataset.scormNotice = state;
    notice.classList.remove('is-quiet');
    words.textContent = sentences.join(' ');
    retry.hidden = state !== 'failed';
    if (!['failed', 'lost', 'closed'].includes(state)) hiding = window.setTimeout(() => notice.classList.add('is-quiet'), 6000);
  }

  /** The API is in a window above this one, or above the one that opened it. */
  function findApi() {
    for (const start of [window, window.opener]) {
      let place = start;
      for (let step = 0; place && step < 10; step++) {
        try { if (place.API?.LMSInitialize) return [place.API, place]; } catch { break; } // Another site.
        if (place === place.parent) break;
        place = place.parent;
      }
    }
    return [null, null];
  }
  const [api, above] = findApi();
  const yes = value => String(value) === 'true';
  let open = false;
  try { open = !!api && yes(api.LMSInitialize('')); } catch { /* As without one. */ }
  const others = new Map();
  if (!open) {
    // In a window of something else, or sent by Moodle: other students use this browser with the same localStorage.
    const inside = !!api || window.parent !== window || !!window.opener || window.location.pathname.includes('/pluginfile.php/');
    say(inside ? 'closed' : 'outside', inside ? texts.closed : texts.outside);
    return { storage: inside ? { getItem: name => others.get(name) ?? null, setItem: (name, value) => { others.set(name, String(value)); }, removeItem: name => { others.delete(name); } } : null };
  }
  // This runs before the lesson: an LMS that fails here must not keep it from opening.
  const get = name => { try { return String(api.LMSGetValue(name) ?? ''); } catch { return ''; } };
  /** In review, or without credit, the LMS does not take a grade. */
  const counts = !['review', 'browse'].includes(get('cmi.core.lesson_mode')) && get('cmi.core.credit') !== 'no-credit';

  // Who only looks and leaves did not finish: without this, LMSFinish of Moodle turns "not attempted" into "completed".
  if (counts && ['', 'not attempted'].includes(get('cmi.core.lesson_status'))) try { api.LMSSetValue('cmi.core.lesson_status', 'incomplete'); api.LMSSetValue('cmi.core.exit', 'suspend'); } catch { /* record() tries again, and says it. */ }

  const object = value => !!value && typeof value === 'object' && !Array.isArray(value);
  /**
   * What the questions keep, as short as it can be: SCORM 1.2 has room for 4096 characters. One line for each question, [its id, version, answer, grade].
   * What a checked answer had checked is itself: question-view.js finds it again. One that was only opened, or started again, has no answer: only the
   * seed, for the values that it has.
   */
  const pack = entries => Object.entries(entries).filter(([, entry]) => object(entry)).map(([id, { hash, seed, tries, answer, seen, checked, done, grade }]) => [
    id, hash, tries || answer !== null || done ? [seed, tries, answer, (checked ? 1 : 0) + (done ? 2 : 0), ...(seen && !checked ? [seen] : [])] : [seed],
    object(grade) ? [grade.best, grade.errors, (grade.tried ? 1 : 0) + (grade.closed ? 2 : 0)] : null,
  ]);
  const unpack = lines => Object.fromEntries(lines.map(([id, hash, [seed, tries = 0, answer = null, state = 0, seen = null], grade]) => [id, {
    hash, seed, tries, answer, seen, checked: !!(state & 1), done: !!(state & 2), ...(grade ? { grade: { best: grade[0], errors: grade[1], tried: !!(grade[2] & 1), closed: !!(grade[2] & 2) } } : {}),
  }]));
  const line = item => Array.isArray(item) && typeof item[0] === 'string' && Array.isArray(item[2]) && (item[3] === null || Array.isArray(item[3]));
  /** `cut`: something did not fit: 1, some answers; 2, not even the grades. `gone`: [grade, whether it was completed], of before that. */
  function read(text) {
    try {
      const { eevl, run, turn, cut = 0, gone = null, questions } = JSON.parse(text);
      return eevl === 1 && typeof run === 'string' && Number.isInteger(turn) && Array.isArray(questions) && questions.every(line) ? { run, turn, cut, gone: Array.isArray(gone) ? gone : null, entries: unpack(questions) } : null;
    } catch { return null; }
  }

  // What the LMS has, or what it did not confirm in this tab, when this is the newer one. `turn` counts the changes: it does not depend on a clock.
  // SCORM 1.2 gives no name to the activity nor to the attempt. `run` is that name: it goes to the LMS when an attempt opens, before any answer, and what
  // waits in the tab is only used where the LMS gives the same one back. Without it nobody can tell whose answers those are, and they are not kept.
  const lesson = main.dataset.lessonId ?? 'lesson';
  const student = get('cmi.core.student_id');
  const recorded = read(get('cmi.suspend_data'));
  const run = recorded?.run ?? Math.random().toString(36).slice(2, 8) + Date.now().toString(36);
  const backup = `eevl-lecture-scorm/1/${lesson}/${student}/${run}`;
  const forget = () => { try { window.sessionStorage.removeItem(backup); } catch { /* It was not there. */ } };
  let pending = null;
  try { pending = recorded && student && counts ? read(window.sessionStorage.getItem(backup)) : null; } catch { /* No storage in this browser. */ }
  if (pending && (pending.run !== run || pending.turn < recorded.turn || (pending.turn === recorded.turn && !recorded.cut))) { forget(); pending = null; }
  let turn = (pending ?? recorded)?.turn ?? 0;
  /** What is in the tab is newer than what the LMS has. */
  const newer = !!pending && pending.turn > recorded.turn;
  let entries = (pending ?? recorded)?.entries ?? {};
  /** The LMS has the name of this attempt. */
  let known = !!recorded;
  // Even the grades did not fit, and they are not in this tab. From here on in this attempt the grade does not go down, and a lesson that was completed
  // still is. It goes in every record, because the next ones can fit.
  const gone = (pending ?? recorded)?.gone ?? null;
  const best = () => Math.max(gone?.[0] ?? 0, result?.score ?? 0);

  let result = null;
  let last = ['completed', 'passed'].includes(get('cmi.core.lesson_status'));
  let place = '';
  const over = () => !!gone?.[1] || (result?.counted ? result.complete : last);
  /** What a notice says, and what cannot wait. */
  const outcome = () => JSON.stringify([result?.score, over(), result?.questions.map(({ state, grade }) => [state, grade])]);

  const started = Date.now();
  const clock = () => {
    const seconds = Math.max(0, Math.floor((Date.now() - started) / 1000)), two = number => String(number).padStart(2, '0');
    return `${String(Math.floor(seconds / 3600)).padStart(4, '0')}:${two(Math.floor(seconds / 60) % 60)}:${two(seconds % 60)}`;
  };
  /**
   * LMSCommit, and whether the answer is of the server. When its request fails, or the page is leaving, Moodle (mod/scorm/request.js) sends the data by
   * navigator.sendBeacon, that has no answer, and says "true" all the same: without a network the student would read that the grade is there.
   */
  function commit() {
    const { navigator } = above, own = Object.getOwnPropertyDescriptor(navigator, 'sendBeacon');
    let blind = false;
    try {
      const real = navigator.sendBeacon;
      Object.defineProperty(navigator, 'sendBeacon', { configurable: true, value: (...args) => { blind = true; return real.apply(navigator, args); } });
      return yes(api.LMSCommit('')) && !blind;
    } finally { if (own) Object.defineProperty(navigator, 'sendBeacon', own); else delete navigator.sendBeacon; }
  }
  const saved = (questions, extra = {}) => JSON.stringify({ eevl: 1, run, turn, ...(gone ? { gone } : {}), ...extra, questions });
  function keep() {
    if (!known || !student) return false;
    try { window.sessionStorage.setItem(backup, saved(pack(entries))); return true; } catch { return false; }
  }
  /** Some LMSs have more room than SCORM 1.2 says. One that does not says "false", or keeps only the beginning. */
  const holds = text => { try { return yes(api.LMSSetValue('cmi.suspend_data', text)) && get('cmi.suspend_data') === text; } catch { return false; } };
  /** Puts as much as fits: first the longest answers go out, and only then the grades. Returns the `cut`, or null when nothing is there. */
  function suspend() {
    const lines = pack(entries);
    if (holds(saved(lines))) return 0;
    const size = item => JSON.stringify(item[2]).length;
    for (const at of lines.map((_item, index) => index).sort((a, b) => size(lines[b]) - size(lines[a]))) {
      const [id, hash, [seed], grade] = lines[at];
      lines[at] = [id, hash, [seed], grade];
      const text = saved(lines, { cut: 1 });
      if (text.length <= 4096 && holds(text)) return 1;
    }
    return holds(saved([], { cut: 2, gone: [best(), over() ? 1 : 0] })) ? 2 : null;
  }
  const TYPES = { choice: 'choice', truefalse: 'true-false', numeric: 'numeric', matching: 'matching' };
  let waiting = 0;
  let changed = newer || !known;
  let finished = false;
  let lost = false;
  let warned = false;
  /**
   * For the reports of the teacher. SCORM 1.2 does not ask an LMS to have a place for these: one that refuses them, or fails, still gets the grade. It does
   * not say what it has either: without the history of the questions, only what is right now is sent, because nothing that was there was better.
   */
  function interactions() {
    let refused = 0;
    (result?.questions ?? []).forEach(({ id, type, weight, grade }, index) => {
      if (gone && !(grade >= 99.99)) return;
      try {
        for (const [name, value] of [['id', id], ['type', TYPES[type] ?? 'fill-in'], ...(weight === null ? [] : [['weighting', String(weight)]]),
          ['result', grade === null ? 'neutral' : grade >= 99.99 ? 'correct' : grade > 0 ? String(Math.round(grade) / 100) : 'wrong']]) if (!yes(api.LMSSetValue(`cmi.interactions.${index}.${name}`, value))) refused += 1;
      } catch { refused += 1; }
    });
    if (refused && !warned) window.console.warn('SCORM: cmi.interactions');
    warned ||= refused > 0;
  }
  /**
   * "passed" and "failed" are of the LMS, that compares the grade with its own limit: this page says neither. A "passed" stays. A "failed" stays until there
   * is a better grade, and the LMS then judges again.
   */
  function judged() {
    const status = get('cmi.core.lesson_status');
    return status === 'passed' || (status === 'failed' && !(best() > (Number(get('cmi.core.score.raw')) || 0)));
  }
  /** Gives everything to the LMS. `sent` is true only when it has it: the results of each question are not in this. */
  function record() {
    let sent = false, cut = null;
    try {
      cut = suspend();
      const end = over(), keeps = judged();
      const values = [
        ...(result?.score != null && result.answered ? [['cmi.core.score.min', '0'], ['cmi.core.score.max', '100'], ['cmi.core.score.raw', String(best())]] : []),
        ...(keeps ? [] : [['cmi.core.lesson_status', end ? 'completed' : 'incomplete']]), ['cmi.core.exit', end ? '' : 'suspend'],
      ];
      const refused = values.filter(([name, value]) => !yes(api.LMSSetValue(name, value))).map(([name]) => name);
      if (cut === null) refused.push('cmi.suspend_data');
      if (refused.length) window.console.warn('SCORM:', refused.join(', '), api.LMSGetLastError());
      interactions();
      sent = commit() && !refused.length;
    } catch (error) { window.console.warn('SCORM:', error.message); }
    return { sent, cut };
  }
  /**
   * Whether the server answers, and still gives this page: asked by the window of the LMS (this one asks for nothing). It is the best that can be seen
   * from here, and not a proof: the session can end, or be of another student, between this answer and the record.
   */
  async function reachable() {
    const stop = new above.AbortController();
    let timer = 0;
    try {
      const answer = await Promise.race([
        above.fetch(window.location.href.split('#')[0], { method: 'HEAD', cache: 'no-store', credentials: 'same-origin', signal: stop.signal }),
        new Promise((_done, fail) => { timer = window.setTimeout(() => fail(new Error('No answer')), 10000); }),
      ]);
      return answer.ok && !answer.redirected;
    } catch { stop.abort(); return false; } finally { window.clearTimeout(timer); }
  }
  let running = false;
  let told = '';
  /**
   * Moodle takes what it could not send as sent, and does not send it again: another LMSCommit says "true" with nothing in it. So nothing is given to it
   * before the server answers. If it is lost even so, only another opening of the activity can record it, from what this tab kept.
   */
  async function send() {
    window.clearTimeout(waiting);
    if (!counts || finished || lost || running || !changed) return;
    running = true;
    const there = await reachable();
    running = false;
    if (finished) return;
    if (!there) {
      say('failed', texts.failed, keep() ? texts.failedTab : texts.failedPage);
      waiting = window.setTimeout(send, 20000);
      return;
    }
    const first = !known && !turn && !last;
    const { sent, cut } = record();
    if (!sent) {
      lost = true;
      say('lost', keep() ? texts.lost : texts.refused);
      return;
    }
    changed = false;
    known = true;
    // What the LMS does not have stays in the tab.
    const inTab = cut > 0 && keep();
    if (!cut) forget();
    // The one that only gives the name of the attempt.
    if (first) return;
    const news = outcome() !== told;
    told = outcome();
    const grade = result?.counted ? gone ? fill('best', { grade: decimal(best()) }) : result.answered ? fill('saved', { grade: decimal(best()), answered: result.answered, counted: result.counted }) : texts.kept : over() ? texts.done : texts.kept;
    if (cut) say('cut', grade, texts[(inTab ? 'tab' : 'page') + (cut === 2 ? 'All' : '')]);
    // What is only being written does not need a notice each time, but for one that comes after a failure.
    else if (news || notice.dataset.scormNotice === 'failed') say('saved', grade);
  }
  function plan(time) {
    changed = true;
    window.clearTimeout(waiting);
    waiting = window.setTimeout(send, time);
  }
  // The key of question-view.js, with the answers and the grades. Any other stays here.
  const KEY = `eevl-lecture-answers/1/${lesson}`;
  function write(all) {
    entries = all;
    turn += 1;
    if (counts) keep();
    plan(1500);
  }
  const storage = {
    getItem: name => (name === KEY ? JSON.stringify(entries) : others.get(name) ?? null),
    setItem: (name, value) => { if (name === KEY) write(JSON.parse(value)); else others.set(name, String(value)); },
    removeItem: name => { if (name === KEY) write({}); else others.delete(name); },
  };
  const greet = () => {
    const name = get('cmi.core.student_name'), hello = name ? fill('named', { name }) : texts.ready;
    say('ready', hello, ...(result?.answered || gone ? [fill('sofar', { grade: decimal(best()) })] : []), ...(gone ? [texts.gone] : []));
  };
  let begun = false;
  main.addEventListener('eevl-lecture-result', ({ detail }) => {
    const before = outcome();
    result = detail;
    // The first one is what was already there.
    if (!begun) { begun = true; if (counts && !newer) { told = outcome(); greet(); } return; }
    // A checked answer goes at once. What is still being written can wait.
    if (outcome() !== before) plan(0);
  });
  // A lesson that has nothing to grade ends at its last slide. The place is only written when the student leaves.
  main.addEventListener('eevl-lecture-slide', ({ detail }) => {
    place = detail.id;
    if (last || detail.index < detail.count - 1) return;
    const before = over();
    last = true;
    if (over() !== before) plan(0);
  });

  retry.addEventListener('click', send);
  window.addEventListener('online', send);
  window.addEventListener('pagehide', () => {
    if (finished) return;
    finished = true;
    // Without an answer to wait for: what is on the way stays in the tab, and the next opening compares the two.
    if (counts && changed && !lost) record();
    try {
      if (counts) {
        if (place) api.LMSSetValue('cmi.core.lesson_location', place);
        api.LMSSetValue('cmi.core.session_time', clock());
      }
      api.LMSFinish('');
    } catch { /* The window is closing. */ }
  });
  // Back from the memory of the browser: that session is over.
  window.addEventListener('pageshow', event => { if (event.persisted && finished) window.location.reload(); });

  // Where the student was. The engine opens the slide of the address.
  const before = get('cmi.core.lesson_location');
  if (before && !window.location.hash && document.getElementById(before)?.closest('main > section')) window.history.replaceState(null, '', `#${encodeURIComponent(before)}`);

  if (!counts) say('review', texts.review);
  else {
    if (!newer) greet();
    send();
  }
  return { storage };
}

const escaped = text => text.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;').replaceAll('"', '&quot;');

/** One activity with one page. */
export const lectureScormManifest = ({ title, lang, lessonId = 'lesson' }) => `<?xml version="1.0" encoding="UTF-8"?>
<manifest identifier="eevl-${lessonId}" version="1.0" xml:lang="${lang}" xmlns="http://www.imsproject.org/xsd/imscp_rootv1p1p2" xmlns:adlcp="http://www.adlnet.org/xsd/adlcp_rootv1p2">
  <metadata>
    <schema>ADL SCORM</schema>
    <schemaversion>1.2</schemaversion>
  </metadata>
  <organizations default="lesson">
    <organization identifier="lesson">
      <title>${escaped(title)}</title>
      <item identifier="item-1" identifierref="page" isvisible="true">
        <title>${escaped(title)}</title>
      </item>
    </organization>
  </organizations>
  <resources>
    <resource identifier="page" type="webcontent" adlcp:scormtype="sco" href="index.html">
      <file href="index.html"/>
    </resource>
  </resources>
</manifest>
`;

/** The .zip that Moodle asks for. `page` is buildLecturePage of the same lesson, with `scorm`. */
export function lectureScormZip(lesson, page) {
  const bytes = text => new TextEncoder().encode(text);
  return zipStore([{ name: 'imsmanifest.xml', data: bytes(lectureScormManifest(lesson)) }, { name: 'index.html', data: bytes(page) }]);
}
