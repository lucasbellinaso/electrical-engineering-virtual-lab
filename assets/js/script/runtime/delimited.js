// Leitura e escrita de texto delimitado (CSV, TSV, TXT, DAT...) para o Script Studio: módulo ESM puro, sem DOM,
// sem dependências. Quem chama (fn-fileio.js) cuida de arquivos, valores do runtime e mensagens de erro; aqui só há
// texto <-> números. Os números são lidos por reconhecimento EXPLÍCITO (expressão regular + separador decimal
// informado ou inferido); nunca se removem separadores para "adivinhar" um número (regra do AGENTS.md).
//
// Leitura (`parseDelimited`)
//  - Quebras CRLF, LF ou CR; BOM UTF-8 inicial removido; linhas em branco ignoradas.
//  - Campos: sem espaços nas pontas; aspas duplas protegem o delimitador dentro do campo e são removidas.
//  - Valor de um campo: número válido (sinal, parte inteira/fracionária, expoente e/E, Inf, -Inf, NaN, sem diferenciar
//    maiúsculas); campo vazio -> `emptyValue`; qualquer outro texto -> `textValue`. Complexos ("1+2i") são texto.
//  - Decimal: '.' ou ','. Não informado: ',' só se algum campo só é válido com vírgula decimal e nenhum tem ponto
//    decimal, e só quando o delimitador não é a vírgula.
//  - Delimitador: informado (um caractere) ou detectado. Detecção: tab, ';' e '|' valem se aparecem em TODAS as linhas
//    amostradas (as 100 primeiras de dados); senão escolhem-se entre ',' e espaços os que deixam menos campos não
//    numéricos (fração de inválidos; empate: vírgula). Assim "1,5;2,5" (Excel brasileiro) é lido com ';' e decimal ',', e "1,5 2,5" com
//    espaço e decimal ','. Espaço (explícito ou detectado) agrupa sequências de espaços e tabs.
//  - Cabeçalho: `numHeaderLines` (linhas FÍSICAS, contando as em branco) ou, se null, automático: saltam-se as linhas
//    iniciais sem nenhum pedaço numérico. `range` (R1C1 explícito) substitui as duas coisas.
//  - Linhas com menos campos que a mais larga completam com `emptyValue`. Delimitador no fim da linha cria campo vazio.
//  - `firstCol` (0-based): colunas a descartar no início (csvread/dlmread; as linhas vão em `numHeaderLines`).

const EMPTY_MATRIX = () => ({ data: new Float64Array(0), rows: 0, cols: 0 });

const NUM_DOT = /^[+-]?(?:\d+\.?\d*|\.\d+)(?:[eE][+-]?\d+)?$/;
const NUM_COMMA = /^[+-]?(?:\d+,?\d*|,\d+)(?:[eE][+-]?\d+)?$/;
const SPECIAL = /^[+-]?(?:inf|infinity|nan)$/i;
const ANY_PIECE = /^[+-]?(?:\d+[.,]?\d*|[.,]\d+)(?:[eE][+-]?\d+)?$/;

export const DELIMITER_NAMES = Object.freeze({
  comma: ',', semi: ';', semicolon: ';', tab: '\t', space: ' ', bar: '|', pipe: '|',
});

/** Delimitador a partir de um nome ('comma', 'tab'...), de um caractere (',', ' ') ou de '\t' escrito com barra. */
export function resolveDelimiter(spec) {
  if (typeof spec !== 'string') return null;
  const key = spec.toLowerCase();
  if (Object.prototype.hasOwnProperty.call(DELIMITER_NAMES, key)) return DELIMITER_NAMES[key];
  if (spec === '\\t') return '\t';
  if (spec.length === 1 && spec !== '\n' && spec !== '\r') return spec;
  return null;
}

/** Remove o BOM e separa em linhas (CRLF, LF ou CR). */
export function splitLines(text) {
  const t = text.charCodeAt(0) === 0xFEFF ? text.slice(1) : text;
  return t.split(/\r\n|\n|\r/);
}

/** Valor numérico do campo (já sem espaços nas pontas) com o decimal dado, ou null se não é um número. */
export function parseNumber(s, decimal = '.') {
  if (SPECIAL.test(s)) {
    const neg = s[0] === '-';
    return /nan/i.test(s) ? NaN : (neg ? -Infinity : Infinity);
  }
  if (decimal === ',') return NUM_COMMA.test(s) ? Number(s.replace(',', '.')) : null;
  return NUM_DOT.test(s) ? Number(s) : null;
}

/** Separa uma linha em campos (texto, sem espaços nas pontas, sem as aspas que protegem). */
export function splitFields(line, delim) {
  if (delim === ' ') {
    const t = line.trim();
    return t === '' ? [] : t.split(/[ \t]+/).map(unquote);
  }
  const out = [];
  let cur = '';
  let inQ = false;
  let atStart = true;
  for (let i = 0; i < line.length; i++) {
    const c = line[i];
    if (inQ) {
      if (c === '"') {
        if (line[i + 1] === '"') { cur += '"'; i += 1; } else inQ = false;
      } else cur += c;
    } else if (c === '"' && atStart) {
      inQ = true;
      atStart = false;
    } else if (c === delim) {
      out.push(cur.trim());
      cur = '';
      atStart = true;
    } else {
      cur += c;
      if (c !== ' ' && c !== '\t') atStart = false;
    }
  }
  out.push(cur.trim());
  return out;
}

function unquote(f) {
  return f.length >= 2 && f[0] === '"' && f[f.length - 1] === '"' ? f.slice(1, -1) : f;
}

const isBlank = (l) => l.trim() === '';
const escapeRe = (c) => c.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
function numberPieceTest(delimiter) {
  const re = new RegExp(`[,;\\t| ${delimiter ? escapeRe(delimiter) : ''}]+`);
  return (l) => l.split(re).some((p) => p !== '' && (SPECIAL.test(p) || ANY_PIECE.test(p.replace(/^"|"$/g, ''))));
}

/** Detecta { delimiter, decimal } nas linhas de dados (ver o cabeçalho do arquivo). `decimal` null = a inferir. */
export function detectFormat(dataLines, decimalOpt = null, delimiterOpt = null) {
  const sample = dataLines.slice(0, 100);
  let delimiter = delimiterOpt;
  let decimal = decimalOpt;
  if (delimiter === null) {
    for (const d of ['\t', ';', '|']) {
      if (sample.length && sample.every((l) => l.includes(d))) { delimiter = d; break; }
    }
  }
  if (delimiter === null) {
    const options = decimal === '.' ? [[',', '.'], [' ', '.']]
      : decimal === ',' ? [[' ', ',']]
        : [[',', '.'], [' ', '.'], [' ', ',']];
    let best = null;
    for (const [d, dec] of options) {
      let invalid = 0;
      let total = 0;
      for (const l of sample) {
        for (const f of splitFields(l, d)) {
          if (f === '') continue;
          total += 1;
          if (parseNumber(f, dec) === null) invalid += 1;
        }
      }
      // menor fração de campos inválidos (comparação por produto cruzado, sem divisão); empate: a ordem da lista
      if (best === null || invalid * best.total < best.invalid * total) best = { d, dec, invalid, total };
    }
    delimiter = best.d;
    if (decimal === null) decimal = best.dec;
  }
  if (decimal === null) {
    let dot = 0;
    let comma = 0;
    if (delimiter !== ',') {
      for (const l of sample) {
        for (const f of splitFields(l, delimiter)) {
          if (NUM_DOT.test(f) && /\./.test(f)) dot += 1;
          else if (NUM_COMMA.test(f) && /,/.test(f)) comma += 1;
        }
      }
    }
    decimal = comma > 0 && dot === 0 ? ',' : '.';
  }
  return { delimiter, decimal };
}

/**
 * Lê texto delimitado. Opções: delimiter (caractere) | null, decimal ('.' | ',' | null), numHeaderLines (n | null),
 * emptyValue, textValue, range ({r1, c1, r2, c2} 1-based; r2/c2 podem ser Infinity) | null, firstCol (colunas a descartar).
 * Devolve { data: Float64Array (column-major), rows, cols, delimiter, decimal, headerLines }.
 */
export function parseDelimited(text, opts = {}) {
  const {
    delimiter = null, decimal = null, numHeaderLines = null, emptyValue = NaN, textValue = NaN, range = null,
    firstCol = 0,
  } = opts;
  const lines = splitLines(text);
  let startLine = 0;
  let endLine = lines.length - 1;
  let colStart = firstCol;
  let colEnd = Infinity;
  if (range) {
    startLine = range.r1 - 1;
    endLine = Number.isFinite(range.r2) ? range.r2 - 1 : endLine;
    colStart = range.c1 - 1;
    colEnd = Number.isFinite(range.c2) ? range.c2 - 1 : Infinity;
  } else if (numHeaderLines !== null) {
    startLine = numHeaderLines;
  } else {
    const hasNumberPiece = numberPieceTest(delimiter);
    while (startLine < lines.length && (isBlank(lines[startLine]) || !hasNumberPiece(lines[startLine]))) startLine += 1;
  }
  const dataLines = [];
  for (let i = startLine; i <= endLine && i < lines.length; i++) if (!isBlank(lines[i])) dataLines.push(lines[i]);
  if (dataLines.length === 0) return { ...EMPTY_MATRIX(), delimiter: delimiter || ',', decimal: decimal || '.', headerLines: startLine };
  const fmt = detectFormat(dataLines, decimal, delimiter);
  const table = [];
  let width = 0;
  for (const l of dataLines) {
    const fields = splitFields(l, fmt.delimiter).slice(colStart, colEnd === Infinity ? undefined : colEnd + 1);
    const row = fields.map((f) => {
      if (f === '') return emptyValue;
      const v = parseNumber(f, fmt.decimal);
      return v === null ? textValue : v;
    });
    if (row.length > width) width = row.length;
    table.push(row);
  }
  const rows = table.length;
  if (width === 0) return { data: new Float64Array(0), rows: 0, cols: 0, ...fmt, headerLines: startLine };
  const data = new Float64Array(rows * width);
  for (let i = 0; i < rows; i++) {
    const row = table[i];
    for (let j = 0; j < width; j++) data[j * rows + i] = j < row.length ? row[j] : emptyValue;
  }
  return { data, rows, cols: width, ...fmt, headerLines: startLine };
}

// ---- Range -------------------------------------------------------------------------------------

function colNumber(letters) {
  let n = 0;
  for (const ch of letters.toUpperCase()) n = n * 26 + (ch.charCodeAt(0) - 64);
  return n;
}

/**
 * Interpreta 'A1', 'B2:D9' (planilha) ou um vetor numérico [r c] / [r1 c1 r2 c2] (1-based; no Octave, dlmread usa
 * 0-based: quem chama converte). Devolve {r1, c1, r2, c2} ou null se inválido.
 */
export function parseRange(spec) {
  if (typeof spec === 'string') {
    const m = /^\s*([A-Za-z]{1,3})(\d+)\s*(?::\s*([A-Za-z]{1,3})(\d+))?\s*$/.exec(spec);
    if (!m) return null;
    const r1 = Number(m[2]);
    const c1 = colNumber(m[1]);
    if (r1 < 1) return null;
    if (m[3] === undefined) return { r1, c1, r2: Infinity, c2: Infinity };
    const r2 = Number(m[4]);
    const c2 = colNumber(m[3]);
    return r2 >= r1 && c2 >= c1 ? { r1, c1, r2, c2 } : null;
  }
  if (Array.isArray(spec) && (spec.length === 2 || spec.length === 4) && spec.every((x) => Number.isInteger(x) && x >= 1)) {
    if (spec.length === 2) return { r1: spec[0], c1: spec[1], r2: Infinity, c2: Infinity };
    return spec[2] >= spec[0] && spec[3] >= spec[1] ? { r1: spec[0], c1: spec[1], r2: spec[2], c2: spec[3] } : null;
  }
  return null;
}

// ---- Escrita -----------------------------------------------------------------------------------

/** Equivalente de printf("%.{digits}g"): `digits` algarismos significativos (1..17), sem zeros finais. */
export function formatG(x, digits = 15) {
  if (Number.isNaN(x)) return 'NaN';
  if (x === Infinity) return 'Inf';
  if (x === -Infinity) return '-Inf';
  if (x === 0) return '0';
  const p = Math.max(1, digits);
  const e = x.toExponential(p - 1); // d.ddd...e+X (já arredondado em p algarismos)
  const [mant, expStr] = e.split('e');
  const exp = Number(expStr);
  if (exp < -4 || exp >= p) {
    const m = mant.includes('.') ? mant.replace(/0+$/, '').replace(/\.$/, '') : mant;
    const ae = Math.abs(exp);
    return `${m}e${exp < 0 ? '-' : '+'}${ae < 10 ? '0' : ''}${ae}`;
  }
  const f = x.toFixed(Math.max(0, p - 1 - exp));
  return f.includes('.') ? f.replace(/0+$/, '').replace(/\.$/, '') : f;
}

/**
 * Texto de uma matriz (column-major em `get(i, j)`): linhas terminadas em `newline`, campos separados por `delimiter`.
 * Opções: digits (15), decimal ('.' ou ','), newline ('\n'), rowOffset/colOffset (linhas de nada e delimitadores
 * à esquerda, como dlmwrite). Matriz vazia -> ''.
 */
export function formatDelimited(rows, cols, get, opts = {}) {
  const { delimiter = ',', digits = 15, decimal = '.', newline = '\n', rowOffset = 0, colOffset = 0 } = opts;
  if (rows === 0 || cols === 0) return '';
  const lead = delimiter.repeat(colOffset);
  const blank = (delimiter.repeat(cols + colOffset - 1)) + newline;
  let out = blank.repeat(rowOffset);
  for (let i = 0; i < rows; i++) {
    const parts = new Array(cols);
    for (let j = 0; j < cols; j++) {
      const s = formatG(get(i, j), digits);
      parts[j] = decimal === ',' ? s.replace('.', ',') : s;
    }
    out += lead + parts.join(delimiter) + newline;
  }
  return out;
}
