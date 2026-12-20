// simulate e validate do EEVL Scripts: um modelo .evlm da pasta aberta, com os parâmetros pedidos, roda no mesmo compilador,
// simulador e avaliador de checks da página do Fast Sim, do terminal e da AI Connection (assets/js/evlm/run.js), fora do Worker
// do script. Este módulo só monta o pedido (lê o arquivo, converte os valores) e o resultado (estruturas); a execução é do host,
// pelo `io.evlm` que o condutor instala, e o código gerado chama `rt.callAsync` (translate/async.js), que espera a resposta.
// Referência: docs/SCRIPT-RUNTIME.md, "Modelos .evlm: simulate e validate".

import { fail } from './errors.js';
import { entry } from './fnlib.js';
import { makeMatrix, isMatrix, describe, empty } from './value.js';
import { isStruct, isFieldName, makeStruct, scalarStruct, checkStructSize } from './struct.js';
import { readTextFile, readProjectTextFile } from './io.js';
import { collectFiles, withSkipped } from '../../evlm/files.js';

const MAX_VALUE_ELEMENTS = 4096 * 16; // o mesmo teto da AI Connection para um valor de parâmetro (vetor ou matriz)

/**
 * Valor do EEVL Scripts como valor de parâmetro do .evlm: número, true/false, texto, vetor ([..]) ou matriz ([[..], ..]), ou um modelo
 * (a estrutura que component(...) monta, ou o r.params.X de uma simulação), que vai como descritor {source, ref, params, pins}.
 */
function parameterValue(name, v) {
  if (typeof v === 'number' || typeof v === 'boolean' || typeof v === 'string') return v;
  if (isStruct(v)) return modelDescriptor(name, v);
  if (isMatrix(v) && v.im === null && v.rows * v.cols <= MAX_VALUE_ELEMENTS) {
    const { rows, cols, re, logical } = v;
    const at = (i, j) => (logical ? re[j * rows + i] !== 0 : re[j * rows + i]);
    if (rows * cols === 0) return [];
    if (rows === 1) return Array.from({ length: cols }, (_, j) => at(0, j));
    return Array.from({ length: rows }, (_, i) => Array.from({ length: cols }, (_, j) => at(i, j)));
  }
  return fail('evlmBadValue', { name, type: describe(v) });
}

// ---- modelos substituíveis: component(...) e ismodel(x) ----------------------------------------------------------------------------
// O descritor no EEVL Scripts é uma estrutura 1×1 de campos fixos (o envelope da proposta, seção 4), para que arrays 1×N de descritores
// diferentes funcionem como qualquer array de estruturas: evlm ('model/1'), source, ref, params (estrutura) e pins (estrutura).
export const MODEL_TAG = 'model/1';
const MODEL_FIELDS = ['evlm', 'source', 'ref', 'params', 'pins'];
const sourceOf = (ref) => (/\.evlm(#[^#]*)?$/i.test(ref) ? 'file' : ref.startsWith('#') ? 'local' : 'catalog');

/**
 * ismodel(x): verdadeiro só quando simulate/validate aceitariam o valor como descritor: a estrutura 1×1 com exatamente os campos do
 * envelope, o marcador certo e o mesmo exame do pedido (modelDescriptor): origem conhecida, ref coerente com ela, params e pins válidos.
 */
export function isModel(v) {
  if (!isStruct(v) || v.elems.length !== 1 || v.fields.length !== MODEL_FIELDS.length || !MODEL_FIELDS.every((f) => v.fields.includes(f))) return false;
  if (v.elems[0].get('evlm') !== MODEL_TAG) return false;
  try { modelDescriptor('x', v); return true; } catch { return false; }
}

/** Q = component('mosfet', 'Ron', 0.05, 'pins', pins): o envelope, com cada valor conferido aqui (nunca um modelo diferente em silêncio). */
function componentOf(args) {
  const ref = args[0];
  if (typeof ref !== 'string' || !ref.trim() || (args.length - 1) % 2 !== 0) fail('modelArgs');
  const source = sourceOf(ref.trim()), params = [];
  let pins = scalarStruct([]);
  for (let k = 1; k < args.length; k += 2) {
    const name = args[k], v = args[k + 1];
    if (typeof name !== 'string' || !isFieldName(name)) fail('modelArgs');
    if (name === 'pins') { pinsOf(v); pins = v; continue; }   // 'pins' só dentro de component: o mapeamento de portas
    if (params.some(([n]) => n === name)) fail('modelArgs');
    if (isStruct(v)) fail('evlmBadValue', { name, type: describe(v) });
    parameterValue(name, v);
    params.push([name, v]);
  }
  return scalarStruct([['evlm', MODEL_TAG], ['source', source], ['ref', source === 'local' ? ref.trim().slice(1) : ref.trim()], ['params', scalarStruct(params)], ['pins', pins]]);
}
/** pins: estrutura 1×1, um campo por porta da interface, cada um com o nome (texto) da porta do modelo. */
function pinsOf(v, name = 'pins') {
  if (!isStruct(v) || v.elems.length !== 1) fail('modelBad', { name, field: 'pins' });
  const out = {};
  for (const [k, x] of v.elems[0]) {
    if (typeof x !== 'string' || !/^[A-Za-z_][A-Za-z0-9_]*$/.test(x)) fail('modelBad', { name, field: `pins.${k}` });
    out[k] = x;
  }
  return out;
}
/** O envelope (ou r.params.X) como descritor para o pedido; o compilador confere o resto (modelo existente, parâmetros, portas). */
function modelDescriptor(name, v) {
  if (v.elems.length !== 1) fail('modelBad', { name, field: describe(v) });
  const e = v.elems[0];
  for (const f of v.fields) if (!MODEL_FIELDS.includes(f)) fail('modelBad', { name, field: f });
  if (e.has('evlm') && e.get('evlm') !== MODEL_TAG) fail('modelBad', { name, field: 'evlm' });
  const source = e.get('source'), ref = e.get('ref');
  if (!['catalog', 'local', 'file'].includes(source)) fail('modelBad', { name, field: 'source' });
  if (typeof ref !== 'string' || !ref || ref.length > 256) fail('modelBad', { name, field: 'ref' });
  // a referência tem de combinar com a origem: arquivo .evlm, nome de submodelo, tipo do catálogo (sem # nem .evlm)
  const fileLike = /\.evlm(#[^#]*)?$/i.test(ref);
  if (source === 'file' ? !fileLike : source === 'local' ? !/^[A-Za-z_][A-Za-z0-9_]*$/.test(ref) : fileLike || ref.startsWith('#') || !/^[A-Za-z_][A-Za-z0-9_]*$/.test(ref)) fail('modelBad', { name, field: 'ref' });
  const params = {};
  const ps = e.get('params');
  if (ps !== undefined && !(isMatrix(ps) && ps.rows * ps.cols === 0)) {
    if (!isStruct(ps) || ps.elems.length !== 1) fail('modelBad', { name, field: 'params' });
    for (const [k, x] of ps.elems[0]) {
      // {expr: 'Rl*2'}: uma expressão do .evlm que o descritor devolvido manteve (segue os parâmetros do modelo pai)
      if (isStruct(x)) {
        if (x.elems.length !== 1 || x.fields.length !== 1 || typeof x.elems[0].get('expr') !== 'string') fail('modelBad', { name, field: `params.${k}` });
        params[k] = { expr: x.elems[0].get('expr') };
      } else params[k] = parameterValue(`${name}.params.${k}`, x);
    }
  }
  const pv = e.get('pins');
  const pins = pv === undefined || (isMatrix(pv) && pv.rows * pv.cols === 0) ? {} : pinsOf(pv, name);
  return { evlm: MODEL_TAG, source, ref, params, pins };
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
  // a pré-passagem: os arquivos .evlm que component('x.evlm') pede (no texto, num arquivo pedido ou num valor dado), lidos da pasta aberta
  // aqui, onde a leitura é síncrona; o compilador recebe o mapa pronto. Um que falta fica de fora, e o validador diz qual.
  // subpastas incluídas (component('Semicondutores/SiC/x.evlm')); um arquivo grande demais conta como limite, não como ausente
  const read = (path) => { try { return readProjectTextFile(path); } catch (e) { return e?.code === 'fileTooLarge' ? { error: 'fileTooLarge' } : null; } };
  const files = withSkipped(collectFiles(text, { path: file, values, read }));
  return { op, file, text, values: { ...values }, files, path: file };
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
// As duas esperam a resposta do host: o código gerado as chama por rt.callAsync. Pela chamada síncrona do registro (feval, @simulate)
// não há como esperar, e o erro diz isso.
const asyncOnly = (name) => () => fail('asyncOnly', { name });

export const ENTRIES = [
  entry({
    name: 'component', fn: (a) => [componentOf(a)], minIn: 1, maxIn: Infinity, onComplex: 'n/a', retKind: 'struct',
    doc: "Descritor de um modelo para um parâmetro de modelo do .evlm: Q = component('mosfet', 'Ron', 0.05) (catálogo), component('#carga_rl') (submodelo do próprio arquivo) ou component('cargas/rl.evlm', 'R', 2) (arquivo da pasta), com 'pins', estrutura para ligar portas de nomes diferentes; vai em simulate('m.evlm', 'SwitchModel', Q).",
    example: "Q = component('mosfet', 'Ron', 0.05)",
  }),
  entry({
    name: 'ismodel', fn: (a) => [isModel(a[0])], onComplex: 'n/a', retKind: 'logical',
    doc: 'Verdadeiro se o valor é um descritor de modelo, como component(...) monta.', example: "ismodel(component('resistor'))",
  }),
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
