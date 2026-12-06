# Executor compartilhado de benchmarks

Ferramenta de desenvolvimento para o [plano analógico](ANALOG-SPICE-PLAN.md).
Sem dependências externas, sem alterações nos aplicativos, PWA ou publicação.

Execute `node --test tests/benchmark-runner.test.mjs` para testar o contrato e
`node scripts/benchmarks/example.mjs resultado.json` para um exemplo de execução.
O exemplo é apenas smoke test do executor, não seleção de algoritmo do EEVL.

O módulo scripts/benchmarks/runner.mjs é ESM portátil, sem APIs específicas de Node.
Cada caso declara id, metadata, makeInput({phase,index}), candidates e validate.
Cada candidato declara id, version, prepare(input) opcional, run(state),
present(output,state) opcional e cleanup() opcional. O input deve ser recriado
deterministicamente a cada tentativa, sem compartilhar estado mutável; se run
muta a entrada, prepare deve copiar os dados necessários para validação.
validate retorna {valid, metrics, reason}; métricas e metadados devem ser JSON
serializáveis e finitos. Validação fica fora do tempo medido. Preparação inclui
geração de entrada e conversão; apresentação é separada. Para medir renderização
real, o adaptador deve aguardar explicitamente o evento/frame pertinente, não
apenas a geração de SVG. O executor aceita operações assíncronas e clock injetável.

Padrões: 3 aquecimentos, 15 amostras, ordem rotativa e reversão por ciclos.
Mediana convencional e p95 nearest-rank. Tempos brutos e falhas ficam no JSON
eevl-benchmark/1; estatísticas usam apenas amostras válidas, mas qualquer falha
torna o candidato inelegível. Não há seleção automática por velocidade.
markdownReport gera tabela comparativa; JSON preserva métricas e fases.
O ambiente é fornecido pelo chamador (exemplo Node inclui CPU, SO e versões).
Para navegador, importe o mesmo módulo em uma página de desenvolvimento servida
localmente; registre versão e ambiente e use adaptadores DOM específicos.
O driver Chromium pode ser executado com `node scripts/benchmarks/check-browser.mjs artifacts/benchmark`; gera report.json e preview.png. O callback opcional memory registra snapshots antes da preparação, após execução e após limpeza, fora dos intervalos medidos. Node usa process.memoryUsage(); Chromium usa performance.memory quando disponível (estimativa não padronizada). Ausência é null; snapshots não representam pico nem alocação exclusiva do algoritmo. O benchmark do Script Studio usa agora o executor compartilhado, preservando casos, filtro, BENCH_REPS e meta informativa de 20×. BENCH_JSON permite salvar resultados brutos. A referência é a saída debug (regressão, não validação independente); tradução e preparação ficam fora do tempo de execução. A mediana agora usa a definição convencional para número par de amostras.
Não execute benchmarks de tempo em paralelo na mesma máquina. Ajuste quantidade
de amostras e tamanho do trabalho à resolução do relógio. Não use limiares
absolutos de desempenho em CI compartilhada. O teste unitário usa relógio
determinístico; não depende de velocidade do hardware.

## Comparação real EEVL / spice-ts

O [piloto de LU](validation/spice-lu-benchmark.md) usa este executor, casos,
métricas e agregação para comparar `msolve`, `solveLU` upstream e refatoração
com padrão fixo. Fontes externas ficam somente em artifacts, verificadas por
hash e compiladas com TypeScript fixado; não entram no runtime dos aplicativos.
O relatório contém comandos reproduzíveis, elegibilidade do subconjunto,
diferenças de contrato, medições completas em Node/Chromium e limites da evidência.
