// Lógica pura do menu do Workspace (sem DOM): literais que a linguagem relê, validação de nome, comandos e
// regras de ativação dos itens. Testado em tests/script-studio-ws.test.mjs (inclui a ida e volta pelo
// tradutor e pelo runtime).
import { tokenize, KEYWORDS, DECL_TYPES, DECL_MODIFIER, CONSTANT_NAMES } from '../../assets/js/script/lexer.js';

export const MAX_LITERAL_ELEMENTS = 10000;

// ---- literal de valor -------------------------------------------------------------------------
const numText = (x) => {
  if (Number.isNaN(x)) return 'NaN';
  if (x === Infinity) return 'Inf';
  if (x === -Infinity) return '-Inf';
  if (Object.is(x, -0)) return '-0';
  return String(x); // menor representação que volta ao mesmo double (até 17 dígitos significativos)
};

// Matriz de números em coluna-maior -> texto `[a b; c d]`, `[]` ou `zeros(0,n)`.
function matrixText(rows, cols, get) {
  if (rows === 0 && cols === 0) return '[]';
  if (rows === 0 || cols === 0) return `zeros(${rows},${cols})`;
  const lines = [];
  for (let r = 0; r < rows; r++) {
    const row = [];
    for (let c = 0; c < cols; c++) row.push(get(c * rows + r));
    lines.push(row.join(' '));
  }
  return `[${lines.join('; ')}]`;
}

function stringText(s) {
  const printable = (ch) => { const k = ch.charCodeAt(0); return k >= 32 && k !== 127; };
  if ([...s].every(printable)) return `'${s.replace(/'/g, "''")}'`;
  // texto com quebra de linha ou controle: concatena pedaços e códigos numéricos (['a' 10 'b'] é char)
  const parts = [];
  let buf = '';
  for (const ch of s) {
    if (printable(ch)) buf += ch;
    else { if (buf) parts.push(`'${buf.replace(/'/g, "''")}'`); buf = ''; parts.push(String(ch.charCodeAt(0))); }
  }
  if (buf) parts.push(`'${buf.replace(/'/g, "''")}'`);
  return `[${parts.join(' ')}]`;
}

/**
 * Literal que a linguagem lê de volta com o mesmo valor.
 * @returns {{ok:true, text:string}|{ok:false, reason:'large'|'none'}}
 *   `large`: mais de `maxElements` elementos (ou só o resumo foi publicado); `none`: tipo sem literal (função, sistema).
 */
export function valueLiteral(value, { maxElements = MAX_LITERAL_ELEMENTS } = {}) {
  if (value === null || value === undefined) return { ok: false, reason: 'large' };
  if (typeof value === 'number') return { ok: true, text: numText(value) };
  if (typeof value === 'boolean') return { ok: true, text: value ? 'true' : 'false' };
  if (typeof value === 'string') {
    if (value.length > maxElements) return { ok: false, reason: 'large' };
    return { ok: true, text: stringText(value) };
  }
  if (value && value.type === 'matrix') {
    const { rows, cols, re, im, logical } = value;
    if (rows * cols > maxElements) return { ok: false, reason: 'large' };
    if (im) {
      const finite = (a) => { for (let k = 0; k < a.length; k++) if (!Number.isFinite(a[k])) return false; return true; };
      if (rows * cols > 0 && finite(re) && finite(im)) {
        const text = matrixText(rows, cols, (k) => {
          const neg = im[k] < 0 || Object.is(im[k], -0);
          return `${numText(re[k])}${neg ? '-' : '+'}${numText(Math.abs(im[k]))}i`;
        });
        return { ok: true, text: rows * cols === 1 ? text.slice(1, -1) : text };
      }
      const part = (a) => matrixText(rows, cols, (k) => numText(a[k]));
      return { ok: true, text: `complex(${part(re)},${part(im)})` };
    }
    const body = matrixText(rows, cols, (k) => (logical ? (re[k] !== 0 ? '1' : '0') : numText(re[k])));
    return { ok: true, text: logical ? `logical(${body})` : body };
  }
  return { ok: false, reason: 'none' };
}

// ---- nome ---------------------------------------------------------------------------------------
/**
 * Valida o novo nome de uma variável. Códigos: empty, invalid (não é identificador), reserved (palavra-chave,
 * tipo de declaração, `varsize`, constante), exists (já há variável com esse nome), same (igual ao atual).
 */
export function validateVarName(name, { existing = [], current = null } = {}) {
  const s = typeof name === 'string' ? name.trim() : '';
  if (!s) return { ok: false, code: 'empty' };
  const { tokens, errors } = tokenize(s);
  if (errors.length || tokens.length !== 2 || tokens[0].type !== 'ident' || tokens[0].value !== s) {
    if (KEYWORDS.has(s) || DECL_TYPES.has(s) || s === DECL_MODIFIER) return { ok: false, code: 'reserved', name: s };
    return { ok: false, code: 'invalid', name: s };
  }
  if (DECL_TYPES.has(s) || s === DECL_MODIFIER || CONSTANT_NAMES.has(s)) return { ok: false, code: 'reserved', name: s };
  if (s === current) return { ok: false, code: 'same', name: s };
  const has = existing instanceof Set ? existing.has(s) : existing.includes(s);
  if (has) return { ok: false, code: 'exists', name: s };
  return { ok: true, name: s };
}

// ---- comandos (executados como se digitados na Command Window) ---------------------------------
export const cmdDisplay = (name) => name;
export const cmdClear = (name) => `clear('${name}')`;
export const cmdClearAll = () => 'clear';
export const cmdPlot = (name, kind) => (kind === 'sys' ? `step(${name})` : `figure; plot(${name})`);
// A declaração `int` não sobrevive a `novo = x`: repete-a.
/** Renomear: o runtime confere `exist(novo, 'var')` (vê também as variáveis ocultas, criadas com `;`, que a página não conhece)
 *  e interrompe com `existsMsg` ANTES de atribuir, deixando a variável original intacta. */
export const cmdRename = (from, to, decl, existsMsg = '') => {
  const guard = existsMsg ? `if exist('${to}', 'var'), error('${String(existsMsg).replace(/%/g, '%%').replace(/'/g, "''")}'); end; ` : '';
  return `${guard}${decl === 'int' ? 'int ' : ''}${to} = ${from}; clear('${from}')`;
};

// ---- informação e regras de ativação -----------------------------------------------------------
/** {cls, rows, cols, n, complex, hasValue} a partir da entrada do workspace ({value, summary}). */
export function varInfo({ value, summary }) {
  if (value === null || value === undefined) {
    const s = summary || {};
    const [rows, cols] = Array.isArray(s.size) ? s.size : [1, 1];
    const cls = s.class === 'logical' ? 'logical' : s.class === 'function' ? 'function' : s.class === 'char' ? 'char' : ['struct', 'table', 'cell'].includes(s.class) ? s.class : 'double';
    return { cls, rows, cols, n: rows * cols, complex: !!s.complex, hasValue: false };
  }
  if (typeof value === 'number') return { cls: 'double', rows: 1, cols: 1, n: 1, complex: false, hasValue: true };
  if (typeof value === 'boolean') return { cls: 'logical', rows: 1, cols: 1, n: 1, complex: false, hasValue: true };
  if (typeof value === 'string') return { cls: 'char', rows: value ? 1 : 0, cols: value ? value.length : 0, n: value.length, complex: false, hasValue: true };
  if (value.type === 'matrix') return { cls: value.logical ? 'logical' : 'double', rows: value.rows, cols: value.cols, n: value.rows * value.cols, complex: !!value.im, hasValue: true };
  if (value.type === 'sys') return { cls: 'sys', kind: value.kind, rows: 1, cols: 1, n: 1, complex: false, hasValue: true };
  if (['table', 'cell', 'struct'].includes(value.type)) return { cls: value.type, rows: value.rows, cols: value.cols, n: value.rows * value.cols, complex: false, hasValue: true };
  return { cls: 'function', rows: 1, cols: 1, n: 1, complex: false, hasValue: true };
}

/** Plotar: vetores/matrizes numéricos reais (2 ou mais elementos) e sistemas tf/zpk/ss (gráfico automático). */
export function plotKind(info) {
  if (info.cls === 'sys') return 'sys';
  if (info.cls === 'double' && !info.complex && info.n >= 2) return 'numeric';
  return null;
}

/**
 * Estado de cada item do menu. ctx: {running, paused, fastPanel, frame}. Cada item: {enabled, reason?}
 * (reason: busy | fast | frame | noPlot | tooLarge | noLiteral | soon).
 */
export function menuPlan(entry, ctx = {}) {
  const info = varInfo(entry);
  const lit = valueLiteral(entry.value);
  const locked = ctx.frame ? 'frame' : ctx.fastPanel ? 'fast' : ctx.running || ctx.paused ? 'busy' : null;
  const gate = (extra) => (locked ? { enabled: false, reason: locked } : extra && !extra.enabled ? extra : { enabled: true });
  return {
    info,
    display: gate(),
    plot: gate(plotKind(info) ? null : { enabled: false, reason: 'noPlot' }),
    copyName: { enabled: true },
    copyValue: lit.ok ? { enabled: true } : { enabled: false, reason: lit.reason === 'large' ? 'tooLarge' : 'noLiteral' },
    rename: gate(),
    clear: gate(),
    clearAll: gate(),
    editor: { enabled: false, reason: 'soon' },
  };
}
