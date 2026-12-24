// Erros de execução do runtime do EEVL Scripts (fase 2).
// Mesmo formato dos erros de sintaxe (../errors.js): `code` e `params` são estáveis e independentes
// de idioma; `message` é gerada aqui em pt-BR (docs/I18N.md prevê en e es depois). A linha do script
// é acrescentada pelo tradutor (fase 3) em `loc`; o runtime não conhece posições.

const q = (s) => `'${s}'`;
const dims = (r, c) => `${r}×${c}`;

export const RUNTIME_MESSAGES_PT = {
  // Operações
  dimMismatch: (p) => `Dimensões incompatíveis em ${q(p.op)}: ${dims(p.r1, p.c1)} e ${dims(p.r2, p.c2)}.`,
  innerDimMismatch: (p) => `Dimensões internas incompatíveis em ${q(p.op)}: ${dims(p.r1, p.c1)} e ${dims(p.r2, p.c2)}. Para multiplicar elemento a elemento, use '.*'.`,
  notSquare: (p) => `${q(p.op)} exige matriz quadrada (recebido ${dims(p.r, p.c)}).`,
  matrixPowerExponent: () => "Na potência de matriz 'A^p', p deve ser escalar inteiro. Para potência elemento a elemento, use '.^'.",
  domainError: (p) => `${p.what}${p.index ? ` (elemento ${p.index}: ${p.value})` : ''}; o resultado seria complexo. Use ${p.suggestion}.`,
  singularMatrix: () => 'Matriz singular ou mal condicionada: o sistema não tem solução única.',
  nonFiniteSystem: () => "O sistema A\\b tem NaN ou Inf; a solução não é definida.",
  typeError: (p) => `Operação ${q(p.op)} não é definida para ${p.type}.`,
  logicalNaN: () => 'NaN não pode ser convertido para lógico.',
  // Indexação
  badIndex: (p) => `Índice inválido ${p.value}: os índices devem ser inteiros positivos ou lógicos.`,
  indexOutOfBounds: (p) => (p.dim === 0
    ? `Índice ${p.index} fora dos limites: o arranjo tem ${p.size} elemento(s).`
    : `Índice ${p.index} fora dos limites na dimensão ${p.dim}: o tamanho é ${p.size}.`),
  logicalIndexTooLong: (p) => `Índice lógico com ${p.length} elementos para um arranjo de ${p.size} elementos.`,
  tooManyDims: () => 'Arranjos com mais de 2 dimensões ainda não são suportados.',
  assignCountMismatch: (p) => `A atribuição tem ${p.left} elemento(s) à esquerda e ${p.right} à direita.`,
  deleteShape: () => 'Para remover elementos com [], use um único índice ou ":" em todas as dimensões menos uma.',
  linearGrowthMatrix: () => 'Não é possível aumentar uma matriz com índice linear; use dois índices (A(i,j)).',
  // Concatenação e intervalos
  concatMismatch: (p) => (p.dir === 'h'
    ? `Concatenação horizontal com número de linhas diferente (${p.a} e ${p.b}).`
    : `Concatenação vertical com número de colunas diferente (${p.a} e ${p.b}).`),
  charRows: () => 'Matrizes de texto com várias linhas estão fora desta versão; use um texto por variável.',
  rangeStep: () => 'O passo de um intervalo a:p:b não pode ser NaN.',
  rangeTooLong: (p) => `O intervalo teria ${p.n} elementos, acima do limite de ${p.limit}.`,
  scalarRequired: (p) => `${q(p.what)} deve ser um escalar real.`,
  // Limites (seção 4)
  matrixTooLarge: (p) => `A matriz teria ${p.n} elementos (${p.mb} MB), acima do limite de ${p.limit} elementos.`,
  // Declarações (seção 6.1)
  declClass: (p) => `${q(p.name)} foi declarada ${p.decl}, mas recebeu ${p.got}.`,
  declSize: (p) => `${q(p.name)} tem tamanho fixo ${dims(p.r, p.c)}, mas recebeu ${dims(p.r2, p.c2)}. Para permitir outro tamanho, declare com varsize.`,
  declRedeclared: (p) => `${q(p.name)} já foi declarada como ${p.old}; não pode ser declarada de novo como ${p.decl}.`,
  // Funções
  undefinedFunction: (p) => `Função ou variável ${q(p.name)} não definida.${p.command === undefined ? '' : p.ambiguous
    ? ` ${q(p.command)} foi lido como sintaxe de comando, pois ${q(p.name)} não é variável neste ponto; se queria uma expressão, defina ${q(p.name)} antes ou ponha espaço depois do operador.`
    : ` ${q(p.command)} foi lido como sintaxe de comando: chamada de ${q(p.name)} com argumentos de texto.`}`,
  tooManyInputs: (p) => `${q(p.name)} aceita no máximo ${p.max} argumento(s) de entrada.`,
  tooFewInputs: (p) => `${q(p.name)} exige pelo menos ${p.min} argumento(s) de entrada.`,
  tooManyOutputs: (p) => `${q(p.name)} devolve no máximo ${p.max} valor(es).`,
  badArgument: (p) => `${q(p.name)}: ${p.detail}`,
  // ---- fn-env ----
  ticNotCalled: () => "Chame 'tic' antes de 'toc'.",
  // ---- fim fn-env ----
  // ---- fn-text ----
  userError: (p) => p.message,
  // ---- fim fn-text ----
  // ---- fn-linalg ----
  nonFiniteMatrix: (p) => `${q(p.op)}: a matriz não pode conter NaN ou Inf.`,
  notPositiveDefinite: () => 'A matriz deve ser definida positiva.',
  // ---- fim fn-linalg ----
  // ---- fn-control ----
  sysExpected: (p) => `${q(p.name)}: o argumento ${p.which || ''} deve ser um sistema (tf, zpk ou ss).`.replace('  ', ' '),
  sysOpUndefined: (p) => `Operação ${q(p.op)} não é definida para sistemas${p.hint ? `: ${p.hint}` : ''}.`,
  sysTsMismatch: (p) => `Os sistemas têm períodos de amostragem diferentes (${p.a} e ${p.b}); converta com c2d ou d2c antes de combiná-los.`,
  sysSISORequired: (p) => `${q(p.name)} exige um sistema SISO (uma entrada e uma saída).`,
  sysImproper: (p) => `${q(p.name)}: o sistema é impróprio (mais zeros que polos) e não tem realização em espaço de estados.`,
  sysNotInvertible: () => 'O sistema não é inversível (numerador nulo ou matriz D singular).',
  sysDelayInvalid: (p) => `${q(p.name)}: o atraso deve ser real, finito e ≥ 0${p.discrete ? ' e, em tempo discreto, um número inteiro de amostras' : ' (em segundos)'}.`,
  sysDelayNotSupported: (p) => `${q(p.name)} ainda não aceita sistemas ${p.mimo ? 'MIMO ' : ''}com atraso; ${p.mimo ? 'o atraso é só para SISO.' : p.internal ? 'este sistema tem atrasos internos (da realimentação ou de paralelo com atrasos diferentes); aproxime com pade(sys, N).' : 'aproxime o atraso com pade(sys, N).'}`,
  sysExpDelay: () => "exp de um sistema só é definida para o atraso puro exp(-T*s), com s = tf('s') contínuo e T ≥ 0.",
  sysIllPosed: () => 'Malha de realimentação mal-posta: I - H*G (termo direto) é singular.',
  sysDimMismatch: (p) => `Dimensões de sistemas incompatíveis em ${q(p.op)}: ${p.a} (saídas×entradas) e ${p.b}.`,
  sysPowerExponent: () => "Na potência de sistema 'G^n', n deve ser um escalar inteiro.",
  sysComplexGain: (p) => `Operação ${q(p.op)}: só ganhos reais combinam com sistemas.`,
  sysNeedsTs: (p) => `${q(p.name)}: a variável 'z' exige o período de amostragem, como em ${p.name}('z', Ts).`,
  sysNotContinuous: (p) => `${q(p.name)} exige um sistema de tempo contínuo.`,
  sysNotDiscrete: (p) => `${q(p.name)} exige um sistema de tempo discreto.`,
  sysNoProperty: (p) => `Sistemas não têm a propriedade ${q(p.name)} (use num, den, z, p, k, A, B, C, D, Ts, nin ou nout).`,
  // ---- fim fn-control ----
  // ---- fn-session / fn-handles ----
  noEnvironment: (p) => `${q(p.name)} precisa do ambiente do script (console e workspace); não está disponível neste contexto.`,
  badFormat: (p) => `Formato ${q(p.name)} desconhecido; use short, long, shortEng ou longEng.`,
  noOutput: (p) => `${q(p.name)} não devolve valor.`,
  figureLimit: (p) => `Limite de gráficos atingido: ${p.what} (máximo ${p.limit}).`,
  graphicsNotAvailable: (p) => `${q(p.name)} sem argumentos de saída desenha um gráfico, e os gráficos chegam na fase 7 do EEVL Scripts; peça os dados com saídas, por exemplo ${p.hint}.`,
  // ---- fim fn-session / fn-handles ----
  // ---- arquivos da pasta (fn-fileio, exec/files-session) ----
  fileNotFound: (p) => (p.noFolder
    ? `Nenhuma pasta aberta: não é possível ler o arquivo ${q(p.name)}. Abra a pasta que contém o arquivo (coluna Pasta).`
    : `Arquivo ${q(p.name)} não encontrado na pasta aberta. Abra a pasta que contém o arquivo (coluna Pasta).`),
  badFileName: (p) => `Nome de arquivo inválido ${q(p.name)}: use um arquivo da pasta aberta, com '/' entre subpastas (sem '\\', '..' nem ':').`,
  fileTooLarge: (p) => `O arquivo ${q(p.name)} é grande demais (${p.mb} MB); o limite é ${p.limit} MB.`,
  fileReadError: (p) => `Não foi possível ler o arquivo ${q(p.name)} da pasta aberta.`,
  fileHash: (p) => `O arquivo ${q(p.name)} não é o que o script declara: o sha256 da linha % @file é outro.`,
  fileLinkLimit: (p) => `O arquivo ${q(p.name)} não foi lido: um script aberto por link lê até ${p.limit} arquivos ao lado dele.`,
  fileNotSent: (p) => `O arquivo ${q(p.name)} não foi enviado ao script: o nome não é um texto literal e os arquivos da pasta passam de ${p.limit} MB no total. Escreva o nome entre aspas na chamada.`,
  tooManyFiles: (p) => `Arquivos demais gravados por um script (limite ${p.limit}).`,
  // ---- fim arquivos ----
  // ---- estruturas (struct.js) ----
  noSuchField: (p) => `A estrutura não tem o campo ${q(p.name)}${p.fields ? ` (campos: ${p.fields})` : ' (ela não tem campos)'}.`,
  structArrayField: (p) => `${q('.' + p.name)} pede uma estrutura 1×1, mas esta é ${p.size}; use s(k).${p.name} para um elemento.`,
  badFieldName: (p) => `Nome de campo inválido ${q(p.name)}: use uma letra seguida de letras, dígitos ou _ (até 63 caracteres).`,
  fieldOnNonStruct: (p) => `Não é possível criar o campo ${q(p.name)} em ${p.type}: só uma estrutura, ou uma variável nova, recebe campos.`,
  structMismatch: (p) => `As estruturas têm campos diferentes (${p.a || 'nenhum'} e ${p.b || 'nenhum'}); todos os elementos de um array de estruturas têm os mesmos campos.`,
  structShape: () => 'Arrays de estruturas são vetores linha (1×N) nesta versão; use um índice só, s(k), ou s(1, k).',
  structAssignValue: (p) => `s(k) = valor pede uma estrutura, ou [] para remover elementos; o valor é ${p.type}.`,
  tableNames: (p) => p?.name ? `A tabela não tem a variável ${q(p.name)}.` : "Use nomes válidos e únicos, um por variável. Properties é reservado.",
  tableHeight: () => "As variáveis devem ter a mesma altura.",
  tableSchema: () => "Verifique os nomes, a ordem, os tipos e as larguras das variáveis. Use números, lógicos, células ou estruturas, com o mesmo tipo em cada variável ao empilhar.",
  tableIndex: () => "Use dois índices, T(linhas,variáveis).",
  tableHeaderName: (p) => `O cabeçalho ${q(p.name)} não é um nome de variável válido ou se repete. Leia com 'VariableNamingRule', 'modify' (o padrão), que ajusta o nome e guarda o cabeçalho em T.Properties.VariableDescriptions.`,
  combinationsFactor: (p) => `O fator ${p.k} de combinations (${q(p.name)}) é ${p.what}: use um vetor, uma célula, um array de estruturas ou uma tabela, com um nível por elemento ou linha.`,
  combinationsTooLarge: (p) => `combinations daria ${p.rows} linhas (fatores ${p.factors}), acima do limite de ${p.limit} elementos. Reduza os níveis ou divida a varredura em partes.`,
  sortKey: (p) => `Não dá para ordenar pela variável${p.name ? ' ' + q(p.name) : ''} (${p.kind}): use números, lógicos ou uma célula de textos.`,
  tableRepeatedName: (p) => `O nome ${q(p.name)} aparece em mais de um fator. Dê nomes diferentes às variáveis (ou use table(..., 'VariableNames', {...}) antes).`,
  groupKey: (p) => `A variável de grupo ${q(p.name)} (${p.kind}) não serve de chave: use números reais ou lógicos de uma coluna, ou uma célula de textos.`,
  groupData: (p) => `A variável ${q(p.name)} (${p.kind}) não pode ser resumida: os métodos de groupsummary valem para números reais e lógicos.`,
  joinKey: (p) => `A chave ${q(p.name)} da tabela da ${p.side === 'left' ? 'esquerda' : 'direita'} (${p.kind}) não serve: use números reais ou lógicos de uma coluna, ou uma célula de textos.`,
  joinNoKeys: () => "As tabelas não têm variáveis de mesmo nome para servir de chave: diga quais com 'Keys', ou 'LeftKeys' e 'RightKeys'.",
  joinRepeatedKey: (p) => `A chave (${p.key}) se repete na tabela da direita: em join, cada chave da direita aparece uma vez só.`,
  joinMissingKey: (p) => `A chave (${p.key}) da linha ${p.row} da tabela da esquerda não existe na tabela da direita.`,
  fillText: (p) => `A variável de texto${p.name ? ' ' + q(p.name) : ''} só se preenche com 'constant' e um texto, 'previous', 'next' ou 'nearest' (sem 'linear' nem pontas numéricas).`,
  fillComplex: (p) => `fillmissing não preenche números complexos${p.name ? ' (' + q(p.name) + ')' : ''}: separe real(x) e imag(x).`,
  timetableTime: (p) => `O tempo de um timetable${p.name ? ' (' + q(p.name) + ')' : ''} deve ser um vetor real de uma coluna, em segundos, só com valores finitos.`,
  timetableRepeated: (p) => `O instante t = ${p.time} se repete. Diga o que fazer com 'RepeatedTimes': 'first', 'last', 'mean' ou 'step' (um degrau: o valor de antes e o de depois).`,
  timetableUnsorted: (p) => `Os tempos do timetable não estão em ordem crescente (t = ${p.time} vem depois de um tempo maior): ordene com sortrows(TT).`,
  retimeVariable: (p) => `A variável ${q(p.name)} (${p.kind}) não pode mudar de base de tempo: retime e synchronize valem para números reais e lógicos.`,
  csvQuote: () => 'Uma aspa dupla abre um campo e não fecha no arquivo. Feche a aspa ou escreva "" para uma aspa dentro do texto.',
  tableWriteColumn: (p) => `A variável ${q(p.name)} não tem representação CSV sem ambiguidade (${p.kind}). Grave outra tabela só com as variáveis de números, lógicos ou textos, por exemplo T(:, {'Caso', 'Perda_W'}).`,
  braceNotCell: (p) => `Chaves {…} servem a células e tabelas; o valor é ${p.type}. Use parênteses para indexar uma matriz.`,
  cellMultiple: (p) => `c{…} escolheu ${p.n} posições; aqui as chaves leem ou gravam uma posição por vez. Use c(…) para ter outra célula.`,
  cellAssign: (p) => `c(…) = valor numa célula pede outra célula, como c(2) = {valor}, ou [] para apagar; o valor é ${p.type}. Use c{2} = valor para guardar o próprio valor.`,
  cellConcat: () => 'Para juntar com [ ], todos os valores têm de ser células. Ponha o valor entre chaves: [c, {x}].',
  tableBraceAssign: () => 'T{…} = valor ainda não grava numa tabela. Use T.nome = coluna para trocar uma variável inteira.',
  tableIndexAssign: () => 'T(…) = valor ainda não grava numa tabela. Use T.nome = coluna para trocar uma variável inteira.',
  structArgs: () => "struct precisa de pares nome, valor, por exemplo struct('a', 1, 'b', 'texto').",
  // ---- fim estruturas ----
  // ---- modelos .evlm (fn-evlm.js) ----
  evlmArgs: (p) => `${q(p.name)} recebe o arquivo .evlm e os parâmetros em pares nome, valor ou numa estrutura: ${p.name}('modelo.evlm', 'Kp', 10) ou ${p.name}('modelo.evlm', p).`,
  evlmBadValue: (p) => `O valor do parâmetro ${q(p.name)} deve ser um número, um vetor ou matriz real, um texto ou true/false; é ${p.type}.`,
  modelArgs: () => "component recebe o modelo e os parâmetros em pares nome, valor: component('mosfet', 'Ron', 0.05) ou component('cargas/rl.evlm', 'R', 2, 'pins', pins).",
  modelBad: (p) => `O valor de ${q(p.name)} não é um modelo de component(...) válido (em ${p.field}): use component(...) para montá-lo.`,
  evlmInvalid: (p) => `O modelo ${q(p.file)} não pode ser simulado com esses valores:\n${p.detail}`,
  evlmFailed: (p) => `A simulação de ${q(p.file)} falhou: ${p.detail}`,
  parforEvlmFile: (p) => `${q(p.name)} não foi enviado aos Workers do parfor: escreva o nome do arquivo .evlm como texto no corpo do parfor ou nas funções que ele chama (por exemplo simulate('modelo.evlm')).`,
  parforSimpleC: () => 'blocos simple_c precisam do compilador C, que não roda dentro de parfor: use for para este modelo.',
  asyncOnly: (p) => `${q(p.name)} espera o resultado do simulador e só pode ser chamada pelo nome, num script ou numa função; não por feval nem por handle (@${p.name}).`,
  asyncInSyncCall: () => 'Uma função que chama simulate ou validate não pode ser usada aqui: ode45, integral, arrayfun e afins a chamam sem esperar. fminsearch, fminbnd e fzero esperam; no Fast Run, passe a função direto a elas (@f, @(x) ... ou uma variável do mesmo script ou função) ou use o Run.',
  // ---- fim modelos .evlm ----
};

export function formatRuntimeMessage(code, params = {}) {
  const fn = RUNTIME_MESSAGES_PT[code];
  return fn ? fn(params) : `Erro de execução (${code}).`;
}

/** Erro de execução do script: `code`, `params` estáveis; `message` em pt-BR. */
export class ScriptError extends Error {
  constructor(code, params = {}) {
    super(formatRuntimeMessage(code, params));
    this.name = 'ScriptError';
    this.code = code;
    this.params = params;
  }
}

export const fail = (code, params) => { throw new ScriptError(code, params); };
