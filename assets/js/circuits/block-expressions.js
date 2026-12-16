/**
 * Compilação dos blocos Math functions e Logic do EEVL Spice para expressões comportamentais.
 *
 * Módulo puro: sem DOM e sem dependência de aplicativos. Gera apenas texto aceito por
 * parseBehavioralExpression (behavioral-expression.js). Nada é avaliado nem executado aqui.
 *
 * Hipóteses e convenções
 * - Entradas são nomes de nós de tensão (0 = terra); a saída é a expressão de V(saída).
 * - Unidades: todas as grandezas são tensões em volts (V). Ganhos, razões e saídas de funções
 *   são numéricos e interpretados como volts pelo motor. Parâmetros são constantes de compilação.
 * - Apenas números finitos. Nomes de nó seguem o padrão do parser (sem vírgulas, parênteses ou espaços).
 * - Limites: 2 a 16 entradas em Sum, Product, Min, Max e portas lógicas; expressão com no máximo
 *   4096 caracteres para blocos compilados. Expressões acima desse tamanho lançam RangeError.
 *
 * Divide (params.zeroPolicy)
 * - 'error' (padrão): saída = N/D. Se D = 0 em tempo de avaliação, o parser lança erro.
 * - 'clamp': denominador efetivo Dq = D se |D| >= eps; caso contrário Dq = +eps se D >= 0
 *   (sgn(0) = +1) ou Dq = -eps se D < 0. Saída = N/Dq. Como eps > 0, Dq nunca é zero.
 *   O ramo constante do clamp tem derivada nula em relação a D.
 *
 * Min e Max
 * - N entradas são reduzidas por uma árvore binária balanceada de if(a<b,a,b) (ou a>b).
 *   Um encadeamento linear repetiria a subexpressão anterior e cresceria exponencialmente.
 *
 * Portas lógicas (AND, NAND, OR, NOR, XOR, XNOR, NOT)
 * - Booleano de cada entrada: (v(in) > threshold). Threshold padrão: (high + low) / 2.
 * - Saída: high quando a função lógica é verdadeira, senão low. NAND, NOR e XNOR invertem.
 * - XOR de N entradas é paridade, encadeada por comparação (x != b), sem repetir subexpressões.
 * - Comparator: saída = high se v(p,n) > threshold, senão low. Padrão threshold = 0.
 *
 * Descontinuidades e Newton
 * - if, comparações, LIMIT, ABS e TABLE têm derivada apenas do ramo selecionado. Nas portas
 *   lógicas e no Comparator com vs = 0 (padrão) a saída é um degrau: a derivada não existe no limiar
 *   e o Newton pode oscilar perto dele.
 * - AC de pequenos sinais (nonlinear-ac.js): ganho = derivada do ramo selecionado no ponto de operação; exatamente num
 *   limiar ou bico (portas e Comparator com vs = 0, limites do Limiter, empate de Min/Max, breakpoint de Table) o AC é
 *   recusado com AC_BEHAVIORAL_NONDIFFERENTIABLE (docs/NONLINEAR-DC.md, "AC de fontes comportamentais").
 *
 * Transição suave (params.vs, V; portas e Comparator)
 * - vs = 0 (padrão, ou ausente): o degrau acima, com o MESMO texto de sempre (netlists antigas idênticas byte a byte).
 * - vs > 0 (VS_MIN <= vs <= VS_MAX): cada entrada vira t_i = tanh((v_i - threshold)/vs) e o booleano contínuo
 *   x_i = (1 + t_i)/2 = 1/(1 + exp(-2 (v_i - threshold)/vs)) (logística); a porta combina por álgebra contínua:
 *   AND g = Π x_i, OR g = 1 - Π (1 - x_i), NOT g = 1 - x, XOR g = (1 - Π (1 - 2 x_i))/2 = (1 - Π (-t_i))/2 (paridade);
 *   NAND, NOR, XNOR = 1 - g. Saída = low + (high - low)·g, escrita como combinação convexa high·g + low·(1 - g), cada peso
 *   como produto próprio (1 - x_i = (1 - t_i)/2; termos com nível 0 omitidos, nível 1 sem fator): AND high·Π x_i + low·(1 - Π x_i);
 *   OR high·(1 - Π (1 - x_i)) + low·Π (1 - x_i); NOT high·(1 - x) + low·x; XOR/XNOR com g = 0,5 ∓ 0,5·(-1)^N·Π t_i;
 *   Comparator high·x + low·(1 - x) com x = (1 + tanh((v(+,-) - threshold)/vs))/2. Na saturação cada peso vale exatamente
 *   0 ou 1, logo a saída é exatamente o literal high ou low (bit a bit igual à porta dura, para quaisquer níveis).
 * - Derivada no limiar de uma entrada (demais entradas saturadas no valor que a deixa ativa): ±Δ/(2·vs), Δ = high - low; 10 %-90 % da
 *   transição de uma entrada em 2·atanh(0,8)·vs ≈ 2,197·vs. Com |v - threshold| >= 20·vs, tanh = ±1 exatamente em
 *   precisão dupla (|1 - tanh(19,1)| < 2^-53): a saída é igual à da lógica dura e a derivada é 0.
 * - Domínio numérico: tanh é limitada e nunca transborda (Math.tanh(±1e308) = ±1); a forma logística 1/(1 + exp(-u))
 *   faria exp transbordar para u < -709,78 (o parser recusa resultado não finito), por isso não é usada. Com
 *   vs >= VS_MIN = 1e-12 V, (v - threshold)/vs só transborda para |v - threshold| > 1,8e296 V.
 * - Divergência deliberada em relação à lógica dura: dentro da faixa |v - threshold| < 20·vs a saída é intermediária
 *   (exatamente m no limiar de uma entrada ativa); fora dela, idêntica.
 *
 * Math Function
 * - Usa somente as funções de MATH_FUNCTIONS, com a aridade indicada. min e max aqui têm
 *   aridade 2; as versões de N entradas são os blocos Min e Max.
 */

const MIN_INPUTS = 2;
const MAX_INPUTS = 16;
const MAX_EXPRESSION_LENGTH = 4096; // limite dos blocos compilados, distinto de fontes genéricas
const NODE_PATTERN = /^[a-z0-9_.$:+-]+$/i;

/** Funções aceitas em Math Function: nome -> aridade. Todas devem existir em behavioral-expression.js. */
export const MATH_FUNCTIONS = Object.freeze({
  sqrt: 1, sin: 1, cos: 1, tan: 1, asin: 1, acos: 1, atan: 1,
  sinh: 1, cosh: 1, tanh: 1, exp: 1, ln: 1, log10: 1,
  atan2: 2, min: 2, max: 2,
});

/** Limites da largura de transição vs (V) quando não nula: abaixo de VS_MIN o argumento de tanh poderia transbordar. */
export const VS_MIN = 1e-12;
export const VS_MAX = 1e9;
const VS_PARAM = Object.freeze({unit: 'V', default: 0, description: `largura de transição: 0 = degrau; senão ${VS_MIN} a ${VS_MAX}`});
const LOGIC_PARAMS = Object.freeze({
  high: {unit: 'V', default: 1, description: 'nível da saída verdadeira'},
  low: {unit: 'V', default: 0, description: 'nível da saída falsa'},
  threshold: {unit: 'V', default: null, description: 'limiar de decisão; padrão (high + low) / 2'},
  vs: VS_PARAM,
});

/** Metadados para a interface (Inspector) e para validação de configuração. */
export const BLOCK_KINDS = Object.freeze([
  Object.freeze({kind: 'gain', family: 'math', inputs: Object.freeze({min: 1, max: 1}),
    params: Object.freeze({k: Object.freeze({unit: 'V/V', default: 1, required: false, description: 'ganho: V = k * v(in)'})})}),
  Object.freeze({kind: 'sum', family: 'math', inputs: Object.freeze({min: MIN_INPUTS, max: MAX_INPUTS}),
    params: Object.freeze({signs: Object.freeze({unit: '-', default: 'todas +', description: 'string de + e -, uma posição por entrada'})})}),
  Object.freeze({kind: 'product', family: 'math', inputs: Object.freeze({min: MIN_INPUTS, max: MAX_INPUTS}), params: Object.freeze({})}),
  Object.freeze({kind: 'divide', family: 'math', inputs: Object.freeze({min: 2, max: 2, names: Object.freeze(['N', 'D'])}),
    params: Object.freeze({
      zeroPolicy: Object.freeze({unit: '-', default: 'error', values: Object.freeze(['error', 'clamp'])}),
      eps: Object.freeze({unit: 'V', default: null, required: false, description: 'obrigatório e > 0 somente com zeroPolicy clamp'}),
    })}),
  Object.freeze({kind: 'min', family: 'math', inputs: Object.freeze({min: MIN_INPUTS, max: MAX_INPUTS}), params: Object.freeze({})}),
  Object.freeze({kind: 'max', family: 'math', inputs: Object.freeze({min: MIN_INPUTS, max: MAX_INPUTS}), params: Object.freeze({})}),
  Object.freeze({kind: 'mathFunction', family: 'math', inputs: Object.freeze({byFunction: true}),
    params: Object.freeze({fn: Object.freeze({unit: '-', default: null, required: true, values: Object.freeze(Object.keys(MATH_FUNCTIONS))})})}),
  Object.freeze({kind: 'limiter', family: 'math', inputs: Object.freeze({min: 1, max: 1}),
    params: Object.freeze({
      lo: Object.freeze({unit: 'V', default: null, required: true}),
      hi: Object.freeze({unit: 'V', default: null, required: true, description: 'deve ser maior que lo'}),
    })}),
  Object.freeze({kind: 'table', family: 'math', inputs: Object.freeze({min: 1, max: 1}),
    params: Object.freeze({points: Object.freeze({unit: 'V (x), V (y)', default: null, required: true,
      description: '2 a 64 pares [x, y] com x estritamente crescente'})})}),
  Object.freeze({kind: 'comparator', family: 'logic', inputs: Object.freeze({min: 2, max: 2, names: Object.freeze(['+', '-'])}),
    params: Object.freeze({
      high: LOGIC_PARAMS.high,
      low: LOGIC_PARAMS.low,
      threshold: Object.freeze({unit: 'V', default: 0, description: 'limiar sobre v(+,-)'}),
      vs: VS_PARAM,
    })}),
  Object.freeze({kind: 'not', family: 'logic', inputs: Object.freeze({min: 1, max: 1}), params: LOGIC_PARAMS}),
  ...['and', 'nand', 'or', 'nor', 'xor', 'xnor'].map(kind => Object.freeze({
    kind, family: 'logic', inputs: Object.freeze({min: MIN_INPUTS, max: MAX_INPUTS}), params: LOGIC_PARAMS,
  })),
]);

const KIND_NAMES = new Set(BLOCK_KINDS.map(b => b.kind));

const isPlainObject = x => x !== null && typeof x === 'object' && !Array.isArray(x);

function realNumber(x, what) {
  if (typeof x !== 'number') throw new TypeError(`${what} must be a number`);
  if (!Number.isFinite(x)) throw new RangeError(`${what} must be finite`);
  return x;
}

function positiveNumber(x, what) {
  realNumber(x, what);
  if (x <= 0) throw new RangeError(`${what} must be greater than zero`);
  return x;
}

/** Number literal accepted by the parser; negatives are parenthesized so that -2^2 cannot change meaning. */
const lit = x => (x < 0 ? `(${String(x)})` : String(x));

function nodeName(name) {
  if (typeof name !== 'string') throw new TypeError('Node name must be a string');
  if (!NODE_PATTERN.test(name)) throw new RangeError(`Invalid node name "${name}"`);
  return name.toLowerCase();
}

const volt = n => `v(${n})`;

function inputNodes(kind, inputs, min, max) {
  if (!Array.isArray(inputs)) throw new TypeError(`${kind}: inputs must be an array of node names`);
  if (inputs.length < min || inputs.length > max) {
    const expected = min === max ? `${min}` : `${min} to ${max}`;
    throw new RangeError(`${kind} expects ${expected} inputs, got ${inputs.length}`);
  }
  return inputs.map(nodeName);
}

function paramsOf(kind, params, allowed) {
  if (params === undefined) return {};
  if (!isPlainObject(params)) throw new TypeError(`${kind}: params must be an object`);
  for (const key of Object.keys(params)) {
    if (!allowed.includes(key)) throw new TypeError(`${kind}: unknown parameter "${key}"`);
  }
  return params;
}

const valueOr = (p, key, fallback) => (p[key] === undefined ? fallback : p[key]);

function finish(expression) {
  if (expression.length > MAX_EXPRESSION_LENGTH) {
    throw new RangeError(`Compiled expression has ${expression.length} characters; the limit is ${MAX_EXPRESSION_LENGTH}`);
  }
  return expression;
}

/** Balanced binary reduction; each combine(a, b) text appears exactly once per tree level. */
function reduceTree(items, combine) {
  if (items.length === 1) return items[0];
  const mid = Math.ceil(items.length / 2);
  return combine(reduceTree(items.slice(0, mid), combine), reduceTree(items.slice(mid), combine));
}

/** Output levels and decision threshold of a logic block; the threshold defaults to (high + low) / 2. */
function logicLevels(kind, p) {
  const high = realNumber(valueOr(p, 'high', 1), `${kind} high`);
  const low = realNumber(valueOr(p, 'low', 0), `${kind} low`);
  const threshold = realNumber(valueOr(p, 'threshold', (high + low) / 2), `${kind} threshold`);
  return {high: lit(high), low: lit(low), threshold: lit(threshold), vs: smoothWidth(kind, p), values: {high, low, threshold}};
}

/** Transition width vs of a logic block: 0 (hard step) or a number in [VS_MIN, VS_MAX]. */
function smoothWidth(kind, p) {
  const vs = realNumber(valueOr(p, 'vs', 0), `${kind} vs`);
  if (vs === 0) return 0;
  if (!(vs >= VS_MIN && vs <= VS_MAX)) throw new RangeError(`${kind} vs must be 0 (hard step) or between ${VS_MIN} and ${VS_MAX} V`);
  return vs;
}

/**
 * Smooth form of a logic block (vs > 0); see "Transição suave" above. `args` are the sensed texts, e.g. v(a) or v(p,n).
 * Written as the convex combination high·w + low·(1 - w) with both weights as their own products: at saturation each weight
 * is exactly 0 or 1, so the output is exactly the literal high or low (as the hard gate), whatever the levels.
 */
function smoothLogic(kind, args, {high, low, threshold}, vs) {
  const th = threshold === 0 ? (x) => x : (x) => `(${x}-${lit(threshold)})`;
  const t = (x) => `tanh(${th(x)}/${lit(vs)})`;
  const x = (a) => `(0.5+0.5*${t(a)})`, c = (a) => `(0.5-0.5*${t(a)})`;
  const prod = (f) => args.map(f).join('*');
  const level = (k, w) => (k === 0 ? null : k === 1 ? w : `${lit(k)}*${w}`);
  const out = (wHigh, wLow) => [level(high, wHigh), level(low, wLow)].filter(Boolean).join('+') || '0';
  switch (kind) {
    case 'comparator': return out(x(args[0]), c(args[0]));
    case 'not': return out(c(args[0]), x(args[0]));
    case 'and': return out(prod(x), `(1-${prod(x)})`);
    case 'nand': return out(`(1-${prod(x)})`, prod(x));
    case 'or': return out(`(1-${prod(c)})`, prod(c));
    case 'nor': return out(prod(c), `(1-${prod(c)})`);
    case 'xor': case 'xnor': {
      // g_xor = (1 - (-1)^N Π t_i)/2 = 0.5 + k·Π t_i with k = -0.5·(-1)^N; g_xnor = 1 - g_xor
      const k = (args.length % 2 === 0 ? -0.5 : 0.5) * (kind === 'xor' ? 1 : -1), p = prod(t);
      return out(`(0.5+${lit(k)}*${p})`, `(0.5+${lit(-k)}*${p})`);
    }
    default: throw new RangeError(`Unknown logic kind "${kind}"`);
  }
}

/**
 * Compile one block to a behavioral expression for V(output).
 * @param {string} kind one of BLOCK_KINDS[].kind
 * @param {{inputs: string[], params?: object}} config node names and constant parameters
 * @returns {string}
 */
export function compileBlock(kind, {inputs, params} = {}) {
  if (typeof kind !== 'string') throw new TypeError('Block kind must be a string');
  if (!KIND_NAMES.has(kind)) throw new RangeError(`Unknown block kind "${kind}"`);
  const meta = BLOCK_KINDS.find(b => b.kind === kind);
  const allowed = Object.keys(meta.params);
  const p = paramsOf(kind, params, allowed);

  switch (kind) {
    case 'gain': {
      const [x] = inputNodes(kind, inputs, 1, 1);
      return finish(`${lit(realNumber(valueOr(p, 'k', 1), 'gain k'))}*${volt(x)}`);
    }
    case 'sum': {
      const list = inputNodes(kind, inputs, MIN_INPUTS, MAX_INPUTS);
      const signs = valueOr(p, 'signs', '+'.repeat(list.length));
      if (typeof signs !== 'string' || signs.length !== list.length || !/^[+-]+$/.test(signs)) {
        throw new RangeError(`sum signs must be a string of ${list.length} characters, each + or -`);
      }
      return finish(list.map((n, i) => {
        const sign = signs[i] === '-' ? '-' : (i === 0 ? '' : '+');
        return `${sign}${volt(n)}`;
      }).join(''));
    }
    case 'product': {
      const list = inputNodes(kind, inputs, MIN_INPUTS, MAX_INPUTS);
      return finish(list.map(volt).join('*'));
    }
    case 'divide': {
      const [num, den] = inputNodes(kind, inputs, 2, 2);
      const policy = valueOr(p, 'zeroPolicy', 'error');
      if (policy === 'error') {
        if (p.eps !== undefined) throw new TypeError("divide: params.eps applies only to zeroPolicy 'clamp'");
        return finish(`${volt(num)}/${volt(den)}`);
      }
      if (policy !== 'clamp') throw new RangeError(`divide zeroPolicy must be 'error' or 'clamp', got "${policy}"`);
      if (p.eps === undefined) throw new TypeError("divide: params.eps is required when zeroPolicy is 'clamp'");
      const eps = positiveNumber(p.eps, 'divide eps');
      const d = volt(den);
      const effective = `if(abs(${d})<${lit(eps)},if(${d}<0,${lit(-eps)},${lit(eps)}),${d})`;
      return finish(`${volt(num)}/(${effective})`);
    }
    case 'min':
    case 'max': {
      const list = inputNodes(kind, inputs, MIN_INPUTS, MAX_INPUTS);
      const op = kind === 'min' ? '<' : '>';
      return finish(reduceTree(list.map(volt), (a, b) => `if((${a})${op}(${b}),(${a}),(${b}))`));
    }
    case 'mathFunction': {
      const fn = valueOr(p, 'fn', undefined);
      if (typeof fn !== 'string' || !Object.hasOwn(MATH_FUNCTIONS, fn)) {
        throw new RangeError(`Unsupported math function "${fn}"`);
      }
      const arity = MATH_FUNCTIONS[fn];
      const list = inputNodes(`mathFunction ${fn}`, inputs, arity, arity);
      return finish(`${fn}(${list.map(volt).join(',')})`);
    }
    case 'limiter': {
      const [x] = inputNodes(kind, inputs, 1, 1);
      if (p.lo === undefined || p.hi === undefined) throw new TypeError('limiter requires params.lo and params.hi');
      const lo = realNumber(p.lo, 'limiter lo');
      const hi = realNumber(p.hi, 'limiter hi');
      if (!(lo < hi)) throw new RangeError('limiter requires lo < hi');
      return finish(`limit(${volt(x)},${lit(lo)},${lit(hi)})`);
    }
    case 'table': {
      const [x] = inputNodes(kind, inputs, 1, 1);
      const points = p.points;
      if (points === undefined) throw new TypeError('table requires params.points');
      if (!Array.isArray(points) || points.length < 2 || points.length > 64) {
        throw new RangeError('table points must be an array of 2 to 64 [x, y] pairs');
      }
      let previous = -Infinity;
      const args = [];
      for (const pair of points) {
        if (!Array.isArray(pair) || pair.length !== 2) throw new TypeError('each table point must be [x, y]');
        const px = realNumber(pair[0], 'table x');
        const py = realNumber(pair[1], 'table y');
        if (!(px > previous)) throw new RangeError('table x values must be strictly increasing');
        previous = px;
        args.push(lit(px), lit(py));
      }
      return finish(`TABLE(${volt(x)},${args.join(',')})`);
    }
    case 'comparator': {
      const [pos, neg] = inputNodes(kind, inputs, 2, 2);
      const {high, low, vs, values} = logicLevels(kind, {...p, threshold: valueOr(p, 'threshold', 0)});
      const threshold = lit(realNumber(valueOr(p, 'threshold', 0), 'comparator threshold'));
      if (vs) return finish(smoothLogic(kind, [`v(${pos},${neg})`], values, vs));
      return finish(`if(v(${pos},${neg})>${threshold},${high},${low})`);
    }
    case 'not': {
      const [x] = inputNodes(kind, inputs, 1, 1);
      const {high, low, threshold, vs, values} = logicLevels(kind, p);
      if (vs) return finish(smoothLogic(kind, [volt(x)], values, vs));
      return finish(`if(${volt(x)}>${threshold},${low},${high})`);
    }
    case 'and': case 'nand': case 'or': case 'nor': case 'xor': case 'xnor': {
      const list = inputNodes(kind, inputs, MIN_INPUTS, MAX_INPUTS);
      const {high, low, threshold, vs, values} = logicLevels(kind, p);
      if (vs) return finish(smoothLogic(kind, list.map(volt), values, vs));
      const bools = list.map(n => `(${volt(n)}>${threshold})`);
      if (kind === 'xor' || kind === 'xnor') {
        let parity = bools[0];
        for (let i = 1; i < bools.length; i++) parity = `((${parity})!=${bools[i]})`;
        return finish(kind === 'xor' ? `if(${parity},${high},${low})` : `if(${parity},${low},${high})`);
      }
      const joined = bools.join(kind === 'and' || kind === 'nand' ? '&' : '|');
      const invert = kind === 'nand' || kind === 'nor';
      return finish(invert ? `if(${joined},${low},${high})` : `if(${joined},${high},${low})`);
    }
    default:
      throw new RangeError(`Unknown block kind "${kind}"`);
  }
}
