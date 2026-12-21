# Tabelas do EEVL Scripts: tempo e memória com 500, 10 mil e 1 milhão de linhas

Medição pedida pela proposta de tabelas (#545, seção 6): construção, seleção, ordenação, resumo por grupo, transferência entre
Workers e visualização, separadas do tempo do solver. Reprodução: `node --expose-gc scripts/bench-script-tables.mjs` (acrescente
`--json` para os números em JSON; `--sizes` e `--reps` mudam os tamanhos e as repetições). Documentação das tabelas:
[SCRIPT-RUNTIME.md](../SCRIPT-RUNTIME.md); rastreabilidade: [SCRIPT-TABLES-TRACEABILITY.md](../SCRIPT-TABLES-TRACEABILITY.md).

## Ambiente e método

- Node v26.13.1, win32 x64, Intel(R) Core(TM) Ultra 7 155H (22 núcleos), 5 repetições
- Fast Run, com o tradutor e o runtime reais em Node (sem Worker, sem navegador): `tests/helpers/run-script.mjs`. Cada etapa é um
  trecho de script executado sobre as mesmas variáveis; o tempo inclui a tradução do trecho (uns 0,2 ms) e vale como mediana e
  p95 de 5 repetições (3 com 1 milhão de linhas), depois de uma execução de aquecimento.
- Tabela de 4 variáveis `double` (`a`, `b`, `c` quase uniformes em [0, 1) e `k` com 100 valores). Memória: crescimento de
  `heapUsed + arrayBuffers` entre antes e depois da etapa, com `gc()` duas vezes e uma pausa para os buffers serem liberados,
  sem o que o resultado fica retido: é a memória que o resultado ocupa, não o pico da etapa.
- **Transferência:** `snapshotValue` seguido de `structuredClone` (o que o `postMessage` faz com o valor do Workspace) e, para o
  parfor, o `structuredClone` das entradas e das saídas de cada bloco em `tests/helpers/parfor-host.mjs`. O Worker real do
  navegador não entra: a medição é a cópia, sem o escalonamento.
- **Visualização:** a lógica pura do visualizador (`table-view-core.js`: esquema, formatadores, ordem e janela de linhas) e os
  dados de uma figura `plot(a, b)`; o desenho (DOM e SVG) não é medido aqui. No navegador, `scripts/lib/studio-table-view-checks.mjs`
  mede abrir, rolar, ordenar e a memória com 500, 10 mil e 240 mil linhas.

## Resultados

### 500 linhas

| Etapa | mediana (ms) | p95 (ms) | memória (MiB) | nota |
| --- | ---: | ---: | ---: | --- |
| construção: table(a,b,c,k) | 0.45 | 0.76 | 0.00 | 4 colunas double |
| construção: combinations (8x8x8) | 0.51 | 0.92 | 0.02 | produto cartesiano |
| seleção: T(a<0.5 & b>0.2, :) | 0.55 | 0.77 | 0.02 |  |
| ordenação: sortrows(T, 'c') | 0.59 | 1.42 | 0.02 | estável, 1 chave |
| ordenação: sortrows(T, {'k','c'}) | 0.67 | 1.07 | 0.05 | 2 chaves |
| resumo: groupsummary(T, 'k', 'mean', 'a') | 0.50 | 1.68 | 0.00 | 100 grupos |
| transferência: snapshot do Workspace + postMessage | 0.09 | 0.10 | 0.02 | 0.0 MiB de dados |
| transferência: parfor de 500 iterações lendo T (2 Workers) | 3.21 | 3.34 | 0.00 | inclui o clone das entradas e das saídas |
| visualização: abrir o visualizador (esquema + formatadores) | 0.18 | 0.44 | 0.00 |  |
| visualização: janela de 40 linhas (rolar) | 0.09 | 0.21 | 0.01 |  |
| visualização: ordenar a vista por uma coluna | 0.39 | 0.64 | 0.00 | só a ordem: 4 bytes por linha |
| visualização: figura plot(a, b) com N pontos | 0.71 | 0.87 | 0.00 | dados da figura, sem desenhar |

### 10.000 linhas

| Etapa | mediana (ms) | p95 (ms) | memória (MiB) | nota |
| --- | ---: | ---: | ---: | --- |
| construção: table(a,b,c,k) | 0.28 | 0.30 | 0.00 | 4 colunas double |
| construção: combinations (22x22x22) | 1.41 | 2.78 | 0.36 | produto cartesiano |
| seleção: T(a<0.5 & b>0.2, :) | 1.16 | 1.76 | 0.01 |  |
| ordenação: sortrows(T, 'c') | 5.98 | 8.30 | 0.31 | estável, 1 chave |
| ordenação: sortrows(T, {'k','c'}) | 3.76 | 4.36 | 0.29 | 2 chaves |
| resumo: groupsummary(T, 'k', 'mean', 'a') | 4.41 | 5.02 | 0.00 | 100 grupos |
| transferência: snapshot do Workspace + postMessage | 0.49 | 0.57 | 0.31 | 0.3 MiB de dados |
| transferência: parfor de 10000 iterações lendo T (2 Workers) | 44.3 | 60.0 | 0.00 | inclui o clone das entradas e das saídas |
| visualização: abrir o visualizador (esquema + formatadores) | 1.59 | 1.77 | 0.00 |  |
| visualização: janela de 40 linhas (rolar) | 0.22 | 0.49 | 0.01 |  |
| visualização: ordenar a vista por uma coluna | 3.59 | 4.96 | 0.04 | só a ordem: 4 bytes por linha |
| visualização: figura plot(a, b) com N pontos | 5.72 | 5.87 | 0.01 | dados da figura, sem desenhar |

### 1.000.000 linhas

| Etapa | mediana (ms) | p95 (ms) | memória (MiB) | nota |
| --- | ---: | ---: | ---: | --- |
| construção: table(a,b,c,k) | 0.80 | 1.36 | 0.00 | 4 colunas double |
| construção: combinations (100x100x100) | 170 | 175 | 22.9 | produto cartesiano |
| seleção: T(a<0.5 & b>0.2, :) | 114 | 119 | 12.2 |  |
| ordenação: sortrows(T, 'c') | 919 | 933 | 30.5 | estável, 1 chave |
| ordenação: sortrows(T, {'k','c'}) | 782 | 803 | 30.5 | 2 chaves |
| resumo: groupsummary(T, 'k', 'mean', 'a') | 335 | 354 | 0.04 | 100 grupos |
| transferência: snapshot do Workspace + postMessage | 54.0 | 56.1 | 30.5 | 30.5 MiB de dados |
| transferência: parfor lendo T | — | — | — | recusado pelos limites do parfor (100000 iterações, 16 MiB): parforFailed |
| visualização: abrir o visualizador (esquema + formatadores) | 53.5 | 107 | 0.00 |  |
| visualização: janela de 40 linhas (rolar) | 0.09 | 0.16 | 0.01 |  |
| visualização: ordenar a vista por uma coluna | 762 | 782 | 3.81 | só a ordem: 4 bytes por linha |
| visualização: figura plot(a, b) com N pontos | 183 | 223 | 0.02 | dados da figura, sem desenhar |

## Leitura

- **Construção e seleção:** `table(...)` compartilha os buffers das variáveis (memória ~0) e custa o mesmo para qualquer altura.
  `combinations` e a seleção por máscara escalam de modo linear: ~0,2 µs/linha na seleção; com 1 milhão de linhas ficam em
  centenas de milissegundos.
- **Ordenação:** estável e com os mesmos resultados de `sortrows` do MATLAB; custo de O(N log N). Com 1 milhão de linhas, de
  0,5 a 1 s e uma cópia da tabela (30,5 MiB). A variação entre execuções chegou a 2× (473 a 919 ms numa mesma máquina, em duas
  rodadas); trate o tempo como ordem de grandeza.
- **Transferência:** 4 variáveis × 1 milhão de linhas são 30,5 MiB e custam ~55 ms de cópia. O parfor recusa tabelas de
  entrada acima de 16 MiB ou de 100 000 iterações (`PARFOR_LIMITS`), de modo que o caso de 1 milhão de linhas é recusado com
  mensagem e não medido. Com 10 mil linhas, o parfor inteiro (100 blocos de leitura de uma linha) leva ~25 ms.
- **Visualização:** a janela de 40 linhas custa menos de 0,2 ms em qualquer altura (só ela existe no DOM); abrir o visualizador
  custa ~50 ms com 1 milhão de linhas (formatadores decididos uma vez com todos os valores); ordenar a vista guarda só a ordem
  (4 bytes por linha, 3,8 MiB) e leva de 0,7 a 0,8 s com 1 milhão de linhas. Acima de 10⁶ elementos, o Workspace recebe só o
  resumo da tabela.
- **Limite do navegador:** o limite de elementos (10⁷ por matriz, 10⁶ publicados ao Workspace) e o de 16 MiB do parfor vêm
  destas medições; elas não sugerem mudá-los.

## Limitações

Medição em um único computador (Windows, Node), sem Worker nem DOM reais; memória de pico do navegador, tempo de pintura e
Safari/Firefox não foram medidos. O tempo do solver (`simulate`) é outro: `tests/script-table-buck.test.mjs` simula seis casos de
um buck em ~0,1 s cada. Os números variam entre execuções e entre máquinas: não são limite de teste automático, e a CI só confere
a correção determinística (`tests/script-table-bench.test.mjs` roda a medição com 500 linhas para provar que ela funciona).
