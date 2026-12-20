// Formas de uso das funções do Function Registry, para a ajuda do EEVL Scripts (help.html e comando `help`).
// Módulo ESM puro, sem DOM. Os dados ficam FORA de registry.js de propósito (o registro cresce em outras
// branches); o teste tests/script-help-forms.test.mjs confere este arquivo contra o registro.
//
// Regras:
//  - `HELP_FORMS[nome]` = { cat, forms: [{call, text, throws?}], related? }. `call` é código do EEVL Scripts
//    (uma ou mais instruções), `text` uma frase curta em pt-BR no tom do `doc` do registro.
//  - Toda função registrada precisa de pelo menos uma forma. Função acrescentada ao registro depois deste
//    arquivo faz o teste falhar até ganhar formas: isso é PROPOSITAL (a ajuda não pode ficar defasada).
//    Os nomes alternativos (aliases) não têm entrada própria: aparecem como formas da função principal.
//  - Cada forma é executada pelo teste, depois de HELP_PRELUDE; só `throws: true` (formas que existem para
//    interromper o script, como error) pode terminar em erro. Não documente o que não funciona.
//  - Os textos estão só em pt-BR por enquanto (não há tradução revisada); a interface da ajuda é trilíngue.
//  - Nomes como A, x, G nas formas representam variáveis do usuário; HELP_PRELUDE mostra os valores usados nos
//    testes e na página de ajuda ("variáveis dos exemplos").

/** Categorias, na ordem de exibição. Os títulos traduzidos estão em locales.json (helpCat_<id>). */
export const CATEGORIES = ['construction', 'constants', 'elementary', 'reductions', 'statistics', 'logic', 'linalg',
  'polynomials', 'signals', 'solvers', 'control', 'graphics', 'text', 'files', 'env'];

/** Variáveis dos exemplos (script do EEVL Scripts). Valem para todas as formas, no teste e na página. */
export const HELP_PRELUDE = `n = 3; m = 2; k = 1; N = 8; dim = 2; a = 0; b = 1; Ts = 0.1; tol = 1e-6;
x = [3 1 4 1 5]; y = [2 7 1 8 2]; z = 2 + 3i; S = [2 1 7]; mu = [2 1];
t = 0:0.1:1; u = sin(2*pi*t); w = [0.1 1 10 100];
A = [4 2; 2 3]; B = [0; 1]; C = [1 0]; D = 0; Q = eye(2); R = 1; Gw = eye(2); QN = eye(2); RN = 1; x0 = [1; 0];
tp = 0:1e-4:0.4; vp = 100*sin(2*pi*60*tp); ip = 10*sin(2*pi*60*tp - pi/6);
p = [1 -3 2]; q = [1 1]; r = [1 2]; c = 5; zi = 0; phi = [0 3 6 9]; cutoff = pi;
X = [0 1; 2 0]; P = [1 0; 0 1; 0 0]; Nc = [0; 0]; num = [1 1]; den = [1 -0.5];
G = tf(10, [1 2 10]); Gc = tf(2, [1 1]); L = tf(5, [1 3 3 1]); Gd = c2d(G, Ts); Gss = ss(G);
`;

const T = (call, text, throws) => (throws ? { call, text, throws: true } : { call, text });
const HELP_FORMS = Object.create(null);
function def(cat, name, forms, related) {
  HELP_FORMS[name] = { cat, forms: forms.map(([c, t, th]) => T(c, t, th)) };
  if (related) HELP_FORMS[name].related = related;
}

// ---- construção e forma -------------------------------------------------------------------------
def('construction', 'zeros', [
  ['A = zeros(n)', 'matriz n×n de zeros'],
  ['A = zeros(m, n)', 'matriz m×n de zeros'],
  ['A = zeros([m n])', 'as dimensões vêm de um vetor [m n]'],
  ['A = zeros(size(B))', 'mesmo tamanho de outra matriz'],
]);
def('construction', 'ones', [
  ['A = ones(n)', 'matriz n×n de uns'],
  ['A = ones(m, n)', 'matriz m×n de uns'],
  ['A = ones([m n])', 'as dimensões vêm de um vetor [m n]'],
]);
def('construction', 'eye', [
  ['I = eye(n)', 'matriz identidade n×n'],
  ['I = eye(m, n)', 'identidade m×n (uns na diagonal principal)'],
  ['I = eye([m n])', 'as dimensões vêm de um vetor [m n]'],
]);
def('construction', 'size', [
  ['s = size(A)', 'vetor linha [linhas colunas]'],
  ['d = size(A, k)', 'tamanho na dimensão k (1 = linhas, 2 = colunas)'],
  ['[r, c] = size(A)', 'linhas e colunas em variáveis separadas'],
]);
def('construction', 'numel', [['n = numel(A)', 'número de elementos (linhas × colunas)']]);
def('construction', 'length', [['n = length(x)', 'maior dimensão (0 se o valor é vazio)']]);
def('construction', 'isempty', [['flag = isempty(A)', 'verdadeiro se o valor não tem elementos']]);
def('construction', 'linspace', [
  ['v = linspace(a, b)', '100 pontos igualmente espaçados de a até b'],
  ['v = linspace(a, b, n)', 'n pontos igualmente espaçados de a até b'],
]);
def('construction', 'logspace', [
  ['v = logspace(a, b)', '50 pontos espaçados logaritmicamente de 10^a até 10^b'],
  ['v = logspace(a, b, n)', 'n pontos de 10^a até 10^b'],
]);
def('construction', 'repmat', [
  ['R = repmat(A, m, n)', 'repete A em m linhas e n colunas de blocos'],
  ['R = repmat(A, [m n])', 'as repetições vêm de um vetor [m n]'],
  ['R = repmat(A, n)', 'repete A n vezes nas duas direções'],
]);
def('construction', 'meshgrid', [
  ['[X, Y] = meshgrid(x, y)', 'X repete x nas linhas e Y repete y nas colunas'],
  ['[X, Y] = meshgrid(x)', 'grade quadrada, com y = x'],
]);
def('construction', 'reshape', [
  ['R = reshape(1:6, m, n)', 'reorganiza os elementos (por colunas) em m×n'],
  ['R = reshape(1:6, [m n])', 'as dimensões vêm de um vetor [m n]'],
  ['R = reshape(1:6, [], 2)', 'um [] no lugar de uma dimensão a deixa ser calculada'],
]);
def('construction', 'diag', [
  ['D = diag(x)', 'matriz diagonal com o vetor x na diagonal principal'],
  ['D = diag(x, k)', 'vetor na k-ésima diagonal (k > 0 acima, k < 0 abaixo)'],
  ['d = diag(A)', 'extrai a diagonal principal de uma matriz, como coluna'],
]);
def('construction', 'horzcat', [
  ['H = horzcat(A, B)', 'concatena lado a lado; o mesmo que [A, B]'],
  ['H = horzcat(A, B, A)', 'aceita qualquer número de argumentos'],
]);
def('construction', 'vertcat', [
  ['V = vertcat(A, A)', 'empilha em linhas; o mesmo que [A; A]'],
  ['V = vertcat(A, A, A)', 'aceita qualquer número de argumentos'],
]);
def('construction', 'cat', [
  ['V = cat(1, A, A)', 'dim = 1: empilha verticalmente'],
  ['H = cat(2, A, B)', 'dim = 2: concatena lado a lado'],
]);
def('construction', 'fliplr', [['F = fliplr(A)', 'inverte a ordem das colunas (espelho esquerda-direita)']]);
def('construction', 'flipud', [['F = flipud(A)', 'inverte a ordem das linhas (espelho cima-baixo)']]);
def('construction', 'circshift', [
  ['S = circshift(x, k)', 'desloca circularmente k posições (primeira dimensão não singleton)'],
  ['S = circshift(A, k, dim)', 'desloca k posições ao longo da dimensão dim'],
  ['S = circshift(A, [1 1])', 'desloca [linhas colunas] ao mesmo tempo'],
]);
def('construction', 'tril', [
  ['T = tril(A)', 'parte triangular inferior (zera acima da diagonal)'],
  ['T = tril(A, k)', 'zera acima da k-ésima diagonal (k > 0 inclui diagonais acima da principal)'],
]);
def('construction', 'triu', [
  ['T = triu(A)', 'parte triangular superior (zera abaixo da diagonal)'],
  ['T = triu(A, k)', 'zera abaixo da k-ésima diagonal (k < 0 inclui diagonais abaixo da principal)'],
]);
def('construction', 'kron', [
  ['K = kron(A, B)', 'produto de Kronecker de duas matrizes'],
  ['K = kron(A, B, A)', 'produto de Kronecker de três ou mais matrizes'],
]);

// ---- constantes e números aleatórios ------------------------------------------------------------
def('constants', 'pi', [
  ['y = 2*pi', 'a constante π = 3,14159...'],
  ['P = pi(m, n)', 'matriz m×n de π'],
]);
def('constants', 'π', [
  ['y = 2*π', 'o mesmo que pi; não pode ser reatribuída'],
  ['P = π(m, n)', 'matriz m×n de π'],
]);
def('constants', 'Inf', [
  ['y = Inf', 'infinito'],
  ['A = Inf(m, n)', 'matriz m×n de Inf'],
  ['y = inf', 'nome alternativo, em minúsculas'],
]);
def('constants', 'NaN', [
  ['y = NaN', 'Not-a-Number'],
  ['A = NaN(m, n)', 'matriz m×n de NaN'],
  ['y = nan', 'nome alternativo, em minúsculas'],
]);
def('constants', 'true', [
  ['flag = true', 'lógico verdadeiro'],
  ['A = true(m, n)', 'matriz lógica m×n de verdadeiros'],
]);
def('constants', 'false', [
  ['flag = false', 'lógico falso'],
  ['A = false(m, n)', 'matriz lógica m×n de falsos'],
]);
def('constants', 'i', [['y = 3 + 4*i', 'unidade imaginária 0+1i']]);
def('constants', 'j', [['y = 3 + 4*j', 'unidade imaginária 0+1i (convenção da engenharia elétrica)']]);
def('constants', 'eps', [
  ['e = eps', 'precisão relativa do double: 2^-52'],
  ['e = eps(x)', 'espaçamento entre x e o próximo double'],
]);
def('constants', 'intmax', [
  ['v = intmax', 'maior inteiro de 32 bits com sinal, como double'],
  ["v = intmax('int16')", 'maior inteiro da classe: int8, int16, int32, uint8, uint16 ou uint32'],
]);
def('constants', 'realmax', [['v = realmax', 'maior double finito (1,7977e+308)']]);
def('constants', 'realmin', [['v = realmin', 'menor double normalizado positivo (2,2251e-308)']]);
def('constants', 'flintmax', [['v = flintmax', 'maior inteiro consecutivo exato em double (2^53)']]);
def('constants', 'rand', [
  ['r = rand', 'um número pseudoaleatório uniforme em (0,1)'],
  ['A = rand(n)', 'matriz n×n'],
  ['A = rand(m, n)', 'matriz m×n'],
  ['A = rand([m n])', 'as dimensões vêm de um vetor [m n]'],
]);
def('constants', 'randn', [
  ['r = randn', 'um número pseudoaleatório normal (média 0, desvio 1)'],
  ['A = randn(n)', 'matriz n×n'],
  ['A = randn(m, n)', 'matriz m×n'],
  ['A = randn([m n])', 'as dimensões vêm de um vetor [m n]'],
]);
def('constants', 'randi', [
  ['r = randi(10)', 'inteiro aleatório de 1 a 10'],
  ['A = randi(10, m, n)', 'matriz m×n de inteiros de 1 a 10'],
  ['A = randi([5 10], m, n)', 'matriz m×n de inteiros de 5 a 10'],
  ['A = randi(10, [m n])', 'as dimensões vêm de um vetor [m n]'],
]);
def('constants', 'randperm', [
  ['p = randperm(n)', 'permutação aleatória de 1..n, em linha (mesmo gerador de rand; rng a reproduz)'],
  ['p = randperm(n, k)', 'k valores distintos sorteados de 1..n, sem repetição'],
]);
def('constants', 'rng', [
  ['rng(42)', 'reinicia o gerador com a semente 42 (sequência reproduzível)'],
  ["rng('default')", 'volta à semente padrão (0)'],
  ["rng('shuffle')", 'semente variável, a partir do relógio'],
  ['s = rng', 'devolve a semente atual'],
]);

// ---- funções elementares ------------------------------------------------------------------------
const one = (cat, name, call, text, related) => def(cat, name, [[call, text]], related);
one('elementary', 'abs', 'y = abs(x)', 'valor absoluto elemento a elemento (módulo, se complexo); sempre real');
def('elementary', 'sqrt', [
  ['y = sqrt(x)', 'raiz quadrada elemento a elemento; real negativo é erro'],
  ['y = sqrt(z)', 'com entrada complexa, devolve complexo'],
  ['y = realsqrt(x)', 'nome alternativo (alias) de sqrt'],
]);
one('elementary', 'complexsqrt', 'y = complexsqrt(x)', 'raiz quadrada com resultado sempre complexo; aceita real negativo');
def('elementary', 'exp', [
  ['y = exp(x)', 'exponencial elemento a elemento'],
  ["s = tf('s'); Gt = exp(-0.5*s)*G", 'com s = tf(\'s\'), exp(-T*s) é o atraso puro de T segundos'],
]);
def('elementary', 'log', [
  ['y = log(x)', 'logaritmo natural; real negativo é erro, log(0) = -Inf'],
  ['y = reallog(x)', 'nome alternativo (alias) de log'],
]);
one('elementary', 'complexlog', 'y = complexlog(x)', 'logaritmo natural com resultado sempre complexo; aceita real negativo');
def('elementary', 'power', [
  ['y = power(x, y)', 'potência elemento a elemento, como x.^y; base negativa com expoente não inteiro é erro'],
  ['y = realpow(x, y)', 'nome alternativo (alias) de power'],
]);
def('elementary', 'complexpower', [
  ['y = complexpower(-8, 1/3)', 'potência elemento a elemento com resultado sempre complexo'],
  ['y = complexpow(-8, 1/3)', 'nome alternativo (alias) de complexpower'],
]);
one('elementary', 'sin', 'y = sin(x)', 'seno elemento a elemento, x em radianos');
one('elementary', 'cos', 'y = cos(x)', 'cosseno elemento a elemento, x em radianos');
one('elementary', 'tan', 'y = tan(x)', 'tangente elemento a elemento, x em radianos');
one('elementary', 'asin', 'y = asin(0.5)', 'arco seno; real com |x| > 1 é erro (use complexasin)');
one('elementary', 'acos', 'y = acos(0.5)', 'arco cosseno; real com |x| > 1 é erro (use complexacos)');
one('elementary', 'atan', 'y = atan(x)', 'arco tangente, em (-π/2, π/2)');
one('elementary', 'atan2', 'y = atan2(y, x)', 'arco tangente de quatro quadrantes, em [-π, π]; só reais, com broadcasting');
one('elementary', 'sinh', 'y = sinh(x)', 'seno hiperbólico');
one('elementary', 'cosh', 'y = cosh(x)', 'cosseno hiperbólico');
one('elementary', 'tanh', 'y = tanh(x)', 'tangente hiperbólica');
one('elementary', 'asinh', 'y = asinh(x)', 'arco seno hiperbólico');
one('elementary', 'acosh', 'y = acosh(x)', 'arco cosseno hiperbólico; real menor que 1 é erro (use complexacosh)');
one('elementary', 'atanh', 'y = atanh(0.5)', 'arco tangente hiperbólica; real com |x| > 1 é erro (use complexatanh)');
one('elementary', 'log10', 'y = log10(x)', 'logaritmo decimal; real negativo é erro (use complexlog10)');
def('elementary', 'log2', [
  ['y = log2(x)', 'logaritmo na base 2; real negativo é erro (use complexlog2)'],
  ['[f, e] = log2(x)', 'decompõe x = f·2^e, com |f| em [0,5, 1)'],
]);
one('elementary', 'complexasin', 'y = complexasin(2)', 'arco seno com resultado sempre complexo');
one('elementary', 'complexacos', 'y = complexacos(2)', 'arco cosseno com resultado sempre complexo');
one('elementary', 'complexacosh', 'y = complexacosh(0)', 'arco cosseno hiperbólico com resultado sempre complexo');
one('elementary', 'complexatanh', 'y = complexatanh(2)', 'arco tangente hiperbólica com resultado sempre complexo');
one('elementary', 'complexlog10', 'y = complexlog10(-100)', 'logaritmo decimal com resultado sempre complexo');
one('elementary', 'complexlog2', 'y = complexlog2(-8)', 'logaritmo na base 2 com resultado sempre complexo');
one('elementary', 'real', 'y = real(z)', 'parte real');
one('elementary', 'imag', 'y = imag(z)', 'parte imaginária');
one('elementary', 'conj', 'y = conj(z)', 'complexo conjugado');
one('elementary', 'angle', 'y = angle(z)', 'argumento em radianos, em (-π, π]');
one('elementary', 'round', 'y = round(x)', 'arredonda para o inteiro mais próximo; metades se afastam de zero');
one('elementary', 'floor', 'y = floor(x)', 'arredonda em direção a -Inf');
one('elementary', 'ceil', 'y = ceil(x)', 'arredonda em direção a +Inf');
one('elementary', 'fix', 'y = fix(x)', 'arredonda em direção a zero');
one('elementary', 'sign', 'y = sign(x)', 'sinal: -1, 0 ou 1; para complexo, z./abs(z)');
one('elementary', 'mod', 'r = mod(x, m)', 'resto da divisão com o sinal do divisor; mod(x, 0) = x');
one('elementary', 'rem', 'r = rem(x, m)', 'resto da divisão com o sinal do dividendo; rem(x, 0) = NaN');
def('elementary', 'idivide', [
  ['q = idivide(a, b)', 'quociente inteiro de a por b, truncado em direção a zero (opção padrão \'fix\'); a e b inteiros'],
  ["q = idivide(a, b, 'floor')", "opt (aqui 'floor'): 'fix' (para zero), 'floor' (-Inf), 'ceil' (+Inf) ou 'round' (mais próximo, metades se afastam de zero); b = 0 é erro"],
]);
one('elementary', 'hypot', 'h = hypot(x, y)', 'hipotenusa sqrt(x^2 + y^2) sem estouro intermediário; sempre real');
one('elementary', 'nthroot', 'r = nthroot(x, n)', 'raiz n-ésima real; x negativo exige n inteiro ímpar');

// ---- reduções, ordenação e estatística ----------------------------------------------------------
def('reductions', 'sum', [
  ['s = sum(A)', 'soma por coluna (de um vetor, a soma total)'],
  ['s = sum(A, dim)', 'soma ao longo da dimensão dim (2 = por linha)'],
]);
def('reductions', 'prod', [
  ['p = prod(A)', 'produto por coluna (de um vetor, o produto total)'],
  ['p = prod(A, dim)', 'produto ao longo da dimensão dim'],
]);
def('reductions', 'mean', [
  ['m = mean(A)', 'média por coluna (de um vetor, a média total)'],
  ['m = mean(A, dim)', 'média ao longo da dimensão dim'],
]);
def('reductions', 'max', [
  ['m = max(A)', 'máximo por coluna (NaN é ignorado)'],
  ['[m, i] = max(A)', 'máximo e o índice onde ocorre'],
  ['m = max(A, [], dim)', 'máximo ao longo da dimensão dim'],
  ['[m, i] = max(A, [], dim)', 'máximo e índice ao longo da dimensão dim'],
  ['m = max(A, B)', 'máximo elemento a elemento entre duas matrizes (com broadcasting)'],
]);
def('reductions', 'min', [
  ['m = min(A)', 'mínimo por coluna (NaN é ignorado)'],
  ['[m, i] = min(A)', 'mínimo e o índice onde ocorre'],
  ['m = min(A, [], dim)', 'mínimo ao longo da dimensão dim'],
  ['[m, i] = min(A, [], dim)', 'mínimo e índice ao longo da dimensão dim'],
  ['m = min(A, B)', 'mínimo elemento a elemento entre duas matrizes (com broadcasting)'],
]);
def('reductions', 'cumsum', [
  ['c = cumsum(x)', 'soma acumulada por coluna'],
  ['c = cumsum(A, dim)', 'soma acumulada ao longo da dimensão dim'],
]);
def('reductions', 'cumprod', [
  ['c = cumprod(x)', 'produto acumulado por coluna'],
  ['c = cumprod(A, dim)', 'produto acumulado ao longo da dimensão dim'],
]);
def('reductions', 'sort', [
  ['s = sort(x)', 'ordem crescente (estável; NaN por último)'],
  ['s = sort(A, dim)', 'ordena ao longo da dimensão dim'],
  ["s = sort(x, 'descend')", 'ordem decrescente'],
  ["s = sort(A, dim, 'descend')", 'ordem decrescente ao longo da dimensão dim'],
  ['[s, idx] = sort(x)', 'valores ordenados e os índices originais'],
]);
def('reductions', 'unique', [
  ['c = unique(x)', 'valores sem repetição, em ordem crescente (cada NaN conta como distinto)'],
  ['[c, ia, ic] = unique(x)', 'também os índices: c = x(ia) e x(:) = c(ic); ia e ic são colunas'],
  ["[c, ia] = unique(x, 'last')", "ia aponta para a última ocorrência ('first', a primeira, é o padrão)"],
  ["c = unique(x, 'stable')", 'na ordem em que os valores aparecem, sem ordenar (não combina com "last")'],
]);
def('reductions', 'dot', [
  ['d = dot(x, y)', 'produto escalar (conjuga o primeiro argumento)'],
  ['d = dot(A, A, dim)', 'produto escalar ao longo da dimensão dim'],
]);
def('reductions', 'cross', [
  ['c = cross([1 0 0], [0 1 0])', 'produto vetorial de vetores com 3 elementos'],
  ['c = cross(P, P, 1)', 'ao longo da dimensão de tamanho 3 (aqui, as colunas de uma matriz 3×N)'],
]);
def('reductions', 'std', [
  ['s = std(x)', 'desvio-padrão por coluna (normalização N-1)'],
  ['s = std(x, 1)', 'normalização N (0 = N-1, 1 = N)'],
  ['s = std(A, 0, dim)', 'desvio-padrão ao longo da dimensão dim'],
  ['[s, m] = std(x)', 'desvio-padrão e média'],
]);
def('reductions', 'var', [
  ['v = var(x)', 'variância por coluna (normalização N-1)'],
  ['v = var(x, 1)', 'normalização N (0 = N-1, 1 = N)'],
  ['v = var(A, 0, dim)', 'variância ao longo da dimensão dim'],
  ['[v, m] = var(x)', 'variância e média'],
]);
def('reductions', 'median', [
  ['m = median(x)', 'mediana por coluna (NaN se propaga)'],
  ['m = median(A, dim)', 'mediana ao longo da dimensão dim'],
]);
def('reductions', 'mode', [
  ['m = mode(x)', 'valor mais frequente (o menor em caso de empate)'],
  ['[m, f] = mode(x)', 'valor mais frequente e sua frequência'],
  ['m = mode(A, dim)', 'valor mais frequente ao longo da dimensão dim'],
]);

// ---- estatística e probabilidade ----------------------------------------------------------------
// Convenções comuns: por coluna em matrizes (ao longo da primeira dimensão não singleton), `dim` escolhe a dimensão; quantile, prctile,
// iqr, range, bounds, cummax e cummin ignoram NaN; skewness, kurtosis, mad, zscore, movmean, cov e corrcoef propagam NaN.
def('statistics', 'quantile', [
  ['q = quantile(x, 0.5)', 'quantil por coluna (método do MATLAB/Octave: interpolação linear entre os pontos médios das posições); NaN é ignorado'],
  ['q = quantile(x, [0.25 0.5 0.75])', 'vários quantis de uma vez: o resultado tem uma posição por probabilidade'],
  ['q = quantile(A, [0.1 0.9], dim)', 'quantis ao longo da dimensão dim'],
]);
def('statistics', 'prctile', [
  ['q = prctile(x, 50)', 'percentil (p em 0 a 100) por coluna; NaN é ignorado'],
  ['q = prctile(x, [25 50 75])', 'vários percentis de uma vez'],
  ['q = prctile(A, [10 90], dim)', 'percentis ao longo da dimensão dim'],
]);
def('statistics', 'iqr', [
  ['r = iqr(x)', 'intervalo interquartil (quantil 0,75 menos quantil 0,25) por coluna'],
  ['r = iqr(A, dim)', 'ao longo da dimensão dim'],
]);
def('statistics', 'range', [
  ['r = range(x)', 'máximo menos mínimo por coluna (NaN é ignorado)'],
  ['r = range(A, dim)', 'ao longo da dimensão dim'],
]);
def('statistics', 'bounds', [
  ['[s, l] = bounds(x)', 'menor e maior valor por coluna (NaN é ignorado)'],
  ['[s, l] = bounds(A, dim)', 'menor e maior valor ao longo da dimensão dim'],
]);
def('statistics', 'skewness', [
  ['g = skewness(x)', 'assimetria por coluna (momentos amostrais sem correção de viés); NaN se propaga; dado constante dá NaN'],
  ['g = skewness(x, 0)', 'com correção de viés (exige mais de 2 amostras)'],
  ['g = skewness(A, 1, dim)', 'assimetria ao longo da dimensão dim'],
]);
def('statistics', 'kurtosis', [
  ['k = kurtosis(x)', 'curtose por coluna (a normal tem 3), sem correção de viés; NaN se propaga; dado constante dá NaN'],
  ['k = kurtosis(x, 0)', 'com correção de viés (exige mais de 3 amostras)'],
  ['k = kurtosis(A, 1, dim)', 'curtose ao longo da dimensão dim'],
]);
def('statistics', 'mad', [
  ['d = mad(x)', 'desvio absoluto médio, mean(abs(x - mean(x))), por coluna'],
  ['d = mad(x, 1)', 'desvio absoluto mediano, median(abs(x - median(x)))'],
  ['d = mad(A, 0, dim)', 'ao longo da dimensão dim'],
]);
def('statistics', 'zscore', [
  ['z = zscore(x)', '(x - média)/desvio por coluna (desvio com N-1); desvio nulo divide por 1'],
  ['[z, mu, sigma] = zscore(x)', 'também a média e o desvio usados'],
  ['z = zscore(A, 1, dim)', 'normaliza com N (flag 1) ao longo da dimensão dim'],
]);
def('statistics', 'cummax', [
  ['c = cummax(x)', 'máximo acumulado por coluna (NaN é ignorado)'],
  ['[c, i] = cummax(A, dim)', 'máximo acumulado ao longo da dimensão dim, com o índice onde o máximo foi atingido'],
]);
def('statistics', 'cummin', [
  ['c = cummin(x)', 'mínimo acumulado por coluna (NaN é ignorado)'],
  ['[c, i] = cummin(A, dim)', 'mínimo acumulado ao longo da dimensão dim, com o índice onde o mínimo foi atingido'],
]);
def('statistics', 'movmean', [
  ['m = movmean(x, 3)', 'média móvel centrada de janela 3 (janelas pares: uma amostra a mais antes); nas pontas a janela é truncada'],
  ['m = movmean(x, [2 0])', 'janela com 2 amostras antes e 0 depois (só o passado)'],
  ['m = movmean(A, 2, dim)', 'ao longo da dimensão dim'],
]);
def('statistics', 'cov', [
  ['c = cov(x)', 'variância de um vetor (N-1); para matriz, a matriz de covariância das colunas'],
  ['c = cov(x, y)', 'matriz 2×2 de covariância de x(:) e y(:)'],
  ['c = cov(x, 1)', 'normalização N (0 = N-1, 1 = N)'],
  ['c = cov(x, y, 1)', 'x e y com normalização N'],
]);
def('statistics', 'corrcoef', [
  ['r = corrcoef(x, y)', 'matriz 2×2 de correlação de Pearson entre x(:) e y(:)'],
  ['r = corrcoef(A)', 'matriz de correlação das colunas'],
]);
def('statistics', 'histcounts', [
  ['[n, e] = histcounts(x, 4)', 'contagens em 4 classes iguais entre o mínimo e o máximo; e são as bordas; NaN é ignorado'],
  ['n = histcounts(x, [0 2 4 6])', 'contagens nas classes dadas por bordas crescentes ([e_k, e_k+1), a última fechada)'],
]);
def('statistics', 'hist', [
  ['[c, xc] = hist(x, 4)', 'contagens e centros de 4 classes igualmente espaçadas (com saída não desenha)'],
  ['hist(x, 4)', 'sem saída, desenha o histograma em barras'],
  ['[c, xc] = hist(x)', '10 classes por padrão'],
  ['c = hist(x, [1 3 5])', 'contagens por centros dados (as classes se separam nos pontos médios)'],
]);
def('statistics', 'erf', [['y = erf(x)', 'função erro elemento a elemento (reais)']]);
def('statistics', 'erfc', [['y = erfc(x)', 'função erro complementar, 1 - erf(x), sem perda de dígitos para x grande']]);
def('statistics', 'erfinv', [['x = erfinv(0.5)', 'inversa de erf, para y em [-1, 1] (±1 dá ±Inf; fora do intervalo, NaN)']]);
def('statistics', 'erfcinv', [['x = erfcinv(0.5)', 'inversa de erfc, para y em [0, 2] (0 dá Inf; 2 dá -Inf; fora do intervalo, NaN)']]);
def('statistics', 'normpdf', [
  ['f = normpdf(x)', 'densidade da normal padrão (média 0, desvio 1)'],
  ['f = normpdf(x, 2, 0.5)', 'densidade com média mu e desvio sigma (sigma <= 0 dá NaN); x, mu e sigma com broadcasting'],
]);
def('statistics', 'normcdf', [
  ['F = normcdf(x)', 'distribuição acumulada da normal padrão'],
  ['F = normcdf(x, 2, 0.5)', 'com média mu e desvio sigma (sigma <= 0 dá NaN)'],
]);
def('statistics', 'norminv', [
  ['x = norminv(0.975)', 'inversa da normal padrão (quantil de probabilidade 0,975)'],
  ['x = norminv(0.9, 2, 0.5)', 'inversa com média mu e desvio sigma; p fora de [0, 1] dá NaN'],
]);
def('statistics', 'gamma', [['g = gamma(x)', 'função gama; gamma(n + 1) = n! (exato até 170!); polos 0, -1, -2... dão Inf; x > 171,6 dá Inf']]);
def('statistics', 'gammaln', [['g = gammaln(x)', 'logaritmo de gamma(x) para x >= 0, sem estouro para x grande']]);
def('statistics', 'beta', [['b = beta(2, 3)', 'função beta gamma(z)gamma(w)/gamma(z + w), z e w >= 0, com broadcasting']]);
def('statistics', 'betaln', [['b = betaln(2, 3)', 'logaritmo da função beta, z e w >= 0']]);
def('statistics', 'factorial', [['f = factorial(5)', 'fatorial de inteiros não negativos, elemento a elemento; acima de 170 dá Inf']]);
def('statistics', 'nchoosek', [
  ['c = nchoosek(5, 2)', 'coeficiente binomial C(n, k), exato (arredondado uma só vez)'],
  ['C = nchoosek([10 20 30 40], 2)', 'todas as combinações de 2 elementos do vetor, uma por linha, em ordem lexicográfica'],
]);

// ---- lógica, predicados e comparação ------------------------------------------------------------
def('logic', 'find', [
  ['idx = find(X)', 'índices lineares dos elementos não nulos'],
  ['idx = find(X, n)', 'os n primeiros índices'],
  ["idx = find(X, n, 'last')", 'os n últimos índices'],
  ['[r, c] = find(X)', 'linha e coluna dos elementos não nulos'],
  ['[r, c, v] = find(X)', 'linha, coluna e valor dos elementos não nulos'],
]);
def('logic', 'any', [
  ['flag = any(X)', 'verdadeiro se algum elemento é não nulo (por coluna)'],
  ['flag = any(X, dim)', 'ao longo da dimensão dim'],
]);
def('logic', 'all', [
  ['flag = all(X)', 'verdadeiro se todos os elementos são não nulos (por coluna)'],
  ['flag = all(X, dim)', 'ao longo da dimensão dim'],
]);
one('logic', 'nnz', 'c = nnz(X)', 'número de elementos não nulos');
one('logic', 'isscalar', 'flag = isscalar(x)', 'verdadeiro se o valor tem exatamente um elemento (1×1)');
one('logic', 'isvector', 'flag = isvector(x)', 'verdadeiro para vetores linha 1×N ou coluna N×1');
one('logic', 'isrow', 'flag = isrow(x)', 'verdadeiro para vetor linha (1×N)');
one('logic', 'iscolumn', 'flag = iscolumn(x)', 'verdadeiro para vetor coluna (N×1)');
one('logic', 'ismatrix', 'flag = ismatrix(A)', 'verdadeiro para qualquer valor 2-D (todos, nesta versão)');
one('logic', 'islogical', 'flag = islogical(x)', 'verdadeiro se o valor é lógico');
one('logic', 'ischar', "flag = ischar('abc')", 'verdadeiro se o valor é texto (char)');
one('logic', 'isnumeric', 'flag = isnumeric(x)', 'verdadeiro se o valor é numérico (double); lógico e texto não são');
one('logic', 'isfloat', 'flag = isfloat(x)', 'verdadeiro se o valor é de ponto flutuante (double)');
one('logic', 'isreal', 'flag = isreal(x)', 'verdadeiro se o valor não é guardado como complexo');
one('logic', 'logical', 'flag = logical(x)', 'converte números em lógicos: diferente de zero vira verdadeiro; NaN é erro');
def('logic', 'complex', [
  ['c = complex(a, b)', 'monta a + bi a partir das partes real e imaginária'],
  ['c = complex(x)', 'torna complexo (parte imaginária zero) um valor real'],
]);
one('logic', 'isnan', 'flag = isnan(x)', 'verdadeiro onde há NaN, elemento a elemento');
one('logic', 'isinf', 'flag = isinf(x)', 'verdadeiro onde há Inf ou -Inf, elemento a elemento');
one('logic', 'isfinite', 'flag = isfinite(x)', 'verdadeiro onde o valor é finito (NaN e Inf dão falso)');
def('logic', 'isequal', [
  ['flag = isequal(A, B)', 'verdadeiro se os dois têm o mesmo tamanho e valores iguais'],
  ['flag = isequal(A, B, A)', 'aceita três ou mais argumentos'],
]);
def('construction', 'struct', [
  ["s = struct('Kp', 10, 'nome', 'PI')", 'estrutura 1×1 com os campos na ordem dada'],
  ['s = struct()', 'estrutura 1×1 sem campos'],
  ['cfg.Kp = 10; cfg.planta.tau = 0.5', 'atribuir por ponto cria a estrutura e os campos, também aninhados'],
  ['v(3).a = 1', 'array de estruturas 1×N: os elementos novos ficam com os campos vazios ([])'],
]);
one('construction', "table", "T = table([1;2], [3;4])", "Agrupa variáveis de mesma altura. Use table(L,C) ou table(L,C,'VariableNames',{'x','y'}). Consulte T.Properties.VariableNames e filtre com T(T.x>0,:).");
one('construction', "height", "n = height(table([1;2]))", "Número de linhas.");
one('construction', "width", "n = width(table([1 2]))", "Número de variáveis da tabela ou colunas da matriz.");
one('construction', "istable", "flag = istable(table(1))", "Verdadeiro se o valor é uma tabela.");
one('construction', 'cell', "c = cell(2, 3)", "célula 2×3 com [] em cada posição; guarde um valor com c{k} = valor");
one('logic', 'iscell', "flag = iscell({1, 'a'})", "verdadeiro se o valor é uma célula");
one('logic', 'iscellstr', "flag = iscellstr({'a', 'bc'})", "verdadeiro se toda posição da célula é texto");
one('construction', 'num2cell', "c = num2cell([1 2 3])", "cada elemento numa posição de uma célula da mesma forma");
one('construction', 'cell2mat', "A = cell2mat({1 2; 3 4})", "junta o conteúdo da célula numa matriz");
one('files', 'readtable', "writetable(table([1; 2], 'VariableNames', {'L'}), 'ensaios.csv'); T = readtable('ensaios.csv')", "lê uma tabela de texto delimitado; nomes da primeira linha, tipos dos campos");
one('files', 'writetable', "T = table([1; 2], 'VariableNames', {'L'}); writetable(T, 'ranking.csv')", "grava a tabela em texto delimitado, com os nomes na primeira linha");
one('files', 'table2struct', "S = table2struct(table([1; 2], {'a'; 'b'}))", "um registro por linha, num array de estruturas 1×N");
one('files', 'struct2table', "T = struct2table(struct('L', {1, 2}))", "uma linha por registro, com os nomes dos campos");
one('files', 'combinations', "Casos = combinations((1:3)*1e-3, [20 40]*1e3)", "todas as combinações, uma por linha; o último fator varia mais rápido");
one('files', 'sortrows', "B = sortrows(table([3; 1; 2], 'VariableNames', {'Perda_W'}), 'Perda_W')", "ordena as linhas pela variável, de forma estável");
one('files', 'head', "A = head((1:10)', 3)", "as primeiras k linhas (8 se omitido)");
one('files', 'tail', "A = tail((1:10)', 3)", "as últimas k linhas (8 se omitido)");
one('files', 'summary', "summary(table([1; 2; NaN]))", "imprime tamanho, tipo, mínimo, mediana, máximo e ausentes de cada variável");
one('files', 'groupsummary', "G = groupsummary(table([1; 1; 2], [10; 20; 30], 'VariableNames', {'g', 'x'}), 'g', 'mean', 'x')", "uma linha por grupo, com GroupCount e mean_x; NaN ignorado");
one('files', 'join', "C = join(table([2; 1], 'VariableNames', {'id'}), table([1; 2], [10; 20], 'VariableNames', {'id', 'v'}))", "as variáveis da direita pela chave, na ordem da esquerda");
one('files', 'rmmissing', "y = rmmissing([1 NaN 3])", "tira as linhas (ou elementos) com ausentes");
one('files', 'fillmissing', "y = fillmissing([1 NaN 3], 'linear')", "preenche os ausentes pelo método; EndValues decide as pontas");
one('files', 'timetable', "TT = timetable((0:0.1:0.3)', [1; 2; 3; 4])", "o tempo em segundos na primeira variável, Time");
one('files', 'table2timetable', "TT = table2timetable(table([0; 1], [5; 6], 'VariableNames', {'t', 'x'}))", "a primeira variável vira o tempo");
one('files', 'timetable2table', "T = timetable2table(timetable([0; 1], [5; 6]))", "tabela comum, com o tempo na primeira variável");
one('files', 'istimetable', "flag = istimetable(timetable(0, 1))", "verdadeiro para um timetable");
one('files', 'retime', "TT2 = retime(timetable([0; 1; 2], [0; 10; 20]), [0.5; 1.5], 'linear')", "outra base de tempo pelo método; NaN fora dos dados");
one('files', 'synchronize', "TT = synchronize(timetable([0; 1], [1; 2]), timetable([0.5; 1], [5; 6]))", "base comum (união dos tempos), sem interpolar por padrão");
one('logic', 'isstruct', "flag = isstruct(struct('a', 1))", 'verdadeiro se o valor é uma estrutura (ou um array de estruturas)');
one('logic', 'isfield', "flag = isfield(struct('a', 1), 'a')", 'verdadeiro se a estrutura tem o campo; falso se o valor não é estrutura');
def('control', 'simulate', [
  ["r = simulate('modelo.evlm')", 'simula o modelo .evlm da pasta aberta com os valores do texto; r tem t, signals, time, checks, passed, params e info'],
  ["r = simulate('modelo.evlm', 'N', 3)", 'parâmetros em pares nome, valor: o compilador confere tipo, limites e requisitos antes de simular'],
  ["cfg.N = 3; r = simulate('modelo.evlm', cfg)", 'os parâmetros numa estrutura, um campo por parâmetro'],
  ["r = simulate('modelo.evlm'); ok = r.passed", 'verdadeiro se todos os checks passaram ([] se o modelo não tem checks)'],
]);
def('control', 'validate', [
  ["ok = validate('modelo.evlm', 'N', 3)", 'confere o modelo com esses valores sem simular: verdadeiro se não há erro e o Fast Sim o simula'],
  ["[ok, problemas] = validate('modelo.evlm', 'N', 0)", 'problemas: array de estruturas com where, severity, code, line, col e message'],
]);
def('control', 'component', [
  ["Q = component('mosfet', 'Ron', 0.05)", 'descritor de um modelo do catálogo, com parâmetros internos em pares nome, valor'],
  ["L = component('#carga_rl', 'R', 2)", 'um submodelo do próprio arquivo .evlm (# no começo)'],
  ["F = component('rl.evlm')", 'o modelo principal de um arquivo .evlm da pasta aberta (rl.evlm#sub: um submodelo dele)'],
  ["pins.p = 'd'; Q = component('mosfet', 'pins', pins)", 'liga as portas da interface às portas do modelo de nomes diferentes'],
  ["Q = component('igbt', 'Vce0', 1.2); ok = ismodel(Q)", 'em simulate(arquivo, nome, Q) o descritor vai como valor do parâmetro de modelo; volta em r.params'],
]);
one('logic', 'ismodel', "flag = ismodel(component('resistor'))", 'verdadeiro se o valor é um descritor de modelo, como component monta');
def('logic', 'ismember', [
  ['flag = ismember(x, S)', 'verdadeiro onde o elemento de x está em S'],
  ['[flag, loc] = ismember(x, S)', 'também dá o menor índice em S (0 se ausente)'],
]);
one('logic', 'xor', 'flag = xor(A, B)', 'OU exclusivo elemento a elemento, com broadcasting');
one('logic', 'class', 'c = class(x)', 'classe do valor, como texto: "double", "logical", "char", "function_handle" ou "tf"/"zpk"/"ss"');

// ---- álgebra linear -----------------------------------------------------------------------------
one('linalg', 'det', 'd = det(A)', 'determinante de matriz quadrada');
one('linalg', 'inv', 'X = inv(A)', 'inversa de matriz quadrada; singular devolve Inf e avisa');
def('linalg', 'pinv', [
  ['X = pinv(A)', 'pseudoinversa de Moore–Penrose, pelo SVD'],
  ['X = pinv(A, tol)', 'descarta valores singulares menores ou iguais a tol'],
]);
def('linalg', 'rank', [
  ['r = rank(A)', 'posto numérico (valores singulares acima da tolerância padrão)'],
  ['r = rank(A, tol)', 'posto com a tolerância tol'],
]);
one('linalg', 'trace', 'tr = trace(A)', 'traço (soma da diagonal) de matriz quadrada');
def('linalg', 'norm', [
  ['n = norm(x)', 'norma 2 (euclidiana de um vetor, espectral de uma matriz)'],
  ['n = norm(x, 1)', 'norma 1'],
  ['n = norm(x, Inf)', 'norma infinito'],
  ["n = norm(A, 'fro')", 'norma de Frobenius'],
  ['n = norm(x, 3)', 'norma p de um vetor, com p > 0'],
]);
def('linalg', 'cond', [
  ['c = cond(A)', 'número de condição pela norma 2 (SVD)'],
  ['c = cond(A, 1)', 'norma 1 (matriz quadrada)'],
  ['c = cond(A, Inf)', 'norma infinito (matriz quadrada)'],
  ["c = cond(A, 'fro')", 'norma de Frobenius (matriz quadrada)'],
]);
def('linalg', 'lu', [
  ['[L, U, P] = lu(A)', 'decomposição P*A = L*U'],
  ['[L, U] = lu(A)', 'L já inclui a permutação (A = L*U)'],
  ['Y = lu(A)', 'devolve U + L - I numa só matriz'],
]);
def('linalg', 'qr', [
  ['[Q, R] = qr(A)', 'decomposição A = Q*R'],
  ['[Q, R] = qr(A, 0)', 'forma econômica'],
  ["[Q, R] = qr(A, 'econ')", 'forma econômica'],
  ['[Q, R, P] = qr(A)', 'com pivotamento de colunas (A*P = Q*R)'],
  ['R = qr(A)', 'só o fator R'],
]);
def('linalg', 'chol', [
  ['R = chol(A)', 'R superior com R\'*R = A (A simétrica definida positiva)'],
  ['[R, p] = chol(A)', 'não dá erro: p > 0 indica que A não é definida positiva'],
  ["L = chol(A, 'lower')", 'fator triangular inferior L com L*L\' = A'],
]);
def('linalg', 'svd', [
  ['s = svd(A)', 'valores singulares, em coluna'],
  ['[U, S, V] = svd(A)', 'decomposição U*S*V\' = A'],
  ["[U, S, V] = svd(A, 'econ')", 'forma econômica'],
  ['[U, S, V] = svd(A, 0)', 'forma econômica'],
]);
def('linalg', 'eig', [
  ['e = eig(A)', 'autovalores, em coluna (complexa)'],
  ['[V, D] = eig(A)', 'autovetores V e autovalores D, com A*V = V*D'],
]);
one('linalg', 'expm', 'E = expm(A)', 'exponencial de matriz quadrada');
one('linalg', 'logm', 'E = logm(A)', 'logaritmo principal de matriz; erro se o resultado real não existe');
one('linalg', 'sqrtm', 'E = sqrtm(A)', 'raiz quadrada principal de matriz; erro se a raiz real não existe');
one('linalg', 'null', 'Z = null(A)', 'base ortonormal do espaço nulo de A (pelo SVD)');
one('linalg', 'orth', 'O = orth(A)', 'base ortonormal da imagem de A (pelo SVD)');

// ---- polinômios (coeficientes da maior para a menor potência) -----------------------------------
one('polynomials', 'roots', 'r = roots(p)', 'raízes do polinômio p, em coluna complexa');
one('polynomials', 'poly', 'p = poly(r)', 'polinômio com as raízes de um vetor, ou polinômio característico de uma matriz quadrada real');
def('polynomials', 'polyval', [
  ['v = polyval(p, x)', 'valor do polinômio p em x, elemento a elemento'],
  ['v = polyval(p, x, [], mu)', 'usa a variável centrada e escalada (x - mu(1))/mu(2)'],
]);
one('polynomials', 'polyfit', 'p = polyfit(x, y, n)', 'ajuste polinomial de grau n por mínimos quadrados; devolve só os coeficientes');
def('polynomials', 'polyder', [
  ['d = polyder(p)', 'derivada do polinômio p'],
  ['d = polyder(p, q)', 'derivada do produto p*q'],
  ['[nd, dd] = polyder(p, q)', 'derivada do quociente p/q, em numerador e denominador'],
]);
def('polynomials', 'polyint', [
  ['P = polyint(p)', 'integral do polinômio p (constante de integração 0)'],
  ['P = polyint(p, c)', 'integral com constante de integração c'],
]);
def('polynomials', 'conv', [
  ['c = conv(p, q)', 'convolução de vetores (produto de polinômios)'],
  ["c = conv(p, q, 'same')", "parte central, do tamanho do primeiro argumento ('full' é o padrão)"],
  ["c = conv(p, q, 'valid')", 'só as amostras calculadas sem preenchimento com zeros'],
]);
one('polynomials', 'deconv', '[quo, remainder] = deconv(p, q)', 'divisão de polinômios: p = conv(q, quo) + remainder');
one('polynomials', 'residue', '[r, pol, k] = residue(num, den)', 'frações parciais de num(s)/den(s): resíduos, polos e termo direto');

// ---- sinais, transformadas e dados --------------------------------------------------------------
def('signals', 'fft', [
  ['X = fft(x)', 'transformada discreta de Fourier (por coluna); resultado complexo'],
  ['X = fft(x, N)', 'completa com zeros ou trunca para N pontos'],
  ['X = fft(A, N, dim)', 'ao longo da dimensão dim'],
]);
// ---- análise de sinais simulados (fn-analysis.js) -------------------------------------------------
def('signals', 'fftplot', [
  ['fftplot(t, u)', 'desenha o espectro de amplitude de um lado de u(t); passo não uniforme é reamostrado, com aviso'],
  ['fftplot(u, 10)', 'sinal já uniforme, com taxa de amostragem fs = 10 Hz'],
  ["fftplot(t, u, 'window', 'hann', 'fmax', 5)", "janela de Hann e faixa até 5 Hz (também 'rect', 'hamming', 'blackman')"],
  ["fftplot(t, u, 'scale', 'log')", "eixo da frequência em escala logarítmica (padrão 'linear'); a amplitude é sempre linear"],
  ["[f, A] = fftplot(t, u); plot(f, mag2db(A))", 'espectro em dB: a amplitude de fftplot é sempre linear, então converta com mag2db'],
  ["fftplot(t, u, 'tstart', 0.2, 'tend', 1)", 'só a janela de tempo escolhida (por exemplo, o regime permanente)'],
  ['[f, A, dc] = fftplot(t, u)', 'só calcula: frequências (Hz), amplitudes e componente DC (média)'],
], ['fft', 'thd', 'winstats', 'sigfreq', 'mag2db']);
def('signals', 'mag2db', [
  ['mag2db(m)', '20*log10(m), elemento a elemento; m >= 0 (mag2db(0) = -Inf)'],
  ['[f, A] = fftplot(t, u); plot(f, mag2db(A))', 'espectro em dB'],
], ['db2mag', 'fftplot', 'log10']);
def('signals', 'db2mag', [
  ['db2mag(-3)', '10^(d/20), elemento a elemento; inversa de mag2db'],
], ['mag2db', 'log10']);
def('signals', 'thd', [
  ['thd(t, u, 1, 5)', 'desenha as amplitudes dos harmônicos 1 a 5 de f1 = 1 Hz e escreve a tabela com a THD'],
  ['[p, A, dc] = thd(t, u, 1, 5)', 'p = THD em % (diverge do thd do MATLAB, que dá dB); A = amplitudes; dc = média'],
  ["p = thd(t, u, 1, 3, 'periods', 1)", 'só o último período inteiro'],
], ['fftplot', 'winstats']);
def('signals', 'rms', [
  ['rms(x)', 'valor eficaz sqrt(mean(abs(x).^2)) de um vetor, ou por coluna de uma matriz'],
], ['winstats', 'mean']);
def('signals', 'winstats', [
  ['[r, m, pp, xmax, xmin, xf] = winstats(t, u)', 'RMS, média, pico a pico, máximo, mínimo e valor final, integrando no tempo'],
  ["r = winstats(t, u, 'tstart', 0.2)", 'a partir de um instante (regime permanente)'],
  ["r = winstats(t, u, 'f', 1)", 'períodos inteiros de um sinal de 1 Hz, terminando em tend'],
  ["r = winstats(t, u, 'f', 1, 'periods', 1)", 'só o último período'],
], ['rms', 'fftplot', 'sigfreq']);
def('signals', 'pq', [
  ['P = pq(tp, vp, ip, 60)', 'potência ativa na última janela de 200 ms (12 ciclos em 60 Hz; 10 ciclos em 50 Hz)'],
  ['[P, Q, S, FP, cosphi] = pq(tp, vp, ip, 60)', 'FP = P/S (totais) e cosphi = P1/S1 (fundamental) são saídas distintas; Q = Q1 (IEEE 1459)'],
  ['[P, Q, S, FP, cosphi, P1, Q1, S1, N, PH, DI, DV, DH] = pq(tp, vp, ip, 60)', 'decomposição da IEEE 1459 (N = sqrt(S^2 - P^2))'],
  ["Q = pq(tp, vp, ip, 60, 'method', 'budeanu')", "Q de Budeanu (também 'fryze', que dá N, ou 'ieee1459', o padrão)"],
  ["P = pq(tp, vp, ip, 60, 'tend', 0.3, 'cycles', 6)", '6 ciclos terminando em 0,3 s, com no máximo hmax harmônicos (padrão 50)'],
  ['P = pq(tp, vp, ip, 0)', 'corrente contínua: P = média de v.*i, Q = 0'],
], ['thd', 'winstats', 'sigfreq']);
def('signals', 'sigfreq', [
  ['f = sigfreq(t, u)', 'frequência pelos cruzamentos ascendentes pela média'],
  ['[f, T] = sigfreq(t, u)', 'frequência e período'],
  ["f = sigfreq(t, u, 'method', 'fft')", 'pelo pico do espectro (janela de Hann)'],
], ['fftplot', 'winstats']);
def('signals', 'ifft', [
  ['x = ifft(X)', 'transformada inversa de Fourier (por coluna); resultado complexo'],
  ['x = ifft(X, N)', 'com N pontos'],
  ['x = ifft(X, N, dim)', 'ao longo da dimensão dim'],
]);
def('signals', 'fftshift', [
  ['S = fftshift(X)', 'move a componente de frequência zero para o centro'],
  ['S = fftshift(A, dim)', 'só ao longo da dimensão dim'],
]);
def('signals', 'ifftshift', [
  ['S = ifftshift(X)', 'inversa de fftshift'],
  ['S = ifftshift(A, dim)', 'só ao longo da dimensão dim'],
]);
def('signals', 'xcorr', [
  ['r = xcorr(x)', 'autocorrelação de um vetor, com atrasos de -(N-1) a N-1'],
  ['[r, lags] = xcorr(x, y)', 'correlação cruzada r(m) = soma de x(n+m)·conj(y(n)) e os atrasos (linha)'],
  ['r = xcorr(x, 2)', 'só os atrasos de -2 a 2 (um segundo argumento escalar é maxlag)'],
  ['r = xcorr(x, y, 2)', 'correlação cruzada com maxlag = 2'],
  ["r = xcorr(x, 'coeff')", "escala no fim: 'none' (padrão), 'biased', 'unbiased' ou 'coeff' (r(0) = 1)"],
]);
def('signals', 'freqz', [
  ['[h, wf] = freqz(num, den, 8)', 'resposta H(e^{jw}) = B/A de um filtro digital em 8 pontos de [0, π); colunas, h complexo'],
  ['h = freqz(num, den)', '512 pontos por padrão'],
  ['h = freqz(num)', 'filtro FIR: denominador 1'],
  ['h = freqz(num, den, [0 0.5 1 2])', 'em frequências dadas (rad/amostra, pelo menos 2)'],
  ['freqz(num, den)', 'sem saída, desenha módulo (dB) e fase (graus) no painel Figuras'],
]);
def('signals', 'filter', [
  ['y = filter(num, den, x)', 'filtro digital (forma direta II transposta) com estado inicial nulo'],
  ['[y, zf] = filter(num, den, x, zi)', 'usa o estado inicial zi e devolve o estado final'],
  ['[y, zf] = filter(num, den, x, [], dim)', 'ao longo da dimensão dim'],
]);
def('signals', 'butter', [
  ['[b, a] = butter(2, 0.2)', 'passa-baixas digital de Butterworth de ordem 2; Wn em (0, 1), normalizado pela frequência de Nyquist'],
  ["[b, a] = butter(3, 0.4, 'high')", 'passa-altas'],
  ['[b, a] = butter(2, [0.1 0.3])', 'passa-faixa (ordem 2·n = 4)'],
  ["[b, a] = butter(2, [0.1 0.3], 'stop')", 'rejeita-faixa'],
  ["[b, a] = butter(4, 1000, 's')", 'filtro analógico: Wn em rad/s, b e a em potências de s'],
]);
def('signals', 'filtfilt', [
  ['y = filtfilt(num, den, x)', 'filtragem de fase zero (para frente e para trás), com reflexão ímpar nas bordas; matriz: por coluna'],
]);
def('signals', 'unwrap', [
  ['f = unwrap(phi)', 'remove saltos de fase maiores que π (soma múltiplos de 2π)'],
  ['f = unwrap(phi, cutoff)', 'com outro limite de salto'],
  ['f = unwrap(phi, cutoff, dim)', 'ao longo da dimensão dim'],
]);
def('signals', 'hamming', [
  ['w = hamming(N)', 'janela de Hamming de N pontos (coluna, forma simétrica)'],
  ["w = hamming(N, 'periodic')", 'forma periódica'],
]);
def('signals', 'hann', [
  ['w = hann(N)', 'janela de Hann de N pontos (coluna, forma simétrica)'],
  ["w = hann(N, 'periodic')", 'forma periódica'],
]);
def('signals', 'blackman', [
  ['w = blackman(N)', 'janela de Blackman de N pontos (coluna, forma simétrica)'],
  ["w = blackman(N, 'periodic')", 'forma periódica'],
]);
def('signals', 'trapz', [
  ['q = trapz(y)', 'integral pelo método dos trapézios (espaçamento 1)'],
  ['q = trapz(t, u)', 'integral de u em função de t'],
  ['q = trapz(t, u, dim)', 'ao longo da dimensão dim'],
]);
def('signals', 'cumtrapz', [
  ['q = cumtrapz(y)', 'integral acumulada pelos trapézios (começa em 0)'],
  ['q = cumtrapz(t, u)', 'integral acumulada de u em função de t'],
  ['q = cumtrapz(t, u, dim)', 'ao longo da dimensão dim'],
]);
def('signals', 'diff', [
  ['d = diff(x)', 'diferenças entre elementos adjacentes'],
  ['d = diff(x, n)', 'diferença de ordem n'],
  ['d = diff(A, n, dim)', 'ao longo da dimensão dim'],
]);
def('signals', 'interp1', [
  ['yi = interp1(t, u, 0.55)', 'interpolação linear (padrão); fora do intervalo dá NaN'],
  ["yi = interp1(t, u, 0.55, 'nearest')", "outros métodos: 'nearest', 'previous', 'next' ou 'spline'"],
  ["yi = interp1(t, u, 1.5, 'linear', 'extrap')", 'extrapola fora do intervalo'],
  ["yi = interp1(t, u, 1.5, 'linear', 0)", 'um valor fixo fora do intervalo'],
]);

// ---- sinais e espectro básicos (fn-dsp.js) ------------------------------------------------------
def('signals', 'pow2db', [
  ['p = pow2db([1 100 0.5])', 'potência em dB: 10·log10(y); 0 dá -Inf (valor negativo é erro)'],
], ['db2pow', 'mag2db']);
def('signals', 'db2pow', [
  ['p = db2pow([0 10 -3])', 'potência a partir de dB: 10^(ydb/10)'],
], ['pow2db', 'db2mag']);
def('signals', 'sinc', [
  ['y = sinc(-3:0.5:3)', 'seno cardinal normalizado sin(πx)/(πx), com sinc(0) = 1'],
]);
def('signals', 'rectpuls', [
  ['y = rectpuls(t - 0.5, 0.4)', 'pulso retangular de largura 0,4 centrado em t = 0,5 (1 em -w/2 ≤ t < w/2)'],
  ['y = rectpuls(-1:0.25:1)', 'largura padrão 1'],
], ['tripuls', 'square']);
def('signals', 'tripuls', [
  ['y = tripuls(t - 0.5, 0.6)', 'pulso triangular simétrico de largura 0,6 centrado em t = 0,5'],
  ['y = tripuls(t - 0.5, 0.6, -1)', 'inclinação s em [-1, 1]: o pico fica em t = s·w/2 (aqui na borda esquerda)'],
], ['rectpuls']);
def('signals', 'square', [
  ['y = square(2*pi*3*t)', 'onda quadrada de período 2π (aqui 3 Hz), amplitude ±1'],
  ['y = square(2*pi*3*t, 25)', 'ciclo de trabalho de 25 %'],
], ['sawtooth']);
def('signals', 'sawtooth', [
  ['y = sawtooth(2*pi*2*t)', 'dente de serra de período 2π, de -1 a 1'],
  ['y = sawtooth(2*pi*2*t, 0.5)', 'onda triangular (width = 0,5)'],
], ['square']);
def('signals', 'chirp', [
  ['y = chirp(t, 0, 1, 10)', 'varredura linear de 0 Hz em t = 0 a 10 Hz em t = 1'],
  ["y = chirp(t, 1, 1, 10, 'logarithmic')", "frequência f0·β^t ('logarithmic', exige f0 e f1 > 0); também 'quadratic'"],
  ["y = chirp(t, 0, 1, 10, 'linear', 90)", 'fase inicial em graus (90° dá um seno)'],
]);
def('signals', 'upsample', [
  ['y = upsample([1 2 3], 3)', 'intercala n-1 zeros entre as amostras'],
  ['y = upsample([1 2 3], 3, 1)', 'com fase: as amostras começam na posição fase+1'],
], ['downsample']);
def('signals', 'downsample', [
  ['y = downsample(1:10, 3)', 'mantém uma amostra a cada n (não filtra antes)'],
  ['y = downsample(1:10, 3, 2)', 'com fase: x(fase+1:n:end)'],
], ['upsample', 'filter']);
def('signals', 'hilbert', [
  ['z = hilbert(u)', 'sinal analítico; imag(z) é a transformada de Hilbert de u'],
  ['e = abs(hilbert(u))', 'envoltória do sinal (e angle(z) dá a fase instantânea)'],
  ['z = hilbert(u, 16)', 'com 16 pontos de FFT'],
]);
def('signals', 'periodogram', [
  ['[pxx, f] = periodogram(u)', 'PSD de um lado; sem fs, f em rad/amostra; nfft padrão max(256, 2^nextpow2(N))'],
  ['[pxx, f] = periodogram(u, hann(length(u)), 64, 10)', 'com janela, nfft = 64 e fs = 10 Hz (f em Hz)'],
  ['[pxx, f] = periodogram(u, [], [], 10)', '[] mantém o padrão do argumento'],
], ['pwelch', 'fft']);
def('signals', 'pwelch', [
  ['[pxx, f] = pwelch(randn(1, 500))', 'Welch: 8 segmentos, janela de Hamming e 50 % de sobreposição'],
  ['[pxx, f] = pwelch(randn(1, 500), 64, 32, 128, 1000)', 'janela de Hamming de 64 pontos, sobreposição de 32, nfft = 128 e fs = 1000 Hz'],
], ['periodogram']);
def('signals', 'bandpower', [
  ['p = bandpower(u)', 'potência média mean(|x|²); por coluna em matrizes'],
]);
def('signals', 'qfunc', [
  ['p = qfunc([0 1 2 3])', 'função Q: probabilidade de uma normal padrão exceder x'],
], ['qfuncinv', 'erfc']);
def('signals', 'qfuncinv', [
  ['x = qfuncinv(1e-3)', 'inversa da função Q (NaN fora de [0, 1])'],
], ['qfunc', 'erfcinv']);

// ---- EDOs, raízes, integração e otimização -----------------------------------------------------
def('solvers', 'ode45', [
  ['[t, y] = ode45(@(t, y) -2*y, [0 1], 1)', 'resolve y\' = f(t, y) (Dormand–Prince 5(4), passo adaptativo)'],
  ['[t, y] = ode45(f, tspan, y0)', 'f(t, y) recebe t escalar e y coluna; y tem uma linha por instante', false],
  ['[t, y] = ode45(@(t, y) [y(2); -y(1)], [0 6], [1; 0])', 'sistema de equações: estado em coluna'],
  ['[t, y] = ode45(@(t, y) -2*y, [0 1], 1, "RelTol", 1e-8, "AbsTol", 1e-10)', 'opções em pares: "RelTol", "AbsTol", "InitialStep", "MaxStep", "Refine"'],
].filter((f) => f[2] !== false));
def('solvers', 'ode23', [
  ['[t, y] = ode23(@(t, y) -2*y, [0 1], 1)', 'resolve y\' = f(t, y) (Bogacki–Shampine 3(2), passo adaptativo)'],
  ['[t, y] = ode23(@(t, y) [y(2); -y(1)], [0 6], [1; 0])', 'sistema de equações: estado em coluna'],
  ['[t, y] = ode23(@(t, y) -2*y, [0 1], 1, "RelTol", 1e-6, "MaxStep", 0.1)', 'opções em pares: "RelTol", "AbsTol", "InitialStep", "MaxStep", "Refine"'],
]);
def('solvers', 'fzero', [
  ['x = fzero(@(x) cos(x) - x, 0.5)', 'raiz de f(x) = 0 a partir de um ponto inicial'],
  ['x = fzero(@(x) cos(x) - x, [0 1])', 'raiz num intervalo [a b] com mudança de sinal'],
  ['[x, fval, exitflag] = fzero(@(x) cos(x) - x, 0.5)', 'também devolve f(x) e o indicador de saída'],
  ['x = fzero(@(x) cos(x) - x, 0.5, "TolX", 1e-12)', 'opções em pares: "TolX", "MaxIter", "MaxFunEvals"'],
]);
def('solvers', 'fsolve', [
  ['x = fsolve(@(x) x.^2 - 2, 1)', 'resolve f(x) = 0 para uma incógnita a partir de x0'],
  ['x = fsolve(@(x) [x(1)^2 + x(2)^2 - 5; x(1) - x(2) - 1], [1.5; 0.5])', 'resolve um sistema não linear quadrado F(x) = 0; x mantém o formato de x0'],
  ['[x, fval, exitflag] = fsolve(@(x) [x(1)^2 + x(2)^2 - 5; x(1) - x(2) - 1], [1.5; 0.5])', 'também devolve F(x) final e o indicador de saída'],
  ['x = fsolve(@(x) [x(1)^2 - 4; x(2) - 3], [1; 0], "TolFun", 1e-10, "DiffType", "central", "LineSearch", 1)', 'opções em pares: "TolFun", "TolX", "MaxIter", "DiffType", "LineSearch", "Jacobian"'],
]);
def('solvers', 'integral', [
  ['q = integral(@(x) x.^2, 0, 1)', 'integral definida (Simpson adaptativo)'],
  ['[q, errbnd] = integral(@(x) x.^2, 0, 1)', 'também devolve uma estimativa do erro'],
  ['q = integral(@(x) exp(-x.^2), -Inf, Inf)', 'limites infinitos, se a função decai'],
  ['q = integral(@(x) x.^2, 0, 1, "AbsTol", 1e-12, "RelTol", 1e-10)', 'opções em pares: "AbsTol", "RelTol"'],
]);
def('solvers', 'fminsearch', [
  ['x = fminsearch(@(x) (x(1)-1)^2 + (x(2)-2)^2, [0 0])', 'mínimo local sem derivadas (Nelder–Mead), a partir de x0'],
  ['[x, fval, exitflag] = fminsearch(@(x) (x(1)-1)^2 + (x(2)-2)^2, [0 0])', 'também devolve o valor mínimo e o indicador de saída'],
  ['x = fminsearch(@(x) (x-3)^2, 0, "TolX", 1e-10, "MaxIter", 500)', 'opções em pares: "TolX", "TolFun", "MaxIter", "MaxFunEvals"'],
]);

def('solvers', 'fminbnd', [
  ['x = fminbnd(@(x) (x - 2).^2, 0, 5)', 'mínimo local num intervalo [x1, x2] (Brent: seção áurea e parábola); nunca avalia nos extremos'],
  ['[x, fval, exitflag] = fminbnd(@(x) (x - 2).^2, 0, 5)', 'também devolve o valor mínimo e o indicador de saída (1 convergiu, 0 limite)'],
  ['x = fminbnd(@(x) cos(x), 3, 4, "TolX", 1e-8, "MaxIter", 100)', 'opções em pares: "TolX" (padrão 1e-4), "MaxIter", "MaxFunEvals"'],
]);

// ---- sistemas de controle -----------------------------------------------------------------------
def('control', 'tf', [
  ['G = tf(num, den)', 'função de transferência contínua; coeficientes em ordem decrescente'],
  ['Gd = tf(num, den, Ts)', 'função de transferência discreta com período Ts'],
  ["s = tf('s'); G = 10/(s^2 + 2*s + 10)", "variável s para montar G com operadores"],
  ["zv = tf('z', Ts)", 'variável z (sistema discreto com período Ts)'],
  ['H = tf(Gss)', 'converte um sistema zpk ou ss em tf'],
  ["Gt = tf(1, [1 1], 'InputDelay', 0.5)", 'com atraso de entrada de 0,5 s (em discreto, o atraso é um número inteiro de amostras)'],
  ["s = tf('s'); Gt = exp(-0.5*s)/(s + 1)", 'o mesmo atraso escrito como exp(-T*s)'],
]);
def('control', 'zpk', [
  ['G = zpk(-1, [-2 -3], 5)', 'zeros, polos e ganho (contínuo)'],
  ['Gd = zpk(-0.5, [0.2 0.4], 5, Ts)', 'zeros, polos e ganho, discreto com período Ts'],
  ["s = zpk('s')", 'variável s para montar sistemas com operadores'],
  ["zv = zpk('z', Ts)", 'variável z (sistema discreto com período Ts)'],
  ['H = zpk(G)', 'converte um sistema tf ou ss em zpk'],
]);
def('control', 'ss', [
  ['S = ss(A, B, C, D)', 'espaço de estados contínuo (aceita MIMO)'],
  ['Sd = ss(A, B, C, D, Ts)', 'espaço de estados discreto com período Ts'],
  ['S = ss(2)', 'ganho estático'],
  ['S = ss(G)', 'converte um sistema tf ou zpk próprio em ss'],
  ["S = ss(A, B, C, D, 'InputDelay', 0.2)", 'com atraso de entrada (só SISO)'],
]);
def('control', 'tfdata', [
  ['[nm, dn] = tfdata(G)', 'numerador e denominador'],
  ["[nm, dn] = tfdata(G, 'v')", 'coeficientes como vetores linha'],
  ['[nm, dn, Ts] = tfdata(G)', 'também o período de amostragem'],
]);
def('control', 'zpkdata', [
  ['[zr, pl, kg] = zpkdata(G)', 'zeros, polos e ganho'],
  ["[zr, pl, kg] = zpkdata(G, 'v')", 'zeros e polos como colunas'],
  ['[zr, pl, kg, Ts] = zpkdata(G)', 'também o período de amostragem'],
]);
def('control', 'ssdata', [
  ['[Am, Bm, Cm, Dm] = ssdata(G)', 'matrizes do espaço de estados (converte tf e zpk próprios)'],
  ['[Am, Bm, Cm, Dm, Ts] = ssdata(G)', 'também o período de amostragem'],
]);
one('control', 'series', 'T = series(G, Gc)', 'ligação em série: a saída de G alimenta Gc (o mesmo que Gc*G)');
one('control', 'parallel', 'T = parallel(G, Gc)', 'ligação em paralelo (o mesmo que G + Gc)');
def('control', 'feedback', [
  ['T = feedback(Gc*G, 1)', 'realimentação negativa unitária'],
  ['T = feedback(G, Gc)', 'realimentação negativa com Gc no caminho de retorno'],
  ['T = feedback(G, Gc, +1)', 'realimentação positiva (o sinal padrão é -1)'],
]);
def('control', 'minreal', [
  ['Gm = minreal((tf(1, [1 1])*tf(1, [1 2])*tf([1 1], 1)))', 'cancela polos e zeros coincidentes (SISO)'],
  ['Gm = minreal(G, tol)', 'com tolerância tol'],
]);
one('control', 'pole', 'p = pole(G)', 'polos do sistema, em coluna complexa');
one('control', 'zero', 'zr = zero(G)', 'zeros do sistema SISO, em coluna complexa (vazia sem zeros)');
one('control', 'damp', '[wn, zeta, pl] = damp(G)', 'frequência natural (rad/s), amortecimento e polos');
one('control', 'dcgain', 'k = dcgain(G)', 'ganho em regime: G(0) (contínuo) ou G(1) (discreto)');
one('control', 'isstable', 'flag = isstable(G)', 'verdadeiro se todos os polos estão no semiplano esquerdo (contínuo) ou no círculo unitário (discreto)');
one('control', 'order', 'n = order(G)', 'ordem do sistema (grau do denominador, polos ou estados)');
one('control', 'isct', 'flag = isct(G)', 'verdadeiro se o sistema é de tempo contínuo');
one('control', 'isdt', 'flag = isdt(Gd)', 'verdadeiro se o sistema é de tempo discreto');
one('control', 'evalfr', 'v = evalfr(G, 1j)', 'valor de G no ponto s (ou z, em discreto)');
one('control', 'freqresp', 'H = freqresp(G, w)', 'resposta em frequência nas frequências w (rad/s); coluna complexa');
def('control', 'bode', [
  ['[mag, fase, wv] = bode(G)', 'módulo absoluto, fase em graus e frequências (com saídas, não desenha)'],
  ['bode(G)', 'sem saída, desenha módulo (dB) e fase em dois subplots, com frequência logarítmica'],
  ['[mag, fase, wv] = bode(G, w)', 'nas frequências w (rad/s)'],
  ['bode(G, Gc)', 'vários sistemas no mesmo gráfico (uma cor por sistema; legenda com os nomes das variáveis, ou G1, G2... se o argumento não for uma variável)'],
  ["bode(G, 'r', Gc, 'k--', w)", 'com especificação de linha (cor, estilo) por sistema e as frequências w (rad/s) de todos'],
]);
def('control', 'nyquist', [
  ['[re, im, wn] = nyquist(G)', 'parte real e imaginária de G(jw) para w > 0 (colunas)'],
  ['nyquist(G)', 'sem saída, desenha a curva (com o ramo w < 0 espelhado) e o ponto -1'],
  ['[re, im, wn] = nyquist(G, w)', 'nas frequências w (rad/s)'],
  ['nyquist(G, Gc)', 'vários sistemas no mesmo gráfico (uma curva e uma entrada de legenda por sistema)'],
]);
def('control', 'nichols', [
  ['[mag, fase, wn] = nichols(G)', 'módulo absoluto e fase em graus (os dados de bode)'],
  ['nichols(G)', 'sem saída, desenha o gráfico de Nichols (ganho em dB × fase)'],
  ['[mag, fase, wn] = nichols(G, w)', 'nas frequências w (rad/s)'],
  ['nichols(G, Gc)', 'vários sistemas no mesmo gráfico'],
]);
def('control', 'pzmap', [
  ['[pp, zz] = pzmap(G)', 'polos e zeros de um sistema SISO (colunas complexas)'],
  ['pzmap(G)', 'sem saída, desenha o mapa de polos (x) e zeros (o)'],
  ['pp = pzmap(G)', 'só os polos'],
  ['pzmap(G, Gc)', 'vários sistemas no mesmo mapa (uma cor por sistema)'],
]);
def('control', 'rlocus', [
  ['[rr, kk] = rlocus(G)', 'polos de malha fechada 1 + K·G = 0: rr(:, j) para o ganho kk(j), um ramo por linha; grade de ganhos automática'],
  ['rlocus(G)', 'sem saída, desenha os ramos do lugar das raízes, com polos e zeros'],
  ['[rr, kk] = rlocus(G, [0 1 5 20])', 'nos ganhos dados (qualquer vetor real finito)'],
]);
def('control', 'margin', [
  ['[Gm, Pm, Wcg, Wcp] = margin(L)', 'margem de ganho (absoluta), de fase (graus) e frequências de cruzamento (rad/s)'],
  ['margin(L)', 'sem saída, desenha o diagrama de Bode com as margens no título'],
]);
def('control', 'step', [
  ['[y, ty] = step(G)', 'resposta ao degrau unitário (com saídas, não desenha)'],
  ['step(G)', 'sem saída, desenha a resposta ao degrau'],
  ['[y, ty] = step(G, 5)', 'até o instante final 5 s'],
  ['[y, ty] = step(G, t)', 'nos instantes de um vetor t'],
  ['[y, ty, xs] = step(Gss)', 'também a trajetória dos estados'],
  ['step(G, Gc)', 'vários sistemas no mesmo gráfico (legenda automática com os nomes); sistema discreto: degraus, horizonte pela dinâmica (5τ)'],
  ['step(G, Gc, 5)', 'instante final 5 s (ou vetor t) para todos'],
]);
def('control', 'impulse', [
  ['[y, ty] = impulse(G)', 'resposta ao impulso unitário (com saídas, não desenha)'],
  ['impulse(G)', 'sem saída, desenha a resposta ao impulso'],
  ['[y, ty] = impulse(G, 5)', 'até o instante final 5 s'],
  ['[y, ty] = impulse(G, t)', 'nos instantes de um vetor t'],
  ['impulse(G, Gc)', 'vários sistemas no mesmo gráfico (legenda automática com os nomes)'],
]);
def('control', 'lsim', [
  ['[y, ty] = lsim(G, u, t)', 'simulação com entrada arbitrária u nos instantes t (uniformes)'],
  ['[y, ty, xs] = lsim(Gss, u, t, x0)', 'com estado inicial x0 (sistema ss)'],
  ['lsim(G, u, t)', 'sem saída, desenha a resposta'],
]);
def('control', 'initial', [
  ['[y, ty] = initial(Gss, x0)', 'resposta livre à condição inicial x0 (sistema ss)'],
  ['[y, ty] = initial(Gss, x0, t)', 'nos instantes de t'],
  ['initial(Gss, x0)', 'sem saída, desenha a resposta'],
]);
def('control', 'stepinfo', [
  ['S = stepinfo(G)', 'linha [RiseTime SettlingTime SettlingMin SettlingMax Overshoot Undershoot Peak PeakTime]'],
  ['[rt, st, ~, ~, os] = stepinfo(G)', 'cada métrica em uma saída (aqui: tempo de subida, de acomodação e sobressinal)'],
  ['[y, ty] = step(G); S = stepinfo(y, ty)', 'a partir de uma resposta ao degrau já calculada'],
]);
def('control', 'c2dm', [
  ["[num_z, den_z] = c2dm(10, [1 30], 0.01, 'tustin')","mesmo cálculo de c2d, devolvendo numerador e denominador em linha"],
  ["[num_z, den_z] = c2dm(10, [1 30], 0.01)","retentor de ordem zero (zoh) por padrão"],
  ["[Ad, Bd, Cd, Dd] = c2dm(A, B, C, D, Ts, 'tustin')","matrizes de espaço de estados, com quatro saídas"],
  ["[num_z, den_z] = c2dm(10, [1 30], 0.01, 'prewarp', 20)","Tustin com pré-distorção na frequência Wc em rad/s"],
  ["[Ad, Bd, Cd, Dd] = c2dm(A, B, C, D, Ts, 'prewarp', 10)","pré-distorção em espaço de estados; Wc abaixo de Nyquist"],
  ["[num_z, den_z] = c2dm(10, [1 30], 0.01, 'impulse')","invariância ao impulso; exige sistema estritamente próprio"],
  ["[num_z, den_z] = c2dm(10, [1 30], 0.01, 'matched')","mapeamento de polos e zeros SISO, com ganho em DC"],
  ["[num_z, den_z] = c2dm(10, [1 30], 0.01, 'euler')","Euler direto: substituição de s por (z-1)/Ts, para uso didático"],
  ["num_z = c2dm(10, [1 30], 0.01, 'bilinear')","bilinear é alias de tustin; uma saída devolve só o numerador"],
]);

def('control', 'pade', [
  ['[nm, dn] = pade(0.5, 3)', 'numerador e denominador da aproximação de Padé de ordem 3 de exp(-0,5 s)'],
  ["Gp = pade(tf(1, [1 1], 'InputDelay', 0.5), 4)", 'troca o atraso do sistema pela aproximação de ordem 4 (necessário em feedback)'],
]);
def('control', 'c2d', [
  ["Gd = c2d(G, Ts)","discretiza com retentor de ordem zero (zoh)"],
  ["Gd = c2d(G, Ts, 'tustin')","discretiza pelo método de Tustin"],
  ["Gd = c2d(G, Ts, 'bilinear')","alias de tustin, preservando a representação do sistema"],
  ["Gd = c2d(G, Ts, 'prewarp', 10)","pré-distorção na frequência Wc em rad/s, abaixo de Nyquist"],
  ["Gd = c2d(G, Ts, 'impulse')","invariância ao impulso; exige sistema estritamente próprio"],
  ["Gd = c2d(G, Ts, 'matched')","mapeamento de polos e zeros, somente SISO"],
  ["Gd = c2d(G, Ts, 'euler')","Euler direto: s = (z-1)/Ts; pode perder estabilidade com Ts grande"],
]);

def('control', 'd2c', [
  ["G2 = d2c(Gd)","converte para contínuo com zoh"],
  ["G2 = d2c(Gd, 'tustin')","converte pelo método de Tustin"],
  ["G2 = d2c(Gd, 'bilinear')","alias de tustin"],
  ["G2 = d2c(Gd, 'prewarp', 10)","inversa de Tustin com a frequência adicional Wc em rad/s"],
  ["G2 = d2c(c2d(G, Ts, 'matched'), 'matched')","inversa SISO por logaritmo principal; remove zeros em -1"],
  ["G2 = d2c(Gd, 'euler')","inversa algébrica do Euler direto"],
]);

def('control', 'd2d', [
  ["G2 = d2d(Gd, 0.05)","muda o período de amostragem com zoh"],
  ["G2 = d2d(Gd, 0.05, 'tustin')","reamostra via modelo contínuo intermediário com Tustin"],
  ["G2 = d2d(Gd, 0.05, 'bilinear')","alias de tustin"],
  ["G2 = d2d(Gd, 0.05, 'prewarp', 10)","Wc em rad/s deve ficar abaixo de Nyquist nos dois períodos"],
  ["G2 = d2d(c2d(G, Ts, 'matched'), 0.05, 'matched')","reamostragem SISO por polos e zeros, sujeita aos limites da inversa"],
  ["G2 = d2d(Gd, 0.05, 'euler')","reamostragem didática pela inversa e aplicação do Euler direto"],
]);

def('control', 'ctrb', [
  ['Co = ctrb(A, B)', 'matriz de controlabilidade [B AB ... A^(n-1)B]'],
  ['Co = ctrb(Gss)', 'a partir de um sistema ss'],
]);
def('control', 'obsv', [
  ['Ob = obsv(A, C)', 'matriz de observabilidade [C; CA; ...; CA^(n-1)]'],
  ['Ob = obsv(Gss)', 'a partir de um sistema ss'],
]);
one('control', 'place', 'K = place(A, B, [-2 -3])', 'alocação de polos (SISO): A - B*K com os polos dados');
one('control', 'acker', 'K = acker(A, B, [-2 -3])', 'alocação de polos pela fórmula de Ackermann (SISO)');
one('control', 'lyap', 'X = lyap(A, Q)', 'equação de Lyapunov contínua: A*X + X*A\' + Q = 0 (n ≤ 12)');
one('control', 'dlyap', 'X = dlyap(A, Q)', 'equação de Lyapunov discreta: A*X*A\' - X + Q = 0 (n ≤ 12)');
def('control', 'care', [
  ['[X, Lc, Gk] = care(A, B, Q)', 'equação de Riccati contínua (R = I)'],
  ['[X, Lc, Gk] = care(A, B, Q, R)', 'com matriz de peso R'],
]);
def('control', 'dare', [
  ['[X, Lc, Gk] = dare(A, B, Q)', 'equação de Riccati discreta (R = I)'],
  ['[X, Lc, Gk] = dare(A, B, Q, R)', 'com matriz de peso R'],
]);
def('control', 'lqr', [
  ['[K, P, e] = lqr(A, B, Q, R)', 'regulador linear quadrático contínuo, u = -K*x'],
  ['[K, P, e] = lqr(A, B, Q, R, Nc)', 'com termo cruzado N (aqui, Nc)'],
  ['[K, P, e] = lqr(Gss, Q, R)', 'a partir de um sistema ss'],
]);
def('control', 'dlqr', [
  ['[K, P, e] = dlqr(A, B, Q, R)', 'regulador linear quadrático discreto'],
  ['[K, P, e] = dlqr(A, B, Q, R, Nc)', 'com termo cruzado N (aqui, Nc)'],
  ['[K, P, e] = dlqr(ss(Gd), Q, R)', 'a partir de um sistema ss'],
]);
one('control', 'lqe', '[Lg, P, E] = lqe(A, Gw, C, QN, RN)', 'estimador de Kalman contínuo');
one('control', 'dlqe', '[Lg, P, E] = dlqe(A, Gw, C, QN, RN)', 'estimador de Kalman discreto (previsor)');

// ---- texto e formatação -------------------------------------------------------------------------
def('text', 'sprintf', [
  ["s = sprintf('%5.2f V', 3.3)", 'formata dados em texto (%d %i %u %f %e %g %x %o %c %s %%)'],
  ["s = sprintf('%d, ', x)", 'o formato é reciclado sobre todos os elementos'],
]);
def('text', 'fprintf', [
  ["fprintf('R = %g ohm\\n', 4.7e3)", 'escreve texto formatado no console'],
  ["fprintf(1, 'x = %d\\n', 3)", 'com o identificador 1 (saída padrão)'],
  ["nb = fprintf('ok\\n')", 'devolve o número de bytes escritos'],
]);
def('text', 'num2str', [
  ['s = num2str(pi)', 'converte número em texto'],
  ['s = num2str(pi, 8)', 'com 8 dígitos significativos'],
  ["s = num2str(pi, '%10.5f')", 'com um formato de sprintf'],
]);
def('text', 'mat2str', [
  ['s = mat2str(A)', 'texto que reproduz a matriz em sintaxe MATLAB'],
  ['s = mat2str(A, 4)', 'com 4 dígitos (padrão 15)'],
]);
one('text', 'strcmp', "flag = strcmp('abc', 'abc')", 'verdadeiro se os dois textos são iguais (diferencia maiúsculas)');
one('text', 'strcmpi', "flag = strcmpi('ABC', 'abc')", 'como strcmp, ignorando maiúsculas e minúsculas');
one('text', 'strncmp', "flag = strncmp('abcd', 'abxx', 2)", 'compara só os n primeiros caracteres');
one('text', 'strncmpi', "flag = strncmpi('ABcd', 'abXX', 2)", 'como strncmp, ignorando maiúsculas e minúsculas');
def('text', 'strcat', [
  ["s = strcat('V', 'out', '_1')", 'concatena textos (remove o espaço em branco final de cada argumento)'],
]);
one('text', 'upper', "s = upper('rc')", 'converte texto para maiúsculas');
one('text', 'lower', "s = lower('RLC')", 'converte texto para minúsculas');
one('text', 'strtrim', "s = strtrim('  ola  ')", 'remove espaços do início e do fim');
one('text', 'strrep', "s = strrep('a-b-c', '-', '+')", 'substitui as ocorrências de um trecho por outro');
one('text', 'str2double', "v = str2double('2.5e3')", 'converte texto em número real; NaN se não for um número válido');

// ---- arquivos de dados (pasta aberta) -----------------------------------------------------------
// Cada forma grava o arquivo antes de lê-lo, para executar sozinha nos testes e na página de ajuda; num script real
// os arquivos vêm da pasta aberta na coluna Pasta e o nome fica literal (o host só envia ao Worker os que o script usa).
def('files', 'readmatrix', [
  ["writematrix(A, 'dados.csv'); M = readmatrix('dados.csv')", 'lê os números de um arquivo de texto da pasta aberta; delimitador e cabeçalho são detectados; campo vazio ou texto vira NaN'],
  ["writematrix(A, 'dados.txt', 'Delimiter', ';'); M = readmatrix('dados.txt', 'Delimiter', ';')", "delimitador explícito: ',' ';' '|' ou 'comma' 'semi' 'tab' 'space' 'bar'"],
  ["writematrix(A, 'br.csv', 'Delimiter', ';', 'DecimalSeparator', ','); M = readmatrix('br.csv', 'DecimalSeparator', ',')", 'arquivo do Excel brasileiro: ponto e vírgula e vírgula decimal (detectados sozinhos se omitir a opção)'],
  ["writematrix(A, 'dados.csv'); M = readmatrix('dados.csv', 'NumHeaderLines', 1)", 'salta as primeiras linhas (por padrão, só as iniciais sem números)'],
  ["writematrix(A, 'dados.csv'); M = readmatrix('dados.csv', 'Range', 'A2')", "a partir de uma célula ('A2') ou de um bloco ('A2:B3', [r1 c1 r2 c2]); linhas e colunas contadas no arquivo"],
  ["writematrix(A, 'dados.csv'); M = readmatrix('dados.csv', 'EmptyValue', 0)", 'valor para campos vazios (os de texto continuam NaN)'],
], ['csvread', 'dlmread', 'writematrix']);
def('files', 'csvread', [
  ["writematrix(A, 'dados.csv'); M = csvread('dados.csv')", 'lê um arquivo CSV; campo vazio ou texto vira 0 (como o Octave)'],
  ["writematrix(A, 'dados.csv'); M = csvread('dados.csv', 1, 0)", 'começa na linha 1 e coluna 0 (deslocamentos 0-based); use para saltar o cabeçalho'],
], ['readmatrix', 'dlmread', 'csvwrite']);
def('files', 'dlmread', [
  ["writematrix(A, 'dados.txt', 'Delimiter', ';'); M = dlmread('dados.txt')", 'lê com delimitador detectado; campo vazio ou texto vira 0'],
  ["writematrix(A, 'dados.txt', 'Delimiter', ';'); M = dlmread('dados.txt', ';')", 'com delimitador explícito'],
  ["writematrix(A, 'dados.txt', 'Delimiter', ';'); M = dlmread('dados.txt', ';', 1, 0)", 'começa na linha 1 e coluna 0 (0-based)'],
  ["writematrix(A, 'dados.txt'); M = dlmread('dados.txt', ',', 'emptyvalue', -1)", 'valor dos campos vazios (padrão 0)'],
], ['readmatrix', 'csvread', 'dlmwrite']);
def('files', 'writematrix', [
  ["writematrix(A, 'saida.csv')", 'grava a matriz num arquivo de texto (vírgula, até 15 algarismos significativos); o arquivo vai para a pasta aberta ou é baixado'],
  ["writematrix(A, 'saida.txt', 'Delimiter', 'tab')", "delimitador ',' ';' '|' tab ou espaço (nomes 'comma' 'semi' 'bar' 'tab' 'space')"],
  ["writematrix(A, 'saida.csv', 'Delimiter', ';', 'DecimalSeparator', ',')", 'extensão: vírgula decimal, para abrir direto no Excel brasileiro'],
  ["writematrix(A, 'saida.csv', 'WriteMode', 'append')", 'acrescenta ao fim do arquivo em vez de substituí-lo'],
], ['readmatrix', 'csvwrite', 'dlmwrite']);
def('files', 'csvwrite', [
  ["csvwrite('saida.csv', A)", 'grava em CSV com só 5 algarismos significativos (como o Octave; para mais precisão use writematrix)'],
  ["csvwrite('saida.csv', A, 1, 2)", 'deixa 1 linha e 2 colunas vazias no início'],
], ['writematrix', 'csvread', 'dlmwrite']);
def('files', 'dlmwrite', [
  ["dlmwrite('saida.txt', A, ';')", 'grava com o delimitador dado, com 5 algarismos significativos'],
  ["dlmwrite('saida.txt', A, 'delimiter', '\\t', 'precision', 10)", "opções 'delimiter', 'precision' (inteiro ou '%.10g'), 'newline', 'roffset', 'coffset'"],
  ["dlmwrite('saida.txt', A); dlmwrite('saida.txt', A, '-append')", "'-append' acrescenta ao fim do arquivo"],
], ['writematrix', 'dlmread', 'csvwrite']);

// ---- ambiente, saída e erros --------------------------------------------------------------------
def('env', 'disp', [
  ['disp(x)', 'exibe o valor sem o nome da variável'],
  ["disp('x = ', 3)", 'vários argumentos: escalares e textos na mesma linha'],
]);
def('env', 'print', [
  ['print(x)', 'como disp (no MATLAB, print exporta figuras)'],
  ['print("Resultado:", 42)', 'escalares e textos na mesma linha'],
]);
one('env', 'clc', 'clc()', 'limpa o console');
def('env', 'clear', [
  ['clear()', 'apaga todas as variáveis do workspace'],
  ['clear("x", "y")', 'apaga só as variáveis nomeadas'],
]);
def('env', 'format', [
  ['format("long")', 'exibição com mais dígitos; também "short", "shortEng" e "longEng"'],
  ['format()', 'volta ao formato short'],
]);
one('env', 'who', 'who()', 'lista os nomes das variáveis do workspace');
one('env', 'exist', "exist('x', 'var')", '1 se a variável existe no workspace (também as criadas com ;), 0 se não');
def('env', 'tic', [
  ['tic', 'inicia o cronômetro'],
  ['id = tic', 'devolve um id para usar em toc(id)'],
]);
def('env', 'toc', [
  ['tic; toc', 'segundos desde o último tic (sem saída, escreve a mensagem no console)'],
  ['tic; e = toc', 'devolve os segundos em uma variável'],
  ['id = tic; e = toc(id)', 'segundos desde o tic que gerou o id'],
]);
def('env', 'error', [
  ["error('valor inválido')", 'interrompe o script com uma mensagem', true],
  ["error('valor inválido: %d', 3)", 'a mensagem aceita formato (como sprintf)', true],
  ["error('Meu:erro', 'valor inválido: %d', 3)", 'com identificador pacote:id', true],
]);
def('env', 'warning', [
  ["warning('ganho alto')", 'emite um aviso sem interromper o script'],
  ["warning('ganho alto: %g', 120)", 'a mensagem aceita formato (como sprintf)'],
  ["warning('Meu:aviso', 'ganho alto: %g', 120)", 'com identificador pacote:id'],
  ["warning('off', 'Meu:aviso')", 'silencia o aviso com esse identificador'],
]);
def('env', 'assert', [
  ['assert(all(x > 0))', 'erro se a condição não for verdadeira'],
  ["assert(all(x > 0), 'x deve ser positivo')", 'com mensagem própria'],
  ["assert(all(x > 0), 'x(%d) deve ser positivo', 2)", 'a mensagem aceita formato (como sprintf)'],
]);

// ---- gráficos (painel Figuras) --------------------------------------------------------------------------
// Também vale a sintaxe de comando (hold on, grid on, close all): é a mesma chamada. Ver docs/SCRIPT-RUNTIME.md ("Gráficos").
def('graphics', 'plot', [
  ['plot(y)', 'y contra o índice 1, 2, 3...; matriz: uma linha por coluna; complexo: parte real × imaginária'],
  ['plot(t, u)', 'u contra t'],
  ["plot(t, u, '-r')", 'com especificação de linha: cor (r g b c m y k w), linha (- -- : -.) e marcador (o + * . x s d ^ v > < p h)'],
  ["plot(t, u, 'o--b', t, sin(t), 'k')", 'vários pares (e especificações) na mesma chamada'],
  ["plot(t, u, 'LineWidth', 2, 'DisplayName', 'u(t)')", 'pares nome-valor: LineWidth, DisplayName, Color, LineStyle, Marker, MarkerSize, MarkerFaceColor, MarkerEdgeColor'],
]);
def('graphics', 'semilogx', [['semilogx(w, w)', 'como plot, com o eixo x logarítmico']]);
def('graphics', 'semilogy', [['semilogy(t, abs(u) + 1)', 'como plot, com o eixo y logarítmico']]);
def('graphics', 'loglog', [['loglog(w, w)', 'como plot, com os dois eixos logarítmicos']]);
def('graphics', 'stem', [
  ['stem(y)', 'haste e marcador por amostra, contra o índice'],
  ['stem(t, u)', 'amostras u nos instantes t'],
  ["stem(t, u, 'filled')", 'marcadores preenchidos'],
]);
def('graphics', 'stairs', [['stairs(t, u)', 'degraus: o valor se mantém até a próxima amostra']]);
def('graphics', 'bar', [
  ['bar(y)', 'barras em 1, 2, 3...; matriz: grupos por linha, uma série por coluna'],
  ['bar(x, y)', 'barras nas posições x'],
  ['bar(x, y, 0.5)', 'com largura relativa'],
  ["bar([1 2; 3 4], 'stacked')", 'barras empilhadas'],
]);
def('graphics', 'scatter', [
  ['scatter(x, y)', 'pontos de dispersão'],
  ["scatter(x, y, 50, 'r', 'filled')", 'com área 50, cor vermelha e marcadores preenchidos'],
  ["scatter(x, y, 36, x, 'filled')", 'com cor por valor: o quarto argumento (um valor por ponto) escolhe a cor num mapa de cores (aproxima o parula), do mínimo ao máximo'],
  ["scatter(x, y, 36, [0 0.5 1], 'filled')", 'com uma cor RGB por ponto: matriz n×3 (ou [r g b] para todos), valores de 0 a 1'],
]);
def('graphics', 'area', [['area(t, abs(u))', 'curva com a área até o eixo x preenchida']]);
def('graphics', 'histogram', [
  ['histogram(x)', 'histograma dos dados (número de classes pela regra de Scott, não pelo "auto" do MATLAB)'],
  ['histogram(x, 5)', 'com 5 classes'],
  ['histogram(x, [0 2 4 6])', 'com as bordas das classes dadas'],
  ["histogram(x, 5, 'Normalization', 'pdf')", "normalização: 'count' (padrão), 'probability', 'pdf', 'countdensity', 'cumcount' ou 'cdf'"],
  ["histogram(x, 'BinWidth', 2)", 'classes de largura 2, a partir do mínimo dos dados'],
]);
def('graphics', 'errorbar', [
  ['errorbar(y, [1 1 1 1 1])', 'y contra o índice, com barras de erro simétricas'],
  ['errorbar(t, u, 0.1)', 'barras simétricas de mesmo tamanho (escalar) em cada ponto'],
  ['errorbar(t, u, 0.1*abs(u))', 'barras simétricas por ponto'],
  ['errorbar(t, u, 0.1*abs(u), 0.2*abs(u))', 'barras diferentes para baixo e para cima'],
  ["errorbar(t, u, 0.1, 'o-r', 'LineWidth', 1.5)", 'com especificação de linha e pares nome-valor (como plot)'],
]);
def('graphics', 'polarplot', [
  ['theta = 0:0.1:2*pi; polarplot(theta, 1 + cos(theta))', 'curva em coordenadas polares (theta em radianos, rho)'],
  ["theta = 0:0.1:2*pi; polarplot(theta, abs(sin(2*theta)), '--r')", 'com especificação de linha'],
  ['polarplot([1 2 3 2 1])', 'só rho: ângulos igualmente espaçados de 0 a 2π'],
]);
def('graphics', 'polar', [['theta = 0:0.1:2*pi; polar(theta, 1 + cos(theta))', 'nome legado de polarplot (aceito por compatibilidade)']]);
def('graphics', 'yyaxis', [
  ["plot(t, u); yyaxis('right'); plot(t, 10*u)", 'eixo y direito para a segunda curva'],
  ["plot(t, u); ylabel('v (V)'); yyaxis('right'); plot(t, 10*u); ylabel('i (mA)')", 'cada lado tem o seu rótulo (ylabel, ylim e escala atuam no lado ativo)'],
  ["yyaxis('left')", 'volta ao lado esquerdo'],
]);
def('graphics', 'fill', [
  ["fill([0 1 1 0], [0 0 1 1], 'r')", 'polígono preenchido na cor dada'],
  ["fill([t fliplr(t)], [u+0.2 fliplr(u-0.2)], 'b', 'FaceAlpha', 0.3, 'EdgeColor', 'none')", 'faixa em torno de uma curva, translúcida e sem contorno'],
]);
def('graphics', 'contour', [
  ['[X, Y] = meshgrid(-2:0.5:2); Z = X.^2 + Y.^2; contour(X, Y, Z)', 'curvas de nível de Z sobre a grade X, Y'],
  ['contour([1 2 3; 2 4 6; 3 6 9])', 'só Z: x e y são os índices de coluna e linha'],
  ['[X, Y] = meshgrid(-2:0.5:2); Z = X.^2 + Y.^2; contour(X, Y, Z, 8)', 'com 8 níveis equidistantes'],
  ['[X, Y] = meshgrid(-2:0.5:2); Z = X.^2 + Y.^2; contour(X, Y, Z, [0.5 1 2 4])', 'com os níveis dados'],
]);
def('graphics', 'contourf', [
  ['[X, Y] = meshgrid(-2:0.5:2); Z = X.^2 + Y.^2; contourf(X, Y, Z)', 'regiões entre níveis preenchidas'],
  ['[X, Y] = meshgrid(-2:0.5:2); Z = X.^2 + Y.^2; contourf(X, Y, Z, 6)', 'com 6 faixas (níveis equidistantes)'],
]);
// 3-D (renderizador próprio em SVG; docs/SCRIPT-RUNTIME.md, "Gráficos 3-D"). Arraste gira, roda dá zoom, duplo clique volta à vista inicial.
def('graphics', 'plot3', [
  ['plot3(cos(t), sin(t), t)', 'linha 3-D: x, y e z do mesmo comprimento (hélice)'],
  ["plot3(cos(t), sin(t), t, '-r', 'LineWidth', 2)", 'com especificação de linha e pares nome-valor (como plot)'],
  ["plot3(x, y, x.*y, 'o')", 'só marcadores'],
]);
def('graphics', 'scatter3', [
  ['scatter3(x, y, x.*y)', 'pontos de dispersão em 3-D'],
  ["scatter3(x, y, x.*y, 40, x.*y, 'filled')", 'área 40 pt², cor por valor (colormap) e marcadores preenchidos'],
]);
def('graphics', 'surf', [
  ['[X, Y] = meshgrid(-2:0.25:2); Z = X.^2 - Y.^2; surf(X, Y, Z)', 'superfície sobre a grade X, Y, com cor por Z (colormap parula aproximado)'],
  ['surf([1 2 3; 2 4 6; 3 6 9])', 'só Z: x e y são os índices de coluna e linha'],
  ["[X, Y] = meshgrid(-2:0.25:2); surf(X, Y, X.*Y, 'FaceAlpha', 0.7, 'EdgeColor', 'none')", 'translúcida e sem bordas (pares FaceAlpha, EdgeColor, FaceColor, DisplayName, LineWidth)'],
  ['[X, Y] = meshgrid(-2:0.25:2); surf(X, Y, X.*Y, X.^2)', 'com C: a cor vem de outra matriz'],
]);
def('graphics', 'mesh', [
  ['[X, Y] = meshgrid(-2:0.25:2); mesh(X, Y, X.*Y)', 'malha: só arestas coloridas por Z (faces na cor de fundo, linhas ocultas)'],
  ['mesh([1 2 3; 2 4 6; 3 6 9])', 'só Z: x e y são os índices de coluna e linha'],
]);
def('graphics', 'shading', [
  ["[X, Y] = meshgrid(-2:0.1:2); surf(X, Y, X.*Y); shading('flat')", "sem bordas nas faces ('interp' é tratado como 'flat')"],
  ["[X, Y] = meshgrid(-2:0.5:2); surf(X, Y, X.*Y); shading('faceted')", 'bordas pretas (o padrão de surf)'],
]);
def('graphics', 'zlabel', [["plot3(x, y, x.*y); zlabel('z (m)')", 'rótulo do eixo z (se omitido e todas as séries tiverem o mesmo nome simples, usa o nome da variável z)']]);
def('graphics', 'zlim', [
  ['plot3(x, y, x.*y); zlim([0 10])', 'limites do eixo z'],
  ["plot3(x, y, x.*y); zlim([0 10]); zlim('auto')", 'volta ao automático'],
]);
def('graphics', 'view', [
  ['plot3(cos(t), sin(t), t); view(45, 30)', 'azimute 45° e elevação 30° (padrão do MATLAB: -37,5 e 30)'],
  ['plot3(cos(t), sin(t), t); view(2)', 'vista de cima (az 0, el 90)'],
  ['plot3(cos(t), sin(t), t); view(3)', 'vista 3-D padrão'],
]);
def('graphics', 'colorbar', [
  ['[X, Y] = meshgrid(-2:0.25:2); surf(X, Y, X.*Y); colorbar()', 'barra de cores com a escala de Z'],
  ["colorbar('off')", 'remove a barra'],
]);
def('graphics', 'colormap', [
  ["[X, Y] = meshgrid(-2:0.25:2); surf(X, Y, X.*Y); colormap('jet')", "mapa de cores: 'parula' (padrão, aproximado), 'jet', 'gray' ou 'viridis'"],
]);
def('graphics', 'figure', [
  ['figure()', 'cria uma nova figura (próximo número livre) e a torna atual'],
  ['figure(2)', 'torna a figura 2 a atual (cria se não existir)'],
  ['n = figure()', 'devolve o número da figura'],
  ["figure(1, 'PlotStyle', 'ieee-single', 'Height', 65)","Estilos disponíveis: default, science, ieee (ieee-single), ieee-double, nature, notebook, thesis, presentation, bright, high-contrast, muted, vibrant, grid e monochrome. IEEE: 83,82 mm (uma coluna) ou 183 mm (duas colunas), fonte Times/serif de 8 pt; Height em mm (10–1000)."],
  ["figure(2, 'PlotStyle', 'ieee-double', 'MathNotation', 'none')","duas colunas; desativa notação automática nesta figura"],
  ["set(groot, 'DefaultFigurePlotStyle', 'ieee-single');\nset(groot, 'MathNotation', 'auto');\nt = linspace(0, 0.05, 501);\nv_C = 5*(1-exp(-t/0.01));\nv_ref = 5+0*t;\nfigure(1, 'Height', 65);\nplot(t*1000, v_C, t*1000, v_ref);\nxlabel('$t\\;(\\mathrm{ms})$', 'Interpreter', 'latex');\nylabel('$v\\;(\\mathrm{V})$', 'Interpreter', 'latex');\nlegend('$v_C$', '$v_{\\mathrm{ref}}$', 'Interpreter', 'latex', 'Location', 'southeast');\ngrid off;\nfigure(2, 'PlotStyle', 'ieee-double', 'Height', 75);\nplot(t*1000, v_C, t*1000, v_ref);\nxlabel('$t\\;(\\mathrm{ms})$', 'Interpreter', 'latex');\nylabel('$v\\;(\\mathrm{V})$', 'Interpreter', 'latex');\nlegend('$v_C$', '$v_{\\mathrm{ref}}$', 'Interpreter', 'latex', 'Location', 'southeast');\ngrid off;","exemplo completo: resposta RC com dois formatos científicos e rótulos LaTeX"],
]);
def('graphics', 'gcf', [['n = gcf()', 'número da figura atual (cria uma se não houver)']]);
def('graphics', 'groot', [['r = groot()', 'referência à raiz gráfica']]);
def('graphics', 'set', [['set(groot, "DefaultFigurePlotStyle", "ieee-single")', 'estilo padrão de novas figuras'], ['figure(2); set(gcf, "PlotStyle", "ieee-double")', 'estilo de uma figura existente']]);
def('graphics', 'latexname', [["latexname(A, 'auto')", 'notação automática da variável']]);
def('graphics', 'get', [['style = get(groot, "DefaultFigurePlotStyle")', 'consulta o estilo padrão'], ['style = get(gcf, "PlotStyle")', 'consulta o estilo da figura atual']]);
def('graphics', 'exportgraphics', [['exportgraphics(gcf, "figura.svg")', 'exporta a figura atual em SVG'], ['exportgraphics(gcf, "figura.png", "Resolution", 300)', 'exporta PNG a 300 DPI']]);
def('graphics', 'clf', [['clf()', 'limpa a figura atual']]);
def('graphics', 'cla', [['cla()', 'limpa os eixos atuais']]);
def('graphics', 'close', [
  ['close()', 'fecha a figura atual'],
  ['close(2)', 'fecha a figura 2'],
  ["close('all')", 'fecha todas as figuras'],
]);
def('graphics', 'hold', [
  ["hold('on')", 'os próximos gráficos se somam aos eixos atuais (equivale à sintaxe de comando "hold on")'],
  ["hold('off')", 'o próximo plot substitui o conteúdo dos eixos'],
  ['hold()', 'alterna'],
  ["hold('on'); bode(Gc)", 'os gráficos automáticos (bode, step, nyquist...) também se somam, como o plot'],
]);
def('graphics', 'subplot', [
  ['subplot(2, 1, 1)', 'grade 2×1: torna atual o primeiro eixo (posições contadas por linhas)'],
  ['subplot(221)', 'forma de três dígitos mnp'],
  ['subplot(2, 2, [3 4])', 'eixo que ocupa as posições 3 e 4'],
]);
def('graphics', 'title', [["title('Resposta ao degrau')", 'título dos eixos atuais']]);
def('graphics', 'xlabel', [["xlabel('t (s)')", 'rótulo do eixo x (se omitido, usa o nome da variável x do plot)']]);
def('graphics', 'ylabel', [["ylabel('v (V)')", 'rótulo do eixo y (se omitido e houver uma só série, usa o nome da variável y)']]);
def('graphics', 'sgtitle', [["sgtitle('Análise completa')", 'título geral da figura, sobre os subplots']]);
def('graphics', 'legend', [
  ["legend('u', 'y')", 'nomes das séries, na ordem em que foram desenhadas'],
  ["legend('show')", 'mostra a legenda (usa DisplayName ou data1, data2...)'],
  ["legend('off')", 'esconde a legenda (sem legend, mais de uma série com nome de variável ou DisplayName ganha legenda automática)'],
  ["legend('u', 'y', 'Location', 'northwest')", 'posição: best, north, south, east, west, northeast, northwest, southeast, southwest'],
]);
def('graphics', 'grid', [
  ["grid('on')", 'liga a grade (já vem ligada em eixos novos; no MATLAB começa desligada)'],
  ["grid('off')", 'desliga a grade'],
  ["grid('minor')", 'liga a grade, com a secundária'],
  ['grid()', 'alterna'],
]);
def('graphics', 'axis', [
  ['axis([0 5 -1 1])', 'limites [xmin xmax ymin ymax]'],
  ["axis('equal')", 'mesma escala em x e y'],
  ["axis('tight')", 'ajusta aos dados'],
  ["axis('auto')", 'volta aos limites automáticos'],
]);
def('graphics', 'xlim', [['xlim([0 5])', 'limites do eixo x'], ["xlim('auto')", 'limites automáticos']]);
def('graphics', 'ylim', [['ylim([-1 1])', 'limites do eixo y'], ["ylim('auto')", 'limites automáticos']]);
def('graphics', 'text', [["text(1, 0.5, 'pico')", 'texto nas coordenadas dos dados']]);
def('graphics', 'drawnow', [['drawnow()', 'sem efeito; existe por compatibilidade com o MATLAB']]);

/** Pares e grupos de funções parecidas, para os links "veja também" (a relação é simétrica). */
const RELATED_GROUPS = [
  ['sqrt', 'complexsqrt'], ['log', 'complexlog'], ['log10', 'complexlog10'], ['log2', 'complexlog2'],
  ['power', 'complexpower'], ['asin', 'complexasin'], ['acos', 'complexacos'], ['acosh', 'complexacosh'],
  ['atanh', 'complexatanh'], ['sin', 'cos', 'tan'], ['asin', 'acos', 'atan', 'atan2'], ['sinh', 'cosh', 'tanh'],
  ['asinh', 'acosh', 'atanh'], ['mod', 'rem', 'idivide'], ['round', 'floor', 'ceil', 'fix'], ['real', 'imag', 'conj', 'angle', 'abs'],
  ['max', 'min'], ['sum', 'cumsum'], ['prod', 'cumprod'], ['mean', 'median', 'mode'], ['std', 'var'],
  ['quantile', 'prctile', 'iqr', 'median'], ['range', 'bounds', 'iqr', 'mad'], ['skewness', 'kurtosis'], ['mad', 'std', 'var'], ['zscore', 'mean', 'std'],
  ['cummax', 'cummin', 'cumsum'], ['movmean', 'mean'], ['cov', 'corrcoef'], ['histcounts', 'hist'], ['erf', 'erfc', 'erfinv', 'erfcinv'],
  ['normpdf', 'normcdf', 'norminv'], ['gamma', 'gammaln', 'factorial', 'nchoosek'], ['beta', 'betaln', 'gamma'],
  ['zeros', 'ones', 'eye'], ['horzcat', 'vertcat', 'cat'], ['tril', 'triu'], ['fliplr', 'flipud', 'circshift'],
  ['rand', 'randn', 'randi', 'randperm', 'rng'], ['linspace', 'logspace'], ['any', 'all', 'find'], ['isnan', 'isinf', 'isfinite'],
  ['size', 'numel', 'length', 'isempty'], ['strcmp', 'strcmpi', 'strncmp', 'strncmpi'], ['upper', 'lower'],
  ['sprintf', 'fprintf', 'num2str', 'mat2str'], ['disp', 'print'], ['tic', 'toc'], ['error', 'warning', 'assert'],
  ['det', 'inv', 'pinv', 'rank'], ['lu', 'qr', 'chol', 'svd', 'eig'], ['expm', 'logm', 'sqrtm'], ['null', 'orth'],
  ['roots', 'poly', 'polyval', 'polyfit'], ['polyder', 'polyint'], ['conv', 'deconv'], ['deconv', 'residue'],
  ['fft', 'ifft'], ['xcorr', 'freqz', 'filter'], ['butter', 'filtfilt', 'filter', 'freqz'], ['unique', 'sort'], ['fftshift', 'ifftshift'], ['hamming', 'hann', 'blackman'], ['trapz', 'cumtrapz', 'diff'],
  ['ode45', 'ode23'], ['fzero', 'fsolve', 'fminsearch', 'fminbnd', 'integral'], ['tf', 'zpk', 'ss'], ['tfdata', 'zpkdata', 'ssdata'],
  ['series', 'parallel', 'feedback'], ['pole', 'zero', 'damp'], ['isct', 'isdt'], ['step', 'impulse', 'lsim', 'initial'],
  ['step', 'stepinfo'], ['bode', 'freqresp', 'evalfr', 'margin'], ['bode', 'nyquist', 'nichols'], ['pole', 'zero', 'pzmap'], ['rlocus', 'pzmap'], ['c2d', 'c2dm', 'd2c', 'd2d', 'tfdata', 'ssdata'], ['ctrb', 'obsv'], ['place', 'acker'],
  ['plot', 'semilogx', 'semilogy', 'loglog', 'stem', 'stairs', 'bar', 'scatter', 'area'], ['histogram', 'hist', 'bar'], ['errorbar', 'plot'], ['polarplot', 'polar'], ['yyaxis', 'plot', 'ylabel'], ['fill', 'area'], ['contour', 'contourf', 'meshgrid'], ['plot3', 'scatter3', 'surf', 'mesh'], ['surf', 'mesh', 'shading', 'colormap', 'colorbar', 'meshgrid'], ['view', 'zlabel', 'zlim', 'plot3'], ['figure', 'gcf', 'clf', 'cla', 'close'], ['hold', 'subplot', 'grid', 'axis'], ['title', 'xlabel', 'ylabel', 'sgtitle', 'legend', 'text'], ['xlim', 'ylim', 'axis'],
  ['lyap', 'dlyap'], ['care', 'dare'], ['lqr', 'dlqr'], ['lqe', 'dlqe'], ['pi', 'π'], ['i', 'j'], ['isstable', 'order'],
];
for (const group of RELATED_GROUPS) {
  for (const a of group) {
    const e = HELP_FORMS[a];
    if (!e) continue;
    for (const b of group) {
      if (b === a || !HELP_FORMS[b]) continue;
      e.related ??= [];
      if (!e.related.includes(b)) e.related.push(b);
    }
  }
}

export { HELP_FORMS };

/** Funções registradas sem formas próprias, com a justificativa (lista vazia: todas têm formas). */
export const HELP_OMITTED = Object.freeze({});
