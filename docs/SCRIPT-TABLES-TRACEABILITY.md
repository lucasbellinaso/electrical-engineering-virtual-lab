# Tabelas do EEVL Scripts: rastreabilidade das etapas A–H

Fecha o plano da proposta de tabelas nativas (PR #545, "Proposta de `table` nativo para varreduras e análise de resultados"; o
texto da proposta está nessa PR e não faz parte da `main`). Cada linha liga uma etapa à PR que a entregou, aos testes que a
sustentam, ao resultado, às limitações e às diferenças em relação ao MATLAB. O contrato de cada função fica em
[SCRIPT-RUNTIME.md](SCRIPT-RUNTIME.md) (seções "etapa A" a "etapa H") e, para o parfor, em [SCRIPT-PARFOR.md](SCRIPT-PARFOR.md);
aqui só se aponta para elas. **Não houve MATLAB nem Octave nesta validação:** as referências são independentes e escritas em
JavaScript (laços aninhados, fórmulas fechadas, soluções analíticas), não valores gerados por esses programas.

## Matriz

| Etapa | PR | Entrega | Testes (Run e Fast Run) | Resultado | Limitações | Diferenças do MATLAB |
| --- | --- | --- | --- | --- | --- | --- |
| A | #550 | `table`, nomes, `height`/`width`/`size`, acesso por ponto, índices numéricos e lógicos, `[A B]` e `[A; B]` | [script-table-core](../tests/script-table-core.test.mjs) | Alturas incompatíveis e nomes duplicados recusados; cópias independentes; seleção vazia mantém o esquema | `T(...) = v` e `T{...} = v` não existem (troque a variável: `T.x = coluna`) | Atribuir a linhas ou células (`T(i,:) = v`) ainda não |
| B | #558 | Variáveis de texto (célula de textos), células com valores de tamanho próprio e arrays de estruturas; índices por nome e `T{...}` | [script-table-cells](../tests/script-table-cells.test.mjs), [script-struct](../tests/script-struct.test.mjs) | Variáveis multicoluna e células com matrizes convivem; estruturas 1×N e campos aninhados | Sem o tipo `string`, `datetime` nem `duration` | Texto vai numa célula de textos; `T.S` é um array 1×N (orientação das estruturas do EEVL) |
| C | #560 | `readtable`, `writetable`, `table2struct`, `struct2table` | [script-table-io](../tests/script-table-io.test.mjs) | Ida e volta de CSV com os mesmos `double` (17 algarismos), Inf, NaN, lógicos e texto com vírgula e aspas; formato brasileiro (`;` e vírgula decimal); colunas sem representação recusadas com o nome | Só texto delimitado da pasta aberta; sem XLSX | `table2struct` dá 1×N (o MATLAB dá N×1); cabeçalho original em `VariableDescriptions`; `'preserve'` só aceita nomes já válidos |
| D | #561 | `combinations`, `sortrows`, `head`, `tail`, `summary` | [script-table-sweep](../tests/script-table-sweep.test.mjs) | As 500 linhas conferem com três laços aninhados; fatores vazios; produto grande demais recusado antes de alocar; ordenação estável | O produto é limitado por `maxElements` | `combinations` aceita também estruturas e tabelas como fator; `sortrows` põe NaN no fim em crescente e no começo em decrescente |
| E | #562 | Linhas de tabela no console e visualizador no Workspace | [script-table-view](../tests/script-table-view.test.mjs); no Chrome, `scripts/lib/studio-table-view-checks.mjs` | Janela virtual: só as linhas visíveis existem; ordenar a vista não muda a tabela; Stop restaura a vista | Acima de 10⁶ elementos só o resumo chega ao Workspace | Não há equivalente no MATLAB (o Workspace do EEVL tem o visualizador próprio) |
| F | #563 | Descritores de `component()` em tabelas, `simulate` e `parfor` com tabela de casos | [script-table-parfor](../tests/script-table-parfor.test.mjs), [evlm-replaceable](../tests/evlm-replaceable.test.mjs), [evlm-replaceable-files](../tests/evlm-replaceable-files.test.mjs), [evlm-replaceable-examples](../tests/evlm-replaceable-examples.test.mjs) | Seis casos em série e paralelo bit a bit nos dois modos; associação por caso com blocos terminando em ordem inversa; isolamento A → B → A; Stop descarta respostas atrasadas | parfor: tabela só de leitura, saídas numéricas prealocadas, 100 000 iterações e 16 MiB | `parfor` do EEVL aceita um subconjunto (SCRIPT-PARFOR.md); `simulate` e `component` não existem no MATLAB |
| G | #564 | `groupsummary`, `join`, `rmmissing`, `fillmissing` | [script-table-group](../tests/script-table-group.test.mjs), [script-table-group-robust](../tests/script-table-group-robust.test.mjs), [script-robust-stats](../tests/script-robust-stats.test.mjs) | Chaves repetidas, grupos vazios, ordem lexicográfica estável, ausentes e extremos (`[1e308 1e308]`, 200 mil linhas) conferidos | Métodos de `groupsummary` limitados à lista da documentação; `join` exige a chave em `A` | Chave ausente não combina com nada; os nomes repetidos de `join` levam `_left`/`_right`; a 2.ª saída de `rmmissing` segue a orientação do vetor |
| H | #565 | `timetable`, `retime`, `synchronize` | [script-timetable](../tests/script-timetable.test.mjs), [script-timetable-robust](../tests/script-timetable-robust.test.mjs) | Duas bases conhecidas alinhadas com erro dentro de h²/8·max\|f''\|; zero perto de um degrau marcado com `'step'`; base regular e união sem perder a última amostra (`0.3` × `0.1*3`) | Os tempos dos dados precisam estar em ordem crescente; `RepeatedTimes` só vale na agregação quando dito | O tempo é um número em segundos, não `duration`/`datetime`, e aparece em `VariableNames` |

## Validação integrada (esta PR)

| Critério | Evidência |
| --- | --- |
| Exemplo da proposta com um conversor real (MOSFET × IGBT, 20/40/80 kHz) | [buck_perdas.evlm](evlm/examples/buck_perdas.evlm) simulado pelo Fast Sim; [script-table-buck](../tests/script-table-buck.test.mjs) |
| Perdas médias em regime, Tj máxima, filtro e ranking | Janela de regime `t >= 10 ms`; erro de 4 % a 7 % contra as fórmulas fechadas do buck (a referência usa 12 V ideais; a simulação tem ~11,3 V); filtro de 60 °C e ordem conferidos por enumeração independente |
| for × parfor | Bit a bit, em Run e Fast Run, com 3 Workers e blocos em ordem inversa |
| Exportação e reimportação do ranking | `writetable` das colunas escalares com o identificador do componente (`Ranking.SwitchModel(j).ref`) e `readtable` devolvendo a mesma tabela; a tabela inteira é recusada com o nome da coluna de descritores |
| Ensaio × simulação com timetable | Exemplo "Experimental Data Comparison"; [script-table-examples](../tests/script-table-examples.test.mjs) refaz os dados, a interpolação e as métricas em JavaScript |
| Tempo e memória com 500, 10 mil e 1 milhão de linhas | [script-tables-performance.md](validation/script-tables-performance.md) e `scripts/bench-script-tables.mjs` |
| Exemplos didáticos no catálogo | `parameter-sweep`, `semiconductor-selection` e `experimental-comparison` em `experiments/scripts/examples.js`; [script-studio-examples](../tests/script-studio-examples.test.mjs) roda os três em 3 idiomas, nos dois modos |

## O que a validação não cobre

- **Dados reais:** o exemplo de ensaio usa dados SINTÉTICOS (ruído determinístico, ganho de 2 %, três amostras perdidas). Ele valida
  as funções e as métricas, não um equipamento. Com dados reais, `tm` e `vm` viriam de `readtable` e o resto não muda.
- **Modelo do conversor:** os dispositivos de `buck_perdas.evlm` e dos exemplos têm valores ilustrativos, não de uma folha de dados;
  o modelo de perdas é o do Fast Sim ([FAST-SIM.md](FAST-SIM.md)), comparado aqui só com o regime permanente do buck ideal.
- **Navegador:** os testes novos rodam em Node. O visualizador da etapa E e a página dos Exemplos têm verificação no Chrome da CI, mas
  as medições de tempo e memória deste relatório são de Node.
- **MATLAB/Octave:** nenhum dos dois foi usado como referência (ver acima).

## Fora desta entrega (evolução posterior)

Processamento em lotes, importação de XLSX, filtros interativos no visualizador e otimização por enxame de partículas (PSO) ficam
para outra etapa. O parfor continua limitado a tabelas de entrada de 16 MiB e 100 000 iterações.
