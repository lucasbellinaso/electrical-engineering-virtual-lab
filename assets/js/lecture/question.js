// Questions that the student answers: <div data-role="question" data-question="choice" id="…"> with its parts. No DOM here.
// See docs/EEVL-LECTURE-QUESTIONS.md. Here, the form of a question. Who checks an answer is question-answers.js.
import { LECTURE_FONT_ATTRIBUTES } from './font.js';
import { lectureAnswers } from './question-answers.js';
import { LECTURE_LOCK_ITERATIONS, LECTURE_LOCK_MOST_ITERATIONS, lectureBase64Size } from './script-lock.js';

/** What the teacher writes in a statement, an option, a hint, a comment or a solution. */
export const LECTURE_QUESTION_BLOCKS = Object.freeze(['p', 'h3', 'h4', 'h5', 'ul', 'ol', 'pre', 'img', 'figure']);
const NAME = /^[a-z][a-z0-9]*(?:-[a-z0-9]+)*$/;
const NUMBER = /^-?\d+(?:\.\d+)?(?:e[+-]?\d+)?$/i;
/** A number of the file that the computer can hold: 1e999 would be infinite, and 1e-999 zero. */
const isNumber = text => NUMBER.test(text) && Number.isFinite(Number(text)) && (Number(text) !== 0 || !/[1-9]/.test(text.split(/e/i)[0]));
/** The points of a criterion: more than zero, up to 100, with up to two decimal places. */
const POINTS = /^\d{1,3}(?:\.\d{1,2})?$/;
const GRADE = /^-?\d{1,3}(?:\.\d{1,5})?$/;
/** The name of a parameter is one of a variable of the script. */
const VARIABLE = /^[A-Za-z][A-Za-z0-9_]{0,62}$/;
const MOST = Object.freeze({ options: 20, answers: 50, pairs: 20, gaps: 30, units: 12, parameters: 12, fields: 10, criteria: 20, script: 65536 });
/** What the parts of each type are, beyond the common ones, and its own attributes. */
const TYPES = {
  choice: { part: 'options', attrs: ['data-multiple', 'data-shuffle'] },
  truefalse: { attrs: ['data-answer'], when: ['correct', 'incorrect'] },
  numeric: { part: 'answers', attrs: ['data-units'] },
  short: { part: 'answers', attrs: ['data-case'] },
  matching: { part: 'pairs', attrs: ['data-shuffle'] },
  // The student compares it with the solution: there is no mistake that a hint or a comment could follow.
  essay: { attrs: ['data-lines'], open: true },
  cloze: { part: 'gap', attrs: [] },
  calculated: { part: 'answers', attrs: [], scripted: true },
  'calculated-choice': { attrs: ['data-units', 'data-digits'], scripted: true },
  // The student writes the function: there are no values to show in the texts, and no answer that is partly right.
  algorithm: { part: 'answers', attrs: ['data-cases', 'data-report'], scripted: true, written: true, when: ['correct', 'incorrect'] },
};
export const LECTURE_QUESTION_TYPES = Object.freeze(Object.keys(TYPES));
const GAP_TYPES = { choice: ['data-shuffle'], numeric: ['data-units'], short: ['data-case'] };
/** What the student does not see at first. The file hides it, and so it stays hidden without the presentation. */
const KEYS = new Set(['answers', 'pairs', 'gap', 'parameters', 'script', 'starter', 'hint', 'feedback', 'solution']);

export const isLectureQuestion = node => node?.tag === 'div' && node.attrs?.['data-role'] === 'question';
/** A question whose key comes from a script of the teacher. */
export const isLectureScripted = node => isLectureQuestion(node) && Object.hasOwn(TYPES, node.attrs['data-question'] ?? '') && !!TYPES[node.attrs['data-question']].scripted;
/** The script of a question, as an element of the file. One with a password is a `p` without text, with its two ciphered copies. */
export const lectureScriptPart = content => content.children?.find(child => child?.attrs?.['data-part'] === 'script');
export const isLectureSealed = content => isLectureScripted(content) && lectureScriptPart(content)?.tag === 'p';
const SEALED = ['data-edit', 'data-edit-iv', 'data-run', 'data-run-iv', 'data-run-key'];
const scriptedOf = ({ slides }) => slides.flatMap(({ objects }) => objects.filter(({ content }) => isLectureScripted(content)));
/** The lock of the scripts leaves the lesson with the last of them. */
export function pruneLectureLock(lesson) {
  if (lesson.scriptLock && !scriptedOf(lesson).some(({ content }) => isLectureSealed(content))) delete lesson.scriptLock;
}
/**
 * Before copies of questions enter a lesson. `locks` has the lock that came with each of these contents. The password of the lesson has to open every
 * script in it: a hidden one brings its lock when the lesson has no script, and enters beside others only when they have the same lock. Refuses
 * with an Error that has kind 'lock', and as `code` 'lock-other', another password, or 'lock-mixed', hidden scripts beside ones that are not.
 */
export function adoptLectureLock(lesson, contents, locks) {
  const refuse = code => { throw Object.assign(new Error(code), { kind: 'lock', code }); };
  const scripts = contents.flatMap((content, index) => (isLectureScripted(content) ? [{ sealed: isLectureSealed(content), lock: locks[index] }] : []));
  if (!scripts.length) return;
  const [{ sealed, lock }] = scripts;
  if (scripts.some(script => script.sealed !== sealed) || scriptedOf(lesson).some(({ content }) => isLectureSealed(content) !== sealed)) refuse('lock-mixed');
  if (!sealed) return;
  const same = other => !!other && typeof lock?.salt === 'string' && other.salt === lock.salt && other.iterations === lock.iterations;
  if (!scripts.every(script => same(script.lock)) || (lesson.scriptLock && !same(lesson.scriptLock))) refuse('lock-other');
  lesson.scriptLock ??= { salt: lock.salt, iterations: lock.iterations };
}
/** What is wrong with the lock of a lesson, or with a script that does not follow it: { name, message }, or null. The questions are already valid. */
export function lectureLockProblem(lesson) {
  const { scriptLock: lock } = lesson;
  const scripts = scriptedOf(lesson);
  if (lock !== undefined) {
    const { salt, iterations } = lock ?? {};
    if (lectureBase64Size(salt) !== 16 || !Number.isInteger(iterations) || iterations < LECTURE_LOCK_ITERATIONS || iterations > LECTURE_LOCK_MOST_ITERATIONS || Object.keys(lock).length !== 2) {
      return { name: 'scriptLock', message: `A trava dos scripts tem data-salt com 16 bytes em Base64 e data-iterations de ${LECTURE_LOCK_ITERATIONS} a ${LECTURE_LOCK_MOST_ITERATIONS}.` };
    }
    if (!scripts.some(({ content }) => isLectureSealed(content))) return { name: 'scriptLock', message: 'A trava dos scripts não tem uso: nenhuma questão tem script oculto.' };
  }
  const other = scripts.find(({ content }) => isLectureSealed(content) !== (lock !== undefined));
  if (!other) return null;
  return { name: other.id, message: lock ? 'Os scripts desta aula estão ocultos por senha, e o desta questão está à vista. A aula tem todos à vista ou todos ocultos.'
    : 'O script desta questão está oculto, e a aula não tem a trava da senha, um p com data-role="script-lock".' };
}
/** A lesson where the student writes code. */
export const lectureAsksCode = lesson => scriptedOf(lesson).some(({ content }) => TYPES[content.attrs['data-question']].written);
/** A lesson that needs the engine of the scripts in its file. */
export const lectureNeedsEngine = ({ slides }) => slides.some(({ objects }) => objects.some(({ content }) => isLectureScripted(content)));
/**
 * An element that is of the question itself, and not of its texts: it has no text of its own. `inside`: its parent is one of them, with `parent`
 * as its tag. A list with data-part is one of them, and so is each of its items.
 */
export const isLectureQuestionPart = ({ tag, attrs }, inside, parent) => inside
  ? Object.hasOwn(attrs, 'data-part') || (parent !== 'div' && ['li', 'dt', 'dd'].includes(tag))
  : isLectureQuestion({ tag, attrs });
export const isLectureQuestionKey = attrs => KEYS.has(attrs['data-part']);

/** Gives a lesson with questions the identifier under which the answers of the student are kept. It never changes. */
export function identifyLecture(lesson) {
  if (lesson.lessonId || !lesson.slides.some(({ objects }) => objects.some(({ content }) => isLectureQuestion(content)))) return;
  lesson.lessonId = Array.from(crypto.getRandomValues(new Uint8Array(16)), byte => byte.toString(16).padStart(2, '0')).join('');
}

/** The units of a numeric answer, as [{ name, factor }], or null. `factor`: how many of them are one of the first. */
export function readLectureUnits(text) {
  const units = String(text).split(' ').map((part, index) => {
    const [, name, , factor] = /^([^\s=]+)(=(.+))?$/.exec(part) ?? [];
    const value = factor === undefined ? (index ? NaN : 1) : isNumber(factor) ? Number(factor) : NaN;
    return { name, factor: value };
  });
  const valid = units.length <= MOST.units && units.every(({ name, factor }) => name && Number.isFinite(factor) && factor > 0)
    && units[0].factor === 1 && new Set(units.map(({ name }) => name)).size === units.length;
  return valid ? units : null;
}

const integer = (text, low, high) => /^\d{1,4}$/.test(text) && Number(text) >= low && Number(text) <= high;

/**
 * Checks a question. `tools`: { fail(path, message), shape(node, path), text(value, path), blocks(nodes, path, { gaps, parameters, numbered }) }, all of them
 * from the validation of the lesson. `blocks` checks the texts of the teacher; it adds to `gaps` and to `parameters` the names that they have, and
 * refuses one when there is no such list and a numbered equation when `numbered` is false.
 */
export function checkLectureQuestion(question, path, tools) {
  const { fail } = tools;
  const need = (condition, at, message) => { if (!condition) fail(at, message); };

  /** Checks the element, and returns its attributes. */
  const element = (node, tags, at, names, message) => {
    tools.shape(node, at);
    need(tags.includes(node.tag), at, message);
    need(node.attrs && typeof node.attrs === 'object' && !Array.isArray(node.attrs) && Array.isArray(node.children), at, message);
    for (const [name, value] of Object.entries(node.attrs)) {
      need(names.includes(name), `${at}.${name}`, `Atributo não aceito nesta parte da questão: ${name}.`);
      tools.text(value, `${at}.${name}`);
    }
    return node.attrs;
  };
  const flag = (attrs, name, at) => need(!Object.hasOwn(attrs, name) || attrs[name] === 'true', `${at}.${name}`, `${name} aceita apenas "true".`);
  /** Where the texts show a parameter, in a question with a script. */
  let shown = null;
  const texts = (nodes, at, options = {}) => {
    need(nodes.length > 0 && nodes.every(node => typeof node === 'object'), at, `Escreva em blocos (${LECTURE_QUESTION_BLOCKS.join(', ')}), e não em texto solto.`);
    tools.blocks(nodes, at, { parameters: shown, ...options });
  };
  const isPart = (node, name) => typeof node === 'object' && node?.attrs?.['data-part'] === name;

  /** The comment comes at the end of an option or answer. Returns what is before it. */
  const withoutFeedback = ({ children }, at) => {
    const early = children.slice(0, -1).findIndex(child => isPart(child, 'feedback'));
    need(early === -1, `${at}.children[${early}]`, 'Uma alternativa ou resposta tem um único comentário, no fim dela.');
    if (!isPart(children.at(-1), 'feedback')) return children;
    const place = `${at}.children[${children.length - 1}]`;
    element(children.at(-1), ['div'], place, ['data-part'], 'O comentário de uma resposta é um div com data-part="feedback", no fim dela.');
    texts(children.at(-1).children, place);
    return children.slice(0, -1);
  };
  const grade = (attrs, at, low, missing) => {
    if (!Object.hasOwn(attrs, 'data-grade')) return missing;
    const value = GRADE.test(attrs['data-grade']) ? Number(attrs['data-grade']) : NaN;
    need(value >= low && value <= 100, `${at}.data-grade`, `Use uma porcentagem de ${low} a 100, com até cinco casas decimais.`);
    return value;
  };

  const options = (list, at, multiple) => {
    element(list, ['ol'], at, ['data-part'], 'As alternativas são um ol com data-part="options".');
    need(list.children.length >= 2 && list.children.length <= MOST.options, at, `Uma questão tem de 2 a ${MOST.options} alternativas.`);
    const grades = list.children.map((item, index) => {
      const place = `${at}.children[${index}]`;
      const value = grade(element(item, ['li'], place, ['data-grade'], 'Cada alternativa é um li.'), place, -100, 0);
      texts(withoutFeedback(item, place), place);
      return value;
    });
    const total = grades.reduce((sum, value) => sum + Math.max(0, value), 0);
    if (multiple) need(Math.abs(total - 100) <= .01, at, 'Com várias respostas, as porcentagens positivas somam 100.');
    else need(grades.includes(100), at, 'Marque a alternativa certa com data-grade="100".');
  };

  const answers = (list, at, type) => {
    element(list, ['ul'], at, ['data-part'], 'As respostas são um ul com data-part="answers".');
    need(list.children.length >= 1 && list.children.length <= MOST.answers, at, `Uma questão tem de 1 a ${MOST.answers} respostas.`);
    const grades = list.children.map((item, index) => {
      const place = `${at}.children[${index}]`;
      const attrs = element(item, ['li'], place, ['data-value', 'data-grade', ...(type === 'numeric' ? ['data-tolerance', 'data-relative-tolerance'] : [])], 'Cada resposta é um li.');
      need(Object.hasOwn(attrs, 'data-value'), place, 'Escreva a resposta em data-value.');
      if (type === 'numeric') {
        need(isNumber(attrs['data-value']), `${place}.data-value`, 'Use um número com ponto decimal, como 1591.55 ou 1.6e3.');
        tolerances(attrs, place);
      } else need(attrs['data-value'].trim() && attrs['data-value'].length <= 200, `${place}.data-value`, 'Use um texto de até 200 caracteres.');
      need(!withoutFeedback(item, place).length, place, 'Uma resposta contém só o seu comentário.');
      return grade(attrs, place, 0, 100);
    });
    need(grades.includes(100), at, 'Ao menos uma resposta vale 100.');
  };

  const tolerances = (attrs, at) => {
    for (const name of ['data-tolerance', 'data-relative-tolerance']) if (Object.hasOwn(attrs, name)) {
      need(isNumber(attrs[name]) && Number(attrs[name]) >= 0, `${at}.${name}`, 'Use uma tolerância com ponto decimal, zero ou maior.');
    }
  };
  /** Unique, and a variable of the script. */
  const variable = (attrs, at, used) => {
    const { 'data-name': name = '' } = attrs;
    need(VARIABLE.test(name), `${at}.data-name`, 'Use o nome de uma variável, como R ou fc_1.');
    need(!used.has(name), `${at}.data-name`, `Nome repetido: ${name}.`);
    used.add(name);
  };

  const parameters = (list, at) => {
    element(list, ['ul'], at, ['data-part'], 'Os parâmetros são um ul com data-part="parameters".');
    need(list.children.length >= 1 && list.children.length <= MOST.parameters, at, `Uma questão com script tem de 1 a ${MOST.parameters} parâmetros.`);
    const names = new Set();
    list.children.forEach((item, index) => {
      const place = `${at}.children[${index}]`;
      const attrs = element(item, ['li'], place, ['data-name', 'data-min', 'data-max', 'data-step'], 'Cada parâmetro é um li.');
      need(!item.children.length, place, 'Um parâmetro não tem conteúdo.');
      variable(attrs, place, names);
      for (const name of ['data-min', 'data-max', 'data-step']) need(isNumber(attrs[name] ?? ''), `${place}.${name}`, 'Use um número com ponto decimal, como 0.5 ou 1e-7.');
      need(Number(attrs['data-step']) > 0, `${place}.data-step`, 'O passo é maior que zero.');
      const { ordered, fine } = lectureAnswers.range(attrs['data-min'], attrs['data-max'], attrs['data-step']);
      need(ordered, `${place}.data-max`, 'O máximo é igual ao mínimo ou maior.');
      need(fine, `${place}.data-step`, 'O passo é pequeno demais para esta faixa.');
    });
    return names;
  };

  /** The two copies are of the same text, and so they have the same size: the one of the text and 16 bytes that say that no one changed it. */
  const sealed = (block, at) => {
    const attrs = element(block, ['p'], at, ['data-part', ...SEALED], 'O script oculto é um p com data-part="script".');
    need(!block.children.length, at, 'O script oculto não tem conteúdo à vista.');
    const size = name => lectureBase64Size(attrs[name]);
    for (const name of SEALED) need(size(name) > 0, `${at}.${name}`, `Falta ${name}, em Base64.`);
    for (const [name, bytes] of [['data-edit-iv', 12], ['data-run-iv', 12], ['data-run-key', 32]]) need(size(name) === bytes, `${at}.${name}`, `${name} tem ${bytes} bytes.`);
    need(size('data-edit') > 16 && size('data-edit') <= MOST.script + 16, `${at}.data-edit`, 'O script tem até 64 KB.');
    need(size('data-run') === size('data-edit'), `${at}.data-run`, 'As duas cópias do script têm o mesmo tamanho.');
  };
  const script = (block, at) => {
    if (block.tag === 'p') { sealed(block, at); return; }
    source(block, at, 'script');
  };
  /** The script of the teacher, or the code that the student starts from. */
  const source = (block, at, name) => {
    const message = `Um código é um pre com data-part="${name}" e um único code.`;
    element(block, ['pre'], at, ['data-part'], message);
    const [code] = block.children;
    need(block.children.length === 1 && typeof code === 'object', at, message);
    element(code, ['code'], `${at}.children[0]`, [], message);
    need(code.children.length === 1 && typeof code.children[0] === 'string' && code.children[0].trim(), at, 'Escreva o script como texto, dentro do code.');
    tools.text(code.children[0], at);
    need(new TextEncoder().encode(code.children[0]).length <= MOST.script, at, 'O script tem até 64 KB.');
  };

  /** The outputs of the function that the student writes, in the order of the one of the teacher. */
  const outputs = (list, at) => {
    element(list, ['ul'], at, ['data-part'], 'As saídas são um ul com data-part="answers".');
    need(list.children.length >= 1 && list.children.length <= MOST.fields, at, `Um exercício com algoritmo tem de 1 a ${MOST.fields} saídas.`);
    const names = new Set();
    list.children.forEach((item, index) => {
      const place = `${at}.children[${index}]`;
      const attrs = element(item, ['li'], place, ['data-name', 'data-tolerance', 'data-relative-tolerance'], 'Cada saída é um li.');
      need(!item.children.length, place, 'Uma saída não tem conteúdo: explique-a no enunciado.');
      variable(attrs, place, names);
      tolerances(attrs, place);
    });
  };

  /** The fields of the student: what the script gives for each one is the key. */
  const fields = (list, at) => {
    element(list, ['ul'], at, ['data-part'], 'As respostas são um ul com data-part="answers".');
    need(list.children.length >= 1 && list.children.length <= MOST.fields, at, `Uma questão calculada tem de 1 a ${MOST.fields} respostas.`);
    const names = new Set();
    list.children.forEach((item, index) => {
      const place = `${at}.children[${index}]`;
      const attrs = element(item, ['li'], place, ['data-name', 'data-tolerance', 'data-relative-tolerance', 'data-units'], 'Cada resposta é um li.');
      variable(attrs, place, names);
      tolerances(attrs, place);
      settings(attrs, place);
      need(item.children.length || list.children.length === 1, place, 'Com mais de uma resposta, cada uma tem um texto que diz qual é.');
      if (item.children.length) texts(item.children, place);
    });
  };

  const pairs = (list, at) => {
    element(list, ['dl'], at, ['data-part'], 'Os pares são um dl com data-part="pairs".');
    const { children } = list;
    need(children.length % 2 === 0 && children.length / 2 <= MOST.pairs, at, `Cada par é um dt seguido de um dd, até ${MOST.pairs}.`);
    let complete = 0;
    children.forEach((item, index) => {
      const place = `${at}.children[${index}]`;
      const tag = index % 2 ? 'dd' : 'dt';
      element(item, [tag], place, [], 'Cada par é um dt seguido de um dd.');
      if (tag === 'dt' && !item.children.length) return;
      texts(item.children, place);
      if (tag === 'dt') complete++;
    });
    need(complete >= 2, at, 'Uma associação tem ao menos dois pares. Um dt vazio é um item a mais, sem par.');
    need(new Set(children.filter((_, index) => index % 2).map(({ children: item }) => JSON.stringify(item))).size > 1, at, 'A segunda coluna precisa de ao menos dois itens diferentes.');
  };

  /** What an essay is evaluated by. The student reads it before writing. */
  const rubric = (list, at) => {
    element(list, ['ul'], at, ['data-part'], 'A rubrica é um ul com data-part="rubric".');
    need(list.children.length >= 1 && list.children.length <= MOST.criteria, at, `Uma rubrica tem de 1 a ${MOST.criteria} critérios.`);
    list.children.forEach((item, index) => {
      const place = `${at}.children[${index}]`;
      const { 'data-points': points = '' } = element(item, ['li'], place, ['data-points'], 'Cada critério é um li.');
      need(POINTS.test(points) && Number(points) > 0 && Number(points) <= 100, `${place}.data-points`, 'Use os pontos do critério, maiores que 0 e até 100, com até duas casas decimais.');
      texts(item.children, place);
    });
  };

  /** What a numeric or short question has as attributes, and a gap too. */
  const settings = (attrs, at) => {
    for (const name of ['data-multiple', 'data-shuffle', 'data-case']) flag(attrs, name, at);
    if (Object.hasOwn(attrs, 'data-units')) need(readLectureUnits(attrs['data-units']), `${at}.data-units`,
      `Use até ${MOST.units} unidades diferentes, como "Hz=1 kHz=0.001". A primeira é a do gabarito, e o número é quantas dela equivalem a uma do gabarito.`);
  };

  const gap = (part, at) => {
    const type = part.attrs?.['data-gap-type'];
    need(typeof type === 'string' && Object.hasOwn(GAP_TYPES, type), `${at}.data-gap-type`, `Use ${Object.keys(GAP_TYPES).join(', ')}.`);
    const attrs = element(part, ['div'], at, ['data-part', 'data-name', 'data-gap-type', 'data-weight', ...GAP_TYPES[type]], 'As respostas de uma lacuna são um div com data-part="gap".');
    need(NAME.test(attrs['data-name'] ?? ''), `${at}.data-name`, 'Use um nome em minúsculas, sem espaços.');
    if (Object.hasOwn(attrs, 'data-weight')) need(integer(attrs['data-weight'], 1, 100), `${at}.data-weight`, 'Use um peso inteiro de 1 a 100.');
    settings(attrs, at);
    const wanted = type === 'choice' ? 'options' : 'answers';
    need(part.children.length === 1 && isPart(part.children[0], wanted), at, `Esta lacuna contém um único data-part="${wanted}".`);
    if (type === 'choice') options(part.children[0], `${at}.children[0]`, false);
    else answers(part.children[0], `${at}.children[0]`, type);
    return attrs['data-name'];
  };

  const type = question.attrs['data-question'];
  need(typeof type === 'string' && Object.hasOwn(TYPES, type), `${path}.data-question`, `Tipo de questão desconhecido. Use ${LECTURE_QUESTION_TYPES.join(', ')}.`);
  const { part: own, attrs: names, when = ['correct', 'partial', 'incorrect'], open = false, scripted = false, written: algorithm = false } = TYPES[type];
  const attrs = element(question, ['div'], path, ['data-role', 'data-question', 'data-title', ...LECTURE_FONT_ATTRIBUTES.filter(name => name !== 'data-highlight'), ...(open ? [] : ['data-attempts', 'data-reveal', 'data-weight', 'data-penalty']), ...names], 'Uma questão é um div.');
  if (Object.hasOwn(attrs, 'data-title')) need(attrs['data-title'].trim() && attrs['data-title'].length <= 200, `${path}.data-title`, 'Use um nome de até 200 caracteres.');
  if (Object.hasOwn(attrs, 'data-attempts')) need(integer(attrs['data-attempts'], 1, 20), `${path}.data-attempts`, 'Use um número inteiro de 1 a 20.');
  if (Object.hasOwn(attrs, 'data-reveal')) need(['done', 'check', 'never'].includes(attrs['data-reveal']), `${path}.data-reveal`, 'Use done, check ou never.');
  if (Object.hasOwn(attrs, 'data-weight')) need(integer(attrs['data-weight'], 0, 100), `${path}.data-weight`, 'Use um peso inteiro de 0 a 100. Com 0, a questão é só para praticar.');
  if (Object.hasOwn(attrs, 'data-penalty')) need(integer(attrs['data-penalty'], 0, 100), `${path}.data-penalty`, 'Use um desconto por erro inteiro de 0 a 100, em porcentagem.');
  if (Object.hasOwn(attrs, 'data-lines')) need(integer(attrs['data-lines'], 2, 40), `${path}.data-lines`, 'Use um número inteiro de 2 a 40.');
  if (type === 'truefalse') need(['true', 'false'].includes(attrs['data-answer']), `${path}.data-answer`, 'Use data-answer="true" ou "false".');
  settings(attrs, path);
  if (type === 'calculated-choice') {
    need(!Object.hasOwn(attrs, 'data-units') || readLectureUnits(attrs['data-units']).length === 1, `${path}.data-units`, 'As alternativas têm uma única unidade.');
    if (Object.hasOwn(attrs, 'data-digits')) need(integer(attrs['data-digits'], 1, 10), `${path}.data-digits`, 'Use um número inteiro de 1 a 10.');
  }

  if (Object.hasOwn(attrs, 'data-cases')) need(integer(attrs['data-cases'], 1, 1000), `${path}.data-cases`, 'Use um número inteiro de 1 a 1000.');
  if (Object.hasOwn(attrs, 'data-report')) need(['case', 'result'].includes(attrs['data-report']), `${path}.data-report`, 'Use case ou result.');

  // The names in the statement, and then the ones in the other texts.
  const cited = { statement: [], others: [] };
  if (scripted && !algorithm) shown = cited.others;
  let defined = null;
  const seen = new Set();
  const once = (key, at, message) => { need(!seen.has(key), at, message); seen.add(key); };
  const written = [];
  const answered = [];
  question.children.forEach((part, index) => {
    const at = `${path}.children[${index}]`;
    const name = typeof part === 'object' ? part?.attrs?.['data-part'] : undefined;
    need((name === 'statement') === (index === 0), at, 'A questão começa por uma única parte com data-part="statement".');
    if (name === 'statement') {
      element(part, ['div'], at, ['data-part'], 'O enunciado é um div com data-part="statement".');
      texts(part.children, at, { numbered: true, ...(type === 'cloze' ? { gaps: written } : {}), ...(shown ? { parameters: cited.statement } : {}) });
    } else if (name === 'solution' || (name === 'hint' && !open)) {
      if (name === 'solution') once(name, at, 'Uma questão tem uma única solução.');
      element(part, ['div'], at, ['data-part'], 'Uma pista e a solução são um div.');
      texts(part.children, at);
    } else if (name === 'rubric' && open) {
      once(name, at, 'Uma questão tem uma única rubrica.');
      rubric(part, at);
    } else if (name === 'feedback' && !open) {
      const { 'data-when': moment } = element(part, ['div'], at, ['data-part', 'data-when'], 'Um comentário é um div.');
      need(when.includes(moment), `${at}.data-when`, `Use ${when.join(', ')}.`);
      once(`feedback ${moment}`, at, `Uma questão tem um único comentário com data-when="${moment}".`);
      texts(part.children, at);
    } else if (scripted && (name === 'parameters' || name === 'script')) {
      once(name, at, `Uma questão tem um único data-part="${name}".`);
      if (name === 'script') script(part, at);
      else defined = parameters(part, at);
    } else if (algorithm && name === 'starter') {
      once(name, at, 'Um exercício tem um único código inicial.');
      source(part, at, 'starter');
    } else if (own && name === own) {
      if (own === 'gap') { answered.push(gap(part, at)); return; }
      once(name, at, `Uma questão tem um único data-part="${name}".`);
      if (own === 'options') options(part, at, attrs['data-multiple'] === 'true');
      else if (own === 'pairs') pairs(part, at);
      else if (algorithm) outputs(part, at);
      else if (scripted) fields(part, at);
      else answers(part, at, type);
    } else fail(at, `Parte não aceita em uma questão ${type}: ${String(name ?? (typeof part === 'object' ? part?.tag : 'texto solto'))}.`);
  });
  need(question.children.length > 0, path, 'A questão começa por uma parte com data-part="statement".');
  if (own === 'gap') {
    need(written.length > 0 && written.length <= MOST.gaps, path, `O enunciado tem de 1 a ${MOST.gaps} lacunas, cada uma com um span vazio e data-gap.`);
    for (const list of [written, answered]) {
      const twice = list.find((name, index) => list.indexOf(name) !== index);
      need(twice === undefined, path, `Lacuna repetida: ${twice}.`);
    }
    const alone = written.find(name => !answered.includes(name)) ?? answered.find(name => !written.includes(name));
    need(alone === undefined, path, `A lacuna ${alone} precisa estar no enunciado e ter as suas respostas.`);
  } else need(!own || seen.has(own), path, `Falta a parte data-part="${own}".`);
  if (scripted) {
    for (const name of ['parameters', 'script']) need(seen.has(name), path, `Falta a parte data-part="${name}".`);
    const unknown = [...cited.statement, ...cited.others].find(name => !defined.has(name));
    need(unknown === undefined, path, `O texto usa um parâmetro que não existe: ${unknown}.`);
    const unseen = !algorithm && [...defined].find(name => !cited.statement.includes(name));
    need(!unseen, path, `O enunciado precisa mostrar o parâmetro ${unseen}, com um span vazio e data-parameter.`);
  }
  if (open) need(seen.has('solution'), path, 'Uma questão dissertativa precisa da resposta comentada, em data-part="solution".');
}
