// The questions of a lesson as Moodle XML (assets/js/lecture/moodle-xml.js). What a real Moodle does with this file is
// scripts/benchmarks/lecture-moodle-xml/moodle.mjs; the window of the editor is scripts/check-lecture-moodle-xml-browser.mjs.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { lectureMoodleQuestions, lectureMoodleXml } from '../assets/js/lecture/moodle-xml.js';
import { messages } from '../experiments/lecture-l2/messages.js';
import { readLectureCalculated } from '../assets/js/lecture/moodle-calculated.js';
import { lectureMoodleFormula } from '../assets/js/lecture/moodle-formula.js';
import { createLectureScripts } from '../assets/js/lecture/script-run.js';
import { answers, CALCULATED, calculated, calculatedChoice, CALCULATED_NEAR, el, feedback, gap, item, lessonOf, math, NEAR, options, p, part, PNG, question, QUESTIONS, statement } from '../scripts/lib/lecture-moodle-questions.mjs';
import { LECTURE_ENGINE, withWorker } from '../scripts/lib/lecture-script-worker.mjs';

const convert = (...objects) => lectureMoodleQuestions(lessonOf(objects));
const one = (...args) => convert(question('q', ...args))[0];
const codes = ({ notes }, level) => notes.filter(note => note.level === level).map(({ code }) => code);
const decoded = xml => xml.replaceAll('&lt;', '<').replaceAll('&gt;', '>').replaceAll('&quot;', '"').replaceAll('&amp;', '&');
const all = lectureMoodleQuestions(lessonOf(QUESTIONS)), byId = Object.fromEntries(all.map(entry => [entry.id, entry]));
const image = src => el('img', { alt: 'x', src });

test('the questions of the trial go, and what Moodle grades in another way is said', () => {
  assert.deepEqual(all.map(({ id }) => id), QUESTIONS.map(({ id }) => id));
  assert.deepEqual(all.filter(({ level }) => level === 'none'), []);
  assert.deepEqual(Object.fromEntries(all.filter(({ level }) => level === 'near').map(entry => [entry.id, codes(entry, 'near')])), NEAR);
});

test('texts: equations with the number of the lesson, images as files, and signs of XML', () => {
  const { xml } = byId.uma;
  assert.match(decoded(xml), /\\\(\\frac\{1\}\{2\\pi RC\} &lt; 1\\\)/);
  assert.match(decoded(xml), /\\\[V = RI\\tag\{1\}\\\]/);
  assert.equal(xml.split(`<file name="imagem-1.png" path="/" encoding="base64">${PNG}</file>`).length, 3);
  assert.match(xml, /<defaultgrade>3<\/defaultgrade><penalty>0\.25<\/penalty>/);
  assert.match(xml, /<single>true<\/single><shuffleanswers>true<\/shuffleanswers>/);
  const written = decoded(convert(question('q', 'truefalse', { 'data-answer': 'true' }, statement(p('\\(a\\) e $$b$$ ', el('a', { href: '#s' }, 'aqui'), el('a', { href: 'https://a.b/?c=1&d=2' }, 'fora')))))[0].xml);
  assert.match(written, /\\<span><\/span>\(a\\\) e \$<span><\/span>\$b\$<span><\/span>\$ aqui<a href="https:\/\/a\.b\/\?c=1&amp;d=2">fora<\/a>/);
});

test('a question that Moodle cannot take says why, and has no XML', () => {
  const reasons = {
    grades: one('choice', {}, statement(), options(item({ 'data-grade': '100' }, p('a')), item({ 'data-grade': '37' }, p('b')))),
    'image-path': one('truefalse', { 'data-answer': 'true' }, statement(image('figuras/a.png'))),
    'gap-units': one('cloze', {}, statement(p(el('span', { 'data-gap': 'g' }))), gap('g', 'numeric', { 'data-units': 'V=1 mV=1000' }, answers(item({ 'data-value': '1' })))),
    'units-scale': one('numeric', { 'data-units': 'F=1 x=1.23456789012e-15' }, statement(), answers(item({ 'data-value': '1' }))),
    'pairs-rich': one('matching', {}, statement(), pairs([p('a'), p(math('x'))], [p('b'), p('y')])),
    'pairs-long': one('matching', {}, statement(), pairs([p('a'), p('x'.repeat(256))], [p('b'), p('y')])),
    'pairs-same': one('matching', {}, statement(), pairs([p('a'), p('x')], [p('b'), p(el('strong', {}, 'x'))])),
  };
  for (const [code, entry] of Object.entries(reasons)) assert.deepEqual([codes(entry, 'none'), entry.level, entry.xml], [[code], 'none', null], code);
  // The limits: what the reason says can go.
  assert.equal(one('matching', {}, statement(), pairs([p('a'), p('x'.repeat(255))], [p('b'), p('y')])).level, 'same');
  assert.throws(() => lectureMoodleXml({ title: 'A' }, Object.values(reasons)), /Nenhuma questão/);
});
function pairs(...list) { return el('dl', { 'data-part': 'pairs' }, ...list.flatMap(([left, right]) => [el('dt', {}, left), el('dd', {}, right)])); }

test('what does not go as it is, is said', () => {
  const noted = (...args) => codes(one(...args), 'info');
  assert.deepEqual(noted('truefalse', { 'data-answer': 'true', 'data-reveal': 'never' }, statement(), part('hint', p('p')), part('solution', p('s'))), ['never', 'hints']);
  assert.deepEqual(noted('numeric', { 'data-units': 'V' }, statement(), answers(item({ 'data-value': '1' })), el('div', { 'data-part': 'feedback', 'data-when': 'correct' }, p('x'))), ['comments', 'unit']);
  assert.deepEqual(noted('truefalse', { 'data-answer': 'true' }, statement()), []);
});

test('the criteria of an essay go to the student and to who grades it, and their sum is what it is worth', () => {
  const { xml, mark } = byId.rubrica, written = decoded(xml);
  assert.equal(mark, 3.5);
  assert.match(xml, /<defaultgrade>3\.5<\/defaultgrade>/);
  const list = '<p><strong>Critérios de avaliação (3,5 pontos)</strong></p><ul><li><p>Cita \\(f_s\\)</p><p>2,5 pontos</p></li><li><p>Clareza</p>';
  assert.equal(written.split(list).length, 3);
  assert.ok(written.indexOf(list) < written.indexOf('<graderinfo'));
  assert.match(written.slice(written.indexOf('<graderinfo')), /<p>1 ponto<\/p><\/li><\/ul><p>A solução\.<\/p>/);
  // Each of the two fields has its own copy of the image.
  assert.equal(xml.split('<file name="imagem-1.png"').length, 3);
});

test('another weight, or another reading of the answer, is never offered as the same', () => {
  const near = (...args) => { const entry = one(...args); assert.equal(entry.level, 'near'); return entry.notes.filter(({ level }) => level === 'near').map(({ code, values }) => [code, values]); };
  const value = text => answers(item({ 'data-value': text })), hole = name => el('span', { 'data-gap': name });
  assert.deepEqual(near('truefalse', { 'data-answer': 'true', 'data-weight': '0' }, statement()), [['practice', { there: 1 }]]);
  assert.deepEqual(near('essay', {}, statement(), part('solution', p('s'))), [['essay', {}]]);
  assert.deepEqual(near('short', {}, statement(), value('a b')), [['spaces', {}]]);
  assert.equal(one('short', {}, statement(), value(' ab ')).level, 'same');
  const two = (attrs, first, second) => ['cloze', attrs, statement(p(hole('a'), hole('b'))), gap('a', 'short', first, value('um')), gap('b', 'short', second, value('dois'))];
  // The weight that nobody wrote is 1, and the sum of the gaps is 2.
  assert.deepEqual(near(...two({}, {}, {})), [['cloze-weight', { here: 1, there: 2 }]]);
  assert.deepEqual(near(...two({ 'data-weight': '3' }, {}, {})), [['cloze-weight', { here: 3, there: 2 }]]);
  // Only practice: there it is worth the sum too, and that is what is said.
  assert.deepEqual(near(...two({ 'data-weight': '0' }, {}, {})), [['practice', { there: 2 }]]);
  assert.deepEqual(near(...two({ 'data-weight': '0' }, {}, { 'data-weight': '4' })), [['practice', { there: 5 }]]);
  assert.deepEqual(near('cloze', { 'data-weight': '0' }, statement(p(hole('a'))), gap('a', 'short', {}, value('um'))), [['practice', { there: 1 }]]);
  assert.match(one(...two({ 'data-weight': '0' }, {}, { 'data-weight': '4' })).xml, /<defaultgrade>5<\/defaultgrade>/);
  const weights = (...args) => { const entry = one(...args); assert.equal(entry.level, 'same'); return [...entry.xml.matchAll(/\{(\d+):SHORTANSWER/g)].map(([, weight]) => weight); };
  assert.deepEqual(weights(...two({ 'data-weight': '2' }, {}, {})), ['1', '1']);
  assert.deepEqual(weights(...two({ 'data-weight': '9' }, {}, { 'data-weight': '2' })), ['3', '6']);
  // A number that cannot be read stops the whole question here, and only its gap there. Alone, it is the same.
  const number = gap('b', 'numeric', {}, value('5'));
  assert.deepEqual(near('cloze', { 'data-weight': '2' }, statement(p(hole('a'), hole('b'))), gap('a', 'short', {}, value('um')), number), [['gap-number', {}]]);
  assert.equal(one('cloze', {}, statement(p(hole('b'))), number).level, 'same');
});

test('the name joins the blocks of the statement with a space', () => {
  const entry = one('truefalse', { 'data-answer': 'true', 'data-color': 'red' }, statement(p('Leia.'), el('ul', {}, el('li', {}, 'um'), el('li', {}, 'dois'))));
  assert.deepEqual([entry.title, codes(entry, 'info')], ['Leia. um dois', ['style']]);
});

test('a solution that is never shown does not go to a place that a student sees', () => {
  const { xml } = one('choice', { 'data-reveal': 'never' }, statement(), options(item({ 'data-grade': '100' }, p('a')), item({}, p('b'))), part('solution', p('SEGREDO')));
  assert.doesNotMatch(xml, /SEGREDO/);
});

test('the file has the category of the lesson and only the questions chosen', () => {
  const file = lectureMoodleXml({ title: 'Aula 1/2: R & C' }, [byId.exata, byId.texto]);
  assert.match(file, /^<\?xml version="1\.0" encoding="UTF-8"\?>\n<quiz>\n<question type="category"><category><text>\$course\$\/top\/Aula 1\/\/2: R &amp; C<\/text>/);
  assert.deepEqual([...file.matchAll(/<question type="([a-z]+)">/g)].map(([, type]) => type), ['category', 'shortanswer', 'essay']);
});

/** The questions of these objects, with their scripts tested as the editor does. */
async function scripted(objects, scripts = createLectureScripts(async () => LECTURE_ENGINE)) {
  const lesson = lessonOf(objects);
  let list;
  await withWorker(async () => { const found = await readLectureCalculated(lesson, scripts); list = lectureMoodleQuestions(lesson, found).map(entry => ({ ...entry, ...found.get(entry.id) })); });
  return Object.fromEntries(list.map(entry => [entry.id, entry]));
}

test('calculated: the script goes as a formula, with the values that were tested', async () => {
  const found = await scripted(CALCULATED);
  assert.deepEqual(Object.values(found).filter(({ level }) => level === 'none'), []);
  assert.deepEqual(Object.fromEntries(Object.values(found).filter(({ level }) => level === 'near').map(entry => [entry.id, codes(entry, 'near')])), CALCULATED_NEAR);
  assert.deepEqual(['filtro', 'sinais', 'potencia', 'lista'].map(id => found[id].formulas), [['1/({R}*{C}*1e-9)/(2*pi())'], ['(-pow({x},2))-(-{x})-pow((-{x}),{n})*(-2)'], ['{R}*pow({I},2)', '{R}*{I}', '{R}/{I}', 'pow({R},2)*{I}'], ['{x}/3', '2*({x}-1)/3+10', '2*({x}+1)/3+10']]);
  // All the values when they fit, and never two equal options.
  assert.deepEqual(['filtro', 'sinais', 'unica', 'iguais'].map(id => [found[id].sets.length, codes(found[id], 'info').filter(code => /every|some/.test(code))]), [[100, ['calculated-some']], [84, ['calculated-every']], [1, ['calculated-every']], [11, ['calculated-every']]]);
  const { xml } = found.filtro, text = decoded(decoded(xml));
  assert.match(xml, /^<question type="calculated">.*<defaultgrade>2<.*<tolerance>0\.02<\/tolerance><tolerancetype>1<.*<multiplier>0\.001<\/multiplier><unit_name>kHz</);
  assert.equal([...xml.matchAll(/<dataset_item><number>/g)].length, 200);
  // Only the value of the lesson is a value there: not the letter of an equation, nor what the teacher wrote between braces.
  assert.ok(text.includes('R = {R} Ω e C = {C} nF, em \\(f_c = \\frac{1}{2\\pi {R }{C }} = \\sqrt{R } { =2}\\), &#123;R} e &#123;=1+1}?'), text);
  assert.ok(text.includes('São {R} Ω.') && text.includes('Com {C} nF e \\(\\frac{R }{2}\\).'));
  // With the two tolerances, one answer for each, in the order that does not take a unit for another.
  const tolerances = ({ xml: own }) => [...own.matchAll(/<tolerance>([^<]+)<\/tolerance><tolerancetype>(\d)/g)].map(([, ...pair]) => pair);
  assert.deepEqual([tolerances(found.sinais), tolerances(found.larga)], [[['0.1', '1'], ['0.05', '2']], [['5', '2'], ['0.01', '1']]]);
  // Moodle does not put values in these comments: the one that has a value stays.
  assert.ok(codes(found.potencia, 'info').includes('calculated-comments') && found.potencia.xml.includes('Isso.') && !found.potencia.xml.includes('Eram'));
  assert.match(decoded(found.potencia.xml), /<p>\{=\{R\}\*pow\(\{I\},2\)\} W<\/p>/);
  assert.match(found.pequena.xml, /<name><text>C<\/text><\/name>.*?<minimum><text>1e-7<\/text><\/minimum><maximum><text>0\.000001<\/text><\/maximum><decimals><text>7<.*<minimum><text>1\.5<\/text>.*<decimals><text>2</);
});

test('calculated: what cannot go says why', async () => {
  const x = [['x', '1', '9', '1']], one = (id, body, field = {}) => calculated(id, x, `function y = resposta(x)\n${body}\nend`, field);
  const two = calculated('duas', x, 'function [a, b] = resposta(x)\n  a = x; b = x;\nend', {});
  two.content.children.find(({ attrs }) => attrs['data-part'] === 'answers').children = ['a', 'b'].map(name => item({ 'data-name': name }, p(name)));
  const locked = one('senha', '  y = x;');
  locked.content.children = locked.content.children.map(child => (child.attrs['data-part'] === 'script' ? el('p', { 'data-part': 'script' }) : child));
  const found = await scripted([two, one('laco', '  y = 0;\n  for k = 1:x\n    y = y + k;\n  end'), one('erro', '  y = (x;'), one('nan', '  y = 0/(x - 3);'), one('arredonda', '  y = mod(x, 4);'),
    calculatedChoice('sem', x, 'function [certa, erradas] = resposta(x)\n  certa = x;\n  erradas = x;\nend')]);
  assert.deepEqual(Object.fromEntries(Object.values(found).map(entry => [entry.id, [entry.level, entry.xml, ...entry.notes.map(({ code, values }) => [code, values])]])), {
    duas: ['none', null, ['calculated-fields', {}]], laco: ['none', null, ['calculated-line', { line: 3 }]], erro: ['none', null, ['calculated-line', { line: 2 }]], nan: ['none', null, ['calculated-run', {}]],
    arredonda: ['none', null, ['calculated-line', { line: 2 }]], sem: ['none', null, ['calculated-same', {}]] });
  // Without the test there is no file, and a formula that is not what the script does stops here.
  assert.deepEqual(codes(convert(one('q', '  y = x;'))[0], 'none'), ['calculated-run']);
  const wrong = { compile: async () => ({}), run: async (_compiled, sets) => sets.map(([value]) => [value + (value === 7 ? 1e-6 : 0)]) };
  assert.deepEqual(codes((await scripted([one('q', '  y = x;')], wrong)).q, 'none'), ['calculated-differs']);
  const stops = { compile: async () => { throw Object.assign(new Error('x'), { kind: 'unavailable' }); } };
  assert.deepEqual(codes((await scripted([one('q', '  y = x;')], stops)).q, 'none'), ['calculated-run']);
  // With a password nothing is read.
  const lesson = { slides: [{ objects: [locked] }] };
  assert.deepEqual([...await readLectureCalculated(lesson, wrong)], [['q', { problem: 'calculated-sealed' }]].map(([, value]) => ['senha', value]));
});

test('a script is a formula only when each step is one value from the others', () => {
  const read = (body, first = 'function y = resposta(a, b)') => lectureMoodleFormula(`${first}\n${body}\nend`, ['R', 'C']);
  const value = body => { const { outputs: [output] } = read(body); return [output.text, output.of([3, 4])]; };
  assert.deepEqual(value('y = a - (b - 1) - a/(b*2)/(a/b);'), ['{R}-({C}-1)-{R}/({C}*2)/({R}/{C})', -.5]);
  assert.deepEqual(value('y = -a^-b;'), ['(-pow({R},(-{C})))', -(3 ** -4)]);
  assert.deepEqual(value('y = 2^3^a;'), ['pow(pow(2,3),{R})', 512]);
  assert.deepEqual(value('a = a + 1; y = a*a;'), ['({R}+1)*({R}+1)', 16]);
  assert.deepEqual(value('pi = 3; y = pi*b;'), ['3*{C}', 12]);
  for (const [body, line] of [['y = a;\nif b > 1\n y = b;\nend', 3], ['y = a > b;', 2], ['y = [a b; b a];', 2], ['y = 1:a;', 2], ['y = 2i*a;', 2], ['y = a(1);', 2], ['int y = a;', 2], ['[y, k] = max(a);', 2], ['y = [a b]*[a b];', 2], ['y = [a b]^2;', 2], ['y = 1/[a b];', 2], ['y = c;', 2], ['y = @(x) x;', 2], ["y = 'a';", 2], ['z = a;', 1], ['disp(a)\ny = a;', 2]]) assert.deepEqual(read(body), { line }, body);
  for (const source of ['function y = resposta(a, b)\n y = dobro(a);\nend\nfunction z = dobro(x)\n z = 2*x;\nend', 'function y = outra(a, b)\n y = a;\nend', 'function y = resposta(a)\n y = a;\nend', 'x = 1;', '']) assert.equal(lectureMoodleFormula(source, ['R', 'C']).outputs, undefined, source);
  // A step that repeats the one before it twice would grow without end.
  assert.deepEqual(read(`y = a;\n${Array.from({ length: 40 }, () => 'y = y*y + y;').join('\n')}`).outputs, undefined);
});

test('the formula is compared as it is written, and not as a better one', async () => {
  // The functions of PHP, by their names: the text that goes in the file gives, bit by bit, the number that is compared.
  const php = { ...Object.fromEntries(['abs', 'sqrt', 'exp', 'log10', 'sin', 'cos', 'tan', 'asin', 'acos', 'atan', 'sinh', 'cosh', 'tanh', 'asinh', 'acosh', 'atanh', 'floor', 'ceil', 'atan2', 'pow', 'min', 'max'].map(name => [name, Math[name]])),
    log: (value, base) => (base === 2 ? Math.log2(value) : Math.log(value)), fmod: (a, b) => a % b, pi: () => Math.PI };
  const calls = ['abs', 'sqrt', 'exp', 'log', 'log2', 'log10', 'sin', 'cos', 'tan', 'asin', 'acos', 'atan', 'sinh', 'cosh', 'tanh', 'asinh', 'acosh', 'atanh', 'floor', 'ceil', 'round'].map(name => `${name}(a)`)
    .concat(['atan2', 'power', 'rem', 'hypot', 'min', 'max'].map(name => `${name}(a, b)`), 'a^b - -a/pi*(b - a)/b', '-(a - (b - a))^2');
  for (const call of calls) {
    const { outputs: [{ text, of }] } = lectureMoodleFormula(`function y = resposta(a, b)\n y = ${call};\nend`, ['a', 'b']);
    const written = new Function(...Object.keys(php), 'a', 'b', `return ${text.replace(/\{(\w+)\}/g, '($1)')};`);
    for (const pair of [[.285 * 100, 3], [-2.5, 2], [.3, -7], [1e-170, 1e-170], [1e200, 1e200], [0, 0], [1.7, 1e-9]]) assert.ok(Object.is(of(pair), written(...Object.values(php), ...pair)), `${call} ${pair}: ${of(pair)}, ${written(...Object.values(php), ...pair)}`);
  }
  const pair = (id, from, to, step, code, field) => calculated(id, [['x', from, to, step], ['y', from, to, step]], `function z = resposta(x, y)\n  z = ${code};\nend`, { 'data-name': 'z', ...field });
  const close = { 'data-relative-tolerance': '0.01' };
  const found = await scripted([pair('perto', '1', '5', '1', 'hypot(x, y)', close), pair('minima', '1e-170', '5e-170', '1e-170', 'hypot(x, y)', close), pair('enorme', '1e200', '5e200', '1e200', 'hypot(x, y)', close),
    pair('meios', '0.285', '0.285', '1', 'round(x*100)', close), pair('negativo', '-2.5', '-2.5', '1', 'round(x)', close)]);
  assert.deepEqual(Object.values(found).map(entry => [entry.id, entry.level, codes(entry, 'none')]), [['perto', 'same', []], ['minima', 'none', ['calculated-differs']], ['enorme', 'none', ['calculated-differs']], ['meios', 'same', []], ['negativo', 'none', ['calculated-differs']]]);
  // A difference that is small for the number, and not for the tolerance of the question or the digits of the options.
  const off = { compile: async () => ({}), run: async (_compiled, sets) => sets.map(([x]) => [x * (1 + 1e-10), [x * 3]]) };
  const fine = field => calculated('q', [['x', '1', '9', '1']], 'function y = resposta(x)\n  y = x;\nend', field), options = digits => calculatedChoice('q', [['x', '1', '9', '1']], 'function [certa, errada] = resposta(x)\n  certa = x;\n  errada = 3*x;\nend', { 'data-digits': digits });
  const single = { ...off, run: async (...args) => (await off.run(...args)).map(([value]) => [value]) };
  assert.deepEqual([codes((await scripted([fine({ 'data-tolerance': '0.01' })], single)).q, 'none'), codes((await scripted([fine({ 'data-tolerance': '1e-10' })], single)).q, 'none'), codes((await scripted([options('3')], off)).q, 'none'), codes((await scripted([options('10')], off)).q, 'none')],
    [[], ['calculated-differs'], [], ['calculated-differs']]);
});

test('two options that could be the same in Moodle do not go', async () => {
  const found = await scripted(CALCULATED);
  // Only 0.155 is near: the lesson has it, and the file does not. So the list is not the whole one.
  assert.deepEqual([found.vizinhas.sets.map(({ values }) => values[0]), codes(found.vizinhas, 'info')], [[.15, .16], ['calculated-some']]);
  const two = (id, right, wrong, digits = '3') => calculatedChoice(id, [['a', '0.155', '0.155', '1'], ['b', '2.4', '2.4', '1']], `function [certa, errada] = resposta(a, b)\n  certa = ${right};\n  errada = ${wrong};\nend`, { 'data-digits': digits });
  const list = await scripted([two('revisao', 'hypot(a, b)', '2.405'), two('meio', '2.405', '2.41 + 0*(a + b)'), two('negativas', '-hypot(a, b)', '-2.405'), two('sinais', 'hypot(a, b)', '-2.405'), two('ordem', '24.05', '2.405'), two('zero', '0*a', '2.405'), two('dez', '2.405', '2.405000001', '10'), two('onze', '2.405', '2.4050000001', '10')]);
  assert.deepEqual(Object.fromEntries(Object.values(list).map(entry => [entry.id, entry.level === 'none' ? codes(entry, 'none').join() : entry.level])),
    { revisao: 'calculated-same', meio: 'calculated-same', negativas: 'calculated-same', sinais: 'same', ordem: 'same', zero: 'same', dez: 'same', onze: 'calculated-same' });
});

test('each reason has its text in the three languages', () => {
  const source = readFileSync(new URL('../assets/js/lecture/moodle-xml.js', import.meta.url), 'utf8');
  const problems = readFileSync(new URL('../assets/js/lecture/moodle-calculated.js', import.meta.url), 'utf8').match(/calculated-[a-z]+(?=')/g).filter(code => code !== 'calculated-choice');
  assert.equal(new Set(problems).size, 7);
  const used = new Set([...problems, ...[...source.matchAll(/note\((?:files \? |all \? )?'([a-z-]+)'(?: : '([a-z-]+)')?/g)].flatMap(([, first, second]) => [first, second]).filter(Boolean)]);
  assert.ok(used.size > 20 && used.has('gap-image'));
  for (const code of used) assert.equal(messages[`moodle-xml-${code}`]?.filter(Boolean).length, 3, code);
});
