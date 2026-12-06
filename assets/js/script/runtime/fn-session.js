// Function Registry do Script Studio: funções de sessão (disp, print, clc, clear, format, who, exist, class, π).
// Módulo ESM puro. Formato das entradas e utilitários em fnlib.js; ver o comentário inicial de registry.js.
//
// As funções que mexem no ambiente usam os ganchos da sessão instalados com setSession (io.js):
//   { format(), setFormat(f), lang(), clc(), clearVars(nomesOuNull), variableNames() }
// e escrevem no console com writeOutput. Sem sessão instalada dão `noEnvironment`; `class` e `π` são puras.
// disp/print/clc/clear/format/who têm maxOut 0 (devolvem []); o executor trata a chamada como instrução
// e usar o valor (x = disp(1)) é erro `noOutput` (decidido pelo executor).
//
// Regra de `disp`/`print` com vários argumentos (extensão em relação ao MATLAB, onde `disp` aceita um só
// argumento e `print` exporta figuras):
//   - cada argumento é formatado como em `disp` (formatDisp, com o formato e o idioma da sessão), sem aspas nos textos;
//   - escalares, textos, vazios que não são 0×0 e valores sys/função são "em linha": ficam na mesma linha,
//     separados por UM espaço;
//   - matrizes (mais de um elemento) começam sempre numa linha nova e ocupam suas linhas; o que vem depois
//     delas começa outra linha nova;
//   - argumento que formata como texto vazio ([] ou '') é ignorado (sem espaço extra);
//   - termina sempre com '\n': print("a", 5, "b") escreve "a 5 b\n"; print("M:", [1 2]) escreve "M:\n     1     2\n".
//
// Divergências deliberadas:
//  1. `format` aceita short, long, shortEng e longEng (sem diferenciar maiúsculas); `format()` volta ao short;
//     'compact' e 'loose' são aceitos e ignorados (a saída é sempre compacta); 'longG', 'rat' etc. dão `badFormat`.
//  2. `clear()`/`clear("all")` apagam tudo; `clear("x","y")` só as nomeadas (sem curingas); `clear` não aceita opções.
//  3. `who` escreve a lista ordenada de nomes (título + nomes separados por 2 espaços); o MATLAB usa colunas.
//  4. `class` devolve 'double', 'logical', 'char', 'function_handle' ou o tipo do sistema ('tf', 'zpk', 'ss').
//  5. `exist(nome, 'var')` devolve 1 se há variável com esse nome no workspace (inclusive as não exibidas, criadas com `;`)
//     e 0 se não há. Só a forma de duas entradas com 'var' é aceita (o MATLAB também consulta arquivos, funções e pastas).
//  6. `π` é a constante pi (mesma regra: π(m,n) dá matriz); o parser proíbe atribuir a ela.

import { fail } from './errors.js';
import { isMatrix, classOf, makeMatrix, canon } from './value.js';
import { formatDisp, resolveLang } from './format.js';
import { getSession, writeOutput } from './io.js';
import { parseDims, entry } from './fnlib.js';

export const ENTRIES = [];
const add = (e) => ENTRIES.push(entry(e));

// ---- utilidades --------------------------------------------------------------------------------

function needSession(name) {
  const s = getSession();
  if (!s) fail('noEnvironment', { name });
  return s;
}

const fmtOpts = (s) => ({ format: s.format() || 'short', lang: s.lang() || 'pt-BR' });
const isBlock = (v) => isMatrix(v) && v.rows * v.cols > 1;

/** Texto de print/disp para vários argumentos (regra no cabeçalho). Termina com '\n'. */
export function printText(args, opts, decls) {
  let out = '';
  let line = '';
  for (let i = 0; i < args.length; i++) {
    const v = args[i];
    const d = decls && decls[i];
    const text = formatDisp(v, d && d.typeName === 'int' ? { ...opts, asInt: true } : opts);
    if (isBlock(v)) {
      if (line !== '') { out += `${line}\n`; line = ''; }
      out += `${text}\n`;
    } else if (text !== '') {
      line = line === '' ? text : `${line} ${text}`;
    }
  }
  if (line !== '') out += `${line}\n`;
  return out === '' ? '\n' : out;
}

function textArg(v, name, what) {
  if (typeof v !== 'string') return fail('badArgument', { name, detail: `${what} deve ser um texto.` });
  return v;
}

const WHO_TEXT = {
  'pt-BR': { title: 'Variáveis no workspace:', none: 'Nenhuma variável no workspace.' },
  en: { title: 'Variables in the workspace:', none: 'No variables in the workspace.' },
  es: { title: 'Variables en el espacio de trabajo:', none: 'No hay variables en el espacio de trabajo.' },
};

const FORMATS = { short: 'short', long: 'long', shorteng: 'shortEng', longeng: 'longEng' };

// ---- implementações ----------------------------------------------------------------------------

const show = (name) => (args, nargout, io, decls) => {
  const s = needSession(name);
  writeOutput(printText(args, fmtOpts(s), decls));
  return [];
};

function clearFn(args) {
  const s = needSession('clear');
  const names = args.map((a) => textArg(a, 'clear', 'cada nome'));
  const all = names.length === 0 || names.some((n) => n === 'all' || n === '-all' || n === '-a');
  s.clearVars(all ? null : names);
  return [];
}

function formatFn(args) {
  const s = needSession('format');
  const arg = args.length === 0 ? 'short' : textArg(args[0], 'format', 'o formato');
  const key = arg.toLowerCase();
  if (key === 'compact' || key === 'loose') return [];
  const f = FORMATS[key];
  if (!f) return fail('badFormat', { name: arg });
  s.setFormat(f);
  return [];
}

function whoFn() {
  const s = needSession('who');
  const T = WHO_TEXT[resolveLang(s.lang())];
  const names = Array.from(s.variableNames()).sort();
  writeOutput(names.length ? `${T.title}\n${names.join('  ')}\n` : `${T.none}\n`);
  return [];
}

function existFn(args) {
  const s = needSession('exist');
  const name = textArg(args[0], 'exist', 'o nome');
  const kind = textArg(args[1], 'exist', 'o tipo');
  if (kind !== 'var') return fail('badArgument', { name: 'exist', detail: "só exist(nome, 'var') é aceito." });
  return [Array.from(s.variableNames()).includes(name) ? 1 : 0];
}

function classFn(args) {
  const v = args[0];
  const c = classOf(v);
  if (c === 'function') return ['function_handle'];
  if (c === 'sys') return [v.kind];
  if (c === 'unknown') return ['unknown'];
  return [c];
}

// ---- tabela ------------------------------------------------------------------------------------

const noOut = { maxOut: 0, retKind: 'none', onComplex: 'n/a', pure: false };

add({
  name: 'disp', fn: show('disp'), minIn: 1, maxIn: Infinity, ...noOut,
  doc: 'Exibe valores no console sem o nome. Vários argumentos (extensão): escalares e textos na mesma linha separados por espaço; matrizes em linhas novas.',
  example: 'disp("x = ", 5)',
});
add({
  name: 'print', fn: show('print'), minIn: 1, maxIn: Infinity, ...noOut,
  doc: 'Como disp: print("Resultado:", a). Escalares na mesma linha, matrizes em linha nova. (No MATLAB e no Octave, print exporta figuras.)',
  example: 'print("Resultado:", 42)',
});
add({
  name: 'clc', fn: () => { needSession('clc').clc(); return []; }, minIn: 0, maxIn: 0, ...noOut,
  doc: 'Limpa o console.', example: 'clc()',
});
add({
  name: 'clear', fn: clearFn, minIn: 0, maxIn: Infinity, ...noOut,
  doc: 'Apaga variáveis do workspace: clear() apaga todas; clear("x", "y") só as nomeadas.', example: 'clear("x")',
});
add({
  name: 'format', fn: formatFn, minIn: 0, maxIn: 1, ...noOut,
  doc: 'Formato de exibição: format("short"), "long", "shortEng", "longEng"; format() volta ao short.', example: 'format("long")',
});
add({
  name: 'who', fn: whoFn, minIn: 0, maxIn: 0, ...noOut,
  doc: 'Lista os nomes das variáveis do workspace.', example: 'who()',
});
add({
  name: 'exist', fn: existFn, minIn: 2, maxIn: 2, onComplex: 'n/a', retKind: 'double', pure: false,
  doc: "Verifica se existe uma variável no workspace: exist('x', 'var') devolve 1 se existe e 0 se não (inclusive variáveis criadas com ;).", example: "exist('x', 'var')",
});
add({
  name: 'class', fn: classFn, minIn: 1, maxIn: 1, onComplex: 'real', retKind: 'char',
  doc: 'Classe do valor, como texto: "double", "logical", "char", "function_handle" ou "tf"/"zpk"/"ss".', example: 'class(3)',
});
add({
  name: 'π', minIn: 0, maxIn: Infinity, onComplex: 'error',
  fn: (args) => {
    const [r, c] = parseDims(args, 'π');
    const m = makeMatrix(r, c);
    m.re.fill(Math.PI);
    return [canon(m)];
  },
  doc: 'Constante π = 3,14159... (o mesmo que pi); π(m,n) dá uma matriz m×n de π. Não pode ser atribuída.', example: '2*π',
});
