/**
 * Signal files of the blocks `from_file` and `to_file` (pure, no DOM; docs/FAST-SIM.md).
 *
 * Read: a text table (CSV, TSV or columns separated by spaces), one sample per line; lines that are not numbers (headers, comments) are skipped. With `;` or
 * tab as separator a comma is a decimal comma (spreadsheets in Portuguese / Spanish). The block keeps the table in a parameter as one line: rows separated by
 * `;`, values by one space (the text model writes parameters in a single line).
 */
import { MAX_FILE_CHARS, parseSignalText } from '../evlm/csv-table.js';
export { MAX_FILE_CHARS, parseSignalText };   // the text of a model holds the same tables (```csv file=name)

/** The table kept in the parameter. */
export function parseSignalData(data) {
  return String(data ?? '').split(';').filter((r) => r.trim() !== '').map((r) => r.trim().split(/\s+/).map(Number));
}

/**
 * Time and signal columns of a table. `timeColumn` 'yes': the first column is the time (strictly increasing); 'no': every column is a signal sampled every `Ts`
 * seconds from t = 0.
 */
export function signalTable(data, {timeColumn = 'yes', Ts = 0} = {}) {
  const rows = parseSignalData(data);
  if (!rows.length) throw new Error('nenhum arquivo carregado');
  const n = rows[0].length, hasTime = timeColumn !== 'no';
  if (!rows.every((r) => r.length === n && r.every(Number.isFinite))) throw new Error('tabela inválida');
  if (hasTime && n < 2) throw new Error('com coluna de tempo, o arquivo precisa de pelo menos 2 colunas');
  if (!hasTime && !(Ts > 0)) throw new Error('sem coluna de tempo, informe o período de amostragem (maior que zero)');
  const t = rows.map((r, k) => (hasTime ? r[0] : k * Ts));
  for (let k = 1; k < t.length; k++) if (!(t[k] > t[k - 1])) throw new Error(`o tempo deve crescer a cada linha (linha ${k + 1})`);
  return {t, width: hasTime ? n - 1 : n, rows: hasTime ? rows.map((r) => r.slice(1)) : rows};
}

/** CSV text of recorded columns: [{label, y, t?}] sharing the time vector `t`. A column with its own instants (discrete signal) is held between them. */
export function signalCsv(t, columns) {
  const idx = columns.map(() => 0);
  const lines = [['t', ...columns.map((c) => String(c.label).replace(/[",\n]/g, '_'))].join(',')];
  for (let k = 0; k < t.length; k++) {
    lines.push([t[k], ...columns.map((c, j) => {
      if (!c.t) return c.y[k];
      while (idx[j] + 1 < c.t.length && c.t[idx[j] + 1] <= t[k]) idx[j]++;
      return c.y[idx[j]];
    })].join(','));
  }
  return lines.join('\n') + '\n';
}

/** A file name as the model keeps it: no spaces, quotes or paths, so that it fits in the line ```csv file=name of the text. */
export const tableName = (name) => String(name).split(/[\\/]/).at(-1).normalize('NFC').replace(/[^\p{L}\p{N}._-]+/gu, '_').replace(/^_+|_+$/g, '').slice(0, 80) || 'dados.csv';
/** The table of a parameter as CSV lines, to be written in the model's text. */
export const tableText = (data) => String(data ?? '').split(';').map((r) => r.trim().split(/\s+/).join(',')).filter(Boolean).join('\n');
const plainText = (v) => { const m = /^'([\s\S]*)'$/.exec(String(v ?? '').trim()); return m ? m[1].replace(/''/g, "'") : String(v ?? '').trim(); };
/** The file a `from_file` block reads: `file` is a name, or a text parameter of the main model that holds one (which a scenario can change). */
export function fileOf(file, params = {}) { const f = String(file ?? '').trim(); return Object.hasOwn(params, f) ? plainText(params[f]) : f; }
/**
 * The model with the table of each `from_file` that reads one of the files of the model (`model.files`: name -> table) put in the block, as the engine takes it.
 * `params`: the values of this run. A block with a table of its own (`fileData`) is left as it is. Inside a submodel, `file` is a name: parameters are the main model's.
 */
export function withFiles(model, params = {}) {
  const root = { ...Object.fromEntries(Object.entries(model.parameters ?? {}).map(([k, p]) => [k, p !== null && typeof p === 'object' && !Array.isArray(p) ? p.value : p])), ...params };
  const block = (c, scope) => {
    if (c.type !== 'from_file' || c.disabled === true || String(c.params?.fileData ?? '').trim() || !String(c.params?.file ?? '').trim()) return c;
    const name = fileOf(c.params.file, scope), data = Object.hasOwn(model.files ?? {}, name) ? model.files[name] : null;
    if (data === null) throw new Error(`fastsim: ${c.id}: o arquivo '${name}' não está no modelo`);
    return { ...c, params: { ...c.params, fileData: data } };
  };
  const list = (o, scope) => { const next = o.components.map((c) => block(c, scope)); return next.some((c, i) => c !== o.components[i]) ? { ...o, components: next } : o; };
  const level = (m, scope) => {
    const out = { ...m };
    for (const k of ['diagram', 'netlist']) if (Array.isArray(m[k]?.components)) out[k] = list(m[k], scope);
    if (m.submodels) out.submodels = Object.fromEntries(Object.entries(m.submodels).map(([k, s]) => [k, s && typeof s === 'object' ? level(s, {}) : s]));
    return out;
  };
  return level(model, root);
}
