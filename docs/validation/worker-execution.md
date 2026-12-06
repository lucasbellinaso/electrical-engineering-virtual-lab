# Piloto de execução e avaliação inicial de paralelismo

03/12/2026. Base `968a3ba`; piloto local em `codex/worker-execution-pilot`.
Inventário e contrato: [WORKER-EXECUTION.md](../WORKER-EXECUTION.md).
Dados da rodada: [worker-execution.json](worker-execution.json).

## Ambiente e método

Windows, Node 26.13.1, Edge headless 158.0.4370.45, 22 processadores lógicos
informados por hardwareConcurrency (não significa 22 núcleos físicos).
Perfil temporário, recursos locais, sem dependência externa. O modelo e o Worker
dos circuitos são os mesmos da base; não foram modificados para esta medição.
Comando: `node scripts/check-worker-browser.mjs --benchmark`.

Para cada preset RC/RL/RLC e um RLC próximo do limite de passos, três repetições,
mediana por caso. Cálculo direto: tempo de simulate na thread da página da fixture.
Worker: tempo completo desde submit até o resultado, incluindo criação/carga,
cálculo e transporte. Comparação de todas as amostras por JSON feita fora do
intervalo medido; igualdade exata com o resultado direto. Não mede isoladamente
startup, clonagem, renderização ou uso real de RAM. JSON bytes é tamanho aproximado
do resultado serializado, não tamanho do heap nem formato de transporte nativo.

O lote contém quatro trajetórias independentes, uma por topologia, ajustadas para
cerca de 16.000 passos cada. Foram comparadas uma e duas instâncias do gerenciador,
três repetições/mediana, mantendo um Worker novo por tarefa. Essas duas instâncias
existem somente no benchmark; não há pool na aplicação. Os passos de cada
trajetória RK4 continuam sequenciais e seus resultados não são compartilhados.

## Resultados observados

| Caso | Amostras | Cálculo direto (ms) | Worker completo (ms) | JSON aproximado (bytes) |
|---|---:|---:|---:|---:|
| RC, 500 ms virtuais | 801 | 1,8 | 14,3 | 221.457 |
| RL, 5 ms virtuais | 801 | 1,1 | 14,0 | 220.478 |
| RLC série, 50 ms virtuais | 3.001 | 5,1 | 22,8 | 1.031.408 |
| RLC paralelo, 50 ms virtuais | 3.001 | 5,0 | 22,5 | 1.077.890 |
| RLC série, aproximadamente 1.316,67 ms virtuais | 79.002 | 189,9 | 318,5 | 25.630.377 |

O último caso tem 79.001 passos devido ao arredondamento de ponto flutuante da
duração calculada, dentro do limite existente de 80.000. Não houve truncamento.

| Quatro trajetórias independentes | Mediana (ms) |
|---|---:|
| Uma tarefa ativa | 314,5 |
| Duas tarefas ativas, somente no benchmark | 218,8 |

Nesta rodada: aproximadamente 1,44× de aceleração do lote (30,4% menos tempo).
Isso não é aceleração da trajetória individual nem garantia de ganho em outro
computador. Outras rodadas exploratórias variaram, especialmente no caso grande;
JIT, escalonamento, carga de fundo e memória não foram controlados como benchmark
de laboratório. Resultados pequenos mostram que o custo completo do Worker excede
o cálculo isolado; esta comparação não atribui a diferença a um único componente.

## Decisão

Manter uma tarefa ativa no piloto. A interface solicita somente o resultado mais
recente, não um lote de cenários independentes; rodar cliques antigos em paralelo
desperdiçaria recursos. O Worker mantém o cálculo fora da thread da interface,
como antes, sem alegar que a operação completa fica mais rápida.

Há oportunidade medida em lotes independentes, mas ainda não há consumidor que
justifique um pool de produção nesta entrega. Antes de incorporá-lo: estabelecer
limite de memória por lote, política de buffers, custo de startup/transporte e
casos de varredura com resultado útil. Um resultado próximo do limite já produz
aproximadamente 25,6 MB de JSON; duplicar tarefas aumenta a pressão de memória.
Nenhuma recomendação de WebAssembly/WebGPU decorre desses números.

## Evidências e limites

Suíte geral: 5.361 aprovados, zero falhas, 2 ignorados e 12 TODO (Node 26.13.1,
npm 11.20.0). Verificações estruturais: 453 scripts JS, 125 JSON, 553 links locais.

41 testes Node selecionados aprovados: gerenciador, adapter, regressão analítica
dos circuitos, inventário offline e service worker. Nove cenários no navegador
aprovados: seis de protocolo/Worker real e três dos aplicativos/offline. As
comparações analíticas existentes mantêm suas próprias tolerâncias em
[linear-circuits.md](linear-circuits.md); este relatório verifica integração e
desempenho observado, sem acrescentar validação física.

O progresso fracionário é testado por fixture fixa; o Worker real dos circuitos
continua com estado ocupado sem porcentagem. Timeout foi verificado com Worker
não responsivo e cancelamento com término real; isso não define um tempo virtual
máximo do modelo. Não foram ensaiados este novo piloto em Firefox/Safari, leitores
de tela ou hardware móvel. O relato manual Edge/Firefox de dois monitores refere-se
ao apresentador, não a este gerenciador de cálculo.
