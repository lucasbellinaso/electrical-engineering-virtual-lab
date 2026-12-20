// simulate e validate do EEVL Scripts: um modelo .evlm da pasta aberta, com os parâmetros pedidos, roda no mesmo compilador,
// simulador e avaliador de checks da página do Fast Sim, do terminal e da AI Connection (assets/js/evlm/run.js), fora do Worker
// do script. Este módulo só monta o pedido (lê o arquivo, converte os valores) e o resultado (estruturas); a execução é do host,
// pelo `io.evlm` que o condutor instala, e o código gerado chama `rt.callAsync` (translate/async.js), que espera a resposta.
// Referência: docs/SCRIPT-RUNTIME.md, "Modelos .evlm: simulate e validate".

import { fail } from './errors.js';
import { entry } from './fnlib.js';
import { makeMatrix, isMatrix, describe, empty } from './value.js';
import { isStruct, isFieldName, makeStruct, scalarStruct, checkStructSize } from './struct.js';
import { readTextFile } from './io.js';

const MAX_VALUE_ELEMENTS = 4096 * 16; // o mesmo teto da AI Connection para um valor de parâmetro (vetor ou matriz)

/** Valor do EEVL Scripts como valor de parâmetro do .evlm: número, true/false, texto, vetor ([..]) ou matriz ([[..], ..]). */
function parameterValue(name, v) {
  if (typeof v === 'number' || typeof v === 'boolean' || typeof v === 'string') return v;
  if (isMatrix(v) && v.im === null && v.rows * v.cols <= MAX_VALUE_ELEMENTS) {
    const { rows, cols, re, logical } = v;
    const at = (i, j) => (logical ? re[j * rows + i] !== 0 : re[j * rows + i]);
    if (rows * cols === 0) return [];
    if (rows === 1) return Array.from({ length: cols }, (_, j) => at(0, j));
    return Array.from({ length: rows }, (_, i) => Array.from({ length: cols }, (_, j) => at(i, j)));
  }
  return fail('evlmBadValue', { name, type: describe(v) });
}

/**
 * Pedido de simulate/validate: `f(arquivo)`, `f(arquivo, 'Kp', 10, 'D', 0.4)` ou `f(arquivo, p)` com p estrutura 1×1 (um campo por
 * parâmetro). O arquivo vem da pasta aberta (como readmatrix). Devolve {op, file, text, values}.
 */
export function evlmRequest(op, args) {
  const file = args[0];
  if (typeof file !== 'string' || !file) fail('evlmArgs', { name: op });
  const values = Object.create(null);
  if (args.length === 2 && isStruct(args[1])) {
    if (args[1].elems.length !== 1) fail('evlmArgs', { name: op });
    for (const [k, v] of args[1].elems[0]) values[k] = parameterValue(k, v);
  } else {
    if ((args.length - 1) % 2 !== 0) fail('evlmArgs', { name: op });
    for (let k = 1; k < args.length; k += 2) {
      const name = args[k];
      if (typeof name !== 'string' || !name) fail('evlmArgs', { name: op });
      values[name] = parameterValue(name, args[k + 1]);
    }
  }
  const text = readTextFile(file);
  return { op, file, text, values: { ...values } };
}

// ---- resultado como valores do EEVL Scripts -------------------------------------------------------------------------------------

/**
 * Nomes de campo para uma lista de chaves: Map(chave -> campo). Uma chave que já é nome de campo válido (isFieldName) fica como
 * está; as demais têm os caracteres inválidos trocados por _, começam por letra, até 63 caracteres, e não repetem nenhum outro
 * campo (sufixo _2, _3...). As válidas são reservadas antes, para que nenhuma perca o nome para uma normalizada.
 */
function fieldNames(keys) {
  const out = new Map(), used = new Set();
  for (const k of keys) if (isFieldName(k) && !used.has(k)) { out.set(k, k); used.add(k); }
  for (const k of keys) {
    if (out.has(k)) continue;
    let f = String(k).replace(/[^\p{L}\p{N}_]/gu, '_') || 'x';
    if (!/^\p{L}/u.test(f)) f = `x${f}`;
    f = f.slice(0, 63);
    let g = f;
    for (let n = 2; used.has(g); n++) g = `${f.slice(0, 63 - String(n).length - 1)}_${n}`;
    out.set(k, g);
    used.add(g);
  }
  return out;
}

const column = (a) => makeMatrix(a.length, 1, a instanceof Float64Array ? a : Float64Array.from(a, (x) => (x === null ? NaN : x)));
const isPlain = (x) => x !== null && typeof x === 'object' && !Array.isArray(x) && !ArrayBuffer.isView(x);

/** Valor JSON (de run.js) como valor do EEVL Scripts: objeto -> estrutura, lista de objetos -> array de estruturas, números -> vetor. */
export function scriptValue(x, depth = 0) {
  if (x === null || x === undefined) return empty();
  if (typeof x === 'number' || typeof x === 'boolean' || typeof x === 'string') return x;
  if (ArrayBuffer.isView(x)) return x.length === 1 ? x[0] : makeMatrix(1, x.length, Float64Array.from(x));
  if (depth > 32) return empty();
  if (Array.isArray(x)) {
    if (x.length === 0) return empty();
    if (x.every((v) => typeof v === 'number' || v === null)) return x.length === 1 ? (x[0] ?? NaN) : makeMatrix(1, x.length, Float64Array.from(x, (v) => (v === null ? NaN : v)));
    if (x.every((v) => typeof v === 'boolean')) return x.length === 1 ? x[0] : makeMatrix(1, x.length, Float64Array.from(x, (v) => (v ? 1 : 0)), null, true);
    if (x.every((r) => Array.isArray(r) && r.length === x[0].length && r.every((v) => typeof v === 'number' || v === null))) {
      const rows = x.length, cols = x[0].length, m = makeMatrix(rows, cols);
      for (let i = 0; i < rows; i++) for (let j = 0; j < cols; j++) m.re[j * rows + i] = x[i][j] ?? NaN;
      return m;
    }
    if (x.every(isPlain)) return structArrayOf(x, depth);
    if (x.every((v) => typeof v === 'string')) return x.join('\n');
    return empty();
  }
  if (isPlain(x)) return structArrayOf([x], depth);
  return empty();
}

/** Lista de objetos como array de estruturas 1×N, com a união dos campos (os que faltam num objeto ficam []). */
function structArrayOf(list, depth) {
  checkStructSize(list.length);
  const keys = new Set();
  for (const o of list) for (const k of Object.keys(o)) keys.add(k);
  const names = fieldNames([...keys]);
  const fields = [...names.values()];
  const elems = list.map((o) => new Map([...names].map(([k, f]) => [f, k in o ? scriptValue(o[k], depth + 1) : empty()])));
  return makeStruct(fields, elems, 1, list.length);
}

/** Sinal gravado: vetor coluna (um canal) ou matriz N×k (sinal vetorial, um canal por coluna). */
function signalValue(v) {
  if (!Array.isArray(v)) return column(v);
  const rows = v[0]?.length ?? 0, cols = v.length, m = makeMatrix(rows, cols);
  v.forEach((c, j) => m.re.set(c, j * rows));
  return m;
}

const problemLines = (problems) => problems.map((p) => `${p.line ? `${p.line}: ` : ''}${p.message}`);

/** r = simulate(...): t, signals, time, checks, passed, params, info (docs/SCRIPT-RUNTIME.md). */
export function simulateResult(raw, file) {
  if (!raw.canSimulate) {
    const errors = raw.problems.filter((p) => p.severity === 'error');
    return fail('evlmInvalid', { file, detail: problemLines(errors.length ? errors : raw.problems).slice(0, 5).join('\n') });
  }
  // um nome de campo por sinal; a base de tempo própria (sinal discreto) vai em r.time com o MESMO nome do sinal
  const fields = fieldNames(Object.keys(raw.signals)), names = [];
  const signals = [], time = [];
  for (const [name, v] of Object.entries(raw.signals)) {
    const f = fields.get(name);
    if (f !== name) names.push([f, name]);
    signals.push([f, signalValue(v)]);
    if (raw.times?.[name]) time.push([f, column(raw.times[name])]);
  }
  const stats = raw.stats ?? {};
  const info = [['file', file], ['points', raw.t.length]];
  if (Number.isFinite(stats.steps)) info.push(['steps', stats.steps]);
  if (Number.isFinite(stats.wallMs)) info.push(['wallMs', Math.round(stats.wallMs)]);
  info.push(['output', (raw.output ?? []).map(String).join('\n')]);
  info.push(['warnings', scriptValue(raw.problems.filter((p) => p.severity !== 'error'))]);
  if (names.length) info.push(['signalNames', scalarStruct(names)]);
  return scalarStruct([
    ['t', column(raw.t)],
    ['signals', scalarStruct(signals)],
    ['time', scalarStruct(time)],
    ['checks', raw.checks.length ? scriptValue(raw.checks) : makeStruct(['name', 'passed', 'text'], [], 1, 0)],
    ['passed', raw.passed === null ? empty() : raw.passed],
    ['params', scriptValue(raw.parameters)],
    ['info', scalarStruct(info)],
  ]);
}

const PROBLEM_FIELDS = ['where', 'severity', 'code', 'line', 'col', 'message'];

/** [ok, problemas] = validate(...): ok quando o modelo, com esses valores, não tem erro e o Fast Sim o simula. */
export function validateResult(raw, nargout, write) {
  const ok = !!(raw.ok && raw.canSimulate);
  const problems = raw.problems.length
    ? makeStruct(PROBLEM_FIELDS, raw.problems.map((p) => new Map(PROBLEM_FIELDS.map((f) => [f, scriptValue(p[f])]))), 1, raw.problems.length)
    : makeStruct(PROBLEM_FIELDS, [], 1, 0);
  if (nargout === 0 && write) for (const line of problemLines(raw.problems)) write(`${line}\n`); // validate('m.evlm') sozinho mostra os problemas
  return nargout >= 2 ? [ok, problems] : [ok];
}

// ---- registro ---------------------------------------------------------------------------------------------------------------------
// As duas esperam a resposta do host: o código gerado as chama por rt.callAsync. Pela chamada síncrona do registro (feval, @simulate,
// fminsearch...) não há como esperar, e o erro diz isso.
const asyncOnly = (name) => () => fail('asyncOnly', { name });

export const ENTRIES = [
  entry({
    name: 'simulate', fn: asyncOnly('simulate'), waits: true, minIn: 1, maxIn: Infinity, onComplex: 'n/a', retKind: 'struct', pure: false,
    doc: "Simula um modelo .evlm da pasta aberta: r = simulate('modelo.evlm', 'Kp', 10) dá r.t, r.signals, r.time, r.checks, r.passed, r.params e r.info, com todas as amostras gravadas.",
    example: "r = simulate('modelo.evlm', 'Kp', 10)",
  }),
  entry({
    name: 'validate', fn: asyncOnly('validate'), waits: true, minIn: 1, maxIn: Infinity, maxOut: 2, onComplex: 'n/a', retKind: 'logical', pure: false,
    doc: "Confere um modelo .evlm da pasta aberta com os valores dados, sem simular: [ok, problemas] = validate('modelo.evlm', 'Kp', 2000).",
    example: "[ok, problemas] = validate('modelo.evlm', 'Kp', 2000)",
  }),
];
