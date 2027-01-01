// The questions of a lesson, as the student answers them, on the slides and in the reading. See docs/EEVL-LECTURE-QUESTIONS.md.
import { paintLectureCode } from './code.js';
import { createCodeKeys } from './code-keys.js';
import { createLectureAlgorithm } from './question-algorithm.js';
import { createLectureAnswers } from './question-answers.js';
import { createLectureScore } from './question-score.js';
import { openLectureScript } from './script-lock.js';
import { createLectureScripts } from './script-run.js';

/**
 * Its source is embedded in the saved lesson: it must not use anything outside its own body.
 * `rules` is createLectureAnswers(). `id` is the identifier of the lesson, under which the answers are kept. `keep` is false where nothing is to be
 * kept, as in the preview of the editor. `still`: only the look, for the editor.
 * `scripts` is createLectureScripts(…), for the questions whose key comes from a script. Without it they say that they cannot be checked.
 * `algorithm` is createLectureAlgorithm(rules), and `code` has { paint, keys }, paintLectureCode and createCodeKeys(), for the exercises where the student writes a function.
 * `score` is createLectureScore(): then result() has the grade of the lesson, and `graded(result)` hears each change of it.
 * prepare(element) reads a question, before its equations are drawn, and mount(…) makes it answerable. `restart` starts all of them again.
 */
export function createLectureQuestions(document, rules, lang, { id: lessonId = null, keep = true, still = false, scripts = null, algorithm = null, code = null, storage = null, score = null, graded = () => {}, prefix = 'eevl-lecture-answers/1/' } = {}) {
  const TEXTS = {
    pt: {
      check: 'Conferir', solve: 'Ver solução', compare: 'Ver resposta comentada', restart: 'Recomeçar', all: 'Recomeçar todas as questões', sure: 'Apagar as respostas?',
      true: 'Verdadeiro', false: 'Falso', correct: 'Certo.', partial: 'Parcialmente certo.', incorrect: 'Errado.', open: 'Compare a sua resposta com a comentada.', shown: 'Solução aberta. Recomece para tentar de novo.',
      over: 'As tentativas acabaram.', left: 'Tentativas restantes: {n}.', answer: 'Resposta', essay: 'Sua resposta', unit: 'Unidade', gap: 'Lacuna {n}', pair: 'Par do item {n}', hint: 'Pista', solution: 'Solução', key: 'Resposta certa:',
      marks: { correct: 'certa', partial: 'parcialmente certa', incorrect: 'errada' }, read: 'Lido como {n}',
      empty: 'Responda antes de conferir.', separators: 'O número tem dois separadores. Use só a vírgula ou o ponto decimal, sem separador de milhar.',
      format: 'Não foi possível ler o número. Escreva, por exemplo, 1,6 ou 1,6e3.', range: 'O número está fora do alcance do computador.',
      another: 'Novos valores', used: 'Solução aberta. Use “Novos valores” para tentar de novo.', busy: 'Calculando…', result: 'Resposta {n}', later: 'As alternativas são calculadas quando o aluno abre a aula.',
      reference: 'O script desta questão falhou. Avise o professor.', unavailable: 'Esta questão não pode ser conferida neste navegador ou página.',
      testing: 'Testando a sua função…', code: 'Sua função', keys: 'Tab recua. Esc e depois Tab sai do campo.', none: 'Escreva a função antes de conferir.', passed: 'Casos testados: {n}.', line: 'Linha {n}: ',
      inputs: 'A função resposta precisa ter estas entradas: {n}.', outputs: 'A função resposta precisa ter estas saídas: {n}.', case: 'Caso que falhou: ', gave: '{name}: a sua função deu {given}; o esperado é {wanted}.',
      size: '{name}: a sua saída é {given}; a esperada é {wanted} (linhas × colunas).', turned: 'Confira se falta uma transposta.', type: '{name}: a sua saída não é de números.', stopped: 'A sua função parou com erro. ', slow: 'A sua função demorou demais e foi interrompida.',
      rubric: 'Critérios de avaliação', self: 'Autoavaliação', points: ['{n} ponto', '{n} pontos'], mine: 'Meus pontos', of: 'de {n}', remark: 'Comentário', criterion: 'Critério {n}', teacher: 'Professor:', sum: 'Total do professor:',
      rated: 'Autoavaliação: {given} de {total}.', pending: 'Critérios sem pontos: {n}.', start: 'Dê os seus pontos em cada critério. Um critério sem pontos fica pendente, e não vale zero.', ungraded: 'A autoavaliação é sua, e não entra na nota.',
      notPoints: 'Escreva um número, como 1,5.', beyond: 'Use de 0 a {n}.', places: 'Use até duas casas decimais.',
      lost: 'As respostas não ficam guardadas: elas duram só enquanto esta página estiver aberta.',
    },
    en: {
      check: 'Check', solve: 'Show solution', compare: 'Show the sample answer', restart: 'Start again', all: 'Start all the questions again', sure: 'Erase the answers?',
      true: 'True', false: 'False', correct: 'Right.', partial: 'Partly right.', incorrect: 'Wrong.', open: 'Compare your answer with the sample one.', shown: 'Solution shown. Start again to have another try.',
      over: 'No attempts left.', left: 'Attempts left: {n}.', answer: 'Answer', essay: 'Your answer', unit: 'Unit', gap: 'Blank {n}', pair: 'Match for item {n}', hint: 'Hint', solution: 'Solution', key: 'Right answer:',
      marks: { correct: 'right', partial: 'partly right', incorrect: 'wrong' }, read: 'Read as {n}',
      empty: 'Answer before checking.', separators: 'The number has two separators. Use only the decimal point or comma, without a thousands separator.',
      format: 'The number could not be read. Write, for example, 1.6 or 1.6e3.', range: 'The number is out of the reach of the computer.',
      another: 'New values', used: 'Solution shown. Use “New values” to have another try.', busy: 'Calculating…', result: 'Answer {n}', later: 'The options are calculated when the student opens the lesson.',
      reference: 'The script of this question failed. Tell the teacher.', unavailable: 'This question cannot be checked in this browser or page.',
      testing: 'Testing your function…', code: 'Your function', keys: 'Tab indents. Esc and then Tab leaves the field.', none: 'Write the function before checking.', passed: 'Cases tested: {n}.', line: 'Line {n}: ',
      inputs: 'The function resposta needs these inputs: {n}.', outputs: 'The function resposta needs these outputs: {n}.', case: 'Case that failed: ', gave: '{name}: your function gave {given}; the expected value is {wanted}.',
      size: '{name}: your output is {given}; the expected one is {wanted} (rows × columns).', turned: 'Check whether a transpose is missing.', type: '{name}: your output is not of numbers.', stopped: 'Your function stopped with an error. ', slow: 'Your function took too long and was stopped.',
      rubric: 'Evaluation criteria', self: 'Self-evaluation', points: ['{n} point', '{n} points'], mine: 'My points', of: 'of {n}', remark: 'Comment', criterion: 'Criterion {n}', teacher: 'Teacher:', sum: 'Total by the teacher:',
      rated: 'Self-evaluation: {given} of {total}.', pending: 'Criteria without points: {n}.', start: 'Give your points in each criterion. One without points is pending, and not worth zero.', ungraded: 'The self-evaluation is yours, and does not go into the grade.',
      notPoints: 'Write a number, such as 1.5.', beyond: 'Use from 0 to {n}.', places: 'Use up to two decimal places.',
      lost: 'The answers are not kept: they last only while this page is open.',
    },
    es: {
      check: 'Comprobar', solve: 'Ver solución', compare: 'Ver respuesta comentada', restart: 'Empezar de nuevo', all: 'Empezar de nuevo todas las preguntas', sure: '¿Borrar las respuestas?',
      true: 'Verdadero', false: 'Falso', correct: 'Correcto.', partial: 'Parcialmente correcto.', incorrect: 'Incorrecto.', open: 'Compara tu respuesta con la comentada.', shown: 'Solución abierta. Empieza de nuevo para volver a intentarlo.',
      over: 'No quedan intentos.', left: 'Intentos restantes: {n}.', answer: 'Respuesta', essay: 'Tu respuesta', unit: 'Unidad', gap: 'Espacio {n}', pair: 'Pareja del elemento {n}', hint: 'Pista', solution: 'Solución', key: 'Respuesta correcta:',
      marks: { correct: 'correcta', partial: 'parcialmente correcta', incorrect: 'incorrecta' }, read: 'Leído como {n}',
      empty: 'Responde antes de comprobar.', separators: 'El número tiene dos separadores. Usa solo la coma o el punto decimal, sin separador de miles.',
      format: 'No se pudo leer el número. Escribe, por ejemplo, 1,6 o 1,6e3.', range: 'El número está fuera del alcance de la computadora.',
      another: 'Nuevos valores', used: 'Solución abierta. Usa “Nuevos valores” para volver a intentarlo.', busy: 'Calculando…', result: 'Respuesta {n}', later: 'Las opciones se calculan cuando el estudiante abre la clase.',
      reference: 'El script de esta pregunta falló. Avisa al profesor.', unavailable: 'Esta pregunta no se puede comprobar en este navegador o página.',
      testing: 'Probando tu función…', code: 'Tu función', keys: 'Tab aplica sangría. Esc y luego Tab sale del campo.', none: 'Escribe la función antes de comprobar.', passed: 'Casos probados: {n}.', line: 'Línea {n}: ',
      inputs: 'La función resposta necesita estas entradas: {n}.', outputs: 'La función resposta necesita estas salidas: {n}.', case: 'Caso que falló: ', gave: '{name}: tu función dio {given}; el valor esperado es {wanted}.',
      size: '{name}: tu salida es {given}; la esperada es {wanted} (filas × columnas).', turned: 'Comprueba si falta una transpuesta.', type: '{name}: tu salida no es de números.', stopped: 'Tu función se detuvo con un error. ', slow: 'Tu función tardó demasiado y se interrumpió.',
      rubric: 'Criterios de evaluación', self: 'Autoevaluación', points: ['{n} punto', '{n} puntos'], mine: 'Mis puntos', of: 'de {n}', remark: 'Comentario', criterion: 'Criterio {n}', teacher: 'Profesor:', sum: 'Total del profesor:',
      rated: 'Autoevaluación: {given} de {total}.', pending: 'Criterios sin puntos: {n}.', start: 'Da tus puntos en cada criterio. Un criterio sin puntos queda pendiente, y no vale cero.', ungraded: 'La autoevaluación es tuya, y no entra en la nota.',
      notPoints: 'Escribe un número, como 1,5.', beyond: 'Usa de 0 a {n}.', places: 'Usa hasta dos decimales.',
      lost: 'Las respuestas no se guardan: duran solo mientras esta página esté abierta.',
    },
  };
  const language = String(lang ?? '').split('-')[0];
  const texts = TEXTS[language] ?? TEXTS.en;
  const say = (key, n) => texts[key].replace('{n}', () => n);
  const window = document.defaultView;
  const make = (tag, className, ...children) => {
    const element = document.createElement(tag);
    if (className) element.className = className;
    element.append(...children);
    return element;
  };
  const letter = index => String.fromCharCode(65 + index);
  const name = `${lessonId ?? 'lesson'}-`;

  /** As the student would write it in the language of the lesson. */
  function number(value) {
    const [digits, power] = String(value).split('e');
    const local = TEXTS[language] && language !== 'en' ? digits.replace('.', ',') : digits;
    return power === undefined ? local : `${local} × 10^${Number(power)}`;
  }
  /** In a text, where no one writes it again, the power is a small one. */
  const written = value => number(value).replace(/\^(.+)$/, (_all, power) => power.replace(/./g, sign => '⁰¹²³⁴⁵⁶⁷⁸⁹'[sign] ?? '⁻'));

  /** `storage` is of who shows the lesson: in a Moodle, localStorage is of all the students of the computer. The browser can refuse its own. */
  const shelf = () => storage ?? window.localStorage;

  // Answers kept in the browser. Two lessons can share the storage, and so can two tabs with the same one.
  /** Returns false when the answers will not be there the next time. */
  function store(change) {
    if (!keep) return true;
    if (!lessonId) return false;
    try {
      const saved = JSON.parse(shelf().getItem(prefix + lessonId) ?? '{}');
      const all = saved && typeof saved === 'object' && !Array.isArray(saved) ? saved : {};
      change(all);
      if (Object.keys(all).length) shelf().setItem(prefix + lessonId, JSON.stringify(all));
      else shelf().removeItem(prefix + lessonId);
      return true;
    } catch { return false; }
  }
  function stored(id) {
    if (!keep || !lessonId) return null;
    try {
      const all = JSON.parse(shelf().getItem(prefix + lessonId) ?? '{}');
      return Object.hasOwn(all, id) ? all[id] : null;
    } catch { return null; }
  }

  // The grade is in the same entry of the answer, so that one is never there without the other. Starting again erases the answer, and not the grade.
  /** The grades whose last writing failed: these last as long as the page, and the entry that is still there is the one of before, whole. */
  const loose = new Map();
  function gradeOf(id, version) {
    if (!score) return null;
    if (loose.has(id)) return loose.get(id);
    const saved = stored(id);
    return score.read(saved?.hash === version ? { ...saved.grade, hash: version } : null, version);
  }
  /** Returns false when it will not be there the next time. */
  function put(id, version, state, record = gradeOf(id, version)) {
    const { hash, ...grade } = record ?? {};
    const kept = store(all => { all[id] = { hash: version, ...state, ...(record?.tried ? { grade } : {}) }; });
    if (kept && keep) loose.delete(id);
    else if (record) loose.set(id, record);
    return kept;
  }
  const gradesNow = () => score?.total(mounted.map(({ id, type, weight, version }) => ({ id, type, weight, record: weight === null ? null : gradeOf(id, version) }))) ?? null;

  /** A change in what is asked, or in its key, makes another question of it: the answer that was kept is of the old one. */
  function versionOf(node, root = true) {
    if (typeof node === 'string') return node;
    const reference = Object.hasOwn(node.attrs, 'data-ref');
    const attrs = Object.entries(node.attrs).filter(([key]) => key !== 'hidden' && key !== 'data-number' && key !== 'data-question-number' && !(reference && key !== 'data-ref')
      && !(root && /^(?:id$|data-(?:layout-|area|column|group|show|appear|font|size|color|title|weight$|penalty$))/.test(key))).sort(([a], [b]) => (a < b ? -1 : 1));
    // The criteria are not what is asked: with other ones, only the points of the student are of the old ones.
    const children = root ? node.children.filter(child => child.attrs?.['data-part'] !== 'rubric') : node.children;
    return [node.tag, attrs, reference ? [] : children.map(child => versionOf(child, false))];
  }
  function digest(text) {
    let [a, b] = [0xdeadbeef, 0x41c6ce57];
    for (let at = 0; at < text.length; at++) {
      const code = text.charCodeAt(at);
      a = Math.imul(a ^ code, 2654435761);
      b = Math.imul(b ^ code, 1597334677);
    }
    a = Math.imul(a ^ (a >>> 16), 2246822507) ^ Math.imul(b ^ (b >>> 13), 3266489909);
    b = Math.imul(b ^ (b >>> 16), 2246822507) ^ Math.imul(a ^ (a >>> 13), 3266489909);
    return (4294967296 * (2097151 & b) + (a >>> 0)).toString(36);
  }

  const places = new WeakMap();
  const BOXES = ['div', 'ol', 'ul', 'dl', 'dt', 'dd', 'li', 'figure'];
  /** The element as { tag, attrs, children }, and where each one is on the page. */
  function nodeOf(element) {
    const tag = element.localName;
    const children = [...element.childNodes].filter(child => child.nodeType === 1 || (child.nodeType === 3 && (child.data.trim() || !BOXES.includes(tag))))
      .map(child => (child.nodeType === 1 ? nodeOf(child) : child.data));
    const node = { tag, attrs: Object.fromEntries(element.getAttributeNames().map(key => [key, element.getAttribute(key)])), children };
    places.set(node, element);
    return node;
  }
  const elementsOf = nodes => nodes.map(node => (typeof node === 'string' ? node : places.get(node)));
  /** The text of an option, when it has nothing but text. */
  function textOf(nodes) {
    const plain = node => typeof node === 'string' || (['p', 'em', 'strong', 'u', 's', 'span'].includes(node.tag) && !node.attrs['data-math'] && node.children.every(plain));
    const read = node => (typeof node === 'string' ? node : node.children.map(read).join(''));
    return nodes.length === 1 && nodes.every(plain) ? nodes.map(read).join(' ').replace(/\s+/g, ' ').trim() : null;
  }
  /** Places in another order. The same seed gives the same order. */
  function shuffled(count, seed) {
    const random = rules.random(seed);
    const order = Array.from({ length: count }, (_, index) => index);
    for (let at = count - 1; at > 0; at--) {
      const other = Math.floor(random() * (at + 1));
      [order[at], order[other]] = [order[other], order[at]];
    }
    return order;
  }

  /** ✓, a half circle or ✗ beside what was answered, or nothing without a state. Not only by color. */
  function createMark() {
    const mark = make('span', 'question-mark');
    mark.hidden = true;
    mark.setAttribute('role', 'img');
    return { mark, show(state) {
      mark.hidden = !texts.marks[state];
      mark.textContent = { correct: '✓', incorrect: '✗' }[state] ?? '';
      mark.dataset.state = state ?? '';
      mark.setAttribute('aria-label', texts.marks[state] ?? '');
    } };
  }

  /** The comments of the answers, in `owner`. The function that it returns shows the ones of a result. */
  function createNotes(answers, owner, title = '') {
    const notes = answers.map(({ feedback }) => {
      if (!feedback) return null;
      const note = make('div', 'question-comment', ...(title ? [make('strong', '', title)] : []), ...elementsOf(feedback));
      note.hidden = true;
      owner.append(note);
      return note;
    });
    return result => { notes.forEach((note, index) => { if (note) note.hidden = !result?.chosen?.includes(index); }); };
  }

  // Each control: { elements, get(), set(answer), arrange(seed), lock(value), mark(result or null), reveal(value), key() }.
  // `result` is the one of rules.check, and key() is the right answer, to be written with the solution.
  function choiceControl({ options, multiple = false, shuffle = false }, group, change, inline = null) {
    const list = make(inline ? 'span' : 'ol', inline ? 'question-inline' : 'question-options');
    const items = options.map(({ content, feedback, grade }, index) => {
      const input = make('input');
      input.type = multiple ? 'checkbox' : 'radio';
      input.name = group;
      input.addEventListener('change', change);
      const { mark, show } = createMark();
      const label = make('label', 'question-option', input, make(inline ? 'span' : 'div', 'question-body', ...elementsOf(content)), mark);
      const comment = feedback && !inline ? make('div', 'question-comment', ...elementsOf(feedback)) : null;
      if (comment) comment.hidden = true;
      const item = inline ? label : make('li', '', label, ...(comment ? [comment] : []));
      const right = multiple ? grade > 0 : grade === 100;
      // With several answers, each one is part of the right set or is not.
      return { item, input, show, comment, right, state: right ? 'correct' : !multiple && grade > 0 ? 'partial' : 'incorrect', index };
    });
    let order = items;
    const arrange = seed => {
      order = shuffle && !still ? shuffled(items.length, seed).map(index => items[index]) : items;
      list.append(...order.map(({ item }) => item));
    };
    arrange(0);
    if (inline) { list.setAttribute('role', multiple ? 'group' : 'radiogroup'); list.setAttribute('aria-label', inline); }
    return {
      elements: [list], arrange,
      get() {
        const chosen = items.filter(({ input }) => input.checked).map(({ index }) => index);
        return multiple ? chosen : chosen[0] ?? null;
      },
      set(answer) { for (const { input, index } of items) input.checked = [answer].flat().includes(index); },
      lock(value) { for (const { input } of items) input.disabled = value; },
      mark(result) {
        for (const { show, comment, state, index } of items) {
          const chosen = !!result?.chosen?.includes(index);
          show(chosen ? state : null);
          if (comment) comment.hidden = !chosen;
        }
      },
      reveal(value) { for (const { item, right } of items) item.toggleAttribute('data-key', value && right); },
      key: () => (inline ? items.filter(({ right }) => right).slice(0, 1).flatMap(({ index }) => elementsOf(options[index].content).map(part => (typeof part === 'string' ? part : part.cloneNode(true))))
        : [order.flatMap(({ right }, at) => (right ? [letter(at)] : [])).join(', ')]),
    };
  }

  /** The two answers of a statement that is true or false, as a choice. */
  function truthControl({ answer }, group, change) {
    const control = choiceControl({ options: [true, false].map(value => ({ content: [texts[value]], feedback: null, grade: value === answer ? 100 : 0 })) }, group, change);
    control.elements[0].classList.add('question-truth');
    return { ...control, get: () => [true, false][control.get()] ?? null, set: value => control.set([true, false].indexOf(value)),
      mark(result) { control.mark(result && { chosen: [control.get()] }); }, key: () => [texts[answer]] };
  }

  /** Some of the texts of the teacher as a menu, when all of them are only text. */
  function menuControl({ options, shuffle }, label, change) {
    const select = make('select');
    select.setAttribute('aria-label', label);
    const items = options.map(({ content }, index) => new window.Option(textOf(content), String(index)));
    const arrange = seed => {
      const { value } = select;
      select.replaceChildren(new window.Option('…', ''), ...(shuffle && !still ? shuffled(items.length, seed).map(index => items[index]) : items));
      select.value = value;
    };
    arrange(0);
    select.addEventListener('change', change);
    const { mark, show } = createMark();
    return {
      elements: [select, mark], arrange,
      get: () => (select.value === '' ? null : Number(select.value)),
      set(answer) { select.value = Number.isInteger(answer) && options[answer] ? String(answer) : ''; },
      lock(value) { select.disabled = value; },
      mark(result) { show(result?.state); },
      reveal() {}, key: () => [textOf(options.find(({ grade }) => grade === 100).content)],
    };
  }

  function textControl(asked, label, change) {
    const { type, units = [] } = asked;
    const input = make('input');
    input.type = 'text';
    input.autocomplete = 'off';
    input.spellcheck = false;
    input.setAttribute('autocapitalize', 'off');
    input.setAttribute('aria-label', label);
    if (type === 'numeric') input.size = 10;
    const { mark, show } = createMark();
    const elements = [input];
    let unit = null;
    if (units.length > 1) {
      unit = make('select', '', ...units.map((item, index) => new window.Option(item.name, String(index))));
      unit.setAttribute('aria-label', `${texts.unit} · ${label}`);
      unit.addEventListener('change', change);
      elements.push(unit);
    } else if (units.length) elements.push(make('span', 'question-unit', units[0].name));
    elements.push(mark);
    // The point of 1.600 is a decimal one: the student sees it before checking.
    const seen = make('span', 'question-read');
    const look = () => {
      const { value } = rules.readNumber(input.value);
      seen.textContent = type === 'numeric' && value !== undefined && /[.,e^]/i.test(input.value) ? say('read', number(value)) : '';
    };
    if (type === 'numeric') {
      seen.setAttribute('aria-live', 'polite');
      elements.push(seen);
    }
    input.addEventListener('input', () => { look(); change(); });
    return {
      elements, arrange() {}, enter: input,
      get: () => (type === 'numeric' ? { text: input.value, unit: unit ? Number(unit.value) : 0 } : input.value),
      set(answer) {
        const value = type === 'numeric' ? answer?.text : answer;
        input.value = typeof value === 'string' ? value : '';
        if (unit) unit.value = String(units[answer?.unit] ? answer.unit : 0);
        look();
      },
      lock(value) { input.disabled = value; if (unit) unit.disabled = value; },
      mark(result) { show(result?.state); },
      reveal() {},
      key() {
        // The answers of a calculated question come later.
        const right = asked.answers.find(({ grade }) => grade === 100);
        return [type === 'numeric' ? `${number(asked.content ? rules.shorter(right) : right.value)}${units.length ? ` ${units[0].name}` : ''}` : right.value.replace(/\\\*|\*/g, sign => (sign === '*' ? '…' : '*'))];
      },
    };
  }

  function matchControl({ pairs, items, shuffle }, change) {
    const rows = make('ol', 'question-prompts');
    const list = make('ol', 'question-items');
    // Two equal items are the same choice, and appear once.
    const keys = items.map(item => JSON.stringify(item));
    const unique = items.map((_, index) => index).filter(index => keys.indexOf(keys[index]) === index);
    const bodies = new Map(unique.map(index => [index, make('li', '', ...elementsOf(items[index]))]));
    const names = unique.map(index => textOf(items[index]));
    const lines = pairs.map(({ content, item }, at) => {
      const select = make('select');
      select.setAttribute('aria-label', say('pair', at + 1));
      select.addEventListener('change', change);
      const { mark, show } = createMark();
      rows.append(make('li', '', make('div', 'question-prompt', make('div', 'question-body', ...elementsOf(content)), make('span', 'question-field', select, mark))));
      return { select, show, item: keys.indexOf(keys[item]) };
    });
    let order = unique;
    const arrange = seed => {
      order = shuffle && !still ? shuffled(unique.length, seed).map(index => unique[index]) : unique;
      list.append(...order.map(index => bodies.get(index)));
      for (const { select } of lines) {
        const { value } = select;
        select.replaceChildren(new window.Option('…', ''), ...order.map((index, at) => {
          const text = names[unique.indexOf(index)];
          return new window.Option(text ? `${letter(at)} · ${text}` : letter(at), String(index));
        }));
        select.value = value;
      }
    };
    arrange(0);
    return {
      elements: [make('div', 'question-pairs', rows, list)], arrange,
      get: () => lines.map(({ select }) => (select.value === '' ? null : Number(select.value))),
      set(answer) { lines.forEach(({ select }, index) => { const place = answer?.[index]; select.value = unique.includes(place) ? String(place) : ''; }); },
      lock(value) { for (const { select } of lines) select.disabled = value; },
      mark(result) { lines.forEach(({ show }, index) => show(result?.right && (result.right[index] ? 'correct' : 'incorrect'))); },
      reveal() {}, key: () => [lines.map(({ item }, index) => `${index + 1} → ${letter(order.indexOf(item))}`).join(', ')],
    };
  }

  function essayControl({ lines }, change) {
    const area = make('textarea');
    area.rows = lines;
    area.setAttribute('aria-label', texts.essay);
    // Paper shows all the text, and not only what fits in the field.
    const copy = make('div', 'question-paper');
    const mirror = () => { copy.textContent = area.value; };
    area.addEventListener('input', () => { mirror(); change(); });
    return { elements: [area, copy], arrange() {}, get: () => area.value, set(answer) { area.value = typeof answer === 'string' ? answer : ''; mirror(); }, lock() {}, mark() {}, reveal() {}, key: () => [] };
  }

  /**
   * The criteria of an essay, as [{ content, points }]: before the answer, what it is evaluated by; after it, where the student gives points to it.
   * `change` hears each writing. On paper, the teacher has where to write the points too.
   */
  function createRubric(rubric, change) {
    const points = value => texts.points[value === 1 ? 0 : 1].replace('{n}', () => number(value));
    const { total } = rules.rate(rubric, []);
    const title = make('strong', 'question-title');
    const told = make('p', 'question-rated');
    told.setAttribute('role', 'status');
    const rows = rubric.map(({ content, points: most }, index) => {
      const name = say('criterion', index + 1);
      const given = make('input');
      given.type = 'text';
      given.inputMode = 'decimal';
      given.autocomplete = 'off';
      given.setAttribute('aria-label', `${name}: ${texts.mine}, ${say('of', number(most))}`);
      const remark = make('textarea');
      remark.rows = 1;
      remark.placeholder = texts.remark;
      remark.setAttribute('aria-label', `${name}: ${texts.remark}`);
      const copy = make('span', 'question-said');
      const mirror = () => { copy.textContent = remark.value; };
      const problem = make('span', 'question-beyond');
      given.addEventListener('input', () => change());
      remark.addEventListener('input', () => { mirror(); change(); });
      const marks = make('div', 'question-marks', make('label', '', make('span', '', `${texts.mine}: `), given, make('span', '', ` ${say('of', number(most))}`)), problem, remark, copy);
      const line = make('li', '', make('div', 'question-body', ...elementsOf(content)), make('span', 'question-worth', points(most)), marks, make('span', 'question-teacher', `${texts.teacher} ______ ${say('of', number(most))}`));
      return { line, given, remark, problem, marks, mirror, most };
    });
    const list = make('ul', 'question-criteria', ...rows.map(({ line }) => line));
    return {
      element: make('div', 'question-rubric', title, list, told, make('p', 'question-teacher', `${texts.sum} ______ ${say('of', number(total))}`)),
      get: () => rows.map(({ given, remark }) => [given.value, remark.value]),
      set(marks) { rows.forEach(({ given, remark, mirror }, index) => { const [value, text] = Array.isArray(marks?.[index]) ? marks[index] : []; given.value = typeof value === 'string' ? value : ''; remark.value = typeof text === 'string' ? text : ''; mirror(); }); },
      /** `open`: the sample answer is there, and the student evaluates. */
      show(open) {
        const { given, pending, problems } = rules.rate(rubric, rows.map(row => row.given.value));
        title.textContent = `${open ? texts.self : texts.rubric} · ${points(total)}`;
        rows.forEach(({ given: input, marks, problem, most }, index) => {
          marks.hidden = !open;
          problem.textContent = problems[index] ? { points: texts.notPoints, over: say('beyond', number(most)), places: texts.places }[problems[index]] : '';
          if (problems[index]) input.setAttribute('aria-invalid', 'true');
          else input.removeAttribute('aria-invalid');
        });
        told.hidden = !open;
        const words = pending === rows.length ? texts.start : [texts.rated.replace('{given}', () => number(given)).replace('{total}', () => points(total)), ...(pending ? [say('pending', pending)] : []), texts.ungraded].join(' ');
        if (told.textContent !== words) told.textContent = words;
      },
    };
  }

  /** The gaps are in the statement, and their comments come below it. */
  function gapsControl({ gaps }, element, group, change) {
    const comments = make('div', 'question-comments');
    const spots = [...element.querySelectorAll('[data-part="statement"] span[data-gap]')];
    const parts = spots.map((spot, at) => {
      const gap = gaps.find(({ name: own }) => own === spot.dataset.gap);
      const label = say('gap', at + 1);
      const control = gap.type !== 'choice' ? textControl(gap, label, change)
        : gap.options.every(({ content }) => textOf(content)) ? menuControl(gap, label, change) : choiceControl(gap, `${group}-${gap.name}`, change, label);
      spot.append(make('span', 'question-field', ...control.elements));
      return { gap, label, control, notes: createNotes(gap.options ?? gap.answers, comments, `${label}: `) };
    });
    const each = action => (...given) => { for (const part of parts) part.control[action](...given); };
    return {
      elements: [comments], arrange: each('arrange'), lock: each('lock'), reveal: each('reveal'), fields: parts.map(({ control }) => control.enter).filter(Boolean),
      get: () => Object.fromEntries(parts.map(({ gap, control }) => [gap.name, control.get()])),
      set(answer) { for (const { gap, control } of parts) control.set(answer?.[gap.name]); },
      mark(result) {
        for (const { gap, control, notes } of parts) {
          const own = result?.gaps?.[gap.name] ?? null;
          control.mark(own);
          notes(own);
        }
      },
      key: () => [make('ul', '', ...parts.map(({ label, control }) => make('li', '', `${label}: `, ...control.key())))],
    };
  }

  /** The fields of a calculated question, each one with its text. */
  function fieldsControl({ gaps }, change) {
    const parts = gaps.map((gap, at) => {
      const name = textOf(gap.content) || (gaps.length > 1 ? say('result', at + 1) : texts.answer);
      const control = textControl(gap, name, change);
      return { gap, name, control, row: make('li', '', ...(gap.content.length ? [make('div', 'question-body', ...elementsOf(gap.content))] : []), make('span', 'question-field', ...control.elements)) };
    });
    const each = action => (...given) => { for (const { control } of parts) control[action](...given); };
    return {
      elements: [make('ul', 'question-fields', ...parts.map(({ row }) => row))], arrange() {}, lock: each('lock'), reveal() {}, fields: parts.map(({ control }) => control.enter),
      get: () => Object.fromEntries(parts.map(({ gap, control }) => [gap.name, control.get()])),
      set(answer) { for (const { gap, control } of parts) control.set(answer?.[gap.name]); },
      mark(result) { for (const { gap, control } of parts) control.mark(result?.gaps?.[gap.name] ?? null); },
      key: () => (parts.length === 1 ? parts[0].control.key() : [make('ul', '', ...parts.map(({ name, control }) => make('li', '', `${name}: `, ...control.key())))]),
    };
  }

  /** The options of a calculated question, which are others for each set of values. There is none until `arrange` finds them. */
  function computedControl(data, group, change) {
    const place = make('div', 'question-computed');
    if (still) place.append(make('p', 'question-comment', texts.later));
    let inner = null;
    const pass = action => (...given) => inner?.[action](...given);
    return {
      elements: [place], lock: pass('lock'), mark: pass('mark'), reveal: pass('reveal'), set: pass('set'), get: () => inner?.get() ?? null, key: () => inner?.key() ?? [],
      arrange(seed) {
        if (still) return;
        inner = data.options.length ? choiceControl({ ...data, options: data.options.map(({ content: [text], ...option }) => ({ ...option, content: [`${written(text)}${data.unit ? ` ${data.unit}` : ''}`] })) }, group, change) : null;
        place.replaceChildren(...inner?.elements ?? []);
        inner?.arrange(seed);
      },
    };
  }

  /** The function that the student writes: a transparent field over the same text with its colors, that gives the size to both. */
  function codeControl({ starter }, change) {
    const field = make('textarea');
    field.setAttribute('aria-label', texts.code);
    field.spellcheck = false;
    field.setAttribute('autocapitalize', 'off');
    field.setAttribute('autocomplete', 'off');
    field.wrap = 'off';
    const painted = make('pre', '', make('code'));
    painted.dataset.language = 'matlab';
    painted.setAttribute('aria-hidden', 'true');
    const lines = make('span', 'question-lines');
    lines.setAttribute('aria-hidden', 'true');
    const hint = make('p', 'question-keys', texts.keys);
    hint.id = `${name}${Math.random().toString(36).slice(2)}.keys`;
    field.setAttribute('aria-describedby', hint.id);
    const show = () => {
      painted.firstChild.textContent = field.value;
      code?.paint(painted);
      // A last empty line has a height only with something in it.
      painted.firstChild.append('\n');
      lines.textContent = field.value.split('\n').map((_, index) => index + 1).join('\n');
    };
    let leaving = false;
    field.addEventListener('keydown', event => {
      if (event.key === 'Escape') { leaving = true; return; }
      if (event.key === 'Tab' && leaving) event.stopImmediatePropagation();
      if (!['Shift', 'Tab'].includes(event.key)) leaving = false;
    });
    field.addEventListener('blur', () => { leaving = false; });
    code?.keys.bindCodeKeys(field, () => 'matlab');
    field.addEventListener('input', () => { show(); change(); });
    return {
      elements: [make('div', 'question-code', lines, make('div', 'question-code-field', painted, field)), hint],
      arrange() {}, get: () => field.value, set(answer) { field.value = typeof answer === 'string' ? answer : starter; show(); },
      lock(value) { field.readOnly = value; }, mark() {}, reveal() {}, key: () => [],
    };
  }

  /** A number in a sentence, with enough digits to tell it from `other`. */
  function brief(value, other = null) {
    const text = digits => {
      if (Number.isNaN(value)) return 'NaN';
      return Number.isFinite(value) ? written(Number(value.toPrecision(digits))) : value > 0 ? 'Inf' : '-Inf';
    };
    for (let digits = 5; digits < 17; digits += 4) if (other === null || value === other || text(digits) !== brief(other)) return text(digits);
    return text(17);
  }
  const complexText = ([re, im], [otherRe, otherIm]) => (im !== 0 || otherIm !== 0 ? `${brief(re, otherRe)} ${im < 0 || Object.is(im, -0) ? '−' : '+'} ${brief(Math.abs(im), Math.abs(otherIm))}i` : brief(re, otherRe));
  const fill = (key, values) => Object.entries(values).reduce((text, [name, value]) => text.replace(`{${name}}`, () => value), texts[key]);
  /** What the check of a function found, in sentences: [what is wrong, the case where it happened]. */
  function verdictTexts(data, found) {
    const at = found.line ? say('line', found.line) : '';
    if (found.state === 'correct') return [`${texts.correct} ${say('passed', found.cases)}`];
    if (found.problem === 'syntax') return [found.message ? `${at}${found.message}` : texts.slow];
    if (found.problem) return [say(found.problem, (found.problem === 'inputs' ? data.parameters : data.outputs).map(({ name: own }) => own).join(', '))];
    const place = `${texts.case}${data.parameters.map(({ name: own }, index) => `${own} = ${written(found.inputs[index])}`).join('; ')}.`;
    // The student corrects the own code with these two, also when the teacher does not show the case.
    if (found.reason === 'run' || found.reason === 'time') {
      const text = found.reason === 'time' ? texts.slow : `${texts.stopped}${at}${found.message}`;
      return data.report === 'case' ? [texts.incorrect, text, place] : [texts.incorrect, text];
    }
    if (data.report !== 'case') return [texts.incorrect];
    const { name: own } = data.outputs[found.output];
    const { given, wanted, element } = found;
    if (found.reason === 'type') return [texts.incorrect, fill('type', { name: own }), place];
    if (found.reason === 'size') {
      const size = ({ rows, cols }) => `${rows} × ${cols}`;
      const turned = given.rows === wanted.cols && given.cols === wanted.rows;
      return [texts.incorrect, `${fill('size', { name: own, given: size(given), wanted: size(wanted) })}${turned ? ` ${texts.turned}` : ''}`, place];
    }
    const value = ({ re, im }) => [re[element], im?.[element] ?? 0];
    const spot = wanted.re.length > 1 ? `${own}(${element % wanted.rows + 1}, ${Math.floor(element / wanted.rows) + 1})` : own;
    return [texts.incorrect, fill('gave', { name: spot, given: complexText(value(given), value(wanted)), wanted: complexText(value(wanted), value(given)) }), place];
  }

  // One script at a time: each one starts a Worker with the whole engine.
  let line = Promise.resolve();
  function inLine(task) {
    const next = line.then(task);
    line = next.catch(() => {});
    return next;
  }
  /** Runs the script of a question for the values of a seed, and puts the key in `data`. Returns the seed, that is another one when two options were equal. */
  async function reference(data, seed, signal) {
    if (!scripts) throw Object.assign(new Error('unavailable'), { kind: 'unavailable' });
    data.compiled ??= await scripts.compile(data.script, { lang, signal });
    const outputs = data.gaps?.length ?? 2;
    if (data.compiled.inputs !== data.parameters.length || data.compiled.outputs < outputs) throw new Error('The function does not have the inputs and outputs of the question.');
    for (let step = 0; step < 20; step += 1) {
      const place = (seed + step) % 4294967296;
      const [values] = await scripts.run({ ...data.compiled, outputs }, [rules.variant(data, place)], { lang, signal });
      const found = rules.solve(data, values);
      if (found === 'ready') return place;
      if (found === 'invalid') break;
    }
    throw new Error('The script gave no key.');
  }

  const mounted = [];
  const bar = make('button', '', '↺');
  bar.type = 'button';
  bar.dataset.restart = '';
  /** Asks again before it erases: the second click does it. A dialog of the browser may not be allowed where the lesson is. */
  function sure(button, needed, action) {
    const text = button.textContent;
    let timer = null;
    const back = () => { window.clearTimeout(timer); timer = null; button.textContent = text; delete button.dataset.sure; };
    button.addEventListener('blur', () => { if (timer) back(); });
    button.addEventListener('click', () => {
      if (timer || !needed()) { if (timer) back(); action(); return; }
      button.textContent = texts.sure;
      button.dataset.sure = '';
      timer = window.setTimeout(back, 5000);
    });
  }
  const refresh = () => { bar.hidden = !mounted.some(question => question.started); };

  function prepare(element) {
    const node = nodeOf(element);
    return { element, data: rules.read(node), version: digest(JSON.stringify(versionOf(node))) };
  }

  function mount({ element, data, version }) {
    const { type } = data;
    const id = element.id || `question-${mounted.length + 1}`;
    const group = `${name}${id}`;
    const statement = element.querySelector('[data-part="statement"]');
    const hints = [...element.querySelectorAll(':scope > [data-part="hint"]')];
    const feedback = [...element.querySelectorAll(':scope > [data-part="feedback"]')];
    const solution = element.querySelector(':scope > [data-part="solution"]');
    const fresh = () => ({ seed: Math.floor(Math.random() * 4294967296), tries: 0, answer: null, seen: null, checked: false, done: false });
    // The points of the student are of these criteria: with other ones, they are not there.
    const criteria = data.rubric && digest(JSON.stringify(data.rubric));
    const rubric = data.rubric && createRubric(data.rubric, () => { state.marks = { of: criteria, list: rubric.get() }; save(); render(); });
    let state = fresh();
    let problem = null;
    // The key of a question with a script: `ready` for the values of now, `busy` while it is calculated, and `stop` for the ones that are gone.
    const scripted = !!data.script;
    const spots = scripted ? [...element.querySelectorAll('span[data-parameter]')] : [];
    const algorithmic = type === 'algorithm';
    const varied = scripted && !algorithmic && data.parameters.some(({ count }) => count > 1);
    let ready = !scripted;
    let busy = false;
    let stop = null;
    // The student asked to check while there was no key. A change in the answer takes it back: only what was there at the click can take an attempt.
    let asked = false;
    // What the check of the function of the student found, for the text of now. `turn` changes when what is running is not wanted anymore.
    let verdict = null;
    let turn = 0;
    const waiting = algorithmic ? texts.testing : texts.busy;
    const judge = () => (!algorithmic ? rules.check(data, state.answer) : !String(state.answer ?? '').trim() ? { state: 'empty', problem: 'none' } : verdict ?? { state: 'waiting' });
    function drop() {
      turn += 1;
      stop?.abort();
      busy = ready = false;
      verdict = null;
    }

    const change = () => {
      if (algorithmic) drop();
      state.answer = control.get();
      state.checked = false;
      problem = null;
      asked = false;
      save();
      render();
    };
    const control = type === 'choice' ? choiceControl(data, group, change) : type === 'truefalse' ? truthControl(data, group, change)
      : type === 'matching' ? matchControl(data, change) : type === 'essay' ? essayControl(data, change)
        : type === 'cloze' ? gapsControl(data, element, group, change) : type === 'calculated' ? fieldsControl(data, change)
          : type === 'calculated-choice' ? computedControl(data, group, change) : algorithmic ? codeControl(data, change) : textControl(data, texts.answer, change);
    const button = (text, className) => {
      const made = make('button', className, text);
      made.type = 'button';
      return made;
    };
    const check = button(type === 'essay' ? texts.compare : texts.check, 'question-check');
    const solve = button(texts.solve);
    const again = button(varied ? texts.another : texts.restart);
    const message = make('div', 'question-message');
    message.setAttribute('role', 'status');
    message.tabIndex = -1;
    const details = make('div', 'question-details');
    details.hidden = true;
    const lost = make('p', 'question-lost', texts.lost);
    lost.hidden = true;
    const key = make('div', 'question-right');
    const answer = make('div', 'question-solution', make('strong', 'question-title', texts.solution), key, ...(solution ? [solution] : []));
    if (solution) solution.hidden = false;
    hints.forEach((hint, index) => { hint.prepend(make('strong', 'question-title', hints.length > 1 ? `${texts.hint} ${index + 1}` : texts.hint)); });
    let own = control.elements;
    let notes = () => {};
    if (type === 'numeric' || type === 'short') {
      const comments = make('div', 'question-comments');
      notes = createNotes(data.answers, comments);
      own = [make('div', 'question-field', ...control.elements), comments];
    }
    // What is left of the file are lists that the controls have emptied.
    for (const part of element.querySelectorAll(':scope > :is([data-part="options"], [data-part="answers"], [data-part="pairs"], [data-part="gap"], [data-part="parameters"], [data-part="script"], [data-part="starter"], [data-part="rubric"])')) part.remove();
    element.append(...own, make('div', 'question-tools', check, solve, again, message), details, lost, ...feedback, ...hints, answer);
    // No id of a lesson has a point.
    statement.id ||= `${id}.statement`;
    element.setAttribute('role', 'group');
    element.setAttribute('aria-labelledby', statement.id);

    function tell(text) { if (message.textContent !== text) message.textContent = text; }
    function arrange() {
      control.arrange(state.seed);
      control.set(state.answer);
      rubric?.set(state.marks?.list);
      showValues();
    }
    /** Every writing of this question goes through here: the notice is there while the last one was refused, also when it was only to start again. */
    function warn(kept) { lost.hidden = kept; }
    /** The values are the same when the lesson opens again, also without an answer. */
    function keepSeed() { if (varied && !still) warn(put(id, version, state)); }
    /** `record`: the grade, when it changes too. */
    function save(record) {
      warn(put(id, version, state, record));
      refresh();
    }
    /** The values go to the texts. The options depend on them, and so they wait for the key, that can take another seed. */
    function showValues() {
      if (!scripted || still) return;
      const values = ready || type === 'calculated' ? rules.variant(data, state.seed) : [];
      for (const spot of spots) {
        const place = data.parameters.findIndex(({ name: own }) => own === spot.dataset.parameter);
        spot.textContent = values.length ? written(values[place]) : '…';
      }
    }
    /** Finds the key for the values of now, and then checks the answer, if this was asked and the answer is still the same. */
    function calculate() {
      if (busy) return;
      const own = turn += 1;
      const control = stop = new AbortController();
      busy = true;
      problem = null;
      render();
      const slow = window.setTimeout(() => { if (own === turn && (asked || state.checked || state.done || type === 'calculated-choice')) tell(waiting); }, 300);
      const run = () => {
        if (!algorithmic) return reference(data, state.seed, control.signal);
        if (!scripts || !algorithm) throw Object.assign(new Error('unavailable'), { kind: 'unavailable' });
        return algorithm.check(data, state.answer, scripts, { seed: state.seed, lang, signal: control.signal });
      };
      inLine(() => (own === turn ? run() : null)).then(seed => {
        if (own !== turn) return;
        ready = true;
        if (algorithmic) {
          verdict = seed;
          // Of an answer that was already checked, in another version of the engine.
          if (verdict.state === 'unreadable') state.checked = false;
        }
        if (type === 'calculated-choice') { state.seed = seed; keepSeed(); arrange(); }
      }, error => {
        if (own === turn) problem = error.kind === 'unavailable' ? 'unavailable' : 'reference';
      }).then(() => {
        window.clearTimeout(slow);
        if (own !== turn) return;
        busy = false;
        const wanted = asked;
        asked = false;
        if (problem) message.textContent = '';
        render();
        if (wanted && !problem) verify();
      });
    }
    /** Shows the question as `state` says. It does not touch what is being written. */
    function render() {
      const result = state.checked && ready ? judge() : null;
      const right = result?.state === 'correct';
      const wrong = state.tries - (right ? 1 : 0);
      const shown = type === 'essay' ? state.done : data.reveal !== 'never' && (state.done || (data.reveal === 'check' && !!result));
      control.lock(state.done);
      control.mark(result);
      notes(result);
      control.reveal(shown);
      // What it is evaluated by comes before the answer, and the evaluation after the sample one.
      const place = shown ? answer : statement;
      if (rubric && place.nextSibling !== rubric.element) place.after(rubric.element);
      rubric?.show(shown);
      const found = algorithmic && (result || problem === 'code') ? verdictTexts(data, verdict) : [];
      const words = found.length ? [found[0]] : problem ? [texts[problem]] : type === 'essay' && state.done ? [texts.open] : result ? [texts[result.state]] : state.done ? [varied ? texts.used : texts.shown] : [];
      if (!problem && !right && Number.isFinite(data.attempts) && state.tries) {
        if (state.tries >= data.attempts) words.push(texts.over);
        else if (!state.done) words.push(say('left', data.attempts - state.tries));
      }
      tell(words.join(' '));
      details.hidden = found.length < 2;
      details.replaceChildren(...found.slice(1).map(text => make('p', '', text)));
      message.dataset.state = problem ? 'problem' : result?.state ?? '';
      for (const part of feedback) part.hidden = !result || part.dataset.when !== result.state;
      hints.forEach((hint, index) => { hint.hidden = index >= wrong; });
      answer.hidden = !shown;
      key.replaceChildren();
      if (shown && ready && !right && type !== 'essay' && !algorithmic) key.append(make('span', '', `${texts.key} `), ...control.key());
      // Right, and nothing else to say about it.
      if (shown && !solution && !key.childNodes.length) answer.hidden = true;
      const focused = document.activeElement;
      check.hidden = state.done || (type === 'calculated-choice' && !ready);
      check.disabled = asked;
      if (scripted) element.setAttribute('aria-busy', String(busy));
      solve.hidden = state.done || type === 'essay' || (algorithmic && !solution) || data.reveal !== 'done' || (type === 'calculated-choice' && !ready);
      again.hidden = !(state.tries || state.done || varied);
      if (focused && [check, solve, again].includes(focused) && focused.hidden) message.focus({ preventScroll: true });
    }
    function verify() {
      if (state.done || asked) return;
      // A second click, or a double one: the same answer is not another attempt.
      if (state.checked) { message.textContent = ''; render(); return; }
      state.answer = control.get();
      const result = judge();
      problem = algorithmic && result.state === 'unreadable' ? 'code' : ['empty', 'unreadable'].includes(result.state) ? result.problem ?? Object.values(result.gaps).find(gap => gap.state === 'unreadable').problem : null;
      if (!problem && !ready) {
        asked = true;
        if (busy) { render(); tell(waiting); } else calculate();
        return;
      }
      if (!problem) {
        // Changed and written again as it was: the same answer is not another attempt either.
        const given = digest(JSON.stringify(state.answer) ?? ''), again = given === state.seen;
        state.seen = given;
        if (type !== 'essay' && !again) state.tries++;
        state.checked = type !== 'essay';
        state.done = type === 'essay' || result.state === 'correct' || state.tries >= data.attempts;
        const counts = score && type !== 'essay' && !again;
        save(counts ? score.check(gradeOf(id, version), result, { penalty: data.penalty, attempts: data.attempts, closes: data.reveal === 'check' }) : undefined);
        if (counts) graded(gradesNow());
      }
      // The same words again are read again.
      message.textContent = '';
      render();
    }
    function restart(focus = false) {
      const values = varied && String(rules.variant(data, state.seed));
      state = fresh();
      for (let count = 0; varied && count < 20 && String(rules.variant(data, state.seed)) === values; count += 1) state = fresh();
      problem = null;
      asked = false;
      if (scripted) {
        drop();
        if (data.options) data.options = [];
      }
      arrange();
      warn(varied || gradeOf(id, version)?.tried ? put(id, version, state) : store(all => { delete all[id]; }));
      render();
      refresh();
      if (focus) ([...element.querySelectorAll('input, select, textarea')].find(field => !field.closest('.question-rubric')) ?? message).focus({ preventScroll: true });
      if (type === 'calculated-choice') calculate();
    }

    check.addEventListener('click', verify);
    solve.addEventListener('click', () => { problem = null; asked = false; state.done = true; save(score && type !== 'essay' ? score.close(gradeOf(id, version)) : undefined); if (score) graded(gradesNow()); render(); if (!ready && !algorithmic) calculate(); });
    // What the student wrote at length.
    const typed = () => (type === 'essay' ? !!state.answer?.trim() || !!state.marks : algorithmic && state.answer !== null && state.answer !== data.starter);
    sure(again, typed, () => restart(true));
    for (const field of control.fields ?? [control.enter].filter(Boolean)) field.addEventListener('keydown', event => {
      if (event.key !== 'Enter' || event.isComposing) return;
      event.preventDefault();
      verify();
    });

    const saved = stored(id);
    if (saved && saved.hash === version && Number.isInteger(saved.seed) && Number.isInteger(saved.tries) && saved.tries >= 0) {
      state = { seed: saved.seed, tries: saved.tries, answer: saved.answer ?? null, seen: saved.seen ?? (saved.checked === true ? digest(JSON.stringify(saved.answer ?? null)) : null), checked: saved.checked === true, done: saved.done === true,
        ...(rubric && saved.marks?.of === criteria && Array.isArray(saved.marks.list) ? { marks: saved.marks } : {}) };
    }
    else keepSeed();
    arrange();
    // An answer that this version of the page cannot read is not a checked one.
    if (state.checked && type !== 'calculated-choice' && !algorithmic && ['empty', 'unreadable'].includes(rules.check(data, state.answer).state)) state.checked = false;
    if (still) element.inert = true;
    element.dataset.ready = '';
    render();
    // The options, and the marks and the key of what was already answered.
    if (scripted && !still && (type === 'calculated-choice' || state.checked || (state.done && !algorithmic))) calculate();
    /** The question as nobody answered it, for paper: a copy, with the values that the student has. */
    function paper() {
      const kept = [state, problem];
      state = { ...state, tries: 0, answer: null, checked: false, done: false };
      problem = null;
      control.set(null);
      render();
      const copy = element.cloneNode(true);
      [state, problem] = kept;
      control.set(state.answer);
      render();
      for (const item of [copy, ...copy.querySelectorAll('[id], [name]')]) for (const attribute of ['id', 'name', 'aria-labelledby', 'aria-busy']) if (!item.closest('svg')) item.removeAttribute(attribute);
      return copy;
    }
    const question = { id, type, weight: data.weight, version, element, paper, restart, get started() { return state.tries > 0 || state.done || (algorithmic ? typed() : state.answer !== null && type !== 'calculated-choice' && rules.check(data, state.answer).state !== 'empty'); } };
    mounted.push(question);
    refresh();
    return question;
  }

  bar.title = texts.all;
  bar.setAttribute('aria-label', texts.all);
  sure(bar, () => true, () => { for (const question of mounted) question.restart(); });
  refresh();
  return {
    prepare, mount, result: gradesNow,
    /** Starts all the questions again. It is hidden while none was answered. */
    button: bar,
    /** [question, copy without answers] of each one. */
    papers: () => mounted.map(({ element, paper }) => [element, paper()]),
    /** When the options that depend on a script are there. */
    settled: () => line,
  };
}

/** Look of the questions, on the slides, in the reading and in the editor. */
export const LECTURE_QUESTION_STYLE = `.object-content [data-role="question"] { display: grid; grid-template-columns: minmax(0, 1fr); gap: .55em; align-content: start; }
.object-content [data-role="question"][data-question-number]::before { content: attr(data-question-number); justify-self: start; font-size: .8em; font-weight: 700; color: var(--lecture-accent, var(--lecture-text)); }
.object-content [data-role="question"] :is([data-part], .question-body, .question-solution, .question-comment, .question-items > li) > * + * { margin-top: .4em; }
.object-content [data-role="question"] :is(button, input, select, textarea) { font: inherit; color: var(--lecture-text); }
.object-content [data-role="question"] :is(input[type="text"], select, textarea) { box-sizing: border-box; min-width: 0; max-width: 100%; padding: .15em .4em; background: var(--lecture-background); border: 1px solid var(--lecture-muted); border-radius: 5px; }
.object-content [data-role="question"] select option { background: var(--lecture-background); color: var(--lecture-text); }
.object-content [data-role="question"] textarea { box-sizing: border-box; width: 100%; resize: vertical; }
.object-content [data-role="question"] :disabled { opacity: 1; -webkit-text-fill-color: currentColor; }
.object-content [data-role="question"] button { padding: .25em .8em; background: var(--lecture-background); border: 1px solid var(--lecture-accent); border-radius: 6px; color: var(--lecture-accent); cursor: pointer; }
.object-content [data-role="question"] button.question-check { background: var(--lecture-accent); color: var(--lecture-background); font-weight: 600; }
.object-content [data-role="question"] .question-options { display: grid; gap: .3em; padding: 0; list-style: none; counter-reset: option; }
.object-content .question-options > li { counter-increment: option; border: 1px solid var(--lecture-line); border-radius: 6px; }
.object-content .question-options > li[data-key] { border-color: #2e8b45; box-shadow: inset 4px 0 #2e8b45; }
.object-content .question-option { display: flex; align-items: baseline; gap: .5em; cursor: pointer; }
.object-content .question-options .question-option { padding: .25em .6em; }
.object-content .question-options .question-option::before { content: counter(option, upper-alpha); order: 1; font-weight: 600; color: var(--lecture-muted); }
.object-content .question-truth .question-option::before { content: none !important; }
.object-content .question-options .question-option > .question-body { order: 2; }
.object-content .question-options .question-option > .question-mark { order: 3; margin-inline-start: auto; }
.object-content .question-option > input { flex: none; width: 1em; height: 1em; margin: 0; accent-color: var(--lecture-accent); align-self: center; }
.object-content .question-body { min-width: 0; }
.object-content .question-options img { max-height: 200px; }
.object-content .question-code { display: grid; grid-template-columns: auto minmax(0, 1fr); max-height: 15em; overflow: auto; background: var(--lecture-background); border: 1px solid var(--lecture-muted); border-radius: 5px; font: .85em/1.45 var(--lecture-code, ui-monospace, Consolas, monospace); }
.object-content .question-lines { position: sticky; left: 0; z-index: 1; padding: .4em .5em; text-align: end; white-space: pre; color: var(--lecture-muted); background: var(--lecture-surface); user-select: none; }
.object-content .question-code-field { position: relative; min-width: max-content; }
.object-content [data-role="question"] .question-code :is(pre, textarea) { box-sizing: border-box; margin: 0; padding: .4em .6em; border: 0; border-radius: 0; font: inherit; tab-size: 4; white-space: pre; overflow: hidden; }
.object-content [data-role="question"] .question-code pre { min-width: 100%; max-width: none; background: none; color: var(--lecture-text); }
.object-content .question-code pre code { font: inherit; background: none; padding: 0; }
.object-content [data-role="question"] .question-code textarea { position: absolute; inset: 0; width: 100%; height: 100%; max-width: none; resize: none; background: transparent; color: transparent; caret-color: var(--lecture-text); -webkit-text-fill-color: transparent; }
.object-content .question-code textarea::selection { color: transparent; background: color-mix(in srgb, #2380d5 35%, transparent); }
.object-content .question-keys { color: var(--lecture-muted); font-size: .75em; }
.object-content .question-details > p { overflow-wrap: anywhere; }
.object-content .question-comment { color: var(--lecture-muted); }
.object-content .question-options .question-comment { padding: 0 .6em .3em 2.2em; }
.object-content .question-comment > strong + p { display: inline; }
.object-content .question-comments:not(:has(> :not([hidden]))) { display: none; }
.object-content .question-mark { font-weight: 700; }
.object-content .question-mark[data-state="correct"] { color: #2e8b45; }
.object-content .question-mark[data-state="partial"] { flex: none; align-self: center; width: .8em; height: .8em; border: .12em solid #d9680b; border-radius: 50%; background: linear-gradient(90deg, #d9680b 50%, transparent 50%); }
.object-content .question-mark[data-state="incorrect"] { color: #d32f2f; }
.object-content .question-field { display: inline-flex; flex-wrap: wrap; align-items: baseline; gap: .15em .4em; max-width: 100%; }
.object-content [data-gap] { display: inline-block; max-width: 100%; }
:is(main, .object-content) [data-gap]:empty { display: inline-block; width: 4em; border-bottom: 1px solid currentColor; }
.object-content [data-gap] input[type="text"] { width: 7em; }
:is(main, .object-content) [data-parameter] { font-weight: 600; }
:is(main, .object-content) [data-parameter]:empty::before { content: attr(data-parameter); }
.object-content [data-role="question"] .question-fields { display: grid; gap: .4em; padding: 0; list-style: none; }
.object-content .question-fields > li { display: flex; flex-wrap: wrap; align-items: baseline; gap: .2em .8em; }
.object-content .question-computed:empty { display: none; }
.object-content .question-inline { display: inline-flex; flex-wrap: wrap; gap: .2em .8em; }
.object-content .question-inline .question-option { display: inline-flex; }
.object-content .question-read:empty { display: none; }
.object-content .question-read { color: var(--lecture-muted); font-size: .8em; }
.object-content [data-role="question"] .question-pairs { display: grid; grid-template-columns: minmax(0, 3fr) minmax(0, 2fr); gap: .5em 1.5em; align-items: start; }
.object-content .question-prompts > li + li, .object-content .question-items > li + li { margin-top: .3em; }
.object-content .question-prompt { display: flex; flex-wrap: wrap; align-items: baseline; justify-content: space-between; gap: .2em .8em; }
.object-content [data-role="question"] .question-items { list-style-type: upper-alpha; }
.object-content .question-pairs select { max-width: 9em; }
.object-content .question-pairs img { max-height: 160px; }
.object-content .question-tools { display: flex; flex-wrap: wrap; align-items: center; gap: .4em .7em; }
.object-content .question-message { outline-offset: 3px; font-weight: 600; }
.object-content .question-message:not(:empty) { border-inline-start: 4px solid var(--lecture-muted); padding-inline-start: .5em; }
.object-content .question-message[data-state="correct"] { border-color: #2e8b45; }
.object-content .question-message[data-state="partial"] { border-color: #d9680b; }
.object-content .question-message[data-state="incorrect"] { border-color: #d32f2f; }
.object-content .question-lost { color: var(--lecture-muted); font-size: .8em; }
.object-content .question-title { display: block; color: var(--lecture-heading); }
.object-content [data-role="question"] > :is([data-part="hint"], .question-solution) { background: var(--lecture-surface); border: 1px solid var(--lecture-line); border-radius: 6px; padding: .4em .7em; }
.object-content .question-paper { display: none; }
main [data-part="rubric"] > li::after { content: " (" attr(data-points) ")"; color: var(--lecture-muted); }
.object-content [data-role="question"] .question-rubric { background: var(--lecture-surface); border: 1px solid var(--lecture-line); border-radius: 6px; padding: .4em .7em; }
.object-content [data-role="question"] .question-criteria { display: grid; gap: .35em; margin: .3em 0 0; padding: 0; list-style: none; }
.object-content .question-criteria > li { display: grid; grid-template-columns: minmax(0, 1fr) auto; gap: .2em .8em; align-items: baseline; }
.object-content .question-worth { color: var(--lecture-muted); white-space: nowrap; }
.object-content .question-marks { grid-column: 1 / -1; display: flex; flex-wrap: wrap; align-items: baseline; gap: .25em .7em; }
.object-content [data-role="question"] .question-marks input { width: 4em; text-align: end; }
.object-content [data-role="question"] .question-marks input[aria-invalid] { border-color: #d32f2f; }
.object-content [data-role="question"] .question-marks textarea { flex: 1 1 12em; width: auto; }
.object-content .question-beyond { color: #d32f2f; }
.object-content :is(.question-beyond, .question-said):empty, .object-content :is(.question-said, .question-teacher) { display: none; }
.object-content .question-rated { margin-top: .4em; font-size: .9em; }
@media (max-width: 640px) { .object-content [data-role="question"] .question-pairs { grid-template-columns: minmax(0, 1fr); } }
@media print {
.object-content .question-tools > button, .object-content .question-lost { display: none; }
.object-content [data-role="question"] textarea { display: none; }
.object-content .question-paper { display: block; min-height: 5em; white-space: pre-wrap; border: 1px solid var(--lecture-line); padding: .3em .5em; }
.object-content :is(.question-options, .question-criteria) > li { break-inside: avoid; }
.object-content .question-said:not(:empty) { display: block; flex: 1 1 100%; white-space: pre-wrap; }
.object-content .question-teacher { display: block; grid-column: 1 / -1; }
.object-content .question-code { max-height: none; }
.object-content .question-keys { display: none; }
}`;

/**
 * Source of the functions above for the presentation engine: (document, lang, options) => questions. `engine`: the lesson has the one of the scripts.
 * `written`: the student writes code in it.
 */
export const lectureQuestionsSource = (engine = false, written = false) => {
  const scripts = engine ? `, scripts: (${createLectureScripts})(async () => document.querySelector('template[data-eevl-lecture-engine]').content.textContent, {}, ${openLectureScript})` : '';
  const code = written ? `, algorithm: (${createLectureAlgorithm})(rules), code: { paint: ${paintLectureCode}, keys: (${createCodeKeys})() }` : '';
  return `(document, lang, options) => { const rules = (${createLectureAnswers})(); return (${createLectureQuestions})(document, rules, lang, { ...options, score: (${createLectureScore})()${scripts}${code} }); }`;
};
