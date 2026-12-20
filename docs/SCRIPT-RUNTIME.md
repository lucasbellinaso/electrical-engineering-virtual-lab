# EEVL Scripts — Runtime de valores (fase 2)

**Estado no baseline atual:** runtime implementado em `assets/js/script/runtime/` e chamado pelo tradutor/executor experimental. Fases e rótulos abaixo são registros do plano histórico. As funções, contratos e limitações atuais estão descritos por seção; veja também [SCRIPT-EXECUTION.md](SCRIPT-EXECUTION.md) para host e interface. As regras de linguagem estão em [SCRIPT-STUDIO.md](SCRIPT-STUDIO.md).

## Tabelas numéricas (etapa A)

Em Run e Fast Run, cada linha representa um ensaio. O identificador do ensaio deve ser uma variável explícita para sobreviver a filtros e reordenações.

~~~matlab
Caso = [1;2;3];
L = [1;2;3]*1e-3;
T = table(Caso,L);
T.C = [100;220;470]*1e-6;
A = T(T.L > 1e-3,:);
B = table(A.Caso,A.C,'VariableNames',{'id','C'});
disp(B.Properties.VariableNames)
~~~

L em H e C em F são pares por posição. A construção exige alturas iguais, sem replicação. Um vetor linha é uma variável multicoluna de um ensaio. Identificadores simples dão o nome da variável, expressões recebem Var1, Var2 etc. Os nomes devem permitir acesso por ponto, ser únicos e diferentes de Properties. A lista de textos entre chaves vai no argumento VariableNames, e a lista de Properties.VariableNames pode ser reutilizada nele.

height, width, size, class e istable consultam o esquema. T(linhas,variáveis) usa dois índices numéricos (base 1), lógicos ou dois-pontos. Linhas podem se repetir. Uma seleção vazia mantém tipos e larguras. T.x lê, cria ou substitui uma variável. Alterar a cópia preserva a origem. [A B] exige alturas iguais e nomes distintos. [A; B] exige nomes na mesma ordem, tipos (real, complexo ou lógico) e larguras iguais.

### Texto, células, estruturas e índices por nome (etapa B)

~~~matlab
Nome = {'mosfet'; 'igbt'; 'sic'};
L = [1; 2; 3]*1e-3;
Forma = {[1 2]; 5; 'x'};          % cada linha com um valor de tamanho próprio
S(1).k = 1; S(2).k = 2; S(3).k = 3;
T = table(Nome, L, Forma, S);
A = T(strcmp(T.Nome, 'igbt'), :);  % filtro por texto
B = T(:, {'L', 'Nome'});           % variáveis por nome, na ordem pedida
x = T{2:3, 'L'};                   % o valor: matriz, ou [a b] quando são várias
r = T(3, :).S;                     % um registro
~~~

- **Variáveis:** além de números e lógicos, uma variável pode ser uma célula N×w (texto como célula de textos, ou um valor de
  tamanho próprio por linha) ou um array de estruturas com N registros. A estrutura fica na orientação pública do EEVL Scripts:
  `T.S` dá o array 1×N, `T(k,:).S` um registro. Uma variável multicoluna (`X` N×2) e uma célula com matrizes (`M{k}` de qualquer
  tamanho) convivem: `T{k,'X'}` é a linha 1×2, `T.M{k}` a matriz da linha k.
- **Por nome:** `T(linhas, 'L')`, `T(linhas, {'L','C'})` (nomes únicos) e `T{linhas, variáveis}`, que aceita nomes, números,
  máscaras e `:`, e repetições. Um nome que não existe diz qual é.
- **Empilhar:** `[A; B]` confere também o tipo de cada variável, a largura das células e os campos (na mesma ordem) das estruturas.
- **Ainda não:** `T(…) = valor` e `T{…} = valor` (troque a variável inteira com `T.nome = coluna`), e o tipo `string` do MATLAB
  (texto vai numa célula de textos).

O módulo table.js guarda altura, nomes e colunas em buffers do runtime. O limite maxElements vale para a soma dos elementos de todas as variáveis (complexos contam duas vezes), antes de alocar os dados de seleção ou empilhamento. O Workspace e os snapshots incluem os nomes na contagem. O console mostra as linhas (etapa E, abaixo) e até 32 variáveis.

### Arquivos e registros (etapa C)

~~~matlab
T = readtable('ensaios.csv');                       % tipos por coluna; cabeçalho original em VariableDescriptions
T = readtable('br.csv');                            % ; e vírgula decimal detectados
writetable(T(:, {'Caso', 'Perda_W'}), 'ranking.csv');
writetable(T, 'planilha.csv', 'Delimiter', ';', 'DecimalSeparator', ',');
S = table2struct(T);  U = struct2table(S);          % um registro por linha, ida e volta
~~~

- **readtable** lê texto delimitado da pasta aberta, pelos mesmos ganchos de `readmatrix` (o tradutor lista o nome literal
  para o host enviar o arquivo). Delimitador entre `, ; tab |` e vírgula decimal são detectados; `'Delimiter'`,
  `'DecimalSeparator'`, `'ReadVariableNames'`, `'TreatAsMissing'` e `'FileType', 'text'` fixam. Cada coluna vira números
  (campo vazio ou ausente vira NaN), lógicos (só quando todos os campos são true/false) ou célula de textos (vazio vira `''`).
  Campo entre aspas é sempre texto: `"123"` fica `'123'`; `""` dentro de aspas é uma aspa.
- **Nomes:** `'VariableNamingRule', 'modify'` (padrão) troca cada trecho inválido por `_`, põe `x` antes de um nome que não
  começa por letra e numera repetidos; o cabeçalho original fica em `T.Properties.VariableDescriptions`. `'preserve'` só aceita
  cabeçalhos que já são nomes válidos e únicos (o EEVL não guarda nomes arbitrários) e diz qual não é.
- **writetable** grava números com todos os algarismos (a leitura devolve o mesmo double), NaN como campo vazio, Inf como
  `Inf`/`-Inf`, lógicos como `true`/`false` e texto entre aspas quando ele poderia ser lido como outra coisa (delimitador, aspas,
  número, true/false, vazio). Variável com várias colunas sai como `nome_1, nome_2...`. Estrutura, complexo e célula que não é
  texto são recusados com o nome da variável, em vez de virar algo que não volta igual.
- **table2struct** devolve um registro por linha num array 1×N (a orientação das estruturas do EEVL; o MATLAB dá N×1) e, com
  `'ToScalar', true`, uma estrutura 1×1 com as variáveis inteiras. **struct2table** faz o caminho inverso: campos lógicos,
  numéricos (escalares ou linhas de mesmo tamanho), estruturas e, no resto, célula. Numa estrutura 1×1, cada campo já é uma
  variável; `'AsArray', true` a trata como um registro.

### Varreduras e ordenação (etapa D)

~~~matlab
L = (1:10)*1e-3; C = (1:5)*100e-6; fsw = (10:10:100)*1e3;
Casos = combinations(L, C, fsw);              % 500 linhas; fsw varia mais rápido
Ranking = sortrows(Aptos, 'Perda_W');          % estável; [B, i] = sortrows(...) dá a ordem
head(Ranking, 3)                               % tail(T, k); 8 linhas se k for omitido
summary(Casos)                                 % s = summary(T) devolve uma estrutura
~~~

- **combinations** gera uma linha por configuração, com o último fator variando mais rápido. Repetições ficam, e um fator vazio
  dá zero linhas com o esquema definido. Um fator é um vetor numérico ou lógico (linha ou coluna: os dois são N níveis), uma
  célula vetor, um array de estruturas (um registro por nível) ou uma tabela (uma linha por nível, com as suas variáveis). Os
  nomes vêm dos argumentos que são variáveis simples, como em `table`, senão `Var1`, `Var2`...; um nome em dois fatores é
  recusado. O número de linhas e o custo de todas as variáveis são conferidos antes de alocar, e o erro mostra os fatores
  (`10000×10000×100`), as linhas e o limite.
- **sortrows** ordena tabelas, matrizes e células de textos de forma estável: por todas as variáveis (ou colunas), por nome,
  por célula de nomes, por número (negativo = decrescente) ou por máscara, com uma direção para todas ou uma célula com uma por
  chave. Números complexos comparam por módulo e depois ângulo, lógicos põem false antes de true e textos seguem os códigos dos
  caracteres. NaN vai para o fim em `'ascend'` e para o começo em `'descend'`; `'MissingPlacement', 'first'`/`'last'` fixa.
  Estrutura e célula que não é texto são recusadas com o nome da variável.
- **summary** sem saída imprime, por variável, o tamanho, o tipo, mínimo, mediana e máximo dos números (sem os NaN, contados em
  NumMissing), true/false dos lógicos e textos vazios. Com saída, devolve uma estrutura com um campo por variável (`s.L.Median`).

### Console e Workspace (etapa E)

- **Console:** `T` e `disp(T)` mostram o tamanho, os nomes sublinhados e as linhas, como o MATLAB. Números no formato atual,
  alinhados à direita e sem fator de escala comum (cada subcoluna decide fixo ou científico); lógicos como `true`/`false`; células
  como na exibição de células; estruturas como `1×1 struct`. Até 40 linhas aparecem todas; acima disso, as 20 primeiras e as 5
  últimas, com a contagem das omitidas e como vê-las (`head`, `tail` ou o Workspace). Até 32 variáveis.
- **Workspace:** o botão ⊞ no valor de uma tabela abre o visualizador (`experiments/scripts/table-view.js`, lógica pura em
  `table-view-core.js`): tamanho, nomes, unidades (as descrições, onde `readtable` guarda o cabeçalho original) e tipos, e as
  linhas numa grade virtual. Só a janela visível, com 8 linhas de folga, existe no DOM; a rolagem troca o texto dessas linhas. Os
  números de cada subcoluna usam um formatador decidido uma vez com todos os valores, para o formato não mudar ao rolar.
- **Ordenar a vista:** clicar num nome alterna crescente, decrescente e a ordem original, com as regras de `sortrows` (estável,
  NaN no fim em crescente e no começo em decrescente); a tabela não muda, e a coluna `#` mostra a linha original. A memória extra
  é a ordem, 4 bytes por linha; os valores são lidos no lugar.
- **Limites:** o Workspace recebe o valor de uma tabela até 10⁶ elementos (os mesmos de `ws`; ver SCRIPT-EXECUTION.md); acima
  disso só chega o resumo, e o visualizador mostra o esquema (até 200 variáveis) e como ver as linhas com `head(T, k)` ou
  `T(linhas, :)`.
- **Stop, clear e nova execução:** com o visualizador aberto, o Workspace novo (inclusive o snapshot restaurado por Stop)
  redesenha a vista mantendo a ordenação e a rolagem; se a variável sumiu ou deixou de ser tabela, a vista avisa.
- **Medições** (Node, `tests/script-table-view.test.mjs`, 4 variáveis numéricas): abrir 0,5 ms com 500 linhas, 4 ms com 10 mil e
  48 ms com 1 milhão; uma janela de 40 linhas em menos de 0,4 ms; ordenar 3 ms com 10 mil e cerca de 450 ms com 1 milhão (só a
  vista chega a esse tamanho com uma variável, pelo limite de 10⁶ elementos). Em Chrome, `scripts/lib/studio-table-view-checks.mjs`
  (`--only-table-view`, também no CI) mede abrir, rolar, ordenar e a memória com 500, 10 mil e 240 mil linhas.

### Casos, simulate, parfor e AI Connection (etapa F)

- **Descritores numa tabela:** uma variável pode ser um array de descritores de `component(...)` (`combinations(Carga, fsw)`).
  `p = table2struct(T(k, :))` devolve os parâmetros do caso k, com o descritor no seu campo, prontos para `simulate(arquivo, p)`.
- **parfor:** a tabela de casos entra na região, só para leitura, e cada iteração lê a sua linha; ver SCRIPT-PARFOR.md, "Tabelas
  de casos". As saídas continuam numéricas e prealocadas, e a tabela de resultados é montada fora do laço.
- **AI Connection:** `readtable` e `writetable` usam os mesmos arquivos de `readmatrix` e `writematrix`, na pasta do projeto ou
  nos arquivos enviados, e o resultado volta no pacote de arquivos; o catálogo (`experiments/ai-connection/tools.json`) e a
  orientação da conexão citam as funções de tabela.

### Grupos, junções e ausentes (etapa G)

~~~matlab
G = groupsummary(Resultados, 'Carga', {'mean', 'max'}, 'Perda_W');   % GroupCount, mean_Perda_W, max_Perda_W
C = join(Ensaios, Componentes, 'Keys', 'Modelo');                    % as variáveis de Componentes, na ordem de Ensaios
R = rmmissing(Medidas);                                              % sem as linhas com NaN ou ''
F = fillmissing(Medidas, 'linear', 'SamplePoints', Medidas.t);       % 'EndValues' decide as pontas
~~~

- **Ausente:** NaN num número (real ou complexo) e `''` numa célula de textos; lógicos e estruturas nunca são ausentes.
- **groupsummary:** uma linha por combinação das variáveis de grupo (números ou lógicos de uma coluna, ou textos), em ordem
  lexicográfica estável, a 1.ª variável sendo a chave principal (a mesma comparação de `sortrows`), com `GroupCount` e uma variável `método_dado` por método (`mean`, `sum`, `min`, `max`, `range`,
  `median`, `std`, `var`, `nnz`, `nummissing`) e variável de dados (números e lógicos; sem dados, todas as numéricas que não são
  grupo). Os métodos ignoram os NaN; um grupo só com NaN dá NaN (0 em `sum` e `nnz`). `min`, `max` e `range` percorrem os valores em um
  laço (grupos de milhões de linhas); `mean`, `median`, `var` e `std` não estouram sem necessidade (`mean` de `[1e308 1e308]`
  é `1e308`, `std` de `[-1e308 1e308]` é `1.4142135623730951e308`); só a variância que não cabe no double, e a soma, dão
  `Inf`. `var` e `std` com `Inf` dão NaN. Os nomes de saída (`GroupCount`, `método_dado`) são cortados em 63 caracteres e,
  se repetirem, ganham `_1`, `_2`… Um valor ausente na chave forma um grupo
  próprio, no fim; `'IncludeMissingGroups', false` o tira. Uma tabela sem linhas dá zero grupos com o esquema completo.
- **join:** acrescenta a `A` as variáveis de `B` da linha com a mesma chave, mantendo a ordem e as repetições de `A`. Chave padrão:
  as variáveis de mesmo nome; `'Keys'`, ou `'LeftKeys'` com `'RightKeys'`, escolhem. Cada chave de `A` precisa existir em `B`,
  e as de `B` não se repetem; o erro mostra a chave e a linha. Chaves compostas não colidem (texto com separadores ou NUL);
  chave ausente (NaN ou `''`) não combina com nada, nem com outra ausente (erro se estiver em `A`); texto e número não se
  juntam. Uma variável que não é chave e existe dos dois lados ganha os
  sufixos `_left` e `_right` (o MATLAB usa os nomes das tabelas), cortando o nome para caber em 63 caracteres e numerando se
  o resultado já existir.
- **rmmissing:** tira as linhas com algum ausente (num vetor, os elementos); `'MinNumMissing', n` e `'DataVariables'`. A 2.ª saída
  marca as linhas tiradas, com a orientação do vetor (linha para vetor linha, coluna nos demais casos).
- **fillmissing:** coluna a coluna, `'constant'` v, `'previous'`, `'next'`, `'nearest'` (empate: o seguinte) ou `'linear'` (pela
  posição ou por `'SamplePoints'`, finito e crescente; a interpolação não estoura, e `[-1e308 NaN 1e308]` dá `0` no meio). `'EndValues'`: `'extrap'` (padrão: o método também nas pontas; `linear` prolonga a
  reta dos dois pontos mais próximos), `'none'`, `'previous'`, `'next'` ou um número. Texto só com `'constant'` e um texto,
  `'previous'`, `'next'` e `'nearest'`; complexo é recusado. A 2.ª saída marca o que foi preenchido.

### Séries no tempo (etapa H)

~~~matlab
Med = timetable(t_med, Vo, 'VariableNames', {'Vo_med'});        % tempo em segundos na 1.ª variável, Time
Sim = timetable(r.t, r.signals.VM, 'VariableNames', {'Vo_sim'});
S = synchronize(Med, Sim, 'union', 'linear');                     % base comum; NaN fora dos dados
U = retime(Cmd, Med.Time, 'previous');                            % comando discreto: retenção de ordem zero
~~~

- **timetable** é uma tabela cuja primeira variável é o tempo, em segundos (vetor real de uma coluna, finito): `timetable(t, x, y)`,
  `'SampleRate'`, `'TimeStep'` com `'StartTime'`, `'RowTimes'`; `table2timetable`, `timetable2table` e `istimetable`. Seleção,
  `sortrows`, troca de variável e empilhamento mantêm o tipo enquanto o tempo continua sendo a primeira variável. Diferença do
  MATLAB: o tempo é um número, não `duration`/`datetime`, aparece em `Properties.VariableNames`, e `istable` também é verdadeiro.
- **retime** e **synchronize** trocam a base de tempo com política declarada:
  - método: `'fillwithmissing'` (padrão: só os instantes que existem), `'fillwithconstant'` (`'Constant'`), `'previous'`
    (retenção de ordem zero), `'next'`, `'nearest'`, `'linear'`, ou `'mean'`, `'sum'`, `'min'`, `'max'`, `'count'` por intervalo
    `[t(i), t(i+1))` (NaN ignorados);
  - pontas: fora do intervalo dos dados dá NaN; `'EndValues', 'extrap'` aplica o método também fora (linear prolonga o primeiro e
    o último segmento; previous mantém o último valor) e um número o usa;
  - tempos repetidos: erro, que diz o instante, até que `'RepeatedTimes'` diga `'first'`, `'last'`, `'mean'` ou `'step'`. Com
    `'step'` o instante repetido é um degrau, com o valor de antes e o de depois: a interpolação não o atravessa, e no instante vale
    o de depois. É a forma de não interpolar através de uma descontinuidade.
    Na agregação (`mean`, `sum`, `min`, `max`, `count`) a opção vale quando dita (`'error'` recusa; `'first'`, `'last'` e `'mean'`
    reduzem o grupo a uma amostra); sem ela, todas as amostras contam, como em `'step'`.
  - robustez: a interpolação usa pesos quando `yb - ya` ou a distância entre instantes estouram (`[-1e308 1e308]` dá `0` no meio),
    e `mean`, `min`, `max` e `sum` vêm de `robust-stats.js` (sem `Math.max(...x)`, que estoura a pilha com centenas de milhares de
    amostras).
  - base nova: um vetor crescente, `'regular'` com `'TimeStep'` ou `'SampleRate'` (do primeiro ao último instante); um instante gerado
    que difere de um instante dos dados por menos de `1e-9 * TimeStep` (erro de `0.1 * 3`) passa a ser o do dado, e a última amostra não se perde; em
    `synchronize`, também `'union'` (padrão), `'intersection'`, `'first'` e `'last'`. Os tempos dos dados precisam estar em ordem
    crescente (`sortrows(TT)`). Nomes repetidos entre timetables ganham `_1`, `_2`.
- **Verificação** (`tests/script-timetable.test.mjs`): duas bases conhecidas (seno a 100 Hz e cosseno a 1/0,013 Hz) alinhadas com
  erro dentro de h²/8·max|f''|; perto de um degrau marcado com `'step'` o erro é zero, e sem a marca a interpolação espalha o
  degrau (o teste confere que o erro passa de 0,5); um comando discreto com `'previous'` sai exato.

### Validação integrada e exemplos (fechamento das etapas A–H)

- **Buck real:** [buck_perdas.evlm](evlm/examples/buck_perdas.evlm) troca a chave (MOSFET ou IGBT, parâmetro de modelo
  `SwitchModel`) e a frequência; grava `Q1_Ploss`, `D1_Ploss` e `Q1_Tj`. `tests/script-table-buck.test.mjs` varre as seis
  configurações (2 chaves × 20, 40 e 80 kHz), calcula a perda média na janela de regime `t >= 10 ms`, filtra por Tj, ordena por
  perdas, confere `for` e `parfor` bit a bit nos dois modos e exporta/reimporta o ranking em CSV. A referência independente é a
  fórmula fechada do buck (erro de 4 % a 7 %, atribuído à tensão de saída real, ~11,3 V, contra os 12 V ideais da referência).
- **Exemplos do catálogo** (menu Exemplos do EEVL Scripts): `parameter-sweep` (500 configurações), `semiconductor-selection`
  (MOSFET × IGBT com modelo médio) e `experimental-comparison` (ensaio × simulação com `timetable`, `rmmissing`, `retime` e
  `synchronize`, dados sintéticos). `tests/script-table-examples.test.mjs` confere os três contra referências em JavaScript puro.
- **Tempo e memória** com 500, 10 mil e 1 milhão de linhas: [validation/script-tables-performance.md](validation/script-tables-performance.md)
  (`scripts/bench-script-tables.mjs`). Rastreabilidade das etapas: [SCRIPT-TABLES-TRACEABILITY.md](SCRIPT-TABLES-TRACEABILITY.md).

## Células

~~~matlab
c = {1, 'abc'; [1 2 3], {}};   % qualquer valor em cada posição
x = c{2, 1};                    % o conteúdo de uma posição
c{3, 2} = 7;                    % grava; a célula cresce, com [] no meio
d = c(:, 2);                    % outra célula
c(1, :) = [];                   % apaga linhas
c(2) = {'novo'};                % c(i) = {valor}
v = {}; v{end+1} = 3;           % end vale nas chaves
nomes = {'a'; 'bb'}; ok = strcmp(nomes, 'a');
~~~

- **Valor:** `{type: 'cell', rows, cols, items}`, com os itens coluna a coluna, como os números de uma matriz
  (`runtime/cell-core.js`). As posições de `c(i)`, `c{i}`, `c(i) = …` e `c{i} = …` saem das mesmas regras de índice das matrizes
  (`runtime/cell.js`). Uma célula dentro de `{…}` fica como item: não se junta. `[c, d]` e `[c; d]` juntam células; `[c, 2]` é
  `cellConcat`.
- **Chaves leem e gravam uma posição por vez:** `c{:}` com várias posições é `cellMultiple` (não vira lista de argumentos, como no
  MATLAB). `c{2}(3) = v`, `s.c{1} = v` e `c{1}.a.b = v` gravam pelo mesmo caminho das estruturas. Chaves numa matriz são
  `braceNotCell`; numa função, `braceOnFunction` na tradução.
- **Funções:** `cell`, `iscell`, `iscellstr`, `num2cell`, `cell2mat`; `strcmp`, `strcmpi`, `strncmp` e `strncmpi` comparam texto
  com cada posição (o resultado é lógico na forma da célula); `ismember` aceita textos numa célula; `isequal`, `size`, `numel`,
  `isempty`, `class` e a transposta funcionam. `cellfun` fica para depois.
- **Exibição:** uma grade com o resumo de cada posição (`{[1]}`, `{'abc'}`, `{2×3 double}`), até 50 linhas e 12 colunas.
- **parfor:** células não entram na iteração (`parforUnsupported`).

## Arquivos

| Arquivo | Conteúdo |
| --- | --- |
| `runtime.js` | Ponto de entrada: reexporta tudo abaixo (o objeto `rt` do código gerado) |
| `value.js` | Formas canônicas, `makeMatrix`, `canon`, conversões (`toMatrix`, `fromRows`, `toRows`), `COLON`, limites (`setLimits`) |
| `fn-evlm.js` | `simulate` e `validate` de modelos `.evlm` (seção "Modelos .evlm") |
| `struct.js`, `fn-struct.js` | Estruturas e arrays de estruturas 1×N; `struct`, `isstruct`, `isfield` (seção "Estruturas") |
| `errors.js` | `ScriptError` com `code` e `params` estáveis; mensagens em pt-BR |
| `ops.js` | Operadores elemento a elemento com broadcasting, comparações, lógicos, transpostas e operações matriciais (`*`, `/`, `\`, `^`) |
| `indexing.js` | `subsref`, `subsasgn` (com crescimento e remoção por `[]`), `endValue`, `colon` (intervalos), `horzcat`/`vertcat` |
| `format.js` | `formatValue` e `formatDisp`: `format short`, `long`, `shortEng`, `longEng`; textos fixos em pt-BR, en e es |
| `decl.js` | `declare`, `checkAssign`, `redeclare`: verificação dinâmica de `int real complex bool char sys`, tamanho fixo e `varsize` |
| `registry.js` | Function Registry (`lookup`, `callFunction`, `names`): junta as entradas próprias (construção, `sqrt`, `log`, `sin`, reduções, `max`/`min`) com as dos módulos `fn-*.js` e rejeita nomes repetidos |
| `fnlib.js` | Utilitários dos módulos de funções: conversão de argumentos, `unary` (elemento a elemento), `zip` (broadcasting de dois argumentos), núcleos complexos, `entry` (formato das entradas) |
| `fn-elementary.js` | Trigonométricas, hiperbólicas, `log10`, `log2`, `floor`/`ceil`/`fix`/`sign`, `rem`, `hypot`, `nthroot` e as variantes `complexasin`, `complexacos`, `complexacosh`, `complexatanh`, `complexlog10`, `complexlog2` |
| `fn-arrays.js` | `horzcat`/`vertcat`/`cat`, `fliplr`, `flipud`, `circshift`, `tril`, `triu`, `find`, `any`, `all`, `nnz`, `sort`, `unique`, `cumsum`, `cumprod`, `dot`, `cross` |
| `fn-env.js` | Testes (`isequal`, `isnan`, `isreal`, `ismember`, `isscalar`...), `xor`, constantes (`pi`, `Inf`, `NaN`, `eps`, `i`/`j`, `true`/`false`, `intmax`...), `rand`, `randn`, `randi`, `randperm`, `rng`, `tic`, `toc` |
| `fn-text.js` | `sprintf`, `fprintf`, `num2str`, `mat2str`, `str2double`, `strcmp` e variantes, `strcat`, `upper`, `lower`, `strtrim`, `strrep`, `error`, `warning`, `assert`; exporta `sprintfCore` para o executor |
| `fn-linalg.js` | Álgebra linear sobre o core: `det`, `inv`, `pinv`, `rank`, `trace`, `norm`, `cond`, `lu`, `qr`, `chol`, `svd`, `eig`, `expm`, `logm`, `sqrtm`, `null`, `orth`, `kron`, `diag`, `reshape` |
| `fn-signal.js` | Polinômios (`roots`, `poly`, `polyval`, `polyfit`, `polyder`, `polyint`, `conv`, `deconv`, `residue`), sinais (`fft`, `ifft`, `fftshift`, `ifftshift`, `filter`, `butter`, `filtfilt`, `unwrap`, `xcorr`, `freqz`, `hamming`, `hann`, `blackman`) e estatística/numérico (`std`, `var`, `median`, `mode`, `trapz`, `cumtrapz`, `diff`, `interp1`, `logspace`, `meshgrid`) |
| `fn-analysis.js` | Análise de sinais simulados sobre o núcleo `assets/js/core/spectrum.js`: `fftplot`, `thd`, `rms`, `winstats`, `sigfreq`, `mag2db`, `db2mag` (ver abaixo) |
| `fn-dsp.js` | Sinais e espectro básicos sobre `assets/js/core/waveforms.js`, `assets/js/core/psd.js` e `core/special.js`: `pow2db`, `db2pow`, `sinc`, `rectpuls`, `tripuls`, `square`, `sawtooth`, `chirp`, `upsample`, `downsample`, `hilbert`, `periodogram`, `pwelch`, `bandpower`, `qfunc`, `qfuncinv` (ver [Sinais e espectro básicos](#sinais-e-espectro-básicos-fn-dspjs)) |
| `fn-stats.js` | Estatística descritiva, duas variáveis e histogramas: `quantile`, `prctile`, `iqr`, `range`, `bounds`, `skewness`, `kurtosis`, `mad`, `zscore`, `cummax`, `cummin`, `movmean`, `cov`, `corrcoef`, `histcounts`, `hist` (ver "Estatística e probabilidade" abaixo) |
| `fn-special.js` | Funções especiais, distribuição normal e combinatória: `erf`, `erfc`, `erfinv`, `erfcinv`, `normpdf`, `normcdf`, `norminv`, `gamma`, `gammaln`, `beta`, `betaln`, `factorial`, `nchoosek` |
| `sys.js` | Tipo sistema (seção 7.2): `{type: 'sys', kind: 'tf' \| 'zpk' \| 'ss', Ts, nin, nout, core}`, imutável; conversões, interconexão e os operadores com sistemas, chamados por `ops.js` (`G*H`, `G+H`, `G-H`, `G/H`, `k*G`, `G^n`); propriedades (`sysProperty`: `num`, `den`, `A`...) |
| `fn-control.js` | Construtores e dados (`tf`, `zpk`, `ss`, `tf('s')`, `tfdata`...), `series`, `parallel`, `feedback`, `minreal`, análise (`pole`, `zero`, `damp`, `dcgain`, `bode`, `margin`, `freqresp`, `isstable`...), dados de gráficos (`nyquist`, `nichols`, `pzmap`, `rlocus`), respostas no tempo (`step`, `impulse`, `lsim`, `initial`, `stepinfo`), `c2d`/`c2dm`/`d2c`/`d2d` e projeto (`ctrb`, `obsv`, `place`, `acker`, `lyap`, `care`, `dare`, `lqr`, `dlqr`, `lqe`, `dlqe`) |
| `fn-session.js` | Funções de sessão: `disp`, `print`, `clc`, `clear`, `format`, `who` (usam os ganchos da sessão e `writeOutput`; `maxOut: 0`) e as puras `class` e `π` |
| `fn-handles.js` | Funções que recebem função (handle): `ode45`, `ode23`, `fzero`, `fsolve`, `integral`, `fminsearch`, `fminbnd` |
| `fn-fileio.js` | Dados numéricos em arquivos da pasta aberta: `readmatrix`, `csvread`, `dlmread`, `writematrix`, `csvwrite`, `dlmwrite` (ver "Arquivos de dados" abaixo) |
| `delimited.js` | Texto delimitado <-> números, sem acesso a arquivos: detecção de delimitador e decimal, cabeçalho, `Range`, `formatG` (`%.Ng`) |
| `io.js` | Canais de saída (`fprintf`) e de avisos (`warning`): o executor instala os destinos com `setOutputSink`/`setWarningSink`; sem destino, o texto fica num buffer (`takeOutput`, `takeWarnings`). Também guarda o gancho da sessão (`setSession`/`getSession`, abaixo) |

Módulos ESM puros, sem DOM e sem dependências; funcionam no navegador e no Node. As regras detalhadas e as divergências deliberadas do Octave estão no comentário inicial de cada arquivo, para não haver duas cópias que possam divergir.

## Formas canônicas dos valores

| Valor | Representação |
| --- | --- |
| double real escalar | `number` (o caminho rápido do modo rápido depende disso) |
| lógico escalar | `boolean` |
| texto (`char`) | `string`; `''` é 0×0 |
| matriz | `{type: 'matrix', rows, cols, dims: null, re: Float64Array, im: Float64Array \| null, logical}`, column-major |

Todo resultado passa por `canon()`: matriz real 1×1 vira `number`, lógica 1×1 vira `boolean`, complexo 1×1 continua matriz. Complexo nunca volta a real sozinho (questão 4). `dims` vale sempre `null` na v1 e fica reservado para N-D (seção 7). Os argumentos nunca são alterados (semântica de valor).

## Regras principais

- **Real por padrão** (seção 6.1): o tipo do resultado depende só dos tipos dos argumentos. `sqrt`, `log` e `^`/`.^` com resultado que exigiria complexo dão `domainError`, com o índice do primeiro elemento e a sugestão (`complexsqrt(x)`, `complexlog(x)`, `complexpower(a, b)`).
- **Broadcasting** implícito, como no MATLAB R2016b+; dimensões incompatíveis dão `dimMismatch`.
- **Comparações com complexos:** `==` e `~=` usam real e imaginário; `<`, `<=`, `>`, `>=` só a parte real, como o MATLAB (o Octave compara o módulo).
- **Indexação** base 1, com as formas de resultado do MATLAB/Octave; mais de dois subscritos dá `tooManyDims` (seção 7). Crescimento preenche com zeros; crescimento linear de uma matriz dá `linearGrowthMatrix`.
- **Limites** (seção 4): 10⁷ elementos por matriz (`matrixTooLarge`), ajustável por `setLimits`. O limite de memória total, o de linhas do console e o envio ao workspace ficam com o executor (fase 3).
- **Declarações:** violar classe, complexidade ou tamanho fixo dá `declClass` ou `declSize`; inicializar com `[]` torna a variável `varsize`.
- **`int` (faixa e exibição):** `int` é uma restrição sobre `double`, não uma classe: `class(x)` continua `'double'` (compatível com MATLAB/Octave). `checkAssign` aceita |v| <= 2^53 - 1 (`INT_MAX` em `decl.js`) e rejeita NaN, Inf, não inteiros e |v| >= 2^53 com `declClass` ("fora da faixa exata de inteiros (±2^53)"); 2^53 é rejeitado porque 2^53 + 1 == 2^53 e um contador pararia sem erro. Todas as atribuições a variável `int` passam por `declCheck` (inteira ou indexada, escalares incluídos: `int` não é içada para o caminho de `Float64Array` direto da fase 5, que só vale para `real`). Exibição: `formatValue`/`formatDisp` aceitam `asInt`, que tira o limite de 1e9 do modo inteiro (sem notação científica); o conductor passa `asInt` para variáveis `int` na exibição implícita, `callStmt` passa os registros de declaração dos argumentos de `disp`/`print` que são variáveis (só em escopo de script e em funções do usuário; a exibição de variáveis `int` dentro de função anônima não é coberta) e `wsEntry(name, value, decl)` acrescenta `decl: 'int'` à entrada do Workspace, que mostra `int` na coluna de tipo. Doubles sem declaração seguem a regra de 9.1.
- **`idivide(a, b[, opt])`:** divisão inteira de reais inteiros (erro `badArgument` se algum não for inteiro finito), `opt` = `'fix'` (padrão, como no MATLAB), `'floor'`, `'ceil'` ou `'round'` (metades se afastam de zero); broadcasting como os operadores; `b = 0` é erro (não há saturação como nos tipos inteiros do MATLAB). Exato até 2^53 (usa o resto de `%`, sem passar por `a/b`).

## Divergências do Octave que afetam resultados

O EEVL Scripts segue o MATLAB nos pontos abaixo (detalhes nos comentários iniciais dos módulos e em [tests/script-studio/octave/README.md](../tests/script-studio/octave/README.md)):

- `A\b` retangular ou de posto deficiente devolve a solução **básica** (QR com pivotamento, como o MATLAB); o Octave devolve a de norma mínima. Exemplo: `[1 1]\5` dá `[5; 0]`, e não `[2.5; 2.5]`. NaN ou Inf no sistema dá `nonFiniteSystem`.
- `<`, `<=`, `>`, `>=` com complexos comparam a parte real; `&`, `|` e `~` com complexos dão `typeError`.
- `sum([], 1)` dá 1×0, como o MATLAB (o Octave dá 1×1).
- `max`/`min` de lógico ou texto devolvem double; com complexos, comparam módulo e depois ângulo.
- `tf`, `series`, `parallel`, `feedback`, `tfdata` e a multiplicação/soma de sistemas removem só zeros **exatos** à esquerda de num/den, como o MATLAB/Octave; coeficientes pequenos porém não nulos são mantidos (antes, ≤ 1e-14 do maior eram descartados, mudando a ordem em plantas mal escaladas como L·C ≈ 5e-8 ao lado de 3e7). `roots` só despreza líderes ≤ 1e-30 do maior. Limitação: se uma soma deveria cancelar o termo líder mas deixa resíduo de arredondamento (ex.: 0.1·3 − 0.3), o resíduo é mantido (o MATLAB também); use `minreal` ou limpe o coeficiente.
- As funções dos módulos `fn-*.js` listam as próprias divergências no comentário inicial de cada módulo. As principais: `asin(2)` e afins com argumento real dão `domainError` (use `complexasin` etc.), e nos cortes de ramo `complexasin(2)` segue o MATLAB (`1.5708 - 1.3170i`, conjugado do C99); `sprintf('%.0f', 2.5)` dá `3` (metade se afasta de zero); `sprintf` usa só a parte real de complexos; `num2str` de matriz com mais de uma linha dá `charRows`.

## Integração com o executor (fase 3)

O tradutor e o executor da fase 3 ([SCRIPT-EXECUTION.md](SCRIPT-EXECUTION.md)) cumprem as regras que o runtime deixa para eles:

- **Chamadas como instrução:** o código gerado usa `rt.callStmt` (translate/support.js). `toc` sem saída escreve `Elapsed time is X seconds.` por `writeOutput`; os valores de `tic`, `rng`, `fprintf`, `warning`, `error` e `assert` são descartados; funções com `maxOut: 0` não criam `ans`. Pedir valor de uma função sem saída (`x = disp(1)`) dá `noOutput`.
- **Estado por execução:** o condutor instala `setOutputSink`, `setWarningSink` (prefixo traduzido), `setSession` e chama `resetWarningState()` no início de cada execução. O gerador aleatório começa com semente 0 ao carregar o módulo (`resetRandom`), como antes.
- **`error`/`assert`:** a mensagem mostrada é exatamente o texto do usuário (`userError`).
- **Sistemas:** `G.num`, `G.A` etc. passam por `sysProperty` (`rt.getField`).
- **Handles:** valores de função têm `call` (gerador) e `callSync`; `ode45`, `ode23`, `fzero`, `fsolve`, `integral`, `fminsearch` e `fminbnd` usam `callSync`.
- **Semântica de valor:** no modo de depuração toda atribuição indexada passa por `subsasgn`, que devolve um valor novo, então `B = A; B(1) = 0` nunca altera `A`. A cópia na primeira escrita continua pendente para o **modo rápido** (fase 4), se ele escrever direto no `Float64Array`.

### Pendências

- **Fase 6, validação contra o Octave:** os 84 casos `p2-*` de `tests/script-studio/octave/cases.mjs` têm referência do GNU Octave 10.2.0 (P1 em 8.4.0; ver o README da pasta). O ponto de `rlocus` com ganho 5 é comparado às raízes da equação característica, não ao formato completo da saída do Octave. A comparação mostrou a orientação de `freqz` com vetor `w` (corrigida) e que o Octave devolve `p`/`z` de `pzmap` reais (o EEVL Scripts mantém complexos, como `pole`/`zero`, porque o tipo não pode depender dos valores; os casos comparam `sort(real(.))`). Pontos ainda sem referência: formato de `rlocus` e convenções de `nichols`.
- **Consistência de gráficos (decidida na fase 7):** `bode`, `step`, `impulse`, `margin`, `lsim` e `initial` ganharam `plotsWithoutOutput`: como instrução desenham (antes mostravam os dados em `ans`; nenhum teste dependia disso). Com saídas nada mudou.
- **Avisos:** `A\b` de posto deficiente e conversões de texto ainda não avisam (o MATLAB avisa).
- **Limites do executor:** o console guarda 10 000 linhas e o envio ao workspace tem teto de 10⁶ elementos; falta a estimativa de memória total (seção 4).
- **Números aleatórios:** gerador mulberry32 (core), não o Mersenne Twister do MATLAB; as sequências (de `rand`, `randn`, `randi` e `randperm`) são reprodutíveis com `rng(s)`, mas diferentes das do MATLAB.
- **Estatística, validação contra o Octave:** os 53 casos `stat-*` têm referência do Octave 10.2.0. `histcounts` não existe no Octave e é validada com casos analíticos e NumPy. O caso de `norminv` com broadcasting compara os valores com entradas expandidas no Octave. Fora do escopo desta versão: número automático de classes de `histcounts`, opções `'omitnan'`/`'Endpoints'`/`'Normalization'`, pesos em `std`/`var`/`cov`, `[R, P]` de `corrcoef`, `hist` de matriz, `quantile(x, n)`, `movmean` com vetor de tempo, funções de outras distribuições (`tpdf`, `chi2cdf`, `binopdf`...).
- **Gráficos:** 2-D e 3-D têm renderização na interface experimental (SVG/Plotly 2-D e renderizador SVG próprio 3-D; ver "Gráficos" e "Gráficos 3-D"). As limitações específicas permanecem: por exemplo, não há handles gerais de figura (`h = plot(...)`, `set`/`get`) e `contour3`, `surfc`, `meshc` não existem. Consulte as seções atuais abaixo antes de tratar qualquer item histórico como pendente.

### Achados do teste de tipos (fase 3): corrigidos

O teste sistemático do requisito 2 (`tests/script-runtime-types.test.mjs`, [tests/script-studio/types/README.md](../tests/script-studio/types/README.md)) apontou os itens abaixo; as correções têm regressões em `tests/script-runtime-fixes.test.mjs`. `KNOWN_METADATA_MISMATCHES` e `KNOWN_CRASHES` ficaram vazias; `KNOWN_VIOLATIONS` guarda só os casos aceitos.

- **Laço infinito no core (corrigido):** `expm` de matriz com norma 1 acima de ~9e307 não terminava (`s = ceil(log2(nrm / 0.5)) + 1` virava Infinity, e `lsim` herdava via `expm(A·dt)`). `core/matrix.js` agora calcula o expoente sem transbordar (resultado Inf/NaN, como o MATLAB/Octave) e entrada não finita é rejeitada com `RangeError`; o teste de tipos mantém `FORMER_HANGS` como regressão e `expm`/`lsim` recebem valores grandes na varredura. O `svd` do core também foi corrigido (U e V ortonormais em matriz de posto deficiente, ver [API.md](API.md)); o adaptador `svdColumns` de `fn-linalg.js` continua refazendo as colunas de ruído (agora redundante, mas inofensivo).

**Violações do requisito 2**

- **Corrigido:** `str2double` devolvia real ou complexo conforme o texto. Agora devolve **sempre real** (`retClass: 'alwaysReal'`); texto que é um número complexo válido (`'1+2i'`, `'3i'`) dá `badArgument` com a sugestão de converter as partes e usar `complex(a, b)`. Texto que não é número continua dando `NaN`, como o MATLAB (ver "Decisões para o autor").
- **Corrigido:** `cat(dim, ...)` com `dim ≥ 3` devolvia o operando não vazio sem converter classe e complexidade; agora aplica a mesma promoção de `dim` 1 e 2 (`cat(3, true, complex([]))` é complexo, como `cat(2, ...)`).
- **Aceitos (inerentes, o MATLAB também depende dos valores):** a forma de `strcat`/`strtrim` (comprimento do texto é um valor: `strtrim(' ')` é vazio), de `null` e `orth` (dimensão do espaço nulo/posto), de `roots` (grau após descartar zeros; a classe e a complexidade são fixas) e de `polyder`, `diff`, `deconv`, `residue` (comprimento do resultado = comprimento do argumento menos algo). O catálogo de tipos só tem "linha", então 1×2 e 1×3 contam como o mesmo tipo e a inferência não vê a diferença; classe e complexidade nunca mudam. Continuam em `KNOWN_VIOLATIONS`, com a justificativa em cada entrada.
- **Reclassificado:** `trapz(A, s)` com `s` escalar lê `s` como **dimensão** (como o MATLAB e o Octave, que só tratam `y` escalar como dado quando `x` também é escalar), então a forma segue o valor de `dim`, exatamente como `sum(A, dim)`; o teste passou a tratar essa variante como `shapeFree`, como as demais funções com `dim`. `trapz(x, y)` com `y` não escalar continua verificada por inteiro.

**Metadados**

- **Corrigido:** vazio complexo (`complex([])`) perdia a complexidade em `horzcat`, `vertcat`, `cat`, `dot`, `det`, `inv`, `expm`, `logm`, `sqrtm`, `diag`, `poly`, `polyder`, `polyint` e `trapz` (`det(complex([]))` é `1+0i`; `poly(complex([]))` e `dot([], complex([]))` também). Argumentos auxiliares que eram ignorados quando vazios (`cutoff`/`dim` de `unwrap`, `n`/`dim` de `diff`, `w` de `std`/`var`, `S` de `polyval`) agora dão `badArgument` se forem complexos, mesmo vazios (nada de complexidade ignorada em silêncio).
- **Novo:** `retKind: 'promoted'` (`horzcat`, `vertcat`, `cat`): classe por promoção sobre todos os operandos (char > double > logical), double sem operandos. Antes o registro dizia `sameAsInput`, o que era falso (`[true, 1]` é double).
- **Novo:** campo opcional `outputs` na entrada do registro (documentado no cabeçalho de `registry.js`): metadados por saída. Usado em `find` (3ª saída com classe e complexidade de X), `std`/`var` (média complexa para entrada complexa), `zpkdata`, `damp`, `care`, `dare`, `lqr`, `dlqr`, `lqe`, `dlqe`. `retClass` de `damp`, `care`, `dare`, `lqr`, `dlqr`, `lqe`, `dlqe` passou de `alwaysComplex` para `alwaysReal` (descreve a saída principal; os autovalores são a saída com `outputs` próprio).

**Exceções do JavaScript → `ScriptError`**

- `lsim` de ganho estático com `u` escalar e `t` vetor: `badArgument` (u deve ter uma linha por instante de `t`).
- `step`/`impulse`/`initial` discretos com tempo final enorme: o número de amostras é conferido contra `limits.maxElements` antes de alocar (`matrixTooLarge`).
- `repmat`, `diag`, `kron`, operadores e demais alocadores complexos: a parte imaginária é alocada por `makeMatrix(..., true)` depois da checagem de tamanho (`matrixTooLarge` em vez de `RangeError`).
- `cond`, `poly`, `polyder` com valores perto do limite do double: os `TypeError`/`RangeError` do core viram `badArgument` no adaptador (`guardCore` em `fnlib.js`; o core não mudou).


### Decisões para o autor

- **`str2double` de texto complexo:** a opção adotada é "real; texto complexo dá erro" (requisito 2 e a regra "real por padrão, exceção explícita"). A alternativa "sempre complexo" faria `str2double('3.5')` ser complexo, contra o requisito 3. O MATLAB devolve complexo para `'1+2i'`; aqui o erro manda usar `complex(a, b)` com as partes lidas em separado. Confirmar.
- **`str2double` de texto inválido continua `NaN`** (como o MATLAB), apesar do requisito 6: é a convenção documentada da função (sinaliza falha de leitura). Confirmar, ou trocar por erro.
- **Complexo vazio como argumento auxiliar** (`unwrap(x, complex([]))`, `std(x, complex([]))`...): erro, em vez de ser ignorado como o `[]` real.
- **`retClass` por saída** e **`retKind: 'promoted'`**: extensão do formato do registro; o tradutor ainda não lê esses campos.

## Arquivos de dados (`fn-fileio.js`, `delimited.js`, `io.js`)

Leitura e escrita de **dados numéricos** em arquivos de texto da pasta aberta na coluna esquerda (`.csv`, `.txt`, `.dat`, `.tsv` ou sem extensão). Sem tabelas, células nem `.xlsx` nesta versão. As referências são a documentação do MATLAB e do GNU Octave **lembrada de memória** (o ambiente de desenvolvimento não tinha `octave-cli` nem MATLAB): os testes (`tests/script-fileio.test.mjs`) usam valores escritos à mão a partir dessas regras, não referências geradas.

**Interface de sessão (contrato com o host/Worker)**, em `io.js` (reexportada por `runtime.js`). O condutor (`exec/files-session.js`, `createFileSession`) instala em `setSession` os ganchos `readTextFile(nome)` e `writeTextFile(nome, texto)`; são o **único** caminho dos arquivos: o runtime valida o nome e chama os ganchos.

| Nome | Função |
| --- | --- |
| `isValidFileName(nome)` / `checkFileName(nome)` | Regra **única** de nome (também usada pelo condutor e pela página): não vazio nem só espaços, diferente de `.`, sem `/`, `\`, `..`, `:` nem caracteres de controle; senão erro `badFileName`. Só arquivos na raiz da pasta |
| `readTextFile(nome)` | Valida o nome, chama o gancho e remove o BOM. O gancho do condutor dá `fileNotFound` (`params: { name, noFolder }`) ou os problemas de leitura (`fileTooLarge`, `fileReadError`, `fileNotSent`) |
| `writeTextFile(nome, texto)` | Valida o nome e chama o gancho: o condutor impõe os limites, acumula (o último vence), atualiza os arquivos da sessão (leitura posterior vê o escrito) e envia `files-out` |
| `setFileSession({ files, folder })`, `resetFileSession()` | **Só sem condutor** (testes em node): pasta em memória lida/escrita quando não há ganchos; `folder: null` = sem pasta |

O runtime **não** guarda lista de arquivos escritos: o que chega ao `files-out` vem só de `createFileSession().take()` (decisão da mesclagem: um único estado e uma única validação; a lógica de limites, problemas e envio parcial fica no condutor).

| Função | Formas | Semântica |
| --- | --- | --- |
| `readmatrix` | `A = readmatrix(arq, 'Delimiter', d, 'DecimalSeparator', s, 'NumHeaderLines', n, 'Range', r, 'EmptyValue', v)` | MATLAB: campo vazio ou texto -> NaN (`EmptyValue` troca só o vazio); cabeçalho automático (linhas iniciais sem número) ou `NumHeaderLines`; linhas curtas completam com NaN; linhas em branco ignoradas |
| `csvread` | `csvread(arq)`, `csvread(arq, R, C)`, `csvread(arq, faixa)` | Octave/MATLAB legado: vazio, linha curta e texto -> **0**; **sem** cabeçalho automático (`csvread(f, 1, 0)` salta uma linha); `R`, `C` e a faixa numérica `[r0 c0 r1 c1]` são **0-based** |
| `dlmread` | `dlmread(arq)`, `(arq, delim)`, `(arq, delim, R, C)`, `(arq, delim, faixa)`, `(..., 'emptyvalue', v)` | Como `csvread`, delimitador detectado se omitido (`''` também), faixa de planilha `'B2..C3'` ou `'B2:C3'` |
| `writematrix` | `writematrix(A, arq, 'Delimiter', d, 'DecimalSeparator', s, 'WriteMode', 'append')` | MATLAB: `%.15g` (0.1 -> `0.1`, pi -> `3.14159265358979`, 1e-5 -> `1e-05`), `NaN`/`Inf`/`-Inf`, lógico como 1/0, delimitador `,` padrão; vazio -> arquivo vazio |
| `csvwrite`, `dlmwrite` | `csvwrite(arq, A[, R, C])`, `dlmwrite(arq, A[, delim[, R, C]][, 'precision', p, 'newline', n, 'roffset', r, 'coffset', c, '-append'])` | MATLAB: **5 algarismos significativos** por padrão (`%.5g`: pi -> `3.1416`); o Octave 10.2 grava com precisão completa (`%.16g`), divergência deliberada; `precision` (1 a 17 ou `'%.Ng'`) muda; offsets inserem linhas/colunas vazias |

**Delimitador e decimal (leitura).** Delimitador: um caractere ou nome (`comma`, `semi`, `tab`, `space`, `bar`); espaço agrupa sequências de espaços e tabs. Sem `Delimiter`, tab, `;` e `|` são escolhidos se aparecem em todas as linhas amostradas (100 primeiras); senão escolhe-se entre vírgula e espaço o que deixa menor fração de campos não numéricos (empate: vírgula). Sem `DecimalSeparator`, `,` é inferido quando o delimitador não é a vírgula, há campos que só são números com vírgula decimal e nenhum com ponto decimal; por isso arquivos do Excel brasileiro (`1,5;2,5`) são lidos sem opções. Um arquivo de uma só coluna `1,5` / `2,5` é ambíguo e é lido como duas colunas (`1` e `5`); passe `'DecimalSeparator', ','`. Os números são reconhecidos por expressão regular explícita (sinal, parte fracionária, expoente `e`/`E`, `Inf`, `NaN`); nenhum separador é removido para "adivinhar" um valor. Aspas duplas protegem o delimitador e são removidas.

**Divergências documentadas.**
1. O nome do arquivo é usado como está (o MATLAB acrescenta `.txt` a `writematrix` sem extensão). Fim de linha `\n` (o MATLAB no Windows usa CRLF; `dlmwrite` aceita `'newline', 'pc'`).
2. `DecimalSeparator` em `writematrix` e a inferência da vírgula decimal em `readmatrix` são extensões nossas (no MATLAB só a leitura tem a opção, sem inferência). `csvread`/`dlmread` leem só com ponto decimal (como o Octave).
3. `Range` de `readmatrix`: só posição inicial/final (`'A2'`, `'A2:C9'`, `[r c]`, `[r1 c1 r2 c2]`), contada em linhas físicas do arquivo (a linha em branco conta); substitui cabeçalho automático e `NumHeaderLines`; o fim além dos dados é truncado. Sem `ReadVariableNames`, `OutputType`, `Sheet`, `CommentStyle`, `TreatAsMissing`, `ThousandsSeparator`.
4. Complexos no arquivo (`1+2i`) viram NaN (0 em `csvread`); escrever complexo, texto ou sistema é erro. `-0` é escrito como `0`.
5. Delimitador final (`1,2,`) cria uma coluna de NaN; linha só de vírgulas no começo é tratada como cabeçalho (sem número).
6. `csvwrite`/`dlmwrite` mantêm a precisão de 5 algarismos do MATLAB (o Octave usa precisão completa), que perde dados em silêncio; para precisão completa use `writematrix` ou `'precision', 15`.

## Estatística e probabilidade (`fn-stats.js`, `fn-special.js`, `randperm` em `fn-env.js`)

Pacote pedido pelo autor ("estatística utilizamos muito"). A referência de semântica é o MATLAB; os comentários iniciais dos módulos têm a lista completa. `mean`, `median`, `mode`, `std`, `var`, `min`, `max`, `sum`, `prod`, `cumsum`, `cumprod`, `sort`, `polyfit`, `trapz` e `cumtrapz` já existiam e não mudaram (conferidos: mesma convenção de `dim`, por coluna e vazio).

**Convenções comuns.** Por coluna em matrizes (primeira dimensão não singleton em vetores); o argumento `dim` (1 ou 2) escolhe a dimensão quando o MATLAB aceita (`dim` > 2 trata cada elemento como uma fatia). Só reais; complexo, mesmo vazio, dá `badArgument`; o resultado é sempre double. Fatia vazia dá NaN. **NaN:** `quantile`, `prctile`, `iqr`, `range`, `bounds`, `cummax` e `cummin` **ignoram** NaN (como o MATLAB e como `max`/`min` do registro); `skewness`, `kurtosis`, `mad`, `zscore`, `movmean`, `cov` e `corrcoef` **propagam** NaN (o padrão `'includenan'` do MATLAB). **Opções de texto não suportadas** (`'omitnan'`, `'includenan'`, `'Endpoints'`, `'all'`, `'Normalization'`, vecdim...): qualquer argumento de texto fora do dado dá `badArgument` explicando isso; para ignorar NaN remova-os antes (`x(~isnan(x))`).

| Função | Chamada | Semântica e limitações |
| --- | --- | --- |
| `quantile`, `prctile` | `q = quantile(x, p[, dim])`, `prctile(x, p[, dim])` | **Método do MATLAB e do Octave** (método 5 do Octave, "Hazen": os valores ordenados são os quantis em (k - 0,5)/n, interpolação linear, extremos abaixo de 0,5/n e acima de 1 - 0,5/n); conferido com `numpy.quantile(..., method='hazen')`. **Não é** o método 7 do NumPy usado por `quantile`/`percentile` de `core/numeric.js` (quantil 0,25 de `[1 2 3 4]`: 1,5 aqui e no MATLAB/Octave; 1,75 no core). `p` escalar ou vetor (qualquer orientação) em [0, 1] (quantile) ou [0, 100] (prctile); resultado = tamanho de `x` com `dim` trocada por `numel(p)` (`x` linha dá linha, matriz dá `numel(p)` × colunas). Mediana de n par = média dos centrais. Sem a forma de um só argumento nem `quantile(x, n)` com n inteiro > 1 |
| `iqr`, `range`, `bounds` | `iqr(x[, dim])`, `range(x[, dim])`, `[S, L] = bounds(x[, dim])` | `iqr` = quantil 0,75 - quantil 0,25 (mesmo método). `range` = máximo - mínimo (`[Inf Inf]` dá NaN). `bounds`: mínimo e máximo; fatia vazia ou só NaN dá NaN |
| `skewness`, `kurtosis` | `skewness(x[, flag[, dim]])` | `flag` 1 (padrão): momentos sem correção (M3/M2^1,5 e M4/M2², Mk = média de (x - média)^k); `flag` 0: com correção de viés (n > 2 para assimetria, n > 3 para curtose; senão NaN), como `scipy.stats` com `bias=False`. A normal tem curtose 3. Fatia **constante** dá NaN (0/0), também quando a média não é exata (`[0.1 0.1 0.1]`) |
| `mad` | `mad(x[, opt[, dim]])` | `opt` 0 (padrão): desvio absoluto **médio**, `mean(abs(x - mean(x)))`; 1: desvio absoluto **mediano**, `median(abs(x - median(x)))` (convenção do MATLAB) |
| `zscore` | `[Z, mu, sigma] = zscore(x[, flag[, dim]])` | `Z = (x - mu)./sigma`; `sigma` com N-1 (`flag` 0, padrão) ou N (1). `sigma = 0` (constante ou um elemento): divide por 1 (`Z = x - mu`) e a terceira saída continua 0 (o desvio verdadeiro) |
| `cummax`, `cummin` | `[M, I] = cummax(x[, dim])` | Acumulado; NaN ignorado (NaN iniciais ficam NaN, índice 1); `I` = índice (base 1) do primeiro valor que atingiu o extremo. Sem `'reverse'` |
| `movmean` | `movmean(x, k[, dim])`, `movmean(x, [nb na])` | Média móvel centrada. `k` ímpar: (k-1)/2 antes e depois; `k` par: k/2 antes e k/2 - 1 depois (MATLAB); `[nb na]` explícito. Pontas truncadas (`'shrink'`: média só dos elementos existentes). NaN/Inf na janela propagam como na soma direta. Janelas pequenas somam direto; com n·janela > 2·10⁶ usa somas acumuladas (erro absoluto da ordem de eps·soma dos \|x\|) |
| `cov`, `corrcoef` | `cov(x)`, `cov(x, y)`, `cov(x, opt)`, `cov(x, y, opt)`, `corrcoef(x)`, `corrcoef(x, y)` | Normalização N-1 (`opt` 0) ou N (1); N = 1 dá 0. Vetor (qualquer forma) é uma variável; matriz N×p dá p×p das colunas; `cov(x, y)` usa `x(:)` e `y(:)` e dá 2×2 (MATLAB R2018a+). Segundo argumento escalar com `numel(x)` > 1 é `opt`; com `x` escalar é `y`. `corrcoef`: r = c_ij/√(c_ii c_jj) limitado a [-1, 1], diagonal 1 se a variância é positiva e finita, senão NaN (constante), como o MATLAB. Sem `[R, P]` |
| `histcounts` | `[N, edges] = histcounts(x, nbins)`, `histcounts(x, edges)` | `x(:)`, NaN ignorado, saídas em linha. Com `nbins`: bordas igualmente espaçadas de min a max dos dados **finitos** (sem dados finitos: [0, 1]; todos iguais: v ± 0,5). Com `edges` (estritamente crescentes, podem ser ±Inf): classes [e_k, e_k+1), a última fechada. **O número automático de classes do MATLAB (Scott, Freedman-Diaconis, inteiros, bordas "bonitas") não é reproduzido**: `histcounts(x)` dá `badArgument`. Sem `'BinWidth'`, `'BinLimits'`, `'Normalization'` |
| `hist` | `[counts, centers] = hist(x[, nbins \| centers])` | Só vetor. 10 classes por padrão; centros em min + delta, ..., max - delta com delta = (max - min)/(2·nbins); dados constantes: centros inteiros em torno do valor; com `centers` as classes separam-se nos pontos médios (valor exatamente no ponto médio vai para a classe de cima; primeira classe até -Inf e última até +Inf). NaN ignorado; Inf dá erro. Sem saída (instrução) desenha as barras (`plotsWithoutOutput`, ver "Gráficos") |
| `erf`, `erfc`, `erfinv`, `erfcinv` | elemento a elemento | Reais (complexo é erro). `erfinv`: [-1, 1] (±1 dá ±Inf); `erfcinv`: [0, 2] (0 dá Inf, 2 dá -Inf); fora do domínio dá **NaN** (como o MATLAB). Core `special.js` (Cody para erf/erfc; Halley para as inversas) |
| `normpdf`, `normcdf`, `norminv` | `normpdf(x[, mu[, sigma]])` | `mu` = 0 e `sigma` = 1 por padrão, com broadcasting entre os três. `sigma` <= 0 ou NaN dá NaN (o Octave trata `sigma` = 0 como distribuição degenerada: divergência aceita). `norminv`: p fora de [0, 1] dá NaN, 0 e 1 dão ∓Inf. Usam `ndtr`/`ndtri` do core. (No MATLAB são do Statistics Toolbox; no Octave, do pacote statistics.) |
| `gamma`, `gammaln` | elemento a elemento | `gamma`: reais, negativos não inteiros pela reflexão; inteiros positivos até 171 exatos (`gamma(n + 1) == factorial(n)`); `gamma(0)` = `gamma(-1)` = ... = Inf (convenção do MATLAB/Octave), `gamma(-Inf)` = NaN, x > 171,62 dá Inf. `gammaln`: ln Γ(x) para x >= 0 (**negativo é erro**, como o MATLAB; o `lgamma` do Octave devolve ln\|Γ\|: use `log(abs(gamma(x)))`); sem estouro para x grande |
| `beta`, `betaln` | `beta(z, w)` | z, w >= 0 (negativo é erro), com broadcasting; `beta(0, w)` = Inf; `betaln` = ln Γ(z) + ln Γ(w) - ln Γ(z + w) |
| `factorial`, `nchoosek` | `factorial(n)`, `nchoosek(n, k)`, `nchoosek(v, k)` | `factorial`: inteiros >= 0 (outros, inclusive NaN, são erro como no MATLAB); n > 170 dá Inf. `nchoosek(n, k)`: coeficiente binomial exato (BigInt, um só arredondamento; sem o aviso de perda de precisão do MATLAB), 0 <= k <= n, acima do double dá Inf. `nchoosek(v, k)` com vetor: matriz C(n, k) × k das combinações dos elementos de `v(:)`, ordem lexicográfica das posições (MATLAB); k > n dá 0×k; k = 0 dá 1×0; a classe de `v` não é preservada (sempre double); mais de 10⁷ elementos dá `matrixTooLarge` |
| `randperm` | `randperm(n)`, `randperm(n, k)` | Linha com a permutação de 1..n (ou k valores distintos), Fisher-Yates parcial com o **mesmo gerador** de `rand`/`randi`: reprodutível por `rng(semente)`, mas diferente da sequência do MATLAB. n inteiro em [0, 2³²]; acima de 4·10⁶ com k pequeno usa troca esparsa (sem alocar n posições) |

Exemplos:

```
x = [4 8 15 16 23 42];
q = quantile(x, [0.25 0.5 0.75]);           % 8, 15.5, 23
[z, mu, sigma] = zscore(x);
c = corrcoef(x, x.^2);                      % 2×2
[n, e] = histcounts(x, 3);                  % contagens e bordas
p = normcdf(norminv(0.975));                % 0.975
rng(5); idx = randperm(10, 3);              % reprodutível
```

**Testes:** `tests/script-runtime-fn-stats.test.mjs` (analíticos, bordas, matrizes e `dim`, identidades como `normcdf(norminv(p)) = p`, `erf(erfinv(y)) = y`, `gamma(n + 1) = factorial(n)`; referências NumPy/SciPy em `tests/fixtures/script-stats-python.json`, gerado por `scripts/reference/gen_script_stats.py`), `tests/core-special-gamma.test.mjs` (core), o corpus dos dois modos (`tests/fixtures/script-fast-corpus.mjs`: depuração e rápido iguais), o teste de tipos (requisito 2; `type-table.json` só com acréscimos) e os casos `stat-*` do Octave. **Validação contra o Octave 10.2.0:** os 53 casos `stat-*` (`tier: 'STAT'`) têm referência e passam; `histcounts` não integra o corpus por não existir no Octave 10.2 e é coberta pelos testes analíticos e NumPy. O caso de broadcasting de `norminv` compara com entradas previamente expandidas no Octave. Divergências: `quantile` com x coluna e p linha dá 1×N no Octave e N×1 aqui (como no MATLAB); `erfinv`/`erfcinv` do Octave têm erro relativo de ~6e-13 e ~6e-10 nos extremos (o EEVL Scripts coincide com SciPy). Ver [o README do Octave](../tests/script-studio/octave/README.md).

## Atraso de transporte (etapa 1, 19/12/2026)

Sistemas SISO contínuos e discretos aceitam atraso de entrada, como no MATLAB:

```matlab
G = tf(1, [1 1], 'InputDelay', 0.5);        % atraso de 0,5 s
s = tf('s'); G = exp(-0.5*s)/(s + 1);       % o mesmo sistema
Gd = tf(0.1, [1 -0.9], 0.1, 'InputDelay', 3);   % discreto: 3 amostras
[Gm, Pm, Wcg, Wcp] = margin(2*exp(-0.1*s)/s) % exato
Gp = pade(G, 4);                            % aproximação racional
```

- **Representação** (`sys.js`, divergência 10): um único atraso de entrada por sistema SISO, em segundos (contínuo) ou
  em número inteiro de amostras (discreto). `'InputDelay'`, `'OutputDelay'` e `'IODelay'` são aceitos em `tf`, `zpk` e
  `ss` (depois dos demais argumentos) e se somam, pois são equivalentes em SISO; `G.InputDelay` lê o total e
  `G.OutputDelay`/`G.IODelay` leem 0. `exp(-T*s)` com `s = tf('s')` (T ≥ 0) é o atraso puro. MIMO com atraso é erro.
- **Exatos com atraso:** `freqresp`, `evalfr`, `bode`, `nichols`, `nyquist` (fator e^{−jωτ}; a fase do atraso é somada
  analiticamente, sem desembrulhar), `margin` (avaliação direta de L com o atraso, em `core/analysis.js`; a grade fica
  densa o bastante para que ωτ avance no máximo 0,3 rad entre amostras, até 200 000 pontos), `step`, `impulse`, `lsim`
  e `stepinfo` (`core/timeresp.js`: entrada u(t − τ) com ZOH; atraso fracionário do passo discretizado exatamente),
  `c2d` (ZOH modificado: estado aumentado com a amostra anterior, exato nas amostras para entrada constante por partes;
  os demais métodos exigem atraso múltiplo de Ts), `d2c` e `d2d`.
- **Séries e malhas:** série soma atrasos; paralelo exige atrasos iguais. Em tempo discreto, `feedback` e paralelo com
  atrasos diferentes incorporam z^{−d} à parte racional (exato). Em tempo contínuo, inversa dá erro
  (`sysDelayNotSupported`); `feedback`, paralelo com atrasos diferentes e série com sistemas desse tipo produzem
  **atrasos internos** (etapa 2, abaixo).
- **Atrasos internos (etapa 2, SISO contínuo):** representação LFT `ẋ = Ax + B1u + B2w`, `y = C1x + D11u + D12w`,
  `z = C2x + D21u + D22w`, `w_i(t) = z_i(t − τ_i)` (`core/delay-lft.js`, como os *internal delays* do MATLAB); o
  sistema é `ss` com propriedade `InternalDelay` (coluna τ, s). Laço algébrico mal posto (1 ∓ D11g·D11h = 0) dá erro.
  Exatos: `evalfr`, `freqresp`, `bode`, `nyquist`, `nichols` (H = G11 + G12Δ(I − G22Δ)⁻¹G21, Δ = diag(e^{−sτ_i}); fase de
  `bode`/`nichols` desembrulhada na grade, que por padrão tem 50 pontos por década) e `dcgain` (limite s → 0⁺ quando
  há integrador interno cancelado pela malha). `step`, `impulse`, `lsim` e `stepinfo`: estado inicial nulo, t uniforme
  a partir de 0; u com ZOH, sinais atrasados interpolados linearmente da história com limites laterais (os saltos de u
  são preservados) e aplicados como rampa em subpassos h/m ≤ τ_min/2; exato quando os sinais atrasados são afins por
  partes nos subpassos (ex.: degrau em `feedback(e^{−s}/s, 1)` em [0, 3], erro ~1e−15), senão erro O(h²) (teste de
  convergência). Tempo padrão: o do degrau da aproximação de Padé de ordem 3. `pade(sys, N)` troca cada atraso pela
  aproximação e devolve `ss` racional. Dão `sysDelayNotSupported`: `pole`, `zero`, `pzmap`, `damp`, `isstable`,
  `margin`, `rlocus`, `minreal`, conversões (`tf`, `zpk`, `c2d`...), propriedades `num`/`den`/`A`..., `initial` e
  projeto (o sistema tem infinitos polos; use `pade`). `order` dá o número de estados de A. Testes:
  `tests/core-delay-lft.test.mjs` e `tests/script-internal-delay.test.mjs`.
- **Ignoram o atraso, como o MATLAB:** `pole`, `zero`, `pzmap`, `damp`, `dcgain`, `isstable`, `order`, `tfdata`,
  `zpkdata`, `ssdata` e `initial` (o atraso é só de entrada). `rlocus` e as funções de projeto (`ctrb`, `obsv`, `lqr`,
  `place`...) recebendo sistema com atraso dão erro.
- **Exibição:** linha "Atraso de entrada: … segundos" (ou "amostra(s)") antes do período de amostragem.
- **`pade(T, N)`** devolve `[num, den]` da aproximação de ordem N (1 a 20) de e^{−sT} (`core/control.js`);
  **`pade(sys, N)`** troca o atraso contínuo de sys pela aproximação, na mesma forma.

**Testes:** `tests/script-delay.test.mjs`, contra fórmulas fechadas: e^{−sτ}/(s + 1) em frequência (inclusive
`evalfr` em ponto complexo) e no tempo (degrau e impulso com atraso fracionário; `lsim` contra uma grade 8 vezes mais
fina sem atraso), margens de L = K·e^{−sτ}/s (Pm = 90° − Kτ, ω_cg = π/(2τ), Gm = ω_cg/K), c2d com atraso fracionário
igual à resposta contínua nas amostras, discreto igual ao atraso incorporado como z^{−d}, Padé, erros e Run = Fast Run.
Sem referência do Octave nesta etapa (o pacote control do Octave não representa atrasos da mesma forma).

## Conversões de sistemas e saída em coeficientes/matrizes

O Function Registry expõe as mesmas conversões em Run e Fast Run:

| Chamada | Saída |
| --- | --- |
| `c2d(G, T[, método[, Wc]])` | Sistema discreto; preserva TF/SS/ZPK |
| `[num_z, den_z] = c2dm(num_s, den_s, T[, método[, Wc]])` | Numerador e denominador em linha (um coeficiente é escalar) |
| `[Ad, Bd, Cd, Dd] = c2dm(A, B, C, D, T[, método[, Wc]])` | Matrizes do sistema discreto; com uma saída devolve Ad |
| `d2c(Gd[, método[, Wc]])` | Sistema contínuo; preserva TF/SS/ZPK |
| `d2d(Gd, Tnovo[, método[, Wc]])` | Sistema discreto no novo período; preserva TF/SS/ZPK |

`c2dm` é somente um adaptador de entradas/saídas de `c2d`: com coeficientes,
usa o mesmo cálculo de `c2d(tf(num_s, den_s), T, método)` e devolve o equivalente
a `tfdata(..., 'v')`; com matrizes, usa o equivalente a `ssdata(c2d(ss(A,B,C,D),...))`.
Com uma saída na forma polinomial, devolve só o numerador. Coeficientes reais finitos
em potências decrescentes; aceita linha, coluna ou escalar. O denominador é mônico,
e zeros iniciais são removidos como em `tfdata`. T deve ser escalar real positivo finito.
Na forma SS aceita MIMO, exceto no método matched; D escalar zero é expandido como em ss.

Os cálculos estão em `core/discretization.js`, reutilizando `core/control.js`,
matrizes, modelos e conversões de polos/zeros existentes. O ZOH usa o `c2d(A,B,T)`
compartilhado e balanceado. A realização de Tustin foi extraída do EEVL Scripts, sem duplicá-la.
A API antiga `core/control.js:c2d(A,B,T)` continua disponível sem mudança.

| Método | Definição e limites |
| --- | --- |
| `'zoh'` (padrão) | Exponencial da matriz aumentada para c2d; logaritmo matricial principal para d2c. A inversa rejeita polos discretos reais ≤ 0. |
| `'tustin'`, `'bilinear'` | Alias exatos: s = (2/T)(z−1)/(z+1). Rejeita I−AT/2 singular na ida e Ad+I singular na volta. |
| `'prewarp'` | Tustin com α = Wc/tan(Wc·T/2), s = α(z−1)/(z+1). Exige argumento adicional Wc em rad/s, finito e 0 < Wc < π/T; a frequência não é aceita nos outros métodos. Preserva a resposta complexa em Wc. |
| `'impulse'` | Invariância ao impulso somente em `c2d`/`c2dm`, para sistemas estritamente próprios (D = 0), SISO ou MIMO. Usa g_d[k] = T·g(kT): Ad = exp(AT), Bd = T·Ad·B, Cd = C, Dd = T·C·B. A amostragem pode causar aliasing; não preserva necessariamente o ganho em DC. |
| `'matched'` | SISO: polos e zeros finitos por z = exp(sT); zeros no infinito em −1, exceto um, preservando um atraso de amostra em sistemas estritamente próprios. Ajusta ganho em DC, ou o coeficiente do limite de baixa frequência para polos/zeros na origem. A inversa remove zeros em −1 e usa log(z)/T principal; rejeita polos/zeros em zero ou no eixo real negativo (após remover zeros em −1). Pode mudar a realização SS. |
| `'euler'` | Extensão didática, Euler direto: s = (z−1)/T; Ad = I+AT, Bd = TB, Cd = C, Dd = D. Inversa algébrica A = (Ad−I)/T, B = Bd/T. Pode tornar instável um sistema contínuo estável se T for grande; não é Euler implícito. |

`d2d` usa `c2d(d2c(Gd,método),Tnovo,método)`; prewarp exige Wc abaixo de
Nyquist tanto no período original quanto no novo. Métodos matched e Euler em d2d
são extensões didáticas do EEVL Scripts. Não há recuperação de frequências além de Nyquist:
o logaritmo principal e a remoção de zeros em −1 tornam a inversa matched não única.
Polos/zeros próximos da origem usam tolerância absoluta 1e-10 na normalização do ganho;
raízes múltiplas/agrupadas e polinômios de ordem alta herdam os limites numéricos do core.
O limite em DC de matched com integrador pode diferir do ajuste em um ponto afastado
da origem usado pelo Octave. Sem suporte a foh, impulse, atrasos ou sistemas impróprios.
Matrizes de estado inversas podem ter escala diferente (mesma função de transferência).
Erros de validação do EEVL Scripts são traduzidos; detalhes numéricos do core mantêm a política
atual de fallback em pt-BR.

Exemplo solicitado: para num_s = [10], den_s = [1 30], T = 0.01 e tustin,
s = (2/T)(z−1)/(z+1) dá 10(z+1)/(230z−170). Assim,
`num_z ≈ [0.043478260869565 0.043478260869565]` e
`den_z ≈ [1 -0.739130434782609]`.

Validação: `tests/script-c2dm.test.mjs` cobre coeficientes, matrizes, MIMO/ZPK,
validação e todos os métodos em Run e Fast Run nos três idiomas (tolerância 1e-12
nos casos analíticos básicos, 1e-9 nas conversões compostas). `tests/core-discretization.test.mjs`
compara 12 discretizações e reamostragens com GNU Octave 10.2.0/control 4.1.2
(1e-9; inversas comparadas ao protótipo com 1e-7), verifica resposta complexa em Wc,
alias exato, Euler, integradores, limites e imutabilidade. As referências são geradas
por `scripts/reference/gen_discretization.m`, com discretização direta nos dois períodos;
não dependem de d2c do Octave. Índice, formas de uso e mensagens são cobertos pelos
testes da ajuda e do registro.

Referência de métodos e restrições SISO:
[MathWorks — Continuous-Discrete Conversion Methods](https://www.mathworks.com/help/control/ug/continuous-discrete-conversion-methods.html).
A sintaxe legada `'prewarp', Wc` é usada aqui; não há c2dOptions/struct no runtime.

## Sessão e funções de sessão (`io.js`, `fn-session.js`)

`setSession(hooks | null)` e `getSession()` (reexportadas por `runtime.js`). Os ganchos: `format()` (formato atual: `'short' | 'long' | 'shortEng' | 'longEng'`), `setFormat(f)`, `lang()` (`'pt-BR' | 'en' | 'es'`), `clc()`, `clearVars(nomes | null)` (`null` apaga tudo) e `variableNames()`.

| Função | Comportamento |
| --- | --- |
| `disp(a, b, ...)`, `print(...)` | Formatam cada argumento como `formatDisp` (formato e idioma da sessão). Escalares, textos e vazios não 0×0 ficam na mesma linha separados por um espaço; matrizes começam em linha nova; argumento que formata como vazio é ignorado; sempre termina com `\n`. Ex.: `print("a", 5, "b")` → `a 5 b`; `print("M:", [1 2])` → `M:` e a matriz na linha seguinte. Extensão: no MATLAB `disp` aceita um só argumento e `print` exporta figuras |
| `clc()` | Chama `clc()` da sessão |
| `clear()`, `clear("all")`, `clear("x", "y")` | Apaga tudo ou só as variáveis nomeadas (`clearVars`) |
| `format("long")` | `short`, `long`, `shortEng`, `longEng` (sem diferenciar maiúsculas); `format()` volta a `short`; `compact`/`loose` são aceitos e ignorados; outro nome dá `badFormat` |
| `who()` | Escreve os nomes ordenados (título traduzido + nomes separados por dois espaços) |
| `class(x)` | `"double"`, `"logical"`, `"char"`, `"function_handle"` ou `"tf"`/`"zpk"`/`"ss"`. Pura |
| `π` | Constante, igual a `pi` (`π(m,n)` dá matriz). Pura; o parser proíbe atribuir a ela |

Erros novos: `noEnvironment`, `badFormat`, `noOutput` (este é lançado pelo executor, `x = disp(1)`) `graphicsNotAvailable` (resto da fase 6; hoje só se uma função marcada `plotsWithoutOutput` não tiver desenho em `figures-auto.js`) e `figureLimit` (fase 7). `logical(x)` e `complex(a, b)` ficam em `fn-env.js` (acrescentadas na fase 3; `complex` devolve sempre complexo).

## Funções com handle (`fn-handles.js`)

Recebem um valor função `{ type: 'function', callSync(args, nargout) → saídas }` e usam `callSync(args, 1)[0]`. Erros da função do usuário (`ScriptError`) atravessam sem alteração; erros dos algoritmos do core viram `badArgument` com a mensagem original. Metadados: `pure: false` (chamam código do usuário, que pode ter efeitos como `disp`; o executor não deve avaliá-las em tempo de compilação), `retClass: 'alwaysReal'`, `onComplex: 'n/a'`. As opções vão como **pares nome/valor** no fim (sem diferenciar maiúsculas); nome desconhecido dá `badArgument`.

| Assinatura | Notas |
| --- | --- |
| `[t, y] = ode45(f, tspan, y0, ...)`, `ode23` | `f(t, y)` recebe `t` escalar e `y` coluna (escalar com 1 componente) e devolve coluna ou linha. `t` sai coluna e `y` com uma linha por instante. Opções: `"RelTol"`, `"AbsTol"` (escalar ou vetor), `"InitialStep"`, `"MaxStep"`, `"Refine"`. Com uma saída devolve `t` (o MATLAB devolve `sol`). O número de pontos de saída com `tspan` de 2 elementos difere um pouco do Octave (105 contra 101 com `RelTol` 1e-8); com ≥ 3 instantes sai exatamente neles |
| `[x, fval, exitflag] = fzero(f, x0, ...)` | `x0` escalar (busca de intervalo) ou `[a b]`. Opções: `"TolX"`, `"MaxIter"`, `"MaxFunEvals"`. `exitflag`: 1 raiz, 0 limite, -5 provável polo (o Octave devolve sempre 1). Sem 4ª saída |
| `[x, fval, exitflag] = fsolve(f, x0, ...)` | Resolve o sistema quadrado não linear `F(x)=0` usando o `fsolve` compartilhado de `core/solvers.js` (Newton–Raphson; Jacobiano por diferenças finitas por padrão). `x` preserva a forma de `x0` e `fval` preserva a forma devolvida por `f`. Opções em pares: `"TolFun"` (1e-8), `"TolX"` (1e-12), `"MaxIter"` (100), `"DiffType"` (`"forward"` ou `"central"`), `"LineSearch"` (0/1) e `"Jacobian"` (handle que devolve matriz n×n). `exitflag`: 1 raiz, 2 passo desprezível fora de `TolFun`, 0 limite, -2 sem passo de descida/pivô nulo, -3 divergência. Sem 4ª saída `output`; os modos `gauss-seidel`, `update` e `accel` do core não são expostos nesta interface inicial |
| `[q, errbnd] = integral(f, a, b, ...)` | Simpson adaptativo do core (não Gauss–Kronrod); `RelTol` 1e-8 e `AbsTol` 1e-10 por padrão (MATLAB: 1e-6). **`f` é chamada com escalares**, um ponto por vez (não precisa ser vetorizada). `a`/`b` podem ser `±Inf` (mudança de variável; supõe que `f` decai). Singularidade no extremo dá erro. Não convergir emite aviso `EEVL:integral:tolerance`. Opções: `"AbsTol"`, `"RelTol"` |
| `[x, fval, exitflag] = fminbnd(f, x1, x2, ...)` | Mínimo local em `[x1, x2]` pelo método de Brent do core (`core/solvers.js`: seção áurea e parábola, como o `fminbnd.m` do MATLAB); `f` é chamada com escalares reais, nunca nos extremos. Opções: `"TolX"` (padrão **1e-4**, como o MATLAB; o Octave usa outro padrão, por isso as referências fixam `TolX`), `"MaxIter"` e `"MaxFunEvals"` (500). `exitflag` 1 ou 0. Mínimo na fronteira dá `x` a ≈ `TolX` dela; `x1 > x2` é `badArgument`. Sem a 4ª saída `output` |
| `[x, fval, exitflag] = fminsearch(f, x0, ...)` | Nelder–Mead do `fminsearch.m` do MATLAB (o core só tem BFGS, então o simplex está no módulo): simplex inicial com +5%, `TolX` = `TolFun` = 1e-4, `MaxIter` = `MaxFunEvals` = 200·n. `f` recebe `x` no formato de `x0`. O Octave usa outro algoritmo; os resultados coincidem só até a tolerância |

Exemplos (pt-BR):

```
[t, y] = ode45(@(t, y) -2*y, [0 1], 1);                 % y(end) ≈ 0,1353
[x, fval] = fzero(@(x) cos(x) - x, 0.5);                % x = 0,7391
q = integral(@(x) exp(-x.^2), -Inf, Inf);               % √π
[x, fval] = fminsearch(@(x) (x(1)-1)^2 + (x(2)-2)^2, [0 0]);
[x, fval] = fminbnd(@(x) (x-2).^2, 0, 5);               % x = 2 (erro < TolX = 1e-4)
```

## Funções da fase 6 (registro completo)

Resumo do que a fase 6 acrescentou ao registro, com a semântica adotada (o comentário inicial de cada módulo tem a lista completa de divergências). Todas aceitam apenas as formas listadas; as demais dão `badArgument`. Fórmulas e métodos do core estão em [API.md](API.md).

| Função | Chamada | Semântica e limitações |
| --- | --- | --- |
| `unique` (`fn-arrays.js`) | `[C, ia, ic] = unique(A[, 'first' \| 'last' \| 'stable' \| 'sorted'])` | `C = A(ia)` e `A(:) = C(ic)`; ordem crescente (`'stable'`: da primeira ocorrência). `ia`, `ic` sempre colunas; `C` linha só para vetor linha, senão coluna. Cada NaN é distinto e vai para o fim; `-0 = 0`; complexos por módulo e ângulo (como `sort`); texto e lógico mantêm a classe. Vazios: `0×0 → 0×0`, `1×0 → 1×0`, os outros `0×1`. **Sem** `'rows'`, `'legacy'` nem `uniquetol` |
| `xcorr` (`fn-signal.js`) | `[r, lags] = xcorr(x[, y][, maxlag][, modo])` | `r(m) = Σ x(n+m)·conj(y(n))` (core `xcorr`). Segundo argumento escalar é `maxlag`, vetor é `y`; `maxlag` padrão `N−1`; modos `'none'` (padrão), `'biased'`, `'unbiased'`, `'coeff'`. `r` é linha só se as entradas são linhas; `lags` é sempre linha. Só vetores (sem multicanal); complexo suportado |
| `fftplot` (`fn-analysis.js`) | `fftplot(t, x[, opções])`, `fftplot(x, fs[, opções])`, `[f, A, dc] = fftplot(...)` | Espectro de amplitude de um lado (convenção do `dft-spectrum`: `A_0 = |F_0|/N`, `A_k = 2|F_k|/N`, corrigida pelo ganho coerente da janela). Como instrução desenha; com saídas só calcula. Tempo não uniforme (Spice, Fast Sim com eventos) é reamostrado por interpolação linear no menor passo, teto de 2^18 pontos, com aviso. Opções: `'window'` (`rect`, `hann`, `hamming`, `blackman`), `'tstart'`, `'tend'`, `'fmax'`, `'scale'` (eixo da **frequência**, `linear` ou `log`; a escala da amplitude é sempre linear, a opção dB ficou para uma etapa futura), `'detrend'` (padrão 1; `dc` é a média), `'nfft'` |
| `thd` (`fn-analysis.js`) | `[p, A, dc] = thd(t, x, f1[, N][, opções])` | Harmônicos 1 a N (padrão 10) de `f1` por soma coerente sobre períodos inteiros (sem vazamento); `p = 100·sqrt(Σ_{k=2..N} A_k²)/A_1` em **%** (diverge do `thd` do MATLAB, que dá dBc). Opções `'tstart'`, `'tend'`, `'periods'`. Como instrução, desenha barras e escreve a tabela |
| `rms` (`fn-analysis.js`) | `rms(x)` | `sqrt(mean(abs(x).^2))`: escalar para vetor, por coluna para matriz. Sem o argumento `dim` (o tipo do resultado não pode depender de valores) |
| `winstats` (`fn-analysis.js`) | `[rms, media, pp, xmax, xmin, xfinal] = winstats(t, x[, opções])` | Medidas integradas no tempo (trapézio exato do sinal linear por partes, vale para passo variável). Janela por `'tstart'`/`'tend'` ou por períodos inteiros (`'f'`, `'periods'`) terminando em `tend` |
| `sigfreq` (`fn-analysis.js`) | `[f, T] = sigfreq(t, x[, opções])` | Frequência por cruzamentos ascendentes pela média (histerese de 5 % do pico a pico, interpolação linear) ou, com `'method','fft'`, pelo pico do espectro refinado por parábola. NaN com aviso se há menos de 2 cruzamentos |
| `mag2db`, `db2mag` (`fn-analysis.js`) | `mag2db(m)`, `db2mag(d)` | `20·log10(m)` e `10^(d/20)` elemento a elemento, só real (mesmas fórmulas de `core/analysis.js`). `mag2db` de valor negativo é `domainError`; `mag2db(0) = -Inf`. Caminho para ver o espectro do `fftplot` em dB, já que a amplitude dele é sempre linear: `[f, A] = fftplot(t, u); plot(f, mag2db(A))` |
| `pq` (`fn-analysis.js`) | `[P, Q, S, FP, cosphi, P1, Q1, S1, N, PH, DI, DV, DH] = pq(t, v, i, f1[, opções])` | Potências na **última janela de 200 ms** (10 ciclos em 50 Hz, 12 em 60 Hz; outras frequências, 10 ciclos) terminando em `'tend'`, pelo núcleo `assets/js/core/power-measure.js` (v e i lineares por partes; integrais exatas). `FP = P/S` (totais) e `cosphi = P1/S1` (fundamental) são saídas **distintas**. `Q`: `'ieee1459'` (padrão, Q1 com sinal, carga indutiva > 0), `'budeanu'` ou `'fryze'` (N = sqrt(S²−P²)); `PH`, `DI`, `DV`, `DH` e `N` seguem a IEEE 1459 (S² = P1²+Q1²+PH²+DH²+DI²+DV²). `f1 = 0`: corrente contínua (Q = 0). Opções `'method'`, `'hmax'` (50), `'cycles'` ou `'window'` (s), `'tend'`. Referência didática (IEEE 1459 e IEC 61000-4-7/-30), **sem declaração de conformidade**; avisa se o passo for grosso demais para `hmax`. |
| `freqz` (`fn-signal.js`) | `[h, w] = freqz(b[, a[, n \| w]])` | `n` pontos em `[0, π)` (padrão 512, sem π) ou vetor `w` (≥ 2 elementos, rad/amostra); `h` complexo e `w` real, colunas (com `w` vetor linha, `h` e `w` saem em linha, como no Octave). `a` não é normalizada. Sem `'whole'`, `fs` nem SOS |
| `butter` (`fn-signal.js`) | `[b, a] = butter(n, Wn[, tipo][, 's'])` | Butterworth: protótipo analógico, transformação de banda e bilinear com pré-distorção `4·tan(π·Wn/2)` (`Wn` em (0, 1), normalizado por Nyquist). `tipo`: `'low'` (padrão com escalar), `'high'`, `'bandpass'` (padrão com `[W1 W2]`, ordem `2n`), `'stop'`; `'s'` dá o analógico (`Wn` em rad/s). `b` e `a` em linha, `a(1) = 1`. **Só 1 ou 2 saídas:** `[z, p, k]` não existe, porque o tipo da 1ª saída dependeria de `nargout` (use `roots(b)`, `roots(a)`). Sem `[A, B, C, D]`. Scipy: erro relativo ≤ 5e-15 (94 casos) |
| `filtfilt` (`fn-signal.js`) | `y = filtfilt(b, a, x)` | Fase zero: reflexão ímpar de `3·(max(length(a), length(b)) - 1)` amostras e estado inicial de regime (`lfilter_zi`) nas duas passagens, como `scipy.signal.filtfilt(padtype='odd')`. Variante simples, não o método de Gustafsson completo do MATLAB; resultado muito próximo, mas não idêntico ao do MATLAB/Octave nas bordas. `x` com mais de `3·ordem` amostras; só real; matriz por coluna; sem `padlen` |
| `nyquist` | `[re, im, w] = nyquist(G[, w])` | `G(jω)` (ou `G(e^{jωTs})`) em ω > 0, colunas `N×1`; `w` padrão é o de `bode` |
| `nichols` | `[mag, phase, w] = nichols(G[, w])` | Mesmos dados de `bode`: módulo absoluto e fase em graus desembrulhada |
| `pzmap` | `[p, z] = pzmap(G)` | Polos e zeros (colunas complexas), SISO |
| `rlocus` | `[r, k] = rlocus(G[, k])` | Raízes de `den + K·num`: `r(:, j)` com o ganho `k(j)` (uma linha por ramo), `k` linha. Sem `k`: `k = 0` e 100 ganhos em escala logarítmica ao redor de `kref = ρ^(n-m)·\|d0/n0\|` (não é a grade adaptativa do MATLAB); a ordem dos ramos segue a continuidade (pode diferir do MATLAB). Sistema impróprio e ganho que anula o termo líder dão `badArgument` |

**Forma dos dados de gráficos.** O MATLAB devolve `re`, `im`, `mag` e `phase` de sistemas SISO como arrays `1×1×N`. O runtime só tem matrizes 2-D (`dims` reservado na v1), então saem colunas `N×1`, como `bode` e `freqresp` já faziam; o equivalente do MATLAB é `squeeze(re)`. Unidades: frequências em rad/s (rad/amostra em `freqz`), módulo absoluto (não dB), fase em graus (`nichols`).

**Chamada sem saída.** `bode`, `step`, `impulse`, `lsim`, `initial`, `margin`, `freqz`, `nyquist`, `nichols`, `pzmap`, `rlocus` e `hist` desenham um gráfico quando chamadas como **instrução** (`rt.callStmt` chama `drawAuto` de `figures-auto.js`; o registro marca essas entradas com `plotsWithoutOutput`, o exemplo de chamada com saída, ver o cabeçalho de `registry.js`) e não criam `ans`. Com atribuição (`x = nyquist(G)`, `[re, im] = nyquist(G)`) só calculam.

## Sinais e espectro básicos (`fn-dsp.js`)

Funções de uso comum em Comunicações e Processamento de Sinais, com as convenções do MATLAB. Os cálculos ficam nos núcleos
compartilhados `core/waveforms.js` (formas de onda, funções escalares) e `core/psd.js` (sinal analítico, periodograma e Welch);
`qfunc`/`qfuncinv` usam `core/special.js`. As decisões estão no comentário inicial de `fn-dsp.js`; em resumo:

- **dB:** `pow2db(y) = 10·log10(y)` e `db2pow(d) = 10^(d/10)`, complementando `mag2db`/`db2mag` (em `fn-analysis.js`): 0 dá -Inf e valor negativo dá `domainError`, como em `mag2db`; só reais.
- **Formas de onda:** `sinc` normalizado; `rectpuls(t, w)` vale 1 em -w/2 ≤ t < w/2; `tripuls(t, w, s)` tem pico em s·w/2;
  `square(t, duty)` e `sawtooth(t, width)` têm período 2π (duty em %, width em [0, 1]); `chirp(t, f0, t1, f1, método, phi)` com
  'linear', 'quadratic' (f0 + β·t², sem o argumento de forma do MATLAB) e 'logarithmic' (f0·β^t), fase em graus e y(0) = cos(phi).
- **Reamostragem inteira:** `upsample`/`downsample(x, n, fase)` mantêm a orientação de vetores e operam por coluna em matrizes;
  `downsample` não filtra (use `filter` ou `butter` antes, para evitar aliasing).
- **`hilbert(x, n)`:** sinal analítico pela FFT, por coluna, sempre complexo; entrada complexa é erro.
- **`periodogram(x, janela, nfft, fs)` e `pwelch(x, janela, noverlap, nfft, fs)`:** só vetores reais, PSD de um lado normalizada por
  fs·Σw² (sem fs, 2π·Σw² e f em rad/amostra), nfft padrão max(256, 2^nextpow2(L)), dados dobrados quando nfft < L, saídas em
  coluna. `pwelch` usa por padrão Hamming com L = floor(N/4.5), sobreposição floor(L/2) e não remove a média dos segmentos (como o
  MATLAB; o Octave remove por padrão). Sem 'twosided', 'centered', 'power', intervalos de confiança, multicanal ou gráfico sem saída.
- **`bandpower(x)`:** potência média mean(|x|²) por coluna; as formas com faixa de frequência ainda não existem.
- **`qfunc(x) = ½·erfc(x/√2)`** e **`qfuncinv(y) = √2·erfcinv(2y)`**, NaN fora de [0, 1].

Validação: SciPy 1.18.1 (`periodogram`, `welch`, `hilbert`, `chirp`, `square`, `sawtooth`, `np.sinc`), identidades analíticas
(Parseval, envoltória de cosseno, ida e volta de dB, `downsample(upsample(x))`) e equivalência Run × Fast Run em
`tests/script-runtime-fn-dsp.test.mjs`; 15 casos do Octave 8.4.0 com o pacote signal 4.0.1 (`p2-mag2db` a `p2-pwelch-explicit` em
`tests/script-studio/octave/cases.mjs`; `p2-mag2db` e `p2-db2mag` conferem também as funções de `fn-analysis.js`). O `chirp` 'logarithmic' do Octave tem outra fase inicial (cos(a·β^t + φ), sem o -1 do
MATLAB), por isso fica fora do corpus do Octave e é conferido com o SciPy, que segue o MATLAB.

## Gráficos (fase 7)

Estado, protocolo, limites, página e CSP em [SCRIPT-EXECUTION.md](SCRIPT-EXECUTION.md) ("Figuras"). Funções em `fn-graphics.js` e `fn-graphics-more.js` (divergências no comentário inicial de cada um); todas têm efeitos (`pure: false`), maxOut 0 (`h = plot(...)` é `noOutput`; sem handles), exceto `figure` e `gcf`.

- **Sintaxe de comando aceita** (regra do MATLAB, decisão de 30/11/2026; SCRIPT-GRAMMAR.md, regra 7): `hold on`, `grid on`, `close all`, `axis equal`, `format long`, `clear a b` equivalem às formas de função `hold('on')`, `grid('on')`, `close('all')`, `axis('equal')`... O parser entrega os argumentos como texto, então estas funções recebem `char` e nada muda no runtime. Um nome que já é variável nunca é comando.
- **Figuras e eixos:** `figure()`/`figure(n)` (devolve o número), `gcf`, `clf`, `cla`, `close()`/`close(n)`/`close('all')`, `subplot(m, n, p)`, `subplot(mnp)` e `p` vetor (eixo que ocupa várias posições; eixos iguais são reativados e os sobrepostos, removidos, como no MATLAB), `sgtitle`, `drawnow` (sem efeito).
- **Séries:** `plot` (`plot(y)`, `plot(x, y)`, vários pares, matrizes por coluna, LineSpec `'-r'`, `'o--'`, `'k*'` e pares `LineWidth`, `DisplayName`, `Color`, `LineStyle`, `Marker`, `MarkerSize`, `MarkerFaceColor`, `MarkerEdgeColor`), `semilogx`, `semilogy`, `loglog`, `stem` (`'filled'`), `stairs`, `bar` (`bar(y)`, `bar(x, y)`, `bar(x, y, largura)`, `'stacked'`), `scatter` (`s`, `c`, `'filled'`; `c` pode ser cor, `[r g b]`, **vetor com um valor por ponto** (cor por valor) ou **matriz n×3 de RGB**, ver "Vários sistemas, hold e scatter com cor" abaixo), `area`. Dados complexos: `plot(z)` desenha real × imaginária; `plot(x, z)` ignora a parte imaginária com o aviso `Graphics:imaginaryIgnored`.
- **Eixos:** `title`, `xlabel`, `ylabel`, `legend` (textos, `'show'`, `'off'`, `'Location'`), `grid` (`'on'`, `'off'`, `'minor'`, sem argumento alterna), `axis([xmin xmax ymin ymax])`, `axis('equal'|'tight'|'auto')`, `xlim`, `ylim`, `text`. `xlim`/`ylim`/`axis` não devolvem os limites automáticos (a escala automática é da página).
- **Grade e rótulos automáticos (divergências do MATLAB):** eixos novos nascem **com grade** (o MATLAB começa sem; `grid('off')` desliga, `grid('on')` liga; polar já tinha). Além disso, se o script não definiu o item, a figura ganha: `xlabel` = nome do x quando todas as séries do eixo usam o mesmo x e ele é uma variável (`plot(t, y)` → "t"; `plot(y)` não gera); `ylabel` = nome do y quando há uma série e y é uma variável; **legenda** = nomes das séries (variável y ou `'DisplayName'`) quando há mais de uma série e todas têm nome (inclui `hold('on')`). "Nome simples" é um identificador sozinho como argumento: `y(:,1)`, `y.^2`, `2*y` e literais não têm nome (sem legenda se alguma série não tiver). Valem para `plot`, `semilogx`, `semilogy`, `loglog`, `stem`, `stairs` e `errorbar` (x e y); matriz Y, `Z` complexo, `bar`, `scatter`, polar e `yyaxis` não geram rótulos. `xlabel`, `ylabel`, `legend(...)` e `legend('off')` explícitos (antes ou depois do `plot`) prevalecem; `title` nunca é automático. **Como o nome chega:** o tradutor (`nameHints` em codegen-debug.js, idêntico no Fast Run) acrescenta a `rt.callStmt` um 5.º argumento com o nome de cada argumento (ou `null`), só em chamadas das funções acima (nada muda no código das demais); funções chamadas dentro de função anônima não recebem nomes. Os rótulos são calculados ao montar a especificação (`autoLabels` em figures.js, não alteram o estado do runtime) e marcados com `xlabelAuto`, `ylabelAuto`, `legend.auto` e `nameAuto` nas séries; aparecem iguais aos explícitos (também na exportação PNG/SVG).
- **hold e substituição:** com `hold('off')` (padrão) um `plot` sobre eixos que já têm séries substitui o conteúdo **e restaura as propriedades** (título, rótulos, limites, grade, legenda); sobre eixos vazios preserva o definido antes (o MATLAB restauraria). Uma chamada com várias séries (matriz, vários pares) não se substitui entre si. A ordem de cores recomeça na primeira cor e só séries sem cor explícita a avançam.
- **Gráficos acrescentados** (`fn-graphics-more.js`; mesmo estado e mesmos limites; `pure: false`, maxOut 0; mensagens de erro nos três idiomas em `messages/details.js`):
  - `histogram(x)`, `histogram(x, nbins)`, `histogram(x, edges)` e os pares `Normalization` (`count`, `probability`, `pdf`, `countdensity`, `cumcount`, `cdf`), `BinWidth`, `NumBins`, `BinEdges`, `FaceColor`, `FaceAlpha` (0,6), `EdgeColor`, `DisplayName`. A contagem é a de `histcounts` (chamada pelo registro, sem duplicar), `x` é tratado como `x(:)` e NaN é ignorado; `probability` divide pelo total de dados não NaN. **Divergências:** sem `nbins` nem bordas, o número de classes vem da regra de Scott (3,5·σ·n^(−1/3), entre 1 e 100), não do `'auto'` do MATLAB (bordas "bonitas", dados inteiros); `BinWidth` começa as bordas no mínimo dos dados; sem `BinLimits`, `Orientation`, `DisplayStyle`, `histogram2` nem objeto `Histogram`. Barras sobrepostas (`barmode` `overlay`) para `hold('on')`; até 5 000 classes.
  - `errorbar(y, err)`, `errorbar(x, y, err)`, `errorbar(x, y, neg, pos)` com LineSpec e os pares de `plot`; só vetores, `err` escalar vale para todos os pontos. Sem barras em x (seis argumentos), `'horizontal'` nem `'both'`; até 5 000 pontos.
  - `polarplot(theta, rho[, LineSpec])` (theta em radianos), `polarplot(rho)` (ângulos igualmente espaçados em [0, 2π]) e matriz (uma curva por coluna). `polar` existe no MATLAB como forma legada (não recomendada desde a R2016a) e é um alias com o mesmo efeito. Eixos polares (Plotly `scatterpolar`, SVG): theta em graus como no MATLAB, grade ligada por padrão, `title`, `legend`, `grid` e o botão Grade valem; `xlabel`, `ylabel`, `xlim`, `ylim`, `axis`, `rlim` e `thetalim` não se aplicam; o clique não fixa datatip (só hover mostra r e θ); misturar polar e cartesiano nos mesmos eixos com `hold('on')` é `badArgument`.
  - `yyaxis('left'|'right')` (só a forma de função): cria o lado direito vazio na primeira vez; `plot`, `ylabel`, `ylim`, `semilogy` e `axis` atuam no lado ativo; com `hold('off')` um novo gráfico substitui só as séries do lado ativo (e as propriedades de y desse lado), preservando título, x e o outro lado. No Plotly o eixo direito é `yaxis{17+i}` sobreposto. `polarplot` e `contour` não usam o lado direito.
  - `fill(x, y, cor)`, `fill(x1, y1, cor1, x2, y2, cor2, ...)` e matrizes (um polígono por coluna), com `FaceAlpha`, `EdgeColor` (padrão preto), `FaceColor`, `LineWidth`, `LineStyle`, `DisplayName`. Sem cor por vértice (C numérico) e **sem `patch`**. `area` já existia (curva com a área até o eixo x).
  - `contour(Z)`, `contour(X, Y, Z)`, `contour(..., n)` (n níveis equidistantes), `contour(..., v)` (vetor de níveis; `[v v]` = um nível), `'LevelList'`, `'LineColor'`/LineSpec de cor e `'LineWidth'`; `contourf` com as mesmas formas. X e Y são vetores ou matrizes de `meshgrid`. Sem níveis, escolhe de 5 a 10 valores redondos. **Divergências:** `contourf` exige níveis equidistantes (o Plotly só preenche com passo fixo); contour de níveis irregulares desenha um traço por nível; sem `clabel`, barra de cores nem `contour3`. Traço `contour` do Plotly (SVG); datatip e hover mostram x, y e z; até 100 000 células.
- **Decimação e limites:** ver SCRIPT-EXECUTION.md. `legend` com textos nomeia as séries na ordem em que foram desenhadas (como `DisplayName`).


### Vários sistemas, hold e scatter com cor (gráficos automáticos)

- **Vários sistemas por chamada.** `bode`, `step`, `impulse`, `lsim`, `initial`, `nyquist`, `nichols` e `pzmap` chamados como instrução aceitam `f(G1, G2, ...)` (como o MATLAB), cada um com cor própria e legenda automática; `margin` e `rlocus` continuam com um só sistema (`margin(G1, G2)` é `tooManyInputs`, como no MATLAB). **Formas aceitas:** `bode(G1, G2)`, `bode(G1, 'r--', G2, 'k')` (LineSpec logo depois de cada sistema, só cor, estilo e marcador), `bode(G1, G2, w)`, `step(G1, G2, Tfinal)` e `step(G1, G2, t)`; o argumento **numérico** (w, t, Tfinal, u) vem depois dos sistemas e vale para todos; os argumentos são distinguidos pelo tipo (`sys`, texto, numérico). Com saída atribuída (`[y, t] = step(G)`) nada muda e só um sistema é aceito (`tooManyInputs`). Em `lsim(G1, G2, u, t)` e `initial(G1, G2, x0)` vale a mesma regra.
- **Legenda.** O tradutor informa o nome simples de cada argumento (o mesmo mecanismo de `plot`: `nameHints` em codegen-debug.js, 5.º argumento de `rt.callStmt`; ver "Grade e rótulos automáticos"); a série leva o nome do sistema (`bode(G1, G2)` → "G1", "G2"). Argumento que não é variável (`bode(G*C, G)`) recebe **G1, G2...** pela posição. Com um só sistema e sem hold não há nome nem legenda (como antes). No Bode a legenda fica no gráfico de módulo; no Nyquist e no pzmap há uma entrada por sistema (o ramo ω < 0, o ponto -1 e os zeros ficam fora da legenda: campo `noLegend` da série, lido por figures-plot.js); `nyquist(G)` de um só sistema mantém "ω > 0", "ω < 0" e "-1". **Frequências comuns:** sem `w` e todos contínuos, usa-se uma grade comum, a união (ordenada, sem repetição) das grades automáticas de cada sistema, para as curvas cobrirem a mesma faixa mantendo a resolução em torno das ressonâncias (uma grade uniforme de 20 pontos por década, usada antes, deixava o desenrolar da fase errar em ressonâncias agudas, como a planta Rmax do exemplo de controle clássico). **Refinamento da grade automática:** `bode(sys)` contínuo sem `w` acrescenta 33 pontos em torno de cada par de polos ou zeros com ζ < 0,1 (ωn·(1 + ζ·j/2), j = -16..16), porque a fase muda ~180° numa faixa de ~2·ζ·ωn, mais estreita que o passo da grade, e o desenrolar errava por 360° (o MATLAB também refina a grade nas ressonâncias); sistemas bem amortecidos mantêm os 20 pontos por década. Vale para `bode`, `nyquist`, `nichols` e `margin` (mesma grade); discretos usam a própria.
- **hold('on') acumula.** Se os eixos atuais estão com `hold('on')`, o gráfico automático **soma-se** ao conteúdo (como `plot`) em vez de limpar a figura; ao terminar, o hold continua ligado em todos os eixos da figura (sem hold, ele é desligado como antes). Séries já existentes sem nome (gráfico feito antes do hold) ganham G1, G2... para a legenda. `bode` sob hold usa os dois eixos do subplot 2×1 (os eixos atuais de tamanho total são substituídos por eles). Isso vale também para `hist`, `freqz`, `rlocus`, `lsim` e `initial`.
- **Rótulos no idioma.** O runtime não conhece o idioma da interface; os rótulos dos gráficos automáticos ficam **em inglês**, como no MATLAB ("Time (seconds)", "Frequency (rad/s)", "Magnitude (dB)", "Bode Diagram"...), e podem ser trocados por `xlabel`/`ylabel`/`title`. Não há mecanismo de tradução nas figuras (a página traduz só os controles). Decisão mantida (docs/SCRIPT-EXECUTION.md).
- **Horizonte do `step`/`impulse` discreto.** Já é automático pela dinâmica (`defaultTime` em core/timeresp.js): K = min(1000, max(10, ⌈5τ_d⌉)) amostras, τ_d = maior 1/(-ln|z|) entre os polos 0 < |z| < 1, o mesmo critério do contínuo (5τ, τ = maior 1/|Re λ|) convertido em amostras (por exemplo, polo em z = 0,9 dá 49 amostras; em 0,97, 165). Sem polos estáveis (integrador, instável, FIR) usa τ = 1, como o contínuo. Não há comprimento fixo de 41 amostras: os 41 do servocontrolador do exemplo vêm de 5τ_d = 39,8 (polos em exp(-2π·1000·20 µs·[1 4 5 6]) → |z| = 0,882). `tests/script-multisys.test.mjs` fixa a regra. Não é a regra exata do MATLAB (que estima o tempo de acomodação de forma mais elaborada).
- **`scatter(x, y, s, C)` com cor por valor.** `C` vetor (linha ou coluna) com um valor por ponto: cor por valor num mapa de cores, escala de min(C) a max(C) (constante: max = min + 1), sem colorbar. **Divergência:** o mapa é a aproximação de 8 pontos do parula do MATLAB de `experiments/scripts/colormaps.js` (fonte única, a mesma do 3-D), não a tabela exata de 64 cores. `C` matriz n×3 (n pontos): uma cor RGB por ponto, valores de 0 a 1. Cor em texto no lugar de `s` (`scatter(x, y, 'g')`, `scatter3(x, y, z, 'g')`) vale como `C`, com `s` no padrão (como o MATLAB). `C` 1×3 é sempre uma cor única (`[r g b]`), mesmo com 3 pontos (como o MATLAB). Outro formato é `badArgument`. A série leva `cvalues`/`cmin`/`cmax` ou `pointColors` (`'#rrggbb'` por ponto); `filled` preenche; a decimação acima de 20 000 pontos também filtra as cores. Casos para conferir com o Octave: `scatter` não produz dados numéricos comparáveis (só gráfico), então não há caso novo em tests/script-studio/octave.

### Datatips de gráficos paramétricos

- `rlocus`: coordenadas do polo no plano s (ou z), ganho `K`, amortecimento `ζ`, frequência natural `ωₙ` (rad/s), constante de tempo `τ` (s) e `Overshoot (2nd order)` (%). Rótulos em inglês, conforme os demais gráficos automáticos.
- Para `s = σ + jω`, `ωₙ = |s|`, `ζ = −σ/|s|` e `τ = −1/σ` somente se `σ < 0`. Para `0 < ζ < 1`, sobressinal `100 exp(−πζ/√(1−ζ²))`; para `ζ ≥ 1`, zero. É a resposta ao degrau do **sistema padrão de segunda ordem sem zeros**, não uma previsão garantida do sistema completo.
- Polos sem decaimento (`σ = 0`) ou instáveis (`σ > 0`) não têm τ nem sobressinal estimado aplicável. Na origem, ζ é indefinido. Em discreto, usa-se `s = log(z)/Ts` (ramo principal); `z = 0` não tem equivalente finito. A estimativa discreta descreve o equivalente contínuo, não o máximo dos valores amostrados.
- Polos/zeros de malha aberta continuam identificados por seus marcadores, sem ganho atribuído.
- `bode` e `margin`: no gráfico de magnitude, o datatip inclui `Linear gain = |G(jω)|`, além das coordenadas frequência e dB. O módulo é não negativo; não é a parte real da resposta complexa.
- `nyquist` e `nichols`: frequência `ω` em rad/s; no ramo espelhado do Nyquist, a frequência é negativa.
- Os campos aparecem no hover e no datatip fixo por clique/menu, inclusive na visualização ampliada e na nova janela. Não altera os valores retornados por chamadas com saída.
- Ainda não há sintaxe de script para associar parâmetros arbitrários a `plot`: o contrato interno abaixo permite estender esse recurso sem inferir vetores automaticamente.

### Gráficos 3-D (`fn-graphics3d.js`)

O Plotly 3-D usa WebGL/regl, que gera código com `new Function` e precisa de `unsafe-eval` (proibido pela CSP e por AGENTS.md); o 3-D é desenhado por um renderizador próprio em SVG (ver "Figuras 3-D" em [SCRIPT-EXECUTION.md](SCRIPT-EXECUTION.md)). O runtime só guarda dados: eixos com `dim3: true`, câmera e séries 3-D na especificação da figura. Todas as funções têm efeitos (`pure: false`), maxOut 0, e mensagens de erro nos três idiomas (`messages/details.js`).

- **`plot3(x, y, z[, LineSpec], pares)`:** vetores do mesmo comprimento ou matrizes do mesmo tamanho (uma curva por coluna); vários trios na mesma chamada; pares `LineWidth`, `DisplayName`, `Color`, `LineStyle`, `Marker`, `MarkerSize`, `MarkerFaceColor`, `MarkerEdgeColor` (como `plot`). Série `line3`.
- **`scatter3(x, y, z[, S[, C]][, 'filled'], pares)`:** `S` área em pontos² (escalar ou vetor, padrão 36); `C` letra, nome, `'#rrggbb'`, `[r g b]` (1×3 em [0, 1]), vetor de `n` valores (cor por valor no `colormap`) ou matriz `n×3` (RGB por ponto). Série `scatter3` (`cvals` ou `crgb` quando há cor por ponto).
- **`surf` e `mesh`:** `surf(Z)`, `surf(Z, C)`, `surf(X, Y, Z[, C])`. `X` e `Y` são vetores (`x` com uma entrada por coluna de `Z`, `y` uma por linha) ou matrizes do tamanho de `Z` (`meshgrid`); `C` tem o tamanho de `Z`. Pares `FaceAlpha`, `EdgeColor`, `FaceColor`, `DisplayName`, `LineWidth`; `'flat'` e `'interp'` dão a mesma cor por face (sem Gouraud). `surf`: faces coloridas por `Z` (ou `C`), bordas pretas de 0,5 px; `mesh`: faces na cor de fundo (linhas ocultas) e bordas coloridas pelo valor. `Z` precisa de pelo menos 2×2; faces com NaN/Inf em algum vértice não são desenhadas. A série guarda `x`, `y`, `z` **planos por linhas** (mesmo tamanho), `rows`, `cols`, `cvals`, `faceColor`, `edgeColor`, `faceAlpha`. `shading('flat'|'interp'|'faceted')` troca as bordas das superfícies dos eixos atuais (sem bordas ou pretas).
- **Eixos:** `zlabel`, `zlim([min max])`/`zlim('auto')`, `view(az, el)`, `view([az el])`, `view(2)` (az 0, el 90), `view(3)` (az -37,5, el 30; é também o padrão), `axis([xmin xmax ymin ymax zmin zmax])`, `axis('equal'|'tight'|'auto')`, `colorbar()`/`colorbar('off')`, `colormap('parula'|'jet'|'gray'|'viridis')` (por eixos; o MATLAB guarda por figura; sem matriz como argumento). `title`, `xlabel`, `ylabel`, `legend`, `grid`, `hold` e `subplot` funcionam como no 2-D (grade ligada por padrão). `view` antes do gráfico vale (eixos vazios preservam); um novo gráfico com `hold('off')` sobre séries restaura o padrão. Sem `caxis`/`clim` (a escala de cor é o intervalo de Z ou de C), sem `[az, el] = view`, sem `zscale` (`xscale`/`yscale` logarítmicos não se aplicam).
- **Rótulos automáticos em 3-D:** além do 2-D, `xlabel`, `ylabel` e `zlabel` ganham o nome simples da variável quando **todas** as séries usam o mesmo nome (`plot3(x, y, z)` → x, y, z; `surf(X, Y, Z)` → X, Y, Z; `surf(Z)` só z); a legenda automática usa os nomes de z quando há mais de uma série e todas têm nome. Explícitos prevalecem; `zlabelAuto` marca o automático (`restoreFigures`/`adoptFigure` o desfazem como os demais).
- **Eixos 2-D e 3-D não se misturam** no mesmo conjunto de eixos (`badArgument`; use `subplot` ou `hold('off')`). O MATLAB aceita `plot` com `hold on` sobre eixos 3-D (z = 0); aqui isso é erro. Uma figura pode ter eixos 2-D e 3-D em `subplot`s diferentes.
- **Limites:** superfícies até **200 × 200 faces** (201 × 201 vértices, `FIGURE_LIMITS.maxSurfFaces`); acima, a matriz é **subamostrada por passo inteiro** por direção (sempre com a primeira e a última linha/coluna) e sai o aviso `Graphics:decimated3` ("superfície de R×C pontos reduzida a r×c..."); os dados do workspace não mudam. `plot3` e `scatter3` acima de 20 000 pontos são subamostrados por passo (com o último ponto) e avisam com `Graphics:decimated`. Contam para os 500 000 pontos por figura e 100 séries por eixos.
- **Referências do Octave:** as referências do repositório (`scripts/build-e2e-refs.mjs`, `scripts/build-octave-refs.mjs`) comparam variáveis do workspace; dados de figura (especificações) não são variáveis e o Octave deste ambiente não está disponível para gráficos 3-D (a comparação seria só de `get(h, 'ZData')` por handle, que o EEVL Scripts não tem). Os testes conferem os dados contra valores analíticos (`meshgrid`, `peaks` simples, hélice) em `tests/script-figures3d.test.mjs`, com paridade Run × Fast Run.

## Estruturas (`struct.js`, `fn-struct.js`)

Valores com campos nomeados, como no MATLAB: `r.a = 1`, `r.b.c = [1 2 3]`, `r.b.c(end+1) = 4`, `s(3).nome = 'x'`.

- **Forma.** `{type: 'struct', rows, cols, fields, elems}`: `fields` são os nomes na ordem de criação (a exibição segue essa
  ordem) e `elems` tem um `Map` por elemento, com exatamente esses nomes. Uma estrutura 1×1 é um array 1×1. Nesta versão os
  arrays de estruturas são vetores linha 1×N (ou vazios); `[s; t]` e `s(2, 1)` dão `structShape`.
- **Valor.** Nada é alterado depois de criado: `r2 = r; r2.a = 100` não muda `r`, e uma função que recebe `o` e faz `o.a = -1`
  devolve outra estrutura. A atribuição por caminho (`rt.setPath` em `translate/support.js`) monta de novo só o caminho que muda e
  reaproveita o resto. Cada atribuição copia a lista de campos do nível alterado e, num campo que é matriz, a própria matriz
  (`r.x(k) = v` copia `r.x`): encher um vetor grande elemento a elemento dentro de um campo custa O(n²); use uma variável e
  guarde o vetor pronto (`x = zeros(1, n); ...; r.x = x`).
- **Atribuição.** Criar o primeiro campo cria a variável; `x.a = 2` com `x` número é `fieldOnNonStruct`. `s(k).campo = v` cresce
  o array e põe `[]` nos campos dos elementos novos; um campo novo num elemento aparece vazio nos demais. `s(k) = t` pede `t`
  estrutura com os mesmos campos (em qualquer ordem; senão `structMismatch`); `s(k) = []` remove. `[s, t]` junta arrays com os
  mesmos campos. `end` dentro de um caminho vale o tamanho do que ele indexa (`s(end+1).a`, `r.x(end+1)`, também quando `r.x`
  ainda não existe). `a(1)(2) = v` continua recusado (`nestedIndexAssign`).
- **Leitura.** `r.a` pede uma estrutura 1×1 (`structArrayField` aponta `s(k).a`); campo ausente é `noSuchField`, com os campos
  existentes. `s(k)`, `s(i:j)`, `s(end)` e `for e = s` (um elemento por passo) funcionam como em matrizes linha.
- **Funções.** `struct()` (sem campos), `struct('a', 1, 'b', 'texto')` (pares; nome de campo começa por letra, até 63
  caracteres, senão `badFieldName`), `isstruct`, `isfield(s, 'nome')` (falso para quem não é estrutura), `isequal` (mesmo tamanho,
  mesmos campos em qualquer ordem e valores iguais), `class` (`'struct'`), `size`, `numel`, `isempty`. Operação numérica com
  estrutura é `typeError`. Células, `fieldnames`, `s.(nome)`, `getfield`/`setfield` e estruturas no `parfor` ficam para depois.
- **Segurança.** Os campos ficam num `Map`, nunca em propriedades de objeto, e um nome de campo precisa começar por letra:
  `__proto__`, `constructor` e afins não chegam a protótipos (`tests/script-security.test.mjs`).
- **Exibição.** `s = ...` sem `;` mostra `struct com campos:` e um campo por linha, com os nomes alinhados pelo `:`; número,
  lógico, texto de até 60 caracteres e vetor linha real de até 10 elementos aparecem inteiros, o resto como `[3×3 double]`,
  `[1×1 struct]` ou `[1×200 char]`. `disp(s)` mostra só os campos. Um array mostra o tamanho e os nomes dos campos.
- **Workspace.** A coluna Valor mostra `1×1 struct`; o botão ao lado abre os campos (ou os elementos de um array) em linhas abaixo,
  só para leitura. O snapshot copia campo a campo; uma estrutura que guarda uma função fica fora do snapshot, como uma variável
  que é função. Para os limites do painel (10⁶ elementos) e do snapshot (2,5·10⁷), cada elemento de um array de estruturas conta
  1, mais o que os seus campos guardam: um array grande com campos vazios, ou sem campos, conta o seu tamanho. A contagem
  (`deepElementCount`) usa uma pilha própria, sem recursão, e é exata em qualquer profundidade. Uma estrutura com mais de 64 níveis
  de aninhamento (`MAX_SNAPSHOT_DEPTH`) conta como acima dos dois limites: o painel recebe só o resumo e o snapshot a deixa de fora,
  e assim nem a cópia nem o `postMessage` percorrem uma árvore funda. `isequal` compara estruturas sem recursão.
- **Limite de tamanho.** Quem cresce ou junta arrays (`s(k) = t`, `s(k).a = v`, `[s, t]`) confere o número final de elementos
  antes de alocar: acima de `maxElements` (10⁷) é `matrixTooLarge`, como numa matriz, e `s(1e9).a = 1` para sem tentar alocar.

Testes: `tests/script-struct.test.mjs` (os dois modos, exibição, workspace e mensagens nos três idiomas).

## Modelos .evlm: simulate e validate (`fn-evlm.js`)

Um modelo `.evlm` da pasta aberta roda no mesmo compilador, simulador e avaliador de checks da página do Fast Sim, do terminal e da AI
Connection (`assets/js/evlm/run.js`). A redução de pontos da AI Connection (200 por padrão, no máximo 5000) não vale aqui: o script
recebe todas as amostras gravadas.

```matlab
r = simulate('buck.evlm', 'N', 3, 'D', 0.4);   % ou p.N = 3; p.D = 0.4; r = simulate('buck.evlm', p)
plot(r.t, r.signals.VM)
disp(r.passed)                                  % [] quando o modelo não tem checks
[ok, problemas] = validate('buck.evlm', 'N', 0) % sem simular
```

- **Parâmetros:** pares nome, valor ou uma estrutura 1×1 (um campo por parâmetro). Valores: número, vetor ou matriz real, texto,
  `true`/`false`. Vão ao compilador como os `values` da AI Connection: tipo, `min`/`max`, `choices`, `requirements`, `for` e variantes
  usam os mesmos valores, e um valor que viola um deles para o script com `evlmInvalid`, com os problemas e as linhas. O EEVL Scripts não
  tem `try/catch`: para seguir adiante com um valor duvidoso, confira antes com `validate`.
- **`r`:** `t` (coluna); `signals.<nome>` (coluna, ou uma coluna por canal num sinal vetorial); `time.<nome>` para cada sinal com base
  de tempo própria (discreto); `checks`, array de estruturas 1×N com os campos do avaliador (`name`, `type`, `label`, `signal`, `line`,
  `passed`, `measured`, `limit`, `text`...); `passed` (lógico, ou `[]` sem checks); `params`, os valores efetivos dos parâmetros do modelo
  principal; `info` (`file`, `points`, `steps`, `wallMs`, `output` com o texto de `init`/`post`, `warnings`). Um nome de sinal que já é nome
  de campo válido (`vo_` inclusive) fica como está; um que não é vira campo com `_` no lugar dos caracteres inválidos, sem tomar o
  nome de um válido (sufixo `_2`, `_3`...), e `info.signalNames` guarda o original. A base de tempo própria de um sinal fica em
  `r.time` com o mesmo nome de campo do sinal.
- **`validate`:** `ok` é verdadeiro quando o modelo, com esses valores, não tem erro e o Fast Sim o simula; `problemas` é um array de
  estruturas com `where`, `severity`, `code`, `line`, `col` e `message` (1×0 quando não há). Sem saída, mostra os problemas.
- **Onde roda:** o Worker do script só monta o pedido (lê o arquivo, converte os valores) e o resultado. A página compila e simula no
  Worker do Fast Sim (`exec/evlm-host.js`), como a AI Connection; um Stop encerra esse Worker. O código gerado chama `rt.callAsync` e
  espera a resposta (ver SCRIPT-EXECUTION.md, "Chamadas que esperam").
- **Otimização:** a função objetivo de `fminsearch`, `fminbnd` e `fzero` pode simular; o otimizador espera cada simulação e avalia os
  mesmos pontos que com uma função comum.

  ```matlab
  R = fminbnd(@(R) (vfinal(R) - 6.3212)^2, 200, 5000)
  function v = vfinal(R)
    r = simulate('rc.evlm', 'R', R);
    v = r.signals.VM(end);
  end
  ```

  A função pode ser nomeada (`@custo`), anônima, estar numa variável ou chegar ao otimizador como parâmetro de outra função sua
  (inclusive por várias), nos dois modos. Guardada num campo de estrutura, ela só funciona no Run.
- **Isolamento:** cada `simulate` começa do estado inicial do modelo: o estado `persistent` dos blocos `script` e o `static` dos blocos
  `simple_c` não passam de uma chamada para a outra (`tests/evlm-run-isolation.test.mjs`: A, B, A dão a primeira e a terceira iguais bit
  a bit). O Worker do Fast Sim é reaproveitado entre as chamadas e o C de um `simple_c` é compilado uma vez por código.
- **Limites:** `simulate`/`validate` são chamadas pelo nome, no script, em funções do usuário (inclusive em cadeia) e em anônimas. Por
  handle (`@simulate`) ou `feval` são erro (`asyncOnly`; `asyncHandle` na tradução do Fast Run). `ode45`, `integral`, `arrayfun` e afins
  chamam sem esperar: uma função que simula ali é `asyncInSyncCall`, antes de qualquer simulação. Dentro de `parfor` rodam no Worker da
  própria iteração, com o mesmo resultado do `for` (docs/SCRIPT-PARFOR.md, "Simulações .evlm").

- **Modelos substituíveis (`component`, `ismodel`):** `Q = component('mosfet', 'Ron', 0.05)` monta o descritor de um parâmetro de modelo
  do .evlm (docs/evlm/PROPOSTA-MODELOS-SUBSTITUIVEIS.md): uma estrutura 1×1 de campos fixos, `evlm` (`'model/1'`), `source` (`catalog`,
  `local` ou `file`, pela forma do primeiro argumento: `'#rl'` é um submodelo do próprio arquivo, `'rl.evlm'` ou `'rl.evlm#sub'` um
  arquivo da pasta), `ref`, `params` e `pins`. Por ter sempre os mesmos campos, `Q(1) = component(...); Q(2) = component(...)` é um
  array de estruturas comum. `pins.p = 'd'; Q = component('mosfet', 'pins', pins)` liga portas de nomes diferentes; `'pins'` só é
  reservado aqui. Um valor inválido é erro no próprio `component`. O descritor vai em `simulate('m.evlm', 'SwitchModel', Q)`, por pares
  ou por estrutura, e volta em `r.params.SwitchModel` (com `{expr}` para o que no .evlm era uma expressão), pronto para ser mandado de novo.
  `ismodel(x)` confere o envelope; um `evlm`, `source` ou `ref` alterado à mão é recusado no pedido.
- **Arquivos .evlm pedidos por `component('x.evlm')`:** a página lê, antes da execução, só os .evlm que o modelo, os arquivos que ele
  pede e o próprio script pedem (`prepareRunFiles`, experiments/scripts/files-io.js), pelo caminho e não pela busca de funções: subpastas
  (`component('Semicondutores/SiC/C3M0065100K.evlm')`), `../` enquanto o caminho fica dentro da pasta, e nomes com hífen, espaço ou iguais
  a uma função reservada. O Worker do script refaz a pré-passagem com esses textos (`collectFiles`, assets/js/evlm/files.js), que segue
  as regras léxicas do .evlm: uma referência num comentário ou dentro de um texto não conta, nem para os limites (32 arquivos, 8 níveis,
  2 milhões de caracteres por arquivo). Um limite ultrapassado é um diagnóstico próprio, diferente de arquivo ausente. O resultado do
  núcleo traz `dependencies` com o SHA-256 de cada arquivo lido.

Testes: `tests/script-evlm.test.mjs` (os dois modos, igualdade com o núcleo e com a AI Connection, otimização, erros e mensagens),
`tests/evlm-replaceable-files.test.mjs` (`component`, `ismodel`, descritores em `simulate`/`validate`, otimização sobre um parâmetro
interno e arquivos .evlm),
`tests/evlm-run-isolation.test.mjs` (isolamento entre execuções) e
`tests/browser/script-exec.js` (o caminho completo pela página e pelo Worker do Fast Sim).

## Erros

`ScriptError {code, params, message}`, com os códigos listados em `RUNTIME_MESSAGES_PT` (`errors.js`). Como nos erros de sintaxe ([SCRIPT-GRAMMAR.md](SCRIPT-GRAMMAR.md)), só `code` e `params` são estáveis; a linha do script será acrescentada pelo tradutor.

## Testes

| Arquivo | Cobertura |
| --- | --- |
| `tests/script-multisys.test.mjs` | gráficos automáticos com vários sistemas, hold, horizonte do step discreto e scatter com cor |
| `tests/script-runtime-ops.test.mjs` | operadores |
| `tests/script-runtime-indexing.test.mjs` | indexação, intervalos, concatenação |
| `tests/script-runtime-format.test.mjs` | formatação, incluindo todos os exemplos da seção 9.1 |
| `tests/script-runtime-decl.test.mjs` | declarações |
| `tests/script-runtime-registry.test.mjs` | registro de funções |
| `tests/script-runtime-fn-elementary.test.mjs`, `-fn-arrays`, `-fn-env`, `-fn-text` | funções dos módulos `fn-*.js` |
| `tests/script-runtime-fn-linalg.test.mjs`, `-fn-signal`, `-fn-control`, `tests/script-runtime-sys.test.mjs` | adaptadores do core e tipo sistema |
| `tests/script-figures3d.test.mjs` | gráficos 3-D: especificações, rótulos automáticos, tamanhos incompatíveis, subamostragem, sincronização |
| `tests/script-runtime-session.test.mjs`, `tests/script-runtime-handles.test.mjs` | ganchos da sessão e funções de sessão; funções com handle (referências do Octave 8.4, tolerâncias nos comentários dos testes) |
| `tests/script-runtime-types.test.mjs`, `tests/script-runtime-fixes.test.mjs` | invariância do tipo do resultado em relação aos valores (requisito 2) e regressões das correções dela |
| `tests/script-runtime-numpy.test.mjs` | comparação independente das funções numéricas dos módulos `fn-*.js` com referências de mpmath (30 dígitos) e numpy (`tests/script-studio/numpy/refs.json`) |
| `tests/script-figures.test.mjs` | estado de figuras e gráficos automáticos (ver SCRIPT-EXECUTION.md) |
| `tests/script-runtime-octave.test.mjs` | comparação com referências do GNU Octave ([tests/script-studio/octave/README.md](../tests/script-studio/octave/README.md)); só o caso P2 de `rlocus` fica `todo` até a referência ser gerada |
| `tests/core-fminbnd.test.mjs`, `tests/core-signal-xcorr-freqz.test.mjs` | `fminbnd`, `xcorr` e `freqz` no core |
| `tests/core-signal-butter.test.mjs` | `butter`, `filtfilt`, `lfilterZi` e `lfilter` com `zi` contra o scipy ([fixtures/signal-scipy-refs.json](../tests/fixtures/signal-scipy-refs.json), gerado por `python3 scripts/build-scipy-signal-refs.py`) |

As referências de mpmath/numpy são geradas por `python3 scripts/build-numpy-refs.py` (ferramenta de desenvolvimento; exige numpy e mpmath), que cobre as funções novas enquanto não há Octave disponível para elas. As referências do Octave são geradas por `node scripts/build-octave-refs.mjs` (ferramenta de desenvolvimento) e comparadas com tolerância relativa de 10⁻¹², relativa à escala da matriz.

### Exportação programática de figuras

`exportgraphics(gcf, 'figura.svg')`, `exportgraphics(2, 'figuras/bode.png', 'Resolution', 300, 'BackgroundColor', 'none')`. Captura a figura no instante da chamada e exporta na interface com renderizadores existentes, tamanho fixo de 640 × 480 pixels lógicos (96 DPI), paleta clara, fundo branco por padrão, PNG de 1 a 600 DPI com metadados pHYs. Caminhos relativos criam subpastas na pasta aberta; sem pasta, download com `/` substituído por `__`. Sobrescrita segue a política existente. Máximo 32 pedidos e 1 milhão de pontos por execução. Erros de gravação/renderização aparecem na interface; a exportação não bloqueia a execução numérica. AI Connection headless ainda não exporta figuras.

## Estilos científicos e LaTeX nas figuras

`set(groot, 'DefaultFigurePlotStyle', 'ieee-single')` define o padrão para novas figuras (raiz numérica 0; Run integral reinicia o padrão); `figure(2, 'PlotStyle', 'ieee-double')`, `figure('PlotStyle', 'nature')`, `set(gcf, 'PlotStyle', 'science')` e `get(gcf, 'PlotStyle')` são as formas individuais. Não há handles de eixos/curvas, nem outras propriedades em set/get. `default` preserva o visual existente. Os presets vêm de figure-styles.js; o estilo não altera os dados. Propriedades explícitas de curvas prevalecem sobre defaults. O estilo de uma figura anterior não muda ao configurar a raiz. Exportação usa tamanho físico e DPI do estilo (Resolution explícito prevalece).

`title`, `sgtitle`, `xlabel`, `ylabel`, `zlabel`, `legend`, `text` e DisplayName das variantes de plot com parseProps aceitam texto comum e matemática entre $...$ (auto). Par nome-valor Interpreter = 'latex' (todo o texto), 'none' (literal), 'auto'. Um dólar isolado no modo auto é literal; em strings do EEVL Scripts a barra invertida é literal. Anotações textuais são 2-D. Os rótulos são processados pelo KaTeX local e exportados em contornos. Texto literal do renderer permanece SVG text. A reserva de espaço do Plotly usa o texto-fonte, não a geometria exata da equação; fórmulas longas e fontes de publicação ainda requerem validação visual. O caminho headless sem navegador rejeita estilo científico/LaTeX e indica o renderer browser. Notação automática por dimensões, formas annotation/xline/yline e editor visual não fazem parte desta etapa.

### MathNotation e altura física (experimental)

`set(groot, 'MathNotation', 'auto'|'none')` controla a notação automática. `figure(1, 'MathNotation', 'none', 'Height', 100)` permite definir exceções por figura; Height é em mm (10 a 1000), sem alterar a largura do preset. `latexname(A, 'none')` preserva o nome; `latexname(A, 'auto')` restaura o padrão; uma expressão LaTeX sobrescreve a notação automática. Rótulos explícitos permanecem intactos. Validação visual e integração completa com Workspace/datatips pendentes.

`synchronize` trata como o mesmo instante os tempos de séries diferentes que diferem menos de 1e-9 do menor passo positivo
(por exemplo `0.3` e `0.1*3`): a união os funde, a interseção os casa e `retime` usa o instante da base. Com passos
genuinamente diferentes nada se funde.
