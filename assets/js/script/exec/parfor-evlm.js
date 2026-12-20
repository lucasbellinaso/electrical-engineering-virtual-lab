// simulate e validate dentro do parfor (docs/SCRIPT-PARFOR.md, "Simulações .evlm"). Três partes, sem DOM:
//
//   - na sessão (o condutor, antes de pedir a região): encodeModelInputs troca as entradas que são descritores de component(...)
//     (uma estrutura 1×1 ou um array 1×N delas) por uma forma de dados ({models}) que atravessa o postMessage e é conferida dos dois
//     lados; parforFiles lê da pasta aberta os .evlm que a região cita em texto ('rc.evlm', component('cargas/rl.evlm')) e os que os
//     descritores de entrada pedem, com as dependências (a mesma pré-passagem do simulate, assets/js/evlm/files.js);
//   - na iteração: decodeModelInput remonta os descritores; evlmFileSession dá ao runtime só os arquivos que a sessão mandou, com os
//     mesmos erros que a leitura na sessão deu (arquivo ausente, grande demais); createIterationEvlm (parfor-simulate.js, só no Worker
//     de cálculo) roda o núcleo do .evlm e o simulador no próprio Worker da iteração, sem criar outro Worker.
//
// O resultado de cada simulate na iteração passa pelo mesmo simulateResult do for: os números são os mesmos (os kernels WebAssembly do
// Fast Sim são idênticos bit a bit ao JavaScript, docs/WASM-KERNELS.md, e o Worker da iteração usa o JavaScript).

import { ScriptError } from '../runtime/errors.js';
import { isStruct, makeStruct, scalarStruct } from '../runtime/struct.js';
import { isMatrix, makeMatrix } from '../runtime/value.js';
import { isTable, makeTable, asTimetable } from '../runtime/table.js';
import { isCell, makeCell } from '../runtime/cell-core.js';
import { isModel } from '../runtime/fn-evlm.js';
import { collectFiles, joinPath, splitFileRef } from '../../evlm/files.js';
import { parforError, evlmPath, PARFOR_LIMITS } from './parfor-data.js';

const NOT_MODEL = 'structured inputs must be component(...) models';
const NOT_TABLE = 'table variables must be real numbers, logical values, texts or component(...) models';

// ---- descritores de component(...) como entradas -----------------------------------------------------------------------------------

function encodeValue(v, depth) {
  if (typeof v === 'number' || typeof v === 'boolean' || typeof v === 'string') return v;
  if (depth > 8) throw parforError(NOT_MODEL);
  if (isMatrix(v) && v.im === null && v.dims == null) return { m: [v.rows, v.cols, !!v.logical, Array.from(v.re)] };
  if (isStruct(v) && v.elems.length === 1) return { s: v.fields.map((f) => [f, encodeValue(v.elems[0].get(f), depth + 1)]) };
  throw parforError(NOT_MODEL);
}
function decodeValue(x, depth) {
  if (typeof x === 'number' || typeof x === 'boolean' || typeof x === 'string') return x;
  if (depth > 8 || !x || typeof x !== 'object') throw parforError('invalid model input');
  if (Array.isArray(x.m) && x.m.length === 4) {
    const [rows, cols, logical, re] = x.m;
    if (!Number.isSafeInteger(rows) || !Number.isSafeInteger(cols) || rows < 0 || cols < 0 || !Array.isArray(re) || re.length !== rows * cols || !re.every((n) => typeof n === 'number')) throw parforError('invalid model input');
    return makeMatrix(rows, cols, Float64Array.from(re), null, logical === true);
  }
  if (Array.isArray(x.s) && x.s.every((p) => Array.isArray(p) && p.length === 2 && typeof p[0] === 'string') && new Set(x.s.map((p) => p[0])).size === x.s.length) {
    return scalarStruct(x.s.map(([f, v]) => [f, decodeValue(v, depth + 1)]));
  }
  throw parforError('invalid model input');
}
const elementStruct = (v, k) => makeStruct(v.fields, [v.elems[k]], 1, 1);
const allModels = (v) => v.elems.length > 0 && v.elems.every((_, k) => isModel(elementStruct(v, k)));

const encodeModels = (v) => ({ rows: v.rows, cols: v.cols, fields: v.fields.slice(), elems: v.elems.map((e) => v.fields.map((f) => [f, encodeValue(e.get(f), 1)])) });

/**
 * Uma tabela como entrada (docs/PROPOSTA-SCRIPTS-TABLE.md, etapa F): cada iteração lê as suas linhas (Entradas(k, :)). Variáveis
 * numéricas reais e lógicas como matrizes, células de textos como textos e colunas de descritores de component(...) como {models};
 * as demais (complexo, célula com outros valores, estrutura que não é descritor) são recusadas antes de chegar aos Workers.
 */
function encodeTable(t) {
  const columns = t.columns.map((c) => {
    if (typeof c === 'number' || typeof c === 'boolean') return { m: [1, 1, typeof c === 'boolean', [Number(c)]] };
    if (isMatrix(c)) { if (c.im !== null || c.dims != null) throw parforError(NOT_TABLE); return encodeValue(c, 1); }
    if (isCell(c)) { if (!c.items.every((x) => typeof x === 'string')) throw parforError(NOT_TABLE); return { c: [c.rows, c.cols, c.items.slice()] }; }
    if (isStruct(c) && (c.elems.length === 0 || allModels(c))) return { models: encodeModels(c) };
    throw parforError(NOT_TABLE);
  });
  return { rows: t.rows, names: t.names.slice(), descriptions: t.descriptions ? t.descriptions.slice() : null, columns, ...(t.timetable ? { timetable: true } : {}) };
}
function decodeTable(x) {
  if (!x || !Number.isSafeInteger(x.rows) || x.rows < 0 || !Array.isArray(x.names) || !Array.isArray(x.columns) || x.names.length !== x.columns.length ||
      (x.descriptions !== null && (!Array.isArray(x.descriptions) || x.descriptions.length !== x.names.length))) throw parforError('invalid table input');
  const columns = x.columns.map((c) => {
    if (c?.models) return c.models.elems?.length === 0 ? makeStruct(c.models.fields ?? [], [], 1, 0) : decodeModelInput(c);
    if (Array.isArray(c?.c) && c.c.length === 3) {
      const [rows, cols, items] = c.c;
      if (!Number.isSafeInteger(rows) || !Number.isSafeInteger(cols) || !Array.isArray(items) || items.length !== rows * cols || !items.every((s) => typeof s === 'string')) throw parforError('invalid table input');
      return makeCell(rows, cols, items.slice());
    }
    if (Array.isArray(c?.m)) return decodeValue(c, 1);
    throw parforError('invalid table input');
  });
  try { const t = makeTable(x.names, columns, x.rows, x.descriptions); return x.timetable === true ? asTimetable(t) : t; } catch { throw parforError('invalid table input'); }
}

/**
 * Entradas da região como seguem aos Workers: números e matrizes como estão; um descritor (ou array 1×N deles) como {models}; uma
 * tabela como {table}.
 */
export function encodeModelInputs(inputs) {
  if (!inputs.some((v) => isStruct(v) || isTable(v))) return inputs;
  return inputs.map((v) => {
    if (isTable(v)) return { table: encodeTable(v) };
    if (!isStruct(v)) return v;
    if (!allModels(v)) throw parforError(NOT_MODEL);
    return { models: encodeModels(v) };
  });
}

/** {models} de volta à estrutura (1×1 ou 1×N), conferida elemento a elemento como ismodel confere; {table} de volta à tabela. */
export function decodeModelInput(x) {
  if (x?.table) return decodeTable(x.table);
  const m = x?.models;
  if (!m || !Number.isSafeInteger(m.rows) || !Number.isSafeInteger(m.cols) || !Array.isArray(m.fields) || !Array.isArray(m.elems) ||
      m.rows * m.cols !== m.elems.length || !m.elems.length) throw parforError('invalid model input');
  const elems = m.elems.map((pairs) => {
    if (!Array.isArray(pairs) || pairs.length !== m.fields.length || !pairs.every((p, i) => Array.isArray(p) && p[0] === m.fields[i])) throw parforError('invalid model input');
    return new Map(pairs.map(([f, v]) => [f, decodeValue(v, 1)]));
  });
  const v = makeStruct(m.fields.slice(), elems, m.rows, m.cols);
  if (!allModels(v)) throw parforError(NOT_MODEL);
  return v;
}

// ---- os .evlm da região -------------------------------------------------------------------------------------------------------------

/** O caminho (relativo à raiz da pasta) do .evlm que um descritor de arquivo pede, ou null. */
function descriptorFile(e) {
  const ref = e.get('ref');
  return e.get('source') === 'file' && typeof ref === 'string' ? joinPath('', splitFileRef(ref).path) : null;
}

/**
 * Os .evlm que a iteração pode ler, lidos na sessão por `read(caminho)` (readProjectTextFile): os citados em texto na região
 * (plan.evlm), os que os descritores de entrada pedem, e os que eles pedem por sua vez. Devolve undefined quando a região não cita
 * nenhum; senão {files: {caminho: texto}, problems: {caminho: {code, params}}}, com o erro que a leitura deu para cada um que não veio.
 */
export function parforFiles(plan, inputs, read) {
  const roots = new Set(plan.evlm ?? []);
  const descriptorColumns = (v) => (isStruct(v) ? [v] : isTable(v) ? v.columns.filter(isStruct) : []);
  for (const v of inputs) for (const s of descriptorColumns(v)) for (const e of s.elems) { const p = descriptorFile(e); if (p) roots.add(p); }
  if (!roots.size) return undefined;
  const files = Object.create(null), problems = Object.create(null);
  const get = (path) => {
    if (path in files) return files[path];
    if (path in problems) return problems[path].code === 'fileTooLarge' ? { error: 'fileTooLarge' } : null;
    if (!evlmPath(path) || Object.keys(files).length + Object.keys(problems).length >= PARFOR_LIMITS.evlmFiles * 8) return null;
    try {
      const text = read(path);
      if (typeof text === 'string') { files[path] = text; return text; }
      problems[path] = { code: 'fileNotFound', params: { name: path, noFolder: false } };
    } catch (e) {
      const params = {};
      for (const [k, x] of Object.entries(e?.params ?? {})) if (['string', 'number', 'boolean'].includes(typeof x)) params[k] = x;
      problems[path] = { code: typeof e?.code === 'string' ? e.code : 'fileNotFound', params: { name: path, ...params } };
    }
    return problems[path].code === 'fileTooLarge' ? { error: 'fileTooLarge' } : null;
  };
  for (const root of [...roots].sort()) {
    const text = get(root);
    if (typeof text === 'string') collectFiles(text, { path: root, read: get });
  }
  return { files, problems };
}

/**
 * Ganchos de arquivo da iteração: só os .evlm que a sessão mandou. Um que a sessão não conseguiu ler dá o mesmo erro que lá; um que a
 * região não cita em texto (o nome montado na hora, ['rc' '.evlm']) dá parforEvlmFile, que diz como citá-lo.
 */
export function evlmFileSession(evlm) {
  return {
    readTextFile(name) {
      if (evlm && name in evlm.files) return evlm.files[name];
      const p = evlm?.problems?.[name];
      if (p) throw new ScriptError(p.code, { ...p.params });
      throw new ScriptError('parforEvlmFile', { name: String(name) });
    },
  };
}
