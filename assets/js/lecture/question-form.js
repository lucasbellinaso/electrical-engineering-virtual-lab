// A question as the fields of a form, and back. No DOM here. The window with the fields is experiments/lecture-l2/question-dialog.js.
//
// The texts are written as in a text box (text-box.js). Besides, a line with ![description](imagem-1) is a block that the form keeps as it is, as an
// image, a code goes between two lines with ```, in a question with blanks [[name]] is one of them, and in one with a script {R} is the value of R.
import { lectureAnswers } from './question-answers.js';
import { readLectureUnits } from './question.js';
import { LECTURE_FONT_ATTRIBUTES } from './font.js';
import { boxToMarkdown, setBoxMarkdown } from './text-box.js';
import { LECTURE_TEXT_BLOCKS, lectureTextBox } from './text.js';

const node = (tag, children = [], attrs = {}) => ({ tag, attrs, children });
const KEPT = /^!\[([^\]\n]*)\]\(([a-z]+-\d+)\)$/;
const VARIABLE = /^[A-Za-z][A-Za-z0-9_]{0,62}$/;
/** What goes in the middle of a text as an empty element: how the teacher writes it, and the same signs when they are only text. */
const GAPS = { attr: 'data-gap', pattern: /(?<!\\)\[\[([a-z][a-z0-9]*(?:-[a-z0-9]+)*)\]\]/g, sign: name => `[[${name}]]`, bars: name => `\\[\\[${name}\\]\\]` };
const PARAMETERS = { attr: 'data-parameter', pattern: /(?<!\\)\{([A-Za-z][A-Za-z0-9_]{0,62})\}/g, sign: name => `{${name}}`, bars: name => `\\{${name}\\}`,
  // The text box has no bars for these signs.
  barred: /\\\{([A-Za-z][A-Za-z0-9_]{0,62})\\\}/g };
// Characters that no text has mark one of them while its line is converted.
const [OPEN, CLOSE, TEXT] = ['\uE000', '\uE001', '\uE002'];
const MARKED = new RegExp(`${OPEN}([^${CLOSE}]*)${CLOSE}`, 'g');
const PLAIN = new RegExp(`${TEXT}(.*?)${TEXT}`, 'g');
// A name goes by its characters, one by one: v_1 has a sign of the text.
const coded = name => [...name].map(character => String.fromCharCode(character.charCodeAt(0) + 0xE100)).join('');
const decoded = name => [...name].map(character => String.fromCharCode(character.charCodeAt(0) - 0xE100)).join('');

const mapStrings = (list, change, inCode = false) => list.flatMap(child => typeof child === 'string' ? change(child, inCode)
  : [{ ...child, children: mapStrings(child.children, change, inCode || child.tag === 'code') }]);
const hideSigns = (list, marks, inCode = false) => list.map(child => typeof child === 'string' ? inCode ? child : child.replace(marks.pattern, (_, name) => `${TEXT}${coded(name)}${TEXT}`)
  : child.tag === 'span' && Object.hasOwn(child.attrs, marks.attr) ? `${OPEN}${coded(child.attrs[marks.attr])}${CLOSE}` : { ...child, children: hideSigns(child.children, marks, child.tag === 'code') });
const showSigns = (list, marks) => mapStrings(list, (text, inCode) => inCode ? [text.replace(MARKED, (_, name) => marks.sign(decoded(name))).replace(PLAIN, (_, name) => marks.bars(decoded(name)))]
  : text.replace(PLAIN, (_, name) => marks.sign(decoded(name))).split(MARKED).map((part, index) => index % 2 ? node('span', [], { [marks.attr]: decoded(part) }) : part).filter(part => part !== ''));
/** Strings side by side are one. */
const joined = list => list.reduce((result, child) => {
  if (typeof child === 'string' && typeof result.at(-1) === 'string') result.push(result.pop() + child);
  else result.push(typeof child === 'string' ? child : { ...child, children: joined(child.children) });
  return result;
}, []);

/** Keeps a block that has no text of its own in the field, and returns its line. */
export function keepLectureBlock(kept, block) {
  const image = block.tag === 'img' ? block : block.children.find(child => child.tag === 'img');
  const prefix = image ? 'imagem' : 'bloco';
  let number = 1;
  while (Object.hasOwn(kept, `${prefix}-${number}`)) number++;
  kept[`${prefix}-${number}`] = block;
  return `![${(image?.attrs.alt ?? '').replace(/[\][\n]/g, ' ')}](${prefix}-${number})`;
}

function writeText(blocks, kept, marks = null) {
  const lines = [];
  let texts = [];
  const write = list => {
    if (!marks) return boxToMarkdown(lectureTextBox(list)) ?? null;
    return boxToMarkdown(lectureTextBox(joined(hideSigns(list, marks))))?.replace(MARKED, (_, name) => marks.sign(decoded(name))).replace(PLAIN, (_, name) => marks.bars(decoded(name))) ?? null;
  };
  const flush = () => {
    if (!texts.length) return;
    const whole = write(texts);
    // What cannot be written without loss stays as it is.
    lines.push(...(whole === null ? texts.map(block => write([block]) ?? keepLectureBlock(kept, block)) : [whole]));
    texts = [];
  };
  for (const block of blocks) {
    if (LECTURE_TEXT_BLOCKS.includes(block.tag)) { texts.push(block); continue; }
    flush();
    const code = block.tag === 'pre' ? block.children[0].children.join('') : null;
    lines.push(code === null || /^```/m.test(code) ? keepLectureBlock(kept, block) : `\`\`\`${block.attrs['data-language'] ?? ''}\n${code}\n\`\`\``);
  }
  flush();
  return lines.join('\n');
}

function readText(source, kept, marks = null) {
  const blocks = [];
  let texts = [];
  const flush = () => {
    const text = texts.join('\n').replace(/^(?:[ \t]*\n)+|(?:\n[ \t]*)+$/g, '');
    texts = [];
    if (!text.trim()) return;
    const box = lectureTextBox([]);
    const signs = marks?.barred ? text.replace(marks.barred, (_, name) => `${TEXT}${coded(name)}${TEXT}`) : text;
    setBoxMarkdown(box, marks ? signs.replace(marks.pattern, (_, name) => `${OPEN}${coded(name)}${CLOSE}`) : text);
    blocks.push(...(marks ? showSigns(box.children, marks) : box.children));
  };
  const lines = source.replace(/\r\n?/g, '\n').split('\n');
  for (let at = 0; at < lines.length; at++) {
    const fence = /^```([a-z]*)\s*$/.exec(lines[at]);
    const end = fence ? lines.findIndex((line, index) => index > at && /^```\s*$/.test(line)) : -1;
    if (end > at) {
      flush();
      blocks.push(node('pre', [node('code', [lines.slice(at + 1, end).join('\n')])], fence[1] ? { 'data-language': fence[1] } : {}));
      at = end;
      continue;
    }
    const [, alt, name] = KEPT.exec(lines[at].trim()) ?? [];
    if (name && Object.hasOwn(kept, name)) {
      flush();
      const block = structuredClone(kept[name]);
      const image = block.tag === 'img' ? block : block.children.find(child => child.tag === 'img');
      if (image && image.attrs.alt.replace(/[\][\n]/g, ' ') !== alt) image.attrs.alt = alt;
      blocks.push(block);
    } else texts.push(lines[at]);
  }
  flush();
  return blocks;
}

const namesIn = (nodes, { attr }) => nodes.flatMap(child => typeof child === 'string' ? [] : Object.hasOwn(child.attrs, attr) ? [child.attrs[attr]] : namesIn(child.children, { attr }));
/** The names of the blanks of a statement, in order, each one once. In an equation or a code the same signs are only text. */
export const lectureGapNames = source => [...new Set(namesIn(readText(source, {}, GAPS), GAPS))];

const tidy = value => String(Number(Number(value).toPrecision(12)));
/** 1 / value without the noise of the division: 1 / 0.0166666666666667 is 60, and 1 / 3 keeps all of its digits. */
const inverse = value => {
  const exact = 1 / value;
  const short = Number(exact.toPrecision(12));
  return Math.abs(short - exact) <= 1e-14 * exact ? short : Number(exact.toPrecision(15));
};
/** A number of the file as the teacher writes it. */
const shown = (value, comma) => value === undefined ? '' : comma ? String(value).replace('.', ',') : String(value);
/** What the teacher wrote as a number of the file, or null. An empty field is ''. */
function written(text) {
  if (!text.trim()) return '';
  const { value } = lectureAnswers.readNumber(text);
  return value === undefined ? null : String(value);
}
/** The same number with the digits that the teacher wrote, for the values of a parameter: 0.99999999999999999 is under 1, and as a Number it is 1. */
function exactly(text) {
  if (lectureAnswers.readNumber(text).value === 0) return '0';
  const [, sign, whole, decimals = '', power] = /^([+-]?)(\d*)[.,]?(\d*)(?:\D+?(?:10\s*\^\s*)?([+-]?\d+))?$/.exec(text.trim().replace(/[−–]/g, '-'));
  return `${sign === '-' ? '-' : ''}${whole.replace(/^0+(?=\d)/, '') || '0'}${decimals && `.${decimals}`}${Number(power ?? 0) ? `e${Number(power)}` : ''}`;
}

const emptyOption = (right = false) => ({ text: '', right, grade: '', feedback: '' });
const emptyAnswer = () => ({ value: '', tolerance: '', percent: '', grade: '100', feedback: '' });
/** A criterion of an essay: what is evaluated, and its points. */
const emptyCriterion = () => ({ text: '', points: '' });
const emptyPair = () => ({ left: '', right: '' });
const emptyUnits = () => ({ main: '', others: [] });
const emptyParameter = () => ({ name: '', min: '', max: '', step: '' });
/** `name` is the one of the file, and stays with its line. A new one takes the name that the output has in the script. */
const emptyField = () => ({ name: '', label: '', tolerance: '', percent: '2', units: emptyUnits() });
export const LECTURE_FORM_ROWS = Object.freeze({ options: emptyOption, answers: emptyAnswer, pairs: emptyPair, others: () => ({ name: '', value: '' }), hints: () => '', parameters: emptyParameter, fields: emptyField, rubric: emptyCriterion });
const emptyChoice = () => ({ multiple: false, graded: false, shuffle: true, options: [emptyOption(true), emptyOption(), emptyOption()] });
export const emptyLectureGap = (type = 'short') => ({ type, weight: '1', ...emptyChoice(), matchCase: false, units: emptyUnits(), answers: [emptyAnswer()] });

/** The fields of a new question. `gaps` has no prototype: a blank can be called constructor. */
export const emptyLectureForm = (type = 'choice') => ({
  type, title: '', statement: '', ...emptyChoice(), answer: '', matchCase: false, units: emptyUnits(), answers: [emptyAnswer()],
  pairs: [emptyPair(), emptyPair(), emptyPair()], lines: '5', rubric: [], gaps: Object.create(null), hints: [], feedback: { correct: '', partial: '', incorrect: '' }, solution: '',
  attempts: '', reveal: 'done', kept: {}, attrs: {},
  // Of the grade: 0 is a question for practice, and the discount of each mistake is a percentage.
  points: '1', penalty: '0',
  // `sealed` is the script with a password, as it is in the file: it stays the same, and the parameters with it.
  parameters: [{ name: 'x', min: '1', max: '10', step: '1' }], script: '', sealed: null, fields: [emptyField()], unit: '', digits: '3',
  // Of an exercise where the student writes the function: how many cases, what a wrong answer shows, and the code to start from.
  cases: '10', report: 'case', starter: '',
});

/** The types with a script, and the ones among them whose texts show the values of the student. */
const SCRIPTED = ['calculated', 'calculated-choice', 'algorithm'];
const VALUED = ['calculated', 'calculated-choice'];
const WORDS = { 'pt-BR': ['certa', 'erradas'], en: ['right', 'wrong'], es: ['correcta', 'incorrectas'] };
/** A script to start from, that works with the parameters of a new question. */
export function lectureScriptStart(type, names, lang) {
  const [first = '1', ...others] = names;
  const [right, wrong] = WORDS[lang] ?? WORDS.en;
  const product = [first, ...others].join('*');
  return type !== 'calculated-choice' ? `function y = resposta(${names.join(', ')})\n  y = 2*${product};\nend\n`
    : `function [${right}, ${wrong}] = resposta(${names.join(', ')})\n  ${right} = 2*${product};\n  ${wrong} = [3*${product}, 4*${product}, 5*${product}];\nend\n`;
}
const SIGNATURE = /^([ \t]*function\b[^\n(]*\bresposta[ \t]*\()([^)\n]*)\)/m;
/** The script with the inputs of the function changed from `before` to `after`, when it has the ones of before. The rest is of the teacher. */
export const renameLectureInputs = (script, before, after) => script.replace(SIGNATURE, (all, start, inputs) =>
  inputs.split(',').map(name => name.trim()).join() === before.join() ? `${start}${after.join(', ')})` : all);
/** The names that the function gives to its outputs. */
function outputsOf(script) {
  const [, several, one] = /^[ \t]*function\s+(?:\[([^\]\n]*)\]|([A-Za-z]\w*))\s*=\s*resposta\b/m.exec(script) ?? [];
  return one ? [one] : (several ?? '').split(/[\s,]+/).filter(name => VARIABLE.test(name));
}

const partOf = (owner, name) => owner.children.find(({ attrs }) => attrs['data-part'] === name);

/** The fields of a question that is valid. `comma`: the numbers are shown with a decimal comma. */
export function lectureFormOf(content, { comma = false } = {}) {
  const form = emptyLectureForm(content.attrs['data-question']);
  const { attrs } = content;
  const { kept } = form;
  const scripted = SCRIPTED.includes(form.type);
  const text = (blocks, marks = VALUED.includes(form.type) ? PARAMETERS : null) => writeText(blocks, kept, marks);
  const split = ({ children }) => {
    const last = children.at(-1);
    return last?.attrs['data-part'] === 'feedback' ? [children.slice(0, -1), text(last.children)] : [children, ''];
  };
  const readChoice = (owner, target) => {
    target.multiple = owner.attrs['data-multiple'] === 'true';
    target.shuffle = owner.attrs['data-shuffle'] === 'true';
    target.options = partOf(owner, 'options').children.map(item => {
      const [blocks, feedback] = split(item);
      const grade = Number(item.attrs['data-grade'] ?? 0);
      return { text: text(blocks), right: target.multiple ? grade > 0 : grade === 100, grade: shown(grade, comma), feedback };
    });
    const grades = partOf(owner, 'options').children.map(item => Number(item.attrs['data-grade'] ?? 0));
    const good = grades.filter(grade => grade > 0);
    target.graded = grades.some(grade => grade < 0) || (target.multiple ? new Set(good).size > 1 : good.length > 1 || good[0] !== 100);
  };
  const unitsIn = ({ attrs }) => {
    const [main, ...others] = attrs['data-units'] === undefined ? [] : readLectureUnits(attrs['data-units']);
    // "1 kHz = 1000 Hz" says more than the 0.001 of the file.
    return { main: main?.name ?? '', others: others.map(({ name, factor }) => ({ name, value: shown(inverse(factor), comma) })) };
  };
  const percentOf = ({ attrs: { 'data-relative-tolerance': relative } }) => (relative === undefined ? '' : shown(tidy(Number(relative) * 100), comma));
  const readAnswers = (owner, target, numeric) => {
    if (numeric) target.units = unitsIn(owner);
    else target.matchCase = owner.attrs['data-case'] === 'true';
    target.answers = partOf(owner, 'answers').children.map(item => {
      return { value: numeric ? shown(item.attrs['data-value'], comma) : item.attrs['data-value'], tolerance: shown(item.attrs['data-tolerance'], comma),
        percent: percentOf(item), grade: shown(item.attrs['data-grade'] ?? '100', comma), feedback: split(item)[1] };
    });
  };
  form.title = attrs['data-title'] ?? '';
  form.attempts = attrs['data-attempts'] ?? '';
  form.reveal = attrs['data-reveal'] ?? 'done';
  form.points = attrs['data-weight'] ?? '1';
  form.penalty = attrs['data-penalty'] ?? '0';
  form.answer = attrs['data-answer'] ?? '';
  form.lines = attrs['data-lines'] ?? '5';
  if (form.type === 'calculated-choice') { form.unit = attrs['data-units'] ?? ''; form.digits = attrs['data-digits'] ?? '3'; }
  if (form.type === 'algorithm') { form.cases = attrs['data-cases'] ?? '10'; form.report = attrs['data-report'] ?? 'case'; }
  form.attrs = Object.fromEntries(Object.entries(attrs).filter(([name]) => LECTURE_FONT_ATTRIBUTES.includes(name)));
  for (const part of content.children) {
    const name = part.attrs['data-part'];
    if (name === 'statement') form.statement = text(part.children, form.type === 'cloze' ? GAPS : undefined);
    else if (name === 'hint') form.hints.push(text(part.children));
    else if (name === 'feedback') form.feedback[part.attrs['data-when']] = text(part.children);
    else if (name === 'solution') form.solution = text(part.children);
    else if (name === 'rubric') form.rubric = part.children.map(({ attrs, children }) => ({ text: text(children), points: shown(attrs['data-points'], comma) }));
    else if (name === 'options') readChoice(content, form);
    else if (name === 'parameters') {
      form.parameters = part.children.map(({ attrs }) => ({ name: attrs['data-name'], min: shown(attrs['data-min'], comma), max: shown(attrs['data-max'], comma), step: shown(attrs['data-step'], comma) }));
    } else if (name === 'script' && part.tag === 'p') form.sealed = part;
    else if (name === 'script') form.script = part.children[0].children.join('');
    else if (name === 'starter') form.starter = part.children[0].children.join('');
    else if (name === 'answers' && scripted) {
      form.fields = part.children.map(item => ({ name: item.attrs['data-name'], label: text(item.children), tolerance: shown(item.attrs['data-tolerance'], comma), percent: percentOf(item), units: unitsIn(item) }));
    } else if (name === 'answers') readAnswers(content, form, form.type === 'numeric');
    else if (name === 'pairs') {
      form.shuffle = attrs['data-shuffle'] === 'true';
      form.pairs = Array.from({ length: part.children.length / 2 }, (_, at) => ({ left: text(part.children[at * 2].children), right: text(part.children[at * 2 + 1].children) }));
    } else {
      const type = part.attrs['data-gap-type'];
      const gap = { ...emptyLectureGap(type), weight: part.attrs['data-weight'] ?? '1' };
      if (type === 'choice') readChoice(part, gap);
      else readAnswers(part, gap, type === 'numeric');
      form.gaps[part.attrs['data-name']] = gap;
    }
  }
  return form;
}

const blank = (...texts) => texts.every(text => !text.trim());

/**
 * The question of the fields: { content }, or { field, code, detail? } for the first thing to correct. `field` is a path in the form, as
 * options.0.text, and `code` says what is wrong. Lines that were left empty are not part of the question.
 */
export function lectureQuestionOf(form) {
  let problem = null;
  const wrong = (field, code, detail) => { problem ??= { field, code, ...(detail === undefined ? {} : { detail }) }; };
  const { type, kept } = form;
  const scripted = SCRIPTED.includes(type);
  const valued = VALUED.includes(type);
  /** Every text of a question with values can show a parameter. */
  const cited = [];
  const read = (text, marks = valued ? PARAMETERS : null) => {
    const blocks = readText(text, kept, marks);
    if (valued) cited.push(...namesIn(blocks, PARAMETERS));
    return blocks;
  };
  const part = (name, children, attrs = {}, tag = 'div') => node(tag, children, { 'data-part': name, ...attrs });
  const comment = text => (blank(text) ? [] : [part('feedback', read(text))]);
  /** A number of a field, within these limits, or undefined when it is empty. */
  const number = (text, field, code, accepts = () => true) => {
    const value = written(text);
    if (value === '') return undefined;
    if (value === null || !accepts(Number(value))) { wrong(field, code); return undefined; }
    return value;
  };
  const percentage = (text, field, low) => {
    const value = number(text, field, 'grade', amount => amount >= low && amount <= 100);
    return value === undefined ? undefined : Number(Number(value).toFixed(5));
  };

  const optionsOf = (owner, at) => {
    const rows = owner.options.map((option, index) => ({ ...option, field: `${at}options.${index}` })).filter(option => !blank(option.text, option.feedback) || (option.right && !owner.graded));
    if (rows.length < 2) wrong(`${at}options.${Math.min(rows.length, owner.options.length - 1)}.text`, 'options');
    const good = rows.filter(({ right }) => right).length;
    const grades = rows.map(({ text, right, grade, field }) => {
      if (blank(text)) wrong(`${field}.text`, 'option');
      if (owner.graded) return percentage(grade, `${field}.grade`, -100) ?? 0;
      return right ? owner.multiple ? Math.floor(1e7 / good) / 1e5 : 100 : 0;
    });
    const total = grades.reduce((sum, grade) => sum + Math.max(0, grade), 0);
    if (!owner.graded && !good) wrong(`${at}options.0.right`, 'right');
    else if (owner.graded && owner.multiple && Math.abs(total - 100) > .01) wrong(`${at}options.0.grade`, 'sum', tidy(total));
    else if (owner.graded && !owner.multiple && !grades.includes(100)) wrong(`${at}options.0.grade`, 'hundred');
    return part('options', rows.map(({ text, feedback }, index) => node('li', [...read(text), ...comment(feedback)], grades[index] ? { 'data-grade': String(grades[index]) } : {})), {}, 'ol');
  };

  const tolerancesOf = ({ tolerance, percent }, field) => {
    const absolute = number(tolerance, `${field}.tolerance`, 'tolerance', amount => amount >= 0);
    const relative = number(percent, `${field}.percent`, 'tolerance', amount => amount >= 0);
    return { ...(absolute === undefined ? {} : { 'data-tolerance': absolute }), ...(relative === undefined ? {} : { 'data-relative-tolerance': tidy(Number(relative) / 100) }) };
  };
  const answersOf = (owner, at, numeric) => {
    const all = owner.answers.map((answer, index) => ({ ...answer, field: `${at}answers.${index}` }));
    const rows = all.filter(({ value, feedback, tolerance, percent }) => !blank(value, feedback, tolerance, percent));
    if (!rows.length) wrong(`${at}answers.0.value`, 'answers');
    const grades = [];
    const items = rows.map(({ value, tolerance, percent, grade, feedback, field }) => {
      const attrs = {};
      if (blank(value)) wrong(`${field}.value`, 'answer');
      attrs['data-value'] = numeric ? number(value, `${field}.value`, 'number') ?? '0' : value.trim();
      if (numeric) Object.assign(attrs, tolerancesOf({ tolerance, percent }, field));
      else if (value.trim().length > 200) wrong(`${field}.value`, 'long');
      const worth = percentage(grade, `${field}.grade`, 0) ?? 100;
      grades.push(worth);
      if (worth !== 100) attrs['data-grade'] = String(worth);
      return node('li', comment(feedback), attrs);
    });
    if (rows.length && !grades.includes(100)) wrong(`${rows[0].field}.grade`, 'hundred');
    return part('answers', items, {}, 'ul');
  };

  const unitsOf = ({ units }, at) => {
    const others = units.others.map((unit, index) => ({ ...unit, field: `${at}units.others.${index}` })).filter(({ name, value }) => !blank(name, value));
    if (blank(units.main)) {
      if (others.length) wrong(`${at}units.main`, 'unit');
      return {};
    }
    const names = [units.main, ...others.map(({ name }) => name)].map(name => name.trim());
    const fields = [`${at}units.main`, ...others.map(({ field }) => `${field}.name`)];
    names.forEach((name, index) => { if (!name || /[\s=]/.test(name) || names.indexOf(name) !== index) wrong(fields[index], name ? 'unit-name' : 'unit'); });
    const factors = others.map(({ value, field }) => {
      if (blank(value)) wrong(`${field}.value`, 'unit-value');
      return inverse(Number(number(value, `${field}.value`, 'unit-value', amount => amount > 0) ?? 1));
    });
    return { 'data-units': [names[0], ...factors.map((factor, index) => `${names[index + 1]}=${factor}`)].join(' ') };
  };

  const parametersOf = () => {
    const rows = form.parameters.map((row, index) => ({ ...row, field: `parameters.${index}` })).filter(({ name, min, max, step }) => !blank(name, min, max, step));
    if (!rows.length) wrong('parameters.0.name', 'parameters');
    const names = rows.map(({ name }) => name.trim());
    const items = rows.map(({ min, max, step, field }, index) => {
      if (!VARIABLE.test(names[index])) wrong(`${field}.name`, 'parameter-name');
      if (names.indexOf(names[index]) !== index) wrong(`${field}.name`, 'parameter-twice', names[index]);
      const [low, high, size] = [[min, 'min'], [max, 'max'], [step, 'step']].map(([text, key]) => {
        if (blank(text)) wrong(`${field}.${key}`, 'number');
        return number(text, `${field}.${key}`, 'number') === undefined ? '1' : exactly(text);
      });
      const { ordered, fine } = Number(size) > 0 ? lectureAnswers.range(low, high, size) : { ordered: true, fine: true };
      if (!ordered) wrong(`${field}.max`, 'parameter-max');
      if (Number(size) <= 0) wrong(`${field}.step`, 'parameter-step');
      else if (!fine) wrong(`${field}.step`, 'parameter-small');
      return node('li', [], { 'data-name': names[index], 'data-min': low, 'data-max': high, 'data-step': size });
    });
    return [names, part('parameters', items, {}, 'ul')];
  };
  const fieldsOf = () => {
    // One line is the answer of the question, and it does not need a text that says which one it is.
    const rows = form.fields.map((row, index) => ({ ...row, field: `fields.${index}` }));
    const outputs = outputsOf(form.script);
    const names = [];
    return part('answers', rows.map(({ name, label, units, field, ...row }, index) => {
      if (valued && rows.length > 1 && blank(label)) wrong(`${field}.label`, 'field-label');
      // The student sees the names of the outputs of the function, and they follow the script.
      const free = [...(valued ? [name, outputs[index]] : [outputs[index], name]), `y${index + 1}`, `saida_${index + 1}`].find(option => option && !names.includes(option));
      names.push(free);
      if (!valued) return node('li', [], { 'data-name': free, ...tolerancesOf(row, field) });
      return node('li', blank(label) ? [] : read(label), { 'data-name': free, ...tolerancesOf(row, field), ...unitsOf({ units }, `${field}.`) });
    }), {}, 'ul');
  };

  const settingsOf = (owner, kind, at) => ({
    ...(kind === 'choice' && owner.shuffle ? { 'data-shuffle': 'true' } : {}),
    ...(kind === 'short' && owner.matchCase ? { 'data-case': 'true' } : {}),
    ...(kind === 'numeric' ? unitsOf(owner, at) : {}),
  });

  const statement = read(form.statement, type === 'cloze' ? GAPS : undefined);
  const inStatement = [...cited];
  if (!statement.length) wrong('statement', 'statement');
  const parts = [part('statement', statement)];
  const attrs = { 'data-role': 'question', 'data-question': type, ...form.attrs };
  if (!blank(form.title)) attrs['data-title'] = form.title.trim().slice(0, 200);

  if (type === 'choice') {
    parts.push(optionsOf(form, ''));
    if (form.multiple) attrs['data-multiple'] = 'true';
  } else if (type === 'numeric' || type === 'short') parts.push(answersOf(form, '', type === 'numeric'));
  else if (type === 'truefalse') {
    if (form.answer) attrs['data-answer'] = form.answer;
    else wrong('answer', 'truth');
  } else if (type === 'matching') {
    const rows = form.pairs.map((pair, index) => ({ ...pair, field: `pairs.${index}` })).filter(({ left, right }) => !blank(left, right));
    for (const { right, field } of rows) if (blank(right)) wrong(`${field}.right`, 'pair');
    if (rows.filter(({ left }) => !blank(left)).length < 2) wrong(`pairs.${Math.min(rows.length, form.pairs.length - 1)}.left`, 'pairs');
    if (rows.length && new Set(rows.map(({ right }) => right.trim())).size < 2) wrong('pairs.1.right', 'same');
    parts.push(part('pairs', rows.flatMap(({ left, right }) => [node('dt', read(left)), node('dd', read(right))]), {}, 'dl'));
    if (form.shuffle) attrs['data-shuffle'] = 'true';
  } else if (type === 'cloze') {
    const used = namesIn(statement, GAPS);
    const names = [...new Set(used)];
    if (!names.length) wrong('statement', 'gaps');
    const twice = used.find((name, index) => used.indexOf(name) !== index);
    if (twice) wrong('statement', 'gap-twice', twice);
    for (const name of names) {
      const gap = Object.hasOwn(form.gaps, name) ? form.gaps[name] : emptyLectureGap();
      const at = `gaps.${name}.`;
      const weight = number(gap.weight, `${at}weight`, 'weight', amount => Number.isInteger(amount) && amount >= 1 && amount <= 100) ?? '1';
      parts.push(part('gap', [gap.type === 'choice' ? optionsOf({ ...gap, multiple: false }, at) : answersOf(gap, at, gap.type === 'numeric')],
        { 'data-name': name, 'data-gap-type': gap.type, ...(weight === '1' ? {} : { 'data-weight': weight }), ...settingsOf(gap, gap.type, at) }));
    }
  } else if (scripted) {
    const [names, list] = parametersOf();
    const unseen = names.find(name => !inStatement.includes(name));
    if (valued && statement.length && unseen !== undefined) wrong('statement', 'parameter-unseen', unseen);
    const source = form.script.replace(/\r\n?/g, '\n');
    if (!form.sealed && blank(source)) wrong('script', 'script-empty');
    if (new TextEncoder().encode(source).length > 65536) wrong('script', 'script-long');
    parts.push(list, form.sealed ?? part('script', [node('code', [source])], {}, 'pre'));
    if (type === 'algorithm') {
      parts.push(fieldsOf());
      const cases = number(form.cases, 'cases', 'cases', amount => Number.isInteger(amount) && amount >= 1 && amount <= 1000) ?? '10';
      if (cases !== '10') attrs['data-cases'] = cases;
      if (form.report !== 'case') attrs['data-report'] = form.report;
      const starter = form.starter.replace(/\r\n?/g, '\n');
      if (new TextEncoder().encode(starter).length > 65536) wrong('starter', 'script-long');
      if (!blank(starter)) parts.push(part('starter', [node('code', [starter])], {}, 'pre'));
    } else if (type === 'calculated') parts.push(fieldsOf());
    else {
      if (!blank(form.unit)) {
        if (/[\s=]/.test(form.unit.trim())) wrong('unit', 'unit-name');
        attrs['data-units'] = form.unit.trim();
      }
      const digits = number(form.digits, 'digits', 'digits', amount => Number.isInteger(amount) && amount >= 1 && amount <= 10) ?? '3';
      if (digits !== '3') attrs['data-digits'] = digits;
    }
  } else {
    const lines = number(form.lines, 'lines', 'lines', amount => Number.isInteger(amount) && amount >= 2 && amount <= 40) ?? '5';
    if (lines !== '5') attrs['data-lines'] = lines;
    const rows = form.rubric.map((row, index) => ({ ...row, field: `rubric.${index}` })).filter(({ text, points }) => !blank(text, points));
    if (rows.length > 20) wrong(`${rows[20].field}.text`, 'criteria');
    const items = rows.map(({ text, points, field }) => {
      if (blank(text)) wrong(`${field}.text`, 'criterion');
      if (blank(points)) wrong(`${field}.points`, 'criterion-points');
      const worth = number(points, `${field}.points`, 'criterion-points', amount => amount > 0 && amount <= 100 && lectureAnswers.isHundredths(amount));
      return node('li', read(text), { 'data-points': worth ?? '1' });
    });
    if (items.length) parts.push(part('rubric', items, {}, 'ul'));
    if (blank(form.solution)) wrong('solution', 'solution');
  }
  Object.assign(attrs, settingsOf(form, type, ''));
  if (type !== 'essay') {
    const attempts = number(form.attempts, 'attempts', 'attempts', amount => Number.isInteger(amount) && amount >= 1 && amount <= 20);
    if (attempts !== undefined) attrs['data-attempts'] = attempts;
    if (form.reveal !== 'done') attrs['data-reveal'] = form.reveal;
    const whole = amount => Number.isInteger(amount) && amount >= 0 && amount <= 100;
    const points = number(form.points, 'points', 'points', whole) ?? '1';
    if (points !== '1') attrs['data-weight'] = points;
    const penalty = number(form.penalty, 'penalty', 'penalty', whole) ?? '0';
    if (penalty !== '0') attrs['data-penalty'] = penalty;
    for (const [when, text] of Object.entries(form.feedback)) if (!blank(text) && !(['truefalse', 'algorithm'].includes(type) && when === 'partial')) parts.push(part('feedback', read(text), { 'data-when': when }));
    for (const hint of form.hints) if (!blank(hint)) parts.push(part('hint', read(hint)));
  }
  if (!blank(form.solution)) parts.push(part('solution', read(form.solution)));
  if (valued) {
    const names = form.parameters.map(({ name }) => name.trim());
    const unknown = cited.find(name => !names.includes(name));
    const texts = [['statement', form.statement], ['solution', form.solution], ...form.hints.map((text, index) => [`hints.${index}`, text]), ...Object.entries(form.feedback).map(([when, text]) => [`feedback.${when}`, text]),
      ...form.fields.map(({ label }, index) => [`fields.${index}.label`, label])];
    if (unknown !== undefined) wrong(texts.find(([, text]) => text.includes(`{${unknown}}`))[0], 'parameter-unknown', unknown);
  }
  return problem ?? { content: node('div', parts, attrs) };
}

/**
 * What asks for a look in a valid question: { code, detail }. 'exact': a number that has to be exact; 'unreached': an answer that another
 * one, before it, already takes; 'bare': nothing explains a mistake.
 */
export function lectureQuestionNotices(content) {
  const data = lectureAnswers.read(content);
  const found = [];
  const add = (code, detail = '') => { if (!found.some(item => item.code === code && item.detail === detail)) found.push({ code, detail }); };
  for (const { name, absolute, relative } of data.type === 'calculated' ? data.gaps : data.outputs ?? []) if (!absolute && !relative) add('exact', name);
  for (const owner of data.type === 'cloze' ? data.gaps : [data]) {
    const { type, answers } = owner;
    if (type !== 'numeric' && type !== 'short') continue;
    const width = ({ value, absolute, relative }) => Math.max(absolute, relative * Math.abs(value));
    answers.forEach((answer, index) => {
      if (type === 'numeric' && answer.grade > 0 && !width(answer)) add('exact', String(answer.value));
      const covered = answers.slice(0, index).some(other => type === 'numeric'
        ? [-1, 1].every(side => lectureAnswers.acceptsNumber(answer.value + side * width(answer), other))
        // A pattern can have more answers than the ones of the other: only the same one is sure.
        : other.value === answer.value || (!/(?<!\\)\*/.test(answer.value) && lectureAnswers.acceptsText(answer.value.replaceAll('\\*', '*'), other.value, owner.matchCase)));
      if (covered) add('unreached', String(answer.value));
    });
  }
  const comments = [...Object.values(data.feedback), ...[data, ...(data.gaps ?? [])].flatMap(({ options = [], answers = [] }) => [...options, ...answers].map(({ feedback }) => feedback))];
  if (!data.solution && !comments.some(Boolean)) add('bare');
  return found;
}
