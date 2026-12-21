// Function Registry do EEVL Scripts: texto e saída (sprintf, fprintf, num2str, strcmp e afins).
// Módulo ESM puro. Formato das entradas e utilitários em fnlib.js; ver o comentário inicial de registry.js.
//
// Núcleo exportado: sprintfCore(fmt, args) → texto (o executor pode reutilizá-lo); resetWarningState().
//
// Divergências deliberadas em relação ao Octave 8.4 (seguimos o MATLAB) e limites desta versão:
//  1. sprintf/fprintf: só a parte real de argumentos complexos é impressa (como a documentação do MATLAB).
//     Argumentos lógicos contam como 0/1. Argumentos são achatados em ordem de colunas; o formato é
//     reciclado enquanto houver dados; ao faltar dado no meio do formato, a saída termina no primeiro
//     especificador sem dado (o texto literal anterior é impresso). Sem nenhum dado, os especificadores
//     imprimem vazio e os literais saem uma vez.
//  2. %d/%i/%u/%x/%X/%o com valor não inteiro viram %e (sprintf('%d', 1.5) = '1.500000e+00'; o Octave
//     usa %f/%g). %s e %c com número: inteiro de 0 a 0x10FFFF vira o caractere; senão vira %e (o Octave usa
//     o menor formato que representa o valor). Texto com %d/%x/... expande para os códigos dos caracteres;
//     %c consome um caractere por vez; %s consome o texto inteiro.
//  3. Arredondamento de %f/%e/%g com empate exato (0.5, 2.5, 0.125 com poucas casas) é "para longe de
//     zero", como no MATLAB (JS toFixed); o Octave/glibc arredonda para par (sprintf('%.0f', 2.5) = '2').
//  4. %x/%o/%u com valor negativo imprimem '-' seguido do valor absoluto (não verificado no MATLAB).
//     Modificadores de tamanho (l, h) são aceitos e ignorados. Sequência inválida (%q) sai literal.
//     Escapes no formato: \n \t \\ \a \b \f \r \v \" \' \ooo \xhh; outro \c fica literal.
//  5. error/warning/assert: com UM argumento a mensagem é literal (sem escapes nem %); com mais, passa por
//     sprintf. error('') e warning('') não fazem nada. O identificador 'pkg:id' só vale se o 2º argumento
//     também for texto. error lança `userError` com a mensagem exata. assert sem mensagem usa
//     'Asserção falhou.'. A forma assert(observado, esperado[, tol]) NÃO é suportada (badArgument).
//     warning('on'|'off', id|'all') mantém um estado simples (resetWarningState() zera; 'off','all'
//     silencia tudo); 'query' e 'error' são aceitos e ignorados.
//  6. fprintf devolve sempre a contagem de bytes (UTF-8), mesmo sem nargout (o registro passa nargout ≥ 1).
//     Só fid 1 e 2 (ambos vão para a saída); outro fid é badArgument (não há arquivos no navegador).
//  7. num2str: texto volta igual; lógico/inteiro usa %d; não inteiro usa %.Ng com N = min(max(floor(log10|x|)+5, 5), 16);
//     vetores linha com a regra de colunas do MATLAB (largura N+7 por coluna, espaços iniciais comuns removidos;
//     inteiros: dígitos + 2). Complexo só escalar ('3+4i'); vetor complexo é badArgument. Mais de uma linha
//     dá `charRows`. num2str(x, formato) aplica sprintf e remove espaços das pontas.
//  8. mat2str: 15 dígitos por padrão (%.15g); n pode ser [n_real n_imag]. Vazio numérico dá 'zeros(r,c)'
//     ('false(r,c)' para lógico); texto sai entre aspas duplas. Sem o argumento 'class'.
//  9. strcmp/strcmpi/strncmp/strncmpi: só texto (sem células); qualquer não texto dá false. strcat: só texto;
//     remove espaço em branco final de cada argumento (espaço, \t \n \v \f \r). strrep substitui ocorrências
//     que se sobrepõem, como o MATLAB ('222' com '22' → '*' dá '**'); padrão vazio devolve o texto.
// 10. upper/lower aceitam não texto e o devolvem igual; strtrim exige texto e remove também \0.
// 11. str2double: texto → double (NaN se inválido; não texto também dá NaN, como o MATLAB). Aceita sinal, expoente
//     (e/E/d/D), vírgula como separador de milhar ('1,200') e Inf/Infinity/NaN em qualquer caixa. O resultado é
//     SEMPRE real (requisito 2: o tipo não pode depender do texto). DECISÃO PARA O AUTOR: texto que é um número
//     complexo válido ('1+2i', '3i', 'i', com i ou j) dá erro `badArgument` (requisito 6: nada de NaN nem de mudança
//     de tipo escondida), com a sugestão de converter as partes e usar complex(a, b). Divergência do MATLAB, que devolve
//     complexo para esse texto. A alternativa descartada, "sempre complexo", faria str2double('3.5') ser complexo
//     (contra o requisito 3). Texto que não é número (inclusive vazio) continua dando NaN, como o MATLAB, e não texto
//     também; essa é a convenção documentada da função (o NaN indica falha de leitura, não é resultado de cálculo).
// 12. retKind 'char' é usado nas funções que devolvem texto (o registro não o valida).

import { fail } from './errors.js';
import { writeOutput, emitWarning } from './io.js';
import { classOf, isMatrix, toRealScalar, truthy, empty, makeMatrix } from './value.js';
import { isCell } from './cell-core.js';
import { entry, numeric, bad } from './fnlib.js';

// ---- formatação (núcleo de sprintf) --------------------------------------------------------------

const ESC = { n: '\n', t: '\t', '\\': '\\', a: '\x07', b: '\b', f: '\f', r: '\r', v: '\v', '"': '"', "'": "'" };

function parseFormat(fmt) {
  const tokens = [];
  let lit = '';
  const flush = () => { if (lit) { tokens.push({ lit }); lit = ''; } };
  const n = fmt.length;
  let i = 0;
  while (i < n) {
    const c = fmt[i];
    if (c === '\\' && i + 1 < n) {
      const d = fmt[i + 1];
      if (d in ESC) { lit += ESC[d]; i += 2; continue; }
      let m = /^[0-7]{1,3}/.exec(fmt.slice(i + 1));
      if (m) { lit += String.fromCharCode(parseInt(m[0], 8)); i += 1 + m[0].length; continue; }
      m = /^x[0-9a-fA-F]{1,2}/.exec(fmt.slice(i + 1));
      if (m) { lit += String.fromCharCode(parseInt(m[0].slice(1), 16)); i += 1 + m[0].length; continue; }
      lit += c; i++; continue;
    }
    if (c !== '%') { lit += c; i++; continue; }
    if (fmt[i + 1] === '%') { lit += '%'; i += 2; continue; }
    const m = /^%([-+ 0#]*)(\*|\d+)?(?:\.(\*|\d*))?[lh]*([diuxXofFeEgGcs])/.exec(fmt.slice(i));
    if (!m) { lit += c; i++; continue; }
    flush();
    const fl = m[1];
    tokens.push({
      spec: true,
      minus: fl.includes('-'), plus: fl.includes('+'), space: fl.includes(' '), zero: fl.includes('0'), alt: fl.includes('#'),
      width: m[2] === undefined ? undefined : m[2] === '*' ? '*' : Number(m[2]),
      prec: m[3] === undefined ? undefined : m[3] === '*' ? '*' : m[3] === '' ? 0 : Number(m[3]),
      conv: m[4],
    });
    i += m[0].length;
  }
  flush();
  return tokens;
}

function flatten(args, fname) {
  const items = [];
  for (const a of args) {
    const c = classOf(a);
    if (c === 'char') { if (a.length) items.push(a); continue; }
    if (c !== 'double' && c !== 'logical') fail('typeError', { op: fname, type: 'este valor' });
    if (typeof a === 'number') items.push(a);
    else if (typeof a === 'boolean') items.push(a ? 1 : 0);
    else if (isMatrix(a)) for (let k = 0; k < a.re.length; k++) items.push(a.re[k]);
  }
  return items;
}

const clampDigits = (p) => Math.min(Math.max(p, 0), 100);

function fixedStr(abs, dec) {
  dec = clampDigits(dec);
  if (abs >= 1e21) return BigInt(abs).toString() + (dec > 0 ? `.${'0'.repeat(dec)}` : '');
  return abs.toFixed(dec);
}

function expStr(abs, dec) {
  const s = abs.toExponential(clampDigits(dec));
  return s.replace(/e([+-])(\d)$/, 'e$10$2');
}

/** Partes {sign, prefix, body} de um número finito. conv minúsculo (d, u, x, o, f, e, g). */
function numParts(conv, x, o) {
  const abs = Math.abs(x);
  let sign = x < 0 ? '-' : (o.plus ? '+' : (o.space ? ' ' : ''));
  if (Object.is(x, -0) && 'feg'.includes(conv)) sign = '-';
  let prefix = '';
  let body;
  if ('diuxo'.includes(conv)) {
    const radix = conv === 'x' ? 16 : conv === 'o' ? 8 : 10;
    body = BigInt(abs).toString(radix);
    if (o.prec !== undefined) {
      if (o.prec === 0 && abs === 0) body = '';
      body = body.padStart(o.prec, '0');
    }
    if (o.alt && abs !== 0) { if (conv === 'x') prefix = '0x'; else if (conv === 'o' && body[0] !== '0') body = `0${body}`; }
  } else if (conv === 'f') {
    const p = o.prec === undefined ? 6 : o.prec;
    body = fixedStr(abs, p);
    if (o.alt && p === 0) body += '.';
  } else if (conv === 'e') {
    const p = o.prec === undefined ? 6 : o.prec;
    body = expStr(abs, p);
    if (o.alt && p === 0) body = body.replace('e', '.e');
  } else { // g
    let P = o.prec === undefined ? 6 : o.prec === 0 ? 1 : o.prec;
    P = Math.min(P, 100);
    const X = abs === 0 ? 0 : Number(expStr(abs, P - 1).split('e')[1]);
    const strip = (s) => (o.alt || !s.includes('.') ? s : s.replace(/\.?0+$/, ''));
    if (X < -4 || X >= P) {
      const [m, e] = expStr(abs, P - 1).split('e');
      body = `${strip(m)}e${e}`;
    } else body = strip(fixedStr(abs, P - 1 - X));
  }
  return { sign, prefix, body };
}

function compose(parts, o, zeroOk) {
  const len = parts.sign.length + parts.prefix.length + parts.body.length;
  const w = o.width || 0;
  if (w <= len) return parts.sign + parts.prefix + parts.body;
  if (o.minus) return parts.sign + parts.prefix + parts.body + ' '.repeat(w - len);
  if (o.zero && zeroOk) return parts.sign + parts.prefix + '0'.repeat(w - len) + parts.body;
  return ' '.repeat(w - len) + parts.sign + parts.prefix + parts.body;
}

const nonFinite = (x) => (Number.isNaN(x) ? 'NaN' : x > 0 ? 'Inf' : '-Inf');

/** Formata um número com a conversão numérica `conv` (d i u x X o f F e E g G). */
function formatNumber(conv, x, o) {
  const upper = conv === 'X' || conv === 'E' || conv === 'G' || conv === 'F';
  const lc = conv.toLowerCase();
  if (!Number.isFinite(x)) {
    let s = nonFinite(x);
    if (o.plus && x > 0) s = `+${s}`; else if (o.space && x > 0) s = ` ${s}`;
    return compose({ sign: '', prefix: '', body: s }, o, false);
  }
  let c = lc === 'i' ? 'd' : lc;
  if ('duxo'.includes(c) && x !== Math.trunc(x)) c = 'e';
  const parts = numParts(c, x, o);
  if (upper) { parts.body = parts.body.toUpperCase(); parts.prefix = parts.prefix.toUpperCase(); }
  return compose(parts, o, !('duxo'.includes(c) && o.prec !== undefined));
}

/** Texto de um número em %g com `p` dígitos significativos, sem largura (usado por num2str/mat2str). */
function fmtG(x, p) {
  if (!Number.isFinite(x)) return nonFinite(x);
  const q = numParts('g', x, { prec: p });
  return q.sign + q.body;
}

function fmtD(x) {
  if (!Number.isFinite(x)) return nonFinite(x);
  const q = numParts('d', x, {});
  return q.sign + q.body;
}

const validChar = (x) => Number.isInteger(x) && x >= 0 && x <= 0x10FFFF;

function padText(s, o) {
  const w = o.width || 0;
  if (s.length >= w) return s;
  return o.minus ? s + ' '.repeat(w - s.length) : ' '.repeat(w - s.length) + s;
}

/**
 * sprintf: `fmt` é um texto, `args` os valores do runtime (texto, números, lógicos, matrizes).
 * Devolve o texto formatado ('' quando vazio). Ver o comentário inicial para as regras.
 */
/** Limite de largura e de precisão de um campo de formato (e da precisão de num2str). */
const MAX_FIELD = 10000;

export function sprintfCore(fmt, args, fname = 'sprintf') {
  const tokens = parseFormat(fmt);
  const items = flatten(args, fname);
  let out = '';
  if (items.length === 0) {
    for (const t of tokens) if (!t.spec) out += t.lit;
    return out;
  }
  let pos = 0;
  let off = 0;
  const done = () => pos >= items.length;
  const advance = () => { pos++; off = 0; };
  const takeNum = () => {
    const it = items[pos];
    if (typeof it === 'string') {
      const code = it.charCodeAt(off);
      if (++off >= it.length) advance();
      return code;
    }
    advance();
    return it;
  };
  const takeChar = () => {
    const it = items[pos];
    if (typeof it === 'string') {
      const ch = it[off];
      if (++off >= it.length) advance();
      return ch;
    }
    advance();
    return it;
  };
  const takeStr = () => {
    const it = items[pos];
    if (typeof it === 'string') { const s = it.slice(off); advance(); return s; }
    advance();
    return it;
  };
  const textOrNumber = (v, o) => {
    if (typeof v === 'string') return padText(o.prec !== undefined ? v.slice(0, o.prec) : v, o);
    if (validChar(v)) return padText(String.fromCodePoint(v), o);
    return formatNumber(Number.isFinite(v) ? 'e' : 'f', v, o);
  };
  let consumed;
  do {
    consumed = false;
    for (const t of tokens) {
      if (!t.spec) { out += t.lit; continue; }
      const o = { minus: t.minus, plus: t.plus, space: t.space, zero: t.zero, alt: t.alt, width: t.width, prec: t.prec };
      if (o.width === '*') {
        if (done()) return out;
        const w = Math.trunc(takeNum());
        if (w < 0) { o.minus = true; o.width = -w; } else o.width = w;
      }
      if (o.prec === '*') {
        if (done()) return out;
        const p = Math.trunc(takeNum());
        o.prec = p < 0 ? undefined : p;
      }
      // Largura/precisão absurdas gerariam texto gigante (página congelada ou RangeError do JS).
      if ((typeof o.width === 'number' && o.width > MAX_FIELD) || (typeof o.prec === 'number' && o.prec > MAX_FIELD)) {
        return bad(fname, `largura e precisão de campo devem ser no máximo ${MAX_FIELD}.`);
      }
      if (done()) return out;
      consumed = true;
      if (t.conv === 's') out += textOrNumber(takeStr(), o);
      else if (t.conv === 'c') out += textOrNumber(takeChar(), { ...o, prec: undefined });
      else out += formatNumber(t.conv, takeNum(), o);
    }
  } while (!done() && consumed);
  return out;
}

// ---- sprintf / fprintf ---------------------------------------------------------------------------

const utf8Length = (s) => new TextEncoder().encode(s).length;

function sprintfFn(args) {
  if (typeof args[0] !== 'string') return bad('sprintf', 'o formato deve ser texto.');
  return [sprintfCore(args[0], args.slice(1), 'sprintf')];
}

function fprintfFn(args) {
  let fmtIdx = 0;
  if (typeof args[0] !== 'string') {
    if (args.length < 2) return bad('fprintf', 'forneça um formato de texto, p.ex. fprintf("%d\\n", x).');
    const fid = toRealScalar(args[0], 'fid');
    if (fid !== 1 && fid !== 2) return bad('fprintf', 'não há arquivos no navegador; use fid 1 (saída) ou 2 (erro), ou omita o fid.');
    fmtIdx = 1;
  }
  if (typeof args[fmtIdx] !== 'string') return bad('fprintf', 'o formato deve ser texto.');
  const s = sprintfCore(args[fmtIdx], args.slice(fmtIdx + 1), 'fprintf');
  if (s) writeOutput(s);
  return [utf8Length(s)];
}

// ---- error / warning / assert --------------------------------------------------------------------

const ID_RE = /^[^\s:]+(?::[^\s:]+)+$/;

/** Interpreta (msg), (fmt, args...), (id, fmt, args...) → {identifier, message}. `args` não vazio. */
function buildMessage(args, fname) {
  let id = '';
  let rest = args;
  if (args.length >= 2 && typeof args[0] === 'string' && ID_RE.test(args[0]) && typeof args[1] === 'string') {
    id = args[0];
    rest = args.slice(1);
  }
  if (typeof rest[0] !== 'string') return bad(fname, 'a mensagem deve ser texto.');
  const message = args.length === 1 ? rest[0] : sprintfCore(rest[0], rest.slice(1), fname);
  return { identifier: id, message };
}

function errorFn(args) {
  const { identifier, message } = buildMessage(args, 'error');
  if (message === '') return [empty()];
  return fail('userError', { identifier, message });
}

const warnState = { all: false, ids: new Set() };
export function resetWarningState() { warnState.all = false; warnState.ids.clear(); }

function warningFn(args) {
  const first = args[0];
  if (args.length <= 2 && (first === 'on' || first === 'off' || first === 'query' || first === 'error')) {
    if (first === 'on' || first === 'off') {
      const target = args.length === 2 ? args[1] : 'all';
      if (typeof target !== 'string') return bad('warning', 'o identificador deve ser texto.');
      if (target === 'all') {
        warnState.ids.clear();
        warnState.all = first === 'off';
      } else if (first === 'off') warnState.ids.add(target);
      else warnState.ids.delete(target);
    }
    return [empty()];
  }
  const { identifier, message } = buildMessage(args, 'warning');
  if (message === '') return [empty()];
  if (warnState.all || (identifier && warnState.ids.has(identifier))) return [empty()];
  emitWarning(message, identifier);
  return [empty()];
}

function assertFn(args) {
  if (args.length > 1 && typeof args[1] !== 'string') {
    return bad('assert', 'a forma assert(observado, esperado) não é suportada; use assert(cond, mensagem).');
  }
  if (truthy(args[0])) return [empty()];
  if (args.length === 1) return fail('userError', { identifier: '', message: 'Asserção falhou.' });
  const { identifier, message } = buildMessage(args.slice(1), 'assert');
  return fail('userError', { identifier, message: message === '' ? 'Asserção falhou.' : message });
}

// ---- num2str / mat2str ---------------------------------------------------------------------------

const isIntVal = (x) => x === Math.trunc(x); // Inf passa, NaN não (como all(x == fix(x)) do MATLAB)

function precisionFor(maxAbs) {
  let nd = Math.floor(Math.log10(maxAbs));
  if (!Number.isFinite(nd)) nd = 0;
  return Math.min(Math.max(nd + 5, 5), 16);
}

function num2str(args) {
  const x = args[0];
  if (typeof x === 'string') return [x];
  const M = numeric(x, 'num2str');
  const n = M.rows * M.cols;
  if (n === 0) return [''];
  if (M.rows > 1) fail('charRows');
  const second = args[1];
  if (typeof second === 'string') {
    if (M.im) return bad('num2str', 'o formato não é aceito com valores complexos.');
    return [sprintfCore(second, [x], 'num2str').trim()];
  }
  let prec = null;
  if (args.length > 1) {
    prec = toRealScalar(second, 'precisão');
    if (!Number.isInteger(prec) || prec < 0 || prec > MAX_FIELD) return bad('num2str', `a precisão deve ser um inteiro entre 0 e ${MAX_FIELD}.`);
  }
  if (M.im) {
    if (n > 1) return bad('num2str', 'vetores complexos não são suportados; converta partes real e imaginária separadamente.');
    const a = M.re[0];
    const b = M.im[0];
    let f;
    if (prec !== null) f = (v) => fmtG(v, prec);
    else if (isIntVal(a) && isIntVal(b)) f = fmtD;
    else {
      const fin = [Math.abs(a), Math.abs(b)].filter(Number.isFinite);
      const p = precisionFor(fin.length ? Math.max(...fin) : 0);
      f = (v) => fmtG(v, p);
    }
    const neg = b < 0 || Object.is(b, -0);
    return [`${f(a)}${neg ? '-' : '+'}${f(Math.abs(b))}i`];
  }
  const re = M.re;
  if (n === 1) {
    const v = re[0];
    if (prec !== null) return [fmtG(v, prec)];
    if (isIntVal(v)) return [fmtD(v)];
    if (!Number.isFinite(v)) return [nonFinite(v)];
    return [fmtG(v, precisionFor(Math.abs(v)))];
  }
  let anyNeg = 0;
  let allInt = true;
  let maxAbs = -Infinity;
  let anyInf = false;
  for (let k = 0; k < n; k++) {
    const v = re[k];
    if (v < 0) anyNeg = 1;
    if (!isIntVal(v)) allInt = false;
    if (v === Infinity || v === -Infinity) anyInf = true;
    else if (Math.abs(v) > maxAbs) maxAbs = Math.abs(v);
  }
  let width;
  let cell;
  if (prec === null && allInt) {
    let digits = Number.isFinite(maxAbs) && maxAbs > 0 ? Math.floor(Math.log10(maxAbs)) + 1 : 1;
    if (anyInf) digits = Math.max(digits, 3);
    width = digits + anyNeg + 2;
    cell = fmtD;
  } else {
    const p = prec !== null ? prec : precisionFor(Number.isFinite(maxAbs) ? maxAbs : 0);
    width = p + 7 + anyNeg;
    cell = (v) => fmtG(v, p);
  }
  let s = '';
  for (let k = 0; k < n; k++) s += cell(re[k]).padStart(width);
  return [s.replace(/^ +/, '')];
}

function mat2str(args) {
  const x = args[0];
  let nr = 15;
  let ni = 15;
  if (args.length > 1) {
    const P = numeric(args[1], 'mat2str');
    const ok = (v) => Number.isInteger(v) && v >= 0;
    if (P.im || !(P.re.length === 1 || P.re.length === 2) || !P.re.every(ok)) return bad('mat2str', 'a precisão deve ser um inteiro não negativo ou [n_real n_imag].');
    nr = P.re[0];
    ni = P.re.length === 2 ? P.re[1] : P.re[0];
  }
  if (typeof x === 'string') return [`"${x.replace(/"/g, '""')}"`];
  const M = numeric(x, 'mat2str');
  const { rows, cols } = M;
  if (rows * cols === 0) return [`${M.logical ? 'false' : 'zeros'}(${rows},${cols})`];
  const el = (k) => {
    if (M.logical) return M.re[k] !== 0 ? 'true' : 'false';
    if (!M.im) return fmtG(M.re[k], nr);
    const b = M.im[k];
    return `${fmtG(M.re[k], nr)}${b < 0 || Object.is(b, -0) ? '-' : '+'}${fmtG(Math.abs(b), ni)}i`;
  };
  if (rows === 1 && cols === 1) return [el(0)];
  const rs = [];
  for (let i = 0; i < rows; i++) {
    const r = [];
    for (let j = 0; j < cols; j++) r.push(el(j * rows + i));
    rs.push(r.join(' '));
  }
  return [`[${rs.join(';')}]`];
}

// ---- comparação e manipulação de texto -----------------------------------------------------------

const mapChars = (s, f) => { let o = ''; for (const ch of s) { const r = f(ch); o += r.length === ch.length ? r : ch; } return o; };
const lowerStr = (s) => mapChars(s, (c) => c.toLowerCase());
const upperStr = (s) => mapChars(s, (c) => c.toUpperCase());

/**
 * strcmp e afins com células (docs/SCRIPT-RUNTIME.md, "Células"): texto com célula compara cada posição; duas células, posição a
 * posição (mesmo tamanho); o resultado é lógico na forma da célula. Uma posição que não é texto dá falso.
 */
function cellCompare(a, b, same) {
  const ca = isCell(a), cb = isCell(b);
  if (ca && cb && (a.rows !== b.rows || a.cols !== b.cols) && a.items.length !== 1 && b.items.length !== 1) fail('dimMismatch', { op: 'strcmp', r1: a.rows, c1: a.cols, r2: b.rows, c2: b.cols });
  const shape = ca && (!cb || a.items.length !== 1) ? a : b;
  const at = (v, k) => (isCell(v) ? v.items[v.items.length === 1 ? 0 : k] : v);
  const out = Float64Array.from(shape.items, (_, k) => {
    const x = at(a, k), y = at(b, k);
    return typeof x === 'string' && typeof y === 'string' && same(x, y) ? 1 : 0;
  });
  return makeMatrix(shape.rows, shape.cols, out, null, true);
}
const cmpFn = (ci) => (args) => {
  const [a, b] = args;
  const same = (x, y) => (ci ? lowerStr(x) === lowerStr(y) : x === y);
  if (isCell(a) || isCell(b)) return [cellCompare(a, b, same)];
  if (typeof a !== 'string' || typeof b !== 'string') return [false];
  return [same(a, b)];
};

const ncmpFn = (ci, fname) => (args) => {
  const [a, b] = args;
  const n = toRealScalar(args[2], 'n');
  if (!Number.isInteger(n) || n < 1) return bad(fname, 'n deve ser um inteiro positivo.');
  if (isCell(a) || isCell(b)) return [cellCompare(a, b, (x, y) => x.length >= n && y.length >= n && (ci ? lowerStr(x.slice(0, n)) === lowerStr(y.slice(0, n)) : x.slice(0, n) === y.slice(0, n)))];
  if (typeof a !== 'string' || typeof b !== 'string' || a.length < n || b.length < n) return [false];
  const x = a.slice(0, n);
  const y = b.slice(0, n);
  return [ci ? lowerStr(x) === lowerStr(y) : x === y];
};

const TRAIL_WS = /[ \t\n\v\f\r]+$/;

function strcat(args) {
  let out = '';
  for (const a of args) {
    if (typeof a !== 'string') return bad('strcat', 'os argumentos devem ser texto.');
    out += a.replace(TRAIL_WS, '');
  }
  return [out];
}

function strtrim(args) {
  if (typeof args[0] !== 'string') return bad('strtrim', 'o argumento deve ser texto.');
  return [args[0].replace(/^[\s\0]+|[\s\0]+$/g, '')];
}

function strrep(args) {
  const [s, p, r] = args;
  if (typeof s !== 'string' || typeof p !== 'string' || typeof r !== 'string') return bad('strrep', 'os três argumentos devem ser texto.');
  if (p === '' || s === '') return [s];
  let out = '';
  let covered = 0;
  for (let i = 0; i < s.length; i++) {
    if (s.startsWith(p, i)) { out += r; covered = Math.max(covered, i + p.length); } else if (i >= covered) out += s[i];
  }
  return [out];
}

const INT_PART = '(?:\\d{1,3}(?:,\\d{3})+|\\d+)';
const UNS = `(?:(?:${INT_PART}(?:\\.\\d*)?|\\.\\d+)(?:[eEdD][+-]?\\d+)?|inf(?:inity)?|nan)`;
const RE_REAL = new RegExp(`^([+-]?)(${UNS})$`, 'i');
const RE_IMAG = new RegExp(`^([+-]?)(${UNS})?\\s*[ij]$`, 'i');
const RE_FULL = new RegExp(`^([+-]?)(${UNS})\\s*([+-])\\s*(${UNS})?\\s*[ij]$`, 'i');

function parseUns(sign, t) {
  const l = t.toLowerCase();
  let v;
  if (l.startsWith('inf')) v = Infinity;
  else if (l === 'nan') v = NaN;
  else v = Number(l.replace(/,/g, '').replace('d', 'e'));
  return sign === '-' ? -v : v;
}

function str2doubleOne(s) {
  const t = s.replace(/^[\s\0]+|[\s\0]+$/g, '');
  if (t === '') return NaN;
  let m = RE_REAL.exec(t);
  if (m) return parseUns(m[1], m[2]);
  if (RE_IMAG.test(t) || RE_FULL.test(t)) {
    return bad('str2double', `o texto '${t.length > 40 ? `${t.slice(0, 40)}...` : t}' é um número complexo, mas str2double devolve sempre real (o tipo do resultado não pode depender do texto). Converta a parte real e a imaginária em separado e use complex(a, b).`);
  }
  return NaN;
}

const str2double = (args) => [typeof args[0] === 'string' ? str2doubleOne(args[0]) : NaN];

// ---- entradas ------------------------------------------------------------------------------------

const text = { onComplex: 'real', retKind: 'char' };

export const ENTRIES = [
  entry({
    name: 'sprintf', fn: sprintfFn, maxIn: Infinity, ...text,
    doc: 'Formata dados em texto: sprintf(fmt, A, ...). Aceita %d %i %u %f %e %g %x %o %c %s %%, flags, largura e precisão; o formato é reciclado sobre todos os elementos.',
    example: "sprintf('%5.2f V\\n', [3.3 5])",
  }),
  entry({
    name: 'fprintf', fn: fprintfFn, maxIn: Infinity, onComplex: 'real', retKind: 'double', pure: false,
    doc: 'Escreve texto formatado na saída: fprintf(fmt, ...) ou fprintf(1, fmt, ...). Devolve o número de bytes escritos.',
    example: "fprintf('R = %g ohm\\n', 4.7e3)",
  }),
  entry({
    name: 'num2str', fn: num2str, maxIn: 2, ...text,
    doc: 'Converte número em texto: num2str(x), num2str(x, precisão) ou num2str(x, formato). Texto volta igual; vetores linha usam o espaçamento do MATLAB.',
    example: 'num2str(pi)',
  }),
  entry({
    name: 'mat2str', fn: mat2str, maxIn: 2, ...text,
    doc: 'Texto que reproduz a matriz em sintaxe MATLAB: mat2str(A) ou mat2str(A, n) com n dígitos (padrão 15).',
    example: 'mat2str([1 2; 3 4.5])',
  }),
  entry({
    name: 'strcmp', fn: cmpFn(false), minIn: 2, maxIn: 2, onComplex: 'real', retKind: 'logical',
    doc: 'Verdadeiro se os dois argumentos são texto com o mesmo conteúdo (diferencia maiúsculas). Não texto dá falso.',
    example: "strcmp('abc', 'abc')",
  }),
  entry({
    name: 'strcmpi', fn: cmpFn(true), minIn: 2, maxIn: 2, onComplex: 'real', retKind: 'logical',
    doc: 'Como strcmp, mas ignora maiúsculas e minúsculas.', example: "strcmpi('ABC', 'abc')",
  }),
  entry({
    name: 'strncmp', fn: ncmpFn(false, 'strncmp'), minIn: 3, maxIn: 3, onComplex: 'real', retKind: 'logical',
    doc: 'Compara os n primeiros caracteres de dois textos; falso se algum tem menos de n caracteres.', example: "strncmp('abcd', 'abxx', 2)",
  }),
  entry({
    name: 'strncmpi', fn: ncmpFn(true, 'strncmpi'), minIn: 3, maxIn: 3, onComplex: 'real', retKind: 'logical',
    doc: 'Como strncmp, mas ignora maiúsculas e minúsculas.', example: "strncmpi('ABcd', 'abXX', 2)",
  }),
  entry({
    name: 'strcat', fn: strcat, maxIn: Infinity, ...text,
    doc: 'Concatena textos, removendo o espaço em branco final de cada argumento.', example: "strcat('V', 'out', '_1')",
  }),
  entry({
    name: 'upper', fn: (a) => [typeof a[0] === 'string' ? upperStr(a[0]) : a[0]], onComplex: 'sameAsInput', retKind: 'sameAsInput',
    doc: 'Converte texto para maiúsculas; valores que não são texto voltam inalterados.', example: "upper('rc')",
  }),
  entry({
    name: 'lower', fn: (a) => [typeof a[0] === 'string' ? lowerStr(a[0]) : a[0]], onComplex: 'sameAsInput', retKind: 'sameAsInput',
    doc: 'Converte texto para minúsculas; valores que não são texto voltam inalterados.', example: "lower('RLC')",
  }),
  entry({
    name: 'strtrim', fn: strtrim, ...text,
    doc: 'Remove espaços em branco (e nulos) do início e do fim de um texto.', example: "strtrim('  ola  ')",
  }),
  entry({
    name: 'strrep', fn: strrep, minIn: 3, maxIn: 3, ...text,
    doc: 'Substitui as ocorrências de um trecho por outro: strrep(texto, antigo, novo).', example: "strrep('a-b-c', '-', '+')",
  }),
  entry({
    name: 'str2double', fn: str2double, retClass: 'alwaysReal', onComplex: 'n/a', retKind: 'double',
    doc: 'Converte texto em número real; NaN se o texto não for um número válido. Aceita Inf, NaN e notação científica; texto complexo como 3+4i dá erro (use complex).',
    example: "str2double('2.5e3')",
  }),
  entry({
    name: 'error', fn: errorFn, maxIn: Infinity, onComplex: 'n/a', pure: false,
    doc: 'Interrompe o script com uma mensagem: error(msg), error(fmt, args...) ou error(id, fmt, args...) com id no formato pacote:id.',
    example: "error('Meu:erro', 'valor invalido: %d', 3)",
  }),
  entry({
    name: 'warning', fn: warningFn, maxIn: Infinity, onComplex: 'n/a', pure: false,
    doc: "Emite um aviso sem interromper: warning(msg), warning(fmt, args...) ou warning(id, fmt, args...). warning('off', id) silencia um aviso.",
    example: "warning('Ganho alto: %g', 120)",
  }),
  entry({
    name: 'assert', fn: assertFn, maxIn: Infinity, onComplex: 'n/a', pure: false,
    doc: 'Lança erro se a condição não for verdadeira: assert(cond), assert(cond, msg) ou assert(cond, fmt, args...).',
    example: "assert(x > 0, 'x deve ser positivo')",
  }),
];
