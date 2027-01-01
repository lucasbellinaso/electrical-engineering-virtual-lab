import assert from 'node:assert/strict';
import { test } from 'node:test';
import { LECTURE_VERSION, validateLecture } from '../assets/js/lecture/document.js';
import { emptyLectureForm, emptyLectureGap, keepLectureBlock, lectureFormOf, lectureGapNames, lectureQuestionNotices, lectureQuestionOf } from '../assets/js/lecture/question-form.js';
import { LECTURE_QUESTION_TYPES } from '../assets/js/lecture/question.js';

const node = (tag, children = [], attrs = {}) => ({ tag, attrs, children });
const p = (...children) => node('p', children);
const math = (latex, mode = 'inline') => node('code', [latex], { 'data-math': mode });
const part = (name, children, attrs = {}, tag = 'div') => node(tag, children, { 'data-part': name, ...attrs });
const feedback = text => part('feedback', [p(text)]);
const image = node('img', [], { alt: 'Curva [1]', src: 'data:image/png;base64,AAAA' });
const question = (type, children, attrs = {}, statement = [p('Enunciado.')]) => node('div', [part('statement', statement), ...children], { 'data-role': 'question', 'data-question': type, ...attrs });
const valid = content => validateLecture({ version: LECTURE_VERSION, lang: 'pt-BR', title: 'T', slides: [{ id: 's', title: 'S', objects: [{ id: 'q', content }] }] });
const same = (one, other) => {
  // The order of the attributes does not matter.
  const sorted = item => typeof item === 'string' ? item : { tag: item.tag, attrs: Object.fromEntries(Object.entries(item.attrs).sort()), children: item.children.map(sorted) };
  assert.deepEqual(sorted(one), sorted(other));
};
const back = content => {
  valid(content);
  for (const comma of [false, true]) {
    const result = lectureQuestionOf(lectureFormOf(content, { comma }));
    assert.deepEqual([result.field, result.code], [undefined, undefined]);
    same(result.content, content);
    valid(result.content);
  }
  return lectureFormOf(content, { comma: true });
};
const li = (children, attrs = {}) => node('li', children, attrs);

test('L11d os campos devolvem a mesma questão, em cada tipo', () => {
  const choice = back(question('choice', [part('options', [li([p('Certa')], { 'data-grade': '100' }), li([p('Errada'), feedback('Não.')])], {}, 'ol'), part('hint', [p('Pista.')]), part('hint', [p('Outra.')]), part('solution', [p('Fim.')])],
    { 'data-shuffle': 'true', 'data-attempts': '3', 'data-reveal': 'never', 'data-title': 'Nome', 'data-size': '24' }));
  assert.deepEqual([choice.graded, choice.options[0].right, choice.options[1].feedback, choice.hints, choice.attempts], [false, true, 'Não.', ['Pista.', 'Outra.'], '3']);
  const several = back(question('choice', [part('options', ['33.33333', '33.33333', '33.33333', null].map((grade, index) => li([p(`Item ${index}`)], grade ? { 'data-grade': grade } : {})), {}, 'ol'),
    part('feedback', [p('Quase.')], { 'data-when': 'partial' })], { 'data-multiple': 'true' }));
  assert.deepEqual([several.graded, several.options.map(({ right }) => right), several.feedback.partial], [false, [true, true, true, false], 'Quase.']);
  const graded = back(question('choice', [part('options', [li([p('a')], { 'data-grade': '100' }), li([p('b')], { 'data-grade': '50' }), li([p('c')], { 'data-grade': '-33.5' })], {}, 'ol')]));
  assert.deepEqual([graded.graded, graded.options.map(({ grade }) => grade)], [true, ['100', '50', '-33,5']]);
  back(question('truefalse', [part('feedback', [p('Ops.')], { 'data-when': 'incorrect' })], { 'data-answer': 'false' }));
  const numeric = back(question('numeric', [part('answers', [li([], { 'data-value': '1591.55', 'data-relative-tolerance': '0.01' }), li([], { 'data-value': '-2.5', 'data-tolerance': '0.1', 'data-grade': '50' }),
    li([feedback('Em rad/s.')], { 'data-value': '10000', 'data-relative-tolerance': '0.02', 'data-grade': '0' })], {}, 'ul')], { 'data-units': 'Hz kHz=0.001 rpm=60' }));
  assert.deepEqual(numeric.units, { main: 'Hz', others: [{ name: 'kHz', value: '1000' }, { name: 'rpm', value: '0,0166666666666667' }] });
  assert.deepEqual([numeric.answers[0].value, numeric.answers[0].percent, numeric.answers[1].tolerance], ['1591,55', '1', '0,1']);
  back(question('short', [part('answers', [li([], { 'data-value': 'a\\*b' }), li([feedback('Não.')], { 'data-value': '*', 'data-grade': '0' })], {}, 'ul')], { 'data-case': 'true' }));
  back(question('matching', [part('pairs', [node('dt', [p('a')]), node('dd', [p(math('x^2'))]), node('dt', [image]), node('dd', [p('b')]), node('dt'), node('dd', [p('c')])], {}, 'dl')], { 'data-shuffle': 'true' }));
  back(question('essay', [part('solution', [p('Resposta.')])], { 'data-lines': '8' }));
  const cloze = back(question('cloze', [
    part('gap', [part('options', [li([p('sim')], { 'data-grade': '100' }), li([p('não'), feedback('Ops.')])], {}, 'ol')], { 'data-name': 'tipo', 'data-gap-type': 'choice', 'data-shuffle': 'true' }),
    part('gap', [part('answers', [li([], { 'data-value': '20', 'data-tolerance': '0.5' })], {}, 'ul')], { 'data-name': 'ganho', 'data-gap-type': 'numeric', 'data-units': 'dB', 'data-weight': '2' }),
  ], {}, [p('Um ', node('strong', [node('span', [], { 'data-gap': 'tipo' })]), ' e ', math('[[a]]'), ' dá ', node('span', [], { 'data-gap': 'ganho' }), ', ou [[nada]].'), node('ul', [li(['fim'])])]));
  assert.equal(cloze.statement, 'Um **[[tipo]]** e $[[a]]$ dá [[ganho]], ou \\[\\[nada\\]\\].\n- fim');
  assert.deepEqual([cloze.gaps.tipo.type, cloze.gaps.ganho.weight], ['choice', '2']);
});

test('L11d os textos levam listas, equações, código e imagens, e nada se perde', () => {
  const figure = node('figure', [image, node('figcaption', ['Legenda'])]);
  const blocks = [node('h3', ['Título']), p('Com ', node('em', ['ênfase']), ' e ', math('a_1 < b')), p(math('x\n+ y', 'display')), node('ul', [li(['um', node('ul', [li(['dois'])])])]), image,
    node('pre', [node('code', ['a = 1\n\nb = "![x](imagem-1)"'])], { 'data-language': 'python' }), figure, p('![não é imagem](imagem-9)'), node('pre', [node('code', ['```\nx'])])];
  const form = back(question('essay', [part('solution', blocks)], {}, blocks));
  assert.match(form.statement, /^### Título\nCom \*ênfase\* e \$a_1 < b\$\n/);
  assert.match(form.statement, /\n!\[Curva  1 \]\(imagem-1\)\n```python\na = 1\n\nb = /);
  assert.deepEqual(Object.keys(form.kept), ['imagem-1', 'imagem-2', 'bloco-1', 'imagem-3', 'imagem-4', 'bloco-2']);
  // The description is changed in the text, and an image goes away with its line.
  form.solution = '![Outra](imagem-3)';
  const solution = lectureQuestionOf(form).content.children.at(-1).children;
  assert.deepEqual([solution.length, solution[0].attrs.alt], [1, 'Outra']);
  assert.equal(image.attrs.alt, 'Curva [1]');
  // Empty lines around are not paragraphs. One between two of them is.
  form.solution = '\n\nA\n\nB\n  \n';
  assert.deepEqual(lectureQuestionOf(form).content.children.at(-1).children, [p('A'), p(), p('B')]);
  const kept = {};
  assert.equal(keepLectureBlock(kept, { tag: 'img', attrs: { alt: '', src: 'a.png' }, children: [] }), '![](imagem-1)');
});

test('L11d um código guarda as suas linhas vazias, também as do fim', () => {
  for (const code of ['', 'x = 1;', 'x = 1;\n', 'x = 1;\n\n', '\n', '\n\nx = 1;\n  \n']) {
    const form = back(question('essay', [part('solution', [p('Antes'), node('pre', [node('code', [code])], { 'data-language': 'matlab' }), p('Depois')])]));
    form.title = 'Outro título';
    assert.deepEqual(lectureQuestionOf(form).content.children.at(-1).children[1].children[0].children, [code], JSON.stringify(code));
  }
});

test('L11d uma lacuna pode ter o nome de algo que todo objeto tem', () => {
  for (const name of ['constructor', 'valueof', 'tostring']) {
    const form = { ...emptyLectureForm('cloze'), statement: `Teste [[${name}]]` };
    const { field, code } = lectureQuestionOf(form);
    assert.deepEqual([field, code], [`gaps.${name}.answers.0.value`, 'answers']);
    form.gaps[name] = emptyLectureGap();
    form.gaps[name].answers[0].value = 'x';
    const { content } = lectureQuestionOf(form);
    assert.equal(back(content).gaps[name].answers[0].value, 'x');
  }
  // Also in a plain object, that a caller could give.
  assert.equal(lectureQuestionOf({ ...emptyLectureForm('cloze'), statement: '[[constructor]]', gaps: {} }).code, 'answers');
});

test('L11d uma questão nova diz o que falta, no campo certo', () => {
  const expected = { algorithm: ['statement', 'statement'], calculated: ['statement', 'statement'], 'calculated-choice': ['statement', 'statement'], choice: ['statement', 'statement'], truefalse: ['statement', 'statement'], numeric: ['statement', 'statement'], short: ['statement', 'statement'], matching: ['statement', 'statement'], essay: ['statement', 'statement'], cloze: ['statement', 'statement'] };
  const next = { algorithm: ['script', 'script-empty'], calculated: ['statement', 'parameter-unseen'], 'calculated-choice': ['statement', 'parameter-unseen'], choice: ['options.1.text', 'options'], truefalse: ['answer', 'truth'], numeric: ['answers.0.value', 'answers'], short: ['answers.0.value', 'answers'], matching: ['pairs.0.left', 'pairs'], essay: ['solution', 'solution'], cloze: ['statement', 'gaps'] };
  for (const type of LECTURE_QUESTION_TYPES) {
    const form = emptyLectureForm(type);
    const first = lectureQuestionOf(form);
    assert.deepEqual([first.field, first.code], expected[type]);
    const second = lectureQuestionOf({ ...form, statement: 'Pergunta?' });
    assert.deepEqual([second.field, second.code], next[type], type);
  }
});

test('L11d recusa cada engano com o seu campo, e aceita vírgula e linhas vazias', () => {
  const problem = (type, values) => { const { field, code } = lectureQuestionOf({ ...emptyLectureForm(type), statement: 'Pergunta?', ...values }); return [field, code]; };
  const option = (text, right = false, grade = '') => ({ text, right, grade, feedback: '' });
  const answer = values => ({ value: '', tolerance: '', percent: '', grade: '100', feedback: '', ...values });
  assert.deepEqual(problem('choice', { options: [option('a'), option('b')] }), ['options.0.right', 'right']);
  assert.deepEqual(problem('choice', { options: [option('a'), option('', true), option('b')] }), ['options.1.text', 'option']);
  assert.deepEqual(problem('choice', { graded: true, options: [option('a', false, '50'), option('b')] }), ['options.0.grade', 'hundred']);
  assert.deepEqual(problem('choice', { graded: true, multiple: true, options: [option('a', false, '50'), option('b', false, '20')] }), ['options.0.grade', 'sum']);
  assert.deepEqual(problem('choice', { graded: true, options: [option('a', false, '100'), option('b', false, '120')] }), ['options.1.grade', 'grade']);
  assert.deepEqual(problem('choice', { attempts: '0', options: [option('a', true), option('b')] }), ['attempts', 'attempts']);
  assert.deepEqual(problem('numeric', { answers: [answer({ value: 'dois' })] }), ['answers.0.value', 'number']);
  assert.deepEqual(problem('numeric', { answers: [answer({ value: '2', tolerance: '-1' })] }), ['answers.0.tolerance', 'tolerance']);
  assert.deepEqual(problem('numeric', { answers: [answer({ value: '2', grade: '0' })] }), ['answers.0.grade', 'hundred']);
  assert.deepEqual(problem('numeric', { answers: [answer({ value: '2' })], units: { main: '', others: [{ name: 'kHz', value: '1000' }] } }), ['units.main', 'unit']);
  assert.deepEqual(problem('numeric', { answers: [answer({ value: '2' })], units: { main: 'Hz', others: [{ name: 'k Hz', value: '1000' }] } }), ['units.others.0.name', 'unit-name']);
  assert.deepEqual(problem('numeric', { answers: [answer({ value: '2' })], units: { main: 'Hz', others: [{ name: 'kHz', value: '0' }] } }), ['units.others.0.value', 'unit-value']);
  assert.deepEqual(problem('matching', { pairs: [{ left: 'a', right: 'x' }, { left: 'b', right: '' }] }), ['pairs.1.right', 'pair']);
  assert.deepEqual(problem('matching', { pairs: [{ left: 'a', right: 'x' }, { left: 'b', right: 'x' }] }), ['pairs.1.right', 'same']);
  assert.deepEqual(problem('essay', { solution: 'x', lines: '1' }), ['lines', 'lines']);
  assert.deepEqual(problem('cloze', { statement: '[[a]] e [[a]]', gaps: { a: { ...emptyLectureGap(), answers: [answer({ value: 'x' })] } } }), ['statement', 'gap-twice']);
  assert.deepEqual(problem('cloze', { statement: '[[a]]' }), ['gaps.a.answers.0.value', 'answers']);
  assert.deepEqual(lectureGapNames('[[a]] \\[[b]] [[c-2]] [[a]] [[D]]'), ['a', 'c-2']);

  const { content } = lectureQuestionOf({ ...emptyLectureForm('numeric'), statement: 'Pergunta?', answers: [answer({ value: '1,5', percent: '2' }), answer({})], units: { main: ' Hz ', others: [{ name: 'kHz', value: '1000' }, { name: '', value: '' }] } });
  assert.equal(content.attrs['data-units'], 'Hz kHz=0.001');
  assert.deepEqual(content.children[1].children, [li([], { 'data-value': '1.5', 'data-relative-tolerance': '0.02' })]);
  valid(content);
});

test('L11d avisa o que convém olhar em uma questão válida', () => {
  const notices = content => { valid(content); return lectureQuestionNotices(content).map(({ code, detail }) => `${code} ${detail}`.trim()); };
  const numeric = (...items) => question('numeric', [part('answers', items.map(attrs => li([], attrs)), {}, 'ul'), part('solution', [p('x')])]);
  assert.deepEqual(notices(numeric({ 'data-value': '2' })), ['exact 2']);
  assert.deepEqual(notices(numeric({ 'data-value': '0', 'data-relative-tolerance': '0.1' })), ['exact 0']);
  assert.deepEqual(notices(numeric({ 'data-value': '10', 'data-tolerance': '1' }, { 'data-value': '10.5', 'data-tolerance': '0.2', 'data-grade': '50' })), ['unreached 10.5']);
  assert.deepEqual(notices(numeric({ 'data-value': '10', 'data-tolerance': '0.1' }, { 'data-value': '10', 'data-tolerance': '1', 'data-grade': '50' })), []);
  const short = (...items) => question('short', [part('answers', items.map(value => li([], { 'data-value': value })), {}, 'ul'), part('solution', [p('x')])]);
  assert.deepEqual(notices(short('capaci*', 'Capacitor')), ['unreached Capacitor']);
  assert.deepEqual(notices(short('capacitor', 'capaci*', 'a\\*b')), []);
  assert.deepEqual(notices(question('truefalse', [], { 'data-answer': 'true' })), ['bare']);
  assert.deepEqual(notices(question('truefalse', [part('feedback', [p('x')], { 'data-when': 'incorrect' })], { 'data-answer': 'true' })), []);
});

test('the criteria of an essay: there and back, and what is missing', () => {
  const rubric = part('rubric', [node('li', [p('Cita o ', node('strong', ['aliasing'])), node('ul', [node('li', ['um']), node('li', ['dois'])])], { 'data-points': '2.5' }), node('li', [p('Clareza')], { 'data-points': '1' })], {}, 'ul');
  const form = back(question('essay', [rubric, part('solution', [p('Resposta.')])]));
  assert.deepEqual(form.rubric.map(({ points }) => points), ['2,5', '1'], 'As the teacher writes them in Portuguese.');
  const base = { ...emptyLectureForm('essay'), statement: 'Explique.', solution: 'x' };
  const wrong = rows => { const { field, code } = lectureQuestionOf({ ...base, rubric: rows }); return [field, code]; };
  assert.deepEqual(wrong([{ text: 'a', points: '' }]), ['rubric.0.points', 'criterion-points']);
  assert.deepEqual(wrong([{ text: '', points: '' }, { text: '', points: '2' }]), ['rubric.1.text', 'criterion']);
  for (const points of ['0', '-1', '101', '1,234', 'x']) assert.deepEqual(wrong([{ text: 'a', points }]), ['rubric.0.points', 'criterion-points'], points);
  assert.deepEqual(wrong(Array.from({ length: 21 }, () => ({ text: 'a', points: '1' }))), ['rubric.20.text', 'criteria']);
  const { content } = lectureQuestionOf({ ...base, rubric: [{ text: '', points: '' }, { text: 'a', points: '1,50' }] });
  assert.deepEqual(content.children[1].children.map(({ attrs }) => attrs), [{ 'data-points': '1.5' }]);
  assert.equal(lectureQuestionOf({ ...base, rubric: [{ text: '', points: '' }] }).content.children.length, 2, 'Empty lines are not a rubric.');
});
