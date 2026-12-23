/**
 * A text table read as numbers (pure): the CSV a `from_file` block loads and the one kept in the text of a model (```csv file=name). The formats and the
 * one-line form of the table are described in assets/js/fastsim/signal-file.js.
 * @module evlm/csv-table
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
