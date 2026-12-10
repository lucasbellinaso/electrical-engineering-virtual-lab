/**
 * Fonte de tensão dinâmica `LAPLACE` do EEVL Spice: leitura do cartão e realização equivalente em elementos lineares.
 *
 * Cartão (forma PSpice, a única aceita):
 *   E<nome> <n+> <n-> LAPLACE {V(<a>[,<b>])} = {<H(s)>}
 * V(n+) − V(n−) = y(t), com Y(s) = H(s)·U(s) e u = V(a) − V(b) (b = 0 se omitido). A entrada é só uma tensão sensada
 * (V(a) ou V(a,b)); qualquer outra expressão é recusada. H(s) é uma expressão racional em `s` (rad/s) com números
 * (sufixos SPICE), a constante `pi`, + − * / ^ (expoente inteiro constante, |k| ≤ 16) e parênteses; parâmetros `.param` já chegam
 * substituídos por netlist-expand.js (o nome `s` é reservado à variável de Laplace dentro do cartão). Funções, V(),
 * TEMP e comparações são recusados. Um número seguido de letras que não são sufixo SPICE (`2s`, `1ms`) é recusado:
 * o tokenizador SPICE leria `2s` como 2.
 *
 * O modelo interno é estruturado e independente da sintaxe: core/rational-tf.js (num/den, próprio, ordem ≤ 8).
 *
 * Realização (expandLaplaceSources): a realização escalada de realizeRationalTF,
 *   (1/ω0)·dx/dt = A x + B u,   y = C x + D u,
 * vira elementos lineares que todos os motores já resolvem (DC, varredura DC, AC e transiente, linear ou não linear):
 *   - um nó de estado `__eevl_lap_<nome>_x<i>` por estado, com capacitor 1/ω0 F ao terra (`Clap__eevl_…`);
 *   - para cada A_ij ≠ 0 e B_i ≠ 0, uma VCCS `Glap__eevl_…` do terra para o nó de estado (corrente injetada A_ij·x_j ou B_i·u);
 *   - saída: se y tem um único termo, o próprio cartão vira `E<nome> n+ n- <nó> <ref> <ganho>`; senão, um nó de soma
 *     `__eevl_lap_<nome>_y` com resistor de 1 Ω ao terra recebe as correntes C_j·x_j e D·u e o cartão vira
 *     `E<nome> n+ n- __eevl_lap_<nome>_y 0 1`. O nome do cartão (e a corrente de ramo I(E<nome>)) é preservado.
 * KCL no nó de estado: (1/ω0)·dx_i/dt = Σ A_ij x_j + B_i u, exatamente a equação de estado. Portanto:
 *   - DC: os estados ficam no equilíbrio A x + B u = 0 e y = H(0)·u; com polo na origem (integrador) a matriz MNA é
 *     singular, a não ser que uma realimentação externa fixe a entrada — o erro vira LAPLACE_DC_SINGULAR (analysis-core);
 *   - AC: (jω/ω0 − A) x = B u, logo y = H(jω)·u exatamente (a menos de arredondamento);
 *   - transiente: os estados são tensões de capacitor integradas pelo mesmo método (trapezoidal/Euler implícito), passo
 *     e controle de erro local dos demais capacitores. Condição inicial: a do ponto de operação (estados em equilíbrio)
 *     ou, com `.tran … UIC`, estados nulos (capacitores com 0 V); `.ic V(__eevl_lap_<nome>_x<i>)=…` fixa um estado: sem UIC,
 *     o nó fica preso no ponto de operação de t = 0; com UIC, vira `IC=` do capacitor de estado (applyLaplaceStateIC, chamado por
 *     analysis-core.js), como no SPICE. O bloco Integrator com saída inicial y0 escreve esse `.ic` (firstOrderInitialState).
 * As linhas geradas ficam no fim do texto (antes de `.end`); a linha do cartão original mantém seu número.
 * Os nós de estado não têm caminho DC por R/V/L; linear-netlist.js os isenta da verificação topológica (a singularidade,
 * quando existe, é detectada pela fatoração LU).
 */
import {parseBehavioralExpression} from './behavioral-expression.js';
import {rationalTF, realizeRationalTF, originPoleCount, RATIONAL_TF_LIMITS} from '../core/rational-tf.js';
import {ptrim, pmul, padd, pscale} from '../core/polynomial.js';
import {endOfLineCommentStart} from '../../vendor/spice-ts/solver/dist/parser/end-of-line-comment.js';

export const LAPLACE_LIMITS = Object.freeze({maxOrder: RATIONAL_TF_LIMITS.maxOrder, maxIntermediateDegree: 32, maxExponent: 16, maxSources: 64});
/** Nós de estado gerados (isentos da verificação de referência DC por R/V/L), com o sufixo `_<k>` que unique() acrescenta em colisão. */
export const LAPLACE_STATE_NODE = /^__eevl_lap_.+_x\d+(?:_\d+)?$/;
const CARD = /^\s*(e\S*)\s+(\S+)\s+(\S+)\s+laplace\s*\{([^{}]*)\}\s*=\s*\{([^{}]*)\}\s*$/i;
const SPICE_SUFFIX = /^(f|p|n|u|m|k|meg|g|t|mil)$/i;
const NUMBER = /(?:\d+\.?\d*|\.\d+)(?:e[+-]?\d+)?([a-z]*)/gi;

const fail = (subcode, message, lineNumber) => { throw Object.assign(new Error(message), {code: 'PARSE_ERROR', subcode, ...(lineNumber ? {lineNumber} : {})}); };

/** Verdadeiro se a linha (sem continuação) é um cartão E … LAPLACE. */
export const isLaplaceCard = (line) => /^\s*e\S*\s+\S+\s+\S+\s+laplace\b/i.test(String(line));

/* ------------------------------------------------------- H(s) como razão de polinômios */

const R = (num, den = [1]) => {
  let n = ptrim(num), d = ptrim(den);
  if (d.length === 1) { const k = d[0]; n = n.map((v) => v / k); d = [1]; }
  if (Math.max(n.length, d.length) - 1 > LAPLACE_LIMITS.maxIntermediateDegree) throw new RangeError(`H(s) exceeds degree ${LAPLACE_LIMITS.maxIntermediateDegree} while being expanded`);
  if (![...n, ...d].every(Number.isFinite)) throw new RangeError('H(s) has non-finite coefficients');
  return {n, d};
};
const isZero = (p) => p.length === 1 && p[0] === 0;
const mul = (a, b) => R(pmul(a.n, b.n), pmul(a.d, b.d));
const div = (a, b) => { if (isZero(b.n)) throw new RangeError('H(s) divides by zero'); return R(pmul(a.n, b.d), pmul(a.d, b.n)); };
const add = (a, b, sign = 1) => R(padd(pmul(a.n, b.d), pscale(pmul(b.n, a.d), sign)), pmul(a.d, b.d));

/**
 * Converte o texto de H(s) em {num, den} (rationalTF). Lança SyntaxError/RangeError com mensagem explicativa.
 * @param {string} text expressão sem as chaves externas
 * @param {{maxOrder?:number}} [options]
 */
export function parseLaplaceTransform(text, {maxOrder = LAPLACE_LIMITS.maxOrder} = {}) {
  return parseLaplaceRational(text, {maxOrder}).tf;
}

/**
 * Como parseLaplaceTransform, mas devolve também os polinômios como escritos: {num, den, tf}. num/den são N(s) e D(s) obtidos
 * da expressão (potências decrescentes, zeros à esquerda removidos, fator comum exato s^k cancelado como em rationalTF, D NÃO
 * normalizado: `1/(1+s/1k)` dá num [1], den [0.001, 1]); tf = rationalTF(num, den) é o modelo que a simulação usa.
 * Reescrever num/den como texto (String exato) e ler de novo dá os mesmos números, logo a mesma realização.
 */
export function parseLaplaceRational(text, {maxOrder = LAPLACE_LIMITS.maxOrder} = {}) {
  if (typeof text !== 'string') throw new TypeError('H(s) must be a string');
  let src = text.trim();
  if (src.startsWith('{') && src.endsWith('}')) src = src.slice(1, -1).trim();
  for (const m of src.matchAll(NUMBER)) {
    const before = m.index > 0 ? src[m.index - 1] : '';
    if (/[a-z_$.]/i.test(before)) continue;   // dígitos dentro de um identificador
    if (m[1] && !SPICE_SUFFIX.test(m[1])) throw new SyntaxError(`"${m[0]}" is ambiguous in H(s): write the product explicitly (for example 2*s) or a valid SPICE scale suffix`);
  }
  const {ast} = parseBehavioralExpression(src, {parameters: {s: 0, pi: Math.PI}});
  const ev = (node) => {
    switch (node.type) {
      case 'const':
        if (node.ref === 'param' && node.name === 's') return R([1, 0]);
        if (node.ref === 'temp') throw new SyntaxError('TEMP is not allowed in H(s)');
        return R([node.value]);
      case 'unary':
        if (node.op === '-') { const a = ev(node.arg); return R(pscale(a.n, -1), a.d); }
        if (node.op === '+') return ev(node.arg);
        throw new SyntaxError(`Operator ${node.op} is not allowed in H(s)`);
      case 'binary': {
        if (node.op === '+' || node.op === '-') return add(ev(node.left), ev(node.right), node.op === '+' ? 1 : -1);
        if (node.op === '*') return mul(ev(node.left), ev(node.right));
        if (node.op === '/') return div(ev(node.left), ev(node.right));
        if (node.op === '^') {
          const e = ev(node.right);
          if (e.n.length !== 1 || e.d.length !== 1) throw new SyntaxError('The exponent in H(s) must not depend on s');
          const k = e.n[0];
          if (!Number.isInteger(k) || Math.abs(k) > LAPLACE_LIMITS.maxExponent) throw new RangeError(`The exponent in H(s) must be an integer between -${LAPLACE_LIMITS.maxExponent} and ${LAPLACE_LIMITS.maxExponent}`);
          const base = ev(node.left);
          let r = R([1]);
          for (let i = 0; i < Math.abs(k); i++) r = mul(r, base);
          return k < 0 ? div(R([1]), r) : r;
        }
        throw new SyntaxError(`Operator ${node.op} is not allowed in H(s)`);
      }
      case 'voltage': throw new SyntaxError('V() is not allowed in H(s): the input goes in the first braces');
      default: throw new SyntaxError(`${node.name ?? node.type} is not allowed in H(s): only numbers, s, + - * / ^ and parentheses`);
    }
  };
  const r = ev(ast);
  const tf = rationalTF(r.n, r.d, {maxOrder});
  let n = r.n.slice(), d = r.d.slice();
  if (n.length === 1 && n[0] === 0) d = [1];
  while (n.length > 1 && d.length > 1 && n[n.length - 1] === 0 && d[d.length - 1] === 0) { n.pop(); d.pop(); }
  return {num: n, den: d, tf};
}

/** Partes textuais de um cartão E … LAPLACE, sem validar o conteúdo das chaves; null se a forma não confere. */
export function splitLaplaceCard(card) {
  const m = CARD.exec(String(card));
  if (!m) return null;
  return {name: m[1], p: m[2], n: m[3], inputText: m[4].trim(), transform: m[5].trim()};
}

/**
 * Lê um cartão E … LAPLACE (já sem continuações).
 * @returns {{name:string, p:string, n:string, input:{a:string, b:string}, inputText:string, transform:string, tf:object}}
 */
export function parseLaplaceCard(card, {lineNumber} = {}) {
  const m = CARD.exec(String(card));
  if (!m) fail('laplace-syntax', 'Expected E<name> n+ n- LAPLACE {V(a[,b])} = {H(s)}', lineNumber);
  const [, name, p, n, inputText, transform] = m;
  let input;
  try { input = parseBehavioralExpression(inputText).ast; } catch (e) { fail('laplace-input', `Invalid LAPLACE input: ${e.message}`, lineNumber); }
  if (input.type !== 'voltage') fail('laplace-input', 'The LAPLACE input must be a single sensed voltage V(a) or V(a,b)', lineNumber);
  if (p.toLowerCase() === n.toLowerCase()) fail('laplace-syntax', 'LAPLACE source terminals must differ', lineNumber);
  let tf;
  try { tf = parseLaplaceTransform(transform); } catch (e) { fail(e.code === 'TF_IMPROPER' ? 'laplace-improper' : e.code === 'TF_ORDER' ? 'laplace-order' : 'laplace-transform', `Invalid LAPLACE H(s) of ${name}: ${e.message}`, lineNumber); }
  return {name, p, n, input: {a: input.a, b: input.b}, inputText: inputText.trim(), transform: transform.trim(), tf};
}

const fmt = (v) => { const s = String(v); return s === '-0' ? '0' : s; };

/**
 * Cartões lineares que realizam uma fonte (ver cabeçalho). `unique(base)` devolve um nome livre. `initialStates` (opcional):
 * {nó de estado: volts} escritos como `IC=` nos capacitores de estado (exportação para ngspice/Xyce; valem só com UIC).
 * @returns {{card:string, extra:string[], stateNodes:string[], stateCapacitors:string[], realization:object}}
 */
export function laplaceRealizationCards(source, unique, {initialStates = null} = {}) {
  const r = realizeRationalTF(source.tf), {a, b} = source.input, nm = source.name.toLowerCase();
  const node = (suffix) => unique(`__eevl_lap_${nm}_${suffix}`, true);
  const el = (prefix, suffix) => unique(`${prefix}lap__eevl_${nm}_${suffix}`, false);
  const states = Array.from({length: r.n}, (_, i) => node(`x${i + 1}`)), extra = [], caps = [];
  for (let i = 0; i < r.n; i++) {
    caps.push(el('C', `x${i + 1}`));
    const ic = initialStates?.[states[i]];
    extra.push(`${caps[i]} ${states[i]} 0 ${fmt(1 / r.omega0)}${ic === undefined ? '' : ` IC=${fmt(ic)}`}`);
    for (let j = 0; j < r.n; j++) if (r.A[i][j] !== 0) extra.push(`${el('G', `a${i + 1}_${j + 1}`)} 0 ${states[i]} ${states[j]} 0 ${fmt(r.A[i][j])}`);
    if (r.B[i] !== 0) extra.push(`${el('G', `b${i + 1}`)} 0 ${states[i]} ${a} ${b} ${fmt(r.B[i])}`);
  }
  const terms = [];
  for (let j = 0; j < r.n; j++) if (r.C[j] !== 0) terms.push({cp: states[j], cn: '0', gain: r.C[j], name: `c${j + 1}`});
  if (r.D !== 0) terms.push({cp: a, cn: b, gain: r.D, name: 'd'});
  let card;
  if (terms.length === 0) card = `${source.name} ${source.p} ${source.n} ${a} ${b} 0`;
  else if (terms.length === 1) card = `${source.name} ${source.p} ${source.n} ${terms[0].cp} ${terms[0].cn} ${fmt(terms[0].gain)}`;
  else {
    const y = node('y');
    extra.push(`${el('R', 'y')} ${y} 0 1`);
    for (const t of terms) extra.push(`${el('G', t.name)} 0 ${y} ${t.cp} ${t.cn} ${fmt(t.gain)}`);
    card = `${source.name} ${source.p} ${source.n} ${y} 0 1`;
  }
  return {card, extra, stateNodes: states, stateCapacitors: caps, realization: r};
}

/**
 * Valor do estado x1 que dá a saída y0 em t = 0, para H(s) de ordem 1 com D = 0 (a saída é C1·x1 na realização):
 * x1 = y0 / C1. Integrador 1/s: ω0 = 1 (ganho de alta frequência |b0| = 1), forma controlável A = [0], B = [1], C = [1],
 * σ = max|C| = 1, logo C1 = 1, capacitor de 1 F e x1 = y0 exatamente (sem arredondamento). Lança RangeError para outras ordens
 * ou com D ≠ 0 (a saída não é função só do estado).
 */
export function firstOrderInitialState(tf, y0) {
  if (typeof y0 !== 'number' || !Number.isFinite(y0)) throw new RangeError('y0 must be a finite number');
  const r = realizeRationalTF(tf);
  if (r.n !== 1 || r.D !== 0 || r.C[0] === 0) throw new RangeError('firstOrderInitialState: H(s) must be of order 1 with no direct term');
  const x = y0 / r.C[0];
  return Object.is(x, -0) ? 0 : x;
}

/**
 * `.ic` sobre nós de estado com `.tran … UIC` (semântica SPICE: com UIC, as tensões do `.ic` dão a condição inicial dos
 * capacitores sem IC=). Cada nó de estado `__eevl_lap_<nome>_x<i>` só tem o seu capacitor ao terra, então a entrada do `.ic`
 * vira `IC=<valor>` nesse capacitor e sai do `.ic` (sem UIC, nada muda: o `.ic` fixa o nó no ponto de operação).
 * @param {string} text netlist já expandida por expandLaplaceSources
 * @param {Array<{stateNodes:string[], stateCapacitors:string[]}>} sources
 * @param {Object<string,number>} ic `.ic` (nó em minúsculas -> volts)
 * @returns {{text:string, ic:Object<string,number>}}
 */
export function applyLaplaceStateIC(text, sources, ic) {
  const capOf = new Map();
  for (const s of sources ?? []) (s.stateNodes ?? []).forEach((n, i) => { if (s.stateCapacitors?.[i]) capOf.set(n.toLowerCase(), s.stateCapacitors[i]); });
  const rest = {}, set = new Map();
  for (const [n, v] of Object.entries(ic ?? {})) { const c = capOf.get(n.toLowerCase()); if (c) set.set(c.toLowerCase(), v); else rest[n] = v; }
  if (!set.size) return {text, ic: ic ?? {}};
  const lines = text.split('\n').map((l) => {
    const name = l.trim().split(/\s+/)[0]?.toLowerCase();
    return set.has(name) ? `${l.trimEnd()} IC=${fmt(set.get(name))}` : l;
  });
  return {text: lines.join('\n'), ic: rest};
}

/**
 * Substitui os cartões E … LAPLACE de um netlist pela realização linear. Sem cartão LAPLACE, devolve o texto intacto.
 * @param {string} text netlist (sem .param/.subckt pendentes: use antes netlist-expand.js)
 * @param {{firstLineIsTitle?:boolean}} [options]
 * @returns {{text:string, sources:Array<{name:string, lineNumber:number, num:number[], den:number[], order:number,
 *   originPoles:number, omega0:number, sigma:number, stateNodes:string[], stateCapacitors:string[], input:{a:string,b:string}}>}}
 */
export function expandLaplaceSources(text, {firstLineIsTitle = true} = {}) {
  if (typeof text !== 'string') throw new TypeError('Expected netlist text');
  if (!/laplace/i.test(text)) return {text, sources: []};
  const lines = text.split('\n'), start = firstLineIsTitle ? 1 : 0;
  const clean = (i) => { const l = lines[i]; const c = endOfLineCommentStart(l); return (c >= 0 ? l.slice(0, c) : l).trim(); };
  const taken = new Set((text.toLowerCase().match(/[a-z0-9_.$:+-]+/g) ?? []));
  const unique = (base, isNode) => {
    let name = base, k = 0;
    const max = 64;
    for (;;) {
      const suffix = k ? `_${k}` : '';
      name = (base.length + suffix.length > max ? base.slice(0, max - suffix.length) : base) + suffix;
      if (!taken.has(name.toLowerCase())) break;
      k++;
    }
    taken.add(name.toLowerCase());
    return isNode ? name.toLowerCase() : name;
  };
  const sources = [], extra = [];
  for (let i = start; i < lines.length; i++) {
    const line = clean(i);
    if (!isLaplaceCard(line)) continue;
    let card = line;
    const lineNumber = i + 1;
    while (i + 1 < lines.length && clean(i + 1).startsWith('+')) { i++; card += ' ' + clean(i).slice(1); lines[i] = '*'; }
    if (sources.length >= LAPLACE_LIMITS.maxSources) fail('laplace-limit', `At most ${LAPLACE_LIMITS.maxSources} LAPLACE sources`, lineNumber);
    const src = parseLaplaceCard(card, {lineNumber});
    const made = laplaceRealizationCards(src, unique);
    lines[lineNumber - 1] = made.card;
    extra.push(...made.extra);
    const r = made.realization;
    sources.push({name: src.name, lineNumber, num: [...src.tf.num], den: [...src.tf.den], order: src.tf.order,
      originPoles: originPoleCount(src.tf), omega0: r.omega0, sigma: r.sigma, stateNodes: made.stateNodes, stateCapacitors: made.stateCapacitors, input: {...src.input}});
  }
  if (!sources.length) return {text, sources};
  let end = lines.length;
  for (let i = lines.length - 1; i >= start; i--) if (/^\s*\.end\s*$/i.test(lines[i])) { end = i; break; }
  if (end === lines.length && lines.length && lines[lines.length - 1] === '') end = lines.length - 1;
  lines.splice(end, 0, ...extra);
  return {text: lines.join('\n'), sources};
}
