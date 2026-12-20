// Lógica pura do visualizador de tabelas do Workspace (sem DOM; docs/PROPOSTA-SCRIPTS-TABLE.md, etapa E). Testado em
// tests/script-table-view.test.mjs; a interface fica em table-view.js.
//
// Memória: a tabela publicada pelo Worker (wsEntry) é lida no lugar, sem cópia por linha. A ordenação da VISTA é um Uint32Array
// de posições (a tabela não muda, como pede a proposta); só as linhas da janela visível viram texto. Os números de cada subcoluna
// usam um formatador decidido uma vez com todos os valores, para o formato (fixo ou científico) não mudar ao rolar.
// Tabela grande demais para ser publicada (acima de 10⁶ elementos, só o resumo): o esquema (nomes, tipos, descrições) aparece,
// sem linhas.
import { cellItem, numberFormatter, tableComplexText } from '../../assets/js/script/runtime/format.js';
import { isSortableColumn, tableRowOrder } from '../../assets/js/script/runtime/fn-table-ops.js';

export const ROW_HEIGHT = 24;
export const OVERSCAN = 8;
export const MAX_VIEW_VARS = 200;

const typeOf = (c) => (c?.type === 'cell' ? 'cell' : c?.type === 'struct' ? 'struct' : (c?.logical || typeof c === 'boolean') ? 'logical' : c?.im ? 'complex' : 'double');
const widthOf = (c) => (c?.type === 'struct' ? 1 : typeof c === 'number' || typeof c === 'boolean' ? 1 : c?.cols ?? 1);

/**
 * Esquema do que o visualizador mostra: {rows, cols, full, vars: [{name, type, width, unit, sortable}]}. `full` é falso quando só
 * o resumo chegou (os valores não foram publicados). `unit` é a descrição da variável (readtable guarda nela o cabeçalho original).
 */
export function tableSchema(entry) {
  const value = entry?.value;
  if (value?.type === 'table') {
    return {
      rows: value.rows, cols: value.cols, full: true,
      vars: value.names.slice(0, MAX_VIEW_VARS).map((name, j) => {
        const c = value.columns[j];
        return { name, type: typeOf(c), width: widthOf(c), unit: value.descriptions?.[j] || '', sortable: isSortableColumn(c) };
      }),
    };
  }
  const s = entry?.summary;
  if (s?.class !== 'table') return null;
  const [rows, cols] = Array.isArray(s.size) ? s.size : [0, 0];
  return {
    rows, cols, full: false,
    vars: (s.names ?? []).map((name, j) => ({ name, type: s.types?.[j] ?? '', width: 1, unit: s.descriptions?.[j] || '', sortable: false })),
  };
}

/** Próximo estado da ordenação ao clicar no cabeçalho j: crescente, decrescente, ordem original. */
export function nextSort(sort, j) {
  if (!sort || sort.j !== j) return { j, dir: 1 };
  if (sort.dir === 1) return { j, dir: -1 };
  return null;
}

/** Ordem da vista (posições 0-based) para `sort` ({j, dir}) ou null (ordem original). Igual a sortrows(T, j[, 'descend']). */
export function viewOrder(value, sort) {
  if (!sort || value?.type !== 'table' || !isSortableColumn(value.columns[sort.j])) return null;
  return Uint32Array.from(tableRowOrder(value, sort.j, sort.dir));
}

/** Linhas [start, end) da janela visível, com folga de `overscan` linhas antes e depois. */
export function visibleRange({ scrollTop, viewport, rowHeight = ROW_HEIGHT, total, overscan = OVERSCAN }) {
  const start = Math.min(total, Math.max(0, Math.floor(scrollTop / rowHeight) - overscan));
  const end = Math.min(total, Math.max(start, Math.ceil((scrollTop + viewport) / rowHeight) + overscan));
  return { start, end };
}

/**
 * Formatadores por variável e subcoluna (uma vez por tabela e formato). Números: decididos com todos os valores da subcoluna;
 * complexos: com as partes reais e imaginárias.
 */
export function columnFormatters(value, format = 'short') {
  return value.columns.slice(0, MAX_VIEW_VARS).map((c) => {
    if (c?.type === 'cell' || c?.type === 'struct' || c?.logical || typeof c === 'boolean') return null;
    if (typeof c === 'number') return [numberFormatter([c], format)];
    return Array.from({ length: c.cols }, (_, k) => {
      const re = c.re.subarray(k * c.rows, (k + 1) * c.rows);
      if (!c.im) return numberFormatter(re, format);
      return numberFormatter([...re, ...c.im.subarray(k * c.rows, (k + 1) * c.rows)], format);
    });
  });
}

/** Texto da célula (linha `r` da tabela, variável `j`). */
export function cellText(value, j, r, formatters) {
  const c = value.columns[j];
  if (c?.type === 'cell') return Array.from({ length: c.cols }, (_, k) => cellItem(c.items[k * c.rows + r])).join(' ');
  if (c?.type === 'struct') return '1×1 struct';
  if (typeof c === 'boolean') return c ? 'true' : 'false';
  if (typeof c === 'number') return formatters[j][0](c);
  const parts = [];
  for (let k = 0; k < c.cols; k++) {
    const i = k * c.rows + r;
    if (c.logical) parts.push(c.re[i] !== 0 ? 'true' : 'false');
    else if (c.im) { const f = formatters[j][k]; parts.push(tableComplexText(f, f, c.re[i], c.im[i]).replace(/ ([+-]) /, '$1')); }
    else parts.push(formatters[j][k](c.re[i]));
  }
  return parts.join('  ');
}

/**
 * Linhas da janela: [{row, cells}] com `row` a posição ORIGINAL (1-based, a que T(row, :) lê) e um texto por variável mostrada.
 */
export function windowRows(value, order, start, end, formatters) {
  const vars = Math.min(value.cols, MAX_VIEW_VARS);
  const out = [];
  for (let k = start; k < end; k++) {
    const r = order ? order[k] : k;
    const cells = new Array(vars);
    for (let j = 0; j < vars; j++) cells[j] = cellText(value, j, r, formatters);
    out.push({ row: r + 1, cells });
  }
  return out;
}

/**
 * O que fazer com o visualizador aberto quando o Workspace muda (nova execução, Stop que restaura o snapshot, clear): 'keep' (o
 * mesmo valor), 'refresh' (outra tabela com o mesmo nome: redesenha e mantém a ordenação se a variável ainda existir e ordenar),
 * 'gone' (a variável sumiu ou deixou de ser tabela).
 */
export function workspaceChange(name, previous, vars) {
  const entry = vars.get(name);
  if (!entry || !tableSchema(entry)) return 'gone';
  return entry === previous ? 'keep' : 'refresh';
}
