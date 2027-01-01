// Development only: the questions of the tests of the Moodle XML. A real Moodle grades them in scripts/benchmarks/lecture-moodle-xml/moodle.mjs.
import { LECTURE_VERSION, validateLecture } from '../../assets/js/lecture/document.js';

export const el = (tag, attrs, ...children) => ({ tag, attrs, children }), p = (...children) => el('p', {}, ...children), part = (name, ...children) => el('div', { 'data-part': name }, ...children);
export const math = (tex, display = false, more = {}) => el('code', { 'data-math': display ? 'display' : 'inline', ...more }, tex);
export const PNG = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==', image = el('img', { alt: 'Um "ponto"', src: `data:image/png;base64,${PNG}` });
export const feedback = text => part('feedback', p(text)), item = (attrs, ...children) => el('li', attrs, ...children);
export const question = (id, type, attrs, ...parts) => ({ id, content: el('div', { 'data-role': 'question', 'data-question': type, ...attrs }, ...parts) });
const when = (name, text) => el('div', { 'data-part': 'feedback', 'data-when': name }, p(text));
export const options = (...items) => el('ol', { 'data-part': 'options' }, ...items), answers = (...items) => el('ul', { 'data-part': 'answers' }, ...items);
export const statement = (...nodes) => part('statement', ...(nodes.length ? nodes : [p('Enunciado.')]));

/** One or more of each type, with what is hard to write in the XML. */
export const QUESTIONS = [
  question('uma', 'choice', { 'data-title': 'Tipo & <filtro>', 'data-weight': '3', 'data-penalty': '25', 'data-shuffle': 'true' },
    statement(p('Com ', math('\\frac{1}{2\\pi RC} < 1'), ' e a < b & c, vale ', el('strong', {}, 'sempre'), ':'), math2(), image),
    options(item({ 'data-grade': '100' }, p(math('f_c = \\left\\{ x \\right\\}'))), item({ 'data-grade': '50' }, p('metade'), feedback('Quase: "50%".')), item({}, p('nada'))),
    part('hint', p('Uma pista.')), when('correct', 'Isso.'), when('incorrect', 'Não.'), part('solution', p('Porque ', math('x^2'), '.'), image)),
  question('varias', 'choice', { 'data-multiple': 'true' }, statement(), options(item({ 'data-grade': '33.33333' }, p('a')), item({ 'data-grade': '33.33333' }, p('b')), item({ 'data-grade': '33.33334' }, p('c')), item({ 'data-grade': '-50' }, p('d')))),
  question('todas', 'choice', { 'data-multiple': 'true' }, statement(), options(item({ 'data-grade': '50' }, p('a')), item({ 'data-grade': '50' }, p('b')), item({}, p('c')))),
  question('negativa', 'choice', {}, statement(), options(item({ 'data-grade': '100' }, p('a')), item({ 'data-grade': '-50' }, p('b')))),
  question('verdade', 'truefalse', { 'data-answer': 'true' }, statement(), when('correct', 'Sim.'), when('incorrect', 'Não.')),
  question('mentira', 'truefalse', { 'data-answer': 'false' }, statement()),
  question('corte', 'numeric', { 'data-units': 'Hz=1 kHz=0.001 rad/s=6.283185307' }, statement(), answers(item({ 'data-value': '1591.55', 'data-relative-tolerance': '0.02' }), item({ 'data-value': '10000', 'data-tolerance': '100', 'data-grade': '50' }, feedback('Faltou 2π.')))),
  question('pequeno', 'numeric', { 'data-units': 'F' }, statement(), answers(item({ 'data-value': '1e-7', 'data-tolerance': '1e-9' }), item({ 'data-value': '-0.5', 'data-tolerance': '0.25', 'data-grade': '0' }))),
  question('escala', 'numeric', { 'data-units': 'pF=1 nF=0.001 F=1e-12' }, statement(), answers(item({ 'data-value': '470', 'data-relative-tolerance': '0.05' }))),
  question('misturadas', 'numeric', { 'data-units': 'V=1 mV=1000' }, statement(), answers(item({ 'data-value': '2000', 'data-tolerance': '1', 'data-grade': '0' }), item({ 'data-value': '2', 'data-tolerance': '0.1' }))),
  question('curta', 'short', {}, statement(), answers(item({ 'data-value': "d'Alembert" }), item({ 'data-value': 'cap*tor' }), item({ 'data-value': '2\\*x' }), item({ 'data-value': 'tensão', 'data-grade': '50' }), item({ 'data-value': 'a.b|c(d', 'data-grade': '20' }), item({ 'data-value': '"onda"' }))),
  question('espacos', 'short', {}, statement(), answers(item({ 'data-value': "lei de  d'Alembert" }))),
  question('pratica', 'truefalse', { 'data-answer': 'true', 'data-weight': '0' }, statement()),
  question('exata', 'short', { 'data-case': 'true' }, statement(), answers(item({ 'data-value': 'Volt' }))),
  question('pares', 'matching', { 'data-shuffle': 'true' }, statement(), el('dl', { 'data-part': 'pairs' }, el('dt', {}, p('Capacitância ', math('C'))), el('dd', {}, p('farad < 1')), el('dt', {}, p('Indutância'), image), el('dd', {}, p('henry')),
    el('dt', {}, p('Mútua')), el('dd', {}, p('henry')), el('dt', {}), el('dd', {}, p('tesla'))), when('partial', 'Em parte.')),
  question('texto', 'essay', { 'data-lines': '6' }, statement(), part('solution', p('A solução.'))),
  question('rubrica', 'essay', {}, statement(), el('ul', { 'data-part': 'rubric' }, el('li', { 'data-points': '2.5' }, p('Cita ', math('f_s'))), el('li', { 'data-points': '1' }, p('Clareza'), image)), part('solution', p('A solução.'))),
  question('lacunas', 'cloze', {}, statement(p('Um filtro ', el('span', { 'data-gap': 'tipo' }), ' com {1:SA:=x} e {#1} atenua ', el('span', { 'data-gap': 'ganho' }), ', na lei de ', el('span', { 'data-gap': 'nome' }), ' com ', el('span', { 'data-gap': 'eq' }), '.'), image),
    gap('tipo', 'choice', { 'data-shuffle': 'true' }, options(item({ 'data-grade': '100' }, p('passa-baixas ~ 100% = {a} #1 "b" \\x')), item({ 'data-grade': '37' }, p('passa-altas'), feedback('Não: } ~ # é o contrário.')), item({}, p('=nada')))),
    gap('ganho', 'numeric', { 'data-units': 'dB', 'data-weight': '2' }, answers(item({ 'data-value': '-20', 'data-tolerance': '0.5' }), item({ 'data-value': '1e-7', 'data-grade': '50' }))),
    gap('nome', 'short', {}, answers(item({ 'data-value': "d'Alembert" }, feedback('Boa.')), item({ 'data-value': 'a}b#c~d', 'data-grade': '50' }), item({ 'data-value': '\\*' }))),
    gap('eq', 'choice', {}, options(item({ 'data-grade': '100' }, p(math('\\frac{a}{b} \\left\\{ c \\right\\} \\#'))), item({}, p(math('x_{1}')))))),
  // Gaps of 1, 1 and 2 in a question of 8: 2, 2 and 4.
  question('dividida', 'cloze', { 'data-weight': '8' }, statement(p(el('span', { 'data-gap': 'a' }), ' ', el('span', { 'data-gap': 'b' }), ' ', el('span', { 'data-gap': 'c' }))),
    gap('a', 'short', {}, answers(item({ 'data-value': 'um' }))), gap('b', 'choice', {}, options(item({ 'data-grade': '100' }, p('sim')), item({}, p('não')))), gap('c', 'short', { 'data-weight': '2' }, answers(item({ 'data-value': 'dois' }), item({ 'data-value': 'quase', 'data-grade': '50' })))),
  question('indivisa', 'cloze', { 'data-weight': '3' }, statement(p(el('span', { 'data-gap': 'a' }), ' ', el('span', { 'data-gap': 'b' }))), gap('a', 'short', {}, answers(item({ 'data-value': 'um' }))), gap('b', 'short', {}, answers(item({ 'data-value': 'duas palavras' })))),
  // Only practice: there it is worth the sum of the gaps, and not 1.
  question('treino', 'cloze', { 'data-weight': '0' }, statement(p(el('span', { 'data-gap': 'a' }), ' ', el('span', { 'data-gap': 'b' }))), gap('a', 'short', {}, answers(item({ 'data-value': 'um' }))), gap('b', 'short', { 'data-weight': '2' }, answers(item({ 'data-value': 'dois' })))),
  question('treino-uma', 'cloze', { 'data-weight': '0' }, statement(p(el('span', { 'data-gap': 'a' }))), gap('a', 'short', {}, answers(item({ 'data-value': 'um' })))),
  question('numero', 'cloze', { 'data-weight': '2' }, statement(p(el('span', { 'data-gap': 'a' }))), gap('a', 'numeric', {}, answers(item({ 'data-value': '5' })))),
];
function math2() { return p(math('V = RI', true, { id: 'eq-1', 'data-number': '' })); }
export function gap(name, type, attrs, list) { return el('div', { 'data-part': 'gap', 'data-gap-type': type, 'data-name': name, ...attrs }, list); }

const drawn = name => el('span', { 'data-parameter': name });
export const parameters = (...list) => el('ul', { 'data-part': 'parameters' }, ...list.map(([name, min, max, step]) => item({ 'data-name': name, 'data-min': min, 'data-max': max, 'data-step': step })));
export const script = text => el('pre', { 'data-part': 'script' }, el('code', {}, text));
/** `list` has the parameters, as [name, min, max, step], and the statement shows all of them. */
export const calculated = (id, list, code, field, attrs = {}, ...more) => question(id, 'calculated', attrs, statement(p('Com ', ...list.flatMap(([name]) => [`${name} = `, drawn(name), '; ']), 'calcule.')), parameters(...list), script(code), answers(item({ 'data-name': 'y', ...field })), ...more);
export const calculatedChoice = (id, list, code, attrs = {}, ...more) => question(id, 'calculated-choice', attrs, statement(p('Com ', ...list.flatMap(([name]) => [`${name} = `, drawn(name), '; ']), 'escolha.')), parameters(...list), script(code), ...more);

/** Scripts that are a formula, and what is hard to write in one there. */
export const CALCULATED = [
  question('filtro', 'calculated', { 'data-weight': '2' }, statement(p('Corte com R = ', drawn('R'), ' Ω e C = ', drawn('C'), ' nF, em ', math('f_c = \\frac{1}{2\\pi {R}{C}} = \\sqrt{R} {=2}'), ', {R} e {=1+1}?')),
    parameters(['R', '100', '1000', '100'], ['C', '10', '220', '10']), script('% Corte\nfunction fc = resposta(R, C)\n  w = 1/(R*C*1e-9);\n  fc = w/(2*pi);\nend\n'),
    answers(item({ 'data-name': 'fc', 'data-relative-tolerance': '0.02', 'data-units': 'Hz=1 kHz=0.001 rad/s=6.283185307' }, p('Frequência de corte'))), part('hint', p('São ', drawn('R'), ' Ω.')), part('solution', p('Com ', drawn('C'), ' nF e ', math('\\frac{R}{2}'), '.'))),
  calculated('funcoes', [['a', '0.5', '4.5', '0.5'], ['b', '1', '9', '1']], `function y = resposta(R1, x_2)
    m = sqrt(R1)*exp(-x_2/3) + log(R1) + log10(x_2) + log2(x_2) - abs(-R1);
    t = sin(R1).*cos(x_2) + tan(R1/10) + asin(1/x_2) - acos(1/x_2) + atan(R1) + atan2(R1, x_2) + sinh(R1/5)/cosh(R1) - tanh(x_2);
    n = floor(R1) + ceil(R1) - round(R1) + round(-R1/3.5) + rem(x_2, 4) + hypot(R1, x_2) + power(R1, 2) + min(R1, x_2)*max(R1, 3);
    m = m + asinh(R1) + acosh(x_2) + atanh(R1/10);
    y = m - (t - n) - (R1 - (x_2 - 1))/(R1/(x_2/2));
  end`, { 'data-tolerance': '0.001', 'data-units': 'V' }),
  calculated('sinais', [['x', '-5', '5', '0.5'], ['n', '0', '3', '1']], 'function y = resposta(x, n)\n  y = -x^2 - -x - (-x)^n*-2;\nend', { 'data-tolerance': '0.05', 'data-relative-tolerance': '0.1', 'data-units': 'V=1 mV=1000' }),
  // 0.285*100 is 28.499999999999996: the round of PHP gives 29.
  calculated('meios', [['x', '0.005', '0.495', '0.005']], 'function y = resposta(x)\n  y = round(x*100) + hypot(x, 2);\nend', { 'data-tolerance': '0.1' }),
  calculated('inteira', [['x', '1', '3000000', '7']], 'function y = resposta(x)\n  y = 2*x*x + 1;\nend', {}),
  calculated('pequena', [['C', '1e-7', '1e-6', '1e-7'], ['V', '1.5', '9', '0.75']], 'function q = resposta(C, V)\n  q = C*V;\nend', { 'data-relative-tolerance': '0.01', 'data-units': 'C=1 µC=1000000' }),
  calculated('unica', [['x', '7', '7', '1']], 'function y = resposta(x)\n  y = [x/2];\nend', { 'data-tolerance': '0.1' }, { 'data-weight': '0' }),
  calculated('parecidas', [['x', '1', '40', '1']], 'function y = resposta(x)\n  y = x;\nend', { 'data-tolerance': '1', 'data-relative-tolerance': '0.1', 'data-units': 'a=1 b=1.1' }),
  // The absolute one is always the widest, and has to come first: a unit would be taken for the other.
  calculated('larga', [['x', '1', '10', '0.5']], 'function y = resposta(x)\n  y = x;\nend', { 'data-tolerance': '5', 'data-relative-tolerance': '0.01', 'data-units': 'a=1 b=1.2' }),
  calculatedChoice('potencia', [['R', '10', '50000', '10'], ['I', '0.001', '0.5', '0.001']], 'function [certa, erradas] = resposta(R, I)\n  certa = R*I^2;\n  erradas = [R*I, R/I, R^2*I];\nend', { 'data-units': 'W' },
    el('div', { 'data-part': 'feedback', 'data-when': 'correct' }, p('Isso.')), el('div', { 'data-part': 'feedback', 'data-when': 'incorrect' }, p('Eram ', drawn('R'), ' Ω.'))),
  // With 0 and 2 the options are the same.
  calculatedChoice('iguais', [['x', '0', '12', '1']], 'function [certa, errada] = resposta(x)\n  certa = 2*x;\n  errada = x^2;\nend', { 'data-digits': '1' }),
  // With 0.155 the second one is 2.4050000000000002 in the script and 2.405 in a formula: here 2.41 and 2.40, there the same.
  calculatedChoice('vizinhas', [['a', '0.15', '0.16', '0.005'], ['b', '2.4', '2.4', '1']], 'function [certa, errada] = resposta(a, b)\n  certa = hypot(a, b);\n  errada = 2.405 + 100*(a - 0.155);\nend'),
  calculatedChoice('lista', [['x', '-3', '3', '0.25']], 'function [certa, erradas] = resposta(x)\n  certa = x/3;\n  erradas = 2*[x - 1; x + 1]/3 + 10;\nend', { 'data-digits': '10' }),
];
export const CALCULATED_NEAR = { unica: ['practice'], parecidas: ['units'] };

/** What Moodle grades or weighs in another way, and why. */
export const NEAR = { todas: ['all'], negativa: ['negative'], misturadas: ['units'], espacos: ['spaces'], pratica: ['practice'], texto: ['essay'], rubrica: ['essay-rubric'], lacunas: ['cloze-weight', 'gap-number'], indivisa: ['cloze-weight', 'spaces'], treino: ['practice'], 'treino-uma': ['practice'] };
/** The reasons that change only the total of the question, and not the part of it that an answer gets. The teacher grades an essay. */
export const WEIGHT = ['practice', 'cloze-weight', 'essay', 'essay-rubric'];

export const lessonOf = (objects, title = 'Aula 1/2: R & C') => validateLecture({ version: LECTURE_VERSION, lang: 'pt-BR', title, slides: [{ id: 's', title: 'S', objects }] });
