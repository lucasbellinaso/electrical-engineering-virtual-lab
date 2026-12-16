/**
 * Exportação de expressões comportamentais e cartões `E<nome> n+ n- VALUE={expr}` do EEVL para dialetos SPICE;
 * cartões `G<nome> ... VALUE={expr}` também são traduzidos para LTspice.
 *
 * Módulo puro e genérico: sem DOM, sem dependência de aplicativos, sem eval/Function. A expressão é lida pelo
 * parser compartilhado (parseBehavioralExpression, behavioral-expression.js) e reescrita a partir da árvore
 * sintática; nada é avaliado além de subárvores constantes (limites de TABLE/LIMIT e expoentes), que usam o
 * próprio avaliador do EEVL.
 *
 * Regras
 * - Toda subexpressão é emitida entre parênteses: a precedência e a associatividade dos dialetos diferem
 *   (no ngspice 41, `2^3^2` = 64, associativo à esquerda; no EEVL = 512) e não podem mudar o significado.
 * - Uma construção sem tradução segura gera diagnóstico com severidade 'error' e nenhuma expressão;
 *   reescritas exatas em valor geram 'info'; divergências possíveis (domínio, sinal, precisão) geram 'warning'.
 * - O ngspice foi verificado no escopo de docs/SPICE-DIALECTS.md. LTspice tem evidência parcial em
 *   docs/validation/ltspice-behavioral.md; PSpice e Xyce seguem a documentação e evidências limitadas.
 *   Toda exportação para esses três mantém o aviso 'dialect-unverified'.
 * - Comentários `*` (inclusive `* @block`) são copiados sem alteração: `*` na primeira coluna é comentário no
 *   SPICE3 e nos quatro dialetos (verificado por execução apenas no ngspice).
 *
 * - Fontes dinâmicas `E<nome> n+ n- LAPLACE {V(a[,b])} = {H(s)}` (laplace-source.js): PSpice e LTspice recebem a sintaxe
 *   nativa (não verificada: os simuladores não foram executados) com H(s) reescrita como razão de polinômios normalizada
 *   (denominador mônico, potências como produtos `s*s`, sem `^`); ngspice e Xyce recebem a realização linear equivalente
 *   documentada (capacitores, VCCS, resistor de soma e o próprio E), precedida de um comentário — o ngspice-41 recusa
 *   `E … LAPLACE` (verificado) e a realização foi conferida por execução no ngspice-41; no Xyce, não. Nada é omitido:
 *   cartão inválido gera 'error' e é mantido.
 * - Condição inicial de estado `.ic V(__eevl_lap_<nome>_x<i>)=v` (bloco Integrator com y0, LINEAR-SPICE.md): ngspice e Xyce
 *   recebem o `.ic` copiado (sem UIC: nó preso no ponto de operação) e `IC=v` no capacitor de estado (com UIC); no ngspice-41
 *   as duas formas foram conferidas por execução. LTspice e PSpice: o LAPLACE nativo não tem nó de estado nem condição
 *   inicial conhecida; a entrada sai do `.ic`, vira comentário e gera o aviso 'laplace-initial-state' (não equivalente).
 *
 * Diagnóstico: {line, severity:'error'|'warning'|'info', code, message}; line é 1-based (0 = sem linha).
 */
import {parseBehavioralExpression} from './behavioral-expression.js';
import {isLaplaceCard, parseLaplaceCard, laplaceRealizationCards, LAPLACE_STATE_NODE} from './laplace-source.js';
import {endOfLineCommentStart} from '../../vendor/spice-ts/solver/dist/parser/end-of-line-comment.js';

const PI_TEXT = '3.141592653589793';
/** Limite do texto traduzido: reescritas (atan2, mediana, normalização booleana) repetem subexpressões. */
const MAX_OUTPUT_LENGTH = 32768;

/**
 * Especificações por dialeto. Campos:
 * card 'E' (E VALUE={}) ou 'B' (B V=); braces: B com V={...}; and/or/not: operadores lógicos; eq/ne: operadores
 * de igualdade (null = reescrever com >=,<= ou >,<); cond 'ternary' ou nome da função IF; boolNumeric 'native'
 * (comparações valem 1/0 como número) ou 'if' (converter com IF(b,1,0)); truthy 'nonzero' (condição numérica
 * diferente de zero é verdadeira, como no EEVL) ou 'normalize' (converter a condição para booleano explícito);
 * fn: nomes das funções (null = sem tradução); absPow: função de potência aplicada a abs(x); limit 'native' ou
 * 'minmax'; table: {name, clamp}; atan2: nome ou null (reescrita); pi: texto de pi; temp: variável de temperatura do
 * circuito (null = escrever o valor usado pelo EEVL); literalDigits: dígitos
 * significativos preservados em literais (null = desconhecido/irrelevante); notes: avisos por função.
 */
const BASE_FN = Object.freeze({
  abs: 'abs', sgn: 'sgn', sqrt: 'sqrt', sin: 'sin', cos: 'cos', tan: 'tan', asin: 'asin', acos: 'acos', atan: 'atan',
  sinh: 'sinh', cosh: 'cosh', tanh: 'tanh', exp: 'exp', ln: 'ln', log: 'ln', log10: 'log10', min: 'min', max: 'max',
});
const upper = (o) => Object.freeze(Object.fromEntries(Object.entries(o).map(([k, v]) => [k, v && v.toUpperCase()])));

const SPECS = Object.freeze({
  /** Forma canônica totalmente parentizada do próprio EEVL (uso interno: avaliação de constantes). */
  'eevl-canonical': {
    card: 'E', and: '&', or: '|', not: '!', eq: '==', ne: '!=', cond: 'if', boolNumeric: 'native', truthy: 'nonzero',
    fn: {...BASE_FN,uplim:'uplim',dnlim:'dnlim'}, power: 'native', pwr: 'native', limit: 'native', table: {name: 'TABLE', clamp: false}, atan2: 'atan2',
    pi: PI_TEXT, literalDigits: null, notes: {},
  },
  ngspice: {
    card: 'B', braces: false, and: '&&', or: '||', not: '!', eq: '==', ne: '!=', cond: 'ternary', boolNumeric: 'native',
    truthy: 'nonzero', fn: BASE_FN, power: 'abs', absPow: 'pow', pwr: 'abs', limit: 'minmax',
    table: {name: 'pwl', clamp: true}, atan2: null, pi: 'pi', temp: 'temper', literalDigits: 11, notes: {},
  },
  ltspice: {
    card: 'B', braces: false, and: '&', or: '|', not: '!', eq: null, ne: null, cond: 'if', boolNumeric: 'native',
    truthy: 'normalize', fn: {...BASE_FN,uplim:'uplim',dnlim:'dnlim'}, power: 'abs', absPow: 'pwr', pwr: 'abs', limit: 'minmax',
    table: {name: 'table', clamp: true}, atan2: 'atan2', pi: PI_TEXT, temp: 'temp', literalDigits: null, notes: {},
  },
  pspice: {
    card: 'E', and: '&', or: '|', not: '~', eq: '==', ne: '!=', cond: 'IF', boolNumeric: 'if', truthy: 'normalize',
    fn: upper({...BASE_FN, ln: 'log', log: 'log'}), power: 'abs', absPow: 'PWR', pwr: 'abs', limit: 'minmax',
    table: {name: 'TABLE', clamp: true}, atan2: 'ATAN2', pi: PI_TEXT, temp: 'TEMP', literalDigits: null,
    notes: {
      asin: 'ASIN is not in the PSpice function list known to this exporter; check the target version.',
      acos: 'ACOS is not in the PSpice function list known to this exporter; check the target version.',
    },
  },
  xyce: {
    card: 'B', braces: true, and: '&', or: '|', not: '~', eq: '==', ne: '!=', cond: 'IF', boolNumeric: 'if', truthy: 'normalize',
    fn: upper(BASE_FN), power: 'abs', absPow: 'PWR', pwr: 'abs', limit: 'minmax',
    table: {name: 'TABLE', clamp: true}, atan2: 'ATAN2', pi: PI_TEXT, temp: 'TEMP', literalDigits: null, notes: {},
  },
});

/** Dialetos públicos. `verified` = conferido por execução do simulador (docs/SPICE-DIALECTS.md). */
export const DIALECTS = Object.freeze({
  eevl: Object.freeze({id: 'eevl', label: 'EEVL Spice', card: 'E VALUE={}', verified: true,
    evidence: 'identidade: o texto do EEVL é devolvido sem alteração após validação'}),
  ngspice: Object.freeze({id: 'ngspice', label: 'ngspice', card: 'B V=', verified: true,
    evidence: 'ngspice-41 (pacote conda-forge ngspice-exe 41), modo de compatibilidade padrão; ver docs/SPICE-DIALECTS.md'}),
  ltspice: Object.freeze({id: 'ltspice', label: 'LTspice', card: 'B V=', verified: false,
    evidence: 'execução parcial de fontes B no LTspice 26.2.1.3; não valida toda a tradução (docs/validation/ltspice-behavioral.md)'}),
  pspice: Object.freeze({id: 'pspice', label: 'PSpice', card: 'E VALUE={}', verified: false,
    evidence: 'documentação do PSpice; não executado'}),
  xyce: Object.freeze({id: 'xyce', label: 'Xyce', card: 'B V={}', verified: false,
    evidence: 'documentação do Xyce; não executado'}),
});

export class DialectError extends Error {}

function specOf(dialect) {
  if (typeof dialect !== 'string' || !Object.hasOwn(DIALECTS, dialect)) {
    throw new RangeError(`Unknown SPICE dialect "${dialect}"; expected one of ${Object.keys(DIALECTS).join(', ')}`);
  }
  return SPECS[dialect];
}

const hasVoltage = (n) => n.type === 'voltage' || ['arg', 'left', 'right'].some((k) => n[k] && hasVoltage(n[k]))
  || (Array.isArray(n.args) && n.args.some(hasVoltage));
const BOOL_BINARY = new Set(['>', '<', '>=', '<=', '=', '==', '!=', '&', '|']);
const isBoolNode = (n) => (n.type === 'binary' && BOOL_BINARY.has(n.op)) || (n.type === 'unary' && n.op === '!');

/** Dígitos significativos da representação mais curta de um número (String(x) é exata na volta). */
function significantDigits(x) {
  const m = /^(\d*)\.?(\d*)(?:e[-+]?\d+)?$/i.exec(String(Math.abs(x)));
  if (!m) return 17;
  return (m[1] + m[2]).replace(/^0+/, '').replace(/0+$/, '').length || 1;
}

/** Emissor sobre a árvore do parser. Lança DialectError para construções sem tradução segura. */
function emitter(spec, warn) {
  const fn = (name) => {
    const target = spec.fn[name];
    if (!target) throw new DialectError(`function ${name} has no translation`);
    if (spec.notes[name]) warn('warning', 'function-unconfirmed', spec.notes[name]);
    return target;
  };
  const num = (v) => {
    if (spec.literalDigits && significantDigits(v) > spec.literalDigits) {
      warn('warning', 'literal-precision', `The literal ${String(v)} has more than ${spec.literalDigits} significant digits; the target rounds it (measured in ngspice-41: B-source literals keep 11).`);
    }
    return v < 0 || Object.is(v, -0) ? `(${String(v)})` : String(v);
  };
  /** Valor de uma subárvore constante, pelo avaliador do EEVL (a forma canônica é reparseada). */
  const constant = (n) => {
    const text = emitWith(SPECS['eevl-canonical'], n, () => {});
    return parseBehavioralExpression(text).evaluate(() => { throw new Error('not constant'); }).value;
  };
  const asNum = (n) => {
    const t = emit(n);
    return isBoolNode(n) && spec.boolNumeric === 'if' ? `${spec.cond}(${t},1,0)` : t;
  };
  const asBool = (n) => {
    const t = emit(n);
    if (isBoolNode(n) || spec.truthy === 'nonzero') return t;
    return spec.ne ? `(${t}${spec.ne}0)` : `((${t}>0)${spec.or}(${t}<0))`;
  };
  const absPow = (x, y) => `${spec.absPow}(${fn('abs')}(${asNum(x)}),${asNum(y)})`;
  const power = (base, exp) => {
    if (spec.power === 'native') return `(${asNum(base)}^${asNum(exp)})`;
    if (!hasVoltage(base) && constant(base) >= 0) return absPow(base, exp);
    // base constante negativa e expoente constante: o valor do EEVL (erro de domínio se não for real) vira literal
    if (!hasVoltage(base) && !hasVoltage(exp)) return num(constant({type: 'binary', op: '^', left: base, right: exp}));
    if (!hasVoltage(exp)) {
      const y = constant(exp);
      if (Number.isInteger(y)) {
        if (y % 2 === 0) return absPow(base, exp);
        return `(${fn('sgn')}(${asNum(base)})*${absPow(base, exp)})`;
      }
      warn('warning', 'power-domain', `x^${String(y)} with a non-integer exponent is written as |x|^y: for x < 0 the EEVL reports a domain error and the target returns |x|^y.`);
      return absPow(base, exp);
    }
    warn('warning', 'power-sign', 'x^y with a variable exponent is written as |x|^y: for x < 0 the EEVL gives (-1)^y·|x|^y for integer y (domain error otherwise), the target does not.');
    return absPow(base, exp);
  };
  const atan2 = (y, x) => {
    if (spec.atan2) return `${spec.atan2}(${asNum(y)},${asNum(x)})`;
    const Y = asNum(y), X = asNum(x), A = `${fn('atan')}(${Y}/${X})`, pi = spec.pi;
    warn('info', 'rewritten-atan2', 'atan2(y,x) has no function in this dialect; it is written with conditional atan(y/x) ± pi (same value; atan2(0,0), an error in the EEVL, gives 0).');
    const t = (c, a, b) => cond(c, a, b);
    return t(`(${X}>0)`, A, t(`(${X}<0)`, t(`(${Y}>=0)`, `(${A}+${pi})`, `(${A}-${pi})`),
      t(`(${Y}>0)`, `(${pi}/2)`, t(`(${Y}<0)`, `(-${pi}/2)`, '0'))));
  };
  const cond = (c, a, b) => (spec.cond === 'ternary' ? `(${c} ? ${a} : ${b})` : `${spec.cond}(${c},${a},${b})`);
  const limit = (x, lo, hi) => {
    if (spec.limit === 'native') return `limit(${asNum(x)},${asNum(lo)},${asNum(hi)})`;
    const mn = fn('min'), mx = fn('max');
    if (!hasVoltage(lo) && !hasVoltage(hi)) {
      const a = constant(lo), b = constant(hi);
      return `${mn}(${mx}(${asNum(x)},${num(Math.min(a, b))}),${num(Math.max(a, b))})`;
    }
    const X = asNum(x), L = asNum(lo), H = asNum(hi);   // mediana de três: max(min(x,lo), min(max(x,lo),hi))
    return `${mx}(${mn}(${X},${L}),${mn}(${mx}(${X},${L}),${H}))`;
  };
  const table = (args) => {
    const pts=[],list=[];
    for (let i = 1; i < args.length; i+=2) {
      if (hasVoltage(args[i])) throw new DialectError('TABLE x breakpoints must be constants');
      const x=constant(args[i]);pts.push(x);list.push(num(x));
      if(hasVoltage(args[i+1])){
        if(spec!==SPECS.ltspice && spec!==SPECS['eevl-canonical'])throw new DialectError('TABLE voltage-dependent values have no verified translation to this dialect');
        list.push(asNum(args[i+1]));
      }else list.push(num(constant(args[i+1])));
    }
    for (let i = 1; i < pts.length; i++) if (!(pts[i] > pts[i - 1])) throw new DialectError('TABLE x breakpoints must be strictly increasing');
    if (!spec.table.clamp) return `${spec.table.name}(${asNum(args[0])},${list.join(',')})`;
    const x = `${fn('min')}(${fn('max')}(${asNum(args[0])},${num(pts[0])}),${num(pts.at(-1))})`;
    return `${spec.table.name}(${x},${list.join(',')})`;
  };
  const eq = (l, r, negate) => {
    const L = asNum(l), R = asNum(r);
    if (!negate && spec.eq) return `(${L}${spec.eq}${R})`;
    if (negate && spec.ne) return `(${L}${spec.ne}${R})`;
    return negate ? `((${L}>${R})${spec.or}(${L}<${R}))` : `((${L}>=${R})${spec.and}(${L}<=${R}))`;
  };
  function emit(n) {
    const text = emitNode(n);
    if (text.length > MAX_OUTPUT_LENGTH) throw new DialectError(`the translation exceeds ${MAX_OUTPUT_LENGTH} characters`);
    return text;
  }
  function emitNode(n) {
    switch (n.type) {
      case 'const':
        if (n.ref === 'temp') {
          if (spec.temp) {
            warn('info', 'temperature-variable', `TEMP is written as ${spec.temp}: its value is the target's circuit temperature in °C (the EEVL used ${String(n.value)} °C).`);
            return spec.temp;
          }
          warn('warning', 'temperature-folded', `TEMP is written as its EEVL value ${String(n.value)} °C; the target will not follow its own temperature.`);
        }
        if (n.ref === 'param') warn('info', 'parameter-folded', `Parameter ${n.name} is written as its value ${String(n.value)}.`);
        return num(n.value);
      case 'voltage': return n.b === '0' ? `v(${n.a})` : `v(${n.a},${n.b})`;
      case 'unary':
        if (n.op === '+') return emit(n.arg);
        if (n.op === '-') return `(-${asNum(n.arg)})`;
        return `(${spec.not}${asBool(n.arg)})`;
      case 'binary':
        switch (n.op) {
          case '+': case '-': case '*': case '/': return `(${asNum(n.left)}${n.op}${asNum(n.right)})`;
          case '^': return power(n.left, n.right);
          case '>': case '<': case '>=': case '<=': return `(${asNum(n.left)}${n.op}${asNum(n.right)})`;
          case '=': case '==': return eq(n.left, n.right, false);
          case '!=': return eq(n.left, n.right, true);
          case '&': return `(${asBool(n.left)}${spec.and}${asBool(n.right)})`;
          case '|': return `(${asBool(n.left)}${spec.or}${asBool(n.right)})`;
          default: throw new DialectError(`operator ${n.op} has no translation`);
        }
      case 'call': {
        const a = n.args;
        switch (n.name) {
          case 'if': return cond(asBool(a[0]), asNum(a[1]), asNum(a[2]));
          case 'limit': return limit(a[0], a[1], a[2]);
          case 'pwr': return spec.pwr === 'native' ? `pwr(${asNum(a[0])},${asNum(a[1])})` : absPow(a[0], a[1]);
          case 'atan2': return atan2(a[0], a[1]);
          default: return `${fn(n.name)}(${a.map(asNum).join(',')})`;
        }
      }
      case 'table': return table(n.args);
      default: throw new DialectError(`node ${n.type} has no translation`);
    }
  }
  return asNum;   // the result of the card is a number: a top-level comparison becomes IF(b,1,0) where needed
}

function emitWith(spec, ast, warn) { return emitter(spec, warn)(ast); }

/**
 * Traduz uma expressão comportamental do EEVL (com ou sem chaves) para um dialeto.
 * @param {string} source expressão aceita por parseBehavioralExpression
 * @param {string} dialect 'eevl' | 'ngspice' | 'ltspice' | 'pspice' | 'xyce'
 * @param {{parameters?:object, temperatureC?:number}} [options] repassadas ao parser (parâmetros viram valores)
 * @returns {{ok:boolean, expression:string|null, diagnostics:{line:number,severity:string,code:string,message:string}[]}}
 */
export function translateExpression(source, dialect, options = {}) {
  const spec = specOf(dialect);
  const diagnostics = [], seen = new Set();
  const warn = (severity, code, message) => {
    const key = `${code}\u0000${message}`;
    if (!seen.has(key)) { seen.add(key); diagnostics.push({line: 0, severity, code, message}); }
  };
  let parsed;
  try { parsed = parseBehavioralExpression(source, options); } catch (e) {
    return {ok: false, expression: null, diagnostics: [{line: 0, severity: 'error', code: 'invalid-expression', message: e.message}]};
  }
  if (dialect === 'eevl') {
    let text = source.trim();
    if (text.startsWith('{') && text.endsWith('}')) text = text.slice(1, -1).trim();
    return {ok: true, expression: text, diagnostics};
  }
  if (!DIALECTS[dialect].verified) warn('warning', 'dialect-unverified', dialect === 'ltspice' ? 'LTspice has partial execution evidence only; not every translation has been checked.' : `The ${DIALECTS[dialect].label} translation follows the documentation and has not been fully checked by execution.`);
  try {
    const expression = emitWith(spec, parsed.ast, warn);
    return {ok: true, expression, diagnostics};
  } catch (e) {
    if (!(e instanceof DialectError) && !(e instanceof RangeError) && !(e instanceof SyntaxError)) throw e;
    diagnostics.push({line: 0, severity: 'error', code: 'untranslatable', message: `${DIALECTS[dialect].label}: ${e.message}`});
    return {ok: false, expression: null, diagnostics};
  }
}

const BEHAVIORAL_E = /^([Ee]\S*)\s+(\S+)\s+(\S+)\s+value\s*=\s*\{([^{}]*)\}\s*$/i;
const BEHAVIORAL_G = /^([Gg]\S*)\s+(\S+)\s+(\S+)\s+value\s*=\s*\{([^{}]*)\}\s*$/i;
const LOOKS_BEHAVIORAL = /^[EeGgBb]\S*\s.*\bvalue\s*=|^[Bb]\S*\s/i;

/**
 * Traduz `E<nome> n+ n- VALUE={expr}` e, para LTspice, também `G<nome> ... VALUE={expr}`.
 * Para dialetos 'B', o nome vira `B<resto do nome>`; o chamador isolado verifica referências e colisões.
 * @returns {{ok:boolean, line:string|null, name:string|null, diagnostics:object[]}}
 */
export function translateCard(card, dialect, options = {}) {
  const spec = specOf(dialect);
  const m = BEHAVIORAL_E.exec(String(card).trim()) ?? (dialect === 'ltspice' || dialect === 'eevl' ? BEHAVIORAL_G.exec(String(card).trim()) : null);
  if (!m) return {ok: false, line: null, name: null, diagnostics: [{line: 0, severity: 'error', code: 'not-behavioral-card', message: dialect === 'ltspice' || dialect === 'eevl' ? 'Expected E or G n+ n- VALUE={expression}.' : 'Expected E<name> n+ n- VALUE={expression}.'}]};
  const [, name, plus, minus, source] = m;
  const r = translateExpression(source, dialect, options);
  if (!r.ok) return {ok: false, line: null, name: null, diagnostics: r.diagnostics};
  if (dialect === 'eevl') return {ok: true, line: String(card).trim(), name, diagnostics: r.diagnostics};
  if (spec.card === 'E') return {ok: true, line: `${name} ${plus} ${minus} VALUE={${r.expression}}`, name, diagnostics: r.diagnostics};
  const bName = `B${name.slice(1) || name}`;
  const value = spec.braces ? `{${r.expression}}` : r.expression;
  const quantity = /^g/i.test(name) ? 'I' : 'V';
  return {ok: true, line: `${bName} ${plus} ${minus} ${quantity}=${value}`, name: bName, diagnostics: r.diagnostics};
}

/** H(s) normalizada (den mônico) como texto sem `^`: coeficientes com String() (exatos na volta), potências como produtos. */
function canonicalTransform(tf) {
  const poly = (c) => {
    const n = c.length - 1, terms = [];
    c.forEach((v, i) => {
      if (v === 0) return;
      const k = n - i, coef = v < 0 ? `(${String(v)})` : String(v);
      terms.push(k === 0 ? coef : (v === 1 ? '' : coef + '*') + Array(k).fill('s').join('*'));
    });
    return terms.length ? terms.join('+') : '0';
  };
  return `(${poly(tf.num)})/(${poly(tf.den)})`;
}

/**
 * Traduz um cartão `E<nome> n+ n- LAPLACE {V(a[,b])} = {H(s)}`. `taken` (opcional): nomes/nós já usados no texto, em
 * minúsculas, para os nomes da realização (ngspice/Xyce). `initialStates` (opcional): {nó de estado em minúsculas: valor} do
 * `.ic` da netlist, escritos como `IC=` nos capacitores de estado (ngspice/Xyce). Devolve as linhas que substituem o cartão.
 * @returns {{ok:boolean, lines:string[]|null, name:string|null, diagnostics:object[]}}
 */
export function translateLaplaceCard(card, dialect, {taken = null, initialStates = null} = {}) {
  specOf(dialect);
  const diagnostics = [];
  const D = (severity, code, message) => diagnostics.push({line: 0, severity, code, message});
  let src;
  try { src = parseLaplaceCard(String(card).trim()); } catch (e) { D('error', e.subcode ?? 'laplace-syntax', e.message); return {ok: false, lines: null, name: null, diagnostics}; }
  if (!DIALECTS[dialect].verified) D('warning', 'dialect-unverified', `The ${DIALECTS[dialect].label} LAPLACE translation follows the documentation and has not been checked by running ${DIALECTS[dialect].label} for this feature.`);
  if (dialect === 'eevl') return {ok: true, lines: [String(card).trim()], name: src.name, diagnostics};
  const {a, b} = src.input, h = canonicalTransform(src.tf);
  if (dialect === 'pspice' || dialect === 'ltspice') {
    D('info', 'laplace-canonical', `H(s) of ${src.name} is written as a ratio of polynomials with a monic denominator and products instead of ^.`);
    const input = b === '0' ? `V(${a})` : `V(${a},${b})`;
    const line = dialect === 'pspice' ? `${src.name} ${src.p} ${src.n} LAPLACE {${input}} = {${h}}` : `${src.name} ${src.p} ${src.n} ${a} ${b} Laplace=${h}`;
    return {ok: true, lines: [line], name: src.name, diagnostics};
  }
  const used = taken ?? new Set(String(card).toLowerCase().match(/[a-z0-9_.$:+-]+/g) ?? []);
  const unique = (base, isNode) => {
    let name = base, k = 0;
    for (;;) { const suffix = k ? `_${k}` : ''; name = (base.length + suffix.length > 64 ? base.slice(0, 64 - suffix.length) : base) + suffix; if (!used.has(name.toLowerCase())) break; k++; }
    used.add(name.toLowerCase());
    return isNode ? name.toLowerCase() : name;
  };
  const made = laplaceRealizationCards(src, unique, {initialStates});
  const withIC = made.stateNodes.filter((n) => initialStates?.[n] !== undefined);
  if (withIC.length) D('info', 'laplace-initial-state', `${src.name}: the .ic value of ${withIC.join(', ')} is also written as IC= on the state capacitor (used with UIC; without UIC the .ic holds the node in the operating point).`);
  D('info', 'laplace-realized', `${DIALECTS[dialect].label} has no E … LAPLACE card in this exporter; ${src.name} is written as its linear state-space realization (${made.stateNodes.length} state node(s), docs/LINEAR-SPICE.md).`);
  if (src.tf.den[src.tf.den.length - 1] === 0) D('warning', 'laplace-dc-singular', `${src.name} has a pole at s = 0: the operating point of the realization is singular unless a feedback loop fixes its input (use a transient with UIC).`);
  const comment = `* EEVL LAPLACE ${src.name}: V(${src.p},${src.n}) = H(s)*V(${a},${b}), H(s) = ${h}; linear realization (states ${made.stateNodes.join(' ')})`;
  return {ok: true, lines: [comment, made.card, ...made.extra], name: src.name, diagnostics};
}

/**
 * Traduz uma netlist do EEVL linha a linha. A primeira linha (título), linhas vazias e comentários `*`
 * (inclusive `* @block`) são copiados; cartões `E ... VALUE={...}` e, para LTspice, `G ... VALUE={...}` são traduzidos; os demais cartões e diretivas
 * são copiados sem verificação contra o dialeto (diagnóstico 'verbatim-lines'). Um cartão sem tradução segura
 * é mantido como está e gera erro (ok = false): nunca é removido nem substituído silenciosamente.
 * @param {string} text netlist
 * @param {string} dialect
 * @returns {{ok:boolean, text:string, dialect:object, diagnostics:object[]}}
 */
export function translateNetlist(text, dialect, options = {}) {
  specOf(dialect);
  if (typeof text !== 'string') throw new TypeError('Netlist must be a string');
  const lines = text.replace(/\r\n?/g, '\n').split('\n');
  const diagnostics = [], out = [];
  const D = (line, severity, code, message) => diagnostics.push({line, severity, code, message});
  const names = new Map();
  lines.forEach((l, i) => { if (i > 0) { const t = l.trim().split(/\s+/)[0]; if (t && !/^[*.+;$]/.test(t)) names.set(t.toLowerCase(), i + 1); } });
  // Renaming a current source would invalidate output probes such as I(G1)
  // and simulator-specific @G1[...] references. Refuse rather than export a
  // silently different netlist; title and full-line comments are not probes.
  const currentReferences = new Set();
  for (const raw of lines.slice(1)) {
    const t=raw.slice(0,endOfLineCommentStart(raw)).trim(); if (!t || /^[*;]/.test(t)) continue;
    for (const m of t.matchAll(/\b[IP]\s*\(\s*(G[^(),\s]+)\s*\)|@\s*(G[^\s[\]]+)\s*\[/gi)) currentReferences.add((m[1] ?? m[2]).toLowerCase());
  }
  const emittedNames = new Map();
  let verbatim = 0, previousTranslated = false;
  // directives that only reference nodes (.ic V(__eevl_lap_e1_x1)=…) must not push the realization to other names
  const REF_ONLY = /^\s*\.(ic|nodeset|meas|measure|print|save|plot|probe|four)\b/i;
  const taken = new Set(lines.filter((l, i) => i === 0 || !REF_ONLY.test(l)).join('\n').toLowerCase().match(/[a-z0-9_.$:+-]+/g) ?? []);
  const initialStates = {};
  const IC_ENTRY = /^v\(([^()]+)\)=(\S+)$/i, isStateEntry = (w) => { const m = IC_ENTRY.exec(w); return m && LAPLACE_STATE_NODE.test(m[1].trim().toLowerCase()) ? m : null; };
  for (const l of lines) if (/^\s*\.ic\s/i.test(l)) for (const w of l.trim().split(/\s+/).slice(1)) { const m = isStateEntry(w); if (m) initialStates[m[1].trim().toLowerCase()] = m[2]; }
  if (!DIALECTS[dialect].verified) D(0, 'warning', 'dialect-unverified', dialect === 'ltspice' ? 'LTspice has partial execution evidence only; not every translation has been checked.' : `The ${DIALECTS[dialect].label} translation follows the documentation and has not been fully checked by execution.`);
  lines.forEach((raw, i) => {
    const n = i + 1, t = raw.trim();
    if (i === 0 || !t || t.startsWith('*')) { out.push(raw); previousTranslated = previousTranslated && (!t || t.startsWith('*')); return; }
    if (t.startsWith('+') && previousTranslated) D(n, 'error', 'continuation-unsupported', 'A continuation line after a behavioral card is not supported by the exporter; join the card into one line.');
    if (isLaplaceCard(t)) {
      const r = translateLaplaceCard(t, dialect, {taken, initialStates});
      for (const d of r.diagnostics) if (d.code !== 'dialect-unverified') D(n, d.severity, d.code, d.message);
      out.push(...(r.ok ? r.lines : [raw]));
      previousTranslated = true;
      return;
    }
    if (BEHAVIORAL_E.test(t) || (dialect === 'ltspice' && BEHAVIORAL_G.test(t))) {
      const originalName=t.split(/\s+/)[0];
      if (dialect === 'ltspice' && /^g/i.test(originalName) && currentReferences.has(originalName.toLowerCase())) {
        D(n, 'error', 'current-reference-unsupported', `${originalName} is referenced by an output or device probe; renaming it to a B source would change that reference.`);
        out.push(raw); previousTranslated = true; return;
      }
      const r = translateCard(t, dialect, options);
      for (const d of r.diagnostics) if (d.code !== 'dialect-unverified') D(n, d.severity, d.code, d.message);
      const key=r.name?.toLowerCase(), original=originalName.toLowerCase();
      const existing=key && key!==original ? (names.get(key) ?? emittedNames.get(key)) : undefined;
      if (r.ok && existing !== undefined) {
        D(n, 'error', 'name-collision', `${r.name} is already used on line ${existing}; the card is kept unchanged.`);
        out.push(raw);
      } else {out.push(r.ok ? r.line : raw);if(r.ok)emittedNames.set(key,n);}
      previousTranslated = true;
      return;
    }
    previousTranslated = false;
    if ((dialect === 'ltspice' || dialect === 'pspice') && /^\.ic\s/i.test(t) && t.split(/\s+/).slice(1).some(isStateEntry)) {
      // native LAPLACE: no state node and no known initial condition; never pretend an equivalent
      const words = t.split(/\s+/).slice(1), keep = words.filter((w) => !isStateEntry(w)), gone = words.filter(isStateEntry);
      for (const w of gone) {
        const node = isStateEntry(w)[1].trim().toLowerCase(), src = /^__eevl_lap_(.+)_x\d+(?:_\d+)?$/.exec(node)[1].toUpperCase();
        D(n, 'warning', 'laplace-initial-state', `${w}: initial state of the LAPLACE source ${src} has no equivalent in the native ${DIALECTS[dialect].label} LAPLACE source; it is kept only as a comment (the transient starts from that source's own initial state).`);
        out.push(`* EEVL: ${w} (initial state of LAPLACE source ${src}; Integrator: output at t = 0) not translated to ${DIALECTS[dialect].label}`);
      }
      if (keep.length) { out.push(`.ic ${keep.join(' ')}`); verbatim++; }
      return;
    }
    if (dialect !== 'eevl' && LOOKS_BEHAVIORAL.test(t)) {
      D(n, 'warning', 'not-translated', `Behavioral card in a form the exporter does not translate (supported: ${dialect === 'ltspice' ? 'E/G' : 'E'}<name> n+ n- VALUE={...}); copied verbatim.`);
    }
    out.push(raw);
    verbatim++;
  });
  if (dialect !== 'eevl' && verbatim) D(0, 'info', 'verbatim-lines', `${verbatim} line(s) other than translated behavioral cards were copied verbatim and were not checked against ${DIALECTS[dialect].label}.`);
  return {ok: !diagnostics.some((d) => d.severity === 'error'), text: out.join('\n'), dialect: DIALECTS[dialect], diagnostics};
}
