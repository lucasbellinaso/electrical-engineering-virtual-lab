import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { LECTURE_VERSION, LectureFormatError, serializeLecture, validateLecture } from '../assets/js/lecture/document.js';
import { lectureEquations } from '../assets/js/lecture/math.js';
import { duplicateLectureSlide } from '../assets/js/lecture/objects.js';
import { createLectureAnswers, lectureAnswers, lectureAnswersSource } from '../assets/js/lecture/question-answers.js';
import { paintLectureFormat, pickLectureFormat } from '../assets/js/lecture/format-paint.js';
import { buildLecturePage } from '../assets/js/lecture/page.js';
import { identifyLecture, isLectureQuestion, LECTURE_QUESTION_TYPES, readLectureUnits } from '../assets/js/lecture/question.js';
import { createLectureQuestions, lectureQuestionsSource } from '../assets/js/lecture/question-view.js';

const node = (tag, children = [], attrs = {}) => ({ tag, attrs, children });
const p = (...children) => node('p', children);
const part = (name, children, attrs = {}, tag = 'div') => node(tag, children, { 'data-part': name, ...attrs });
const question = (type, children, attrs = {}) => node('div', [part('statement', [p('Enunciado.')]), ...children], { 'data-role': 'question', 'data-question': type, ...attrs });
const feedback = text => part('feedback', [p(text)]);
const option = (text, grade, ...more) => node('li', [p(text), ...more], grade === undefined ? {} : { 'data-grade': String(grade) });
const options = (...items) => part('options', items, {}, 'ol');
const answer = (attrs, ...more) => node('li', more, Object.fromEntries(Object.entries(attrs).map(([name, value]) => [`data-${name}`, String(value)])));
const answers = (...items) => part('answers', items, {}, 'ul');
const pairs = (...items) => part('pairs', items.flatMap(([left, right]) => [node('dt', left ? [p(left)] : []), node('dd', [p(right)])]), {}, 'dl');
const gapPart = (name, type, child, attrs = {}) => part('gap', [child], { 'data-name': name, 'data-gap-type': type, ...attrs });
const gap = name => node('span', [], { 'data-gap': name });
const lesson = (...contents) => ({ version: LECTURE_VERSION, lang: 'pt-BR', title: 'Questões', slides: [{ id: 'slide-1', title: 'Exercícios',
  objects: contents.map((content, index) => ({ id: `questao-${index + 1}`, content })) }] });
const cloze = (more = []) => {
  const content = question('cloze', [gapPart('tipo', 'choice', options(option('passa-baixas', 100), option('passa-altas'))),
    gapPart('ganho', 'numeric', answers(answer({ value: 20, tolerance: .5 })), { 'data-units': 'dB', 'data-weight': '3' }), ...more]);
  content.children[0].children = [p('Um filtro ', gap('tipo'), ' atenua ', gap('ganho'), '.')];
  return content;
};
const samples = {
  choice: () => question('choice', [options(option('Certa', 100), option('Errada', undefined, feedback('Não.'))), part('hint', [p('Pista.')]), part('solution', [p('Solução.')])], { 'data-shuffle': 'true', 'data-attempts': '3' }),
  truefalse: () => question('truefalse', [part('feedback', [p('Ops.')], { 'data-when': 'incorrect' })], { 'data-answer': 'false' }),
  numeric: () => question('numeric', [answers(answer({ value: 1591.55, 'relative-tolerance': .01 }), answer({ value: 10000, 'relative-tolerance': .01, grade: 0 }, feedback('Em rad/s.')))], { 'data-units': 'Hz=1 kHz=0.001' }),
  short: () => question('short', [answers(answer({ value: 'capacitor' }), answer({ value: 'condens*' }), answer({ value: '*', grade: 0 }, feedback('Leia de novo.')))]),
  matching: () => question('matching', [pairs(['Capacitância', 'farad'], ['Indutância', 'henry'], ['', 'tesla'])]),
  essay: () => question('essay', [part('solution', [p('Resposta comentada.')])], { 'data-lines': '6' }),
  cloze,
};
const refuses = (content, path, message) => assert.throws(() => validateLecture(lesson(content)), error => {
  assert.ok(error instanceof LectureFormatError, String(error));
  assert.equal(error.code, 'invalid-question');
  assert.equal(error.path, `aula.slides[0].objects[0]${path}`);
  assert.match(error.message, message);
  return true;
});
const read = content => { validateLecture(lesson(content)); return lectureAnswers.read(content); };
const state = (content, given) => lectureAnswers.check(read(content), given).state;

test('L11b aceita os sete tipos e os grava sem mudar o modelo', () => {
  assert.deepEqual(Object.keys(samples), LECTURE_QUESTION_TYPES.filter(type => !type.startsWith('calculated') && type !== 'algorithm'));
  const data = lesson(...Object.values(samples).map(sample => sample()));
  const before = structuredClone(data);
  const html = serializeLecture(data);
  assert.deepEqual(data, before);
  assert.ok(data.slides[0].objects.every(({ content }) => isLectureQuestion(content)));
  assert.match(html, /<div data-attempts="3" data-question="choice" data-role="question" data-shuffle="true" id="questao-1">\n {6}<div data-part="statement">\n/);
});

test('L11b esconde no arquivo o gabarito, e só o elemento mais externo', () => {
  const html = serializeLecture(lesson(...Object.values(samples).map(sample => sample())));
  for (const [, tag] of html.matchAll(/(<[a-z]+ [^>]*data-part="(?:answers|pairs|gap|hint|solution)"[^>]*>)/g)) assert.match(tag, /data-part="answers"|\shidden>$/);
  assert.match(html, /<ul data-part="answers" hidden>\n +<li data-relative-tolerance="0.01" data-value="1591.55"><\/li>/);
  // The comment of an option that the student sees is hidden by itself; the one of a hidden answer is not.
  assert.match(html, /<p>Errada<\/p>\n +<div data-part="feedback" hidden>/);
  assert.match(html, /data-value="10000">\n +<div data-part="feedback">/);
  assert.match(html, /<div data-gap-type="choice" data-name="tipo" data-part="gap" hidden>\n +<ol data-part="options">/);
  assert.doesNotMatch(html, /data-part="(?:statement|options)" hidden/);
  assert.match(html, /<p>Um filtro <span data-gap="tipo"><\/span> atenua <span data-gap="ganho"><\/span>\.<\/p>/);
});

test('L11b aceita equações, imagens e código em cada texto, e acha as equações para desenhar', () => {
  const image = node('img', [], { alt: 'Circuito', src: 'data:image/png;base64,AAAA' });
  const math = latex => p(node('code', [latex], { 'data-math': 'inline' }));
  const content = question('choice', [options(node('li', [image, math('a')], { 'data-grade': '100' }), node('li', [node('pre', [node('code', ['x = 1'])]), part('feedback', [math('b')])])),
    part('hint', [math('c')]), part('solution', [node('figure', [image, node('figcaption', ['Curva'])]), math('d')])]);
  content.children[0].children.push(p(node('code', ['e'], { 'data-math': 'display', id: 'eq-1', 'data-number': '' })), node('ul', [node('li', ['item'])]));
  const data = validateLecture(lesson(content));
  assert.deepEqual(lectureEquations(data).map(({ latex }) => latex), ['e', 'a', 'b', 'c', 'd']);
  // A copy of the slide has equations of its own.
  duplicateLectureSlide(data, 'slide-1');
  validateLecture(data);
});

test('L11b recusa questões incompletas ou incoerentes, com o caminho', () => {
  const wrong = (type, change) => { const content = samples[type](); change(content); return content; };
  refuses(wrong('choice', content => { content.attrs['data-question'] = 'outra'; }), '.data-question', /Tipo de questão desconhecido/);
  refuses(wrong('choice', content => { content.children.shift(); }), '.children[0]', /statement/);
  refuses(wrong('choice', content => { content.children.push(part('statement', [p('Outro')])); }), '.children[4]', /única parte/);
  refuses(wrong('choice', content => { content.children = []; }), '', /statement/);
  refuses(wrong('choice', content => { content.children.splice(1, 1); }), '', /Falta a parte data-part="options"/);
  refuses(wrong('choice', content => { content.children.push(options(option('a', 100), option('b'))); }), '.children[4]', /único/);
  refuses(wrong('choice', content => { content.children[1].children[0].attrs = {}; }), '.children[1]', /alternativa certa/);
  refuses(wrong('choice', content => { content.children[1].children.pop(); }), '.children[1]', /2 a 20/);
  refuses(wrong('choice', content => { content.children[1].children[0].attrs['data-grade'] = '101'; }), '.children[1].children[0].data-grade', /-100 a 100/);
  refuses(wrong('choice', content => { content.children[1].children[1].children = ['solto']; }), '.children[1].children[1]', /texto solto/);
  refuses(wrong('choice', content => { content.children[1].children[1].children.reverse(); }), '.children[1].children[1].children[0]', /no fim dela/);
  refuses(wrong('choice', content => { content.attrs['data-multiple'] = 'true'; content.children[1].children[0].attrs['data-grade'] = '60'; }), '.children[1]', /somam 100/);
  refuses(wrong('choice', content => { content.attrs['data-shuffle'] = 'sim'; }), '.data-shuffle', /"true"/);
  refuses(wrong('choice', content => { content.attrs['data-attempts'] = '0'; }), '.data-attempts', /1 a 20/);
  refuses(wrong('choice', content => { content.attrs['data-reveal'] = 'sempre'; }), '.data-reveal', /done, check/);
  refuses(wrong('choice', content => { content.attrs['data-units'] = 'Hz'; }), '.data-units', /não aceito/);
  refuses(wrong('choice', content => { content.children.push(part('hint', [p(node('code', ['x'], { 'data-math': 'display', id: 'eq-9' }))])); }), '.children[4].children[0].children[0]', /só o enunciado/);
  refuses(wrong('choice', content => { content.children.push(part('hint', [p('x')], { hidden: '' })); }), '.children[4].hidden', /não aceito/);
  refuses(wrong('truefalse', content => { delete content.attrs['data-answer']; }), '.data-answer', /true/);
  refuses(wrong('truefalse', content => { content.children[1].attrs['data-when'] = 'partial'; }), '.children[1].data-when', /correct, incorrect/);
  refuses(wrong('truefalse', content => { content.children.push(content.children[1]); }), '.children[2]', /único comentário/);
  for (const value of ['1,5', 'abc', '1e999', '']) refuses(wrong('numeric', content => { content.children[1].children[0].attrs['data-value'] = value; }), '.children[1].children[0].data-value', /ponto decimal/);
  refuses(wrong('numeric', content => { content.children[1].children[0].attrs['data-tolerance'] = '-1'; }), '.children[1].children[0].data-tolerance', /zero ou maior/);
  refuses(wrong('numeric', content => { content.children[1].children[0].attrs['data-grade'] = '50'; }), '.children[1]', /vale 100/);
  refuses(wrong('numeric', content => { content.children[1].children[0].children = [p('x')]; }), '.children[1].children[0]', /só o seu comentário/);
  for (const units of ['Hz=2', 'Hz kHz', 'Hz Hz=2', 'Hz kHz=0', 'Hz  kHz=0.001', '']) refuses(wrong('numeric', content => { content.attrs['data-units'] = units; }), '.data-units', /unidades diferentes/);
  refuses(wrong('short', content => { content.children[1].children[0].attrs['data-value'] = ' '; }), '.children[1].children[0].data-value', /200 caracteres/);
  refuses(wrong('matching', content => { content.children[1].children[0].children = []; }), '.children[1]', /dois pares/);
  refuses(wrong('matching', content => { content.children[1].children.pop(); }), '.children[1]', /dt seguido de um dd/);
  refuses(question('matching', [pairs(['a', 'x'], ['b', 'x'])]), '.children[1]', /itens diferentes/);
  refuses(wrong('essay', content => { content.children.pop(); }), '', /dissertativa precisa/);
  refuses(wrong('essay', content => { content.attrs['data-attempts'] = '2'; }), '.data-attempts', /não aceito/);
  refuses(wrong('essay', content => { content.children.push(part('hint', [p('x')])); }), '.children[2]', /Parte não aceita/);
  refuses(cloze([gapPart('outra', 'short', answers(answer({ value: 'x' })))]), '', /A lacuna outra precisa/);
  refuses(cloze([gapPart('tipo', 'short', answers(answer({ value: 'x' })))]), '', /repetida: tipo/);
  refuses(cloze([gapPart('Outra', 'short', answers(answer({ value: 'x' })))]), '.children[3].data-name', /minúsculas/);
  refuses(cloze([gapPart('outra', 'essay', answers(answer({ value: 'x' })))]), '.children[3].data-gap-type', /choice, numeric, short/);
  refuses(wrong('cloze', content => { content.children[2].children = [options(option('a', 100), option('b'))]; }), '.children[2]', /data-part="answers"/);
  refuses(wrong('cloze', content => { content.children[0].children = [p('Sem lacuna.')]; }), '', /1 a 30 lacunas/);
  refuses(wrong('cloze', content => { content.children[0].children[0].children[1].children = ['x']; }), '.children[0].children[0].children[1]', /span vazio/);
  // Outside of a statement of this type, a gap means nothing.
  refuses(wrong('choice', content => { content.children[0].children.push(p(gap('a'))); }), '.children[0].children[1].children[0]', /span vazio/);
  refuses(node('div', [p(gap('a'))], { 'data-role': 'text' }), '.children[0].children[0]', /span vazio/);
});

test('L11b uma questão aparece inteira, em um clique', () => {
  const data = lesson(samples.short());
  data.slides[0].objects[0].appear = 'object';
  assert.match(serializeLecture(data), /data-appear="object"/);
  data.slides[0].objects[0].appear = 'items';
  assert.throws(() => validateLecture(data), { code: 'invalid-appear' });
});

test('L11b lê as unidades no sentido do Moodle', () => {
  assert.deepEqual(readLectureUnits('Hz kHz=0.001 MHz=1e-6'), [{ name: 'Hz', factor: 1 }, { name: 'kHz', factor: .001 }, { name: 'MHz', factor: 1e-6 }]);
  assert.deepEqual(readLectureUnits('m/s=1'), [{ name: 'm/s', factor: 1 }]);
});

test('L11b lê o número do aluno com vírgula ou ponto, e recusa o que é ambíguo', () => {
  const values = { '1,6': 1.6, '1.6': 1.6, ' +1600 ': 1600, '1.600': 1.6, '-3,5': -3.5, '−3,5': -3.5, ',5': .5, '5,': 5, '1,6e3': 1600, '1.6E-3': .0016, '1,6x10^3': 1600, '1,6 × 10^3': 1600, '1,6*10^-3': .0016, '-0': 0, '0e5': 0 };
  for (const [text, value] of Object.entries(values)) assert.deepEqual(lectureAnswers.readNumber(text), { value }, text);
  for (const [text, problem] of Object.entries({ '': 'empty', '  ': 'empty', '1.600,5': 'separators', '1,000,000': 'separators', '1/2': 'format', '2pi': 'format', '1 600': 'format', '1e': 'format', '.': 'format', 'Infinity': 'format', '0x10': 'format', '1e999': 'range', '1e-999': 'range' })) {
    assert.deepEqual(lectureAnswers.readNumber(text), { problem }, text);
  }
});

test('L11b aceita o valor no limite da tolerância, apesar do arredondamento, e recusa além dele', () => {
  const { acceptsNumber } = lectureAnswers;
  assert.ok(Math.abs(1.01 - 1) > .01);
  assert.ok(acceptsNumber(1.01, { value: 1, absolute: .01 }));
  for (const value of [1, .1, 1.6, 1591.549, 220, .0047, -3.3, 1e-9, 1e9]) for (const relative of [.001, .01, .02, .05]) for (const side of [1, -1]) {
    assert.ok(acceptsNumber(Number((value * (1 + side * relative)).toPrecision(12)), { value, relative }), `${value} ${relative}`);
    assert.ok(!acceptsNumber(value * (1 + side * relative * 1.000001), { value, relative }), `além de ${value} ${relative}`);
  }
  assert.ok(acceptsNumber(1e-6, { value: 0, absolute: 1e-6, relative: .01 }));
  assert.ok(!acceptsNumber(1.1e-6, { value: 0, absolute: 1e-6, relative: .01 }));
  assert.ok(acceptsNumber(.1 + .2, { value: .3 }));
  assert.ok(!acceptsNumber(1, { value: 0, relative: .5 }));
});

test('L11b números extremos não viram zero nem infinito na conferência', () => {
  const { acceptsNumber } = lectureAnswers;
  assert.ok(!acceptsNumber(-1e308, { value: 1e308, relative: 1.8 }));
  assert.ok(!acceptsNumber(1.7e308, { value: -1.7e308, absolute: 1.7e308 }));
  assert.ok(acceptsNumber(-1e308, { value: 1e308, relative: 2 }));
  assert.ok(acceptsNumber(1.01e308, { value: 1e308, relative: .01 }) && !acceptsNumber(1.02e308, { value: 1e308, relative: .01 }));
  assert.ok(acceptsNumber(Number.MAX_VALUE, { value: Number.MAX_VALUE }) && !acceptsNumber(-Number.MAX_VALUE, { value: Number.MAX_VALUE }));
  assert.ok(acceptsNumber(5e-324, { value: 5e-324 }) && !acceptsNumber(1e-323, { value: 5e-324 }) && !acceptsNumber(-5e-324, { value: 5e-324 }) && !acceptsNumber(5e-324, { value: 0 }));
  const check = (units, value, text, unit = 1) => lectureAnswers.check(read(question('numeric', [answers(answer({ value }))], { 'data-units': units })), { text, unit });
  assert.deepEqual(check('x y=1e308', 0, '1e-100'), { state: 'unreadable', grade: 0, problem: 'range' });
  assert.deepEqual(check('x y=1e-308', 1, '1e10'), { state: 'unreadable', grade: 0, problem: 'range' });
  assert.equal(check('x y=1e308', 0, '0').state, 'correct');
  assert.equal(check('x y=1e308', '1e-300', '1e8').state, 'correct');
  for (const value of ['1e-999', '-0.1e-400', '1e999']) refuses(question('numeric', [answers(answer({ value }))]), '.children[1].children[0].data-value', /ponto decimal/);
  refuses(question('numeric', [answers(answer({ value: 1, tolerance: '1e-999' }))]), '.children[1].children[0].data-tolerance', /zero ou maior/);
  refuses(question('numeric', [answers(answer({ value: 1 }))], { 'data-units': 'x y=1e-999' }), '.data-units', /unidades diferentes/);
  for (const value of ['0', '0.0', '0e5', '-0', '5e-324']) read(question('numeric', [answers(answer({ value }))]));
});

test('L11b uma lacuna pode ter o nome de algo que todo objeto tem', () => {
  const content = question('cloze', [gapPart('constructor', 'short', answers(answer({ value: 'x' })))]);
  content.children[0].children = [p(gap('constructor'))];
  assert.equal(state(content, {}), 'empty');
  assert.equal(state(content, { constructor: 'x' }), 'correct');
});

test('L11b confere a numérica com unidade e com o erro comum', () => {
  const content = samples.numeric();
  const check = (text, unit) => lectureAnswers.check(read(content), { text, unit });
  assert.deepEqual(check('1,6', 1), { state: 'correct', grade: 100, value: 1.6, chosen: [0] });
  assert.deepEqual(check('10000', 0), { state: 'incorrect', grade: 0, value: 10000, chosen: [1] });
  assert.deepEqual(check('1600', 1), { state: 'incorrect', grade: 0, value: 1600, chosen: [] });
  assert.deepEqual(check('', 0), { state: 'empty', grade: 0, problem: 'empty' });
  assert.deepEqual(check('1.600,0', 0), { state: 'unreadable', grade: 0, problem: 'separators' });
  assert.equal(lectureAnswers.check(read(question('numeric', [answers(answer({ value: 2 }))])), { text: '2' }).state, 'correct');
});

test('L11b confere uma ou várias alternativas, sem premiar quem marca tudo', () => {
  assert.equal(state(samples.choice(), 0), 'correct');
  assert.equal(state(samples.choice(), 1), 'incorrect');
  for (const empty of [null, undefined, [], 9]) assert.equal(state(samples.choice(), empty), 'empty');
  assert.equal(state(question('choice', [options(option('a', 100), option('b', 50), option('c', -50))]), 1), 'partial');
  assert.equal(state(question('choice', [options(option('a', 100), option('b', 50), option('c', -50))]), 2), 'incorrect');
  const several = question('choice', [options(option('a', 33.33333), option('b', 33.33333), option('c', 33.33333), option('d'), option('e', -100))], { 'data-multiple': 'true' });
  const check = (...given) => { const { state: found, grade } = lectureAnswers.check(read(several), given); return [found, Math.round(grade)]; };
  assert.deepEqual(check(2, 0, 1), ['correct', 100]);
  assert.deepEqual(check(0, 1), ['partial', 67]);
  assert.deepEqual(check(0, 1, 2, 3), ['partial', 99]);
  assert.deepEqual(check(0, 1, 2, 3, 4), ['incorrect', 0]);
  assert.deepEqual(check(0, 0), ['partial', 33]);
});

test('L11b confere verdadeiro ou falso e dissertativa', () => {
  assert.equal(state(samples.truefalse(), false), 'correct');
  assert.equal(state(samples.truefalse(), true), 'incorrect');
  assert.equal(state(samples.truefalse(), null), 'empty');
  assert.equal(state(samples.essay(), 'Porque sim.'), 'open');
  assert.equal(state(samples.essay(), ' '), 'empty');
});

test('L11b confere a resposta curta: espaços, caixa, acentos e curinga', () => {
  assert.equal(state(samples.short(), '  CAPACITOR '), 'correct');
  assert.equal(state(samples.short(), 'condensador'), 'correct');
  assert.deepEqual(lectureAnswers.check(read(samples.short()), 'indutor'), { state: 'incorrect', grade: 0, chosen: [2] });
  assert.equal(state(samples.short(), ' '), 'empty');
  const { acceptsText } = lectureAnswers;
  assert.ok(!acceptsText('Ohm', 'ohm', true));
  assert.ok(!acceptsText('tensao', 'tensão'));
  assert.ok(acceptsText('tensa\u0303o', 'tensão'));
  assert.ok(acceptsText('lei  de   ohm', 'Lei de Ohm'));
  assert.ok(acceptsText('d’água', "d'água"));
  assert.ok(acceptsText('a*b', 'a\\*b') && !acceptsText('axb', 'a\\*b'));
  assert.ok(acceptsText('filtro passa-baixas RC', '*passa*baixa*') && !acceptsText('baixa passa', '*passa*baixa*'));
  assert.ok(acceptsText('aba', 'a*a') && !acceptsText('a', 'a*a') && !acceptsText('ab', 'ab*b'));
  assert.ok(acceptsText('1+1 (x)', '1+1 (*)'));
  const start = performance.now();
  assert.ok(!acceptsText('a'.repeat(50000), '*a'.repeat(99) + '*b'));
  assert.ok(performance.now() - start < 1000);
});

test('L11b confere a associação, com itens iguais e itens a mais', () => {
  assert.equal(state(samples.matching(), [0, 1]), 'correct');
  assert.deepEqual(lectureAnswers.check(read(samples.matching()), [0, 2]), { state: 'partial', grade: 50, right: [true, false] });
  assert.equal(state(samples.matching(), [1, 0]), 'incorrect');
  assert.equal(state(samples.matching(), [0, null]), 'partial');
  for (const empty of [undefined, [], [null, null]]) assert.equal(state(samples.matching(), empty), 'empty');
  const same = question('matching', [pairs(['a', 'x'], ['b', 'x'], ['c', 'y'])]);
  assert.equal(state(same, [1, 0, 2]), 'correct');
  // An item without a pair can be anywhere in the list.
  assert.equal(state(question('matching', [pairs(['', 'z'], ['a', 'x'], ['b', 'y'])]), [1, 2]), 'correct');
});

test('L11b confere as lacunas com peso, e não gasta tentativa com número ilegível', () => {
  assert.equal(state(cloze(), { tipo: 0, ganho: { text: '20,04' } }), 'correct');
  const half = lectureAnswers.check(read(cloze()), { tipo: 1, ganho: { text: '20' } });
  assert.deepEqual([half.state, half.grade, half.gaps.tipo.state, half.gaps.ganho.state], ['partial', 75, 'incorrect', 'correct']);
  assert.equal(lectureAnswers.check(read(cloze()), { tipo: 0 }).grade, 25);
  assert.equal(state(cloze(), { tipo: 0, ganho: { text: 'vinte' } }), 'unreadable');
  assert.equal(state(cloze(), {}), 'empty');
  assert.equal(state(cloze(), undefined), 'empty');
});

test('L11b lê a questão como dados, com os valores que faltam', () => {
  const data = read(samples.choice());
  assert.deepEqual([data.type, data.attempts, data.reveal, data.shuffle, data.multiple, data.hints.length], ['choice', 3, 'done', true, false, 1]);
  assert.deepEqual(data.options[1], { content: [p('Errada')], grade: 0, feedback: [p('Não.')] });
  assert.deepEqual([read(samples.numeric()).attempts, read(samples.numeric()).solution, read(samples.essay()).lines], [Infinity, null, 6]);
});

test('L11b a conferência funciona só com o próprio texto, como irá na aula salva', () => {
  const source = lectureAnswersSource();
  assert.doesNotMatch(source, /<\/script|<!--/i);
  const alone = new Function(`return ${source}`)();
  assert.deepEqual(Object.keys(alone), Object.keys(createLectureAnswers()));
  assert.equal(alone.check(alone.read(cloze()), { tipo: 0, ganho: { text: '20' } }).state, 'correct');
});

test('L11c grava o identificador da aula, e só o cria quando há uma questão', () => {
  const data = lesson(samples.short());
  assert.doesNotMatch(serializeLecture(data), /data-lesson-id/);
  identifyLecture(data);
  assert.match(data.lessonId, /^[0-9a-f]{32}$/);
  const { lessonId } = data;
  identifyLecture(data);
  assert.equal(data.lessonId, lessonId);
  assert.match(serializeLecture(data), new RegExp(`<main data-eevl-lecture-version="1" data-lesson-id="${lessonId}" lang="pt-BR">`));
  const plain = lesson(node('div', [p('Texto')], { 'data-role': 'text' }));
  identifyLecture(plain);
  assert.equal(plain.lessonId, undefined);
  assert.match(serializeLecture(plain), /<main data-eevl-lecture-version="1" lang="pt-BR">/);
  for (const wrong of ['', 'AB'.repeat(16), 7]) assert.throws(() => validateLecture({ ...lesson(samples.short()), lessonId: wrong }), { code: 'invalid-id' });
});

test('L11c a tela das questões só vai na aula que tem questões, e cabe em um script', () => {
  const quiet = buildLecturePage(lesson(node('div', [p('Texto')], { 'data-role': 'text' })));
  const asking = buildLecturePage(lesson(samples.short()));
  assert.doesNotMatch(quiet, /Ver resposta comentada/);
  assert.match(asking, /Ver resposta comentada/);
  assert.doesNotMatch(lectureQuestionsSource(), /<\/script|<!--/i);
  assert.equal(typeof new Function(`return ${lectureQuestionsSource()}`)(), 'function');
});

test('L11c a tela das questões tem os mesmos textos nos três idiomas', () => {
  const [, block] = /const TEXTS = (\{[^]*?\n  \});/.exec(String(createLectureQuestions));
  const texts = new Function(`return ${block}`)();
  assert.deepEqual(Object.keys(texts), ['pt', 'en', 'es']);
  for (const lang of ['en', 'es']) {
    assert.deepEqual(Object.keys(texts[lang]), Object.keys(texts.pt));
    assert.deepEqual(Object.keys(texts[lang].marks), Object.keys(texts.pt.marks));
    for (const [key, text] of Object.entries(texts[lang]).filter(([, value]) => typeof value === 'string')) assert.equal(text.includes('{n}'), texts.pt[key].includes('{n}'), `${lang} ${key}`);
  }
});

test('L11c o pincel de formatação não passa por uma questão', () => {
  assert.equal(pickLectureFormat(samples.short()), null);
  const content = samples.short();
  paintLectureFormat(content, { shape: null, text: { font: 'georgia', size: '24', color: null, align: 'center', box: { spacing: '2', valign: 'middle' } } });
  assert.deepEqual(content, samples.short());
});

test('L11c o guia para IA tem um exemplo de cada tipo', () => {
  const guide = readFileSync(new URL('../docs/EEVL-LECTURE-AI.md', import.meta.url), 'utf8');
  assert.deepEqual([...new Set([...guide.matchAll(/data-question="([a-z-]+)"/g)].map(([, type]) => type))].sort(), [...LECTURE_QUESTION_TYPES].sort());
});

const criterion = (points, ...children) => node('li', children.length ? children : [p('Cita o aliasing.')], points === undefined ? {} : { 'data-points': points });
const rated = (...items) => question('essay', [part('rubric', items, {}, 'ul'), part('solution', [p('Resposta.')])]);

test('an essay can have a rubric, and another type cannot', () => {
  const content = rated(criterion('4'), criterion('2.5', p('Usa ', node('strong', ['o teorema']))));
  const saved = serializeLecture(lesson(content));
  assert.match(saved, /<ul data-part="rubric">\s*<li data-points="4">/, 'The student sees it from the start.');
  const refused = (change, path, message) => { const wrong = structuredClone(content); change(wrong); assert.throws(() => validateLecture(lesson(wrong)), error => error instanceof LectureFormatError && error.path.endsWith(path) && message.test(error.message), path); };
  for (const points of ['0', '-1', '100.01', '1,5', '1.555', '1e1', '']) refused(wrong => { wrong.children[1].children[0].attrs['data-points'] = points; }, '.data-points', /pontos do critério/);
  refused(wrong => { delete wrong.children[1].children[0].attrs['data-points']; }, '.data-points', /pontos do critério/);
  refused(wrong => { wrong.children[1].children[0].children = ['solto']; }, '.children[0]', /blocos/);
  refused(wrong => { wrong.children[1].children = []; }, '.children[1]', /de 1 a 20/);
  refused(wrong => { wrong.children[1].children = Array.from({ length: 21 }, () => criterion('1')); }, '.children[1]', /de 1 a 20/);
  refused(wrong => { wrong.children.splice(1, 0, structuredClone(wrong.children[1])); }, '.children[2]', /única rubrica/);
  refused(wrong => { wrong.children[1].children[0].attrs['data-grade'] = '1'; }, '.data-grade', /não aceito/);
  const other = samples.short(); other.children.push(part('rubric', [criterion('1')], {}, 'ul'));
  assert.throws(() => validateLecture(lesson(other)), /Parte não aceita/);
});

test('the points of a rubric: pending is not zero, and what is out of the limits does not count', () => {
  const { read, rate } = lectureAnswers;
  const { rubric, weight } = read(rated(criterion('0.1'), criterion('0.2'), criterion('4')));
  assert.equal(weight, null, 'The points are not a grade of the lesson.');
  assert.deepEqual(rate(rubric, null), { total: 4.3, given: 0, pending: 3, problems: [null, null, null] });
  assert.deepEqual(rate(rubric, ['0', '', ' ']), { total: 4.3, given: 0, pending: 2, problems: [null, null, null] });
  assert.deepEqual(rate(rubric, ['0,1', '0.2', '0']), { total: 4.3, given: .3, pending: 0, problems: [null, null, null] });
  assert.deepEqual(rate(rubric, ['0,2', '-1', 'quatro']), { total: 4.3, given: 0, pending: 3, problems: ['over', 'over', 'points'] });
  assert.equal(read(samples.essay()).rubric, null);
});

test('the points of a student have up to two decimal places, and nothing is rounded', () => {
  const { read, rate, isHundredths } = lectureAnswers;
  const { rubric } = read(rated(criterion('2.5')));
  const one = text => { const { given, pending, problems: [problem] } = rate(rubric, [text]); return [given, pending, problem]; };
  for (const [text, value] of [['0,01', .01], ['0.01', .01], ['1,25', 1.25], ['1.25', 1.25], ['2,49', 2.49], ['2,5', 2.5], ['2.50', 2.5], ['1,500', 1.5], ['125e-2', 1.25], ['0,00', 0]]) assert.deepEqual(one(text), [value, 0, null], text);
  for (const text of ['0,004', '0.004', '0,005', '1,005', '1.005', '1,255', '2,499', '1e-3']) assert.deepEqual(one(text), [0, 1, 'places'], text);
  for (const text of ['2,51', '2.501', '2,505', '-0,001']) assert.deepEqual(one(text), [0, 1, 'over'], text);
  // Every value that fits is accepted as it is read, with the comma and with the point.
  for (let hundredths = 0; hundredths <= 10000; hundredths += 1) {
    const text = (hundredths / 100).toFixed(2);
    assert.ok(isHundredths(Number(text)) && !isHundredths(Number(`${text}5`)), text);
  }
});
