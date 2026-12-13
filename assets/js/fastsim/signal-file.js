/**
 * Signal files of the blocks `from_file` and `to_file` (pure, no DOM; docs/FAST-SIM.md).
 *
 * Read: a text table (CSV, TSV or columns separated by spaces), one sample per line; lines that are not numbers (headers, comments) are skipped. With `;` or
 * tab as separator a comma is a decimal comma (spreadsheets in Portuguese / Spanish). The block keeps the table in a parameter as one line: rows separated by
 * `;`, values by one space (the text model writes parameters in a single line).
 */
export const MAX_FILE_CHARS = 2e6;
const NUM = /^[+-]?(\d+(\.\d*)?|\.\d+)([eE][+-]?\d+)?$/;

/** @returns {{rows:number[][], data:string}} rows of equal length. Throws with a message in Portuguese. */
export function parseSignalText(text) {
  const rows = [];
  for (const raw of String(text).replace(/^﻿/, '').split(/\r\n?|\n/)) {
    const line = raw.trim();
    if (!line) continue;
    const decimalComma = /[;\t]/.test(line);
    const cells = (decimalComma ? line.split(/[;\t]/).map((c) => c.trim().replace(',', '.')) : line.split(/\s*,\s*|\s+/)).filter((c) => c !== '');
    if (!cells.length || !cells.every((c) => NUM.test(c))) {
      if (rows.length) throw new Error(`linha não numérica no meio do arquivo: "${line.slice(0, 40)}"`);
      continue;   // header
    }
    const row = cells.map(Number);
    if (rows.length && row.length !== rows[0].length) throw new Error(`a linha ${rows.length + 1} tem ${row.length} colunas e a primeira tem ${rows[0].length}`);
    rows.push(row);
  }
  if (!rows.length) throw new Error('o arquivo não tem linhas numéricas');
  const data = rows.map((r) => r.join(' ')).join(';');
  if (data.length > MAX_FILE_CHARS) throw new Error('arquivo grande demais para guardar no modelo (limite de cerca de 2 MB)');
  return {rows, data};
}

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
