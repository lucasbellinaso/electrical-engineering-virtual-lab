// Casos de referência do Octave para o runtime do EEVL Scripts (ver README.md nesta pasta).
// Cada caso: id (minúsculas, dígitos e hífen), setup opcional (instruções do Octave executadas antes),
// octave (expressão avaliada no Octave), run(rt) (mesmo
// cálculo com o runtime) e tol opcional (tolerância relativa; padrão 1e-12).
// Campos opcionais da fase 6 (funções P2):
//   tier: 'P2'  o caso ainda pode não ter referência em runtime.expected.json: o teste fica como `todo` até alguém rodar o
//               Octave (sem valores inventados). Casos sem `tier` (P1) sem referência continuam sendo falha.
//   tier: 'STAT' casos do pacote de estatística (ids `stat-*`, fn-stats.js e fn-special.js): mesma regra do 'P2' (sem referência o
//               teste fica `todo`, nada é inventado); ver README.md. Os que no Octave podem existir só no pacote statistics têm pkg.
//   pkg: [...]  pacotes do Octave Forge exigidos (`pkg load signal`, `pkg load control`); se o pacote não existe, o caso é
//               ignorado pelo gerador (com aviso) em vez de impedir as demais referências.
//   tier: 'IO'  leitura/escrita de arquivos delimitados (ids `io-*`): mesma regra do 'P2' (sem referência o teste fica `todo`).
// Depois de mudar este arquivo: node scripts/build-octave-refs.mjs

import { createFileSession } from '../../../assets/js/script/exec/files-session.js';

const M = (rt, rows, im) => rt.fromRows(rows, im);
// Valor função falso (como o do executor: recebe argumentos do runtime, devolve um valor do runtime).
const handle = (rt, f) => ({ type: 'function', name: 'f', text: '@f', callSync: (args) => [f(...args)] });
// Dados das referências de estatística: 5×3, colunas com valores distintos.
const STATA = (rt) => M(rt, [[3, 1, 4], [1, 5, 9], [2, 6, 5], [3, 5, 8], [9, 7, 9]]);
const G1 = (rt) => rt.callFunction('tf', [M(rt, [[1]]), M(rt, [[1, 2, 0]])])[0]; // 1/(s(s+2))

// Controle clássico do autor (L·C ≈ 5e-8 ao lado de 3e7): [Pm Wcp] de margin(Gc*GatrasoPWM*Gnom) com o polo |p1| = 4612.65604014
// escrito como literal para o setup do Octave e o run serem idênticos.
const badScaledMargin = (rt) => {
  const tfv = (n, d) => rt.callFunction('tf', [M(rt, [n]), M(rt, [d])])[0];
  const L = 1000e-6, C = 47e-6, p1 = 4612.65604014, w1 = 0.8 * p1;
  const Gc = rt.mtimes(rt.mtimes(rt.mtimes(5, tfv([1 / w1, 1], [1, 0])), tfv([1 / w1, 1], [0, 1])), tfv([1 / p1, 1], [1 / (5 * p1), 1]));
  const G = rt.mtimes(rt.mtimes(Gc, tfv([-1, 20000], [1, 20000])), tfv([300], [L * C, L / 5, 1]));
  const out = rt.callFunction('margin', [G], 4);
  return M(rt, [[out[1], out[3]]]);
};

// Arquivos em memória (leitura e escrita de dados delimitados, tier 'IO'): o script do Octave cria o arquivo temporário (fprintf ou
// os próprios csvwrite/dlmwrite), lê/relê e apaga; o runtime usa a mesma sessão de arquivos do condutor, só que em memória.
// `files`: arquivos entregues à execução; devolve fn(rt) e, se `out` for dado, o texto gravado nesse arquivo.
const withFiles = (rt, files, fn, out) => {
  const sess = createFileSession({ files, folder: 'pasta' });
  rt.setSession({ readTextFile: (n) => sess.readTextFile(n), writeTextFile: (n, t) => sess.writeTextFile(n, t) });
  try {
    const v = fn();
    return out ? sess.take()[out] : v;
  } finally { rt.setSession(null); }
};
// Setup do Octave: grava `text` (fprintf, em tempdir) em f__, executa `stmt` (que lê f__) e apaga o arquivo.
const octFile = (text, stmt) => `f__ = tempname(); fid__ = fopen(f__, 'w'); fprintf(fid__, '${text}'); fclose(fid__); ${stmt} delete(f__);`;
// Setup do Octave: executa `stmt` (que escreve em f__), relê o texto gravado em t__ e apaga o arquivo.
// O Octave no Windows grava em modo texto com CRLF; o EEVL Scripts grava LF. O \r é removido para comparar só o conteúdo.
const octWrite = (stmt) => `f__ = tempname(); ${stmt} t__ = strrep(fileread(f__), char(13), ''); delete(f__);`;

export const cases = [
  // ---- aritmética e broadcasting ----
  { id: 'plus-broadcast', octave: '[1 2; 3 4] + [10; 20]', run: (rt) => rt.plus(M(rt, [[1, 2], [3, 4]]), M(rt, [[10], [20]])) },
  { id: 'minus-row-col', octave: '[1 2 3] - [1; 2]', run: (rt) => rt.minus(M(rt, [[1, 2, 3]]), M(rt, [[1], [2]])) },
  { id: 'times-elementwise', octave: '[1.5 -2; 3 0.25] .* [2 4; -1 8]', run: (rt) => rt.times(M(rt, [[1.5, -2], [3, 0.25]]), M(rt, [[2, 4], [-1, 8]])) },
  { id: 'rdivide-zero', octave: '[1 -1 0] ./ 0', run: (rt) => rt.rdivide(M(rt, [[1, -1, 0]]), 0) },
  { id: 'ldivide', octave: '2 .\\ [4 6]', run: (rt) => rt.ldivide(2, M(rt, [[4, 6]])) },
  { id: 'power-int-negbase', octave: '(-2) .^ [3 2 -1]', run: (rt) => rt.power(-2, M(rt, [[3, 2, -1]])) },
  { id: 'power-fraction', octave: '[4 9 2] .^ 0.5', run: (rt) => rt.power(M(rt, [[4, 9, 2]]), 0.5) },
  { id: 'complexpower-cuberoot', octave: '(-8) ^ (1/3)', run: (rt) => rt.complexpower(-8, 1 / 3) },
  { id: 'complex-times', octave: '(1+2i) * (3-4i)', run: (rt) => rt.times(rt.complexScalar(1, 2), rt.complexScalar(3, -4)) },
  { id: 'complex-divide', octave: '(1+2i) / (3-4i)', run: (rt) => rt.rdivide(rt.complexScalar(1, 2), rt.complexScalar(3, -4)) },
  { id: 'complex-power-int', octave: '(1+1i) ^ 10', run: (rt) => rt.mpower(rt.complexScalar(1, 1), 10) },
  { id: 'complex-power-frac', octave: '(1+1i) ^ 0.3', run: (rt) => rt.power(rt.complexScalar(1, 1), 0.3) },
  { id: 'char-arith', octave: "'abc' + 1", run: (rt) => rt.plus('abc', 1) },
  { id: 'logical-arith', octave: 'true + true', run: (rt) => rt.plus(true, true) },
  { id: 'uminus-complex', octave: '-[1+2i 3]', run: (rt) => rt.uminus(M(rt, [[1, 3]], [[2, 0]])) },
  // ---- comparações e lógicas ----
  { id: 'compare-broadcast', octave: '[1 2 3] < [2; 3]', run: (rt) => rt.lt(M(rt, [[1, 2, 3]]), M(rt, [[2], [3]])) },
  { id: 'eq-complex', octave: '[1+1i 2] == [1+1i 2+1i]', run: (rt) => rt.eq(M(rt, [[1, 2]], [[1, 0]]), M(rt, [[1, 2]], [[1, 1]])) },
  // (1+5i) < 2 fica fora: o MATLAB compara só a parte real (verdadeiro), o Octave compara o módulo (falso).
  // O EEVL Scripts segue o MATLAB (ops.js); ver README.md.
  { id: 'and-or', octave: '[1 0 2] & [1 1 0] | [0 0 1]', run: (rt) => rt.or(rt.and(M(rt, [[1, 0, 2]]), M(rt, [[1, 1, 0]])), M(rt, [[0, 0, 1]])) },
  { id: 'not-matrix', octave: '~[0 3; -1 0]', run: (rt) => rt.not(M(rt, [[0, 3], [-1, 0]])) },
  // ---- transpostas e operações matriciais ----
  { id: 'ctranspose', octave: "[1+2i 3; 4 5-1i]'", run: (rt) => rt.ctranspose(M(rt, [[1, 3], [4, 5]], [[2, 0], [0, -1]])) },
  { id: 'transpose', octave: "[1+2i 3; 4 5-1i].'", run: (rt) => rt.transpose(M(rt, [[1, 3], [4, 5]], [[2, 0], [0, -1]])) },
  { id: 'mtimes', octave: '[1 2 3; 4 5 6] * [7; 8; 9]', run: (rt) => rt.mtimes(M(rt, [[1, 2, 3], [4, 5, 6]]), M(rt, [[7], [8], [9]])) },
  { id: 'mtimes-complex', octave: '[1 1i; 2 3] * [1-1i; 2i]', run: (rt) => rt.mtimes(M(rt, [[1, 0], [2, 3]], [[0, 1], [0, 0]]), M(rt, [[1], [0]], [[-1], [2]])) },
  { id: 'mldivide-square', octave: '[4 -2 1; -2 4 -2; 1 -2 4] \\ [11; -16; 17]', run: (rt) => rt.mldivide(M(rt, [[4, -2, 1], [-2, 4, -2], [1, -2, 4]]), M(rt, [[11], [-16], [17]])) },
  { id: 'mldivide-lstsq', octave: '[1 1; 1 2; 1 3; 1 4] \\ [6; 5; 7; 10]', run: (rt) => rt.mldivide(M(rt, [[1, 1], [1, 2], [1, 3], [1, 4]]), M(rt, [[6], [5], [7], [10]])) },
  { id: 'mldivide-complex', octave: '[2 1i; -1i 3] \\ [1; 1i]', run: (rt) => rt.mldivide(M(rt, [[2, 0], [0, 3]], [[0, 1], [-1, 0]]), M(rt, [[1], [0]], [[0], [1]])) },
  { id: 'mrdivide', octave: '[1 2] / [3 4; 5 6]', run: (rt) => rt.mrdivide(M(rt, [[1, 2]]), M(rt, [[3, 4], [5, 6]])) },
  { id: 'mpower-int', octave: '[1 1; 1 0] ^ 20', run: (rt) => rt.mpower(M(rt, [[1, 1], [1, 0]]), 20) },
  { id: 'mpower-neg', octave: '[2 1; 1 3] ^ -2', run: (rt) => rt.mpower(M(rt, [[2, 1], [1, 3]]), -2) },
  // ---- indexação, intervalos e concatenação ----
  { id: 'colon-float', octave: '0:0.1:1', run: (rt) => rt.colon(0, 0.1, 1) },
  { id: 'colon-third', octave: '0:1/3:1', run: (rt) => rt.colon(0, 1 / 3, 1) },
  { id: 'colon-negative', octave: '1:-0.25:-0.5', run: (rt) => rt.colon(1, -0.25, -0.5) },
  { id: 'colon-empty', octave: '5:1', run: (rt) => rt.colon(5, 1) },
  { id: 'colon-shifted', octave: '-1:0.2:1', run: (rt) => rt.colon(-1, 0.2, 1) },
  { id: 'subsref-block', octave: 'magic(4)(2:3, [1 4])', run: (rt) => rt.subsref(M(rt, [[16, 2, 3, 13], [5, 11, 10, 8], [9, 7, 6, 12], [4, 14, 15, 1]]), [rt.colon(2, 3), M(rt, [[1, 4]])]) },
  { id: 'subsref-colon', octave: 'magic(3)(:)', run: (rt) => rt.subsref(M(rt, [[8, 1, 6], [3, 5, 7], [4, 9, 2]]), [rt.COLON]) },
  { id: 'subsref-mask', octave: 'magic(3)(magic(3) > 4)', run: (rt) => { const A = M(rt, [[8, 1, 6], [3, 5, 7], [4, 9, 2]]); return rt.subsref(A, [rt.gt(A, 4)]); } },
  { id: 'subsref-row-colidx', octave: '(10:10:50)([1; 3])', run: (rt) => rt.subsref(rt.colon(10, 10, 50), [M(rt, [[1], [3]])]) },
  { id: 'subsref-end', octave: '(1:6)(end-1:end)', run: (rt) => { const v = rt.colon(1, 6); const e = rt.endValue(v, 1, 1); return rt.subsref(v, [rt.colon(e - 1, e)]); } },
  { id: 'subsasgn-grow', setup: 'x = []; x(2, 3) = 7;', octave: 'x', run: (rt) => rt.subsasgn(undefined, [2, 3], 7) },
  { id: 'subsasgn-grow-col', setup: 'y = zeros(3, 1); y(5) = 2;', octave: 'y', run: (rt) => rt.subsasgn(M(rt, [[0], [0], [0]]), [5], 2) },
  { id: 'subsasgn-complex', setup: 'a = [1 2 3]; a(2) = 1i;', octave: 'a', run: (rt) => rt.subsasgn(M(rt, [[1, 2, 3]]), [2], rt.complexScalar(0, 1)) },
  { id: 'subsasgn-row', setup: 'A = zeros(2, 3); A(2, :) = [4; 5; 6];', octave: 'A', run: (rt) => rt.subsasgn(M(rt, [[0, 0, 0], [0, 0, 0]]), [2, rt.COLON], M(rt, [[4], [5], [6]])) },
  { id: 'delete-col', setup: 'A = magic(3); A(:, 2) = [];', octave: 'A', run: (rt) => rt.subsasgn(M(rt, [[8, 1, 6], [3, 5, 7], [4, 9, 2]]), [rt.COLON, 2], rt.empty()) },
  { id: 'delete-vector', setup: 'v = 1:5; v([2 4]) = [];', octave: 'v', run: (rt) => rt.subsasgn(rt.colon(1, 5), [M(rt, [[2, 4]])], rt.empty()) },
  { id: 'char-index', setup: "s = 'tensao';", octave: 's([1 end])', run: (rt) => rt.subsref('tensao', [M(rt, [[1, 6]])]) },
  { id: 'concat-mixed', octave: '[[1 2; 3 4], [5; 6]; 7 8 9]', run: (rt) => rt.vertcat(rt.horzcat(M(rt, [[1, 2], [3, 4]]), M(rt, [[5], [6]])), rt.horzcat(7, 8, 9)) },
  { id: 'concat-char', octave: "['V = ' 65 66]", run: (rt) => rt.horzcat('V = ', 65, 66) },
  { id: 'concat-logical', octave: '[true false; false true]', run: (rt) => rt.vertcat(rt.horzcat(true, false), rt.horzcat(false, true)) },
  { id: 'concat-skip-empty', octave: '[[], 1, [], 2]', run: (rt) => rt.horzcat(rt.empty(), 1, rt.empty(), 2) },
  // ---- funções do registro ----
  { id: 'fn-zeros', octave: 'zeros(2, 3)', run: (rt) => rt.callFunction('zeros', [2, 3])[0] },
  { id: 'fn-eye', octave: 'eye(3)', run: (rt) => rt.callFunction('eye', [3])[0] },
  { id: 'fn-size', octave: 'size(ones(2, 5))', run: (rt) => rt.callFunction('size', [rt.callFunction('ones', [2, 5])[0]])[0] },
  { id: 'fn-linspace', octave: 'linspace(0, 1, 7)', run: (rt) => rt.callFunction('linspace', [0, 1, 7])[0] },
  { id: 'fn-repmat', octave: 'repmat([1 2; 3 4], 2, 3)', run: (rt) => rt.callFunction('repmat', [M(rt, [[1, 2], [3, 4]]), 2, 3])[0] },
  { id: 'fn-abs-complex', octave: 'abs([3+4i -2 1i])', run: (rt) => rt.callFunction('abs', [M(rt, [[3, -2, 0]], [[4, 0, 1]])])[0] },
  { id: 'fn-sqrt', octave: 'sqrt([0 2 1e-300 1e300])', run: (rt) => rt.callFunction('sqrt', [M(rt, [[0, 2, 1e-300, 1e300]])])[0] },
  { id: 'fn-sqrt-complex', octave: 'sqrt([-4+0i 3+4i -1i])', run: (rt) => rt.callFunction('sqrt', [M(rt, [[-4, 3, 0]], [[0, 4, -1]])])[0] },
  { id: 'fn-complexsqrt', octave: 'sqrt(complex([-4 4]))', run: (rt) => rt.callFunction('complexsqrt', [M(rt, [[-4, 4]])])[0] },
  { id: 'fn-complexlog', octave: 'log(complex(-1))', run: (rt) => rt.callFunction('complexlog', [-1])[0] },
  { id: 'fn-exp-complex', octave: 'exp([1i*pi 1+2i])', run: (rt) => rt.callFunction('exp', [M(rt, [[0, 1]], [[Math.PI, 2]])])[0] },
  { id: 'fn-log', octave: 'log([1 10 0.5 0])', run: (rt) => rt.callFunction('log', [M(rt, [[1, 10, 0.5, 0]])])[0] },
  { id: 'fn-sin-cos', octave: '[sin(1+1i) cos(2-3i)]', run: (rt) => rt.horzcat(rt.callFunction('sin', [rt.complexScalar(1, 1)])[0], rt.callFunction('cos', [rt.complexScalar(2, -3)])[0]) },
  { id: 'fn-angle', octave: 'angle([1i -1 1-1i])', run: (rt) => rt.callFunction('angle', [M(rt, [[0, -1, 1]], [[1, 0, -1]])])[0] },
  { id: 'fn-mod', octave: 'mod([5.5 -7 3 0.3], [-2 3 -3 0.1])', run: (rt) => rt.callFunction('mod', [M(rt, [[5.5, -7, 3, 0.3]]), M(rt, [[-2, 3, -3, 0.1]])])[0] },
  // idivide 'fix' (padrão do MATLAB): o Octave 10.2.0 arredonda -7/2 para -4 e -7/-2 para 4 (diverge de fix(-3.5) = -3 do
  // MATLAB); a referência é fix() sobre doubles, calculada pelo Octave, e não o idivide do Octave.
  { id: 'fn-idivide-fix-ref', tier: 'P2', octave: 'fix([7 -7 7 -7 8 -9 0] ./ [2 2 -2 -2 4 3 5])', run: (rt) => rt.callFunction('idivide', [M(rt, [[7, -7, 7, -7, 8, -9, 0]]), M(rt, [[2, 2, -2, -2, 4, 3, 5]]), 'fix'])[0] },
  { id: 'fn-idivide-floor', tier: 'P2', octave: "double(idivide(int32([7 -7 7 -7 8 -9 0]), int32([2 2 -2 -2 4 3 5]), 'floor'))", run: (rt) => rt.callFunction('idivide', [M(rt, [[7, -7, 7, -7, 8, -9, 0]]), M(rt, [[2, 2, -2, -2, 4, 3, 5]]), 'floor'])[0] },
  { id: 'fn-idivide-ceil', tier: 'P2', octave: "double(idivide(int32([7 -7 7 -7 8 -9 0]), int32([2 2 -2 -2 4 3 5]), 'ceil'))", run: (rt) => rt.callFunction('idivide', [M(rt, [[7, -7, 7, -7, 8, -9, 0]]), M(rt, [[2, 2, -2, -2, 4, 3, 5]]), 'ceil'])[0] },
  { id: 'fn-idivide-round', tier: 'P2', octave: "double(idivide(int32([7 -7 7 -7 8 -9 0]), int32([2 2 -2 -2 4 3 5]), 'round'))", run: (rt) => rt.callFunction('idivide', [M(rt, [[7, -7, 7, -7, 8, -9, 0]]), M(rt, [[2, 2, -2, -2, 4, 3, 5]]), 'round'])[0] },
  { id: 'fn-idivide-default-ref', tier: 'P2', octave: 'fix([7 -7 5] ./ 2)', run: (rt) => rt.callFunction('idivide', [M(rt, [[7, -7, 5]]), 2])[0] },
  { id: 'fn-round', octave: 'round([2.5 -2.5 0.49999999999999994 1.5])', run: (rt) => rt.callFunction('round', [M(rt, [[2.5, -2.5, 0.49999999999999994, 1.5]])])[0] },
  { id: 'fn-sum-cols', octave: 'sum([1 2 3; 4 5 6])', run: (rt) => rt.callFunction('sum', [M(rt, [[1, 2, 3], [4, 5, 6]])])[0] },
  { id: 'fn-sum-dim2', octave: 'sum([1 2 3; 4 5 6], 2)', run: (rt) => rt.callFunction('sum', [M(rt, [[1, 2, 3], [4, 5, 6]]), 2])[0] },
  { id: 'fn-sum-empty', octave: 'sum(zeros(0, 3))', run: (rt) => rt.callFunction('sum', [rt.callFunction('zeros', [0, 3])[0]])[0] },
  { id: 'fn-prod', octave: 'prod([1 2; 3 4; 5 6])', run: (rt) => rt.callFunction('prod', [M(rt, [[1, 2], [3, 4], [5, 6]])])[0] },
  { id: 'fn-mean', octave: 'mean([1 2; 3 5])', run: (rt) => rt.callFunction('mean', [M(rt, [[1, 2], [3, 5]])])[0] },
  { id: 'fn-mean-empty', octave: 'mean(zeros(0, 3))', run: (rt) => rt.callFunction('mean', [rt.callFunction('zeros', [0, 3])[0]])[0] },
  { id: 'fn-max-value', octave: 'max([3 NaN 7; 9 2 NaN])', run: (rt) => rt.callFunction('max', [M(rt, [[3, NaN, 7], [9, 2, NaN]])])[0] },
  { id: 'fn-max-index', setup: '[~, k] = max([3 NaN 7; 9 2 NaN]);', octave: 'k', run: (rt) => rt.callFunction('max', [M(rt, [[3, NaN, 7], [9, 2, NaN]])], 2)[1] },
  { id: 'fn-min-two', octave: 'min([1 5 3], [4; 2])', run: (rt) => rt.callFunction('min', [M(rt, [[1, 5, 3]]), M(rt, [[4], [2]])])[0] },
  { id: 'fn-max-complex', octave: 'max([1+1i -2 1-1i])', run: (rt) => rt.callFunction('max', [M(rt, [[1, -2, 1]], [[1, 0, -1]])])[0] },
  // ---- semântica IEEE (Inf, NaN) e complexos com operando real (revisão independente) ----
  { id: 'ieee-mtimes-inf-zero', octave: '[Inf 1; NaN 2] * [0 1; 1 0]', run: (rt) => rt.mtimes(M(rt, [[Infinity, 1], [NaN, 2]]), M(rt, [[0, 1], [1, 0]])) },
  { id: 'ieee-power-one', octave: '[1 1 2 0.5] .^ [Inf NaN Inf -Inf]', run: (rt) => rt.power(M(rt, [[1, 1, 2, 0.5]]), M(rt, [[Infinity, NaN, Infinity, -Infinity]])) },
  { id: 'ieee-times-mixed', octave: '(Inf + 1i) .* [2 3]', run: (rt) => rt.times(rt.complexScalar(Infinity, 1), M(rt, [[2, 3]])) },
  { id: 'ieee-divide', octave: '[1 -1 0 Inf] ./ [0 0 0 Inf]', run: (rt) => rt.rdivide(M(rt, [[1, -1, 0, Infinity]]), M(rt, [[0, 0, 0, Infinity]])) },
  { id: 'ieee-compare-nan', octave: '[NaN 1] == [NaN 1]', run: (rt) => rt.eq(M(rt, [[NaN, 1]]), M(rt, [[NaN, 1]])) },
  { id: 'fn-sqrt-huge-complex', octave: 'sqrt(1e308 + 1e308i)', run: (rt) => rt.callFunction('sqrt', [rt.complexScalar(1e308, 1e308)])[0] },
  { id: 'fn-log-near-one', octave: 'log(1 + 1e-9i)', run: (rt) => rt.callFunction('log', [rt.complexScalar(1, 1e-9)])[0] },
  { id: 'fn-max-nan-inf', octave: 'max([-Inf NaN; NaN NaN])', run: (rt) => rt.callFunction('max', [M(rt, [[-Infinity, NaN], [NaN, NaN]])])[0] },
  // =================================================================================================================
  // Fase 6 (funções P2). SEM referência até que `node scripts/build-octave-refs.mjs` rode com o Octave (tests/script-studio/
  // octave/README.md): enquanto isso os testes correspondentes são `todo`. Nenhum valor esperado está escrito aqui; as
  // expressões do Octave abaixo são o que será avaliado. Onde Octave e MATLAB divergem (ver os cabeçalhos dos módulos), o
  // caso mostra a divergência quando a referência existir: não ajuste o runtime para "passar" sem decidir qual segue.
  // =================================================================================================================
  // ---- construção e formas ----
  { id: 'p2-meshgrid-x', tier: 'P2', setup: '[X, Y] = meshgrid(1:3, 10:10:20);', octave: 'X', run: (rt) => rt.callFunction('meshgrid', [rt.colon(1, 3), rt.colon(10, 10, 20)], 2)[0] },
  { id: 'p2-meshgrid-y', tier: 'P2', setup: '[X, Y] = meshgrid(1:3, 10:10:20);', octave: 'Y', run: (rt) => rt.callFunction('meshgrid', [rt.colon(1, 3), rt.colon(10, 10, 20)], 2)[1] },
  { id: 'p2-kron', tier: 'P2', octave: 'kron([1 2; 3 4], [1 1; 0 1])', run: (rt) => rt.callFunction('kron', [M(rt, [[1, 2], [3, 4]]), M(rt, [[1, 1], [0, 1]])])[0] },
  { id: 'p2-kron-complex', tier: 'P2', octave: 'kron([1 1i], [1; 2])', run: (rt) => rt.callFunction('kron', [M(rt, [[1, 0]], [[0, 1]]), M(rt, [[1], [2]])])[0] },
  // ---- sinais ----
  { id: 'p2-fftshift-even', tier: 'P2', octave: 'fftshift(1:6)', run: (rt) => rt.callFunction('fftshift', [rt.colon(1, 6)])[0] },
  { id: 'p2-fftshift-odd', tier: 'P2', octave: 'fftshift(1:5)', run: (rt) => rt.callFunction('fftshift', [rt.colon(1, 5)])[0] },
  { id: 'p2-ifftshift-odd', tier: 'P2', octave: 'ifftshift(1:5)', run: (rt) => rt.callFunction('ifftshift', [rt.colon(1, 5)])[0] },
  { id: 'p2-fftshift-matrix', tier: 'P2', octave: 'fftshift([1 2 3; 4 5 6])', run: (rt) => rt.callFunction('fftshift', [M(rt, [[1, 2, 3], [4, 5, 6]])])[0] },
  { id: 'p2-fft-pad', tier: 'P2', tol: 1e-11, octave: 'fft([1 2 3], 5)', run: (rt) => rt.callFunction('fft', [M(rt, [[1, 2, 3]]), 5])[0] },
  { id: 'p2-fft-trunc', tier: 'P2', tol: 1e-11, octave: 'fft([1 2 3 4 5], 3)', run: (rt) => rt.callFunction('fft', [M(rt, [[1, 2, 3, 4, 5]]), 3])[0] },
  { id: 'p2-hamming', tier: 'P2', octave: 'hamming(5)', run: (rt) => rt.callFunction('hamming', [5])[0] },
  { id: 'p2-hamming-periodic', tier: 'P2', octave: "hamming(8, 'periodic')", run: (rt) => rt.callFunction('hamming', [8, 'periodic'])[0] },
  { id: 'p2-blackman', tier: 'P2', tol: 1e-10, octave: 'blackman(5)', run: (rt) => rt.callFunction('blackman', [5])[0] },
  { id: 'p2-blackman-periodic', tier: 'P2', tol: 1e-10, octave: "blackman(6, 'periodic')", run: (rt) => rt.callFunction('blackman', [6, 'periodic'])[0] },
  // hann não existe no Octave puro (só `hanning`, que exclui os zeros das pontas): vem do pacote signal.
  // butter e filtfilt (pacote signal do Octave Forge). Sem referência do Octave ainda (todo): valores esperados só do scipy em
  // tests/core-signal-butter.test.mjs; para gerar: node scripts/build-octave-refs.mjs --only-missing (Octave 10 + pkg signal).
  // Tolerância 1e-10 porque o Octave resolve butter por espaço de estados e o runtime por zpk; filtfilt do Octave usa outro tratamento de bordas.
  { id: 'p2-butter-low-b', tier: 'P2', pkg: ['signal'], tol: 1e-10, setup: '[b, a] = butter(4, 0.3);', octave: 'b', run: (rt) => rt.callFunction('butter', [4, 0.3], 2)[0] },
  { id: 'p2-butter-low-a', tier: 'P2', pkg: ['signal'], tol: 1e-10, setup: '[b, a] = butter(4, 0.3);', octave: 'a', run: (rt) => rt.callFunction('butter', [4, 0.3], 2)[1] },
  { id: 'p2-butter-high-b', tier: 'P2', pkg: ['signal'], tol: 1e-10, setup: "[b, a] = butter(3, 0.4, 'high');", octave: 'b', run: (rt) => rt.callFunction('butter', [3, 0.4, 'high'], 2)[0] },
  { id: 'p2-butter-high-a', tier: 'P2', pkg: ['signal'], tol: 1e-10, setup: "[b, a] = butter(3, 0.4, 'high');", octave: 'a', run: (rt) => rt.callFunction('butter', [3, 0.4, 'high'], 2)[1] },
  { id: 'p2-butter-bandpass-b', tier: 'P2', pkg: ['signal'], tol: 1e-10, setup: '[b, a] = butter(2, [0.1 0.4]);', octave: 'b', run: (rt) => rt.callFunction('butter', [2, M(rt, [[0.1, 0.4]])], 2)[0] },
  { id: 'p2-butter-bandpass-a', tier: 'P2', pkg: ['signal'], tol: 1e-10, setup: '[b, a] = butter(2, [0.1 0.4]);', octave: 'a', run: (rt) => rt.callFunction('butter', [2, M(rt, [[0.1, 0.4]])], 2)[1] },
  { id: 'p2-butter-stop-b', tier: 'P2', pkg: ['signal'], tol: 1e-10, setup: "[b, a] = butter(2, [0.2 0.5], 'stop');", octave: 'b', run: (rt) => rt.callFunction('butter', [2, M(rt, [[0.2, 0.5]]), 'stop'], 2)[0] },
  { id: 'p2-butter-stop-a', tier: 'P2', pkg: ['signal'], tol: 1e-10, setup: "[b, a] = butter(2, [0.2 0.5], 'stop');", octave: 'a', run: (rt) => rt.callFunction('butter', [2, M(rt, [[0.2, 0.5]]), 'stop'], 2)[1] },
  { id: 'p2-butter-analog-a', tier: 'P2', pkg: ['signal'], tol: 1e-10, setup: "[b, a] = butter(3, 100, 's');", octave: 'a', run: (rt) => rt.callFunction('butter', [3, 100, 's'], 2)[1] },
  { id: 'p2-filtfilt-low', tier: 'P2', pkg: ['signal'], tol: 1e-8, setup: '[b, a] = butter(2, 0.2); x = [1 3 2 5 4 7 6 9 8 11 10 13 12 15 14];', octave: 'filtfilt(b, a, x)', run: (rt) => rt.callFunction('filtfilt', [rt.callFunction('butter', [2, 0.2], 2)[0], rt.callFunction('butter', [2, 0.2], 2)[1], M(rt, [[1, 3, 2, 5, 4, 7, 6, 9, 8, 11, 10, 13, 12, 15, 14]])])[0] },
  { id: 'p2-hann', tier: 'P2', pkg: ['signal'], octave: 'hann(5)', run: (rt) => rt.callFunction('hann', [5])[0] },
  { id: 'p2-hann-periodic', tier: 'P2', pkg: ['signal'], octave: "hann(8, 'periodic')", run: (rt) => rt.callFunction('hann', [8, 'periodic'])[0] },
  { id: 'p2-conv-same', tier: 'P2', octave: "conv([1 2 3 4], [1 1 1], 'same')", run: (rt) => rt.callFunction('conv', [M(rt, [[1, 2, 3, 4]]), M(rt, [[1, 1, 1]]), 'same'])[0] },
  { id: 'p2-conv-same-even', tier: 'P2', octave: "conv([1 2 3 4 5], [1 1], 'same')", run: (rt) => rt.callFunction('conv', [M(rt, [[1, 2, 3, 4, 5]]), M(rt, [[1, 1]]), 'same'])[0] },
  // xcorr (pacote signal): a orientação de r (linha/coluna) e a convenção do atraso são conferidas aqui.
  { id: 'p2-xcorr-auto', tier: 'P2', pkg: ['signal'], octave: 'xcorr([1 2 3 4])', run: (rt) => rt.callFunction('xcorr', [M(rt, [[1, 2, 3, 4]])])[0] },
  { id: 'p2-xcorr-cross', tier: 'P2', pkg: ['signal'], octave: 'xcorr([1 2 3], [3 2 1 0])', run: (rt) => rt.callFunction('xcorr', [M(rt, [[1, 2, 3]]), M(rt, [[3, 2, 1, 0]])])[0] },
  { id: 'p2-xcorr-maxlag', tier: 'P2', pkg: ['signal'], octave: 'xcorr([1 2 3 4], [4 3 2 1], 2)', run: (rt) => rt.callFunction('xcorr', [M(rt, [[1, 2, 3, 4]]), M(rt, [[4, 3, 2, 1]]), 2])[0] },
  { id: 'p2-xcorr-biased', tier: 'P2', pkg: ['signal'], octave: "xcorr([1 2 3 4], 'biased')", run: (rt) => rt.callFunction('xcorr', [M(rt, [[1, 2, 3, 4]]), 'biased'])[0] },
  { id: 'p2-xcorr-unbiased', tier: 'P2', pkg: ['signal'], octave: "xcorr([1 2 3 4], 'unbiased')", run: (rt) => rt.callFunction('xcorr', [M(rt, [[1, 2, 3, 4]]), 'unbiased'])[0] },
  { id: 'p2-xcorr-coeff', tier: 'P2', pkg: ['signal'], octave: "xcorr([1 2 3 4], [2 0 1 1], 'coeff')", run: (rt) => rt.callFunction('xcorr', [M(rt, [[1, 2, 3, 4]]), M(rt, [[2, 0, 1, 1]]), 'coeff'])[0] },
  { id: 'p2-xcorr-complex', tier: 'P2', pkg: ['signal'], octave: 'xcorr([1+1i 2 3i], [1 1i 2])', run: (rt) => rt.callFunction('xcorr', [M(rt, [[1, 2, 0]], [[1, 0, 3]]), M(rt, [[1, 0, 2]], [[0, 1, 0]])])[0] },
  { id: 'p2-xcorr-lags', tier: 'P2', pkg: ['signal'], setup: '[r, lg] = xcorr([1 2 3], 2);', octave: 'lg', run: (rt) => rt.callFunction('xcorr', [M(rt, [[1, 2, 3]]), 2], 2)[1] },
  // freqz (Octave puro): n pontos em [0, pi); com w vetor devolve h.
  { id: 'p2-freqz-h', tier: 'P2', setup: '[h, w] = freqz([1 2 1], [1 -0.5], 8);', octave: 'h', run: (rt) => rt.callFunction('freqz', [M(rt, [[1, 2, 1]]), M(rt, [[1, -0.5]]), 8], 2)[0] },
  { id: 'p2-freqz-w', tier: 'P2', setup: '[h, w] = freqz([1 2 1], [1 -0.5], 8);', octave: 'w', run: (rt) => rt.callFunction('freqz', [M(rt, [[1, 2, 1]]), M(rt, [[1, -0.5]]), 8], 2)[1] },
  { id: 'p2-freqz-fir', tier: 'P2', octave: 'freqz([1 1], 1, 4)', run: (rt) => rt.callFunction('freqz', [M(rt, [[1, 1]]), 1, 4])[0] },
  { id: 'p2-freqz-vector', tier: 'P2', octave: 'freqz([1 2 1], [1 -0.5], [0 0.5 1 2])', run: (rt) => rt.callFunction('freqz', [M(rt, [[1, 2, 1]]), M(rt, [[1, -0.5]]), M(rt, [[0, 0.5, 1, 2]])])[0] },
  // ---- álgebra linear ----
  { id: 'p2-norm-2', tier: 'P2', tol: 1e-12, octave: 'norm([1 2; 3 4])', run: (rt) => rt.callFunction('norm', [M(rt, [[1, 2], [3, 4]])])[0] },
  { id: 'p2-norm-fro', tier: 'P2', octave: "norm([1 2; 3 4], 'fro')", run: (rt) => rt.callFunction('norm', [M(rt, [[1, 2], [3, 4]]), 'fro'])[0] },
  { id: 'p2-norm-2-complex', tier: 'P2', tol: 1e-12, octave: 'norm([1+1i 2; 3 4i])', run: (rt) => rt.callFunction('norm', [M(rt, [[1, 2], [3, 0]], [[1, 0], [0, 4]])])[0] },
  // null e orth só são definidas a menos de base: compara-se o projetor N*N' (invariante), nunca os vetores.
  { id: 'p2-null-projector', tier: 'P2', tol: 1e-10, setup: 'N = null([1 1 1; 1 1 1]); P = N*N.\';', octave: 'P', run: (rt) => { const N = rt.callFunction('null', [M(rt, [[1, 1, 1], [1, 1, 1]])])[0]; return rt.mtimes(N, rt.transpose(N)); } },
  { id: 'p2-orth-projector', tier: 'P2', tol: 1e-10, setup: 'Q = orth([1 2; 2 4; 3 6]); P = Q*Q.\';', octave: 'P', run: (rt) => { const Q = rt.callFunction('orth', [M(rt, [[1, 2], [2, 4], [3, 6]])])[0]; return rt.mtimes(Q, rt.transpose(Q)); } },
  { id: 'p2-sqrtm-triangular', tier: 'P2', tol: 1e-10, octave: 'sqrtm([4 1; 0 9])', run: (rt) => rt.callFunction('sqrtm', [M(rt, [[4, 1], [0, 9]])])[0] },
  { id: 'p2-sqrtm-symmetric', tier: 'P2', tol: 1e-10, octave: 'sqrtm([2 1; 1 2])', run: (rt) => rt.callFunction('sqrtm', [M(rt, [[2, 1], [1, 2]])])[0] },
  { id: 'p2-lu-l', tier: 'P2', tol: 1e-11, setup: '[L, U, P] = lu([1 2 3; 4 5 6; 7 8 10]);', octave: 'L', run: (rt) => rt.callFunction('lu', [M(rt, [[1, 2, 3], [4, 5, 6], [7, 8, 10]])], 3)[0] },
  { id: 'p2-lu-u', tier: 'P2', tol: 1e-11, setup: '[L, U, P] = lu([1 2 3; 4 5 6; 7 8 10]);', octave: 'U', run: (rt) => rt.callFunction('lu', [M(rt, [[1, 2, 3], [4, 5, 6], [7, 8, 10]])], 3)[1] },
  { id: 'p2-lu-p', tier: 'P2', setup: '[L, U, P] = lu([1 2 3; 4 5 6; 7 8 10]);', octave: 'full(P)', run: (rt) => rt.callFunction('lu', [M(rt, [[1, 2, 3], [4, 5, 6], [7, 8, 10]])], 3)[2] },
  // qr: o sinal de cada coluna de Q (e da linha de R) é livre; compara-se o módulo.
  { id: 'p2-qr-abs-r', tier: 'P2', tol: 1e-11, setup: '[Q, R] = qr([1 2; 3 4; 5 6]);', octave: 'abs(R)', run: (rt) => rt.callFunction('abs', [rt.callFunction('qr', [M(rt, [[1, 2], [3, 4], [5, 6]])], 2)[1]])[0] },
  { id: 'p2-qr-abs-q', tier: 'P2', tol: 1e-11, setup: '[Q, R] = qr([1 2; 3 4; 5 6]);', octave: 'abs(Q)', run: (rt) => rt.callFunction('abs', [rt.callFunction('qr', [M(rt, [[1, 2], [3, 4], [5, 6]])], 2)[0]])[0] },
  { id: 'p2-chol-2x2', tier: 'P2', octave: 'chol([4 2; 2 3])', run: (rt) => rt.callFunction('chol', [M(rt, [[4, 2], [2, 3]])])[0] },
  { id: 'p2-chol-3x3', tier: 'P2', octave: 'chol([4 12 -16; 12 37 -43; -16 -43 98])', run: (rt) => rt.callFunction('chol', [M(rt, [[4, 12, -16], [12, 37, -43], [-16, -43, 98]])])[0] },
  // ---- conjuntos: unique (a ordem de 'first'/'last' é explícita; o caso sem opção revela o padrão do Octave) ----
  { id: 'p2-unique-values', tier: 'P2', octave: 'unique([3 1 3 2 1])', run: (rt) => rt.callFunction('unique', [M(rt, [[3, 1, 3, 2, 1]])])[0] },
  { id: 'p2-unique-ia-first', tier: 'P2', setup: "[~, ia] = unique([3 1 3 2 1], 'first');", octave: 'ia', run: (rt) => rt.callFunction('unique', [M(rt, [[3, 1, 3, 2, 1]]), 'first'], 2)[1] },
  { id: 'p2-unique-ia-last', tier: 'P2', setup: "[~, ia] = unique([3 1 3 2 1], 'last');", octave: 'ia', run: (rt) => rt.callFunction('unique', [M(rt, [[3, 1, 3, 2, 1]]), 'last'], 2)[1] },
  { id: 'p2-unique-ia-default', tier: 'P2', setup: '[~, ia] = unique([3 1 3 2 1]);', octave: 'ia', run: (rt) => rt.callFunction('unique', [M(rt, [[3, 1, 3, 2, 1]])], 2)[1] },
  { id: 'p2-unique-ic', tier: 'P2', setup: '[~, ~, ic] = unique([3 1 3 2 1]);', octave: 'ic', run: (rt) => rt.callFunction('unique', [M(rt, [[3, 1, 3, 2, 1]])], 3)[2] },
  { id: 'p2-unique-stable', tier: 'P2', octave: "unique([3 1 3 2 1], 'stable')", run: (rt) => rt.callFunction('unique', [M(rt, [[3, 1, 3, 2, 1]]), 'stable'])[0] },
  { id: 'p2-unique-nan', tier: 'P2', octave: 'unique([NaN 1 NaN 2 1])', run: (rt) => rt.callFunction('unique', [M(rt, [[NaN, 1, NaN, 2, 1]])])[0] },
  { id: 'p2-unique-column', tier: 'P2', octave: 'unique([2; 1; 2])', run: (rt) => rt.callFunction('unique', [M(rt, [[2], [1], [2]])])[0] },
  { id: 'p2-unique-matrix', tier: 'P2', octave: 'unique([1 2; 2 1])', run: (rt) => rt.callFunction('unique', [M(rt, [[1, 2], [2, 1]])])[0] },
  // ---- EDOs, raízes e otimização: métodos diferentes entre Octave e EEVL Scripts; tolerâncias de ordem da tolerância pedida ----
  // ode45: só valores no fim (ou em instantes dados): o Octave e o EEVL Scripts escolhem passos diferentes.
  { id: 'p2-ode45-scalar-final', tier: 'P2', tol: 1e-7, setup: "[t, y] = ode45(@(t, y) -2*y, [0 1], 1, odeset('RelTol', 1e-10, 'AbsTol', 1e-12));", octave: 'y(end)',
    run: (rt) => { const y = rt.callFunction('ode45', [handle(rt, (t, y) => -2 * y), M(rt, [[0, 1]]), 1, 'RelTol', 1e-10, 'AbsTol', 1e-12], 2)[1]; return rt.subsref(y, [rt.endValue(y, 1, 1)]); } },
  { id: 'p2-ode45-system-at-times', tier: 'P2', tol: 1e-7, setup: "[t, y] = ode45(@(t, y) [y(2); -y(1)], [0 0.5 1 2], [1; 0], odeset('RelTol', 1e-10, 'AbsTol', 1e-12));", octave: 'y',
    run: (rt) => rt.callFunction('ode45', [handle(rt, (t, y) => { const v = rt.toMatrix(y).re; return M(rt, [[v[1]], [-v[0]]]); }), M(rt, [[0, 0.5, 1, 2]]), M(rt, [[1], [0]]), 'RelTol', 1e-10, 'AbsTol', 1e-12], 2)[1] },
  { id: 'p2-ode23-scalar-final', tier: 'P2', tol: 1e-6, setup: "[t, y] = ode23(@(t, y) -2*y, [0 1], 1, odeset('RelTol', 1e-9, 'AbsTol', 1e-12));", octave: 'y(end)',
    run: (rt) => { const y = rt.callFunction('ode23', [handle(rt, (t, y) => -2 * y), M(rt, [[0, 1]]), 1, 'RelTol', 1e-9, 'AbsTol', 1e-12], 2)[1]; return rt.subsref(y, [rt.endValue(y, 1, 1)]); } },
  { id: 'p2-fzero-bracket-free', tier: 'P2', tol: 1e-10, octave: 'fzero(@(x) cos(x) - x, 0.5)', run: (rt) => rt.callFunction('fzero', [handle(rt, (x) => Math.cos(x) - x), 0.5])[0] },
  { id: 'p2-fzero-interval', tier: 'P2', tol: 1e-10, octave: 'fzero(@(x) x.^3 - 2*x - 5, [2 3])', run: (rt) => rt.callFunction('fzero', [handle(rt, (x) => x ** 3 - 2 * x - 5), M(rt, [[2, 3]])])[0] },
  // fminsearch: o Octave usa outro algoritmo (nmsmax); só a vizinhança do mínimo é comparável.
  { id: 'p2-fminsearch-quadratic', tier: 'P2', tol: 1e-4, octave: "fminsearch(@(x) (x(1)-1)^2 + (x(2)-2)^2, [0 0], optimset('TolX', 1e-10, 'TolFun', 1e-10))",
    run: (rt) => rt.callFunction('fminsearch', [handle(rt, (x) => { const v = rt.toMatrix(x).re; return (v[0] - 1) ** 2 + (v[1] - 2) ** 2; }), M(rt, [[0, 0]]), 'TolX', 1e-10, 'TolFun', 1e-10])[0] },
  // fminbnd: padrões de TolX diferentes (MATLAB 1e-4, Octave 1e-8): TolX explícito nos dois lados.
  { id: 'p2-fminbnd-quadratic', tier: 'P2', tol: 1e-6, octave: "fminbnd(@(x) (x-2).^2, 0, 5, optimset('TolX', 1e-8))", run: (rt) => rt.callFunction('fminbnd', [handle(rt, (x) => (x - 2) ** 2), 0, 5, 'TolX', 1e-8])[0] },
  { id: 'p2-fminbnd-cos', tier: 'P2', tol: 1e-6, octave: "fminbnd(@cos, 3, 4, optimset('TolX', 1e-8))", run: (rt) => rt.callFunction('fminbnd', [handle(rt, (x) => Math.cos(x)), 3, 4, 'TolX', 1e-8])[0] },
  // ---- controle (pacote control; shapes 1×1×N do Octave viram colunas com squeeze, como no EEVL Scripts) ----
  { id: 'p2-nyquist-re', tier: 'P2', pkg: ['control'], tol: 1e-11, setup: 'G = tf(1, [1 2 0]); [re, im] = nyquist(G, [0.5 1 2]); re = squeeze(re); im = squeeze(im);', octave: 're', run: (rt) => rt.callFunction('nyquist', [G1(rt), M(rt, [[0.5, 1, 2]])], 3)[0] },
  { id: 'p2-nyquist-im', tier: 'P2', pkg: ['control'], tol: 1e-11, setup: 'G = tf(1, [1 2 0]); [re, im] = nyquist(G, [0.5 1 2]); re = squeeze(re); im = squeeze(im);', octave: 'im', run: (rt) => rt.callFunction('nyquist', [G1(rt), M(rt, [[0.5, 1, 2]])], 3)[1] },
  { id: 'p2-nichols-mag', tier: 'P2', pkg: ['control'], tol: 1e-11, setup: 'G = tf(1, [1 2 0]); [mag, ph] = nichols(G, [0.5 1 2]); mag = squeeze(mag); ph = squeeze(ph);', octave: 'mag', run: (rt) => rt.callFunction('nichols', [G1(rt), M(rt, [[0.5, 1, 2]])], 3)[0] },
  { id: 'p2-nichols-phase', tier: 'P2', pkg: ['control'], tol: 1e-11, setup: 'G = tf(1, [1 2 0]); [mag, ph] = nichols(G, [0.5 1 2]); mag = squeeze(mag); ph = squeeze(ph);', octave: 'ph', run: (rt) => rt.callFunction('nichols', [G1(rt), M(rt, [[0.5, 1, 2]])], 3)[1] },
  // pzmap devolve p e z complexos (como pole/zero: o tipo não pode depender dos valores); o Octave devolve reais quando todos são reais.
  // Compara-se sort(real(.)), que é o mesmo em ambos (ordenar complexo em módulo trocaria -1 e -3).
  { id: 'p2-pzmap-poles', tier: 'P2', pkg: ['control'], tol: 1e-9, setup: '[p, z] = pzmap(tf([1 2], [1 4 3]));', octave: 'sort(real(p))', run: (rt) => rt.callFunction('sort', [rt.callFunction('real', [rt.callFunction('pzmap', [rt.callFunction('tf', [M(rt, [[1, 2]]), M(rt, [[1, 4, 3]])])[0]], 2)[0]])[0]])[0] },
  { id: 'p2-pzmap-zeros', tier: 'P2', pkg: ['control'], tol: 1e-9, setup: '[p, z] = pzmap(tf([1 2], [1 4 3]));', octave: 'sort(real(z))', run: (rt) => rt.callFunction('sort', [rt.callFunction('real', [rt.callFunction('pzmap', [rt.callFunction('tf', [M(rt, [[1, 2]]), M(rt, [[1, 4, 3]])])[0]], 2)[1]])[0]])[0] },
  // rlocus: a ordem dos ramos não é comparável; ordena-se as raízes do último ganho (k = 5). O Octave 10.2 (control) não gerou o caso
  // original `rlocus(sys, [0 1 5])` (a forma com vetor de ganhos não é aceita); a forma documentada é rlocus(sys, increment, min_k, max_k),
  // que gera k = 0:1:5. O assert garante que a última coluna é mesmo k = 5; se o Octave divergir, o gerador ignora o caso (pkg) e ele fica
  // `todo`. Sem referência gerada ainda: rode node scripts/build-octave-refs.mjs --only-missing (README).
  { id: 'p2-rlocus-roots-k5', tier: 'P2', pkg: ['control'], tol: 1e-9, setup: '[rr, kk] = rlocus(tf(1, [1 2 0]), 1, 0, 5); assert(kk(end) == 5);', octave: 'sort(rr(:, end))',
    run: (rt) => rt.callFunction('sort', [rt.subsref(rt.callFunction('rlocus', [G1(rt), M(rt, [[0, 1, 2, 3, 4, 5]])], 2)[0], [rt.COLON, 6])])[0] },
  // ---- estatística e probabilidade (tier 'STAT'; referências a gerar com --only-missing, ver README.md) ----
  // Dados com colunas distintas (5×3), sem empates nos pontos médios de hist.
  // quantile/prctile: o método do MATLAB e do Octave (método 5) é o implementado; matrizes dão numel(p) × colunas nos dois.
  { id: 'stat-quantile-cols', tier: 'STAT', octave: 'quantile([3 1 4; 1 5 9; 2 6 5; 3 5 8; 9 7 9], [0.1 0.5 0.9])', run: (rt) => rt.callFunction('quantile', [STATA(rt), M(rt, [[0.1, 0.5, 0.9]])])[0] },
  { id: 'stat-quantile-p-column', tier: 'STAT', octave: 'quantile([3 1 4; 1 5 9; 2 6 5; 3 5 8; 9 7 9], [0.25; 0.75])', run: (rt) => rt.callFunction('quantile', [STATA(rt), M(rt, [[0.25], [0.75]])])[0] },
  { id: 'stat-quantile-dim2', tier: 'STAT', octave: 'quantile([3 1 4; 1 5 9; 2 6 5; 3 5 8; 9 7 9], [0.25 0.75], 2)', run: (rt) => rt.callFunction('quantile', [STATA(rt), M(rt, [[0.25, 0.75]]), 2])[0] },
  // DIVERGÊNCIA DE FORMA (valores iguais ao Octave 10.2, método 5): para x coluna e p linha o Octave devolve 1x6, enquanto o MATLAB
  // (e o EEVL Scripts) devolve 6x1 (numel(p) no lugar da dimensão operada). O run transpõe só para comparar os valores; a forma
  // 6x1 do EEVL Scripts é testada em tests/script-runtime-fn-stats.test.mjs.
  { id: 'stat-quantile-even-n', tier: 'STAT', octave: "quantile([1 2 3 4 5 6 7 8]', [0.05 0.125 0.3 0.5 0.95 1])", run: (rt) => rt.transpose(rt.callFunction('quantile', [M(rt, [[1], [2], [3], [4], [5], [6], [7], [8]]), M(rt, [[0.05, 0.125, 0.3, 0.5, 0.95, 1]])])[0]) },
  { id: 'stat-prctile-cols', tier: 'STAT', octave: 'prctile([3 1 4; 1 5 9; 2 6 5; 3 5 8; 9 7 9], [10 50 90])', run: (rt) => rt.callFunction('prctile', [STATA(rt), M(rt, [[10, 50, 90]])])[0] },
  { id: 'stat-bounds-min', tier: 'STAT', setup: '[s, l] = bounds([3 1 4; 1 5 9; 2 6 5; 3 5 8; 9 7 9]);', octave: 's', run: (rt) => rt.callFunction('bounds', [STATA(rt)], 2)[0] },
  { id: 'stat-bounds-max', tier: 'STAT', setup: '[s, l] = bounds([3 1 4; 1 5 9; 2 6 5; 3 5 8; 9 7 9]);', octave: 'l', run: (rt) => rt.callFunction('bounds', [STATA(rt)], 2)[1] },
  { id: 'stat-skewness-biased', tier: 'STAT', octave: 'skewness([3 1 4; 1 5 9; 2 6 5; 3 5 8; 9 7 9])', run: (rt) => rt.callFunction('skewness', [STATA(rt)])[0] },
  { id: 'stat-skewness-corrected', tier: 'STAT', octave: 'skewness([3 1 4; 1 5 9; 2 6 5; 3 5 8; 9 7 9], 0)', run: (rt) => rt.callFunction('skewness', [STATA(rt), 0])[0] },
  { id: 'stat-kurtosis-biased', tier: 'STAT', octave: 'kurtosis([3 1 4; 1 5 9; 2 6 5; 3 5 8; 9 7 9])', run: (rt) => rt.callFunction('kurtosis', [STATA(rt)])[0] },
  { id: 'stat-kurtosis-corrected', tier: 'STAT', octave: 'kurtosis([3 1 4; 1 5 9; 2 6 5; 3 5 8; 9 7 9], 0)', run: (rt) => rt.callFunction('kurtosis', [STATA(rt), 0])[0] },
  { id: 'stat-mad-mean', tier: 'STAT', octave: 'mad([3 1 4; 1 5 9; 2 6 5; 3 5 8; 9 7 9])', run: (rt) => rt.callFunction('mad', [STATA(rt)])[0] },
  { id: 'stat-mad-median', tier: 'STAT', octave: 'mad([3 1 4; 1 5 9; 2 6 5; 3 5 8; 9 7 9], 1)', run: (rt) => rt.callFunction('mad', [STATA(rt), 1])[0] },
  { id: 'stat-zscore-z', tier: 'STAT', octave: 'zscore([3 1 4; 1 5 9; 2 6 5; 3 5 8; 9 7 9])', run: (rt) => rt.callFunction('zscore', [STATA(rt)])[0] },
  { id: 'stat-zscore-mu', tier: 'STAT', setup: '[z, mu, sigma] = zscore([3 1 4; 1 5 9; 2 6 5; 3 5 8; 9 7 9]);', octave: 'mu', run: (rt) => rt.callFunction('zscore', [STATA(rt)], 3)[1] },
  { id: 'stat-zscore-sigma', tier: 'STAT', setup: '[z, mu, sigma] = zscore([3 1 4; 1 5 9; 2 6 5; 3 5 8; 9 7 9]);', octave: 'sigma', run: (rt) => rt.callFunction('zscore', [STATA(rt)], 3)[2] },
  { id: 'stat-zscore-n-dim2', tier: 'STAT', octave: 'zscore([3 1 4; 1 5 9; 2 6 5; 3 5 8; 9 7 9], 1, 2)', run: (rt) => rt.callFunction('zscore', [STATA(rt), 1, 2])[0] },
  { id: 'stat-cummax-dim1', tier: 'STAT', octave: 'cummax([3 1 4; 1 5 9; 2 6 5; 3 5 8; 9 7 9])', run: (rt) => rt.callFunction('cummax', [STATA(rt)])[0] },
  { id: 'stat-cummin-dim2', tier: 'STAT', octave: 'cummin([3 1 4; 1 5 9; 2 6 5; 3 5 8; 9 7 9], 2)', run: (rt) => rt.callFunction('cummin', [STATA(rt), 2])[0] },
  { id: 'stat-cummax-index', tier: 'STAT', setup: '[m, i] = cummax([1 3 2 5 4 5 7]);', octave: 'i', run: (rt) => rt.callFunction('cummax', [M(rt, [[1, 3, 2, 5, 4, 5, 7]])], 2)[1] },
  { id: 'stat-movmean-odd', tier: 'STAT', octave: 'movmean([2 4 1 8 5 7 3], 3)', run: (rt) => rt.callFunction('movmean', [M(rt, [[2, 4, 1, 8, 5, 7, 3]]), 3])[0] },
  { id: 'stat-movmean-even', tier: 'STAT', octave: 'movmean([2 4 1 8 5 7 3], 4)', run: (rt) => rt.callFunction('movmean', [M(rt, [[2, 4, 1, 8, 5, 7, 3]]), 4])[0] },
  { id: 'stat-movmean-nbna', tier: 'STAT', octave: 'movmean([2 4 1 8 5 7 3], [2 0])', run: (rt) => rt.callFunction('movmean', [M(rt, [[2, 4, 1, 8, 5, 7, 3]]), M(rt, [[2, 0]])])[0] },
  { id: 'stat-movmean-matrix', tier: 'STAT', octave: 'movmean([3 1 4; 1 5 9; 2 6 5; 3 5 8; 9 7 9], 3)', run: (rt) => rt.callFunction('movmean', [STATA(rt), 3])[0] },
  { id: 'stat-cov-matrix', tier: 'STAT', octave: 'cov([3 1 4; 1 5 9; 2 6 5; 3 5 8; 9 7 9])', run: (rt) => rt.callFunction('cov', [STATA(rt)])[0] },
  { id: 'stat-cov-matrix-n', tier: 'STAT', octave: 'cov([3 1 4; 1 5 9; 2 6 5; 3 5 8; 9 7 9], 1)', run: (rt) => rt.callFunction('cov', [STATA(rt), 1])[0] },
  // cov(x, y) com dois vetores: 2×2 no MATLAB e no Octave 8+ (o Octave antigo dava um escalar).
  { id: 'stat-cov-xy', tier: 'STAT', octave: 'cov([1 2 3 4 5], [2 4 5 9 11])', run: (rt) => rt.callFunction('cov', [M(rt, [[1, 2, 3, 4, 5]]), M(rt, [[2, 4, 5, 9, 11]])])[0] },
  { id: 'stat-corrcoef-matrix', tier: 'STAT', octave: 'corrcoef([3 1 4; 1 5 9; 2 6 5; 3 5 8; 9 7 9])', run: (rt) => rt.callFunction('corrcoef', [STATA(rt)])[0] },
  { id: 'stat-corrcoef-xy', tier: 'STAT', octave: 'corrcoef([1 2 3 4 5], [2 4 5 9 11])', run: (rt) => rt.callFunction('corrcoef', [M(rt, [[1, 2, 3, 4, 5]]), M(rt, [[2, 4, 5, 9, 11]])])[0] },
  { id: 'stat-hist-counts', tier: 'STAT', setup: '[nn, xx] = hist([1 2 2 3 5 7 8 9.5 4.1 6.3], 4);', octave: 'nn', run: (rt) => rt.callFunction('hist', [M(rt, [[1, 2, 2, 3, 5, 7, 8, 9.5, 4.1, 6.3]]), 4], 2)[0] },
  { id: 'stat-hist-centers', tier: 'STAT', setup: '[nn, xx] = hist([1 2 2 3 5 7 8 9.5 4.1 6.3], 4);', octave: 'xx', run: (rt) => rt.callFunction('hist', [M(rt, [[1, 2, 2, 3, 5, 7, 8, 9.5, 4.1, 6.3]]), 4], 2)[1] },
  { id: 'stat-hist-given-centers', tier: 'STAT', octave: 'hist([1 2 2 3 5 7 8 9.5 4.1 6.3], [2 5 8])', run: (rt) => rt.callFunction('hist', [M(rt, [[1, 2, 2, 3, 5, 7, 8, 9.5, 4.1, 6.3]]), M(rt, [[2, 5, 8]])])[0] },
  { id: 'stat-erf', tier: 'STAT', tol: 1e-13, octave: 'erf([-2 -0.5 0 0.3 1 3.5])', run: (rt) => rt.callFunction('erf', [M(rt, [[-2, -0.5, 0, 0.3, 1, 3.5]])])[0] },
  { id: 'stat-erfc', tier: 'STAT', tol: 1e-13, octave: 'erfc([-2 -0.5 0 0.3 1 3.5 8])', run: (rt) => rt.callFunction('erfc', [M(rt, [[-2, -0.5, 0, 0.3, 1, 3.5, 8]])])[0] },
  // Tolerância 1e-11: o erfinv do Octave 10.2 tem erro relativo ~6e-13 em 0.999999 (nosso valor, 3.458910737275499, coincide com SciPy a 1 ulp).
  { id: 'stat-erfinv', tier: 'STAT', tol: 1e-11, octave: 'erfinv([-0.95 -0.2 0 0.01 0.5 0.9 0.999999])', run: (rt) => rt.callFunction('erfinv', [M(rt, [[-0.95, -0.2, 0, 0.01, 0.5, 0.9, 0.999999]])])[0] },
  // Tolerância 1e-9: o erfcinv do Octave 10.2 tem erro relativo ~6e-10 em 1e-10 (4.572824964714803; o valor correto, 4.572824967389486, é o nosso e o do SciPy).
  { id: 'stat-erfcinv', tier: 'STAT', tol: 1e-9, octave: 'erfcinv([1e-10 0.01 0.5 1 1.3 1.9])', run: (rt) => rt.callFunction('erfcinv', [M(rt, [[1e-10, 0.01, 0.5, 1, 1.3, 1.9]])])[0] },
  { id: 'stat-gamma', tier: 'STAT', tol: 1e-13, octave: 'gamma([0.1 0.5 1 2.5 5 10.5 30.25 100.5 -0.5 -1.5 -2.7])', run: (rt) => rt.callFunction('gamma', [M(rt, [[0.1, 0.5, 1, 2.5, 5, 10.5, 30.25, 100.5, -0.5, -1.5, -2.7]])])[0] },
  // Polos: o MATLAB dá Inf em 0 e nos inteiros negativos; o Octave deve dar o mesmo (se não, é divergência a documentar).
  { id: 'stat-gamma-poles', tier: 'STAT', octave: 'gamma([0 -1 -2 172])', run: (rt) => rt.callFunction('gamma', [M(rt, [[0, -1, -2, 172]])])[0] },
  { id: 'stat-gammaln', tier: 'STAT', tol: 1e-13, octave: 'gammaln([0.1 0.5 1.5 3.3 10.5 100 1000.5 1e5])', run: (rt) => rt.callFunction('gammaln', [M(rt, [[0.1, 0.5, 1.5, 3.3, 10.5, 100, 1000.5, 1e5]])])[0] },
  { id: 'stat-beta', tier: 'STAT', tol: 1e-13, octave: 'beta([0.5 2 10.5 30], [0.5 3 3.25 40])', run: (rt) => rt.callFunction('beta', [M(rt, [[0.5, 2, 10.5, 30]]), M(rt, [[0.5, 3, 3.25, 40]])])[0] },
  { id: 'stat-betaln', tier: 'STAT', tol: 1e-12, octave: 'betaln([0.5 2 10.5 200], [0.5 3 3.25 300])', run: (rt) => rt.callFunction('betaln', [M(rt, [[0.5, 2, 10.5, 200]]), M(rt, [[0.5, 3, 3.25, 300]])])[0] },
  { id: 'stat-factorial', tier: 'STAT', octave: 'factorial([0 1 5 10 20 25 100 170])', run: (rt) => rt.callFunction('factorial', [M(rt, [[0, 1, 5, 10, 20, 25, 100, 170]])])[0] },
  { id: 'stat-nchoosek-scalar', tier: 'STAT', octave: 'nchoosek(52, 5)', run: (rt) => rt.callFunction('nchoosek', [52, 5])[0] },
  { id: 'stat-nchoosek-vector', tier: 'STAT', octave: 'nchoosek([10 20 30 40 50], 3)', run: (rt) => rt.callFunction('nchoosek', [M(rt, [[10, 20, 30, 40, 50]]), 3])[0] },
  // randperm: a sequência do Octave não é reproduzível aqui (gerador próprio); compara-se só o conjunto dos valores e o tamanho.
  { id: 'stat-randperm-sorted', tier: 'STAT', octave: 'sort(randperm(12))', run: (rt) => rt.callFunction('sort', [rt.callFunction('randperm', [12])[0]])[0] },
  { id: 'stat-randperm-k-size', tier: 'STAT', octave: 'size(randperm(20, 5))', run: (rt) => rt.callFunction('size', [rt.callFunction('randperm', [20, 5])[0]])[0] },
  // ---- os casos abaixo carregam o pacote statistics (pkg load persiste): ficam depois dos que só usam o núcleo do Octave ----
  // iqr: o Octave pode calcular o iqr com outro método de quantil; se a referência divergir, é uma divergência a documentar (ou decidir), não um valor a ajustar.
  { id: 'stat-iqr-cols', tier: 'STAT', pkg: ['statistics'], octave: 'iqr([3 1 4; 1 5 9; 2 6 5; 3 5 8; 9 7 9])', run: (rt) => rt.callFunction('iqr', [STATA(rt)])[0] },
  { id: 'stat-range-cols', tier: 'STAT', pkg: ['statistics'], octave: 'range([3 1 4; 1 5 9; 2 6 5; 3 5 8; 9 7 9])', run: (rt) => rt.callFunction('range', [STATA(rt)])[0] },
  // histcounts não existe no Octave 10 core (e talvez nem no pacote statistics): se o gerador não achar a função, o caso é ignorado (pkg) e fica `todo`.
  // PENDENTES POR MOTIVO: 'histcounts' não existe no Octave 10.2 (nem no pacote statistics): os 3 casos histcounts ficam todo; a conferência
  // fica por conta de numpy.histogram (fixture script-stats-python.json) e dos testes analíticos.
  { id: 'stat-histcounts-nbins', tier: 'STAT', pkg: ['statistics'], setup: '[n, e] = histcounts([1 2 2 3 5 7 8 9.5 4.1 6.3], 4);', octave: 'n', run: (rt) => rt.callFunction('histcounts', [M(rt, [[1, 2, 2, 3, 5, 7, 8, 9.5, 4.1, 6.3]]), 4], 2)[0] },
  { id: 'stat-histcounts-edges', tier: 'STAT', pkg: ['statistics'], setup: '[n, e] = histcounts([1 2 2 3 5 7 8 9.5 4.1 6.3], [0 2 4 6 10]);', octave: 'n', run: (rt) => rt.callFunction('histcounts', [M(rt, [[1, 2, 2, 3, 5, 7, 8, 9.5, 4.1, 6.3]]), M(rt, [[0, 2, 4, 6, 10]])], 2)[0] },
  { id: 'stat-histcounts-edges-out', tier: 'STAT', pkg: ['statistics'], setup: '[n, e] = histcounts([1 2 2 3 5 7 8 9.5 4.1 6.3], 4);', octave: 'e', run: (rt) => rt.callFunction('histcounts', [M(rt, [[1, 2, 2, 3, 5, 7, 8, 9.5, 4.1, 6.3]]), 4], 2)[1] },
  // normpdf, normcdf e norminv: pacote statistics no Octave (no MATLAB, Statistics Toolbox).
  { id: 'stat-normpdf', tier: 'STAT', pkg: ['statistics'], tol: 1e-13, octave: 'normpdf([-3 -1 0 0.5 2 4], 1, 2)', run: (rt) => rt.callFunction('normpdf', [M(rt, [[-3, -1, 0, 0.5, 2, 4]]), 1, 2])[0] },
  { id: 'stat-normcdf', tier: 'STAT', pkg: ['statistics'], tol: 1e-13, octave: 'normcdf([-3 -1 0 0.5 2 4], 1, 2)', run: (rt) => rt.callFunction('normcdf', [M(rt, [[-3, -1, 0, 0.5, 2, 4]]), 1, 2])[0] },
  { id: 'stat-normcdf-standard', tier: 'STAT', pkg: ['statistics'], tol: 1e-13, octave: 'normcdf([-8 -1.96 0 1.96 8])', run: (rt) => rt.callFunction('normcdf', [M(rt, [[-8, -1.96, 0, 1.96, 8]])])[0] },
  { id: 'stat-norminv', tier: 'STAT', pkg: ['statistics'], tol: 1e-12, octave: 'norminv([0.001 0.1 0.5 0.975 0.999999], 1, 2)', run: (rt) => rt.callFunction('norminv', [M(rt, [[0.001, 0.1, 0.5, 0.975, 0.999999]]), 1, 2])[0] },
  // PENDENTE: o norminv do Octave exige p, mu e sigma de mesmo tamanho ou escalares (sem broadcasting); o EEVL Scripts faz broadcasting (extensão).
  // Uma forma de tamanhos iguais precisaria de referência nova (--only-missing), por isso o caso fica todo.
  { id: 'stat-norminv-broadcast', tier: 'STAT', pkg: ['statistics'], tol: 1e-12, octave: 'norminv([0.1; 0.9], [0 1 2], 1)', run: (rt) => rt.callFunction('norminv', [M(rt, [[0.1], [0.9]]), M(rt, [[0, 1, 2]]), 1])[0] },
  // ---- ptrim exato (fix-ptrim): tf mal escalado do controle clássico do autor; valores do scipy em tests/fixtures/core-ptrim-scaling.json
  // (PM 88.5972 em 6272.67 rad/s; Octave pendente: rode node scripts/build-octave-refs.mjs --only-missing) ----
  { id: 'p2-margin-badscaled-pm', tier: 'P2', pkg: ['control'], tol: 1e-7, setup: "L=1000e-6; C=47e-6; p1=4612.65604014; w1=0.8*p1; Gc=5*tf([1/w1 1],[1 0])*tf([1/w1 1],[0 1])*tf([1/p1 1],[1/(5*p1) 1]); G=Gc*tf([-1 20000],[1 20000])*tf(300,[L*C L/5 1]); [gm,pm,wcg,wcp]=margin(G);", octave: '[pm wcp]', run: (rt) => badScaledMargin(rt) },
  // ---- leitura e escrita de dados delimitados (tier IO; arquivos em memória no runtime, temporários no Octave) ----
  { id: 'io-csvread-full', tier: 'IO', setup: octFile('1,2,3\\n4,5,6\\n7,8,9\\n', 'A__ = csvread(f__);'), octave: 'A__',
    run: (rt) => withFiles(rt, { 'a.csv': '1,2,3\n4,5,6\n7,8,9\n' }, () => rt.callFunction('csvread', ['a.csv'])[0]) },
  { id: 'io-csvread-offset', tier: 'IO', setup: octFile('1,2,3\\n4,5,6\\n7,8,9\\n', 'A__ = csvread(f__, 1, 1);'), octave: 'A__',
    run: (rt) => withFiles(rt, { 'a.csv': '1,2,3\n4,5,6\n7,8,9\n' }, () => rt.callFunction('csvread', ['a.csv', 1, 1])[0]) },
  { id: 'io-csvread-empty-field', tier: 'IO', setup: octFile('1,,3\\n4,5,\\n', 'A__ = csvread(f__);'), octave: 'A__', // campo vazio -> 0 (Octave)
    run: (rt) => withFiles(rt, { 'a.csv': '1,,3\n4,5,\n' }, () => rt.callFunction('csvread', ['a.csv'])[0]) },
  { id: 'io-dlmread-delim', tier: 'IO', setup: octFile('1;2;3\\n4;5;6\\n', "A__ = dlmread(f__, ';');"), octave: 'A__',
    run: (rt) => withFiles(rt, { 'a.txt': '1;2;3\n4;5;6\n' }, () => rt.callFunction('dlmread', ['a.txt', ';'])[0]) },
  { id: 'io-dlmread-delim-offset', tier: 'IO', setup: octFile('1;2;3\\n4;5;6\\n7;8;9\\n', "A__ = dlmread(f__, ';', 1, 1);"), octave: 'A__',
    run: (rt) => withFiles(rt, { 'a.txt': '1;2;3\n4;5;6\n7;8;9\n' }, () => rt.callFunction('dlmread', ['a.txt', ';', 1, 1])[0]) },
  // Precisão padrão do csvwrite: o MATLAB grava no máximo 5 algarismos significativos (o EEVL Scripts segue o MATLAB); o Octave
  // grava com precisão completa (%.16g). Por isso o caso usa valores com até 5 algarismos, iguais nos dois; os 5 algarismos
  // do EEVL Scripts são cobertos por tests/script-fileio.test.mjs.
  { id: 'io-csvwrite-text', tier: 'IO', setup: octWrite('csvwrite(f__, [1.5 2; 3 4.25]);'), octave: 't__',
    run: (rt) => withFiles(rt, {}, () => rt.callFunction('csvwrite', ['a.csv', M(rt, [[1.5, 2], [3, 4.25]])]), 'a.csv') },
  { id: 'io-dlmwrite-precision', tier: 'IO', setup: octWrite("dlmwrite(f__, [pi 2*pi; 1/3 100], 'delimiter', ';', 'precision', 3);"), octave: 't__',
    run: (rt) => withFiles(rt, {}, () => rt.callFunction('dlmwrite', ['a.txt', M(rt, [[Math.PI, 2 * Math.PI], [1 / 3, 100]]), 'delimiter', ';', 'precision', 3]), 'a.txt') },
];
