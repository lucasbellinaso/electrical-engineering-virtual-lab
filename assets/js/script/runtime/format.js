// Formatação da saída do EEVL Scripts (fase 2): UMA função serve console, workspace e testes.
// Módulo ESM puro, sem DOM e sem dependências. Especificação: docs/SCRIPT-STUDIO.md seção 9.1.
//
// API
//   formatValue(value, {format='short', name, width=80, lang='pt-BR'}) -> string
//       Exibição implícita (`x = 3.1416`). Com `name`: escalar em uma linha (`x = 5`); matriz em
//       `x =` + linhas. Sem `name`: só o corpo (texto entre aspas simples, como no MATLAB).
//   formatDisp(value, opts) -> string    disp/print: sem nome; texto sem aspas; [] vira ''.
//   TEXTS, resolveLang                    textos fixos traduzidos (pt-BR, en, es).
//
// Convenção de linhas: linhas separadas por '\n', SEM '\n' final (o console acrescenta o seu).
// Compacto (`format compact`): nunca há linhas em branco.
//
// Regras implementadas (números e nomes nunca mudam com o idioma; separador decimal sempre '.')
//  1. Zero exato (inclusive -0) aparece como `0` em qualquer formato, inclusive dentro de matrizes
//     não inteiras (`[0 0.5]` -> `0` e `0.5000`), como o MATLAB. NaN, Inf, -Inf como tal.
//  2. Modo inteiro: todos os valores finitos são inteiros com |x| < 1e9 (NaN/Inf não impedem).
//     Sem casas decimais, em qualquer formato (short, long, shortEng, longEng). Inteiros com
//     |x| >= 1e9 contam como não inteiros (viram científico/engenharia), como o MATLAB.
//  3. Escalar não inteiro, short/long (4 ou 15 casas): fixo se 0,001 <= |x| < 1000; senão
//     científico com 4/15 casas e expoente de ao menos 2 dígitos (`1.2346e+03`). Escalar complexo:
//     fixo só se todas as partes não nulas finitas estiverem nessa faixa; senão as duas partes
//     em científico.
//  4. Matriz não inteira, short/long. Seja mx o maior e mn o menor |valor| finito não nulo (partes
//     real e imaginária juntas):
//       a) mx/mn >= 1e5: cada elemento em científico (sem fator de escala);
//       b) senão, se mx >= 1000 ou mx < 0,001: fator de escala comum 10^e com
//          e = floor(log10(mx)); linha `   1.0e+03 *` (mantissa sempre `1.0`, 3 espaços à
//          esquerda, expoente com sinal e 2 dígitos) antes de tudo; elementos = x/10^e em
//          fixo com 4/15 casas;
//       c) senão: fixo com 4/15 casas, sem fator.
//  5. shortEng/longEng (4/15 casas): todo valor não inteiro (escalar ou elemento de matriz não
//     inteira) vira mantissa 1 <= |m| < 1000 com expoente múltiplo de 3 (`12.3457e+03`,
//     `470.0000e-06`). Sem fator de escala; cada elemento tem o próprio expoente.
//  6. Largura das colunas (todas as colunas da matriz têm a mesma largura; alinhadas à direita;
//     L = comprimento do maior texto do elemento, incluindo '-'):
//       - lógica:              L + 2                      (`1 0` -> `  1  0`)
//       - inteiros:            max(L, 3) + 3              (`[1 2 3]` -> `     1     2     3`)
//       - fixo (short/long):   max(10, L + 3)             (`[0.5 1.25]` -> `    0.5000    1.2500`)
//       - científico/eng:      L + 3
//       - complexa:            L + 3, com L = len(parte real alinhada) + 3 + len(|im| alinhada) + 1
//         (cada parte real/imaginária é alinhada à direita entre as linhas; `1 + 2i`).
//  7. Matriz larga: colunas por bloco = max(1, floor(width / larguraDaColuna)). Se não cabe tudo,
//     cada bloco recebe o cabeçalho ` Columns 1 through 8` / ` Columns 9 and 10` / ` Column 11`
//     (um espaço à esquerda, traduzido). O fator de escala, se houver, vem uma vez, antes dos blocos.
//  8. Complexo: `3 + 4i`, `0 + 1.4142i`, sinal ` - ` se a parte imaginária for negativa. Valor
//     complexo cuja parte imaginária é toda zero (sem NaN) é exibido como real (`roots`).
//  9. Vazios: [] (0×0) -> `e = []`; outros -> descrição traduzida (TEXTS), p.ex.
//     `f = 1×0 empty double row vector`. Texto vazio -> `s = ''`. Lógicos: 0/1, sem cabeçalho.
// 10. Sistemas (sys): como o MATLAB (tf, zpk e ss), com a variável s (contínuo) ou z (discreto), as linhas
//     ` ` (um espaço) em volta do corpo, o rodapé traduzido ("Continuous-time transfer function.") e, em
//     discreto, a linha "Sample time: T seconds" antes dele. Coeficientes com 4 algarismos significativos
//     (short) ou 15 (long); inteiros sem casas. Sistema sem dados (objeto {type:'sys'} cru) vira `<sys>`.
//     Tipos desconhecidos: `<function>` etc.

import { isMatrix } from './value.js';

// ---- células: uma grade com o resumo de cada posição ({[1]}, {'abc'}, {2×3 double}) -------------------------------------------
const CELL_MAX_ROWS = 50, CELL_MAX_COLS = 12;
const shortNumber = (x) => (Number.isInteger(x) ? String(x) : Number.isFinite(x) ? String(Number(x.toPrecision(5))) : x > 0 ? 'Inf' : x < 0 ? '-Inf' : 'NaN');
function cellClass(v) {
  if (typeof v === 'string') return 'char';
  if (typeof v === 'boolean') return 'logical';
  if (isMatrix(v)) return v.logical ? 'logical' : 'double';
  return v?.type === 'function' ? 'function_handle' : v?.type ?? typeof v;
}
export function cellItem(v) {
  if (typeof v === 'string') return v.length <= 40 && !v.includes('\n') ? `{'${v}'}` : `{1×${v.length} char}`;
  if (typeof v === 'number') return `{[${shortNumber(v)}]}`;
  if (typeof v === 'boolean') return `{[${v ? 1 : 0}]}`;
  if (isMatrix(v) && !v.im && v.rows === 1 && v.cols >= 1 && v.cols <= 6) return `{[${Array.from(v.re, shortNumber).join(' ')}]}`;
  if (isMatrix(v) && v.im && v.rows * v.cols === 1) return `{[${shortNumber(v.re[0])}${v.im[0] < 0 ? '-' : '+'}${shortNumber(Math.abs(v.im[0]))}i]}`;
  const r = v?.rows ?? 1, c = v?.cols ?? 1;
  return `{${r}×${c} ${cellClass(v)}}`;
}
function cellBody(c) {
  if (c.rows * c.cols === 0) return `  ${c.rows}×${c.cols} cell`;
  const rows = Math.min(c.rows, CELL_MAX_ROWS), cols = Math.min(c.cols, CELL_MAX_COLS);
  const grid = Array.from({ length: rows }, (_, i) => Array.from({ length: cols }, (_, j) => cellItem(c.items[j * c.rows + i])));
  const width = Array.from({ length: cols }, (_, j) => Math.max(...grid.map((r) => r[j].length)));
  const lines = grid.map((r) => '    ' + r.map((t, j) => t.padEnd(width[j])).join('    ').trimEnd());
  if (c.cols > cols) lines[0] += '    …';
  if (c.rows > rows) lines.push('    …');
  return [`  ${c.rows}×${c.cols} cell`, '', ...lines].join('\n');
}
import { tfCore, zpkCore, ssCore } from './sys.js';

// ---- textos fixos traduzidos -------------------------------------------------------------------

const cls = { 'pt-BR': { double: 'double', logical: 'lógico' }, en: { double: 'double', logical: 'logical' }, es: { double: 'double', logical: 'lógico' } };

const SYS_TEXTS = {
  'pt-BR': {
    tfCt: 'Função de transferência de tempo contínuo.', tfDt: 'Função de transferência de tempo discreto.',
    zpkCt: 'Modelo zero/polo/ganho de tempo contínuo.', zpkDt: 'Modelo zero/polo/ganho de tempo discreto.',
    ssCt: 'Modelo em espaço de estados de tempo contínuo.', ssDt: 'Modelo em espaço de estados de tempo discreto.',
    gain: 'Ganho estático.', ts: (T) => `Tempo de amostragem: ${T} segundos`,
    delay: (d, dt) => `Atraso de entrada: ${d} ${dt ? 'amostra(s)' : 'segundos'}`,
    internal: (n, k, taus) => `Modelo contínuo com atrasos internos: ${n} estado(s), ${k} atraso(s) interno(s) [${taus}] segundos.\nResposta em frequência e simulação exatas; use pade(G, N) para uma aproximação racional.`,
  },
  en: {
    tfCt: 'Continuous-time transfer function.', tfDt: 'Discrete-time transfer function.',
    zpkCt: 'Continuous-time zero/pole/gain model.', zpkDt: 'Discrete-time zero/pole/gain model.',
    ssCt: 'Continuous-time state-space model.', ssDt: 'Discrete-time state-space model.',
    gain: 'Static gain.', ts: (T) => `Sample time: ${T} seconds`,
    delay: (d, dt) => `Input delay: ${d} ${dt ? 'sample(s)' : 'seconds'}`,
    internal: (n, k, taus) => `Continuous-time model with internal delays: ${n} state(s), ${k} internal delay(s) [${taus}] seconds.\nExact frequency response and simulation; use pade(G, N) for a rational approximation.`,
  },
  es: {
    tfCt: 'Función de transferencia de tiempo continuo.', tfDt: 'Función de transferencia de tiempo discreto.',
    zpkCt: 'Modelo cero/polo/ganancia de tiempo continuo.', zpkDt: 'Modelo cero/polo/ganancia de tiempo discreto.',
    ssCt: 'Modelo en espacio de estados de tiempo continuo.', ssDt: 'Modelo en espacio de estados de tiempo discreto.',
    gain: 'Ganancia estática.', ts: (T) => `Tiempo de muestreo: ${T} segundos`,
    delay: (d, dt) => `Retardo de entrada: ${d} ${dt ? 'muestra(s)' : 'segundos'}`,
    internal: (n, k, taus) => `Modelo continuo con retardos internos: ${n} estado(s), ${k} retardo(s) interno(s) [${taus}] segundos.\nRespuesta en frecuencia y simulación exactas; use pade(G, N) para una aproximación racional.`,
  },
};

export const TEXTS = {
  'pt-BR': {
    column: (a) => `Coluna ${a}`,
    columnsTo: (a, b) => `Colunas ${a} a ${b}`,
    columnsAnd: (a, b) => `Colunas ${a} e ${b}`,
    empty: (kind, r, c, k) => `${{ row: 'vetor linha vazio', col: 'vetor coluna vazio', mat: 'matriz vazia' }[kind]} ${r}×${c} (${cls['pt-BR'][k]})`,
    sys: '<sys>',
    fn: '<function>',
    structFields: 'struct com campos:',
    structNoFields: 'struct sem campos.',
    structArray: (r, c) => `array de estruturas ${r}×${c} com campos:`,
    structArrayNoFields: (r, c) => `array de estruturas ${r}×${c} sem campos.`,
    tableHidden: (n) => `… ${n} linha(s) omitida(s); veja com head(T, k), tail(T, k) ou abrindo a tabela no Workspace`,
    tableMoreVars: (n) => `… e mais ${n} variável(is)`,
  },
  en: {
    column: (a) => `Column ${a}`,
    columnsTo: (a, b) => `Columns ${a} through ${b}`,
    columnsAnd: (a, b) => `Columns ${a} and ${b}`,
    empty: (kind, r, c, k) => `${r}×${c} empty ${cls.en[k]} ${{ row: 'row vector', col: 'column vector', mat: 'matrix' }[kind]}`,
    sys: '<sys>',
    fn: '<function>',
    structFields: 'struct with fields:',
    structNoFields: 'struct with no fields.',
    structArray: (r, c) => `${r}×${c} struct array with fields:`,
    structArrayNoFields: (r, c) => `${r}×${c} struct array with no fields.`,
    tableHidden: (n) => `… ${n} row(s) not shown; see them with head(T, k), tail(T, k) or by opening the table in the Workspace`,
    tableMoreVars: (n) => `… and ${n} more variable(s)`,
  },
  es: {
    column: (a) => `Columna ${a}`,
    columnsTo: (a, b) => `Columnas ${a} a ${b}`,
    columnsAnd: (a, b) => `Columnas ${a} y ${b}`,
    empty: (kind, r, c, k) => `${{ row: 'vector fila vacío', col: 'vector columna vacío', mat: 'matriz vacía' }[kind]} ${r}×${c} (${cls.es[k]})`,
    sys: '<sys>',
    fn: '<function>',
    structFields: 'struct con campos:',
    structNoFields: 'struct sin campos.',
    structArray: (r, c) => `arreglo de estructuras ${r}×${c} con campos:`,
    structArrayNoFields: (r, c) => `arreglo de estructuras ${r}×${c} sin campos.`,
    tableHidden: (n) => `… ${n} fila(s) omitida(s); véalas con head(T, k), tail(T, k) o abriendo la tabla en el Workspace`,
    tableMoreVars: (n) => `… y ${n} variable(s) más`,
  },
};

/** 'pt', 'pt-BR', 'en-US', 'es-MX' -> chave de TEXTS; desconhecido -> 'en'. */
export function resolveLang(lang) {
  if (TEXTS[lang]) return lang;
  const base = String(lang || '').slice(0, 2).toLowerCase();
  if (base === 'pt') return 'pt-BR';
  if (base === 'es') return 'es';
  return 'en';
}

// ---- formatos numéricos ------------------------------------------------------------------------

const FORMATS = {
  short: { dec: 4, eng: false },
  long: { dec: 15, eng: false },
  shortEng: { dec: 4, eng: true },
  longEng: { dec: 15, eng: true },
};

const INT_LIMIT = 1e9;
const RATIO_LIMIT = 1e5;
const pad2 = (n) => String(n).padStart(2, '0');
const expStr = (e) => `${e < 0 ? '-' : '+'}${pad2(Math.abs(e))}`;
const padL = (s, w) => s.padStart(w);

function sciStr(x, dec) {
  const [m, e] = Math.abs(x).toExponential(dec).split('e');
  return `${x < 0 ? '-' : ''}${m}e${expStr(Number(e))}`;
}

function engStr(x, dec) {
  const a = Math.abs(x);
  let e0 = Number(a.toExponential(dec + 2).split('e')[1]);
  let s;
  let k;
  for (let i = 0; i < 4; i++) {
    k = ((e0 % 3) + 3) % 3;
    s = a.toExponential(dec + k);
    const e1 = Number(s.split('e')[1]);
    if (e1 === e0) break; // sem vai-um que mude a ordem de grandeza
    e0 = e1;
  }
  const [m, ex] = s.split('e');
  const digits = m.replace('.', '');
  const int = digits.slice(0, 1 + k);
  const frac = digits.slice(1 + k);
  return `${x < 0 ? '-' : ''}${int}${dec ? `.${frac}` : ''}e${expStr(Number(ex) - k)}`;
}

function floorLog10(x) {
  let e = Math.floor(Math.log10(x));
  while (10 ** (e + 1) <= x) e++;
  while (10 ** e > x) e--;
  return e;
}

/** Escolhe o modo de exibição para o conjunto de valores (partes reais e imaginárias). */
function decide(values, spec, scalar, intLimit = INT_LIMIT) {
  let nonInt = false;
  let mx = 0;
  let mn = Infinity;
  let inRange = true;
  for (const x of values) {
    if (!Number.isFinite(x)) continue;
    if (!Number.isInteger(x) || Math.abs(x) >= intLimit) nonInt = true;
    const a = Math.abs(x);
    if (a !== 0) {
      if (a > mx) mx = a;
      if (a < mn) mn = a;
      if (a < 1e-3 || a >= 1e3) inRange = false;
    }
  }
  if (!nonInt) return { mode: 'int', dec: 0, scale: 0 };
  if (spec.eng) return { mode: 'eng', dec: spec.dec, scale: 0 };
  if (scalar) return { mode: inRange ? 'fixed' : 'sci', dec: spec.dec, scale: 0 };
  if (mx / mn >= RATIO_LIMIT) return { mode: 'sci', dec: spec.dec, scale: 0 };
  if (mx >= 1e3 || mx < 1e-3) return { mode: 'fixed', dec: spec.dec, scale: floorLog10(mx) };
  return { mode: 'fixed', dec: spec.dec, scale: 0 };
}

function makeFormatter(d) {
  return (x) => {
    if (Number.isNaN(x)) return 'NaN';
    if (x === Infinity) return 'Inf';
    if (x === -Infinity) return '-Inf';
    if (x === 0) return '0';
    if (d.mode === 'int') return String(x);
    if (d.mode === 'eng') return engStr(x, d.dec);
    if (d.mode === 'sci') return sciStr(x, d.dec);
    const y = d.scale === 0 ? x : d.scale > 0 ? x / 10 ** d.scale : x * 10 ** -d.scale;
    return y.toFixed(d.dec);
  };
}

const scaleLine = (e) => `   1.0e${expStr(e)} *`;

// ---- corpo de matrizes e escalares -------------------------------------------------------------

function* parts(m) {
  yield* m.re;
  if (m.im) yield* m.im;
}

function hasImag(m) {
  if (!m.im) return false;
  for (let k = 0; k < m.im.length; k++) if (m.im[k] !== 0) return true;
  return false;
}

function complexText(fr, fi, re, im) {
  const neg = im < 0;
  return `${fr(re)} ${neg ? '-' : '+'} ${fi(Math.abs(im))}i`;
}

function scalarBody(m, spec, intLimit) {
  const re = m.re[0];
  if (!m.im || !hasImag(m)) {
    const f = makeFormatter(decide([re], spec, true, intLimit));
    return f(re);
  }
  const im = m.im[0];
  const f = makeFormatter(decide([re, im], spec, true));
  return complexText(f, f, re, im);
}

function matrixBody(m, spec, texts, width, intLimit) {
  const complex = hasImag(m);
  const d = decide(complex ? parts(m) : m.re, spec, false, intLimit);
  const f = makeFormatter(d);
  const { rows, cols } = m;
  const cell = new Array(rows * cols);
  let colW;
  if (!complex) {
    let L = 0;
    for (let k = 0; k < cell.length; k++) { cell[k] = f(m.re[k]); if (cell[k].length > L) L = cell[k].length; }
    if (m.logical) colW = L + 2;
    else if (d.mode === 'int') colW = Math.max(L, 3) + 3;
    else if (d.mode === 'fixed') colW = Math.max(10, L + 3);
    else colW = L + 3;
  } else {
    const rs = []; const is = [];
    let lr = 0; let li = 0;
    for (let k = 0; k < cell.length; k++) {
      rs[k] = f(m.re[k]);
      is[k] = f(Math.abs(m.im[k]));
      if (rs[k].length > lr) lr = rs[k].length;
      if (is[k].length > li) li = is[k].length;
    }
    for (let k = 0; k < cell.length; k++) cell[k] = `${padL(rs[k], lr)} ${m.im[k] < 0 ? '-' : '+'} ${padL(is[k], li)}i`;
    colW = lr + 3 + li + 1 + 3;
  }
  const per = Math.max(1, Math.floor(width / colW));
  const lines = [];
  if (d.scale !== 0) lines.push(scaleLine(d.scale));
  for (let c0 = 0; c0 < cols; c0 += per) {
    const c1 = Math.min(cols, c0 + per);
    if (cols > per) {
      const n = c1 - c0;
      lines.push(` ${n === 1 ? texts.column(c0 + 1) : n === 2 ? texts.columnsAnd(c0 + 1, c1) : texts.columnsTo(c0 + 1, c1)}`);
    }
    for (let i = 0; i < rows; i++) {
      let line = '';
      for (let j = c0; j < c1; j++) line += padL(cell[j * rows + i], colW);
      lines.push(line);
    }
  }
  return lines.join('\n');
}

function emptyDescription(rows, cols, logical, texts) {
  const kind = rows === 1 ? 'row' : cols === 1 ? 'col' : 'mat';
  return texts.empty(kind, rows, cols, logical ? 'logical' : 'double');
}


// ---- sistemas (sys) ----------------------------------------------------------------------------

/** Número com `dig` algarismos significativos (estilo %g do MATLAB): sem zeros à direita, expoente com 2 dígitos. */
function gStr(x, dig) {
  if (Number.isNaN(x)) return 'NaN';
  if (!Number.isFinite(x)) return x < 0 ? '-Inf' : 'Inf';
  if (x === 0) return '0';
  const a = Math.abs(x);
  const sign = x < 0 ? '-' : '';
  if ((a >= 1e5 && !(Number.isInteger(a) && a < INT_LIMIT && dig >= 15)) || a < 1e-4) {
    const [m, e] = a.toExponential(dig - 1).split('e');
    const mm = m.includes('.') ? m.replace(/\.?0+$/, '') : m;
    return `${sign}${mm}e${expStr(Number(e))}`;
  }
  return sign + String(Number(a.toPrecision(dig)));
}

function polyText(c, v, dig) {
  const deg = c.length - 1;
  let out = '';
  for (let i = 0; i < c.length; i++) {
    const k = deg - i;
    const x = c[i];
    if (x === 0) continue;
    const num = gStr(Math.abs(x), dig);
    let term;
    if (k === 0) term = num;
    else term = `${num === '1' ? '' : `${num} `}${v}${k > 1 ? `^${k}` : ''}`;
    out += out === '' ? (x < 0 ? '-' : '') + term : ` ${x < 0 ? '-' : '+'} ${term}`;
  }
  return out === '' ? '0' : out;
}

/** Agrupa raízes iguais (tolerância relativa 1e-8): [{re, im, n}], só im >= 0 para complexas. */
function groupRoots(rs) {
  const reals = [];
  const cplx = [];
  for (const [re, im] of rs) {
    const isReal = Math.abs(im) <= 1e-9 * (1 + Math.hypot(re, im));
    if (isReal) reals.push([re, 0]);
    else if (im > 0) cplx.push([re, im]);
  }
  const pack = (list) => {
    const out = [];
    for (const r of list) {
      const g = out.find((q) => Math.hypot(q.re - r[0], q.im - r[1]) <= 1e-8 * (1 + Math.hypot(r[0], r[1])));
      if (g) g.n++;
      else out.push({ re: r[0], im: r[1], n: 1 });
    }
    return out;
  };
  return { reals: pack(reals).sort((a, b) => b.re - a.re), cplx: pack(cplx).sort((a, b) => b.re - a.re || a.im - b.im) };
}

function factorTexts(rs, v, dig) {
  const { reals, cplx } = groupRoots(rs);
  const out = [];
  for (const g of reals) {
    const base = Math.abs(g.re) < 1e-12 ? v : `(${v}${g.re < 0 ? '+' : '-'}${gStr(Math.abs(g.re), dig)})`;
    out.push(g.n > 1 ? `${base}^${g.n}` : base);
  }
  for (const g of cplx) {
    const c1 = -2 * g.re;
    const c0 = g.re * g.re + g.im * g.im;
    let t = `${v}^2`;
    if (c1 !== 0) t += ` ${c1 < 0 ? '-' : '+'} ${Math.abs(c1) === 1 ? '' : gStr(Math.abs(c1), dig)}${v}`;
    t += ` + ${gStr(c0, dig)}`;
    out.push(`(${t})${g.n > 1 ? `^${g.n}` : ''}`);
  }
  return out;
}

function fraction(numStr, denStr) {
  const w = Math.max(numStr.length, denStr.length);
  const ctr = (s) => `  ${' '.repeat(Math.floor((w - s.length) / 2))}${s}`;
  return [ctr(numStr), `  ${'-'.repeat(w)}`, ctr(denStr)];
}

function ssBlock(label, M, rows, rl, cl, dig) {
  const cells = M.map((r) => r.map((x) => gStr(x, dig)));
  const rw = Math.max(...rl.map((s) => s.length));
  const widths = cl.map((c, j) => Math.max(c.length, ...cells.map((r) => r[j].length)));
  const lines = [`  ${label} =`];
  lines.push(`   ${' '.repeat(rw)}${cl.map((c, j) => `  ${c.padStart(widths[j])}`).join('')}`);
  for (let i = 0; i < rows; i++) lines.push(`   ${rl[i].padEnd(rw)}${cells[i].map((c, j) => `  ${c.padStart(widths[j])}`).join('')}`);
  return lines;
}

function sysBody(s, spec, lang) {
  const T = SYS_TEXTS[resolveLang(lang)];
  const dig = spec.dec === 4 ? 4 : 15;
  if (s.internal) {
    const L = s.internal;
    return [' ', T.internal(L.A.length, L.tau.length, L.tau.map((t) => String(+t.toPrecision(dig))).join(' ')), ' '].join('\n');
  }
  const dt = s.Ts > 0;
  const v = dt ? 'z' : 's';
  const lines = [' '];
  let footer;
  if (s.kind === 'tf') {
    const c = tfCore(s);
    lines.push(...fraction(polyText(c.num, v, dig), polyText(c.den, v, dig)));
    footer = c.num.length === 1 && c.den.length === 1 ? T.gain : dt ? T.tfDt : T.tfCt;
  } else if (s.kind === 'zpk') {
    const c = zpkCore(s);
    const zf = factorTexts(c.z, v, dig);
    const k = c.k;
    const kt = Math.abs(k) === 1 && zf.length ? (k < 0 ? '-' : '') : `${gStr(k, dig)}${zf.length ? ' ' : ''}`;
    const pf = factorTexts(c.p, v, dig);
    const numStr = `${kt}${zf.join(' ')}`;
    if (pf.length === 0) lines.push(`  ${numStr}`);
    else lines.push(...fraction(numStr, pf.join(' ')));
    footer = c.z.length === 0 && c.p.length === 0 ? T.gain : dt ? T.zpkDt : T.zpkCt;
  } else {
    const c = ssCore(s);
    const n = c.A.length;
    const p = c.D.length;
    const m = p ? c.D[0].length : 0;
    const xs = Array.from({ length: n }, (_, i) => `x${i + 1}`);
    const us = Array.from({ length: m }, (_, i) => `u${i + 1}`);
    const ys = Array.from({ length: p }, (_, i) => `y${i + 1}`);
    if (n > 0) {
      lines.push(...ssBlock('A', c.A, n, xs, xs, dig), ' ');
      lines.push(...ssBlock('B', c.B, n, xs, us, dig), ' ');
      lines.push(...ssBlock('C', c.C, p, ys, xs, dig), ' ');
    }
    lines.push(...ssBlock('D', c.D, p, ys, us, dig));
    footer = n === 0 ? T.gain : dt ? T.ssDt : T.ssCt;
  }
  lines.push(' ');
  if (s.delay > 0) lines.push(T.delay(String(s.delay), dt));
  if (dt) lines.push(T.ts(String(s.Ts)));
  lines.push(footer);
  return lines.join('\n');
}

// ---- estruturas (struct.js) ----------------------------------------------------------------------
// Como o MATLAB, sem linhas em branco: cabeçalho e um campo por linha, com os nomes alinhados à direita pelo ':'. Um valor
// curto aparece inteiro (número, lógico, texto, vetor linha de até 10 elementos reais); os demais, como `[3×3 double]`.
// Um array de estruturas mostra só os nomes dos campos; disp de uma estrutura 1×1 mostra só os campos.

const INLINE_TEXT = 60;
const INLINE_VECTOR = 10;

function fieldSummary(v, o) {
  const spec = FORMATS[o.format];
  if (typeof v === 'number') return makeFormatter(decide([v], spec, true, INT_LIMIT))(v);
  if (typeof v === 'boolean') return v ? '1' : '0';
  if (typeof v === 'string') return v.length <= INLINE_TEXT ? `'${v.replace(/'/g, "''")}'` : `[1×${v.length} char]`;
  if (isMatrix(v)) {
    const n = v.rows * v.cols;
    if (n === 0) return v.rows === 0 && v.cols === 0 ? '[]' : `[${v.rows}×${v.cols} ${v.logical ? 'logical' : 'double'}]`;
    if (n === 1) return v.logical ? (v.re[0] !== 0 ? '1' : '0') : scalarBody(v, spec, INT_LIMIT);
    if (v.rows === 1 && n <= INLINE_VECTOR && !v.im) {
      if (v.logical) return `[${Array.from(v.re, (x) => (x !== 0 ? '1' : '0')).join(' ')}]`;
      const f = makeFormatter(decide(Array.from(v.re), spec, true, INT_LIMIT)); // sem fator de escala comum: cada número por inteiro
      return `[${Array.from(v.re, (x) => f(x).trim()).join(' ')}]`;
    }
    return `[${v.rows}×${v.cols} ${v.logical ? 'logical' : 'double'}]`;
  }
  if (v && v.type === 'struct') return `[${v.rows}×${v.cols} struct]`;
  if (v && v.type === 'sys') return `[1×1 ${v.kind || 'sys'}]`;
  if (v && v.type === 'function') return typeof v.text === 'string' ? v.text : '@';
  return `<${(v && v.type) || typeof v}>`;
}

function structBody(s, o, texts, forDisp) {
  const n = s.rows * s.cols;
  const w = s.fields.reduce((m, f) => Math.max(m, f.length), 0);
  if (n === 1) {
    if (!s.fields.length) return `  ${texts.structNoFields}`;
    const m = s.elems[0];
    const lines = s.fields.map((f) => `    ${f.padStart(w)}: ${fieldSummary(m.get(f), o)}`);
    return (forDisp ? lines : [`  ${texts.structFields}`, ...lines]).join('\n'); // disp(s): só os campos, como o MATLAB
  }
  if (!s.fields.length) return `  ${texts.structArrayNoFields(s.rows, s.cols)}`;
  return [`  ${texts.structArray(s.rows, s.cols)}`, ...s.fields.map((f) => `    ${f}`)].join('\n');
}

// ---- tabelas (table.js) -----------------------------------------------------------------------------
// Como o MATLAB: tamanho, nomes sublinhados e uma linha por linha da tabela. Números com o formato atual, sem fator de escala
// comum (cada subcoluna decide fixo ou científico pelos valores mostrados) e alinhados à direita; lógicos como true/false; células
// como na exibição de células ({'abc'}, {[1 2]}, {2×3 double}); estruturas como 1×1 struct. Até TABLE_MAX_ROWS linhas aparecem
// todas; acima disso, as primeiras e as últimas, com a contagem do que ficou de fora. Até TABLE_MAX_VARS variáveis.
const TABLE_MAX_ROWS = 40, TABLE_HEAD = 20, TABLE_TAIL = 5, TABLE_MAX_VARS = 32;

/** Índices das linhas mostradas (0-based) e quantas ficaram de fora entre as primeiras e as últimas. */
export function tableShownRows(n) {
  if (n <= TABLE_MAX_ROWS) return { rows: Array.from({ length: n }, (_, i) => i), hidden: 0 };
  return { rows: [...Array.from({ length: TABLE_HEAD }, (_, i) => i), ...Array.from({ length: TABLE_TAIL }, (_, i) => n - TABLE_TAIL + i)], hidden: n - TABLE_HEAD - TABLE_TAIL };
}

/** Textos das linhas `rows` de uma variável de tabela, e se ela se alinha à direita (números). */
export function tableColumnTexts(column, rows, spec = FORMATS.short) {
  if (column?.type === 'cell') {
    return { right: false, texts: rows.map((r) => Array.from({ length: column.cols }, (_, c) => cellItem(column.items[c * column.rows + r])).join(' ')) };
  }
  if (column?.type === 'struct') {
    return { right: false, texts: rows.map(() => `1×1 struct`) };
  }
  const m = typeof column === 'number' ? { rows: 1, cols: 1, re: [column], im: null, logical: false }
    : typeof column === 'boolean' ? { rows: 1, cols: 1, re: [column ? 1 : 0], im: null, logical: true } : column;
  const subs = Array.from({ length: m.cols }, (_, c) => {
    if (m.logical) return rows.map((r) => (m.re[c * m.rows + r] !== 0 ? 'true' : 'false'));
    const re = rows.map((r) => m.re[c * m.rows + r]);
    if (m.im) {
      const im = rows.map((r) => m.im[c * m.rows + r]);
      const f = makeFormatter(decide([...re, ...im], spec, true));
      return re.map((x, k) => complexText(f, f, x, im[k]).replace(/ ([+-]) /, '$1'));
    }
    const f = makeFormatter(decide(re, spec, true));
    return re.map(f);
  });
  const widths = subs.map((s) => Math.max(0, ...s.map((t) => t.length)));
  return { right: !m.logical, texts: rows.map((_, k) => subs.map((s, c) => (m.logical ? s[k].padEnd(widths[c]) : s[k].padStart(widths[c]))).join('  ')) };
}

/** Formatador de números de uma coluna (formato do console, sem fator de escala comum): o visualizador do Workspace decide uma
 * vez por subcoluna, com todos os valores, para o formato não mudar ao rolar. */
export function numberFormatter(values, format = 'short') {
  return makeFormatter(decide(values, FORMATS[format] ?? FORMATS.short, true));
}
export { complexText as tableComplexText };

function tableBody(t, spec, texts) {
  const head = `  ${t.rows}×${t.cols} ${t.timetable ? 'timetable' : 'table'}`;
  if (!t.cols) return head;
  const { rows, hidden } = tableShownRows(t.rows);
  const vars = Math.min(t.cols, TABLE_MAX_VARS);
  const cols = Array.from({ length: vars }, (_, j) => {
    const { right, texts: cells } = tableColumnTexts(t.columns[j], rows, spec);
    const name = t.names[j];
    const w = Math.max(name.length, ...cells.map((c) => c.length));
    const pad = (s) => (right ? s.padStart(w) : s.padEnd(w));
    return { header: pad(name), rule: pad('_'.repeat(name.length)), cells: cells.map(pad) };
  });
  const line = (parts) => `    ${parts.join('    ')}`.trimEnd();
  const out = [head, '', line(cols.map((c) => c.header)), line(cols.map((c) => c.rule))];
  rows.forEach((r, k) => {
    if (hidden && k === TABLE_HEAD) out.push(`    ${texts.tableHidden(hidden)}`);
    out.push(line(cols.map((c) => c.cells[k])));
  });
  if (t.cols > vars) out.push('', `    ${texts.tableMoreVars(t.cols - vars)}`);
  return out.join('\n');
}

// ---- API ---------------------------------------------------------------------------------------

function body(value, o, forDisp) {
  const spec = FORMATS[o.format];
  if (!spec) throw new RangeError(`formato desconhecido: ${o.format}`);
  const texts = TEXTS[resolveLang(o.lang)];
  // `asInt`: variável declarada `int` (real, inteira): sem notação científica nem escala, até 2^53.
  const intLimit = o.asInt ? Infinity : INT_LIMIT;
  if (typeof value === 'number') return { text: makeFormatter(decide([value], spec, true, intLimit))(value), scalar: true };
  if (typeof value === 'boolean') return { text: value ? '1' : '0', scalar: true };
  if (typeof value === 'string') {
    if (forDisp) return { text: value, scalar: true };
    return { text: `'${value.replace(/'/g, "''")}'`, scalar: true };
  }
  if (isMatrix(value)) {
    const n = value.rows * value.cols;
    if (n === 0) {
      if (value.rows === 0 && value.cols === 0) return { text: forDisp ? '' : '[]', scalar: true };
      return { text: emptyDescription(value.rows, value.cols, value.logical, texts), scalar: true };
    }
    if (n === 1) {
      if (value.logical) return { text: value.re[0] !== 0 ? '1' : '0', scalar: true };
      return { text: scalarBody(value, spec, intLimit), scalar: true };
    }
    return { text: matrixBody(value, spec, texts, o.width, intLimit), scalar: false };
  }
  if (value?.type === 'cell') return { text: cellBody(value), scalar: false };
  if (value?.type === 'table') return { text: tableBody(value, spec, texts), scalar: false };
  if (value && value.type === 'struct') return { text: structBody(value, o, texts, forDisp), scalar: false };
  if (value && value.type === 'sys' && value.core) return { text: sysBody(value, spec, o.lang), scalar: false };
  const t = value && value.type === 'sys' ? texts.sys : value && value.type === 'function' ? texts.fn : `<${(value && value.type) || typeof value}>`;
  return { text: t, scalar: true };
}

/** Exibição implícita (`x = ...`). Ver o cabeçalho do arquivo para as regras. */
export function formatValue(value, { format = 'short', name, width = 80, lang = 'pt-BR', asInt = false } = {}) {
  const { text, scalar } = body(value, { format, width, lang, asInt }, false);
  if (name === undefined || name === null) return text;
  return scalar ? `${name} = ${text}` : `${name} =\n${text}`;
}

/** `disp`/`print`: sem nome, texto sem aspas, [] vira ''. */
export function formatDisp(value, { format = 'short', width = 80, lang = 'pt-BR', asInt = false } = {}) {
  return body(value, { format, width, lang, asInt }, true).text;
}
