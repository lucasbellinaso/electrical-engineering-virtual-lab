# Casos e métricas compartilhados

Complemento do [executor](BENCHMARK-RUNNER.md). Módulos de desenvolvimento,
sem dependências novas ou alterações nos algoritmos publicados.

- linearCase: sistemas reais/complexos, múltiplos RHS, densidade de preenchimento
  probabilística, escala de linhas e semente. A solução é fabricada e B calculado
  com mmul/cmmul existentes; não é referência independente para multiplicação.
  scaleRatio não é número de condição medido. Matrizes ainda são densas em memória.
- nonlinearCase: cúbicas monotônicas separáveis com raízes conhecidas.
- decayCase: decaimentos diagonais com solução analítica, taxas configuráveis.
- diagramCase: cadeias, escadas e malhas elétricas de duas portas, até 97
  componentes, com semente e conectividade explícita.
- matrixError e linearMetrics: erro máximo por elemento, relativo à maior
  magnitude de referência e resíduo normalizado pela norma infinito.
  Referência zero com erro não nulo tem erro relativo null.
- diagramMetrics: compara portas e redes, cobertura conectada, interseções entre
  redes, pinos estrangeiros, colisões de corpos e comprimento total de segmentos.
  Convenção atual: terra por rótulo, sem pontes; não é avaliador universal.
  Segmentos sobrepostos são contados separadamente; quantidade de segmentos
  não equivale a número de curvas. Colisões de rótulos exigem DOM.
  A métrica é independente dos warnings do roteador; reutiliza indexNets,
  isOrthogonal e crossesRect existentes.

Referências independentes existentes ficam em tests/fixtures e scripts/reference
(SciPy, NumPy, Octave e outras). Reutilizar conforme contrato; registrar versão,
tolerância, caso e proveniência. Não tratar solução fabricada como referência
independente para todos os algoritmos usados na sua construção.

Execute node --test tests/benchmark-cases.test.mjs. Cada auditoria deve declarar
tolerâncias antes de medir e usar o executor comum para registrar resultados.

## Extensões

conditionedCase prescreve valores singulares via rotações ortogonais; em
condicionamentos extremos há erro de arredondamento. sparseCase gera CSC
tridiagonal diretamente, sem densificação. mnaCase usa escada resistiva e
fonte ideal com solução analítica, incluindo corrente da fonte.
multiportCase fornece grafo de sinais e obstáculo para futuros adaptadores,
não é suportado pelo layout elétrico atual. routeQuality conta encontros
perpendiculares (incluindo ramificações), cruzamentos de obstáculos e
sobreposições de caixas de rótulos fornecidas pelo adaptador.
aggregateReports e collectionMarkdown agrupam resultados sem misturar
tempos de ambientes distintos. Não produzem ranking automático.
diodeCase fabrica um ponto de operação Shockley; rcCase fornece resposta
analítica ao degrau. references.mjs adapta três raízes SciPy e casos de
discretização Octave existentes, preservando proveniência. O smoke Chromium
registra sobreposição de caixas de rótulos em pixels CSS. Não há ainda
roteador multiporta compatível, nem validação de um motor SPICE importado.
Os casos são iniciais e não substituem futuras referências específicas.
